Warning: truncated output (original token count: 45312)
Total output lines: 947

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
  hairline-light: "rgba(17, 19, 23, 0.08)"
  hairline-dark: "rgba(255, 255, 255, 0.08)"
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
  button-ai-confirm-dark:
    backgroundColor: "{colors.cobalt-dark}"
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
- **Zero fake operational photos:** Assets scale to 10,000+ records via 34 orthographic `1.4px` CAD-line SVGs (`SIG-02`, Foundation rule 2) plus 1 fallback datum drawing for custom types without a drawing; only real user-captured floor photos appear inside the app.
- **Unboxed procedures & inline telemetry:** `1px` hairline dividers replace nested boxes; thermal redline rulers and audio-waveform AI diffs live inline in the flow.
- **State honesty over cosmetic polish:** Lifecycle Status is strictly decoupled from Readiness (`Ready` / `Not ready` across four readiness checks); offline queues, conflicts (`Needs review`), meter jumps, and zero-stock counts are never hidden.
- **Human-confirmed inline AI:** Voice/photo proposals and schedule-leveling moves render as inspectable diffs (`Nothing saved until confirmed`), never floating sparkles or silent mutations (outside agents write directly only where an admin explicitly grants it per agent and change type, marked with a distinct `Agent` audit badge).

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
| `--text-secondary` | `textSecondary` | `#4B5563` (`7.56:1` AAA) | `#D1D5DB` (`11.95:1` AAA) | Subtitles, step notes, metadata |
| `--text-muted` | `textMuted` | `#636A75` (`5.46:1` AA) | `#9CA3AF` (`6.93:1` AA on `#151921`; `7.66:1` AAA on `#0B0D11` dock) | Eyebrows, timestamps, dock labels |
| `--border-hairline` | `hairline` | `rgba(17,19,23,0.08)` | `rgba(255,255,255,0.08)` | Step dividers, rail rules, card strokes |
| `--signal-focus` | `focus` | `#1D4ED8` (`6.70:1` AA) | `#2563EB` btn fill (`5.17:1` AA w/ white) / `#60A5FA` ink (`6.92:1` AA on `#151921`; `6.00:1` AA on `rgba(37,99,235,0.16)`) | Focus ring, active WO, AI confirm btn, dark CTA |
| `--signal-clear` | `clear` / `clearText` | `#0F8A5F` UI (`4.36:1` AA-UI) / `#0B6E4B` on `#ECFDF5` (`5.96:1` AA) | `#34D399` (`7.74:1` AAA on `rgba(15,138,95,0.16)` over `#151921`; `9.16:1` on bare surface) | Readiness check met, `Pass`, `Kit ready`, `Synced`, `On time` PM |
| `--signal-amber` | `amber` / `amberText` | `#C26D00` UI (`3.83:1` AA-UI) / `#9A5600` on `#FEF7EC` (`5.32:1` AA) | `#FBBF24` (`8.57:1` AAA on `rgba(194,109,0,0.18)` over `#151921`; `10.55:1` on bare surface) | `Not ready` check, `Saved on device`, `Queued`, `On hold`, `-1` stock, `Shortage`, `No cost`, `Late entry`, `Late` PM, `Warning` condition |
| `--signal-redline` | `redline` / `redlineText` | `#D92D20` (`4.83:1` AA) / `#B42318` on `#FEF2F2` (`6.01:1` AA) | `#F87171` (`5.57:1` AA on `rgba(217,45,32,0.18)` over `#151921`; `6.36:1` on bare surface) | `Stopped` condition, `Break-in work`, `Fail`, `Overdue` PM, `>100%`, `Needs review` |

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
  --btn-primary-bg: var(--hum-cobalt-600); --btn-ai-bg: var(--hum-cobalt-600); --interlock-bg: var(--hum-obsidian-800);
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

