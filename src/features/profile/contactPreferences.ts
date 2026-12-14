import { create } from 'zustand';
import { secureGetEncryptedItem, secureSetEncryptedItem } from '@/store/secureKv';
import { contactSlot, type ConfirmedContact, type GroupContact } from './contactSelection';

const KEY = /^[a-f0-9]{64}$/;
const LIMIT = 500;
const STORAGE = 'smartpath-local-contact-preferences-v1';

interface Preferences {
  bindings: Record<string, ConfirmedContact>;
  nicknames: Record<string, string>;
}
interface ContactPreferences extends Preferences {
  loaded: boolean;
  load: () => Promise<boolean>;
  confirm: (viewer: string, contact: ConfirmedContact) => Promise<boolean>;
  nickname: (viewer: string, account: string, value: string) => Promise<boolean>;
}

export function confirmedContactKey(viewer: string, row: GroupContact): string {
  return JSON.stringify([viewer,contactSlot(row)]);
}

export function localNicknameKey(viewer: string, account: string) {
  return JSON.stringify([viewer,account.toLowerCase()]);
}

export const useContactPreferences = create<ContactPreferences>((set,get) => {
  let loading: Promise<boolean> | undefined;
  let writes = Promise.resolve();
  const save = (change: (current: Preferences) => Preferences | null): Promise<boolean> => {
    const result = writes.then(async () => {
      if (!await get().load()) return false;
      const {bindings,nicknames} = get();
      const next = change({bindings,nicknames});
      if (!next) return false;
      await secureSetEncryptedItem(STORAGE,JSON.stringify(next));
      set(next);
      return true;
    }).catch(() => false);
    writes = result.then(() => undefined);
    return result;
  };
  return {
    bindings:{},nicknames:{},loaded:false,
    load: async () => {
      if (get().loaded) return true;
      if (!loading) {
        loading = secureGetEncryptedItem(STORAGE).then(raw => {
          if (raw) {
            const {bindings,nicknames} = JSON.parse(raw) as Preferences;
            set({bindings,nicknames});
          }
          set({loaded:true});
          return true;
        }).catch(() => false).finally(() => { loading = undefined; });
      }
      return loading;
    },
    confirm: (viewer,contact) => save(current => {
      if (!KEY.test(viewer)) return null;
      const slot = confirmedContactKey(viewer,contact);
      const old = current.bindings[slot];
      // A different account cannot replace a confirmed roster association.
      if (old) return old.accountKey === contact.accountKey ? current : null;
      if (Object.keys(current.bindings).length >= LIMIT) return null;
      return {...current,bindings:{...current.bindings,[slot]:contact}};
    }),
    nickname: (viewer,account,value) => save(current => {
      if (!KEY.test(viewer) || !KEY.test(account.toLowerCase())) return null;
      const slot = localNicknameKey(viewer,account);
      const clean = value.trim().replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,60);
      const nicknames = {...current.nicknames};
      if (!clean) delete nicknames[slot];
      else {
        if (!nicknames[slot] && Object.keys(nicknames).length >= LIMIT) return null;
        nicknames[slot] = clean;
      }
      return {...current,nicknames};
    }),
  };
});
