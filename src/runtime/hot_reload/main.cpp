#include "grimoire_game_api.hpp"
#include "grimoire_vfs.hpp"

#include "raylib.h"

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <iostream>
#include <string>
#include <system_error>
#include <thread>
#include <utility>
#include <vector>

#if defined(_WIN32)
#  include <windows.h>
#else
#  include <dlfcn.h>
#endif

namespace {

using Clock = std::chrono::steady_clock;

struct HostEcsRegistry {
  // Replace this with the extracted grimoire::World once the runtime
  // preamble is moved out of generated C++ and into shared engine headers.
  std::uint64_t liveEntityCount{0};
};

using LibraryHandle =
#if defined(_WIN32)
  HMODULE;
#else
  void*;
#endif

std::filesystem::path GameplayBinaryPath() {
#if defined(_WIN32)
  return std::filesystem::path("build") / "grimoire_gameplay.dll";
#elif defined(__APPLE__)
  return std::filesystem::path("build") / "libgrimoire_gameplay.dylib";
#else
  return std::filesystem::path("build") / "libgrimoire_gameplay.so";
#endif
}

std::string PlatformErrorMessage() {
#if defined(_WIN32)
  const DWORD errorCode = GetLastError();

  if (errorCode == 0) {
    return "Unknown Windows loader error.";
  }

  LPSTR buffer = nullptr;
  const DWORD length = FormatMessageA(
    FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
    nullptr,
    errorCode,
    MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT),
    reinterpret_cast<LPSTR>(&buffer),
    0,
    nullptr);

  if (length == 0 || buffer == nullptr) {
    return "Windows loader error " + std::to_string(errorCode);
  }

  std::string message(buffer, length);
  LocalFree(buffer);
  return message;
#else
  const char* error = dlerror();
  return error == nullptr ? "Unknown dlopen/dlsym error." : std::string(error);
#endif
}

LibraryHandle OpenLibrary(const std::filesystem::path& libraryPath, std::string* errorMessage) {
#if defined(_WIN32)
  const LibraryHandle handle = LoadLibraryA(libraryPath.string().c_str());
#else
  dlerror();
  const LibraryHandle handle = dlopen(libraryPath.string().c_str(), RTLD_NOW);
#endif

  if (handle == nullptr && errorMessage != nullptr) {
    *errorMessage = "Unable to load gameplay library '" + libraryPath.string() + "': "
      + PlatformErrorMessage();
  }

  return handle;
}

void* LoadSymbol(LibraryHandle handle, const char* symbolName, std::string* errorMessage) {
#if defined(_WIN32)
  FARPROC symbol = GetProcAddress(handle, symbolName);
  if (symbol == nullptr) {
    if (errorMessage != nullptr) {
      *errorMessage = "Unable to resolve symbol '" + std::string(symbolName) + "': "
        + PlatformErrorMessage();
    }

    return nullptr;
  }

  return reinterpret_cast<void*>(symbol);
#else
  dlerror();
  void* symbol = dlsym(handle, symbolName);
  if (symbol == nullptr) {
    if (errorMessage != nullptr) {
      *errorMessage = "Unable to resolve symbol '" + std::string(symbolName) + "': "
        + PlatformErrorMessage();
    }

    return nullptr;
  }

  return symbol;
#endif
}

void CloseLibrary(LibraryHandle handle) {
  if (handle == nullptr) {
    return;
  }

#if defined(_WIN32)
  FreeLibrary(handle);
#else
  dlclose(handle);
#endif
}

bool WaitForStableBinary(
  const std::filesystem::path& libraryPath,
  std::filesystem::file_time_type* writeTime,
  std::string* errorMessage,
  int maxAttempts = 60) {
  using namespace std::chrono_literals;

  std::filesystem::file_time_type previousWriteTime{};
  std::uintmax_t previousSize = 0;
  bool havePreviousSample = false;
  int stableSamples = 0;

  for (int attempt = 0; attempt < maxAttempts; ++attempt) {
    std::error_code error;
    const bool exists = std::filesystem::exists(libraryPath, error);

    if (error || !exists) {
      stableSamples = 0;
      std::this_thread::sleep_for(50ms);
      continue;
    }

    const std::filesystem::file_time_type currentWriteTime =
      std::filesystem::last_write_time(libraryPath, error);

    if (error) {
      stableSamples = 0;
      std::this_thread::sleep_for(50ms);
      continue;
    }

    const std::uintmax_t currentSize = std::filesystem::file_size(libraryPath, error);

    if (error) {
      stableSamples = 0;
      std::this_thread::sleep_for(50ms);
      continue;
    }

    if (
      havePreviousSample &&
      currentWriteTime == previousWriteTime &&
      currentSize == previousSize
    ) {
      stableSamples += 1;

      if (stableSamples >= 2) {
        if (writeTime != nullptr) {
          *writeTime = currentWriteTime;
        }

        return true;
      }
    } else {
      previousWriteTime = currentWriteTime;
      previousSize = currentSize;
      havePreviousSample = true;
      stableSamples = 1;
    }

    std::this_thread::sleep_for(50ms);
  }

  if (errorMessage != nullptr) {
    *errorMessage = "Timed out waiting for the gameplay library write to finish: "
      + libraryPath.string();
  }

  return false;
}

