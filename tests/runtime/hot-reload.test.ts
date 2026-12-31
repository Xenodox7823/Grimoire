import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

test("hot reload runtime scaffolds expose a stable API and platform loader hooks", () => {
  const apiHeader = readFileSync(
    resolve("src/runtime/hot_reload/grimoire_game_api.hpp"),
    "utf8",
  );
  const hostMain = readFileSync(
    resolve("src/runtime/hot_reload/main.cpp"),
    "utf8",
  );
  const gameplayDll = readFileSync(
    resolve("src/runtime/hot_reload/gameplay_dll.cpp"),
    "utf8",
  );

  assert.match(apiHeader, /kGameApiVersion/u);
  assert.match(apiHeader, /struct GameMemory/u);
  assert.match(apiHeader, /GrimoireGetGameApi/u);

  assert.match(hostMain, /LoadLibraryA/u);
  assert.match(hostMain, /dlopen/u);
  assert.match(hostMain, /last_write_time/u);
  assert.match(hostMain, /copy_file/u);
  assert.match(hostMain, /shadow_/u);

  assert.match(gameplayDll, /persistentStorage/u);
  assert.match(gameplayDll, /GameInit/u);
  assert.match(gameplayDll, /GameUpdate/u);
  assert.match(gameplayDll, /GameUnload/u);
});
