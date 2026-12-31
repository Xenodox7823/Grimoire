import * as assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { bundleAssets } from "../../src/tools/asset-bundler";

const SKIP_NATIVE = process.env.GRIM_SKIP_NATIVE_TESTS === "1";

test(
  "native runtime smoke test executes VFS GRIMPAK1 round-trip and Blood engine C ABI",
  { skip: SKIP_NATIVE ? "Skipped because GRIM_SKIP_NATIVE_TESTS=1" : false },
  () => {
    const tempDir = mkdtempSync(join(tmpdir(), "grimoire-native-smoke-"));

    try {
      const assetsDir = join(tempDir, "assets");
      const archivePath = join(tempDir, "assets.grimoire");
      mkdirSync(join(assetsDir, "sub"), { recursive: true });
      writeFileSync(join(assetsDir, "hello.txt"), "grimoire-vfs-smoke", "utf8");
      writeFileSync(join(assetsDir, "sub", "data.bin"), Buffer.from([1, 2, 3, 4]));

      bundleAssets({
        assets: assetsDir,
        out: archivePath,
      });

      const executableName = process.platform === "win32" ? "native_smoke.exe" : "native_smoke";
      const executablePath = join(tempDir, executableName);
      const smokeSource = resolve("tests/runtime/native_smoke.cpp");
      const vfsSource = resolve("src/runtime/grimoire_vfs.cpp");
      const runtimeInclude = resolve("src/runtime");

      execFileSync(
        "g++",
        [
          "-std=c++20",
          "-Wall",
          "-Wextra",
          "-Werror",
          "-I",
          runtimeInclude,
          smokeSource,
          vfsSource,
          "-o",
          executablePath,
        ],
        { stdio: "pipe" },
      );

      const output = execFileSync(executablePath, [archivePath], { encoding: "utf8" });
      assert.match(output, /native_smoke: ok/u);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  },
);
