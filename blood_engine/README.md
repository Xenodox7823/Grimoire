# Grimoire Blood Engine Host (Prototype)

A pure-Blood headless engine host matching Grimoire's versioned C ABI (`src/runtime/engine_abi/grimoire_engine_abi.h`) and shared `GRIMPAK1` asset archive format (`src/tools/asset-bundler.ts`).

## Contents
- `package.blood` — Blood package manifest (`grimoire_engine`)
- `engine.blood` — Generational ECS handle table, input state, and draw command recorder (zero global mutable state)
- `grimpak.blood` — Pure-Blood `GRIMPAK1` 32-byte little-endian header parser
- `engine_tests.blood` — Blood unit tests

## Verify

```powershell
cd blood_engine
blood check
blood test
```
