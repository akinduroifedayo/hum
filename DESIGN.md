---
name: Hum Signature System v2 (Quiet Flow)
description: Hardware-grade precision workbench and native field system for industrial CMMS operations across web, iOS, and Android.
colors:
  anodized-dock: "#111317"
  alabaster-tray: "#F2F3F6"
  ceramic-sheet: "#FFFFFF"
  ios-canvas: "#F2F2F7"
  oled-canvas: "#0B0D11"
  oled-surface: "#151921"
  oled-elevated: "#1C222D"
  ink-primary: "#111317"
  ink-secondary: "#4B5563"
  ink-muted: "#636A75"
  ink-dark-primary: "#F3F4F6"
  ink-dark-muted: "#9CA3AF"
  hairline-light: "#E5E7EB"
  hairline-dark: "#262D3B"
  cobalt-focus: "#1D4ED8"
  cobalt-dark: "#2563EB"
  cobalt-dark-ink: "#60A5FA"
  cobalt-tint: "#EFF6FF"
  interlock-clear: "#0F8A5F"
  interlock-clear-ink: "#0B6E4B"
  interlock-clear-dark-ink: "#34D399"
  interlock-clear-tint: "#ECFDF5"
  safety-amber: "#C26D00"
  safety-amber-ink: "#9A5600"
  safety-amber-dark-ink: "#FBBF24"
  safety-amber-tint: "#FEF7EC"
  thermal-redline: "#D92D20"
  thermal-redline-ink: "#B42318"
  thermal-redline-dark-ink: "#F87171"
  thermal-redline-tint: "#FEF2F2"
typography:
  title-page:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  title-section:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.38
    letterSpacing: "0em"
  meta:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.36
    letterSpacing: "0.01em"
  telemetry:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.01em"
    fontFeature: "'tnum' 1, 'zero' 1"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  sheet: "14px"
  pill: "9999px"
spacing:
  unit: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.anodized-dock}"
    textColor: "{colors.ceramic-sheet}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
    height: "34px"
  button-primary-dark:
    backgroundColor: "{colors.cobalt-dark}"
    textColor: "{colors.ceramic-sheet}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
    height: "34px"
  button-ai-confirm:
    backgroundColor: "{colors.cobalt-focus}"
    textColor: "{colors.ceramic-sheet}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 14px"
    height: "32px"
  button-secondary:
    backgroundColor: "{colors.ceramic-sheet}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "32px"
  interlock-bar-web:
    backgroundColor: "{colors.alabaster-tray}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.meta}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "38px"
  interlock-bar-mobile:
    backgroundColor: "{colors.ios-canvas}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.meta}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "34px"
  ceramic-sheet:
    backgroundColor: "{colors.ceramic-sheet}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.sheet}"
    padding: "16px"
  glove-detent-switch:
    backgroundColor: "{colors.alabaster-tray}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    height: "50px"
  slide-to-complete:
    backgroundColor: "{colors.anodized-dock}"
    textColor: "{colors.ceramic-sheet}"
    typography: "{typography.title-section}"
    rounded: "{rounded.sheet}"
    height: "56px"
---

# Design System: Hum Signature System v2 (`Quiet Flow`)

## Overview

**Creative North Star: "Quiet Flow — Hardware-Grade Precision Workbench"**

Hum Signature System v2 (`Quiet Flow`) pairs anodized test-instrument precision with native mobile ergonomics for industrial maintenance teams. Decorative chrome, stacked borders, and competing focal points are stripped so technicians, planners, and storekeepers read operational truth—readiness, thermal limits, shift capacity, and sync state—at a single glance under bright plant glare or in dim mechanical rooms.

- **Web shell (D1×D3 fusion):** Recessed `56px` Anodized Obsidian Dock (`#111317`) + Cool Alabaster Queue Tray (`#F2F3F6`) + elevated Ceramic Work Sheet (`#FFFFFF`) + whisper-quiet `30px` Obsidian Status Bar.
- **Native mobile:** Apple-native `#F2F2F7` grouped daylight canvas + 1:1 calibrated `#0B0D11` / `#151921` OLED Dim-Room Dark Mode, 2-plane `Today` hierarchy (`Active Work Order` + `Up next`), floating pill tab bar + detached circular `+` FAB on iOS, and full Material 3 structural parity on Android.
- **Paper Sources of Truth:**
  - v2 Quiet Flow (canonical): `https://app.paper.design/file/01M8VRSAAEZQM9P541T8T9117T`
  - v1 Visual DNA board: `https://app.paper.design/file/01M8VNHXVJWJZJ65XGAE0XED7J`

