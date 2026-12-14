/**
 * Platinum icon layer. `Ionicons` here is a drop-in replacement for the one in @expo/vector-icons: every screen keeps
 * its icon names, but mapped names render as Lucide icons (uniform 1.8px stroke, rounded caps) and any name without a
 * Lucide equivalent falls back to the real Ionicons glyph. Icons are imported one by one (no barrel) so the bundle only
 * carries the ~110 used. Generated mapping: src/theme/ioniconMap.ts.
 */
import React from 'react';
import { View, type StyleProp, type TextStyle } from 'react-native';
import { Ionicons as RealIonicons } from '@expo/vector-icons';
import type { LucideProps } from 'lucide-react-native';
import { IONICON_TO_LUCIDE } from '@/theme/ioniconMap';
import ActivityIcon from 'lucide-react-native/icons/activity';
import ArrowDownIcon from 'lucide-react-native/icons/arrow-down';
import ArrowLeftIcon from 'lucide-react-native/icons/arrow-left';
import ArrowLeftRightIcon from 'lucide-react-native/icons/arrow-left-right';
import ArrowRightIcon from 'lucide-react-native/icons/arrow-right';
import ArrowUpIcon from 'lucide-react-native/icons/arrow-up';
import BanIcon from 'lucide-react-native/icons/ban';
import BatteryMediumIcon from 'lucide-react-native/icons/battery-medium';
import BellIcon from 'lucide-react-native/icons/bell';
import BluetoothIcon from 'lucide-react-native/icons/bluetooth';
import CameraIcon from 'lucide-react-native/icons/camera';
import CarIcon from 'lucide-react-native/icons/car';
import CheckIcon from 'lucide-react-native/icons/check';
import CheckCheckIcon from 'lucide-react-native/icons/check-check';
import ChevronDownIcon from 'lucide-react-native/icons/chevron-down';
import ChevronLeftIcon from 'lucide-react-native/icons/chevron-left';
import ChevronRightIcon from 'lucide-react-native/icons/chevron-right';
import ChevronUpIcon from 'lucide-react-native/icons/chevron-up';
import CircleAlertIcon from 'lucide-react-native/icons/circle-alert';
import CircleArrowUpIcon from 'lucide-react-native/icons/circle-arrow-up';
import CircleCheckIcon from 'lucide-react-native/icons/circle-check';
import CircleHelpIcon from 'lucide-react-native/icons/circle-help';
import CirclePlusIcon from 'lucide-react-native/icons/circle-plus';
import CircleStopIcon from 'lucide-react-native/icons/circle-stop';
import CircleUserRoundIcon from 'lucide-react-native/icons/circle-user-round';
import CircleXIcon from 'lucide-react-native/icons/circle-x';
import ClockIcon from 'lucide-react-native/icons/clock';
import CloudIcon from 'lucide-react-native/icons/cloud';
import CloudCheckIcon from 'lucide-react-native/icons/cloud-check';
import CloudOffIcon from 'lucide-react-native/icons/cloud-off';
import CompassIcon from 'lucide-react-native/icons/compass';
import CopyIcon from 'lucide-react-native/icons/copy';
import DeleteIcon from 'lucide-react-native/icons/delete';
import DownloadIcon from 'lucide-react-native/icons/download';
import EarIcon from 'lucide-react-native/icons/ear';
import EllipsisIcon from 'lucide-react-native/icons/ellipsis';
import EllipsisVerticalIcon from 'lucide-react-native/icons/ellipsis-vertical';
import ExternalLinkIcon from 'lucide-react-native/icons/external-link';
import EyeIcon from 'lucide-react-native/icons/eye';
import EyeOffIcon from 'lucide-react-native/icons/eye-off';
import FileTextIcon from 'lucide-react-native/icons/file-text';
import FlagIcon from 'lucide-react-native/icons/flag';
import FolderOpenIcon from 'lucide-react-native/icons/folder-open';
import FootprintsIcon from 'lucide-react-native/icons/footprints';
import GaugeIcon from 'lucide-react-native/icons/gauge';
import GiftIcon from 'lucide-react-native/icons/gift';
import GlobeIcon from 'lucide-react-native/icons/globe';
import HeartIcon from 'lucide-react-native/icons/heart';
import HeartPulseIcon from 'lucide-react-native/icons/heart-pulse';
import HouseIcon from 'lucide-react-native/icons/house';
import IdCardIcon from 'lucide-react-native/icons/id-card';
import ImageIcon from 'lucide-react-native/icons/image';
import ImagesIcon from 'lucide-react-native/icons/images';
import InfoIcon from 'lucide-react-native/icons/info';
import KeyRoundIcon from 'lucide-react-native/icons/key-round';
import LanguagesIcon from 'lucide-react-native/icons/languages';
import LayoutGridIcon from 'lucide-react-native/icons/layout-grid';
import LightbulbIcon from 'lucide-react-native/icons/lightbulb';
import Link2Icon from 'lucide-react-native/icons/link-2';
import ListIcon from 'lucide-react-native/icons/list';
import LocateIcon from 'lucide-react-native/icons/locate';
import LocateFixedIcon from 'lucide-react-native/icons/locate-fixed';
import LockIcon from 'lucide-react-native/icons/lock';
import LockOpenIcon from 'lucide-react-native/icons/lock-open';
import LogInIcon from 'lucide-react-native/icons/log-in';
import LogOutIcon from 'lucide-react-native/icons/log-out';
import MapPinIcon from 'lucide-react-native/icons/map-pin';
import MegaphoneIcon from 'lucide-react-native/icons/megaphone';
import MessageCircleIcon from 'lucide-react-native/icons/message-circle';
import MessageCircleMoreIcon from 'lucide-react-native/icons/message-circle-more';
import MessagesSquareIcon from 'lucide-react-native/icons/messages-square';
import MicIcon from 'lucide-react-native/icons/mic';
import MicOffIcon from 'lucide-react-native/icons/mic-off';
import MinusIcon from 'lucide-react-native/icons/minus';
import MoonIcon from 'lucide-react-native/icons/moon';
import MusicIcon from 'lucide-react-native/icons/music';
import NavigationIcon from 'lucide-react-native/icons/navigation';
import NetworkIcon from 'lucide-react-native/icons/network';
import PaperclipIcon from 'lucide-react-native/icons/paperclip';
import PauseIcon from 'lucide-react-native/icons/pause';
import PencilIcon from 'lucide-react-native/icons/pencil';
import PencilLineIcon from 'lucide-react-native/icons/pencil-line';
import PhoneIcon from 'lucide-react-native/icons/phone';
import PinIcon from 'lucide-react-native/icons/pin';
import PlaneIcon from 'lucide-react-native/icons/plane';
import PlayIcon from 'lucide-react-native/icons/play';
import PlusIcon from 'lucide-react-native/icons/plus';
import QrCodeIcon from 'lucide-react-native/icons/qr-code';
import RadioIcon from 'lucide-react-native/icons/radio';
import Redo2Icon from 'lucide-react-native/icons/redo-2';
import RefreshCwIcon from 'lucide-react-native/icons/refresh-cw';
import ReplyIcon from 'lucide-react-native/icons/reply';
import RotateCwIcon from 'lucide-react-native/icons/rotate-cw';
import SaveIcon from 'lucide-react-native/icons/save';
import ScanLineIcon from 'lucide-react-native/icons/scan-line';
import ScissorsIcon from 'lucide-react-native/icons/scissors';
import SearchIcon from 'lucide-react-native/icons/search';
import SendIcon from 'lucide-react-native/icons/send';
import SettingsIcon from 'lucide-react-native/icons/settings';
import ShareIcon from 'lucide-react-native/icons/share';
import Share2Icon from 'lucide-react-native/icons/share-2';
import ShieldIcon from 'lucide-react-native/icons/shield';
import ShieldCheckIcon from 'lucide-react-native/icons/shield-check';
import SignalIcon from 'lucide-react-native/icons/signal';
import SkipForwardIcon from 'lucide-react-native/icons/skip-forward';
import SmartphoneIcon from 'lucide-react-native/icons/smartphone';
import SmileIcon from 'lucide-react-native/icons/smile';
import SparklesIcon from 'lucide-react-native/icons/sparkles';
import SquareIcon from 'lucide-react-native/icons/square';
import StarIcon from 'lucide-react-native/icons/star';
import SunIcon from 'lucide-react-native/icons/sun';
import TimerIcon from 'lucide-react-native/icons/timer';
import Trash2Icon from 'lucide-react-native/icons/trash-2';
import TriangleAlertIcon from 'lucide-react-native/icons/triangle-alert';
import TypeIcon from 'lucide-react-native/icons/type';
import Undo2Icon from 'lucide-react-native/icons/undo-2';
import UserIcon from 'lucide-react-native/icons/user';
import UserPlusIcon from 'lucide-react-native/icons/user-plus';
import UsersIcon from 'lucide-react-native/icons/users';
import UsersRoundIcon from 'lucide-react-native/icons/users-round';
import VideoIcon from 'lucide-react-native/icons/video';
import Volume1Icon from 'lucide-react-native/icons/volume-1';
import Volume2Icon from 'lucide-react-native/icons/volume-2';
import VolumeXIcon from 'lucide-react-native/icons/volume-x';
import WifiIcon from 'lucide-react-native/icons/wifi';
import XIcon from 'lucide-react-native/icons/x';
import ZapIcon from 'lucide-react-native/icons/zap';

