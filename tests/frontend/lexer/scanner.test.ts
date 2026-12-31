import * as assert from "node:assert/strict";
import { test } from "node:test";
import { Scanner } from "../../../src/compiler/frontend/lexer/scanner";
import {
  KeywordTokenKind,
  LiteralTokenKind,
  OperatorTokenKind,
  PunctuationTokenKind,
  SeparatorTokenKind,
  SpecialTokenKind,
} from "../../../src/compiler/frontend/lexer/token";

test("scanner tokenizes Grimoire keywords, separators, and literals", () => {
  const source = [
    "ENTITY Player {",
    "  let health = 100;",
    "  if true && false {",
    "    ROLL(1, 20)",
    "  }",
    "}",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      KeywordTokenKind.ENTITY,
      SpecialTokenKind.IDENTIFIER,
      PunctuationTokenKind.LEFT_BRACE,
      SeparatorTokenKind.NEWLINE,
      KeywordTokenKind.LET,
      SpecialTokenKind.IDENTIFIER,
      OperatorTokenKind.ASSIGN,
      LiteralTokenKind.NUMBER,
      PunctuationTokenKind.SEMICOLON,
      SeparatorTokenKind.NEWLINE,
      KeywordTokenKind.IF,
      LiteralTokenKind.BOOLEAN,
      OperatorTokenKind.AND_AND,
      LiteralTokenKind.BOOLEAN,
      PunctuationTokenKind.LEFT_BRACE,
      SeparatorTokenKind.NEWLINE,
      KeywordTokenKind.ROLL,
      PunctuationTokenKind.LEFT_PAREN,
      LiteralTokenKind.NUMBER,
      PunctuationTokenKind.COMMA,
      LiteralTokenKind.NUMBER,
      PunctuationTokenKind.RIGHT_PAREN,
      SeparatorTokenKind.NEWLINE,
      PunctuationTokenKind.RIGHT_BRACE,
      SeparatorTokenKind.NEWLINE,
      PunctuationTokenKind.RIGHT_BRACE,
      SpecialTokenKind.EOF,
    ],
  );

  assert.equal(result.tokens[0]?.line, 1);
  assert.equal(result.tokens[0]?.column, 1);
  assert.equal(result.tokens[11]?.literal, true);
  assert.equal(result.tokens[13]?.literal, false);
  assert.equal(result.diagnostics.length, 0);
});

test("scanner reports unterminated strings without crashing", () => {
  const scanner = new Scanner("let name = \"mage");
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0]?.message ?? "", /Unterminated string literal/);
  assert.equal(result.tokens.at(-1)?.kind, SpecialTokenKind.EOF);
});

test("scanner handles block comments and escaped strings", () => {
  const source = [
    "/* arena setup */",
    "let label = \"Boss\\nRoom\";",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.equal(result.tokens[0]?.kind, SeparatorTokenKind.NEWLINE);
  assert.equal(result.tokens[4]?.kind, LiteralTokenKind.STRING);
  assert.equal(result.tokens[4]?.literal, "Boss\nRoom");
  assert.equal(result.tokens[5]?.kind, PunctuationTokenKind.SEMICOLON);
});

test("scanner ignores non-breaking spaces from pasted source", () => {
  const scanner = new Scanner("let\u00a0score\u00a0=\u00a01");
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      KeywordTokenKind.LET,
      SpecialTokenKind.IDENTIFIER,
      OperatorTokenKind.ASSIGN,
      LiteralTokenKind.NUMBER,
      SpecialTokenKind.EOF,
    ],
  );
});

test("scanner recognizes graphics keywords", () => {
  const source = [
    "WINDOW(800, 600, \"Arena\")",
    "SPRITE hero = \"hero.png\"",
    "DRAW(hero, 10, 20, WHITE)",
    "DRAW_RECT(100, 100, 50, 50, \"RED\")",
    "DRAW_CIRCLE(200, 200, 25, BLUE)",
    "CLEAR(\"BLACK\")",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.WINDOW));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.SPRITE));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.DRAW));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.DRAW_RECT));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.DRAW_CIRCLE));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.CLEAR));
});

test("scanner recognizes V3 ECS, module, and nullable syntax", () => {
  const source = [
    "IMPORT { CombatSystem } FROM \"./combat.grim\"",
    "ENUM GameState { MENU, PLAYING }",
    "EXPORT COMPONENT Health { mut value: int = 100 }",
    "EXPORT ENTITY Player {",
    "  use Health",
    "}",
    "RESOURCE Cache { mut items: int[] = [] }",
    "LET music: Sound? = null",
    "LET value: float = 3 as float",
    "LET items = [1, 2, 3]",
    "LET player = SPAWN Player()",
    "items.push(4)",
    "value += 1.5",
    "if value >= 4.5 && items.length() != 0 {",
    "  value = value % 2 as float",
    "}",
    "WHILE true {",
    "  FOR item IN items {",
    "    item[0]",
    "  }",
    "}",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.IMPORT));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.EXPORT));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.FROM));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.ENUM));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.USE));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.RESOURCE));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.NULL));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.SPAWN));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.AS));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.WHILE));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.FOR));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.IN));
  assert.ok(result.tokens.some((token) => token.kind === PunctuationTokenKind.LEFT_BRACKET));
  assert.ok(result.tokens.some((token) => token.kind === PunctuationTokenKind.RIGHT_BRACKET));
  assert.ok(result.tokens.some((token) => token.kind === PunctuationTokenKind.QUESTION));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.PLUS_EQUAL));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.GREATER_EQUAL));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.BANG_EQUAL));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.MODULO));
});

test("scanner recognizes prefab, const/ref bindings, and query filter generics", () => {
  const source = [
    "PREFAB Elite: Enemy { health: 99 }",
    "CONST cap: int = 4",
    "REF current = enemies[0]",
    "SYSTEM Combat {",
    "  tick(enemies: Query<Enemy, Without<Shield>>) {",
    "  }",
    "}",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.PREFAB));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.CONST));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.REF));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.LESS));
  assert.ok(result.tokens.some((token) => token.kind === OperatorTokenKind.GREATER));
});

test("scanner recognizes async and await keywords for coroutine actions", () => {
  const source = [
    "ASYNC fn boot() {",
    "  await wait(0.5)",
    "}",
  ].join("\n");

  const scanner = new Scanner(source);
  const result = scanner.scanTokens();

  assert.equal(result.diagnostics.length, 0);
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.ASYNC));
  assert.ok(result.tokens.some((token) => token.kind === KeywordTokenKind.AWAIT));
});
