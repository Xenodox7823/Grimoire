import * as assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { compileSource } from "../../src/compiler";

test("all checked-in v2 Grimoire examples compile cleanly", () => {
  const examplesRoot = resolve("examples");
  const files = collectGrimoireFiles(examplesRoot);

  assert.ok(files.length > 0, "Expected example programs to exist.");

  for (const filePath of files) {
    const source = readFileSync(filePath, "utf8");
    const result = compileSource(source, { emitCpp: true, sourcePath: filePath });
    const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

    assert.equal(
      errors.length,
      0,
      `${filePath}\n${errors.map((diagnostic) => diagnostic.message).join("\n")}`,
    );
    assert.ok(result.cpp?.includes("int main() {"), `${filePath} did not emit C++.`);
  }
});

function collectGrimoireFiles(root: string): string[] {
  const entries = readdirSync(root, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const entryPath = join(root, entry.name);

    if (entry.isDirectory()) {
      files.push(...collectGrimoireFiles(entryPath));
      continue;
    }

    if (entry.isFile() && entry.name.endsWith(".grim") && !isSupportModule(entryPath)) {
      files.push(entryPath);
    }
  }

  return files;
}

function isSupportModule(filePath: string): boolean {
  const gamesRoot = `${join("examples", "games")}${"\\"}`;
  const rootIndex = filePath.indexOf(gamesRoot);

  if (rootIndex < 0) {
    return false;
  }

  const relativePath = filePath.slice(rootIndex + gamesRoot.length);
  return relativePath.includes("\\");
}
