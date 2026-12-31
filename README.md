# Grimoire

Grimoire is a custom game-development programming language with an event-driven syntax for gameplay code and a C++ backend for runtime performance.

Current repository scope:

- Lexer, AST, recursive-descent parser, panic-mode recovery
- Semantic analysis with scoped symbol resolution and type checking
- C++ code generation for entity, component, system, action, and `tick` constructs
- CLI for scanning, AST inspection, semantic checking, and transpilation
- Example game scripts that compile as part of the test suite

Quick start:

```powershell
npm install
npm test
npm run grim -- check examples/combat.grim
npm run grim -- ast examples/combat.grim
npm run grim -- build examples/combat.grim -o build/combat.cpp
```

Language setup and usage guide: [docs/SETUP_AND_USAGE.md](docs/SETUP_AND_USAGE.md)
Example programs: [examples/README.md](examples/README.md)
