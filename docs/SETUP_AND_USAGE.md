# Grimoire Setup And Usage

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- A C++20 compiler (`g++`, `clang++`, or MSVC) and Raylib when building native executables

## Workspace Setup

```powershell
npm install
npm run test:fast   # builds and runs all non-native compiler/CLI/LSP/bundler/example tests
npm test            # also compiles examples/games/vanguard.grim natively
npm run test:native # runs CLI tests including the native vanguard build
```

## CLI Commands

Scan tokens:

```powershell
npm run grim -- scan examples/games/test.grim
```

Print the parsed AST:

```powershell
npm run grim -- ast examples/games/test.grim
```

Run syntax and semantic checks without emitting C++:

```powershell
npm run grim -- check examples/games/vanguard.grim
```

Transpile Grimoire to C++20:

```powershell
npm run grim -- compile examples/games/vanguard.grim -o build/vanguard.cpp [--build] [--dev]
```

Build (or build and run) a native executable:

```powershell
npm run grim -- build examples/games/vanguard.grim -o build/vanguard.exe [--cpp-out build/vanguard.cpp] [--dev] [--watch]
npm run grim -- run examples/games/vanguard.grim -o build/vanguard.exe [--cpp-out build/vanguard.cpp] [--dev]
```

Bundle assets into a deterministic `GRIMPAK1` archive:

```powershell
npm run build
node tools/bundle-assets.mjs --assets assets --out build/assets.grimoire
```

## Project Configuration (`grimoire.config.json`)

`grim` searches upward from the input `.grim` file for `grimoire.config.json` (see [schemas/grimoire.config.schema.json](../schemas/grimoire.config.schema.json)):

```json
{
  "$schema": "./schemas/grimoire.config.schema.json",
  "raylibPath": "C:/raylib",
  "assetDirectory": "assets",
  "assetArchiveName": "assets.grimoire",
  "isDevMode": false,
  "optimization": "-O3",
  "cppStandard": "-std=c++20",
  "customCompilerFlags": [],
  "customLinkerFlags": []
}
```

## Compiling Generated C++ Manually

Clang or GCC:

```powershell
g++ -std=c++20 -O2 build/vanguard.cpp -lraylib -lopengl32 -lgdi32 -lwinmm -o build/vanguard.exe
```

MSVC Developer Prompt:

```powershell
cl /std:c++20 /EHsc build\vanguard.cpp
```

## Language Snapshot

- Declarations: `entity`, `component`, `system`, `prefab`, `resource`, `struct`, `enum`, `fn`, `tick`, `export`
- Composition & lifecycle: `use ComponentName`, `spawn`, `destroy`
- Bindings: `let` (immutable), `mut` (mutable), `const`, `ref`
- Types: `int`, `float`, `string`, `boolean`, `void`, arrays (`T[]`), nullables (`T?`), `Handle<Entity>`, native Raylib/stdlib types
- Drawing: `DRAW_RECT` and `DRAW_CIRCLE` accept color names/strings (`"RED"`, `BLUE`) as well as `Color` expressions (`Color(...)`, `ColorHex("#RRGGBB")`, variables of type `Color`)
- Virtual stdlib modules: `std:math`, `std:physics`, `std:data`

## Project Layout

- `src/compiler/` — lexer, AST, parser, analyzer, stdlib, C++20 transpiler, native builder, config, diagnostics, pipeline
- `src/cli/grim.ts` — command-line interface
- `src/lsp/server.ts` — Language Server Protocol implementation
- `src/runtime/` — `grimoire::Vfs` archive reader and DLL hot-reload host/API
- `src/tools/asset-bundler.ts` and `tools/bundle-assets.mjs` — `GRIMPAK1` asset packer and CLI wrapper
- `examples/games/` — checked-in `.grim` example games
- `tests/` — Node test runner suite
