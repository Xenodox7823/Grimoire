# Compiler Pipeline Modification Checklist

When adding or changing a keyword, AST node, type, syntax form, or native binding, update layers in lockstep:

1. **Tokens & Lexer**: `src/compiler/frontend/lexer/token.ts` and `scanner.ts`
2. **AST**: `src/compiler/frontend/ast/expr.ts`, `stmt.ts`, and `ast-printer.ts`
3. **Parser**: `src/compiler/frontend/parser/parser.ts` (keep panic-mode recovery working)
4. **Module graph (if AST traversal needs new child expressions)**: `src/compiler/pipeline/compiler.ts`
5. **Types & Stdlib**: `src/compiler/analysis/types.ts` (including `BUILTIN_NATIVE_TYPES` when adding a user-annotatable native type) and `src/compiler/stdlib/index.ts`
6. **Semantic Analysis**: `src/compiler/analysis/analyzer.ts` and `environment.ts`
7. **C++20 Codegen / Bindings**: `src/compiler/backend/cpp/bindings.ts` and `generator.ts` (including `collectNativeIncludesFromStatement` / `emitStatement`)
8. **LSP (if keywords or stdlib changed)**: `src/lsp/server.ts`
9. **Tests**: add focused tests under `tests/` and wire any new test file into `tests/run-tests.ts`

## Strict TypeScript Rules (`tsconfig.json`)

- `strict: true`
- `noUncheckedIndexedAccess: true` — guard array/record indexing
- `exactOptionalPropertyTypes: true` — annotate optional fields as `| undefined` when passing `undefined`
- `esModuleInterop: false` — use standard ESM/CommonJS imports
- `forceConsistentCasingInFileNames: true`
- Node built-ins use `node:` prefixes (`node:fs`, `node:path`, `node:assert/strict`, `node:test`)
