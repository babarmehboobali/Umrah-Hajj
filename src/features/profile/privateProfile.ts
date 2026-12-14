export const PROFILE_FIELDS = ['email','mobile','city','country'] as const;
export type ProfileField = typeof PROFILE_FIELDS[number];
export type ProfileValues = Partial<Record<ProfileField,string>>;
export type ProfileDraft = Record<ProfileField,{ value:string; audience:string[] }>;
type Delivery = { wanted:number; applied:number };
export type ProfileSnapshot = { version:number; fields:ProfileValues };
export interface PrivateProfileState {
  revision:number;
  fields:ProfileDraft;
  delivery:Record<string,Delivery>;
  received:Record<string,ProfileSnapshot>;
}

export const accountKeyPattern = /^[a-f0-9]{64}$/;
const limits: Record<ProfileField,number> = {email:254,mobile:16,city:80,country:64};
export const emptyProfileFields = (): ProfileDraft => ({
  email:{value:'',audience:[]},
  mobile:{value:'',audience:[]},
  city:{value:'',audience:[]},
  country:{value:'',audience:[]},
});
export const emptyPrivateProfile = (): PrivateProfileState => ({
  revision:0,fields:emptyProfileFields(),delivery:{},received:{},
});

export function validProfileField(field: ProfileField, value: string) {
  if (value.length>limits[field] || value !== value.trim() || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return false;
  if (!value) return true;
  if (field === 'mobile') return /^\+[1-9]\d{6,14}$/.test(value);
  if (field === 'email') return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(value);
  return true;
}

export function profileProjection(fields: ProfileDraft, recipient: string): ProfileValues {
  const authorized: ProfileValues = {};
  for (const key of PROFILE_FIELDS) {
    const item=fields[key];
    if (item.value && item.audience.includes(recipient)) authorized[key]=item.value;
  }
  return authorized;
}

export function updatePrivateProfile(current: PrivateProfileState, draft: ProfileDraft, eligible: ReadonlySet<string>): PrivateProfileState {
  const fields = emptyProfileFields();
  for (const key of PROFILE_FIELDS) {
    const value=draft[key].value.trim();
    if (!validProfileField(key,value)) throw new Error(key);
    const audience=value ? [...new Set(draft[key].audience)].sort() : [];
    if (audience.length>24 || audience.some(peer => !accountKeyPattern.test(peer) || !eligible.has(peer))) throw new Error('audience');
    fields[key]={value,audience};
  }
  if (JSON.stringify(current.fields)===JSON.stringify(fields)) return current;
  const revision=current.revision+1;
  if (!Number.isSafeInteger(revision)) throw new Error('revision');
  const delivery={...current.delivery};
  const affected = new Set(PROFILE_FIELDS.flatMap(key => [...current.fields[key].audience,...fields[key].audience]));
  for (const recipient of affected) {
    if (JSON.stringify(profileProjection(current.fields,recipient)) === JSON.stringify(profileProjection(fields,recipient))) continue;
    delivery[recipient]={wanted:revision,applied:delivery[recipient]?.applied ?? 0};
  }
  return {...current,revision,fields,delivery};
}

export function pendingProfileSnapshot(state: PrivateProfileState, recipient: string): ProfileSnapshot | null {
  const delivery=state.delivery[recipient];
  if (!delivery || delivery.applied===delivery.wanted) return null;
  return {version:delivery.wanted,fields:profileProjection(state.fields,recipient)};
}

export function applyProfileReceipt(state: PrivateProfileState, recipient: string, version: number): PrivateProfileState {
  const entry=state.delivery[recipient];
  if (!entry || entry.wanted!==version || entry.applied===version) return state;
  const delivery={...state.delivery};
  if (Object.keys(profileProjection(state.fields,recipient)).length) delivery[recipient]={wanted:version,applied:version};
  else delete delivery[recipient];
  return {...state,delivery};
}

export function parseProfileSnapshot(raw: unknown): ProfileSnapshot | null {
  if (!raw || typeof raw!=='object') return null;
  const {version,fields}=raw as Partial<ProfileSnapshot>;
  if (typeof version!=='number' || !Number.isSafeInteger(version) || version<1 || !fields ||
      typeof fields!=='object' || Array.isArray(fields)) return null;
  const projection: ProfileValues={};
  for (const [field,value] of Object.entries(fields)) {
    if (!PROFILE_FIELDS.includes(field as ProfileField) || typeof value!=='string' || !value ||
        !validProfileField(field as ProfileField,value)) return null;
    projection[field as ProfileField]=value;
  }
  return {version,fields:projection};
}

export function receiveProfileSnapshot(state: PrivateProfileState, sender: string, update: ProfileSnapshot): PrivateProfileState {
  if (!accountKeyPattern.test(sender) || (state.received[sender]?.version ?? 0)>=update.version) return state;
  return {...state,received:{...state.received,[sender]:update}};
}
