import {
  ArrayType,
  BOOLEAN_TYPE,
  BOUNDING_BOX_TYPE,
  AUDIO_BUS_TYPE,
  CAMERA2D_TYPE,
  CAMERA3D_TYPE,
  COLOR_TYPE,
  FILE_TEXT_TYPE,
  FLOAT_TYPE,
  INT_TYPE,
  JSON_VALUE_TYPE,
  LIGHT_TYPE,
  MATERIAL_TYPE,
  MATRIX4X4_TYPE,
  MODEL_TYPE,
  MUSIC_TYPE,
  QUATERNION_TYPE,
  RAY_COLLISION_TYPE,
  RAY_TYPE,
  RECTANGLE_TYPE,
  RENDER_TEXTURE_TYPE,
  SHADER_TYPE,
  SOUND_TYPE,
  SPRITE_TYPE,
  STRING_TYPE,
  UNKNOWN_TYPE,
  VECTOR2_TYPE,
  VECTOR3_TYPE,
  VOID_TYPE,
  isAssignable,
  type GrimoireType,
} from "../../analysis/types";

export type NativeBindingHandler = ((args: readonly string[]) => string) & {
  readonly parameterTypes: readonly GrimoireType[];
  readonly returnType: GrimoireType;
  readonly literalArgumentIndexes?: readonly number[];
  readonly preferredPhase?: "frame" | "setup";
  readonly requiredIncludes?: readonly string[];
};

function createNativeBinding(
  parameterTypes: readonly GrimoireType[],
  returnType: GrimoireType,
  handler: (args: readonly string[]) => string,
  options: {
    readonly literalArgumentIndexes?: readonly number[];
    readonly preferredPhase?: "frame" | "setup";
    readonly requiredIncludes?: readonly string[];
  } = {},
): NativeBindingHandler {
  const binding = handler as NativeBindingHandler;
  Object.defineProperties(binding, {
    parameterTypes: { value: parameterTypes, enumerable: true },
    returnType: { value: returnType, enumerable: true },
    literalArgumentIndexes: {
      value: options.literalArgumentIndexes ?? [],
      enumerable: true,
    },
    preferredPhase: {
      value: options.preferredPhase ?? "setup",
      enumerable: true,
    },
    requiredIncludes: {
      value: options.requiredIncludes ?? [],
      enumerable: true,
    },
  });
  return binding;
}

function registerBinding(
  target: Map<string, NativeBindingHandler[]>,
  names: readonly string[],
  binding: NativeBindingHandler,
): void {
  for (const name of names) {
    const overloads = target.get(name) ?? [];
    overloads.push(binding);
    target.set(name, overloads);
  }
}

function decodeStringLiteral(argument: string): string {
  if (!argument.startsWith("\"") || !argument.endsWith("\"")) {
    throw new Error("Native binding arguments must compile to string literals.");
  }

  return JSON.parse(argument) as string;
}

function emitCStringArgument(argument: string): string {
  return argument.startsWith("\"") && argument.endsWith("\"")
    ? argument
    : `(${argument}).c_str()`;
}

function emitRaylibColorArgument(argument: string): string {
  const raylibColors = new Map<string, string>([
    ["lightgray", "LIGHTGRAY"],
    ["gray", "GRAY"],
    ["darkgray", "DARKGRAY"],
    ["yellow", "YELLOW"],
    ["gold", "GOLD"],
    ["orange", "ORANGE"],
    ["pink", "PINK"],
    ["red", "RED"],
    ["maroon", "MAROON"],
    ["green", "GREEN"],
    ["lime", "LIME"],
    ["darkgreen", "DARKGREEN"],
    ["skyblue", "SKYBLUE"],
    ["blue", "BLUE"],
    ["darkblue", "DARKBLUE"],
    ["purple", "PURPLE"],
    ["violet", "VIOLET"],
    ["darkpurple", "DARKPURPLE"],
    ["beige", "BEIGE"],
    ["brown", "BROWN"],
    ["darkbrown", "DARKBROWN"],
    ["white", "WHITE"],
    ["black", "BLACK"],
    ["blank", "BLANK"],
    ["magenta", "MAGENTA"],
    ["raywhite", "RAYWHITE"],
  ]);

  if (!argument.startsWith("\"") || !argument.endsWith("\"")) {
    return argument;
  }

  const rawValue = decodeStringLiteral(argument);
  const normalized = rawValue.replace(/[^a-z0-9]/giu, "").toLowerCase();
  return raylibColors.get(normalized) ?? rawValue.toUpperCase();
}

