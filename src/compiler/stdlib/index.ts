import {
  AUDIO_BUS_TYPE,
  BOUNDING_BOX_TYPE,
  BOOLEAN_TYPE,
  CAMERA2D_TYPE,
  CAMERA3D_TYPE,
  COLOR_TYPE,
  FILE_TEXT_TYPE,
  FLOAT_TYPE,
  FunctionType,
  INT_TYPE,
  JSON_VALUE_TYPE,
  LIGHT_TYPE,
  MATRIX4X4_TYPE,
  MATERIAL_TYPE,
  RAY_COLLISION_TYPE,
  RAY_TYPE,
  RECTANGLE_TYPE,
  RENDER_TEXTURE_TYPE,
  SHADER_TYPE,
  STRING_TYPE,
  TEXTURE2D_TYPE,
  VECTOR2_TYPE,
  VECTOR3_TYPE,
  type GrimoireType,
  type NamedType,
  type SymbolInfo,
} from "../analysis/types";

export interface StdlibModuleDefinition {
  readonly path: string;
  readonly exports: ReadonlyMap<string, SymbolInfo>;
  readonly exportedNames: ReadonlySet<string>;
}

function addNativeField(
  owner: NamedType,
  name: string,
  type: GrimoireType,
  mutable = true,
): void {
  if (owner.fields.has(name)) {
    return;
  }

  owner.fields.set(name, {
    kind: "field",
    name,
    type,
    mutable,
    declaration: owner,
  });
}

function ensureNativeMembers(): void {
  addNativeField(VECTOR2_TYPE, "x", FLOAT_TYPE);
  addNativeField(VECTOR2_TYPE, "y", FLOAT_TYPE);

  addNativeField(VECTOR3_TYPE, "x", FLOAT_TYPE);
  addNativeField(VECTOR3_TYPE, "y", FLOAT_TYPE);
  addNativeField(VECTOR3_TYPE, "z", FLOAT_TYPE);

  for (let index = 0; index < 16; index += 1) {
    addNativeField(MATRIX4X4_TYPE, `m${index}`, FLOAT_TYPE);
  }

  addNativeField(RECTANGLE_TYPE, "x", FLOAT_TYPE);
  addNativeField(RECTANGLE_TYPE, "y", FLOAT_TYPE);
  addNativeField(RECTANGLE_TYPE, "width", FLOAT_TYPE);
  addNativeField(RECTANGLE_TYPE, "height", FLOAT_TYPE);

  addNativeField(BOUNDING_BOX_TYPE, "min", VECTOR3_TYPE);
  addNativeField(BOUNDING_BOX_TYPE, "max", VECTOR3_TYPE);

  addNativeField(RAY_TYPE, "position", VECTOR3_TYPE);
  addNativeField(RAY_TYPE, "direction", VECTOR3_TYPE);

  addNativeField(RAY_COLLISION_TYPE, "hit", BOOLEAN_TYPE);
  addNativeField(RAY_COLLISION_TYPE, "distance", FLOAT_TYPE);
  addNativeField(RAY_COLLISION_TYPE, "point", VECTOR3_TYPE);
  addNativeField(RAY_COLLISION_TYPE, "normal", VECTOR3_TYPE);

  addNativeField(CAMERA2D_TYPE, "offset", VECTOR2_TYPE);
  addNativeField(CAMERA2D_TYPE, "target", VECTOR2_TYPE);
  addNativeField(CAMERA2D_TYPE, "rotation", FLOAT_TYPE);
  addNativeField(CAMERA2D_TYPE, "zoom", FLOAT_TYPE);

  addNativeField(CAMERA3D_TYPE, "position", VECTOR3_TYPE);
  addNativeField(CAMERA3D_TYPE, "target", VECTOR3_TYPE);
  addNativeField(CAMERA3D_TYPE, "up", VECTOR3_TYPE);
  addNativeField(CAMERA3D_TYPE, "fovy", FLOAT_TYPE);
  addNativeField(CAMERA3D_TYPE, "projection", INT_TYPE);

  addNativeField(RENDER_TEXTURE_TYPE, "texture", TEXTURE2D_TYPE);
  addNativeField(RENDER_TEXTURE_TYPE, "depth", TEXTURE2D_TYPE);

  addNativeField(MATERIAL_TYPE, "shader", SHADER_TYPE);

  addNativeField(LIGHT_TYPE, "enabled", BOOLEAN_TYPE);
  addNativeField(LIGHT_TYPE, "type", INT_TYPE);
  addNativeField(LIGHT_TYPE, "position", VECTOR3_TYPE);
  addNativeField(LIGHT_TYPE, "target", VECTOR3_TYPE);
  addNativeField(LIGHT_TYPE, "color", COLOR_TYPE);

  addNativeField(AUDIO_BUS_TYPE, "volume", FLOAT_TYPE);
  addNativeField(AUDIO_BUS_TYPE, "pitch", FLOAT_TYPE);
  addNativeField(AUDIO_BUS_TYPE, "pan", FLOAT_TYPE);
}

