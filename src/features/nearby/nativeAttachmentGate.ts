// Direct, peer-bound transfers only. Production keeps the existing explicit build gate.
export function attachmentBuildEnabled(explicit: string | undefined, packageId?: string): boolean {
  return explicit === '1' || (explicit === undefined && packageId === 'com.smartpathapps.umrahoffline.qa');
}

function enabled(): boolean {
  const explicit = process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS;
  if (explicit !== undefined) return explicit === '1';
  try {
    const constants = require('expo-constants').default;
    return attachmentBuildEnabled(explicit, constants?.expoConfig?.android?.package);
  } catch { return false; }
}
export const nativeAttachmentsEnabled = enabled();
