export type PrimitiveTypeName =
  | "int"
  | "float"
  | "string"
  | "boolean"
  | "void"
  | "unknown";

export type NamedTypeKind =
  | "entity"
  | "component"
  | "system"
  | "resource"
  | "enum"
  | "struct"
  | "native";

export type SymbolKind =
  | "variable"
  | "parameter"
  | "field"
  | "prefab"
  | "sprite"
  | "struct"
  | "action"
  | "tick"
  | "entity"
  | "component"
  | "system"
  | "resource"
  | "enum";

export abstract class GrimoireType {
  public abstract readonly kind: string;
  public abstract readonly displayName: string;
}

export class PrimitiveType extends GrimoireType {
  public readonly kind = "primitive";

  constructor(public readonly displayName: PrimitiveTypeName) {
    super();
  }
}

export class ErrorType extends GrimoireType {
  public readonly kind = "error";
  public readonly displayName = "<error>";
}

export class NullType extends GrimoireType {
  public readonly kind = "null";
  public readonly displayName = "null";
}

export class ArrayType extends GrimoireType {
  public readonly kind = "array";

  constructor(public readonly elementType: GrimoireType) {
    super();
  }

  public get displayName(): string {
    return `${this.elementType.displayName}[]`;
  }
}

export class TypeParameterType extends GrimoireType {
  public readonly kind = "type-parameter";

  constructor(public readonly name: string) {
    super();
  }

  public get displayName(): string {
    return this.name;
  }
}

export class EntityHandleType extends GrimoireType {
  public readonly kind = "entity-handle";

  constructor(public readonly entityType: NamedType) {
    super();
  }

  public get displayName(): string {
    return `Handle<${this.entityType.displayName}>`;
  }
}

export class NullableType extends GrimoireType {
  public readonly kind = "nullable";

  constructor(public readonly baseType: GrimoireType) {
    super();
  }

  public get displayName(): string {
    return `${this.baseType.displayName}?`;
  }
}

export class FunctionType extends GrimoireType {
  public readonly kind = "function";

  constructor(
    public readonly name: string,
    public readonly parameters: readonly GrimoireType[],
    public returnType: GrimoireType,
    public readonly isAsync = false,
  ) {
    super();
  }

  public get displayName(): string {
    const parameters = this.parameters.map((parameter) => parameter.displayName).join(", ");
    return `${this.isAsync ? "async " : ""}fn(${parameters}) -> ${this.returnType.displayName}`;
  }
}

export class TaskType extends GrimoireType {
  public readonly kind = "task";

  constructor(public readonly resultType: GrimoireType = VOID_TYPE) {
    super();
  }

  public get displayName(): string {
    return `Task<${this.resultType.displayName}>`;
  }
}

export type QueryFilterMode = "with" | "without";

export interface QueryFilter {
  readonly mode: QueryFilterMode;
  readonly type: NamedType;
}

export class QueryType extends GrimoireType {
  public readonly kind = "query";

  constructor(
    public readonly entityType: NamedType,
    public readonly filters: readonly QueryFilter[],
  ) {
    super();
  }

  public get displayName(): string {
    const filters = this.filters.map((filter) => {
      const prefix = filter.mode === "with" ? "With" : "Without";
      return `${prefix}<${filter.type.displayName}>`;
    });
    return `Query<${[this.entityType.displayName, ...filters].join(", ")}>`;
  }
}

export class PrefabType extends GrimoireType {
  public readonly kind = "prefab";

  constructor(
    public readonly name: string,
    public readonly entityType: NamedType,
  ) {
    super();
  }

  public get displayName(): string {
    return `Prefab<${this.entityType.displayName}>`;
  }
}

export interface FieldMemberInfo {
  readonly kind: "field";
  readonly name: string;
  readonly type: GrimoireType;
  readonly mutable: boolean;
  readonly declaration: object;
}

export interface CallableMemberInfo {
  readonly kind: "action" | "tick";
  readonly name: string;
  readonly type: FunctionType;
  readonly declaration: object;
  readonly owner?: NamedType | undefined;
}

export type NamedMemberInfo = FieldMemberInfo | CallableMemberInfo;

