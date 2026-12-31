#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <iostream>
#include <string>
#include <vector>

#include "engine_abi/grimoire_engine_abi.h"
#include "grimoire_vfs.hpp"

// Layout sanity checks guaranteeing a stable C ABI boundary for Blood/C hosts.
static_assert(GRIMOIRE_ENGINE_ABI_VERSION == 1u);
static_assert(sizeof(GrimVec2) == 8);
static_assert(sizeof(GrimVec3) == 12);
static_assert(sizeof(GrimColor) == 4);
static_assert(sizeof(GrimRect) == 16);
static_assert(sizeof(GrimEntityHandle) == 16);

namespace {

struct MockEngineState {
  int32_t rect_draws = 0;
  int32_t log_count = 0;
  uint64_t next_index = 1;
  uint64_t alive_index = 0;
  uint64_t alive_gen = 0;
};

struct MockScriptState {
  int32_t ticks = 0;
  GrimEntityHandle player{0, 0};
};

float mock_dt(void*) { return 1.0f / 60.0f; }
int32_t mock_w(void*) { return 1280; }
int32_t mock_h(void*) { return 720; }
int32_t mock_key_down(void*, GrimKeyCode key) { return key == GRIM_KEY_SPACE ? 1 : 0; }
int32_t mock_key_pressed(void*, GrimKeyCode) { return 0; }
int32_t mock_key_released(void*, GrimKeyCode) { return 0; }
GrimVec2 mock_mouse_pos(void*) { return GrimVec2{10.0f, 20.0f}; }
int32_t mock_mouse_down(void*, int32_t) { return 0; }
int32_t mock_mouse_clicked(void*, int32_t) { return 0; }
void mock_clear(void*, GrimColor) {}

void mock_draw_rect(void* ctx, GrimRect, GrimColor) {
  auto* state = static_cast<MockEngineState*>(ctx);
  state->rect_draws += 1;
}

void mock_draw_circle(void*, GrimVec2, float, GrimColor) {}
void mock_draw_text(void*, GrimStrView, int32_t, int32_t, int32_t, GrimColor) {}
void mock_play_sound(void*, GrimStrView, float) {}

void mock_log(void* ctx, GrimLogLevel, GrimStrView) {
  auto* state = static_cast<MockEngineState*>(ctx);
  state->log_count += 1;
}

int32_t mock_vfs_read(void*, GrimStrView, GrimBytesView*) { return 0; }

GrimEntityHandle mock_spawn(void* ctx, uint32_t) {
  auto* state = static_cast<MockEngineState*>(ctx);
  state->alive_index = state->next_index++;
  state->alive_gen = 1;
  return GrimEntityHandle{state->alive_index, state->alive_gen};
}

void mock_destroy(void* ctx, GrimEntityHandle handle) {
  auto* state = static_cast<MockEngineState*>(ctx);
  if (handle.index == state->alive_index && handle.generation == state->alive_gen) {
    state->alive_gen = 0;
  }
}

int32_t mock_is_alive(void* ctx, GrimEntityHandle handle) {
  auto* state = static_cast<MockEngineState*>(ctx);
  return (handle.index == state->alive_index && handle.generation == state->alive_gen) ? 1 : 0;
}

int32_t script_init(const GrimEngineApi* engine, void** out_state) {
  auto* state = new MockScriptState{};
  state->player = engine->ecs_spawn(engine->host_ctx, 1u);
  *out_state = state;
  return 0;
}

int32_t script_tick(const GrimEngineApi* engine, void* raw_state, float) {
  auto* state = static_cast<MockScriptState*>(raw_state);
  if (engine->key_down(engine->host_ctx, GRIM_KEY_SPACE)) {
    state->ticks += 1;
  }
  return engine->ecs_is_alive(engine->host_ctx, state->player) ? 0 : 1;
}

int32_t script_render(const GrimEngineApi* engine, void*) {
  engine->draw_rect(
      engine->host_ctx,
      GrimRect{0.0f, 0.0f, 64.0f, 64.0f},
      GrimColor{255, 200, 100, 255});
  const char msg[] = "ok";
  engine->log(engine->host_ctx, GRIM_LOG_INFO, GrimStrView{msg, 2});
  return 0;
}

void script_shutdown(const GrimEngineApi* engine, void* raw_state) {
  auto* state = static_cast<MockScriptState*>(raw_state);
  engine->ecs_destroy(engine->host_ctx, state->player);
  delete state;
}

size_t script_snapshot_save(const void* raw_state, uint8_t* out_buf, size_t out_cap) {
  const auto* state = static_cast<const MockScriptState*>(raw_state);
  if (out_buf != nullptr && out_cap >= sizeof(int32_t)) {
    std::memcpy(out_buf, &state->ticks, sizeof(int32_t));
  }
  return sizeof(int32_t);
}

int32_t script_snapshot_load(void* raw_state, const uint8_t* buf, size_t len) {
  if (buf == nullptr || len < sizeof(int32_t)) {
    return 1;
  }
  auto* state = static_cast<MockScriptState*>(raw_state);
  std::memcpy(&state->ticks, buf, sizeof(int32_t));
  return 0;
}

int VerifyEngineAbi() {
  MockEngineState engineState{};
  GrimEngineApi engine{
      GRIMOIRE_ENGINE_ABI_VERSION,
      static_cast<uint32_t>(sizeof(GrimEngineApi)),
      &engineState,
      mock_dt,
      mock_w,
      mock_h,
      mock_key_down,
      mock_key_pressed,
      mock_key_released,
      mock_mouse_pos,
      mock_mouse_down,
      mock_mouse_clicked,
      mock_clear,
      mock_draw_rect,
      mock_draw_circle,
      mock_draw_text,
      mock_play_sound,
      mock_log,
      mock_vfs_read,
      mock_spawn,
      mock_destroy,
      mock_is_alive,
  };
  GrimScriptApi script{
      GRIMOIRE_ENGINE_ABI_VERSION,
      static_cast<uint32_t>(sizeof(GrimScriptApi)),
      script_init,
      script_tick,
      script_render,
      script_shutdown,
      script_snapshot_save,
      script_snapshot_load,
  };

  void* scriptState = nullptr;
  if (script.init(&engine, &scriptState) != 0) return 10;
  if (script.tick(&engine, scriptState, engine.delta_time(engine.host_ctx)) != 0) return 11;
  if (script.render(&engine, scriptState) != 0) return 12;
  if (engineState.rect_draws != 1 || engineState.log_count != 1) return 13;

  std::vector<uint8_t> snap(script.snapshot_save(scriptState, nullptr, 0));
  if (snap.size() != sizeof(int32_t)) return 14;
  script.snapshot_save(scriptState, snap.data(), snap.size());
  int32_t savedTicks = 0;
  std::memcpy(&savedTicks, snap.data(), sizeof(int32_t));
  if (savedTicks != 1) return 15;

  int32_t updatedTicks = 42;
  std::memcpy(snap.data(), &updatedTicks, sizeof(int32_t));
  if (script.snapshot_load(scriptState, snap.data(), snap.size()) != 0) return 16;
  script.snapshot_save(scriptState, snap.data(), snap.size());
  std::memcpy(&savedTicks, snap.data(), sizeof(int32_t));
  if (savedTicks != 42) return 17;

  GrimEntityHandle player = static_cast<MockScriptState*>(scriptState)->player;
  script.shutdown(&engine, scriptState);
  if (engine.ecs_is_alive(engine.host_ctx, player) != 0) return 18;
  return 0;
}

int VerifyVfs(const std::filesystem::path& archivePath) {
  grimoire::Vfs vfs;
  std::string err;
  if (!vfs.Mount(archivePath, &err)) {
    std::cerr << "VFS mount failed: " << err << "\n";
    return 20;
  }
  if (!vfs.IsMounted()) return 21;
  if (!vfs.Contains("hello.txt")) return 22;
  if (vfs.Contains("missing.txt")) return 23;

  const grimoire::AssetBytes bytes = vfs.GetFileBytes("hello.txt");
  if (!bytes.IsValid()) return 24;
  const std::string text(reinterpret_cast<const char*>(bytes.data), bytes.size);
  if (text != "grimoire-vfs-smoke") return 25;

  const grimoire::AssetBytes missing = vfs.GetFileBytes("missing.txt");
  if (missing.IsValid()) return 26;

  if (vfs.ListFiles().size() != 2) return 27;

  vfs.Clear();
  if (vfs.IsMounted()) return 28;
  return 0;
}

}  // namespace

int main(int argc, char** argv) {
  if (argc != 2) {
    std::cerr << "usage: native_smoke <archive.grimoire>\n";
    return 2;
  }
  const int abiRc = VerifyEngineAbi();
  if (abiRc != 0) {
    std::cerr << "ABI check failed with code " << abiRc << "\n";
    return abiRc;
  }
  const int vfsRc = VerifyVfs(argv[1]);
  if (vfsRc != 0) {
    std::cerr << "VFS check failed with code " << vfsRc << "\n";
    return vfsRc;
  }
  std::cout << "native_smoke: ok\n";
  return 0;
}
