import { secureGetEncryptedItem, secureSetEncryptedItem } from '@/store/secureKv';
import { accountKeyPattern, emptyPrivateProfile, type PrivateProfileState } from './privateProfile';

const states=new Map<string,PrivateProfileState>();
const locks=new Map<string,Promise<unknown>>();
const writes=new Map<string,number>();
const listeners=new Set<() => void>();
const keyFor=(owner:string) => 'smartpath-private-profile-v1:' + owner;

async function current(owner: string): Promise<PrivateProfileState> {
  const cached=states.get(owner);
  if (cached) return cached;
  const raw=await secureGetEncryptedItem(keyFor(owner));
  const state=raw ? JSON.parse(raw) as PrivateProfileState : emptyPrivateProfile();
  states.set(owner,state);
  return state;
}

export function watchPrivateProfile(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function cachedPrivateProfile(owner: string): PrivateProfileState | undefined {
  return states.get(owner);
}

export function privateProfileWritePending(owner: string): boolean {
  return (writes.get(owner) ?? 0)>0;
}

/** A revision becomes shareable and visible only after it has been durably saved. */
export function transactPrivateProfile(owner: string, change?: (state: PrivateProfileState) => PrivateProfileState) {
  if (!accountKeyPattern.test(owner)) return Promise.reject(new Error('Identity unavailable'));
  if (change) writes.set(owner,(writes.get(owner) ?? 0)+1);
  const old=locks.get(owner) ?? Promise.resolve();
  const next=old.catch(() => {}).then(async () => {
    const before=await current(owner);
    const after=change?.(before) ?? before;
    if (before!==after) {
      await secureSetEncryptedItem(keyFor(owner),JSON.stringify(after));
      states.set(owner,after);
      for (const listener of listeners) listener();
    }
    return after;
  });
  locks.set(owner,next);
  void next.finally(() => {
    if (locks.get(owner)===next) locks.delete(owner);
    if (change) {
      const count=(writes.get(owner) ?? 1)-1;
      if (count===0) writes.delete(owner);
      else writes.set(owner,count);
    }
  }).catch(() => {});
  return next;
}
