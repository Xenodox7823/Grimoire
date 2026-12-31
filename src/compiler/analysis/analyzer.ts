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

interface CallableContext {
  readonly kind: "action" | "tick";
  readonly functionType: FunctionType;
  readonly returns: GrimoireType[];
  readonly isAsync: boolean;
}

export interface AnalyzeOptions {
  readonly moduleGraph?: ModuleGraph | undefined;
}

interface ModuleBinding {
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

export class SemanticAnalyzer {
  private diagnostics = new DiagnosticBag();
  private nodeTypes = new Map<object, GrimoireType>();
  private nodeSymbols = new Map<object, SymbolInfo>();
  private namedTypes = new Map<string, NamedType>();
  private nativeTypes = new Map<string, NamedType>();
  private declaredTopLevelSymbols = new Map<string, SymbolInfo>();
  private globalScope = new Environment<SymbolInfo>();
  private callableStack: CallableContext[] = [];
  private typeParameterScopes: Map<string, TypeParameterType>[] = [];
  private namedTypeInstantiations = new Map<string, NamedType>();
  private moduleGraph: ModuleGraph | undefined = undefined;
  private moduleBindings = new Map<string, ModuleBinding>();
  private fallbackModulePath = "<main>";
  private currentSourcePath: string | undefined = undefined;

  public analyze(program: Program, options: AnalyzeOptions = {}): AnalyzedProgram {
    this.reset(options.moduleGraph);
    this.initializeModules(program);
    this.initializeStdlibModules();
    this.predeclareTopLevelTypes(program);
    this.resolveImports(program);
    this.predeclareTopLevelValues(program);
    this.resolveImports(program);
    this.prepareDeclarations(program);

    const runtimeScopes = new Map<string, Environment<SymbolInfo>>();
    for (const binding of this.moduleBindings.values()) {
      runtimeScopes.set(binding.path, new Environment<SymbolInfo>(binding.scope));
    }

    const hasExplicitTopLevelWindow = program.statements.some(
      (statement) => statement instanceof WindowDecl,
    );
    let hasSeenTopLevelWindow = false;

    for (const statement of program.statements) {
      const moduleScope = this.moduleScopeForNode(statement);
      const modulePath = this.modulePathForNode(statement);
      const runtimeScope =
        runtimeScopes.get(modulePath) ?? new Environment<SymbolInfo>(moduleScope);

      if (statement instanceof WindowDecl) {
        hasSeenTopLevelWindow = true;
      }

      if (
        statement instanceof SpriteDecl &&
        hasExplicitTopLevelWindow &&
        !hasSeenTopLevelWindow
      ) {
        this.report(
          statement.keyword,
          "Top-level sprite declarations must appear after the first window declaration.",
        );
      }

      this.withModuleScope(modulePath, moduleScope, () => {
        this.analyzeTopLevelStatement(statement, runtimeScope);
      });

      if (!runtimeScopes.has(modulePath)) {
        runtimeScopes.set(modulePath, runtimeScope);
      }
    }

    return new AnalyzedProgram(
      program,
      this.diagnostics.all(),
      new Map(this.nodeTypes),
      new Map(this.nodeSymbols),
      new Map(this.namedTypes),
      new Map(this.moduleGraph?.nodeSourcePaths ?? []),
    );
  }

  private reset(moduleGraph: ModuleGraph | undefined): void {
    this.diagnostics = new DiagnosticBag();
    this.nodeTypes = new Map<object, GrimoireType>();
    this.nodeSymbols = new Map<object, SymbolInfo>();
    this.namedTypes = new Map<string, NamedType>();
    this.nativeTypes = new Map<string, NamedType>();
    this.declaredTopLevelSymbols = new Map<string, SymbolInfo>();
    this.globalScope = new Environment<SymbolInfo>();
    this.callableStack = [];
    this.typeParameterScopes = [];
    this.namedTypeInstantiations = new Map<string, NamedType>();
    this.moduleGraph = moduleGraph;
    this.moduleBindings = new Map<string, ModuleBinding>();
    this.currentSourcePath = undefined;

    for (const [name, type] of BUILTIN_NATIVE_TYPES.entries()) {
      this.nativeTypes.set(name, type);
    }
  }

  private predeclareTopLevelTypes(program: Program): void {
    for (const statement of program.statements) {
      const moduleScope = this.moduleScopeForNode(statement);
      const modulePath = this.modulePathForNode(statement);

      this.withModuleScope(modulePath, moduleScope, () => {
        if (statement instanceof EntityDeclStmt) {
          this.registerNamedType(statement, "entity");
        } else if (statement instanceof ComponentDeclStmt) {
          this.registerNamedType(statement, "component");
        } else if (statement instanceof SystemDeclStmt) {
          this.registerNamedType(statement, "system");
        } else if (statement instanceof ResourceDeclStmt) {
          this.registerNamedType(statement, "resource");
        } else if (statement instanceof EnumDeclStmt) {
          this.registerNamedType(statement, "enum");
        } else if (statement instanceof StructDeclStmt) {
          this.registerNamedType(statement, "struct");
        }
      });
    }
  }

  private predeclareTopLevelValues(program: Program): void {
    for (const statement of program.statements) {
      const moduleScope = this.moduleScopeForNode(statement);
      const modulePath = this.modulePathForNode(statement);

      this.withModuleScope(modulePath, moduleScope, () => {
        if (statement instanceof ActionDeclStmt) {
          this.predeclareCallable(statement, this.globalScope, undefined, "action");
          this.exportSymbol(statement.name.lexeme, statement);
        } else if (statement instanceof PrefabDeclStmt) {
          this.registerPrefab(statement);
        } else if (statement instanceof SpriteDecl) {
          this.registerSprite(statement, this.globalScope);
        }
      });
    }
  }

  private initializeModules(program: Program): void {
    if (this.moduleGraph === undefined) {
      this.moduleBindings.set(this.fallbackModulePath, {
        path: this.fallbackModulePath,
        scope: this.globalScope,
        exports: new Map<string, SymbolInfo>(),
      });

      for (const statement of program.statements) {
        if (
          statement instanceof ImportStmt &&
          typeof statement.path.literal === "string" &&
          isStdlibModulePath(statement.path.literal)
        ) {
          this.moduleBindings.set(statement.path.literal, {
            path: statement.path.literal,
            scope: new Environment<SymbolInfo>(),
            exports: new Map<string, SymbolInfo>(),
          });
        }
      }

      return;
    }

    for (const unit of this.moduleGraph.units.values()) {
      const scope =
        unit.path === this.moduleGraph.rootPath
          ? this.globalScope
          : new Environment<SymbolInfo>();
      this.moduleBindings.set(unit.path, {
        path: unit.path,
        scope,
        exports: new Map<string, SymbolInfo>(),
      });
    }

    for (const statement of program.statements) {
      const modulePath = this.modulePathForNode(statement);

      if (!this.moduleBindings.has(modulePath)) {
        this.moduleBindings.set(modulePath, {
          path: modulePath,
          scope: modulePath === this.fallbackModulePath ? this.globalScope : new Environment<SymbolInfo>(),
          exports: new Map<string, SymbolInfo>(),
        });
      }
    }
  }

  private initializeStdlibModules(): void {
    for (const binding of this.moduleBindings.values()) {
      const stdlibModule = getStdlibModule(binding.path);

      if (stdlibModule === undefined) {
        continue;
      }

      for (const [name, symbol] of stdlibModule.exports) {
        binding.scope.define(name, symbol);
        binding.exports.set(name, symbol);
      }
    }
  }

  private resolveImports(program: Program): void {
    if (this.moduleGraph === undefined) {
      const fallbackBinding = this.moduleBindings.get(this.fallbackModulePath);

      if (fallbackBinding === undefined) {
        return;
      }

      this.withModuleScope(this.fallbackModulePath, fallbackBinding.scope, () => {
        for (const statement of program.statements) {
          if (
            !(statement instanceof ImportStmt) ||
            typeof statement.path.literal !== "string" ||
            !isStdlibModulePath(statement.path.literal)
          ) {
            continue;
          }

          const importedBinding = this.moduleBindings.get(statement.path.literal);

          if (importedBinding === undefined) {
            continue;
          }

          this.bindImportedSymbols(fallbackBinding, importedBinding, statement);
        }
      });
      return;
    }

    for (const unit of this.moduleGraph.units.values()) {
      const moduleBinding = this.moduleBindings.get(unit.path);

      if (moduleBinding === undefined) {
        continue;
      }

      this.withModuleScope(unit.path, moduleBinding.scope, () => {
        for (const importStatement of unit.imports) {
          const importedPath = this.moduleGraph?.importTargets.get(importStatement);
          const importedBinding =
            importedPath === undefined ? undefined : this.moduleBindings.get(importedPath);

          if (importedBinding === undefined) {
            continue;
          }

          this.bindImportedSymbols(moduleBinding, importedBinding, importStatement);
        }
      });
    }
  }

