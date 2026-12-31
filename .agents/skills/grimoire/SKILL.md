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

## 1. Verify Environment and Baseline

Run from the repository root:

```powershell
npm test
```

- `npm run build` runs `tsc -p tsconfig.json` into `dist/`.
- `npm test` runs `npm run build` followed by `node dist/tests/run-tests.js` (Node's built-in test runner).
- If you only need to check a single compiler stage or test file after building, run the compiled test file directly with `node dist/tests/<path>.test.js`.

## 2. Inspect, Check, and Build `.grim` Files

Use the `grim` CLI (`src/cli/grim.ts`):

- **Tokens**: `npm run grim -- scan <file.grim>`
- **AST**: `npm run grim -- ast <file.grim>`
- **Type & semantic check**: `npm run grim -- check <file.grim>`
- **Emit C++**: `npm run grim -- compile <file.grim> -o build/<name>.cpp`
- **Build native executable**: `npm run grim -- build <file.grim> -o build/<name>.exe [--cpp-out build/<name>.cpp] [--dev] [--watch]`
- **Build and run**: `npm run grim -- run <file.grim> -o build/<name>.exe`

Known working example entrypoints:
- `examples/games/test.grim`
- `examples/games/game.grim`
- `examples/games/vanguard.grim` (multi-module flagship; native build is covered in `tests/cli/grim.test.ts`)

## 3. Writing Grimoire (`.grim`) Code

Key language constructs supported by the compiler:

- **Declarations**: `entity`, `component`, `system`, `prefab`, `resource`, `struct`, `enum`, `fn`, `tick`, `export`
- **Composition**: `use ComponentName` inside entities; `spawn` / `destroy` for lifecycle
- **Mutability & refs**: `let` (immutable), `mut` (mutable), `const`, `ref`
- **Types**: `int`, `float`, `string`, `boolean`, `void`, arrays (`T[]`), nullables (`T?`), `Handle<Entity>`, generic type parameters
- **Control flow**: `if` / `else if` / `else`, `while`, `for item in array`, `return`
- **Concurrency & RNG**: `async` / `await`, `ROLL(count, sides)`
- **Modules**: Relative imports require explicit `export` on target symbols:
  ```grim
  import { Vector3 } from "std:math"
  import { Pose2D, Velocity } from "./world.grim"
  ```
- **Virtual stdlib modules** (`src/compiler/stdlib/index.ts`):
  - `std:math` — `Vector2`, `Vector3`, `Matrix4x4`, `lerp`, `normalize`, `dot`, `cross`
  - `std:physics` — `CheckCollision`, `CircleOverlap`, `Raycast3D`
  - `std:data` — `JsonValue`, `FileTextBuffer`, `parseJson`, `jsonGet`, `jsonAt`, `jsonHas`, `jsonSize`, `jsonKind`, `jsonString`, `jsonFloat`, `jsonInt`, `jsonBool`, `fileTextToString`
- **Window & drawing**: `window(w, h, "Title")`, `makeResizable()`, `setTargetFPS(60)`, `CLEAR("BLACK")`, `DRAW_RECT(...)`, `DRAW_CIRCLE(...)`, Raylib bindings in `src/compiler/backend/cpp/bindings.ts`

## 4. Extending the Compiler Pipeline

When adding a keyword, syntax form, type, or native binding, update stages in order so frontend, analysis, codegen, and LSP stay consistent:

1. **Tokens & Lexer**: `src/compiler/frontend/lexer/token.ts` and `scanner.ts`
2. **AST**: `src/compiler/frontend/ast/expr.ts`, `stmt.ts`, `ast-printer.ts`
3. **Parser**: `src/compiler/frontend/parser/parser.ts` (preserve panic-mode recovery)
4. **Types & Stdlib**: `src/compiler/analysis/types.ts`, `src/compiler/stdlib/index.ts` (for virtual modules)
5. **Semantic Analysis**: `src/compiler/analysis/analyzer.ts` and `environment.ts`
6. **C++20 Codegen / Bindings**: `src/compiler/backend/cpp/bindings.ts` and `generator.ts`
7. **LSP (if keywords/stdlib changed)**: `src/lsp/server.ts`
8. **Module graph (if import/export semantics changed)**: `src/compiler/pipeline/compiler.ts`
9. **Tests**: Add focused tests in `tests/` and wire any new test file into `tests/run-tests.ts`

Respect strict TypeScript rules in `tsconfig.json`:
- Guard array/record indexing (`noUncheckedIndexedAccess: true`)
- Handle optional properties explicitly (`exactOptionalPropertyTypes: true`)
- Use namespace/named imports matching `esModuleInterop: false`

## 5. Working with Assets, VFS, and Hot Reload

- **Asset bundling** (`src/tools/asset-bundler.ts`, `tools/bundle-assets.mjs`):
  - Produces a deterministic `GRIMPAK1` archive (32-byte little-endian header + sorted index + payload).
  - Run manually with `node tools/bundle-assets.mjs --assets <dir> --out build/assets.grimoire`.
  - Keep binary layout changes synced with `src/runtime/grimoire_vfs.hpp`, `src/runtime/grimoire_vfs.cpp`, and `tests/tools/bundle-assets.test.ts`.
  - Reference: [docs/ASSET_BUNDLER_AND_VFS.md](../../../docs/ASSET_BUNDLER_AND_VFS.md).
- **DLL Hot Reload** (`src/runtime/hot_reload/`):
  - Host (`main.cpp`) owns window, ECS `World`, `Vfs`, and `persistentStorage`; gameplay DLL (`gameplay_dll.cpp`) exports `GrimoireGetGameApi` with `GameInit`, `GameUpdate`, `GameUnload`.
  - Never introduce persistent globals inside the gameplay DLL; shadow-copying prevents Windows file locks during recompilation.
  - Reference: [docs/DLL_HOT_RELOAD_ARCHITECTURE.md](../../../docs/DLL_HOT_RELOAD_ARCHITECTURE.md).

## 6. Validation Checklist

Before finishing any change:

1. Run `npm run build` and confirm zero TypeScript errors.
2. Run `npm test` (or targeted `dist/tests/*.test.js` suites) and verify your change passes.
   - Note: `tests/compiler/examples.test.ts` currently fails on WIP `examples/games/prism_rift.grim` (missing `prism_rift/systems.grim` and parse errors); do not conflate that pre-existing failure with new regressions.
3. For `.grim` or codegen changes, run `npm run grim -- check <file.grim>` and inspect the generated C++ with `npm run grim -- compile <file.grim> -o build/<name>.cpp`.
4. Confirm `git status` does not stage generated outputs (`dist/`, `build/`, `*.exe`, `*.save`, `*.grimoire`, `examples/games/*.cpp`, `*.zip`).