const LUCIDE: Record<string, React.ComponentType<LucideProps>> = {
  'activity': ActivityIcon,
  'arrow-down': ArrowDownIcon,
  'arrow-left': ArrowLeftIcon,
  'arrow-left-right': ArrowLeftRightIcon,
  'arrow-right': ArrowRightIcon,
  'arrow-up': ArrowUpIcon,
  'ban': BanIcon,
  'battery-medium': BatteryMediumIcon,
  'bell': BellIcon,
  'bluetooth': BluetoothIcon,
  'camera': CameraIcon,
  'car': CarIcon,
  'check': CheckIcon,
  'check-check': CheckCheckIcon,
  'chevron-down': ChevronDownIcon,
  'chevron-left': ChevronLeftIcon,
  'chevron-right': ChevronRightIcon,
  'chevron-up': ChevronUpIcon,
  'circle-alert': CircleAlertIcon,
  'circle-arrow-up': CircleArrowUpIcon,
  'circle-check': CircleCheckIcon,
  'circle-help': CircleHelpIcon,
  'circle-plus': CirclePlusIcon,
  'circle-stop': CircleStopIcon,
  'circle-user-round': CircleUserRoundIcon,
  'circle-x': CircleXIcon,
  'clock': ClockIcon,
  'cloud': CloudIcon,
  'cloud-check': CloudCheckIcon,
  'cloud-off': CloudOffIcon,
  'compass': CompassIcon,
  'copy': CopyIcon,
  'delete': DeleteIcon,
  'download': DownloadIcon,
  'ear': EarIcon,
  'ellipsis': EllipsisIcon,
  'ellipsis-vertical': EllipsisVerticalIcon,
  'external-link': ExternalLinkIcon,
  'eye': EyeIcon,
  'eye-off': EyeOffIcon,
  'file-text': FileTextIcon,
  'flag': FlagIcon,
  'folder-open': FolderOpenIcon,
  'footprints': FootprintsIcon,
  'gauge': GaugeIcon,
  'gift': GiftIcon,
  'globe': GlobeIcon,
  'heart': HeartIcon,
  'heart-pulse': HeartPulseIcon,
  'house': HouseIcon,
  'id-card': IdCardIcon,
  'image': ImageIcon,
  'images': ImagesIcon,
  'info': InfoIcon,
  'key-round': KeyRoundIcon,
  'languages': LanguagesIcon,
  'layout-grid': LayoutGridIcon,
  'lightbulb': LightbulbIcon,
  'link-2': Link2Icon,
  'list': ListIcon,
  'locate': LocateIcon,
  'locate-fixed': LocateFixedIcon,
  'lock': LockIcon,
  'lock-open': LockOpenIcon,
  'log-in': LogInIcon,
  'log-out': LogOutIcon,
  'map-pin': MapPinIcon,
  'megaphone': MegaphoneIcon,
  'message-circle': MessageCircleIcon,
  'message-circle-more': MessageCircleMoreIcon,
  'messages-square': MessagesSquareIcon,
  'mic': MicIcon,
  'mic-off': MicOffIcon,
  'minus': MinusIcon,
  'moon': MoonIcon,
  'music': MusicIcon,
  'navigation': NavigationIcon,
  'network': NetworkIcon,
  'paperclip': PaperclipIcon,
  'pause': PauseIcon,
  'pencil': PencilIcon,
  'pencil-line': PencilLineIcon,
  'phone': PhoneIcon,
  'pin': PinIcon,
  'plane': PlaneIcon,
  'play': PlayIcon,
  'plus': PlusIcon,
  'qr-code': QrCodeIcon,
  'radio': RadioIcon,
  'redo-2': Redo2Icon,
  'refresh-cw': RefreshCwIcon,
  'reply': ReplyIcon,
  'rotate-cw': RotateCwIcon,
  'save': SaveIcon,
  'scan-line': ScanLineIcon,
  'scissors': ScissorsIcon,
  'search': SearchIcon,
  'send': SendIcon,
  'settings': SettingsIcon,
  'share': ShareIcon,
  'share-2': Share2Icon,
  'shield': ShieldIcon,
  'shield-check': ShieldCheckIcon,
  'signal': SignalIcon,
  'skip-forward': SkipForwardIcon,
  'smartphone': SmartphoneIcon,
  'smile': SmileIcon,
  'sparkles': SparklesIcon,
  'square': SquareIcon,
  'star': StarIcon,
  'sun': SunIcon,
  'timer': TimerIcon,
  'trash-2': Trash2Icon,
  'triangle-alert': TriangleAlertIcon,
  'type': TypeIcon,
  'undo-2': Undo2Icon,
  'user': UserIcon,
  'user-plus': UserPlusIcon,
  'users': UsersIcon,
  'users-round': UsersRoundIcon,
  'video': VideoIcon,
  'volume-1': Volume1Icon,
  'volume-2': Volume2Icon,
  'volume-x': VolumeXIcon,
  'wifi': WifiIcon,
  'x': XIcon,
  'zap': ZapIcon,
};

export const ICON_STROKE = { default: 1.8, active: 2.2, thin: 1.5 } as const;

type IoniconGlyph = keyof typeof RealIonicons.glyphMap;

export interface IconProps {
  name: IoniconGlyph;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
  /** Heavier stroke for active tabs / SOS. */
  strokeWidth?: number;
  accessibilityLabel?: string;
}

function IonCompat({ name, size = 24, color = '#000', style, strokeWidth = ICON_STROKE.default, accessibilityLabel }: IconProps) {
  const lucideName = IONICON_TO_LUCIDE[name];
  const Cmp = lucideName ? LUCIDE[lucideName] : undefined;
  if (!Cmp) return <RealIonicons name={name} size={size} color={color} style={style} accessibilityLabel={accessibilityLabel} />;
  const glyph = <Cmp size={size} color={color} strokeWidth={strokeWidth} style={style as never} />;
  // Without a label the glyph is decorative (the touchable around it carries the label).
  return accessibilityLabel ? (
    <View accessible accessibilityLabel={accessibilityLabel}>
      {glyph}
    </View>
  ) : (
    glyph
  );
}

export const Ionicons = Object.assign(IonCompat, { glyphMap: RealIonicons.glyphMap });
export const Icon = Ionicons;
