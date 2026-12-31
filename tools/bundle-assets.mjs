#!/usr/bin/env node

import { existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const scriptDir = dirname(fileURLToPath(import.meta.url));
const compiledBundlerPath = resolve(scriptDir, "..", "dist", "src", "tools", "asset-bundler.js");

if (!existsSync(compiledBundlerPath)) {
  throw new Error(
    `Compiled asset bundler not found at '${compiledBundlerPath}'. Run 'npm run build' first.`,
  );
}

const { bundleAssets } = require(compiledBundlerPath);

export { bundleAssets };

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