export class NamedType extends GrimoireType {
  public readonly fields = new Map<string, FieldMemberInfo>();
  public readonly callables = new Map<string, CallableMemberInfo>();

  constructor(
    public readonly kind: NamedTypeKind,
    public readonly name: string,
    public readonly typeParameters: readonly string[] = [],
    public readonly typeArguments: readonly GrimoireType[] = [],
    public readonly templateBase?: NamedType,
    public readonly emittedName = name,
  ) {
    super();
  }

  public get displayName(): string {
    if (this.typeArguments.length === 0) {
      return this.name;
    }

    return `${this.name}<${this.typeArguments.map((argument) => argument.displayName).join(", ")}>`;
  }
}

export interface SymbolInfo {
  readonly name: string;
  readonly kind: SymbolKind;
  readonly type: GrimoireType;
  readonly mutable: boolean;
  readonly declaration?: object | undefined;
  readonly owner?: NamedType | undefined;
}

function createNativeType(name: string, emittedName = name): NamedType {
  return new NamedType("native", name, [], [], undefined, emittedName);
}

export const INT_TYPE = new PrimitiveType("int");
export const FLOAT_TYPE = new PrimitiveType("float");
export const STRING_TYPE = new PrimitiveType("string");
export const BOOLEAN_TYPE = new PrimitiveType("boolean");
export const VOID_TYPE = new PrimitiveType("void");
export const UNKNOWN_TYPE = new PrimitiveType("unknown");
export const ERROR_TYPE = new ErrorType();
export const NULL_TYPE = new NullType();
export const TASK_TYPE = new TaskType(VOID_TYPE);

export const VECTOR2_TYPE = createNativeType("Vector2");
export const VECTOR3_TYPE = createNativeType("Vector3");
export const MATRIX4X4_TYPE = createNativeType("Matrix4x4", "Matrix");
export const QUATERNION_TYPE = createNativeType("Quaternion");
export const COLOR_TYPE = createNativeType("Color");
export const TEXTURE2D_TYPE = createNativeType("Texture2D");
export const RENDER_TEXTURE_TYPE = createNativeType("RenderTexture2D");
export const MODEL_TYPE = createNativeType("Model");
export const SHADER_TYPE = createNativeType("Shader");
export const CAMERA2D_TYPE = createNativeType("Camera2D");
export const CAMERA3D_TYPE = createNativeType("Camera3D");
export const SOUND_TYPE = createNativeType("Sound");
export const MUSIC_TYPE = createNativeType("Music");
export const RECTANGLE_TYPE = createNativeType("Rectangle");
export const BOUNDING_BOX_TYPE = createNativeType("BoundingBox");
export const RAY_TYPE = createNativeType("Ray");
export const RAY_COLLISION_TYPE = createNativeType("RayCollision");
export const MATERIAL_TYPE = createNativeType("Material");
export const MATERIAL_MAP_TYPE = createNativeType("MaterialMap");
export const FONT_TYPE = createNativeType("Font");
export const LIGHT_TYPE = createNativeType("Light", "grimoire::Light");
export const AUDIO_BUS_TYPE = createNativeType("AudioBus", "grimoire::AudioBus");
export const FILE_TEXT_TYPE = createNativeType("FileTextBuffer", "grimoire::FileTextBuffer");
export const JSON_VALUE_TYPE = createNativeType("JsonValue", "grimoire::JsonValue");

