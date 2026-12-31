# Grimoire Blood Engine Host & VM

A pure-Blood headless engine host matching Grimoire's versioned C ABI (`src/runtime/engine_abi/grimoire_engine_abi.h`), shared `GRIMPAK1` asset archive format (`src/tools/asset-bundler.ts`), and **Option A / Option B** backends:

- **Option A (`.grim` → `.blood`):** `npm run grim -- compile game.grim --target blood -o game.blood`
  Zero C++ ABI overhead, inherits Blood's ownership, checked arithmetic, and native `--emit dylib` hot reload.
- **Option B (`.grim` → `GRIMVM01` bytecode → sandboxed Blood VM):** `npm run grim -- compile game.grim --target vm -o game.grimvm`
  Gas-metered sandbox with zero FFI/filesystem access, ideal for runtime modding.

## Contents
- `package.blood` — Blood package manifest (`grimoire_engine`)
- `engine.blood` — Generational ECS handle table, input state, voxel edit counters, and draw command recorder (zero global mutable state)
- `grimpak.blood` — Pure-Blood `GRIMPAK1` 32-byte little-endian header parser
- `vm.blood` — Sandboxed, gas-metered `GRIMVM01` bytecode interpreter (arithmetic, `MOD`/`NEG`, `CALL`/`RET` with call-stack limit, and voxel host ops `HOST_VOXEL_SET`/`HOST_VOXEL_GET`)
- `voxel_core.blood` — Pure-Blood voxel rules (`Biome`, `BlockDef` for IDs `0..15`, `pick_biome`, `compute_block_light`, `step_water_level`, `craft_recipe`)
- `engine_tests.blood` — Blood unit tests (handles, input/draws, `GRIMPAK1`, VM execution, `OutOfGas` trap, `CALL`/`RET`/`MOD`/`NEG`/voxel host ops, and `voxel_core` rules)

## Verify

```powershell
cd blood_engine
blood check
blood test
```