  private bindImportedSymbols(
    targetBinding: ModuleBinding,
    importedBinding: ModuleBinding,
    importStatement: ImportStmt,
  ): void {
    for (const specifier of importStatement.specifiers) {
      const symbol = importedBinding.exports.get(specifier.name.lexeme);

      if (symbol === undefined) {
        continue;
      }

      const existing = targetBinding.scope.lookupLocal(specifier.name.lexeme);

      if (existing !== undefined && existing !== symbol) {
        this.report(
          specifier.name,
          `Imported symbol '${specifier.name.lexeme}' conflicts with an existing declaration in this module.`,
        );
        continue;
      }

      targetBinding.scope.define(specifier.name.lexeme, symbol);
    }
  }

  private prepareDeclarations(program: Program): void {
    const prepare = <T extends Stmt>(
      predicate: (statement: Stmt) => statement is T,
      visit: (statement: T) => void,
    ): void => {
      for (const statement of program.statements) {
        if (!predicate(statement)) {
          continue;
        }

        const moduleScope = this.moduleScopeForNode(statement);
        const modulePath = this.modulePathForNode(statement);
        this.withModuleScope(modulePath, moduleScope, () => visit(statement));
      }
    };

    prepare(
      (statement): statement is EnumDeclStmt => statement instanceof EnumDeclStmt,
      (statement) => this.prepareEnumDeclaration(statement),
    );
    prepare(
      (statement): statement is StructDeclStmt => statement instanceof StructDeclStmt,
      (statement) => this.prepareStructDeclaration(statement),
    );
    prepare(
      (statement): statement is ComponentDeclStmt => statement instanceof ComponentDeclStmt,
      (statement) => this.prepareComponentDeclaration(statement),
    );
    prepare(
      (statement): statement is ResourceDeclStmt => statement instanceof ResourceDeclStmt,
      (statement) => this.prepareResourceDeclaration(statement),
    );
    prepare(
      (statement): statement is EntityDeclStmt => statement instanceof EntityDeclStmt,
      (statement) => this.prepareEntityDeclaration(statement),
    );
    prepare(
      (statement): statement is SystemDeclStmt => statement instanceof SystemDeclStmt,
      (statement) => this.prepareSystemDeclaration(statement),
    );
    prepare(
      (statement): statement is PrefabDeclStmt => statement instanceof PrefabDeclStmt,
      (statement) => this.preparePrefabDeclaration(statement),
    );
  }

  private modulePathForNode(node: object): string {
    return this.moduleGraph?.nodeSourcePaths.get(node) ?? this.fallbackModulePath;
  }

  private moduleScopeForNode(node: object): Environment<SymbolInfo> {
    const modulePath = this.modulePathForNode(node);
    return this.moduleBindings.get(modulePath)?.scope ?? this.globalScope;
  }

  private withModuleScope(
    sourcePath: string,
    scope: Environment<SymbolInfo>,
    action: () => void,
  ): void {
    const previousScope = this.globalScope;
    const previousSourcePath = this.currentSourcePath;
    this.globalScope = scope;
    this.currentSourcePath = sourcePath === this.fallbackModulePath ? undefined : sourcePath;

    try {
      action();
    } finally {
      this.globalScope = previousScope;
      this.currentSourcePath = previousSourcePath;
    }
  }

  private withTypeParameters(
    parameters: readonly TypeParameter[] | readonly string[],
    action: () => void,
  ): void {
    if (parameters.length === 0) {
      action();
      return;
    }

    const scope = new Map<string, TypeParameterType>();

    for (const parameter of parameters) {
      const name = typeof parameter === "string" ? parameter : parameter.name.lexeme;
      scope.set(name, new TypeParameterType(name));
    }

    this.typeParameterScopes.push(scope);

    try {
      action();
    } finally {
      this.typeParameterScopes.pop();
    }
  }

  private exportSymbol(
    name: string,
    statement:
      | ActionDeclStmt
      | ComponentDeclStmt
      | EntityDeclStmt
      | EnumDeclStmt
      | PrefabDeclStmt
      | ResourceDeclStmt
      | StructDeclStmt
      | SystemDeclStmt,
  ): void {
    if (!statement.isExported) {
      return;
    }

    const binding = this.moduleBindings.get(this.currentSourcePath ?? this.fallbackModulePath);
    const symbol = this.globalScope.lookupLocal(name);

    if (binding !== undefined && symbol !== undefined) {
      binding.exports.set(name, symbol);
    }
  }

  private registerNamedType(
    statement:
      | EntityDeclStmt
      | ComponentDeclStmt
      | SystemDeclStmt
      | ResourceDeclStmt
      | EnumDeclStmt
      | StructDeclStmt,
    kind: "entity" | "component" | "system" | "resource" | "enum" | "struct",
  ): void {
    const name = statement.name.lexeme;

    if (this.declaredTopLevelSymbols.has(name)) {
      this.report(statement.name, `Type '${name}' is already declared.`);
      return;
    }

    const typeParameters =
      statement instanceof EntityDeclStmt || statement instanceof StructDeclStmt
        ? statement.typeParameters.map((parameter) => parameter.name.lexeme)
        : [];
    const namedType = new NamedType(kind, name, typeParameters);
    const symbol: SymbolInfo = {
      name,
      kind,
      type: namedType,
      mutable: false,
      declaration: statement,
    };

    this.namedTypes.set(name, namedType);
    this.declaredTopLevelSymbols.set(name, symbol);
    this.nodeTypes.set(statement, namedType);
    this.nodeSymbols.set(statement, symbol);
    this.globalScope.define(name, symbol);
    this.exportSymbol(name, statement);
  }

  private registerPrefab(statement: PrefabDeclStmt): void {
    const name = statement.name.lexeme;

    if (this.declaredTopLevelSymbols.has(name)) {
      this.report(statement.name, `Prefab '${name}' is already declared.`);
      return;
    }

    const entityType = this.resolvePrefabEntityType(statement.entityType);

    if (entityType === undefined) {
      this.nodeTypes.set(statement, ERROR_TYPE);
      return;
    }

    const prefabType = new PrefabType(name, entityType);
    const symbol: SymbolInfo = {
      name,
      kind: "prefab",
      type: prefabType,
      mutable: false,
      declaration: statement,
    };

    this.declaredTopLevelSymbols.set(name, symbol);
    this.nodeTypes.set(statement, prefabType);
    this.nodeSymbols.set(statement, symbol);
    this.globalScope.define(name, symbol);
    this.exportSymbol(name, statement);
  }

  private analyzeTopLevelStatement(statement: Stmt, runtimeScope: Environment<SymbolInfo>): void {
    if (statement instanceof ImportStmt) {
      return;
    }

    if (statement instanceof EntityDeclStmt) {
      this.analyzeEntityDeclarationBodies(statement);
      return;
    }

    if (statement instanceof ComponentDeclStmt) {
      return;
    }

    if (statement instanceof SystemDeclStmt) {
      this.analyzeSystemDeclarationBodies(statement);
      return;
    }

    if (statement instanceof ResourceDeclStmt) {
      this.analyzeResourceDeclarationBodies(statement);
      return;
    }

    if (statement instanceof EnumDeclStmt) {
      return;
    }

    if (statement instanceof StructDeclStmt) {
      return;
    }

    if (statement instanceof PrefabDeclStmt) {
      return;
    }

    if (statement instanceof ActionDeclStmt) {
      this.analyzeCallableDeclaration(statement, this.globalScope, undefined, "action");
      return;
    }

    if (statement instanceof SpriteDecl) {
      return;
    }

    this.analyzeStatement(statement, runtimeScope);
  }

  private prepareEntityDeclaration(statement: EntityDeclStmt): void {
    const entityType = this.namedTypes.get(statement.name.lexeme);

    if (entityType === undefined) {
      return;
    }

    this.withTypeParameters(statement.typeParameters, () => {
      const callableScope = new Environment<SymbolInfo>(this.globalScope);
      for (const member of statement.members) {
        if (member instanceof ActionDeclStmt) {
          this.predeclareCallable(member, callableScope, entityType, "action");
        } else if (member instanceof TickDeclStmt) {
          this.predeclareCallable(member, callableScope, entityType, "tick");
        }
      }

      const fieldScope = new Environment<SymbolInfo>(callableScope);
      for (const member of statement.members) {
        if (member instanceof UseComponentStmt) {
          this.injectComponentIntoEntity(member, fieldScope, entityType);
        } else if (member instanceof VarDeclStmt) {
          this.registerField(member, fieldScope, entityType);
        }
      }
    });
  }

  private analyzeEntityDeclarationBodies(statement: EntityDeclStmt): void {
    const entityType = this.namedTypes.get(statement.name.lexeme);

    if (entityType === undefined) {
      return;
    }

    this.withTypeParameters(statement.typeParameters, () => {
      const ownerScope = new Environment<SymbolInfo>(this.globalScope);
      this.bindOwnerMembers(ownerScope, entityType);

      for (const member of statement.members) {
        if (member instanceof ActionDeclStmt) {
          this.analyzeCallableDeclaration(member, ownerScope, entityType, "action");
        } else if (member instanceof TickDeclStmt) {
          this.analyzeCallableDeclaration(member, ownerScope, entityType, "tick");
        }
      }
    });
  }