**Key Characteristics:**
- **Recessed chrome, lifted work:** Obsidian anchors navigation and sync telemetry; alabaster holds queues; crisp white ceramic carries active operational documents.
- **Zero fake operational photos:** Assets scale to 10,000+ records via 5 orthographic `1.4px` CAD-line SVGs; only real user-captured floor photos appear inside the app.
- **Unboxed procedures & inline telemetry:** `1px` hairline dividers replace nested boxes; thermal redline rulers and audio-waveform AI diffs live inline in the flow.
- **State honesty over cosmetic polish:** Lifecycle Status is strictly decoupled from 4-Gate Readiness; offline queues, conflicts, meter jumps, and zero-stock counts are never hidden.
- **Human-confirmed inline AI:** Voice/photo proposals and schedule-leveling moves render as inspectable diffs (`Nothing saved until confirmed`), never floating sparkles or silent mutations.

---

## Colors

Machined neutrals occupy >90% of every viewport so functional signals (`Cobalt`, `Emerald`, `Amber`, `Crimson`) fire with unmistakable industrial urgency in both bright plant glare and dim rooms. Every chromatic state pairs color with an icon, symbol (`✓`, `!`, `▲`), or text label.

### Verified WCAG Contrast Matrix (Light Daylight & OLED Dim-Room Dark)

| Semantic CSS Var | Expo `theme` Key | Light Value (Contrast) | OLED Dark Value (Contrast) | Role |
|---|---|---|---|---|
| `--bg-dock` | `dock` | `#111317` (`18.59:1` w/ white) | `#0B0D11` | `56px` left dock & `30px` status bar |
| `--bg-tray` | `surfaceSubtle` | `#F2F3F6` (`16.76:1` w/ ink) | `#0B0D11` | Queue tray, web interlock strip |
| `--bg-sheet` | `surface` | `#FFFFFF` (`18.59:1` w/ ink) | `#151921` (`16.00:1` w/ ink) | Active work sheet, cards, shift cells |
| `--bg-ios-canvas` | `canvas` | `#F2F2F7` | `#0B0D11` (`17.67:1` w/ ink) | Mobile grouped canvas, iOS interlock |
| `--bg-elevated` | `surfaceElevated` | `#F8F9FB` | `#1C222D` | CAD tiles, AI diff panel, active dark controls |
| `--text-primary` | `textPrimary` | `#111317` (`18.59:1` AAA) | `#F3F4F6` (`16.00:1` AAA) | Titles, body, primary telemetry |
| `--text-secondary` | `textSecondary` | `#4B5563` (`7.56:1` AAA) | `#D1D5DB` (AAA) | Subtitles, step notes, metadata |
| `--text-muted` | `textMuted` | `#636A75` (`5.46:1` AA) | `#9CA3AF` (`6.93:1` AA; `7.32:1` dock) | Eyebrows, timestamps, dock labels |
| `--border-hairline` | `hairline` | `rgba(17,19,23,0.08)` | `rgba(255,255,255,0.08)` | Step dividers, rail rules, card strokes |
| `--signal-focus` | `focus` | `#1D4ED8` (`6.70:1` AA) | `#2563EB` fill (`5.17:1` AA) / `#60A5FA` ink (`6.92:1` AA) | Focus ring, active WO, AI confirm, dark CTA |
| `--signal-clear` | `clear` / `clearText` | `#0F8A5F` UI (`4.36:1` AA-UI) / `#0B6E4B` on `#ECFDF5` (`5.96:1` AA) | `#34D399` (`9.16:1` AAA) on `rgba(15,138,95,0.16)` | Cleared gates, `Pass`, `Kit ready`, `Synced` |
| `--signal-amber` | `amber` / `amberText` | `#C26D00` UI (`3.83:1` AA-UI) / `#9A5600` on `#FEF7EC` (`5.32:1` AA) | `#FBBF24` (`10.55:1` AAA) on `rgba(194,109,0,0.18)` | Blocked gate, `Flag`, `Offline · N`, `On hold`, `-1` stock |
| `--signal-redline` | `redline` / `redlineText` | `#D92D20` (`4.83:1` AA) / `#B42318` on `#FEF2F2` (`6.01:1` AA) | `#F87171` (`6.36:1` AA) on `rgba(217,45,32,0.18)` | `Asset down`, `Break-in`, `Fail`, `>100%`, `Conflict` |

