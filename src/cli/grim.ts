#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import {
  buildExecutable,
  compileSource,
  formatDiagnostic,
  loadGrimoireConfig,
  NativeBuildError,
  parseSource,
  printAst,
  scanSource,
  type Diagnostic,
  type GrimoireConfig,
} from "../compiler";
import {
  bundleAssetsIfPresent,
  type BundleAssetsResult,
} from "../tools/asset-bundler";
import {
  addPackage,
  installPackages,
  listPackages,
  removePackage,
  searchRegistry,
} from "../tools/package-manager";

const CLI_COMMANDS = new Set(["init", "doctor", "pkg", "scan", "ast", "check", "compile", "build", "run"]);

export interface CompileCommandOptions {
  readonly outputPath: string;
  readonly buildNative: boolean;
  readonly isDevMode: boolean;
  readonly watchMode: boolean;
}

export interface NativeCommandOptions {
  readonly cppOutputPath: string;
  readonly executablePath: string;
  readonly devMode: boolean;
  readonly watchMode: boolean;
}

export interface GrimCliDependencies {
  readonly buildNativeExecutable: (
    cppPath: string,
    outPath: string,
    config: GrimoireConfig,
  ) => string;
  readonly bundleAssetArchive: (
    assetsDirectory: string,
    outputPath: string,
  ) => BundleAssetsResult | undefined;
  readonly loadConfig: (startPath: string) => GrimoireConfig;
  readonly runExecutable: (executablePath: string) => number;
}

const DEFAULT_CLI_DEPENDENCIES: GrimCliDependencies = {
  buildNativeExecutable: buildExecutable,
  bundleAssetArchive: (assetsDirectory, outputPath) => {
    return bundleAssetsIfPresent({ assets: assetsDirectory, out: outputPath });
  },
  loadConfig: loadGrimoireConfig,
  runExecutable: defaultRunExecutable,
};