  private injectComponentIntoEntity(
    statement: UseComponentStmt,
    scope: Environment<SymbolInfo>,
    entityType: NamedType,
  ): void {
    const componentType = this.resolveVisibleNamedType(statement.componentName.lexeme);

    if (componentType === undefined || componentType.kind !== "component") {
      this.report(
        statement.componentName,
        `'${statement.componentName.lexeme}' is not a declared component type.`,
      );
      return;
    }

    for (const field of componentType.fields.values()) {
      if (entityType.fields.has(field.name) || entityType.callables.has(field.name)) {
        this.report(
          statement.componentName,
          `Component '${componentType.displayName}' conflicts with existing member '${field.name}' on '${entityType.displayName}'.`,
        );
        continue;
      }

      const symbol: SymbolInfo = {
        name: field.name,
        kind: "field",
        type: field.type,
        mutable: field.mutable,
        declaration: statement,
        owner: entityType,
      };

      entityType.fields.set(field.name, {
        kind: "field",
        name: field.name,
        type: field.type,
        mutable: field.mutable,
        declaration: statement,
      });
      scope.define(field.name, symbol);
    }
  }

  private prepareComponentDeclaration(statement: ComponentDeclStmt): void {
    const componentType = this.namedTypes.get(statement.name.lexeme);

    if (componentType === undefined) {
      return;
    }

    const scope = new Environment<SymbolInfo>(this.globalScope);

    for (const field of statement.fields) {
      this.registerField(field, scope, componentType);
    }
  }

  private prepareSystemDeclaration(statement: SystemDeclStmt): void {
    const systemType = this.namedTypes.get(statement.name.lexeme);

    if (systemType === undefined) {
      return;
    }

    const callableScope = new Environment<SymbolInfo>(this.globalScope);

    for (const member of statement.members) {
      if (member instanceof ActionDeclStmt) {
        this.predeclareCallable(member, callableScope, systemType, "action");
      } else if (member instanceof TickDeclStmt) {
        this.predeclareCallable(member, callableScope, systemType, "tick");
      }
    }

    const fieldScope = new Environment<SymbolInfo>(callableScope);
    for (const member of statement.members) {
      if (member instanceof VarDeclStmt) {
        this.registerField(member, fieldScope, systemType);
      }
    }
  }

  private analyzeSystemDeclarationBodies(statement: SystemDeclStmt): void {
    const systemType = this.namedTypes.get(statement.name.lexeme);

    if (systemType === undefined) {
      return;
    }

    const ownerScope = new Environment<SymbolInfo>(this.globalScope);
    this.bindOwnerMembers(ownerScope, systemType);

    for (const member of statement.members) {
      if (member instanceof ActionDeclStmt) {
        this.analyzeCallableDeclaration(member, ownerScope, systemType, "action");
      } else if (member instanceof TickDeclStmt) {
        this.analyzeCallableDeclaration(member, ownerScope, systemType, "tick");
      }
    }
  }

  private prepareResourceDeclaration(statement: ResourceDeclStmt): void {
    const resourceType = this.namedTypes.get(statement.name.lexeme);

    if (resourceType === undefined) {
      return;
    }

    const callableScope = new Environment<SymbolInfo>(this.globalScope);

    for (const member of statement.members) {
      if (member instanceof ActionDeclStmt) {
        this.predeclareCallable(member, callableScope, resourceType, "action");
      }
    }

    const fieldScope = new Environment<SymbolInfo>(callableScope);
    for (const member of statement.members) {
      if (member instanceof VarDeclStmt) {
        this.registerField(member, fieldScope, resourceType);
      }
    }
  }

  private analyzeResourceDeclarationBodies(statement: ResourceDeclStmt): void {
    const resourceType = this.namedTypes.get(statement.name.lexeme);

    if (resourceType === undefined) {
      return;
    }

    const ownerScope = new Environment<SymbolInfo>(this.globalScope);
    this.bindOwnerMembers(ownerScope, resourceType);

    for (const member of statement.members) {
      if (member instanceof ActionDeclStmt) {
        this.analyzeCallableDeclaration(member, ownerScope, resourceType, "action");
      }
    }
  }

  private prepareEnumDeclaration(statement: EnumDeclStmt): void {
    const enumType = this.namedTypes.get(statement.name.lexeme);

    if (enumType === undefined || enumType.kind !== "enum") {
      return;
    }

    for (const member of statement.members) {
      this.registerEnumMember(member, enumType);
    }
  }

  private prepareStructDeclaration(statement: StructDeclStmt): void {
    const structType = this.namedTypes.get(statement.name.lexeme);

    if (structType === undefined) {
      return;
    }

    this.withTypeParameters(statement.typeParameters, () => {
      for (const field of statement.fields) {
        this.registerStructField(field, structType);
      }
    });
  }

  private preparePrefabDeclaration(statement: PrefabDeclStmt): void {
    const prefabType = this.nodeTypes.get(statement);

    if (!(prefabType instanceof PrefabType)) {
      return;
    }

    const seenProperties = new Set<string>();

    for (const property of statement.properties) {
      if (seenProperties.has(property.name.lexeme)) {
        this.report(property.name, `Duplicate prefab field '${property.name.lexeme}'.`);
        continue;
      }

      seenProperties.add(property.name.lexeme);
      const field = prefabType.entityType.fields.get(property.name.lexeme);

      if (field === undefined) {
        this.report(
          property.name,
          `'${prefabType.entityType.displayName}' has no field named '${property.name.lexeme}'.`,
        );
        continue;
      }

      const valueType = this.analyzeExpression(property.value, this.globalScope);

      if (!isAssignable(field.type, valueType)) {
        this.report(
          property.name,
          `Cannot assign '${valueType.displayName}' to '${field.type.displayName}'.`,
        );
      }
    }
  }

  private bindOwnerMembers(scope: Environment<SymbolInfo>, owner: NamedType): void {
    for (const field of owner.fields.values()) {
      scope.define(field.name, {
        name: field.name,
        kind: "field",
        type: field.type,
        mutable: field.mutable,
        declaration: field.declaration,
        owner,
      });
    }

    for (const callable of owner.callables.values()) {
      scope.define(callable.name, {
        name: callable.name,
        kind: callable.kind,
        type: callable.type,
        mutable: false,
        declaration: callable.declaration,
        owner,
      });
    }
  }

  private registerEnumMember(member: EnumMember, owner: NamedType): void {
    const name = member.name.lexeme;

    if (owner.fields.has(name)) {
      this.report(member.name, `'${name}' is already declared on ${owner.displayName}.`);
      return;
    }

    owner.fields.set(name, {
      kind: "field",
      name,
      type: owner,
      mutable: false,
      declaration: member,
    });
    this.nodeTypes.set(member, owner);
  }

  private registerField(
    statement: VarDeclStmt,
    scope: Environment<SymbolInfo>,
    owner: NamedType,
  ): void {
    if (statement.bindingKind === "ref") {
      this.report(statement.keyword, "Entity, component, system, and resource fields cannot use 'ref' bindings.");
    }

    const fieldType = this.resolveVariableType(statement, scope);
    const name = statement.name.lexeme;

    if (owner.fields.has(name) || owner.callables.has(name)) {
      this.report(statement.name, `'${name}' is already declared on ${owner.displayName}.`);
      return;
    }

    const symbol: SymbolInfo = {
      name,
      kind: "field",
      type: fieldType,
      mutable: statement.bindingKind === "mut",
      declaration: statement,
      owner,
    };

    owner.fields.set(name, {
      kind: "field",
      name,
      type: fieldType,
      mutable: statement.bindingKind === "mut",
      declaration: statement,
    });
    scope.define(name, symbol);
    this.nodeTypes.set(statement, fieldType);
    this.nodeSymbols.set(statement, symbol);
  }

  private registerStructField(field: StructField, owner: NamedType): void {
    const fieldType = this.resolveTypeRef(field.type);
    const name = field.name.lexeme;

    if (owner.fields.has(name)) {
      this.report(field.name, `'${name}' is already declared on ${owner.displayName}.`);
      return;
    }

    owner.fields.set(name, {
      kind: "field",
      name,
      type: fieldType,
      mutable: true,
      declaration: field,
    });
    this.nodeTypes.set(field, fieldType);
  }

