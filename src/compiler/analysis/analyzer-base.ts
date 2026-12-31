import { DiagnosticBag, type Diagnostic } from "../common/diagnostics";
import { Environment } from "./environment";
import type { ModuleGraph } from "../pipeline/compiler";
import {
  AssignmentExpr,
  ArrayLiteralExpr,
  AwaitExpr,
  BinaryExpr,
  CallExpr,
  CastExpr,
  GetExpr,
  GroupingExpr,
  IndexExpr,
  LiteralExpr,
  MemberCallExpr,
  RollExpr,
  SpawnExpr,
  StructInitExpr,
  UnaryExpr,
  VariableExpr,
  type AssignmentTarget,
  type Expr,
} from "../frontend/ast/expr";
import {
  ActionDeclStmt,
  BlockStmt,
  ClearStmt,
  ComponentDeclStmt,
  DestroyStmt,
  DrawCircleStmt,
  DrawRectStmt,
  DrawStmt,
  EntityDeclStmt,
  EnumDeclStmt,
  ExpressionStmt,
  ForStmt,
  ImportStmt,
  IfStmt,
  PrefabDeclStmt,
  Program,
  ResourceDeclStmt,
  ReturnStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  UseComponentStmt,
  TypeRef,
  type Stmt,
  type EnumMember,
  type StructField,
  type TypeParameter,
} from "../frontend/ast/stmt";
import { OperatorTokenKind, type Token } from "../frontend/lexer/token";
import {
  getNativeBindings,
  resolveNativeBinding,
  type NativeBindingHandler,
} from "../backend/cpp/bindings";
import { getStdlibModule, isStdlibModulePath } from "../stdlib";
import {
  ArrayType,
  BOOLEAN_TYPE,
  BUILTIN_NATIVE_TYPES,
  COLOR_TYPE,
  EntityHandleType,
  ERROR_TYPE,
  FLOAT_TYPE,
  FunctionType,
  INT_TYPE,
  NULL_TYPE,
  NamedType,
  PrefabType,
  QueryType,
  SOUND_TYPE,
  SPRITE_TYPE,
  STRING_TYPE,
  TASK_TYPE,
  TaskType,
  TypeParameterType,
  NullableType,
  UNKNOWN_TYPE,
  VOID_TYPE,
  isArrayType,
  isAssignable,
  isBooleanType,
  isCastable,
  isEntityHandleType,
  isFloatType,
  isFunctionType,
  isIntType,
  isNamedType,
  isNumericType,
  isNullType,
  isPrefabType,
  isQueryBundleStructType,
  isQueryType,
  isSameType,
  isStringType,
  isTaskType,
  resolveBuiltinTypeName,
  unwrapNullableType,
  type CallableMemberInfo,
  type GrimoireType,
  type SymbolInfo,
} from "./types";

export interface CallableContext {
  readonly kind: "action" | "tick";
  readonly functionType: FunctionType;
  readonly returns: GrimoireType[];
  readonly isAsync: boolean;
}

export interface AnalyzeOptions {
  readonly moduleGraph?: ModuleGraph | undefined;
}

export interface ModuleBinding {
  readonly path: string;
  readonly scope: Environment<SymbolInfo>;
  readonly exports: Map<string, SymbolInfo>;
}

export class AnalyzedProgram {
  constructor(
    public readonly program: Program,
    public readonly diagnostics: readonly Diagnostic[],
    private readonly nodeTypes: ReadonlyMap<object, GrimoireType>,
    private readonly nodeSymbols: ReadonlyMap<object, SymbolInfo>,
    public readonly namedTypes: ReadonlyMap<string, NamedType>,
    private readonly nodeSourcePaths: ReadonlyMap<object, string>,
  ) {}

  public hasErrors(): boolean {
    return this.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  }

  public getType(node: object): GrimoireType | undefined {
    return this.nodeTypes.get(node);
  }

  public getSymbol(node: object): SymbolInfo | undefined {
    return this.nodeSymbols.get(node);
  }

  public getSourcePath(node: object): string | undefined {
    return this.nodeSourcePaths.get(node);
  }
}

