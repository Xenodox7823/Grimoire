import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import {
  createDefaultGrimoireConfig,
  type GrimoireConfig,
} from "../common/config";
import {
  parseNativeCompilerDiagnostics,
  type Diagnostic,
} from "../common/diagnostics";

export type BuildCommandRunner = (command: string) => void;

export class NativeBuildError extends Error {
  constructor(
    message: string,
    public readonly diagnostics: readonly Diagnostic[] = [],
    public readonly rawOutput = "",
    public readonly command?: string,
  ) {
    super(message);
    this.name = "NativeBuildError";
  }
}

const DEFAULT_BUILD_COMMAND_RUNNER: BuildCommandRunner = (command) => {
  execSync(command, { stdio: "inherit" });
};

export function buildExecutable(
  cppPath: string,
  outPath: string,
  config: GrimoireConfig,
  runCommand: BuildCommandRunner = DEFAULT_BUILD_COMMAND_RUNNER,
): string {
  const resolvedCppPath = resolve(cppPath);
  const resolvedOutPath = resolve(outPath);
  const commands = createBuildCommands(resolvedCppPath, resolvedOutPath, config);

  try {
    mkdirSync(dirname(resolvedOutPath), { recursive: true });

    for (const command of commands) {
      runCommand(command);
    }

    return resolvedOutPath;
  } catch (error) {
    const rawOutput = extractRawOutput(error);
    const diagnostics = tryMapDiagnostics(resolvedCppPath, rawOutput);

    if (diagnostics.length > 0) {
      throw new NativeBuildError(
        "Native build failed while compiling generated C++.",
        diagnostics,
        rawOutput,
        commands[commands.length - 1],
      );
    }

    throw new NativeBuildError(
      buildFailureMessage(error),
      [],
      rawOutput,
      commands[commands.length - 1],
    );
  }
}

export function createBuildCommand(
  cppPath: string,
  outPath: string,
  config: GrimoireConfig,
): string {
  return createBuildCommands(cppPath, outPath, config)[0] ?? "";
}

function createBuildCommands(
  cppPath: string,
  outPath: string,
  config: GrimoireConfig,
): readonly string[] {
  if (config.isDevMode) {
    return createDevelopmentBuildCommands(cppPath, outPath, config);
  }

  return [createStandaloneBuildCommand(cppPath, outPath, config)];
}

function createStandaloneBuildCommand(
  cppPath: string,
  outPath: string,
  config: GrimoireConfig,
): string {
  const grimoireRuntimeFlags = createGrimoireRuntimeFlags();
  const args = [
    "g++",
    config.cppStandard,
    config.optimization,
    ...config.customCompilerFlags,
    ...grimoireRuntimeFlags,
    ...createRaylibSearchFlags(config.raylibPath),
    cppPath,
    resolveGrimoireSourceFile("runtime", "grimoire_vfs.cpp"),
    "-o",
    outPath,
    ...resolvePlatformRaylibLinkerFlags(),
    ...config.customLinkerFlags,
  ];

  return args.map(quoteCommandPart).join(" ");
}

function createDevelopmentBuildCommands(
  cppPath: string,
  outPath: string,
  config: GrimoireConfig,
): readonly string[] {
  const commands: string[] = [];
  const hostCommand = createHotReloadHostBuildCommand(outPath, config);
  const gameplayLibraryPath = resolveDevelopmentGameplayLibraryPath(config.projectRoot);

  if (shouldBuildHotReloadHost(outPath)) {
    commands.push(hostCommand);
  }

  mkdirSync(dirname(gameplayLibraryPath), { recursive: true });
  commands.push(createHotReloadGameplayBuildCommand(cppPath, gameplayLibraryPath, config));
  return commands;
}

export function defaultExecutablePath(cppPath: string): string {
  const input = parse(resolve(cppPath));
  return resolve(input.dir, `${input.name}${nativeExecutableExtension()}`);
}

export class Builder {
  private readonly config: GrimoireConfig;

  private readonly runCommand: BuildCommandRunner;

