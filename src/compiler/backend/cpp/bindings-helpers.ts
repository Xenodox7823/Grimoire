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
  KEY_TYPE,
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

export function createNativeBinding(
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

export function registerBinding(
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

export function decodeStringLiteral(argument: string): string {
  if (!argument.startsWith("\"") || !argument.endsWith("\"")) {
    throw new Error("Native binding arguments must compile to string literals.");
  }

  return JSON.parse(argument) as string;
}

export function emitCStringArgument(argument: string): string {
  return argument.startsWith("\"") && argument.endsWith("\"")
    ? argument
    : `(${argument}).c_str()`;
}

export function emitRaylibColorArgument(argument: string): string {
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

export function emitVector3Argument(x: string, y: string, z: string): string {
  return `(Vector3){(float)${x}, (float)${y}, (float)${z}}`;
}

export function emitColorHexArgument(argument: string): string {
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

export function toRaylibKeyConstant(argument: string): string {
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

export const FLOAT_ARRAY_TYPE = new ArrayType(FLOAT_TYPE);
