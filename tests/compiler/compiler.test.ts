import * as assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { compileSource } from "../../src/compiler";

test("semantic analysis rejects mixed int and float expressions without casts", () => {
  const source = [
    "entity Mage {",
    "  mut health: int = 10",
    "  fn broken(): int {",
    "    let regen: float = 0.5",
    "    return health + regen",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: false });

  assert.ok(
    result.diagnostics.some((diagnostic) =>
      /matching numeric types/.test(diagnostic.message),
    ),
  );
});

test("semantic analysis rejects non-void actions that miss a return path", () => {
  const source = [
    "entity Mage {",
    "  mut health: int = 10",
    "  fn missing(): int {",
    "    if health > 0 {",
    "      return 1",
    "    }",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: false });

  assert.ok(
    result.diagnostics.some((diagnostic) =>
      /does not return on every control-flow path/.test(diagnostic.message),
    ),
  );
});

test("compiler emits C++ for a valid ECS-oriented v2 source file", () => {
  const source = [
    "entity Goblin {",
    "  mut health: int = 30",
    "  fn attack(power: int): int {",
    "    return ROLL(1, 6) + power",
    "  }",
    "}",
    "",
    "system CombatSystem {",
    "  tick(enemy: Goblin) {",
    "    if enemy.health > 0 {",
    "      enemy.attack(2)",
    "    }",
    "  }",
    "}",
    "",
    "spawn Goblin",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("struct Goblin"));
  assert.ok(result.cpp?.includes("void run(grimoire::World& world)"));
  assert.ok(result.cpp?.includes("return (grimoire::roll(1, 6) + power);"));
  assert.ok(result.cpp?.includes("return GetRandomValue(low, high);"));
});

test("compiler emits Raylib setup and draw calls for graphics statements", () => {
  const source = [
    "window(800, 600, \"Arena\")",
    "sprite hero = \"hero.png\"",
    "CLEAR(\"black\")",
    "DRAW_RECT(100, 100, 50, 50, \"red\")",
    "DRAW_CIRCLE(200, 200, 25, BLUE)",
    "",
    "entity Goblin {",
    "  mut health: int = 30",
    "}",
    "",
    "system RenderSystem {",
    "  tick(enemy: Goblin) {",
    "    if enemy.health > 0 {",
    "      DRAW(hero, 10, 20, WHITE)",
    "    }",
    "  }",
    "}",
    "",
    "spawn Goblin",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes('#include "raylib.h"'));
  assert.ok(result.cpp?.includes("Texture2D hero{};"));
  assert.ok(result.cpp?.includes('hero = LoadTexture("hero.png");'));
  assert.ok(result.cpp?.includes('InitWindow(800, 600, "Arena");'));
  assert.ok(result.cpp?.includes("while (!WindowShouldClose()) {"));
  assert.ok(result.cpp?.includes("BeginDrawing();"));
  assert.ok(result.cpp?.includes("ClearBackground(BLACK);"));
  assert.ok(!result.cpp?.includes("ClearBackground(RAYWHITE);"));
  assert.ok(result.cpp?.includes("DrawRectangle((int)100, (int)100, (int)50, (int)50, RED);"));
  assert.ok(result.cpp?.includes("DrawCircle((int)200, (int)200, (float)25, BLUE);"));
  assert.ok(result.cpp?.includes("DrawTexture(hero, 10, 20, WHITE);"));
});

test("compiler emits hot-reload gameplay exports in dev mode", () => {
  const source = [
    "sprite hero = \"hero.png\"",
    "let score: int = 7",
    "drawText(toString(score), 0, 0, 16, \"WHITE\")",
    "",
    "entity Goblin {",
    "  mut health: int = 30",
    "}",
    "",
    "system CombatSystem {",
    "  tick(enemy: Goblin) {",
    "    DRAW(hero, 10, 20, WHITE)",
    "  }",
    "}",
    "",
    "spawn Goblin",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true, isDevMode: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes('#include "runtime/hot_reload/grimoire_game_api.hpp"'));
  assert.ok(result.cpp?.includes("struct DevState {"));
  assert.ok(result.cpp?.includes("grimoire::World world{};"));
  assert.ok(result.cpp?.includes("int __top_score{};"));
  assert.ok(result.cpp?.includes('extern "C" bool GameInit(grimoire::GameMemory* memory) {'));
  assert.ok(result.cpp?.includes('extern "C" void GameUpdate(grimoire::GameMemory* memory, float dt) {'));
  assert.ok(result.cpp?.includes('extern "C" GRIMOIRE_GAME_EXPORT bool GrimoireGetGameApi(grimoire::GameApi* outApi) {'));
  assert.ok(result.cpp?.includes("__grimState->__top_score = 7;"));
  assert.ok(result.cpp?.includes("__grimState->__system_CombatSystem.run(world);"));
  assert.ok(result.cpp?.includes("DrawTexture(hero, 10, 20, WHITE);"));
  assert.ok(!result.cpp?.includes("int main() {"));
  assert.ok(!result.cpp?.includes("InitWindow("));
  assert.ok(!result.cpp?.includes("while (!WindowShouldClose()) {"));
});

