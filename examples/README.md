# Grimoire Examples

This folder contains runnable Grimoire source files that act as regression tests for the compiler.

- `combat.grim`: baseline combat and system tick example.
- `games/game.grim`: an upgraded snake game using structs, arrays, delta-time movement, text HUDs, and native keyboard bindings.
- `games/prism_rift.grim`: a flagship arcade ritual with modular imports, ECS combat, JSON-backed settings, async ambience, stdlib math/physics/data usage, and a 3D/post-processing presentation layer.
- `games/arena_duel.grim`: a two-fighter combat loop using semicolons and newline-flexible blocks.
- `games/endless_runner.grim`: a runner score/progression loop with block comments.
- `games/tower_defense.grim`: a simple turret-vs-enemy lane simulation.

Each example is compiled as part of `npm test`.
