import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';

// Explicit local QA flag. Only numeric measurements and short ephemeral frame references.
export const communicationQaEnabled = process.env.EXPO_PUBLIC_SMARTPATH_COMM_TRACE === '1';
type Stage = 'dm_relay_binding' | 'dm_receipt_gap' | 'p05_retry_due' | 'p05_retry_actual' | 'media_offer_submit' | 'media_direct_ingress' | 'media_offer_gate' | 'media_offer_decision' | 'media_proof_step' | 'media_proof_ready' | 'media_seek_step' | 'media_offer_wake' | 'dm_queue' | 'dm_flow' | 'dm_wire_submit' | 'dm_wire_received' | 'dm_courier' | 'dm_ratchet_wait' | 'dm_ratchet_ready' | 'dm_native_start' | 'dm_public' | 'dm_public_ack' | 'dm_received' | 'dm_persist' | 'dm_ui_row' | 'dm_receipt' | 'media_queue' | 'media_proof_retry' | 'media_capture_session' | 'media_ui_content' | 'media_offer_deferred' | 'media_offer_verified' | 'media_route_ready' | 'media_link_probe' | 'media_capacity' | 'media_frame' | 'media_file' | 'media_native_bytes' | 'media_file_submit' | 'media_ui_open' | 'media_ui_row' | 'media_ui_image' | 'media_persist' | 'media_receipt' | 'voice_start' | 'voice_pcm' | 'voice_opus' | 'voice_decode' | 'photo_encode';
export function communicationQa(stage: Stage, id: string | undefined, bytes: number, detail = 0): void {
  if (!communicationQaEnabled) return;
  const ref = id && /^[0-9a-f]{8}/.test(id) ? id.slice(0,8) : '00000000';
  try { UmrahP2PBridge.logCommunicationQa?.(stage,ref,bytes,detail); } catch { /* unavailable outside Android QA */ }
}

// Retain only an ephemeral session alias, never its identity or authentication material.
export function attachmentQaSession(binding: string | null | undefined): string | undefined {
  return communicationQaEnabled && binding ? bytesToHex(sha256(new TextEncoder().encode(binding))).slice(0,8) : undefined;
}
export function attachmentOfferQaSubmit(frameId: string, transferId: string, accepted: boolean): void {
  if (!communicationQaEnabled) return;
  const abbrev = Number.parseInt(transferId.slice(0,8),16);
  if (!Number.isFinite(abbrev)) return;
  // Two bounded integers preserve the exact short transfer reference in the Android logger.
  communicationQa('media_offer_submit',frameId,abbrev % 8_388_608,Math.floor(abbrev / 8_388_608)*2 + Number(accepted));
}

// Join only an actual wire frame across phones. The application ID alone is shared by retransmissions.
export function friendWireQa(stage: 'dm_wire_submit' | 'dm_wire_received', raw: unknown, frameId: string, transport?: string): void {
  if (!communicationQaEnabled || !raw || typeof raw !== 'object' || !/^[a-f0-9]{8}/.test(frameId)) return;
  const body = raw as {fdm?: unknown; fdr?: unknown; id?: unknown};
  if ((body.fdm !== 1 && body.fdr !== 1) || typeof body.id !== 'string') return;
  const alias = Number.parseInt(frameId.slice(0,8),16);
  const route = ['nearby','lan_udp','ble','internet','bt_classic','wifi_direct','wifi_aware'].indexOf(transport ?? '') + 1;
  communicationQa(stage,body.id,alias % 8_388_608,Math.floor(alias / 8_388_608) * 32 + (body.fdr === 1 ? 16 : 0) + route);
}


const p05FrameTrace = process.env.EXPO_PUBLIC_SMARTPATH_P05_FRAME_TRACE === '1';
export type P05ReceiveStage = 'rx-enter' | 'rx-own-check' | 'rx-own-done' | 'rx-public-check' | 'rx-public-pass' | 'rx-public-reject' | 'rx-duplicate' | 'rx-lane' | 'rx-lane-budget' | 'rx-lane-known-reject' | 'rx-courier-budget' | 'rx-replay-pass' | 'rx-open-start' | 'rx-open-done' | 'rx-dispatch' | 'rx-v1-start' | 'rx-v1-first' | 'rx-v1-done' | 'rx-v2';
export type P05ReceiveTrace = (stage: P05ReceiveStage) => void;

export function p05WireQa(stage: 'js-frame-parsed' | 'js-message-submit' | P05ReceiveStage, frame: string, detail: string): void {
  if (!p05FrameTrace || !/^[0-9a-f]{24}([0-9a-f]{24})?$/.test(frame)) return;
  try { UmrahP2PBridge.logP05Frame(stage,frame,detail); } catch { /* A diagnostic must never block delivery. */ }
}

export function p05RetryDueQa(id: string, now: number, nextAt: number): void {
  if (!p05FrameTrace) return;
  const delta = now - nextAt;
  communicationQa('p05_retry_due',id,Math.min(8_388_608,Math.abs(delta)),delta < 0 ? 1 : 0);
  const actual = Date.now() - nextAt;
  communicationQa('p05_retry_actual',id,Math.min(8_388_608,Math.abs(actual)),actual < 0 ? 1 : 0);
}


let receiveSequence = 0;
export function startP05ReceiveTrace(frame: string): P05ReceiveTrace | undefined {
  if (!p05FrameTrace) return undefined;
  const attempt = (++receiveSequence >>> 0).toString(16).padStart(8,'0');
  const trace: P05ReceiveTrace = stage => p05WireQa(stage,frame,attempt);
  trace('rx-enter');
  return trace;
}
