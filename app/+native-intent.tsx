// Stage 1 H4: group-invite and shared-message links are handled by the Linking listener in app/_layout.tsx and are
// never routed by expo-router (whose "Unmatched Route" page printed the whole link, including the group key).
export { redirectSystemPath } from '@/navigation/nativeIntent';
