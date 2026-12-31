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
  BreakStmt,
  ClearStmt,
  ComponentDeclStmt,
  ContinueStmt,
  DeferStmt,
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
  MatchStmt,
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
import {
  AnalyzedProgram,
  type AnalyzeOptions,
  type CallableContext,
  type ModuleBinding,
} from "./analyzer-base";
import { ExpressionAnalyzer } from "./analyzer-expressions";

export { AnalyzedProgram, type AnalyzeOptions } from "./analyzer-base";

export class SemanticAnalyzer extends ExpressionAnalyzer {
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
    this.loopDepth = 0;
    this.typeParameterScopes = [];
    this.namedTypeInstantiations = new Map<string, NamedType>();
    this.moduleGraph = moduleGraph;
    this.moduleBindings = new Map<string, ModuleBinding>();
    this.currentSourcePath = undefined;

    for (const [name, type] of BUILTIN_NATIVE_TYPES.entries()) {
      this.nativeTypes.set(name, type);
    }

    this.defineBuiltinEnumValues(this.globalScope);
  }

  private defineBuiltinEnumValues(scope: Environment<SymbolInfo>): void {
    for (const [name, type] of BUILTIN_NATIVE_TYPES.entries()) {
      if (type.kind === "enum") {
        scope.define(name, {
          name,
          kind: "enum",
          type,
          mutable: false,
          declaration: type,
        });
      }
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
      if (scope !== this.globalScope) {
        this.defineBuiltinEnumValues(scope);
      }
      this.moduleBindings.set(unit.path, {
        path: unit.path,
        scope,
        exports: new Map<string, SymbolInfo>(),
      });
    }

    for (const statement of program.statements) {
      const modulePath = this.modulePathForNode(statement);

      if (!this.moduleBindings.has(modulePath)) {
        const scope =
          modulePath === this.fallbackModulePath
            ? this.globalScope
            : new Environment<SymbolInfo>();
        if (scope !== this.globalScope) {
          this.defineBuiltinEnumValues(scope);
        }
        this.moduleBindings.set(modulePath, {
          path: modulePath,
          scope,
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
          ) &&
          !isQueryBundleStructType(parameterType)
        ) {
          this.report(
            parameter.name,
            "System tick parameters must be entity handles, query handles, entity-handle arrays, or query-bundle structs so the C++ backend can iterate them.",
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

    const previousLoopDepth = this.loopDepth;
    this.loopDepth = 0;
    this.callableStack.push(context);
    try {
      this.analyzeStatements(statement.body.statements, functionScope);
    } finally {
      this.callableStack.pop();
      this.loopDepth = previousLoopDepth;
    }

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

      this.loopDepth += 1;
      try {
        this.analyzeStatements(statement.body.statements, new Environment<SymbolInfo>(scope));
      } finally {
        this.loopDepth -= 1;
      }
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
        this.loopDepth += 1;
        try {
          this.analyzeStatements(statement.body.statements, new Environment<SymbolInfo>(scope));
        } finally {
          this.loopDepth -= 1;
        }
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
      this.loopDepth += 1;
      try {
        this.analyzeStatements(statement.body.statements, loopScope);
      } finally {
        this.loopDepth -= 1;
      }
      return;
    }

    if (statement instanceof BreakStmt) {
      if (this.loopDepth === 0) {
        this.report(
          statement.keyword,
          "'break' can only be used inside a loop.",
          "Move 'break' inside a 'while' or 'for' loop.",
        );
      }
      return;
    }

    if (statement instanceof ContinueStmt) {
      if (this.loopDepth === 0) {
        this.report(
          statement.keyword,
          "'continue' can only be used inside a loop.",
          "Move 'continue' inside a 'while' or 'for' loop.",
        );
      }
      return;
    }

    if (statement instanceof DeferStmt) {
      this.analyzeStatement(statement.body, scope);
      return;
    }

    if (statement instanceof MatchStmt) {
      const subjectType = this.analyzeExpression(statement.subject, scope);
      const coveredEnumMembers = new Set<string>();
      let hasWildcard = false;

      for (const arm of statement.arms) {
        if (arm.pattern === null) {
          hasWildcard = true;
        } else {
          const patternType = this.analyzeExpression(arm.pattern, scope);
          if (
            !isAssignable(subjectType, patternType) &&
            !isAssignable(patternType, subjectType)
          ) {
            this.report(
              statement.keyword,
              `Match pattern '${patternType.displayName}' is incompatible with subject '${subjectType.displayName}'.`,
              `Use a pattern of type '${subjectType.displayName}' or a wildcard '_ => { ... }'.`,
            );
          }
          if (
            subjectType instanceof NamedType &&
            subjectType.kind === "enum" &&
            arm.pattern instanceof GetExpr
          ) {
            coveredEnumMembers.add(arm.pattern.name.lexeme);
          }
        }
        this.analyzeStatements(arm.body.statements, new Environment<SymbolInfo>(scope));
      }

      if (!hasWildcard && subjectType instanceof NamedType && subjectType.kind === "enum") {
        const missing = Array.from(subjectType.fields.keys()).filter(
          (name) => !coveredEnumMembers.has(name),
        );
        if (missing.length > 0 && missing.length <= 8) {
          this.warn(
            statement.keyword,
            `Non-exhaustive match on enum '${subjectType.name}': missing ${missing.map((m) => `${subjectType.name}.${m}`).join(", ")}.`,
            "Add the missing enum variant arms or a wildcard '_ => { ... }' arm.",
          );
        }
      }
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

    if (statement instanceof MatchStmt) {
      const hasWildcard = statement.arms.some((arm) => arm.pattern === null);
      if (!hasWildcard) {
        return false;
      }

      return statement.arms.every((arm) => this.blockAlwaysReturns(arm.body));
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

}
