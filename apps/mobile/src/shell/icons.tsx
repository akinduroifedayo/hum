import Archive from "lucide-react-native/icons/archive";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import Camera from "lucide-react-native/icons/camera";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import ClipboardList from "lucide-react-native/icons/clipboard-list";
import Clock from "lucide-react-native/icons/clock";
import Download from "lucide-react-native/icons/download";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import EllipsisVertical from "lucide-react-native/icons/ellipsis-vertical";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import FileImage from "lucide-react-native/icons/file-image";
import FileSpreadsheet from "lucide-react-native/icons/file-spreadsheet";
import FileText from "lucide-react-native/icons/file-text";
import Flag from "lucide-react-native/icons/flag";
import Globe from "lucide-react-native/icons/globe";
import History from "lucide-react-native/icons/history";
import Image from "lucide-react-native/icons/image";
import ImageOff from "lucide-react-native/icons/image-off";
import Info from "lucide-react-native/icons/info";
import Layers from "lucide-react-native/icons/layers";
import List from "lucide-react-native/icons/list";
import LockKeyhole from "lucide-react-native/icons/lock-keyhole";
import Mail from "lucide-react-native/icons/mail";
import MapPin from "lucide-react-native/icons/map-pin";
import MapPinPlus from "lucide-react-native/icons/map-pin-plus";
import Mic from "lucide-react-native/icons/mic";
import MicOff from "lucide-react-native/icons/mic-off";
import Minus from "lucide-react-native/icons/minus";
import Moon from "lucide-react-native/icons/moon";
import Pencil from "lucide-react-native/icons/pencil";
import Phone from "lucide-react-native/icons/phone";
import Plus from "lucide-react-native/icons/plus";
import ReceiptText from "lucide-react-native/icons/receipt-text";
import Search from "lucide-react-native/icons/search";
import SearchX from "lucide-react-native/icons/search-x";
import Share2 from "lucide-react-native/icons/share-2";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Sparkles from "lucide-react-native/icons/sparkles";
import Upload from "lucide-react-native/icons/upload";
import UserRound from "lucide-react-native/icons/user-round";
import UserRoundPlus from "lucide-react-native/icons/user-round-plus";
import X from "lucide-react-native/icons/x";
import type { ReactElement } from "react";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { brandGlyphs } from "./brand-icons.ts";

type Shape = (
  | { d: string }
  | { rect: readonly [x: number, y: number, w: number, h: number, rx?: number] }
  | { circle: readonly [cx: number, cy: number, r: number] }
) & {
  fill?: true;
  muted?: true;
  strokeWidth?: number;
};

interface Glyph {
  viewBox?: number;
  strokeWidth?: number;
  shapes: readonly Shape[];
}