export abstract class AnalyzerBase {
  protected diagnostics = new DiagnosticBag();
  protected nodeTypes = new Map<object, GrimoireType>();
  protected nodeSymbols = new Map<object, SymbolInfo>();
  protected namedTypes = new Map<string, NamedType>();
  protected nativeTypes = new Map<string, NamedType>();
  protected declaredTopLevelSymbols = new Map<string, SymbolInfo>();
  protected globalScope = new Environment<SymbolInfo>();
  protected callableStack: CallableContext[] = [];
  protected loopDepth = 0;
  protected typeParameterScopes: Map<string, TypeParameterType>[] = [];
  protected namedTypeInstantiations = new Map<string, NamedType>();
  protected moduleGraph: ModuleGraph | undefined = undefined;
  protected moduleBindings = new Map<string, ModuleBinding>();
  protected fallbackModulePath = "<main>";
  protected currentSourcePath: string | undefined = undefined;

  protected resolveParameterTypeRef(
    typeRef: TypeRef,
    owner: NamedType | undefined,
    callableKind: "action" | "tick",
  ): GrimoireType {
    const resolved = this.resolveTypeRef(typeRef);

    if (
      callableKind === "tick" &&
      owner?.kind === "system" &&
      (
        resolved instanceof QueryType ||
        (resolved instanceof ArrayType && isEntityHandleType(resolved.elementType))
      )
    ) {
      return resolved;
    }

    return resolved;
  }

  protected resolveVisibleNamedType(name: string): NamedType | undefined {
    const symbol = this.globalScope.lookup(name);

    if (symbol?.type instanceof NamedType) {
      return symbol.type;
    }

    return undefined;
  }

  protected lookupTypeParameter(name: string): TypeParameterType | undefined {
    for (let index = this.typeParameterScopes.length - 1; index >= 0; index -= 1) {
      const scope = this.typeParameterScopes[index];
      const parameter = scope?.get(name);

      if (parameter !== undefined) {
        return parameter;
      }
    }

    return undefined;
  }

  protected resolveTypeRef(typeRef: TypeRef): GrimoireType {
    const specialType = this.resolveSpecialTypeRef(typeRef);

    if (specialType !== undefined) {
      return specialType;
    }

    const typeParameter = this.lookupTypeParameter(typeRef.name.lexeme);

    if (typeParameter !== undefined) {
      if (typeRef.typeArguments.length > 0) {
        this.report(
          typeRef.name,
          `Type parameter '${typeRef.name.lexeme}' does not accept type arguments.`,
        );
        return ERROR_TYPE;
      }

      return this.wrapNullableType(this.wrapArrayType(typeParameter, typeRef.arrayDepth), typeRef);
    }

    const builtin = resolveBuiltinTypeName(typeRef.name.lexeme);

    if (builtin !== undefined) {
      if (typeRef.typeArguments.length > 0) {
        this.report(typeRef.name, `Builtin type '${typeRef.name.lexeme}' does not accept type arguments.`);
        return ERROR_TYPE;
      }

      return this.wrapNullableType(this.wrapArrayType(builtin, typeRef.arrayDepth), typeRef);
    }

    const namedType =
      this.resolveVisibleNamedType(typeRef.name.lexeme) ??
      this.nativeTypes.get(typeRef.name.lexeme);

    if (namedType !== undefined) {
      if (namedType.typeParameters.length === 0 && typeRef.typeArguments.length > 0) {
        this.report(typeRef.name, `Type '${typeRef.name.lexeme}' does not accept type arguments.`);
        return ERROR_TYPE;
      }

      if (namedType.typeParameters.length > 0 && typeRef.typeArguments.length !== namedType.typeParameters.length) {
        this.report(
          typeRef.name,
          `Type '${typeRef.name.lexeme}' expects ${namedType.typeParameters.length} type arguments but received ${typeRef.typeArguments.length}.`,
        );
        return ERROR_TYPE;
      }

      const resolvedNamedType =
        namedType.typeParameters.length === 0
          ? namedType
          : this.instantiateNamedType(
            namedType,
            typeRef.typeArguments.map((argument) => this.resolveTypeRef(argument)),
          );
      const baseType =
        resolvedNamedType.kind === "entity"
          ? new EntityHandleType(resolvedNamedType)
          : resolvedNamedType;
      return this.wrapNullableType(this.wrapArrayType(baseType, typeRef.arrayDepth), typeRef);
    }

    this.report(typeRef.name, `Unknown type '${typeRef.displayName}'.`);
    return ERROR_TYPE;
  }

