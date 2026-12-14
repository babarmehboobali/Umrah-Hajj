import { isRtlLanguage, t, type TranslationStrings } from '@/i18n/translations';
import { VOICE_ISSUE_TEXT, type VoiceIssue } from '@/engines/AudioVoiceEngine';
import type { MeshMessage, SupportedLanguage } from '@/types';

export interface QuickReplyItem {
  key: keyof TranslationStrings;
  label: string;
  isLost: boolean;
}

export interface ThreadCopy {
  isRtl: boolean;
  quickReplies: QuickReplyItem[];
  memberNumberLabel: (memberId: number | string) => string;
  myGroupTitle: string;
  someoneLabel: string;
  typingSingle: (name: string) => string;
  typingMultiple: (names: string) => string;
  groupStatusSubtitle: (inRangeCount: number, totalMembers: number) => string;
  inRangeNow: string;
  lastSeenLabel: (timeStr: string) => string;
  notHeardYet: string;
  youLabel: string;
  notSentTitle: string;
  createOrJoinGroupFirst: string;
  lostChipExactMatch: string;
  lostSosTitle: string;
  lostSosBody: string;
  lostSosNo: string;
  lostSosYes: string;
  voiceAlertTitle: string;
  voiceIssues: Record<VoiceIssue, string>;
  voiceClipTooLong: string;
  attachPhotoTitle: string;
  attachPhotoBody: string;
  attachPhotoCamera: string;
  attachPhotoGallery: string;
  attachPhotoCancel: string;
  photoAlertTitle: string;
  photoTooLargeError: string;
  hdToggle: string;
  hdToggleA11y: string;
  hdPreviewTitle: string;
  hdPreviewSend: string;
  hdPreviewCancel: string;
  hdOn: string;
  hdOff: string;
  hdWaitFastTitle: string;
  hdWaitFastBody: string;
  hdSendNormalNow: string;
  hdKeepWaiting: string;
  hdBadge: string;
  hdVoiceHint: string;
  actionReply: string;
  actionCopyText: string;
  actionEditVoiceText: string;
  actionAddVoiceText: string;
  actionMessageInfo: string;
  actionDeleteForMe: string;
  infoReadBy: (names: string) => string;
  infoDeliveredTo: (names: string) => string;
  infoWaiting: (names: string) => string;
  infoNotSentYet: string;
  infoEndToEndEncrypted: string;
  infoPrivateGroupEncrypted: string;
  anchorSavedLabel: (senderName: string, anchorLabel: string) => string;
  photoAttachmentFallback: string;
  backA11yLabel: string;
  connectionStatusA11yLabel: string;
  viewPhotoA11yLabel: string;
  unmuteChatA11yLabel: string;
  muteChatA11yLabel: string;
  privateChatBanner: (peerName: string) => string;
  dayToday: string;
  dayYesterday: string;
  formatDayLabel: (rawLabel: string) => string;
  emptyPrompt: (isGroup: boolean, peerName: string) => string;
  replyingToLabel: (senderId: number, senderName: string, selfId: number) => string;
  cancelReplyA11y: string;
  releaseToCancel: string;
  slideToCancel: string;
  emojiA11y: string;
  messagePlaceholder: string;
  sendPhotoA11y: string;
  sendMessageA11y: string;
  holdToRecordA11y: string;
  closePhotoViewerA11y: string;
  fullPhotoA11y: string;
  voiceCaptionTitle: string;
  voiceCaptionSubtitle: string;
  voiceCaptionPlaceholder: string;
  voiceCaptionCancel: string;
  voiceCaptionSend: string;
  bubblePreview: (m: MeshMessage) => string;
}

export function localizedPreviewText(
  type: MeshMessage['type'],
  text?: string,
  voiceDurationSec?: number,
  language: SupportedLanguage = 'en'
): string {
  const strings = t(language);
  if (type === 'voice') {
    const secs =
      typeof voiceDurationSec === 'number' && voiceDurationSec > 0
        ? `${Math.round(voiceDurationSec)}s`
        : '';
    return secs
      ? strings.threadPreviewVoiceWithDuration.replace('{duration}', secs)
      : strings.threadPreviewVoice;
  }
  if (type === 'photo') {
    const caption = text?.trim();
    return caption
      ? strings.threadPreviewPhotoWithCaption.replace('{caption}', caption)
      : strings.threadPreviewPhoto;
  }
  return (text ?? '').trim();
}

