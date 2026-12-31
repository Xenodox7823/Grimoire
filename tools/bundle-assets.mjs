#!/usr/bin/env node

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MAGIC = Buffer.from("GRIMPAK1", "ascii");
const VERSION = 1;
const HEADER_SIZE = 32;

export function bundleAssets(options) {
  const assetsRoot = resolve(options.assets);
  const outputPath = resolve(options.out);
  const files = collectFiles(assetsRoot).filter((filePath) => {
    return resolve(filePath).toLowerCase() !== outputPath.toLowerCase();
  });

  if (files.length === 0) {
    throw new Error(`No assets found under '${assetsRoot}'.`);
  }

  const entries = files.map((filePath) => {
    const relativePath = normalizeArchivePath(relative(assetsRoot, filePath));
    const data = readFileSync(filePath);

    if (relativePath.length === 0) {
      throw new Error(`Unable to derive archive path for '${filePath}'.`);
    }

    return {
      archivePath: relativePath,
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

  const totalBytes = entries.reduce((total, entry) => total + entry.data.length, 0);
  return {
    outputPath,
    entryCount: entries.length,
    indexBytes: indexBuffer.length,
    rawBytes: totalBytes,
  };
}

function buildHeader(entryCount, indexOffset, dataOffset) {
  const header = Buffer.alloc(HEADER_SIZE);
  MAGIC.copy(header, 0);
  header.writeUInt32LE(VERSION, 8);
  header.writeUInt32LE(entryCount, 12);
  header.writeBigUInt64LE(BigInt(indexOffset), 16);
  header.writeBigUInt64LE(BigInt(dataOffset), 24);
  return header;
}

function buildIndex(entries) {
  const parts = [];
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

function collectFiles(rootDir) {
  const entries = [];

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

function normalizeArchivePath(filePath) {
  return filePath.replace(/\\/gu, "/");
}

function parseArgs(argv) {
  let assets = "assets";
  let out = "build/assets.grimoire";

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--assets") {
      assets = requireValue(argv[index + 1], "--assets");
      index += 1;
      continue;
    }

    if (argument === "--out") {
      out = requireValue(argv[index + 1], "--out");
      index += 1;
      continue;
    }

    if (argument === "--help" || argument === "-h") {
      printHelp();
      process.exit(0);
    }

    throw new Error(`Unknown argument '${argument}'.`);
  }

  const assetsStats = safeStat(assets);
  if (assetsStats === undefined || !assetsStats.isDirectory()) {
    throw new Error(`Assets directory '${resolve(assets)}' does not exist.`);
  }

  return { assets, out };
}

function requireValue(value, flag) {
  if (value === undefined) {
    throw new Error(`Expected a value after '${flag}'.`);
  }

  return value;
}

function safeStat(filePath) {
  try {
    return statSync(filePath);
  } catch {
    return undefined;
  }
}

function printHelp() {
  console.log("Usage: node tools/bundle-assets.mjs [--assets <dir>] [--out <file>]");
  console.log("Default assets directory: ./assets");
  console.log("Default output archive: ./build/assets.grimoire");
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = bundleAssets(options);
  console.log(`Bundled ${result.entryCount} assets into ${result.outputPath}`);
  console.log(`Index bytes: ${result.indexBytes}`);
  console.log(`Raw asset bytes: ${result.rawBytes}`);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
