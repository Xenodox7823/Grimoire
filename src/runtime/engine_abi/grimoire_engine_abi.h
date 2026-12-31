#ifndef GRIMOIRE_ENGINE_ABI_H
#define GRIMOIRE_ENGINE_ABI_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Versioned C ABI contract between an engine host (for example, a Blood
 * engine compiled with `blood build --emit cdylib --emit-header`) and a
 * Grimoire gameplay module (compiled `.grim` -> C++20 shared or static lib).
 *
 * Ownership rules (matching Grimoire's hot-reload ABI and Blood's host model):
 * - The engine host owns the window, renderer, audio device, asset VFS,
 *   ECS world storage, clock/RNG, and persistent snapshot buffer.
 * - Gameplay modules must not store persistent game state in DLL globals;
 *   all state lives in host-managed memory or snapshots.
 * - Bump GRIMOIRE_ENGINE_ABI_VERSION whenever any struct layout or callback
 *   signature changes.
 */

#define GRIMOIRE_ENGINE_ABI_VERSION 1u

#if defined(_WIN32)
#  define GRIMOIRE_SCRIPT_EXPORT __declspec(dllexport)
#else
#  define GRIMOIRE_SCRIPT_EXPORT __attribute__((visibility("default")))
#endif

typedef struct GrimVec2 {
  float x;
  float y;
} GrimVec2;

typedef struct GrimVec3 {
  float x;
  float y;
  float z;
} GrimVec3;

typedef struct GrimColor {
  uint8_t r;
  uint8_t g;
  uint8_t b;
  uint8_t a;
} GrimColor;

typedef struct GrimRect {
  float x;
  float y;
  float width;
  float height;
} GrimRect;

/* Generational entity handle owned by the engine host's ECS storage. */
typedef struct GrimEntityHandle {
  uint64_t index;
  uint64_t generation;
} GrimEntityHandle;

/* Borrowed UTF-8 string slice (not required to be NUL-terminated). */
typedef struct GrimStrView {
  const char* data;
  size_t len;
} GrimStrView;

/* Borrowed read-only byte slice (for VFS reads and snapshot payloads). */
typedef struct GrimBytesView {
  const uint8_t* data;
  size_t len;
} GrimBytesView;

/* Matches Raylib KeyboardKey / Grimoire's typed `Key` enum values. */
typedef enum GrimKeyCode {
  GRIM_KEY_NULL = 0,
  GRIM_KEY_APOSTROPHE = 39,
  GRIM_KEY_COMMA = 44,
  GRIM_KEY_MINUS = 45,
  GRIM_KEY_PERIOD = 46,
  GRIM_KEY_SLASH = 47,
  GRIM_KEY_ZERO = 48,
  GRIM_KEY_ONE = 49,
  GRIM_KEY_TWO = 50,
  GRIM_KEY_THREE = 51,
  GRIM_KEY_FOUR = 52,
  GRIM_KEY_FIVE = 53,
  GRIM_KEY_SIX = 54,
  GRIM_KEY_SEVEN = 55,
  GRIM_KEY_EIGHT = 56,
  GRIM_KEY_NINE = 57,
  GRIM_KEY_SEMICOLON = 59,
  GRIM_KEY_EQUAL = 61,
  GRIM_KEY_A = 65,
  GRIM_KEY_B = 66,
  GRIM_KEY_C = 67,
  GRIM_KEY_D = 68,
  GRIM_KEY_E = 69,
  GRIM_KEY_F = 70,
  GRIM_KEY_G = 71,
  GRIM_KEY_H = 72,
  GRIM_KEY_I = 73,
  GRIM_KEY_J = 74,
  GRIM_KEY_K = 75,
  GRIM_KEY_L = 76,
  GRIM_KEY_M = 77,
  GRIM_KEY_N = 78,
  GRIM_KEY_O = 79,
  GRIM_KEY_P = 80,
  GRIM_KEY_Q = 81,
  GRIM_KEY_R = 82,
  GRIM_KEY_S = 83,
  GRIM_KEY_T = 84,
  GRIM_KEY_U = 85,
  GRIM_KEY_V = 86,
  GRIM_KEY_W = 87,
  GRIM_KEY_X = 88,
  GRIM_KEY_Y = 89,
  GRIM_KEY_Z = 90,
  GRIM_KEY_SPACE = 32,
  GRIM_KEY_ESCAPE = 256,
  GRIM_KEY_ENTER = 257,
  GRIM_KEY_TAB = 258,
  GRIM_KEY_BACKSPACE = 259,
  GRIM_KEY_RIGHT = 262,
  GRIM_KEY_LEFT = 263,
  GRIM_KEY_DOWN = 264,
  GRIM_KEY_UP = 265,
  GRIM_KEY_LEFT_SHIFT = 340,
  GRIM_KEY_LEFT_CONTROL = 341,
  GRIM_KEY_LEFT_ALT = 342
} GrimKeyCode;

