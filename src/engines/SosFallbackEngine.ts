import { Platform } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export interface SosGroupSummary {
  id: string;
  name: string;
  isActive: boolean;
}

export interface SosTargetSelection {
  selectedGroupIds: string[];
  includeCloseFamily: boolean;
  trustedMemberIds: string[];
}

export interface SosDispatchPlan {
  activeGroupId: string | null;
  activeGroupName: string;
  queuedSecondaryGroups: SosGroupSummary[];
  closeFamilyRecipientIds: string[];
  honestRadioNoticeKey: 'sosRadioActiveOnlyNotice' | 'sosRadioSingleGroupNotice';
}

export interface QueuedSmsIntent {
  id: string;
  emergencyPhone: string;
  body: string;
  createdAt: number;
  userConfirmedFirstTime: boolean;
  status: 'awaiting_confirmation' | 'queued_offline' | 'ready_to_launch' | 'launched';
}

export interface SosSmsPayloadInput {
  pilgrimName: string;
  hotelName?: string;
  hotelAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  shareLocationEnabled: boolean;
}

export function buildSosDispatchPlan(
  groups: SosGroupSummary[],
  selection: SosTargetSelection
): SosDispatchPlan {
  const effectiveGroupIds =
    selection.selectedGroupIds.length > 0
      ? new Set(selection.selectedGroupIds)
      : new Set(groups.map((g) => g.id));

  const targetedGroups = groups.filter((g) => effectiveGroupIds.has(g.id));
  const activeGroup = targetedGroups.find((g) => g.isActive) ?? groups.find((g) => g.isActive) ?? null;
  const secondary = targetedGroups.filter((g) => !activeGroup || g.id !== activeGroup.id);

  return {
    activeGroupId: activeGroup?.id ?? null,
    activeGroupName: activeGroup?.name ?? '',
    queuedSecondaryGroups: secondary,
    closeFamilyRecipientIds: selection.includeCloseFamily ? [...selection.trustedMemberIds] : [],
    honestRadioNoticeKey:
      secondary.length > 0 ? 'sosRadioActiveOnlyNotice' : 'sosRadioSingleGroupNotice',
  };
}

export function buildEmergencySmsBody(input: SosSmsPayloadInput): string {
  const language = useAppStore.getState().language;
  const strings = t(language);

  const pilgrimLabel = input.pilgrimName.trim() || strings.sosDefaultPilgrimName;
  const lines: string[] = [
    strings.sosSmsHeader,
    strings.sosSmsPilgrimLine.replace('{name}', pilgrimLabel),
  ];

  if (input.hotelName?.trim()) {
    lines.push(strings.sosSmsHotelLine.replace('{hotel}', input.hotelName.trim()));
  }
  if (input.hotelAddress?.trim()) {
    lines.push(strings.sosSmsAddressLine.replace('{address}', input.hotelAddress.trim()));
  }
  if (
    input.shareLocationEnabled &&
    typeof input.latitude === 'number' &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.latitude) &&
    Number.isFinite(input.longitude)
  ) {
    const lat = input.latitude.toFixed(6);
    const lon = input.longitude.toFixed(6);
    lines.push(
      strings.sosSmsLastGpsLine
        .replace('{lat}', lat)
        .replace('{lon}', lon)
        .replace('{url}', `https://maps.google.com/?q=${lat},${lon}`)
    );
  }

  return lines.join('\n');
}

export function buildPlatformSmsUrl(phone: string, body: string, os: string = Platform.OS): string {
  const cleanPhone = phone.replace(/[^\d+]/g, '');
  const encodedBody = encodeURIComponent(body);
  const separator = os === 'ios' ? '&' : '?';
  return `sms:${cleanPhone}${separator}body=${encodedBody}`;
}

export function createQueuedSmsIntent(params: {
  emergencyPhone: string;
  payload: SosSmsPayloadInput;
  userConfirmedFirstTime: boolean;
  hasNetworkSignal: boolean;
  now?: number;
}): QueuedSmsIntent {
  const now = params.now ?? Date.now();
  const body = buildEmergencySmsBody(params.payload);
  let status: QueuedSmsIntent['status'] = 'awaiting_confirmation';

  if (params.userConfirmedFirstTime) {
    status = params.hasNetworkSignal ? 'ready_to_launch' : 'queued_offline';
  }

  return {
    id: `sms_${now}`,
    emergencyPhone: params.emergencyPhone.trim(),
    body,
    createdAt: now,
    userConfirmedFirstTime: params.userConfirmedFirstTime,
    status,
  };
}

export function evaluateSmsQueueOnConnectivity(
  intent: QueuedSmsIntent,
  hasNetworkSignal: boolean
): { shouldPromptOpenComposer: boolean; updatedIntent: QueuedSmsIntent } {
  if (!intent.userConfirmedFirstTime) {
    return {
      shouldPromptOpenComposer: false,
      updatedIntent: { ...intent, status: 'awaiting_confirmation' },
    };
  }
  if (intent.status === 'launched') {
    return { shouldPromptOpenComposer: false, updatedIntent: intent };
  }
  if (hasNetworkSignal) {
    const updated: QueuedSmsIntent = { ...intent, status: 'ready_to_launch' };
    return { shouldPromptOpenComposer: true, updatedIntent: updated };
  }
  return {
    shouldPromptOpenComposer: false,
    updatedIntent: { ...intent, status: 'queued_offline' },
  };
}
