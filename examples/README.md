# Grimoire Examples

This folder contains Grimoire source files that act as regression tests for the compiler (`tests/compiler/examples.test.ts`).

- `games/test.grim`: minimal graphics and entity smoke test.
- `games/game.grim`: a snake game using structs, arrays, delta-time movement, text HUDs, and native keyboard bindings.
- `games/vanguard.grim` (+ `games/vanguard/`): multi-module arcade shooter flagship with ECS composition, systems, and native build coverage in `tests/cli/grim.test.ts`.
- `games/prism_rift.grim` (+ `games/prism_rift/`): modular arcade example exercising `std:math`, `std:physics`, `std:data`, async ambience, `Color`/`ColorHex` draw calls, shaders, 3D backdrop, and audio buses.

Each top-level example is compiled as part of `npm run test:fast` and `npm test`. Support modules under `examples/games/<name>/` are compiled via their entrypoint's import graph.
