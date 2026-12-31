import { existsSync, readFileSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";

export interface GrimoireConfig {
  readonly projectRoot: string;
  readonly configPath?: string | undefined;
  readonly raylibPath?: string | undefined;
  readonly assetDirectory: string;
  readonly assetArchiveName: string;
  readonly isDevMode: boolean;
  readonly optimization: string;
  readonly cppStandard: string;
  readonly customCompilerFlags: readonly string[];
  readonly customLinkerFlags: readonly string[];
}

interface GrimoireConfigFile {
  readonly raylibPath?: string | undefined;
  readonly assetDirectory?: string | undefined;
  readonly assetArchiveName?: string | undefined;
  readonly isDevMode?: boolean | undefined;
  readonly optimization?: string | undefined;
  readonly cppStandard?: string | undefined;
  readonly customCompilerFlags?: readonly string[] | undefined;
  readonly customLinkerFlags?: readonly string[] | undefined;
}

const DEFAULT_OPTIMIZATION = "-O3";
const DEFAULT_CPP_STANDARD = "-std=c++20";
const DEFAULT_ASSET_DIRECTORY = "assets";
const DEFAULT_ASSET_ARCHIVE_NAME = "assets.grimoire";
const DEFAULT_DEV_MODE = false;
const CONFIG_FILE_NAME = "grimoire.config.json";

export function createDefaultGrimoireConfig(projectRoot: string): GrimoireConfig {
  return {
    projectRoot: resolve(projectRoot),
    assetDirectory: resolve(projectRoot, DEFAULT_ASSET_DIRECTORY),
    assetArchiveName: DEFAULT_ASSET_ARCHIVE_NAME,
    isDevMode: DEFAULT_DEV_MODE,
    optimization: DEFAULT_OPTIMIZATION,
    cppStandard: DEFAULT_CPP_STANDARD,
    customCompilerFlags: [],
    customLinkerFlags: [],
  };
}

export function loadGrimoireConfig(startPath = process.cwd()): GrimoireConfig {
  const projectRoot = findProjectRoot(startPath);
  const configPath = resolve(projectRoot, CONFIG_FILE_NAME);

  if (!existsSync(configPath)) {
    return createDefaultGrimoireConfig(projectRoot);
  }

  const parsed = parseConfigFile(configPath);
  return {
    projectRoot,
    configPath,
    raylibPath: parsed.raylibPath === undefined
      ? undefined
      : resolve(projectRoot, parsed.raylibPath),
    assetDirectory: parsed.assetDirectory === undefined
      ? resolve(projectRoot, DEFAULT_ASSET_DIRECTORY)
      : resolve(projectRoot, parsed.assetDirectory),
    assetArchiveName: parsed.assetArchiveName ?? DEFAULT_ASSET_ARCHIVE_NAME,
    isDevMode: parsed.isDevMode ?? DEFAULT_DEV_MODE,
    optimization: parsed.optimization ?? DEFAULT_OPTIMIZATION,
    cppStandard: parsed.cppStandard ?? DEFAULT_CPP_STANDARD,
    customCompilerFlags: [...(parsed.customCompilerFlags ?? [])],
    customLinkerFlags: [...(parsed.customLinkerFlags ?? [])],
  };
}

export function findProjectRoot(startPath: string, fallbackRoot = process.cwd()): string {
  const resolvedFallbackRoot = resolve(fallbackRoot);
  let current = normalizeSearchRoot(startPath);

  while (true) {
    if (existsSync(resolve(current, CONFIG_FILE_NAME))) {
      return current;
    }

    const parent = dirname(current);

    if (parent === current) {
      return resolvedFallbackRoot;
    }

    current = parent;
  }
}

function normalizeSearchRoot(startPath: string): string {
  const resolved = resolve(startPath);
  const parsed = parse(resolved);
  return parsed.ext.length > 0 ? parsed.dir : resolved;
}

function parseConfigFile(configPath: string): GrimoireConfigFile {
  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to parse '${configPath}': ${details}`);
  }

  if (!isObject(parsed)) {
    throw new Error(`'${configPath}' must contain a JSON object.`);
  }

  return {
    raylibPath: readOptionalString(parsed, "raylibPath", configPath),
    assetDirectory: readOptionalString(parsed, "assetDirectory", configPath),
    assetArchiveName: readOptionalString(parsed, "assetArchiveName", configPath),
    isDevMode: readOptionalBoolean(parsed, "isDevMode", configPath),
    optimization: readOptionalString(parsed, "optimization", configPath),
    cppStandard: readOptionalString(parsed, "cppStandard", configPath),
    customCompilerFlags: readOptionalStringArray(parsed, "customCompilerFlags", configPath),
    customLinkerFlags: readOptionalStringArray(parsed, "customLinkerFlags", configPath),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readOptionalString(
  value: Record<string, unknown>,
  key: string,
  configPath: string,
): string | undefined {
  const candidate = value[key];

  if (candidate === undefined) {
    return undefined;
  }

  if (typeof candidate !== "string") {
    throw new Error(`'${configPath}' field '${key}' must be a string.`);
  }

  return candidate;
}

function readOptionalBoolean(
  value: Record<string, unknown>,
  key: string,
  configPath: string,
): boolean | undefined {
  const candidate = value[key];

  if (candidate === undefined) {
    return undefined;
  }

  if (typeof candidate !== "boolean") {
    throw new Error(`'${configPath}' field '${key}' must be a boolean.`);
  }

  return candidate;
}

function readOptionalStringArray(
  value: Record<string, unknown>,
  key: string,
  configPath: string,
): readonly string[] | undefined {
  const candidate = value[key];

  if (candidate === undefined) {
    return undefined;
  }

  if (!Array.isArray(candidate) || !candidate.every((entry) => typeof entry === "string")) {
    throw new Error(`'${configPath}' field '${key}' must be an array of strings.`);
  }

  return candidate;
}