### Three-Layer Token Implementation (Web CSS + Expo React Native)

```css
/* tokens.css — Layer 1 (Primitives) -> Layer 2 (Semantic) -> Layer 3 (Component) */
:root {
  --hum-obsidian-950: #0B0D11; --hum-obsidian-900: #111317;
  --hum-obsidian-850: #151921; --hum-obsidian-800: #1C222D;
  --hum-alabaster-100: #F2F3F6; --hum-ios-gray-100: #F2F2F7; --hum-white: #FFFFFF;
  --hum-slate-700: #4B5563; --hum-slate-600: #636A75; --hum-slate-400: #9CA3AF;
  --hum-cobalt-700: #1D4ED8; --hum-cobalt-600: #2563EB; --hum-cobalt-400: #60A5FA; --hum-cobalt-50: #EFF6FF;
  --hum-emerald-700: #0B6E4B; --hum-emerald-600: #0F8A5F; --hum-emerald-400: #34D399; --hum-emerald-50: #ECFDF5;
  --hum-amber-700: #9A5600; --hum-amber-600: #C26D00; --hum-amber-400: #FBBF24; --hum-amber-50: #FEF7EC;
  --hum-crimson-700: #B42318; --hum-crimson-600: #D92D20; --hum-crimson-400: #F87171; --hum-crimson-50: #FEF2F2;

  /* Semantic (Light Daylight) */
  --bg-dock: var(--hum-obsidian-900); --bg-tray: var(--hum-alabaster-100);
  --bg-sheet: var(--hum-white); --bg-ios-canvas: var(--hum-ios-gray-100); --bg-elevated: #F8F9FB;
  --text-primary: var(--hum-obsidian-900); --text-secondary: var(--hum-slate-700); --text-muted: var(--hum-slate-600);
  --border-hairline: rgba(17, 19, 23, 0.08); --border-strong: rgba(17, 19, 23, 0.16);
  --signal-focus: var(--hum-cobalt-700); --signal-focus-bg: var(--hum-cobalt-50);
  --signal-clear: var(--hum-emerald-600); --signal-clear-text: var(--hum-emerald-700); --signal-clear-bg: var(--hum-emerald-50);
  --signal-amber: var(--hum-amber-600); --signal-amber-text: var(--hum-amber-700); --signal-amber-bg: var(--hum-amber-50);
  --signal-redline: var(--hum-crimson-600); --signal-redline-text: var(--hum-crimson-700); --signal-redline-bg: var(--hum-crimson-50);

  /* Component */
  --btn-primary-bg: var(--hum-obsidian-900); --btn-primary-fg: var(--hum-white);
  --btn-ai-bg: var(--signal-focus); --interlock-bg: var(--bg-tray);
  --interlock-blocked-bg: var(--signal-amber-bg); --interlock-blocked-border: rgba(194, 109, 0, 0.35);
}

[data-theme="dark"] {
  --bg-dock: var(--hum-obsidian-950); --bg-tray: var(--hum-obsidian-950);
  --bg-sheet: var(--hum-obsidian-850); --bg-ios-canvas: var(--hum-obsidian-950); --bg-elevated: var(--hum-obsidian-800);
  --text-primary: #F3F4F6; --text-secondary: #D1D5DB; --text-muted: var(--hum-slate-400);
  --border-hairline: rgba(255, 255, 255, 0.08); --border-strong: rgba(255, 255, 255, 0.16);
  --signal-focus: var(--hum-cobalt-400); --signal-focus-bg: rgba(37, 99, 235, 0.16);
  --signal-clear: var(--hum-emerald-400); --signal-clear-text: var(--hum-emerald-400); --signal-clear-bg: rgba(15, 138, 95, 0.16);
  --signal-amber: var(--hum-amber-400); --signal-amber-text: var(--hum-amber-400); --signal-amber-bg: rgba(194, 109, 0, 0.18);
  --signal-redline: var(--hum-crimson-400); --signal-redline-text: var(--hum-crimson-400); --signal-redline-bg: rgba(217, 45, 32, 0.18);
  --btn-primary-bg: var(--hum-cobalt-600); --interlock-bg: var(--hum-obsidian-800);
  --interlock-blocked-border: rgba(251, 191, 36, 0.42);
}
```

