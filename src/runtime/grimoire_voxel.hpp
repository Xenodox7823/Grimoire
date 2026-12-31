#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <map>
#include <utility>
#include <vector>

#include "raylib.h"
#include "rlgl.h"

namespace grimoire {

// Lightweight chunked, face-culled voxel engine for Minecraft-style worlds.
// Each chunk is 16 x 32 x 16 blocks, caches visible faces with directional
// lighting + neighbor ambient occlusion, and rebuilds lazily when edited.
class VoxelWorld {
 public:
  static constexpr int kChunkSizeX = 16;
  static constexpr int kChunkSizeY = 32;
  static constexpr int kChunkSizeZ = 16;
  static constexpr int kWaterLevel = 9;

  struct FaceVertex {
    float x, y, z;
    std::uint8_t r, g, b, a;
  };

  struct Chunk {
    int cx{0};
    int cz{0};
    std::array<std::uint8_t, kChunkSizeX * kChunkSizeY * kChunkSizeZ> blocks{};
    std::vector<FaceVertex> opaqueVerts{};
    std::vector<FaceVertex> waterVerts{};
    bool dirty{true};
    int solidCount{0};

    [[nodiscard]] std::uint8_t GetLocal(int lx, int ly, int lz) const {
      if (lx < 0 || lx >= kChunkSizeX || ly < 0 || ly >= kChunkSizeY || lz < 0 || lz >= kChunkSizeZ) {
        return 0;
      }
      return blocks[static_cast<std::size_t>((ly * kChunkSizeZ + lz) * kChunkSizeX + lx)];
    }

    void SetLocal(int lx, int ly, int lz, std::uint8_t id) {
      if (lx < 0 || lx >= kChunkSizeX || ly < 0 || ly >= kChunkSizeY || lz < 0 || lz >= kChunkSizeZ) {
        return;
      }
      const std::size_t idx = static_cast<std::size_t>((ly * kChunkSizeZ + lz) * kChunkSizeX + lx);
      const std::uint8_t prev = blocks[idx];
      if (prev == id) {
        return;
      }
      if (prev == 0 && id != 0) ++solidCount;
      if (prev != 0 && id == 0) --solidCount;
      blocks[idx] = id;
      dirty = true;
    }
  };

  static VoxelWorld& Instance() {
    static VoxelWorld world;
    return world;
  }

  void Reset() {
    chunks_.clear();
    lastHit_ = false;
    hitX_ = hitY_ = hitZ_ = 0;
    placeX_ = placeY_ = placeZ_ = 0;
  }

  void GenerateTerrain(int radiusChunks, int seed) {
    Reset();
    const int rad = std::clamp(radiusChunks, 1, 6);
    for (int cx = -rad; cx <= rad; ++cx) {
      for (int cz = -rad; cz <= rad; ++cz) {
        Chunk& chunk = EnsureChunk(cx, cz);
        chunk.cx = cx;
        chunk.cz = cz;
        for (int lx = 0; lx < kChunkSizeX; ++lx) {
          for (int lz = 0; lz < kChunkSizeZ; ++lz) {
            const int wx = cx * kChunkSizeX + lx;
            const int wz = cz * kChunkSizeZ + lz;
            const int height = SampleHeight(wx, wz, seed);
            for (int ly = 0; ly < kChunkSizeY; ++ly) {
              if (ly == 0) {
                chunk.SetLocal(lx, ly, lz, 3);  // Bedrock-like stone
              } else if (ly < height - 3) {
                chunk.SetLocal(lx, ly, lz, 3);  // Stone
              } else if (ly < height) {
                chunk.SetLocal(lx, ly, lz, height <= kWaterLevel + 1 ? 4 : 2);  // Sand or dirt
              } else if (ly == height) {
                chunk.SetLocal(lx, ly, lz, height <= kWaterLevel + 1 ? 4 : 1);  // Sand or grass
              } else if (ly <= kWaterLevel) {
                chunk.SetLocal(lx, ly, lz, 5);  // Water
              }
            }
          }
        }
      }
    }

    // Plant procedural trees on grassy hills.
    for (int cx = -rad; cx <= rad; ++cx) {
      for (int cz = -rad; cz <= rad; ++cz) {
        for (int lx = 2; lx < kChunkSizeX - 2; lx += 5) {
          for (int lz = 2; lz < kChunkSizeZ - 2; lz += 5) {
            const int wx = cx * kChunkSizeX + lx;
            const int wz = cz * kChunkSizeZ + lz;
            const std::uint32_t h = Hash2D(wx, wz, seed);
            if ((h % 100u) < 42u) {
              const int ground = SampleHeight(wx, wz, seed);
              if (ground > kWaterLevel + 2 && ground + 7 < kChunkSizeY) {
                PlantTree(wx, ground + 1, wz, 4 + static_cast<int>(h % 2u));
              }
            }
          }
        }
      }
    }
  }

