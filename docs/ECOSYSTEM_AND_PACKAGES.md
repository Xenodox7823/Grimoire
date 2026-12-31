# Ecosystem, Packages & Engine Roadmap

Grimoire is built to grow from a crisp standalone C++20 + Raylib game language into a practical ecosystem powered by reusable packages and an optional **Blood** engine host.

## Project scaffolding & health checks

```powershell
# Create a new project (grimoire.config.json, main.grim, assets/, .gitignore)
npm run grim -- init my_game

# Verify Node, g++, clang, blood, and Raylib headers
npm run grim -- doctor
```

## Configuration (`grimoire.config.json`)

Validated by [`schemas/grimoire.config.schema.json`](../schemas/grimoire.config.schema.json):

```json
{
  "assetDirectory": "assets",
  "assetArchiveName": "assets.grimoire",
  "optimization": "-O3",
  "cppStandard": "-std=c++20",
  "customCompilerFlags": [],
  "customLinkerFlags": [],
  "dependencies": {},
  "engine": "raylib"
}
```

- `dependencies` reserves the package map (`name -> version | local path`) for future Grimoire packages.
- `engine` selects between `"raylib"` (current standalone backend) and `"engine-abi"` (future Blood engine C ABI host).

## Built-in game-engine subsystems (`src/runtime/`)

| Subsystem | File | What it gives games today |
|---|---|---|
| **Asset VFS** | `grimoire_vfs.{hpp,cpp}` | Deterministic `GRIMPAK1` archive reader for packaged assets |
| **Hot Reload Host** | `hot_reload/*` | Shadow-copied gameplay DLL host with host-owned persistent state |
| **Engine C ABI** | `engine_abi/grimoire_engine_abi.h` | Versioned C11/C23/C++20 vtable contract for a **Blood** engine host |
| **Procedural Audio** | `grimoire_audio.hpp` | Header-only 4-voice cached waveform synth (`playSynth`) with zero external `.wav` files |
| **Voxel Engine** | `grimoire_voxel.hpp` | Header-only 16×32×16 chunked face-culled voxel engine with sunlight shading, AO, water pass, procedural trees, and 3D raycasting |

## Building Minecraft-class games in Grimoire

See [`examples/games/voxel_craft.grim`](../examples/games/voxel_craft.grim) for a working sandbox featuring:
- Chunked face-culled terrain (`voxelGenerate`, `voxelDraw`)
- First-person camera (`disableCursor`, `getMouseDeltaX/Y`, `getMouseWheelMove`)
- Gravity + voxel collision + jumping (`Key.SPACE`)
- Exact 3D block raycast targeting (`voxelRaycast`, `voxelHitX/Y/Z`, `voxelPlaceX/Y/Z`)
- Breaking & placing blocks with procedural crunch/thud SFX (`playSynth`)

**Next steps for a full voxel game:**
1. Persistent region save/load (binary chunk deltas stored via `GRIMPAK1` / `saveText` or Blood engine storage).
2. Texture atlas UV mapping on `VoxelWorld` faces (`drawTexture` / `rlSetTexture`).
3. Frustum culling + greedy meshing + background chunk meshing threads (great fit for a **Blood** engine host!).
4. Multiplayer server/protocol written in **Blood** (`pkg/http`, `pkg/quic`, `std.sim` deterministic testing).