  private predeclareCallable(
    statement: ActionDeclStmt | TickDeclStmt,
    scope: Environment<SymbolInfo>,
    owner: NamedType | undefined,
    callableKind: "action" | "tick",
  ): CallableMemberInfo | undefined {
    const name = statement instanceof ActionDeclStmt ? statement.name.lexeme : "tick";
    const container = owner?.callables;
    const ownerName = owner?.displayName ?? "global scope";
    const isTopLevelCallable = owner === undefined && scope === this.globalScope;

    if (
      container?.has(name) === true ||
      scope.hasLocal(name) ||
      (isTopLevelCallable && this.declaredTopLevelSymbols.has(name))
    ) {
      const duplicateToken =
        statement instanceof ActionDeclStmt ? statement.name : statement.keyword;
      this.report(duplicateToken, `'${name}' is already declared on ${ownerName}.`);
      return undefined;
    }

    const parameterTypes = statement.parameters.map((parameter) =>
      this.resolveParameterTypeRef(parameter.type, owner, callableKind),
    );
    const isAsyncAction = statement instanceof ActionDeclStmt && statement.isAsync;
    let returnType = statement.returnType
      ? this.resolveTypeRef(statement.returnType)
      : callableKind === "tick" || isAsyncAction
        ? VOID_TYPE
        : UNKNOWN_TYPE;

    if (callableKind === "tick" && returnType !== VOID_TYPE && returnType !== UNKNOWN_TYPE) {
      this.report(statement.keyword, "tick handlers must return void.");
      returnType = VOID_TYPE;
    }

    if (isAsyncAction && returnType !== VOID_TYPE && returnType !== ERROR_TYPE) {
      this.report(statement.name, "async fn actions currently must return void.");
      returnType = VOID_TYPE;
    }

    const functionType = new FunctionType(name, parameterTypes, returnType, isAsyncAction);
    const symbol: SymbolInfo = {
      name,
      kind: callableKind,
      type: functionType,
      mutable: false,
      declaration: statement,
      owner,
    };

    scope.define(name, symbol);
    if (isTopLevelCallable) {
      this.declaredTopLevelSymbols.set(name, symbol);
    }
    this.nodeTypes.set(statement, functionType);
    this.nodeSymbols.set(statement, symbol);

    const callableInfo: CallableMemberInfo = {
      kind: callableKind,
      name,
      type: functionType,
      declaration: statement,
      owner,
    };

    container?.set(name, callableInfo);
    return callableInfo;
  }

  private analyzeCallableDeclaration(
    statement: ActionDeclStmt | TickDeclStmt,
    scope: Environment<SymbolInfo>,
    owner: NamedType | undefined,
    callableKind: "action" | "tick",
  ): void {
    const name = statement instanceof ActionDeclStmt ? statement.name.lexeme : "tick";
    const callableSymbol = scope.lookup(name) ?? this.globalScope.lookup(name);

    if (callableSymbol === undefined || !isFunctionType(callableSymbol.type)) {
      return;
    }

    const callableType = callableSymbol.type;

    if (callableKind === "tick" && owner?.kind === "system") {
      for (const parameter of statement.parameters) {
        const parameterType = this.resolveParameterTypeRef(parameter.type, owner, callableKind);

        if (
          !isEntityHandleType(parameterType) &&
          !isQueryType(parameterType) &&
          !(
            parameterType instanceof ArrayType &&
            isEntityHandleType(parameterType.elementType)
          )
        ) {
          this.report(
            parameter.name,
            "System tick parameters must be entity handles, query handles, or entity-handle arrays so the C++ backend can iterate them.",
          );
        }
      }
    }

    const functionScope = new Environment<SymbolInfo>(scope);
    statement.parameters.forEach((parameter, index) => {
      if (functionScope.hasLocal(parameter.name.lexeme)) {
        this.report(parameter.name, `Duplicate parameter '${parameter.name.lexeme}'.`);
        return;
      }

      const parameterType = callableType.parameters[index] ?? ERROR_TYPE;
      const parameterSymbol: SymbolInfo = {
        name: parameter.name.lexeme,
        kind: "parameter",
        type: parameterType,
        mutable: false,
        declaration: parameter,
        owner,
      };

      functionScope.define(parameter.name.lexeme, parameterSymbol);
      this.nodeTypes.set(parameter, parameterType);
      this.nodeSymbols.set(parameter, parameterSymbol);
    });

    const context: CallableContext = {
      kind: callableKind,
      functionType: callableType,
      returns: [],
      isAsync: callableType.isAsync,
    };

    this.callableStack.push(context);
    this.analyzeStatements(statement.body.statements, functionScope);
    this.callableStack.pop();

    const inferredReturnType = this.finalizeCallableReturnType(statement, context);
    callableType.returnType = inferredReturnType;
    this.nodeTypes.set(statement, callableType);

    if (owner !== undefined) {
      const ownerCallable = owner.callables.get(name);

      if (ownerCallable !== undefined) {
        ownerCallable.type.returnType = inferredReturnType;
      }
    }

    if (
      this.requiresExplicitReturn(statement, inferredReturnType) &&
      !this.blockAlwaysReturns(statement.body)
    ) {
      this.report(
        statement instanceof ActionDeclStmt ? statement.name : statement.keyword,
        `Action '${name}' does not return on every control-flow path.`,
      );
    }
  }

  private finalizeCallableReturnType(
    statement: ActionDeclStmt | TickDeclStmt,
    context: CallableContext,
  ): GrimoireType {
    const callableName = statement instanceof ActionDeclStmt ? statement.name.lexeme : "tick";

    if (context.isAsync) {
      if (context.returns.some((type) => type !== VOID_TYPE && type !== ERROR_TYPE)) {
        this.report(statement instanceof ActionDeclStmt ? statement.name : statement.keyword, "async fn actions currently must return void.");
      }

      return VOID_TYPE;
    }

    if (context.kind === "tick") {
      if (context.returns.some((type) => type !== VOID_TYPE && type !== ERROR_TYPE)) {
        this.report(statement.keyword, "tick handlers cannot return a value.");
      }

      return VOID_TYPE;
    }

    if (statement.returnType !== undefined) {
      const declaredType = this.resolveTypeRef(statement.returnType);

      for (const actualReturnType of context.returns) {
        if (!isAssignable(declaredType, actualReturnType)) {
          this.report(
            statement.returnType.name,
            `Action '${callableName}' returns '${actualReturnType.displayName}' but is declared as '${declaredType.displayName}'.`,
          );
        }
      }

      return declaredType;
    }

    if (context.returns.length === 0) {
      return VOID_TYPE;
    }

    let inferred = context.returns[0] ?? VOID_TYPE;

    for (const actualReturnType of context.returns.slice(1)) {
      if (!isSameType(inferred, actualReturnType)) {
        this.report(
          statement instanceof ActionDeclStmt ? statement.name : statement.keyword,
          `Action '${callableName}' returns incompatible types '${inferred.displayName}' and '${actualReturnType.displayName}'.`,
        );
        inferred = ERROR_TYPE;
        break;
      }
    }

    return inferred;
  }

  private analyzeStatements(
    statements: readonly Stmt[],
    scope: Environment<SymbolInfo>,
  ): void {
    for (const statement of statements) {
      this.analyzeStatement(statement, scope);
    }
  }

