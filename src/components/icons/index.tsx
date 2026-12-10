// 앱 아이콘 단일 정본 — lucide(참고 앱·PC 앱과 같은 글자체). 이름과 weight 는 기존 호출부 그대로 받는다.
//  weight bold → 굵은 선, fill → 안이 빈 도형만 채운다(체크·느낌표가 든 도형은 채우면 속이 안 보여 선을 굵게).
//  브랜드 로고는 lucide 에 없어 phosphor 를 그대로 쓴다.
import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import {
  ALargeSmall as LALargeSmall,
  ArrowBigRight as LArrowBigRight,
  ArrowDown as LArrowDown,
  ArrowLeft as LArrowLeft,
  ArrowLeftToLine as LArrowLeftToLine,
  ArrowRight as LArrowRight,
  ArrowRightToLine as LArrowRightToLine,
  ArrowUp as LArrowUp,
  ArrowUpNarrowWide as LArrowUpNarrowWide,
  ArrowUpToLine as LArrowUpToLine,
  BadgeCheck as LBadgeCheck,
  Bell as LBell,
  Bot as LBot,
  Briefcase as LBriefcase,
  Cpu as LCpu,
  Camera as LCamera,
  Check as LCheck,
  ChevronDown as LChevronDown,
  ChevronLeft as LChevronLeft,
  ChevronRight as LChevronRight,
  ChevronUp as LChevronUp,
  ChevronsUpDown as LChevronsUpDown,
  Circle as LCircle,
  CircleAlert as LCircleAlert,
  CircleCheck as LCircleCheck,
  CircleDashed as LCircleDashed,
  CircleEllipsis as LCircleEllipsis,
  CirclePlay as LCirclePlay,
  CircleQuestionMark as LCircleQuestionMark,
  ClipboardList as LClipboardList,
  Clock as LClock,
  Cloud as LCloud,
  CloudUpload as LCloudUpload,
  Code as LCode,
  Columns2 as LColumns2,
  Command as LCommand,
  Compass as LCompass,
  Copy as LCopy,
  CornerDownLeft as LCornerDownLeft,
  CreditCard as LCreditCard,
  Crosshair as LCrosshair,
  Delete as LDelete,
  Download as LDownload,
  Ellipsis as LEllipsis,
  EllipsisVertical as LEllipsisVertical,
  ExternalLink as LExternalLink,
  Eye as LEye,
  File as LFile,
  FilePlus as LFilePlus,
  FileText as LFileText,
  FlaskConical as LFlaskConical,
  Folder as LFolder,
  FolderOpen as LFolderOpen,
  FolderPlus as LFolderPlus,
  GalleryVerticalEnd as LGalleryVerticalEnd,
  Gauge as LGauge,
  Gift as LGift,
  GitBranch as LGitBranch,
  GitFork as LGitFork,
  Quote as LQuote,
  Globe as LGlobe,
  GraduationCap as LGraduationCap,
  History as LHistory,
  House as LHouse,
  Image as LImage,
  Images as LImages,
  Info as LInfo,
  Keyboard as LKeyboard,
  Laptop as LLaptop,
  Library as LLibrary,
  Lightbulb as LLightbulb,
  Link as LLink,
  List as LList,
  ListChecks as LListChecks,
  ListTree as LListTree,
  Lock as LLock,
  LockOpen as LLockOpen,
  LogIn as LLogIn,
  Maximize as LMaximize,
  Maximize2 as LMaximize2,
  Megaphone as LMegaphone,
  Menu as LMenu,
  MessageCircle as LMessageCircle,
  MessageCircleMore as LMessageCircleMore,
  Mic as LMic,
  Minus as LMinus,
  Monitor as LMonitor,
  Moon as LMoon,
  Newspaper as LNewspaper,
  Palette as LPalette,
  PanelLeft as LPanelLeft,
  Paperclip as LPaperclip,
  Pause as LPause,
  PenTool as LPenTool,
  Pencil as LPencil,
  Pin as LPin,
  Play as LPlay,
  Plug as LPlug,
  Plus as LPlus,
  Power as LPower,
  Receipt as LReceipt,
  RefreshCw as LRefreshCw,
  Rocket as LRocket,
  RotateCcw as LRotateCcw,
  RotateCw as LRotateCw,
  Scissors as LScissors,
  Search as LSearch,
  Send as LSend,
  Settings as LSettings,
  Share2 as LShare2,
  ShieldCheck as LShieldCheck,
  SlidersHorizontal as LSlidersHorizontal,
  Smartphone as LSmartphone,
  Sparkles as LSparkles,
  Sprout as LSprout,
  Square as LSquare,
  SquareCheck as LSquareCheck,
  SquareKanban as LSquareKanban,
  SquarePen as LSquarePen,
  SquareTerminal as LSquareTerminal,
  Star as LStar,
  Sun as LSun,
  Table as LTable,
  Target as LTarget,
  Trash2 as LTrash2,
  TriangleAlert as LTriangleAlert,
  Unlink as LUnlink,
  Upload as LUpload,
  User as LUser,
  Users as LUsers,
  Volume1 as LVolume1,
  Volume2 as LVolume2,
  Wifi as LWifi,
  WifiOff as LWifiOff,
  Wrench as LWrench,
  X as LX,
  Zap as LZap,
  type LucideIcon,
} from 'lucide-react-native';

