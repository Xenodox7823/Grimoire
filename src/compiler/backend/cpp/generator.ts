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
} from "../../frontend/ast/expr";
import { createSourceMarker } from "../../common/diagnostics";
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
  IfStmt,
  ImportStmt,
  MatchStmt,
  PrefabDeclStmt,
  ResourceDeclStmt,
  ReturnStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  UseComponentStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  type Parameter,
  type Stmt,
  type TypeParameter,
} from "../../frontend/ast/stmt";
import { OperatorTokenKind, type Token } from "../../frontend/lexer/token";
import { AnalyzedProgram } from "../../analysis/analyzer";
import {
  ArrayType,
  BOOLEAN_TYPE,
  EntityHandleType,
  FLOAT_TYPE,
  FunctionType,
  INT_TYPE,
  KEY_TYPE,
  NULL_TYPE,
  NamedType,
  PrefabType,
  QueryType,
  NullableType,
  SOUND_TYPE,
  SPRITE_TYPE,
  STRING_TYPE,
  TaskType,
  TypeParameterType,
  UNKNOWN_TYPE,
  VOID_TYPE,
  isEntityHandleType,
  isQueryBundleStructType,
  isQueryType,
  isTaskType,
  type GrimoireType,
} from "../../analysis/types";
import { collectNativeIncludes as collectRequiredNativeIncludes } from "./generator-includes";
import { emitRuntimePreamble } from "./generator-runtime";
import { resolveNativeBinding, type NativeBindingHandler } from "./bindings";

interface EmitContext {
  readonly owner?: NamedType | undefined;
  readonly inUserNamespace: boolean;
  readonly inAsyncFunction?: boolean;
  readonly persistentStateAccessor?: string | undefined;
  readonly persistentMembers?: ReadonlyMap<object, string> | undefined;
  readonly persistentSprites?: ReadonlyMap<string, string> | undefined;
}

type FrameStmt = Stmt;

interface CppGeneratorOptions {
  readonly isDevMode?: boolean;
  readonly checkedMath?: boolean;
}

const USER_NAMESPACE = "grim_user";