const actions = {
  search: Search,
  pencil: Pencil,
  pin: MapPin,
  close: X,
  plus: Plus,
  "eye-off": EyeOff,
  eye: Eye,
  "chevron-down": ChevronDown,
  "chevron-right": ChevronRight,
  archive: Archive,
  "chevron-up": ChevronUp,
  download: Download,
  minus: Minus,
  "arrow-up-right": ArrowUpRight,
  history: History,
  "image-off": ImageOff,
  "mic-off": MicOff,
  info: Info,
  clock: Clock,
  work: ClipboardList,
  phone: Phone,
  lock: LockKeyhole,
  mail: Mail,
  flag: Flag,
  "pin-plus": MapPinPlus,
  "search-x": SearchX,
  camera: Camera,
  calendar: CalendarDays,
  receipt: ReceiptText,
  "shield-check": ShieldCheck,
  sparkles: Sparkles,
  "more-horizontal": Ellipsis,
  "more-vertical": EllipsisVertical,
  moon: Moon,
  image: Image,
  sliders: SlidersHorizontal,
  contents: List,
  share: Share2,
  person: UserRound,
  "person-plus": UserRoundPlus,
  upload: Upload,
  globe: Globe,
  mic: Mic,
  layers: Layers,
  "document-file": FileText,
  "document-image": FileImage,
  "document-table": FileSpreadsheet,
};
const glyphs = {
  "status-requested": {
    strokeWidth: 1.75,
    shapes: [{ d: "M5.5 21V3.5" }, { d: "M5.5 4h12l-2.5 4.5 2.5 4.5h-12" }],
  },
  "approval-rejected": {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M9 9l6 6M15 9l-6 6" }],
  },
  "status-approved": {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M8.25 12.25l2.5 2.5 5-5.25" }],
  },
  "status-to-plan": {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M20.3 13.85A8.5 8.5 0 0 1 17.75 18.26M14.54 20.11A8.5 8.5 0 0 1 9.46 20.11M6.25 18.26A8.5 8.5 0 0 1 3.7 13.85M3.7 10.15A8.5 8.5 0 0 1 6.25 5.74M9.46 3.89A8.5 8.5 0 0 1 14.54 3.89M17.75 5.74A8.5 8.5 0 0 1 20.3 10.15",
      },
    ],
  },
  "status-planned": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3, 5, 18, 16, 2] },
      { d: "M3 9.5h18M8 3v4M16 3v4M9 9.5V21M15 9.5V21" },
    ],
  },
  "status-scheduled": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3.5, 5, 17, 15, 2] },
      { d: "M3.5 9.5h17M8 3v4M16 3v4" },
      { d: "M9 14.75l2 2 4-4" },
    ],
  },
  "status-started": {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M8 5.6v12.8a1 1 0 0 0 1.53.85l10-6.4a1 1 0 0 0 0-1.7l-10-6.4A1 1 0 0 0 8 5.6Z",
      },
    ],
  },
  "status-complete": {
    strokeWidth: 1.75,
    shapes: [{ d: "M5 12.5l4.5 4.5L19 7.5" }],
  },
  "status-closed": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [3, 4, 18, 4.5, 1] },
      { d: "M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5M10 12.5h4" },
    ],
  },
  assets: {
    strokeWidth: 1.85,
    shapes: [
      { rect: [3, 6.5, 13.5, 11, 2] },
      {
        d: "M7.5 6.5v11M11.5 6.5v11M16.5 9.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3M20.5 12H22",
      },
    ],
  },
  cube: {
    strokeWidth: 1.6,
    shapes: [
      { d: "m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" },
      { d: "m4 7.5 8 4.5 8-4.5M12 12v9" },
    ],
  },
  "assets-tile": {
    viewBox: 32,
    strokeWidth: 1.5,
    shapes: [
      { rect: [4, 9, 18, 14, 2.5] },
      { d: "M8.5 9v14M13 9v14M17.5 9v14", muted: true, strokeWidth: 1.4 },
      { d: "M22 13h4.5v6H22M26.5 16H29" },
    ],
  },
  scan: {
    strokeWidth: 1.8,
    shapes: [
      {
        d: "M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2",
      },
      { rect: [8, 8, 3, 3], fill: true },
      { rect: [13, 8, 3, 3], fill: true },
      { rect: [8, 13, 3, 3], fill: true },
      { rect: [13, 13, 3, 3], fill: true },
    ],
  },
  "chevron-left": { strokeWidth: 2.4, shapes: [{ d: "M15 5l-7 7 7 7" }] },
  "chevron-up-down": {
    strokeWidth: 2.4,
    shapes: [{ d: "M8 9l4-4 4 4M8 15l4 4 4-4" }],
  },
  "arrow-left": { strokeWidth: 2, shapes: [{ d: "M19 12H5M11 6l-6 6 6 6" }] },
  check: { strokeWidth: 2.4, shapes: [{ d: "M5 12.5l4.5 4.5L19 7.5" }] },
  link: {
    shapes: [
      {
        d: "M10 13.9l4-4M6.2 12.3l-2.3 2.3a3.9 3.9 0 0 0 5.5 5.5l4-4M17.8 11.7l2.3-2.3a3.9 3.9 0 0 0-5.5-5.5l-4 4",
      },
    ],
  },
  "folder-move": {
    shapes: [
      {
        d: "M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7.5z",
      },
      { d: "M9 14h6M12.5 11.5 15 14l-2.5 2.5" },
    ],
  },
  "corner-down-right": {
    strokeWidth: 1.8,
    shapes: [{ d: "M5 5v6a3 3 0 0 0 3 3h11M15 10l4 4-4 4" }],
  },
  building: {
    strokeWidth: 1.8,
    shapes: [
      { d: "M4 20h16M5 20V9.5L12 5l7 4.5V20M9 20v-6.5M12 20v-6.5M15 20v-6.5" },
    ],
  },
  people: {
    shapes: [
      {
        d: "M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15.5 4.9a3.25 3.25 0 0 1 0 6.2M17.5 13.8c2 .7 3.5 2.6 3.5 5.2",
      },
      { circle: [9, 8, 3.25] },
    ],
  },
  torch: {
    shapes: [
      {
        d: "M5 3h14v4l-4 5v8a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-8L5 7zM5 7h14M12 14v2",
      },
    ],
  },
  "no-connection": {
    shapes: [
      {
        d: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.9M16.9 11.3A10 10 0 0 1 19 13M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5c4-.4 8.1.9 11.3 3.8",
      },
      { circle: [12, 20, 0.75], fill: true },
    ],
  },
  // Brand icons (brand/icons/*.svg): checklist step types (#171).
  checklist: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M10 6.5h10M10 12h10M10 17.5h10" },
      { d: "M3.5 6.5l1.5 1.5 2.5-3M3.5 12l1.5 1.5 2.5-3" },
      { d: "M4 17.5h2.5" },
    ],
  },
  reading: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M4 17.5a8 8 0 1 1 16 0" },
      { d: "M12 17.5l4-5.5" },
      { d: "M3 20.5h18" },
    ],
  },
  note: {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M5.5 3.5h9l4 4v12a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z",
      },
      { d: "M14 3.5v4.5h4.5M8 12.5h8M8 16.5h5" },
    ],
  },
  warning: {
    shapes: [
      {
        d: "M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z",
      },
      { d: "M12 9.5V14" },
      { circle: [12, 17, 0.75], fill: true },
    ],
  },
  alert: {
    shapes: [
      { circle: [12, 12, 9] },
      { d: "M12 7.5V13" },
      { circle: [12, 16.5, 0.75], fill: true },
    ],
  },
  // The web's `late-open`: filled, so late work still open never reads as done.
  "late-open": {
    shapes: [
      {
        d: "M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Zm0 4.1c.75 0 1.35.6 1.35 1.35v6.1a1.35 1.35 0 0 1-2.7 0v-6.1c0-.75.6-1.35 1.35-1.35Zm0 9.9a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2Z",
        fill: true,
      },
    ],
  },
  ban: {
    shapes: [{ circle: [12, 12, 9] }, { d: "M5.6 5.6l12.8 12.8" }],
  },
  house: {
    shapes: [{ d: "M4 10.5 12 4l8 6.5V20H4zM10 20v-5h4v5" }],
  },
  waveform: {
    strokeWidth: 2,
    shapes: [{ d: "M5 10v4M8.5 7v10M12 4v16M15.5 8v8M19 10.5v3" }],
  },
  comment: { shapes: [{ d: "M5 5h14v11H9l-4 3zM8 9h8M8 12h6" }] },
  // The web `image` glyph (apps/web/src/shell/Icon.tsx): the main photo action.
  power: { shapes: [{ d: "M12 3v8M6.5 6a8 8 0 1 0 11 0" }] },
  "pause-circle": {
    shapes: [{ circle: [12, 12, 9] }, { d: "M9.5 9v6M14.5 9v6" }],
  },
  // Criticality not scored, as on the web (DESIGN.md › Criticality chip, #674).
  "not-scored": {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z",
      },
      { d: "M10 10.25a2 2 0 1 1 2.75 1.85c-.5.2-.75.6-.75 1.15v.5M12 17v.01" },
    ],
  },
  play: { shapes: [{ d: "M8 5.5v13l10.5-6.5z", fill: true }] },
  pause: {
    shapes: [
      { rect: [7, 5, 3.5, 14, 1], fill: true },
      { rect: [13.5, 5, 3.5, 14, 1], fill: true },
    ],
  },
  hold: {
    strokeWidth: 1.75,
    shapes: [{ rect: [6, 5, 4, 14, 1.5] }, { rect: [14, 5, 4, 14, 1.5] }],
  },
  // The web's `source-agent`: a chamfered square with two linked nodes (#56).
  "source-agent": {
    strokeWidth: 1.75,
    shapes: [
      { d: "M8 4h8l4 4v8l-4 4H8l-4-4V8z" },
      { circle: [9.5, 12, 1.5] },
      { circle: [14.5, 12, 1.5] },
      { d: "M11 12h2" },
    ],
  },
  "source-integration": {
    strokeWidth: 1.75,
    shapes: [
      { d: "M9 3.5V8M15 3.5V8M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v3.5" },
    ],
  },
  "source-automation": {
    strokeWidth: 1.75,
    shapes: [
      { circle: [5, 12, 1.5] },
      { circle: [18.5, 6.5, 1.5] },
      { circle: [18.5, 17.5, 1.5] },
      { d: "M6.5 12H11M17 6.5h-2a4 4 0 0 0-4 4v3a4 4 0 0 0 4 4h2" },
    ],
  },
  timer: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [12, 13.5, 7.5] },
      { d: "M12 13.5V9.75M10 2.75h4M18.25 6.75l1.25-1.25" },
    ],
  },
  "machine-access": {
    strokeWidth: 1.75,
    shapes: [
      { rect: [2.75, 5, 10, 14, 2] },
      { circle: [7.75, 12, 2.5] },
      { rect: [15.25, 12, 6, 5, 1] },
      { d: "M16.75 12v-1.6a1.5 1.5 0 0 1 3 0V12" },
    ],
  },
  vendor: {
    strokeWidth: 1.75,
    shapes: [
      { rect: [2.5, 6, 11, 9.75, 1.5] },
      { d: "M13.5 9.5h3.75l3.25 3.6v2.65h-7" },
      { circle: [7, 17.75, 1.75] },
      { circle: [17, 17.75, 1.75] },
    ],
  },
  approval: {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M9.75 10.75V8a2.25 2.25 0 1 1 4.5 0v2.75l.75 2.75h4a1 1 0 0 1 1 1V17H3.5v-2.5a1 1 0 0 1 1-1h4.5Z",
      },
      { d: "M5 20.25h14" },
    ],
  },
  information: {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M12 11v5.5M12 7.75h.01" }],
  },
  // Notifications (#409): the kit's additions, all at 1.75.
  bell: {
    strokeWidth: 1.75,
    shapes: [{ d: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15ZM10 21h4" }],
  },
  "bell-off": {
    strokeWidth: 1.75,
    shapes: [
      {
        d: "M8.2 6.3A6 6 0 0 0 6 11v5.5l-1.5 2h12M18 14.5V11a6 6 0 0 0-8.4-5.5M10 21h4M3.5 3.5l17 17",
      },
    ],
  },
  at: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [12, 12, 3.75] },
      { d: "M15.75 12v1.5a2.75 2.75 0 0 0 5.5 0V12a9.25 9.25 0 1 0-3.6 7.3" },
    ],
  },
  push: {
    strokeWidth: 1.75,
    shapes: [
      { rect: [6, 2.75, 12, 18.5, 2.25] },
      { d: "M11 18h2" },
      { circle: [17.5, 5.5, 2.25], fill: true },
    ],
  },
  ...brandGlyphs,
} satisfies Record<string, Glyph>;