  void Set(int wx, int wy, int wz, int blockId) {
    if (wy < 0 || wy >= kChunkSizeY) {
      return;
    }
    const int cx = FloorDiv(wx, kChunkSizeX);
    const int cz = FloorDiv(wz, kChunkSizeZ);
    const int lx = wx - cx * kChunkSizeX;
    const int lz = wz - cz * kChunkSizeZ;
    const std::uint8_t clamped = static_cast<std::uint8_t>(std::clamp(blockId, 0, 9));
    Chunk& chunk = EnsureChunk(cx, cz);
    chunk.SetLocal(lx, wy, lz, clamped);

    if (lx == 0) MarkDirty(cx - 1, cz);
    if (lx == kChunkSizeX - 1) MarkDirty(cx + 1, cz);
    if (lz == 0) MarkDirty(cx, cz - 1);
    if (lz == kChunkSizeZ - 1) MarkDirty(cx, cz + 1);
  }

  [[nodiscard]] int Get(int wx, int wy, int wz) const {
    if (wy < 0 || wy >= kChunkSizeY) {
      return 0;
    }
    const int cx = FloorDiv(wx, kChunkSizeX);
    const int cz = FloorDiv(wz, kChunkSizeZ);
    const auto it = chunks_.find({cx, cz});
    if (it == chunks_.end()) {
      return 0;
    }
    const int lx = wx - cx * kChunkSizeX;
    const int lz = wz - cz * kChunkSizeZ;
    return static_cast<int>(it->second.GetLocal(lx, wy, lz));
  }

  [[nodiscard]] int SolidBlockCount() const {
    int total = 0;
    for (const auto& [_, chunk] : chunks_) {
      total += chunk.solidCount;
    }
    return total;
  }

  bool Raycast(float ox, float oy, float oz, float dx, float dy, float dz, float maxDist) {
    lastHit_ = false;
    const float len = std::sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.0001f) {
      return false;
    }
    const float nx = dx / len;
    const float ny = dy / len;
    const float nz = dz / len;

    int prevX = static_cast<int>(std::floor(ox));
    int prevY = static_cast<int>(std::floor(oy));
    int prevZ = static_cast<int>(std::floor(oz));

    const float step = 0.06f;
    for (float dist = 0.0f; dist <= maxDist; dist += step) {
      const int bx = static_cast<int>(std::floor(ox + nx * dist));
      const int by = static_cast<int>(std::floor(oy + ny * dist));
      const int bz = static_cast<int>(std::floor(oz + nz * dist));
      if (bx == prevX && by == prevY && bz == prevZ) {
        continue;
      }
      const int block = Get(bx, by, bz);
      if (block != 0 && block != 5) {  // Ignore air & water
        lastHit_ = true;
        hitX_ = bx;
        hitY_ = by;
        hitZ_ = bz;
        placeX_ = prevX;
        placeY_ = prevY;
        placeZ_ = prevZ;
        return true;
      }
      prevX = bx;
      prevY = by;
      prevZ = bz;
    }
    return false;
  }

  [[nodiscard]] int HitX() const { return hitX_; }
  [[nodiscard]] int HitY() const { return hitY_; }
  [[nodiscard]] int HitZ() const { return hitZ_; }
  [[nodiscard]] int PlaceX() const { return placeX_; }
  [[nodiscard]] int PlaceY() const { return placeY_; }
  [[nodiscard]] int PlaceZ() const { return placeZ_; }

