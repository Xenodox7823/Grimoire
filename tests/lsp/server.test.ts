import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDefinition,
  createHover,
  diagnosticToLspDiagnostic,
  getCompletionItems,
} from "../../src/lsp/server";

test("lsp completion items expose Grimoire keywords and std modules", () => {
  const items = getCompletionItems();
  const labels = new Set(items.map((item) => item.label));

  assert.ok(labels.has("SPAWN"));
  assert.ok(labels.has("DESTROY"));
  assert.ok(labels.has("SYSTEM"));
  assert.ok(labels.has("ENTITY"));
  assert.ok(labels.has("STRUCT"));
  assert.ok(labels.has("BREAK"));
  assert.ok(labels.has("CONTINUE"));
  assert.ok(labels.has("Key"));
  assert.ok(labels.has("Key.SPACE"));
  assert.ok(labels.has("std:math"));
  assert.ok(labels.has("std:physics"));
  assert.ok(labels.has("std:data"));
});

test("lsp diagnostic mapping converts one-based compiler positions to zero-based ranges", () => {
  const diagnostic = diagnosticToLspDiagnostic(
    {
      source: "parser",
      severity: "error",
      line: 2,
      column: 3,
      message: "Expected identifier.",
    },
    "entity Hero {\n  mut hp: int = 10\n}\n",
  );

  assert.equal(diagnostic.range.start.line, 1);
  assert.equal(diagnostic.range.start.character, 2);
  assert.equal(diagnostic.severity, 1);
  assert.equal(diagnostic.source, "grimoire:parser");
});

test("lsp hover returns keyword documentation", () => {
  const hover = createHover("spawn Hero()\n", { line: 0, character: 2 });

  assert.ok(hover !== null);
  assert.match(hover?.contents.value ?? "", /Creates an entity handle/);

  const keyHover = createHover("if keyDown(Key.SPACE)\n", { line: 0, character: 12 });
  assert.ok(keyHover !== null);
  assert.match(keyHover?.contents.value ?? "", /typed Raylib keyboard key enum/);
});

test("lsp go-to-definition resolves declarations in the current document", () => {
  const source = [
    "entity Player {",
    "  mut hp: int = 100",
    "}",
    "system HeroSystem {",
    "  tick(p: Player) {",
    "  }",
    "}",
  ].join("\n");

  const location = createDefinition("file:///game.grim", source, { line: 4, character: 12 });
  assert.ok(location !== null);
  assert.equal(location?.uri, "file:///game.grim");
  assert.equal(location?.range.start.line, 0);
  assert.equal(location?.range.start.character, 7);
});