bool CopyBinaryWithRetry(
  const std::filesystem::path& sourcePath,
  const std::filesystem::path& destinationPath,
  std::string* errorMessage,
  int maxAttempts = 60) {
  using namespace std::chrono_literals;

  std::error_code error;
  std::filesystem::create_directories(destinationPath.parent_path(), error);

  for (int attempt = 0; attempt < maxAttempts; ++attempt) {
    error.clear();
    std::filesystem::copy_file(
      sourcePath,
      destinationPath,
      std::filesystem::copy_options::overwrite_existing,
      error);

    if (!error) {
      return true;
    }

    std::this_thread::sleep_for(50ms);
  }

  if (errorMessage != nullptr) {
    *errorMessage = "Unable to copy gameplay library to staging path '"
      + destinationPath.string()
      + "': "
      + error.message();
  }

  return false;
}

class HotReloadedGameplay {
 public:
  HotReloadedGameplay(
    std::filesystem::path sourceLibraryPath,
    std::filesystem::path shadowDirectory)
    : sourceLibraryPath_(std::move(sourceLibraryPath)),
      shadowDirectory_(std::move(shadowDirectory)) {}

  ~HotReloadedGameplay() {
    if (loadedLibrary_ != nullptr) {
      CloseLibrary(loadedLibrary_);
    }

    if (!loadedShadowPath_.empty()) {
      std::error_code error;
      std::filesystem::remove(loadedShadowPath_, error);
    }
  }

  bool LoadInitial(grimoire::GameMemory& memory, std::string* errorMessage) {
    return TrySwapLibrary(memory, errorMessage);
  }

  bool ReloadIfChanged(grimoire::GameMemory& memory, std::string* errorMessage) {
    using namespace std::chrono_literals;

    const Clock::time_point now = Clock::now();
    if (now < nextPollTime_) {
      return true;
    }

    nextPollTime_ = now + 250ms;

    std::error_code error;
    if (!std::filesystem::exists(sourceLibraryPath_, error) || error) {
      return true;
    }

    const auto currentWriteTime = std::filesystem::last_write_time(sourceLibraryPath_, error);
    if (error) {
      if (errorMessage != nullptr) {
        *errorMessage = "Unable to read gameplay library timestamp: " + error.message();
      }

      return false;
    }

    if (loadedLibrary_ != nullptr && currentWriteTime == sourceWriteTime_) {
      return true;
    }

    return TrySwapLibrary(memory, errorMessage);
  }

  void Update(grimoire::GameMemory& memory, float dt) {
    if (api_.GameUpdate != nullptr) {
      api_.GameUpdate(&memory, dt);
    }

    if (pendingReloadFlagReset_) {
      memory.justReloaded = false;
      pendingReloadFlagReset_ = false;
    }
  }

  void Unload(grimoire::GameMemory& memory) {
    if (api_.GameUnload != nullptr) {
      api_.GameUnload(&memory);
    }

    api_ = {};

    if (loadedLibrary_ != nullptr) {
      CloseLibrary(loadedLibrary_);
      loadedLibrary_ = nullptr;
    }

    if (!loadedShadowPath_.empty()) {
      std::error_code error;
      std::filesystem::remove(loadedShadowPath_, error);
      loadedShadowPath_.clear();
    }
  }

 private:
  using GetGameApiFn = bool (*)(grimoire::GameApi*);

