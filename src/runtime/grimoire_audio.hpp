#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <map>
#include <tuple>
#include <vector>

#include "raylib.h"

namespace grimoire {

// Procedural waveform-swept SFX synthesizer built on Raylib's Wave -> Sound API.
// Zero external .wav files required; sounds are cached with a small 4-voice alias
// pool so overlapping lasers, chimes, and explosions layer cleanly without clipping.
class SynthEngine {
 public:
  static constexpr int kSampleRate = 22050;
  static constexpr int kMaxCachedSounds = 64;
  static constexpr int kVoicesPerSound = 4;

  static SynthEngine& Instance() {
    static SynthEngine engine;
    return engine;
  }

  void Play(float freqStart, float freqEnd, float duration, float volume, int waveKind) {
    if (!IsAudioDeviceReady()) {
      return;
    }

    const float clampedDur = std::clamp(duration, 0.02f, 2.0f);
    const float clampedVol = std::clamp(volume, 0.0f, 1.0f);
    const float clampedF0 = std::clamp(freqStart, 20.0f, 6000.0f);
    const float clampedF1 = std::clamp(freqEnd, 20.0f, 6000.0f);
    const int clampedWave = std::clamp(waveKind, 0, 4);

    // Quantize key so repeated calls reuse the cached Wave/Sound instead of reallocating.
    const auto key = std::make_tuple(
        static_cast<int>(clampedF0 / 5.0f),
        static_cast<int>(clampedF1 / 5.0f),
        static_cast<int>(clampedDur * 50.0f),
        clampedWave);

    auto it = cache_.find(key);
    if (it == cache_.end()) {
      if (cache_.size() >= kMaxCachedSounds) {
        UnloadOldest();
      }
      CachedSound entry = BuildSound(clampedF0, clampedF1, clampedDur, clampedWave);
      if (entry.base.frameCount == 0) {
        return;
      }
      it = cache_.emplace(key, entry).first;
    }

    CachedSound& entry = it->second;
    Sound voice = entry.voices[static_cast<std::size_t>(entry.nextVoice)];
    entry.nextVoice = (entry.nextVoice + 1) % kVoicesPerSound;
    SetSoundVolume(voice, clampedVol);
    PlaySound(voice);
  }

  ~SynthEngine() {
    for (auto& [_, entry] : cache_) {
      for (int i = 0; i < kVoicesPerSound; ++i) {
        UnloadSoundAlias(entry.voices[static_cast<std::size_t>(i)]);
      }
      UnloadSound(entry.base);
    }
    cache_.clear();
  }

 private:
  using Key = std::tuple<int, int, int, int>;

  struct CachedSound {
    Sound base{};
    std::array<Sound, kVoicesPerSound> voices{};
    int nextVoice{0};
  };

  std::map<Key, CachedSound> cache_{};

  void UnloadOldest() {
    auto it = cache_.begin();
    if (it == cache_.end()) {
      return;
    }
    for (int i = 0; i < kVoicesPerSound; ++i) {
      UnloadSoundAlias(it->second.voices[static_cast<std::size_t>(i)]);
    }
    UnloadSound(it->second.base);
    cache_.erase(it);
  }

  static float SampleWave(int waveKind, float phase, std::uint32_t& rng) {
    switch (waveKind) {
      case 1:  // Square
        return phase < 0.5f ? 0.65f : -0.65f;
      case 2:  // Saw
        return (phase * 2.0f - 1.0f) * 0.7f;
      case 3:  // Triangle
        return 1.0f - 4.0f * std::fabs(phase - 0.5f);
      case 4: {  // Filtered white noise
        rng = rng * 1664525u + 1013904223u;
        const float raw = static_cast<float>((rng >> 8) & 0xFFFFu) / 32768.0f - 1.0f;
        return raw * 0.85f;
      }
      default:  // Sine
        return std::sin(phase * 6.28318530718f);
    }
  }

  static CachedSound BuildSound(float f0, float f1, float duration, int waveKind) {
    const int sampleCount = std::max(64, static_cast<int>(static_cast<float>(kSampleRate) * duration));
    std::vector<std::int16_t> samples(static_cast<std::size_t>(sampleCount));

    float phase = 0.0f;
    std::uint32_t rng = 0x1337BEEFu;
    const float invSamples = 1.0f / static_cast<float>(sampleCount);
    const int attackSamples = std::min(sampleCount / 6, static_cast<int>(kSampleRate * 0.004f));

    for (int i = 0; i < sampleCount; ++i) {
      const float t = static_cast<float>(i) * invSamples;
      const float freq = f0 + (f1 - f0) * t;
      phase += freq / static_cast<float>(kSampleRate);
      phase -= std::floor(phase);

      float env = 1.0f - t;
      env = env * env;
      if (i < attackSamples && attackSamples > 0) {
        env *= static_cast<float>(i) / static_cast<float>(attackSamples);
      }

      const float sample = std::clamp(SampleWave(waveKind, phase, rng) * env, -1.0f, 1.0f);
      samples[static_cast<std::size_t>(i)] = static_cast<std::int16_t>(sample * 28000.0f);
    }

    Wave wave{};
    wave.frameCount = static_cast<unsigned int>(sampleCount);
    wave.sampleRate = static_cast<unsigned int>(kSampleRate);
    wave.sampleSize = 16;
    wave.channels = 1;
    wave.data = samples.data();

    CachedSound entry{};
    entry.base = LoadSoundFromWave(wave);
    for (int i = 0; i < kVoicesPerSound; ++i) {
      entry.voices[static_cast<std::size_t>(i)] = LoadSoundAlias(entry.base);
    }
    return entry;
  }
};

inline void play_synth(float freqStart, float freqEnd, float duration, float volume, int waveKind) {
  SynthEngine::Instance().Play(freqStart, freqEnd, duration, volume, waveKind);
}

}  // namespace grimoire