export function localizedBubblePreview(
  m: MeshMessage,
  language: SupportedLanguage = 'en'
): string {
  if (m.type === 'voice') {
    return (
      localizedPreviewText('voice', undefined, m.voiceDurationSec, language) +
      (m.text ? ` — ${m.text}` : '')
    );
  }
  if (m.type === 'photo') {
    return localizedPreviewText('photo', m.text, undefined, language);
  }
  return (m.text ?? m.anchorLabel ?? '').slice(0, 120);
}

export function getThreadCopy(language: SupportedLanguage): ThreadCopy {
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  return {
    isRtl: rtl,
    quickReplies: [
      { key: 'chatQuickComing', label: strings.chatQuickComing, isLost: false },
      { key: 'chatQuickWait', label: strings.chatQuickWait, isLost: false },
      { key: 'chatQuickCall', label: strings.chatQuickCall, isLost: false },
      { key: 'chatQuickGate', label: strings.chatQuickGate, isLost: false },
      { key: 'chatQuickTawaf', label: strings.chatQuickTawaf, isLost: false },
      { key: 'chatQuickLost', label: strings.chatQuickLost, isLost: true },
    ],
    memberNumberLabel: (memberId) =>
      strings.threadMemberNumber.replace('{id}', String(memberId)),
    myGroupTitle: strings.threadMyGroup,
    someoneLabel: strings.threadSomeone,
    typingSingle: (name) => strings.threadTypingSingle.replace('{name}', name),
    typingMultiple: (names) => strings.threadTypingMultiple.replace('{names}', names),
    groupStatusSubtitle: (inRangeCount, totalMembers) => {
      const template =
        totalMembers === 1
          ? strings.threadGroupStatusSingle
          : strings.threadGroupStatusPlural;
      return template
        .replace('{inRange}', String(inRangeCount))
        .replace('{total}', String(totalMembers));
    },
    inRangeNow: strings.threadInRangeNow,
    lastSeenLabel: (timeStr) => strings.threadLastSeen.replace('{time}', timeStr),
    notHeardYet: strings.threadNotHeardYet,
    youLabel: strings.threadYou,
    notSentTitle: strings.threadNotSentTitle,
    createOrJoinGroupFirst: strings.threadCreateOrJoinGroup,
    lostChipExactMatch: strings.chatQuickLost,
    lostSosTitle: strings.chatLostSosTitle,
    lostSosBody: strings.chatLostSosBody,
    lostSosNo: strings.chatLostSosNo,
    lostSosYes: strings.chatLostSosYes,
    voiceAlertTitle: strings.threadVoiceAlertTitle,
    voiceIssues: {
      mic_denied: strings.threadVoiceIssuePermission,
      recorder_failed: strings.threadVoiceIssueBusy,
      too_short: strings.threadVoiceIssueTooShort,
      silent: strings.threadVoiceIssueNoMic,
      codec_unavailable: VOICE_ISSUE_TEXT.codec_unavailable,
      encode_failed: strings.threadVoiceIssueEncodeFailed,
      decode_failed: VOICE_ISSUE_TEXT.decode_failed,
      playback_failed: VOICE_ISSUE_TEXT.playback_failed,
    },
    voiceClipTooLong: strings.threadVoiceClipTooLong,
    attachPhotoTitle: strings.threadAttachPhotoTitle,
    attachPhotoBody: strings.threadAttachPhotoBody,
    attachPhotoCamera: strings.threadAttachPhotoCamera,
    attachPhotoGallery: strings.threadAttachPhotoGallery,
    attachPhotoCancel: strings.threadAttachPhotoCancel,
    photoAlertTitle: strings.threadPhotoAlertTitle,
    photoTooLargeError: strings.threadPhotoTooLargeError,
    hdToggle: strings.threadHdToggle,
    hdToggleA11y: strings.threadHdToggleA11y,
    hdPreviewTitle: strings.threadHdPreviewTitle,
    hdPreviewSend: strings.threadHdPreviewSend,
    hdPreviewCancel: strings.threadHdPreviewCancel,
    hdOn: strings.threadHdOn,
    hdOff: strings.threadHdOff,
    hdWaitFastTitle: strings.threadHdWaitFastTitle,
    hdWaitFastBody: strings.threadHdWaitFastBody,
    hdSendNormalNow: strings.threadHdSendNormalNow,
    hdKeepWaiting: strings.threadHdKeepWaiting,
    hdBadge: strings.threadHdBadge,
    hdVoiceHint: strings.threadHdVoiceHint,
    actionReply: strings.threadActionReply,
    actionCopyText: strings.threadActionCopyText,
    actionEditVoiceText: strings.threadActionEditVoiceText,
    actionAddVoiceText: strings.threadActionAddVoiceText,
    actionMessageInfo: strings.threadActionMessageInfo,
    actionDeleteForMe: strings.threadActionDeleteForMe,
    infoReadBy: (names) => strings.threadInfoReadBy.replace('{names}', names),
    infoDeliveredTo: (names) => strings.threadInfoDeliveredTo.replace('{names}', names),
    infoWaiting: (names) => strings.threadInfoWaiting.replace('{names}', names),
    infoNotSentYet: strings.threadInfoNotSentYet,
    infoEndToEndEncrypted: strings.threadInfoEndToEndEncrypted,
    infoPrivateGroupEncrypted: strings.threadInfoPrivateGroupEncrypted,
    anchorSavedLabel: (senderName, anchorLabel) =>
      strings.threadAnchorSaved
        .replace('{sender}', senderName)
        .replace('{label}', anchorLabel),
    photoAttachmentFallback: strings.threadPhotoAttachmentFallback,
    backA11yLabel: strings.threadBackA11y,
    connectionStatusA11yLabel: strings.threadConnectionStatusA11y,
    viewPhotoA11yLabel: strings.threadViewPhotoA11y,
    unmuteChatA11yLabel: strings.threadUnmuteChatA11y,
    muteChatA11yLabel: strings.threadMuteChatA11y,
    privateChatBanner: (peerName) =>
      strings.threadPrivateChatBanner.replace('{name}', peerName),
    dayToday: strings.threadDayToday,
    dayYesterday: strings.threadDayYesterday,
    formatDayLabel: (rawLabel) => {
      const normalized = rawLabel.trim().toLowerCase();
      if (normalized === 'today') return strings.threadDayToday;
      if (normalized === 'yesterday') return strings.threadDayYesterday;
      return rawLabel;
    },
    emptyPrompt: (isGroup, peerName) =>
      isGroup
        ? strings.threadEmptyGroup
        : strings.threadEmptyPrivate.replace('{name}', peerName),
    replyingToLabel: (senderId, senderName, selfId) => {
      const target = senderId === selfId ? strings.threadReplyingYourself : senderName;
      return strings.threadReplyingTo.replace('{name}', target);
    },
    cancelReplyA11y: strings.threadCancelReplyA11y,
    releaseToCancel: strings.threadReleaseToCancel,
    slideToCancel: strings.threadSlideToCancel,
    emojiA11y: strings.threadEmojiA11y,
    messagePlaceholder: strings.chatMessagePlaceholder,
    sendPhotoA11y: strings.threadSendPhotoA11y,
    sendMessageA11y: strings.threadSendMessageA11y,
    holdToRecordA11y: strings.threadHoldToRecordA11y,
    closePhotoViewerA11y: strings.threadClosePhotoViewerA11y,
    fullPhotoA11y: strings.threadFullPhotoA11y,
    voiceCaptionTitle: strings.threadVoiceCaptionTitle,
    voiceCaptionSubtitle: strings.threadVoiceCaptionSubtitle,
    voiceCaptionPlaceholder: strings.threadVoiceCaptionPlaceholder,
    voiceCaptionCancel: strings.threadVoiceCaptionCancel,
    voiceCaptionSend: strings.threadVoiceCaptionSend,
    bubblePreview: (m) => localizedBubblePreview(m, language),
  };
}
