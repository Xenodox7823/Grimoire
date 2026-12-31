#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <string>
#include <utility>
#include <vector>

#include "raylib.h"
#include "rlgl.h"

namespace grimoire {

// Enhanced chunked voxel engine (16 x 32 x 16) matching `blood_engine/voxel_core.blood`:
// - 16-tile procedural pixel-art atlas (Grass, Dirt, Stone, Sand, Water, Log, Leaves,
//   Glowstone, Brick, Snow, Coal Ore, Iron Ore, Diamond Ore, Oak Planks, Cactus)
// - 5 biomes (Ocean, Desert + cacti, Plains, Forest + oak trees, Snowy Peaks)
// - Underground caves & Coal / Iron / Diamond ore veins
// - Dynamic water flow step (`voxelStepWater`)
// - Baked local Glowstone point lighting + smooth GPU material day/night tinting
// - Real GPU VBO Mesh + Material rendering (DrawMesh) — zero white-texture batch overflows
// - Deterministic binary GRIMVOX1 save/load persistence (`voxelSave` / `voxelLoad`)
class VoxelWorld {
 public:
  static constexpr int kChunkSizeX = 16;
  static constexpr int kChunkSizeY = 32;
  static constexpr int kChunkSizeZ = 16;
  static constexpr int kBlockCount = kChunkSizeX * kChunkSizeY * kChunkSizeZ;
  static constexpr int kWaterLevel = 9;
  static constexpr int kTileSize = 16;
  static constexpr int kTileCount = 16;
  static constexpr int kMaxBlockId = 15;
  static constexpr char kSaveMagic[8] = {'G', 'R', 'I', 'M', 'V', 'O', 'X', '1'};
  static constexpr std::uint32_t kSaveVersion = 1u;

  struct FaceVertex {
    float x, y, z;
    float u, v;
    std::uint8_t r, g, b, a;
  };

  struct Chunk {
    int cx{0};
    int cz{0};
    std::array<std::uint8_t, kBlockCount> blocks{};
    std::vector<FaceVertex> opaqueVerts{};
    std::vector<FaceVertex> waterVerts{};
    Mesh opaqueMesh{};
    Mesh waterMesh{};
    bool opaqueUploaded{false};
    bool waterUploaded{false};
    int quadCount{0};
    int greedyQuadCount{0};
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
      if (prev == id) return;
      if (prev == 0 && id != 0) ++solidCount;
      if (prev != 0 && id == 0) --solidCount;
      blocks[idx] = id;
      dirty = true;
    }

    void RecountSolid() {
      solidCount = 0;
      for (std::uint8_t b : blocks) {
        if (b != 0) ++solidCount;
      }
      dirty = true;
    }
  };

  static VoxelWorld& Instance() {
    static VoxelWorld world;
    return world;
  }

  ~VoxelWorld() {
    UnloadAllMeshes();
    if (materialLoaded_ && IsWindowReady()) {
      atlasMat_.maps[MATERIAL_MAP_DIFFUSE].texture = Texture2D{};
      UnloadMaterial(atlasMat_);
      materialLoaded_ = false;
    }
    if (atlasLoaded_ && IsWindowReady()) {
      UnloadTexture(atlas_);
      atlasLoaded_ = false;
    }
  }

  void Reset() {
    UnloadAllMeshes();
    chunks_.clear();
    lastHit_ = false;
    seed_ = 42;
    dayLight_ = 1.0f;
    hitX_ = hitY_ = hitZ_ = 0;
    placeX_ = placeY_ = placeZ_ = 0;
  }

  void SetDayLight(float factor) {
    dayLight_ = std::clamp(factor, 0.24f, 1.0f);
  }

  // Returns biome id matching blood_engine/voxel_core.blood:
  // 0=Ocean, 1=Desert, 2=Plains, 3=Forest, 4=SnowyPeaks
  [[nodiscard]] int BiomeAt(int wx, int wz) const {
    const int height = SampleHeight(wx, wz, seed_);
    const int moisture = SampleMoisture(wx, wz, seed_);
    if (height <= kWaterLevel) return 0;
    if (height >= 20) return 4;
    if (moisture < 36) return 1;
    if (moisture > 64) return 3;
    return 2;
  }