  protected instantiateNamedType(
    baseType: NamedType,
    typeArguments: readonly GrimoireType[],
  ): NamedType {
    if (baseType.typeParameters.length === 0) {
      return baseType;
    }

    const cacheKey = `${baseType.kind}:${baseType.name}<${typeArguments.map((argument) => argument.displayName).join(",")}>`;
    const cached = this.namedTypeInstantiations.get(cacheKey);

    if (cached !== undefined) {
      return cached;
    }

    const instantiated = new NamedType(
      baseType.kind,
      baseType.name,
      baseType.typeParameters,
      typeArguments,
      baseType.templateBase ?? baseType,
    );
    this.namedTypeInstantiations.set(cacheKey, instantiated);

    const substitutions = new Map<string, GrimoireType>();
    baseType.typeParameters.forEach((parameter, index) => {
      substitutions.set(parameter, typeArguments[index] ?? ERROR_TYPE);
    });

    for (const field of baseType.fields.values()) {
      instantiated.fields.set(field.name, {
        ...field,
        type: this.substituteType(field.type, substitutions),
      });
    }

    for (const callable of baseType.callables.values()) {
      instantiated.callables.set(callable.name, {
        ...callable,
        owner: instantiated,
        type: this.substituteFunctionType(callable.type, substitutions),
      });
    }

    return instantiated;
  }

  protected substituteFunctionType(
    type: FunctionType,
    substitutions: ReadonlyMap<string, GrimoireType>,
  ): FunctionType {
    return new FunctionType(
      type.name,
      type.parameters.map((parameter) => this.substituteType(parameter, substitutions)),
      this.substituteType(type.returnType, substitutions),
      type.isAsync,
    );
  }

  protected substituteNamedType(
    type: NamedType,
    substitutions: ReadonlyMap<string, GrimoireType>,
  ): NamedType {
    if (type.typeArguments.length === 0) {
      return type;
    }

    const baseType = type.templateBase ?? type;
    const substitutedArguments = type.typeArguments.map((argument) =>
      this.substituteType(argument, substitutions),
    );

    return this.instantiateNamedType(baseType, substitutedArguments);
  }

  protected substituteType(
    type: GrimoireType,
    substitutions: ReadonlyMap<string, GrimoireType>,
  ): GrimoireType {
    if (type instanceof TypeParameterType) {
      return substitutions.get(type.name) ?? type;
    }

    if (type instanceof ArrayType) {
      return new ArrayType(this.substituteType(type.elementType, substitutions));
    }

    if (type instanceof EntityHandleType) {
      const entityType = this.substituteNamedType(type.entityType, substitutions);
      return new EntityHandleType(entityType);
    }

    if (type instanceof QueryType) {
      const entityType = this.substituteNamedType(type.entityType, substitutions);
      return new QueryType(
        entityType,
        type.filters.map((filter) => ({
          mode: filter.mode,
          type: this.substituteNamedType(filter.type, substitutions),
        })),
      );
    }

    if (type instanceof PrefabType) {
      return new PrefabType(
        type.name,
        this.substituteNamedType(type.entityType, substitutions),
      );
    }

    if (type instanceof TaskType) {
      return new TaskType(this.substituteType(type.resultType, substitutions));
    }

    if (type instanceof NullableType) {
      return new NullableType(this.substituteType(type.baseType, substitutions));
    }

    if (type instanceof FunctionType) {
      return this.substituteFunctionType(type, substitutions);
    }

    if (type instanceof NamedType) {
      return this.substituteNamedType(type, substitutions);
    }

    return type;
  }

  protected resolveSpecialTypeRef(typeRef: TypeRef): GrimoireType | undefined {
    const normalizedName = typeRef.name.lexeme.toLowerCase();

    if (normalizedName === "handle") {
      if (typeRef.typeArguments.length !== 1) {
        this.report(typeRef.name, "Handle<T> expects exactly one entity type argument.");
        return ERROR_TYPE;
      }

      const entityTypeRef = typeRef.typeArguments[0];

      if (entityTypeRef === undefined) {
        return ERROR_TYPE;
      }

      const entityType = this.resolvePrefabEntityType(entityTypeRef);

      if (entityType === undefined) {
        return ERROR_TYPE;
      }

      return this.wrapNullableType(
        this.wrapArrayType(new EntityHandleType(entityType), typeRef.arrayDepth),
        typeRef,
      );
    }

    if (normalizedName === "query") {
      if (typeRef.typeArguments.length < 1) {
        this.report(typeRef.name, "Query<T> expects at least one type argument.");
        return ERROR_TYPE;
      }

      const entityTypeRef = typeRef.typeArguments[0];

      if (entityTypeRef === undefined) {
        return ERROR_TYPE;
      }

      const entityType = this.resolvePrefabEntityType(entityTypeRef);

      if (entityType === undefined) {
        return ERROR_TYPE;
      }

      const filters = [];

      for (const filterTypeRef of typeRef.typeArguments.slice(1)) {
        const filter = this.resolveQueryFilter(filterTypeRef);

        if (filter !== undefined) {
          filters.push(filter);
        }
      }

      return this.wrapNullableType(
        this.wrapArrayType(new QueryType(entityType, filters), typeRef.arrayDepth),
        typeRef,
      );
    }

    if (normalizedName === "with" || normalizedName === "without") {
      this.report(typeRef.name, `${typeRef.name.lexeme}<T> can only appear inside Query<...>.`);
      return ERROR_TYPE;
    }

    return undefined;
  }

