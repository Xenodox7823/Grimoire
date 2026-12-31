# Stdlib Modules & Native Bindings Reference

## Virtual Stdlib Modules (`src/compiler/stdlib/index.ts`)

- **`std:math`**
  - Types: `Vector2`, `Vector3`, `Matrix4x4`
  - Functions: `lerp`, `normalize`, `dot`, `cross`
- **`std:physics`**
  - Functions: `CheckCollision`, `CircleOverlap`, `Raycast3D`
- **`std:data`**
  - Types: `JsonValue`, `FileTextBuffer`
  - Functions: `parseJson`, `jsonGet`, `jsonAt`, `jsonHas`, `jsonSize`, `jsonKind`, `jsonString`, `jsonFloat`, `jsonInt`, `jsonBool`, `fileTextToString`

## Common Built-in Native Types (`src/compiler/analysis/types.ts`)

`Vector2`, `Vector3`, `Matrix4x4`, `Quaternion`, `Color`, `Texture2D`, `RenderTexture2D`, `Model`, `Shader`, `Camera2D`, `Camera3D`, `Sound`, `Music`, `Rectangle`, `BoundingBox`, `Ray`, `RayCollision`, `Material`, `MaterialMap`, `Light`, `AudioBus`.

## Frequently Used Native Input & Time Bindings (`src/compiler/backend/cpp/bindings.ts`)

- Time: `getDeltaTime()` → `GetFrameTime()`
- Keyboard: `keyDown(Key.SPACE)` / `keyPressed(Key.ENTER)` / `keyReleased(Key.LEFT_SHIFT)` → `IsKeyDown(KEY_SPACE)` / `IsKeyPressed(KEY_ENTER)` / `IsKeyReleased(KEY_LEFT_SHIFT)` (`keyDown("SPACE")` literal strings still work)
- Mouse: `mouseX()`, `mouseY()`, `mouseDown(button)`, `mouseClicked(button)`
- Rendering: `drawText(text, x, y, fontSize, color)`, `drawModel(...)`, `drawCube(...)`, `drawSphere(...)`, `beginTextureMode(...)` / `endTextureMode()`, `beginShaderMode(...)` / `endShaderMode()`, `beginMode3D(...)` / `endMode3D()`

When unsure of an exact binding signature, search `src/compiler/backend/cpp/bindings.ts` directly.