  void GenerateTerrain(int radiusChunks, int seed) {
    Reset();
    seed_ = seed;
    const int rad = std::clamp(radiusChunks, 1, 6);

    for (int cx = -rad; cx <= rad; ++cx) {
      for (int cz = -rad; cz <= rad; ++cz) {
        Chunk& chunk = EnsureChunk(cx, cz);
        for (int lx = 0; lx < kChunkSizeX; ++lx) {
          for (int lz = 0; lz < kChunkSizeZ; ++lz) {
            const int wx = cx * kChunkSizeX + lx;
            const int wz = cz * kChunkSizeZ + lz;
            const int height = SampleHeight(wx, wz, seed);
            const int biome = BiomeAt(wx, wz);

            for (int ly = 0; ly < kChunkSizeY; ++ly) {
              if (ly == 0) {
                chunk.SetLocal(lx, ly, lz, 3);
              } else if (ly < height) {
                // Carve simple 3D caves underground.
                const bool isCave =
                    ly > 2 && ly < height - 2 &&
                    std::sin(wx * 0.21f + ly * 0.33f + seed * 0.1f) *
                            std::cos(wz * 0.22f - ly * 0.27f) >
                        0.68f;
                if (isCave) {
                  continue;
                }
                if (ly < height - 3) {
                  const std::uint32_t ore = Hash3D(wx, ly, wz, seed + 17) % 1000u;
                  if (ly <= 6 && ore < 18u) {
                    chunk.SetLocal(lx, ly, lz, 13);  // Diamond Ore
                  } else if (ly <= 12 && ore < 55u) {
                    chunk.SetLocal(lx, ly, lz, 12);  // Iron Ore
                  } else if (ore < 105u) {
                    chunk.SetLocal(lx, ly, lz, 11);  // Coal Ore
                  } else {
                    chunk.SetLocal(lx, ly, lz, 3);  // Stone
                  }
                } else {
                  chunk.SetLocal(lx, ly, lz, (biome == 1 || height <= kWaterLevel + 1) ? 4 : 2);
                }
              } else if (ly == height) {
                if (biome == 4) {
                  chunk.SetLocal(lx, ly, lz, 10);  // Snow cap
                } else if (biome == 1 || height <= kWaterLevel + 1) {
                  chunk.SetLocal(lx, ly, lz, 4);  // Sand
                } else {
                  chunk.SetLocal(lx, ly, lz, 1);  // Grass
                }
              } else if (ly <= kWaterLevel) {
                chunk.SetLocal(lx, ly, lz, 5);  // Water
              }
            }
          }
        }
      }
    }

    // Plant biome features: Oak trees in Forest/Plains, Cacti in Desert.
    for (int cx = -rad; cx <= rad; ++cx) {
      for (int cz = -rad; cz <= rad; ++cz) {
        for (int lx = 2; lx < kChunkSizeX - 2; lx += 4) {
          for (int lz = 2; lz < kChunkSizeZ - 2; lz += 4) {
            const int wx = cx * kChunkSizeX + lx;
            const int wz = cz * kChunkSizeZ + lz;
            const int ground = SampleHeight(wx, wz, seed);
            const int biome = BiomeAt(wx, wz);
            const std::uint32_t h = Hash2D(wx, wz, seed);
            if (biome == 3 && (h % 100u) < 58u && ground + 7 < kChunkSizeY) {
              PlantTree(wx, ground + 1, wz, 4 + static_cast<int>(h % 2u));
            } else if (biome == 2 && (h % 100u) < 22u && ground + 7 < kChunkSizeY) {
              PlantTree(wx, ground + 1, wz, 4);
            } else if (biome == 1 && (h % 100u) < 28u && ground + 4 < kChunkSizeY) {
              const int cactusH = 2 + static_cast<int>(h % 2u);
              for (int cy = 0; cy < cactusH; ++cy) {
                Set(wx, ground + 1 + cy, wz, 15);
              }
            }
          }
        }
      }
    }
  }

