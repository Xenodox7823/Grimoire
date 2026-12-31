# DLL Hot Reloading Architecture

This Phase C scaffold splits Grimoire into two native layers:

- The host executable owns the window, ECS registry, asset VFS, and all persistent memory.
- The gameplay DLL owns only code plus transient resources that can be rebuilt and swapped live.

## Files

- `src/runtime/hot_reload/grimoire_game_api.hpp`
- `src/runtime/hot_reload/main.cpp`
- `src/runtime/hot_reload/gameplay_dll.cpp`

## Why The State Lives In The Host

Hot reloading only works safely when persistent state survives the DLL unload. That means these objects must not be allocated as DLL globals:

- ECS registry / `grimoire::World`
- VFS and mounted asset archive
- save data
- gameplay state that should survive a recompile

The host allocates those objects once, then passes pointers into the DLL every frame through `grimoire::GameMemory`.

## API Boundary

The DLL exports one symbol:

```cpp
extern "C" bool GrimoireGetGameApi(grimoire::GameApi* outApi);
```

`GameApi` contains function pointers for:

- `GameInit(GameMemory*)`
- `GameUpdate(GameMemory*, float dt)`
- `GameUnload(GameMemory*)`

This keeps the ABI small and versioned. The host validates `apiVersion` before it swaps code.

## Safe Reload Flow

The host uses a shadow-copy strategy:

1. Build the gameplay DLL to a stable path such as `build/grimoire_gameplay.dll`.
2. The host never loads that file directly.
3. Instead, the host copies it to a unique shadow path like `build/hot_reload/grimoire_gameplay_shadow_7.dll`.
4. The host loads the shadow copy with `LoadLibraryA` or `dlopen`.
5. When the source DLL timestamp changes, the host waits for the file size and timestamp to stabilize, copies again to a new shadow file, validates the new API, then swaps handles.

That avoids the Windows file-lock problem because the compiler writes the source DLL while the game runs the shadow copy.

## How The Transpiler Should Change

Today the generator emits:

- the Grimoire runtime preamble
- user declarations
- `int main()`

Hot reload mode should instead emit gameplay-library code:

1. Move the reusable runtime types out of generated output and into shared engine headers.
   Examples: `grimoire::World`, scheduler/task runtime, query helpers, ECS handles.
2. Stop emitting `main()`.
3. Keep the user namespace and user-defined types/systems/actions.
4. Emit exported wrappers:
   - top-level setup statements become `GameInit`
   - per-frame draw/system execution becomes `GameUpdate`
   - generated unload calls become `GameUnload`
5. Replace implicit globals with host-owned state access:
   - `grimoire::World& world = *reinterpret_cast<grimoire::World*>(memory->ecsRegistry);`
   - `grimoire::Vfs& vfs = *reinterpret_cast<grimoire::Vfs*>(memory->assetFileSystem);`
6. Any mutable generated state that must survive reloads should live inside `memory->persistentStorage`, not in namespace globals or function-local statics.

## Recommended Memory Layout

Use two host-owned buffers:

- `persistentStorage`: survives every reload
- `transientStorage`: optional scratch buffer that can be rebuilt freely

The gameplay DLL should cast `persistentStorage` into a versioned struct:

```cpp
struct GameplayState {
  bool bootstrapped;
  uint32_t reloadCount;
  // Add forward-compatible fields here.
};
```

Only placement-new this struct on the first load.

## Host Responsibilities

- Initialize Raylib and keep the window loop alive
- Own the ECS registry and asset VFS
- Poll the gameplay DLL timestamp every few hundred milliseconds
- Keep running the old DLL if the new one fails to load or validate
- Call `GameUnload` only to release DLL-owned transient resources

## DLL Responsibilities

- Never own persistent ECS state
- Treat `GameInit` as idempotent
- Rebind transient resources after a reload
- Avoid static globals for live gameplay data

## Example Build Split

Windows host:

```powershell
g++ -std=c++20 -O2 -I src/runtime -I src/runtime/hot_reload src/runtime/hot_reload/main.cpp src/runtime/grimoire_vfs.cpp -L <raylib-lib> -lraylib -lopengl32 -lgdi32 -lwinmm -o build/grimoire_host.exe
```

Windows gameplay DLL:

```powershell
g++ -std=c++20 -O2 -shared -DGRIMOIRE_GAMEPLAY_DLL -I src/runtime/hot_reload -I src/runtime build/generated/gameplay.cpp -L <raylib-lib> -lraylib -lopengl32 -lgdi32 -lwinmm -o build/grimoire_gameplay.dll
```

Linux gameplay shared object:

```bash
g++ -std=c++20 -O2 -fPIC -shared -DGRIMOIRE_GAMEPLAY_DLL -I src/runtime/hot_reload -I src/runtime build/generated/gameplay.cpp -lraylib -lGL -lm -lpthread -ldl -lrt -lX11 -o build/libgrimoire_gameplay.so
```
