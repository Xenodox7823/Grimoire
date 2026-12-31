import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
  ArrayLiteralExpr,
  AwaitExpr,
  CallExpr,
  CastExpr,
  IndexExpr,
  MemberCallExpr,
  SpawnExpr,
  StructInitExpr,
} from "../../../src/compiler/frontend/ast/expr";
import {
  ActionDeclStmt,
  ClearStmt,
  ComponentDeclStmt,
  DestroyStmt,
  DrawCircleStmt,
  DrawRectStmt,
  DrawStmt,
  EntityDeclStmt,
  EnumDeclStmt,
  ExpressionStmt,
  IfStmt,
  ForStmt,
  ImportStmt,
  PrefabDeclStmt,
  Program,
  ResourceDeclStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  UseComponentStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
} from "../../../src/compiler/frontend/ast/stmt";
import { Scanner } from "../../../src/compiler/frontend/lexer/scanner";
import { Parser } from "../../../src/compiler/frontend/parser/parser";

test("parser builds declarations and control flow for entity scripts", () => {
  const source = [
    "entity Goblin",
    "{",
    "  mut health: int = 30;",
    "  fn tick_damage(amount: int): int",
    "  {",
    "    if health > 0 {",
      "      return health - amount;",
    "    }",
    "    return 0;",
    "  }",
    "}",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program instanceof Program);
  assert.equal(result.program.statements.length, 1);

  const entity = result.program.statements[0];
  assert.ok(entity instanceof EntityDeclStmt);
  assert.ok(entity.members[0] instanceof VarDeclStmt);

  const action = entity.members[1];
  assert.ok(action instanceof ActionDeclStmt);
  assert.ok(action.body.statements[0] instanceof IfStmt);
});

