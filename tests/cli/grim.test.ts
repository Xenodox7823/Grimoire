import * as assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  main,
  resolveCompileOptions,
  resolveNativeCommandOptions,
  type GrimCliDependencies,
} from "../../src/cli/grim";
import { createDefaultGrimoireConfig } from "../../src/compiler";
import { bundleAssetsIfPresent } from "../../src/tools/asset-bundler";

test("grim CLI starts with a node shebang", () => {
  const source = readFileSync(resolve("src/cli/grim.ts"), "utf8");
  assert.equal(source.startsWith("#!/usr/bin/env node"), true);
});

test("grim compile options honor --build and custom output paths", () => {
  const options = resolveCompileOptions("examples/games/game.grim", [
    "--build",
    "--out",
    "build/game.cpp",
  ]);

  assert.equal(options.buildNative, true);
  assert.equal(options.isDevMode, false);
  assert.equal(options.watchMode, false);
  assert.equal(options.outputPath, resolve("build/game.cpp"));
});

test("grim native options default into the project build directory", () => {
  const options = resolveNativeCommandOptions(
    "examples/games/game.grim",
    [],
    resolve("c:/temp/grimoire-project"),
  );
  const executableExtension = process.platform === "win32" ? ".exe" : "";

  assert.equal(
    options.executablePath,
    resolve(`c:/temp/grimoire-project/build/game${executableExtension}`),
  );
  assert.equal(options.cppOutputPath, resolve("c:/temp/grimoire-project/build/game.cpp"));
  assert.equal(options.devMode, false);
  assert.equal(options.watchMode, false);
});

test("grim native options switch to host/gameplay outputs in dev watch mode", () => {
  const options = resolveNativeCommandOptions(
    "examples/games/game.grim",
    ["--watch"],
    resolve("c:/temp/grimoire-project"),
  );
  const executableExtension = process.platform === "win32" ? ".exe" : "";

  assert.equal(
    options.executablePath,
    resolve(`c:/temp/grimoire-project/build/host${executableExtension}`),
  );
  assert.equal(options.cppOutputPath, resolve("c:/temp/grimoire-project/build/gameplay.cpp"));
  assert.equal(options.devMode, true);
  assert.equal(options.watchMode, true);
});

test("package.json exposes the global grim binary", () => {
  const packageJson = JSON.parse(readFileSync(resolve("package.json"), "utf8")) as {
    readonly bin?: Record<string, string> | undefined;
  };

  assert.equal(packageJson.bin?.grim, "./dist/src/cli/grim.js");
});

