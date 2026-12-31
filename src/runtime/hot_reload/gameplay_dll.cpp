#define GRIMOIRE_GAMEPLAY_DLL

#include "grimoire_game_api.hpp"

#include "raylib.h"

#include <cstddef>
#include <new>
#include <string>

namespace grim_user {

struct GameplayState {
  bool bootstrapped{false};
  std::uint32_t reloadCount{0};
  float accumulatedTime{0.0f};
  Color accent{GREEN};
};

GameplayState* ResolveGameplayState(grimoire::GameMemory* memory) {
  if (memory == nullptr || memory->persistentStorage == nullptr) {
    return nullptr;
  }

  if (memory->persistentStorageSize < sizeof(GameplayState)) {
    return nullptr;
  }

  auto* gameplayState = reinterpret_cast<GameplayState*>(memory->persistentStorage);

  if (memory->firstLoad) {
    new (gameplayState) GameplayState{};
  }

  return gameplayState;
}

}  // namespace grim_user

extern "C" bool GameInit(grimoire::GameMemory* memory) {
  grim_user::GameplayState* gameplayState = grim_user::ResolveGameplayState(memory);

  if (gameplayState == nullptr) {
    return false;
  }

  if (memory->justReloaded) {
    gameplayState->reloadCount += 1;
    gameplayState->accent = ORANGE;
  }

  if (!gameplayState->bootstrapped) {
    gameplayState->bootstrapped = true;

    // This is where the Grimoire transpiler should emit its one-time setup:
    // auto* world = reinterpret_cast<grimoire::World*>(memory->ecsRegistry);
    // Spawn initial entities, register systems, and bind persistent resources.
  }

  return true;
}

extern "C" void GameUpdate(grimoire::GameMemory* memory, float dt) {
  grim_user::GameplayState* gameplayState = grim_user::ResolveGameplayState(memory);

  if (gameplayState == nullptr) {
    return;
  }

  gameplayState->accumulatedTime += dt;

  const std::string header = "Grimoire gameplay DLL is live";
  const std::string reloads =
    "Hot reload count: " + std::to_string(gameplayState->reloadCount);
  const std::string frames =
    "Frame: " + std::to_string(memory->frameIndex);

  DrawText(header.c_str(), 40, 80, 28, gameplayState->accent);
  DrawText(reloads.c_str(), 40, 120, 20, RAYWHITE);
  DrawText(frames.c_str(), 40, 148, 20, RAYWHITE);

  if (memory->justReloaded) {
    DrawText("DLL swapped without resetting host state", 40, 184, 20, YELLOW);
    gameplayState->accent = SKYBLUE;
  }

  // The transpiler's per-frame system execution should land here:
  // auto* world = reinterpret_cast<grimoire::World*>(memory->ecsRegistry);
  // Run ECS system ticks, draw commands, and gameplay actions against the host-owned world.
}

extern "C" void GameUnload(grimoire::GameMemory* memory) {
  (void)memory;

  // Only release DLL-owned transient resources here.
  // Do not free the ECS registry or the persistent storage block because both
  // are owned by the host executable and must survive a hot reload.
}

extern "C" GRIMOIRE_GAME_EXPORT bool GrimoireGetGameApi(grimoire::GameApi* outApi) {
  if (outApi == nullptr) {
    return false;
  }

  outApi->apiVersion = grimoire::kGameApiVersion;
  outApi->GameInit = &GameInit;
  outApi->GameUpdate = &GameUpdate;
  outApi->GameUnload = &GameUnload;
  return true;
}
