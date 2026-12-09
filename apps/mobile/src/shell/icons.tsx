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

const glyphs = {
  "status-requested": {
    strokeWidth: 1.75,
    shapes: [{ d: "M5.5 21V3.5" }, { d: "M5.5 4h12l-2.5 4.5 2.5 4.5h-12" }],
  },
  "status-approved": {
    strokeWidth: 1.75,
    shapes: [{ circle: [12, 12, 8.5] }, { d: "M8.25 12.25l2.5 2.5 5-5.25" }],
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
  today: {
    strokeWidth: 1.8,
    shapes: [{ rect: [4, 3, 16, 18, 2] }, { d: "M8 8h8M8 12h8M8 16h5" }],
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
  parts: {
    strokeWidth: 1.8,
    shapes: [
      {
        d: "M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z",
      },
    ],
  },
  inbox: {
    strokeWidth: 1.8,
    shapes: [{ rect: [3, 5, 18, 14, 2] }, { d: "m3 8 9 6 9-6" }],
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
  "chevron-down": { strokeWidth: 2.4, shapes: [{ d: "M6 9l6 6 6-6" }] },
  "chevron-right": { strokeWidth: 2.4, shapes: [{ d: "M9 5l7 7-7 7" }] },
  "chevron-left": { strokeWidth: 2.4, shapes: [{ d: "M15 5l-7 7 7 7" }] },
  "chevron-up-down": {
    strokeWidth: 2.4,
    shapes: [{ d: "M8 9l4-4 4 4M8 15l4 4 4-4" }],
  },
  "arrow-left": { strokeWidth: 2, shapes: [{ d: "M19 12H5M11 6l-6 6 6 6" }] },
  check: { strokeWidth: 2.4, shapes: [{ d: "M5 12.5l4.5 4.5L19 7.5" }] },
  close: { shapes: [{ d: "M6 6l12 12M18 6L6 18" }] },
  pin: {
    shapes: [
      { d: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" },
      { circle: [12, 10, 2.5] },
    ],
  },
  "pin-plus": {
    shapes: [
      { d: "M11 20.5s-6-5.2-6-10.5a6 6 0 0 1 11.6-2.2" },
      { circle: [11, 10, 2.2] },
      { d: "M18 13v6M15 16h6" },
    ],
  },
  search: {
    strokeWidth: 2,
    shapes: [{ circle: [11, 11, 6.5] }, { d: "M20 20l-4.2-4.2" }],
  },
  "search-x": {
    strokeWidth: 2,
    shapes: [
      { circle: [11, 11, 6.5] },
      { d: "M20 20l-4.2-4.2M8.8 8.8l4.4 4.4M13.2 8.8l-4.4 4.4" },
    ],
  },
  pencil: {
    shapes: [{ d: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" }],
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
  clock: { shapes: [{ d: "M12 7v5l3 2" }, { circle: [12, 12, 9] }] },
  sliders: {
    shapes: [
      { d: "M4 8h3M11 8h9M4 16h9M17 16h3" },
      { circle: [9, 8, 2] },
      { circle: [15, 16, 2] },
    ],
  },
  phone: { shapes: [{ rect: [6, 2, 12, 20, 2] }, { d: "M11 18h2" }] },
  "no-connection": {
    shapes: [
      {
        d: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.9M16.9 11.3A10 10 0 0 1 19 13M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5c4-.4 8.1.9 11.3 3.8",
      },
      { circle: [12, 20, 0.75], fill: true },
    ],
  },
  plus: { shapes: [{ d: "M12 5v14M5 12h14" }] },
  layers: {
    shapes: [
      { d: "M12 3.5 3 8l9 4.5L21 8zM3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5" },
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
  history: {
    strokeWidth: 1.8,
    shapes: [{ d: "M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4M12 8v4.5l3 2" }],
  },
  archive: {
    shapes: [
      { rect: [3.5, 4.5, 17, 4, 1] },
      { d: "M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" },
    ],
  },
  "more-horizontal": {
    shapes: [
      { circle: [6, 12, 1.25], fill: true },
      { circle: [12, 12, 1.25], fill: true },
      { circle: [18, 12, 1.25], fill: true },
    ],
  },
  "more-vertical": {
    shapes: [
      { circle: [12, 6, 1.25], fill: true },
      { circle: [12, 12, 1.25], fill: true },
      { circle: [12, 18, 1.25], fill: true },
    ],
  },
  info: {
    shapes: [
      { circle: [12, 12, 9] },
      { d: "M12 11v5.5" },
      { circle: [12, 7.75, 0.75], fill: true },
    ],
  },
  lock: {
    shapes: [{ rect: [5, 11, 14, 10, 2] }, { d: "M8 11V7.5a4 4 0 0 1 8 0V11" }],
  },
  "document-file": {
    shapes: [{ d: "M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6" }],
  },
  "document-image": {
    shapes: [
      { rect: [3, 4, 18, 16, 2] },
      { circle: [9, 9, 1.5] },
      { d: "M3 17l5-4 4 3 4-5 5 5" },
    ],
  },
  "document-table": {
    shapes: [
      { rect: [3, 4, 18, 16, 2] },
      { d: "M3 9h18M3 14h18M9 9v11M15 9v11" },
    ],
  },
  upload: { shapes: [{ d: "M12 15.5V4M7.5 8.5 12 4l4.5 4.5M5 20h14" }] },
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
  globe: {
    shapes: [
      { circle: [12, 12, 9] },
      {
        d: "M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
      },
    ],
  },
  eye: {
    shapes: [
      {
        d: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z",
      },
      { circle: [12, 12, 3] },
    ],
  },
  "eye-off": {
    shapes: [
      {
        d: "M3 3l18 18M10.6 6.1A9 9 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.6 3.3M6.6 7.6C4 9.3 2.5 12 2.5 12s3.5 6 9.5 6a9 9 0 0 0 4.3-1.1M9.9 10a3 3 0 0 0 4.1 4.1",
      },
    ],
  },
  "people-search": {
    shapes: [{ circle: [11, 11, 6.5] }, { d: "M20 20l-4.4-4.4" }],
  },
  share: {
    shapes: [
      {
        d: "M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7",
      },
    ],
  },
  flag: {
    strokeWidth: 1.8,
    shapes: [{ d: "M6 21V4M6 4h11l-2 4 2 4H6" }],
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
  camera: {
    strokeWidth: 1.8,
    shapes: [
      { d: "M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10H4z" },
      { circle: [12, 12.5, 3.5] },
    ],
  },
  mic: {
    strokeWidth: 1.8,
    shapes: [
      { rect: [9, 3, 6, 11, 3] },
      { d: "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" },
    ],
  },
  // The web `image` glyph (apps/web/src/shell/Icon.tsx): the main photo action.
  image: {
    shapes: [
      { rect: [4, 5, 16, 14, 2] },
      { circle: [9, 10, 1.5] },
      { d: "M20 16l-4.5-4.5L7 19" },
    ],
  },
  "image-off": {
    strokeWidth: 1.8,
    shapes: [
      { d: "M4 4l16 16" },
      { d: "M8.5 5H18a1 1 0 0 1 1 1v9.5M19 19H6a1 1 0 0 1-1-1V5.5" },
      { d: "M5 16l4-4 4 4" },
    ],
  },
  "mic-off": {
    strokeWidth: 1.8,
    shapes: [
      { d: "M4 4l16 16" },
      { d: "M9 9v2a3 3 0 0 0 5.1 2.1M15 10.5V6a3 3 0 0 0-5.7-1.3" },
      {
        d: "M5.5 11a6.5 6.5 0 0 0 10.4 5.2M18.5 11a6.5 6.5 0 0 1-.6 2.7M12 17.5V21",
      },
    ],
  },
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
  timer: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [12, 13.5, 7.5] },
      { d: "M12 13.5V9.75M10 2.75h4M18.25 6.75l1.25-1.25" },
    ],
  },
  part: {
    strokeWidth: 1.75,
    shapes: [
      { d: "M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9Z" },
      { circle: [12, 12, 3] },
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
  person: {
    strokeWidth: 1.75,
    shapes: [
      { circle: [12, 8.5, 3.5] },
      { d: "M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" },
    ],
  },
  moon: {
    strokeWidth: 1.75,
    shapes: [{ d: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" }],
  },
  mail: {
    strokeWidth: 1.75,
    shapes: [{ rect: [3, 5.5, 18, 13, 2] }, { d: "m3.5 7 8.5 6 8.5-6" }],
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

export type IconName = keyof typeof glyphs;

function ShapeView({ shape, color }: { shape: Shape; color: string }) {
  const paint = shape.fill
    ? { fill: color, stroke: "none" }
    : { stroke: color, strokeWidth: shape.strokeWidth };
  if ("d" in shape) return <Path d={shape.d} {...paint} />;
  if ("rect" in shape) {
    const [x, y, width, height, rx] = shape.rect;
    return (
      <Rect x={x} y={y} width={width} height={height} rx={rx} {...paint} />
    );
  }
  const [cx, cy, r] = shape.circle;
  return <Circle cx={cx} cy={cy} r={r} {...paint} />;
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
  const glyph: Glyph = glyphs[name];
  const box = glyph.viewBox ?? 24;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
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
    </View>
  );
}
