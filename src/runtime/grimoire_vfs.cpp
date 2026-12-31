#include "grimoire_vfs.hpp"

#include <cctype>
#include <algorithm>
#include <fstream>
#include <iterator>
#include <sstream>
#include <stdexcept>

namespace grimoire {

namespace {

constexpr char kMagic[] = "GRIMPAK1";
constexpr std::size_t kMagicSize = 8;
constexpr std::size_t kHeaderSize = 32;
constexpr std::uint32_t kSupportedVersion = 1;

std::uint32_t ReadUint32LE(const std::vector<std::uint8_t>& data, std::size_t offset) {
  return
    static_cast<std::uint32_t>(data[offset]) |
    (static_cast<std::uint32_t>(data[offset + 1]) << 8U) |
    (static_cast<std::uint32_t>(data[offset + 2]) << 16U) |
    (static_cast<std::uint32_t>(data[offset + 3]) << 24U);
}

std::uint64_t ReadUint64LE(const std::vector<std::uint8_t>& data, std::size_t offset) {
  return
    static_cast<std::uint64_t>(data[offset]) |
    (static_cast<std::uint64_t>(data[offset + 1]) << 8U) |
    (static_cast<std::uint64_t>(data[offset + 2]) << 16U) |
    (static_cast<std::uint64_t>(data[offset + 3]) << 24U) |
    (static_cast<std::uint64_t>(data[offset + 4]) << 32U) |
    (static_cast<std::uint64_t>(data[offset + 5]) << 40U) |
    (static_cast<std::uint64_t>(data[offset + 6]) << 48U) |
    (static_cast<std::uint64_t>(data[offset + 7]) << 56U);
}

void SetError(std::string* errorMessage, const std::string& message) {
  if (errorMessage != nullptr) {
    *errorMessage = message;
  }
}

}  // namespace

bool AssetBytes::IsValid() const noexcept {
  return data != nullptr;
}

std::span<const std::uint8_t> AssetBytes::AsSpan() const noexcept {
  return std::span<const std::uint8_t>(data, size);
}

const unsigned char* AssetBytes::AsUnsignedBytes() const noexcept {
  return reinterpret_cast<const unsigned char*>(data);
}

bool Vfs::Mount(const std::filesystem::path& archivePath, std::string* errorMessage) {
  Clear();

  std::ifstream input(archivePath, std::ios::binary | std::ios::ate);

  if (!input.is_open()) {
    SetError(errorMessage, "Unable to open archive: " + archivePath.string());
    return false;
  }

  const std::streamsize fileSize = input.tellg();
  if (fileSize < 0) {
    SetError(errorMessage, "Unable to determine archive size: " + archivePath.string());
    return false;
  }

  archiveBytes_.resize(static_cast<std::size_t>(fileSize));
  input.seekg(0, std::ios::beg);

  if (!input.read(reinterpret_cast<char*>(archiveBytes_.data()), fileSize)) {
    Clear();
    SetError(errorMessage, "Unable to read archive bytes: " + archivePath.string());
    return false;
  }

  if (archiveBytes_.size() < kHeaderSize) {
    Clear();
    SetError(errorMessage, "Archive is too small to contain a valid header.");
    return false;
  }

  if (!std::equal(kMagic, kMagic + kMagicSize, archiveBytes_.begin())) {
    Clear();
    SetError(errorMessage, "Archive magic mismatch. Expected a Grimoire asset pack.");
    return false;
  }

  const std::uint32_t version = ReadUint32LE(archiveBytes_, 8);
  const std::uint32_t entryCount = ReadUint32LE(archiveBytes_, 12);
  const std::uint64_t indexOffset = ReadUint64LE(archiveBytes_, 16);
  const std::uint64_t dataOffset = ReadUint64LE(archiveBytes_, 24);

  if (version != kSupportedVersion) {
    Clear();
    SetError(errorMessage, "Unsupported archive version: " + std::to_string(version));
    return false;
  }

  if (indexOffset < kHeaderSize || indexOffset > archiveBytes_.size()) {
    Clear();
    SetError(errorMessage, "Archive index offset is out of range.");
    return false;
  }

  if (dataOffset < indexOffset || dataOffset > archiveBytes_.size()) {
    Clear();
    SetError(errorMessage, "Archive data offset is out of range.");
    return false;
  }

  std::size_t cursor = static_cast<std::size_t>(indexOffset);
  entries_.reserve(entryCount);

  for (std::uint32_t index = 0; index < entryCount; ++index) {
    if (cursor + 4 > static_cast<std::size_t>(dataOffset)) {
      Clear();
      SetError(errorMessage, "Archive index was truncated while reading path length.");
      return false;
    }

    const std::uint32_t pathLength = ReadUint32LE(archiveBytes_, cursor);
    cursor += 4;

    if (cursor + pathLength + 16 > static_cast<std::size_t>(dataOffset)) {
      Clear();
      SetError(errorMessage, "Archive index was truncated while reading entry metadata.");
      return false;
    }

    const std::string path(
      reinterpret_cast<const char*>(archiveBytes_.data() + cursor),
      pathLength);
    cursor += pathLength;

    const std::uint64_t relativeOffset = ReadUint64LE(archiveBytes_, cursor);
    cursor += 8;
    const std::uint64_t size = ReadUint64LE(archiveBytes_, cursor);
    cursor += 8;

    const std::uint64_t absoluteOffset = dataOffset + relativeOffset;
    if (absoluteOffset > archiveBytes_.size() || size > archiveBytes_.size() - absoluteOffset) {
      Clear();
      SetError(errorMessage, "Archive entry points outside the data section: " + path);
      return false;
    }

    const std::string normalizedPath = NormalizePath(path);
    if (normalizedPath.empty()) {
      Clear();
      SetError(errorMessage, "Archive contains an empty asset path.");
      return false;
    }

    const auto [_, inserted] = entries_.emplace(normalizedPath, Entry{absoluteOffset, size});
    if (!inserted) {
      Clear();
      SetError(errorMessage, "Duplicate asset path in archive: " + normalizedPath);
      return false;
    }
  }

  return true;
}

void Vfs::Clear() {
  archiveBytes_.clear();
  entries_.clear();
}

bool Vfs::IsMounted() const noexcept {
  return !archiveBytes_.empty() && !entries_.empty();
}

bool Vfs::Contains(std::string_view path) const {
  return entries_.contains(NormalizePath(path));
}

AssetBytes Vfs::GetFileBytes(const std::string& path) const {
  const auto iterator = entries_.find(NormalizePath(path));

  if (iterator == entries_.end()) {
    return {};
  }

  const Entry& entry = iterator->second;
  return AssetBytes{
    archiveBytes_.data() + static_cast<std::size_t>(entry.offset),
    static_cast<std::size_t>(entry.size),
  };
}

std::vector<std::string> Vfs::ListFiles() const {
  std::vector<std::string> files;
  files.reserve(entries_.size());

  for (const auto& [path, _] : entries_) {
    files.push_back(path);
  }

  std::sort(files.begin(), files.end());
  return files;
}

std::string Vfs::NormalizePath(std::string_view path) {
  std::string normalized(path);
  std::replace(normalized.begin(), normalized.end(), '\\', '/');

  while (normalized.starts_with("./")) {
    normalized.erase(0, 2);
  }

  while (!normalized.empty() && normalized.front() == '/') {
    normalized.erase(normalized.begin());
  }

  return normalized;
}

std::string Vfs::RaylibFileTypeHint(std::string_view path) {
  const std::filesystem::path filePath(path);
  std::string extension = filePath.extension().string();
  std::transform(extension.begin(), extension.end(), extension.begin(), [](unsigned char character) {
    return static_cast<char>(std::tolower(character));
  });
  return extension;
}

}  // namespace grimoire