const RAYLIB_COLOR_MAP = new Map<string, string>([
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

export class CppGenerator {
  private analyzed!: AnalyzedProgram;
  private tempIndex = 0;

  constructor(private readonly options: CppGeneratorOptions = {}) {}

  public generate(analyzed: AnalyzedProgram): string {
    this.analyzed = analyzed;
    this.tempIndex = 0;
    const lines: string[] = [];
    const program = analyzed.program;
    const requiredIncludes = this.collectNativeIncludes(program.statements);
    const topLevelSpriteDeclarations = program.statements.filter(
      (statement): statement is SpriteDecl => statement instanceof SpriteDecl,
    );
    const namedTypeStatements = program.statements.filter(
      (
        statement,
      ): statement is
        | StructDeclStmt
        | ComponentDeclStmt
        | EntityDeclStmt
        | EnumDeclStmt
        | ResourceDeclStmt
        | SystemDeclStmt =>
        statement instanceof StructDeclStmt ||
        statement instanceof ComponentDeclStmt ||
        statement instanceof EntityDeclStmt ||
        statement instanceof EnumDeclStmt ||
        statement instanceof ResourceDeclStmt ||
        statement instanceof SystemDeclStmt,
    );
    const freeActions = program.statements.filter(
      (statement): statement is ActionDeclStmt => statement instanceof ActionDeclStmt,
    );
    const topLevelRuntimeStatements: Stmt[] = program.statements.filter((statement) =>
      this.isTopLevelRuntimeStatement(statement),
    );
    const setupStatements: Stmt[] = topLevelRuntimeStatements.filter(
      (statement) => !this.isFrameStatement(statement),
    );
    const topLevelVariableStatements = setupStatements.filter(
      (statement): statement is VarDeclStmt => statement instanceof VarDeclStmt,
    );
    const frameStatements: FrameStmt[] = topLevelRuntimeStatements.filter(
      (statement) => this.isFrameStatement(statement),
    );
    const hasTopLevelClear = frameStatements.some(
      (statement) => statement instanceof ClearStmt,
    );
    const systemsWithTicks = program.statements.filter(
      (statement): statement is SystemDeclStmt =>
        statement instanceof SystemDeclStmt &&
        statement.members.some((member) => member instanceof TickDeclStmt),
    );
    const hasExplicitWindow = program.statements.some(
      (statement) => statement instanceof WindowDecl,
    );

    lines.push(...this.emitPreamble(requiredIncludes), "");
    lines.push(`namespace ${USER_NAMESPACE} {`);

    if (topLevelSpriteDeclarations.length > 0) {
      lines.push(...this.emitGlobalSpriteDeclarations(topLevelSpriteDeclarations), "");
    }

    if (namedTypeStatements.length > 0) {
      lines.push(...this.emitForwardDeclarations(namedTypeStatements), "");
    }

    if (freeActions.length > 0) {
      for (const statement of freeActions) {
        lines.push(...this.emitFreeActionPrototype(statement));
      }
      lines.push("");
    }

    for (const statement of program.statements) {
      if (statement instanceof StructDeclStmt) {
        lines.push(...this.emitStruct(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof ComponentDeclStmt) {
        lines.push(...this.emitComponent(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof EnumDeclStmt) {
        lines.push(...this.emitEnum(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof EntityDeclStmt) {
        lines.push(...this.emitEntity(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof ResourceDeclStmt) {
        lines.push(...this.emitResource(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof PrefabDeclStmt) {
        lines.push(...this.emitPrefab(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof ActionDeclStmt) {
        lines.push(...this.emitFreeAction(statement), "");
      }
    }

    for (const statement of program.statements) {
      if (statement instanceof SystemDeclStmt) {
        lines.push(...this.emitSystem(statement), "");
      }
    }

    lines.push(`}  // namespace ${USER_NAMESPACE}`, "");

    if (this.options.isDevMode) {
      lines.push(
        ...this.emitDevModeExports(
          topLevelSpriteDeclarations,
          topLevelVariableStatements,
          setupStatements,
          frameStatements,
          systemsWithTicks,
          hasTopLevelClear,
        ),
      );
    } else {
      lines.push("int main() {");
      lines.push("  grimoire::World world;");

      if (!hasExplicitWindow) {
        lines.push('  InitWindow(800, 450, "Grimoire");');
        lines.push("  SetTargetFPS(60);");
      }

      for (const statement of setupStatements) {
        if (statement instanceof SpriteDecl) {
          lines.push(...this.emitTopLevelSpriteInitialization(statement, 1));
          continue;
        }

        lines.push(...this.emitStatement(statement, 1, { inUserNamespace: false }));
      }

      for (const statement of systemsWithTicks) {
        const instanceName = this.systemInstanceName(statement.name.lexeme);
        lines.push(
          ...this.withSourceMarker(
            statement,
            statement.name,
            [`  ${this.qualifyUserName(statement.name.lexeme, false)} ${instanceName};`],
            1,
          ),
        );
      }

      lines.push("  while (!WindowShouldClose()) {");
      lines.push("    BeginDrawing();");
      lines.push("    world.scheduler.update(GetFrameTime());");

      if (!hasTopLevelClear) {
        lines.push("    ClearBackground(RAYWHITE);");
      }

      for (const statement of frameStatements) {
        lines.push(...this.emitStatement(statement, 2, { inUserNamespace: false }));
      }

      for (const statement of systemsWithTicks) {
        const instanceName = this.systemInstanceName(statement.name.lexeme);
        lines.push(`    ${instanceName}.run(world);`);
      }

      lines.push("    EndDrawing();");
      lines.push("  }");

      for (const statement of topLevelSpriteDeclarations) {
        lines.push(
          ...this.withSourceMarker(
            statement,
            statement.name,
            [`  UnloadTexture(${this.qualifyUserName(statement.name.lexeme, false)});`],
            1,
          ),
        );
      }

      lines.push("  CloseWindow();");
      lines.push("  return 0;");
      lines.push("}");
    }

    return lines.join("\n");
  }

  private emitPreamble(requiredIncludes: readonly string[]): string[] {
    return emitRuntimePreamble(requiredIncludes, this.options.isDevMode ?? false);
  }

  private collectNativeIncludes(statements: readonly Stmt[]): string[] {
    return collectRequiredNativeIncludes(statements, (expression) =>
      this.resolveNativeBindingForCall(expression),
    );
  }

  private resolveNativeBindingForCall(expression: CallExpr): NativeBindingHandler | undefined {
    if (!(expression.callee instanceof VariableExpr)) {
      return undefined;
    }

    const argumentTypes = expression.args.map(
      (argument) => this.analyzed.getType(argument) ?? UNKNOWN_TYPE,
    );
    return resolveNativeBinding(expression.callee.name.lexeme, argumentTypes);
  }

  private emitTemplateDeclarationHeader(
    parameters: readonly TypeParameter[],
    indentLevel = 0,
  ): string[] {
    if (parameters.length === 0) {
      return [];
    }

    const pad = "  ".repeat(indentLevel);
    return [
      `${pad}template <${parameters.map((parameter) => `typename ${parameter.name.lexeme}`).join(", ")}>`,
    ];
  }

  private emitGlobalSpriteDeclarations(statements: readonly SpriteDecl[]): string[] {
    return statements.flatMap((statement) =>
      this.withSourceMarker(
        statement,
        statement.name,
        [`Texture2D ${statement.name.lexeme}{};`],
      ),
    );
  }

  private emitForwardDeclarations(
    statements: readonly (
      | StructDeclStmt
      | ComponentDeclStmt
      | EntityDeclStmt
      | EnumDeclStmt
      | ResourceDeclStmt
      | SystemDeclStmt
    )[],
  ): string[] {
    return statements.flatMap((statement) => {
      const templateHeader =
        statement instanceof EntityDeclStmt || statement instanceof StructDeclStmt
          ? this.emitTemplateDeclarationHeader(statement.typeParameters)
          : [];

      return this.withSourceMarker(
        statement,
        statement.name,
        [
          ...templateHeader,
          statement instanceof EnumDeclStmt
            ? `enum class ${statement.name.lexeme};`
            : `struct ${statement.name.lexeme};`,
        ],
      );
    });
  }

  private emitTopLevelSpriteInitialization(
    statement: SpriteDecl,
    indentLevel: number,
  ): string[] {
    const pad = "  ".repeat(indentLevel);
    return this.withSourceMarker(
      statement,
      statement.name,
      [`${pad}${this.qualifyUserName(statement.name.lexeme, false)} = LoadTexture(${this.emitStringToken(statement.path)});`],
      indentLevel,
    );
  }

  private emitDevModeExports(
    topLevelSpriteDeclarations: readonly SpriteDecl[],
    topLevelVariableStatements: readonly VarDeclStmt[],
    setupStatements: readonly Stmt[],
    frameStatements: readonly FrameStmt[],
    systemsWithTicks: readonly SystemDeclStmt[],
    hasTopLevelClear: boolean,
  ): string[] {
    const persistentMembers = new Map<object, string>();

    for (const statement of topLevelVariableStatements) {
      persistentMembers.set(
        statement,
        `__grimState->${this.devModeTopLevelVarMemberName(statement.name.lexeme)}`,
      );
    }

    const context: EmitContext = {
      inUserNamespace: false,
      persistentMembers,
    };
    const lines: string[] = [];

    lines.push("namespace grim_dev {");
    lines.push("struct DevState {");
    lines.push("  bool bootstrapped{false};");
    lines.push("  grimoire::World world{};");

    for (const statement of systemsWithTicks) {
      lines.push(
        `  ${this.qualifyUserName(statement.name.lexeme, false)} ${this.devModeSystemMemberName(statement.name.lexeme)}{};`,
      );
    }

    for (const statement of topLevelVariableStatements) {
      lines.push(
        `  ${this.cppType(statement, { inUserNamespace: false })} ${this.devModeTopLevelVarMemberName(statement.name.lexeme)}{};`,
      );
    }

    lines.push("};");
    lines.push("");
    lines.push("inline DevState* state(grimoire::GameMemory* memory) {");
    lines.push("  if (memory == nullptr || memory->persistentStorage == nullptr) {");
    lines.push("    return nullptr;");
    lines.push("  }");
    lines.push("  if (memory->persistentStorageSize < sizeof(DevState)) {");
    lines.push("    return nullptr;");
    lines.push("  }");
    lines.push("  auto* persistent = reinterpret_cast<DevState*>(memory->persistentStorage);");
    lines.push("  if (memory->firstLoad) {");
    lines.push("    new (persistent) DevState{};");
    lines.push("  }");
    lines.push("  memory->ecsRegistry = &persistent->world;");
    lines.push("  return persistent;");
    lines.push("}");
    lines.push("}  // namespace grim_dev");
    lines.push("");
    lines.push('extern "C" bool GameInit(grimoire::GameMemory* memory) {');
    lines.push("  auto* __grimState = grim_dev::state(memory);");
    lines.push("  if (__grimState == nullptr) {");
    lines.push("    return false;");
    lines.push("  }");
    lines.push("  auto& world = __grimState->world;");

    for (const statement of setupStatements) {
      if (!(statement instanceof SpriteDecl)) {
        continue;
      }

      lines.push(
        ...this.withSourceMarker(
          statement,
          statement.name,
          [
            `  ${this.qualifyUserName(statement.name.lexeme, false)} = LoadTexture(${this.emitStringToken(statement.path)});`,
          ],
          1,
        ),
      );
    }

    lines.push("  if (!__grimState->bootstrapped) {");

    for (const statement of setupStatements) {
      if (statement instanceof WindowDecl || statement instanceof SpriteDecl) {
        continue;
      }

      if (statement instanceof VarDeclStmt) {
        lines.push(
          ...this.emitPersistentTopLevelVarInitialization(
            statement,
            persistentMembers.get(statement),
            2,
            context,
          ),
        );
        continue;
      }

      lines.push(...this.emitStatement(statement, 2, context));
    }

    lines.push("    __grimState->bootstrapped = true;");
    lines.push("  }");
    lines.push("  return true;");
    lines.push("}");
    lines.push("");
    lines.push('extern "C" void GameUpdate(grimoire::GameMemory* memory, float dt) {');
    lines.push("  auto* __grimState = grim_dev::state(memory);");
    lines.push("  if (__grimState == nullptr) {");
    lines.push("    return;");
    lines.push("  }");
    lines.push("  auto& world = __grimState->world;");
    lines.push("  world.scheduler.update(dt);");

    if (!hasTopLevelClear) {
      lines.push("  ClearBackground(RAYWHITE);");
    }

    for (const statement of frameStatements) {
      lines.push(...this.emitStatement(statement, 1, context));
    }

    for (const statement of systemsWithTicks) {
      lines.push(
        `  __grimState->${this.devModeSystemMemberName(statement.name.lexeme)}.run(world);`,
      );
    }

    lines.push("}");
    lines.push("");
    lines.push('extern "C" void GameUnload(grimoire::GameMemory* memory) {');
    lines.push("  (void)memory;");

    for (const statement of topLevelSpriteDeclarations) {
      lines.push(
        ...this.withSourceMarker(
          statement,
          statement.name,
          [`  UnloadTexture(${this.qualifyUserName(statement.name.lexeme, false)});`],
          1,
        ),
      );
    }

    lines.push("}");
    lines.push("");
    lines.push('extern "C" GRIMOIRE_GAME_EXPORT bool GrimoireGetGameApi(grimoire::GameApi* outApi) {');
    lines.push("  if (outApi == nullptr) {");
    lines.push("    return false;");
    lines.push("  }");
    lines.push("  outApi->apiVersion = grimoire::kGameApiVersion;");
    lines.push("  outApi->GameInit = &GameInit;");
    lines.push("  outApi->GameUpdate = &GameUpdate;");
    lines.push("  outApi->GameUnload = &GameUnload;");
    lines.push("  return true;");
    lines.push("}");
    return lines;
  }

  private emitPersistentTopLevelVarInitialization(
    statement: VarDeclStmt,
    memberAccessor: string | undefined,
    indentLevel: number,
    context: EmitContext,
  ): string[] {
    const accessor = memberAccessor ?? statement.name.lexeme;
    const pad = "  ".repeat(indentLevel);
    return this.withSourceMarker(
      statement,
      statement.name,
      [`${pad}${accessor} = ${this.emitExpression(statement.initializer, context)};`],
      indentLevel,
    );
  }

  private devModeSystemMemberName(name: string): string {
    return `__system_${name}`;
  }

  private devModeTopLevelVarMemberName(name: string): string {
    return `__top_${name}`;
  }

  private isTopLevelRuntimeStatement(statement: Stmt): boolean {
    return !(
      statement instanceof ComponentDeclStmt ||
      statement instanceof EntityDeclStmt ||
      statement instanceof EnumDeclStmt ||
      statement instanceof ImportStmt ||
      statement instanceof ActionDeclStmt ||
      statement instanceof PrefabDeclStmt ||
      statement instanceof ResourceDeclStmt ||
      statement instanceof SystemDeclStmt ||
      statement instanceof StructDeclStmt
    );
  }

  private isFrameStatement(statement: Stmt): statement is FrameStmt {
    if (
      statement instanceof ClearStmt ||
      statement instanceof DrawStmt ||
      statement instanceof DrawRectStmt ||
      statement instanceof DrawCircleStmt
    ) {
      return true;
    }

    if (statement instanceof ExpressionStmt) {
      return this.isFrameNativeCall(statement.expression);
    }

    if (statement instanceof BlockStmt) {
      return statement.statements.some((child) => this.isFrameStatement(child));
    }

    if (statement instanceof IfStmt) {
      return (
        this.isFrameStatement(statement.thenBranch) ||
        (statement.elseBranch !== undefined && this.isFrameStatement(statement.elseBranch))
      );
    }

    if (statement instanceof WhileStmt || statement instanceof ForStmt) {
      return this.isFrameStatement(statement.body);
    }

    return false;
  }

  private isFrameNativeCall(expression: Expr): boolean {
    if (!(expression instanceof CallExpr)) {
      return false;
    }

    return this.resolveNativeBindingForCall(expression)?.preferredPhase === "frame";
  }

  private emitWindowInitialization(
    statement: WindowDecl,
    indentLevel: number,
    context: EmitContext,
  ): string[] {
    const pad = "  ".repeat(indentLevel);
    return this.withSourceMarker(
      statement,
      statement.keyword,
      [
        `${pad}InitWindow(${this.emitExpression(statement.width, context)}, ${this.emitExpression(statement.height, context)}, ${this.emitStringToken(statement.title)});`,
        `${pad}SetTargetFPS(60);`,
      ],
      indentLevel,
    );
  }

  private emitStringToken(token: Token): string {
    return JSON.stringify(typeof token.literal === "string" ? token.literal : token.lexeme);
  }

  private emitColorToken(token: Token | undefined, fallback = "WHITE"): string {
    if (token === undefined) {
      return fallback;
    }

    const rawValue = typeof token.literal === "string" ? token.literal : token.lexeme;
    const normalized = rawValue.replace(/[^a-z0-9]/giu, "").toLowerCase();
    return RAYLIB_COLOR_MAP.get(normalized) ?? rawValue.toUpperCase();
  }

  private emitFieldDeclaration(
    field: VarDeclStmt,
    context: EmitContext,
  ): string {
    const constPrefix = field.bindingKind === "const" ? "const " : "";
    return `${constPrefix}${this.cppType(field, context)} ${field.name.lexeme} = ${this.emitExpression(field.initializer, context)};`;
  }

  private emitComponent(statement: ComponentDeclStmt): string[] {
    const lines = [`struct ${statement.name.lexeme} {`];

    if (statement.fields.length === 0) {
      lines.push("};");
      return this.withSourceMarker(statement, statement.name, lines);
    }

    for (const field of statement.fields) {
      lines.push(`  ${this.emitFieldDeclaration(field, { inUserNamespace: true })}`);
    }

    lines.push("};");
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitEnum(statement: EnumDeclStmt): string[] {
    const lines = [`enum class ${statement.name.lexeme} {`];

    if (statement.members.length === 0) {
      lines.push("};");
      return this.withSourceMarker(statement, statement.name, lines);
    }

    for (let index = 0; index < statement.members.length; index += 1) {
      const member = statement.members[index];

      if (member === undefined) {
        continue;
      }

      const suffix = index === statement.members.length - 1 ? "" : ",";
      lines.push(`  ${member.name.lexeme}${suffix}`);
    }

    lines.push("};");
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitStruct(statement: StructDeclStmt): string[] {
    const lines = [
      ...this.emitTemplateDeclarationHeader(statement.typeParameters),
      `struct ${statement.name.lexeme} {`,
    ];

    if (statement.fields.length === 0) {
      lines.push("};");
      return this.withSourceMarker(statement, statement.name, lines);
    }

    for (const field of statement.fields) {
      lines.push(`  ${this.cppType(field, { inUserNamespace: true })} ${field.name.lexeme}{};`);
    }

    lines.push("};");
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitEntity(statement: EntityDeclStmt): string[] {
    const owner = this.getNamedType(statement);
    const componentBases = statement.members
      .filter((member): member is UseComponentStmt => member instanceof UseComponentStmt)
      .map((member) => `public ${member.componentName.lexeme}`);
    const header =
      componentBases.length === 0
        ? `struct ${statement.name.lexeme} {`
        : `struct ${statement.name.lexeme} : ${componentBases.join(", ")} {`;
    const lines = [
      ...this.emitTemplateDeclarationHeader(statement.typeParameters),
      header,
    ];

    for (const member of statement.members) {
      if (member instanceof VarDeclStmt) {
        lines.push(`  ${this.emitFieldDeclaration(member, { owner, inUserNamespace: true })}`);
      }
    }

    const methods = statement.members.filter(
      (member) => member instanceof ActionDeclStmt || member instanceof TickDeclStmt,
    );

    if (methods.length > 0) {
      lines.push("");
    }

    for (const member of methods) {
      if (member instanceof ActionDeclStmt) {
        lines.push(...this.emitFunction(member, 1, owner));
      } else if (member instanceof TickDeclStmt) {
        lines.push(...this.emitFunction(member, 1, owner));
      }

      lines.push("");
    }

    if (lines[lines.length - 1] === "") {
      lines.pop();
    }

    lines.push("};");
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitResource(statement: ResourceDeclStmt): string[] {
    const owner = this.getNamedType(statement);
    const lines = [`struct ${statement.name.lexeme} {`];

    for (const member of statement.members) {
      if (member instanceof VarDeclStmt) {
        lines.push(`  ${this.emitFieldDeclaration(member, { owner, inUserNamespace: true })}`);
      }
    }

    const methods = statement.members.filter(
      (member) => member instanceof ActionDeclStmt,
    );

    if (methods.length > 0) {
      lines.push("");
    }

    for (const member of methods) {
      lines.push(...this.emitFunction(member, 1, owner), "");
    }

    if (lines[lines.length - 1] === "") {
      lines.pop();
    }

    lines.push("};");
    lines.push(`static ${statement.name.lexeme} ${statement.name.lexeme}{};`);
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitPrefab(statement: PrefabDeclStmt): string[] {
    const prefabType = this.analyzed.getType(statement);
    const entityType =
      prefabType instanceof PrefabType
        ? prefabType.entityType
        : this.analyzed.namedTypes.get(statement.entityType.name.lexeme);
    const entityName =
      entityType instanceof NamedType
        ? this.mapType(entityType, true)
        : statement.entityType.name.lexeme;
    const prefabTypeName = this.prefabTypeName(statement.name.lexeme);
    const lines = [
      `struct ${prefabTypeName} {`,
      `  using entity_type = ${entityName};`,
      `  static ${entityName} make(grimoire::World& world) {`,
      `    ${entityName} value{};`,
    ];

    for (const property of statement.properties) {
      lines.push(
        `    value.${property.name.lexeme} = ${this.emitExpression(property.value, { inUserNamespace: true })};`,
      );
    }

    lines.push("    return value;");
    lines.push("  }");
    lines.push("};");
    lines.push(`inline const ${prefabTypeName} ${statement.name.lexeme}{};`);
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitFreeAction(statement: ActionDeclStmt): string[] {
    return this.emitFunction(statement, 0, undefined);
  }

  private emitFreeActionPrototype(statement: ActionDeclStmt): string[] {
    const parameters = statement.parameters
      .map((parameter) => this.emitParameterDeclaration(statement, parameter, undefined))
      .join(", ");
    const fullParameters =
      parameters.length === 0 ? "grimoire::World& world" : `grimoire::World& world, ${parameters}`;
    return this.withSourceMarker(
      statement,
      statement.name,
      [`${this.cppType(statement, { inUserNamespace: true })} ${statement.name.lexeme}(${fullParameters});`],
    );
  }

  private emitSystem(statement: SystemDeclStmt): string[] {
    const owner = this.getNamedType(statement);
    const lines = [`struct ${statement.name.lexeme} {`];

    for (const member of statement.members) {
      if (member instanceof VarDeclStmt) {
        lines.push(`  ${this.emitFieldDeclaration(member, { owner, inUserNamespace: true })}`);
      }
    }

    if (statement.members.length > 0) {
      lines.push("");
    }

    for (const member of statement.members) {
      if (member instanceof ActionDeclStmt || member instanceof TickDeclStmt) {
        lines.push(...this.emitFunction(member, 1, owner), "");
      }
    }

    if (statement.members.some((member) => member instanceof TickDeclStmt)) {
      lines.push(...this.emitSystemRunner(statement), "");
    }

    if (lines[lines.length - 1] === "") {
      lines.pop();
    }

    lines.push("};");
    return this.withSourceMarker(statement, statement.name, lines);
  }

  private emitFunction(
    statement: ActionDeclStmt | TickDeclStmt,
    indentLevel: number,
    owner: NamedType | undefined,
  ): string[] {
    const pad = "  ".repeat(indentLevel);
    const name = statement instanceof ActionDeclStmt ? statement.name.lexeme : "tick";
    const isAsync = statement instanceof ActionDeclStmt && statement.isAsync;
    const parameters = statement.parameters
      .map((parameter) => this.emitParameterDeclaration(statement, parameter, owner))
      .join(", ");
    const fullParameters =
      parameters.length === 0 ? "grimoire::World& world" : `grimoire::World& world, ${parameters}`;
    const lines = [`${pad}${this.cppType(statement, { owner, inUserNamespace: true })} ${name}(${fullParameters}) {`];
    lines.push(
      ...this.emitStatements(statement.body.statements, indentLevel + 1, {
        owner,
        inUserNamespace: true,
        inAsyncFunction: isAsync,
      }),
    );

    if (isAsync) {
      lines.push(`${"  ".repeat(indentLevel + 1)}co_return;`);
    }

    lines.push(`${pad}}`);
    return this.withSourceMarker(
      statement,
      statement instanceof ActionDeclStmt ? statement.name : statement.keyword,
      lines,
      indentLevel,
    );
  }

  private emitParameterDeclaration(
    _statement: ActionDeclStmt | TickDeclStmt,
    parameter: Parameter,
    _owner: NamedType | undefined,
  ): string {
    return `${this.cppType(parameter, { inUserNamespace: true })} ${parameter.name.lexeme}`;
  }

  private emitSystemRunner(statement: SystemDeclStmt): string[] {
    const lines = ["  void run(grimoire::World& world) {"];
    const ticks = statement.members.filter((member): member is TickDeclStmt => member instanceof TickDeclStmt);

    for (const tick of ticks) {
      lines.push(...this.emitTickRunner(tick, 2));
    }

    lines.push("  }");
    return lines;
  }

  private emitTickRunner(tick: TickDeclStmt, indentLevel: number): string[] {
    const lines: string[] = [];
    const entityParameters = tick.parameters.filter((parameter) =>
      isEntityHandleType(this.analyzed.getType(parameter) ?? VOID_TYPE),
    );
    const queryParameters = tick.parameters.filter((parameter) => {
      const type = this.analyzed.getType(parameter);
      return (
        type !== undefined &&
        (isQueryType(type) ||
          (type instanceof ArrayType && isEntityHandleType(type.elementType)) ||
          isQueryBundleStructType(type))
      );
    });

    for (const parameter of queryParameters) {
      const parameterType = this.analyzed.getType(parameter);
      lines.push(
        `${"  ".repeat(indentLevel)}auto ${parameter.name.lexeme} = ${this.emitQueryExpression(parameterType)};`,
      );
    }

    if (entityParameters.length === 0) {
      const args = tick.parameters.map((parameter) => parameter.name.lexeme).join(", ");
      lines.push(
        `${"  ".repeat(indentLevel)}tick(world${args.length === 0 ? "" : `, ${args}`});`,
      );
      return lines;
    }

    this.emitEntityLoops(lines, tick, entityParameters, 0, indentLevel);
    return lines;
  }

  private emitEntityLoops(
    lines: string[],
    tick: TickDeclStmt,
    parameters: readonly Parameter[],
    index: number,
    indentLevel: number,
  ): void {
    if (index >= parameters.length) {
      const args = tick.parameters.map((parameter) => parameter.name.lexeme).join(", ");
      lines.push(
        `${"  ".repeat(indentLevel)}tick(world${args.length === 0 ? "" : `, ${args}`});`,
      );
      return;
    }

    const parameter = parameters[index];

    if (parameter === undefined) {
      return;
    }

    const parameterType = this.analyzed.getType(parameter) ?? VOID_TYPE;

    if (!isEntityHandleType(parameterType)) {
      return;
    }

    const poolName = `${parameter.name.lexeme}Pool`;
    const slotName = `${parameter.name.lexeme}Slot`;
    const indexName = `${parameter.name.lexeme}Index`;
    lines.push(
      `${"  ".repeat(indentLevel)}auto& ${poolName} = world.poolFor<${this.mapType(parameterType.entityType, true)}>();`,
    );
    lines.push(
      `${"  ".repeat(indentLevel)}for (std::size_t ${indexName} = 0; ${indexName} < ${poolName}.slots.size(); ++${indexName}) {`,
    );
    lines.push(`${"  ".repeat(indentLevel + 1)}auto& ${slotName} = ${poolName}.slots[${indexName}];`);
    lines.push(
      `${"  ".repeat(indentLevel + 1)}if (!${slotName}.occupied || !${slotName}.data.has_value()) {`,
    );
    lines.push(`${"  ".repeat(indentLevel + 2)}continue;`);
    lines.push(`${"  ".repeat(indentLevel + 1)}}`);
    lines.push(
      `${"  ".repeat(indentLevel + 1)}auto ${parameter.name.lexeme} = grimoire::EntityHandle<${this.mapType(parameterType.entityType, true)}>{${indexName}, ${slotName}.generation};`,
    );
    this.emitEntityLoops(lines, tick, parameters, index + 1, indentLevel + 1);
    lines.push(`${"  ".repeat(indentLevel)}}`);
  }

  private emitStatements(
    statements: readonly Stmt[],
    indentLevel: number,
    context: EmitContext,
  ): string[] {
    const lines: string[] = [];

    for (const statement of statements) {
      lines.push(...this.emitStatement(statement, indentLevel, context));
    }

    return lines;
  }

  private emitStatement(
    statement: Stmt,
    indentLevel: number,
    context: EmitContext,
  ): string[] {
    const pad = "  ".repeat(indentLevel);
    const mark = (lines: string[]): string[] =>
      this.withSourceMarker(statement, this.statementToken(statement), lines, indentLevel);

    if (statement instanceof VarDeclStmt) {
      const symbol = this.analyzed.getSymbol(statement);
      const declaration =
        statement.bindingKind === "ref"
          ? `${symbol?.mutable === false ? "const auto&" : "auto&"} ${statement.name.lexeme}`
          : `${statement.bindingKind === "const" ? "const " : ""}${this.cppType(statement, context)} ${statement.name.lexeme}`;
      return mark([
        `${pad}${declaration} = ${this.emitExpression(statement.initializer, context)};`,
      ]);
    }

    if (statement instanceof ExpressionStmt) {
      const expressionType = this.analyzed.getType(statement.expression) ?? VOID_TYPE;
      const expression = this.emitExpression(statement.expression, context);
      return mark([
        `${pad}${isTaskType(expressionType) && !(statement.expression instanceof AwaitExpr)
          ? `world.scheduler.spawn(${expression})`
          : expression};`,
      ]);
    }

    if (statement instanceof DestroyStmt) {
      return mark([`${pad}world.destroy(${this.emitExpression(statement.target, context)});`]);
    }

    if (statement instanceof WindowDecl) {
      return this.emitWindowInitialization(statement, indentLevel, context);
    }

    if (statement instanceof SpriteDecl) {
      return mark([
        `${pad}Texture2D ${statement.name.lexeme} = LoadTexture(${this.emitStringToken(statement.path)});`,
      ]);
    }

    if (statement instanceof DrawStmt) {
      return mark([
        `${pad}DrawTexture(${this.qualifySpriteName(statement.sprite.lexeme, context)}, ${this.emitExpression(statement.x, context)}, ${this.emitExpression(statement.y, context)}, ${this.emitColorToken(statement.color)});`,
      ]);
    }

    if (statement instanceof ClearStmt) {
      return mark([`${pad}ClearBackground(${this.emitColorToken(statement.color, "RAYWHITE")});`]);
    }

    if (statement instanceof DrawRectStmt) {
      const colorCode = statement.colorExpr !== undefined
        ? this.emitExpression(statement.colorExpr, context)
        : this.emitColorToken(statement.color);
      return mark([
        `${pad}DrawRectangle((int)${this.emitExpression(statement.x, context)}, (int)${this.emitExpression(statement.y, context)}, (int)${this.emitExpression(statement.width, context)}, (int)${this.emitExpression(statement.height, context)}, ${colorCode});`,
      ]);
    }

    if (statement instanceof DrawCircleStmt) {
      const colorCode = statement.colorExpr !== undefined
        ? this.emitExpression(statement.colorExpr, context)
        : this.emitColorToken(statement.color);
      return mark([
        `${pad}DrawCircle((int)${this.emitExpression(statement.x, context)}, (int)${this.emitExpression(statement.y, context)}, (float)${this.emitExpression(statement.radius, context)}, ${colorCode});`,
      ]);
    }

    if (statement instanceof BreakStmt) {
      return mark([`${pad}break;`]);
    }

    if (statement instanceof ContinueStmt) {
      return mark([`${pad}continue;`]);
    }

    if (statement instanceof DeferStmt) {
      const id = this.tempIndex++;
      const fnName = `__grimDeferFn_${id}`;
      const guardName = `__grimDeferGuard_${id}`;
      const varName = `__grimDefer_${id}`;
      const bodyLines =
        statement.body instanceof BlockStmt
          ? this.emitStatements(statement.body.statements, indentLevel + 1, context)
          : this.emitStatement(statement.body, indentLevel + 1, context);
      return mark([
        `${pad}auto ${fnName} = [&]() {`,
        ...bodyLines,
        `${pad}};`,
        `${pad}struct ${guardName} { decltype(${fnName})& fn; ~${guardName}() { fn(); } } ${varName}{${fnName}};`,
      ]);
    }

    if (statement instanceof MatchStmt) {
      const id = this.tempIndex++;
      const subjectName = `__grimMatch_${id}`;
      const subjectExpr = this.emitExpression(statement.subject, context);
      const lines: string[] = [`${pad}auto ${subjectName} = ${subjectExpr};`];
      const conditionalArms = statement.arms.filter((arm) => arm.pattern !== null);
      const wildcardArm = statement.arms.find((arm) => arm.pattern === null);

      conditionalArms.forEach((arm, index) => {
        const prefix = index === 0 ? "if" : "} else if";
        const patternExpr =
          arm.pattern === null ? "" : this.emitExpression(arm.pattern, context);
        lines.push(`${pad}${prefix} (${subjectName} == ${patternExpr}) {`);
        lines.push(...this.emitStatements(arm.body.statements, indentLevel + 1, context));
      });

      if (wildcardArm !== undefined) {
        if (conditionalArms.length > 0) {
          lines.push(`${pad}} else {`);
          lines.push(...this.emitStatements(wildcardArm.body.statements, indentLevel + 1, context));
          lines.push(`${pad}}`);
        } else {
          lines.push(`${pad}{`);
          lines.push(...this.emitStatements(wildcardArm.body.statements, indentLevel + 1, context));
          lines.push(`${pad}}`);
        }
      } else if (conditionalArms.length > 0) {
        lines.push(`${pad}}`);
      }

      return mark(lines);
    }

    if (statement instanceof ReturnStmt) {
      return mark(
        context.inAsyncFunction
          ? [`${pad}co_return;`]
          : statement.value === undefined
            ? [`${pad}return;`]
            : [`${pad}return ${this.emitExpression(statement.value, context)};`],
      );
    }

    if (statement instanceof BlockStmt) {
      const lines = [`${pad}{`];
      lines.push(...this.emitStatements(statement.statements, indentLevel + 1, context));
      lines.push(`${pad}}`);
      return mark(lines);
    }

    if (statement instanceof IfStmt) {
      const lines = [`${pad}if (${this.emitExpression(statement.condition, context)}) {`];
      lines.push(...this.emitStatements(statement.thenBranch.statements, indentLevel + 1, context));
      lines.push(`${pad}}`);

      if (statement.elseBranch instanceof BlockStmt) {
        lines.push(`${pad}else {`);
        lines.push(...this.emitStatements(statement.elseBranch.statements, indentLevel + 1, context));
        lines.push(`${pad}}`);
      } else if (statement.elseBranch instanceof IfStmt) {
        lines.push(`${pad}else {`);
        lines.push(...this.emitStatement(statement.elseBranch, indentLevel + 1, context));
        lines.push(`${pad}}`);
      }

      return mark(lines);
    }

    if (statement instanceof WhileStmt) {
      const lines = [`${pad}while (${this.emitExpression(statement.condition, context)}) {`];
      lines.push(...this.emitStatements(statement.body.statements, indentLevel + 1, context));
      lines.push(`${pad}}`);
      return mark(lines);
    }

    if (statement instanceof ForStmt) {
      const lines = [`${pad}for (auto& ${statement.iterator.lexeme} : ${this.emitExpression(statement.iterable, context)}) {`];
      lines.push(...this.emitStatements(statement.body.statements, indentLevel + 1, context));
      lines.push(`${pad}}`);
      return mark(lines);
    }

    if (
      statement instanceof ImportStmt ||
      statement instanceof EnumDeclStmt ||
      statement instanceof PrefabDeclStmt ||
      statement instanceof UseComponentStmt
    ) {
      return [];
    }

    return mark([`${pad}// Unsupported statement`]);
  }

  private emitExpression(expression: Expr, context: EmitContext): string {
    if (expression instanceof LiteralExpr) {
      if (typeof expression.value === "string") {
        return JSON.stringify(expression.value);
      }

      if (typeof expression.value === "number") {
        const literalType = this.analyzed.getType(expression);

        if (literalType === INT_TYPE) {
          return expression.token.lexeme;
        }

        return expression.token.lexeme.includes(".")
          ? expression.token.lexeme
          : `${expression.token.lexeme}.0`;
      }

      if (typeof expression.value === "boolean") {
        return expression.value ? "true" : "false";
      }

      return expression.value === null ? "std::nullopt" : "0";
    }

    if (expression instanceof ArrayLiteralExpr) {
      const arrayType = this.analyzed.getType(expression);
      const elementType =
        arrayType instanceof ArrayType ? arrayType.elementType : INT_TYPE;
      const elements = expression.elements.map((element) => this.emitExpression(element, context));
      return `std::vector<${this.mapType(elementType, context.inUserNamespace)}>{${elements.join(", ")}}`;
    }

    if (expression instanceof GroupingExpr) {
      return `(${this.emitExpression(expression.expression, context)})`;
    }

    if (expression instanceof VariableExpr) {
      return this.qualifySymbolName(this.analyzed.getSymbol(expression), expression.name.lexeme, context);
    }

    if (expression instanceof UnaryExpr) {
      return `(${expression.operator.lexeme}${this.emitExpression(expression.right, context)})`;
    }

    if (expression instanceof CastExpr) {
      const targetType = this.analyzed.getType(expression) ?? VOID_TYPE;
      return `static_cast<${this.mapType(targetType, context.inUserNamespace)}>(${this.emitExpression(expression.expression, context)})`;
    }

    if (expression instanceof AwaitExpr) {
      if (
        expression.expression instanceof CallExpr &&
        expression.expression.callee instanceof VariableExpr &&
        expression.expression.callee.name.lexeme === "wait"
      ) {
        const seconds = this.emitExpression(
          expression.expression.args[0] ?? new LiteralExpr(expression.keyword, 0),
          context,
        );
        return `co_await grimoire::wait_seconds(static_cast<float>(${seconds}))`;
      }

      return `co_await ${this.emitExpression(expression.expression, context)}`;
    }

    if (expression instanceof SpawnExpr) {
      const spawnedType = this.analyzed.getType(expression);
      const entityType =
        spawnedType instanceof EntityHandleType
          ? spawnedType.entityType
          : this.analyzed.namedTypes.get(expression.entityType.name.lexeme);
      const entityName =
        entityType instanceof NamedType
          ? this.mapType(entityType, context.inUserNamespace)
          : this.qualifyUserName(expression.entityType.name.lexeme, context.inUserNamespace);
      return `world.spawn<${entityName}>()`;
    }

    if (expression instanceof BinaryExpr) {
      if (expression.operator.kind === OperatorTokenKind.QUESTION_QUESTION) {
        const leftType = this.analyzed.getType(expression.left);
        const rightType = this.analyzed.getType(expression.right);
        const right = this.emitExpression(expression.right, context);

        if (leftType === NULL_TYPE) {
          return `(${right})`;
        }

        const left = this.emitExpression(expression.left, context);
        const tempName = `__grimOpt${this.tempIndex++}`;
        const valueExpr = rightType instanceof NullableType ? tempName : `*${tempName}`;
        return `([&]() { auto ${tempName} = ${left}; return ${tempName}.has_value() ? ${valueExpr} : (${right}); }())`;
      }

      const leftType = this.analyzed.getType(expression.left);
      const rightType = this.analyzed.getType(expression.right);
      const leftExpr = this.emitExpression(expression.left, context);
      const rightExpr = this.emitExpression(expression.right, context);

      if (this.options.checkedMath && leftType === INT_TYPE && rightType === INT_TYPE) {
        switch (expression.operator.kind) {
          case OperatorTokenKind.PLUS:
            return `grimoire::checked_add(${leftExpr}, ${rightExpr})`;
          case OperatorTokenKind.MINUS:
            return `grimoire::checked_sub(${leftExpr}, ${rightExpr})`;
          case OperatorTokenKind.STAR:
            return `grimoire::checked_mul(${leftExpr}, ${rightExpr})`;
          case OperatorTokenKind.SLASH:
            return `grimoire::checked_div(${leftExpr}, ${rightExpr})`;
          default:
            break;
        }
      }

      return `(${leftExpr} ${expression.operator.lexeme} ${rightExpr})`;
    }

    if (expression instanceof RollExpr) {
      return `grimoire::roll(${this.emitExpression(expression.min, context)}, ${this.emitExpression(expression.max, context)})`;
    }

    if (expression instanceof GetExpr) {
      const object = this.emitExpression(expression.object, context);
      const objectType = this.analyzed.getType(expression.object);

      if (isEntityHandleType(objectType ?? VOID_TYPE)) {
        return `grimoire::entity_ref(world, ${object}).${expression.name.lexeme}`;
      }

      if (objectType === KEY_TYPE) {
        return `KEY_${expression.name.lexeme}`;
      }

      if (objectType instanceof NamedType && objectType.kind === "enum") {
        return `${object}::${expression.name.lexeme}`;
      }

      return `${object}.${expression.name.lexeme}`;
    }

    if (expression instanceof MemberCallExpr) {
      const object = this.emitExpression(expression.object, context);
      const args = expression.args.map((argument) => this.emitExpression(argument, context));
      const objectType = this.analyzed.getType(expression.object);

      if (objectType instanceof ArrayType || isQueryType(objectType ?? VOID_TYPE)) {
        switch (expression.name.lexeme) {
          case "push":
            return `${object}.push_back(${args[0] ?? "0"})`;
          case "pop":
            return `${object}.pop_back()`;
          case "clear":
            return `${object}.clear()`;
          case "length":
            return `static_cast<int>(${object}.size())`;
          default:
            return `${object}.${expression.name.lexeme}(${args.join(", ")})`;
        }
      }

      const symbol = this.analyzed.getSymbol(expression);

      if (symbol?.kind === "action" || symbol?.kind === "tick") {
        if (isEntityHandleType(objectType ?? VOID_TYPE)) {
          return `grimoire::entity_ref(world, ${object}).${expression.name.lexeme}(world${args.length === 0 ? "" : `, ${args.join(", ")}`})`;
        }

        return `${object}.${expression.name.lexeme}(world${args.length === 0 ? "" : `, ${args.join(", ")}`})`;
      }

      return `${object}.${expression.name.lexeme}(${args.join(", ")})`;
    }

    if (expression instanceof IndexExpr) {
      return `${this.emitExpression(expression.callee, context)}[${this.emitExpression(expression.index, context)}]`;
    }

    if (expression instanceof AssignmentExpr) {
      return `(${this.emitAssignmentTarget(expression.target, context)} ${expression.operator.lexeme} ${this.emitExpression(expression.value, context)})`;
    }

    if (expression instanceof StructInitExpr) {
      const structType = this.analyzed.getType(expression);
      const structName =
        structType instanceof NamedType
          ? this.mapType(structType, context.inUserNamespace)
          : this.qualifyUserName(expression.structName.lexeme, context.inUserNamespace);
      const tempName = `__grimStruct${this.tempIndex++}`;
      const assignments = expression.properties
        .map(
          (property) =>
            `${tempName}.${property.name.lexeme} = ${this.emitExpression(property.value, context)};`,
        )
        .join(" ");
      return `([&]() { ${structName} ${tempName}{}; ${assignments} return ${tempName}; }())`;
    }

    if (expression instanceof CallExpr) {
      if (expression.callee instanceof VariableExpr) {
        const calleeSymbol = this.analyzed.getSymbol(expression.callee);

        if (
          expression.typeArguments.length > 0 ||
          calleeSymbol?.kind === "entity" ||
          calleeSymbol?.kind === "struct"
        ) {
          const constructedType = this.analyzed.getType(expression);
          const typeName =
            constructedType instanceof NamedType
              ? this.mapType(constructedType, context.inUserNamespace)
              : this.qualifyUserName(expression.callee.name.lexeme, context.inUserNamespace);
          const args = expression.args.map((argument) => this.emitExpression(argument, context));
          return `${typeName}{${args.join(", ")}}`;
        }

        if (
          expression.callee.name.lexeme === "instantiate" ||
          expression.callee.name.lexeme === "clone"
        ) {
          const args = expression.args.map((argument) => this.emitExpression(argument, context));
          return `grimoire::${expression.callee.name.lexeme}(world${args.length === 0 ? "" : `, ${args.join(", ")}`})`;
        }

        const nativeBinding = this.resolveNativeBindingForCall(expression);

        if (nativeBinding !== undefined) {
          const args = expression.args.map((argument) => this.emitExpression(argument, context));
          return nativeBinding(args);
        }
      }

      const args = expression.args.map((argument) => this.emitExpression(argument, context));
      const callee = this.emitExpression(expression.callee, context);
      const calleeSymbol = this.analyzed.getSymbol(expression.callee);

      if (calleeSymbol?.kind === "action" || calleeSymbol?.kind === "tick") {
        return `${callee}(world${args.length === 0 ? "" : `, ${args.join(", ")}`})`;
      }

      return `${callee}(${args.join(", ")})`;
    }

    return "0";
  }

  private emitAssignmentTarget(
    target: AssignmentTarget,
    context: EmitContext,
  ): string {
    if (target instanceof VariableExpr) {
      return this.qualifySymbolName(this.analyzed.getSymbol(target), target.name.lexeme, context);
    }

    if (target instanceof IndexExpr) {
      return `${this.emitExpression(target.callee, context)}[${this.emitExpression(target.index, context)}]`;
    }

    const object = this.emitExpression(target.object, context);
    const objectType = this.analyzed.getType(target.object);

    if (isEntityHandleType(objectType ?? VOID_TYPE)) {
      return `grimoire::entity_ref(world, ${object}).${target.name.lexeme}`;
    }

    return `${object}.${target.name.lexeme}`;
  }

  private withSourceMarker(
    node: object,
    token: Token | undefined,
    lines: readonly string[],
    indentLevel = 0,
  ): string[] {
    const sourcePath = this.analyzed.getSourcePath(node);

    if (sourcePath === undefined || token === undefined) {
      return [...lines];
    }

    const pad = "  ".repeat(indentLevel);
    return [
      `${pad}${createSourceMarker({
        filePath: sourcePath,
        line: token.line,
        column: token.column,
      })}`,
      ...lines,
    ];
  }

  private statementToken(statement: Stmt): Token | undefined {
    if (
      statement instanceof ActionDeclStmt ||
      statement instanceof ClearStmt ||
      statement instanceof ComponentDeclStmt ||
      statement instanceof DestroyStmt ||
      statement instanceof DrawCircleStmt ||
      statement instanceof DrawRectStmt ||
      statement instanceof DrawStmt ||
      statement instanceof EntityDeclStmt ||
      statement instanceof EnumDeclStmt ||
      statement instanceof ForStmt ||
      statement instanceof IfStmt ||
      statement instanceof PrefabDeclStmt ||
      statement instanceof ResourceDeclStmt ||
      statement instanceof BreakStmt ||
      statement instanceof ContinueStmt ||
      statement instanceof DeferStmt ||
      statement instanceof MatchStmt ||
      statement instanceof ReturnStmt ||
      statement instanceof SpriteDecl ||
      statement instanceof StructDeclStmt ||
      statement instanceof SystemDeclStmt ||
      statement instanceof TickDeclStmt ||
      statement instanceof UseComponentStmt ||
      statement instanceof VarDeclStmt ||
      statement instanceof WhileStmt ||
      statement instanceof WindowDecl
    ) {
      return "name" in statement && statement.name !== undefined
        ? statement.name
        : statement.keyword;
    }

    if (statement instanceof BlockStmt) {
      return statement.openBrace;
    }

    if (statement instanceof ExpressionStmt) {
      return this.expressionToken(statement.expression);
    }

    return undefined;
  }

  private expressionToken(expression: Expr): Token | undefined {
    if (
      expression instanceof CallExpr ||
      expression instanceof IndexExpr
    ) {
      return this.expressionToken(expression instanceof CallExpr ? expression.callee : expression.callee);
    }

    if (expression instanceof AssignmentExpr) {
      return expression.operator;
    }

    if (expression instanceof BinaryExpr) {
      return expression.operator;
    }

    if (expression instanceof CastExpr) {
      return expression.keyword;
    }

    if (expression instanceof AwaitExpr) {
      return expression.keyword;
    }

    if (expression instanceof GetExpr || expression instanceof MemberCallExpr) {
      return expression.name;
    }

    if (expression instanceof GroupingExpr) {
      return this.expressionToken(expression.expression);
    }

    if (expression instanceof LiteralExpr) {
      return expression.token;
    }

    if (expression instanceof RollExpr || expression instanceof SpawnExpr) {
      return expression.keyword;
    }

    if (expression instanceof StructInitExpr) {
      return expression.structName;
    }

    if (expression instanceof UnaryExpr) {
      return expression.operator;
    }

    if (expression instanceof VariableExpr) {
      return expression.name;
    }

    if (expression instanceof ArrayLiteralExpr) {
      return expression.closingBracket;
    }

    return undefined;
  }

  private qualifyUserName(name: string, inUserNamespace: boolean): string {
    return inUserNamespace ? name : `${USER_NAMESPACE}::${name}`;
  }

  private qualifySymbolName(
    symbol: ReturnType<AnalyzedProgram["getSymbol"]>,
    fallback: string,
    context: EmitContext,
  ): string {
    const persistentAccessor =
      symbol?.declaration === undefined
        ? undefined
        : context.persistentMembers?.get(symbol.declaration);

    if (persistentAccessor !== undefined) {
      return persistentAccessor;
    }

    if (context.inUserNamespace || symbol === undefined || symbol.owner !== undefined) {
      return fallback;
    }

    if (symbol.type instanceof NamedType && symbol.type.kind === "native") {
      return fallback;
    }

    switch (symbol.kind) {
      case "action":
      case "component":
      case "entity":
      case "enum":
      case "prefab":
      case "resource":
      case "sprite":
      case "struct":
      case "system":
        return this.qualifyUserName(fallback, false);
      default:
        return fallback;
    }
  }

  private qualifySpriteName(name: string, context: EmitContext): string {
    const persistentSprite = context.persistentSprites?.get(name);

    if (persistentSprite !== undefined) {
      return persistentSprite;
    }

    return context.inUserNamespace ? name : this.qualifyUserName(name, false);
  }

  private cppType(node: object, context: EmitContext): string {
    const type = this.analyzed.getType(node) ?? VOID_TYPE;
    return this.mapType(type, context.inUserNamespace);
  }

  private mapType(type: GrimoireType, inUserNamespace = true): string {
    if (type === INT_TYPE) {
      return "int";
    }

    if (type === FLOAT_TYPE) {
      return "float";
    }

    if (type === STRING_TYPE) {
      return "std::string";
    }

    if (type === SPRITE_TYPE) {
      return "Texture2D";
    }

    if (type === SOUND_TYPE) {
      return "Sound";
    }

    if (type === BOOLEAN_TYPE) {
      return "bool";
    }

    if (type === VOID_TYPE) {
      return "void";
    }

    if (type === NULL_TYPE) {
      return "std::nullopt_t";
    }

    if (type instanceof TypeParameterType) {
      return type.name;
    }

    if (type instanceof FunctionType) {
      return type.isAsync ? "grimoire::Task" : this.mapType(type.returnType, inUserNamespace);
    }

    if (type instanceof ArrayType) {
      return `std::vector<${this.mapType(type.elementType, inUserNamespace)}>`;
    }

    if (type instanceof EntityHandleType) {
      return `grimoire::EntityHandle<${this.mapType(type.entityType, inUserNamespace)}>`;
    }

    if (type instanceof QueryType) {
      return `std::vector<grimoire::EntityHandle<${this.mapType(type.entityType, inUserNamespace)}>>`;
    }

    if (type instanceof PrefabType) {
      return this.qualifyUserName(this.prefabTypeName(type.name), inUserNamespace);
    }

    if (type instanceof TaskType) {
      return "grimoire::Task";
    }

    if (type instanceof NullableType) {
      return `std::optional<${this.mapType(type.baseType, inUserNamespace)}>`;
    }

    if (type instanceof NamedType) {
      if (type.kind === "native" || type === KEY_TYPE) {
        return type.emittedName;
      }

      const qualifiedName = this.qualifyUserName(type.name, inUserNamespace);

      if (type.typeArguments.length === 0) {
        return qualifiedName;
      }

      return `${qualifiedName}<${type.typeArguments.map((argument) => this.mapType(argument, inUserNamespace)).join(", ")}>`;
    }

    return "float";
  }

  private getNamedType(
    statement: EntityDeclStmt | ResourceDeclStmt | SystemDeclStmt,
  ): NamedType | undefined {
    const type = this.analyzed.getType(statement);
    return type instanceof NamedType ? type : undefined;
  }

  private systemInstanceName(systemName: string): string {
    return `${systemName.charAt(0).toLowerCase()}${systemName.slice(1)}System`;
  }

  private prefabTypeName(name: string): string {
    return `${name}Prefab`;
  }

  private emitQueryExpression(type: GrimoireType | undefined): string {
    if (type instanceof QueryType) {
      const filters = type.filters.map((filter) => {
        const filterTypeName = this.mapType(filter.type, true);
        return filter.mode === "with"
          ? `grimoire::With<${filterTypeName}>`
          : `grimoire::Without<${filterTypeName}>`;
      });
      const templateArguments = [this.mapType(type.entityType, true), ...filters];
      return `world.query<${templateArguments.join(", ")}>()`;
    }

    if (type !== undefined && isQueryBundleStructType(type)) {
      const fieldQueries = Array.from(type.fields.values()).map((field) =>
        this.emitQueryExpression(field.type),
      );
      return `${this.mapType(type, true)}{${fieldQueries.join(", ")}}`;
    }

    if (type instanceof ArrayType && isEntityHandleType(type.elementType)) {
      return `world.query<${this.mapType(type.elementType.entityType, true)}>()`;
    }

    return "std::vector<int>{}";
  }
}