test("compiler intercepts native Raylib bindings for key input", () => {
  const source = [
    "entity Player {",
    "  mut x: int = 0",
    "}",
    "",
    "system InputSystem {",
    "  tick(player: Player) {",
    "    if keyDown(\"W\") {",
    "      player.x = player.x - 1",
    "    }",
    "    if keyDown(\"SPACE\") {",
    "      player.x = player.x + 10",
    "    }",
    "  }",
    "}",
    "",
    "spawn Player",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(
    result.cpp?.includes(
      "void tick(grimoire::World& world, grimoire::EntityHandle<Player> player) {",
    ),
  );
  assert.ok(result.cpp?.includes("grimoire::entity_ref(world, player).x"));
  assert.ok(result.cpp?.includes("if (IsKeyDown(KEY_W)) {"));
  assert.ok(result.cpp?.includes("if (IsKeyDown(KEY_SPACE)) {"));
});

test("native key bindings currently require string literal arguments", () => {
  const source = [
    "let keyName: string = \"W\"",
    "if keyDown(keyName) {",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: false });

  assert.ok(
    result.diagnostics.some((diagnostic) =>
      /requires string literal arguments/.test(diagnostic.message),
    ),
  );
});

test("compiler emits C++ for core v2 native bindings", () => {
  const source = [
    "initAudio()",
    "let ping = loadSound(\"ping.wav\")",
    "let dt: float = getDeltaTime()",
    "drawText(\"Ready\", 32, 48, 24, \"WHITE\")",
    "playSound(ping)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("InitAudioDevice();"));
  assert.ok(result.cpp?.includes('Sound ping = LoadSound("ping.wav");'));
  assert.ok(result.cpp?.includes("float dt = GetFrameTime();"));
  assert.ok(result.cpp?.includes('DrawText("Ready", (int)32, (int)48, (int)24, WHITE);'));
  assert.ok(result.cpp?.includes("PlaySound(ping);"));
});

test("compiler emits C++ for expanded mouse, math, texture, and 3D bindings", () => {
  const source = [
    "let texture = loadTexture(\"hero.png\")",
    "let mx: int = mouseX()",
    "let my: int = mouseY()",
    "let held: boolean = mouseDown(0)",
    "let clicked: boolean = mouseClicked(1)",
    "let wave: float = sin(mx as float) + cos(my as float) + sqrt(9.0) + abs(-2.0)",
    "let label: string = toString(wave)",
    "drawTexture(texture, 10, 20, \"WHITE\")",
    "drawCube(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, \"RED\")",
    "drawSphere(7.0, 8.0, 9.0, 10.0, \"BLUE\")",
    "drawText(label, 0, 0, 16, \"GOLD\")",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("#include <cmath>"));
  assert.ok(result.cpp?.includes('Texture2D texture = LoadTexture("hero.png");'));
  assert.ok(result.cpp?.includes("int mx = GetMouseX();"));
  assert.ok(result.cpp?.includes("int my = GetMouseY();"));
  assert.ok(result.cpp?.includes("bool held = IsMouseButtonDown((int)0);"));
  assert.ok(result.cpp?.includes("bool clicked = IsMouseButtonPressed((int)1);"));
  assert.ok(result.cpp?.includes("std::sin(static_cast<float>(mx))"));
  assert.ok(result.cpp?.includes("std::cos(static_cast<float>(my))"));
  assert.ok(result.cpp?.includes("std::sqrt(9.0)"));
  assert.ok(result.cpp?.includes("std::abs((-2.0))"));
  assert.ok(result.cpp?.includes("std::string label = grimoire::to_string(wave);"));
  assert.ok(result.cpp?.includes('DrawTexture(texture, (int)10, (int)20, WHITE);'));
  assert.ok(
    result.cpp?.includes(
      'DrawCube((Vector3){(float)1.0, (float)2.0, (float)3.0}, (float)4.0, (float)5.0, (float)6.0, RED);',
    ),
  );
  assert.ok(
    result.cpp?.includes(
      'DrawSphere((Vector3){(float)7.0, (float)8.0, (float)9.0}, (float)10.0, BLUE);',
    ),
  );
  assert.ok(result.cpp?.includes("DrawText((label).c_str(), (int)0, (int)0, (int)16, GOLD);"));
});

test("compiler omits <cmath> when math native bindings are unused", () => {
  const source = [
    "let texture = loadTexture(\"hero.png\")",
    "drawTexture(texture, 10, 20, \"WHITE\")",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(!result.cpp?.includes("#include <cmath>"));
});

test("compiler emits resources, array methods, casts, and formatting helpers", () => {
  const source = [
    "resource Audio {",
    "  mut queue: int[] = []",
    "  fn enqueue(value: int) {",
    "    queue.push(value)",
    "  }",
    "}",
    "",
    "system Demo {",
    "  tick() {",
    "    Audio.enqueue(3)",
    "    Audio.queue.push(4)",
    "    let count: int = Audio.queue.length()",
    "    let volume: float = 3 as float",
    "    let label: string = toString(volume)",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("static Audio Audio{};"));
  assert.ok(result.cpp?.includes("queue.push_back(value);"));
  assert.ok(result.cpp?.includes("Audio.enqueue(world, 3);"));
  assert.ok(result.cpp?.includes("Audio.queue.push_back(4);"));
  assert.ok(result.cpp?.includes("static_cast<int>(Audio.queue.size())"));
  assert.ok(result.cpp?.includes("static_cast<float>(3)"));
  assert.ok(result.cpp?.includes("std::string label = grimoire::to_string(volume);"));
  assert.ok(result.cpp?.includes("inline std::string trim_float_string(std::string value) {"));
});

test("compiler emits C++ for structs, arrays, indexing, and loops", () => {
  const source = [
    "struct TilePoint { x: int, y: int }",
    "fn sum(values: int[]): int {",
    "  mut total: int = 0",
    "  mut index: int = 0",
    "  while index < values.length() {",
    "    total += values[index]",
    "    index += 1",
    "  }",
    "  return total",
    "}",
    "let points = [TilePoint { x: 10, y: 20 }, TilePoint { x: 30, y: 40 }]",
    "for point in points {",
    "  drawText(\"P\", point.x, point.y, 18, \"GOLD\")",
    "}",
    "sum([1, 2, 3])",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("struct TilePoint {"));
  assert.ok(
    result.cpp?.includes(
      "std::vector<grim_user::TilePoint> points = std::vector<grim_user::TilePoint>{",
    ),
  );
  assert.ok(result.cpp?.includes("while ((index < static_cast<int>(values.size()))) {"));
  assert.ok(result.cpp?.includes("(total += values[index]);"));
  assert.ok(result.cpp?.includes("for (auto& point : points) {"));
  assert.ok(result.cpp?.includes('DrawText("P", (int)point.x, (int)point.y, (int)18, GOLD);'));
});

test("compiler forward declares free actions before entity methods use them", () => {
  const source = [
    "struct Pair { x: int, y: int }",
    "fn same(a: Pair, b: Pair): boolean {",
    "  return a.x == b.x && a.y == b.y",
    "}",
    "entity Probe {",
    "  mut point: Pair = Pair { x: 1, y: 2 }",
    "  fn matches(other: Pair): boolean {",
    "    return same(point, other)",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.match(
    result.cpp ?? "",
    /bool same\(grimoire::World& world, Pair a, Pair b\);\s+struct Pair \{/,
  );
  assert.ok(
    (result.cpp ?? "").indexOf("bool same(grimoire::World& world, Pair a, Pair b);")
      < (result.cpp ?? "").indexOf("struct Probe {"),
  );
});

test("compiler emits handle-based ECS lifecycle, component composition, and dynamic queries", () => {
  const source = [
    "component Health {",
    "  mut health: int = 10",
    "}",
    "entity Player {",
    "  use Health",
    "}",
    "system CombatSystem {",
    "  tick(players: Player[]) {",
    "    for player in players {",
    "      if player.health > 0 {",
    "        player.health -= 1",
    "      }",
    "    }",
    "  }",
    "}",
    "let hero: Player = SPAWN Player()",
    "DESTROY hero",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("struct Player : public Health {"));
  assert.ok(
    result.cpp?.includes(
      "grimoire::EntityHandle<grim_user::Player> hero = world.spawn<grim_user::Player>();",
    ),
  );
  assert.ok(result.cpp?.includes("std::size_t index{};"));
  assert.ok(result.cpp?.includes("std::uint32_t generation{};"));
  assert.ok(result.cpp?.includes("slot.generation += 1;"));
  assert.ok(result.cpp?.includes("world.destroy(hero);"));
  assert.ok(result.cpp?.includes("auto players = world.query<Player>();"));
  assert.ok(
    result.cpp?.includes(
      "void tick(grimoire::World& world, std::vector<grimoire::EntityHandle<Player>> players) {",
    ),
  );
  assert.ok(result.cpp?.includes("for (auto& player : players) {"));
  assert.ok(result.cpp?.includes("(grimoire::entity_ref(world, player).health -= 1);"));
});

test("compiler emits prefab instantiation, query filters, and explicit ref/const bindings", () => {
  const source = [
    "component Shield {",
    "  const active: boolean = true",
    "}",
    "entity Enemy {",
    "  mut health: int = 25",
    "}",
    "prefab Elite: Enemy {",
    "  health: 99,",
    "}",
    "system CombatSystem {",
    "  tick(enemies: Query<Enemy, Without<Shield>>) {",
    "    let spawned: Enemy = instantiate(Elite)",
    "    let duplicate: Enemy = clone(Elite)",
    "    let handles = [spawned, duplicate]",
    "    ref first = handles[0]",
    "    const count: int = enemies.length()",
    "    first.health -= count",
    "    for enemy in enemies {",
    "      enemy.health -= 1",
    "    }",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("struct ElitePrefab {"));
  assert.ok(result.cpp?.includes("inline const ElitePrefab Elite{};"));
  assert.ok(
    result.cpp?.includes(
      "auto enemies = world.query<Enemy, grimoire::Without<Shield>>();",
    ),
  );
  assert.ok(result.cpp?.includes("grimoire::instantiate(world, Elite)"));
  assert.ok(result.cpp?.includes("grimoire::clone(world, Elite)"));
  assert.ok(result.cpp?.includes("auto& first = handles[0];"));
  assert.ok(result.cpp?.includes("const int count = static_cast<int>(enemies.size());"));
  assert.ok(result.cpp?.includes("(grimoire::entity_ref(world, first).health -= count);"));
  assert.ok(result.cpp?.includes("for (auto& enemy : enemies) {"));
  assert.ok(result.cpp?.includes("(grimoire::entity_ref(world, enemy).health -= 1);"));
});

test("compiler emits C++ templates for generic structs and entities", () => {
  const source = [
    "struct Tile {",
    "  x: int,",
    "  y: int,",
    "}",
    "struct Grid<T> {",
    "  cells: T[]",
    "}",
    "entity Crate<T> {",
    "  mut items: T[] = []",
    "}",
    "let grid = Grid<Tile>()",
    "let crate: Crate<int> = SPAWN Crate<int>()",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.match(result.cpp ?? "", /template <typename T>\s+struct Grid \{/);
  assert.match(result.cpp ?? "", /template <typename T>\s+struct Crate \{/);
  assert.ok(
    result.cpp?.includes(
      "grim_user::Grid<grim_user::Tile> grid = grim_user::Grid<grim_user::Tile>{};",
    ),
  );
  assert.ok(
    result.cpp?.includes(
      "grimoire::EntityHandle<grim_user::Crate<int>> crate = world.spawn<grim_user::Crate<int>>();",
    ),
  );
});

test("compiler emits coroutine runtime and async wait actions", () => {
  const source = [
    "async fn pulse() {",
    "  await wait(0.25)",
    "}",
    "async fn boot() {",
    "  await pulse()",
    "}",
    "boot()",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("#include <coroutine>"));
  assert.ok(result.cpp?.includes("class Task {"));
  assert.ok(result.cpp?.includes("class Scheduler {"));
  assert.ok(result.cpp?.includes("Scheduler scheduler{};"));
  assert.ok(result.cpp?.includes("grimoire::Task pulse(grimoire::World& world) {"));
  assert.ok(result.cpp?.includes("co_await grimoire::wait_seconds(static_cast<float>(0.25));"));
  assert.ok(result.cpp?.includes("grimoire::Task boot(grimoire::World& world) {"));
  assert.ok(result.cpp?.includes("co_await pulse(world);"));
  assert.ok(result.cpp?.includes("world.scheduler.spawn(grim_user::boot(world));"));
  assert.ok(result.cpp?.includes("world.scheduler.update(GetFrameTime());"));
});

test("compiler emits enums, nullables, colors, and file I/O bindings", () => {
  const source = [
    "enum GameState { MENU, PLAYING, GAMEOVER }",
    "let state: GameState = GameState.MENU",
    "let music: Sound? = null",
    "let tint: Color = Color(255, 0, 0, 255)",
    "let alert: Color = ColorHex(\"#FFAA00\")",
    "let loaded: string = loadText(\"save.txt\")",
    "let saved: boolean = saveText(\"save.txt\", \"ok\")",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("enum class GameState {"));
  assert.ok(result.cpp?.includes("grim_user::GameState state = grim_user::GameState::MENU;"));
  assert.ok(result.cpp?.includes("std::optional<Sound> music = std::nullopt;"));
  assert.ok(
    result.cpp?.includes(
      "(Color){(unsigned char)(int)255, (unsigned char)(int)0, (unsigned char)(int)0, (unsigned char)(int)255}",
    ),
  );
  assert.ok(result.cpp?.includes("GetColor(0xFFAA00FF)"));
  assert.ok(result.cpp?.includes("LoadFileText"));
  assert.ok(result.cpp?.includes("SaveFileText"));
});

test("compiler resolves import graphs before semantic analysis and code generation", () => {
  const tempRoot = resolve("tests", ".tmp-imports");
  const moduleDir = join(tempRoot, `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  mkdirSync(moduleDir, { recursive: true });

  const rootPath = join(moduleDir, "main.grim");
  const systemsPath = join(moduleDir, "systems.grim");
  const source = [
    "import { Health, Player, CombatSystem } from \"./systems.grim\"",
    "let hero: Player = SPAWN Player()",
  ].join("\n");
  const systems = [
    "export component Health {",
    "  mut health: int = 5",
    "}",
    "export entity Player {",
    "  use Health",
    "}",
    "export system CombatSystem {",
    "  tick(players: Player[]) {",
    "    for player in players {",
    "      player.health -= 1",
    "    }",
    "  }",
    "}",
  ].join("\n");

  writeFileSync(rootPath, source, "utf8");
  writeFileSync(systemsPath, systems, "utf8");

  try {
    const result = compileSource(readFileSync(rootPath, "utf8"), {
      emitCpp: true,
      sourcePath: rootPath,
    });

    assert.equal(
      result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
      0,
    );
    assert.ok(result.cpp?.includes("struct Player : public Health {"));
    assert.ok(result.cpp?.includes("struct CombatSystem {"));
    assert.ok(
      result.cpp?.includes(
        "grimoire::EntityHandle<grim_user::Player> hero = world.spawn<grim_user::Player>();",
      ),
    );
  } finally {
    rmSync(moduleDir, { recursive: true, force: true });
  }
});

test("compiler requires explicit exports for imported module symbols", () => {
  const tempRoot = resolve("tests", ".tmp-imports");
  const moduleDir = join(tempRoot, `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  mkdirSync(moduleDir, { recursive: true });

  const rootPath = join(moduleDir, "main.grim");
  const systemsPath = join(moduleDir, "systems.grim");
  const source = [
    "import { Health } from \"./systems.grim\"",
    "let ready: boolean = true",
  ].join("\n");
  const systems = [
    "component Health {",
    "  mut health: int = 5",
    "}",
  ].join("\n");

  writeFileSync(rootPath, source, "utf8");
  writeFileSync(systemsPath, systems, "utf8");

  try {
    const result = compileSource(readFileSync(rootPath, "utf8"), {
      emitCpp: false,
      sourcePath: rootPath,
    });

    assert.ok(
      result.diagnostics.some((diagnostic) =>
        diagnostic.filePath === rootPath
        && /does not export 'Health'/.test(diagnostic.message),
      ),
    );
  } finally {
    rmSync(moduleDir, { recursive: true, force: true });
  }
});

test("compiler namespaces user types to avoid native symbol collisions", () => {
  const source = [
    "struct Transform { x: int }",
    "fn make(): Transform {",
    "  return Transform { x: 1 }",
    "}",
    "let node: Transform = make()",
    "let tint: Color = Color(255, 0, 0, 255)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("namespace grim_user {"));
  assert.ok(result.cpp?.includes("struct Transform {"));
  assert.ok(result.cpp?.includes("grim_user::Transform node = grim_user::make(world);"));
  assert.ok(result.cpp?.includes("Color tint = (Color){"));
});

test("compiler resolves virtual std:math imports and emits raymath-safe native types", () => {
  const source = [
    "import { Vector2, Vector3, Matrix4x4, normalize, dot, cross, lerp } from \"std:math\"",
    "let velocity: Vector2 = Vector2(4.0, 2.0)",
    "let unit: Vector2 = normalize(velocity)",
    "let blend: Vector2 = lerp(velocity, unit, 0.5)",
    "let amount: float = dot(velocity, unit)",
    "let x: float = velocity.x",
    "let forward: Vector3 = Vector3(0.0, 0.0, 1.0)",
    "let right: Vector3 = Vector3(1.0, 0.0, 0.0)",
    "let normal: Vector3 = cross(forward, right)",
    "let transform: Matrix4x4 = Matrix4x4()",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("Vector2 velocity = Vector2{(float)4.0, (float)2.0};"));
  assert.ok(result.cpp?.includes("Vector2 unit = Vector2Normalize(velocity);"));
  assert.ok(result.cpp?.includes("Vector2 blend = Vector2Lerp(velocity, unit, 0.5);"));
  assert.ok(result.cpp?.includes("float amount = Vector2DotProduct(velocity, unit);"));
  assert.ok(result.cpp?.includes("float x = velocity.x;"));
  assert.ok(result.cpp?.includes("Vector3 normal = Vector3CrossProduct(forward, right);"));
  assert.ok(result.cpp?.includes("Matrix transform = MatrixIdentity();"));
  assert.ok(!result.cpp?.includes("std::Vector2"));
  assert.ok(result.cpp?.includes('#include "raymath.h"'));
});

test("compiler resolves std:data imports with manual file text lifetimes and native json helpers", () => {
  const source = [
    "import { JsonValue, FileTextBuffer, parseJson, jsonGet, jsonInt, fileTextToString } from \"std:data\"",
    "let raw: FileTextBuffer = LoadFileText(\"level.json\")",
    "let text: string = fileTextToString(raw)",
    "UnloadFileText(raw)",
    "let doc: JsonValue = parseJson(text)",
    "let hp: int = jsonInt(jsonGet(doc, \"hp\"))",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(
    result.cpp?.includes(
      'grimoire::FileTextBuffer raw = grimoire::FileTextBuffer{::LoadFileText("level.json")};',
    ),
  );
  assert.ok(result.cpp?.includes("std::string text = grimoire::file_text_to_string(raw);"));
  assert.ok(result.cpp?.includes("grimoire::unload_file_text(raw);"));
  assert.ok(result.cpp?.includes("grimoire::JsonValue doc = grimoire::parse_json(text);"));
  assert.ok(result.cpp?.includes('int hp = grimoire::json_int(grimoire::json_get(doc, "hp"));'));
  assert.ok(result.cpp?.includes("class JsonParser {"));
});

test("compiler emits render, shader, lighting, audio bus, and unload bindings for advanced native resources", () => {
  const source = [
    "let target = loadRenderTexture(320, 180)",
    "let shader = loadShader(\"post.vs\", \"post.fs\")",
    "let location: int = getShaderLocation(shader, \"viewProj\")",
    "let matrix: Matrix4x4 = Matrix4x4()",
    "setShaderValueMatrix(shader, location, matrix)",
    "let light = SetLight(shader, 0, 1, Vector3(1.0, 2.0, 3.0), Vector3(0.0, 0.0, 0.0), \"WHITE\")",
    "SetLight(shader, light)",
    "let model = loadModel(\"ship.glb\")",
    "let material = loadMaterial(\"ship.gltf\")",
    "let camera = Camera3D(Vector3(0.0, 2.0, 6.0), Vector3(0.0, 0.0, 0.0), Vector3(0.0, 1.0, 0.0), 45.0, 0)",
    "let bus = createAudioBus()",
    "let click = loadSound(\"click.wav\")",
    "playSoundBus(bus, click)",
    "let music = loadMusicStream(\"theme.ogg\")",
    "playMusicStream(music)",
    "beginTextureMode(target)",
    "endTextureMode()",
    "beginShaderMode(shader)",
    "beginMode3D(camera)",
    "drawModel(model, Vector3(0.0, 0.0, 0.0), 1.0, \"WHITE\")",
    "endMode3D()",
    "endShaderMode()",
    "UnloadMusicStream(music)",
    "UnloadSound(click)",
    "UnloadMaterial(material)",
    "UnloadModel(model)",
    "UnloadShader(shader)",
    "UnloadRenderTexture(target)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("RenderTexture2D target = LoadRenderTexture((int)320, (int)180);"));
  assert.ok(result.cpp?.includes('Shader shader = LoadShader("post.vs", "post.fs");'));
  assert.ok(result.cpp?.includes('int location = GetShaderLocation(shader, "viewProj");'));
  assert.ok(result.cpp?.includes("SetShaderValueMatrix(shader, (int)location, matrix);"));
  assert.ok(result.cpp?.includes("grimoire::Light light = grimoire::create_light("));
  assert.ok(result.cpp?.includes("grimoire::update_light(shader, light);"));
  assert.ok(result.cpp?.includes('Material material = grimoire::load_material("ship.gltf");'));
  assert.ok(result.cpp?.includes("grimoire::AudioBus bus = grimoire::AudioBus{};"));
  assert.ok(result.cpp?.includes("grimoire::play_sound_bus(bus, click);"));
  assert.ok(result.cpp?.includes("UnloadMusicStream(music);"));
  assert.ok(result.cpp?.includes("UnloadSound(click);"));
  assert.ok(result.cpp?.includes("UnloadMaterial(material);"));
  assert.ok(result.cpp?.includes("UnloadModel(model);"));
  assert.ok(result.cpp?.includes("UnloadShader(shader);"));
  assert.ok(result.cpp?.includes("UnloadRenderTexture(target);"));
});

test("compiler accepts Color expressions in DRAW_RECT and DRAW_CIRCLE", () => {
  const source = [
    "window(640, 480, \"Colors\")",
    "DRAW_RECT(0.0, 0.0, 100.0, 50.0, ColorHex(\"#112233\"))",
    "DRAW_CIRCLE(32.0, 32.0, 12.0, Color(255, 128, 64, 255))",
    "let tint: Color = Color(10, 20, 30, 255)",
    "DRAW_RECT(4.0, 4.0, 8.0, 8.0, tint)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("DrawRectangle((int)0.0, (int)0.0, (int)100.0, (int)50.0, GetColor(0x112233FF));"));
  assert.ok(result.cpp?.includes("DrawCircle((int)32.0, (int)32.0, (float)12.0, (Color){(unsigned char)(int)255, (unsigned char)(int)128, (unsigned char)(int)64, (unsigned char)(int)255});"));
  assert.ok(result.cpp?.includes("DrawRectangle((int)4.0, (int)4.0, (int)8.0, (int)8.0, tint);"));

  const invalid = compileSource("DRAW_RECT(0.0, 0.0, 10.0, 10.0, Color(1, 2, 3, 4))\nDRAW_CIRCLE(0.0, 0.0, 5.0, (1 + 2))", { emitCpp: true });
  assert.ok(invalid.diagnostics.some((d) => d.message.includes("Color expression")));
});

test("compiler supports typed Key enum with keyDown, keyPressed, and keyReleased", () => {
  const source = [
    "let jumpKey: Key = Key.SPACE",
    "if keyDown(jumpKey) || keyPressed(Key.ENTER) || keyReleased(Key.LEFT_SHIFT) {",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("KeyboardKey jumpKey = KEY_SPACE;"));
  assert.ok(result.cpp?.includes("IsKeyDown(jumpKey)"));
  assert.ok(result.cpp?.includes("IsKeyPressed(KEY_ENTER)"));
  assert.ok(result.cpp?.includes("IsKeyReleased(KEY_LEFT_SHIFT)"));

  const invalid = compileSource("if keyDown(Key.NO_SUCH_KEY) { }", { emitCpp: false });
  assert.ok(invalid.diagnostics.some((d) => d.severity === "error"));
});

test("compiler supports query-bundle structs as system tick parameters", () => {
  const source = [
    "entity Player {",
    "  mut x: int = 0",
    "}",
    "entity Enemy {",
    "  mut hp: int = 10",
    "}",
    "struct WorldEntities {",
    "  players: Player[],",
    "  enemies: Enemy[]",
    "}",
    "system UpdateSystem {",
    "  tick(ecs: WorldEntities) {",
    "    for player in ecs.players {",
    "      player.x = player.x + 1",
    "    }",
    "  }",
    "}",
    "spawn Player",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(
    result.cpp?.includes("auto ecs = WorldEntities{world.query<Player>(), world.query<Enemy>()};"),
  );

  const invalid = compileSource(
    [
      "entity Player { mut x: int = 0 }",
      "struct Mixed { players: Player[], speed: float }",
      "system BadSystem { tick(ecs: Mixed) { } }",
    ].join("\n"),
    { emitCpp: false },
  );
  assert.ok(
    invalid.diagnostics.some((d) => d.message.includes("query-bundle structs")),
  );
});

test("compiler supports break and continue inside loops and rejects them outside", () => {
  const source = [
    "mut i: int = 0",
    "while i < 10 {",
    "  i = i + 1",
    "  if i == 3 {",
    "    continue",
    "  }",
    "  if i == 7 {",
    "    break",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("continue;"));
  assert.ok(result.cpp?.includes("break;"));

  const outsideLoop = compileSource("break\ncontinue", { emitCpp: false });
  assert.ok(outsideLoop.diagnostics.some((d) => d.message.includes("'break' can only be used inside a loop")));
  assert.ok(outsideLoop.diagnostics.some((d) => d.message.includes("'continue' can only be used inside a loop")));
});

test("compiler supports null-coalescing operator ?? for nullable types", () => {
  const source = [
    "let maybeScore: int? = null",
    "let score: int = maybeScore ?? 100",
    "let fallback: int? = 25",
    "let chained: int? = maybeScore ?? fallback",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("has_value() ? *__grimOpt"));
  assert.ok(result.cpp?.includes("has_value() ? __grimOpt"));

  const invalidLeft = compileSource("let x: int = 1 ?? 2", { emitCpp: false });
  assert.ok(invalidLeft.diagnostics.some((d) => d.message.includes("nullable left-hand side")));

  const invalidFallback = compileSource("let a: int? = null\nlet b: int = a ?? \"nope\"", { emitCpp: false });
  assert.ok(invalidFallback.diagnostics.some((d) => d.message.includes("incompatible")));
});

test("compiler emits synth audio, blend mode, shader-from-memory, and voxel bindings", () => {
  const source = [
    "initAudio()",
    "playSynth(880.0, 220.0, 0.1, 0.2, 1)",
    "let post = loadShaderFromMemory(\"\", \"void main() {}\")",
    "beginBlendMode(1)",
    "drawLine(0.0, 0.0, 100.0, 100.0, 2.0, ColorHex(\"#44F0FF\"))",
    "drawRing(50.0, 50.0, 10.0, 20.0, 0.0, 360.0, ColorHex(\"#FF5E8E\"))",
    "endBlendMode()",
    "voxelGenerate(1, 7)",
    "voxelSet(0, 10, 0, 8)",
    "let hit: boolean = voxelRaycast(0.0, 12.0, 0.0, 0.0, -1.0, 0.0, 6.0)",
    "voxelDraw(0.0, 12.0, 0.0, 48.0)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes('#include "grimoire_audio.hpp"'));
  assert.ok(result.cpp?.includes('#include "grimoire_voxel.hpp"'));
  assert.ok(result.cpp?.includes("grimoire::play_synth("));
  assert.ok(result.cpp?.includes("LoadShaderFromMemory(nullptr,"));
  assert.ok(result.cpp?.includes("BeginBlendMode((int)1);"));
  assert.ok(result.cpp?.includes("grimoire::voxel_generate((int)1, (int)7);"));
  assert.ok(result.cpp?.includes("grimoire::voxel_draw("));
});

test("compiler emits Font, loadBloomShader, and voxel persistence bindings", () => {
  const source = [
    "let uiFont: Font = loadFontEx(\"ui.ttf\", 28)",
    "let bloom = loadBloomShader()",
    "drawTextEx(uiFont, \"HI\", 10.0, 20.0, 28.0, 1.5, ColorHex(\"#FFFFFF\"))",
    "let okSave: boolean = voxelSave(\"world.grimvox\")",
    "let okLoad: boolean = voxelLoad(\"world.grimvox\")",
    "let q: int = voxelQuadCount()",
    "let gq: int = voxelGreedyQuadCount()",
    "unloadFont(uiFont)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes('#include "grimoire_shaders.hpp"'));
  assert.ok(result.cpp?.includes("LoadFontEx("));
  assert.ok(result.cpp?.includes("grimoire::load_bloom_shader()"));
  assert.ok(result.cpp?.includes("DrawTextEx("));
  assert.ok(result.cpp?.includes("grimoire::voxel_save("));
  assert.ok(result.cpp?.includes("grimoire::voxel_load("));
  assert.ok(result.cpp?.includes("grimoire::voxel_greedy_quad_count()"));
  assert.ok(result.cpp?.includes("UnloadFont("));
});

test("compiler supports defer RAII guards and match statements", () => {
  const source = [
    "enum Mode { MENU, PLAY }",
    "fn step(m: Mode): int {",
    "  mut out: int = 0",
    "  defer { out = out + 1 }",
    "  match m {",
    "    Mode.MENU => { return 1 }",
    "    Mode.PLAY => { return 2 }",
    "    _ => { return 0 }",
    "  }",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });

  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length,
    0,
  );
  assert.ok(result.cpp?.includes("__grimDeferGuard_"));
  assert.ok(result.cpp?.includes("auto __grimMatch_"));
  assert.ok(result.cpp?.includes("== Mode::MENU"));

  const mismatch = compileSource(
    "match 5 { \"bad\" => { } }",
    { emitCpp: false },
  );
  assert.ok(mismatch.diagnostics.some((d) => d.message.includes("incompatible")));
});

test("compiler emits checked arithmetic, RNG seed, diagnostic hints, and exhaustive match warning", () => {
  const checked = compileSource("let a: int = 1 + 2 * 3\nsetRngSeed(42)", {
    emitCpp: true,
    checkedMath: true,
  });
  assert.equal(checked.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(checked.cpp?.includes("grimoire::checked_add("));
  assert.ok(checked.cpp?.includes("grimoire::checked_mul("));
  assert.ok(checked.cpp?.includes("grimoire::set_rng_seed((int)42);"));

  const nonExhaustive = compileSource(
    "enum State { A, B, C }\nfn f(s: State) { match s { State.A => { } } }",
    { emitCpp: false },
  );
  const warning = nonExhaustive.diagnostics.find((d) => d.severity === "warning");
  assert.ok(warning !== undefined);
  assert.ok(warning.message.includes("State.B"));
  assert.ok(warning.hint !== undefined && warning.hint.length > 0);
});

test("Option A (.grim -> .blood) backend emits valid Blood structs, enums, and functions", () => {
  const source = [
    "enum Phase { MENU, PLAY }",
    "entity Player { mut hp: int = 100 }",
    "fn add(a: int, b: int): int { return a + b }",
  ].join("\n");

  const result = compileSource(source, { emitBlood: true });
  assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(result.blood?.includes("pub enum Phase"));
  assert.ok(result.blood?.includes("pub struct Player"));
  assert.ok(result.blood?.includes("pub fn add(a: i64, b: i64) -> i64"));
});

test("Option B (.grim -> GRIMVM01) bytecode emitter produces valid binary image", () => {
  const source = [
    "let a: int = 20",
    "let b: int = 22",
    "let sum: int = a + b",
  ].join("\n");

  const result = compileSource(source, { emitBytecode: true });
  assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(result.bytecode !== undefined);
  const magic = Buffer.from(result.bytecode.slice(0, 8)).toString("ascii");
  assert.equal(magic, "GRIMVM01");
  assert.ok(result.bytecode.byteLength >= 16 + 8);
});

test("compiler emits voxelBiomeAt, voxelSetDayLight, and voxelStepWater bindings", () => {
  const source = [
    "let biome: int = voxelBiomeAt(10, -4)",
    "voxelSetDayLight(0.65)",
    "let moved: int = voxelStepWater(0, 0, 10)",
  ].join("\n");

  const result = compileSource(source, { emitCpp: true });
  assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(result.cpp?.includes("grimoire::voxel_biome_at((int)10, (int)(-4))"));
  assert.ok(result.cpp?.includes("grimoire::voxel_set_day_light((float)0.65);"));
  assert.ok(result.cpp?.includes("grimoire::voxel_step_water((int)0, (int)0, (int)10)"));
});

test("Option A lowers imports, arrays, indexing, .length(), and SPAWN", () => {
  const source = [
    "import { Vector2 } from \"std:math\"",
    "entity Cube { mut id: int = 1 }",
    "fn inspect(host: int): int {",
    "  let nums: int[] = [10, 20, 30]",
    "  let first: int = nums[0]",
    "  let n: int = nums.length()",
    "  let e = SPAWN Cube()",
    "  return first + n",
    "}",
  ].join("\n");

  const result = compileSource(source, { emitBlood: true });
  assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(result.blood?.includes("// import from"));
  assert.ok(result.blood?.includes("[10, 20, 30]"));
  assert.ok(result.blood?.includes("nums[0]"));
  assert.ok(result.blood?.includes("nums.len()"));
  assert.ok(result.blood?.includes("spawn_entity(mut host, 0)"));
});

test("Option B emits MOD, HOST_VOXEL_SET, and HOST_VOXEL_GET opcodes", () => {
  const source = [
    "let block: int = 18 % 10",
    "voxelSetVm(block)",
    "let readBack: int = voxelGetVm()",
  ].join("\n");

  const result = compileSource(source, { emitBytecode: true });
  assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.ok(result.bytecode !== undefined);
  const bytes = result.bytecode;
  const opcodes: number[] = [];
  for (let i = 16; i < bytes.length; i += 8) {
    const op = bytes[i];
    if (op !== undefined) opcodes.push(op);
  }
  assert.ok(opcodes.includes(0x15)); // MOD
  assert.ok(opcodes.includes(0x17)); // HOST_VOXEL_SET
  assert.ok(opcodes.includes(0x18)); // HOST_VOXEL_GET
});