  void Draw(float playerX, float playerY, float playerZ, float maxDistance) {
    const float maxDistSq = maxDistance * maxDistance;
    (void)playerY;

    // Opaque pass
    rlBegin(RL_TRIANGLES);
    for (auto& [_, chunk] : chunks_) {
      const float centerX = static_cast<float>(chunk.cx * kChunkSizeX) + kChunkSizeX * 0.5f;
      const float centerZ = static_cast<float>(chunk.cz * kChunkSizeZ) + kChunkSizeZ * 0.5f;
      const float dx = centerX - playerX;
      const float dz = centerZ - playerZ;
      if (dx * dx + dz * dz > maxDistSq + 360.0f) {
        continue;
      }
      if (chunk.dirty) {
        RebuildChunk(chunk);
      }
      for (const FaceVertex& v : chunk.opaqueVerts) {
        rlColor4ub(v.r, v.g, v.b, v.a);
        rlVertex3f(v.x, v.y, v.z);
      }
    }
    rlEnd();

    // Water pass (semi-transparent)
    BeginBlendMode(BLEND_ALPHA);
    rlBegin(RL_TRIANGLES);
    for (auto& [_, chunk] : chunks_) {
      const float centerX = static_cast<float>(chunk.cx * kChunkSizeX) + kChunkSizeX * 0.5f;
      const float centerZ = static_cast<float>(chunk.cz * kChunkSizeZ) + kChunkSizeZ * 0.5f;
      const float dx = centerX - playerX;
      const float dz = centerZ - playerZ;
      if (dx * dx + dz * dz > maxDistSq + 360.0f) {
        continue;
      }
      for (const FaceVertex& v : chunk.waterVerts) {
        rlColor4ub(v.r, v.g, v.b, v.a);
        rlVertex3f(v.x, v.y, v.z);
      }
    }
    rlEnd();
    EndBlendMode();
  }

 private:
  std::map<std::pair<int, int>, Chunk> chunks_{};
  bool lastHit_{false};
  int hitX_{0}, hitY_{0}, hitZ_{0};
  int placeX_{0}, placeY_{0}, placeZ_{0};

  static int FloorDiv(int a, int b) {
    int q = a / b;
    int r = a % b;
    if (r != 0 && ((r < 0) != (b < 0))) --q;
    return q;
  }

  static std::uint32_t Hash2D(int x, int z, int seed) {
    std::uint32_t h = static_cast<std::uint32_t>(x) * 374761393u +
                      static_cast<std::uint32_t>(z) * 668265263u +
                      static_cast<std::uint32_t>(seed) * 1442695041u;
    h = (h ^ (h >> 13u)) * 1274126177u;
    return h ^ (h >> 16u);
  }

  static int SampleHeight(int wx, int wz, int seed) {
    const float fx = static_cast<float>(wx) * 0.065f + static_cast<float>(seed) * 0.37f;
    const float fz = static_cast<float>(wz) * 0.065f - static_cast<float>(seed) * 0.29f;
    const float ridge = std::sin(fx) * std::cos(fz) * 4.5f;
    const float detail = std::sin(fx * 2.1f + 1.3f) * std::cos(fz * 1.9f - 0.7f) * 2.2f;
    const float hill = std::sin((fx + fz) * 0.42f) * 2.8f;
    return std::clamp(static_cast<int>(std::round(12.0f + ridge + detail + hill)), 4, 23);
  }

  Chunk& EnsureChunk(int cx, int cz) {
    auto [it, inserted] = chunks_.try_emplace({cx, cz});
    if (inserted) {
      it->second.cx = cx;
      it->second.cz = cz;
    }
    return it->second;
  }

  void MarkDirty(int cx, int cz) {
    const auto it = chunks_.find({cx, cz});
    if (it != chunks_.end()) {
      it->second.dirty = true;
    }
  }

  void PlantTree(int wx, int baseY, int wz, int trunkHeight) {
    for (int i = 0; i < trunkHeight; ++i) {
      Set(wx, baseY + i, wz, 6);
    }
    const int topY = baseY + trunkHeight - 1;
    for (int dy = -1; dy <= 2; ++dy) {
      const int radius = dy >= 2 ? 1 : 2;
      for (int dx = -radius; dx <= radius; ++dx) {
        for (int dz = -radius; dz <= radius; ++dz) {
          if (std::abs(dx) == radius && std::abs(dz) == radius && dy >= 1) {
            continue;
          }
          if (Get(wx + dx, topY + dy, wz + dz) == 0) {
            Set(wx + dx, topY + dy, wz + dz, 7);
          }
        }
      }
    }
  }

