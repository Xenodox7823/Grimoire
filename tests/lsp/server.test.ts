import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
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
  assert.ok(labels.has("std:math"));
  assert.ok(labels.has("std:physics"));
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
});
