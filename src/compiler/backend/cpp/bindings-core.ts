import {
  BOOLEAN_TYPE,
  BOUNDING_BOX_TYPE,
  CAMERA2D_TYPE,
  CAMERA3D_TYPE,
  COLOR_TYPE,
  FLOAT_TYPE,
  INT_TYPE,
  KEY_TYPE,
  MATRIX4X4_TYPE,
  QUATERNION_TYPE,
  RAY_TYPE,
  RECTANGLE_TYPE,
  STRING_TYPE,
  VECTOR2_TYPE,
  VECTOR3_TYPE,
  VOID_TYPE,
} from "../../analysis/types";
import {
  createNativeBinding,
  emitCStringArgument,
  emitColorHexArgument,
  registerBinding,
  toRaylibKeyConstant,
  type NativeBindingHandler,
} from "./bindings-helpers";

export function registerCoreBindings(bindings: Map<string, NativeBindingHandler[]>): void {
  registerBinding(
    bindings,
    ["keyDown"],
    createNativeBinding(
      [STRING_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsKeyDown(${toRaylibKeyConstant(args[0] ?? "")})`,
      { literalArgumentIndexes: [0] },
    ),
  );

  registerBinding(
    bindings,
    ["keyDown"],
    createNativeBinding(
      [KEY_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsKeyDown(${args[0] ?? "KEY_NULL"})`,
    ),
  );

  registerBinding(
    bindings,
    ["keyPressed"],
    createNativeBinding(
      [KEY_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsKeyPressed(${args[0] ?? "KEY_NULL"})`,
    ),
  );

  registerBinding(
    bindings,
    ["keyReleased"],
    createNativeBinding(
      [KEY_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsKeyReleased(${args[0] ?? "KEY_NULL"})`,
    ),
  );

  registerBinding(bindings, ["getDeltaTime"], createNativeBinding([], FLOAT_TYPE, () => "GetFrameTime()"));
  registerBinding(bindings, ["mouseX"], createNativeBinding([], INT_TYPE, () => "GetMouseX()"));
  registerBinding(bindings, ["mouseY"], createNativeBinding([], INT_TYPE, () => "GetMouseY()"));
  registerBinding(
    bindings,
    ["mouseDown"],
    createNativeBinding([INT_TYPE], BOOLEAN_TYPE, (args) => `IsMouseButtonDown((int)${args[0] ?? "0"})`),
  );
  registerBinding(
    bindings,
    ["mouseClicked"],
    createNativeBinding(
      [INT_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsMouseButtonPressed((int)${args[0] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["disableCursor"],
    createNativeBinding([], VOID_TYPE, () => "DisableCursor()"),
  );
  registerBinding(
    bindings,
    ["enableCursor"],
    createNativeBinding([], VOID_TYPE, () => "EnableCursor()"),
  );
  registerBinding(
    bindings,
    ["getMouseDeltaX"],
    createNativeBinding([], FLOAT_TYPE, () => "GetMouseDelta().x"),
  );
  registerBinding(
    bindings,
    ["getMouseDeltaY"],
    createNativeBinding([], FLOAT_TYPE, () => "GetMouseDelta().y"),
  );
  registerBinding(
    bindings,
    ["getMouseWheelMove"],
    createNativeBinding([], FLOAT_TYPE, () => "GetMouseWheelMove()"),
  );
  registerBinding(
    bindings,
    ["getFPS"],
    createNativeBinding([], INT_TYPE, () => "GetFPS()"),
  );
  registerBinding(
    bindings,
    ["setRngSeed"],
    createNativeBinding(
      [INT_TYPE],
      VOID_TYPE,
      (args) => `grimoire::set_rng_seed((int)${args[0] ?? "0"})`,
    ),
  );

  registerBinding(
    bindings,
    ["screenWidth"],
    createNativeBinding([], INT_TYPE, () => "GetScreenWidth()"),
  );
  registerBinding(
    bindings,
    ["screenHeight"],
    createNativeBinding([], INT_TYPE, () => "GetScreenHeight()"),
  );
  registerBinding(
    bindings,
    ["measureText"],
    createNativeBinding(
      [STRING_TYPE, INT_TYPE],
      INT_TYPE,
      (args) => `MeasureText(${emitCStringArgument(args[0] ?? "\"\"")}, (int)${args[1] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["toggleFullscreen"],
    createNativeBinding([], VOID_TYPE, () => "ToggleFullscreen()"),
  );
  registerBinding(
    bindings,
    ["makeResizable"],
    createNativeBinding([], VOID_TYPE, () => "SetWindowState(FLAG_WINDOW_RESIZABLE)"),
  );
  registerBinding(
    bindings,
    ["maximizeWindow"],
    createNativeBinding([], VOID_TYPE, () => "MaximizeWindow()"),
  );
  registerBinding(
    bindings,
    ["setTargetFPS"],
    createNativeBinding([INT_TYPE], VOID_TYPE, (args) => `SetTargetFPS((int)${args[0] ?? "0"})`),
  );

  registerBinding(
    bindings,
    ["sin"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::sin(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["cos"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::cos(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["sqrt"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::sqrt(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["floor"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::floor(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["ceil"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::ceil(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["round"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::round(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["abs"],
    createNativeBinding(
      [FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `std::abs(${args[0] ?? "0.0"})`,
      { requiredIncludes: ["<cmath>"] },
    ),
  );
  registerBinding(
    bindings,
    ["lerp", "Lerp"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE],
      FLOAT_TYPE,
      (args) => `Lerp(${args[0] ?? "0.0"}, ${args[1] ?? "0.0"}, ${args[2] ?? "0.0"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["lerp", "Vector2Lerp"],
    createNativeBinding(
      [VECTOR2_TYPE, VECTOR2_TYPE, FLOAT_TYPE],
      VECTOR2_TYPE,
      (args) => `Vector2Lerp(${args[0] ?? "Vector2{}"}, ${args[1] ?? "Vector2{}"}, ${args[2] ?? "0.0"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["lerp", "Vector3Lerp"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE, FLOAT_TYPE],
      VECTOR3_TYPE,
      (args) => `Vector3Lerp(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "0.0"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["Vector2"],
    createNativeBinding(
      [],
      VECTOR2_TYPE,
      () => "Vector2{0.0f, 0.0f}",
    ),
  );
  registerBinding(
    bindings,
    ["Vector2"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE],
      VECTOR2_TYPE,
      (args) => `Vector2{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["Vector3"],
    createNativeBinding(
      [],
      VECTOR3_TYPE,
      () => "Vector3{0.0f, 0.0f, 0.0f}",
    ),
  );
  registerBinding(
    bindings,
    ["Vector3"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE],
      VECTOR3_TYPE,
      (args) =>
        `Vector3{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}, (float)${args[2] ?? "0.0"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["Matrix4x4"],
    createNativeBinding(
      [],
      MATRIX4X4_TYPE,
      () => "MatrixIdentity()",
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["Matrix4x4"],
    createNativeBinding(
      [
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
        FLOAT_TYPE,
      ],
      MATRIX4X4_TYPE,
      (args) =>
        `grimoire::make_matrix(${args.map((argument, index) => `(float)${argument ?? `${index}.0`}`).join(", ")})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["Color"],
    createNativeBinding(
      [INT_TYPE, INT_TYPE, INT_TYPE, INT_TYPE],
      COLOR_TYPE,
      (args) =>
        `(Color){(unsigned char)(int)${args[0] ?? "0"}, (unsigned char)(int)${args[1] ?? "0"}, (unsigned char)(int)${args[2] ?? "0"}, (unsigned char)(int)${args[3] ?? "255"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["ColorHex"],
    createNativeBinding(
      [STRING_TYPE],
      COLOR_TYPE,
      (args) => emitColorHexArgument(args[0] ?? "\"#FFFFFFFF\""),
      { literalArgumentIndexes: [0] },
    ),
  );
  registerBinding(
    bindings,
    ["Rectangle"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE],
      RECTANGLE_TYPE,
      (args) =>
        `Rectangle{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}, (float)${args[2] ?? "0.0"}, (float)${args[3] ?? "0.0"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["BoundingBox"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      BOUNDING_BOX_TYPE,
      (args) => `BoundingBox{${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["Ray"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      RAY_TYPE,
      (args) => `Ray{${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["Camera2D"],
    createNativeBinding(
      [VECTOR2_TYPE, VECTOR2_TYPE, FLOAT_TYPE, FLOAT_TYPE],
      CAMERA2D_TYPE,
      (args) =>
        `Camera2D{${args[0] ?? "Vector2{}"}, ${args[1] ?? "Vector2{}"}, (float)${args[2] ?? "0.0"}, (float)${args[3] ?? "1.0"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["Camera3D"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE, VECTOR3_TYPE, FLOAT_TYPE, INT_TYPE],
      CAMERA3D_TYPE,
      (args) =>
        `Camera3D{${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "Vector3{}"}, (float)${args[3] ?? "45.0"}, (int)${args[4] ?? "0"}}`,
    ),
  );
  registerBinding(
    bindings,
    ["normalize", "Vector2Normalize"],
    createNativeBinding(
      [VECTOR2_TYPE],
      VECTOR2_TYPE,
      (args) => `Vector2Normalize(${args[0] ?? "Vector2{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["normalize", "Vector3Normalize"],
    createNativeBinding(
      [VECTOR3_TYPE],
      VECTOR3_TYPE,
      (args) => `Vector3Normalize(${args[0] ?? "Vector3{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["dot", "Vector2DotProduct"],
    createNativeBinding(
      [VECTOR2_TYPE, VECTOR2_TYPE],
      FLOAT_TYPE,
      (args) => `Vector2DotProduct(${args[0] ?? "Vector2{}"}, ${args[1] ?? "Vector2{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["dot", "Vector3DotProduct"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      FLOAT_TYPE,
      (args) => `Vector3DotProduct(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["vector2Distance", "Vector2Distance"],
    createNativeBinding(
      [VECTOR2_TYPE, VECTOR2_TYPE],
      FLOAT_TYPE,
      (args) => `Vector2Distance(${args[0] ?? "Vector2{}"}, ${args[1] ?? "Vector2{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["vector2Normalize", "Vector2Normalize"],
    createNativeBinding(
      [VECTOR2_TYPE],
      VECTOR2_TYPE,
      (args) => `Vector2Normalize(${args[0] ?? "Vector2{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["vector3Distance", "Vector3Distance"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      FLOAT_TYPE,
      (args) => `Vector3Distance(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["cross", "Vector3CrossProduct"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      VECTOR3_TYPE,
      (args) => `Vector3CrossProduct(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["vector3CrossProduct", "Vector3CrossProduct"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE],
      VECTOR3_TYPE,
      (args) => `Vector3CrossProduct(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
  registerBinding(
    bindings,
    ["quaternionSlerp", "QuaternionSlerp"],
    createNativeBinding(
      [QUATERNION_TYPE, QUATERNION_TYPE, FLOAT_TYPE],
      QUATERNION_TYPE,
      (args) =>
        `QuaternionSlerp(${args[0] ?? "Quaternion{}"}, ${args[1] ?? "Quaternion{}"}, ${args[2] ?? "0.0"})`,
      { requiredIncludes: ['"raymath.h"'] },
    ),
  );
}
