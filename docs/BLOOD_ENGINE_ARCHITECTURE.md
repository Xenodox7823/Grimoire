# Blood Engine + Grimoire Scripting Architecture

Grimoire is designed so it can target **two** hosts:
1. Its current standalone **C++20 + Raylib** backend (`src/compiler/backend/cpp/`).
2. A future **Blood-written game engine** communicating across the versioned C ABI defined in [`src/runtime/engine_abi/grimoire_engine_abi.h`](../src/runtime/engine_abi/grimoire_engine_abi.h).

## Responsibility split

| Layer | Language | Owns |
|---|---|---|
| **Engine Core** | **Blood** (`blood build --emit cdylib --emit-header`) | Windowing (`pkg/ui`), GPU primitives/backend (`pkg/gpu`), DSP audio (`pkg/audio`), deterministic clock/RNG/sim (`std.sim`), asset VFS (`GRIMPAK1` reader), generational ECS storage, crash-safe snapshot buffers |
| **ABI Contract** | **C11 / C23 / C++20** (`grimoire_engine_abi.h`) | Flat POD structs (`GrimVec2`, `GrimVec3`, `GrimColor`, `GrimRect`, `GrimEntityHandle`), `GrimKeyCode`, `GrimEngineApi` host vtable, `GrimScriptApi` script vtable, `GRIMOIRE_ENGINE_ABI_VERSION` |
| **Gameplay Scripts** | **Grimoire** (`.grim` → C++20 DLL/staticlib) | Fast-iterating entities, components, systems, AI, combat, level logic, hot-reloadable via `GrimScriptApi` |

## Why this pairing works well

- **Explicit host context fits Blood's capability model:** every function pointer in `GrimEngineApi` takes `void* host_ctx` as its first parameter. A Blood engine can bundle `provide { Host, Gpu, Audio, SimClock }` into one context pointer with zero global state.
- **Shared asset format (`GRIMPAK1`):** both Grimoire's `grimoire::Vfs` and a future Blood engine reader share the exact same deterministic 32-byte-header archive produced by `src/tools/asset-bundler.ts`.
- **Same hot-reload discipline:** just like Grimoire's existing Raylib hot-reload host (`src/runtime/hot_reload/`), persistent state lives in the host and crosses reload boundaries through `snapshot_save` (size query when `out_buf == NULL`) and `snapshot_load`.
- **Headless deterministic tests:** a Blood test harness using `std.sim` can supply a headless `GrimEngineApi` (no GPU, no window, seeded clock/input) to step compiled Grimoire gameplay scripts deterministically.

## ABI compatibility rules

1. Never store persistent game state in script DLL globals.
2. Always check `engine->abi_version == GRIMOIRE_ENGINE_ABI_VERSION` and `engine->struct_size >= sizeof(GrimEngineApi)` on `init`.
3. Bump `GRIMOIRE_ENGINE_ABI_VERSION` whenever changing any struct layout, enum value, or callback signature.
4. Keep `GrimStrView` / `GrimBytesView` strictly borrowed for the duration of a call.

## Phased roadmap to a Blood engine

1. **Done:** `grimoire_engine_abi.h` defines the v1 host/script vtables and is verified by `tests/runtime/native_smoke.cpp` under `g++ -std=c++20 -Wall -Wextra -Werror`.
2. **Next:** Add a `--target engine-abi` codegen mode in `src/compiler/backend/cpp/` that lowers `keyDown`/`DRAW_RECT`/`SPAWN`/`DESTROY` to `engine->...` calls instead of Raylib directly.
3. **Engine prototype (Blood repo):** Implement a Blood `GRIMPAK1` reader, headless `SimHost` test harness implementing `GrimEngineApi`, and a live renderer backed by `pkg/ui` / `pkg/gpu` / `pkg/audio`.
4. **Live reload loop:** Compile `.grim` gameplay DLL on save, validate `GRIMOIRE_ENGINE_ABI_VERSION`, snapshot via `snapshot_save`, swap DLL, restore via `snapshot_load`.
