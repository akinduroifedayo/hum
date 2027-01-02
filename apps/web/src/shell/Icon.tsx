import {
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  Flag,
  History,
  ImageOff,
  Info,
  KeyRound,
  ListFilter,
  LockKeyhole,
  LogOut,
  Mail,
  MapPin,
  Maximize2,
  Menu,
  MicOff,
  Minimize2,
  PanelLeft,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  SendHorizontal,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
  Unlink,
  UserRound,
  UserRoundPlus,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { IconId } from "../shell-model.ts";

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
  history: History,
  "shield-check": ShieldCheck,
  "image-off": ImageOff,
  "mic-off": MicOff,
  info: Info,
  clock: Clock,
  phone: Phone,
  lock: LockKeyhole,
  mail: Mail,
  flag: Flag,
  calendar: CalendarDays,
  paperclip: Paperclip,
  gear: Settings,
  doc: FileText,
  receipt: ReceiptText,
  menu: Menu,
  key: KeyRound,
  sidebar: PanelLeft,
  expand: Maximize2,
  shrink: Minimize2,
  more: Ellipsis,
  copy: Copy,
  refresh: RefreshCw,
  download: Download,
  printer: Printer,
  "sign-out": LogOut,
  "person-plus": UserRoundPlus,
  "link-off": Unlink,
  table: Table2,
  filter: ListFilter,
  send: SendHorizontal,
  sparkles: Sparkles,
  star: Star,
  person: UserRound,
};
const paths: Record<Exclude<IconId, keyof typeof actions>, ReactNode> = {
  "status-requested": (
    <>
      <path d="M5.5 21V3.5" />
      <path d="M5.5 4h12l-2.5 4.5 2.5 4.5h-12" />
    </>
  ),
  "status-to-plan": (
    <path d="M20.3 13.85A8.5 8.5 0 0 1 17.75 18.26M14.54 20.11A8.5 8.5 0 0 1 9.46 20.11M6.25 18.26A8.5 8.5 0 0 1 3.7 13.85M3.7 10.15A8.5 8.5 0 0 1 6.25 5.74M9.46 3.89A8.5 8.5 0 0 1 14.54 3.89M17.75 5.74A8.5 8.5 0 0 1 20.3 10.15" />
  ),
  "status-rejected": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  "status-approved": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.25 12.25l2.5 2.5 5-5.25" />
    </>
  ),
  "status-planned": (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v4M16 3v4M9 9.5V21M15 9.5V21" />
    </>
  ),
  "status-scheduled": (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <path d="M9 14.75l2 2 4-4" />
    </>
  ),
  "status-started": (
    <>
      <path d="M8 5.6v12.8a1 1 0 0 0 1.53.85l10-6.4a1 1 0 0 0 0-1.7l-10-6.4A1 1 0 0 0 8 5.6Z" />
    </>
  ),
  "status-complete": (
    <>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </>
  ),
  "status-closed": (
    <>
      <rect x="3" y="4" width="18" height="4.5" rx="1" />
      <path d="M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5M10 12.5h4" />
    </>
  ),
  motor: (
    <>
      <rect x="4" y="7.5" width="12" height="9" rx="2.5" />
      <path d="M8 7.5v9M12 7.5v9" />
      <path d="M16 9.5h2l2 2.5-2 2.5h-2" />
    </>
  ),
  "cad-motor": (
    <>
      <rect x="3" y="6.5" width="13" height="10.5" rx="2.5" />
      <path
        d="M6 6.5v10.5M8.5 6.5v10.5M11 6.5v10.5M13.5 6.5v10.5"
        opacity="0.5"
      />
      <path d="M16 9.5h3.5v4.5H16M19.5 11.75h2.5M21.25 10.75v2" />
      <path d="M6 17v2.5M13.5 17v2.5M4.5 19.5h10.5" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </>
  ),
  bars: <path d="M5 20v-6M9.67 20V9M14.33 20v-5M19 20V7" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5v.01" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4.5M12 17v.01" />
    </>
  ),
  "not-scored": (
    <>
      <path d="M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z" />
      <path d="M10 10.25a2 2 0 1 1 2.75 1.85c-.5.2-.75.6-.75 1.15v.5M12 17v.01" />
    </>
  ),
  "wifi-off": (
    <>
      <path d="M3 3l18 18" />
      <path d="M8.5 16.4a5 5 0 0 1 5.8-.9M5 12.9a10 10 0 0 1 4.1-2.6M15.5 10.5a10 10 0 0 1 3.5 2.4M2 9.3a15 15 0 0 1 3.6-2.5M10.6 5.1A15 15 0 0 1 22 9.3" />
      <path d="M12 20v.01" />
    </>
  ),
  "check-circle": (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.8 2.8L16.5 9.5" />
    </>
  ),
  check: <path d="M5.5 12.5l4 4 9-9" />,
  building: (
    <>
      <path d="M4 20V8.5L10 5v15M10 9l7 2.5V20M3 20h18" />
      <path d="M13 13.5h1.5M13 16.5h1.5M6.5 11h1M6.5 14h1" />
    </>
  ),
  move: (
    <>
      <path d="M4 5v6a3 3 0 0 0 3 3h12" />
      <path d="M15 10l4 4-4 4" />
    </>
  ),
  tree: (
    <>
      <path d="M5 5h3M5 5v14M5 12h3M5 19h3" />
      <path d="M12 5h7M12 12h7M12 19h7" />
    </>
  ),
  "arrow-up": <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5" />,
  "arrow-down": <path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" />,
  minus: <path d="M5 12h14" />,
  // Filled, so a late cycle still open never looks like one done late.
  "late-open": (
    <path
      fill="currentColor"
      stroke="none"
      fillRule="evenodd"
      d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21Zm0 4.1c.75 0 1.35.6 1.35 1.35v6.1a1.35 1.35 0 0 1-2.7 0v-6.1c0-.75.6-1.35 1.35-1.35Zm0 9.9a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2Z"
    />
  ),
  power: <path d="M12 3v8M6.5 6a8 8 0 1 0 11 0" />,
  pause: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9v6M14.5 9v6" />
    </>
  ),
  "kind-text": <path d="M5 6h14M12 6v13M9.5 19h5" />,
  "kind-number": <path d="M9.5 4l-2 16M16.5 4l-2 16M4.5 9h16M3.5 15h16" />,
  "kind-choice": (
    <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
  ),
  "kind-boolean": (
    <>
      <rect x="3" y="7" width="18" height="10" rx="5" />
      <circle cx="16" cy="12" r="2.5" />
    </>
  ),
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  "pause-bars": <path d="M9 5.5v13M15 5.5v13" />,
  ban: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M6.5 6.5l11 11" />
    </>
  ),
  link: (
    <>
      <path d="M10 13.9l4-4M6.2 12.3l-2.3 2.3a3.9 3.9 0 0 0 5.5 5.5l4-4M17.8 11.7l2.3-2.3a3.9 3.9 0 0 0-5.5-5.5l-4 4" />
    </>
  ),
  "source-import": (
    <>
      <path d="M4 13v4.5A1.5 1.5 0 0 0 5.5 19h13a1.5 1.5 0 0 0 1.5-1.5V13" />
      <path d="M12 4v10M8.5 10.5L12 14l3.5-3.5" />
    </>
  ),
  "source-sensor": (
    <>
      <circle cx="12" cy="12" r="1.5" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13" />
    </>
  ),
  "source-agent": (
    <>
      <path d="M8 4h8l4 4v8l-4 4H8l-4-4V8z" />
      <circle cx="9.5" cy="12" r="1.5" />
      <circle cx="14.5" cy="12" r="1.5" />
      <path d="M11 12h2" />
    </>
  ),
  "source-integration": (
    <>
      <path d="M9 3.5V8M15 3.5V8" />
      <path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z" />
      <path d="M12 17v3.5" />
    </>
  ),
  "source-automation": (
    <>
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="18.5" cy="6.5" r="1.5" />
      <circle cx="18.5" cy="17.5" r="1.5" />
      <path d="M6.5 12H11M17 6.5h-2a4 4 0 0 0-4 4v3a4 4 0 0 0 4 4h2" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m20 16-4.5-4.5L7 19" />
    </>
  ),
  hold: (
    <>
      <rect x="6" y="5" width="4" height="14" rx="1.5" />
      <rect x="14" y="5" width="4" height="14" rx="1.5" />
    </>
  ),
  "break-in": (
    <>
      <path d="M10 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5" />
      <path d="M4 4l9 9" />
      <path d="M13 7v6H7" />
    </>
  ),
  site: (
    <>
      <path d="M3 20.5V11l5 3v-3l5 3V4h5.5v16.5Z" />
      <path d="M2.5 20.5h19M7 17.5h2M11.5 17.5h2" />
    </>
  ),
  crew: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16 14.6a4.6 4.6 0 0 1 4.5 4.6" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="5" r="2.5" />
      <path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" />
    </>
  ),
  grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />,
  "work-order": (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 2.75h6v2.5H9z" />
      <path d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4" />
    </>
  ),
  "planner-week": (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v4M16 3v4M9 9.5V21M15 9.5V21" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 13.5V9.75M10 2.75h4M18.25 6.75l1.25-1.25" />
    </>
  ),
  part: (
    <>
      <path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "machine-access": (
    <>
      <rect x="2.75" y="5" width="10" height="14" rx="2" />
      <circle cx="7.75" cy="12" r="2.5" />
      <rect x="15.25" y="12" width="6" height="5" rx="1" />
      <path d="M16.75 12v-1.6a1.5 1.5 0 0 1 3 0V12" />
    </>
  ),
  vendor: (
    <>
      <rect x="2.5" y="6" width="11" height="9.75" rx="1.5" />
      <path d="M13.5 9.5h3.75l3.25 3.6v2.65h-7" />
      <circle cx="7" cy="17.75" r="1.75" />
      <circle cx="17" cy="17.75" r="1.75" />
    </>
  ),
  approval: (
    <>
      <path d="M9.75 10.75V8a2.25 2.25 0 1 1 4.5 0v2.75l.75 2.75h4a1 1 0 0 1 1 1V17H3.5v-2.5a1 1 0 0 1 1-1h4.5Z" />
      <path d="M5 20.25h14" />
    </>
  ),
  information: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.75h.01" />
    </>
  ),
  checklist: (
    <>
      <path d="M10 6.5h10M10 12h10M10 17.5h10" />
      <path d="M3.5 6.5l1.5 1.5 2.5-3M3.5 12l1.5 1.5 2.5-3" />
      <path d="M4 17.5h2.5" />
    </>
  ),
  reading: (
    <>
      <path d="M4 17.5a8 8 0 1 1 16 0" />
      <path d="M12 17.5l4-5.5" />
      <path d="M3 20.5h18" />
    </>
  ),
  note: (
    <>
      <path d="M5.5 3.5h9l4 4v12a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z" />
      <path d="M14 3.5v4.5h4.5M8 12.5h8M8 16.5h5" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
      <path d="M10 21.25h4" />
    </>
  ),
  downtime: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10 9v6M14 9v6" />
    </>
  ),
  at: (
    <>
      <circle cx="12" cy="12" r="3.75" />
      <path d="M15.75 12v1.5a2.75 2.75 0 0 0 5.5 0V12a9.25 9.25 0 1 0-3.6 7.3" />
    </>
  ),
  comment: <path d="M5 5h14v11H9l-4 3zM8 9h8M8 12h6" />,

  // Navigation icons, copied from their brand/icons files (#678).
  "pm-schedule": (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v4M16 3v4" />
      <path d="M15.2 15.6a3.2 3.2 0 1 1-.9-2.6" />
      <path d="M14.6 11.6v1.8h1.8" />
    </>
  ),
  asset: (
    <>
      <circle cx="8" cy="11.5" r="5.5" />
      <circle cx="8" cy="11.5" r="1.6" />
      <path d="M13.5 7.5h6.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-6.5M16.5 7.5v9" />
      <path d="M2.5 20.5h19M5 17v3.5M19 17v3.5" />
    </>
  ),
  reports: (
    <>
      <path d="M3.5 20.5h17M7 17v-5M12 17V6.5M17 17v-7.5" />
    </>
  ),
  today: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 3v4M16 3v4" />
      <rect x="7" y="12.75" width="4.5" height="4.5" rx="1" />
    </>
  ),
  inbox: (
    <>
      <path d="M3.5 13.5 5.9 5.6A1.5 1.5 0 0 1 7.3 4.5h9.4a1.5 1.5 0 0 1 1.4 1.1l2.4 7.9" />
      <path d="M3.5 13.5v5a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5h-5a3.5 3.5 0 0 1-7 0Z" />
    </>
  ),
  manage: (
    <>
      <path d="M10.34 5.2L10.66 3.1L13.34 3.1L13.66 5.2L15.63 6.02L17.34 4.76L19.24 6.66L17.98 8.37L18.8 10.34L20.9 10.66L20.9 13.34L18.8 13.66L17.98 15.63L19.24 17.34L17.34 19.24L15.63 17.98L13.66 18.8L13.34 20.9L10.66 20.9L10.34 18.8L8.37 17.98L6.66 19.24L4.76 17.34L6.02 15.63L5.2 13.66L3.1 13.34L3.1 10.66L5.2 10.34L6.02 8.37L4.76 6.66L6.66 4.76L8.37 6.02Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  notifications: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
      <path d="M10 21.25h4" />
    </>
  ),

  // PM readings in the planner's week, copied from brand/icons (#533).
  early: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M16 12H8.5M11.5 8.75 8.25 12l3.25 3.25" />
    </>
  ),
  late: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  "no-forecast": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8 12h8" />
    </>
  ),
};

/** Kit icons drawn at the heavier stroke (DESIGN.md, Notifications #409; brand/icons). */
const heavy = new Set<IconId>([
  "bell",
  "notifications",
  "downtime",
  "at",
  "not-scored",
  "early",
  "late",
  "no-forecast",
]);

/** Every navigation icon, on the dock and the phone tab bar, draws at 1.75 (#678). */
export const NAV_STROKE = 1.75;

function isAction(id: IconId): id is keyof typeof actions {
  return Object.hasOwn(actions, id);
}

export function Icon({
  id,
  size = 18,
  stroke,
}: {
  id: IconId;
  size?: number;
  /** Overrides the icon's own stroke; navigation passes NAV_STROKE. */
  stroke?: number;
}) {
  if (isAction(id)) {
    const Action = actions[id];
    return (
      <Action
        className="shell-icon"
        size={size}
        strokeWidth={stroke ?? 1.8}
        aria-hidden="true"
        focusable="false"
      />
    );
  }
  return (
    <svg
      className="shell-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={
        stroke ?? (id.startsWith("status-") || heavy.has(id) ? 1.75 : 1.5)
      }
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[id]}
    </svg>
  );
}