typedef enum GrimLogLevel {
  GRIM_LOG_DEBUG = 0,
  GRIM_LOG_INFO = 1,
  GRIM_LOG_WARN = 2,
  GRIM_LOG_ERROR = 3
} GrimLogLevel;

/*
 * Host vtable supplied by the engine (Blood, Raylib host, headless sim, etc.).
 * Every function pointer takes `host_ctx` as its first argument so engines
 * with zero globals (like Blood's `provide { ... }` capability model) can pass
 * explicit host state cleanly.
 */
typedef struct GrimEngineApi {
  uint32_t abi_version;
  uint32_t struct_size;
  void* host_ctx;

  /* Time & viewport */
  float (*delta_time)(void* host_ctx);
  int32_t (*screen_width)(void* host_ctx);
  int32_t (*screen_height)(void* host_ctx);

  /* Input */
  int32_t (*key_down)(void* host_ctx, GrimKeyCode key);
  int32_t (*key_pressed)(void* host_ctx, GrimKeyCode key);
  int32_t (*key_released)(void* host_ctx, GrimKeyCode key);
  GrimVec2 (*mouse_pos)(void* host_ctx);
  int32_t (*mouse_down)(void* host_ctx, int32_t button);
  int32_t (*mouse_clicked)(void* host_ctx, int32_t button);

  /* Rendering commands (2D starter surface) */
  void (*clear)(void* host_ctx, GrimColor color);
  void (*draw_rect)(void* host_ctx, GrimRect rect, GrimColor color);
  void (*draw_circle)(void* host_ctx, GrimVec2 center, float radius, GrimColor color);
  void (*draw_text)(void* host_ctx, GrimStrView text, int32_t x, int32_t y, int32_t size, GrimColor color);

  /* Audio & diagnostics */
  void (*play_sound)(void* host_ctx, GrimStrView asset_path, float volume);
  void (*log)(void* host_ctx, GrimLogLevel level, GrimStrView message);

  /* Asset VFS (shared GRIMPAK1 format across Grimoire & Blood engine) */
  int32_t (*vfs_read)(void* host_ctx, GrimStrView asset_path, GrimBytesView* out_bytes);

  /* Entity lifecycle (host-owned generational storage) */
  GrimEntityHandle (*ecs_spawn)(void* host_ctx, uint32_t type_id);
  void (*ecs_destroy)(void* host_ctx, GrimEntityHandle handle);
  int32_t (*ecs_is_alive)(void* host_ctx, GrimEntityHandle handle);
} GrimEngineApi;

/*
 * Gameplay module vtable exported by a compiled Grimoire script library.
 * Returning non-zero from `init` / `tick` / `render` / `snapshot_*` indicates
 * an error the host can log or roll back from.
 */
typedef struct GrimScriptApi {
  uint32_t abi_version;
  uint32_t struct_size;

  int32_t (*init)(const GrimEngineApi* engine, void** out_script_state);
  int32_t (*tick)(const GrimEngineApi* engine, void* script_state, float dt);
  int32_t (*render)(const GrimEngineApi* engine, void* script_state);
  void (*shutdown)(const GrimEngineApi* engine, void* script_state);

  /* Snapshot hook for hot-reload and deterministic replay (size query when out_buf == NULL). */
  size_t (*snapshot_save)(const void* script_state, uint8_t* out_buf, size_t out_cap);
  int32_t (*snapshot_load)(void* script_state, const uint8_t* buf, size_t len);
} GrimScriptApi;

typedef const GrimScriptApi* (*GrimGetScriptApiFn)(void);

#ifdef __cplusplus
}
#endif

#endif /* GRIMOIRE_ENGINE_ABI_H */
