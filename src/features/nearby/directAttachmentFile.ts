import * as FS from 'expo-file-system/legacy';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import { DIRECT_ATTACHMENT_MAX } from './directAttachments';

export async function readDirectAttachmentFile(uri: string, max = DIRECT_ATTACHMENT_MAX): Promise<Uint8Array> {
  const info = await FS.getInfoAsync(uri);
  if (!info.exists || !('size' in info) || !Number.isSafeInteger(info.size) || info.size <= 0 || info.size > max) {
    throw new Error(`Choose a file up to ${max / 1024} KiB.`);
  }
  const raw = await FS.readAsStringAsync(uri,{encoding:FS.EncodingType.Base64});
  if (raw.length !== 4 * Math.ceil(info.size / 3)) throw new Error('The file changed while reading.');
  const data = base64ToBytes(raw);
  if (data.length !== info.size || bytesToBase64(data) !== raw) throw new Error('The file changed while reading.');
  return data;
}

export async function cleanPickedAttachment(uri: string): Promise<void> {
  // DocumentPicker creates a fresh copy here. Never delete the original system document.
  if (FS.cacheDirectory && uri.startsWith(FS.cacheDirectory + 'DocumentPicker/')) {
    await FS.deleteAsync(uri,{idempotent:true}).catch(() => {});
  }
}
