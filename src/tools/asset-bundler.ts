import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const MAGIC = Buffer.from("GRIMPAK1", "ascii");
const VERSION = 1;
const HEADER_SIZE = 32;

export interface BundleAssetsOptions {
  readonly assets: string;
  readonly out: string;
}

export interface BundleAssetsResult {
  readonly outputPath: string;
  readonly entryCount: number;
  readonly indexBytes: number;
  readonly rawBytes: number;
}

export function bundleAssets(options: BundleAssetsOptions): BundleAssetsResult {
  const assetsRoot = resolve(options.assets);
  const outputPath = resolve(options.out);
  const assetsStats = safeStat(assetsRoot);

  if (assetsStats === undefined || !assetsStats.isDirectory()) {
    throw new Error(`Assets directory '${assetsRoot}' does not exist.`);
  }

  const files = collectBundleFiles(assetsRoot, outputPath);

  if (files.length === 0) {
    throw new Error(`No assets found under '${assetsRoot}'.`);
  }

  return writeBundleArchive(assetsRoot, outputPath, files);
}

export function bundleAssetsIfPresent(
  options: BundleAssetsOptions,
): BundleAssetsResult | undefined {
  const assetsRoot = resolve(options.assets);
  const outputPath = resolve(options.out);
  const assetsStats = safeStat(assetsRoot);

  if (assetsStats === undefined || !assetsStats.isDirectory()) {
    return undefined;
  }

  const files = collectBundleFiles(assetsRoot, outputPath);

  if (files.length === 0) {
    return undefined;
  }

  return writeBundleArchive(assetsRoot, outputPath, files);
}

function writeBundleArchive(
  assetsRoot: string,
  outputPath: string,
  files: readonly string[],
): BundleAssetsResult {
  const entries = createEntries(assetsRoot, files);
  const indexBuffer = buildIndex(entries);
  const dataOffset = HEADER_SIZE + indexBuffer.length;
  const header = buildHeader(entries.length, HEADER_SIZE, dataOffset);
  const archive = Buffer.allocUnsafe(
    header.length + indexBuffer.length + entries.reduce((total, entry) => total + entry.data.length, 0),
  );

  let cursor = 0;
  cursor += header.copy(archive, cursor);
  cursor += indexBuffer.copy(archive, cursor);

  for (const entry of entries) {
    cursor += entry.data.copy(archive, cursor);
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, archive);

  return {
    outputPath,
    entryCount: entries.length,
    indexBytes: indexBuffer.length,
    rawBytes: entries.reduce((total, entry) => total + entry.data.length, 0),
  };
}

function createEntries(
  assetsRoot: string,
  files: readonly string[],
): Array<{
  readonly archivePath: string;
  readonly sourcePath: string;
  readonly data: Buffer;
}> {
  const entries = files.map((filePath) => {
    const archivePath = normalizeArchivePath(relative(assetsRoot, filePath));
    const data = readFileSync(filePath);

    if (archivePath.length === 0) {
      throw new Error(`Unable to derive archive path for '${filePath}'.`);
    }

    return {
      archivePath,
      sourcePath: filePath,
      data,
    };
  });

  entries.sort((left, right) => {
    if (left.archivePath === right.archivePath) {
      return 0;
    }

    return left.archivePath < right.archivePath ? -1 : 1;
  });

  return entries;
}

function buildHeader(entryCount: number, indexOffset: number, dataOffset: number): Buffer {
  const header = Buffer.alloc(HEADER_SIZE);
  MAGIC.copy(header, 0);
  header.writeUInt32LE(VERSION, 8);
  header.writeUInt32LE(entryCount, 12);
  header.writeBigUInt64LE(BigInt(indexOffset), 16);
  header.writeBigUInt64LE(BigInt(dataOffset), 24);
  return header;
}

function buildIndex(
  entries: ReadonlyArray<{
    readonly archivePath: string;
    readonly data: Buffer;
  }>,
): Buffer {
  const parts: Buffer[] = [];
  let dataCursor = 0;

  for (const entry of entries) {
    const pathBytes = Buffer.from(entry.archivePath, "utf8");
    const record = Buffer.allocUnsafe(4 + pathBytes.length + 8 + 8);
    let cursor = 0;
    record.writeUInt32LE(pathBytes.length, cursor);
    cursor += 4;
    pathBytes.copy(record, cursor);
    cursor += pathBytes.length;
    record.writeBigUInt64LE(BigInt(dataCursor), cursor);
    cursor += 8;
    record.writeBigUInt64LE(BigInt(entry.data.length), cursor);
    parts.push(record);
    dataCursor += entry.data.length;
  }

  return Buffer.concat(parts);
}

function collectFiles(rootDir: string): string[] {
  const entries: string[] = [];

  for (const child of readdirSync(rootDir, { withFileTypes: true })) {
    const childPath = resolve(rootDir, child.name);

    if (child.isDirectory()) {
      entries.push(...collectFiles(childPath));
      continue;
    }

    if (child.isFile()) {
      entries.push(childPath);
    }
  }

  return entries;
}

function collectBundleFiles(assetsRoot: string, outputPath: string): string[] {
  return collectFiles(assetsRoot).filter((filePath) => {
    return resolve(filePath).toLowerCase() !== outputPath.toLowerCase();
  });
}

function safeStat(filePath: string) {
  try {
    return statSync(filePath);
  } catch {
    return undefined;
  }
}

function normalizeArchivePath(filePath: string): string {
  return filePath.replace(/\\/gu, "/");
}