  // Spreads water one step downward and horizontally into adjacent air cells.
  int StepWaterFlow(int centerX, int centerZ, int radius) {
    struct Change { int x, y, z; };
    std::vector<Change> additions;
    const int rad = std::clamp(radius, 4, 20);

    for (int x = centerX - rad; x <= centerX + rad; ++x) {
      for (int z = centerZ - rad; z <= centerZ + rad; ++z) {
        for (int y = 2; y <= kWaterLevel + 4; ++y) {
          if (Get(x, y, z) != 5) continue;
          if (Get(x, y - 1, z) == 0) {
            additions.push_back(Change{x, y - 1, z});
          } else {
            static constexpr int kSide[4][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
            for (const auto& d : kSide) {
              const int nx = x + d[0];
              const int nz = z + d[1];
              if (Get(nx, y, nz) == 0 && (Get(nx, y - 1, nz) != 0 && Get(nx, y - 1, nz) != 5)) {
                additions.push_back(Change{nx, y, nz});
              }
            }
          }
          if (additions.size() >= 24) break;
        }
        if (additions.size() >= 24) break;
      }
      if (additions.size() >= 24) break;
    }

    for (const auto& c : additions) {
      Set(c.x, c.y, c.z, 5);
    }
    return static_cast<int>(additions.size());
  }

  void Set(int wx, int wy, int wz, int blockId) {
    if (wy < 0 || wy >= kChunkSizeY) return;
    const int cx = FloorDiv(wx, kChunkSizeX);
    const int cz = FloorDiv(wz, kChunkSizeZ);
    const int lx = wx - cx * kChunkSizeX;
    const int lz = wz - cz * kChunkSizeZ;
    const std::uint8_t clamped = static_cast<std::uint8_t>(std::clamp(blockId, 0, kMaxBlockId));
    Chunk& chunk = EnsureChunk(cx, cz);
    chunk.SetLocal(lx, wy, lz, clamped);

    if (lx <= 2) MarkDirty(cx - 1, cz);
    if (lx >= kChunkSizeX - 3) MarkDirty(cx + 1, cz);
    if (lz <= 2) MarkDirty(cx, cz - 1);
    if (lz >= kChunkSizeZ - 3) MarkDirty(cx, cz + 1);
  }

  [[nodiscard]] int Get(int wx, int wy, int wz) const {
    if (wy < 0 || wy >= kChunkSizeY) return 0;
    const int cx = FloorDiv(wx, kChunkSizeX);
    const int cz = FloorDiv(wz, kChunkSizeZ);
    const auto it = chunks_.find({cx, cz});
    if (it == chunks_.end()) return 0;
    return static_cast<int>(it->second.GetLocal(wx - cx * kChunkSizeX, wy, wz - cz * kChunkSizeZ));
  }

  [[nodiscard]] int SolidBlockCount() const {
    int total = 0;
    for (const auto& [_, chunk] : chunks_) total += chunk.solidCount;
    return total;
  }

  [[nodiscard]] int QuadCount() {
    int total = 0;
    for (auto& [_, chunk] : chunks_) {
      if (chunk.dirty) RebuildChunk(chunk);
      total += chunk.quadCount;
    }
    return total;
  }

  [[nodiscard]] int GreedyQuadCount() {
    int total = 0;
    for (auto& [_, chunk] : chunks_) {
      if (chunk.dirty) RebuildChunk(chunk);
      total += chunk.greedyQuadCount;
    }
    return total;
  }

  bool SaveToFile(const std::string& path) const {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out.is_open()) return false;
    const std::uint32_t version = kSaveVersion;
    const std::uint32_t count = static_cast<std::uint32_t>(chunks_.size());
    out.write(kSaveMagic, sizeof(kSaveMagic));
    out.write(reinterpret_cast<const char*>(&version), sizeof(version));
    out.write(reinterpret_cast<const char*>(&count), sizeof(count));

    for (const auto& [_, chunk] : chunks_) {
      const std::int32_t cx = chunk.cx;
      const std::int32_t cz = chunk.cz;
      out.write(reinterpret_cast<const char*>(&cx), sizeof(cx));
      out.write(reinterpret_cast<const char*>(&cz), sizeof(cz));
      out.write(reinterpret_cast<const char*>(chunk.blocks.data()), static_cast<std::streamsize>(chunk.blocks.size()));
    }
    return out.good();
  }

  bool LoadFromFile(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in.is_open()) return false;
    char magic[8]{};
    std::uint32_t version = 0;
    std::uint32_t count = 0;
    in.read(magic, sizeof(magic));
    in.read(reinterpret_cast<char*>(&version), sizeof(version));
    in.read(reinterpret_cast<char*>(&count), sizeof(count));
    if (!in.good() || std::memcmp(magic, kSaveMagic, sizeof(kSaveMagic)) != 0 || version != kSaveVersion) {
      return false;
    }

    std::map<std::pair<int, int>, Chunk> loaded;
    for (std::uint32_t i = 0; i < count; ++i) {
      std::int32_t cx = 0;
      std::int32_t cz = 0;
      in.read(reinterpret_cast<char*>(&cx), sizeof(cx));
      in.read(reinterpret_cast<char*>(&cz), sizeof(cz));
      Chunk chunk{};
      chunk.cx = cx;
      chunk.cz = cz;
      in.read(reinterpret_cast<char*>(chunk.blocks.data()), static_cast<std::streamsize>(chunk.blocks.size()));
      if (!in.good()) return false;
      chunk.RecountSolid();
      loaded.emplace(std::make_pair(cx, cz), std::move(chunk));
    }

