import { UNKNOWN_TYPE, isAssignable, type GrimoireType } from "../../analysis/types";
import { type NativeBindingHandler } from "./bindings-helpers";
import { registerAudioIoBindings } from "./bindings-audio-io";
import { registerCoreBindings } from "./bindings-core";
import { registerGraphicsBindings } from "./bindings-graphics";

export { type NativeBindingHandler } from "./bindings-helpers";

const bindings = new Map<string, NativeBindingHandler[]>();

registerCoreBindings(bindings);
registerGraphicsBindings(bindings);
registerAudioIoBindings(bindings);

export function getNativeBindings(name: string): readonly NativeBindingHandler[] {
  return bindings.get(name) ?? [];
}

export function resolveNativeBinding(
  name: string,
  argumentTypes: readonly GrimoireType[] = [],
): NativeBindingHandler | undefined {
  const overloads = getNativeBindings(name);

  if (overloads.length === 0) {
    return undefined;
  }

  if (argumentTypes.length === 0) {
    return overloads[0];
  }

  let bestBinding: NativeBindingHandler | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const binding of overloads) {
    if (binding.parameterTypes.length !== argumentTypes.length) {
      continue;
    }

    let score = 0;
    let matches = true;

    for (let index = 0; index < binding.parameterTypes.length; index += 1) {
      const parameterType = binding.parameterTypes[index];
      const argumentType = argumentTypes[index];

      if (parameterType === undefined || argumentType === undefined) {
        matches = false;
        break;
      }

      if (!isAssignable(parameterType, argumentType)) {
        matches = false;
        break;
      }

      score += parameterType === argumentType ? 4 : parameterType === UNKNOWN_TYPE ? 1 : 2;
    }

    if (matches && score > bestScore) {
      bestBinding = binding;
      bestScore = score;
    }
  }

  return bestBinding ?? overloads[0];
}

export const NATIVE_FUNCTIONS = bindings as ReadonlyMap<string, readonly NativeBindingHandler[]>;
