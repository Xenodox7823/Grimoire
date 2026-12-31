import * as assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const MAGIC = "GRIMPAK1";
const HEADER_SIZE = 32;

test("asset bundler writes a deterministic archive header, index, and payload", async () => {
  const rootDir = mkdtempSync(join(tmpdir(), "grim-assets-"));
  const assetsDir = join(rootDir, "assets");
  const nestedDir = join(assetsDir, "textures");
  const audioDir = join(assetsDir, "audio");
  const outPath = join(rootDir, "build", "game.grimoire");

  mkdirSync(nestedDir, { recursive: true });
  mkdirSync(audioDir, { recursive: true });
  writeFileSync(join(nestedDir, "hero.bin"), Buffer.from([1, 2, 3, 4]));
  writeFileSync(join(audioDir, "hit.bin"), Buffer.from([9, 8, 7]));

  try {
    const importModule = new Function("specifier", "return import(specifier);") as (
      specifier: string,
    ) => Promise<{
      readonly bundleAssets: (options: {
        readonly assets: string;
        readonly out: string;
      }) => unknown;
    }>;
    const bundler = await importModule(pathToFileURL(resolve("tools", "bundle-assets.mjs")).href);
    bundler.bundleAssets({
      assets: assetsDir,
      out: outPath,
    });

    const archive = readFileSync(outPath);
    assert.equal(archive.subarray(0, 8).toString("ascii"), MAGIC);
    assert.equal(archive.readUInt32LE(8), 1);
    assert.equal(archive.readUInt32LE(12), 2);

    const indexOffset = Number(archive.readBigUInt64LE(16));
    const dataOffset = Number(archive.readBigUInt64LE(24));
    assert.equal(indexOffset, HEADER_SIZE);
    assert.ok(dataOffset > indexOffset);

    let cursor = indexOffset;
    const entries: Array<{ path: string; offset: number; size: number }> = [];

    for (let index = 0; index < 2; index += 1) {
      const pathLength = archive.readUInt32LE(cursor);
      cursor += 4;
      const path = archive.subarray(cursor, cursor + pathLength).toString("utf8");
      cursor += pathLength;
      const offset = Number(archive.readBigUInt64LE(cursor));
      cursor += 8;
      const size = Number(archive.readBigUInt64LE(cursor));
      cursor += 8;
      entries.push({ path, offset, size });
    }

    assert.deepEqual(entries.map((entry) => entry.path), [
      "audio/hit.bin",
      "textures/hero.bin",
    ]);

    const firstPayload = archive.subarray(dataOffset + entries[0]!.offset, dataOffset + entries[0]!.offset + entries[0]!.size);
    const secondPayload = archive.subarray(dataOffset + entries[1]!.offset, dataOffset + entries[1]!.offset + entries[1]!.size);

    assert.deepEqual([...firstPayload], [9, 8, 7]);
    assert.deepEqual([...secondPayload], [1, 2, 3, 4]);
  } finally {
    rmSync(rootDir, { recursive: true, force: true });
  }
});
