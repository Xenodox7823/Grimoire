#pragma once

#include <cstddef>
#include <cstdint>

#if defined(_WIN32)
#  if defined(GRIMOIRE_GAMEPLAY_DLL)
#    define GRIMOIRE_GAME_EXPORT __declspec(dllexport)
#  else
#    define GRIMOIRE_GAME_EXPORT __declspec(dllimport)
#  endif
#else
#  define GRIMOIRE_GAME_EXPORT __attribute__((visibility("default")))
#endif

namespace grimoire {

inline constexpr std::uint32_t kGameApiVersion = 1;

struct GameMemory {
  void* ecsRegistry{nullptr};
  void* assetFileSystem{nullptr};
  void* persistentStorage{nullptr};
  std::size_t persistentStorageSize{0};
  void* transientStorage{nullptr};
  std::size_t transientStorageSize{0};
  std::uint64_t reloadGeneration{0};
  std::uint64_t frameIndex{0};
  float deltaTimeSeconds{0.0f};
  float totalTimeSeconds{0.0f};
  int windowWidth{0};
  int windowHeight{0};
  bool firstLoad{true};
  bool justReloaded{false};
};

using GameInitFn = bool (*)(GameMemory* memory);
using GameUpdateFn = void (*)(GameMemory* memory, float dt);
using GameUnloadFn = void (*)(GameMemory* memory);

struct GameApi {
  std::uint32_t apiVersion{kGameApiVersion};
  GameInitFn GameInit{nullptr};
  GameUpdateFn GameUpdate{nullptr};
  GameUnloadFn GameUnload{nullptr};
};

}  // namespace grimoire

extern "C" {

GRIMOIRE_GAME_EXPORT bool GrimoireGetGameApi(grimoire::GameApi* outApi);

}  // extern "C"
