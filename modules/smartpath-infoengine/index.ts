// SmartPath Apps — confidential. Expo entry point. Lazy: nothing touches the native module until getInfoEngine()
// is called, and a missing module (no native build, unsupported ABI) yields an engine whose isAvailable() is false.
import { requireOptionalNativeModule } from 'expo-modules-core';
import { createInfoEngine, type NativeInvoker } from './src/engine';
import type { InfoEngine } from './src/infoengine';

export { createInfoEngine, fromBase64, InfoEngineError, toBase64, type NativeInvoker } from './src/engine';

let cached: InfoEngine | undefined;

export function isInfoEngineModuleLinked(): boolean {
  return requireOptionalNativeModule<NativeInvoker>('SmartPathInfoEngine') != null;
}

export function getInfoEngine(): InfoEngine {
  if (cached === undefined) cached = createInfoEngine(requireOptionalNativeModule<NativeInvoker>('SmartPathInfoEngine'));
  return cached;
}
