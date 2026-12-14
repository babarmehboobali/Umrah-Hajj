import { launchImageLibraryAsync } from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { cacheDirectory, deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import { parseScreenshotPng, screenshotMaxBytes, screenshotMaxSide } from './screenshotPng';
import type { ReportScreenshot } from './contract';

export async function pickReportScreenshot(): Promise<ReportScreenshot | null> {
  const result = await launchImageLibraryAsync({ mediaTypes:['images'], allowsMultipleSelection:false, exif:false });
  if (result.canceled || !result.assets[0]) return null;
  const selected = result.assets[0];
  try {
    const size = selected.fileSize ?? await getInfoAsync(selected.uri).then(info => info.exists ? info.size : 0);
    if (!size || size > 8 * 1024 * 1024 || selected.width <= 0 || selected.height <= 0 ||
        selected.width * selected.height > 16_000_000) throw new Error('Screenshot is too large');
    for (const side of [screenshotMaxSide,640]) {
      const bound = Math.min(side,Math.max(selected.width,selected.height));
      const resize = selected.width >= selected.height ? {width:bound} : {height:bound};
      const encoded = await manipulateAsync(selected.uri,[{resize}],{format:SaveFormat.PNG,base64:true});
      try {
        if (!encoded.base64 || encoded.base64.length > screenshotMaxBytes * 6) continue;
        const safe = parseScreenshotPng(base64ToBytes(encoded.base64),true);
        if (safe) return { mime:'image/png', data:bytesToBase64(safe.normalized) };
      } finally {
        await deleteAsync(encoded.uri,{idempotent:true}).catch(() => undefined);
      }
    }
    throw new Error('Screenshot does not fit the private report limit');
  } finally {
    // The system asset remains untouched. Remove the app-owned picker copy where available.
    if (cacheDirectory && selected.uri.startsWith(cacheDirectory+'ImagePicker/')) {
      await deleteAsync(selected.uri,{idempotent:true}).catch(() => undefined);
    }
  }
}