export const RAYLIB_KEY_NAMES: readonly string[] = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
  "X",
  "Y",
  "Z",
  "ZERO",
  "ONE",
  "TWO",
  "THREE",
  "FOUR",
  "FIVE",
  "SIX",
  "SEVEN",
  "EIGHT",
  "NINE",
  "SPACE",
  "ENTER",
  "ESCAPE",
  "TAB",
  "BACKSPACE",
  "DELETE",
  "INSERT",
  "HOME",
  "END",
  "PAGE_UP",
  "PAGE_DOWN",
  "LEFT",
  "RIGHT",
  "UP",
  "DOWN",
  "LEFT_SHIFT",
  "RIGHT_SHIFT",
  "LEFT_CONTROL",
  "RIGHT_CONTROL",
  "LEFT_ALT",
  "RIGHT_ALT",
  "LEFT_SUPER",
  "RIGHT_SUPER",
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
  "APOSTROPHE",
  "COMMA",
  "MINUS",
  "PERIOD",
  "SLASH",
  "SEMICOLON",
  "EQUAL",
  "LEFT_BRACKET",
  "BACKSLASH",
  "RIGHT_BRACKET",
  "GRAVE",
  "CAPS_LOCK",
  "NUM_LOCK",
  "SCROLL_LOCK",
  "PRINT_SCREEN",
  "PAUSE",
] as const;

export const KEY_TYPE = new NamedType("enum", "Key", [], [], undefined, "KeyboardKey");

for (const keyName of RAYLIB_KEY_NAMES) {
  KEY_TYPE.fields.set(keyName, {
    kind: "field",
    name: keyName,
    type: KEY_TYPE,
    mutable: false,
    declaration: KEY_TYPE,
  });
}

export const SPRITE_TYPE = TEXTURE2D_TYPE;

export const BUILTIN_NATIVE_TYPES: ReadonlyMap<string, NamedType> = new Map<
  string,
  NamedType
>([
  ["Vector2", VECTOR2_TYPE],
  ["Vector3", VECTOR3_TYPE],
  ["Matrix4x4", MATRIX4X4_TYPE],
  ["Quaternion", QUATERNION_TYPE],
  ["Color", COLOR_TYPE],
  ["Texture2D", TEXTURE2D_TYPE],
  ["RenderTexture2D", RENDER_TEXTURE_TYPE],
  ["Model", MODEL_TYPE],
  ["Shader", SHADER_TYPE],
  ["Camera2D", CAMERA2D_TYPE],
  ["Camera3D", CAMERA3D_TYPE],
  ["Sound", SOUND_TYPE],
  ["Music", MUSIC_TYPE],
  ["Rectangle", RECTANGLE_TYPE],
  ["BoundingBox", BOUNDING_BOX_TYPE],
  ["Ray", RAY_TYPE],
  ["RayCollision", RAY_COLLISION_TYPE],
  ["Material", MATERIAL_TYPE],
  ["MaterialMap", MATERIAL_MAP_TYPE],
  ["Font", FONT_TYPE],
  ["Light", LIGHT_TYPE],
  ["AudioBus", AUDIO_BUS_TYPE],
  ["Key", KEY_TYPE],
]);

export function isNamedType(type: GrimoireType): type is NamedType {
  return type instanceof NamedType;
}

export function isFunctionType(type: GrimoireType): type is FunctionType {
  return type instanceof FunctionType;
}

export function isArrayType(type: GrimoireType): type is ArrayType {
  return type instanceof ArrayType;
}

export function isEntityHandleType(type: GrimoireType): type is EntityHandleType {
  return type instanceof EntityHandleType;
}

export function isTypeParameterType(type: GrimoireType): type is TypeParameterType {
  return type instanceof TypeParameterType;
}

export function isQueryType(type: GrimoireType): type is QueryType {
  return type instanceof QueryType;
}

export function isQueryFieldType(type: GrimoireType): boolean {
  return isQueryType(type) || (isArrayType(type) && isEntityHandleType(type.elementType));
}

export function isQueryBundleStructType(type: GrimoireType): type is NamedType {
  if (!(type instanceof NamedType) || type.kind !== "struct" || type.fields.size === 0) {
    return false;
  }

  for (const field of type.fields.values()) {
    if (!isQueryFieldType(field.type)) {
      return false;
    }
  }

  return true;
}

export function isPrefabType(type: GrimoireType): type is PrefabType {
  return type instanceof PrefabType;
}

export function isNullableType(type: GrimoireType): type is NullableType {
  return type instanceof NullableType;
}

export function isTaskType(type: GrimoireType): type is TaskType {
  return type instanceof TaskType;
}

export function isNullType(type: GrimoireType): boolean {
  return type === NULL_TYPE;
}