function createTypeSymbol(name: string, type: NamedType): SymbolInfo {
  return {
    name,
    kind: "struct",
    type,
    mutable: false,
    declaration: type,
  };
}

function createFunctionSymbol(
  name: string,
  parameters: readonly GrimoireType[],
  returnType: GrimoireType,
): SymbolInfo {
  return {
    name,
    kind: "action",
    type: new FunctionType(name, parameters, returnType),
    mutable: false,
  };
}

function createModule(
  path: string,
  exports: readonly SymbolInfo[],
): StdlibModuleDefinition {
  const mappedExports = new Map<string, SymbolInfo>();

  for (const symbol of exports) {
    mappedExports.set(symbol.name, symbol);
  }

  return {
    path,
    exports: mappedExports,
    exportedNames: new Set(mappedExports.keys()),
  };
}

ensureNativeMembers();

const STDLIB_MATH = createModule("std:math", [
  createTypeSymbol("Vector2", VECTOR2_TYPE),
  createTypeSymbol("Vector3", VECTOR3_TYPE),
  createTypeSymbol("Matrix4x4", MATRIX4X4_TYPE),
  createFunctionSymbol("lerp", [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE], FLOAT_TYPE),
  createFunctionSymbol("normalize", [VECTOR2_TYPE], VECTOR2_TYPE),
  createFunctionSymbol("normalize", [VECTOR3_TYPE], VECTOR3_TYPE),
  createFunctionSymbol("dot", [VECTOR2_TYPE, VECTOR2_TYPE], FLOAT_TYPE),
  createFunctionSymbol("dot", [VECTOR3_TYPE, VECTOR3_TYPE], FLOAT_TYPE),
  createFunctionSymbol("cross", [VECTOR3_TYPE, VECTOR3_TYPE], VECTOR3_TYPE),
]);

const STDLIB_PHYSICS = createModule("std:physics", [
  createFunctionSymbol("CheckCollision", [RECTANGLE_TYPE, RECTANGLE_TYPE], BOOLEAN_TYPE),
  createFunctionSymbol("CheckCollision", [BOUNDING_BOX_TYPE, BOUNDING_BOX_TYPE], BOOLEAN_TYPE),
  createFunctionSymbol("CircleOverlap", [VECTOR2_TYPE, FLOAT_TYPE, VECTOR2_TYPE, FLOAT_TYPE], BOOLEAN_TYPE),
  createFunctionSymbol("Raycast3D", [RAY_TYPE, BOUNDING_BOX_TYPE], RAY_COLLISION_TYPE),
]);

const STDLIB_DATA = createModule("std:data", [
  createTypeSymbol("JsonValue", JSON_VALUE_TYPE),
  createTypeSymbol("FileTextBuffer", FILE_TEXT_TYPE),
  createFunctionSymbol("parseJson", [STRING_TYPE], JSON_VALUE_TYPE),
  createFunctionSymbol("jsonGet", [JSON_VALUE_TYPE, STRING_TYPE], JSON_VALUE_TYPE),
  createFunctionSymbol("jsonAt", [JSON_VALUE_TYPE, INT_TYPE], JSON_VALUE_TYPE),
  createFunctionSymbol("jsonHas", [JSON_VALUE_TYPE, STRING_TYPE], BOOLEAN_TYPE),
  createFunctionSymbol("jsonSize", [JSON_VALUE_TYPE], INT_TYPE),
  createFunctionSymbol("jsonKind", [JSON_VALUE_TYPE], STRING_TYPE),
  createFunctionSymbol("jsonString", [JSON_VALUE_TYPE], STRING_TYPE),
  createFunctionSymbol("jsonFloat", [JSON_VALUE_TYPE], FLOAT_TYPE),
  createFunctionSymbol("jsonInt", [JSON_VALUE_TYPE], INT_TYPE),
  createFunctionSymbol("jsonBool", [JSON_VALUE_TYPE], BOOLEAN_TYPE),
  createFunctionSymbol("fileTextToString", [FILE_TEXT_TYPE], STRING_TYPE),
]);

export const STDLIB_MODULES: ReadonlyMap<string, StdlibModuleDefinition> = new Map([
  [STDLIB_MATH.path, STDLIB_MATH],
  [STDLIB_PHYSICS.path, STDLIB_PHYSICS],
  [STDLIB_DATA.path, STDLIB_DATA],
]);

export function isStdlibModulePath(path: string): boolean {
  return STDLIB_MODULES.has(path);
}

export function getStdlibModule(path: string): StdlibModuleDefinition | undefined {
  return STDLIB_MODULES.get(path);
}

export function getStdlibExportNames(path: string): ReadonlySet<string> | undefined {
  return STDLIB_MODULES.get(path)?.exportedNames;
}

export const STDLIB_RUNTIME_TYPES = {
  AudioBus: AUDIO_BUS_TYPE,
  FileTextBuffer: FILE_TEXT_TYPE,
  JsonValue: JSON_VALUE_TYPE,
  Light: LIGHT_TYPE,
} as const;
