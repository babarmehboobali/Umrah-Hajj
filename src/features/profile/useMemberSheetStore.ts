/** v11.2.0: which member profile sheet is open (any screen can open it). 'self' = My profile. */
import { create } from 'zustand';
import { router } from 'expo-router';
import { personRoute } from './personProfile';

interface SheetState {
  open: number | 'self' | null;
  show: (id: number | 'self') => void;
  close: () => void;
}

export const useMemberSheetStore = create<SheetState>((set) => ({
  open: null,
  show: (id) => set({ open: id }),
  close: () => set({ open: null }),
}));

/**
 * Opens the profile of a person: 'self' = the "My profile" sheet; anybody else opens the full-screen person profile
 * (t612u). `groupId` = the group this was opened from (enables the admin tools for admins).
 */
export const openMemberProfile = (id: number | 'self', groupId?: string): void => {
  if (id === 'self') {
    useMemberSheetStore.getState().show('self');
    return;
  }
  router.push(personRoute({ kind: 'member', memberId: id, ...(groupId ? { groupId } : {}) }) as never);
};
export const openFriendProfile = (userId: string): void => {
  router.push(personRoute({ kind: 'friend', userId }) as never);
};
export const openNearbyProfile = (nearbyId: number): void => {
  router.push(personRoute({ kind: 'nearby', nearbyId }) as never);
};