export function isIntType(type: GrimoireType): boolean {
  return type === INT_TYPE;
}

export function isFloatType(type: GrimoireType): boolean {
  return type === FLOAT_TYPE;
}

export function isNumericType(type: GrimoireType): boolean {
  return type === INT_TYPE || type === FLOAT_TYPE;
}

export function isStringType(type: GrimoireType): boolean {
  return type === STRING_TYPE;
}

export function isBooleanType(type: GrimoireType): boolean {
  return type === BOOLEAN_TYPE;
}

export function unwrapNullableType(type: GrimoireType): GrimoireType {
  return type instanceof NullableType ? type.baseType : type;
}

export function resolveBuiltinTypeName(name: string): GrimoireType | undefined {
  switch (name.toLowerCase()) {
    case "int":
      return INT_TYPE;
    case "float":
      return FLOAT_TYPE;
    case "string":
      return STRING_TYPE;
    case "boolean":
      return BOOLEAN_TYPE;
    case "void":
      return VOID_TYPE;
    default:
      return undefined;
  }
}

export function isSameType(left: GrimoireType, right: GrimoireType): boolean {
  if (left === right) {
    return true;
  }

  if (left instanceof NamedType && right instanceof NamedType) {
    return (
      left.kind === right.kind &&
      left.name === right.name &&
      left.typeArguments.length === right.typeArguments.length &&
      left.typeArguments.every((argument, index) => {
        const other = right.typeArguments[index];
        return other !== undefined && isSameType(argument, other);
      })
    );
  }

  if (left instanceof TypeParameterType && right instanceof TypeParameterType) {
    return left.name === right.name;
  }

  if (left instanceof EntityHandleType && right instanceof EntityHandleType) {
    return isSameType(left.entityType, right.entityType);
  }

  if (left instanceof QueryType && right instanceof QueryType) {
    return (
      isSameType(left.entityType, right.entityType) &&
      left.filters.length === right.filters.length &&
      left.filters.every((filter, index) => {
        const other = right.filters[index];
        return (
          other !== undefined &&
          filter.mode === other.mode &&
          isSameType(filter.type, other.type)
        );
      })
    );
  }

  if (left instanceof PrefabType && right instanceof PrefabType) {
    return left.name === right.name && isSameType(left.entityType, right.entityType);
  }

  if (left instanceof ArrayType && right instanceof ArrayType) {
    return isSameType(left.elementType, right.elementType);
  }

  if (left instanceof TaskType && right instanceof TaskType) {
    return isSameType(left.resultType, right.resultType);
  }

  if (left instanceof NullableType && right instanceof NullableType) {
    return isSameType(left.baseType, right.baseType);
  }

  if (left instanceof FunctionType && right instanceof FunctionType) {
    if (left.parameters.length !== right.parameters.length) {
      return false;
    }

    for (let index = 0; index < left.parameters.length; index += 1) {
      const leftParameter = left.parameters[index];
      const rightParameter = right.parameters[index];

      if (leftParameter === undefined || rightParameter === undefined) {
        return false;
      }

      if (!isSameType(leftParameter, rightParameter)) {
        return false;
      }
    }

    return left.isAsync === right.isAsync && isSameType(left.returnType, right.returnType);
  }

  return false;
}

export function isAssignable(target: GrimoireType, source: GrimoireType): boolean {
  if (target === ERROR_TYPE || source === ERROR_TYPE) {
    return true;
  }

  if (target === UNKNOWN_TYPE || source === UNKNOWN_TYPE) {
    return true;
  }

  if (target instanceof NullableType) {
    if (source === NULL_TYPE) {
      return true;
    }

    if (source instanceof NullableType) {
      return isAssignable(target.baseType, source.baseType);
    }

    return isAssignable(target.baseType, source);
  }

  if (source === NULL_TYPE) {
    return false;
  }

  return isSameType(target, source);
}

export function isCastable(target: GrimoireType, source: GrimoireType): boolean {
  if (target === ERROR_TYPE || source === ERROR_TYPE) {
    return true;
  }

  if (isSameType(target, source)) {
    return true;
  }

  return isNumericType(target) && isNumericType(source);
}