export type IconName = keyof typeof glyphs | keyof typeof actions;

function ShapeView({ shape, color }: { shape: Shape; color: string }) {
  const paint = shape.fill
    ? { fill: color, stroke: "none" }
    : { stroke: color, strokeWidth: shape.strokeWidth };
  if ("d" in shape) return <Path d={shape.d} fillRule="evenodd" {...paint} />;
  if ("rect" in shape) {
    const [x, y, width, height, rx] = shape.rect;
    return (
      <Rect x={x} y={y} width={width} height={height} rx={rx} {...paint} />
    );
  }
  const [cx, cy, r] = shape.circle;
  return <Circle cx={cx} cy={cy} r={r} {...paint} />;
}

function isAction(name: IconName): name is keyof typeof actions {
  return Object.hasOwn(actions, name);
}

export function Icon({
  name,
  color,
  mutedColor = color,
  size = 24,
  strokeWidth,
}: {
  name: IconName;
  color: string;
  mutedColor?: string;
  size?: number;
  strokeWidth?: number;
}) {
  let content: ReactElement;
  if (isAction(name)) {
    const Action = actions[name];
    content = (
      <Action size={size} color={color} strokeWidth={strokeWidth ?? 1.8} />
    );
  } else {
    const glyph: Glyph = glyphs[name];
    const box = glyph.viewBox ?? 24;
    content = (
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${box} ${box}`}
        fill="none"
        strokeWidth={strokeWidth ?? glyph.strokeWidth ?? 1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {glyph.shapes.map((shape) => (
          <ShapeView
            key={JSON.stringify(shape)}
            shape={shape}
            color={shape.muted ? mutedColor : color}
          />
        ))}
      </Svg>
    );
  }
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {content}
    </View>
  );
}
