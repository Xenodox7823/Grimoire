# Grimoire Examples

This folder contains Grimoire source files that act as regression tests for the compiler (`tests/compiler/examples.test.ts`).

- `games/test.grim`: minimal graphics and entity smoke test.
- `games/game.grim`: a snake game using structs, arrays, delta-time movement, text HUDs, and native keyboard bindings.
- `games/vanguard.grim` (+ `games/vanguard/`): multi-module arcade shooter flagship with ECS composition, systems, and native build coverage in `tests/cli/grim.test.ts`.
- `games/prism_rift.grim` (+ `games/prism_rift/`): modular arcade example exercising `std:math`, `std:physics`, `std:data`, async ambience, `Color`/`ColorHex` draw calls, shaders, 3D backdrop, and audio buses.
- `games/chrono_shard.grim`: playable zero-asset neon twin-stick time-dilation arena survivor showcasing query-bundle structs (`ChronoEntities`), typed `Key.*`, `break`/`continue`, `??` null-coalescing, particles, shockwaves, and dash afterimages.
- `games/void_runner_3d.grim`: playable zero-asset 3D synthwave starfighter trench runner using `Camera3D`, `beginMode3D`/`endMode3D`, `drawCube`, `drawCubeWires`, `drawSphere`, `drawPlane`, `drawLine3D`, `drawCylinder`, `beginBlendMode`, `playSynth`, `VoidEntities`, `Key.*`, `break`/`continue`, and `??`.
- `games/voxel_craft.grim`: playable Minecraft-style voxel sandbox powered by `grimoire_voxel.hpp` (16×32×16 chunked face-culled terrain, trees, water pass, first-person mouse look, raycast break/place, hotbar 1–8 / scroll wheel, and `playSynth` SFX).

Each top-level example is compiled as part of `npm run test:fast` and `npm test`. Support modules under `examples/games/<name>/` are compiled via their entrypoint's import graph.