export function main(
  argv: readonly string[] = process.argv,
  dependencies: GrimCliDependencies = DEFAULT_CLI_DEPENDENCIES,
): void {
  try {
    const [, , maybeCommand, maybeInput, ...rest] = argv;

    if (maybeCommand === undefined) {
      printUsage();
      process.exitCode = 1;
      return;
    }

    if (maybeInput === undefined && !CLI_COMMANDS.has(maybeCommand)) {
      runScan(maybeCommand);
      return;
    }

    switch (maybeCommand) {
      case "init":
        runInit(maybeInput ?? ".");
        return;
      case "doctor":
        runDoctor();
        return;
      case "pkg":
        runPkg(maybeInput, rest);
        return;
      case "scan":
        requireInput(maybeInput);
        runScan(maybeInput);
        return;
      case "ast":
        requireInput(maybeInput);
        runAst(maybeInput);
        return;
      case "check":
        requireInput(maybeInput);
        runCheck(maybeInput);
        return;
      case "compile":
        requireInput(maybeInput);
        runCompile(maybeInput, rest, dependencies);
        return;
      case "build":
        requireInput(maybeInput);
        runBuild(maybeInput, rest, dependencies);
        return;
      case "run":
        requireInput(maybeInput);
        runBuild(maybeInput, rest, dependencies, true);
        return;
      default:
        runScan(maybeCommand);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  }
}

function requireInput(value: string | undefined): asserts value is string {
  if (value === undefined) {
    throw new Error("Missing Grimoire source file path.");
  }
}

function runScan(inputPath: string): void {
  const source = readSource(inputPath);
  const result = scanSource(source);

  for (const token of result.tokens) {
    console.log(
      `${token.line}:${token.column} ${token.kind} ${JSON.stringify(token.lexeme)} ${JSON.stringify(token.literal)}`,
    );
  }

  printDiagnostics(result.diagnostics, source, inputPath);
}

function runAst(inputPath: string): void {
  const resolvedInputPath = resolve(inputPath);
  const source = readSource(resolvedInputPath);
  const result = parseSource(source, { sourcePath: resolvedInputPath });
  printDiagnostics(result.diagnostics, source, resolvedInputPath);

  if (result.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    process.exitCode = 1;
    return;
  }

  console.log(printAst(result.program));
}

function runCheck(inputPath: string): void {
  const resolvedInputPath = resolve(inputPath);
  const source = readSource(resolvedInputPath);
  const result = compileSource(source, { emitCpp: false, sourcePath: resolvedInputPath });
  printDiagnostics(result.diagnostics, source, resolvedInputPath);
}

function runCompile(
  inputPath: string,
  args: readonly string[],
  dependencies: GrimCliDependencies,
): void {
  const resolvedInputPath = resolve(inputPath);
  const source = readSource(resolvedInputPath);
  const targetFlagIndex = args.indexOf("--target");
  const target = targetFlagIndex >= 0 ? (args[targetFlagIndex + 1] ?? "cpp") : "cpp";
  const checkedMath = args.includes("--checked-math");

  if (target === "blood" || target === "vm") {
    const outFlagIndex = args.indexOf("-o");
    const defaultExt = target === "blood" ? ".blood" : ".grimvm";
    const outPath = resolve(
      outFlagIndex >= 0 && args[outFlagIndex + 1] !== undefined
        ? (args[outFlagIndex + 1] as string)
        : `build/${parse(resolvedInputPath).name}${defaultExt}`,
    );
    const result = compileSource(source, {
      sourcePath: resolvedInputPath,
      emitBlood: target === "blood",
      emitBytecode: target === "vm",
    });
    printDiagnostics(result.diagnostics, source, resolvedInputPath);
    if (result.diagnostics.some((d) => d.severity === "error")) {
      process.exitCode = 1;
      return;
    }
    mkdirSync(dirname(outPath), { recursive: true });
    if (target === "blood" && result.blood !== undefined) {
      writeFileSync(outPath, result.blood, "utf8");
    } else if (target === "vm" && result.bytecode !== undefined) {
      writeFileSync(outPath, result.bytecode);
    }
    console.log(`Wrote ${outPath}`);
    return;
  }

  const options = resolveCompileOptions(inputPath, args);
  if (options.watchMode) {
    throw new Error("Use 'grim build --watch --dev' for gameplay DLL hot-reload recompiles.");
  }

  const loadedConfig = dependencies.loadConfig(resolvedInputPath);
  const config = applyBuildModeOverrides(
    loadedConfig,
    loadedConfig.isDevMode || options.isDevMode,
  );
  const result = compileSource(source, {
    emitCpp: true,
    sourcePath: resolvedInputPath,
    isDevMode: config.isDevMode,
    checkedMath,
  });
  printDiagnostics(result.diagnostics, source, resolvedInputPath);

  if (
    result.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    result.cpp === undefined
  ) {
    process.exitCode = 1;
    return;
  }

  mkdirSync(dirname(options.outputPath), { recursive: true });
  writeFileSync(options.outputPath, result.cpp, "utf8");
  console.log(`Wrote ${options.outputPath}`);

  if (!options.buildNative) {
    return;
  }

  const executablePath = resolve(dirname(options.outputPath), `${parse(options.outputPath).name}${nativeExecutableExtension()}`);
  const builtPath = buildNativeArtifact(
    options.outputPath,
    executablePath,
    config,
    source,
    resolvedInputPath,
    dependencies,
  );

  if (builtPath === undefined) {
    return;
  }
}

function runBuild(
  inputPath: string,
  args: readonly string[],
  dependencies: GrimCliDependencies,
  runAfterBuild = false,
): void {
  const resolvedInputPath = resolve(inputPath);
  const loadedConfig = dependencies.loadConfig(resolvedInputPath);
  const options = resolveNativeCommandOptions(
    inputPath,
    args,
    loadedConfig.projectRoot,
    loadedConfig.isDevMode,
  );
  const config = applyBuildModeOverrides(loadedConfig, options.devMode);

  if (runAfterBuild && options.watchMode) {
    throw new Error("Use 'grim build --watch --dev' to rebuild the gameplay DLL while the host stays open.");
  }

  const buildResult = compileAndBuildSource(
    resolvedInputPath,
    options,
    config,
    dependencies,
  );

  if (buildResult.builtPath === undefined) {
    return;
  }

  if (runAfterBuild) {
    const exitStatus = dependencies.runExecutable(buildResult.builtPath);
    process.exitCode = exitStatus;
  }

  if (options.watchMode) {
    startWatchMode(
      resolvedInputPath,
      options,
      config,
      dependencies,
      buildResult.modulePaths,
    );
  }
}

function buildNativeArtifact(
  cppOutputPath: string,
  executablePath: string,
  config: GrimoireConfig,
  source: string,
  inputPath: string,
  dependencies: GrimCliDependencies,
): string | undefined {
  try {
    const builtPath = dependencies.buildNativeExecutable(
      cppOutputPath,
      executablePath,
      config,
    );

    const assetBundle = dependencies.bundleAssetArchive(
      config.assetDirectory,
      resolve(dirname(builtPath), config.assetArchiveName),
    );

    console.log(`Built ${builtPath}`);

    if (assetBundle !== undefined) {
      console.log(`Bundled ${assetBundle.entryCount} assets into ${assetBundle.outputPath}`);
    }

    return builtPath;
  } catch (error) {
    if (error instanceof NativeBuildError) {
      if (error.diagnostics.length > 0) {
        printDiagnostics(error.diagnostics, source, inputPath);
      } else {
        console.error(error.message);
      }

      process.exitCode = 1;
      return undefined;
    }

    throw error;
  }
}

interface BuildIterationResult {
  readonly builtPath: string | undefined;
  readonly modulePaths: readonly string[];
}

function compileAndBuildSource(
  resolvedInputPath: string,
  options: NativeCommandOptions,
  config: GrimoireConfig,
  dependencies: GrimCliDependencies,
): BuildIterationResult {
  const source = readSource(resolvedInputPath);
  const result = compileSource(source, {
    emitCpp: true,
    sourcePath: resolvedInputPath,
    isDevMode: config.isDevMode,
  });
  printDiagnostics(result.diagnostics, source, resolvedInputPath);

  const modulePaths = collectWatchedModulePaths(resolvedInputPath, result);

  if (
    result.diagnostics.some((diagnostic) => diagnostic.severity === "error") ||
    result.cpp === undefined
  ) {
    process.exitCode = 1;
    return {
      builtPath: undefined,
      modulePaths,
    };
  }

  mkdirSync(dirname(options.cppOutputPath), { recursive: true });
  mkdirSync(dirname(options.executablePath), { recursive: true });
  mkdirSync(resolve(config.projectRoot, "build"), { recursive: true });
  writeFileSync(options.cppOutputPath, result.cpp, "utf8");
  console.log(`Wrote ${options.cppOutputPath}`);

  const builtPath = buildNativeArtifact(
    options.cppOutputPath,
    options.executablePath,
    config,
    source,
    resolvedInputPath,
    dependencies,
  );

  if (builtPath !== undefined) {
    process.exitCode = 0;
  }

  return {
    builtPath,
    modulePaths,
  };
}

function startWatchMode(
  resolvedInputPath: string,
  options: NativeCommandOptions,
  config: GrimoireConfig,
  dependencies: GrimCliDependencies,
  initialModulePaths: readonly string[],
): void {
  const watchedDirectories = new Map<string, FSWatcher>();
  let modulePaths = [...initialModulePaths];
  let rebuildTimer: NodeJS.Timeout | undefined;
  let rebuildInFlight = false;
  let rebuildQueued = false;

  const refreshWatchers = (paths: readonly string[]) => {
    const nextDirectories = new Set(paths.map((path) => dirname(path)));

    for (const [directory, watcher] of watchedDirectories.entries()) {
      if (nextDirectories.has(directory)) {
        continue;
      }

      watcher.close();
      watchedDirectories.delete(directory);
    }

    for (const directory of nextDirectories) {
      if (watchedDirectories.has(directory)) {
        continue;
      }

      const watcher = watch(directory, (_eventType, filename) => {
        if (filename === null || !String(filename).endsWith(".grim")) {
          return;
        }

        scheduleRebuild();
      });
      watchedDirectories.set(directory, watcher);
    }
  };

  const rebuild = () => {
    if (rebuildInFlight) {
      rebuildQueued = true;
      return;
    }

    rebuildInFlight = true;
    console.log("Detected Grimoire source change. Rebuilding gameplay DLL...");

    try {
      const result = compileAndBuildSource(resolvedInputPath, options, config, dependencies);
      if (result.modulePaths.length > 0) {
        modulePaths = [...result.modulePaths];
        refreshWatchers(modulePaths);
      }
    } finally {
      rebuildInFlight = false;

      if (rebuildQueued) {
        rebuildQueued = false;
        scheduleRebuild();
      }
    }
  };

  const scheduleRebuild = () => {
    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer);
    }

    rebuildTimer = setTimeout(() => {
      rebuildTimer = undefined;
      rebuild();
    }, 75);
  };

  refreshWatchers(modulePaths);
  console.log(`Watching ${modulePaths.length} Grimoire source file(s) for changes...`);
}