  private analyzeStatement(statement: Stmt, scope: Environment<SymbolInfo>): void {
    if (statement instanceof VarDeclStmt) {
      if (scope.hasLocal(statement.name.lexeme)) {
        this.report(statement.name, `Duplicate binding '${statement.name.lexeme}' in the same scope.`);
        this.resolveVariableType(statement, scope);
        this.nodeTypes.set(statement, ERROR_TYPE);
        return;
      }

      const variableType = this.resolveVariableType(statement, scope);
      const isReferenceBinding = statement.bindingKind === "ref";

      if (isReferenceBinding) {
        this.validateReferenceInitializer(statement.initializer, scope);
      }

      const symbol: SymbolInfo = {
        name: statement.name.lexeme,
        kind: "variable",
        type: variableType,
        mutable:
          statement.bindingKind === "mut" ||
          (isReferenceBinding && this.isMutableReferenceTarget(statement.initializer, scope)),
        declaration: statement,
      };
      scope.define(statement.name.lexeme, symbol);
      this.nodeTypes.set(statement, variableType);
      this.nodeSymbols.set(statement, symbol);
      return;
    }

    if (statement instanceof ExpressionStmt) {
      this.analyzeExpression(statement.expression, scope);
      return;
    }

    if (statement instanceof BlockStmt) {
      this.analyzeStatements(statement.statements, new Environment<SymbolInfo>(scope));
      return;
    }

    if (statement instanceof IfStmt) {
      const conditionType = this.analyzeExpression(statement.condition, scope);

      if (!isBooleanType(conditionType)) {
        this.report(
          statement.keyword,
          `If conditions must be boolean, received '${conditionType.displayName}'.`,
        );
      }

      this.analyzeStatements(statement.thenBranch.statements, new Environment<SymbolInfo>(scope));

      if (statement.elseBranch instanceof BlockStmt) {
        this.analyzeStatements(statement.elseBranch.statements, new Environment<SymbolInfo>(scope));
      } else if (statement.elseBranch instanceof IfStmt) {
        this.analyzeStatement(statement.elseBranch, scope);
      }

      return;
    }

    if (statement instanceof WhileStmt) {
      const conditionType = this.analyzeExpression(statement.condition, scope);

      if (!isBooleanType(conditionType)) {
        this.report(
          statement.keyword,
          `While conditions must be boolean, received '${conditionType.displayName}'.`,
        );
      }

      this.analyzeStatements(statement.body.statements, new Environment<SymbolInfo>(scope));
      return;
    }

    if (statement instanceof ForStmt) {
      const iterableType = this.analyzeExpression(statement.iterable, scope);
      const iterableElementType = this.vectorLikeElementType(iterableType);

      if (iterableElementType === undefined) {
        this.report(
          statement.keyword,
          `for-in expects an array or query iterable, received '${iterableType.displayName}'.`,
        );
        this.analyzeStatements(statement.body.statements, new Environment<SymbolInfo>(scope));
        return;
      }

      const loopScope = new Environment<SymbolInfo>(scope);
      const iteratorSymbol: SymbolInfo = {
        name: statement.iterator.lexeme,
        kind: "variable",
        type: iterableElementType,
        mutable: true,
        declaration: statement,
      };
      loopScope.define(statement.iterator.lexeme, iteratorSymbol);
      this.analyzeStatements(statement.body.statements, loopScope);
      return;
    }

    if (statement instanceof ReturnStmt) {
      this.analyzeReturnStatement(statement, scope);
      return;
    }

    if (statement instanceof DestroyStmt) {
      const targetType = this.analyzeExpression(statement.target, scope);
      const targetSymbol = this.nodeSymbols.get(statement.target);

      if (!isEntityHandleType(targetType)) {
        this.report(
          statement.keyword,
          `destroy expects an entity handle, received '${targetType.displayName}'.`,
        );
      } else if (targetSymbol?.kind === "entity") {
        this.report(statement.keyword, "destroy expects an entity instance handle, not an entity type.");
      }

      return;
    }

    if (statement instanceof WindowDecl) {
      const widthType = this.analyzeExpression(statement.width, scope);
      const heightType = this.analyzeExpression(statement.height, scope);

      if (!isNumericType(widthType) || !isNumericType(heightType)) {
        this.report(
          statement.keyword,
          "window expects int or float width and height expressions.",
        );
      }

      return;
    }

    if (statement instanceof SpriteDecl) {
      this.registerSprite(statement, scope);
      return;
    }

    if (statement instanceof DrawStmt) {
      const spriteSymbol = scope.lookup(statement.sprite.lexeme);

      if (spriteSymbol === undefined) {
        this.report(statement.sprite, `Undefined sprite '${statement.sprite.lexeme}'.`);
      } else if (spriteSymbol.type !== SPRITE_TYPE) {
        this.report(statement.sprite, `'${statement.sprite.lexeme}' is not a sprite asset.`);
      }

      const xType = this.analyzeExpression(statement.x, scope);
      const yType = this.analyzeExpression(statement.y, scope);

      if (!isNumericType(xType) || !isNumericType(yType)) {
        this.report(statement.keyword, "draw expects numeric x/y coordinates.");
      }

      return;
    }

    if (statement instanceof DrawRectStmt) {
      const xType = this.analyzeExpression(statement.x, scope);
      const yType = this.analyzeExpression(statement.y, scope);
      const widthType = this.analyzeExpression(statement.width, scope);
      const heightType = this.analyzeExpression(statement.height, scope);

      if (
        !isNumericType(xType) ||
        !isNumericType(yType) ||
        !isNumericType(widthType) ||
        !isNumericType(heightType)
      ) {
        this.report(
          statement.keyword,
          "DRAW_RECT expects numeric x, y, width, and height expressions.",
        );
      }

      if (statement.colorExpr !== undefined) {
        const colorType = this.analyzeExpression(statement.colorExpr, scope);
        if (!isSameType(colorType, COLOR_TYPE) && colorType !== ERROR_TYPE) {
          this.report(
            statement.keyword,
            "DRAW_RECT expects a Color expression for its color argument.",
          );
        }
      }

      return;
    }

    if (statement instanceof DrawCircleStmt) {
      const xType = this.analyzeExpression(statement.x, scope);
      const yType = this.analyzeExpression(statement.y, scope);
      const radiusType = this.analyzeExpression(statement.radius, scope);

      if (!isNumericType(xType) || !isNumericType(yType) || !isNumericType(radiusType)) {
        this.report(
          statement.keyword,
          "DRAW_CIRCLE expects numeric x, y, and radius expressions.",
        );
      }

      if (statement.colorExpr !== undefined) {
        const colorType = this.analyzeExpression(statement.colorExpr, scope);
        if (!isSameType(colorType, COLOR_TYPE) && colorType !== ERROR_TYPE) {
          this.report(
            statement.keyword,
            "DRAW_CIRCLE expects a Color expression for its color argument.",
          );
        }
      }

      return;
    }

    if (statement instanceof ClearStmt) {
      return;
    }

    if (
      statement instanceof ActionDeclStmt ||
      statement instanceof TickDeclStmt ||
      statement instanceof EntityDeclStmt ||
      statement instanceof ComponentDeclStmt ||
      statement instanceof SystemDeclStmt ||
      statement instanceof ResourceDeclStmt ||
      statement instanceof EnumDeclStmt ||
      statement instanceof ImportStmt ||
      statement instanceof StructDeclStmt
    ) {
      this.report(statement.keyword, "Nested declarations are not supported in this scope.");
    }
  }

  private requiresExplicitReturn(
    statement: ActionDeclStmt | TickDeclStmt,
    inferredReturnType: GrimoireType,
  ): boolean {
    if (!(statement instanceof ActionDeclStmt)) {
      return false;
    }

    if (statement.returnType !== undefined) {
      const declaredType = this.resolveTypeRef(statement.returnType);
      return declaredType !== VOID_TYPE && declaredType !== ERROR_TYPE;
    }

    return inferredReturnType !== VOID_TYPE && inferredReturnType !== ERROR_TYPE;
  }

  private blockAlwaysReturns(block: BlockStmt): boolean {
    for (const statement of block.statements) {
      if (this.statementAlwaysReturns(statement)) {
        return true;
      }
    }

    return false;
  }

  private statementAlwaysReturns(statement: Stmt): boolean {
    if (statement instanceof ReturnStmt) {
      return true;
    }

    if (statement instanceof BlockStmt) {
      return this.blockAlwaysReturns(statement);
    }

    if (statement instanceof IfStmt) {
      if (statement.elseBranch === undefined) {
        return false;
      }

      return (
        this.statementAlwaysReturns(statement.thenBranch) &&
        this.statementAlwaysReturns(statement.elseBranch)
      );
    }

    return false;
  }

  private analyzeReturnStatement(
    statement: ReturnStmt,
    scope: Environment<SymbolInfo>,
  ): void {
    const callableContext = this.callableStack[this.callableStack.length - 1];

    if (callableContext === undefined) {
      this.report(statement.keyword, "return can only be used inside fn or tick bodies.");
      return;
    }

    const returnType =
      statement.value === undefined ? VOID_TYPE : this.analyzeExpression(statement.value, scope);

    if (callableContext.isAsync && statement.value !== undefined) {
      this.report(statement.keyword, "async fn actions cannot return values.");
    }

    callableContext.returns.push(returnType);
  }

  private resolveVariableType(
    statement: VarDeclStmt,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    let initializerType = this.analyzeExpression(statement.initializer, scope);
    const declaredType =
      statement.declaredType === undefined ? undefined : this.resolveTypeRef(statement.declaredType);

    if (declaredType !== undefined) {
      if (
        initializerType instanceof ArrayType &&
        initializerType.elementType === UNKNOWN_TYPE &&
        declaredType instanceof ArrayType
      ) {
        initializerType = declaredType;
        this.nodeTypes.set(statement.initializer, declaredType);
      }

      if (!isAssignable(declaredType, initializerType)) {
        this.report(
          statement.name,
          `Cannot assign '${initializerType.displayName}' to '${declaredType.displayName}'.`,
        );
      }

      return declaredType;
    }

    return initializerType;
  }

  private validateReferenceInitializer(
    initializer: Expr,
    scope: Environment<SymbolInfo>,
  ): void {
    if (!this.isReferenceableExpression(initializer)) {
      const token = this.expressionToken(initializer);

      if (token !== undefined) {
        this.report(token, "'ref' bindings require a variable, field, or indexed array element.");
      }
      return;
    }

    this.analyzeExpression(initializer, scope);
  }

  private isReferenceableExpression(expression: Expr): expression is AssignmentTarget {
    return (
      expression instanceof VariableExpr ||
      expression instanceof GetExpr ||
      expression instanceof IndexExpr
    );
  }

  private isMutableReferenceTarget(
    initializer: Expr,
    scope: Environment<SymbolInfo>,
  ): boolean {
    if (initializer instanceof VariableExpr) {
      return scope.lookup(initializer.name.lexeme)?.mutable === true;
    }

    if (initializer instanceof GetExpr) {
      const objectType = this.analyzeExpression(initializer.object, scope);
      const memberOwnerType = this.resolveMemberOwnerType(objectType);
      return memberOwnerType?.fields.get(initializer.name.lexeme)?.mutable === true;
    }

    if (initializer instanceof IndexExpr) {
      const calleeType = this.analyzeExpression(initializer.callee, scope);
      return isArrayType(calleeType) || isQueryType(calleeType);
    }

    return false;
  }

  private registerSprite(
    statement: SpriteDecl,
    scope: Environment<SymbolInfo>,
  ): void {
    const name = statement.name.lexeme;
    const isTopLevelSprite = scope === this.globalScope;

    if (scope.hasLocal(name) || (isTopLevelSprite && this.declaredTopLevelSymbols.has(name))) {
      this.report(statement.name, `Duplicate sprite '${name}' in the same scope.`);
      this.nodeTypes.set(statement, ERROR_TYPE);
      return;
    }

    const symbol: SymbolInfo = {
      name,
      kind: "sprite",
      type: SPRITE_TYPE,
      mutable: false,
      declaration: statement,
    };

    scope.define(name, symbol);
    if (isTopLevelSprite) {
      this.declaredTopLevelSymbols.set(name, symbol);
    }
    this.nodeTypes.set(statement, SPRITE_TYPE);
    this.nodeSymbols.set(statement, symbol);
  }