export type IconWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone';
export type IconProps = { size?: number; color?: string; weight?: IconWeight; style?: StyleProp<ViewStyle>; opacity?: number; testID?: string };
export type Icon = React.ComponentType<IconProps>;

function wrap(L: LucideIcon, solid = false): Icon {
  const W = ({ size = 20, color = 'currentColor', weight = 'regular', ...rest }: IconProps) => (
    <L size={size} color={color} strokeWidth={weight === 'bold' || (weight === 'fill' && !solid) ? 2.4 : 2}
      fill={weight === 'fill' && solid ? color : 'none'} {...rest} />
  );
  return W;
}

export const ArrowClockwise = wrap(LRotateCw);
export const ArrowCounterClockwise = wrap(LRotateCcw);
export const ArrowDown = wrap(LArrowDown);
export const ArrowElbowDownLeft = wrap(LCornerDownLeft);
export const ArrowFatLineLeft = wrap(LArrowLeftToLine);
export const ArrowFatLineRight = wrap(LArrowRightToLine);
export const ArrowFatRight = wrap(LArrowBigRight);
export const ArrowLeft = wrap(LArrowLeft);
export const ArrowLineUp = wrap(LArrowUpToLine);
export const ArrowRight = wrap(LArrowRight);
export const ArrowSquareOut = wrap(LExternalLink);
export const ArrowUp = wrap(LArrowUp);
export const ArrowsClockwise = wrap(LRefreshCw);
export const ArrowsOutSimple = wrap(LMaximize2);
export const Article = wrap(LNewspaper);
export const Backspace = wrap(LDelete);
export const Bell = wrap(LBell);
export const Books = wrap(LLibrary);
export const Briefcase = wrap(LBriefcase);
export const Camera = wrap(LCamera);
export const Cards = wrap(LGalleryVerticalEnd);
export const CaretDown = wrap(LChevronDown);
export const CaretLeft = wrap(LChevronLeft);
export const CaretRight = wrap(LChevronRight);
export const CaretUp = wrap(LChevronUp);
export const CaretUpDown = wrap(LChevronsUpDown);
export const ChatCircle = wrap(LMessageCircle);
export const ChatCircleDots = wrap(LMessageCircleMore);
export const Check = wrap(LCheck);
export const CheckCircle = wrap(LCircleCheck);
export const CheckSquare = wrap(LSquareCheck);
export const Circle = wrap(LCircle, true);
export const CircleDashed = wrap(LCircleDashed);
export const ClipboardText = wrap(LClipboardList);
export const Clock = wrap(LClock);
export const ClockCounterClockwise = wrap(LHistory);
export const Cloud = wrap(LCloud);
export const CloudArrowUp = wrap(LCloudUpload);
export const Code = wrap(LCode);
export const Command = wrap(LCommand);
export const Compass = wrap(LCompass);
export const Copy = wrap(LCopy);
export const CopySimple = wrap(LCopy);
export const CornersOut = wrap(LMaximize);
export const CreditCard = wrap(LCreditCard);
export const Crosshair = wrap(LCrosshair);
export const Desktop = wrap(LMonitor);
export const DeviceMobile = wrap(LSmartphone);
export const DotsThree = wrap(LEllipsis);
export const DotsThreeCircle = wrap(LCircleEllipsis);
export const DotsThreeVertical = wrap(LEllipsisVertical);
export const DownloadSimple = wrap(LDownload);
export const Eye = wrap(LEye);
export const File = wrap(LFile);
export const FilePlus = wrap(LFilePlus);
export const FileText = wrap(LFileText);
export const Flask = wrap(LFlaskConical);
export const Folder = wrap(LFolder);
export const FolderOpen = wrap(LFolderOpen);
export const FolderPlus = wrap(LFolderPlus);
export const Gauge = wrap(LGauge);
export const Gear = wrap(LSettings);
export const GearSix = wrap(LSettings);
export const Gift = wrap(LGift);
export const GitBranch = wrap(LGitBranch);
export const GitFork = wrap(LGitFork);
export const Quotes = wrap(LQuote);
export const Globe = wrap(LGlobe);
export const GraduationCap = wrap(LGraduationCap);
export const House = wrap(LHouse);
export const Image = wrap(LImage);
export const Images = wrap(LImages);
export const Info = wrap(LInfo);
export const Kanban = wrap(LSquareKanban);
export const KeyReturn = wrap(LCornerDownLeft);
export const Keyboard = wrap(LKeyboard);
export const Laptop = wrap(LLaptop);
export const Lightbulb = wrap(LLightbulb);
export const Lightning = wrap(LZap);
export const Link = wrap(LLink);
export const LinkBreak = wrap(LUnlink);
export const List = wrap(LMenu);
export const ListBullets = wrap(LList);
export const ListChecks = wrap(LListChecks);
export const Lock = wrap(LLock);
export const LockKeyOpen = wrap(LLockOpen);
export const MagnifyingGlass = wrap(LSearch);
export const Megaphone = wrap(LMegaphone);
export const Microphone = wrap(LMic);
export const Minus = wrap(LMinus);
export const Moon = wrap(LMoon);
export const NotePencil = wrap(LSquarePen);
export const Palette = wrap(LPalette);
export const PaperPlaneTilt = wrap(LSend);
export const Paperclip = wrap(LPaperclip);
export const Pause = wrap(LPause, true);
export const PenNib = wrap(LPenTool);
export const PencilSimple = wrap(LPencil);
export const Plant = wrap(LSprout);
export const Play = wrap(LPlay, true);
export const PlayCircle = wrap(LCirclePlay);
export const Plugs = wrap(LPlug);
export const Plus = wrap(LPlus);
export const Power = wrap(LPower);
export const PushPin = wrap(LPin, true);
export const Question = wrap(LCircleQuestionMark);
export const Receipt = wrap(LReceipt);
export const Robot = wrap(LBot);
export const Cpu = wrap(LCpu);
export const Rocket = wrap(LRocket);
export const RocketLaunch = wrap(LRocket);
export const Scissors = wrap(LScissors);
export const SealCheck = wrap(LBadgeCheck);
export const ShareNetwork = wrap(LShare2);
export const ShieldCheck = wrap(LShieldCheck);
export const SidebarSimple = wrap(LPanelLeft);
export const SignIn = wrap(LLogIn);
export const SlidersHorizontal = wrap(LSlidersHorizontal);
export const SortAscending = wrap(LArrowUpNarrowWide);
export const Sparkle = wrap(LSparkles);
export const SpeakerHigh = wrap(LVolume2);
export const SpeakerLow = wrap(LVolume1);
export const Square = wrap(LSquare, true);
export const SquareSplitHorizontal = wrap(LColumns2);
export const Star = wrap(LStar, true);
export const Stop = wrap(LSquare, true);
export const Sun = wrap(LSun);
export const Table = wrap(LTable);
export const Target = wrap(LTarget);
export const TerminalWindow = wrap(LSquareTerminal);
export const TextAa = wrap(LALargeSmall);
export const Trash = wrap(LTrash2);
export const TreeStructure = wrap(LListTree);
export const UploadSimple = wrap(LUpload);
export const User = wrap(LUser);
export const UsersThree = wrap(LUsers);
export const Warning = wrap(LTriangleAlert);
export const WarningCircle = wrap(LCircleAlert);
export const WifiHigh = wrap(LWifi);
export const WifiSlash = wrap(LWifiOff);
export const Wrench = wrap(LWrench);
export const X = wrap(LX);
export { AppStoreLogo, AppleLogo, GithubLogo, InstagramLogo, WindowsLogo, YoutubeLogo } from 'phosphor-react-native';
