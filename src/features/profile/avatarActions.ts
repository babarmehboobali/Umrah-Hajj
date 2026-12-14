/** v11.3.0: shared "set my photo" flow (onboarding + My profile). */
import { pickPhoto, makeAvatar, type PhotoSource } from '@/engines/ImageTools';
import { avatarHash } from '@/mesh/ChatModel';
import { mediaStore } from '@/engines/MediaStore';
import { useAvatarStore } from '@/store/useAvatarStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';

/** 'ok' = saved, 'cancel' = user backed out, 'error' = could not read the image. */
export async function setMyPhoto(source: PhotoSource): Promise<'ok' | 'cancel' | 'error'> {
  try {
    const picked = await pickPhoto(source, true);
    if (!picked) return 'cancel';
    const av = await makeAvatar(picked);
    if (!av) return 'error';
    const h = avatarHash(av.b64);
    const uri = (await mediaStore.saveBinary(`me-avatar-${h}`, 'jpg', av.b64)) ?? av.uri;
    useAvatarStore.getState().setMine({ h, uri, b64: av.b64 });
    void p2pMeshController.onMyAvatarChanged();
    return 'ok';
  } catch {
    return 'error';
  }
}
