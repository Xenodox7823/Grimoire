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
  IfStmt,
  ImportStmt,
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
import { type Token } from "../../frontend/lexer/token";
import { AnalyzedProgram } from "../../analysis/analyzer";
import {
  ArrayType,
  BOOLEAN_TYPE,
  EntityHandleType,
  FLOAT_TYPE,
  FunctionType,
  INT_TYPE,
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
  isQueryType,
  isTaskType,
  type GrimoireType,
} from "../../analysis/types";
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
    return [
      ...(this.options.isDevMode
        ? [
          "#define GRIMOIRE_GAMEPLAY_DLL",
          '#include "runtime/hot_reload/grimoire_game_api.hpp"',
        ]
        : []),
      '#include "raylib.h"',
      "#include <cstddef>",
      "#include <cstdint>",
      "#include <coroutine>",
      "#include <new>",
      ...requiredIncludes.map((header) => `#include ${header}`),
      "#include <map>",
      "#include <sstream>",
      "#include <stdexcept>",
      "#include <optional>",
      "#include <string>",
      "#include <type_traits>",
      "#include <utility>",
      "#include <vector>",
      "",
      "namespace grimoire {",
      "template <typename T>",
      "struct EntityHandle {",
      "  std::size_t index{};",
      "  std::uint32_t generation{};",
      "",
      "  explicit operator bool() const {",
      "    return generation != 0;",
      "  }",
      "};",
      "",
      "template <typename T>",
      "struct EntitySlot {",
      "  std::uint32_t generation{1};",
      "  std::optional<T> data{};",
      "  bool occupied{false};",
      "};",
      "",
      "template <typename Component>",
      "struct With {",
      "  using component_type = Component;",
      "};",
      "",
      "template <typename Component>",
      "struct Without {",
      "  using component_type = Component;",
      "};",
      "",
      "template <typename Filter>",
      "struct is_with_filter : std::false_type {};",
      "",
      "template <typename Component>",
      "struct is_with_filter<With<Component>> : std::true_type {};",
      "",
      "template <typename Filter>",
      "struct is_without_filter : std::false_type {};",
      "",
      "template <typename Component>",
      "struct is_without_filter<Without<Component>> : std::true_type {};",
      "",
      "template <typename Entity, typename Filter>",
      "inline constexpr bool matches_filter() {",
      "  if constexpr (is_with_filter<Filter>::value) {",
      "    return std::is_same_v<typename Filter::component_type, Entity>",
      "      || std::is_base_of_v<typename Filter::component_type, Entity>;",
      "  }",
      "",
      "  if constexpr (is_without_filter<Filter>::value) {",
      "    return !(std::is_same_v<typename Filter::component_type, Entity>",
      "      || std::is_base_of_v<typename Filter::component_type, Entity>);",
      "  }",
      "",
      "  return true;",
      "}",
      "",
      "template <typename Entity, typename... Filters>",
      "inline constexpr bool matches_filters() {",
      "  return (matches_filter<Entity, Filters>() && ...);",
      "}",
      "",
      "struct TaskState {",
      "  float remainingSeconds{0.0f};",
      "  bool waiting{false};",
      "};",
      "",
      "inline thread_local TaskState* active_task_state = nullptr;",
      "",
      "struct WaitForSeconds {",
      "  float seconds{};",
      "",
      "  bool await_ready() const noexcept {",
      "    return seconds <= 0.0f;",
      "  }",
      "",
      "  void await_suspend(std::coroutine_handle<>) const noexcept {",
      "    if (active_task_state != nullptr) {",
      "      active_task_state->remainingSeconds = seconds;",
      "      active_task_state->waiting = true;",
      "    }",
      "  }",
      "",
      "  void await_resume() const noexcept {}",
      "};",
      "",
      "inline WaitForSeconds wait_seconds(float seconds) {",
      "  return WaitForSeconds{seconds};",
      "}",
      "",
      "class Task {",
      " public:",
      "  struct promise_type;",
      "  using handle_type = std::coroutine_handle<promise_type>;",
      "",
      "  struct promise_type {",
      "    std::coroutine_handle<> continuation{};",
      "",
      "    Task get_return_object() {",
      "      return Task{handle_type::from_promise(*this)};",
      "    }",
      "",
      "    std::suspend_always initial_suspend() noexcept {",
      "      return {};",
      "    }",
      "",
      "    auto final_suspend() noexcept {",
      "      struct FinalAwaiter {",
      "        bool await_ready() noexcept {",
      "          return false;",
      "        }",
      "",
      "        std::coroutine_handle<> await_suspend(handle_type handle) noexcept {",
      "          return handle.promise().continuation != nullptr",
      "            ? handle.promise().continuation",
      "            : std::noop_coroutine();",
      "        }",
      "",
      "        void await_resume() noexcept {}",
      "      };",
      "",
      "      return FinalAwaiter{};",
      "    }",
      "",
      "    void return_void() noexcept {}",
      "",
      "    void unhandled_exception() {",
      "      throw;",
      "    }",
      "  };",
      "",
      "  struct Awaiter {",
      "    handle_type handle{};",
      "",
      "    ~Awaiter() {",
      "      if (handle != nullptr) {",
      "        handle.destroy();",
      "      }",
      "    }",
      "",
      "    bool await_ready() const noexcept {",
      "      return handle == nullptr || handle.done();",
      "    }",
      "",
      "    std::coroutine_handle<> await_suspend(std::coroutine_handle<> continuation) noexcept {",
      "      handle.promise().continuation = continuation;",
      "      return handle;",
      "    }",
      "",
      "    void await_resume() const noexcept {}",
      "  };",
      "",
      "  Task() = default;",
      "",
      "  explicit Task(handle_type handle) : handle(handle) {}",
      "",
      "  Task(Task&& other) noexcept : handle(std::exchange(other.handle, {})) {}",
      "",
      "  Task& operator=(Task&& other) noexcept {",
      "    if (this != &other) {",
      "      if (handle != nullptr) {",
      "        handle.destroy();",
      "      }",
      "",
      "      handle = std::exchange(other.handle, {});",
      "    }",
      "",
      "    return *this;",
      "  }",
      "",
      "  Task(const Task&) = delete;",
      "  Task& operator=(const Task&) = delete;",
      "",
      "  ~Task() {",
      "    if (handle != nullptr) {",
      "      handle.destroy();",
      "    }",
      "  }",
      "",
      "  bool done() const {",
      "    return handle == nullptr || handle.done();",
      "  }",
      "",
      "  void resume() const {",
      "    if (handle != nullptr && !handle.done()) {",
      "      handle.resume();",
      "    }",
      "  }",
      "",
      "  Awaiter operator co_await() && noexcept {",
      "    return Awaiter{std::exchange(handle, {})};",
      "  }",
      "",
      " private:",
      "  handle_type handle{};",
      "};",
      "",
      "class Scheduler {",
      " public:",
      "  struct ScheduledTask : TaskState {",
      "    Task task{};",
      "  };",
      "",
      "  void spawn(Task task) {",
      "    tasks.push_back(ScheduledTask{});",
      "    tasks.back().task = std::move(task);",
      "  }",
      "",
      "  void update(float deltaTime) {",
      "    for (auto it = tasks.begin(); it != tasks.end();) {",
      "      if (it->waiting) {",
      "        it->remainingSeconds -= deltaTime;",
      "",
      "        if (it->remainingSeconds > 0.0f) {",
      "          ++it;",
      "          continue;",
      "        }",
      "",
      "        it->remainingSeconds = 0.0f;",
      "        it->waiting = false;",
      "      }",
      "",
      "      active_task_state = &(*it);",
      "      it->task.resume();",
      "      active_task_state = nullptr;",
      "",
      "      if (it->task.done()) {",
      "        it = tasks.erase(it);",
      "      } else {",
      "        ++it;",
      "      }",
      "    }",
      "  }",
      "",
      " private:",
      "  std::vector<ScheduledTask> tasks;",
      "};",
      "",
      "class World {",
      " public:",
      "  Scheduler scheduler{};",
      "",
      "  template <typename T>",
      "  struct Pool {",
      "    std::vector<EntitySlot<T>> slots;",
      "    std::vector<std::size_t> freeList;",
      "  };",
      "",
      "  template <typename T, typename... Args>",
      "  EntityHandle<T> spawn(Args&&... args) {",
      "    return spawnValue<T>(T{std::forward<Args>(args)...});",
      "  }",
      "",
      "  template <typename T>",
      "  EntityHandle<T> spawnValue(T value) {",
      "    auto& pool = poolFor<T>();",
      "",
      "    if (!pool.freeList.empty()) {",
      "      const auto index = pool.freeList.back();",
      "      pool.freeList.pop_back();",
      "      auto& slot = pool.slots[index];",
      "      slot.data.emplace(std::move(value));",
      "      slot.occupied = true;",
      "      return EntityHandle<T>{index, slot.generation};",
      "    }",
      "",
      "    pool.slots.push_back(EntitySlot<T>{});",
      "    auto& slot = pool.slots.back();",
      "    slot.data.emplace(std::move(value));",
      "    slot.occupied = true;",
      "    return EntityHandle<T>{pool.slots.size() - 1, slot.generation};",
      "  }",
      "",
      "  template <typename T>",
      "  bool destroy(EntityHandle<T> entity) {",
      "    auto& pool = poolFor<T>();",
      "",
      "    if (entity.index >= pool.slots.size()) {",
      "      return false;",
      "    }",
      "",
      "    auto& slot = pool.slots[entity.index];",
      "",
      "    if (!slot.occupied || slot.generation != entity.generation || !slot.data.has_value()) {",
      "      return false;",
      "    }",
      "",
      "    slot.data.reset();",
      "    slot.occupied = false;",
      "    slot.generation += 1;",
      "    pool.freeList.push_back(entity.index);",
      "    return true;",
      "  }",
      "",
      "  template <typename T>",
      "  T* tryGet(EntityHandle<T> entity) {",
      "    auto& pool = poolFor<T>();",
      "",
      "    if (entity.index >= pool.slots.size()) {",
      "      return nullptr;",
      "    }",
      "",
      "    auto& slot = pool.slots[entity.index];",
      "",
      "    if (!slot.occupied || slot.generation != entity.generation || !slot.data.has_value()) {",
      "      return nullptr;",
      "    }",
      "",
      "    return &(*slot.data);",
      "  }",
      "",
      "  template <typename T>",
      "  const T* tryGet(EntityHandle<T> entity) const {",
      "    const auto& pool = poolFor<T>();",
      "",
      "    if (entity.index >= pool.slots.size()) {",
      "      return nullptr;",
      "    }",
      "",
      "    const auto& slot = pool.slots[entity.index];",
      "",
      "    if (!slot.occupied || slot.generation != entity.generation || !slot.data.has_value()) {",
      "      return nullptr;",
      "    }",
      "",
      "    return &(*slot.data);",
      "  }",
      "",
      "  template <typename T, typename... Filters>",
      "  std::vector<EntityHandle<T>> query() {",
      "    std::vector<EntityHandle<T>> result;",
      "",
      "    if constexpr (!matches_filters<T, Filters...>()) {",
      "      return result;",
      "    }",
      "",
      "    auto& pool = poolFor<T>();",
      "    result.reserve(pool.slots.size());",
      "",
      "    for (std::size_t index = 0; index < pool.slots.size(); ++index) {",
      "      auto& slot = pool.slots[index];",
      "",
      "      if (!slot.occupied || !slot.data.has_value()) {",
      "        continue;",
      "      }",
      "",
      "      result.push_back(EntityHandle<T>{index, slot.generation});",
      "    }",
      "",
      "    return result;",
      "  }",
      "",
      "  template <typename T>",
      "  Pool<T>& poolFor() const {",
      "    static Pool<T> pool;",
      "    return pool;",
      "  }",
      "};",
      "",
      "template <typename T>",
      "inline T* entity_ptr(World& world, EntityHandle<T> handle) {",
      "  return world.tryGet(handle);",
      "}",
      "",
      "template <typename T>",
      "inline const T* entity_ptr(const World& world, EntityHandle<T> handle) {",
      "  return world.tryGet(handle);",
      "}",
      "",
      "template <typename T>",
      "inline T& entity_ref(World& world, EntityHandle<T> handle) {",
      "  auto* ptr = entity_ptr(world, handle);",
      "",
      "  if (ptr == nullptr) {",
      "    throw std::runtime_error(\"Invalid entity handle access.\");",
      "  }",
      "",
      "  return *ptr;",
      "}",
      "",
      "template <typename Prefab>",
      "inline auto instantiate(World& world, const Prefab&)",
      "  -> EntityHandle<typename Prefab::entity_type> {",
      "  return world.spawnValue<typename Prefab::entity_type>(Prefab::make(world));",
      "}",
      "",
      "template <typename Prefab>",
      "inline auto clone(World& world, const Prefab& prefab)",
      "  -> EntityHandle<typename Prefab::entity_type> {",
      "  return instantiate(world, prefab);",
      "}",
      "",
      "inline int roll(int minValue, int maxValue) {",
      "  const int low = minValue <= maxValue ? minValue : maxValue;",
      "  const int high = minValue <= maxValue ? maxValue : minValue;",
      "  return GetRandomValue(low, high);",
      "}",
      "",
      "inline Matrix make_matrix(",
      "  float m0, float m1, float m2, float m3,",
      "  float m4, float m5, float m6, float m7,",
      "  float m8, float m9, float m10, float m11,",
      "  float m12, float m13, float m14, float m15) {",
      "  Matrix matrix{};",
      "  matrix.m0 = m0;",
      "  matrix.m1 = m1;",
      "  matrix.m2 = m2;",
      "  matrix.m3 = m3;",
      "  matrix.m4 = m4;",
      "  matrix.m5 = m5;",
      "  matrix.m6 = m6;",
      "  matrix.m7 = m7;",
      "  matrix.m8 = m8;",
      "  matrix.m9 = m9;",
      "  matrix.m10 = m10;",
      "  matrix.m11 = m11;",
      "  matrix.m12 = m12;",
      "  matrix.m13 = m13;",
      "  matrix.m14 = m14;",
      "  matrix.m15 = m15;",
      "  return matrix;",
      "}",
      "",
      "inline Material load_material(const char* fileName) {",
      "  if (fileName == nullptr || fileName[0] == '\\0') {",
      "    return LoadMaterialDefault();",
      "  }",
      "",
      "  int materialCount = 0;",
      "  Material* materials = LoadMaterials(fileName, &materialCount);",
      "",
      "  if (materials == nullptr || materialCount <= 0) {",
      "    return LoadMaterialDefault();",
      "  }",
      "",
      "  Material material = materials[0];",
      "",
      "  for (int index = 1; index < materialCount; ++index) {",
      "    UnloadMaterial(materials[index]);",
      "  }",
      "",
      "  MemFree(materials);",
      "  return material;",
      "}",
      "",
      "struct Light {",
      "  bool enabled{true};",
      "  int type{0};",
      "  Vector3 position{};",
      "  Vector3 target{};",
      "  Color color{WHITE};",
      "  int enabledLoc{-1};",
      "  int typeLoc{-1};",
      "  int positionLoc{-1};",
      "  int targetLoc{-1};",
      "  int colorLoc{-1};",
      "};",
      "",
      "inline void update_light(Shader shader, const Light& light) {",
      "  const int enabledValue = light.enabled ? 1 : 0;",
      "  const float position[3] = {light.position.x, light.position.y, light.position.z};",
      "  const float target[3] = {light.target.x, light.target.y, light.target.z};",
      "  const float color[4] = {",
      "    static_cast<float>(light.color.r) / 255.0f,",
      "    static_cast<float>(light.color.g) / 255.0f,",
      "    static_cast<float>(light.color.b) / 255.0f,",
      "    static_cast<float>(light.color.a) / 255.0f,",
      "  };",
      "",
      "  if (light.enabledLoc >= 0) {",
      "    SetShaderValue(shader, light.enabledLoc, &enabledValue, SHADER_UNIFORM_INT);",
      "  }",
      "",
      "  if (light.typeLoc >= 0) {",
      "    SetShaderValue(shader, light.typeLoc, &light.type, SHADER_UNIFORM_INT);",
      "  }",
      "",
      "  if (light.positionLoc >= 0) {",
      "    SetShaderValue(shader, light.positionLoc, position, SHADER_UNIFORM_VEC3);",
      "  }",
      "",
      "  if (light.targetLoc >= 0) {",
      "    SetShaderValue(shader, light.targetLoc, target, SHADER_UNIFORM_VEC3);",
      "  }",
      "",
      "  if (light.colorLoc >= 0) {",
      "    SetShaderValue(shader, light.colorLoc, color, SHADER_UNIFORM_VEC4);",
      "  }",
      "}",
      "",
      "inline Light create_light(",
      "  Shader shader,",
      "  int index,",
      "  int type,",
      "  Vector3 position,",
      "  Vector3 target,",
      "  Color color) {",
      "  Light light{};",
      "  light.enabled = true;",
      "  light.type = type;",
      "  light.position = position;",
      "  light.target = target;",
      "  light.color = color;",
      "",
      "  const std::string prefix = \"lights[\" + std::to_string(index) + \"]\";",
      "  light.enabledLoc = GetShaderLocation(shader, (prefix + \".enabled\").c_str());",
      "  light.typeLoc = GetShaderLocation(shader, (prefix + \".type\").c_str());",
      "  light.positionLoc = GetShaderLocation(shader, (prefix + \".position\").c_str());",
      "  light.targetLoc = GetShaderLocation(shader, (prefix + \".target\").c_str());",
      "  light.colorLoc = GetShaderLocation(shader, (prefix + \".color\").c_str());",
      "  update_light(shader, light);",
      "  return light;",
      "}",
      "",
      "struct AudioBus {",
      "  float volume{1.0f};",
      "  float pitch{1.0f};",
      "  float pan{0.5f};",
      "};",
      "",
      "inline void play_sound_bus(const AudioBus& bus, Sound sound) {",
      "  SetSoundVolume(sound, bus.volume);",
      "  SetSoundPitch(sound, bus.pitch);",
      "  SetSoundPan(sound, bus.pan);",
      "  PlaySound(sound);",
      "}",
      "",
      "struct FileTextBuffer {",
      "  char* data{};",
      "};",
      "",
      "inline void unload_file_text(FileTextBuffer buffer) {",
      "  if (buffer.data != nullptr) {",
      "    ::UnloadFileText(buffer.data);",
      "  }",
      "}",
      "",
      "inline std::string file_text_to_string(FileTextBuffer buffer) {",
      "  return buffer.data != nullptr ? std::string(buffer.data) : std::string{};",
      "}",
      "",
      "struct JsonValue {",
      "  enum class Kind { Null, Boolean, Number, String, Object, Array };",
      "",
      "  Kind kind{Kind::Null};",
      "  bool booleanValue{false};",
      "  double numberValue{0.0};",
      "  std::string stringValue{};",
      "  std::map<std::string, JsonValue> objectValue{};",
      "  std::vector<JsonValue> arrayValue{};",
      "};",
      "",
      "class JsonParser {",
      " public:",
      "  explicit JsonParser(const std::string& source) : source(source) {}",
      "",
      "  JsonValue parse() {",
      "    JsonValue value = parseValue();",
      "    skipWhitespace();",
      "",
      "    if (!isAtEnd()) {",
      "      throw std::runtime_error(\"Unexpected trailing JSON content.\");",
      "    }",
      "",
      "    return value;",
      "  }",
      "",
      " private:",
      "  const std::string& source;",
      "  std::size_t current{0};",
      "",
      "  JsonValue parseValue() {",
      "    skipWhitespace();",
      "",
      "    if (isAtEnd()) {",
      "      throw std::runtime_error(\"Unexpected end of JSON input.\");",
      "    }",
      "",
      "    const char token = peek();",
      "",
      "    if (token == '{') {",
      "      return parseObject();",
      "    }",
      "",
      "    if (token == '[') {",
      "      return parseArray();",
      "    }",
      "",
      "    if (token == '\"') {",
      "      JsonValue value{};",
      "      value.kind = JsonValue::Kind::String;",
      "      value.stringValue = parseString();",
      "      return value;",
      "    }",
      "",
      "    if (token == 't' || token == 'f') {",
      "      return parseBoolean();",
      "    }",
      "",
      "    if (token == 'n') {",
      "      return parseNull();",
      "    }",
      "",
      "    if (token == '-' || (token >= '0' && token <= '9')) {",
      "      return parseNumber();",
      "    }",
      "",
      "    throw std::runtime_error(\"Invalid JSON token.\");",
      "  }",
      "",
      "  JsonValue parseObject() {",
      "    JsonValue value{};",
      "    value.kind = JsonValue::Kind::Object;",
      "    advance();",
      "    skipWhitespace();",
      "",
      "    if (match('}')) {",
      "      return value;",
      "    }",
      "",
      "    while (true) {",
      "      skipWhitespace();",
      "",
      "      if (peek() != '\"') {",
      "        throw std::runtime_error(\"JSON object keys must be strings.\");",
      "      }",
      "",
      "      const std::string key = parseString();",
      "      skipWhitespace();",
      "      consume(':');",
      "      value.objectValue[key] = parseValue();",
      "      skipWhitespace();",
      "",
      "      if (match('}')) {",
      "        break;",
      "      }",
      "",
      "      consume(',');",
      "    }",
      "",
      "    return value;",
      "  }",
      "",
      "  JsonValue parseArray() {",
      "    JsonValue value{};",
      "    value.kind = JsonValue::Kind::Array;",
      "    advance();",
      "    skipWhitespace();",
      "",
      "    if (match(']')) {",
      "      return value;",
      "    }",
      "",
      "    while (true) {",
      "      value.arrayValue.push_back(parseValue());",
      "      skipWhitespace();",
      "",
      "      if (match(']')) {",
      "        break;",
      "      }",
      "",
      "      consume(',');",
      "    }",
      "",
      "    return value;",
      "  }",
      "",
      "  JsonValue parseBoolean() {",
      "    JsonValue value{};",
      "    value.kind = JsonValue::Kind::Boolean;",
      "",
      "    if (matchLiteral(\"true\")) {",
      "      value.booleanValue = true;",
      "      return value;",
      "    }",
      "",
      "    if (matchLiteral(\"false\")) {",
      "      value.booleanValue = false;",
      "      return value;",
      "    }",
      "",
      "    throw std::runtime_error(\"Invalid JSON boolean literal.\");",
      "  }",
      "",
      "  JsonValue parseNull() {",
      "    if (!matchLiteral(\"null\")) {",
      "      throw std::runtime_error(\"Invalid JSON null literal.\");",
      "    }",
      "",
      "    return JsonValue{};",
      "  }",
      "",
      "  JsonValue parseNumber() {",
      "    const std::size_t start = current;",
      "",
      "    if (peek() == '-') {",
      "      advance();",
      "    }",
      "",
      "    while (!isAtEnd() && peek() >= '0' && peek() <= '9') {",
      "      advance();",
      "    }",
      "",
      "    if (!isAtEnd() && peek() == '.') {",
      "      advance();",
      "",
      "      while (!isAtEnd() && peek() >= '0' && peek() <= '9') {",
      "        advance();",
      "      }",
      "    }",
      "",
      "    if (!isAtEnd() && (peek() == 'e' || peek() == 'E')) {",
      "      advance();",
      "",
      "      if (!isAtEnd() && (peek() == '+' || peek() == '-')) {",
      "        advance();",
      "      }",
      "",
      "      while (!isAtEnd() && peek() >= '0' && peek() <= '9') {",
      "        advance();",
      "      }",
      "    }",
      "",
      "    std::stringstream stream(source.substr(start, current - start));",
      "    JsonValue value{};",
      "    value.kind = JsonValue::Kind::Number;",
      "    stream >> value.numberValue;",
      "",
      "    if (stream.fail()) {",
      "      throw std::runtime_error(\"Invalid JSON number literal.\");",
      "    }",
      "",
      "    return value;",
      "  }",
      "",
      "  std::string parseString() {",
      "    consume('\"');",
      "    std::string value;",
      "",
      "    while (!isAtEnd()) {",
      "      const char ch = advance();",
      "",
      "      if (ch == '\"') {",
      "        return value;",
      "      }",
      "",
      "      if (ch == '\\\\') {",
      "        if (isAtEnd()) {",
      "          break;",
      "        }",
      "",
      "        const char escaped = advance();",
      "",
      "        switch (escaped) {",
      "          case '\"': value.push_back('\"'); break;",
      "          case '\\\\': value.push_back('\\\\'); break;",
      "          case '/': value.push_back('/'); break;",
      "          case 'b': value.push_back('\\b'); break;",
      "          case 'f': value.push_back('\\f'); break;",
      "          case 'n': value.push_back('\\n'); break;",
      "          case 'r': value.push_back('\\r'); break;",
      "          case 't': value.push_back('\\t'); break;",
      "          case 'u': {",
      "            for (int index = 0; index < 4 && !isAtEnd(); ++index) {",
      "              advance();",
      "            }",
      "            value.push_back('?');",
      "            break;",
      "          }",
      "          default:",
      "            value.push_back(escaped);",
      "            break;",
      "        }",
      "",
      "        continue;",
      "      }",
      "",
      "      value.push_back(ch);",
      "    }",
      "",
      "    throw std::runtime_error(\"Unterminated JSON string literal.\");",
      "  }",
      "",
      "  void skipWhitespace() {",
      "    while (!isAtEnd()) {",
      "      const char ch = peek();",
      "",
      "      if (ch != ' ' && ch != '\\n' && ch != '\\r' && ch != '\\t') {",
      "        break;",
      "      }",
      "",
      "      advance();",
      "    }",
      "  }",
      "",
      "  bool match(char expected) {",
      "    if (isAtEnd() || source[current] != expected) {",
      "      return false;",
      "    }",
      "",
      "    current += 1;",
      "    return true;",
      "  }",
      "",
      "  bool matchLiteral(const char* literal) {",
      "    std::size_t offset = 0;",
      "",
      "    while (literal[offset] != '\\0') {",
      "      if (current + offset >= source.size() || source[current + offset] != literal[offset]) {",
      "        return false;",
      "      }",
      "",
      "      offset += 1;",
      "    }",
      "",
      "    current += offset;",
      "    return true;",
      "  }",
      "",
      "  void consume(char expected) {",
      "    if (!match(expected)) {",
      "      throw std::runtime_error(\"Unexpected JSON punctuation.\");",
      "    }",
      "  }",
      "",
      "  char peek() const {",
      "    return isAtEnd() ? '\\0' : source[current];",
      "  }",
      "",
      "  char advance() {",
      "    return source[current++];",
      "  }",
      "",
      "  bool isAtEnd() const {",
      "    return current >= source.size();",
      "  }",
      "};",
      "",
      "inline JsonValue parse_json(const std::string& source) {",
      "  return JsonParser(source).parse();",
      "}",
      "",
      "inline JsonValue json_get(const JsonValue& value, const char* key) {",
      "  if (value.kind != JsonValue::Kind::Object || key == nullptr) {",
      "    return JsonValue{};",
      "  }",
      "",
      "  const auto iterator = value.objectValue.find(key);",
      "  return iterator == value.objectValue.end() ? JsonValue{} : iterator->second;",
      "}",
      "",
      "inline JsonValue json_at(const JsonValue& value, int index) {",
      "  if (value.kind != JsonValue::Kind::Array || index < 0) {",
      "    return JsonValue{};",
      "  }",
      "",
      "  const auto castIndex = static_cast<std::size_t>(index);",
      "  return castIndex >= value.arrayValue.size() ? JsonValue{} : value.arrayValue[castIndex];",
      "}",
      "",
      "inline bool json_has(const JsonValue& value, const char* key) {",
      "  if (value.kind != JsonValue::Kind::Object || key == nullptr) {",
      "    return false;",
      "  }",
      "",
      "  return value.objectValue.find(key) != value.objectValue.end();",
      "}",
      "",
      "inline int json_size(const JsonValue& value) {",
      "  if (value.kind == JsonValue::Kind::Array) {",
      "    return static_cast<int>(value.arrayValue.size());",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Object) {",
      "    return static_cast<int>(value.objectValue.size());",
      "  }",
      "",
      "  return 0;",
      "}",
      "",
      "inline std::string json_kind(const JsonValue& value) {",
      "  switch (value.kind) {",
      "    case JsonValue::Kind::Null: return \"null\";",
      "    case JsonValue::Kind::Boolean: return \"boolean\";",
      "    case JsonValue::Kind::Number: return \"number\";",
      "    case JsonValue::Kind::String: return \"string\";",
      "    case JsonValue::Kind::Object: return \"object\";",
      "    case JsonValue::Kind::Array: return \"array\";",
      "  }",
      "",
      "  return \"null\";",
      "}",
      "",
      "inline std::string json_string(const JsonValue& value) {",
      "  if (value.kind == JsonValue::Kind::String) {",
      "    return value.stringValue;",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Boolean) {",
      "    return value.booleanValue ? \"true\" : \"false\";",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Number) {",
      "    return std::to_string(value.numberValue);",
      "  }",
      "",
      "  return json_kind(value);",
      "}",
      "",
      "inline float json_float(const JsonValue& value) {",
      "  if (value.kind == JsonValue::Kind::Number) {",
      "    return static_cast<float>(value.numberValue);",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Boolean) {",
      "    return value.booleanValue ? 1.0f : 0.0f;",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::String) {",
      "    std::stringstream stream(value.stringValue);",
      "    float parsed = 0.0f;",
      "    stream >> parsed;",
      "    return stream.fail() ? 0.0f : parsed;",
      "  }",
      "",
      "  return 0.0f;",
      "}",
      "",
      "inline int json_int(const JsonValue& value) {",
      "  if (value.kind == JsonValue::Kind::Number) {",
      "    return static_cast<int>(value.numberValue);",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Boolean) {",
      "    return value.booleanValue ? 1 : 0;",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::String) {",
      "    std::stringstream stream(value.stringValue);",
      "    int parsed = 0;",
      "    stream >> parsed;",
      "    return stream.fail() ? 0 : parsed;",
      "  }",
      "",
      "  return 0;",
      "}",
      "",
      "inline bool json_bool(const JsonValue& value) {",
      "  if (value.kind == JsonValue::Kind::Boolean) {",
      "    return value.booleanValue;",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::Number) {",
      "    return value.numberValue != 0.0;",
      "  }",
      "",
      "  if (value.kind == JsonValue::Kind::String) {",
      "    return value.stringValue == \"true\" || value.stringValue == \"1\";",
      "  }",
      "",
      "  return false;",
      "}",
      "",
      "inline std::string trim_float_string(std::string value) {",
      "  const auto decimal = value.find('.');",
      "",
      "  if (decimal == std::string::npos) {",
      "    return value;",
      "  }",
      "",
      "  while (!value.empty() && value.back() == '0') {",
      "    value.pop_back();",
      "  }",
      "",
      "  if (!value.empty() && value.back() == '.') {",
      "    value.pop_back();",
      "  }",
      "",
      "  if (value == \"-0\") {",
      "    return \"0\";",
      "  }",
      "",
      "  return value.empty() ? \"0\" : value;",
      "}",
      "",
      "inline std::string to_string(int value) {",
      "  return std::to_string(value);",
      "}",
      "",
      "inline std::string to_string(float value) {",
      "  return trim_float_string(std::to_string(value));",
      "}",
      "",
      "inline std::string to_string(double value) {",
      "  return trim_float_string(std::to_string(value));",
      "}",
      "",
      "inline std::string to_string(bool value) {",
      "  return value ? \"true\" : \"false\";",
      "}",
      "",
      "inline std::string to_string(const std::string& value) {",
      "  return value;",
      "}",
      "",
      "template <typename T>",
      "inline std::string to_string(const std::optional<T>& value) {",
      "  return value.has_value() ? to_string(*value) : \"null\";",
      "}",
      "}  // namespace grimoire",
    ];
  }

  private collectNativeIncludes(statements: readonly Stmt[]): string[] {
    const includes = new Set<string>();

    for (const statement of statements) {
      this.collectNativeIncludesFromStatement(statement, includes);
    }

    return [...includes].sort();
  }

  private collectNativeIncludesFromStatement(
    statement: Stmt,
    includes: Set<string>,
  ): void {
    if (statement instanceof VarDeclStmt) {
      this.collectNativeIncludesFromExpression(statement.initializer, includes);
      return;
    }

    if (statement instanceof ExpressionStmt) {
      this.collectNativeIncludesFromExpression(statement.expression, includes);
      return;
    }

    if (statement instanceof DestroyStmt) {
      this.collectNativeIncludesFromExpression(statement.target, includes);
      return;
    }

    if (statement instanceof WindowDecl) {
      this.collectNativeIncludesFromExpression(statement.width, includes);
      this.collectNativeIncludesFromExpression(statement.height, includes);
      return;
    }

    if (statement instanceof DrawStmt) {
      this.collectNativeIncludesFromExpression(statement.x, includes);
      this.collectNativeIncludesFromExpression(statement.y, includes);
      return;
    }

    if (statement instanceof DrawRectStmt) {
      this.collectNativeIncludesFromExpression(statement.x, includes);
      this.collectNativeIncludesFromExpression(statement.y, includes);
      this.collectNativeIncludesFromExpression(statement.width, includes);
      this.collectNativeIncludesFromExpression(statement.height, includes);
      if (statement.colorExpr !== undefined) {
        this.collectNativeIncludesFromExpression(statement.colorExpr, includes);
      }
      return;
    }

    if (statement instanceof DrawCircleStmt) {
      this.collectNativeIncludesFromExpression(statement.x, includes);
      this.collectNativeIncludesFromExpression(statement.y, includes);
      this.collectNativeIncludesFromExpression(statement.radius, includes);
      if (statement.colorExpr !== undefined) {
        this.collectNativeIncludesFromExpression(statement.colorExpr, includes);
      }
      return;
    }

    if (statement instanceof ReturnStmt) {
      if (statement.value !== undefined) {
        this.collectNativeIncludesFromExpression(statement.value, includes);
      }
      return;
    }

    if (statement instanceof BlockStmt) {
      for (const child of statement.statements) {
        this.collectNativeIncludesFromStatement(child, includes);
      }
      return;
    }

    if (statement instanceof IfStmt) {
      this.collectNativeIncludesFromExpression(statement.condition, includes);
      this.collectNativeIncludesFromStatement(statement.thenBranch, includes);

      if (statement.elseBranch !== undefined) {
        this.collectNativeIncludesFromStatement(statement.elseBranch, includes);
      }
      return;
    }

    if (statement instanceof WhileStmt) {
      this.collectNativeIncludesFromExpression(statement.condition, includes);
      this.collectNativeIncludesFromStatement(statement.body, includes);
      return;
    }

    if (statement instanceof ForStmt) {
      this.collectNativeIncludesFromExpression(statement.iterable, includes);
      this.collectNativeIncludesFromStatement(statement.body, includes);
      return;
    }

    if (statement instanceof ComponentDeclStmt) {
      for (const field of statement.fields) {
        this.collectNativeIncludesFromExpression(field.initializer, includes);
      }
      return;
    }

    if (statement instanceof PrefabDeclStmt) {
      for (const property of statement.properties) {
        this.collectNativeIncludesFromExpression(property.value, includes);
      }
      return;
    }

    if (statement instanceof EnumDeclStmt || statement instanceof ImportStmt) {
      return;
    }

    if (
      statement instanceof EntityDeclStmt ||
      statement instanceof ResourceDeclStmt ||
      statement instanceof SystemDeclStmt
    ) {
      for (const member of statement.members) {
        this.collectNativeIncludesFromStatement(member, includes);
      }
      return;
    }

    if (statement instanceof ActionDeclStmt || statement instanceof TickDeclStmt) {
      this.collectNativeIncludesFromStatement(statement.body, includes);
    }
  }

  private collectNativeIncludesFromExpression(
    expression: Expr,
    includes: Set<string>,
  ): void {
    if (expression instanceof ArrayLiteralExpr) {
      for (const element of expression.elements) {
        this.collectNativeIncludesFromExpression(element, includes);
      }
      return;
    }

    if (expression instanceof GroupingExpr) {
      this.collectNativeIncludesFromExpression(expression.expression, includes);
      return;
    }

    if (expression instanceof UnaryExpr) {
      this.collectNativeIncludesFromExpression(expression.right, includes);
      return;
    }

    if (expression instanceof CastExpr) {
      this.collectNativeIncludesFromExpression(expression.expression, includes);
      return;
    }

    if (expression instanceof AwaitExpr) {
      this.collectNativeIncludesFromExpression(expression.expression, includes);
      return;
    }

    if (expression instanceof BinaryExpr) {
      this.collectNativeIncludesFromExpression(expression.left, includes);
      this.collectNativeIncludesFromExpression(expression.right, includes);
      return;
    }

    if (expression instanceof RollExpr) {
      this.collectNativeIncludesFromExpression(expression.min, includes);
      this.collectNativeIncludesFromExpression(expression.max, includes);
      return;
    }

    if (expression instanceof SpawnExpr) {
      for (const argument of expression.args) {
        this.collectNativeIncludesFromExpression(argument, includes);
      }
      return;
    }

    if (expression instanceof GetExpr) {
      this.collectNativeIncludesFromExpression(expression.object, includes);
      return;
    }

    if (expression instanceof MemberCallExpr) {
      this.collectNativeIncludesFromExpression(expression.object, includes);

      for (const argument of expression.args) {
        this.collectNativeIncludesFromExpression(argument, includes);
      }

      return;
    }

    if (expression instanceof IndexExpr) {
      this.collectNativeIncludesFromExpression(expression.callee, includes);
      this.collectNativeIncludesFromExpression(expression.index, includes);
      return;
    }

    if (expression instanceof AssignmentExpr) {
      this.collectNativeIncludesFromAssignmentTarget(expression.target, includes);
      this.collectNativeIncludesFromExpression(expression.value, includes);
      return;
    }

    if (expression instanceof StructInitExpr) {
      for (const property of expression.properties) {
        this.collectNativeIncludesFromExpression(property.value, includes);
      }
      return;
    }

    if (expression instanceof CallExpr) {
      if (expression.callee instanceof VariableExpr) {
        const nativeBinding = this.resolveNativeBindingForCall(expression);

        if (nativeBinding !== undefined) {
          for (const include of nativeBinding.requiredIncludes ?? []) {
            includes.add(include);
          }
        }
      } else {
        this.collectNativeIncludesFromExpression(expression.callee, includes);
      }

      for (const argument of expression.args) {
        this.collectNativeIncludesFromExpression(argument, includes);
      }
    }
  }

  private collectNativeIncludesFromAssignmentTarget(
    target: AssignmentTarget,
    includes: Set<string>,
  ): void {
    if (target instanceof VariableExpr) {
      return;
    }

    if (target instanceof GetExpr) {
      this.collectNativeIncludesFromExpression(target.object, includes);
      return;
    }

    this.collectNativeIncludesFromExpression(target.callee, includes);
    this.collectNativeIncludesFromExpression(target.index, includes);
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
        type instanceof QueryType ||
        (type instanceof ArrayType && isEntityHandleType(type.elementType))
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
      return `(${this.emitExpression(expression.left, context)} ${expression.operator.lexeme} ${this.emitExpression(expression.right, context)})`;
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
      if (type.kind === "native") {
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

    if (type instanceof ArrayType && isEntityHandleType(type.elementType)) {
      return `world.query<${this.mapType(type.elementType.entityType, true)}>()`;
    }

    return "std::vector<int>{}";
  }
}
