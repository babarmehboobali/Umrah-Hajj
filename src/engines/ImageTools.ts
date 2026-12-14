import { communicationQa } from '@/features/nearby/communicationQa';
import { Alert, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

export type PhotoSource = 'camera' | 'library';

/** Opens the camera or gallery. `square` asks the system cropper for a 1:1 crop (profile photos). */
export async function pickPhoto(source: PhotoSource, square: boolean): Promise<{ uri: string; width: number; height: number } | null> {
  try {
    const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(source === 'camera' ? 'Camera is off' : 'Photos are off', 'Allow access in Settings to choose a photo.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void Linking.openSettings() },
      ]);
      return null;
    }
    // QA18: quality 1 hands back the original file without a full-resolution decode and re-encode (seconds on a
    // 50 MP photo). Every caller resizes and compresses afterwards (makeChatPhoto / makeAvatar).
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: square, aspect: square ? [1, 1] : undefined };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    return { uri: a.uri, width: a.width, height: a.height };
  } catch {
    return null;
  }
}

/** Profile photo → centred square, 96×96 JPEG (~3–6 KB) for sharing over the mesh. */
export async function makeAvatar(src: { uri: string; width: number; height: number }): Promise<{ b64: string; uri: string } | null> {
  try {
    const side = Math.min(src.width, src.height);
    const crop = { originX: Math.max(0, Math.floor((src.width - side) / 2)), originY: Math.max(0, Math.floor((src.height - side) / 2)), width: side, height: side };
    for (const q of [0.6, 0.45, 0.3]) {
      const r = await manipulateAsync(src.uri, [{ crop }, { resize: { width: 96, height: 96 } }], { compress: q, format: SaveFormat.JPEG, base64: true });
      if (r.base64 && r.base64.length <= 12_000) return { b64: r.base64, uri: r.uri };
    }
    return null;
  } catch {
    return null;
  }
}

const NORMAL_CHAT_PHOTO_LADDER: ReadonlyArray<readonly [number, number]> = [[640, 0.5], [480, 0.45], [360, 0.4]];

/** Chat photo → JPEG shrunk along a quality ladder until it fits `maxB64`. Default is 640/480/360 (normal mesh quality). */
export async function makeChatPhoto(
  src: { uri: string; width: number; height: number },
  maxB64: number,
  ladder: ReadonlyArray<readonly [number, number]> = NORMAL_CHAT_PHOTO_LADDER,
): Promise<{ b64: string; w: number; h: number } | null> {
  try {
    for (const [side, q] of ladder) {
      const scale = Math.min(1, side / Math.max(src.width, src.height));
      const w = Math.round(src.width * scale);
      const h = Math.round(src.height * scale);
      const r = await manipulateAsync(src.uri, [{ resize: { width: w, height: h } }], { compress: q, format: SaveFormat.JPEG, base64: true });
      if (r.base64 && r.base64.length <= maxB64) {
        const size = Math.floor(r.base64.length * 3 / 4) - (r.base64.endsWith('==') ? 2 : r.base64.endsWith('=') ? 1 : 0);
        communicationQa('photo_encode',undefined,size,Math.max(w,h));
        return { b64: r.base64, w, h };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface PickedFile {
  uri: string;
  name: string;
  mime: string;
  size: number;
  dur?: number;
  w?: number;
  h?: number;
}

/** 1.1.3: pick or record a short video clip (system photo picker / camera; trimming offered where the phone supports it). */
export async function pickVideo(source: PhotoSource): Promise<PickedFile | null> {
  try {
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return null;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: 30, quality: 0.3, allowsEditing: true };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    let size = a.fileSize ?? 0;
    if (!size) {
      const FileSystem = await import('expo-file-system/legacy');
      const info = await FileSystem.getInfoAsync(a.uri);
      size = info.exists && 'size' in info ? (info.size ?? 0) : 0;
    }
    return {
      uri: a.uri,
      name: a.fileName ?? `video_${Date.now()}.mp4`,
      mime: a.mimeType ?? 'video/mp4',
      size,
      dur: a.duration ? Math.round(a.duration / 1000) : undefined,
      w: a.width || undefined,
      h: a.height || undefined,
    };
  } catch {
    return null;
  }
}

/** 1.1.3: pick any document through the system file picker (Storage Access Framework, no storage permission). */
export async function pickDocument(): Promise<PickedFile | null> {
  try {
    const DocumentPicker = await import('expo-document-picker');
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false, type: '*/*' });
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    return { uri: a.uri, name: a.name || 'file', mime: a.mimeType || 'application/octet-stream', size: a.size ?? 0 };
  } catch {
    return null;
  }
}

/** Bound the selection to the existing four active transfers, processed sequentially. */
export async function pickChatPhotos(source: PhotoSource) {
  if (source==='camera') {
    const one=await pickPhoto(source,false);
    return one ? [one] : [];
  }
  const result=await ImagePicker.launchImageLibraryAsync({
    mediaTypes:['images'],quality:1,allowsEditing:false,allowsMultipleSelection:true,selectionLimit:4,
  });
  if (result.canceled) return [];
  if (result.assets.length>4) throw new Error('Choose up to four photos at a time.');
  return result.assets;
}

export async function pickChatFiles(type:'*/*'|'video/*'|'audio/*') {
  const picker=await import('expo-document-picker');
  const result=await picker.getDocumentAsync({type,multiple:true,copyToCacheDirectory:true});
  if (result.canceled) return [];
  if (result.assets.length>4 || result.assets.some(file=>(file.size??0)>5*1024*1024)) {
    const {cleanPickedAttachment}=await import('@/features/nearby/directAttachmentFile');
    for(const file of result.assets) await cleanPickedAttachment(file.uri).catch(()=>{});
    throw new Error('Choose up to four files, each up to 5 MiB.');
  }
  return result.assets;
}