  private analyzeExpression(expression: Expr, scope: Environment<SymbolInfo>): GrimoireType {
    if (expression instanceof LiteralExpr) {
      let inferred: GrimoireType;

      switch (typeof expression.value) {
        case "number":
          inferred = expression.token.lexeme.includes(".") ? FLOAT_TYPE : INT_TYPE;
          break;
        case "string":
          inferred = STRING_TYPE;
          break;
        case "boolean":
          inferred = BOOLEAN_TYPE;
          break;
        default:
          inferred = expression.value === null ? NULL_TYPE : VOID_TYPE;
      }

      this.nodeTypes.set(expression, inferred);
      return inferred;
    }

    if (expression instanceof ArrayLiteralExpr) {
      if (expression.elements.length === 0) {
        const type = new ArrayType(UNKNOWN_TYPE);
        this.nodeTypes.set(expression, type);
        return type;
      }

      const elementTypes = expression.elements.map((element) => this.analyzeExpression(element, scope));
      let elementType = elementTypes[0] ?? UNKNOWN_TYPE;

      for (const candidate of elementTypes.slice(1)) {
        if (!isSameType(elementType, candidate)) {
          this.report(
            expression.closingBracket,
            `Array elements must share the same type, received '${elementType.displayName}' and '${candidate.displayName}'.`,
          );
          elementType = ERROR_TYPE;
          break;
        }
      }

      const type = new ArrayType(elementType);
      this.nodeTypes.set(expression, type);
      return type;
    }

    if (expression instanceof GroupingExpr) {
      const type = this.analyzeExpression(expression.expression, scope);
      this.nodeTypes.set(expression, type);
      return type;
    }

    if (expression instanceof VariableExpr) {
      const symbol = scope.lookup(expression.name.lexeme);

      if (symbol === undefined) {
        this.report(expression.name, `Undefined symbol '${expression.name.lexeme}'.`);
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeSymbols.set(expression, symbol);
      this.nodeTypes.set(expression, symbol.type);
      return symbol.type;
    }

    if (expression instanceof UnaryExpr) {
      const rightType = this.analyzeExpression(expression.right, scope);

      if (expression.operator.kind === OperatorTokenKind.MINUS && !isNumericType(rightType)) {
        this.report(
          expression.operator,
          `Unary '-' expects an int or float, received '${rightType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeTypes.set(expression, rightType);
      return rightType;
    }

    if (expression instanceof RollExpr) {
      const minType = this.analyzeExpression(expression.min, scope);
      const maxType = this.analyzeExpression(expression.max, scope);

      if (!isIntType(minType) || !isIntType(maxType)) {
        this.report(expression.keyword, "ROLL(min, max) expects int arguments.");
      }

      this.nodeTypes.set(expression, INT_TYPE);
      return INT_TYPE;
    }

    if (expression instanceof GetExpr) {
      const objectType = this.analyzeExpression(expression.object, scope);
      const memberOwnerType = this.resolveMemberOwnerType(objectType);

      if (memberOwnerType === undefined) {
        this.report(
          expression.name,
          `Only named game objects expose members, received '${objectType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const field = memberOwnerType.fields.get(expression.name.lexeme);

      if (field !== undefined) {
        const symbol: SymbolInfo = {
          name: field.name,
          kind: "field",
          type: field.type,
          mutable: field.mutable,
          declaration: field.declaration,
          owner: memberOwnerType,
        };
        this.nodeSymbols.set(expression, symbol);
        this.nodeTypes.set(expression, field.type);
        return field.type;
      }

      const callable = memberOwnerType.callables.get(expression.name.lexeme);

      if (callable !== undefined) {
        const symbol: SymbolInfo = {
          name: callable.name,
          kind: callable.kind,
          type: callable.type,
          mutable: false,
          declaration: callable.declaration,
          owner: memberOwnerType,
        };
        this.nodeSymbols.set(expression, symbol);
        this.nodeTypes.set(expression, callable.type);
        return callable.type;
      }

      this.report(
        expression.name,
        `'${memberOwnerType.displayName}' has no member named '${expression.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (expression instanceof MemberCallExpr) {
      return this.analyzeMemberCall(expression, scope);
    }

    if (expression instanceof IndexExpr) {
      const calleeType = this.analyzeExpression(expression.callee, scope);
      const indexType = this.analyzeExpression(expression.index, scope);
      const elementType = this.vectorLikeElementType(calleeType);

      if (!isIntType(indexType)) {
        this.report(
          expression.closingBracket,
          `Array indices must be ints, received '${indexType.displayName}'.`,
        );
      }

      if (elementType === undefined) {
        this.report(
          expression.closingBracket,
          `Only arrays and query results can be indexed, received '${calleeType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeTypes.set(expression, elementType);
      return elementType;
    }

    if (expression instanceof CastExpr) {
      const sourceType = this.analyzeExpression(expression.expression, scope);
      const targetType = this.resolveTypeRef(expression.targetType);

      if (!isCastable(targetType, sourceType)) {
        this.report(
          expression.keyword,
          `Cannot cast '${sourceType.displayName}' to '${targetType.displayName}'.`,
        );
      }

      this.nodeTypes.set(expression, targetType);
      return targetType;
    }

    if (expression instanceof AwaitExpr) {
      return this.analyzeAwaitExpression(expression, scope);
    }

    if (expression instanceof SpawnExpr) {
      const targetType = this.resolvePrefabEntityType(expression.entityType);

      if (targetType === undefined || targetType.kind !== "entity") {
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (expression.args.length > 0) {
        for (const argument of expression.args) {
          this.analyzeExpression(argument, scope);
        }

        this.report(
          expression.keyword,
          "SPAWN does not accept constructor arguments yet. Use field defaults and component defaults.",
        );
      }

      const handleType = new EntityHandleType(targetType);
      this.nodeTypes.set(expression, handleType);
      return handleType;
    }

    if (expression instanceof StructInitExpr) {
      const structType = this.resolveVisibleNamedType(expression.structName.lexeme);

      if (structType === undefined || structType.kind !== "struct") {
        this.report(
          expression.structName,
          `'${expression.structName.lexeme}' is not a declared struct type.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (structType.typeParameters.length > 0) {
        this.report(
          expression.structName,
          `Generic struct '${structType.name}' requires explicit type arguments and is not yet supported in brace initializers.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const seenProperties = new Set<string>();

      for (const property of expression.properties) {
        if (seenProperties.has(property.name.lexeme)) {
          this.report(property.name, `Duplicate struct property '${property.name.lexeme}'.`);
          continue;
        }

        seenProperties.add(property.name.lexeme);
        const field = structType.fields.get(property.name.lexeme);

        if (field === undefined) {
          this.report(
            property.name,
            `'${structType.displayName}' has no field named '${property.name.lexeme}'.`,
          );
          continue;
        }

        const valueType = this.analyzeExpression(property.value, scope);

        if (!isAssignable(field.type, valueType)) {
          this.report(
            property.name,
            `Cannot assign '${valueType.displayName}' to '${field.type.displayName}'.`,
          );
        }
      }

      this.nodeTypes.set(expression, structType);
      return structType;
    }

    if (expression instanceof CallExpr) {
      if (expression.typeArguments.length > 0) {
        return this.analyzeTypeConstructorCall(expression, scope) ?? ERROR_TYPE;
      }

      if (expression.callee instanceof VariableExpr) {
        const intrinsicType = this.analyzeCompilerIntrinsicCall(expression, scope);

        if (intrinsicType !== undefined) {
          return intrinsicType;
        }

        const nativeBindings = getNativeBindings(expression.callee.name.lexeme);

        if (nativeBindings.length > 0) {
          return this.analyzeNativeCall(expression, scope, nativeBindings);
        }

        const constructorType = this.analyzeTypeConstructorCall(expression, scope);

        if (constructorType !== undefined) {
          return constructorType;
        }
      }

      const calleeType = this.analyzeExpression(expression.callee, scope);

      if (!isFunctionType(calleeType)) {
        this.report(
          expression.closingParen,
          `Only callable actions can be invoked, received '${calleeType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.validateCallArguments(
        expression.closingParen,
        expression.args,
        calleeType.parameters,
        scope,
      );
      const callType = calleeType.isAsync ? new TaskType(calleeType.returnType) : calleeType.returnType;
      this.nodeTypes.set(expression, callType);
      return callType;
    }

    if (expression instanceof AssignmentExpr) {
      return this.analyzeAssignmentExpression(expression, scope);
    }

    if (expression instanceof BinaryExpr) {
      const leftType = this.analyzeExpression(expression.left, scope);
      const rightType = this.analyzeExpression(expression.right, scope);
      const resultType = this.resolveBinaryType(leftType, rightType, expression.operator);
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    this.nodeTypes.set(expression, ERROR_TYPE);
    return ERROR_TYPE;
  }

  private analyzeCompilerIntrinsicCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType | undefined {
    if (!(expression.callee instanceof VariableExpr)) {
      return undefined;
    }

    const calleeName = expression.callee.name.lexeme;

    if (calleeName === "wait") {
      expression.args.forEach((argument) => this.analyzeExpression(argument, scope));
      this.report(
        expression.closingParen,
        "'wait' can only be used as 'await wait(seconds)' inside an async fn.",
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (calleeName !== "instantiate" && calleeName !== "clone") {
      return undefined;
    }

    if (expression.args.length !== 1) {
      this.report(
        expression.closingParen,
        `'${calleeName}' expects exactly one prefab argument.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const prefabType = this.analyzeExpression(expression.args[0] ?? expression.callee, scope);

    if (!isPrefabType(prefabType)) {
      this.report(
        expression.closingParen,
        `'${calleeName}' expects a prefab value, received '${prefabType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const handleType = new EntityHandleType(prefabType.entityType);
    this.nodeTypes.set(expression, handleType);
    return handleType;
  }

  private analyzeAwaitExpression(
    expression: AwaitExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const callableContext = this.callableStack[this.callableStack.length - 1];

    if (callableContext === undefined || !callableContext.isAsync) {
      this.report(expression.keyword, "'await' can only be used inside an async fn.");
    }

    if (
      expression.expression instanceof CallExpr &&
      expression.expression.callee instanceof VariableExpr &&
      expression.expression.callee.name.lexeme === "wait"
    ) {
      const waitCall = expression.expression;

      if (waitCall.args.length !== 1) {
        this.report(waitCall.closingParen, "'wait' expects exactly one seconds argument.");
      }

      const secondsType =
        waitCall.args[0] === undefined
          ? ERROR_TYPE
          : this.analyzeExpression(waitCall.args[0], scope);

      if (!isFloatType(secondsType) && !isIntType(secondsType)) {
        this.report(waitCall.closingParen, "'wait' expects an int or float seconds argument.");
      }

      this.nodeTypes.set(waitCall, new TaskType(VOID_TYPE));
      this.nodeTypes.set(expression, VOID_TYPE);
      return VOID_TYPE;
    }

    const awaitedType = this.analyzeExpression(expression.expression, scope);

    if (!isTaskType(awaitedType)) {
      this.report(
        expression.keyword,
        `await expects an async task or wait(seconds), received '${awaitedType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.nodeTypes.set(expression, awaitedType.resultType);
    return awaitedType.resultType;
  }

  private analyzeTypeConstructorCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType | undefined {
    if (!(expression.callee instanceof VariableExpr)) {
      return undefined;
    }

    const symbol = scope.lookup(expression.callee.name.lexeme) ?? this.globalScope.lookup(expression.callee.name.lexeme);
    const namedType = symbol?.type instanceof NamedType ? symbol.type : undefined;

    if (namedType === undefined) {
      if (expression.typeArguments.length > 0) {
        this.report(
          expression.closingParen,
          `'${expression.callee.name.lexeme}' is not a generic type constructor.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      return undefined;
    }

    if (namedType.kind !== "struct" && namedType.kind !== "entity") {
      if (expression.typeArguments.length > 0) {
        this.report(
          expression.closingParen,
          `'${namedType.displayName}' cannot be constructed with type arguments.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      return undefined;
    }

    if (expression.args.length !== 0) {
      expression.args.forEach((argument) => this.analyzeExpression(argument, scope));
      this.report(
        expression.closingParen,
        "Type constructors currently do not accept positional arguments. Use field initializers instead.",
      );
    }

    const targetType = this.resolveTypeRef(
      new TypeRef(expression.callee.name, expression.typeArguments),
    );
    const valueType =
      targetType instanceof EntityHandleType ? targetType.entityType : targetType;

    if (!(valueType instanceof NamedType)) {
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (symbol === undefined) {
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.nodeSymbols.set(expression.callee, symbol);
    this.nodeTypes.set(expression.callee, symbol.type);
    this.nodeTypes.set(expression, valueType);
    return valueType;
  }

  private analyzeMemberCall(
    expression: MemberCallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const objectType = this.analyzeExpression(expression.object, scope);

    if (isArrayType(objectType) || isQueryType(objectType)) {
      return this.analyzeArrayMemberCall(expression, scope, objectType);
    }

    const memberOwnerType = this.resolveMemberOwnerType(objectType);

    if (memberOwnerType === undefined) {
      this.report(
        expression.name,
        `Only arrays and named game objects expose methods, received '${objectType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const callable = memberOwnerType.callables.get(expression.name.lexeme);

    if (callable === undefined) {
      this.report(
        expression.name,
        `'${memberOwnerType.displayName}' has no method named '${expression.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.validateCallArguments(
      expression.closingParen,
      expression.args,
      callable.type.parameters,
      scope,
    );

    const symbol: SymbolInfo = {
      name: callable.name,
      kind: callable.kind,
      type: callable.type,
      mutable: false,
      declaration: callable.declaration,
      owner: memberOwnerType,
    };

    this.nodeSymbols.set(expression, symbol);
    const callType = callable.type.isAsync
      ? new TaskType(callable.type.returnType)
      : callable.type.returnType;
    this.nodeTypes.set(expression, callType);
    return callType;
  }

  private resolveMemberOwnerType(type: GrimoireType): NamedType | undefined {
    if (isEntityHandleType(type)) {
      return type.entityType;
    }

    return type instanceof NamedType ? type : undefined;
  }

  private vectorLikeElementType(type: GrimoireType): GrimoireType | undefined {
    if (type instanceof ArrayType) {
      return type.elementType;
    }

    if (type instanceof QueryType) {
      return new EntityHandleType(type.entityType);
    }

    return undefined;
  }

  private analyzeArrayMemberCall(
    expression: MemberCallExpr,
    scope: Environment<SymbolInfo>,
    arrayType: ArrayType | QueryType,
  ): GrimoireType {
    const elementType =
      arrayType instanceof ArrayType
        ? arrayType.elementType
        : new EntityHandleType(arrayType.entityType);

    switch (expression.name.lexeme) {
      case "push": {
        if (expression.args.length !== 1) {
          this.report(expression.closingParen, "Array method 'push' expects exactly 1 argument.");
        }

        const valueType =
          expression.args[0] === undefined
            ? ERROR_TYPE
            : this.analyzeExpression(expression.args[0], scope);

        if (!isAssignable(elementType, valueType)) {
          this.report(
            expression.closingParen,
            `Array method 'push' expects '${elementType.displayName}' but received '${valueType.displayName}'.`,
          );
        }

        this.ensureMutableReceiver(expression.object, scope, expression.name);
        this.nodeTypes.set(expression, VOID_TYPE);
        return VOID_TYPE;
      }
      case "pop":
      case "clear":
        if (expression.args.length !== 0) {
          this.report(
            expression.closingParen,
            `Array method '${expression.name.lexeme}' does not accept arguments.`,
          );
        }

        this.ensureMutableReceiver(expression.object, scope, expression.name);
        this.nodeTypes.set(expression, VOID_TYPE);
        return VOID_TYPE;
      case "length":
        if (expression.args.length !== 0) {
          this.report(expression.closingParen, "Array method 'length' does not accept arguments.");
        }

        this.nodeTypes.set(expression, INT_TYPE);
        return INT_TYPE;
      default:
        this.report(
          expression.name,
          `Unknown array method '${expression.name.lexeme}'. Supported methods are push, pop, clear, and length.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
    }
  }

  private analyzeAssignmentExpression(
    expression: AssignmentExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const valueType = this.analyzeExpression(expression.value, scope);

    if (expression.target instanceof VariableExpr) {
      const symbol = scope.lookup(expression.target.name.lexeme);

      if (symbol === undefined) {
        this.report(expression.target.name, `Undefined symbol '${expression.target.name.lexeme}'.`);
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (!symbol.mutable) {
        this.report(expression.target.name, `'${symbol.name}' is immutable.`);
      }

      const resultType = this.applyAssignmentOperator(
        expression.operator,
        symbol.type,
        valueType,
      );
      this.nodeSymbols.set(expression.target, symbol);
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    if (expression.target instanceof IndexExpr) {
      const arrayType = this.analyzeExpression(expression.target.callee, scope);
      const indexType = this.analyzeExpression(expression.target.index, scope);
      const elementType = this.vectorLikeElementType(arrayType);

      if (!isIntType(indexType)) {
        this.report(
          expression.operator,
          `Array indices must be ints, received '${indexType.displayName}'.`,
        );
      }

      if (elementType === undefined) {
        this.report(expression.operator, "Only array and query elements can be assigned through indexing.");
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const resultType = this.applyAssignmentOperator(
        expression.operator,
        elementType,
        valueType,
      );
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    const objectType = this.analyzeExpression(expression.target.object, scope);
    const memberOwnerType = this.resolveMemberOwnerType(objectType);

    if (memberOwnerType === undefined) {
      this.report(expression.operator, "Only entity/component/system/resource fields can be assigned.");
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const field = memberOwnerType.fields.get(expression.target.name.lexeme);

    if (field === undefined) {
      this.report(
        expression.target.name,
        `'${memberOwnerType.displayName}' has no mutable field '${expression.target.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (!field.mutable) {
      this.report(expression.target.name, `'${field.name}' is immutable.`);
    }

    const resultType = this.applyAssignmentOperator(expression.operator, field.type, valueType);
    this.nodeTypes.set(expression, resultType);
    return resultType;
  }

  private applyAssignmentOperator(
    operator: Token,
    targetType: GrimoireType,
    valueType: GrimoireType,
  ): GrimoireType {
    if (operator.kind === OperatorTokenKind.ASSIGN) {
      if (!isAssignable(targetType, valueType)) {
        this.report(
          operator,
          `Cannot assign '${valueType.displayName}' to '${targetType.displayName}'.`,
        );
      }

      return targetType;
    }

    const binaryOperator = this.compoundToBinaryOperator(operator.kind as OperatorTokenKind);
    const resultType = this.resolveBinaryType(targetType, valueType, {
      ...operator,
      kind: binaryOperator,
    });

    if (!isAssignable(targetType, resultType)) {
      this.report(
        operator,
        `Result of '${operator.lexeme}' is '${resultType.displayName}', which cannot be assigned to '${targetType.displayName}'.`,
      );
    }

    return targetType;
  }

  private compoundToBinaryOperator(kind: OperatorTokenKind): OperatorTokenKind {
    switch (kind) {
      case OperatorTokenKind.PLUS_EQUAL:
        return OperatorTokenKind.PLUS;
      case OperatorTokenKind.MINUS_EQUAL:
        return OperatorTokenKind.MINUS;
      case OperatorTokenKind.STAR_EQUAL:
        return OperatorTokenKind.STAR;
      case OperatorTokenKind.SLASH_EQUAL:
        return OperatorTokenKind.SLASH;
      default:
        return kind;
    }
  }

  private resolveBinaryType(
    leftType: GrimoireType,
    rightType: GrimoireType,
    operator: Token,
  ): GrimoireType {
    switch (operator.kind) {
      case OperatorTokenKind.PLUS:
        if (isStringType(leftType) && isStringType(rightType)) {
          return STRING_TYPE;
        }

        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return leftType;
        }

        this.report(
          operator,
          `Operator '+' expects strings or matching numeric types, received '${leftType.displayName}' and '${rightType.displayName}'.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.MINUS:
      case OperatorTokenKind.STAR:
      case OperatorTokenKind.SLASH:
        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return leftType;
        }

        this.report(
          operator,
          `Operator '${operator.lexeme}' expects matching int or float operands.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.MODULO:
        if (isIntType(leftType) && isIntType(rightType)) {
          return INT_TYPE;
        }

        this.report(operator, "Operator '%' expects int operands.");
        return ERROR_TYPE;
      case OperatorTokenKind.GREATER:
      case OperatorTokenKind.GREATER_EQUAL:
      case OperatorTokenKind.LESS:
      case OperatorTokenKind.LESS_EQUAL:
        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Comparison '${operator.lexeme}' expects matching int or float operands.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.EQUAL_EQUAL:
      case OperatorTokenKind.BANG_EQUAL:
        if (
          (isAssignable(leftType, rightType) && isAssignable(rightType, leftType)) ||
          this.canCompareNullableEquality(leftType, rightType)
        ) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Cannot compare '${leftType.displayName}' with '${rightType.displayName}'.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.AND_AND:
      case OperatorTokenKind.OR_OR:
        if (isBooleanType(leftType) && isBooleanType(rightType)) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Logical operator '${operator.lexeme}' expects boolean operands.`,
        );
        return ERROR_TYPE;
      default:
        return ERROR_TYPE;
    }
  }

  private validateCallArguments(
    closingToken: Token,
    args: readonly Expr[],
    parameterTypes: readonly GrimoireType[],
    scope: Environment<SymbolInfo>,
  ): void {
    if (parameterTypes.length !== args.length) {
      this.report(
        closingToken,
        `Expected ${parameterTypes.length} arguments but received ${args.length}.`,
      );
    }

    args.forEach((arg, index) => {
      const argumentType = this.analyzeExpression(arg, scope);
      const parameterType = parameterTypes[index];

      if (parameterType !== undefined && !isAssignable(parameterType, argumentType)) {
        this.report(
          closingToken,
          `Argument ${index + 1} expects '${parameterType.displayName}' but received '${argumentType.displayName}'.`,
        );
      }
    });
  }

  private ensureMutableReceiver(
    receiver: Expr,
    scope: Environment<SymbolInfo>,
    token: Token,
  ): void {
    if (receiver instanceof VariableExpr) {
      const symbol = scope.lookup(receiver.name.lexeme);

      if (symbol !== undefined && !symbol.mutable) {
        this.report(token, `'${symbol.name}' is immutable.`);
      }

      return;
    }

    if (receiver instanceof GetExpr) {
      const objectType = this.analyzeExpression(receiver.object, scope);
      const memberOwnerType = this.resolveMemberOwnerType(objectType);

      if (memberOwnerType !== undefined) {
        const field = memberOwnerType.fields.get(receiver.name.lexeme);

        if (field !== undefined && !field.mutable) {
          this.report(token, `'${field.name}' is immutable.`);
        }
      }

      return;
    }

    this.report(token, "This array method requires a mutable array variable or field.");
  }

  private analyzeNativeCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
    bindings: readonly NativeBindingHandler[],
  ): GrimoireType {
    const argumentTypes = expression.args.map((arg) => this.analyzeExpression(arg, scope));
    const calleeName =
      expression.callee instanceof VariableExpr ? expression.callee.name.lexeme : "native";
    const binding = resolveNativeBinding(calleeName, argumentTypes) ?? bindings[0];

    if (binding === undefined) {
      this.report(
        expression.closingParen,
        `Unknown native overload for '${calleeName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const calleeType = new FunctionType(
      calleeName,
      binding.parameterTypes,
      binding.returnType,
    );
    this.nodeTypes.set(expression.callee, calleeType);

    if (binding.parameterTypes.length !== expression.args.length) {
      this.report(
        expression.closingParen,
        `Expected ${binding.parameterTypes.length} arguments but received ${expression.args.length}.`,
      );
    }

    argumentTypes.forEach((argumentType, index) => {
      const arg = expression.args[index];
      const parameterType = binding.parameterTypes[index];

      if (parameterType !== undefined && !isAssignable(parameterType, argumentType)) {
        this.report(
          expression.closingParen,
          `Argument ${index + 1} expects '${parameterType.displayName}' but received '${argumentType.displayName}'.`,
        );
      }

      if (
        (binding.literalArgumentIndexes?.includes(index) ?? false) &&
        !(arg instanceof LiteralExpr && typeof arg.value === "string")
      ) {
        this.report(
          expression.closingParen,
          `Native function '${calleeName}' currently requires string literal arguments.`,
        );
      }
    });

    this.nodeTypes.set(expression, binding.returnType);
    return binding.returnType;
  }

  private canCompareNullableEquality(leftType: GrimoireType, rightType: GrimoireType): boolean {
    return (
      (leftType instanceof NullableType && (rightType === NULL_TYPE || isAssignable(leftType, rightType))) ||
      (rightType instanceof NullableType && (leftType === NULL_TYPE || isAssignable(rightType, leftType)))
    );
  }

  private resolveParameterTypeRef(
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

  private resolveVisibleNamedType(name: string): NamedType | undefined {
    const symbol = this.globalScope.lookup(name);

    if (symbol?.type instanceof NamedType) {
      return symbol.type;
    }

    return undefined;
  }

  private lookupTypeParameter(name: string): TypeParameterType | undefined {
    for (let index = this.typeParameterScopes.length - 1; index >= 0; index -= 1) {
      const scope = this.typeParameterScopes[index];
      const parameter = scope?.get(name);

      if (parameter !== undefined) {
        return parameter;
      }
    }

    return undefined;
  }

  private resolveTypeRef(typeRef: TypeRef): GrimoireType {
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

  private instantiateNamedType(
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

  private substituteFunctionType(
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

  private substituteNamedType(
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

  private substituteType(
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

  private resolveSpecialTypeRef(typeRef: TypeRef): GrimoireType | undefined {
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

  private resolveQueryFilter(typeRef: TypeRef): QueryType["filters"][number] | undefined {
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

  private resolvePrefabEntityType(typeRef: TypeRef): NamedType | undefined {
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

  private wrapArrayType(type: GrimoireType, arrayDepth: number): GrimoireType {
    let result = type;

    for (let depth = 0; depth < arrayDepth; depth += 1) {
      result = new ArrayType(result);
    }

    return result;
  }

  private wrapNullableType(type: GrimoireType, typeRef: TypeRef): GrimoireType {
    if (!typeRef.nullable || type === ERROR_TYPE) {
      return type;
    }

    return new NullableType(type);
  }

  private expressionToken(expression: Expr): Token | undefined {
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

  private report(token: { line: number; column: number }, message: string): void {
    this.diagnostics.report(
      "analyzer",
      token.line,
      token.column,
      message,
      "error",
      this.currentSourcePath,
    );
  }
}
