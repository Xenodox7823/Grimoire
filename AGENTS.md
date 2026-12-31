# AGENTS.md

Guidelines for coding agents working in the **Grimoire** repository.

## Overview

Grimoire is a game-development programming language with ECS-oriented syntax that transpiles to **C++20** with **Raylib** bindings. The compiler, CLI, LSP server, and asset bundler are written in strict TypeScript (Node.js CommonJS, ES2022); the runtime scaffolds (`grimoire::Vfs` and DLL hot-reload host/API) are written in C++.

For multi-step Grimoire workflows (compiler changes, writing `.grim` scripts, native builds, asset bundling, and verification), see [.agents/skills/grimoire/SKILL.md](.agents/skills/grimoire/SKILL.md).

## Repository Layout

- `src/compiler/` — Core compiler pipeline exported from `src/compiler/index.ts`
  - `frontend/lexer/` — `token.ts`, `scanner.ts` (keywords, literals, operators, comments)
  - `frontend/ast/` — `expr.ts`, `stmt.ts`, `ast-printer.ts`
  - `frontend/parser/` — `parser.ts` (recursive descent with panic-mode recovery)
  - `analysis/` — `types.ts`, `environment.ts`, `analyzer.ts` (scoped symbol resolution, type checking, ECS/module/generic validation)
  - `stdlib/` — Virtual stdlib modules: `std:math`, `std:physics`, `std:data`
  - `backend/cpp/` — `bindings.ts` (native Raylib/stdlib bindings), `generator.ts` (C++20 transpiler)
  - `backend/builder.ts` — Invokes the native C++ compiler and maps errors back to diagnostics
  - `common/` — `config.ts` (`grimoire.config.json` loader), `diagnostics.ts`
  - `pipeline/compiler.ts` — Module import-graph loading and end-to-end compilation
- `src/cli/grim.ts` — `grim` CLI (`scan`, `ast`, `check`, `compile`, `build`, `run`)
- `src/lsp/server.ts` — Language Server Protocol implementation (diagnostics, completions, hover)
- `src/runtime/` — Native C++ runtime scaffolds
  - `grimoire_vfs.hpp`, `grimoire_vfs.cpp` — `GRIMPAK1` asset archive reader
  - `hot_reload/` — `grimoire_game_api.hpp`, `main.cpp`, `gameplay_dll.cpp` (shadow-copied DLL host/ABI)
- `src/tools/asset-bundler.ts` — Library implementation of deterministic `.grimoire` asset bundling
- `tools/bundle-assets.mjs` — Standalone CLI wrapper for asset bundling
- `schemas/package.schema.json` — Local JSON schema referenced by `package.json`
- `examples/games/` — Example `.grim` games (`test.grim`, `game.grim`, `vanguard.grim`, `prism_rift.grim`)
- `tests/` — Node test runner suite (`npm test` executes `dist/tests/run-tests.js`)
- `docs/` — Setup, asset bundler/VFS, and DLL hot-reload architecture docs

## Build, Test, and CLI Commands

```powershell
npm install
npm run build   # tsc -p tsconfig.json -> dist/
npm test        # builds and runs dist/tests/run-tests.js
```

Run the `grim` CLI:

```powershell
npm run grim -- scan examples/games/test.grim
npm run grim -- ast examples/games/test.grim
npm run grim -- check examples/games/vanguard.grim
npm run grim -- compile examples/games/vanguard.grim -o build/vanguard.cpp [--build] [--dev]
npm run grim -- build examples/games/vanguard.grim -o build/vanguard.exe [--cpp-out build/vanguard.cpp] [--dev] [--watch]
npm run grim -- run examples/games/vanguard.grim -o build/vanguard.exe [--cpp-out build/vanguard.cpp] [--dev]
```

Bundle assets directly:

```powershell
node tools/bundle-assets.mjs --assets assets --out build/assets.grimoire
```

## TypeScript & Compiler Conventions

- **Strict compiler settings** (`tsconfig.json`): `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `esModuleInterop: false`, `forceConsistentCasingInFileNames: true`, `target: "ES2022"`, `module: "CommonJS"`.
- **Keep pipeline layers decoupled**:
  - Frontend produces tokens/AST/parse diagnostics without semantic side effects.
  - Analysis resolves types/symbols and records `nodeTypes` without emitting C++.
  - Codegen emits C++20 from analyzed ASTs and `bindings.ts` definitions.
  - Whenever adding a language construct or native binding, update all affected stages in lockstep:
    `token.ts` → `scanner.ts` → `expr.ts`/`stmt.ts`/`ast-printer.ts` → `parser.ts` → `types.ts`/`analyzer.ts` (and `stdlib/index.ts` if virtual module) → `bindings.ts`/`generator.ts` → `tests/`.
- **Error mapping**: Keep diagnostics structured with source file paths and 1-based line/column positions (`src/compiler/common/diagnostics.ts`). The LSP (`src/lsp/server.ts`) converts these to 0-based ranges.
- **Explicit exports**: Module imports require explicit `export` on imported declarations in `.grim` files.
- **Stdlib modules**: Virtual modules are registered in `src/compiler/stdlib/index.ts` (`std:math`, `std:physics`, `std:data`) and paired with native C++ codegen/bindings.
- **Config handling**: `grimoire.config.json` is discovered upward from the input path via `loadGrimoireConfig` in `src/compiler/common/config.ts` (defaults: `-std=c++20`, `-O3`, `assets`, `assets.grimoire`).
- **Node built-ins**: Use `node:`-prefixed imports (e.g., `node:fs`, `node:path`, `node:assert/strict`, `node:test`).
- **Shell note**: On Windows PowerShell 5.1, avoid POSIX-only syntax or `&&` chaining.

## Runtime & Asset Guardrails

- **VFS archive format** (`GRIMPAK1`, version `1`, 32-byte little-endian header): Do not change the binary layout in `src/tools/asset-bundler.ts` / `tools/bundle-assets.mjs` without updating `src/runtime/grimoire_vfs.hpp` / `.cpp` and `tests/tools/bundle-assets.test.ts` together.
- **Hot-reload ABI** (`src/runtime/hot_reload/grimoire_game_api.hpp`): Persistent state (`World`/ECS registry, `Vfs`, save data, `persistentStorage`) must stay host-owned, never stored as DLL globals. Bump/validate `apiVersion` on ABI changes.

## Git Hygiene

Never commit generated or local artifacts:
- `node_modules/`, `dist/`, `build/`
- Native binaries and build artifacts (`*.exe`, `*.dll`, `*.so`, `*.dylib`, `*.o`, `*.obj`, `*.wasm`)
- Save files and data packs (`*.save`, `*.dat`, `*.pak`, `*.grimoire`)
- Generated transpiled outputs (`examples/games/*.cpp`)
- Local backup archives (`*.zip`)

## Known Repository State

- `examples/games/prism_rift.grim` is currently incomplete/WIP: `examples/games/prism_rift/systems.grim` is missing and `prism_rift` contains unresolved `DRAW_RECT`/`DRAW_CIRCLE` parse errors, causing the `all checked-in v2 Grimoire examples compile cleanly` test in `tests/compiler/examples.test.ts` to fail while all other tests pass (63/64).
- `docs/SETUP_AND_USAGE.md` and `README.md` still mention `examples/combat.grim`, which is not present in this repository. Use `examples/games/test.grim`, `examples/games/game.grim`, or `examples/games/vanguard.grim` for quick checks.
