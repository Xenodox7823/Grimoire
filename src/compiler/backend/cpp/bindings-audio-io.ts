import {
  AUDIO_BUS_TYPE,
  BOOLEAN_TYPE,
  FILE_TEXT_TYPE,
  FLOAT_TYPE,
  INT_TYPE,
  JSON_VALUE_TYPE,
  MUSIC_TYPE,
  SOUND_TYPE,
  STRING_TYPE,
  UNKNOWN_TYPE,
  VOID_TYPE,
} from "../../analysis/types";
import {
  createNativeBinding,
  emitCStringArgument,
  registerBinding,
  type NativeBindingHandler,
} from "./bindings-helpers";

export function registerAudioIoBindings(bindings: Map<string, NativeBindingHandler[]>): void {
  registerBinding(
    bindings,
    ["initAudio"],
    createNativeBinding([], VOID_TYPE, () => "InitAudioDevice()"),
  );
  registerBinding(
    bindings,
    ["loadSound"],
    createNativeBinding(
      [STRING_TYPE],
      SOUND_TYPE,
      (args) => `LoadSound(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["playSound"],
    createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `PlaySound(${args[0] ?? "Sound{}"})`),
  );
  registerBinding(
    bindings,
    ["playSoundMulti", "PlaySoundMulti"],
    createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `PlaySound(${args[0] ?? "Sound{}"})`),
  );
  registerBinding(
    bindings,
    ["unloadSound", "UnloadSound"],
    createNativeBinding([SOUND_TYPE], VOID_TYPE, (args) => `UnloadSound(${args[0] ?? "Sound{}"})`),
  );
  registerBinding(
    bindings,
    ["createAudioBus", "CreateAudioBus"],
    createNativeBinding([], AUDIO_BUS_TYPE, () => "grimoire::AudioBus{}"),
  );
  registerBinding(
    bindings,
    ["setAudioBusVolume", "SetAudioBusVolume"],
    createNativeBinding(
      [AUDIO_BUS_TYPE, FLOAT_TYPE],
      VOID_TYPE,
      (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).volume = (float)${args[1] ?? "1.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setAudioBusPitch", "SetAudioBusPitch"],
    createNativeBinding(
      [AUDIO_BUS_TYPE, FLOAT_TYPE],
      VOID_TYPE,
      (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).pitch = (float)${args[1] ?? "1.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["setAudioBusPan", "SetAudioBusPan"],
    createNativeBinding(
      [AUDIO_BUS_TYPE, FLOAT_TYPE],
      VOID_TYPE,
      (args) => `((${args[0] ?? "grimoire::AudioBus{}"}).pan = (float)${args[1] ?? "0.5"})`,
    ),
  );
  registerBinding(
    bindings,
    ["playSoundBus", "PlaySoundBus"],
    createNativeBinding(
      [AUDIO_BUS_TYPE, SOUND_TYPE],
      VOID_TYPE,
      (args) => `grimoire::play_sound_bus(${args[0] ?? "grimoire::AudioBus{}"}, ${args[1] ?? "Sound{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["isGamepadAvailable", "IsGamepadAvailable"],
    createNativeBinding(
      [INT_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsGamepadAvailable((int)${args[0] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["getGamepadAxisMovement", "GetGamepadAxisMovement"],
    createNativeBinding(
      [INT_TYPE, INT_TYPE],
      FLOAT_TYPE,
      (args) => `GetGamepadAxisMovement((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["isGamepadButtonPressed", "IsGamepadButtonPressed"],
    createNativeBinding(
      [INT_TYPE, INT_TYPE],
      BOOLEAN_TYPE,
      (args) => `IsGamepadButtonPressed((int)${args[0] ?? "0"}, (int)${args[1] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadMusicStream", "LoadMusicStream"],
    createNativeBinding(
      [STRING_TYPE],
      MUSIC_TYPE,
      (args) => `LoadMusicStream(${emitCStringArgument(args[0] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["playMusicStream", "PlayMusicStream"],
    createNativeBinding([MUSIC_TYPE], VOID_TYPE, (args) => `PlayMusicStream(${args[0] ?? "Music{}"})`),
  );
  registerBinding(
    bindings,
    ["updateMusicStream", "UpdateMusicStream"],
    createNativeBinding([MUSIC_TYPE], VOID_TYPE, (args) => `UpdateMusicStream(${args[0] ?? "Music{}"})`),
  );
  registerBinding(
    bindings,
    ["setMusicVolume", "SetMusicVolume"],
    createNativeBinding(
      [MUSIC_TYPE, FLOAT_TYPE],
      VOID_TYPE,
      (args) => `SetMusicVolume(${args[0] ?? "Music{}"}, ${args[1] ?? "1.0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadMusicStream", "UnloadMusicStream"],
    createNativeBinding(
      [MUSIC_TYPE],
      VOID_TYPE,
      (args) => `UnloadMusicStream(${args[0] ?? "Music{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadFileText", "LoadFileText"],
    createNativeBinding(
      [STRING_TYPE],
      FILE_TEXT_TYPE,
      (args) => `grimoire::FileTextBuffer{::LoadFileText(${emitCStringArgument(args[0] ?? "\"\"")})}`,
    ),
  );
  registerBinding(
    bindings,
    ["unloadFileText", "UnloadFileText"],
    createNativeBinding(
      [FILE_TEXT_TYPE],
      VOID_TYPE,
      (args) => `grimoire::unload_file_text(${args[0] ?? "grimoire::FileTextBuffer{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["fileTextToString"],
    createNativeBinding(
      [FILE_TEXT_TYPE],
      STRING_TYPE,
      (args) => `grimoire::file_text_to_string(${args[0] ?? "grimoire::FileTextBuffer{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["loadText"],
    createNativeBinding(
      [STRING_TYPE],
      STRING_TYPE,
      (args) =>
        `([&]() { char* __grimText = LoadFileText(${emitCStringArgument(args[0] ?? "\"\"")}); std::string __grimValue = __grimText != nullptr ? __grimText : ""; if (__grimText != nullptr) { UnloadFileText(__grimText); } return __grimValue; }())`,
    ),
  );
  registerBinding(
    bindings,
    ["saveText"],
    createNativeBinding(
      [STRING_TYPE, STRING_TYPE],
      BOOLEAN_TYPE,
      (args) =>
        `SaveFileText(${emitCStringArgument(args[0] ?? "\"\"")}, const_cast<char*>(${emitCStringArgument(args[1] ?? "\"\"")}))`,
    ),
  );
  registerBinding(
    bindings,
    ["parseJson"],
    createNativeBinding(
      [STRING_TYPE],
      JSON_VALUE_TYPE,
      (args) => `grimoire::parse_json(${args[0] ?? "\"{}\""})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonGet"],
    createNativeBinding(
      [JSON_VALUE_TYPE, STRING_TYPE],
      JSON_VALUE_TYPE,
      (args) => `grimoire::json_get(${args[0] ?? "grimoire::JsonValue{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonAt"],
    createNativeBinding(
      [JSON_VALUE_TYPE, INT_TYPE],
      JSON_VALUE_TYPE,
      (args) => `grimoire::json_at(${args[0] ?? "grimoire::JsonValue{}"}, (int)${args[1] ?? "0"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonHas"],
    createNativeBinding(
      [JSON_VALUE_TYPE, STRING_TYPE],
      BOOLEAN_TYPE,
      (args) => `grimoire::json_has(${args[0] ?? "grimoire::JsonValue{}"}, ${emitCStringArgument(args[1] ?? "\"\"")})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonSize"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      INT_TYPE,
      (args) => `grimoire::json_size(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonKind"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      STRING_TYPE,
      (args) => `grimoire::json_kind(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonString"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      STRING_TYPE,
      (args) => `grimoire::json_string(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonFloat"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      FLOAT_TYPE,
      (args) => `grimoire::json_float(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonInt"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      INT_TYPE,
      (args) => `grimoire::json_int(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );
  registerBinding(
    bindings,
    ["jsonBool"],
    createNativeBinding(
      [JSON_VALUE_TYPE],
      BOOLEAN_TYPE,
      (args) => `grimoire::json_bool(${args[0] ?? "grimoire::JsonValue{}"})`,
    ),
  );

  registerBinding(
    bindings,
    ["toString"],
    createNativeBinding(
      [UNKNOWN_TYPE],
      STRING_TYPE,
      (args) => `grimoire::to_string(${args[0] ?? "0"})`,
    ),
  );
}