function collectWatchedModulePaths(
  resolvedInputPath: string,
  result: ReturnType<typeof compileSource>,
): readonly string[] {
  const moduleGraph = result.moduleGraph;

  if (moduleGraph === undefined) {
    return [resolvedInputPath];
  }

  return [...moduleGraph.units.keys()].filter((path) => path.endsWith(".grim"));
}

export function resolveCompileOptions(
  inputPath: string,
  args: readonly string[],
): CompileCommandOptions {
  const watchMode = readWatchMode(args);
  const isDevMode = readDevMode(args);

  return {
    outputPath: resolveCompileOutputPath(inputPath, args),
    buildNative: args.includes("--build"),
    isDevMode,
    watchMode,
  };
}

export function resolveNativeCommandOptions(
  inputPath: string,
  args: readonly string[],
  projectRoot = process.cwd(),
  defaultDevMode = false,
): NativeCommandOptions {
  const watchMode = readWatchMode(args);
  const devMode = readDevMode(args, defaultDevMode);
  const executablePath = resolveNativeExecutablePath(inputPath, args, projectRoot, devMode);
  const cppOutputPath = resolveNativeCppOutputPath(inputPath, args, executablePath, devMode);

  return {
    cppOutputPath,
    executablePath,
    devMode,
    watchMode,
  };
}