  constructor(
    private readonly inputFilePath: string,
    configOrRunCommand: GrimoireConfig | BuildCommandRunner = createDefaultGrimoireConfig(
      process.cwd(),
    ),
    runCommand: BuildCommandRunner = DEFAULT_BUILD_COMMAND_RUNNER,
  ) {
    if (typeof configOrRunCommand === "function") {
      this.config = createDefaultGrimoireConfig(process.cwd());
      this.runCommand = configOrRunCommand;
      return;
    }

    this.config = configOrRunCommand;
    this.runCommand = runCommand;
  }

  public build(outputFilePath = defaultExecutablePath(this.inputFilePath)): string {
    return buildExecutable(
      this.inputFilePath,
      outputFilePath,
      this.config,
      this.runCommand,
    );
  }
}

function createRaylibSearchFlags(raylibPath: string | undefined): readonly string[] {
  if (raylibPath === undefined || raylibPath.trim().length === 0) {
    return [];
  }

  const resolvedRaylibPath = resolve(raylibPath);
  const includeDirs = collectExistingDirectories([
    resolvedRaylibPath,
    resolve(resolvedRaylibPath, "include"),
    resolve(resolvedRaylibPath, "src"),
  ]);
  const libraryDirs = collectExistingDirectories([
    resolvedRaylibPath,
    resolve(resolvedRaylibPath, "lib"),
    resolve(resolvedRaylibPath, "libs"),
    resolve(resolvedRaylibPath, "build"),
    resolve(resolvedRaylibPath, "build", "raylib"),
    resolve(resolvedRaylibPath, "src"),
  ]);

  return [
    ...includeDirs.flatMap((directory) => ["-I", directory]),
    ...libraryDirs.flatMap((directory) => ["-L", directory]),
  ];
}

function createGrimoireRuntimeFlags(): readonly string[] {
  const sourceRoot = resolveGrimoireSourceDirectory();
  const runtimeDirectory = resolveGrimoireSourceFile("runtime");
  const runtimeSourcePath = resolveGrimoireSourceFile("runtime", "grimoire_vfs.cpp");
  const runtimeHeaderPath = resolveGrimoireSourceFile("runtime", "grimoire_vfs.hpp");
  const hotReloadHeaderPath = resolveGrimoireSourceFile(
    "runtime",
    "hot_reload",
    "grimoire_game_api.hpp",
  );

  if (
    !existsSync(sourceRoot) ||
    !existsSync(runtimeDirectory) ||
    !existsSync(runtimeSourcePath) ||
    !existsSync(runtimeHeaderPath) ||
    !existsSync(hotReloadHeaderPath)
  ) {
    throw new Error(
      `Unable to locate the Grimoire runtime VFS sources under '${runtimeDirectory}'.`,
    );
  }

  return ["-I", sourceRoot, "-I", runtimeDirectory];
}

function createHotReloadHostBuildCommand(
  outPath: string,
  config: GrimoireConfig,
): string {
  const hostSourcePath = resolveGrimoireSourceFile("runtime", "hot_reload", "main.cpp");
  const runtimeSourcePath = resolveGrimoireSourceFile("runtime", "grimoire_vfs.cpp");

  ensureRequiredRuntimeFiles(hostSourcePath, runtimeSourcePath);

  const args = [
    "g++",
    config.cppStandard,
    config.optimization,
    ...config.customCompilerFlags,
    ...createGrimoireRuntimeFlags(),
    ...createRaylibSearchFlags(config.raylibPath),
    hostSourcePath,
    runtimeSourcePath,
    "-o",
    outPath,
    ...resolvePlatformRaylibLinkerFlags(),
    ...config.customLinkerFlags,
  ];

  return args.map(quoteCommandPart).join(" ");
}

function createHotReloadGameplayBuildCommand(
  cppPath: string,
  gameplayLibraryPath: string,
  config: GrimoireConfig,
): string {
  const sharedLibraryFlags = resolvePlatformSharedLibraryFlags();
  const args = [
    "g++",
    config.cppStandard,
    config.optimization,
    ...sharedLibraryFlags,
    ...config.customCompilerFlags,
    ...createGrimoireRuntimeFlags(),
    ...createRaylibSearchFlags(config.raylibPath),
    cppPath,
    "-o",
    gameplayLibraryPath,
    ...resolvePlatformRaylibLinkerFlags(),
    ...config.customLinkerFlags,
  ];

  return args.map(quoteCommandPart).join(" ");
}

