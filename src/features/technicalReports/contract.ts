import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { screenshotMaxBytes } from './screenshotPng';

export const reportCategories = ['registration', 'connections', 'messaging', 'attachments', 'calls', 'other', 'nearby', 'relay', 'voice', 'sos', 'battery', 'crash'] as const;
export type ReportCategory = typeof reportCategories[number];
export type ReportApp = 'hajj' | 'roammesh';
const networkStates = ['offline', 'local_only', 'online', 'unknown'] as const;
export type ReportDiagnostics = { network: typeof networkStates[number] };
export type ReportScreenshot = { mime:'image/png'; data:string };
const screenshotMaxBase64 = 4 * Math.ceil(screenshotMaxBytes / 3);
export const maxReportWire = screenshotMaxBase64 + 4096;

export type ReportPayload = {
  schema_version: 1;
  report_id: string;
  app: ReportApp;
  build: string;
  platform: 'android' | 'ios';
  category: ReportCategory;
  description?: string;
  diagnostics?: ReportDiagnostics;
  screenshot?: ReportScreenshot;
};

const reportKeys = new Set(['schema_version', 'report_id', 'app', 'build', 'platform', 'category', 'description', 'diagnostics', 'screenshot']);
const receiptKeys = new Set(['report_id', 'submission_digest', 'status']);
export const operationIdPattern = /^[0-9a-f]{32}$/;
export const profileKeyPattern = /^[0-9a-f]{64}$/;
export const accountIdPattern = /^[a-z2-7]{51}[aq]$/;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Coarse connectivity only. Never include network names, addresses or device identifiers. */
export function reportConnectivity(connected?: boolean | null, reachable?: boolean | null): ReportDiagnostics {
  return { network: connected === false ? 'offline' : connected !== true ? 'unknown'
    : reachable === true ? 'online' : reachable === false ? 'local_only' : 'unknown' };
}

/** The exact string previewed is the string submitted. No diagnostic object is spread into this contract. */
export function reportWire(value: unknown): string | null {
  const r = object(value);
  if (!r || Object.keys(r).some(key => !reportKeys.has(key)) ||
      r.schema_version !== 1 || typeof r.report_id !== 'string' || !operationIdPattern.test(r.report_id) ||
      (r.app !== 'hajj' && r.app !== 'roammesh') ||
      typeof r.build !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(r.build) ||
      (r.platform !== 'android' && r.platform !== 'ios') ||
      !reportCategories.some(category => category === r.category)) return null;
  const description = r.description;
  if (Object.hasOwn(r, 'description') && (typeof description !== 'string' || !description ||
      description !== description.trim() || new TextEncoder().encode(description).length > 600 ||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(description.replaceAll("\n", "")))) return null;
  const diagnostics = object(r.diagnostics);
  if (Object.hasOwn(r, 'diagnostics') && (!diagnostics || Object.keys(diagnostics).length !== 1 ||
      !networkStates.some(state => state === diagnostics.network))) return null;
  const screenshot = object(r.screenshot);
  if (Object.hasOwn(r,'screenshot') && (!screenshot || Object.keys(screenshot).length !== 2 ||
      screenshot.mime !== 'image/png' || typeof screenshot.data !== 'string' ||
      screenshot.data.length < 76 || screenshot.data.length > screenshotMaxBase64 ||
      screenshot.data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(screenshot.data))) return null;
  return JSON.stringify({
    schema_version: 1, report_id: r.report_id, app: r.app, build: r.build, platform: r.platform, category: r.category,
    ...(typeof description === 'string' ? { description } : {}),
    ...(diagnostics ? { diagnostics: { network: diagnostics.network } } : {}),
    ...(screenshot ? { screenshot:{ mime:screenshot.mime, data:screenshot.data } } : {}),
  });
}

export function readReport(wire: string): ReportPayload | null {
  if (wire.length > maxReportWire) return null;
  try {
    const report = JSON.parse(wire) as unknown;
    return reportWire(report) === wire ? report as ReportPayload : null;
  } catch {
    return null;
  }
}

export function submissionDigest(wire: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(wire)));
}

export function received(wire: string, reply: unknown): boolean {
  const report = readReport(wire);
  const body = object(reply);
  return !!report && !!body && Object.keys(body).length === receiptKeys.size &&
    Object.keys(body).every(key => receiptKeys.has(key)) &&
    body.status === 'received' && body.report_id === report.report_id && body.submission_digest === submissionDigest(wire);
}
