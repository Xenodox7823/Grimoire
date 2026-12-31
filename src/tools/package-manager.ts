import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

export const LOCKFILE_NAME = "grimoire.lock.json";
export const PACKAGES_DIR = ".grimoire/packages";

export interface GrimoireLockEntry {
  readonly name: string;
  readonly source: string;
  readonly kind: "local" | "git";
  readonly installPath: string;
  readonly integrity: string;
}

export interface GrimoireLockfile {
  readonly lockfileVersion: 1;
  readonly packages: Record<string, GrimoireLockEntry>;
}

interface RawConfigFile {
  dependencies?: Record<string, string>;
  [key: string]: unknown;
}

export interface PackageCommandOptions {
  readonly projectRoot: string;
}

export interface GrimoireRegistryEntry {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly source: string;
}

export function searchRegistry(
  projectRoot: string,
  query: string,
): readonly GrimoireRegistryEntry[] {
  const registryPath = resolve(projectRoot, ".grimoire", "registry.json");
  if (!existsSync(registryPath)) {
    return [];
  }
  const entries = JSON.parse(readFileSync(registryPath, "utf8")) as readonly GrimoireRegistryEntry[];
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return entries;
  }
  return entries.filter(
    (entry) =>
      entry.name.toLowerCase().includes(needle) ||
      entry.description.toLowerCase().includes(needle),
  );
}

export function listPackages(options: PackageCommandOptions): readonly GrimoireLockEntry[] {
  const lockfile = readLockfile(options.projectRoot);
  return Object.values(lockfile.packages).sort((a, b) => a.name.localeCompare(b.name));
}

export function readDependencies(projectRoot: string): Record<string, string> {
  const config = readConfigObject(projectRoot);
  return { ...(config.dependencies ?? {}) };
}

export function addPackage(
  options: PackageCommandOptions,
  name: string,
  source: string,
): GrimoireLockEntry {
  validatePackageName(name);
  const config = readConfigObject(options.projectRoot);
  const dependencies = { ...(config.dependencies ?? {}), [name]: source };
  writeConfigObject(options.projectRoot, { ...config, dependencies });
  const entry = installSinglePackage(options.projectRoot, name, source);
  const lockfile = readLockfile(options.projectRoot);
  writeLockfile(options.projectRoot, {
    lockfileVersion: 1,
    packages: { ...lockfile.packages, [name]: entry },
  });
  return entry;
}

export function removePackage(options: PackageCommandOptions, name: string): boolean {
  validatePackageName(name);
  const config = readConfigObject(options.projectRoot);
  const dependencies = { ...(config.dependencies ?? {}) };
  const existedInConfig = Object.prototype.hasOwnProperty.call(dependencies, name);
  delete dependencies[name];
  writeConfigObject(options.projectRoot, { ...config, dependencies });

  const lockfile = readLockfile(options.projectRoot);
  const packages = { ...lockfile.packages };
  const existedInLock = Object.prototype.hasOwnProperty.call(packages, name);
  delete packages[name];
  writeLockfile(options.projectRoot, { lockfileVersion: 1, packages });

  const installDir = resolve(options.projectRoot, PACKAGES_DIR, name);
  if (existsSync(installDir)) {
    rmSync(installDir, { recursive: true, force: true });
  }

  return existedInConfig || existedInLock;
}

export function installPackages(options: PackageCommandOptions): readonly GrimoireLockEntry[] {
  const dependencies = readDependencies(options.projectRoot);
  const packages: Record<string, GrimoireLockEntry> = {};
  const names = Object.keys(dependencies).sort();

  for (const name of names) {
    const source = dependencies[name];
    if (source === undefined) {
      continue;
    }
    validatePackageName(name);
    packages[name] = installSinglePackage(options.projectRoot, name, source);
  }

  writeLockfile(options.projectRoot, { lockfileVersion: 1, packages });
  return Object.values(packages);
}

function installSinglePackage(
  projectRoot: string,
  name: string,
  rawSource: string,
): GrimoireLockEntry {
  const packagesRoot = resolve(projectRoot, PACKAGES_DIR);
  mkdirSync(packagesRoot, { recursive: true });
  const destination = resolve(packagesRoot, name);

  if (isGitSource(rawSource)) {
    const url = rawSource.replace(/^git\+/u, "");
    if (existsSync(destination)) {
      rmSync(destination, { recursive: true, force: true });
    }
    const clone = spawnSync("git", ["clone", "--depth", "1", url, destination], {
      encoding: "utf8",
    });
    if (clone.error || clone.status !== 0) {
      throw new Error(
        `Failed to install git package '${name}' from '${rawSource}': ${clone.stderr || clone.error?.message || "git clone failed"}`,
      );
    }
    const rev = spawnSync("git", ["-C", destination, "rev-parse", "HEAD"], {
      encoding: "utf8",
    });
    const commit = rev.status === 0 ? rev.stdout.trim() : "unknown";
    return {
      name,
      source: rawSource,
      kind: "git",
      installPath: `${PACKAGES_DIR}/${name}`,
      integrity: `git:${commit}`,
    };
  }

  const normalizedSource = rawSource.replace(/^file:/u, "");
  const sourcePath = isAbsolute(normalizedSource)
    ? resolve(normalizedSource)
    : resolve(projectRoot, normalizedSource);

  if (!existsSync(sourcePath) || !statSync(sourcePath).isDirectory()) {
    throw new Error(`Local package '${name}' not found at '${sourcePath}'.`);
  }

  if (existsSync(destination)) {
    rmSync(destination, { recursive: true, force: true });
  }
  cpSync(sourcePath, destination, { recursive: true });

  return {
    name,
    source: rawSource,
    kind: "local",
    installPath: `${PACKAGES_DIR}/${name}`,
    integrity: computeDirectoryDigest(destination),
  };
}

function isGitSource(source: string): boolean {
  return /^(git\+|https?:\/\/|ssh:\/\/|git@)/u.test(source);
}

function validatePackageName(name: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(name)) {
    throw new Error(
      `Invalid package name '${name}'. Use letters, numbers, hyphens, or underscores.`,
    );
  }
}

function computeDirectoryDigest(rootDir: string): string {
  const hash = createHash("sha256");
  const walk = (dir: string, prefix: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") {
        continue;
      }
      const full = join(dir, entry.name);
      const rel = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        hash.update(rel);
        hash.update("\0");
        hash.update(readFileSync(full));
        hash.update("\0");
      }
    }
  };
  walk(rootDir, "");
  return `sha256:${hash.digest("hex")}`;
}

function readConfigObject(projectRoot: string): RawConfigFile {
  const configPath = resolve(projectRoot, "grimoire.config.json");
  if (!existsSync(configPath)) {
    return {};
  }
  return JSON.parse(readFileSync(configPath, "utf8")) as RawConfigFile;
}

function writeConfigObject(projectRoot: string, config: RawConfigFile): void {
  const configPath = resolve(projectRoot, "grimoire.config.json");
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
}

function readLockfile(projectRoot: string): GrimoireLockfile {
  const lockPath = resolve(projectRoot, LOCKFILE_NAME);
  if (!existsSync(lockPath)) {
    return { lockfileVersion: 1, packages: {} };
  }
  return JSON.parse(readFileSync(lockPath, "utf8")) as GrimoireLockfile;
}

function writeLockfile(projectRoot: string, lockfile: GrimoireLockfile): void {
  const lockPath = resolve(projectRoot, LOCKFILE_NAME);
  writeFileSync(lockPath, JSON.stringify(lockfile, null, 2) + "\n", "utf8");
}
