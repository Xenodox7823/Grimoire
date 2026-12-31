import * as assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  addPackage,
  installPackages,
  listPackages,
  LOCKFILE_NAME,
  removePackage,
  searchRegistry,
} from "../../src/tools/package-manager";

test("package manager adds, lists, reinstalls, and removes local packages with lockfile integrity", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "grimoire-pkg-test-"));

  try {
    const projectDir = join(tempRoot, "my_game");
    const libDir = join(tempRoot, "cool_math");
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(libDir, { recursive: true });
    writeFileSync(join(projectDir, "grimoire.config.json"), JSON.stringify({ dependencies: {} }), "utf8");
    writeFileSync(join(libDir, "math_extra.grim"), "export fn doubleInt(x: int): int { return x * 2 }\n", "utf8");

    const added = addPackage({ projectRoot: projectDir }, "cool_math", "../cool_math");
    assert.equal(added.name, "cool_math");
    assert.equal(added.kind, "local");
    assert.ok(added.integrity.startsWith("sha256:"));
    assert.ok(existsSync(join(projectDir, ".grimoire", "packages", "cool_math", "math_extra.grim")));

    const lockfile = JSON.parse(readFileSync(join(projectDir, LOCKFILE_NAME), "utf8")) as {
      lockfileVersion: number;
      packages: Record<string, { integrity: string }>;
    };
    assert.equal(lockfile.lockfileVersion, 1);
    assert.equal(lockfile.packages.cool_math?.integrity, added.integrity);

    const listed = listPackages({ projectRoot: projectDir });
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.name, "cool_math");

    rmSync(join(projectDir, ".grimoire"), { recursive: true, force: true });
    const reinstalled = installPackages({ projectRoot: projectDir });
    assert.equal(reinstalled.length, 1);
    assert.equal(reinstalled[0]?.integrity, added.integrity);

    assert.equal(removePackage({ projectRoot: projectDir }, "cool_math"), true);
    assert.equal(listPackages({ projectRoot: projectDir }).length, 0);
    assert.equal(existsSync(join(projectDir, ".grimoire", "packages", "cool_math")), false);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("searchRegistry filters entries from .grimoire/registry.json", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "grimoire-registry-test-"));

  try {
    assert.deepEqual(searchRegistry(tempRoot, "voxel"), []);
    const metaDir = join(tempRoot, ".grimoire");
    mkdirSync(metaDir, { recursive: true });
    writeFileSync(
      join(metaDir, "registry.json"),
      JSON.stringify([
        {
          name: "voxel_pack",
          version: "0.2.0",
          description: "Extra voxel terrain biomes and blocks",
          source: "../voxel_pack",
        },
        {
          name: "ui_kit",
          version: "0.1.0",
          description: "Buttons and HUD widgets",
          source: "../ui_kit",
        },
      ]),
      "utf8",
    );

    assert.equal(searchRegistry(tempRoot, "").length, 2);
    const voxelHits = searchRegistry(tempRoot, "biomes");
    assert.equal(voxelHits.length, 1);
    assert.equal(voxelHits[0]?.name, "voxel_pack");
    const uiHits = searchRegistry(tempRoot, "UI_KIT");
    assert.equal(uiHits.length, 1);
    assert.equal(uiHits[0]?.version, "0.1.0");
    assert.equal(searchRegistry(tempRoot, "nonexistent").length, 0);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
