import * as assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  Builder,
  NativeBuildError,
  buildExecutable,
  createDefaultGrimoireConfig,
  defaultExecutablePath,
} from "../../src/compiler";

test("builder emits the expected g++ command with config-driven flags", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-builder-command-"));
  const raylibPath = join(tempDir, "raylib");
  const runtimeDirectory = resolve("src/runtime");
  const runtimeSourcePath = resolve("src/runtime/grimoire_vfs.cpp");
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  let capturedCommand = "";

  try {
    mkdirSync(join(raylibPath, "include"), { recursive: true });
    mkdirSync(join(raylibPath, "lib"), { recursive: true });

    const inputPath = resolve("build/demo.cpp");
    const expectedOutputPath = resolve(`build/demo${executableExtension}`);
    const config = {
      ...createDefaultGrimoireConfig(tempDir),
      raylibPath,
      customCompilerFlags: ["-Wall", "-Wextra"],
      customLinkerFlags: ["-lbox2d"],
    };

    const outputPath = buildExecutable(inputPath, expectedOutputPath, config, (command) => {
      capturedCommand = command;
    });

    assert.equal(outputPath, expectedOutputPath);
    assert.match(capturedCommand, /^g\+\+/u);
    assert.match(capturedCommand, /-std=c\+\+20/u);
    assert.match(capturedCommand, /-O3/u);
    assert.match(capturedCommand, /-Wall -Wextra/u);
    assert.match(capturedCommand, /-lbox2d/u);
    assert.match(capturedCommand, new RegExp(escapeForRegExp(inputPath), "u"));
    assert.match(capturedCommand, new RegExp(escapeForRegExp(expectedOutputPath), "u"));
    assert.match(capturedCommand, new RegExp(`-I "?${escapeForRegExp(raylibPath)}"?`, "u"));
    assert.match(
      capturedCommand,
      new RegExp(`-I "?${escapeForRegExp(join(raylibPath, "include"))}"?`, "u"),
    );
    assert.match(
      capturedCommand,
      new RegExp(`-L "?${escapeForRegExp(join(raylibPath, "lib"))}"?`, "u"),
    );
    assert.match(
      capturedCommand,
      new RegExp(`-I "?${escapeForRegExp(runtimeDirectory)}"?`, "u"),
    );
    assert.match(
      capturedCommand,
      new RegExp(escapeForRegExp(runtimeSourcePath), "u"),
    );

    for (const flag of expectedPlatformLinkerFlags()) {
      assert.match(capturedCommand, new RegExp(`(^| )${escapeForRegExp(flag)}(?= |$)`, "u"));
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("builder emits host and gameplay shared-library commands in dev mode", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-builder-dev-"));
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const expectedHostPath = resolve(tempDir, `build/host${executableExtension}`);
  const expectedGameplayLibrary =
    process.platform === "win32"
      ? resolve(tempDir, "build", "grimoire_gameplay.dll")
      : process.platform === "darwin"
        ? resolve(tempDir, "build", "libgrimoire_gameplay.dylib")
        : resolve(tempDir, "build", "libgrimoire_gameplay.so");
  const capturedCommands: string[] = [];

  try {
    const outputPath = buildExecutable(
      resolve(tempDir, "build", "gameplay.cpp"),
      expectedHostPath,
      {
        ...createDefaultGrimoireConfig(tempDir),
        isDevMode: true,
      },
      (command) => {
        capturedCommands.push(command);
      },
    );

    assert.equal(outputPath, expectedHostPath);
    assert.equal(capturedCommands.length, 2);
    assert.match(capturedCommands[0] ?? "", /hot_reload[\\/]main\.cpp/u);
    assert.match(capturedCommands[0] ?? "", new RegExp(escapeForRegExp(expectedHostPath), "u"));
    assert.match(capturedCommands[1] ?? "", /-shared/u);
    if (process.platform !== "win32") {
      assert.match(capturedCommands[1] ?? "", /-fPIC/u);
    }
    assert.match(capturedCommands[1] ?? "", /gameplay\.cpp/u);
    assert.match(capturedCommands[1] ?? "", new RegExp(escapeForRegExp(expectedGameplayLibrary), "u"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("builder explains missing native toolchain requirements", () => {
  const config = createDefaultGrimoireConfig(process.cwd());

  assert.throws(
    () => buildExecutable("build/demo.cpp", `build/demo${process.platform === "win32" ? ".exe" : ""}`, config, () => {
      throw new Error("spawnSync cmd.exe EPERM");
    }),
    /Native build failed\. spawnSync cmd\.exe EPERM/u,
  );
});

test("builder maps native compiler diagnostics back to Grimoire source markers", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-builder-"));
  const generatedPath = join(tempDir, "demo.cpp");
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const sourcePath = resolve("examples/games/game.grim");
  const config = createDefaultGrimoireConfig(tempDir);

  writeFileSync(
    generatedPath,
    [
      "#include <string>",
      `// grim-source: ${JSON.stringify({ filePath: sourcePath, line: 7, column: 3 })}`,
      "totally invalid cplusplus",
    ].join("\n"),
    "utf8",
  );

  try {
    assert.throws(
      () => buildExecutable(generatedPath, join(tempDir, `demo${executableExtension}`), config, () => {
        const error = new Error("native compile failed") as Error & { stderr?: string };
        error.stderr = `${generatedPath}:3:1: error: expected initializer before 'cplusplus'`;
        throw error;
      }),
      (error: unknown) => {
        assert.ok(error instanceof NativeBuildError);
        assert.equal(error.diagnostics.length, 1);
        assert.deepEqual(error.diagnostics[0], {
          source: "native",
          severity: "error",
          filePath: sourcePath,
          line: 7,
          column: 3,
          message:
            "Native build failed for this Grimoire statement: expected initializer before 'cplusplus'",
        });
        return true;
      },
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Builder preserves the legacy constructor overload and default executable naming", () => {
  let capturedCommand = "";
  const inputPath = resolve("build/demo.cpp");
  const builder = new Builder(inputPath, (command) => {
    capturedCommand = command;
  });

  const outputPath = builder.build();

  assert.equal(outputPath, defaultExecutablePath(inputPath));
  assert.match(capturedCommand, new RegExp(escapeForRegExp(defaultExecutablePath(inputPath)), "u"));
});

function expectedPlatformLinkerFlags(): readonly string[] {
  switch (process.platform) {
    case "win32":
      return ["-lraylib", "-lopengl32", "-lgdi32", "-lwinmm"];
    case "darwin":
      return [
        "-lraylib",
        "-framework",
        "OpenGL",
        "-framework",
        "Cocoa",
        "-framework",
        "IOKit",
        "-framework",
        "CoreAudio",
        "-framework",
        "CoreVideo",
      ];
    default:
      return ["-lraylib", "-lGL", "-lm", "-lpthread", "-ldl", "-lrt", "-lX11"];
  }
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