test("parser accepts semicolon-terminated top-level statements", () => {
  const source = [
    "entity Slime {",
    "  mut health: int = 5;",
    "}",
    "spawn Slime;",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.equal(result.program.statements.length, 2);
});

test("parser builds graphics declarations and draw statements", () => {
  const source = [
    "window(800, 600, \"Arena\")",
    "sprite hero = \"hero.png\"",
    "draw(hero, 10, 20, WHITE)",
    "DRAW_RECT(100, 100, 50, 50, \"RED\")",
    "DRAW_CIRCLE(200, 200, 25, BLUE)",
    "CLEAR(\"BLACK\")",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof WindowDecl);
  assert.ok(result.program.statements[1] instanceof SpriteDecl);
  assert.ok(result.program.statements[2] instanceof DrawStmt);
  assert.ok(result.program.statements[3] instanceof DrawRectStmt);
  assert.ok(result.program.statements[4] instanceof DrawCircleStmt);
  assert.ok(result.program.statements[5] instanceof ClearStmt);

  const draw = result.program.statements[2];
  assert.ok(draw instanceof DrawStmt);
  assert.equal(draw.color?.lexeme, "WHITE");

  const drawRect = result.program.statements[3];
  assert.ok(drawRect instanceof DrawRectStmt);
  assert.equal(drawRect.color?.literal, "RED");

  const drawCircle = result.program.statements[4];
  assert.ok(drawCircle instanceof DrawCircleStmt);
  assert.equal(drawCircle.color?.lexeme, "BLUE");

  const clear = result.program.statements[5];
  assert.ok(clear instanceof ClearStmt);
  assert.equal(clear.color.literal, "BLACK");
});

test("parser builds V2 structs, arrays, indexing, resources, casts, and loops", () => {
  const source = [
    "resource Cache {",
    "  mut items: int[] = []",
    "  fn reset() {",
    "    items.clear()",
    "  }",
    "}",
    "struct TilePoint {",
    "  x: int,",
    "  y: int",
    "}",
    "let scale: float = 3 as float",
    "let points = [",
    "  TilePoint { x: 10, y: 20 },",
    "  TilePoint { x: 30, y: 40 }",
    "]",
    "points.push(TilePoint { x: 50, y: 60 })",
    "Cache.items.push(1)",
    "while true {",
      "  for point in points {",
    "    point.x",
    "    points[0]",
    "  }",
    "}",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof ResourceDeclStmt);
  assert.ok(result.program.statements[1] instanceof StructDeclStmt);
  assert.ok(result.program.statements[2] instanceof VarDeclStmt);
  assert.ok(result.program.statements[3] instanceof VarDeclStmt);
  assert.ok(result.program.statements[4] instanceof ExpressionStmt);
  assert.ok(result.program.statements[5] instanceof ExpressionStmt);
  assert.ok(result.program.statements[6] instanceof WhileStmt);

  const scale = result.program.statements[2];
  assert.ok(scale instanceof VarDeclStmt);
  assert.ok(scale.initializer instanceof CastExpr);

  const points = result.program.statements[3];
  assert.ok(points instanceof VarDeclStmt);
  assert.ok(points.initializer instanceof ArrayLiteralExpr);
  assert.ok(points.initializer.elements[0] instanceof StructInitExpr);

  const push = result.program.statements[4];
  assert.ok(push instanceof ExpressionStmt);
  assert.ok(push.expression instanceof MemberCallExpr);

  const resourcePush = result.program.statements[5];
  assert.ok(resourcePush instanceof ExpressionStmt);
  assert.ok(resourcePush.expression instanceof MemberCallExpr);

  const loop = result.program.statements[6];
  assert.ok(loop instanceof WhileStmt);
  assert.ok(loop.body.statements[0] instanceof ForStmt);

  const forLoop = loop.body.statements[0];
  assert.ok(forLoop instanceof ForStmt);
  assert.ok(forLoop.body.statements[1] instanceof ExpressionStmt);

  const indexExpr = forLoop.body.statements[1];
  assert.ok(indexExpr instanceof ExpressionStmt);
  assert.ok(indexExpr.expression instanceof IndexExpr);
});

test("parser builds V3 imports, enums, component use, nullables, and spawn expressions", () => {
  const source = [
    "import { CombatSystem, } from \"./combat.grim\"",
    "enum GameState { MENU, PLAYING, GAMEOVER }",
    "export component Health {",
    "  mut value: int = 100",
    "}",
    "export entity Player {",
    "  use Health",
    "}",
    "let state: GameState = GameState.MENU",
    "let music: Sound? = null",
    "let player: Player = SPAWN Player()",
    "DESTROY player",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof ImportStmt);
  assert.ok(result.program.statements[1] instanceof EnumDeclStmt);
  assert.ok(result.program.statements[2] instanceof ComponentDeclStmt);
  assert.ok(result.program.statements[3] instanceof EntityDeclStmt);
  assert.ok(result.program.statements[4] instanceof VarDeclStmt);
  assert.ok(result.program.statements[5] instanceof VarDeclStmt);
  assert.ok(result.program.statements[6] instanceof VarDeclStmt);
  assert.ok(result.program.statements[7] instanceof DestroyStmt);

  const entity = result.program.statements[3];
  assert.ok(entity instanceof EntityDeclStmt);
  assert.ok(entity.members[0] instanceof UseComponentStmt);

  const nullable = result.program.statements[5];
  assert.ok(nullable instanceof VarDeclStmt);
  assert.equal(nullable.declaredType?.nullable, true);

  const player = result.program.statements[6];
  assert.ok(player instanceof VarDeclStmt);
  assert.ok(player.initializer instanceof SpawnExpr);
});

test("parser tolerates multiline trailing commas in imports, parameters, and arrays", () => {
  const source = [
    "import {",
    "  Health,",
    "  Player,",
    "} from \"./combat.grim\"",
    "export fn boot(",
    "  players: Player[],",
    "  seed: int,",
    ") {",
    "  let ids = [",
    "    1,",
    "    2,",
    "    3,",
    "  ]",
    "  players.length()",
    "}",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof ImportStmt);
  assert.ok(result.program.statements[1] instanceof ActionDeclStmt);

  const action = result.program.statements[1];
  assert.ok(action instanceof ActionDeclStmt);
  assert.equal(action.isExported, true);
  assert.equal(action.parameters.length, 2);

  const declaration = action.body.statements[0];
  assert.ok(declaration instanceof VarDeclStmt);
  assert.ok(declaration.initializer instanceof ArrayLiteralExpr);
  assert.equal(declaration.initializer.elements.length, 3);
});

test("parser builds prefabs, query filters, and const/ref bindings", () => {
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
    "system Combat {",
    "  tick(enemies: Query<Enemy, Without<Shield>>) {",
    "    let handles = [SPAWN Enemy()]",
    "    ref first = handles[0]",
    "    const alive: boolean = true",
    "  }",
    "}",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof ComponentDeclStmt);
  assert.ok(result.program.statements[1] instanceof EntityDeclStmt);
  assert.ok(result.program.statements[2] instanceof PrefabDeclStmt);
  assert.ok(result.program.statements[3] instanceof SystemDeclStmt);

  const prefab = result.program.statements[2];
  assert.ok(prefab instanceof PrefabDeclStmt);
  assert.equal(prefab.entityType.name.lexeme, "Enemy");
  assert.equal(prefab.properties.length, 1);

  const system = result.program.statements[3];
  assert.ok(system instanceof SystemDeclStmt);
  assert.ok(system.members[0] instanceof TickDeclStmt);

  const tick = system.members[0];
  assert.ok(tick instanceof TickDeclStmt);
  assert.equal(tick.parameters.length, 1);
  assert.equal(tick.parameters[0]?.type.name.lexeme, "Query");
  assert.equal(tick.parameters[0]?.type.typeArguments.length, 2);
  assert.equal(tick.parameters[0]?.type.typeArguments[0]?.name.lexeme, "Enemy");
  assert.equal(tick.parameters[0]?.type.typeArguments[1]?.name.lexeme, "Without");

  const refBinding = tick.body.statements[1];
  assert.ok(refBinding instanceof VarDeclStmt);
  assert.equal(refBinding.bindingKind, "ref");
  assert.ok(refBinding.initializer instanceof IndexExpr);

  const constBinding = tick.body.statements[2];
  assert.ok(constBinding instanceof VarDeclStmt);
  assert.equal(constBinding.bindingKind, "const");
});

