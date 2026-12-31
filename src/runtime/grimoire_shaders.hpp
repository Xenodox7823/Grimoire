#pragma once

#include "raylib.h"

namespace grimoire {

// Built-in GLSL 330 bloom + subtle vignette post-process shader compiled
// directly from memory so games need zero external .vs/.fs shader files.
inline Shader load_bloom_shader() {
  static constexpr const char* kBloomFragment = R"glsl(
#version 330
in vec2 fragTexCoord;
in vec4 fragColor;
uniform sampler2D texture0;
out vec4 finalColor;

void main() {
    vec2 texSize = vec2(textureSize(texture0, 0));
    vec2 texel = 1.0 / max(texSize, vec2(1.0));
    vec3 base = texture(texture0, fragTexCoord).rgb;

    vec3 bloom = vec3(0.0);
    float weights[3] = float[](0.227027, 0.316216, 0.070270);
    for (int x = -2; x <= 2; x++) {
        for (int y = -2; y <= 2; y++) {
            vec3 sampleRgb = texture(texture0, fragTexCoord + vec2(float(x), float(y)) * texel * 2.5).rgb;
            float luma = dot(sampleRgb, vec3(0.2126, 0.7152, 0.0722));
            if (luma > 0.55) {
                float w = weights[abs(x) % 3] * weights[abs(y) % 3];
                bloom += sampleRgb * w;
            }
        }
    }

    vec2 centered = fragTexCoord * 2.0 - 1.0;
    float vignette = 1.0 - smoothstep(0.65, 1.55, dot(centered, centered));
    vec3 color = (base + bloom * 0.85) * mix(0.76, 1.0, vignette);
    finalColor = vec4(color, 1.0) * fragColor;
}
)glsl";

  return LoadShaderFromMemory(nullptr, kBloomFragment);
}

}  // namespace grimoire
