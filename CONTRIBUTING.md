# Contributing to Grimoire

Thank you for your interest in contributing to **Grimoire**! Whether you are reporting a bug, improving documentation, adding a Raylib binding, or extending the compiler pipeline, contributions are welcome.

By participating in this project, you agree to abide by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting Started

### Prerequisites

- **Node.js** 22+ and **npm** 10+
- Optional (for native game compilation): a **C++20** compiler (`g++`, `clang++`, or MSVC) and **Raylib**

### Setup

```sh
git clone https://github.com/Xenodox7823/Grimoire.git
cd Grimoire
npm install
npm run test:fast
```

- `npm run build` — compiles TypeScript (`src/` and `tests/`) into `dist/`
- `npm run test:fast` — runs all non-native tests (same check run in CI on Linux and Windows)
- `npm test` — runs the full test suite including the native `vanguard` executable build
- `npm run test:native` — runs CLI tests including the native `vanguard` build

## Making Changes

1. Create a feature branch from `main`:
   ```sh
   git checkout -b feat/your-topic
   ```
2. Follow the repository conventions:
   - Keep TypeScript compatible with strict settings in `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `esModuleInterop: false`).
   - Use `node:`-prefixed imports for Node built-ins (e.g., `node:fs`, `node:path`).
   - Keep compiler stages decoupled: frontend (`lexer`/`ast`/`parser`), semantic `analysis`, `stdlib`, C++20 `backend`, and `pipeline`. See [AGENTS.md](AGENTS.md) and [.agents/skills/grimoire/references/compiler-pipeline.md](.agents/skills/grimoire/references/compiler-pipeline.md).
   - Keep `GRIMPAK1` binary format changes synced across `src/tools/asset-bundler.ts`, `src/runtime/grimoire_vfs.hpp`/`.cpp`, and `tests/tools/bundle-assets.test.ts`.
   - Never store persistent state as DLL globals in `src/runtime/hot_reload/`.
3. Add or update tests under `tests/` and wire any new test file into `tests/run-tests.ts`.
4. Use [Conventional Commits](https://www.conventionalcommits.org/) (e.g., `feat(compiler): ...`, `fix(parser): ...`, `docs: ...`, `test: ...`).

## Before Opening a Pull Request

- `npm run test:fast` passes locally.
- If you changed native build logic, C++ codegen, bindings, or `examples/games/vanguard*`, run `npm test` as well.
- `git status` does not include generated artifacts (`dist/`, `build/`, `*.exe`, `*.save`, `*.grimoire`, `examples/games/*.cpp`, `*.zip`).
- Documentation and examples are updated if user-facing behavior or CLI flags changed.
- Contributions are licensed under the [MIT License](LICENSE).

## Reporting Issues

- For bugs and feature requests, use the GitHub issue templates.
- For security vulnerabilities, please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
