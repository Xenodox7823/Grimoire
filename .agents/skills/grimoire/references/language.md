# Grimoire Language Quick Reference

- **Declarations**: `entity`, `component`, `system`, `prefab`, `resource`, `struct`, `enum`, `fn`, `tick`, `export`
- **Query-bundle structs**: a `struct` whose fields are all `Entity[]` / `Query<...>` can be passed directly as a `system` `tick(ecs: Bundle)` parameter to avoid repeating entity-pool parameters across systems.
- **Composition & lifecycle**: `use ComponentName` inside entities; `SPAWN Entity()` / `DESTROY entity`
- **Mutability & references**: `let` (immutable), `mut` (mutable), `const`, `ref`
- **Primitives & composites**: `int`, `float`, `string`, `boolean`, `void`, arrays (`T[]`), nullables (`T?`), `Handle<Entity>`, generic type parameters
- **Control flow**: `if` / `else if` / `else`, `while`, `for item in array`, `break`, `continue`, `return`
  - `break` and `continue` are validated at compile time to be inside a `while` or `for` loop.
  - Note: `roll` (case-insensitive) is a reserved keyword for `ROLL(count, sides)` — do not use it as a variable name.
  - Note: keep binary `+` chains on a single line (leading `+` on a new line fails to parse after `NEWLINE`).
- **Nullables**: `T?`, `null`, and short-circuiting null-coalescing `a ?? b` (e.g. `let hp: int = maybeHp ?? 100`).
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
