---
name: grimoire
description: >-
  Work effectively in the Grimoire programming language and compiler repository:
  compile, inspect, and test `.grim` game scripts, extend the TypeScript lexer/parser/analyzer/C++20
  transpiler and stdlib, work with the Raylib bindings, LSP server, GRIMPAK1 asset bundler/VFS,
  and DLL hot-reload runtime. Use when modifying `src/`, `tests/`, `tools/`, or `.grim` files in
  this repository.
---

# Grimoire Development Skill

Use this runbook when working on the Grimoire compiler, runtime, tooling, or `.grim` example games.

## Reference Guides (Load Only When Needed)

- Language syntax, ECS model, types, and modules: [references/language.md](./references/language.md)
- Virtual stdlib modules and Raylib bindings: [references/stdlib-and-bindings.md](./references/stdlib-and-bindings.md)
- Stage-by-stage compiler modification checklist: [references/compiler-pipeline.md](./references/compiler-pipeline.md)

## 1. Verify Environment and Baseline

Run from the repository root:

```powershell
npm run test:fast   # builds + runs all non-native tests (<1s)
npm test            # builds + full suite including native vanguard compilation
npm run test:native # builds + CLI suite including native vanguard compilation
```

Run a single compiled test file after `npm run build` with `node dist/tests/<path>.test.js`.

## 2. Inspect, Check, and Build `.grim` Files

Use the `grim` CLI (`src/cli/grim.ts`):

- `npm run grim -- scan <file.grim>` — token stream
- `npm run grim -- ast <file.grim>` — parsed AST JSON
- `npm run grim -- check <file.grim>` — syntax + semantic check
- `npm run grim -- compile <file.grim> -o build/<name>.cpp [--build] [--dev]` — emit C++20
- `npm run grim -- build <file.grim> -o build/<name>.exe [--cpp-out build/<name>.cpp] [--dev] [--watch]`
- `npm run grim -- run <file.grim> -o build/<name>.exe`

Checked-in entrypoints: `examples/games/test.grim`, `examples/games/game.grim`, `examples/games/vanguard.grim`, `examples/games/prism_rift.grim`.

## 3. Working with Assets, VFS, and Hot Reload

- **Asset bundling** (`src/tools/asset-bundler.ts`, CLI wrapper `tools/bundle-assets.mjs`):
  - Single implementation in `src/tools/asset-bundler.ts`; `tools/bundle-assets.mjs` loads `dist/src/tools/asset-bundler.js`, so run `npm run build` first.
  - Run with `node tools/bundle-assets.mjs --assets <dir> --out build/assets.grimoire`.
  - Keep `GRIMPAK1` binary layout changes synced with `src/runtime/grimoire_vfs.hpp`, `src/runtime/grimoire_vfs.cpp`, and `tests/tools/bundle-assets.test.ts`.
  - Architecture doc: [docs/ASSET_BUNDLER_AND_VFS.md](../../../docs/ASSET_BUNDLER_AND_VFS.md).
- **DLL Hot Reload** (`src/runtime/hot_reload/`):
  - Host (`main.cpp`) owns window, ECS `World`, `Vfs`, and `persistentStorage`; gameplay DLL (`gameplay_dll.cpp`) exports `GrimoireGetGameApi`.
  - Never store persistent gameplay state in DLL globals.
  - Architecture doc: [docs/DLL_HOT_RELOAD_ARCHITECTURE.md](../../../docs/DLL_HOT_RELOAD_ARCHITECTURE.md).

## 4. Validation Checklist

1. Run `npm run test:fast` after compiler, tooling, test, or `.grim` changes.
2. Run `npm test` when touching native build logic (`builder.ts`), C++ codegen (`generator.ts`/`bindings.ts`), or `examples/games/vanguard*`.
3. For `.grim` or codegen changes, inspect diagnostics via `npm run grim -- check <file.grim>` and generated C++ via `npm run grim -- compile <file.grim> -o build/<name>.cpp`.
4. Confirm `git status` does not include generated artifacts (`dist/`, `build/`, `*.exe`, `*.save`, `*.grimoire`, `examples/games/*.cpp`, `*.zip`).
