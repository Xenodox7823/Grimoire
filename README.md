<p align="center">
  <img src="icons/grimoire-logo.png" alt="Grimoire logo" width="120" />
</p>

# Grimoire

[![CI](https://github.com/Xenodox7823/Grimoire/actions/workflows/ci.yml/badge.svg)](https://github.com/Xenodox7823/Grimoire/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Grimoire is an open-source game-development programming language with ECS-oriented syntax that transpiles to **C++20** with **Raylib** bindings.

## Capabilities

- **Compiler pipeline** (`src/compiler/`): lexer, AST, recursive-descent parser with panic-mode recovery, scoped semantic analyzer, generics, modules with explicit `export`, and C++20 code generator
- **Virtual stdlib** (`src/compiler/stdlib/`): `std:math`, `std:physics`, `std:data`
- **CLI** (`src/cli/grim.ts`): `init`, `doctor`, `scan`, `ast`, `check`, `compile`, `build`, and `run` (including `--dev` / `--watch` hot-reload builds and `grimoire.config.json` discovery)
- **Procedural audio & voxel engine** (`src/runtime/grimoire_audio.hpp`, `src/runtime/grimoire_voxel.hpp`): header-only 4-voice waveform synth (`playSynth`) and chunked face-culled voxel engine for Minecraft-style worlds
- **LSP server** (`src/lsp/server.ts`): diagnostics, completions, and hover (optional peer deps: `vscode-languageserver`, `vscode-languageserver-textdocument`)
- **Asset bundler & VFS** (`src/tools/asset-bundler.ts`, `tools/bundle-assets.mjs`, `src/runtime/grimoire_vfs.*`): deterministic `GRIMPAK1` asset archives
- **DLL hot-reload runtime** (`src/runtime/hot_reload/`): shadow-copied gameplay DLL host/ABI with host-owned persistent state

## Quick Start

```powershell
npm install
npm run test:fast          # build + fast tests (no Raylib/g++ required)
npm test                   # build + full suite (includes native vanguard build)
npm run grim -- check examples/games/vanguard.grim
npm run grim -- ast examples/games/test.grim
npm run grim -- compile examples/games/vanguard.grim -o build/vanguard.cpp
npm run grim -- build examples/games/vanguard.grim -o build/vanguard.exe
```

## Documentation

- Setup and usage: [docs/SETUP_AND_USAGE.md](docs/SETUP_AND_USAGE.md)
- Asset bundler & VFS: [docs/ASSET_BUNDLER_AND_VFS.md](docs/ASSET_BUNDLER_AND_VFS.md)
- DLL hot-reload architecture: [docs/DLL_HOT_RELOAD_ARCHITECTURE.md](docs/DLL_HOT_RELOAD_ARCHITECTURE.md)
- Blood engine integration ABI: [docs/BLOOD_ENGINE_ARCHITECTURE.md](docs/BLOOD_ENGINE_ARCHITECTURE.md)
- Ecosystem, packages & voxel guide: [docs/ECOSYSTEM_AND_PACKAGES.md](docs/ECOSYSTEM_AND_PACKAGES.md)
- Grimoire vs. Blood vs. Rust: [docs/LANGUAGE_COMPARISON.md](docs/LANGUAGE_COMPARISON.md)
- VS Code extension: [editors/vscode/README.md](editors/vscode/README.md)
- Example programs: [examples/README.md](examples/README.md)
- Project config schema: [schemas/grimoire.config.schema.json](schemas/grimoire.config.schema.json)
- Coding agent guide: [AGENTS.md](AGENTS.md)
- Grimoire workspace skill: [.agents/skills/grimoire/SKILL.md](.agents/skills/grimoire/SKILL.md)

## Contributing & Community

- [Contributing Guide](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)

## License

Licensed under the [MIT License](LICENSE) © 2027 XenoDox7823.
