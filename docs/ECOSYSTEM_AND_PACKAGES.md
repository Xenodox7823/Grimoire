# Ecosystem, Packages & Engine Roadmap

Grimoire is built to grow from a crisp standalone C++20 + Raylib game language into a practical ecosystem powered by reusable packages and an optional **Blood** engine host.

## Project scaffolding & health checks

```powershell
# Create a new project (grimoire.config.json, main.grim, assets/, .gitignore)
npm run grim -- init my_game

# Verify Node, g++, clang, blood, and Raylib headers
npm run grim -- doctor

# Search local registry entries (.grimoire/registry.json)
npm run grim -- pkg search voxel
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
| **Voxel Engine** | `grimoire_voxel.hpp` | Header-only 16×32×16 chunked face-culled GPU VBO voxel engine with 16-tile atlas, 5 biomes, caves/ores, flowing water step, local Glowstone lighting, day/night tinting, and `GRIMVOX1` save/load |
| **Post-Process Shaders** | `grimoire_shaders.hpp` | Built-in GPU bloom + vignette shader (`loadBloomShader()`) |

## Building Minecraft-class games in Grimoire

See [`examples/games/voxel_craft.grim`](../examples/games/voxel_craft.grim) for a working sandbox featuring:
- Chunked face-culled GPU VBO meshes with a 16-tile procedural pixel-art atlas (`voxelGenerate`, `voxelDraw`)
- 5 biomes matching `blood_engine/voxel_core.blood` (Ocean, Desert + cacti, Plains, Forest + oak trees, Snowy Peaks), underground caves, and Coal / Iron / Diamond ore veins
- Day/night cycle with moving sun/moon, stars, and dynamic world tinting (`voxelSetDayLight`) plus local Glowstone point lighting baked into vertex colors
- Cellular water flow updates (`voxelStepWater`), first-person mouse look, Survival (HP/hunger/fall damage/inventory) & Creative (flight `F`) modes, title & pause menus, `E` inventory/crafting panel, `F3` debug overlay, `F5`/`F9` `GRIMVOX1` save/load, 3D break debris, and `playSynth` SFX

**Honest scope vs. full Minecraft 1.21:** Grimoire + `voxel_craft.grim` deliver the playable core voxel sandbox loop, while mobs/AI, redstone circuits, Nether/End dimensions, villages/structures, enchanting/brewing, and multiplayer networking remain future work (and a literal 1:1 clone of Minecraft 1.21 is a multi-year team undertaking).

**Next steps for a larger voxel engine:**
1. Wire `voxel_craft.grim` directly onto the Blood engine host via `engine-abi` / `--target blood` instead of mirroring rules between `voxel_core.blood` and `grimoire_voxel.hpp`.
2. Frustum culling, true greedy mesh emission (today `voxelGreedyQuadCount` measures potential savings), and background chunk meshing threads.
3. Multiplayer server/protocol written in **Blood** (`pkg/http`, `pkg/quic`, `std.sim` deterministic testing).
