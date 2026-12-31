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
- `src/lsp/server.ts` — Language Server Protocol implementation (diagnostics, completions, hover; optional peer deps `vscode-languageserver` and `vscode-languageserver-textdocument`)
- `src/runtime/` — Native C++ runtime scaffolds (`grimoire_vfs.*` and `hot_reload/*`)
- `src/tools/asset-bundler.ts` — Canonical implementation of deterministic `.grimoire` asset bundling
- `tools/bundle-assets.mjs` — Thin CLI wrapper delegating to `dist/src/tools/asset-bundler.js`
- `schemas/` — Local JSON schemas (`package.schema.json`, `grimoire.config.schema.json`)
- `examples/games/` — Example `.grim` games (`test.grim`, `game.grim`, `vanguard.grim`, `prism_rift.grim`)
- `tests/` — Node test runner suite (`dist/tests/run-tests.js`)
- `.github/workflows/ci.yml` — Cross-platform CI (`ubuntu-latest`, `windows-latest`) running `npm run test:fast`
- `docs/` — Setup, asset bundler/VFS, and DLL hot-reload architecture docs

## Build, Test, and CLI Commands

```powershell
npm install
npm run build        # tsc -p tsconfig.json -> dist/
npm run test:fast    # builds and runs non-native tests (used in CI)
npm test             # builds and runs full suite including native vanguard build
npm run test:native  # builds and runs CLI tests including native vanguard build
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

Bundle assets directly (requires `npm run build` first):

```powershell
node tools/bundle-assets.mjs --assets assets --out build/assets.grimoire
```

## TypeScript & Compiler Conventions

- **Strict compiler settings** (`tsconfig.json`): `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `esModuleInterop: false`, `forceConsistentCasingInFileNames: true`, `target: "ES2022"`, `module: "CommonJS"`.
- **Keep pipeline layers decoupled**: frontend produces tokens/AST/parse diagnostics; analysis resolves types/symbols and records `nodeTypes`; codegen emits C++20 from analyzed ASTs and `bindings.ts`. See [.agents/skills/grimoire/references/compiler-pipeline.md](.agents/skills/grimoire/references/compiler-pipeline.md).
- **Error mapping**: Keep diagnostics structured with source file paths and 1-based line/column positions (`src/compiler/common/diagnostics.ts`). The LSP (`src/lsp/server.ts`) converts these to 0-based ranges.
- **Explicit exports**: Module imports require explicit `export` on imported declarations in `.grim` files.
- **Config handling**: `grimoire.config.json` is discovered upward from the input path via `loadGrimoireConfig` in `src/compiler/common/config.ts` (defaults: `-std=c++20`, `-O3`, `assets`, `assets.grimoire`).
- **Node built-ins**: Use `node:`-prefixed imports (e.g., `node:fs`, `node:path`, `node:assert/strict`, `node:test`).
- **Shell note**: On Windows PowerShell 5.1, avoid POSIX-only syntax or `&&` chaining.

## Runtime & Asset Guardrails

- **VFS archive format** (`GRIMPAK1`, version `1`, 32-byte little-endian header): Keep `src/tools/asset-bundler.ts`, `src/runtime/grimoire_vfs.hpp`/`.cpp`, and `tests/tools/bundle-assets.test.ts` in sync. `tools/bundle-assets.mjs` delegates directly to the compiled `src/tools/asset-bundler.js`.
- **Hot-reload ABI** (`src/runtime/hot_reload/grimoire_game_api.hpp`): Persistent state (`World`/ECS registry, `Vfs`, save data, `persistentStorage`) must stay host-owned, never stored as DLL globals. Bump/validate `apiVersion` on ABI changes.

## Git Hygiene

Never commit generated or local artifacts:
- `node_modules/`, `dist/`, `build/`
- Native binaries and build artifacts (`*.exe`, `*.dll`, `*.so`, `*.dylib`, `*.o`, `*.obj`, `*.wasm`)
- Save files and data packs (`*.save`, `*.dat`, `*.pak`, `*.grimoire`)
- Generated transpiled outputs (`examples/games/*.cpp`)
- Local backup archives (`*.zip`)
