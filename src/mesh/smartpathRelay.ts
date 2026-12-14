/**
 * 1.4.0 / 11.9.0: the shared SmartPath carrier network. RoamMesh, Hajj & Umrah Offline Chat and any future SmartPath app
 * speak the same radio protocol, so every phone with one of them carries OTHER SmartPath users' end-to-end encrypted frames
 * (SOS, group, friend carry, internet bridge) automatically while carrying is on. A carrier never holds a key to what it
 * passes along; SOS always goes first; under-18 profiles, an explicit opt-out and the battery tiers stay in force.
 *
 * These identifiers are historical names kept byte-for-byte so 1.3.0 / 11.8.0 phones still connect. A future SmartPath app
 * joins the carrier network by using the same ids and the same frame format; it needs no other registration.
 */
export const SMARTPATH_RELAY_SERVICE_ID = 'com.smartpathapps.umrahoffline.mesh';
export const SMARTPATH_BLE_SERVICE_UUID = '7A4F0001-9E12-4D8C-B3A1-55A8E9011447';
export const SMARTPATH_BLE_BEACON_COMPANY_ID = 0xffff;

/** Channels a SmartPath carrier forwards for another app or group (all opaque, sealed frames). */
export const SMARTPATH_CARRIED_CHANNELS = ['sos', 'sos_cancel', 'chat', 'friend_carry'] as const;