    UnloadAllMeshes();
    chunks_ = std::move(loaded);
    lastHit_ = false;
    return true;
  }

  bool LoadAtlas(const std::string& path) {
    if (!IsWindowReady()) return false;
    Texture2D tex = LoadTexture(path.c_str());
    if (tex.id == 0) return false;
    SetTextureFilter(tex, TEXTURE_FILTER_POINT);
    SetTextureWrap(tex, TEXTURE_WRAP_CLAMP);
    if (atlasLoaded_) UnloadTexture(atlas_);
    atlas_ = tex;
    atlasLoaded_ = true;
    EnsureMaterial();
    atlasMat_.maps[MATERIAL_MAP_DIFFUSE].texture = atlas_;
    return true;
  }

  bool Raycast(float ox, float oy, float oz, float dx, float dy, float dz, float maxDist) {
    lastHit_ = false;
    const float len = std::sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.0001f) return false;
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
      if (bx == prevX && by == prevY && bz == prevZ) continue;
      const int block = Get(bx, by, bz);
      if (block != 0 && block != 5) {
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
    EnsureProceduralAtlas();
    EnsureMaterial();
    const float maxDistSq = maxDistance * maxDistance;
    (void)playerY;
    const std::uint8_t lightByte = static_cast<std::uint8_t>(std::clamp(dayLight_ * 255.0f, 55.0f, 255.0f));
    atlasMat_.maps[MATERIAL_MAP_DIFFUSE].color = Color{lightByte, lightByte, static_cast<std::uint8_t>(std::min(255, lightByte + 12)), 255};

    const Matrix identity{
        1.0f, 0.0f, 0.0f, 0.0f,
        0.0f, 1.0f, 0.0f, 0.0f,
        0.0f, 0.0f, 1.0f, 0.0f,
        0.0f, 0.0f, 0.0f, 1.0f};

    for (auto& [_, chunk] : chunks_) {
      const float centerX = static_cast<float>(chunk.cx * kChunkSizeX) + kChunkSizeX * 0.5f;
      const float centerZ = static_cast<float>(chunk.cz * kChunkSizeZ) + kChunkSizeZ * 0.5f;
      const float dx = centerX - playerX;
      const float dz = centerZ - playerZ;
      if (dx * dx + dz * dz > maxDistSq + 360.0f) continue;
      if (chunk.dirty) {
        RebuildChunk(chunk);
        UploadChunkMeshes(chunk);
      } else if ((!chunk.opaqueUploaded && !chunk.opaqueVerts.empty()) ||
                 (!chunk.waterUploaded && !chunk.waterVerts.empty())) {
        UploadChunkMeshes(chunk);
      }
    }

    for (auto& [_, chunk] : chunks_) {
      if (!chunk.opaqueUploaded) continue;
      const float centerX = static_cast<float>(chunk.cx * kChunkSizeX) + kChunkSizeX * 0.5f;
      const float centerZ = static_cast<float>(chunk.cz * kChunkSizeZ) + kChunkSizeZ * 0.5f;
      const float dx = centerX - playerX;
      const float dz = centerZ - playerZ;
      if (dx * dx + dz * dz > maxDistSq + 360.0f) continue;
      DrawMesh(chunk.opaqueMesh, atlasMat_, identity);
    }

    BeginBlendMode(BLEND_ALPHA);
    for (auto& [_, chunk] : chunks_) {
      if (!chunk.waterUploaded) continue;
      const float centerX = static_cast<float>(chunk.cx * kChunkSizeX) + kChunkSizeX * 0.5f;
      const float centerZ = static_cast<float>(chunk.cz * kChunkSizeZ) + kChunkSizeZ * 0.5f;
      const float dx = centerX - playerX;
      const float dz = centerZ - playerZ;
      if (dx * dx + dz * dz > maxDistSq + 360.0f) continue;
      DrawMesh(chunk.waterMesh, atlasMat_, identity);
    }
    EndBlendMode();
  }

 private:
  std::map<std::pair<int, int>, Chunk> chunks_{};
  Texture2D atlas_{};
  Material atlasMat_{};
  bool atlasLoaded_{false};
  bool materialLoaded_{false};
  bool lastHit_{false};
  int seed_{42};
  float dayLight_{1.0f};
  int hitX_{0}, hitY_{0}, hitZ_{0};
  int placeX_{0}, placeY_{0}, placeZ_{0};

  void UnloadChunkMeshes(Chunk& chunk) {
    if (IsWindowReady()) {
      if (chunk.opaqueUploaded) UnloadMesh(chunk.opaqueMesh);
      if (chunk.waterUploaded) UnloadMesh(chunk.waterMesh);
    }
    chunk.opaqueMesh = Mesh{};
    chunk.waterMesh = Mesh{};
    chunk.opaqueUploaded = false;
    chunk.waterUploaded = false;
  }

  void UnloadAllMeshes() {
    for (auto& [_, chunk] : chunks_) UnloadChunkMeshes(chunk);
  }

  static Mesh BuildGpuMesh(const std::vector<FaceVertex>& verts) {
    Mesh mesh{};
    const int vertCount = static_cast<int>(verts.size());
    mesh.vertexCount = vertCount;
    mesh.triangleCount = vertCount / 3;
    mesh.vertices = static_cast<float*>(MemAlloc(static_cast<unsigned int>(vertCount * 3 * sizeof(float))));
    mesh.texcoords = static_cast<float*>(MemAlloc(static_cast<unsigned int>(vertCount * 2 * sizeof(float))));
    mesh.colors = static_cast<unsigned char*>(MemAlloc(static_cast<unsigned int>(vertCount * 4 * sizeof(unsigned char))));
    for (int i = 0; i < vertCount; ++i) {
      const FaceVertex& v = verts[static_cast<std::size_t>(i)];
      mesh.vertices[i * 3 + 0] = v.x;
      mesh.vertices[i * 3 + 1] = v.y;
      mesh.vertices[i * 3 + 2] = v.z;
      mesh.texcoords[i * 2 + 0] = v.u;
      mesh.texcoords[i * 2 + 1] = v.v;
      mesh.colors[i * 4 + 0] = v.r;
      mesh.colors[i * 4 + 1] = v.g;
      mesh.colors[i * 4 + 2] = v.b;
      mesh.colors[i * 4 + 3] = v.a;
    }
    UploadMesh(&mesh, false);
    return mesh;
  }

  void UploadChunkMeshes(Chunk& chunk) {
    if (!IsWindowReady()) return;
    UnloadChunkMeshes(chunk);
    if (!chunk.opaqueVerts.empty()) {
      chunk.opaqueMesh = BuildGpuMesh(chunk.opaqueVerts);
      chunk.opaqueUploaded = true;
    }
    if (!chunk.waterVerts.empty()) {
      chunk.waterMesh = BuildGpuMesh(chunk.waterVerts);
      chunk.waterUploaded = true;
    }
  }

  void EnsureMaterial() {
    if (materialLoaded_ || !IsWindowReady()) return;
    atlasMat_ = LoadMaterialDefault();
    if (atlasLoaded_) {
      atlasMat_.maps[MATERIAL_MAP_DIFFUSE].texture = atlas_;
    }
    atlasMat_.maps[MATERIAL_MAP_DIFFUSE].color = WHITE;
    materialLoaded_ = true;
  }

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

  static std::uint32_t Hash3D(int x, int y, int z, int seed) {
    return Hash2D(x * 31 + y * 17, z * 23 - y * 13, seed);
  }

  static int SampleMoisture(int wx, int wz, int seed) {
    const float fx = static_cast<float>(wx) * 0.032f - static_cast<float>(seed) * 0.19f;
    const float fz = static_cast<float>(wz) * 0.032f + static_cast<float>(seed) * 0.23f;
    const float m = 0.5f + 0.5f * std::sin(fx) * std::cos(fz);
    return std::clamp(static_cast<int>(m * 100.0f), 0, 100);
  }

  static int SampleHeight(int wx, int wz, int seed) {
    const float fx = static_cast<float>(wx) * 0.055f + static_cast<float>(seed) * 0.37f;
    const float fz = static_cast<float>(wz) * 0.055f - static_cast<float>(seed) * 0.29f;
    const float ridge = std::sin(fx) * std::cos(fz) * 5.2f;
    const float detail = std::sin(fx * 2.2f + 1.3f) * std::cos(fz * 1.9f - 0.7f) * 2.5f;
    const float mountain = std::max(0.0f, std::sin((fx - fz) * 0.36f)) * 7.5f;
    return std::clamp(static_cast<int>(std::round(10.5f + ridge + detail + mountain)), 4, 24);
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
    if (it != chunks_.end()) it->second.dirty = true;
  }

  void PlantTree(int wx, int baseY, int wz, int trunkHeight) {
    for (int i = 0; i < trunkHeight; ++i) Set(wx, baseY + i, wz, 6);
    const int topY = baseY + trunkHeight - 1;
    for (int dy = -1; dy <= 2; ++dy) {
      const int radius = dy >= 2 ? 1 : 2;
      for (int dx = -radius; dx <= radius; ++dx) {
        for (int dz = -radius; dz <= radius; ++dz) {
          if (std::abs(dx) == radius && std::abs(dz) == radius && dy >= 1) continue;
          if (Get(wx + dx, topY + dy, wz + dz) == 0) Set(wx + dx, topY + dy, wz + dz, 7);
        }
      }
    }
  }

  void EnsureProceduralAtlas() {
    if (atlasLoaded_ || !IsWindowReady()) return;
    const int width = kTileSize * kTileCount;
    const int height = kTileSize;
    std::vector<Color> pixels(static_cast<std::size_t>(width * height));

    auto put = [&](int tile, int x, int y, Color c) {
      pixels[static_cast<std::size_t>(y * width + tile * kTileSize + x)] = c;
    };
    auto jitterColor = [](std::uint8_t r, std::uint8_t g, std::uint8_t b, std::uint8_t a, int d) {
      return Color{
          static_cast<std::uint8_t>(std::clamp<int>(r + d, 0, 255)),
          static_cast<std::uint8_t>(std::clamp<int>(g + d, 0, 255)),
          static_cast<std::uint8_t>(std::clamp<int>(b + d, 0, 255)),
          a};
    };

    for (int y = 0; y < kTileSize; ++y) {
      for (int x = 0; x < kTileSize; ++x) {
        const int n = static_cast<int>(Hash2D(x, y, 77) % 27u) - 13;
        put(0, x, y, jitterColor(92, 180, 66, 255, n));
        put(1, x, y, (y < 4 || (y == 4 && (Hash2D(x, y, 9) % 2u) == 0u))
                         ? jitterColor(88, 172, 62, 255, n)
                         : jitterColor(134, 94, 62, 255, n));
        put(2, x, y, jitterColor(134, 94, 62, 255, n));
        const bool crack = (x % 8 == 0 && y > 3 && y < 12) || (y == 7 && x > 2 && x < 14);
        put(3, x, y, jitterColor(136, 142, 152, 255, crack ? -26 : n));
        put(4, x, y, jitterColor(228, 208, 148, 255, ((y + x / 3) % 4 == 0) ? 10 : -4 + n / 2));
        put(5, x, y, jitterColor(56, 154, 238, 184, ((x + y * 2) % 6 == 0) ? 22 : 0));
        put(6, x, y, jitterColor(116, 82, 50, 255, ((x % 4) == 0) ? -18 : n / 2));
        put(7, x, y, jitterColor(58, 148, 62, 255, (Hash2D(x, y, 31) % 4u) == 0u ? -28 : n));
        put(8, x, y, jitterColor(255, 224, 118, 255, (((x + y) % 5 == 0) || (x > 4 && x < 11 && y > 4 && y < 11)) ? 24 : -26));
        const bool mortar = (y % 4 == 0) || (((y / 4) % 2 == 0) ? (x % 8 == 0) : ((x + 4) % 8 == 0));
        put(9, x, y, mortar ? Color{176, 174, 168, 255} : jitterColor(168, 86, 76, 255, n / 2));
        // 10: Snow
        put(10, x, y, jitterColor(238, 244, 252, 255, n / 2));
        // 11: Coal Ore
        const bool coalSpec = (Hash2D(x, y, 11) % 7u) == 0u && x > 1 && x < 14 && y > 1 && y < 14;
        put(11, x, y, coalSpec ? Color{36, 38, 42, 255} : jitterColor(134, 140, 150, 255, n));
        // 12: Iron Ore
        const bool ironSpec = (Hash2D(x, y, 29) % 8u) == 0u && x > 1 && x < 14 && y > 1 && y < 14;
        put(12, x, y, ironSpec ? Color{210, 178, 152, 255} : jitterColor(134, 140, 150, 255, n));
        // 13: Diamond Ore
        const bool diaSpec = (Hash2D(x, y, 53) % 9u) == 0u && x > 2 && x < 13 && y > 2 && y < 13;
        put(13, x, y, diaSpec ? Color{92, 236, 248, 255} : jitterColor(134, 140, 150, 255, n));
        // 14: Oak Planks
        const bool plankSeam = (y % 4 == 0) || ((y / 4 == 1 && x == 8) || (y / 4 == 3 && x == 4));
        put(14, x, y, plankSeam ? Color{118, 88, 52, 255} : jitterColor(186, 148, 92, 255, n / 2));
        // 15: Cactus
        const bool stripe = (x % 4 == 0);
        const bool spike = (Hash2D(x, y, 97) % 14u) == 0u;
        put(15, x, y, spike ? Color{218, 232, 180, 255} : jitterColor(66, 138, 54, 255, stripe ? -22 : n / 2));
      }
    }

    Image img{};
    img.data = pixels.data();
    img.width = width;
    img.height = height;
    img.mipmaps = 1;
    img.format = PIXELFORMAT_UNCOMPRESSED_R8G8B8A8;
    atlas_ = LoadTextureFromImage(img);
    SetTextureFilter(atlas_, TEXTURE_FILTER_POINT);
    SetTextureWrap(atlas_, TEXTURE_WRAP_CLAMP);
    atlasLoaded_ = (atlas_.id != 0);
    if (materialLoaded_ && atlasLoaded_) {
      atlasMat_.maps[MATERIAL_MAP_DIFFUSE].texture = atlas_;
    }
  }

  static int TileForBlockFace(std::uint8_t id, int face) {
    if (id == 1) {
      if (face == 0) return 0;
      if (face == 1) return 2;
      return 1;
    }
    if (id == 6 && face <= 1) return 14;
    return std::clamp<int>(id, 0, kTileCount - 1);
  }

  static bool IsSolidOpaque(int blockId) {
    return blockId != 0 && blockId != 5;
  }

  // Samples local Glowstone emitter warmth within 3 blocks.
  float SampleLocalGlow(int x, int y, int z) const {
    float best = 0.0f;
    for (int dx = -2; dx <= 2; ++dx) {
      for (int dy = -2; dy <= 2; ++dy) {
        for (int dz = -2; dz <= 2; ++dz) {
          if (Get(x + dx, y + dy, z + dz) == 8) {
            const float dist = static_cast<float>(std::abs(dx) + std::abs(dy) + std::abs(dz));
            best = std::max(best, std::max(0.0f, 1.0f - dist * 0.24f));
          }
        }
      }
    }
    return best;
  }

  static void PushQuad(
      std::vector<FaceVertex>& out,
      const float p0[3],
      const float p1[3],
      const float p2[3],
      const float p3[3],
      int tile,
      float shade,
      float glow,
      std::uint8_t alpha) {
    const float eps = 0.002f;
    const float u0 = static_cast<float>(tile) / static_cast<float>(kTileCount) + eps;
    const float u1 = static_cast<float>(tile + 1) / static_cast<float>(kTileCount) - eps;
    const float v0 = eps;
    const float v1 = 1.0f - eps;
    const float rF = std::clamp((shade + glow * 0.35f) * 255.0f, 0.0f, 255.0f);
    const float gF = std::clamp((shade + glow * 0.26f) * 255.0f, 0.0f, 255.0f);
    const float bF = std::clamp((shade + glow * 0.08f) * 255.0f, 0.0f, 255.0f);
    const auto r = static_cast<std::uint8_t>(rF);
    const auto g = static_cast<std::uint8_t>(gF);
    const auto b = static_cast<std::uint8_t>(bF);
    out.push_back(FaceVertex{p0[0], p0[1], p0[2], u0, v1, r, g, b, alpha});
    out.push_back(FaceVertex{p1[0], p1[1], p1[2], u1, v1, r, g, b, alpha});
    out.push_back(FaceVertex{p2[0], p2[1], p2[2], u1, v0, r, g, b, alpha});
    out.push_back(FaceVertex{p0[0], p0[1], p0[2], u0, v1, r, g, b, alpha});
    out.push_back(FaceVertex{p2[0], p2[1], p2[2], u1, v0, r, g, b, alpha});
    out.push_back(FaceVertex{p3[0], p3[1], p3[2], u0, v0, r, g, b, alpha});
  }

  int CountGreedyQuads(const Chunk& chunk) const {
    const int baseX = chunk.cx * kChunkSizeX;
    const int baseZ = chunk.cz * kChunkSizeZ;
    int mergedTotal = 0;

    for (int f = 0; f < 2; ++f) {
      const int dy = (f == 0) ? 1 : -1;
      for (int ly = 0; ly < kChunkSizeY; ++ly) {
        std::array<std::uint8_t, kChunkSizeX * kChunkSizeZ> mask{};
        for (int lz = 0; lz < kChunkSizeZ; ++lz) {
          for (int lx = 0; lx < kChunkSizeX; ++lx) {
            const std::uint8_t id = chunk.GetLocal(lx, ly, lz);
            if (!IsSolidOpaque(id)) continue;
            if (IsSolidOpaque(Get(baseX + lx, ly + dy, baseZ + lz))) continue;
            mask[static_cast<std::size_t>(lz * kChunkSizeX + lx)] = id;
          }
        }
        for (int z = 0; z < kChunkSizeZ; ++z) {
          for (int x = 0; x < kChunkSizeX; ++x) {
            const std::uint8_t id = mask[static_cast<std::size_t>(z * kChunkSizeX + x)];
            if (id == 0) continue;
            int w = 1;
            while (x + w < kChunkSizeX && mask[static_cast<std::size_t>(z * kChunkSizeX + x + w)] == id) ++w;
            int h = 1;
            bool done = false;
            while (z + h < kChunkSizeZ && !done) {
              for (int k = 0; k < w; ++k) {
                if (mask[static_cast<std::size_t>((z + h) * kChunkSizeX + x + k)] != id) {
                  done = true;
                  break;
                }
              }
              if (!done) ++h;
            }
            for (int dz = 0; dz < h; ++dz) {
              for (int dx = 0; dx < w; ++dx) {
                mask[static_cast<std::size_t>((z + dz) * kChunkSizeX + x + dx)] = 0;
              }
            }
            ++mergedTotal;
          }
        }
      }
    }
    return mergedTotal;
  }

  void RebuildChunk(Chunk& chunk) {
    chunk.opaqueVerts.clear();
    chunk.waterVerts.clear();
    chunk.quadCount = 0;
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
    int sideQuads = 0;

    for (int ly = 0; ly < kChunkSizeY; ++ly) {
      for (int lz = 0; lz < kChunkSizeZ; ++lz) {
        for (int lx = 0; lx < kChunkSizeX; ++lx) {
          const std::uint8_t id = chunk.GetLocal(lx, ly, lz);
          if (id == 0) continue;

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
              if (f >= 2) ++sideQuads;
            }

            float ao = 1.0f;
            if (id != 8 && f == 0) {
              int occ = 0;
              if (IsSolidOpaque(Get(nx + 1, ny, nz))) ++occ;
              if (IsSolidOpaque(Get(nx - 1, ny, nz))) ++occ;
              if (IsSolidOpaque(Get(nx, ny, nz + 1))) ++occ;
              if (IsSolidOpaque(Get(nx, ny, nz - 1))) ++occ;
              ao = 1.0f - static_cast<float>(occ) * 0.065f;
            }
            const float glow = (id == 8) ? 1.0f : SampleLocalGlow(nx, ny, nz);
            const float shade = (id == 8) ? 1.0f : kFaceShade[f] * ao;
            const int tile = TileForBlockFace(id, f);
            const std::uint8_t alpha = isWater ? 188 : 255;
            auto& target = isWater ? chunk.waterVerts : chunk.opaqueVerts;
            ++chunk.quadCount;

            switch (f) {
              case 0: {
                const float a[3]{x0, y1, z0}, b[3]{x0, y1, z1}, c[3]{x1, y1, z1}, d[3]{x1, y1, z0};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
              case 1: {
                const float a[3]{x0, y0, z1}, b[3]{x0, y0, z0}, c[3]{x1, y0, z0}, d[3]{x1, y0, z1};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
              case 2: {
                const float a[3]{x1, y0, z1}, b[3]{x1, y0, z0}, c[3]{x1, y1, z0}, d[3]{x1, y1, z1};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
              case 3: {
                const float a[3]{x0, y0, z0}, b[3]{x0, y0, z1}, c[3]{x0, y1, z1}, d[3]{x0, y1, z0};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
              case 4: {
                const float a[3]{x0, y0, z1}, b[3]{x1, y0, z1}, c[3]{x1, y1, z1}, d[3]{x0, y1, z1};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
              default: {
                const float a[3]{x1, y0, z0}, b[3]{x0, y0, z0}, c[3]{x0, y1, z0}, d[3]{x1, y1, z0};
                PushQuad(target, a, b, c, d, tile, shade, glow, alpha);
                break;
              }
            }
          }
        }
      }
    }

    chunk.greedyQuadCount = sideQuads + CountGreedyQuads(chunk);
  }
};

inline void voxel_reset() { VoxelWorld::Instance().Reset(); }
inline void voxel_generate(int radiusChunks, int seed) { VoxelWorld::Instance().GenerateTerrain(radiusChunks, seed); }
inline void voxel_set(int x, int y, int z, int blockId) { VoxelWorld::Instance().Set(x, y, z, blockId); }
inline int voxel_get(int x, int y, int z) { return VoxelWorld::Instance().Get(x, y, z); }
inline int voxel_count() { return VoxelWorld::Instance().SolidBlockCount(); }
inline int voxel_quad_count() { return VoxelWorld::Instance().QuadCount(); }
inline int voxel_greedy_quad_count() { return VoxelWorld::Instance().GreedyQuadCount(); }
inline int voxel_biome_at(int x, int z) { return VoxelWorld::Instance().BiomeAt(x, z); }
inline void voxel_set_day_light(float factor) { VoxelWorld::Instance().SetDayLight(factor); }
inline int voxel_step_water(int cx, int cz, int radius) { return VoxelWorld::Instance().StepWaterFlow(cx, cz, radius); }
inline bool voxel_save(const std::string& path) { return VoxelWorld::Instance().SaveToFile(path); }
inline bool voxel_load(const std::string& path) { return VoxelWorld::Instance().LoadFromFile(path); }
inline bool voxel_load_atlas(const std::string& path) { return VoxelWorld::Instance().LoadAtlas(path); }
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