function emitVector3Argument(x: string, y: string, z: string): string {
  return `(Vector3){(float)${x}, (float)${y}, (float)${z}}`;
}

function emitColorHexArgument(argument: string): string {
  if (!argument.startsWith("\"") || !argument.endsWith("\"")) {
    throw new Error("ColorHex() currently requires a string literal argument.");
  }

  let hex = decodeStringLiteral(argument).trim();

  if (hex.startsWith("#")) {
    hex = hex.slice(1);
  }

  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/u.test(hex)) {
    throw new Error(`Invalid ColorHex() literal '${hex}'. Expected #RRGGBB or #RRGGBBAA.`);
  }

  if (hex.length === 6) {
    hex = `${hex}FF`;
  }

  return `GetColor(0x${hex.toUpperCase()})`;
}

function toRaylibKeyConstant(argument: string): string {
  const keyName = decodeStringLiteral(argument).trim();

  if (keyName.length === 0) {
    throw new Error("keyDown() expects a non-empty key name.");
  }

  const punctuationMap = new Map<string, string>([
    [" ", "KEY_SPACE"],
    ["'", "KEY_APOSTROPHE"],
    [",", "KEY_COMMA"],
    ["-", "KEY_MINUS"],
    [".", "KEY_PERIOD"],
    ["/", "KEY_SLASH"],
    [";", "KEY_SEMICOLON"],
    ["=", "KEY_EQUAL"],
    ["[", "KEY_LEFT_BRACKET"],
    ["\\", "KEY_BACKSLASH"],
    ["]", "KEY_RIGHT_BRACKET"],
    ["`", "KEY_GRAVE"],
  ]);
  const punctuationKey = punctuationMap.get(keyName);

  if (punctuationKey !== undefined) {
    return punctuationKey;
  }

  const normalized = keyName.replace(/[\s-]+/gu, "_").toUpperCase();

  if (normalized.startsWith("KEY_")) {
    return normalized;
  }

  if (/^[A-Z]$/u.test(normalized) || /^[0-9]$/u.test(normalized) || /^[A-Z0-9_]+$/u.test(normalized)) {
    return `KEY_${normalized}`;
  }

  throw new Error(`Unsupported key name '${keyName}' for keyDown().`);
}

const FLOAT_ARRAY_TYPE = new ArrayType(FLOAT_TYPE);

const bindings = new Map<string, NativeBindingHandler[]>();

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