```ts
// theme.ts — Expo / React Native 1:1 token map
export const humTheme = {
  light: {
    canvas: '#F2F2F7', surface: '#FFFFFF', surfaceSubtle: '#F2F3F6', surfaceElevated: '#F8F9FB', dock: '#111317',
    textPrimary: '#111317', textSecondary: '#4B5563', textMuted: '#636A75', hairline: 'rgba(17, 19, 23, 0.08)',
    ctaPrimaryBg: '#111317', ctaPrimaryFg: '#FFFFFF', focus: '#1D4ED8', focusBg: '#EFF6FF',
    clear: '#0F8A5F', clearText: '#0B6E4B', clearBg: '#ECFDF5',
    amber: '#C26D00', amberText: '#9A5600', amberBg: '#FEF7EC',
    redline: '#D92D20', redlineText: '#B42318', redlineBg: '#FEF2F2',
  },
  dark: {
    canvas: '#0B0D11', surface: '#151921', surfaceSubtle: '#0B0D11', surfaceElevated: '#1C222D', dock: '#0B0D11',
    textPrimary: '#F3F4F6', textSecondary: '#D1D5DB', textMuted: '#9CA3AF', hairline: 'rgba(255, 255, 255, 0.08)',
    ctaPrimaryBg: '#2563EB', ctaPrimaryFg: '#FFFFFF', focus: '#60A5FA', focusBg: 'rgba(37, 99, 235, 0.16)',
    clear: '#34D399', clearText: '#34D399', clearBg: 'rgba(15, 138, 95, 0.16)',
    amber: '#FBBF24', amberText: '#FBBF24', amberBg: 'rgba(194, 109, 0, 0.18)',
    redline: '#F87171', redlineText: '#F87171', redlineBg: 'rgba(217, 45, 32, 0.18)',
  },
} as const;
```

**The Functional Signal Rule.** Never spend `Cobalt`, `Emerald`, `Amber`, or `Crimson` decoratively. Every chromatic pixel signals live operational state.
**The OLED Parity Rule.** Dark mode (`#0B0D11` / `#151921` / `#1C222D`) is a calibrated first-class appearance preserving 1:1 visual hierarchy with daylight—never a CSS invert or flat `#000000` slab.

---

## Typography