  bool TrySwapLibrary(grimoire::GameMemory& memory, std::string* errorMessage) {
    std::filesystem::file_time_type stableWriteTime{};
    if (!WaitForStableBinary(sourceLibraryPath_, &stableWriteTime, errorMessage)) {
      return false;
    }

    const std::filesystem::path candidateShadowPath = shadowDirectory_ /
      (sourceLibraryPath_.stem().string()
        + "_shadow_"
        + std::to_string(loadGeneration_ + 1)
        + sourceLibraryPath_.extension().string());

    if (!CopyBinaryWithRetry(sourceLibraryPath_, candidateShadowPath, errorMessage)) {
      return false;
    }

    std::string loadError;
    LibraryHandle candidateLibrary = OpenLibrary(candidateShadowPath, &loadError);
    if (candidateLibrary == nullptr) {
      if (errorMessage != nullptr) {
        *errorMessage = loadError;
      }

      std::error_code error;
      std::filesystem::remove(candidateShadowPath, error);
      return false;
    }

    loadError.clear();
    const auto getGameApi = reinterpret_cast<GetGameApiFn>(
      LoadSymbol(candidateLibrary, "GrimoireGetGameApi", &loadError));

    if (getGameApi == nullptr) {
      if (errorMessage != nullptr) {
        *errorMessage = loadError;
      }

      CloseLibrary(candidateLibrary);
      std::error_code error;
      std::filesystem::remove(candidateShadowPath, error);
      return false;
    }

    grimoire::GameApi candidateApi{};
    if (!getGameApi(&candidateApi)) {
      if (errorMessage != nullptr) {
        *errorMessage = "Gameplay library refused to expose a valid API table.";
      }

      CloseLibrary(candidateLibrary);
      std::error_code error;
      std::filesystem::remove(candidateShadowPath, error);
      return false;
    }

    if (
      candidateApi.apiVersion != grimoire::kGameApiVersion ||
      candidateApi.GameInit == nullptr ||
      candidateApi.GameUpdate == nullptr ||
      candidateApi.GameUnload == nullptr
    ) {
      if (errorMessage != nullptr) {
        *errorMessage = "Gameplay library API mismatch. Rebuild the host and DLL together.";
      }

      CloseLibrary(candidateLibrary);
      std::error_code error;
      std::filesystem::remove(candidateShadowPath, error);
      return false;
    }

    const bool wasAlreadyLoaded = loadedLibrary_ != nullptr;
    const bool previousFirstLoad = memory.firstLoad;
    const bool previousJustReloaded = memory.justReloaded;
    const std::uint64_t previousReloadGeneration = memory.reloadGeneration;

    memory.justReloaded = wasAlreadyLoaded;
    memory.reloadGeneration = wasAlreadyLoaded ? loadGeneration_ + 1 : 0;

    if (!candidateApi.GameInit(&memory)) {
      memory.firstLoad = previousFirstLoad;
      memory.justReloaded = previousJustReloaded;
      memory.reloadGeneration = previousReloadGeneration;

      if (errorMessage != nullptr) {
        *errorMessage = "Gameplay GameInit failed for the freshly built DLL.";
      }

      CloseLibrary(candidateLibrary);
      std::error_code error;
      std::filesystem::remove(candidateShadowPath, error);
      return false;
    }

    if (loadedLibrary_ != nullptr) {
      api_.GameUnload(&memory);
      CloseLibrary(loadedLibrary_);
      loadedLibrary_ = nullptr;
    }

    if (!loadedShadowPath_.empty()) {
      std::error_code error;
      std::filesystem::remove(loadedShadowPath_, error);
    }

    loadedLibrary_ = candidateLibrary;
    loadedShadowPath_ = candidateShadowPath;
    api_ = candidateApi;
    sourceWriteTime_ = stableWriteTime;
    pendingReloadFlagReset_ = wasAlreadyLoaded;
    memory.firstLoad = false;

    if (wasAlreadyLoaded) {
      loadGeneration_ += 1;
      memory.reloadGeneration = loadGeneration_;
    }

    return true;
  }

  std::filesystem::path sourceLibraryPath_{};
  std::filesystem::path shadowDirectory_{};
  std::filesystem::path loadedShadowPath_{};
  std::filesystem::file_time_type sourceWriteTime_{};
  Clock::time_point nextPollTime_{};
  grimoire::GameApi api_{};
  LibraryHandle loadedLibrary_{nullptr};
  std::uint64_t loadGeneration_{0};
  bool pendingReloadFlagReset_{false};
};

}  // namespace

int main() {
  InitWindow(1280, 720, "Grimoire Hot Reload Host");
  SetTargetFPS(60);

  HostEcsRegistry registry{};
  grimoire::Vfs vfs{};
  std::vector<std::byte> persistentStorage(1024 * 1024);
  std::vector<std::byte> transientStorage(256 * 1024);

  const std::filesystem::path assetArchivePath = std::filesystem::path("build") / "assets.grimoire";
  std::string vfsError;
  if (std::filesystem::exists(assetArchivePath) && !vfs.Mount(assetArchivePath, &vfsError)) {
    std::cerr << "VFS mount failed: " << vfsError << '\n';
  }

  grimoire::GameMemory gameMemory{};
  gameMemory.ecsRegistry = &registry;
  gameMemory.assetFileSystem = &vfs;
  gameMemory.persistentStorage = persistentStorage.data();
  gameMemory.persistentStorageSize = persistentStorage.size();
  gameMemory.transientStorage = transientStorage.data();
  gameMemory.transientStorageSize = transientStorage.size();

  HotReloadedGameplay gameplay(GameplayBinaryPath(), std::filesystem::path("build") / "hot_reload");
  std::string reloadError;
  if (!gameplay.LoadInitial(gameMemory, &reloadError)) {
    std::cerr << reloadError << '\n';
  }

  while (!WindowShouldClose()) {
    const float dt = GetFrameTime();
    gameMemory.deltaTimeSeconds = dt;
    gameMemory.totalTimeSeconds += dt;
    gameMemory.frameIndex += 1;
    gameMemory.windowWidth = GetScreenWidth();
    gameMemory.windowHeight = GetScreenHeight();

    reloadError.clear();
    if (!gameplay.ReloadIfChanged(gameMemory, &reloadError) && !reloadError.empty()) {
      std::cerr << reloadError << '\n';
    }

    BeginDrawing();
    ClearBackground(BLACK);
    gameplay.Update(gameMemory, dt);

    const std::string generationText =
      "Gameplay reload generation: " + std::to_string(gameMemory.reloadGeneration);
    DrawText(generationText.c_str(), 16, 16, 20, RAYWHITE);
    EndDrawing();
  }

  gameplay.Unload(gameMemory);
  CloseWindow();
  return 0;
}