function shouldBuildHotReloadHost(hostOutPath: string): boolean {
  if (!existsSync(hostOutPath)) {
    return true;
  }

  const hostTimestamp = statSync(hostOutPath).mtimeMs;
  const hotReloadSources = [
    resolveGrimoireSourceFile("runtime", "hot_reload", "main.cpp"),
    resolveGrimoireSourceFile("runtime", "hot_reload", "grimoire_game_api.hpp"),
    resolveGrimoireSourceFile("runtime", "grimoire_vfs.cpp"),
    resolveGrimoireSourceFile("runtime", "grimoire_vfs.hpp"),
  ];

  return hotReloadSources.some((filePath) =>
    existsSync(filePath) && statSync(filePath).mtimeMs > hostTimestamp,
  );
}

function resolveDevelopmentGameplayLibraryPath(projectRoot: string): string {
  return resolve(projectRoot, "build", developmentGameplayLibraryName());
}

function developmentGameplayLibraryName(): string {
  switch (process.platform) {
    case "win32":
      return "grimoire_gameplay.dll";
    case "darwin":
      return "libgrimoire_gameplay.dylib";
    default:
      return "libgrimoire_gameplay.so";
  }
}

function resolvePlatformSharedLibraryFlags(): readonly string[] {
  switch (process.platform) {
    case "win32":
      return ["-shared"];
    case "darwin":
      return ["-shared", "-fPIC"];
    default:
      return ["-shared", "-fPIC"];
  }
}

function ensureRequiredRuntimeFiles(...filePaths: readonly string[]): void {
  const missingFile = filePaths.find((filePath) => !existsSync(filePath));

  if (missingFile !== undefined) {
    throw new Error(`Unable to locate the Grimoire runtime source '${missingFile}'.`);
  }
}

function resolveGrimoireSourceDirectory(): string {
  return resolve(__dirname, "../../../../src");
}

function resolveGrimoireSourceFile(...segments: readonly string[]): string {
  return resolve(resolveGrimoireSourceDirectory(), ...segments);
}

function collectExistingDirectories(candidates: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const resolved: string[] = [];

  for (const candidate of candidates) {
    if (!existsSync(candidate) || seen.has(candidate)) {
      continue;
    }

    seen.add(candidate);
    resolved.push(candidate);
  }

  return resolved;
}

function resolvePlatformRaylibLinkerFlags(): readonly string[] {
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

function nativeExecutableExtension(): string {
  return process.platform === "win32" ? ".exe" : "";
}

function tryMapDiagnostics(cppPath: string, rawOutput: string): readonly Diagnostic[] {
  if (rawOutput.length === 0) {
    return [];
  }

  try {
    const generatedSource = readFileSync(cppPath, "utf8");
    return parseNativeCompilerDiagnostics(rawOutput, generatedSource);
  } catch {
    return [];
  }
}

function extractRawOutput(error: unknown): string {
  if (error instanceof NativeBuildError) {
    return error.rawOutput;
  }

  if (error !== null && typeof error === "object") {
    const stderr = "stderr" in error ? error.stderr : undefined;
    const stdout = "stdout" in error ? error.stdout : undefined;
    const stderrText = bufferLikeToString(stderr);
    const stdoutText = bufferLikeToString(stdout);
    return [stderrText, stdoutText].filter((value) => value.length > 0).join("\n");
  }

  return "";
}

function bufferLikeToString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (Buffer.isBuffer(value)) {
    return value.toString("utf8");
  }

  return "";
}

function buildFailureMessage(error: unknown): string {
  const details = error instanceof Error ? error.message : String(error);

  if (details.length === 0 || /Command failed:/u.test(details)) {
    return "Native build failed. See the compiler output above for details.";
  }

  return `Native build failed. ${details}`;
}

function quoteCommandPart(part: string): string {
  if (/^[A-Za-z0-9_./:=+-]+$/u.test(part)) {
    return part;
  }

  return `"${part.replace(/"/gu, '\\"')}"`;
}
