# Asset Bundler and VFS

Phase B introduces a deterministic asset pack format for Grimoire so images, audio, and shaders can ship as one archive instead of loose files.

## Files

- Bundler CLI: [tools/bundle-assets.mjs](../tools/bundle-assets.mjs)
- VFS header: [src/runtime/grimoire_vfs.hpp](../src/runtime/grimoire_vfs.hpp)
- VFS source: [src/runtime/grimoire_vfs.cpp](../src/runtime/grimoire_vfs.cpp)

## Archive format

The bundler writes a single `.grimoire` archive in this layout:

1. Fixed 32-byte header.
2. Variable-size lookup table.
3. Raw file bytes concatenated in sorted path order.

### Header

All numbers are little-endian.

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 8 | Magic `GRIMPAK1` |
| 8 | 4 | Version (`1`) |
| 12 | 4 | Entry count |
| 16 | 8 | Index offset |
| 24 | 8 | Data offset |

### Index entry

Each index record is stored as:

1. `uint32 pathLength`
2. UTF-8 path bytes using forward slashes
3. `uint64 relativeDataOffset`
4. `uint64 byteSize`

## Bundling command

```powershell
node tools/bundle-assets.mjs --assets assets --out build/game.grimoire
```

The script recursively scans the assets directory, sorts paths deterministically, then writes the header, index, and binary payload.

## Runtime flow

1. Mount the archive once during startup.
2. Ask the VFS for file bytes by normalized path.
3. Feed those bytes directly to Raylib memory-loading APIs.

The current implementation reads the archive into memory. If we later want faster startup on large archives, the same API can be backed by memory mapping without changing gameplay code.

## Raylib example

```cpp
#include "raylib.h"
#include "src/runtime/grimoire_vfs.hpp"

grimoire::Vfs vfs;
std::string error;

if (!vfs.Mount("build/game.grimoire", &error)) {
  throw std::runtime_error(error);
}

const auto textureBytes = vfs.GetFileBytes("textures/player.png");
Image image = LoadImageFromMemory(
  grimoire::Vfs::RaylibFileTypeHint("textures/player.png").c_str(),
  textureBytes.AsUnsignedBytes(),
  static_cast<int>(textureBytes.size));
Texture2D texture = LoadTextureFromImage(image);
UnloadImage(image);

const auto waveBytes = vfs.GetFileBytes("audio/hit.wav");
Wave wave = LoadWaveFromMemory(
  grimoire::Vfs::RaylibFileTypeHint("audio/hit.wav").c_str(),
  waveBytes.AsUnsignedBytes(),
  static_cast<int>(waveBytes.size));
Sound sound = LoadSoundFromWave(wave);
UnloadWave(wave);
```

## Recommended next integration step

Wire the bundler into `grim build` as an optional pre-build phase that:

1. Detects `assets/`
2. Emits `build/assets.grimoire`
3. Copies or references the archive beside the native executable
4. Initializes `grimoire::Vfs` before gameplay systems request assets
