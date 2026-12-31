import * as assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  createDefaultGrimoireConfig,
  findProjectRoot,
  loadGrimoireConfig,
} from "../../src/compiler/common/config";

test("loadGrimoireConfig resolves project-root-relative settings", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-config-"));
  const sourcePath = join(tempDir, "src", "game.grim");

  try {
    mkdirSync(join(tempDir, "src"), { recursive: true });
    writeFileSync(
      join(tempDir, "grimoire.config.json"),
      JSON.stringify(
        {
          raylibPath: "vendor/raylib",
          assetDirectory: "game-assets",
          assetArchiveName: "packed.grimoire",
          isDevMode: true,
          optimization: "-O2",
          cppStandard: "-std=c++23",
          customCompilerFlags: ["-Wall", "-Wextra"],
          customLinkerFlags: ["-lbox2d"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const config = loadGrimoireConfig(sourcePath);

    assert.equal(config.projectRoot, tempDir);
    assert.equal(config.configPath, resolve(tempDir, "grimoire.config.json"));
    assert.equal(config.raylibPath, resolve(tempDir, "vendor/raylib"));
    assert.equal(config.assetDirectory, resolve(tempDir, "game-assets"));
    assert.equal(config.assetArchiveName, "packed.grimoire");
    assert.equal(config.isDevMode, true);
    assert.equal(config.optimization, "-O2");
    assert.equal(config.cppStandard, "-std=c++23");
    assert.deepEqual(config.customCompilerFlags, ["-Wall", "-Wextra"]);
    assert.deepEqual(config.customLinkerFlags, ["-lbox2d"]);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("createDefaultGrimoireConfig defaults asset bundling paths", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-default-config-"));

  try {
    const config = createDefaultGrimoireConfig(tempDir);
    assert.equal(config.assetDirectory, resolve(tempDir, "assets"));
    assert.equal(config.assetArchiveName, "assets.grimoire");
    assert.equal(config.isDevMode, false);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("findProjectRoot walks upward until it finds grimoire.config.json", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-root-"));
  const nestedDir = join(tempDir, "examples", "games");

  try {
    mkdirSync(nestedDir, { recursive: true });
    writeFileSync(join(tempDir, "grimoire.config.json"), "{}", "utf8");

    assert.equal(findProjectRoot(join(nestedDir, "demo.grim")), tempDir);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