test("parser builds generic declarations, generic calls, spawn specializations, and async await", () => {
  const source = [
    "struct Grid<T> {",
    "  cells: T[]",
    "}",
    "entity Crate<T> {",
    "  mut items: T[] = []",
    "}",
    "async fn boot() {",
    "  let grid = Grid<int>()",
    "  let crate: Crate<int> = SPAWN Crate<int>()",
    "  await wait(0.5)",
    "}",
  ].join("\n");

  const tokens = new Scanner(source).scanTokens().tokens;
  const result = new Parser(tokens).parse();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.program.statements[0] instanceof StructDeclStmt);
  assert.ok(result.program.statements[1] instanceof EntityDeclStmt);
  assert.ok(result.program.statements[2] instanceof ActionDeclStmt);

  const grid = result.program.statements[0];
  assert.ok(grid instanceof StructDeclStmt);
  assert.equal(grid.typeParameters.length, 1);
  assert.equal(grid.typeParameters[0]?.name.lexeme, "T");

  const crate = result.program.statements[1];
  assert.ok(crate instanceof EntityDeclStmt);
  assert.equal(crate.typeParameters.length, 1);
  assert.equal(crate.typeParameters[0]?.name.lexeme, "T");

  const boot = result.program.statements[2];
  assert.ok(boot instanceof ActionDeclStmt);
  assert.equal(boot.isAsync, true);

  const gridDecl = boot.body.statements[0];
  assert.ok(gridDecl instanceof VarDeclStmt);
  assert.ok(gridDecl.initializer instanceof CallExpr);
  assert.equal(gridDecl.initializer.typeArguments.length, 1);
  assert.equal(gridDecl.initializer.typeArguments[0]?.name.lexeme, "int");

  const crateDecl = boot.body.statements[1];
  assert.ok(crateDecl instanceof VarDeclStmt);
  assert.ok(crateDecl.initializer instanceof SpawnExpr);
  assert.equal(crateDecl.initializer.entityType.name.lexeme, "Crate");
  assert.equal(crateDecl.initializer.entityType.typeArguments.length, 1);

  const awaitStatement = boot.body.statements[2];
  assert.ok(awaitStatement instanceof ExpressionStmt);
  assert.ok(awaitStatement.expression instanceof AwaitExpr);
});