  static Color BlockColor(std::uint8_t id, int face) {
    // face: 0=+Y(top), 1=-Y(bottom), 2=+X, 3=-X, 4=+Z, 5=-Z
    switch (id) {
      case 1:  // Grass
        if (face == 0) return Color{96, 178, 72, 255};
        if (face == 1) return Color{128, 92, 60, 255};
        return Color{118, 134, 68, 255};
      case 2:  // Dirt
        return Color{134, 94, 62, 255};
      case 3:  // Stone
        return Color{132, 138, 148, 255};
      case 4:  // Sand
        return Color{226, 206, 148, 255};
      case 5:  // Water
        return Color{52, 144, 232, 178};
      case 6:  // Wood
        if (face <= 1) return Color{168, 130, 82, 255};
        return Color{112, 82, 50, 255};
      case 7:  // Leaves
        return Color{62, 142, 64, 255};
      case 8:  // Glowstone
        return Color{255, 224, 118, 255};
      case 9:  // Brick / Cobble
        return Color{168, 92, 84, 255};
      default:
        return Color{255, 255, 255, 255};
    }
  }

  static bool IsSolidOpaque(int blockId) {
    return blockId != 0 && blockId != 5;
  }

  static void PushQuad(
      std::vector<FaceVertex>& out,
      const float p0[3],
      const float p1[3],
      const float p2[3],
      const float p3[3],
      Color color,
      float shade) {
    const std::uint8_t r = static_cast<std::uint8_t>(std::clamp(color.r * shade, 0.0f, 255.0f));
    const std::uint8_t g = static_cast<std::uint8_t>(std::clamp(color.g * shade, 0.0f, 255.0f));
    const std::uint8_t b = static_cast<std::uint8_t>(std::clamp(color.b * shade, 0.0f, 255.0f));
    out.push_back(FaceVertex{p0[0], p0[1], p0[2], r, g, b, color.a});
    out.push_back(FaceVertex{p1[0], p1[1], p1[2], r, g, b, color.a});
    out.push_back(FaceVertex{p2[0], p2[1], p2[2], r, g, b, color.a});
    out.push_back(FaceVertex{p0[0], p0[1], p0[2], r, g, b, color.a});
    out.push_back(FaceVertex{p2[0], p2[1], p2[2], r, g, b, color.a});
    out.push_back(FaceVertex{p3[0], p3[1], p3[2], r, g, b, color.a});
  }