function resolveCompileOutputPath(inputPath: string, args: readonly string[]): string {
  const requested = readOptionValue(args, "-o", "--out");

  if (requested !== undefined) {
    return resolve(requested);
  }

  const input = parse(resolve(inputPath));
  return resolve(input.dir, `${input.name}.cpp`);
}

function resolveNativeExecutablePath(
  inputPath: string,
  args: readonly string[],
  projectRoot: string,
  devMode: boolean,
): string {
  const requested = readOptionValue(args, "-o", "--out");

  if (requested !== undefined) {
    return resolve(requested);
  }

  if (devMode) {
    return resolve(projectRoot, `build/host${nativeExecutableExtension()}`);
  }

  const input = parse(resolve(inputPath));
  return resolve(projectRoot, "build", `${input.name}${nativeExecutableExtension()}`);
}

function resolveNativeCppOutputPath(
  inputPath: string,
  args: readonly string[],
  executablePath: string,
  devMode: boolean,
): string {
  const requested = readOptionValue(args, "--cpp-out");

  if (requested !== undefined) {
    return resolve(requested);
  }

  if (devMode) {
    return resolve(dirname(executablePath), "gameplay.cpp");
  }

  const executable = parse(executablePath);
  const input = parse(resolve(inputPath));
  const baseName = executable.name.length > 0 ? executable.name : input.name;
  return resolve(executable.dir, `${baseName}.cpp`);
}

function readOptionValue(args: readonly string[], ...names: readonly string[]): string | undefined {
  const optionIndex = args.findIndex((arg) => names.includes(arg));

  if (optionIndex === -1) {
    return undefined;
  }

  return args[optionIndex + 1];
}

function readWatchMode(args: readonly string[]): boolean {
  return args.includes("--watch");
}

function readDevMode(args: readonly string[], defaultDevMode = false): boolean {
  return defaultDevMode || args.includes("--dev") || readWatchMode(args);
}

function applyBuildModeOverrides(
  config: GrimoireConfig,
  requestedDevMode: boolean,
): GrimoireConfig {
  if (config.isDevMode === requestedDevMode) {
    return config;
  }

  return {
    ...config,
    isDevMode: requestedDevMode,
  };
}

function nativeExecutableExtension(): string {
  return process.platform === "win32" ? ".exe" : "";
}

function defaultRunExecutable(executablePath: string): number {
  const result = spawnSync(resolve(executablePath), [], { stdio: "inherit" });

  if (result.error !== undefined) {
    throw result.error;
  }

  return result.status ?? 1;
}

function readSource(inputPath: string): string {
  return readFileSync(resolve(inputPath), "utf8");
}

