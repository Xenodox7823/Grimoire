import {
  BOOLEAN_TYPE,
  BOUNDING_BOX_TYPE,
  CAMERA2D_TYPE,
  CAMERA3D_TYPE,
  FLOAT_TYPE,
  FONT_TYPE,
  INT_TYPE,
  LIGHT_TYPE,
  MATERIAL_TYPE,
  MATRIX4X4_TYPE,
  MODEL_TYPE,
  RAY_COLLISION_TYPE,
  RAY_TYPE,
  RECTANGLE_TYPE,
  RENDER_TEXTURE_TYPE,
  SHADER_TYPE,
  SPRITE_TYPE,
  STRING_TYPE,
  UNKNOWN_TYPE,
  VECTOR2_TYPE,
  VECTOR3_TYPE,
  VOID_TYPE,
} from "../../analysis/types";
import {
  FLOAT_ARRAY_TYPE,
  createNativeBinding,
  emitCStringArgument,
  emitRaylibColorArgument,
  emitVector3Argument,
  registerBinding,
  type NativeBindingHandler,
} from "./bindings-helpers";

export function registerGraphicsBindings(bindings: Map<string, NativeBindingHandler[]>): void {
  registerBinding(
    bindings,
    ["drawText"],
    createNativeBinding(
      [STRING_TYPE, INT_TYPE, INT_TYPE, INT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawText(${emitCStringArgument(args[0] ?? "\"\"")}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, (int)${args[3] ?? "16"}, ${emitRaylibColorArgument(args[4] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["loadTexture", "LoadTexture"],
    createNativeBinding(
      [STRING_TYPE],
      SPRITE_TYPE,
      (args) => `LoadTexture(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadRenderTexture", "LoadRenderTexture"],
    createNativeBinding(
      [INT_TYPE, INT_TYPE],
      RENDER_TEXTURE_TYPE,
      (args) => `LoadRenderTexture((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["beginTextureMode", "BeginTextureMode"],
    createNativeBinding(
      [RENDER_TEXTURE_TYPE],
      VOID_TYPE,
      (args) => `BeginTextureMode(${args[0] ?? "RenderTexture2D{}"})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["endTextureMode", "EndTextureMode"],
    createNativeBinding([], VOID_TYPE, () => "EndTextureMode()", { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["drawTexture", "DrawTexture"],
    createNativeBinding(
      [SPRITE_TYPE, INT_TYPE, INT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawTexture(${args[0] ?? "Texture2D{}"}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawTextureRec", "DrawTextureRec"],
    createNativeBinding(
      [SPRITE_TYPE, RECTANGLE_TYPE, VECTOR2_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawTextureRec(${args[0] ?? "Texture2D{}"}, ${args[1] ?? "Rectangle{}"}, ${args[2] ?? "Vector2{}"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawTexturePro", "DrawTexturePro"],
    createNativeBinding(
      [SPRITE_TYPE, RECTANGLE_TYPE, RECTANGLE_TYPE, VECTOR2_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawTexturePro(${args[0] ?? "Texture2D{}"}, ${args[1] ?? "Rectangle{}"}, ${args[2] ?? "Rectangle{}"}, ${args[3] ?? "Vector2{}"}, ${args[4] ?? "0.0"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["unloadTexture", "UnloadTexture"],
    createNativeBinding([SPRITE_TYPE], VOID_TYPE, (args) => `UnloadTexture(${args[0] ?? "Texture2D{}"})`),
  );
  registerBinding(
    bindings,
    ["unloadRenderTexture", "UnloadRenderTexture"],
    createNativeBinding(
      [RENDER_TEXTURE_TYPE],
      VOID_TYPE,
      (args) => `UnloadRenderTexture(${args[0] ?? "RenderTexture2D{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadModel", "LoadModel"],
    createNativeBinding(
      [STRING_TYPE],
      MODEL_TYPE,
      (args) => `LoadModel(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadModel", "UnloadModel"],
    createNativeBinding([MODEL_TYPE], VOID_TYPE, (args) => `UnloadModel(${args[0] ?? "Model{}"})`),
  );
  registerBinding(
    bindings,
    ["loadMaterial", "LoadMaterial"],
    createNativeBinding(
      [STRING_TYPE],
      MATERIAL_TYPE,
      (args) => `grimoire::load_material(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadMaterial", "UnloadMaterial"],
    createNativeBinding(
      [MATERIAL_TYPE],
      VOID_TYPE,
      (args) => `UnloadMaterial(${args[0] ?? "Material{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["drawModel", "DrawModel"],
    createNativeBinding(
      [MODEL_TYPE, VECTOR3_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawModel(${args[0] ?? "Model{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "1.0"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawModelEx", "DrawModelEx"],
    createNativeBinding(
      [MODEL_TYPE, VECTOR3_TYPE, VECTOR3_TYPE, FLOAT_TYPE, VECTOR3_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawModelEx(${args[0] ?? "Model{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "Vector3{}"}, ${args[3] ?? "0.0"}, ${args[4] ?? "Vector3{}"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["beginMode2D", "BeginMode2D"],
    createNativeBinding([CAMERA2D_TYPE], VOID_TYPE, (args) => `BeginMode2D(${args[0] ?? "Camera2D{}"})`, { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["endMode2D", "EndMode2D"],
    createNativeBinding([], VOID_TYPE, () => "EndMode2D()", { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["beginMode3D", "BeginMode3D"],
    createNativeBinding([CAMERA3D_TYPE], VOID_TYPE, (args) => `BeginMode3D(${args[0] ?? "Camera3D{}"})`, { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["endMode3D", "EndMode3D"],
    createNativeBinding([], VOID_TYPE, () => "EndMode3D()", { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["loadShader", "LoadShader"],
    createNativeBinding(
      [STRING_TYPE, STRING_TYPE],
      SHADER_TYPE,
      (args) =>
        `LoadShader(${emitCStringArgument(args[0] ?? "\"\"")}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadShader", "UnloadShader"],
    createNativeBinding([SHADER_TYPE], VOID_TYPE, (args) => `UnloadShader(${args[0] ?? "Shader{}"})`),
  );
  registerBinding(
    bindings,
    ["beginShaderMode", "BeginShaderMode"],
    createNativeBinding([SHADER_TYPE], VOID_TYPE, (args) => `BeginShaderMode(${args[0] ?? "Shader{}"})`, { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["endShaderMode", "EndShaderMode"],
    createNativeBinding([], VOID_TYPE, () => "EndShaderMode()", { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["getShaderLocation", "GetShaderLocation"],
    createNativeBinding(
      [SHADER_TYPE, STRING_TYPE],
      INT_TYPE,
      (args) => `GetShaderLocation(${args[0] ?? "Shader{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["setShaderValue", "SetShaderValue"],
    createNativeBinding(
      [SHADER_TYPE, INT_TYPE, FLOAT_ARRAY_TYPE, INT_TYPE],
      VOID_TYPE,
      (args) =>
        `SetShaderValue(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, (${args[2] ?? "std::vector<float>{}"}).data(), (int)${args[3] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setShaderValueMatrix", "SetShaderValueMatrix"],
    createNativeBinding(
      [SHADER_TYPE, INT_TYPE, MATRIX4X4_TYPE],
      VOID_TYPE,
      (args) =>
        `SetShaderValueMatrix(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, ${args[2] ?? "MatrixIdentity()"})`,
    ),
  );
  registerBinding(
    bindings,
    ["SetLight"],
    createNativeBinding(
      [SHADER_TYPE, INT_TYPE, INT_TYPE, VECTOR3_TYPE, VECTOR3_TYPE, UNKNOWN_TYPE],
      LIGHT_TYPE,
      (args) =>
        `grimoire::create_light(${args[0] ?? "Shader{}"}, (int)${args[1] ?? "0"}, (int)${args[2] ?? "0"}, ${args[3] ?? "Vector3{}"}, ${args[4] ?? "Vector3{}"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["SetLight"],
    createNativeBinding(
      [SHADER_TYPE, LIGHT_TYPE],
      VOID_TYPE,
      (args) => `grimoire::update_light(${args[0] ?? "Shader{}"}, ${args[1] ?? "grimoire::Light{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setMaterialTexture"],
    createNativeBinding(
      [MATERIAL_TYPE, INT_TYPE, SPRITE_TYPE],
      VOID_TYPE,
      (args) =>
        `SetMaterialTexture(&(${args[0] ?? "Material{}"}), (int)${args[1] ?? "0"}, ${args[2] ?? "Texture2D{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setMaterialShader"],
    createNativeBinding(
      [MATERIAL_TYPE, SHADER_TYPE],
      VOID_TYPE,
      (args) => `((${args[0] ?? "Material{}"}).shader = ${args[1] ?? "Shader{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setModelMaterialTexture"],
    createNativeBinding(
      [MODEL_TYPE, INT_TYPE, INT_TYPE, SPRITE_TYPE],
      VOID_TYPE,
      (args) =>
        `((${args[0] ?? "Model{}"}).materials[(int)${args[1] ?? "0"}].maps[(int)${args[2] ?? "0"}].texture = ${args[3] ?? "Texture2D{}"})`,
    ),
  );

  registerBinding(
    bindings,
    ["CheckCollision"],
    createNativeBinding(
      [RECTANGLE_TYPE, RECTANGLE_TYPE],
      BOOLEAN_TYPE,
      (args) => `CheckCollisionRecs(${args[0] ?? "Rectangle{}"}, ${args[1] ?? "Rectangle{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["checkCollisionRecs", "CheckCollisionRecs"],
    createNativeBinding(
      [RECTANGLE_TYPE, RECTANGLE_TYPE],
      BOOLEAN_TYPE,
      (args) => `CheckCollisionRecs(${args[0] ?? "Rectangle{}"}, ${args[1] ?? "Rectangle{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["CircleOverlap"],
    createNativeBinding(
      [VECTOR2_TYPE, FLOAT_TYPE, VECTOR2_TYPE, FLOAT_TYPE],
      BOOLEAN_TYPE,
      (args) =>
        `CheckCollisionCircles(${args[0] ?? "Vector2{}"}, ${args[1] ?? "0.0"}, ${args[2] ?? "Vector2{}"}, ${args[3] ?? "0.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["checkCollisionCircles", "CheckCollisionCircles"],
    createNativeBinding(
      [VECTOR2_TYPE, FLOAT_TYPE, VECTOR2_TYPE, FLOAT_TYPE],
      BOOLEAN_TYPE,
      (args) =>
        `CheckCollisionCircles(${args[0] ?? "Vector2{}"}, ${args[1] ?? "0.0"}, ${args[2] ?? "Vector2{}"}, ${args[3] ?? "0.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["CheckCollision"],
    createNativeBinding(
      [BOUNDING_BOX_TYPE, BOUNDING_BOX_TYPE],
      BOOLEAN_TYPE,
      (args) => `CheckCollisionBoxes(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "BoundingBox{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["checkCollisionBoxes", "CheckCollisionBoxes"],
    createNativeBinding(
      [BOUNDING_BOX_TYPE, BOUNDING_BOX_TYPE],
      BOOLEAN_TYPE,
      (args) => `CheckCollisionBoxes(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "BoundingBox{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["checkCollisionBoxSphere", "CheckCollisionBoxSphere"],
    createNativeBinding(
      [BOUNDING_BOX_TYPE, VECTOR3_TYPE, FLOAT_TYPE],
      BOOLEAN_TYPE,
      (args) =>
        `CheckCollisionBoxSphere(${args[0] ?? "BoundingBox{}"}, ${args[1] ?? "Vector3{}"}, ${args[2] ?? "0.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["getMouseRay", "GetMouseRay"],
    createNativeBinding(
      [VECTOR2_TYPE, CAMERA3D_TYPE],
      RAY_TYPE,
      (args) => `GetMouseRay(${args[0] ?? "Vector2{}"}, ${args[1] ?? "Camera3D{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["Raycast3D"],
    createNativeBinding(
      [RAY_TYPE, BOUNDING_BOX_TYPE],
      RAY_COLLISION_TYPE,
      (args) =>
        `GetRayCollisionBox(${args[0] ?? "Ray{}"}, ${args[1] ?? "BoundingBox{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["getRayCollisionBox", "GetRayCollisionBox"],
    createNativeBinding(
      [RAY_TYPE, BOUNDING_BOX_TYPE],
      RAY_COLLISION_TYPE,
      (args) =>
        `GetRayCollisionBox(${args[0] ?? "Ray{}"}, ${args[1] ?? "BoundingBox{}"})`,
    ),
  );

  registerBinding(
    bindings,
    ["drawCube"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawCube(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.0"}, (float)${args[4] ?? "0.0"}, (float)${args[5] ?? "0.0"}, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawSphere"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawSphere(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.0"}, ${emitRaylibColorArgument(args[4] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawCubeWires"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawCubeWires(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.0"}, (float)${args[4] ?? "0.0"}, (float)${args[5] ?? "0.0"}, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawGrid"],
    createNativeBinding(
      [INT_TYPE, FLOAT_TYPE],
      VOID_TYPE,
      (args) => `DrawGrid((int)${args[0] ?? "10"}, (float)${args[1] ?? "1.0"})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawPlane"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR2_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawPlane(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector2{}"}, ${emitRaylibColorArgument(args[2] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawLine3D"],
    createNativeBinding(
      [VECTOR3_TYPE, VECTOR3_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawLine3D(${args[0] ?? "Vector3{}"}, ${args[1] ?? "Vector3{}"}, ${emitRaylibColorArgument(args[2] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawCylinder"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, INT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawCylinder(${emitVector3Argument(args[0] ?? "0.0", args[1] ?? "0.0", args[2] ?? "0.0")}, (float)${args[3] ?? "0.5"}, (float)${args[4] ?? "0.5"}, (float)${args[5] ?? "1.0"}, (int)${args[6] ?? "12"}, ${emitRaylibColorArgument(args[7] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["beginBlendMode"],
    createNativeBinding(
      [INT_TYPE],
      VOID_TYPE,
      (args) => `BeginBlendMode((int)${args[0] ?? "0"})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["endBlendMode"],
    createNativeBinding([], VOID_TYPE, () => "EndBlendMode()", { preferredPhase: "frame" }),
  );
  registerBinding(
    bindings,
    ["drawLine"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawLineEx(Vector2{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}}, Vector2{(float)${args[2] ?? "0.0"}, (float)${args[3] ?? "0.0"}}, (float)${args[4] ?? "1.0"}, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawCircleLines"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawCircleLines((int)${args[0] ?? "0.0"}, (int)${args[1] ?? "0.0"}, (float)${args[2] ?? "0.0"}, ${emitRaylibColorArgument(args[3] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawRing"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawRing(Vector2{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}}, (float)${args[2] ?? "0.0"}, (float)${args[3] ?? "10.0"}, (float)${args[4] ?? "0.0"}, (float)${args[5] ?? "360.0"}, 36, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawGradientV"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawRectangleGradientV((int)${args[0] ?? "0.0"}, (int)${args[1] ?? "0.0"}, (int)${args[2] ?? "0.0"}, (int)${args[3] ?? "0.0"}, ${emitRaylibColorArgument(args[4] ?? "\"BLACK\"")}, ${emitRaylibColorArgument(args[5] ?? "\"BLACK\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawRectRounded"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawRectangleRounded(Rectangle{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}, (float)${args[2] ?? "0.0"}, (float)${args[3] ?? "0.0"}}, (float)${args[4] ?? "0.2"}, 8, ${emitRaylibColorArgument(args[5] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawRectLines"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawRectangleLines((int)${args[0] ?? "0.0"}, (int)${args[1] ?? "0.0"}, (int)${args[2] ?? "0.0"}, (int)${args[3] ?? "0.0"}, ${emitRaylibColorArgument(args[4] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawTriangle"],
    createNativeBinding(
      [FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawTriangle(Vector2{(float)${args[0] ?? "0.0"}, (float)${args[1] ?? "0.0"}}, Vector2{(float)${args[2] ?? "0.0"}, (float)${args[3] ?? "0.0"}}, Vector2{(float)${args[4] ?? "0.0"}, (float)${args[5] ?? "0.0"}}, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["drawFPS"],
    createNativeBinding(
      [INT_TYPE, INT_TYPE],
      VOID_TYPE,
      (args) => `DrawFPS((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
      { preferredPhase: "frame" },
    ),
  );
  registerBinding(
    bindings,
    ["loadShaderFromMemory"],
    createNativeBinding(
      [STRING_TYPE, STRING_TYPE],
      SHADER_TYPE,
      (args) => {
        const vs = args[0] ?? "\"\"";
        const fs = args[1] ?? "\"\"";
        const vsExpr = vs === "\"\"" ? "nullptr" : emitCStringArgument(vs);
        const fsExpr = fs === "\"\"" ? "nullptr" : emitCStringArgument(fs);
        return `LoadShaderFromMemory(${vsExpr}, ${fsExpr})`;
      },
    ),
  );
  registerBinding(
    bindings,
    ["loadBloomShader"],
    createNativeBinding([], SHADER_TYPE, () => "grimoire::load_bloom_shader()", {
      requiredIncludes: ['"grimoire_shaders.hpp"'],
    }),
  );
  registerBinding(
    bindings,
    ["loadFont"],
    createNativeBinding(
      [STRING_TYPE],
      FONT_TYPE,
      (args) => `LoadFont(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadFontEx"],
    createNativeBinding(
      [STRING_TYPE, INT_TYPE],
      FONT_TYPE,
      (args) => `LoadFontEx(${emitCStringArgument(args[0] ?? "\"\"")}, (int)${args[1] ?? "32"}, nullptr, 0)`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadFont"],
    createNativeBinding([FONT_TYPE], VOID_TYPE, (args) => `UnloadFont(${args[0] ?? "Font{}"})`),
  );
  registerBinding(
    bindings,
    ["drawTextEx"],
    createNativeBinding(
      [FONT_TYPE, STRING_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, FLOAT_TYPE, UNKNOWN_TYPE],
      VOID_TYPE,
      (args) =>
        `DrawTextEx(${args[0] ?? "Font{}"}, ${emitCStringArgument(args[1] ?? "\"\"")}, Vector2{(float)${args[2] ?? "0.0"}, (float)${args[3] ?? "0.0"}}, (float)${args[4] ?? "20.0"}, (float)${args[5] ?? "1.0"}, ${emitRaylibColorArgument(args[6] ?? "\"WHITE\"")})`,
      { preferredPhase: "frame" },
    ),
  );
}