  void RebuildChunk(Chunk& chunk) {
    chunk.opaqueVerts.clear();
    chunk.waterVerts.clear();
    chunk.dirty = false;

    static constexpr float kFaceShade[6] = {1.0f, 0.52f, 0.84f, 0.72f, 0.88f, 0.66f};
    static constexpr int kDir[6][3] = {
        {0, 1, 0},
        {0, -1, 0},
        {1, 0, 0},
        {-1, 0, 0},
        {0, 0, 1},
        {0, 0, -1},
    };

    const int baseX = chunk.cx * kChunkSizeX;
    const int baseZ = chunk.cz * kChunkSizeZ;

    for (int ly = 0; ly < kChunkSizeY; ++ly) {
      for (int lz = 0; lz < kChunkSizeZ; ++lz) {
        for (int lx = 0; lx < kChunkSizeX; ++lx) {
          const std::uint8_t id = chunk.GetLocal(lx, ly, lz);
          if (id == 0) {
            continue;
          }
          const bool isWater = (id == 5);
          const int wx = baseX + lx;
          const int wy = ly;
          const int wz = baseZ + lz;
          const float x0 = static_cast<float>(wx);
          const float y0 = static_cast<float>(wy);
          const float z0 = static_cast<float>(wz);
          const float x1 = x0 + 1.0f;
          const float y1 = isWater ? y0 + 0.86f : y0 + 1.0f;
          const float z1 = z0 + 1.0f;

          for (int f = 0; f < 6; ++f) {
            const int nx = wx + kDir[f][0];
            const int ny = wy + kDir[f][1];
            const int nz = wz + kDir[f][2];
            const int neighbor = Get(nx, ny, nz);

            if (isWater) {
              if (neighbor == 5 || IsSolidOpaque(neighbor)) continue;
            } else {
              if (IsSolidOpaque(neighbor)) continue;
            }

            // Subtle positional micro-variation + simple baked AO under solid neighbors.
            float ao = 1.0f;
            if (id != 8 && f == 0) {
              int occ = 0;
              if (IsSolidOpaque(Get(nx + 1, ny, nz))) ++occ;
              if (IsSolidOpaque(Get(nx - 1, ny, nz))) ++occ;
              if (IsSolidOpaque(Get(nx, ny, nz + 1))) ++occ;
              if (IsSolidOpaque(Get(nx, ny, nz - 1))) ++occ;
              ao = 1.0f - static_cast<float>(occ) * 0.065f;
            }
            const float jitter = (id == 8) ? 1.0f : (0.96f + static_cast<float>((Hash2D(wx, wz, wy) % 9u)) * 0.008f);
            const float shade = (id == 8) ? 1.0f : kFaceShade[f] * ao * jitter;
            const Color color = BlockColor(id, f);
            auto& target = isWater ? chunk.waterVerts : chunk.opaqueVerts;

            switch (f) {
              case 0: {  // +Y
                const float a[3]{x0, y1, z0}, b[3]{x0, y1, z1}, c[3]{x1, y1, z1}, d[3]{x1, y1, z0};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
              case 1: {  // -Y
                const float a[3]{x0, y0, z1}, b[3]{x0, y0, z0}, c[3]{x1, y0, z0}, d[3]{x1, y0, z1};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
              case 2: {  // +X
                const float a[3]{x1, y0, z1}, b[3]{x1, y0, z0}, c[3]{x1, y1, z0}, d[3]{x1, y1, z1};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
              case 3: {  // -X
                const float a[3]{x0, y0, z0}, b[3]{x0, y0, z1}, c[3]{x0, y1, z1}, d[3]{x0, y1, z0};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
              case 4: {  // +Z
                const float a[3]{x0, y0, z1}, b[3]{x1, y0, z1}, c[3]{x1, y1, z1}, d[3]{x0, y1, z1};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
              default: {  // -Z
                const float a[3]{x1, y0, z0}, b[3]{x0, y0, z0}, c[3]{x0, y1, z0}, d[3]{x1, y1, z0};
                PushQuad(target, a, b, c, d, color, shade);
                break;
              }
            }
          }
        }
      }
    }
  }
};

inline void voxel_reset() { VoxelWorld::Instance().Reset(); }
inline void voxel_generate(int radiusChunks, int seed) { VoxelWorld::Instance().GenerateTerrain(radiusChunks, seed); }
inline void voxel_set(int x, int y, int z, int blockId) { VoxelWorld::Instance().Set(x, y, z, blockId); }
inline int voxel_get(int x, int y, int z) { return VoxelWorld::Instance().Get(x, y, z); }
inline int voxel_count() { return VoxelWorld::Instance().SolidBlockCount(); }
inline bool voxel_raycast(float ox, float oy, float oz, float dx, float dy, float dz, float maxDist) {
  return VoxelWorld::Instance().Raycast(ox, oy, oz, dx, dy, dz, maxDist);
}
inline int voxel_hit_x() { return VoxelWorld::Instance().HitX(); }
inline int voxel_hit_y() { return VoxelWorld::Instance().HitY(); }
inline int voxel_hit_z() { return VoxelWorld::Instance().HitZ(); }
inline int voxel_place_x() { return VoxelWorld::Instance().PlaceX(); }
inline int voxel_place_y() { return VoxelWorld::Instance().PlaceY(); }
inline int voxel_place_z() { return VoxelWorld::Instance().PlaceZ(); }
inline void voxel_draw(float px, float py, float pz, float maxDist) {
  VoxelWorld::Instance().Draw(px, py, pz, maxDist);
}

}  // namespace grimoire
