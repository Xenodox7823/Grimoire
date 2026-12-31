# Grimoire Language Quick Reference

- **Declarations**: `entity`, `component`, `system`, `prefab`, `resource`, `struct`, `enum`, `fn`, `tick`, `export`
- **Composition & lifecycle**: `use ComponentName` inside entities; `SPAWN Entity()` / `DESTROY entity`
- **Mutability & references**: `let` (immutable), `mut` (mutable), `const`, `ref`
- **Primitives & composites**: `int`, `float`, `string`, `boolean`, `void`, arrays (`T[]`), nullables (`T?`), `Handle<Entity>`, generic type parameters
- **Control flow**: `if` / `else if` / `else`, `while`, `for item in array`, `return`
  - Note: `break` is not currently a keyword; use a boolean flag in loops.
  - Note: `roll` (case-insensitive) is a reserved keyword for `ROLL(count, sides)` — do not use it as a variable name.
  - Note: keep binary `+` chains on a single line (leading `+` on a new line fails to parse after `NEWLINE`).
- **Concurrency**: `async fn ...` and `await wait(seconds)`
- **Modules**: relative imports require explicit `export` on target symbols:
  ```grim
  import { Vector3 } from "std:math"
  import { Pose2D, Velocity } from "./world.grim"
  ```
- **Drawing statements**:
  - `window(width, height, "Title")`, `makeResizable()`, `setTargetFPS(60)`, `CLEAR("BLACK")`
  - `DRAW_RECT(x, y, w, h, color)` and `DRAW_CIRCLE(x, y, r, color)` accept Raylib color names/strings (`"RED"`, `BLUE`) or `Color` expressions (`Color(r, g, b, a)`, `ColorHex("#RRGGBB")`, variables of type `Color`).
- **Casts**: numeric casts (`x as float`, `y as int`) are supported; `boolean` cannot be cast directly to `int`.