registerBinding(
  bindings,
  ["drawText"],
  createNativeBinding(
    [STRING_TYPE, INT_TYPE, INT_TYPE, INT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawText(${emitCStringArgument(args[0] ?? "\"\"")}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, (int)${args[3] ?? "16"}, ${emitRaylibColorArgument(args[4] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["loadTexture", "LoadTexture"],
  createNativeBinding(
    [STRING_TYPE],
    SPRITE_TYPE,
    (args) => `LoadTexture(${emitCStringArgument(args[0] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["loadRenderTexture", "LoadRenderTexture"],
  createNativeBinding(
    [INT_TYPE, INT_TYPE],
    RENDER_TEXTURE_TYPE,
    (args) => `LoadRenderTexture((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["beginTextureMode", "BeginTextureMode"],
  createNativeBinding(
    [RENDER_TEXTURE_TYPE],
    VOID_TYPE,
    (args) => `BeginTextureMode(${args[0] ?? "RenderTexture2D{}"})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["endTextureMode", "EndTextureMode"],
  createNativeBinding([], VOID_TYPE, () => "EndTextureMode()", { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["drawTexture", "DrawTexture"],
  createNativeBinding(
    [SPRITE_TYPE, INT_TYPE, INT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawTexture(${args[0] ?? "Texture2D{}"}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["drawTextureRec", "DrawTextureRec"],
  createNativeBinding(
    [SPRITE_TYPE, RECTANGLE_TYPE, VECTOR2_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawTextureRec(${args[0] ?? "Texture2D{}"}, ${args[1] ?? "Rectangle{}"}, ${args[2] ?? "Vector2{}"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["drawTexturePro", "DrawTexturePro"],
  createNativeBinding(
    [SPRITE_TYPE, RECTANGLE_TYPE, RECTANGLE_TYPE, VECTOR2_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawTexturePro(${args[0] ?? "Texture2D{}"}, ${args[1] ?? "Rectangle{}"}, ${args[2] ?? "Rectangle{}"}, ${args[3] ?? "Vector2{}"}, ${args[4] ?? "0.0"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["unloadTexture", "UnloadTexture"],
  createNativeBinding([SPRITE_TYPE], VOID_TYPE, (args) => `UnloadTexture(${args[0] ?? "Texture2D{}"})`),
);
registerBinding(
  bindings,
  ["unloadRenderTexture", "UnloadRenderTexture"],
  createNativeBinding(
    [RENDER_TEXTURE_TYPE],
    VOID_TYPE,
    (args) => `UnloadRenderTexture(${args[0] ?? "RenderTexture2D{}"})`,
  ),
);
registerBinding(
  bindings,
  ["loadModel", "LoadModel"],
  createNativeBinding(
    [STRING_TYPE],
    MODEL_TYPE,
    (args) => `LoadModel(${emitCStringArgument(args[0] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["unloadModel", "UnloadModel"],
  createNativeBinding([MODEL_TYPE], VOID_TYPE, (args) => `UnloadModel(${args[0] ?? "Model{}"})`),
);
registerBinding(
  bindings,
  ["loadMaterial", "LoadMaterial"],
  createNativeBinding(
    [STRING_TYPE],
    MATERIAL_TYPE,
    (args) => `grimoire::load_material(${emitCStringArgument(args[0] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["unloadMaterial", "UnloadMaterial"],
  createNativeBinding(
    [MATERIAL_TYPE],
    VOID_TYPE,
    (args) => `UnloadMaterial(${args[0] ?? "Material{}"})`,
  ),
);
registerBinding(
  bindings,
  ["drawModel", "DrawModel"],
  createNativeBinding(
    [MODEL_TYPE, VECTOR3_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawModel(${args[0] ?? "Model{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "1.0"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["drawModelEx", "DrawModelEx"],
  createNativeBinding(
    [MODEL_TYPE, VECTOR3_TYPE, VECTOR3_TYPE, FLOAT_TYPE, VECTOR3_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawModelEx(${args[0] ?? "Model{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "Vector3{}"}, ${args[3] ?? "0.0"}, ${args[4] ?? "Vector3{}"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["beginMode2D", "BeginMode2D"],
  createNativeBinding([CAMERA2D_TYPE], VOID_TYPE, (args) => `BeginMode2D(${args[0] ?? "Camera2D{}"})`, { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["endMode2D", "EndMode2D"],
  createNativeBinding([], VOID_TYPE, () => "EndMode2D()", { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["beginMode3D", "BeginMode3D"],
  createNativeBinding([CAMERA3D_TYPE], VOID_TYPE, (args) => `BeginMode3D(${args[0] ?? "Camera3D{}"})`, { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["endMode3D", "EndMode3D"],
  createNativeBinding([], VOID_TYPE, () => "EndMode3D()", { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["loadShader", "LoadShader"],
  createNativeBinding(
    [STRING_TYPE, STRING_TYPE],
    SHADER_TYPE,
    (args) =>
      `LoadShader(${emitCStringArgument(args[0] ?? "\"\"")}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["unloadShader", "UnloadShader"],
  createNativeBinding([SHADER_TYPE], VOID_TYPE, (args) => `UnloadShader(${args[0] ?? "Shader{}"})`),
);
registerBinding(
  bindings,
  ["beginShaderMode", "BeginShaderMode"],
  createNativeBinding([SHADER_TYPE], VOID_TYPE, (args) => `BeginShaderMode(${args[0] ?? "Shader{}"})`, { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["endShaderMode", "EndShaderMode"],
  createNativeBinding([], VOID_TYPE, () => "EndShaderMode()", { preferredPhase: "frame" }),
);
registerBinding(
  bindings,
  ["getShaderLocation", "GetShaderLocation"],
  createNativeBinding(
    [SHADER_TYPE, STRING_TYPE],
    INT_TYPE,
    (args) => `GetShaderLocation(${args[0] ?? "Shader{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["setShaderValue", "SetShaderValue"],
  createNativeBinding(
    [SHADER_TYPE, INT_TYPE, FLOAT_ARRAY_TYPE, INT_TYPE],
    VOID_TYPE,
    (args) =>
      `SetShaderValue(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, (${args[2] ?? "std::vector<float>{}"}).data(), (int)${args[3] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["setShaderValueMatrix", "SetShaderValueMatrix"],
  createNativeBinding(
    [SHADER_TYPE, INT_TYPE, MATRIX4X4_TYPE],
    VOID_TYPE,
    (args) =>
      `SetShaderValueMatrix(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, ${args[2] ?? "MatrixIdentity()"})`,
  ),
);
registerBinding(
  bindings,
  ["SetLight"],
  createNativeBinding(
    [SHADER_TYPE, INT_TYPE, INT_TYPE, VECTOR3_TYPE, VECTOR3_TYPE, UNKNOWN_TYPE],
    LIGHT_TYPE,
    (args) =>
      `grimoire::create_light(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, ${args[3] ?? "Vector3{}"}, ${args[4] ?? "Vector3{}"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
  ),
);
registerBinding(
  bindings,
  ["SetLight"],
  createNativeBinding(
    [SHADER_TYPE, LIGHT_TYPE],
    VOID_TYPE,
    (args) => `grimoire::update_light(${args[0] ?? "Shader{}"}, ${args[1] ?? "grimoire::Light{}"})`,
  ),
);
registerBinding(
  bindings,
  ["setMaterialTexture"],
  createNativeBinding(
    [MATERIAL_TYPE, INT_TYPE, SPRITE_TYPE],
    VOID_TYPE,
    (args) =>
      `SetMaterialTexture(&(${args[0] ?? "Material{}"}), (int)${args[1] ?? "0"}, ${args[2] ?? "Texture2D{}"})`,
  ),
);
registerBinding(
  bindings,
  ["setMaterialShader"],
  createNativeBinding(
    [MATERIAL_TYPE, SHADER_TYPE],
    VOID_TYPE,
    (args) => `((${args[0] ?? "Material{}"}).shader = ${args[1] ?? "Shader{}"})`,
  ),
);
registerBinding(
  bindings,
  ["setModelMaterialTexture"],
  createNativeBinding(
    [MODEL_TYPE, INT_TYPE, INT_TYPE, SPRITE_TYPE],
    VOID_TYPE,
    (args) =>
      `((${args[0] ?? "Model{}"}).materials[(int)${args[1] ?? "0"}].maps[(int)${args[2] ?? "0"}].texture = ${args[3] ?? "Texture2D{}"})`,
  ),
);

registerBinding(
  bindings,
  ["CheckCollision"],
  createNativeBinding(
    [RECTANGLE_TYPE, RECTANGLE_TYPE],
    BOOLEAN_TYPE,
    (args) => `CheckCollisionRecs(${args[0] ?? "Rectangle{}"}, ${args[1] ?? "Rectangle{}"})`,
  ),
);
registerBinding(
  bindings,
  ["checkCollisionRecs", "CheckCollisionRecs"],
  createNativeBinding(
    [RECTANGLE_TYPE, RECTANGLE_TYPE],
    BOOLEAN_TYPE,
    (args) => `CheckCollisionRecs(${args[0] ?? "Rectangle{}"}, ${args[1] ?? "Rectangle{}"})`,
  ),
);
registerBinding(
  bindings,
  ["CircleOverlap"],
  createNativeBinding(
    [VECTOR2_TYPE, FLOAT_TYPE, VECTOR2_TYPE, FLOAT_TYPE],
    BOOLEAN_TYPE,
    (args) =>
      `CheckCollisionCircles(${args[0] ?? "Vector2{}"}, ${args[1] ?? "0.0"}, ${args[2] ?? "Vector2{}"}, ${args[3] ?? "0.0"})`,
  ),
);
registerBinding(
  bindings,
  ["checkCollisionCircles", "CheckCollisionCircles"],
  createNativeBinding(
    [VECTOR2_TYPE, FLOAT_TYPE, VECTOR2_TYPE, FLOAT_TYPE],
    BOOLEAN_TYPE,
    (args) =>
      `CheckCollisionCircles(${args[0] ?? "Vector2{}"}, ${args[1] ?? "0.0"}, ${args[2] ?? "Vector2{}"}, ${args[3] ?? "0.0"})`,
  ),
);
registerBinding(
  bindings,
  ["CheckCollision"],
  createNativeBinding(
    [BOUNDING_BOX_TYPE, BOUNDING_BOX_TYPE],
    BOOLEAN_TYPE,
    (args) => `CheckCollisionBoxes(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "BoundingBox{}"})`,
  ),
);
registerBinding(
  bindings,
  ["checkCollisionBoxes", "CheckCollisionBoxes"],
  createNativeBinding(
    [BOUNDING_BOX_TYPE, BOUNDING_BOX_TYPE],
    BOOLEAN_TYPE,
    (args) => `CheckCollisionBoxes(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "BoundingBox{}"})`,
  ),
);
registerBinding(
  bindings,
  ["checkCollisionBoxSphere", "CheckCollisionBoxSphere"],
  createNativeBinding(
    [BOUNDING_BOX_TYPE, VECTOR3_TYPE, FLOAT_TYPE],
    BOOLEAN_TYPE,
    (args) =>
      `CheckCollisionBoxSphere(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "0.0"})`,
  ),
);
registerBinding(
  bindings,
  ["getMouseRay", "GetMouseRay"],
  createNativeBinding(
    [VECTOR2_TYPE, CAMERA3D_TYPE],
    RAY_TYPE,
    (args) => `GetMouseRay(${args[0] ?? "Vector2{}"}, ${args[1] ?? "Camera3D{}"})`,
  ),
);
registerBinding(
  bindings,
  ["Raycast3D"],
  createNativeBinding(
    [RAY_TYPE, BOUNDING_BOX_TYPE],
    RAY_COLLISION_TYPE,
    (args) =>
      `GetRayCollisionBox(${args[0] ?? "Ray{}"}, ${args[1] ?? "BoundingBox{}"})`,
  ),
);
registerBinding(
  bindings,
  ["getRayCollisionBox", "GetRayCollisionBox"],
  createNativeBinding(
    [RAY_TYPE, BOUNDING_BOX_TYPE],
    RAY_COLLISION_TYPE,
    (args) =>
      `GetRayCollisionBox(${args[0] ?? "Ray{}"}, ${args[1] ?? "BoundingBox{}"})`,
  ),
);

registerBinding(
  bindings,
  ["drawCube"],
  createNativeBinding(
    [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawCube(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.0"}, (float)${args[4] ?? "0.0"}, (float)${args[5] ?? "0.0"}, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);
registerBinding(
  bindings,
  ["drawSphere"],
  createNativeBinding(
    [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
    VOID_TYPE,
    (args) =>
      `DrawSphere(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.0"}, ${emitRaylibColorArgument(args[4] ?? "\"WHITE\"")})`,
    { preferredPhase: "frame" },
  ),
);

registerBinding(
  bindings,
  ["initAudio"],
  createNativeBinding([], VOID_TYPE, () => "InitAudioDevice()"),
);
registerBinding(
  bindings,
  ["loadSound"],
  createNativeBinding(
    [STRING_TYPE],
    SOUND_TYPE,
    (args) => `LoadSound(${emitCStringArgument(args[0] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["playSound"],
  createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `PlaySound(${args[0] ?? "Sound{}"})`),
);
registerBinding(
  bindings,
  ["playSoundMulti", "PlaySoundMulti"],
  createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `PlaySound(${args[0] ?? "Sound{}"})`),
);
registerBinding(
  bindings,
  ["unloadSound", "UnloadSound"],
  createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `UnloadSound(${args[0] ?? "Sound{}"})`),
);
registerBinding(
  bindings,
  ["createAudioBus", "CreateAudioBus"],
  createNativeBinding([], AUDIO_BUS_TYPE, () => "grimoire::AudioBus{}"),
);
registerBinding(
  bindings,
  ["setAudioBusVolume", "SetAudioBusVolume"],
  createNativeBinding(
    [AUDIO_BUS_TYPE, FLOAT_TYPE],
    VOID_TYPE,
    (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).volume = (float)${args[1] ?? "1.0"})`,
  ),
);
registerBinding(
  bindings,
  ["setAudioBusPitch", "SetAudioBusPitch"],
  createNativeBinding(
    [AUDIO_BUS_TYPE, FLOAT_TYPE],
    VOID_TYPE,
    (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).pitch = (float)${args[1] ?? "1.0"})`,
  ),
);
registerBinding(
  bindings,
  ["setAudioBusPan", "SetAudioBusPan"],
  createNativeBinding(
    [AUDIO_BUS_TYPE, FLOAT_TYPE],
    VOID_TYPE,
    (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).pan = (float)${args[1] ?? "0.5"})`,
  ),
);
registerBinding(
  bindings,
  ["playSoundBus", "PlaySoundBus"],
  createNativeBinding(
    [AUDIO_BUS_TYPE, SOUND_TYPE],
    VOID_TYPE,
    (args) => `grimoire::play_sound_bus(${args[0] ?? "grimoire::AudioBus{}"}, ${args[1] ?? "Sound{}"})`,
  ),
);
registerBinding(
  bindings,
  ["isGamepadAvailable", "IsGamepadAvailable"],
  createNativeBinding(
    [INT_TYPE],
    BOOLEAN_TYPE,
    (args) => `IsGamepadAvailable((int)${args[0] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["getGamepadAxisMovement", "GetGamepadAxisMovement"],
  createNativeBinding(
    [INT_TYPE, INT_TYPE],
    FLOAT_TYPE,
    (args) => `GetGamepadAxisMovement((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["isGamepadButtonPressed", "IsGamepadButtonPressed"],
  createNativeBinding(
    [INT_TYPE, INT_TYPE],
    BOOLEAN_TYPE,
    (args) => `IsGamepadButtonPressed((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["loadMusicStream", "LoadMusicStream"],
  createNativeBinding(
    [STRING_TYPE],
    MUSIC_TYPE,
    (args) => `LoadMusicStream(${emitCStringArgument(args[0] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["playMusicStream", "PlayMusicStream"],
  createNativeBinding([MUSIC_TYPE], VOID_TYPE, (args) => `PlayMusicStream(${args[0] ?? "Music{}"})`),
);
registerBinding(
  bindings,
  ["updateMusicStream", "UpdateMusicStream"],
  createNativeBinding([MUSIC_TYPE], VOID_TYPE, (args) => `UpdateMusicStream(${args[0] ?? "Music{}"})`),
);
registerBinding(
  bindings,
  ["setMusicVolume", "SetMusicVolume"],
  createNativeBinding(
    [MUSIC_TYPE, FLOAT_TYPE],
    VOID_TYPE,
    (args) => `SetMusicVolume(${args[0] ?? "Music{}"}, ${args[1] ?? "1.0"})`,
  ),
);
registerBinding(
  bindings,
  ["unloadMusicStream", "UnloadMusicStream"],
  createNativeBinding(
    [MUSIC_TYPE],
    VOID_TYPE,
    (args) => `UnloadMusicStream(${args[0] ?? "Music{}"})`,
  ),
);
registerBinding(
  bindings,
  ["loadFileText", "LoadFileText"],
  createNativeBinding(
    [STRING_TYPE],
    FILE_TEXT_TYPE,
    (args) => `grimoire::FileTextBuffer{::LoadFileText(${emitCStringArgument(args[0] ?? "\"\"")})}`,
  ),
);
registerBinding(
  bindings,
  ["unloadFileText", "UnloadFileText"],
  createNativeBinding(
    [FILE_TEXT_TYPE],
    VOID_TYPE,
    (args) => `grimoire::unload_file_text(${args[0] ?? "grimoire::FileTextBuffer{}"})`,
  ),
);
registerBinding(
  bindings,
  ["fileTextToString"],
  createNativeBinding(
    [FILE_TEXT_TYPE],
    STRING_TYPE,
    (args) => `grimoire::file_text_to_string(${args[0] ?? "grimoire::FileTextBuffer{}"})`,
  ),
);
registerBinding(
  bindings,
  ["loadText"],
  createNativeBinding(
    [STRING_TYPE],
    STRING_TYPE,
    (args) =>
      `([&]() { char* __grimText = LoadFileText(${emitCStringArgument(args[0] ?? "\"\"")}); std::string __grimValue = __grimText != nullptr ? __grimText : ""; if (__grimText != nullptr) { UnloadFileText(__grimText); } return __grimValue; }())`,
  ),
);
registerBinding(
  bindings,
  ["saveText"],
  createNativeBinding(
    [STRING_TYPE, STRING_TYPE],
    BOOLEAN_TYPE,
    (args) =>
      `SaveFileText(${emitCStringArgument(args[0] ?? "\"\"")}, const_cast<char*>(${emitCStringArgument(args[1] ?? "\"\"")}))`,
  ),
);
registerBinding(
  bindings,
  ["parseJson"],
  createNativeBinding(
    [STRING_TYPE],
    JSON_VALUE_TYPE,
    (args) => `grimoire::parse_json(${args[0] ?? "\"{}\""})`,
  ),
);
registerBinding(
  bindings,
  ["jsonGet"],
  createNativeBinding(
    [JSON_VALUE_TYPE, STRING_TYPE],
    JSON_VALUE_TYPE,
    (args) => `grimoire::json_get(${args[0] ?? "grimoire::JsonValue{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["jsonAt"],
  createNativeBinding(
    [JSON_VALUE_TYPE, INT_TYPE],
    JSON_VALUE_TYPE,
    (args) => `grimoire::json_at(${args[0] ?? "grimoire::JsonValue{}"}, (int)${args[1] ?? "0"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonHas"],
  createNativeBinding(
    [JSON_VALUE_TYPE, STRING_TYPE],
    BOOLEAN_TYPE,
    (args) => `grimoire::json_has(${args[0] ?? "grimoire::JsonValue{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
  ),
);
registerBinding(
  bindings,
  ["jsonSize"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    INT_TYPE,
    (args) => `grimoire::json_size(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonKind"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    STRING_TYPE,
    (args) => `grimoire::json_kind(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonString"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    STRING_TYPE,
    (args) => `grimoire::json_string(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonFloat"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    FLOAT_TYPE,
    (args) => `grimoire::json_float(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonInt"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    INT_TYPE,
    (args) => `grimoire::json_int(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);
registerBinding(
  bindings,
  ["jsonBool"],
  createNativeBinding(
    [JSON_VALUE_TYPE],
    BOOLEAN_TYPE,
    (args) => `grimoire::json_bool(${args[0] ?? "grimoire::JsonValue{}"})`,
  ),
);

registerBinding(
  bindings,
  ["toString"],
  createNativeBinding(
    [UNKNOWN_TYPE],
    STRING_TYPE,
    (args) => `grimoire::to_string(${args[0] ?? "0"})`,
  ),
);

export function getNativeBindings(name: string): readonly NativeBindingHandler[] {
  return bindings.get(name) ?? [];
}

export function resolveNativeBinding(
  name: string,
  argumentTypes: readonly GrimoireType[] = [],
): NativeBindingHandler | undefined {
  const overloads = getNativeBindings(name);

  if (overloads.length === 0) {
    return undefined;
  }

  if (argumentTypes.length === 0) {
    return overloads[0];
  }

  let bestBinding: NativeBindingHandler | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const binding of overloads) {
    if (binding.parameterTypes.length !== argumentTypes.length) {
      continue;
    }

    let score = 0;
    let matches = true;

    for (let index = 0; index < binding.parameterTypes.length; index += 1) {
      const parameterType = binding.parameterTypes[index];
      const argumentType = argumentTypes[index];

      if (parameterType === undefined || argumentType === undefined) {
        matches = false;
        break;
      }

      if (!isAssignable(parameterType, argumentType)) {
        matches = false;
        break;
      }

      score += parameterType === argumentType ? 4 : parameterType === UNKNOWN_TYPE ? 1 : 2;
    }

    if (matches && score > bestScore) {
      bestBinding = binding;
      bestScore = score;
    }
  }

  return bestBinding ?? overloads[0];
}

export const NATIVE_FUNCTIONS = bindings as ReadonlyMap<string, readonly NativeBindingHandler[]>;