  protected resolveQueryFilter(typeRef: TypeRef): QueryType["filters"][number] | undefined {
    const normalizedName = typeRef.name.lexeme.toLowerCase();

    if (normalizedName !== "with" && normalizedName !== "without") {
      this.report(typeRef.name, `Query filters must use With<T> or Without<T>, received '${typeRef.name.lexeme}'.`);
      return undefined;
    }

    if (typeRef.typeArguments.length !== 1) {
      this.report(typeRef.name, `${typeRef.name.lexeme}<T> expects exactly one filter type argument.`);
      return undefined;
    }

    const filterTypeRef = typeRef.typeArguments[0];

    if (filterTypeRef === undefined) {
      return undefined;
    }

    const filterType = this.resolveTypeRef(filterTypeRef);
    const namedFilterType =
      filterType instanceof EntityHandleType
        ? filterType.entityType
        : filterType instanceof NamedType
          ? filterType
          : undefined;

    if (
      namedFilterType === undefined ||
      (namedFilterType.kind !== "component" && namedFilterType.kind !== "entity")
    ) {
      this.report(
        typeRef.typeArguments[0]?.name ?? typeRef.name,
        `Query filters require entity or component types, received '${filterType.displayName}'.`,
      );
      return undefined;
    }

    return {
      mode: normalizedName === "with" ? "with" : "without",
      type: namedFilterType,
    };
  }

  protected resolvePrefabEntityType(typeRef: TypeRef): NamedType | undefined {
    const resolvedType = this.resolveTypeRef(typeRef);
    const entityType =
      resolvedType instanceof EntityHandleType
        ? resolvedType.entityType
        : resolvedType instanceof NamedType && resolvedType.kind === "entity"
          ? resolvedType
          : undefined;

    if (entityType === undefined) {
      this.report(typeRef.name, `Expected an entity type, received '${resolvedType.displayName}'.`);
      return undefined;
    }

    return entityType;
  }

  protected wrapArrayType(type: GrimoireType, arrayDepth: number): GrimoireType {
    let result = type;

    for (let depth = 0; depth < arrayDepth; depth += 1) {
      result = new ArrayType(result);
    }

    return result;
  }

  protected wrapNullableType(type: GrimoireType, typeRef: TypeRef): GrimoireType {
    if (!typeRef.nullable || type === ERROR_TYPE) {
      return type;
    }

    return new NullableType(type);
  }

  protected expressionToken(expression: Expr): Token | undefined {
    if (expression instanceof LiteralExpr) {
      return expression.token;
    }

    if (expression instanceof VariableExpr) {
      return expression.name;
    }

    if (expression instanceof UnaryExpr) {
      return expression.operator;
    }

    if (expression instanceof BinaryExpr) {
      return expression.operator;
    }

    if (expression instanceof CastExpr) {
      return expression.keyword;
    }

    if (expression instanceof SpawnExpr || expression instanceof RollExpr) {
      return expression.keyword;
    }

    if (expression instanceof GetExpr || expression instanceof MemberCallExpr) {
      return expression.name;
    }

    if (expression instanceof CallExpr) {
      return expression.closingParen;
    }

    if (expression instanceof IndexExpr || expression instanceof ArrayLiteralExpr) {
      return expression.closingBracket;
    }

    if (expression instanceof StructInitExpr) {
      return expression.structName;
    }

    if (expression instanceof AssignmentExpr) {
      return expression.operator;
    }

    if (expression instanceof GroupingExpr) {
      return this.expressionToken(expression.expression);
    }

    return undefined;
  }

  protected report(
    token: { line: number; column: number },
    message: string,
    hint?: string,
  ): void {
    this.diagnostics.report(
      "analyzer",
      token.line,
      token.column,
      message,
      "error",
      this.currentSourcePath,
      hint,
    );
  }

  protected warn(
    token: { line: number; column: number },
    message: string,
    hint?: string,
  ): void {
    this.diagnostics.report(
      "analyzer",
      token.line,
      token.column,
      message,
      "warning",
      this.currentSourcePath,
      hint,
    );
  }
}