**Web UI Font:** `Geist` (fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`)
**Native Expo UI Font:** System sans (`SF Pro` on iOS; `Roboto` on Android) mapped to native text roles so Dynamic Type and Android `sp` scaling work natively (`allowFontScaling` always `true`).
**Telemetry Font (all platforms):** `JetBrains Mono` with `font-variant-numeric: tabular-nums` (`fontVariant: ['tabular-nums']`).

### 1.20 Tight Operate Scale & Native Role Mapping

| Role | Web (Size / Wt / LH / Tracking) | iOS Dynamic Type Role | Android Material Role (`sp`) | Usage |
|---|---|---|---|---|
| **Page / WO Title** | `20px / 600 / 26px / -0.025em` | `Title 2` (`Large Title` on roots) | `Title Large` (`22sp / 600`) | Active work order & view titles |
| **Section / Asset Title** | `15px / 600 / 20px / -0.015em` | `Headline` (`17pt / 600`) | `Title Medium` (`16sp / 600`) | Asset nameplate, shift headers, modal titles |
| **Body / Step Copy** | `13px / 400 / 18px / 0em` | `Subheadline` (`15pt`) / `Body` (`17pt`) | `Body Medium` (`14sp`) / `Body Large` | Procedure steps, PCR entries, queue items |
| **Meta / Eyebrow** | `11px / 500 / 15px / +0.01em` | `Caption 1` (`12pt`, `11pt` floor) | `Label Medium` (`12sp / 500`) | Bin paths, vendor lead times, eyebrows |
| **Telemetry Mono** | `12–16px / 500–600 / 1.25 / -0.01em` | Scaled `JetBrains Mono` | Scaled `JetBrains Mono` (`sp`) | Clocks (`00:42:18`), temps (`68.4 °C`), IDs (`WO-1042`, `AST-0304`), meters, stock counts |

**The Tabular Telemetry Rule.** Every live clock, temperature, meter reading, capacity ratio (`34.5 / 40h`), stock count, and record ID renders in `JetBrains Mono` with `tabular-nums` so ticking digits never jitter.

---

## Layout

4px base spatial grid (`4, 8, 12, 16, 20, 24, 32px`). Responsive behavior is structural—collapsing trays and rails—never fluidly shrinking desktop UI typography.

- **Web Desktop (`≥1280px`):**
  - Fixed `56px` Obsidian Dock (`#111317`: brand mark, site badge `D02`, 5 primary icon modules, bottom avatar/settings) + fixed `30px` bottom Obsidian Status Bar (`⌘K Command menu` left; live sync + conflict trigger right).
  - **Workbench (Work Orders / Assets / Parts):** `260–280px` Alabaster Queue Tray (`#F2F3F6`, top filter chips `All / Ready / Gated / Down`) + elevated Ceramic Work Sheet (fluid center, `min-width: 540px`) + `260px` right rail with 2-tab switcher (`Details` | `Activity · N`).
  - **Planner's Week:** Removes permanent right rail (`+260px` reclaimed) for a full-width Mon–Fri shift grid + on-demand `Backlog N` slide-over drawer + `40px` inline AI leveling strip when overloaded.
- **Web Compact / Tablet (`768–1279px`):** Queue Tray collapses to a left slide-over drawer; right rail stacks below the procedure body or opens in a sheet; Planner pins the `200px` Shift Capacity column left while Mon–Fri scrolls horizontally.
- **Native iOS (`375–430pt` phone; split view on iPad):** 2-plane `Today` screen (`Active Work Order` card with live clock & thermal flag folded into its top header + `Up next` inset grouped list). Floating translucent/ceramic pill tab bar (`Today`, `Assets`, `Parts`, `Inbox` — sections only) + detached `56×56pt` circular `+` FAB above the home-indicator safe area. Close-out and capture use native `presentation: 'formSheet'`. Honor safe areas (Dynamic Island/notch/home indicator), collapsing `Large Title`, left-edge swipe-back, and `44×44pt` min touch targets (`50pt` on floor controls).
- **Native Android (`360–430dp` phone; `≥600dp` tablet):** Material 3 edge-to-edge applying status, navigation, cutout, and IME insets; bottom Material Navigation Bar (4 destinations) switching to a Navigation Rail at `≥600dp`; single Material FAB for `+`; native predictive Back gesture preserved; Material switches, dialogs, bottom sheets, and actionable Snackbars; `48×48dp` min touch targets with `≥8dp` separation.
- **Future Desktop (macOS / Windows):** Reserve `38px` window-control titlebar inset in dock/header and preserve native menu bar + `⌘K` (macOS) / `Ctrl+K` (Windows) command palette parity.

---

## Elevation & Depth

`Quiet Flow` uses recessed chrome luminance steps (`#111317` → `#F2F3F6` → `#FFFFFF`; dark `#0B0D11` → `#151921` → `#1C222D`) and `1px` hairlines as primary hierarchy, adding crisp shadows only where a layer floats.

### Shadow Vocabulary
- **Sheet Lift (`--shadow-sheet`):** `0 1px 2px rgba(17, 19, 23, 0.05), 0 4px 16px rgba(17, 19, 23, 0.04)` (OLED dark replaces shadows with `1px` `rgba(255, 255, 255, 0.08)` hairlines).
- **Floating Chrome (`--shadow-float`):** `0 8px 24px rgba(17, 19, 23, 0.12), 0 1px 3px rgba(17, 19, 23, 0.08)` — iOS pill nav, `+` FAB, popovers. (Android uses Material tonal surface elevation + static pre-shadowed layer; never animate Android `elevation` or `BlurView` intensity.)
- **Modal / Scrim (`--shadow-modal`):** `0 20px 48px rgba(17, 19, 23, 0.22)` over `rgba(17, 19, 23, 0.36)` scrim.

### Motion, Spring Physics & Haptics
- **0ms Frequency Gate (No Animation):** High-frequency actions (`⌘K`/`Ctrl+K`, `J/K` queue navigation, `1/2/3` Pass/Flag/Fail hotkeys, mobile tab switches `animation: 'none'`).
- **Web CSS (`transform` & `opacity` only; never `ease-in`, `scale(0)`, or `transition: all`):**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (`120–180ms` popovers, gate expand, AI diff reveal)
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` (`180–220ms` segmented indicator glides)
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` (`350ms` edge drawers; `200ms` floating drawers)
  - Entrances start from `scale(0.95) + opacity: 0` with `transform-origin` at trigger (modals exempt); hover animations strictly gated behind `@media (hover: hover) and (pointer: fine)`.
- **Concrete Springs & UI-Thread Mobile Gestures (`react-native-reanimated` 4 + `Gesture.Pan()`, `.get()`/`.set()`, never `setState` in `onUpdate`, never `@keyframes` on gesture targets):**
  - *Snappy Detent Press:* `scale(0.97)` on pointer-down in `100–120ms` (web spring `stiffness: 500, damping: 32, mass: 1`).
  - *Default UI Settle (no bounce):* Web `{ type: 'spring', duration: 0.35, bounce: 0 }` / Expo `{ duration: 400, dampingRatio: 1 }`.
  - *Sheet / Drawer Reveal (interruptible, velocity handoff):* 1:1 tracking while finger is down (`transition: none`, rubber-band `dragElastic: 0.2`); dismiss on `offset > 45%` OR `velocity > 500px/s`; release `{ duration: 300, dampingRatio: 0.8, velocity, overshootClamping: true }`.
  - *Slide-to-Complete Track:* 1:1 horizontal `Gesture.Pan()`, commits past `≥82%` track width (zero bounce lock), snaps back `{ duration: 300, dampingRatio: 0.85 }` if released short.
- **Haptics (`expo-haptics`, fired same frame via `scheduleOnRN`, never the only feedback):** `selectionAsync()` (`Pass/Flag/Fail`, segment switches), `impactAsync(Light)` (interlock expand, sheet snap, AI confirm), `impactAsync(Medium)` (`82%` Slide-to-Complete commit / destructive confirm), `notificationAsync(Success | Error)` (save commit or meter/validation guard).
- **Reduced Motion & Transparency:** Under `prefers-reduced-motion: reduce` / `useReducedMotion()` (`ReduceMotion.System`), retain 1:1 direct drag tracking and `150ms` opacity/color fades, drop translations/springs/overshoot, and set native stacks to `animation: 'fade'`. Under `prefers-reduced-transparency: reduce`, solidify translucent bars to opaque surface fills + `1px` hairline.

**The Interruptibility Rule.** Every sheet, drawer, toast, and swipeable control must retarget seamlessly from its live presentation value if grabbed or clicked mid-flight.

---

## Shapes

Concentric corner nesting (`innerRadius = max(4px, outerRadius - padding)`):
- **`14px` (`--radius-sheet`):** Ceramic Work Sheet, mobile Active Work Order card, grouped inset sections, `Slide to complete` track.
- **`10px` (`--radius-lg`):** Mobile `50pt` gloved `Pass / Flag / Fail` detent pads inside `14px` cards.
- **`8px` (`--radius-md`):** Primary/secondary buttons, `38px`/`34px` Interlock Bar, Planner shift cards, AI diff panel, text inputs.
- **`6px` (`--radius-sm`):** Inline chips (`Clear →`, `NOW`, `⌘K` keycaps).
- **`9999px` (`--radius-pill`):** Status pills, `Offline · N` pill, mobile floating tab bar, `56×56pt` `+` FAB, `5px` readiness pips.
- **`1px` Hairlines:** Separate procedure steps, close-out PCR fields, and right-rail sections with `1px solid var(--border-hairline)`—never boxed cards inside bordered cards.

---

## Components

### Core Primitives
- **Primary / AI Confirm / Secondary Buttons:** Primary (`#111317` light / `#2563EB` dark, `34px` web / `44–50pt` mobile), AI Confirm (`#1D4ED8`), Secondary (`#FFFFFF`/`#1C222D` + `1px` strong border). Every button implements default, hover (fine pointer only), `2px solid #1D4ED8` `outline-offset: 2px` focus-visible, `scale(0.97)` active, `45%` disabled, and inline loading states.
- **Inputs & Segmented Controls:** `1px` strong border, `8px` radius, `34px` web / `44pt` mobile, inline `#D92D20` error message beneath (never tooltip-only). Segmented switches (`Details | Activity`, `Draft Week | Locked Week`) use a recessed tray track + elevated thumb.

### The 5 Signature Hum Components

1. **SIG-01 · Hardware Interlock 4-Gate Readiness Bar (`38px` web / `34px` iOS):**
   - Strictly separate from lifecycle Status. Collapsed default compresses cleared gates into quiet emerald ticks (`✓ Parts C-14 · ✓ Machine 09–11:30 · ✓ LOTO #14`; emerald dots on narrow mobile) and expands any blocked gate into an amber lockout pill with direct resolution (`● Tools · Bay 2  Laser aligner  Clear →`). Unrequired gates are omitted.
   - Click/tap expands the 4-gate interlock deck (`01 Parts`, `02 Machine`, `03 Permit / LOTO`, `04 Tools / Contractor`) showing verifier, timestamp, bin/lock ID, and `Clear` toggle. Exposes `role="region"`, `aria-expanded`, and explicit text status (`Cleared`, `Blocked`, `Not required`).
2. **SIG-02 · Parametric CAD-Line Asset Nameplate & Thermal Redline Ruler:**
   - `36×36px` (rail/mobile header) or `44×44px` (list) `8px`-radius subtle tile housing a `1.4px` orthographic SVG from 5 classes (`Motor`, `Pump`, `Conveyor`, `Compressor`, `Valve`) + live `6px` status pip (`#0F8A5F` In service, `#C26D00` Degraded/On hold, `#D92D20` Asset down, `#636A75` Out of service/Retired), paired with mono asset code (`AST-0304`), `CRIT A · 18/20`, runtime meter (`4,218 hr`), and independent `30d Downtime`.
   - Unboxed **Thermal Redline Ruler** inside numeric steps: left mono readout (`68.4 °C`), center `4px` calibrated track with `12px` vertical limit tick (`Limit 65.0 °C`) and crimson overshoot fill, right delta flag (`FLAGGED · +3.4 °C`) + timestamp, with `role="meter"`, `aria-valuenow/min/max`, and plain-text status.
3. **SIG-03 · Audio-Waveform Diff Inline AI:**
   - Recessed `10px`-radius inline card (`#F8F9FB` / `#1C222D`, `1px` hairline) with play/pause button, interactive waveform scrubber (`0:11 / 0:18`, speaker attribution), verbatim transcript quote, and tap-editable git-diff rows (`+ Problem`, `+ Cause`, `+ Remedy`, `+ Follow-up WO`, `+ Part`).
   - Footer explicitly states `AI draft from voice · Nothing saved until you confirm` with `Dismiss` and Cobalt `Create draft` / `Confirm`. Zero floating sparkles; with AI off, standard inline PCR inputs replace the panel.
4. **SIG-04 · Calibrated Shift Capacity & Lock Instrument (`Planner's Week`):**
   - Top bar: week navigator (`< Wk 49 · Dec 7–11 >`), physical `Draft Week | Locked Week` switch, live break-in badge, `Backlog N` drawer trigger, and `Lock Wk N` primary CTA.
   - Overloaded shifts reveal a `40px` inline Cobalt-tinted AI leveling strip (`Dismiss` / `Apply move`) paired with a dashed Cobalt ghost card (`↳ AI PROPOSAL`) in the target day/shift slot.
   - Sticky left column renders shift load meters (`86%`, `108%`) with a `100%` vertical calibration pin and **crimson diagonal-hatched overflow zone**. Schedule tiles are 2-line cards (`WO-1042` + 4-pip readiness bar; concise title + mono hours) with `BREAK-IN` (crimson tint), `2 PMs · GROUPED` (cobalt tint, separate WOs underneath), and gated/move candidate (amber tint) variants.
5. **SIG-05 · 5-State Sync & Glove-Safe Floor Controls:**
   - Identical 5-state sync indicator across Web Status Bar & Mobile Header: `Synced · 2s` (emerald), `Syncing...` (cobalt pulse; static in Reduce Motion), `Saved on device` (amber), `Offline · N` (amber, opens local outbox), `Conflict · Resolve` (crimson, opens Conflict Inbox).
   - Mobile floor checklists use `50pt`-tall `Pass / Flag / Fail` detent switches (`10px` radius, `8px` gap, top `18×3px` signal bar + bold label, semantic tint + `1.5px` border when selected).
   - Mobile close-out uses a `56pt` `Slide to complete` safety track (`≥82%` drag threshold, `48×48pt` thumb) with an accessible double-tap + confirmation alert fallback for VoiceOver, TalkBack, and Switch Control.

### Complete State Matrix (Mandatory for Every Surface)

| Category | Required States & Exact Behavior |
|---|---|
| **Empty** | **Zero open WOs:** Muted CAD check + `All caught up for [Shift]` + `Clear filters` / `+ New work order`. **Zero floor photos:** Dashed `1px` row `No floor photos yet · Queues offline` + `Capture` / `Add photo >`. **Zero pending approvals:** `No approvals waiting` + approval-rule note + `View approved history`. **Empty storeroom bin:** `0 on hand · 0 reserved · 0 avail` + amber `Below minimum` + `Create purchase request` / `Run cycle count`. **No search hits:** `No results for "<query>"` + scope hint (asset code, bin, WO number) + `Reset search`. |
| **Loading** | **Sheet/queue:** Geometry-matched skeletons (`#E5E7EB`/`#1C222D`, `1.4s` opacity pulse, static under Reduce Motion, zero CLS—never blank spinners). **Sync:** Non-blocking `Syncing...` status indicator. **AI transcription:** Live waveform pulse `Transcribing floor audio...` + `Cancel` while manual PCR fields stay immediately editable below. |
| **Error & Conflict** | **Conflict Inbox:** Side-by-side `Device` vs `Server` diff (`M-304 runtime meter: 4,218 hr vs 4,212 hr`, timestamps & authors) with `Keep device`, `Keep server`, or `Enter corrected value` recorded in audit trail. **Meter jump/backwards guard:** Inline amber/crimson alert (`+630 hr in 1 day` or lower than prior reading) blocking save until edited or `Confirm meter rollover / replacement` + required note. **Zero-stock issue (allowed):** Never blocks tech; sets stock to `-1`, displays inline amber callout (`Zero-stock issue allowed · Stock set to -1 & cycle count flagged`), and queues a storekeeper cycle count. **Network drop mid-close-out:** Lossless local save (`Saved on device · Syncs automatically`), zero error modal. **Failed PM step:** Selecting `Fail` prompts inline linked Corrective follow-up WO (pre-filled) while the parent PM still completes normally. |
| **Long Text & Stress** | **80-char WO titles:** Clamp 2 lines in Queue Tray; wrap up to 3 lines on Work Sheet & Mobile (`overflow-wrap: anywhere`). **Deep asset paths:** Middle-truncate (`Dallas Plant 02 › … › Line 3 › Drive Motor M-304`), full path on hover (web) / tap (mobile). **4-digit+ stock/meter counts:** Stack cleanly inside `260px` rails without overlapping badges. **200% iOS Dynamic Type / 2.0× Android scale:** Header telemetry wraps onto a new line, interlock ticks wrap onto 2 rows, and `Pass / Flag / Fail` pads grow vertically or stack. **Long vendor names:** Ellipsize before `(2d)` lead time and `+ Purchase request` action. |

---

## Do's and Don'ts

### Mandatory Glossary Copy (`GLOSSARY.md`)
Use exact canonical terms in all labels, buttons, empty states, and toasts (`WO-1042` is permitted as a record ID prefix only):
- **Work order** / **Follow-up work order** (not Job, ticket, task, sub-task)
- **Complete** / **Closed** (not Done, finished)
- **Readiness** / **Readiness check** (never a lifecycle status)
- **Storeroom** / **Bin** (not Room, warehouse, stockroom)
- **Vendor** (not Supplier)
- **Purchase request** / **Purchase order** (not Requisition)
- **Spare parts list** (not BOM)
- **Proposal** / **Confirm** for AI (not Auto-fill, silent suggestion)
- **Break-in work** for Locked Week additions (reserve "unplanned" for Breakdown / on-the-spot WOs)

### Operational Media Policy
- **Inside core operational screens (Web, iOS, Android):** Zero fake AI-generated equipment or technician photos. Use the 5 orthographic CAD-line SVGs (`SIG-02`) plus real user-captured floor attachments only.
- **Marketing & landing surfaces (`Persuade` mode):** Generated imagery via `codex-image-generation` is permitted strictly on marketing/landing pages and must remain separate from in-app operational views.

### Do:
- **Do** build Web on the `56px` Obsidian Dock (`#111317`) + Alabaster Queue (`#F2F3F6`) + Ceramic Sheet (`#FFFFFF`) + `30px` Obsidian Status Bar shell.
- **Do** keep 4-gate Readiness (`SIG-01`) separate from lifecycle Status across work orders, queues, and Planner cards.
- **Do** divide procedure steps and PCR rows with `1px` hairlines (`--border-hairline`) and keep Planner's Week full-width via a `Backlog` drawer + `40px` inline AI leveling strip.
- **Do** enforce `50pt` gloved floor targets (`44pt` iOS min; `48dp` + `8dp` gap Android) and verify Light, OLED Dark (`#0B0D11`), and `200%` Dynamic Type / Android font scale on real Simulator/Emulator builds.

### Don't:
- **Don't** build a dark full-width SaaS sidebar over flat white tables or nest bordered cards inside bordered cards.
- **Don't** conflate lifecycle Status with Readiness, float AI sparkles over form inputs, or let AI auto-purchase parts or mutate records without explicit human confirmation.
- **Don't** animate high-frequency actions (`⌘K`, `J/K`, `1/2/3`, tab switches), use `ease-in` / `scale(0)`, or run mobile gesture animations on the JS thread.
- **Don't** port iOS chrome onto Android or hide sync state, offline queue counts, sync conflicts, meter jump warnings, or `-1` zero-stock flags.