test("grim build emits C++ and invokes the native builder", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-build-"));
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const logs: string[] = [];
  const errors: string[] = [];
  const builtArtifacts: Array<{ cppPath: string; outPath: string; isDevMode: boolean }> = [];
  const dependencies = createCliDependencies(tempDir, builtArtifacts);
  const originalLog = console.log;
  const originalError = console.error;
  const previousExitCode = process.exitCode;

  try {
    process.exitCode = undefined;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((value) => String(value)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "));
    };

    main(
      [
        process.execPath,
        resolve("dist/src/cli/grim.js"),
        "build",
        resolve("examples/games/game.grim"),
      ],
      dependencies,
    );

    assert.equal(process.exitCode ?? 0, 0);
    assert.deepEqual(errors, []);
    assert.equal(builtArtifacts.length, 1);
    assert.equal(
      builtArtifacts[0]?.cppPath,
      resolve(tempDir, "build", "game.cpp"),
    );
    assert.equal(
      builtArtifacts[0]?.outPath,
      resolve(tempDir, "build", `game${executableExtension}`),
    );
    assert.equal(builtArtifacts[0]?.isDevMode, false);
    assert.equal(existsSync(resolve(tempDir, "build", "game.cpp")), true);
    assert.match(logs.join("\n"), /Wrote .*game\.cpp/u);
    assert.match(logs.join("\n"), new RegExp(`Built .*game${escapeForRegExp(executableExtension)}`, "u"));
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = previousExitCode;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("grim build bundles project assets beside the native executable", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-build-assets-"));
  const logs: string[] = [];
  const errors: string[] = [];
  const builtArtifacts: Array<{ cppPath: string; outPath: string; isDevMode: boolean }> = [];
  const originalLog = console.log;
  const originalError = console.error;
  const previousExitCode = process.exitCode;
  const expectedArchivePath = resolve(tempDir, "build", "assets.grimoire");

  try {
    mkdirSync(join(tempDir, "assets", "textures"), { recursive: true });
    writeFileSync(join(tempDir, "assets", "textures", "hero.bin"), Buffer.from([1, 2, 3, 4]));

    process.exitCode = undefined;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((value) => String(value)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "));
    };

    main(
      [
        process.execPath,
        resolve("dist/src/cli/grim.js"),
        "build",
        resolve("examples/games/game.grim"),
      ],
      createCliDependencies(tempDir, builtArtifacts),
    );

    assert.equal(process.exitCode ?? 0, 0);
    assert.deepEqual(errors, []);
    assert.equal(existsSync(expectedArchivePath), true);
    assert.match(logs.join("\n"), /Bundled 1 assets into .*assets\.grimoire/u);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = previousExitCode;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("grim build switches to host and gameplay outputs in dev mode", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-build-dev-"));
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const logs: string[] = [];
  const errors: string[] = [];
  const builtArtifacts: Array<{ cppPath: string; outPath: string; isDevMode: boolean }> = [];
  const originalLog = console.log;
  const originalError = console.error;
  const previousExitCode = process.exitCode;

  try {
    process.exitCode = undefined;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((value) => String(value)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "));
    };

    main(
      [
        process.execPath,
        resolve("dist/src/cli/grim.js"),
        "build",
        resolve("examples/games/game.grim"),
        "--dev",
      ],
      createCliDependencies(tempDir, builtArtifacts),
    );

    assert.equal(process.exitCode ?? 0, 0);
    assert.deepEqual(errors, []);
    assert.equal(
      builtArtifacts[0]?.cppPath,
      resolve(tempDir, "build", "gameplay.cpp"),
    );
    assert.equal(
      builtArtifacts[0]?.outPath,
      resolve(tempDir, "build", `host${executableExtension}`),
    );
    assert.equal(builtArtifacts[0]?.isDevMode, true);
    assert.equal(existsSync(resolve(tempDir, "build", "gameplay.cpp")), true);
    assert.match(logs.join("\n"), /Wrote .*gameplay\.cpp/u);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = previousExitCode;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("grim run builds first and then executes the native binary", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-run-"));
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const logs: string[] = [];
  const errors: string[] = [];
  const builtArtifacts: Array<{ cppPath: string; outPath: string; isDevMode: boolean }> = [];
  const executed: string[] = [];
  const dependencies = createCliDependencies(tempDir, builtArtifacts, executed);
  const originalLog = console.log;
  const originalError = console.error;
  const previousExitCode = process.exitCode;

  try {
    process.exitCode = undefined;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((value) => String(value)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "));
    };

    main(
      [
        process.execPath,
        resolve("dist/src/cli/grim.js"),
        "run",
        resolve("examples/games/game.grim"),
      ],
      dependencies,
    );

    assert.equal(process.exitCode ?? 0, 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(executed, [resolve(tempDir, "build", `game${executableExtension}`)]);
    assert.match(logs.join("\n"), new RegExp(`Built .*game${escapeForRegExp(executableExtension)}`, "u"));
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = previousExitCode;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test(
  "grim CLI can natively build the vanguard flagship example",
  {
    timeout: 120000,
    skip: process.env.GRIM_SKIP_NATIVE_TESTS === "1"
      ? "Skipped because GRIM_SKIP_NATIVE_TESTS=1"
      : false,
  },
  (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "grim-cli-native-"));
  const executableExtension = process.platform === "win32" ? ".exe" : "";
  const outputPath = join(tempDir, "vanguard.cpp");
  const executablePath = join(tempDir, `vanguard${executableExtension}`);
  const logs: string[] = [];
  const errors: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  const previousExitCode = process.exitCode;

  try {
    process.exitCode = undefined;
    console.log = (...args: unknown[]) => {
      logs.push(args.map((value) => String(value)).join(" "));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map((value) => String(value)).join(" "));
    };

    main([
      process.execPath,
      resolve("dist/src/cli/grim.js"),
      "build",
      resolve("examples/games/vanguard.grim"),
      "--cpp-out",
      outputPath,
      "--out",
      executablePath,
    ]);

    const combinedErrors = errors.join("\n");
    if (/EPERM/u.test(combinedErrors) && /(spawn|exec)/iu.test(combinedErrors)) {
      t.skip("Native child-process execution is blocked in this environment.");
      return;
    }

    assert.equal(process.exitCode ?? 0, 0);
    assert.deepEqual(errors, []);
    assert.equal(existsSync(outputPath), true);
    assert.equal(existsSync(executablePath), true);
    assert.match(logs.join("\n"), /Wrote .*vanguard\.cpp/u);
    assert.match(logs.join("\n"), new RegExp(`Built .*vanguard${escapeForRegExp(executableExtension)}`, "u"));
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = previousExitCode;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

function createCliDependencies(
  projectRoot: string,
  builtArtifacts: Array<{ cppPath: string; outPath: string; isDevMode: boolean }>,
  executed: string[] = [],
): GrimCliDependencies {
  return {
    loadConfig: () => createDefaultGrimoireConfig(projectRoot),
    buildNativeExecutable: (cppPath, outPath, config) => {
      builtArtifacts.push({ cppPath, outPath, isDevMode: config.isDevMode });
      return outPath;
    },
    bundleAssetArchive: (assetsDirectory, outputPath) => {
      return bundleAssetsIfPresent({ assets: assetsDirectory, out: outputPath });
    },
    runExecutable: (executablePath) => {
      executed.push(executablePath);
      return 0;
    },
  };
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
