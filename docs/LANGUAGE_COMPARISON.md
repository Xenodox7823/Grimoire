# Grimoire vs. Blood vs. Rust

An honest engineering comparison across design goals, trade-offs, and what Grimoire borrows from both **Blood** and **Rust**.

## Side-by-side comparison

| Dimension | Grimoire (`0.1.0`) | Blood (`0.0.x`) | Rust |
|---|---|---|---|
| **Primary goal** | Fast, approachable ECS game scripting transpiling to C++20 | General-purpose, fast-incremental systems & app language | Production systems programming with strict safety |
| **Backend** | C++20 (`g++`) + Raylib (pluggable C ABI via `grimoire_engine_abi.h`) | Native (LLVM) + WebAssembly (`wasm32`) | Native (LLVM) + WebAssembly |
| **Memory model** | C++20 value semantics + generational `EntityHandle<T>` | Compile-time ownership (`borrow`/`mut`/`move`), zero-RC buffers, no lifetime params | Compile-time borrow checker + explicit lifetimes |
| **Incremental speed** | Fast TypeScript frontend (~0.3 s fast suite); native rebuilds via `g++` | Store-backed verdict caching (sub-second checks in large repos) | Cargo crate incremental builds (slower cold/large graphs) |
| **Null / error handling** | Nullable `T?`, `null`, and `??` null-coalescing | `Option<T>`, `Result<T, E>`, `?`, `??`, `catch`, `fails` | `Option<T>`, `Result<T, E>`, `?`, `unwrap_or` |
| **ECS & game ergonomics** | Built-in `entity`, `component`, `system`, `prefab`, `resource`, query-bundle structs, typed `Key` | General language + first-party `pkg/ui`, `pkg/gpu`, `pkg/audio`, `pkg/math` | Library-driven (Bevy, macroquad, wgpu) |
| **Loop control** | `while`, `for ... in`, `break`, `continue` | `while`, `for`, `loop (...)`, `break`, `continue` | `while`, `for`, `loop`, `break`, `continue` |
| **Testing & simulation** | Node fast tests + native `g++` build & smoke tests | Built-in `test`, property testing + shrinking, `SimHost` deterministic simulation | `#[test]`, proptest/criterion crates |
| **Hot reload** | Built-in shadow-copied DLL host + `GrimoireGetGameApi` | `--emit dylib` hot-reload images | Third-party crates / manual `libloading` |
| **Ecosystem maturity** | Very early, small focused stdlib (`std:math`, `std:physics`, `std:data`) | Early pre-alpha, large first-party monorepo (`std` + `pkg/*`) | Mature (`crates.io`), audited safety, wide corporate adoption |

## What Grimoire adopted from Blood & Rust (implemented now)

1. **`break` and `continue` with compile-time loop checks** (Rust & Blood): clean early exit and skip inside `while` and `for` loops, rejected at compile time outside loops.
2. **`??` null-coalescing operator** (Blood): short-circuiting fallback for nullable `T?` values (`let hp = maybeHp ?? 100`), with strict compatibility checking against the unwrapped type.
3. **Typed `Key` enum** (Rust/Blood typed-enum safety): `keyDown(Key.SPACE)`, `keyPressed(Key.ENTER)`, `keyReleased(Key.LEFT_SHIFT)` catch key typos at compile time and power LSP autocomplete, while preserving `keyDown("...")` string literals.
4. **Query-bundle structs for `system tick(...)`** (Rust/Bevy `SystemParam` inspiration): declare a struct of `Entity[]` / `Query<...>` fields once and pass `tick(ecs: WorldEntities)` instead of repeating 8 pool parameters across every system.
5. **Host-owned C ABI boundary** (`src/runtime/engine_abi/grimoire_engine_abi.h`, inspired by Blood's explicit `host_ctx`/capability model): zero hidden globals in the engine vtable so a Blood engine host can drive Grimoire gameplay modules cleanly.

## Best next features to borrow later

- **From Blood:** `defer` for deterministic resource cleanup, `fails` / typed error propagation (`?`), and capability-style service declarations so headless gameplay tests can swap in deterministic clock/input/RNG fakes like Blood's `SimHost`.
- **From Rust:** exhaustive `match` on `enum` values, richer collection helpers (`map`/`filter`/`find`), and explicit `const` immutability checks across struct methods.
- **Engine split:** keep Grimoire focused on expressive ECS gameplay scripts and hot-reload velocity, while delegating rendering, GPU abstraction, audio DSP, deterministic replay, and memory-safe core systems to a Blood engine (see [BLOOD_ENGINE_ARCHITECTURE.md](BLOOD_ENGINE_ARCHITECTURE.md)).