function printDiagnostics(
  diagnostics: readonly Diagnostic[],
  sourceText: string,
  inputPath: string,
): void {
  const sourceCache = new Map<string, string>([[resolve(inputPath), sourceText]]);

  for (const diagnostic of diagnostics) {
    const resolvedFilePath = resolve(diagnostic.filePath ?? inputPath);
    console.error(
      formatDiagnostic(diagnostic, {
        filePath: resolvedFilePath,
        sourceText: readDiagnosticSource(resolvedFilePath, sourceCache),
      }),
    );
  }

  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    process.exitCode = 1;
  }
}

function readDiagnosticSource(
  filePath: string,
  sourceCache: Map<string, string>,
): string | undefined {
  const cached = sourceCache.get(filePath);

  if (cached !== undefined) {
    return cached;
  }

  if (!existsSync(filePath)) {
    return undefined;
  }

  const source = readFileSync(filePath, "utf8");
  sourceCache.set(filePath, source);
  return source;
}

function runInit(targetDir: string): void {
  const resolvedDir = resolve(targetDir);
  mkdirSync(resolve(resolvedDir, "assets"), { recursive: true });

  const configPath = resolve(resolvedDir, "grimoire.config.json");
  if (!existsSync(configPath)) {
    writeFileSync(
      configPath,
      JSON.stringify(
        {
          assetDirectory: "assets",
          assetArchiveName: "assets.grimoire",
          optimization: "-O3",
          cppStandard: "-std=c++20",
          customCompilerFlags: [],
          customLinkerFlags: [],
          dependencies: {},
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }

  const mainPath = resolve(resolvedDir, "main.grim");
  if (!existsSync(mainPath)) {
    writeFileSync(
      mainPath,
      [
        "entity Orb {",
        "  mut x: float = 640.0",
        "  mut y: float = 360.0",
        "  mut radius: float = 28.0",
        "}",
        "",
        "struct WorldEntities {",
        "  orbs: Orb[]",
        "}",
        "",
        "system GameSystem {",
        "  tick(ecs: WorldEntities) {",
        "    let dt: float = getDeltaTime()",
        "    for orb in ecs.orbs {",
        "      if keyDown(Key.LEFT) || keyDown(Key.A) { orb.x -= 280.0 * dt }",
        "      if keyDown(Key.RIGHT) || keyDown(Key.D) { orb.x += 280.0 * dt }",
        "      if keyDown(Key.UP) || keyDown(Key.W) { orb.y -= 280.0 * dt }",
        "      if keyDown(Key.DOWN) || keyDown(Key.S) { orb.y += 280.0 * dt }",
        "      if keyPressed(Key.SPACE) {",
        "        playSynth(520.0, 980.0, 0.14, 0.25, 0)",
        "      }",
        "    }",
        "  }",
        "}",
        "",
        "system DrawSystem {",
        "  tick(ecs: WorldEntities) {",
        "    drawGradientV(0.0, 0.0, screenWidth() as float, screenHeight() as float, ColorHex(\"#0B1026\"), ColorHex(\"#17113A\"))",
        "    beginBlendMode(1)",
        "    for orb in ecs.orbs {",
        "      DRAW_CIRCLE(orb.x, orb.y, orb.radius + 14.0, Color(64, 232, 255, 85))",
        "      DRAW_CIRCLE(orb.x, orb.y, orb.radius, ColorHex(\"#6CF2FF\"))",
        "    }",
        "    endBlendMode()",
        "    drawText(\"WASD move  |  SPACE synth chime\", 24, 24, 22, ColorHex(\"#FFFFFF\"))",
        "    drawFPS(24, 56)",
        "  }",
        "}",
        "",
        "window(1280, 720, \"Grimoire App\")",
        "makeResizable()",
        "setTargetFPS(60)",
        "initAudio()",
        "CLEAR(\"BLACK\")",
        "SPAWN Orb()",
        "",
      ].join("\n"),
      "utf8",
    );
  }

  const gitignorePath = resolve(resolvedDir, ".gitignore");
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, "build/\n*.exe\n*.dll\n*.grimoire\n", "utf8");
  }

  console.log(`Initialized Grimoire project in ${resolvedDir}`);
  console.log("Next steps:");
  console.log("  grim check main.grim");
  console.log("  grim run main.grim");
}

function runDoctor(): void {
  const checks: Array<{ readonly label: string; readonly ok: boolean; readonly detail: string }> = [];

  const nodeOk = Number(process.versions.node.split(".")[0] ?? "0") >= 22;
  checks.push({
    label: "Node.js (>=22)",
    ok: nodeOk,
    detail: `v${process.versions.node}`,
  });

  const probe = (cmd: string, args: readonly string[]): { ok: boolean; detail: string } => {
    const result = spawnSync(cmd, args, { encoding: "utf8" });
    if (result.error || result.status !== 0) {
      return { ok: false, detail: "not found on PATH" };
    }
    const firstLine = (result.stdout || result.stderr).split(/\r?\n/u)[0]?.trim() ?? "ok";
    return { ok: true, detail: firstLine };
  };

  checks.push({ label: "g++ (C++20)", ...probe("g++", ["--version"]) });
  checks.push({ label: "clang (optional C ABI check)", ...probe("clang", ["--version"]) });
  checks.push({ label: "blood (optional engine host)", ...probe("blood", ["--version"]) });

  const raylibHeaderCandidates = [
    "C:/msys64/mingw64/include/raylib.h",
    "/usr/include/raylib.h",
    "/usr/local/include/raylib.h",
    "/opt/homebrew/include/raylib.h",
  ];
  const foundRaylib = raylibHeaderCandidates.find((candidate) => existsSync(candidate));
  checks.push({
    label: "raylib.h",
    ok: foundRaylib !== undefined,
    detail: foundRaylib ?? "not found in default include paths (set raylibPath in grimoire.config.json)",
  });

  for (const check of checks) {
    console.log(`[${check.ok ? "ok" : "missing"}] ${check.label}: ${check.detail}`);
  }

  const requiredMissing = checks.some(
    (c) => !c.ok && !c.label.includes("optional"),
  );
  if (requiredMissing) {
    process.exitCode = 1;
  }
}

function runPkg(subcommand: string | undefined, args: readonly string[]): void {
  const projectRoot = process.cwd();
  switch (subcommand) {
    case "list": {
      const packages = listPackages({ projectRoot });
      if (packages.length === 0) {
        console.log("No packages installed.");
        return;
      }
      for (const pkg of packages) {
        console.log(`${pkg.name} (${pkg.kind}) <- ${pkg.source} [${pkg.integrity.slice(0, 19)}]`);
      }
      return;
    }
    case "add": {
      const name = args[0];
      const source = args[1];
      if (name === undefined || source === undefined) {
        throw new Error("Usage: grim pkg add <name> <local-path-or-git-url>");
      }
      const entry = addPackage({ projectRoot }, name, source);
      console.log(`Added ${entry.name} -> ${entry.installPath} (${entry.integrity.slice(0, 19)})`);
      return;
    }
    case "remove": {
      const name = args[0];
      if (name === undefined) {
        throw new Error("Usage: grim pkg remove <name>");
      }
      const removed = removePackage({ projectRoot }, name);
      console.log(removed ? `Removed package '${name}'.` : `Package '${name}' was not installed.`);
      return;
    }
    case "install": {
      const installed = installPackages({ projectRoot });
      console.log(`Installed ${installed.length} package(s) and updated grimoire.lock.json.`);
      return;
    }
    case "search": {
      const matches = searchRegistry(projectRoot, args[0] ?? "");
      if (matches.length === 0) {
        console.log("No matching packages in .grimoire/registry.json.");
        return;
      }
      for (const entry of matches) {
        console.log(`${entry.name}@${entry.version} — ${entry.description} (${entry.source})`);
      }
      return;
    }
    default:
      throw new Error("Usage: grim pkg <list|add|remove|install|search> [args]");
  }
}

function printUsage(): void {
  console.error("Usage:");
  console.error("  npm run grim -- init [directory]");
  console.error("  npm run grim -- doctor");
  console.error("  npm run grim -- pkg <list|add|remove|install>");
  console.error("  npm run grim -- scan <file.grim>");
  console.error("  npm run grim -- ast <file.grim>");
  console.error("  npm run grim -- check <file.grim>");
  console.error("  npm run grim -- compile <file.grim> [-o output] [--target cpp|blood|vm] [--checked-math] [--build] [--dev]");
  console.error("  npm run grim -- build <file.grim> [-o output.exe] [--cpp-out output.cpp] [--dev] [--watch]");
  console.error("  npm run grim -- run <file.grim> [-o output.exe] [--cpp-out output.cpp] [--dev]");
  console.error("  npm run grim -- <file.grim>  # shorthand for scan");
}

if (require.main === module) {
  main();
}
