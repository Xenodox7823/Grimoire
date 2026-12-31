#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <span>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace grimoire {

struct AssetBytes {
  const std::uint8_t* data{nullptr};
  std::size_t size{0};

  [[nodiscard]] bool IsValid() const noexcept;
  [[nodiscard]] std::span<const std::uint8_t> AsSpan() const noexcept;
  [[nodiscard]] const unsigned char* AsUnsignedBytes() const noexcept;
};

class Vfs {
 public:
  Vfs() = default;

  bool Mount(const std::filesystem::path& archivePath, std::string* errorMessage = nullptr);
  void Clear();

  [[nodiscard]] bool IsMounted() const noexcept;
  [[nodiscard]] bool Contains(std::string_view path) const;
  [[nodiscard]] AssetBytes GetFileBytes(const std::string& path) const;
  [[nodiscard]] std::vector<std::string> ListFiles() const;

  static std::string NormalizePath(std::string_view path);
  static std::string RaylibFileTypeHint(std::string_view path);

 private:
  struct Entry {
    std::uint64_t offset{0};
    std::uint64_t size{0};
  };

  std::vector<std::uint8_t> archiveBytes_{};
  std::unordered_map<std::string, Entry> entries_{};
};

}  // namespace grimoire