**Web UI Font:** `Geist` (fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`). Every web artboard and build uses Geist, including admin screens such as People & roles (#51 artboards first drafted in Inter were corrected to Geist).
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
  - Fixed `56px` Obsidian Dock (`#111317`: brand mark, site badge `D02`, 5 primary icon modules, bottom avatar/settings) + fixed `30px` bottom Obsidian Status Bar (`⌘K Command menu` left; live sync + `Needs review` trigger right).
  - **Workbench (Work Orders / Assets / Parts):** `260–280px` Alabaster Queue Tray (`#F2F3F6`, top filter chips `All / Ready / Not ready / Down`) + elevated Ceramic Work Sheet (fluid center, `min-width: 540px`) + `260px` right rail with 2-tab switcher (`Details` | `Activity · N`).
  - **Planner's Week:** Removes permanent right rail (`+260px` reclaimed) for a full-width crew-by-shift grid showing every working day of the site's shift pattern (**7 days** where the site runs weekends or rotating shifts, user story 9) + on-demand `Backlog N` slide-over drawer + `40px` inline AI leveling strip when overloaded.
- **Web Compact / Tablet (`768–1279px`):** Queue Tray collapses to a left slide-over drawer; right rail stacks below the procedure body or opens in a sheet; Planner pins the `200px` Crew Capacity column left while all working days of the site's shift pattern scroll horizontally.
- **Native iOS (`375–430pt` phone; split view on iPad):** 2-plane `Today` screen (`Active Work Order` card with live clock & thermal flag folded into its top header + `Up next` inset grouped list). Floating translucent/ceramic pill tab bar (`Today`, `Assets`, `Parts`, `Inbox` — sections only) + detached `56×56pt` circular `+` FAB above the home-indicator safe area. Close-out and capture use native `presentation: 'formSheet'`. Honor safe areas (Dynamic Island/notch/home indicator), collapsing `Large Title`, left-edge swipe-back, and `44×44pt` min touch targets (`50pt` on floor controls).
- **Native Android (`360–430dp` phone; `≥600dp` tablet):** Material 3 edge-to-edge applying status, navigation, cutout, and IME insets; bottom Material Navigation Bar (4 destinations) switching to a Navigation Rail at `≥600dp`; single Material FAB for `+`; native predictive Back gesture preserved; Material switches, dialogs, bottom sheets, and actionable Snackbars; `48×48dp` min touch targets with `≥8dp` separation.
- **Phone site & account sheet (#48):** The four tabs (`Today`, `Assets`, `Parts`, `Inbox`) and the `+` button stay unchanged. Tapping the site switcher chip (avatar + site code, top left of every tab) opens one sheet: account row (name, role, site), `Site` group (sites the person can open, current one checked), `Manage` group (`Sites & locations`, `People & roles` with count, `Audit trail`), then `Settings` and `Sign out`. iOS uses a `formSheet` with `Done`; Android uses a Material 3 modal bottom sheet (`28dp` top radius, drag handle, close icon, no row chevrons). Each role sees only the rows it may use at the current site; nothing is drawn as a disabled wall. Per the approved role table in `specs/hum-v1.md` ("What each role may do", approved 2026-12-02) and Foundation rule 7, only an `Admin` sees `Manage › Sites`: a company-level `Admin` can add sites there, a site's own `Admin` can only edit that site; the people, roles and audit rows are settled by the roles design. The `Site` group is the phone site switcher (see "Sites & Site Switcher").
- **Role-aware `Manage` group (#51, replaces the #48 "every role reaches these" rule):** The sheet shows only what the person's roles at the **current site** may manage (roles combine, Foundation rule 10). It recomputes when the person switches site; it never shows a disabled row.

  | Roles at the current site | `Manage` group shows |
  |---|---|
  | `Admin` (company-level) | `Sites & locations`, `People & roles` (with count), `Asset types` (with count), `Audit trail` |
  | `Admin` (site-level) | `Sites & locations`, `People & roles` (with count), `Audit trail` |
  | `Manager` (company-level) | `Locations`, `Asset types` (with count), `Audit trail` |
  | `Manager` (site-level) | `Locations`, `Audit trail` |
  | `Planner`, `Storekeeper`, `Supervisor` | `Locations` |
  | `Technician`, `Team lead`, `Viewer`, `Requester` | No `Manage` group (the sheet goes from `Site` straight to `Settings`) |

  Everyone gets `Your account` (name, email, roles by site, and a plain list of what they can and can't do). On web the dock gear means `Manage` and is hidden for roles with nothing to manage; the avatar opens `Your account`.
- **People & roles (#51, Admin only; Foundation rule 10):** Only an `Admin` opens People & roles, with emails, access and role changes. Everyone else sees a person's name wherever a record shows it, and their own account. Web: People list in the work sheet (`People · N` | `Roles` segmented switch, filter, rows of avatar + name + email + roles by site + status), person detail in the right rail. Phones: a pushed `People & roles` screen from the sheet with the same switch, filter and a single `+`/Extended FAB `Add person`. `People · N` counts people in the list; there are **no seat, licence or price counts** anywhere on these screens.
  - **Person page:** `Company-level role` (at most one, optional; applies at every site) above `Roles by site` (one row per site, one or more role chips each). Roles combine: the person may do whatever any of their roles allows. A company-level role shows on each site row as an inherited dashed chip (`Manager · company`), never as an editable chip. `Give a role at another site` closes the list. `Sign-in and access` holds `Copy password reset link` and the destructive `End access`.
  - **Add person:** full name, email, site, then the 9 roles as a multi-select (checkboxes on Android/web, checkmarks on iOS), each with a one-line description of the **job in the plant**, in the glossary's words, not a list of permissions:

    | Role | One-liner |
    |---|---|
    | `Requester` | Reports problems and follows their own requests |
    | `Viewer` | Reads everything at the site and changes nothing |
    | `Technician` | Does the work and records the close-out |
    | `Team lead` | A technician who also runs a crew |
    | `Planner` | Turns requests and PMs into a week that holds |
    | `Storekeeper` | Runs the storeroom: keeps parts in stock and picks kits |
    | `Supervisor` | Reviews finished work, closes it and works the review queue |
    | `Manager` | Runs maintenance: backlog, compliance, downtime and cost |
    | `Admin` | Sets up sites, people and roles |

    One primary button `Add person`; helper line `You copy an invite link for <first name> next`. `Requester` shows only at a site that requires sign-in to make a request (Foundation rule 10, roles rule 7); elsewhere requesters have no account and never appear in the people list.
  - **Email already here (Foundation rule 10: one email, one person):** typing an email that belongs to someone in the organisation replaces the role list with a neutral card: avatar + `This email belongs to <Name>` + `<Role> · Access ended <date>`, then `One email is one person at <Organisation>. Restore <first name>'s access instead of adding a second person. <First name>'s work and history are still here.` and `Roles <first name> had`. The primary becomes `Restore <first name>'s access`, helper `<First name> comes back with the same roles` (for an active person: `<Name> is already here` + `Open <first name>'s page`). Never a field error, never a second record.
  - **Invite link step:** after adding, show `<Name> is added`, roles, `Invited` status and the invite link in mono with `Copy invite link` as the one primary action (`Add another person` secondary). Help: `The link works once, for 7 days.` Copy says the admin sends it themselves; Hum emails invites itself only once a mail service is set up.
  - **Phones copy through the system Share sheet (#66, `51-18`):** on iOS and Android, `Copy invite link` (and `Copy password reset link`) opens the system Share sheet (iOS `UIActivityViewController` / Expo `Share`, Android Sharesheet) with the link and the title `Join <Organisation> on Hum`; `Copy` is the sheet's first action, so the admin can copy or send it straight to Messages, Mail or a chat app. No new native dependency, no custom copy sheet. The button label stays `Copy invite link`. Web copies to the clipboard directly and keeps the `Copied` swap (see Motion).
  - **Sign-in locked (Foundation rule 8; #191; `51-37` to `51-48`):** a person whose sign-in is locked after too many wrong passwords shows a neutral card right under the identity block (web), as the first inset group (iOS) or as an outlined Material 3 card (Android): lock icon, `Sign-in locked until HH:MM` (24-hour, site time; `15px/600` web, `17pt` iOS, `16sp` Android) and `Too many wrong passwords. It unlocks by itself at HH:MM.` Tray fill (`--bg-tray`, dark `#1C222D`) + `1px` hairline, never redline: the lock is a security state that clears itself, not the person's error, and red would compete with the destructive `End access`. The redline `Sign-in is paused` note stays on the sign-in screen only.
    - **Unlock now (who may act, Foundation rule 10 "Which Admin may act on whom"):** shown only to an Admin who may act on that person: an Admin at every site where the person has roles, plus a company-level Admin if the person has a company-level role (the same bar as copying a reset link and ending access). Web: secondary outline `Unlock now` inside the card (the header's `Add person` stays the one primary); iOS: a cobalt `Unlock now` row in the same inset group; Android: a Material 3 text button `Unlock now` in the card. No confirm dialog (unlocking is safe and the lock would clear by itself).
    - **Everyone else (`51-39`, `51-47`):** the same card with no action and the line `An Admin for all of <first name>'s sites can unlock it sooner.` (never names the sites they can't see). `Copy password reset link`, `End access`, role `Change` and `Give a role` are hidden for them too, with the note `Only an Admin for all of <first name>'s sites can copy <first name> a reset link, unlock sign-in or end access.`
    - **After unlock (`51-38`, `51-42`, `51-46`):** the card and the list badge disappear at once; web and iOS show a toast, Android a Snackbar: `<First name> can sign in again.` (no Undo). `Activity · N` gains the #56 entry `<Admin> unlocked <Name>'s sign-in`; the lock itself is recorded as `<Name>'s sign-in locked after too many wrong passwords` (automatic source, no person).
    - **A new password also clears the lock (Foundation rule 8):** when the person sets a new password from a reset link, the lock ends at once, the same as `Unlock now`: the card and badge disappear and `Activity · N` records `<Name>'s sign-in unlocked by a new password` (automatic source). So an Admin who may copy a reset link can always end a lock one way or the other; `Unlock now` and `Copy password reset link` share one bar (Foundation rule 10, "Which Admin may act on whom").
    - **No connection (`51-40`, `51-44`):** the card stays with its time; `Unlock now` is hidden (not disabled) with the other access actions, and the note reads `Unlocking, reset links and ending access come back when this computer reconnects.` (phones: `this phone`).
    - **Long names & 200% (`51-43`):** the name wraps, never truncates; at accessibility sizes the lock card stacks icon above text and `Unlock now` stays a full-width row.
  - **Invite expired (Foundation rules 8 and 10):** the person stays `Invited`; the list meta line reads `<Role> · Link expired` (neutral, not red). The person page shows a tray-tinted card `<First name>'s invite link expired on <date>` / `<First name> hasn't set a password yet. Invite links work once, for 7 days. Copy a new link and send it to <first name> yourself. The old link stops working.` with the page's one primary `Copy new invite link` and help `The new link works once, for 7 days.` The header `Add person` drops to secondary on this page.
  - **End access:** confirm dialog (web) or bottom confirm sheet (phones) titled `End <Name>'s access?`, listing the roles that end and what happens: `<Name> is signed out everywhere: at once on devices that are online, the next time the others connect. Unsynced work stays on the phone. Their work and history stay.` Buttons `Keep access` + destructive `End access` (`#D92D20` fill). The person stays in the list with `Access ended`.
  - **Restore access (Foundation rule 10):** an `Access ended` person page shows a neutral note `Access ended <date>` / `<Admin> ended it. <First name>'s work orders, readings and history stay in Hum.`, the roles they had as outlined muted chips (`Roles <first name> had` · `Restored with access`, note `You can change <first name>'s roles after restoring.`), and one pinned primary `Restore access` with helper `<First name> sets a new password from a reset link you copy next`. Restoring leads to the reset-link step (`Copy password reset link`). No `End access` row on an ended person.
  - **Person statuses:** `Invited` (dashed avatar ring + neutral badge; `Invite link expired` in the meta line when it has), `Active` (neutral badge on the person page only), `Access ended` (muted row, `60%` avatar, status in the meta line), `Locked` (trailing neutral badge with a lock glyph on the list row, accessible label `Sign-in locked until HH:MM`; the meta line keeps the roles, because it truncates; `51-37`, `51-48`). Statuses are neutral, never red/green.
  - **Roles tab:** read-only matrix of what each role may do, rows straight from the approved table: groups `Records`, `Assets and locations` (including `Flag equipment that is not in Hum` and `Add an asset from a flag, or dismiss a flag`, Foundation rule 9), `Audit trail`, `Conflicts`, `People and sites`; one column per built-in role; check icon for may, dash for may not, `Own requests` text for Requester. Never colour alone. The nine built-in roles are shown read-only; copying a role and changing what it may do comes in a later milestone, so don't promise or rule it out in copy.
  - **Refused online (Foundation rule 10):** when a person's roles changed while a screen was open and the server refuses an action, reload the screen to what they may now do and show a plain message over it, not an error: `Your roles changed` / `Your roles at <Site> no longer let you <action>. Nothing was changed. This screen now shows what you can do.` + `OK` (Android Material 3 dialog, iOS alert, web inline banner at the top of the work sheet). Drawn on an asset page (51-36): the reloaded page has no state, edit or move controls. Offline, work order rule 21 applies (the refused change shows as `Needs review`).
  - **Offline / error:** people and roles change only with a connection. Offline shows the saved list with `Queued · N` and a neutral `No connection` note; `Add person`, role edits, `Unlock now`, `End access` and `Restore access` are hidden (not disabled); a `Sign-in locked` card keeps its status. A load error keeps the saved list with a `Showing what this phone saved` note and an actionable `Try again` (Snackbar on Android, inline banner on web/iOS).
  - **Sample data:** the organisation in every artboard is `Northfield Foods`; sample emails use `@northfieldfoods.example`.
- **Asset & location screens by role (#52, #53):** Assets and locations are master data. `Technician`, `Team lead`, `Viewer` and `Requester` get no add, edit, move or state controls (no `+ New asset`, no `Add location`, no `Edit`, no `Change state`, no drag-to-move); the screen reads as a clean record, not a locked form. `Planner`, `Storekeeper`, `Supervisor`, `Manager`, `Admin` get them. `Retire` shows only for `Manager` and `Admin`…29312 tokens truncated…visit to the trail. After a download, the button reads `Download again`.
  - **Couldn't prepare (D):** the strip reads `Couldn't prepare the export` / `Nothing was lost; every entry is still kept.` + `Try again` (same filters), with the crimson alert icon. A toast says the same if they are elsewhere.
  - **Link expired (E) (settled, Foundation rule 13):** download links last 7 days, then the file is deleted; the entries stay in Hum and the person can prepare it again. The strip reads `This download has expired` / `Prepare it again with the same filters.` + secondary `Prepare again`.
  - **Who sees it:** only the person who started the export sees the strip, toast and link.
  - **Offline:** the strip keeps its last state. `Download CSV` is replaced by `Download when you're back online`, following the offline rule that hides Export.
  - **Strip style:** tray fill (`#F2F3F6` / `#1C222D`), an inset hairline, 8px radius, `12px 14px` padding, a 16px icon, a 13/600 title, a 12/400 second line and the button on the right. At 200% text, the button drops below the text at full width.
- **Kind filter on record Activity (Foundation rule 13, `56-24`):** a record's `Activity · N` tab can be filtered by kind of change, single-select.
  - **Kinds for each record type (settled, Foundation rule 13):**
    - Asset and location: `Field edits`, `State and moves`, `Flags`, `Conflicts`.
    - Asset type: `Fields`, `Defaults and drawing`, `Archive`.
    - Person: `Roles and access`, `Details`.
    - Later milestones add `Work` (work orders and PMs), `Readings`, `Parts` and `Documents`.
    - Every kind for the record type is always shown, with a mono count, including `0`.
  - **Phones:** a chip row under the segmented tab (iOS) or tab row (Android). It scrolls sideways and keeps the selected chip in view. Chips are 32pt/dp with an 8px radius, `All 86` first; the selected chip uses the selection ring.
  - **Web, asset page tab (wide):** the same chip row above the timeline.
  - **Web, 260px right rail:** a `Kind: All` menu chip with the same options and counts.
  - **200% text:** the chip row becomes the `Kind: All` menu.
  - **Empty kind:** a 40px tray circle with a filter glyph, `No changes of this kind`, a sentence for that kind (`No conflicts have been settled on Drive Motor M-304. They show here when they are.`), and secondary `Show all activity`.
  - Run groups appear here too. A sensor feed sending 42 readings to one asset is one line.
- **Role permissions (`56-21`):**
  - The Activity tab is shown to every role except Requester: Viewer, Technician, Team lead, Planner, Storekeeper, Supervisor, Manager and Admin.
  - `Manage › Audit trail`, `Export CSV` and the record-level `Open in audit trail` link are for Manager and Admin only.
  - A role that can't use these doesn't see them; they are never shown disabled.
- **Phones:**
  - Record Activity lives on asset and location screens, which keep the floating pill tab bar (`Today`, `Assets`, `Parts`, `Inbox`) and the detached `56pt` `+` FAB (`56-10`, `56-13`). The FAB is the screen's one primary, so the `Review in Conflict Inbox` action on a `Needs review` card is a secondary (outlined) button.
  - `Audit trail` opens from the `Manage` group in the site and account sheet (#48). It is a pushed screen with no tab bar, like `Manage › Asset types` (`56-12`, `56-15`, `56-16`, `56-19`, `56-20`).
- **States:**
  - **Empty, filters (`56-07` A, `56-19`):** `No changes match these filters` + a plain sentence built from the filters (`Kofi Asante hasn't raised a flag in the last 7 days.`) + `Clear filters`.
  - **Empty, new site (`56-07` B):** `No changes yet` + `When someone adds or changes an asset, location, person's roles or a setting at <Site>, it shows here with the value before and after. Company-wide changes show here too.` Record Activity is never empty, because adding the record is its first entry.
  - **Loading (`56-07` C, `56-15`):** skeleton rows that keep the column lanes (`#E5E7EB` / `#1C222D`), shown after 300ms, with no spinner. Filters stay usable.
  - **Error (`56-07` D, `56-18`):**
    - Web: `Couldn't load the audit trail` / `Hum didn't hear back from the server. Nothing was lost; every entry is still kept.` + `Try again`.
    - Android: Snackbar `Couldn't refresh activity. Showing what was loaded at 10:45.` + `Try again` over the cached list.
  - **Offline, site trail (`56-09`):** amber banner `No connection` / `Showing entries loaded before 11:52. New entries and Export come back when you're online.` The count reads `1,284 entries · as of 11:52`, `Export CSV` is hidden, and the footer reads `Older entries load when you're back online.`
  - **Offline, record Activity (`56-13`):** changes made on this device go above the record's entries in a group `On this phone, not sent yet`.
    - Each is a card with the Was/Now block and an amber `Queued` pill, plus `Goes into the audit trail when Hum receives it.`
    - A refused change gets the crimson `Needs review` pill + `Review in Conflict Inbox` (#57), on the device that made it only.
    - The server entries below are labelled `In Hum · as of <time>`.
  - **Long text & 4–5 digit counts (`56-08`):**
    - Names and record titles truncate with `…` in table cells and wrap in full in the entry panel.
    - Long values show 3 lines + `Show full value`.
    - `12,480 entries` and `Showing 50 of 12,480` are tabular and never wrap.
    - `+1 more field · Serial number` lists fields that are hidden.
    - Run and source names (`Packaging Hall compressor gateway`) truncate with `…` in the `Who` cell and the phone row's second line, and wrap in full in the Run panel.
    - Counts of 4–6 digits (`1,248 changes`, `12,480 entries`, `120,416 readings`) are mono tabular, never wrap and never shorten to `12k`.
  - **200% text (`56-14`, `56-20`):**
    - One column. Was/Now stack, nothing truncates, and the page scrolls.
    - Filter chips, including `Source`, collapse to the active one + `More filters (N)`. The search field goes full width above them.
    - A run row stacks: the source line, then the title with its count, then the span.
    - The record kind chips become the `Kind: All` menu.
    - The export strip's button drops below its text.
- **Motion:**
  - The selected row and rail content swap at `0ms`: no slide for a ledger you scan quickly.
  - The 1024 overlay panel enters in `200ms` `--ease-out` (`translateX(16px)` + opacity).
  - Under Reduce Motion it fades only.
  - A run's chevron turns 90° in `120ms` `--ease-out`. Its entries come in over `150ms` (`translateY(-4px)` + opacity) and collapse at `0ms`.
  - A new page of rows, and the export strip, fade in over `120ms`.
  - The export ring spins at 1 turn per second; under Reduce Motion it is a still arc. Under Reduce Motion everything else is instant.
- **Do:**
  - Show the role a person held at the time.
  - Show site time with its zone name, and the time a change was made, marked `Made offline` when it was.
  - Keep before and after side by side, in the same words the record uses.
  - Label every entry with a verb people use (`Restored`, `Moved`, `Roles changed`).
  - Name an automatic source by what it is (`Import`, `Sensor feed`, `Agent`) and by its own name, with its line glyph.
  - Put the count in a run's title, in mono.
- **Don't:**
  - Colour before and after red and green.
  - Offer edit, delete or undo on an entry.
  - Show raw field keys or IDs.
  - Hide a queued change from the person who made it.
  - Give an import, a sensor feed or an agent an avatar, initials or a person's name.
  - Load the whole trail at once, or group people's entries.
  - Show the background-export threshold as a number in the copy.
- **Variants considered (`56-02`, `56-03`):**
  - Day feed with sentences, beside a facet tray: pleasant, but about 5 entries per screen.
  - Records changed, one history at a time: hides who did what across records.
  - Both rejected for the ledger, which fits about 14 entries at 1440 and matches the CSV columns one to one.

### Conflict Inbox (#57)

Where a person settles what sync could not: two values that clashed on one field (WO rule 19), and changes Hum refused (WO rule 21). Late entries live next door in the Review queue (WO rule 18; an entry that is late and in conflict goes there only). Who sees and does what is Foundation rule 14 in `specs/hum-v1.md`. Paper: `M1 · #57 Conflict Inbox` (`p-G-0`), artboards `57-01` to `57-32`.

- **Where it lives:**
  - Web: a dock destination `Conflict Inbox` (queue tray + work sheet + 260px rail, `57-01`). The status bar's crimson `N need review` pill opens it.
  - Phones: the `Inbox` tab (`Today`, `Assets`, `Parts`, `Inbox`) with a crimson count badge. Sections `Needs review` and, for roles that have late entries, `Sent for review` (`57-15`, `57-22`).
  - On a record: a crimson banner `<Field> needs review` + secondary `Settle in Conflict Inbox`, a `● Needs review · 2 values` mark beside the field, and a `Two values clashed` entry in Activity with `Review in Conflict Inbox` (`57-07`). In lists, a crimson `Needs review` chip in the trailing slot; a late entry shows the amber `Late entry` chip instead.
- **Two kinds of item, one list:**
  - **Two values clashed:** both values stand side by side. Nothing changes in Hum until someone chooses. Hum keeps showing the server value in the meantime.
  - **Not applied:** Hum refused a change. The device keeps what the person entered and shows the reason in one plain sentence. Only its author sees it and acts on it, Admin included (Foundation rule 14); Supervisors see refusals in the audit trail, never in the inbox.
- **Queue tray (web, 300px at 1440, 280px at 1024):**
  - Title `Conflict Inbox` (20/600) + one line `Values that clashed or weren't applied. Nothing changes until someone chooses.`
  - Supervisor, Manager, Admin: segmented control `Needs review N` | `Review queue N` (count in crimson / muted mono), then chips `Everyone's N` and `Mine N`. `Everyone's` lists clashes only; `Not applied · yours` appears only under `Mine`.
  - Everyone else: no segmented control and no chips; the list is titled `Needs review · yours` (`57-09`).
  - Groups: `Two values clashed` and `Not applied · yours`, each with a mono count.
  - Row: 16px kind icon (cube for an asset, flag for a flag), mono code, name 13/600 (one line, `…`), field + what happened 12/400, `<device or person> vs <person> · time` 11/400, crimson 7px dot. Selected row uses the standard selection ring.
- **Work sheet, two values clashed (`57-01`):**
  - Header: breadcrumb, mono `1 of 7`, previous/next buttons. Record tile, mono code, name, site path, `Open asset` link.
  - Crimson `Needs review` pill, title `<Field> was changed in two places` (20/600), then who, where and when in plain words, ending `Nothing changes until someone chooses.`
  - Two value cards of **equal weight**, side by side: `On <Name>'s phone` · mono `Device` tag, and `Already in Hum` · mono `Server` tag. Value at 22px (JetBrains Mono for codes, serials and numbers with units; Geist 17/600 for words and paths, which wrap and never truncate). Meta line with time and `no signal` when it applies. `Was <value>` row under a hairline. Secondary button under each value: `Keep device` `1`, `Keep server` `2`.
  - Third row: `Neither is right?` + one helper line for the field + secondary `Enter corrected value` `3`. It opens inline under the cards with the field's own control (text field, state list, location tree), help `This value replaces both, and both stay in the audit trail.`, `Cancel` and primary `Save corrected value`; `Esc` cancels (`57-04`).
  - Footer: lock icon + `Your choice, both values and your name go in the audit trail. <Name> and <Name> see what was kept.`
  - Rail: `<Field> · history` (the #56 Activity entry layout, with mono `old → new`), `Who can settle this` in one sentence, and `Keys` (`1 · 2 · 3` keep device / server / enter, `J · K` next / previous, `⌘Z` undo the last choice).
  - Before and after are never red and green, and neither card is preferred: no primary button, no "recommended" badge.
- **Every conflict type (`57-13`):** text, choice/state, location, number with unit, changed then changed back (the server card's `Was` reads `7.5 kW, then 75 kW at 09:40`), one person on two devices (card labels name the device: `On this tablet`, `on a phone`), flag note. Same layout for all; only the value cell changes.
- **Work sheet, not applied (`57-09`):** crimson `Needs review` pill, title in plain words (`This asset wasn't added`), the reason, then `What you entered` as label/value rows, then the choices as two equal cards, each with a helper line and its button:
  - Value not valid: `Correct and resend` (primary) or `Discard`.
  - Field you may not change, record gone: `Discard` only.
  - **Refused offline create (Foundation rules 3 and 9):** `Flag it instead` (primary) or `Discard`, plus the amber printed-label note. `Flag it instead` opens a sheet filled from what was entered (`What's wrong`, `Where`, the photo), the label note again, `Send flag` and `Cancel` (`57-18`). After sending, the item leaves the list with a Snackbar `Flag sent for <name>. It left Needs review.` + `Undo` (`57-23`).
  - Flag acted on first: the #97 card (`Attach this flag to <asset>` / `Leave it`).
  - Footer: `Only you see this item. Your choice and the reason go in the audit trail.`
- **Review queue (Supervisor, Manager, Admin, `57-05`, `57-06`):** filters `Why late` and `Record`; rows carry the amber `Late entry` chip and `After it was Retired · <Name>`. The sheet shows the Was/Now block, the author's note, a `Why it's late` timeline, and buttons that say their effect: `Accept & reopen`, `Keep as note (fields unchanged)` for a Retired asset (Foundation rule 5), `Accept & attach (status unchanged)` for a Cancelled work order, `Accept` for other records, and `Reject` (Foundation rule 14 labels). Reject opens a 480px dialog with a required reason (`· required, <Name> sees this`, 500 characters) and `Reject entry`.
- **After a choice (Foundation rule 14):** the row collapses to `Settled · kept <value> from <device or Hum>` with `Undo` (toast `57-04`, Snackbar `57-23`) for **10 seconds**, then leaves the list; focus moves to the next item. The timer pauses while the toast has hover or focus; `⌘Z` works for the same 10 seconds. A choice made offline is saved on the device and sent when it syncs; the card shows `Chosen · sends when this phone syncs` with `Undo` until it reaches Hum, and the header pill reads `Queued · 1` (`57-21`).
- **Someone settled this first (`57-30` web, `57-31` iOS):** the first choice to reach Hum stands. The later choice's maker gets an item with a neutral pill `Settled first by someone else` (tray fill, grey row dot, not crimson: there is nothing left to choose), title `<Name> settled this first`, a plain explanation (`You chose Keep device on your phone with no signal. <Name> chose Keep server on the web before your choice reached Hum, so yours wasn't applied. If 5.5 kW is right, edit the field as normal.`), a `Kept` card (value, who, role, device, time) and a `Not applied` card (struck-through value, `Keep device`/`Keep server`, made `09:52 · no signal`, reached Hum `10:20`). Buttons: secondary `Edit <field>` (opens the field on the record, edited as normal) and primary `OK` (clears the item); footer `Both choices are in the audit trail.` Rail `<Field> · history` lists both choices and `Your choice arrived · not applied, settled first`.
- **Phones (`57-15` to `57-29`, `57-31`):** list rows are inset groups (iOS) or outlined cards (Android) with a 32px kind tile, mono code above the name, a crimson dot and a chevron. Detail stacks the two value cards with full-width `Keep device` / `Keep server` (50pt iOS, 48dp Android), then `Enter corrected value`. Not applied items pin a helper line + primary + secondary at the bottom.
- **Roles (`57-14`, Foundation rule 14):** settling your own clash (the change waiting on your device) is Technician to Admin; `Everyone's` clashes, `Review queue` and settling anyone's clash are Supervisor, Manager and Admin. `Not applied` items belong to their author only. Requesters and Viewers have no Conflict Inbox (`—` in the table). A role that can't act never sees the control. `Flag it instead` only appears for roles that can flag but not add assets (Technician, Team lead).
- **Requesters (`57-32`):** a Requester's clash is settled by a Supervisor+ and the Requester only sees the kept value on the request. A refused Requester change shows on the request page itself: a card at the top with the crimson `Needs review` pill + mono `Synced <time>`, title `Your change to <field> wasn't applied`, the reason in plain words, `You entered <value>`, `Still on the request: <value>`, then primary `Correct & resend` and secondary `Discard`; the request fields stay below. No inbox, no tab badge.
- **States:**
  - **Empty (`57-11` A, `57-28`):** emerald check tile, `Nothing to review`, `When two values clash, or Hum can't apply a change, it shows here. Nothing changes until someone chooses.` The Inbox tab badge disappears.
  - **Loading (`57-11` B):** skeleton rows and two skeleton value cards after 300ms; no spinner.
  - **Couldn't load (`57-11` C, `57-29`):** `Couldn't load the Conflict Inbox` / `Your choices so far are saved. Nothing was lost.` + `Try again`. Android: Snackbar `Couldn't refresh the inbox.` + `Try again` over the cached list.
  - **Offline:** web shows the inbox as of the last sync, banner `No connection. Showing the inbox as of 11:52. Reconnect to choose; phones keep working offline.`, and hides the three choice buttons (`57-11` D). Phones keep working offline (`57-21`).
  - **Long text & 4-digit counts (`57-12`):** names truncate in the tray, wrap everywhere in the sheet; values and paths wrap in full; counts are tabular mono (`1,248`, `1 of 1,248`) and never wrap.
  - **200% text (`57-22`):** one value card per screen height, `Was` stacked above its value, 64pt buttons, nothing truncates.
- **Motion:** the settled row collapses in `200ms` `--ease-out` (height + opacity); the next item's content swaps at `0ms`. Under Reduce Motion the row fades only.
- **Do:** say who changed what, on which device, and when, in the words the record uses; keep both values visible until someone chooses; show the reason for a refusal in one plain sentence.
- **Don't:** pick a value for the person, colour either side as right or wrong, hide a refused change, disable a choice for a role (hide it), or send late entries here.
- **Variants considered (`57-02`, `57-03`):** settle in place on the record page (good context, but 40 items means 40 pages, values sit in a narrow row, and a refused create has no record page); one-at-a-time triage (fast with keys, but hides scope and history and buries the Review queue). Its numbered keys moved into the pick.

### Complete State Matrix (Mandatory for Every Surface)

| Category | Required States & Exact Behavior |
|---|---|
| **Empty** | **Zero open WOs:** Muted CAD check + `All caught up for [Shift]` + `Clear filters` / `+ New work order`. **Zero floor photos:** Dashed `1px` row `No floor photos yet · Queues offline` + `Capture` / `Add photo >`. **Zero pending approvals:** `No approvals waiting` + approval-rule note + `View approved history`. **Empty storeroom bin:** `0 on hand · 0 reserved · 0 avail` + amber `Below minimum` + `Create purchase request` / `Run cycle count`. **No search hits:** `No results for "<query>"` + scope hint (asset code, bin, WO number) + `Reset search`. |
| **Loading** | **Sheet/queue:** Geometry-matched skeletons (`#E5E7EB`/`#1C222D`, `1.4s` opacity pulse, static under Reduce Motion, zero CLS—never blank spinners). **Sync:** Non-blocking `Uploading...` status indicator. **AI transcription:** Live waveform pulse `Transcribing floor audio...` + `Cancel` while manual PCR fields stay immediately editable below. |
| **Error, Conflict & Guards** | **Conflict Inbox (`Needs review`):** Conflicts occur only on mutable field edits (add-only records such as meter readings, parts movements, checklist steps, time logs, and photos never enter Conflict Inbox). Show side-by-side `Device` vs `Server` diff (e.g., `WO-1042 remedy: "Replaced 6308-2RS; aligned pulley" vs "Replaced 6308-2RS; tensioned belt"`, or a part's `Bin` edit, with timestamps & authors) and `Keep device`, `Keep server`, or `Enter corrected value` logged to audit trail. **Meter jump / backwards flag (PM rule 10):** A flagged reading (`+630 hr in 1 day` or lower than prior reading) is **saved immediately—never blocked**—and shows an inline amber flag stating it is ignored for due points and forecasts (and future comparisons stay against the last confirmed reading) until a person selects `Confirm reading` or `Record rollover / replacement` (if a cycle was completed while its reading was flagged, later confirmation updates the next cycle's start point without re-scoring the finished cycle); fewer than two confirmed readings over 30 days shows `No forecast`. **Zero-stock issue & `No cost` flag (Parts rule 4):** Never blocks tech; sets stock to `-1`, displays inline amber callout (`Zero-stock issue allowed · Stock set to -1 & cycle count flagged`), and queues a storekeeper cycle count; a part with no cost history and no preferred vendor price is costed at zero and displays an inline amber **`No cost`** badge until its first receipt. **Network drop mid-close-out:** Lossless local save (`Saved on device` → `Queued`), zero error modal. **Failed PM step:** Selecting `Fail` prompts inline linked Corrective follow-up work order (pre-filled) while the parent PM still completes normally. |
| **Lifecycle & Governance States** | **`Cancelled` work order status (WO rule 1; 9 statuses total):** `Requested`, `Approved`, `Planned`, `Scheduled`, `In progress`, `On hold`, `Complete`, `Closed`, **`Cancelled`**. Cancelled before `Complete` with a required reason (and automatically when a PM cycle is skipped or every asset on a route pauses after its work order was made; symmetrically, cancelling a Preventive work order skips its PM cycle with the same reason); renders as a muted slate locked badge (`--bg-tray` / `--text-secondary` light; `--bg-elevated` / `--text-muted` dark) with lock icon + reason subtitle, read-only, kept forever, and excluded from open work counts. **`Late entry` & supervisor review queue (WO rule 18):** Triggered when an offline entry arrives after its work order was `Closed`, `Cancelled`, or marked `Complete` by someone else, after its asset was `Retired`, or after the author's `Guest` access ended (**a locked week does not make an entry late**). Physical facts apply on arrival (parts issues/returns/counts update stock immediately and meter readings record on the asset immediately — except a late stock movement dated before a later count of the same bin, which is already inside that count and is recorded for history and cost without moving `on hand` again) while only the charge to the work order waits in the **Review queue** with an inline amber `Late entry` badge. An entry that is both late and in conflict goes to the **Review queue only** (not the Conflict Inbox). The supervisor's accept action states its exact effect: `Accept & reopen` on `Closed` work orders (recorded as a reopen with reason `"late offline entry"`), **`Accept & attach (status unchanged)`** on `Cancelled` work orders or `Retired` assets (attaches time, parts, and notes; status and any PM cycle outcome never change), or `Accept` on other records (applied and noted); `Reject` requires a reason visible to the author (rejected parts issues or returns must be re-charged or credited to an asset or cost centre before leaving the queue). **PM cycle outcomes (6 canonical states; routes are time-trigger only in V1; meter lead is a share of interval, default 10%):** `On time` (emerald `--signal-clear-*`, inside tolerance window of the **governing trigger** on combined PMs), `Early` (cobalt `--signal-focus-*`, before window, not counted on time), `Late` (amber `--signal-amber-*`, work order finished after its own window, not counted on time), `Overdue` (crimson `--signal-redline-*`, **fixed PM only** when a due point passed while the previous work order was still open and no new work order was made), `Skipped` (muted slate `--bg-tray` / `--text-secondary` + required reason by a `Team lead`, `Planner`, or `Supervisor`; cancels any open work order for that cycle — and cancelling a Preventive work order skips its cycle with the same reason — counts as missed; on a floating PM the next cycle counts from the later of the skipped cycle's due point or the skip itself), `Paused` (neutral hairline `--bg-elevated` / `--text-muted`, asset `Out of service` or `In storage`, excluded from compliance; **`Paused` always wins over `Overdue`**; if every asset on a route pauses after its work order was made, Hum cancels the work order and records the cycle as `Paused`). **Parts `shortage` & `Ready` → `Not ready` regression (Parts rules 2 & 5):** Unheld reserved stock shows an inline amber `Shortage` badge on the work order; when stock drops below reserved, the **newest unpicked reservation** loses cover first, becomes a `Shortage`, and reverts its work order from `Ready` back to `Not ready` (`SIG-01` expands `Parts kitted` unmet with link to `Purchase request` or moving a reservation) — **a kit already picked keeps its parts**. **Offline close-out with AI on (WO rules 10 & 11):** Technician records voice/photo offline and marks `Complete` (`Saved on device` → `Queued`); after sync, AI-drafted PCR fields render in `SIG-03` with a cobalt status bar **`Drafted after sync — waiting for technician to confirm`** (automatic closing waits for confirmation; if the technician cannot confirm, anyone whose role may edit that close-out can confirm in their place). **Outside agent changes (AI rule 7):** Default to a `SIG-03` cobalt **`Proposal`** (`Agent: <name>` + `Confirm` / `Dismiss`). Where an admin has granted direct writes for that agent and change type, committed edits show a distinct quiet mono **`Agent`** audit badge (`--bg-elevated` + `1px` `--border-strong` + agent name & timestamp), visually separate from both unconfirmed proposals and human edits; safety content and `Permit or lockout` remain human-only. **Read-only `Viewer` role:** Omits mutation CTAs and edit inputs cleanly rather than rendering walls of disabled controls. **Every role (#51):** each screen shows only the actions the person's roles at the current site allow (see `Role-aware Manage group` and `Asset & location screens by role`); `Your account` lists what they can and can't do in plain words so a hidden action is never a mystery. |
| **Long Text & Stress** | **80-char WO titles:** Clamp 2 lines in Queue Tray; wrap up to 3 lines on Work Sheet & Mobile (`overflow-wrap: anywhere`). **Deep asset paths:** Middle-truncate (`Dallas Plant 02 › … › Line 3 › Drive Motor M-304`), full path on hover (web) / tap (mobile). **4-digit+ stock/meter counts:** Stack cleanly inside `260px` rails without overlapping badges. **200% iOS Dynamic Type / 2.0× Android scale:** Header telemetry wraps onto a new line, interlock ticks wrap onto 2 rows, and `Pass / Fail` pads grow vertically or stack. **Long vendor names:** Ellipsize before `(2d)` lead time and `+ Purchase request` action. |

---

## Do's and Don'ts

### Mandatory Glossary Copy (`GLOSSARY.md`)
Use exact canonical terms in all labels, buttons, empty states, and toasts (`WO-1042` is permitted as a record ID prefix only):
- **Work order** / **Follow-up work order** (not Job, ticket, task, sub-task)
- **Complete** / **Closed** / **Cancelled** (9 work order statuses: `Requested`, `Approved`, `Planned`, `Scheduled`, `In progress`, `On hold`, `Complete`, `Closed`, `Cancelled`; not Done, finished)
- **Readiness** / **Readiness check** / **Ready** / **Not ready** with reason (never `Blocked`, `Gated`, or a lifecycle status)
- **Permit or lockout** (not `Permit / LOTO`)
- **Time worked** (not `Labor` on close-out) and **Downtime** (own stop and restart times on the asset; never derived from work order duration)
- **Lead** (the one technician accountable for a work order; not `Tech`, `Owner`, singular `Assignee`, or the `Team lead` role) and **Crew** (named group of technicians; not `Team`)
- **Built-in roles (9):** **Requester**, **Viewer** (reads everything at a site, changes nothing), **Technician**, **Team lead**, **Planner**, **Storekeeper**, **Supervisor**, **Manager**, **Admin** — plus **Guest** (contractor)
- **Priority 1** to **Priority 4** (level 1–4 with target finish time; not `High` / `Medium` / `Low`)
- **Asset states:** **In service**, **Out of service**, **In storage**, **Retired** (never `On hold`; live **Condition signal** `Normal` / `Warning` / `Stopped` stays separate)
- **Week states:** **Unlocked** / **Locked** (**Draft week** is strictly an AI-proposed schedule before planner acceptance; **Break-in work** appears only in a **Locked** week)
- **Sync states:** **Saved on device**, **Queued**, **Uploading**, **Synced**, **Needs review**
- **Equipment flag** (the only UI use of "equipment"; not draft asset, pending asset, asset request) with statuses **Waiting**, **Added**, **Dismissed**; actions `Flag equipment`, `Add asset from this flag`, `Attach to an asset already added`, `Dismiss with a reason`; the raiser's `Edit flag` and `Withdraw flag` (result `Dismissed` · `Withdrawn by <name>`)
- **Storeroom** / **Bin** (not Room, warehouse, stockroom)
- **Vendor** (not Supplier)
- **Purchase request** / **Purchase order** (not Requisition)
- **Spare parts list** (not BOM)
- **Proposal** / **Confirm** for AI (not Auto-fill, silent suggestion)
- **Apostrophes and quotes:** every user-facing string uses typographic marks (`’`, `“ ”`), never straight `'` or `"` (`hasn’t`, `can’t`, `Hum’s`).

### Operational Media Policy
- **Inside core operational screens (Web, iOS, Android):** Zero fake AI-generated equipment or technician photos. Use the 34 starter orthographic CAD-line SVGs (`SIG-02`) plus 1 fallback datum drawing (`#54`) and real user-captured floor attachments only.
- **Marketing & landing surfaces (`Persuade` mode):** Generated imagery via `codex-image-generation` is permitted strictly on marketing/landing pages and must remain separate from in-app operational views.

### Do:
- **Do** build Web on the `56px` Obsidian Dock (`#111317`) + Alabaster Queue (`#F2F3F6`) + Ceramic Sheet (`#FFFFFF`) + `30px` Obsidian Status Bar shell.
- **Do** keep Readiness (`Ready` / `Not ready` across readiness checks, `SIG-01`) separate from lifecycle Status across work orders, queues, and Planner cards.
- **Do** divide procedure steps and PCR rows with `1px` hairlines (`--border-hairline`) and keep Planner's Week full-width via a `Backlog` drawer + `40px` inline AI leveling strip.
- **Do** enforce `50pt` gloved floor targets (`44pt` iOS min; `48dp` + `8dp` gap Android) and verify Light, OLED Dark (`#0B0D11`), and `200%` Dynamic Type / Android font scale on real Simulator/Emulator builds.

### Don't:
- **Don't** build a dark full-width SaaS sidebar over flat white tables or nest bordered cards inside bordered cards.
- **Don't** conflate lifecycle Status with Readiness, float AI sparkles over form inputs, or let Hum AI auto-purchase parts or mutate records without explicit human confirmation (the sole direct-write exception is an outside agent explicitly granted direct writes by an admin per agent and change type, never for safety content or `Permit or lockout` checks).
- **Don't** animate high-frequency actions (`⌘K`, `J/K`, `1/2`, tab switches), use `ease-in` / `scale(0)`, or run mobile gesture animations on the JS thread.
- **Don't** port iOS chrome onto Android or hide sync state, offline queue counts, sync conflicts, meter jump warnings, or `-1` zero-stock flags.
