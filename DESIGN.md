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
  - **End access:** confirm dialog (web) or bottom confirm sheet (phones) titled `End <Name>'s access?`, listing the roles that end and what happens: `<Name> is signed out everywhere: at once on devices that are online, the next time the others connect. Work saved before now still uploads. Their work and history stay.` Buttons `Keep access` + destructive `End access` (`#D92D20` fill). The person stays in the list with `Access ended`.
  - **Restore access (Foundation rule 10):** an `Access ended` person page shows a neutral note `Access ended <date>` / `<Admin> ended it. <First name>'s work orders, readings and history stay in Hum.`, the roles they had as outlined muted chips (`Roles <first name> had` · `Restored with access`, note `You can change <first name>'s roles after restoring.`), and one pinned primary `Restore access` with helper `<First name> sets a new password from a reset link you copy next`. Restoring leads to the reset-link step (`Copy password reset link`). No `End access` row on an ended person.
  - **Person statuses:** `Invited` (dashed avatar ring + neutral badge; `Invite link expired` in the meta line when it has), `Active` (neutral badge on the person page only), `Access ended` (muted row, `60%` avatar, status in the meta line), `Locked` (trailing neutral badge with a lock glyph on the list row, accessible label `Sign-in locked until HH:MM`; the meta line keeps the roles, because it truncates; `51-37`, `51-48`). Statuses are neutral, never red/green.
  - **Roles tab:** read-only matrix of what each role may do, rows straight from the approved table: groups `Records`, `Assets and locations` (including `Flag equipment that is not in Hum` and `Add an asset from a flag, or dismiss a flag`, Foundation rule 9), `Audit trail`, `Conflicts`, `People and sites`; one column per built-in role; check icon for may, dash for may not, `Own requests` text for Requester. Never colour alone. The nine built-in roles are shown read-only; copying a role and changing what it may do comes in a later milestone, so don't promise or rule it out in copy.
  - **Refused online (Foundation rule 10):** when a person's roles changed while a screen was open and the server refuses an action, reload the screen to what they may now do and show a plain message over it, not an error: `Your roles changed` / `Your roles at <Site> no longer let you <action>. Nothing was changed. This screen now shows what you can do.` + `OK` (Android Material 3 dialog, iOS alert, web inline banner at the top of the work sheet). Drawn on an asset page (51-36): the reloaded page has no state, edit or move controls. Offline, work order rule 21 applies (the refused change shows as `Needs review`).
  - **Offline / error:** people and roles change only with a connection. Offline shows the saved list with `Queued · N` and a neutral `No connection` note; `Add person`, role edits, `Unlock now`, `End access` and `Restore access` are hidden (not disabled); a `Sign-in locked` card keeps its status. A load error keeps the saved list with a `Showing what this phone saved` note and an actionable `Try again` (Snackbar on Android, inline banner on web/iOS).
  - **Sample data:** the organisation in every artboard is `Northfield Foods`; sample emails use `@northfieldfoods.example`.
- **Asset & location screens by role (#52, #53):** Assets and locations are master data. `Technician`, `Team lead`, `Viewer` and `Requester` get no add, edit, move or state controls (no `+ New asset`, no `Add location`, no `Edit`, no `Change state`, no drag-to-move); the screen reads as a clean record, not a locked form. `Planner`, `Storekeeper`, `Supervisor`, `Manager`, `Admin` get them. `Retire` shows only for `Manager` and `Admin`; `Score criticality` for `Planner`, `Supervisor`, `Manager`, `Admin`; asset types for `Manager` and `Admin`. `Print QR labels` is hidden for `Viewer` and `Requester`. The phone `+` button never offers `New asset` or `Add location` to these roles. A `Technician` or `Team lead` may `Flag equipment that is not in Hum` (Foundation rule 9; designed in #97); `Viewer` and `Requester` may not. The server enforces every rule; screens only hide.
- **Modules not in this version:** Keep fixed positions in the dock and tab bar. Web dock icons show a name tooltip on hover/focus (first-run learning); an unbuilt module's tooltip reads `<Module>` + `Coming later` and `<Module> will be added in a later version.` Phone tabs for unbuilt modules render at `45%` opacity; tapping shows a one-line snackbar/toast `<Module> are coming in a later version.` No milestone codes or internal labels in product copy.
- **One primary action per view:** Web empty Assets shows one filled `+ New asset` in the work sheet plus a secondary `Add location`; the tray carries no create button and `Print QR labels` is hidden until assets exist. On phones the `+` button is the primary action; empty states point to it (`Tap + to add the first asset…`) and offer only a secondary/tonal action. The label is always `Print QR labels`.
- **List filters:** Asset state and condition signal are two separate select chips (`State: All`, `Condition: All`), never one tab row. List rows show condition signal in the trailing slot and asset state in the meta line; an asset that is not `In service` shows `—` for condition.
- **One state per screen:** A screen shows one sync state at a time. Offline shows data saved on the device with `Queued · N` and a neutral `No connection` note, never skeletons; skeletons are for first load online only; a sync error is an inline banner (web) or actionable Snackbar (Android) saying what is queued and `Try again`.
- **Out of Scope for V1:** Desktop apps (macOS / Windows) are out of scope for V1 per `specs/hum-v1.md`.

---

## Elevation & Depth

`Quiet Flow` uses recessed chrome luminance steps (`#111317` → `#F2F3F6` → `#FFFFFF`; dark `#0B0D11` → `#151921` → `#1C222D`) and `1px` hairlines as primary hierarchy, adding crisp shadows only where a layer floats.

### Shadow Vocabulary
- **Sheet Lift (`--shadow-sheet`):** `0 1px 2px rgba(17, 19, 23, 0.05), 0 4px 16px rgba(17, 19, 23, 0.04)` (OLED dark replaces shadows with `1px` `rgba(255, 255, 255, 0.08)` hairlines).
- **Floating Chrome (`--shadow-float`):** `0 8px 24px rgba(17, 19, 23, 0.12), 0 1px 3px rgba(17, 19, 23, 0.08)` — iOS pill nav, `+` FAB, popovers. (Android uses Material tonal surface elevation + static pre-shadowed layer; never animate Android `elevation` or `BlurView` intensity.)
- **Modal / Scrim (`--shadow-modal`):** `0 20px 48px rgba(17, 19, 23, 0.22)` over `rgba(17, 19, 23, 0.36)` scrim.

### Motion, Spring Physics & Haptics
- **0ms Frequency Gate (No Animation):** High-frequency actions (`⌘K`/`Ctrl+K`, `J/K` queue navigation, `1/2` Pass/Fail hotkeys, mobile tab switches `animation: 'none'`).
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
- **Haptics (`expo-haptics`, fired same frame via `scheduleOnRN`, never the only feedback):** `selectionAsync()` (`Pass/Fail`, segment switches), `impactAsync(Light)` (interlock expand, sheet snap, AI confirm), `impactAsync(Medium)` (`82%` Slide-to-Complete commit / destructive confirm), `notificationAsync(Success | Error)` (save commit or meter flag / validation error).
- **Code arrives after upload (#68, phones only):** when a record added with no signal uploads, its real code replaces `No code yet` / `Code given when it uploads` with a `150ms` opacity fade in mono (no movement, no highlight; reduced motion: instant), and the `Queued` pill leaves with the same fade (`52-26`). The web has no such moment: it never holds a record without a code (Foundation rule 6).
- **Copy link confirmation (#51):** on web, `Copy invite link` / `Copy password reset link` swap label and icon to `Copied` + check with a `150ms` ease-out opacity crossfade (no movement) and revert after `~2s`. Announce `Copied` to screen readers. Phones open the system Share sheet instead (#66), which brings its own motion and confirmation, so the phone button never swaps to `Copied`. Unlock (#191): the lock card leaves with a `150ms` opacity fade (no height animation; the content below moves up at once), then the toast/Snackbar enters with its platform motion. Role checkboxes and chips change instantly (no animation).
- **Reduced Motion & Transparency:** Under `prefers-reduced-motion: reduce` / `useReducedMotion()` (`ReduceMotion.System`), retain 1:1 direct drag tracking and `150ms` opacity/color fades, drop translations/springs/overshoot, and set native stacks to `animation: 'fade'`. Under `prefers-reduced-transparency: reduce`, solidify translucent bars to opaque surface fills + `1px` hairline.

**The Interruptibility Rule.** Every sheet, drawer, toast, and swipeable control must retarget seamlessly from its live presentation value if grabbed or clicked mid-flight.

---

## Shapes

Concentric corner nesting (`innerRadius = max(4px, outerRadius - padding)`):
- **`14px` (`--radius-sheet`):** Ceramic Work Sheet, mobile Active Work Order card, grouped inset sections, `Slide to complete` track.
- **`10px` (`--radius-lg`):** Mobile `50pt` gloved `Pass / Fail` detent pads inside `14px` cards.
- **`8px` (`--radius-md`):** Primary/secondary buttons, `38px`/`34px` Interlock Bar, Planner shift cards, AI diff panel, text inputs.
- **`6px` (`--radius-sm`):** Inline chips (`Clear →`, `NOW`, `⌘K` keycaps).
- **`9999px` (`--radius-pill`):** Status pills, `Queued · N` pill, mobile floating tab bar, `56×56pt` `+` FAB, `5px` readiness pips.
- **`1px` Hairlines:** Separate procedure steps, close-out PCR fields, and right-rail sections with `1px solid var(--border-hairline)`—never boxed cards inside bordered cards.

---

## Components

### Core Primitives
- **Primary / AI Confirm / Secondary Buttons:** Primary (`#111317` light / `#2563EB` dark, `34px` web / `44–50pt` mobile), AI Confirm (`#1D4ED8` light, `6.70:1` / `#2563EB` dark, `5.17:1` — never `#60A5FA` as a white-text button fill), Secondary (`#FFFFFF`/`#1C222D` + `1px` strong border). Every button implements default, hover (fine pointer only), `2px solid #1D4ED8` `outline-offset: 2px` focus-visible, `scale(0.97)` active, `45%` disabled, and inline loading states.
- **Inputs & Segmented Controls:** `1px` strong border, `8px` radius, `34px` web / `44pt` mobile, inline `#D92D20` error message beneath (never tooltip-only). Segmented switches (`Details | Activity`, `Unlocked | Locked`, `US | Metric`) use a recessed tray track + elevated thumb. Dark: track `#0B0D11`, thumb `#1C222D` with a `rgba(255,255,255,0.08)` hairline, never the sheet colour `#151921` (on a dark sheet that hides which segment is chosen).

### The 5 Signature Hum Components

1. **SIG-01 · Hardware Interlock Readiness Bar (`38px` web / `34px` iOS):**
   - Strictly separate from lifecycle Status. A work order is **`Ready`** when every applicable readiness check is met, or **`Not ready`** with the reason. Never display `"Blocked"` or `"Gated"` in labels, filter chips, or accessible text.
   - Collapsed default compresses met readiness checks into quiet emerald ticks (`✓ Parts kitted · C-14 · ✓ Machine · 09–11:30 · ✓ Permit or lockout · #14`; emerald dots on narrow mobile) and expands any unmet readiness check into an amber pill with direct resolution (`● Tools or contractor · Bay 2  Laser aligner  Mark met →`). Unrequired checks are omitted.
   - Click/tap expands the 4-check interlock deck (`01 Parts kitted`, `02 Machine available`, `03 Permit or lockout`, `04 Tools or contractor`) showing verifier, timestamp, bin/lock ID, and resolution toggle. Exposes `role="region"`, `aria-expanded`, and explicit text status (`Ready` / `Not ready`; per check: `Met`, `Not met`, `Not required`).
2. **SIG-02 · Parametric CAD-Line Asset Nameplate & Thermal Redline Ruler:**
   - `36×36px` (rail/mobile header) or `44×44px`–`48×48px` (list/type nameplate) `8px`–`10px`-radius subtle tile housing a `1.4px` orthographic SVG from the **34 starter asset types** (Foundation rule 2) plus **1 fallback datum drawing** for custom types with no drawing (`#54`), paired with mono asset code (`AST-0304`), criticality chip **`Crit A`** (the one written form everywhere: lists, trees, headers, rails and phones; mono `11px/600`, `6px` radius, `--bg-tray` fill + `1px` hairline, accessible name `Criticality A`; an unscored asset shows an amber **`Not scored`** chip and is treated as C for priority) (criticality level A–D is set by the **highest single answer** of the four 1–5 questions: `5 = A`, `4 = B`, `3 = C`, `1–2 = D` — never display a summed total like `18/20` that implies a sum sets the level), runtime meter (`14,280 hr`), and independent `30d Downtime` (with own stop/restart times).
   - **Asset state vs. Condition signal (strictly separate):** Asset lifecycle states are **`In service`**, **`Out of service`** (pauses PMs), **`In storage`**, and **`Retired`** (read-only, never deleted) — never use `On hold` (work order status only) for an asset. The `6px` live telemetry pip signals **Condition signal** (`GLOSSARY.md`, Asset rule 3): `Normal` (`#0F8A5F`), `Warning` (`#C26D00`, reading near or past a limit), or `Stopped` (`#D92D20`, active downtime recorded).
   - Unboxed **Thermal Redline Ruler** inside numeric steps: left mono readout (`68.4 °C`), center `4px` calibrated track with `12px` vertical limit tick (`Limit 65.0 °C`) and crimson overshoot fill, right delta readout (`OVER LIMIT · +3.4 °C`) + timestamp, with `role="meter"`, `aria-valuenow/min/max`, and plain-text status.
3. **SIG-03 · Audio-Waveform Diff Inline AI:**
   - Recessed `10px`-radius inline card (`#F8F9FB` / `#1C222D`, `1px` hairline) with verbatim transcript quote and tap-editable proposal rows (`+ Problem`, `+ Cause`, `+ Remedy`, `+ Follow-up work order`, `+ Part`). **Voice recording playback visibility (AI rule 9):** the play/pause button and interactive waveform scrubber (`0:11 / 0:18`, speaker attribution) render **only for the speaker and for Supervisors, Managers, and Admins at that site**; all other roles see the **transcript only** (no audio player).
   - Footer explicitly states `AI proposal from voice · Nothing saved until you confirm` with `Dismiss` and Cobalt `Create draft` / `Confirm`. Zero floating sparkles; with AI off, standard inline PCR inputs replace the panel.
4. **SIG-04 · Calibrated Crew Capacity & Week Lock Instrument (`Planner's Week`):**
   - Top bar: week navigator (`< Wk 49 · Dec 7–13 >`, spanning every working day of the site's shift pattern — 7 days where the site runs weekends or rotating shifts), physical **`Unlocked | Locked`** week toggle (`Lock Wk N` / `Unlock`), separate `Draft week` AI proposal trigger (a **Draft week** is an AI-proposed schedule for the planner to edit and accept — never the label for an unlocked week), live `Break-in` badge (**shown only when the week is Locked** per Work Order rule 17), and `Backlog N` drawer trigger.
   - Overloaded crews reveal a `40px` inline Cobalt-tinted AI leveling proposal strip (`Dismiss` / `Apply move`) paired with a dashed Cobalt ghost card (`↳ AI PROPOSAL`) in the target day/crew slot.
   - Sticky left column labels rows by **Crew within Shift** (per Work Order rule 16, e.g. `Crew A · Mechanical · Day shift`, `Crew B · Mechanical · Swing shift`, `Crew C · Elec / I&C · Day shift`) with capacity load meters (`86%`, `108%`), a `100%` vertical calibration pin, and a **crimson diagonal-hatched overflow zone**. Schedule tiles are 2-line cards (`WO-1042` + 4-pip readiness bar; concise title + mono hours) with `BREAK-IN` (crimson tint, **Locked week only**), `2 PMs · GROUPED` (cobalt tint, separate work orders underneath), and `Not ready` / move-candidate (amber tint) variants.
5. **SIG-05 · 5-State Sync & Glove-Safe Floor Controls:**
   - Exact 5 agreed sync states across Web Status Bar & Mobile Header (aligned with engineering's accepted sync architecture): **`Saved on device`** (amber dot/pill — saved locally on phone), **`Queued`** (`Queued · 2`, amber pill — waiting in local outbox until online), **`Uploading`** (cobalt pulse; static in Reduce Motion — syncing edits/media chunks), **`Synced`** (`Synced · 2s`, emerald dot — confirmed in sync with server), and **`Needs review`** (`1 needs review`, crimson pill — field conflict awaiting human decision in Conflict Inbox).
   - Mobile floor checklists use `50pt`-tall **`Pass / Fail`** detent switches (two choices only, equal 50/50 split, `10px` radius, `8px` gap, top `18×3px` signal bar + bold label, semantic tint + `1.5px` border when selected). Numeric reading limits and notes sit inline beneath their step.
   - Mobile close-out records **`Time worked`** and **`Downtime`** (own stop and restart times on the asset) as separate rows, ending in a `56pt` `Slide to complete` safety track (`≥82%` drag threshold, `48×48pt` thumb) with an accessible double-tap + confirmation alert fallback for VoiceOver, TalkBack, and Switch Control.

### Location & Asset Trees (#52)

Two trees (Assets rule 1): locations nest to any depth; assets sit in a location and hold child assets to any depth. Write `6 child assets`, never "sub-assemblies".

- **Web tray tree (`280px` tray, `Tree | List` switch, search `Find location, asset or code` over the whole site):**
  - Rows `28px`, indent `14px` per level, `1px` guide lines at `x = 11 + 14k` (`--border-hairline`); the guide under the selected branch is cobalt at `30%`. `16px` chevron (right = closed, down = open; leaves keep a `16px` spacer), `14px` icon, `13px` name.
  - Locations: pin icon + mono count of assets inside (trailing). Site root: building icon, `600` weight. Assets: type icon + `6px` condition pip (trailing).
  - Selected row: `--bg-sheet` fill (dark `#1C222D`) + `1px` cobalt ring (`rgba(29,78,216,0.35)` light / `rgba(96,165,250,0.45)` dark), `6px` radius. No side bar.
  - Long names ellipsize in the tree; the full name is in the sheet, the rail and the hover tooltip. Holds `24` rows at `1440×900`.
  - Unsynced: amber clock icon before the pip (`Queued`); a conflict shows a crimson `Needs review` pill. The status bar carries the count (`Queued · 2`, `1 needs review`).
- **Contents table (work sheet):** `32px` rows, columns `Code 92 | Name flex | Type 148 | State 104 | Condition 92 | Criticality 78 | menu 24`. Locations first (count in State column as `64 assets`), then assets. `Out of service`, `In storage` and `Retired` rows are muted; condition shows `—` when the asset is not `In service`. Queued rows carry an amber `Queued` pill after the name. Holds `20` rows at `1440×900`. Compact drops `Type`.
- **Header actions:** location selected → secondary `Print QR labels`, `Add location`; primary `+ New asset`. Asset selected → secondary `Print QR labels`; primary `+ Add child asset`. While an inline add is open, header actions drop to `45%`.
- **Deep paths:** sheet breadcrumb middle-truncates (`Dallas Plant 02 › … › Drive Unit DU-3 › Gearbox GB-304`); the rail shows `FULL PATH` as an indented list (`10px` per level). Phones truncate the same way; tap shows the full path.
- **Create, rename, move:**
  - Row menu (right-click, `⋯`, or long-press on phone): `Add location inside <name>`, `New asset in <name>`, `Rename` (`F2`), `Move to another location…`, `Print QR labels`.
  - Inline add location: a row at the top of the contents with the next code (`LOC-0218`), a name field, `Cancel` / `Add location`; `Enter` adds, `Esc` cancels. Helper: `New location inside Line 3. Hum gives it the next code; you can change the code later.` On web this needs a connection (see below); phones add with no signal.
  - **Web with no connection (Foundation rule 6: the web app keeps no unsent changes; `52-08`, `52-23` to `52-25`):** add, rename and move need a connection, and nothing is ever saved on the computer or queued. Page level (`52-08`): the header's `Add location` / `+ New asset` and the row-menu edit items are hidden (not disabled); a neutral banner under the header reads `No connection` / `Adding, renaming and moving need a connection. Nothing is saved on this computer. Check Wi‑Fi or the network, then try again.` + secondary `Try again`; the status bar reads `No connection` (grey dot), never `Queued`. An inline form that was already open when the connection dropped (`52-23` add, `52-25` rename; the #184 form rule): the typed text stays in the field, the primary (`Add location`, `Save name`, `Move here`) stays in place at `45%`, and a note under the field reads `No connection. Adding a location needs a connection. What you typed stays here. Check Wi‑Fi or the network, then try again.` (`Renaming needs a connection.`, `Moving needs a connection.`). The add row's code slot is blank: the web never shows a code it hasn't been given. When the connection returns (`52-24`), the primary turns back on with the text still there and the next code back in the slot; nothing is sent until the person presses it.
  - **Added with no signal (phones only; Foundation rules 3 and 6, #68; `52-26` to `52-32`, `52-17`):** only the server gives codes, so a record added on a phone with no signal has no code until it uploads. The add form (iOS `formSheet` `52-29`; Android full-screen dialog `52-30` light, `52-32` dark) opens with a neutral note `No signal. Adding works anyway. It uploads when you're back online.`; its `Code` field reads `Code given when it uploads` (not editable, muted) with the helper `Only Hum's server gives codes, so two phones never pick the same one.` After `Add`, the list gains the row with `No code yet` + amber `Queued` (iOS `52-27`, `52-28`; Android `52-31`, `52-17`); Android confirms with a Snackbar `Location saved on this phone` / `No signal. It gets its code when it uploads.`, iOS with a toast of the same copy. The sync pill counts it (`Queued · 1`).
  - **No-code placeholder (phones only):** where there's room (record header under the title, the #53 form `Code` field, the add form, the phone print note) write `Code given when it uploads`; in narrow slots (phone meta lines and list rows) write `No code yet`. Both are `SF Pro`/`Roboto` in `--text-muted` (`#636A75`, dark `#9CA3AF`), never `JetBrains Mono`, never a dash (a dash already means "no condition"). Screen readers always get the full `Code given when it uploads`. The record keeps its amber `Queued` pill. Search by name still finds it. The web never shows either string: it has no record without a code.
  - **After upload (`52-26`, phones):** the real code (`LOC-0218`) replaces the placeholder in mono with a `150ms` opacity fade (no movement; reduced motion: instant), the row re-sorts by code, `Queued` drops off and the sync pill goes to `Synced`. Rows, headers and open pages update in place; nothing else moves. The web simply shows the record with its code when it loads.
  - Rename keeps the code; helper `Code LOC-0213 stays the same. Printed QR labels keep working.`
  - Move dialog (`480px` web; full-screen picker or bottom sheet on phones): location picker; a location can't move inside itself or its children (rows disabled with that note); preview `New path: …`; note `History stays with <name> and its assets.`; primary `Move here`.
- **States:** empty new site (tree shows only the site root; sheet `No locations or assets yet` + secondary `Add location` + primary `+ New asset`; no shift shown); first load (rows already on the device stay, children and table use geometry skeletons); search with no hits (`No results for "PMP-9921"` + `Search finds location and asset names and codes, like LOC-0213 or AST-0304.` + `Reset search`); connection lost on web (`52-08`: nothing queued, edit actions hidden, `No connection` banner + `Try again`; see **Web with no connection**); upload failed on a phone (inline banner `Upload failed. 2 changes are queued on this phone.` + what is queued + `Try again`; rows keep their `Queued` pill, and a new record in the queue still reads `No code yet`); a not-yet-uploaded location opened on the phone that made it (`52-28`: header `Line 3 Spares Cage` + `Code given when it uploads` + `Queued`; empty contents `Nothing inside Line 3 Spares Cage yet` / `You can add assets now. They upload with the location, and each gets its code then. Labels printed before that show the QR code and name only.`).
- **Compact (`768–1279px`):** the tray becomes a left drawer opened by a `Tree` button before the breadcrumb; search and no-hits live in the drawer.
- **Phones:** drill-down per level (native stack), not an indented tree. Back button = parent name; title = location or asset; meta line `LOC-0213 · 436 assets` (not uploaded yet: `Code given when it uploads · 1 asset` + `Queued` pill, `52-28`); search field; sections `Locations` then `Assets`. Asset rows are two lines (`56pt/dp`): type icon + name; meta `AST-0300 · In service` (code and state only; the type icon carries the type, so the meta never wraps and no line ends on a `·`; not uploaded yet: `No code yet · In storage` with an amber `Queued` pill in the trailing slot, and a location row's second line reads `No code yet`, `52-17`, `52-27`); a parent asset adds a third quiet line `6 child assets` with no separator; trailing condition + `Crit` chip. Lists run under the bars to the bottom edge, sorted by code; the iOS floating tab bar sits on a `36px` fade of the screen background so no row text shows through it; Android's navigation bar is opaque. The `+` FAB is the level's primary action (`New asset here` / `Add location inside <name>`; on an asset, `Add child asset`). iOS uses a context menu, Android a modal bottom sheet for row actions.
- **Who may edit (approved role table, `specs/hum-v1.md` "What each role may do", approved 2026-12-02):** assets and locations are master data. Planner, Storekeeper, Supervisor, Manager and Admin add, edit, move and change the state of them; the default trees are drawn for one of these. A Technician or Team lead gets the same trees with every create, rename, move and edit action omitted: no `+ New asset`, `Add location`, `+ Add child asset`, row-menu edit items, and the phone `+` offers no asset or location items. Omit (hidden), never disable. `Print QR labels` and browsing stay; on web a Technician's row menu holds only `Print QR labels`, on phones the `+` FAB is gone from asset and location screens; the flag FAB takes its place (Equipment Flags, #97), and on web the header and location row menu add `Flag equipment`. A condition is never set by a person (it comes from readings), so no screen or queued note says a condition was set.
- **Motion:** expand/collapse children `opacity` + `translateY(-4px)` in `120ms` `--ease-out` (collapse `80ms`); keyboard tree navigation (`↑ ↓ ← →`) is `0ms`. Reduced motion: no translate.

### Sites & Site Switcher (#50)

One organisation, many sites (Sites rules 10–12). Each site has its own time zone and currency. Sites need a connection to change (Foundation rule 6).

- **Who sees and changes sites (Foundation rule 7, approved role table):** a person sees only the sites they belong to, in the switcher and in the Sites list. Only a company-level `Admin` (`Admin · all sites` on their account line) sees `+ New site`; whoever creates a site becomes its `Admin` (form footer `You'll be the Admin of this site.`). A site's own `Admin` sees their sites with `Edit site` and no `+ New site`. Other roles have no `Manage › Sites`.
- **Web switcher:** the dock site badge (`D02`) opens a `320px` popover anchored to its right edge: search `Find a site`, rows with code tile + site name (up to 2 lines, then ellipsis) + the person's role at that site, check on the current site. `↑ ↓ Enter` to pick, `Esc` to close. The footer link `Manage sites` shows for an `Admin` only; the list holds only the person's own sites. The switcher only switches.
- **Sites list (Settings › Sites, Admin):** table `Code | Name | Time zone | Currency | Assets | People`, only the person's own sites; the current site carries a `Current` tag; primary `+ New site` for a company-level `Admin` only (a site `Admin` gets `Edit site` in the side panel and no create). One site only: the table plus a quiet note `Dallas Plant 02 is your only site.` / `Add a site when you run more than one plant. Each site keeps its own assets, people, time zone and currency.`
- **Site form (`520px` dialog web; full-screen on phones):** `Name`, `Short code` (2–4 characters, helper `Shown on the site badge in the dock`), `Time zone` (searchable, plain words first: `Central Time (Chicago)`, `Mountain Time (Edmonton)`; the IANA name and UTC offset may sit muted after), `Currency`. Every list, panel and field shows the time zone in the same plain words. Errors sit under the field (`T01 is already used by Tulsa Plant 01. Choose another code.`). No connection: neutral note `No connection. Sites need a connection to change.`; the save button and `+ New site` sit at `45%`. Long site names wrap to 2 lines, then ellipsis, in every list, popover and sheet.
- **Phones:** the site & account sheet's `Site` group is the switcher (current site checked, role on the second line, long names wrap). A site not yet on the device while offline shows a native alert: `<Site> isn't on this device yet` / `Connect to the internet once to open it. You can keep working at <current site>.`
- **Motion:** popover enters from the badge (`transform-origin` left) with `scale(0.95)` + `opacity` in `150ms` `--ease-out`, exits in `100ms`. Reduced motion: opacity only.

### Sign in & First Run (#49)

Email and password only, before SSO (Foundation rule 1): the admin adds a person and copies an invite link; a forgotten password is reset by a link the admin copies. One login covers every site the person belongs to (Sites rule 10; Foundation rule 7). Out of scope: SSO, guest logins, requesters.

- **Signed-out web shell (the Hum signature):** Hum keeps its own L-shaped frame when signed out: the `56px` obsidian dock on the left and the `30px` obsidian status bar at the bottom, around the tray canvas (`#F2F3F6`, dark `#0B0D11`). The dock is empty except the waveform mark tile (`32px`, `#1C222D`, `8px` radius) at the top: no icons, no avatar, no site badge. Dark: the dock is `#0B0D11` with a hairline right edge. The first screen reads as the app waiting for you; signing in fills the dock. No logo lockup, illustration, gradient or marketing line. The status bar is honest before sign-in: `Hum` when idle, `Queued · 2` when changes wait on this device, `No connection` when offline. Phones keep native large-title screens (a fake tab bar would be decoration); the mark tile is the shared cue.
- **Signed-in moment (motion):** on success the auth sheet fades out (`150ms`), the dock icons stagger in top to bottom (`opacity` + `translateY(4px)`, `200ms` `--ease-out`, `30ms` apart) and the work sheet fades in. The dock frame itself never moves. Reduced motion: one `150ms` opacity cross-fade.
- **Organisation name in the title (Foundation rule 8):** `Sign in to Northfield Foods` only when the person arrives from an invite link or the device (browser or phone) has signed in before; otherwise `Sign in to Hum`. Never looked up from a typed email.
- **Auth sheet (web):** one centered ceramic sheet (`400px` sign in, session ended, forgot password, broken link; `420px` invite; `440px` `Choose a site`; `480px` first run), `14px` radius, `32px` padding, `--shadow-sheet` (dark `#151921` + hairline). Title `20px/600`, one help line `13px` secondary. Fields `34px`, label above, `8px` radius. Email is `type=email`, `autocomplete=username`; password is `current-password` on sign in and `new-password` on invite and first run. Paste and password managers always work. Eye button `Show password` (`aria-pressed`). `Forgot password?` sits right on the password label row. One full-width primary; other actions are text links under the sheet. Compact (`768–1279px`) keeps the same sheet, centered.
- **Phone auth screens:** no tab bar, no site chip. iOS: `44pt` mark tile, large title `32/38` bold, inset grouped rows `52pt` with an `84pt` inline label column, `Forgot password?` right under the group, `50pt` primary pinned above the home indicator with a footnote. Android: `48dp` mark, `28/36` title, Material 3 outlined fields `56dp` with floating labels, `Forgot password?` text button, `48dp` pill primary pinned above the gesture bar. The keyboard never covers the primary (`KeyboardAvoidingView` / IME insets); `Return` moves Email → Password → submit.
- **Sign in copy:** `Sign in to Hum` / `Use the email your admin added you with.`; footer `New to Hum? Ask your admin for an invite link.`; primary `Sign in`, loading `Signing in…`.
- **Wrong details:** one message, never which field was wrong: `That email and password don’t match. Check both and try again.` Under the password field (web, Android) or under the group (iOS). Both fields take the redline border (`#D92D20`, dark `#F87171`) on every platform (artboards `49-02`, `49-21`, `49-30`); focus returns to password; the message clears on edit. Linked with `aria-describedby`, announced politely. No shake.
- **Sign-in paused (Foundation rule 8: 10 wrong tries in 15 minutes locks sign-in for that person for 15 minutes; an Admin can unlock sooner; numbers are admin-changeable):** a redline note above the fields (tint `#FEF2F2`, dark `#F87171` on `rgba(217,45,32,0.18)`): `Sign-in is paused` / `Too many wrong tries. Try again in 15 minutes, or ask your admin to unlock it.` The password is cleared and the primary sits at `45%` until the time passes. The same message shows for any email, so it never tells whether an account exists. No countdown timer. The Admin's side of the lock (status and `Unlock now` on the person page) is in People & roles (#191).
- **Loading:** the primary keeps its width; `14px` spinner + `Signing in…`; fields at `60%` and read-only. Phones dim every row the same way, the `Server` row and its `Change` included, and nothing in the form is pressable until the request ends. No skeletons.
- **No connection:** a neutral note (tray fill, not red) above the fields: `No connection` / `Signing in needs a connection. Check Wi-Fi or the network, then try again.` Phone body: `Signing in needs signal or Wi-Fi the first time on this phone. After that, Hum opens without signal.` Web status bar shows `No connection`.
- **Opened with no signal, already signed in (phone):** no sign-in screen. The app opens on the last tab and site with the data saved on the device, the `Queued · N` chip and `No connection` (the #48 offline shell).
- **Session ended (Foundation rule 8: a device stays signed in until 30 days pass without it reaching the server; a session never ends while the device has no connection; ending a session never removes work saved on the device):** the sign-in sheet with `Your session ended` / `This device hasn’t connected to Hum for 30 days. Sign in to Northfield Foods again to carry on.` (phones: `This phone`), email prefilled, focus on password. Changes waiting add an amber note above the fields: mono `Queued · 2` + `2 changes are safe on this device. They upload as soon as you sign in.` (phones: `on this phone`). The note shows only where the device keeps changes: phones always; web keeps no changes on the device in M1, so web never shows it and its status bar never reads `Queued`. Footer `Not Dana?` + the link `Sign in with a different email.` (underlined on web, cobalt on phones). Never shown offline: offline, the app keeps opening (see above).
- **Sign out:** web uses the dock avatar menu (name, email, role · site, `Sign out`); phones use `Sign out` in the site & account sheet. After sign-out the sign-in sheet reads `You signed out. Sign in again when you’re ready.` With changes queued, sign-out tells the person what happens, without alarm (iOS alert, Android Material 3 dialog): `2 changes haven’t uploaded yet` / `They stay on this phone and upload when you sign in here again. Nobody else who signs in on this phone sees them.` / `Sign out` and `Cancel`, both neutral cobalt (nothing is discarded, so no redline). These are the native alert and dialog, so web previews show the sheet they open from; check them on a simulator. Web sign-out with no connection, under the menu row: `Signing out needs a connection. Check Wi-Fi or the network, then try again.` Foundation rule 8: queued changes stay tied to the person who made them; another person on the same device cannot see, send or discard them.
- **Server (phone first sign-in, Foundation rule 8):** on a phone that has never signed in, the first row of the form is `Server · Hum Cloud · Change` (iOS: first row of the inset group; Android: a `48dp` tonal row with a globe icon, `Server: Hum Cloud` + `Change`). `Change` opens an address field (`URL` keyboard, no autocorrect) with help `For a company that runs Hum on its own server. Your admin has the address. You type it once on this phone.` and a `Use Hum Cloud` link back. Footer `Have an invite link? Open it on this phone and the server fills in for you.` An invite link carries the address, so invitees never see the field. The field is `Server` in the iOS inline column (with the iOS clear button while editing) and `Server address` as the Android floating label; placeholder `hum.yourcompany.com`. Unreachable address, under the field: `Hum can’t find a server at <address>. Check the address with your admin.` Address that isn’t secure (not HTTPS): `Hum can’t connect securely to <address>. Check the address with your admin.` Not an address: `Type the address your admin gave you, like hum.yourcompany.com.` A server that already has an organisation, reached from first run: `This server is already set up. Sign in instead.` Once signed in, the row is gone; a phone used before shows `Sign in to <Organisation>` with no server row. Web needs no row: the address is in the browser.
- **Choose a site:** after sign-in only when the person belongs to more than one site; one site goes straight in. Title `Choose a site` / `You belong to 5 sites at Northfield Foods. You can switch later from the site code in the dock.` (phones: `…by tapping the site code at the top.`). Rows `56px` web, `60pt` iOS, `72dp` Android: mono code tile (tray fill), site name up to 2 lines then ellipsis, role at that site. The last-opened site gets the obsidian code tile, `Last opened` in its meta line, and first keyboard focus. Tapping a row is the action; no primary button. Footer `Signed in as <email>` + `Sign out`. Only the person's own sites are listed.
- **Accept invite:** `Join Northfield Foods on Hum` (phones `Join Northfield Foods`) / `Dana Reyes added you as a Technician at Dallas Plant 02. Set a password to finish.` The email from the invite is locked (lock icon, muted, not editable). `Your name`, `Password` with help `At least 12 characters. Hum checks it against lists of leaked passwords.` Primary `Set password and join`. Footer `Not Marcus? Ask your admin to check the invite.` Leaked password, under the field: `This password is on a list of leaked passwords, so anyone could guess it. Choose a different one.` No strength meter, no character-type rules, no forced changes.
- **Invite link no longer works (Foundation rule 8: works once, expires after 7 days; a new link from the Admin cancels the old one):** broken-link icon tile, `This invite link no longer works` / `Invite links work once, for 7 days. Ask your admin to copy you a new one. If you already set a password, sign in instead.` + `Go to sign in`. One screen for used, expired and replaced links.
- **Forgot password:** `Forgot your password?` / `Ask your admin for a reset link. They copy it from People & roles and send it to you. The link works once, for 24 hours.` + `Back to sign in`; note `When your site has email set up, Hum sends reset links for you.`
- **Reset link (Foundation rule 8: works once, expires after 24 hours):** web sheet `Set a new password` / `This reset link works once, for 24 hours. Your old password stops working when you save.` Locked email (as on invite), `New password` with the invite help line, primary `Save password and sign in`, footer `Not Dana? Ask your admin to check the link.` Used, expired or replaced: `This reset link no longer works` / `Reset links work once, for 24 hours. Ask your admin to copy you a new one.` + `Go to sign in`. Phones open the same flow in the app with the native field patterns above.
- **First run (web; on a server with no organisation yet):** one `480px` sheet, `Step N of 3` + three `3px` bars. Step intros: 1 `This server is new. Create your organisation, your admin login and your first site.`; 2 `You’ll be the first Admin of <Organisation>. You can invite everyone else later.`; 3 `A site is one plant or facility, with its own assets, storerooms, crews, time zone and currency. You can add more sites later.` (the same on phones). 1 `Set up Hum` (`49-12`): `Organisation name` (placeholder `For example, Northfield Foods`; help `The company using Hum. Every site and person sits inside it.`) and **`Units`** segmented control (`US | Metric`, **default `US`**; `34px` tall on `--bg-tray` with `1px` hairline border and `8px` radius, active segment `#FFFFFF` `6px`-radius pill with subtle shadow; help `Sets starter asset type units (in, psi, °F or mm, bar, °C). You can change any field’s unit later.`; Foundation rule 12). 2 `Create your admin login`: `Name`, `Email`, `Password` (invite rules; the same three labels on web, iOS and Android; email placeholder `name@company.com`). 3 `Add your first site`: the site form fields (`Site name`, placeholder `For example, Dallas Plant 02`; `Short code`, placeholder `D02`, typed in `JetBrains Mono` like every site code, help `Shown on the site badge in the dock. 2 to 4 characters.`; `Time zone`, a searchable field that starts from the browser's zone; `Currency`, shown as `US dollar (USD)`: the CLDR name in sentence case + code). Below `480px` wide, `Short code` help moves under the field and `Time zone` / `Currency` stack; primary `Create organisation and site`, loading `Creating Northfield Foods…`. `Back` is a text button under the primary. Done lands on Assets for the new site (the #48 empty shell, no shift) with a toast `Northfield Foods and Dallas Plant 02 are set up.` + `Dismiss`. No connection: the neutral note `No connection` / `Setting up Hum needs a connection. Check Wi-Fi or the network, then try again.` Field messages: `Enter the organisation name.`, `Enter your name.`, `Enter your email.`, `Enter a password.`, `Enter the site name.`, `Enter a short code.`, `Choose a time zone from the list.`, `Choose a currency.`, `Choose US or metric.`, `Use 200 characters or fewer.`, `Enter a full email address, with an @.`, `Use at least 12 characters.`, `Use 1,000 characters or fewer.`, `Use 2–4 letters, numbers or hyphens.`, and the leaked-password line from Accept invite. The person who sets up is a company-level Admin.
- **First run (phones, Foundation rule 8):** the same three steps and copy as web, one native screen per step (stack push, `Back` text button under the primary). Step header `Step N of 3` + three bars (`3pt` iOS, `4dp` Android; done bars obsidian, dark `#F3F4F6`). iOS: inset groups (step 1 `49-41`: `Organisation name` stacked label/value row, then `Units` label + `44pt` native segmented control `US | Metric` defaulting to `US` with the same helper footer; step 2 `Name` (placeholder `Your full name`), `Email`, `Password` with `84pt` labels; step 3 `Site name`, `Short code` then a second group with `Time zone` and `Currency` as chevron rows). Android: outlined `56dp` fields (step 1 `49-44`: `Organisation name` outlined field, then `Units` label + `48dp` Material 3 pill segmented button `✓ US | Metric` defaulting to `US` with the same helper line; step 3 `Time zone` and `Currency` as exposed dropdown menus). Short code help on phones: `Shown on the site chip at the top of the app. 2 to 4 characters.` iOS inline rows use bare examples as placeholders (`Dallas Plant 02`, `D02`), because `For example, …` clips in an `84pt`-label row; stacked rows, Android and web keep `For example, …`. Time zone and currency start from the phone's settings with help `Filled in from this phone. Change them if the site is somewhere else.` Step 1 footer `Joining a company that already uses Hum? Ask your admin for an invite link.` Reached when a phone connects to a server that has no organisation yet (`This server is new.`). `Back` also shows on step 1, so a person who reached the wrong server can leave. Setting up fails: `Hum couldn’t set up this phone. Try again.` Done lands on the #48 empty phone shell for the new site with the same toast.
- **No site yet (web and phones):** a signed-in person who belongs to no site sees one sheet (web: the `400px` auth sheet, `32px` padding on every side) `You don’t belong to a site yet` / `Ask your admin to add you to a site, then sign in again.` with the one primary `Sign out`, and under the sheet `Signed in as <email>`.
- **Server errors (web):** `Hum’s server didn’t answer` / `Try again in a moment. If it keeps happening, tell your admin.` as the neutral note above the fields.
- **Phone text roles:** iOS fields that have no useful example use `Required` as the placeholder (the Settings pattern: `Password` on sign in and first run). `Back` and the footnote under the primary are `textMuted` (`#636A75`, dark `#9CA3AF`) at weight `400`; `Forgot password?`, `Change` and `Use Hum Cloud` are the cobalt links. Android titles are Material Headline (`28/36`, weight `400`); iOS large titles stay `700`. Redline and amber notes keep the web border: the signal colour at `24%` (`color-mix(… 24%, transparent)`), never the solid signal colour.
- **Long text & 200%:** names and emails wrap, never truncate, at 200%; on Android the first-run `Name` and `Email` fields also wrap at 100% (`49-45`), and `Return` still moves to the next field. Phone rows stack the label above the value at accessibility sizes; the `Units` segmented control grows vertically so both labels stay readable without truncation; the primary stays pinned in a hairline-topped bar while the form scrolls. The eye button keeps its `44pt`/`48dp` target and a `12pt`/`12dp` end inset inside the field outline at every text size.
- **Motion:** press `scale(0.97)` `100ms`; error text fades in `150ms` `--ease-out` (no shake); loading swaps the label without changing width; phones use the native stack push between sign in, choose a site and the app; web cross-fades sheets with `opacity` in `150ms`. Reduced motion: opacity only.

### People & Roles Components (#51)

The person page rail `Activity · N` uses the Audit Trail (#56) entry layout (Foundation rule 13: one Activity layout everywhere).

| Component | Default | Hover / pressed | Focus | Selected / special | Dark |
|---|---|---|---|---|---|
| **Role chip** (`28px` mobile / `24px` web, `6–8px` radius, `13px` medium) | `--bg-tray` fill + `1px rgba(17,19,23,0.12)` border, `--text-primary` | Web hover: border to `--border-strong` (only on editable chips) | `2px #1D4ED8` outline, `2px` offset | **Inherited company role:** transparent fill, `1px` **dashed** border, `--text-secondary`, label `<Role> · company`, not interactive | `#1C222D` fill + `rgba(255,255,255,0.12)` border |
| **Person row** (`72px` Android / `60px` iOS / `52px` web) | `40px` avatar (initials on `--bg-elevated`), name `16px`, roles meta `14px` `--text-secondary` | Row highlight `--bg-tray` (hover on fine pointer, press on touch); no scale on list rows | Row outline `2px #1D4ED8` inset | `Invited`: dashed avatar ring + neutral `Invited` badge · `Access ended`: `60%` avatar, name `--text-secondary`, `Access ended` in meta | Surfaces `#0B0D11` / `#151921`, avatar `#1C222D` |
| **Site role row** (person page) | Site code tile (mono, `#111317` for current site, outlined otherwise) + site name + wrapping chip row + chevron | Row highlight | Inset outline | Long names wrap chips to more lines; never truncate a role name | Same tokens as person row |
| **Role matrix cell** | Check icon `--signal-clear` (`#0F8A5F` / `#34D399`) for may, `1.8px` dash `--text-muted` for may not, `Own requests` text | — | Row focus outline when keyboard-scanning | Column header = role name; first column = action in plain words | Hairline rows `rgba(255,255,255,0.08)` |
| **Invite link field** | Mono `13px` on `--bg-tray`, `8px` radius, wraps anywhere | — | Selectable text | Paired with one primary `Copy invite link` (phones: opens the system Share sheet) | `#0B0D11` field on `#151921` card |
| **Sign-in locked card** (#191) | `--bg-tray` fill (`#F7F8FA`) + `1px` hairline, `12px` radius and `16px 20px` padding web / inset group iOS / outlined M3 card Android; `16px` lock icon `--text-secondary`; title `Sign-in locked until HH:MM` `--text-primary` `600`; body `--text-secondary` | `Unlock now` (secondary outline web, cobalt row iOS, M3 text button Android): standard button hover/press | `2px #1D4ED8` outline on `Unlock now` | No action for an Admin who may not act or offline; the body line says who can unlock | `#1C222D` fill + `rgba(255,255,255,0.08)` hairline, text `#F3F4F6` / `#9CA3AF` |
| **Locked badge** (person row, #191) | Trailing neutral badge: `12px` lock glyph + `Locked`, `--bg-tray` fill, `1px` hairline, `11–12px/500` `--text-secondary`, pill radius | Row highlight only | Part of the row's focus; accessible label `Sign-in locked until HH:MM` | Never in the meta line; disappears on unlock | `#1C222D` fill, `#9CA3AF` text |

Long names: names wrap to 2 lines on phones and ellipsize in web rows with the full name on hover/focus; roles at three or more sites wrap chips, never scroll sideways. At `200%` text size rows grow vertically and the avatar top-aligns.

### Equipment Flags (#97)

Foundation rule 9 (`specs/hum-v1.md`). A person who cannot add assets flags equipment that has no record; someone who may add assets adds it or dismisses it with a reason. **Equipment flag** is the only place the word "equipment" appears in the UI; everywhere else it is **asset**. Never "draft asset", "pending asset" or "asset request".

- **Who sees what (approved role table):** `Flag equipment that is not in Hum` = every role except Requester and Viewer. `Add an asset from a flag, or dismiss a flag` = Planner, Storekeeper, Supervisor, Manager, Admin. Omit what a role can't do, never disable it.
- **Where Technician and Team lead flag (they have no `+ New asset`, #52):**
  - Phones: on asset and location screens the FAB comes back as a **flag** (`56pt/dp`, obsidian, Lucide-style flag icon, `aria-label` / content description `Flag equipment`). iOS keeps the icon-only FAB beside the floating tab bar; Android uses the Material 3 **extended FAB** `Flag equipment` (it shrinks to icon-only on scroll). It opens the flag form with the current location filled in. It is their only create action there, so it is the screen's one primary.
  - **The flag owns the slot only while it is the person's main action.** Build the phone primary slot as a role-and-screen setting, never a hard-wired flag button. Once work orders exist, a Technician's or Team lead's main action on these screens becomes work (for example a new work order), the FAB becomes `+`, and `Flag equipment` moves to an item in the `+` menu (iOS context menu, Android bottom sheet), below the main item. The search no-results offer and the web row menu stay as they are.
  - Search with no results adds, under the #52 no-hits copy: `Can you see it, but it isn't in Hum? Flag it. Someone who adds assets will add it or dismiss it with a reason. You'll see which in Your flags.` + a tonal button `Flag "<query>"` (name filled from the query, location = the level being searched). Hum offers the flag only after a search finds nothing (rule 9, duplicates).
  - Web: header primary `Flag equipment` (obsidian, flag icon) next to secondary `Print QR labels`; a location row menu holds `Flag equipment here` above `Print QR labels`.
  - **Planner and above (roles that may add assets) flag only as a secondary action** (rule 9): no flag FAB or header button. Their FAB stays `+` (`New asset here`); search with no results offers an outlined secondary `Flag "<query>"` under `Can you see it, but you can't add it now? Flag it, and it waits in Flags to handle until you or someone else adds it.` On web the same outlined button sits in the no-hits state of the tray search, and `Flag equipment here` sits low in their location row menu, below the add items.
  - No "unknown QR" screen: equipment without a record has no label. `Scan a location label` inside the form fills the location (Foundation rule 3 location labels).
- **Flag form (phone first; iOS `formSheet` with `Cancel` / title `Flag equipment`; Android full-screen dialog with `×`):** intro `For equipment with no record in Hum. Someone who adds assets at <site> will add it or dismiss it with a reason. You'll see which in Your flags.` Fields: `Name` (required; helper `In your own words: what it is, or what's written on it.`), `Location` (required; row with name + path + mono code, chevron opens the native location picker `Where is it?` with `Use <location>` primary; plus `Scan a location label`), `Photo (optional)` (`Take a photo`; then thumbnail + `Retake` / `Remove`), `Note (optional)`; when flagged from an asset page, `Found on or near (optional)` sits after `Location`, filled with that asset (#53). Pinned primary `Flag equipment` + footnote `Works with no signal. It uploads when you're back online.` Missing name: redline field + `Write what it is, in your own words, so someone can find it.` under it.
- **Saving offline:** saving never waits for signal. The sheet closes; the header pill shows `Saved on device` and a toast `Flag saved on this phone` / `No signal. It uploads when you're back online.` + `View`. In lists an unsent flag carries the amber `Queued` pill and the header shows `Queued · N` with the neutral `No connection` note (#48). Only the five sync states, one per screen.
- **Flag statuses** (neutral pills, `24px`, tray fill + hairline, icon + word; colour stays reserved for sync): `Waiting` (clock), `Added` (check), `Dismissed` (slashed circle). Never coloured green/red.
- **Your flags (raiser):** from the Assets tab and the save toast. Opens on waiting flags: a `Waiting N` group first (unsent `Queued` flags included), then `Added and dismissed N`, newest first in each. Flags are kept for good and never leave the list. Rows: name (wraps, never truncates on phones), `<location> · <when>`, status pill. `Added` adds a cobalt link line `Added as AST-0471 Air Dryer AD-2`; `Dismissed` adds the reason in quotes. Detail: status pill, name as title, `You flagged this on <date>.`, `Why it was dismissed` card (reason + `<name> · <role> · <time>`), `What you sent` (location, photo, note), footnote `The flag stays in Hum with this reason. Nothing was deleted.`
- **Edit or withdraw (raiser, only while `Waiting`):** the waiting detail ends with an inset group `Edit flag` (pencil) and `Withdraw flag` (undo arrow), both cobalt, plus `You can change or withdraw it while it's waiting. A withdrawn flag stays in Hum as dismissed.` Edit reopens the flag form titled `Edit flag` with primary `Save changes` and intro `You can change your flag while it's waiting. Whoever handles it sees the latest version.`; it works offline like raising. Withdraw asks first (iOS alert, Android Material 3 dialog): `Withdraw this flag?` / `It shows as dismissed, withdrawn by you. Nothing is deleted, and nobody needs to handle it.` / `Cancel` + `Withdraw` (cobalt, not redline: nothing is destroyed). Result: status `Dismissed`, reason `Withdrawn by <name>` with the time; list rows read `Dismissed` + `Withdrawn by <name>`. Once a flag is added or dismissed, both actions are gone (omitted, not disabled).
- **Flags to handle (handlers):**
  - Web: a `Flags to handle` entry with a mono count sits in the Assets tray above the tree (selected = the #52 selected-row ring). The work sheet holds a dense table, `32px` rows, columns `Name, in their words flex | Location 200 | Flagged by 120 | Flagged 104 | Photo 44`, filter chips `Status: Waiting` and `Location: All`, `20+` rows at `1440×900`. The right rail shows the flag: photo, name, status, location, flagged by, when, note, then primary `Add asset from this flag`, secondary `Attach to an asset already added` and `Dismiss with a reason`.
  - Phones: the same list as a native screen `Flags to handle` (two-line rows `<location> · <who> · <when>`, newest first, count), and a detail with the same three actions pinned at the bottom (one filled primary, two text buttons); the tab bar hides on the detail.
- **Add asset from this flag (#53 owns the full asset form):** a minimal form (`560px` dialog web; full-screen on phones) filled from the flag: summary of the flag, `Name` (focused, starts as the flag's words for the handler to tidy), `Code` (next free, `Next free code.`), `Asset type`, `Asset state` (`In service`), `Location` (from the flag, `Change`, helper `Where <name> said it is.`), `Keep the flag's photo on the asset` (on), note `You can fill in the type's fields and score criticality on the asset page once it's added.` Footer `<name> will see the flag as added, with a link to this asset.` + `Cancel` + `Add asset`. The asset keeps a link to the flag.
- **Dismiss:** `480px` dialog web, Material 3 bottom sheet on Android, iOS sheet. `Dismiss this flag?` / `<name> sees your reason on the flag. The flag is kept with your reason; nothing is deleted.` Reason is required; empty on submit = redline + `Write a reason. <name> sees it on the flag.` Placeholder `For example: already in Hum as AST-0388, or not plant equipment.` Primary `Dismiss flag` is obsidian, not redline (nothing is destroyed).
- **Attach a second flag:** `520px` dialog (full-screen on phones). Search `Find any asset at <site> by name or code` covers the whole site. Results come in two groups: `In <location>, where <name> flagged it N` first, then `Elsewhere at <site> N` with each row's location path on the right. Before anything is typed the dialog lists only the assets in the flag's location, by code: never a "possible matches" list. Rows: radio, mono code, name, `<type> · Added <when> from <name>'s flag` or the path. Note `Nothing is merged by itself. Both flags stay on the asset's activity.`, primary `Attach to AST-0490`. Hum never suggests or matches flags on its own (rule 9, duplicates).
- **Two handlers act on one flag (rule 9, work order rule 21):** the first action to reach the server stands. The second handler's device shows the flag with the crimson `Needs review` sync pill (`1 needs review` in the header) and a card: `Your change to this flag wasn't applied` / `<name> dismissed it at 10:02, before your change reached Hum. The first action stands.` If their change created an asset, a tray-fill box says what they added (`AST-0492 CIP Booster Pump BP-2`) and `The asset stays in Hum. You can attach the flag to it, or leave the flag dismissed.` Pinned primary `Attach this flag to AST-0492`, text button `Leave it`. A refused dismiss has only `Leave it`. Both outcomes go in the audit trail; it also lists in the Conflict Inbox.
- **Who is told (rule 9):** nobody gets a message in the foundation. No push, email, Inbox item or badge for flags. Handlers see the waiting count on the `Flags to handle` entry and list header; the raiser sees the status in Your flags. Copy never says "we'll let you know".
- **Lists open on waiting flags:** handler lists open with `Status: Waiting` (web chip, phone list); `Show added and dismissed flags` or the chip shows the rest. Added, dismissed and withdrawn flags are kept as records and never removed.
- **States:** empty (`No flags waiting` / `When someone finds equipment with no record in Hum, their flag shows up here so you can add it as an asset or dismiss it.` + secondary `Show added and dismissed flags`); first load (geometry skeletons in the table and rail; the tray count is a skeleton); offline (Queued, above); validation (name, reason); long names wrap on phones, ellipsize in web rows with the full name in the rail; `200%` text: fields stack and grow, the nav bar stays native size, the pinned primary stays and its footnote moves into the scroll.
- **Motion:** sheets use the native presentation; the save toast enters with `opacity` + `translateY(8px)` in `150ms` `--ease-out` and leaves in `100ms`; success haptic on save (iOS `.success`, Android `CONFIRM`); press `scale(0.97)`. No motion on list filter changes. Reduced motion: opacity only.

### Asset Page & Asset Forms (#53)

Assets rules 1 to 5, Foundation rules 3 to 6 and 11, approved role table. Paper page `M1 · #53 Asset Page & Forms` (artboards `53-01` to `53-37`). Replaces the Flow 4 draft where they differ: no summed criticality (`18/20`), `Child assets` not "Sub-Assets", rail is `Details | Activity`.

- **Web page anatomy (`≥1280px`):** #52 shell (dock, tray tree with the asset selected, status bar). Sheet header: middle-truncated breadcrumb (`… › Packaging Hall › Line 3 › Main Conveyor C-3`), secondary `Print QR labels`, secondary `Edit`, `⋯` (`Move`, `Change state`, `Score criticality`, `Retire` for Manager/Admin), primary `+ Add child asset`. Body, top to bottom, divided by `1px` hairlines (no cards):
  1. **Nameplate (SIG-02):** `44px` CAD tile, name `20/600`, mono code · type · `N child assets`; then one chip row: asset state pill, `Condition` + pip/word, `Crit A` chip + `<Question> <answer> sets the level` (`12px` muted).
  2. **`<Type> fields`** (`From the <Type> asset type`): label `11/500` muted over value `13px`; numbers, serials and units in mono; 4 columns at 1440, 3 at compact, label/value rows on phones.
  3. **`Child assets N`:** the #52 contents table (`Code | Name | Type | State | Condition | Criticality`, `34px` rows). No second add link: the header primary is the one add action.
  4. **`Work, readings, parts and cost`:** six hairline rows (`Open work`, `Work history`, `Meters`, `Spare parts`, `Documents`, `Cost`), each icon + title + muted `Nothing yet`, then one note: `Work orders, PMs, meters, spare parts, documents and cost are added in a later version of Hum. They show here for <name> and its child assets.` No fake buttons, no milestone codes.
- **Right rail `Details`:** `Asset state` (+ `Change`), `Condition` (`—` + `Shown while the asset is in service` when not In service), `Criticality` (+ `Score`; sub-line says where the answers came from), `Asset type`, `Location` (+ `Move`; parent path under it), `Parent asset`, `Added from a flag` (link, when it was), `Added`, QR label card. Inline text actions show only for roles that may use them. `Activity · N` is the tab label only; its content is the audit trail ticket.
- **Asset state pill:** `22px` (web) / `26pt` (phones), `6px` radius, tray fill + hairline, `13px` icon + word: `In service` (power), `Out of service` (pause circle), `In storage` (box), `Retired` (archive). Always neutral: state is lifecycle, colour stays reserved for condition and sync. Never `On hold`.
- **Criticality chip:** `Crit A` mono `11/600` tray chip; unscored = amber `Not scored` chip. An unscored asset (no type with default answers, or added from a flag) gets an amber card on the page: `Criticality not scored` / `Nothing is blocked. Until someone answers the four questions, Hum treats <name> as C when it sets priority.` + `Score criticality`. It never blocks saving, moving or work.
- **Score criticality** (`560px` dialog web; iOS `formSheet` `Cancel · Criticality · Save`; Android full-screen dialog `× Score criticality Save`):
  - Level readout first: `44–48px` obsidian tile with the letter + `Criticality A` / `Set by the highest answer: Production 5. 5 is A, 4 is B, 3 is C, 1 or 2 is D.` It updates live. **Never a total, sum or average.**
  - Then where the answers came from (info line), then four questions in a fixed order: `Safety` (`If it fails, could someone get hurt?` 1 `No risk` … 5 `Serious injury possible`), `Production` (`If it stops, how much output is lost?` 1 `None` … 5 `The line or plant stops`), `Quality` (`If it runs badly, does product quality suffer?` 1 `No effect` … 5 `Product scrapped or recalled`), `Repair cost` (`How costly is a repair or replacement?` 1 `Minor` … 5 `Major expense`). Anchor wording is signed off by the product lead (2026-12-02).
  - Each question: 5 equal cells (`32px` web, `44pt` iOS in an inset group, `48dp` Material segmented button on Android with a check on the selected cell), selected = obsidian fill (dark: `#2563EB`). The answer that sets the level carries a neutral `Sets the level` tag; ties tag the first in order.
  - Per-answer source tag (muted `11–12px`): `<Type> default`, `From <parent name>`, `Changed by <name>`. Footer `Changes go in the audit trail.`
  - **Where the answers start (Foundation rule 4):** a child asset starts from its parent's answers, even when it has a type (info line `<name> is a child asset of <parent>, so its answers start from <parent>'s answers. Change any that differ.`, tags `From <parent>`; `53-16`). An asset with no parent asset starts from its type's defaults (`<name> has no parent asset, so its answers start from the <Type> type's defaults.`, tags `<Type> default`; `53-31`). No parent and no type = `Not scored`. Build the source as data, not copy.
- **Create and edit** (web: form replaces the sheet body, rail hidden on create, `max-width 720–760px`; iOS `formSheet`; Android full-screen dialog): `Basics` (`Name` required, `Code` next free with `Next free code. You can change it.`, `Asset type`, `Asset state` on create only, `Location`, `Parent asset (optional)`), then `<Type> fields` from the type (two columns web, one on phones), then on create a `Criticality` preview (`Crit C` + `Starts from the Pump type's default answers…`). Edit never changes state, criticality or location: location shows locked with `To change where it is, use Move. History moves with it.` Validation follows #97: errors under the field (`Give the asset a name so people can find it.`; `AST-0466 is already used by Vacuum Pump VP-3. Choose another code, or use the next free one, AST-0492.`), plus a linked error summary at the top of long web forms. Values stay as typed. Works offline (`Works with no signal. It uploads when you're back online.`).
- **Change state** (`520px` dialog web with radio cards; iOS sheet list with checkmark; Android bottom sheet): one line per state saying what it does (`Out of service`: `Broken down or taken out of use for now. Its PMs pause until it's back in service.`), `Now` on the current state, optional `Reason` (helper `For In service, Out of service and In storage. Retiring always asks for a reason.`). For Manager/Admin the last row is `Retire…`: a dashed card with a chevron, never a radio, sub-line `Left use for good. Opens the retire confirm: you give a reason and choose what happens to any child assets.` Choosing it closes this dialog and opens the retire confirm; the optional reason never applies to retiring (`53-05`). Others read `Only a Manager or Admin can retire an asset.` Sub-copy `Asset state is separate from condition. Condition comes from readings.`
- **Retire** (Manager/Admin; `520px` dialog web `53-12`, iOS `formSheet` `Cancel · Retire asset · Retire` `53-34`, Android full-screen dialog): `Retire <name>?` / `<name> leaves use for good. Its record becomes read-only and stays in Hum with its history and audit trail. Nothing is deleted.` If it has child assets (Foundation rule 11): `Its N child assets` listed (mono code + name, tray box web / inset group iOS), then a required choice, default first: `Move them up to <parent's place>` (`Default` tag; `They stay in use, directly in <place>. Each keeps its history.`) or `Retire these too` (`All N+1 become read-only, with the same reason.`). Then required `Reason`, then the muted rule 5 line `Readings or work saved offline that arrive after this go to the review queue, not onto the asset.` Buttons `Keep in use` + obsidian `Retire asset` (not redline: nothing is destroyed). No child assets = no choice block.
- **Retired asset page (read-only):** banner first (`lock`, `Retired on <date> by <name>, <role>` + reason + where its child assets went, e.g. `Its 2 child assets moved up to Line 3.`); muted name and CAD tile, `Retired` pill, condition `—`, muted `Crit` chip; no `Change`/`Score`/`Move`, no QR card, no FAB, no row chevrons. Read, never a locked form. The only action is **Restore**, for Manager/Admin only (web header secondary `Restore` with history icon; iOS cobalt inset row `Restore to In storage` under the banner, footer `You give a reason. It comes back In storage, and the restore shows in Activity.`; Android same row). Everyone else sees no action.
- **Restore** (Foundation rule 11; `480px` dialog web `53-35`, iOS sheet, Android full-screen dialog): `Restore <name>?` / `<name> comes back as In storage, so nothing restarts by itself. Its PMs stay paused until someone puts it in service.` Locked `Restore to: In storage` (`A restored asset always comes back In storage.`), required `Reason`, footer `Goes in Activity and the audit trail.`, buttons `Cancel` + obsidian `Restore asset`. Result (`53-36`): the page returns to normal with the `In storage` pill, toast `<name> restored to In storage.`, and an Activity entry on top: history icon, `Restored to In storage`, `<name>, <role> · <when>`, the reason in quotes; the earlier `Retired` entry stays below it with its reason and where the child assets went. Whether child assets retired with it come back too is open (product lead); until decided, Restore brings back only this asset.
- **Move** (`520px` dialog web; Android full-screen picker; iOS full-screen picker per #52): search `Find a location or asset`, a picker that lists locations and assets (an asset makes it a child asset), `Here now` on the current place, the asset itself and its children not offered. Preview `From … / To …` + `History stays with <name>. <Old> and <New> both show the move.` (+ `Its N child assets move with it.`). Primary `Move here`.
  - **Both places show the move (Assets rule 2):** old place: a `Moved out N` group under its contents for **7 days** (Foundation rule 11; row `AST-0304 Drive Motor M-304 → Line 4 · Today 10:42 · Dana Reyes · Shows until 9 Dec`, note `Moved-out assets show here for 7 days. Their history went with them…`) and a `Last move` rail row; new place: a tray-fill note on the asset page `Moved here from Line 3 today at 10:42 by Dana Reyes. Its history came with it.` + `See in Activity`, and the rail `Location` sub-line `Moved from Line 3 · Today 10:42`. Toast after moving: `<name> moved to <place>.` + `Open`.
- **Phones:** iOS large title (`30pt` bold), mono code · type, truncated path, then `Details | Activity · N` segmented control, then inset groups: state/condition/criticality (chevrons only where the role may act), `<Type> fields`, `Child assets N` (two-line rows), `Work, readings, parts and cost`. The nav bar holds back (parent name), sync pill and `⋯` (iOS context menu: `Edit asset`, `Change state`, `Move to another place`, `Score criticality`, `Print QR label`, then `Retire asset` for Manager/Admin). FAB `+` = `Add child asset`. Android: top app bar (back, sync pill, `⋮`), parent name eyebrow, `28sp` headline, Material primary tabs, `56dp` rows, single FAB.
  - **No value is legible under a FAB (Android, `53-27`, `53-30`, `53-37`):** scroll content ends with an `88dp` bottom inset (FAB `56` + `16` above + `16` below) above the navigation bar, so at the end of the scroll the last row clears the FAB. While scrolling, rows pass under a `96dp` fade to the page colour that starts at the nav bar top (`linear-gradient` from transparent to page colour at `55%`), the same treatment iOS already has under its floating tab bar. No trailing value is ever legible under the FAB. iOS needs no change: its FAB sits beside the tab bar inside the existing fade (`53-17`).
- **By role:** Planner, Storekeeper, Supervisor, Manager, Admin get edit, move, state and add-child. `Score` for Planner, Supervisor, Manager, Admin (not Storekeeper). `Retire` for Manager, Admin. Technician and Team lead get the same page with only `Print QR labels`; on phones the FAB is the #97 flag.
  - **The flag says what it flags (`53-24`, `53-33`):** on an asset page the flag FAB carries `aria-label` / accessibility label `Flag equipment that isn't in Hum`, and the first time a person sees it, an iOS TipKit popover tip (Android: Material 3 rich tooltip) anchored to it reads `Flag equipment that isn't in Hum` / `For example, a part of <asset> that isn't listed. The flag opens with <asset> and <location> filled in.` + close; it never shows again for that person. Flagging from an asset page opens the #97 flag form with `Location` = the asset's location and a new optional row **`Found on or near`** = this asset (CAD icon, name, mono code, clear `×`), footer `Filled in because you flagged from its page. Clear it if it isn't on or near <asset>.` When a handler adds an asset from that flag, `Parent asset` starts as this asset. Viewer and Requester get no print either. Omit, never disable.
- **States:** first load = geometry skeletons in sheet and rail (title shows if already on the device on phones); offline change = `Queued` tag beside the state pill, header `Queued · N`, neutral `No connection` note, toast `State saved on this phone`; upload failed (web) = amber inline banner naming the queued change + `Try again`; couldn't refresh (Android) = Snackbar `Couldn't refresh. Showing what this phone saved.` + `Try again`; long names wrap to 2 lines on web titles and phones and ellipsize in breadcrumbs and tables; long field values wrap; `200%` text: phone rows stack label over value, chips scale, the title wraps by word.
- **Motion:** dialogs and sheets use the shared entrances (`scale(0.95)` + opacity `150ms` web; native sheet on phones); score cells change instantly with `selectionAsync()` on phones; the level tile cross-fades its letter in `120ms`; no motion on the read-only page. Reduced motion: opacity only.

### Asset Types (#54)

Assets rules 4 and 5, Sites rule 10, Foundation rules 2, 4, 11 and 12, approved role table. Paper page `M1 · #54 Asset Types` (`https://app.paper.design/file/01M8VRSAAEZQM9P541T8T9117T/p-D-0`, artboards `54-01` to `54-35`). PNGs at 2x: `OpenBot/Shared/Product Ideas/hum-design/m1-foundation/issue-54-asset-types/` (rendered in headless Chrome from the identical artboard HTML and spot-checked 1:1 against live Paper screenshots). Starter field definitions and default criticality data for the 34 starter types live in `specs/starter-asset-types.md`; `DESIGN.md` specifies the drawings, layout, components and interactions. Out of scope in M1: a type's default PMs (milestone 3) and its spare parts list (milestone 4).

- **Who may create and change asset types (Foundation rule 12, approved role table):** Every asset type (starter or custom) is shared across the organisation. **Only a company-level `Manager` or `Admin`** creates or changes asset types and sees the `Manage › Asset types` edit path on web (dock gear) and in the phone Site & Account sheet (`54-19`). Everyone else—including site-level `Manager` (`54-31`), site-level `Admin`, `Planner` (`54-15`), and `Viewer`—reads types cleanly with `Read-only · Company-level Manager or Admin can edit` and all edit, add, rename, remove, archive and bring-back controls omitted (never disabled walls).
- **Standard fields vs type extra fields (Foundation rule 12):** Every asset carries ten standard fields (`Name`, `Code`, `Location`, `Parent asset`, `Asset state`, `Criticality`, `Make`, `Model`, `Serial number`, and `Installed` date); these are not type fields and cannot be removed. An asset type defines only its own **extra fields** on top (for example `Conveyor` carries 4 extra fields: `Belt width`, `Length`, `Belt speed`, `Drive power`). No starter field is required by default (a company-level Manager or Admin can mark any field required later), and starter field units follow the organisation's first-run `Units` choice (`US` default or `Metric`; `specs/starter-asset-types.md` lists unit pairs and starter `Choice` options; `54-01` to `54-35` illustrate metric values).
- **Web workbench (`≥1280px`, `54-01`, `54-04`, `54-12`):** `56px` Obsidian Dock (gear active) + `280px` Alabaster Tray (`Asset types N`, `All | Starter | Custom` segmented filter, search `Find an asset type` with `/` shortcut, A–Z rows of `24px` SIG-02 tile + name + optional `Custom` / `Archived` tag + mono asset count at current site) + Ceramic Work Sheet + `260px` Right Rail (`Details | Activity · N`) + `30px` Status Bar.
  - **Sheet header:** `Manage › Asset types › <Type>`, secondary `Archive` (custom types only; omitted on starter types), secondary `Edit type`, single filled primary `+ New asset type`. On an archived custom type (`54-33`), the header shows one primary **`Bring back`** (`history` icon) and omits edit actions.
  - **Type page body (divided by `1px` hairlines, no nested cards):**
    1. **Nameplate:** `48×48px` SIG-02 orthographic tile (dashed hairline when using fallback; muted when archived), type name `20/600`, sub-line `<Starter|Custom> type · Shared across <Org> · <N> assets at <Site>`, chips (`Starter/Custom type`, `Archived · Hidden from pickers` when archived, `<N> extra fields`, `Fallback drawing · No custom drawing` when unassigned, `Crit B` + `<Question> <n> sets the level` or amber `Not scored`).
    2. **`Extra fields N` (+ secondary `+ Add field`):** sub-line `Shown on every <Type> asset alongside the standard fields every asset has (Make, Model, Serial number, Installed).` Dense table (`30px` rows): `Field name (flex, min-width: 0) | Type (94px) | Unit (62px, mono) | Required (76px) | Used on (86px, mono right) | ⋯ (28px)`. Supported field types: `Text`, `Number` (optional unit), `Date`, `Choice` (comma/line options), `Yes / No`. Row menu (`⋯`) offers `Rename or edit`, `Move up` / `Move down` (single-pointer reorder alternative alongside drag per WCAG 2.2 SC 2.5.7), and `Remove field`.
    3. **`Default criticality answers` (+ secondary `Edit defaults`):** Foundation rule 4 note (`Used when a new <Type> has no parent asset. Child assets start from their parent's answers instead.`), live level banner (`Default Criticality B · Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.` — never a sum/total), and 4-column hairline readout of `Safety`, `Production`, `Quality`, `Repair cost` with `Sets the level` tag. Unscored types show the amber `No default criticality answers` note (`New <Type> assets with no parent asset start as Not scored and are treated as C for priority.`).
    4. **`Default PMs and spare parts list` (out-of-scope later-version placeholder):** two quiet hairline rows (`Default PMs · Nothing yet`, `Spare parts list · Nothing yet`) + one note `Default PMs and spare parts lists are added in a later version of Hum. They will apply to new <Type> assets.` Zero fake buttons, zero milestone codes.
  - **Right rail `Details`:** `Source` (`Built-in Hum library · Cannot be archived` on starter types), `Line drawing` (`36px` SIG-02 preview + `Change` / `Choose drawing`), `Scope` (`Shared across <Org>` · `Company-level Manager or Admin can edit`), `Assets using this type` (site count + org total + `View assets`), `Extra fields` (count + required count), `Default criticality` (`Crit` chip + `Edit`), `Last updated`. `Activity · N` lists schema and default changes (`who`, `when`, before/after, affected values kept).
- **Adding, renaming and removing an extra field — explicit impact on existing assets:**
  - **Add extra field (`54-05`, `54-27`; `520px` web dialog, iOS `formSheet`, Android full-screen dialog):** `Field name` (required, unique on this type), `Field type` (`Text`, `Number`, `Date`, `Choice`, `Yes / No`), conditional `Unit` or `Choices`, `Required on new assets` toggle, and a mandatory **Impact box** before saving: optional fields start blank on existing assets; required fields keep existing assets working with the field blank and prompt only on next edit or new asset creation. Validation errors (`54-11`) show a linked redline summary at top plus field-level messages (duplicate name, fewer than 2 choices).
  - **Rename or edit field (`54-06`; `520px` web dialog):** `Field name` editable (shows `Was "<old name>"`), `Unit` editable for `Number`, `Field type` **locked** once any asset holds a saved value (`Locked because 138 Conveyor assets already have saved values here`, Foundation rule 12). **Impact box:** `Renaming updates the label on all N <Type> assets right away. All M saved values stay intact — nothing is cleared. The previous name stays in the audit trail.`
  - **Remove extra field (`54-07`, `54-22`; `540px` web dialog, iOS `formSheet`, Android bottom sheet):** when existing assets have saved values, displays an amber impact card with exact count and sample assets (`118 of 142 Conveyor assets have a saved value for Belt speed`, listing `AST-0300 · 1.8 m/s`, `AST-0114 · 1.4 m/s`, etc.) and explicit non-destructive rules:
    1. Field stops showing on create/edit forms and on blank assets of that type.
    2. On assets with a saved value, the value stays **read-only** under a quiet hairline **`Removed fields`** sub-block on the asset page (`54-08`: `Belt speed · 1.8 m/s · Removed from Conveyor on 2 Dec 2026 by Priya Natarajan · Kept in exports and audit trail`)—never deleted.
    3. `Retired` assets stay untouched; re-adding a field with the same name later starts as a new field.
    Buttons: `Keep field` + **obsidian** `Remove field` (`--btn-primary-bg`, not red, because nothing is destroyed—matching `Dismiss flag` and `Retire asset`).
- **Archive & Bring back a custom asset type (Foundation rule 12):**
  - **Starter types** can never be archived or deleted (no `Archive` button; rail reads `Built-in Hum library · Cannot be archived`); their extra fields and default criticality answers can still be edited by a company-level Manager or Admin.
  - **Custom type with 0 assets (`54-32` confirm, `54-33` web archived, `54-35` iOS archived):** `Archive` opens a `500px` confirm dialog (`Archive "<Type>"?` / `<Type> has no assets across <Org>. Archiving hides <Type> from asset type lists and pickers. Its fields and audit trail stay in Hum, and a company-level Manager or Admin can bring it back any time. Nothing is deleted.` / `Keep active` + obsidian `Archive type`). While archived, the type leaves everyday lists and pickers, shows a neutral archived banner and muted nameplate, stays read-only, and offers a single obsidian **`Bring back`** primary button (`history` icon) that restores it to lists and pickers.
  - **Custom type with existing assets (`54-34` blocked state):** attempting to archive shows a `520px` dialog `Can't archive "<Type>"` with an amber count card (`16 assets at <Org> still use <Type> · Only a custom type with no assets can be archived`), plain guidance to change those assets to another type first, secondary `View 16 assets`, and primary `Close`.
- **Edit default criticality (`54-09`, `54-23`; `560px` web dialog, iOS `formSheet`, Android full-screen dialog):** identical 4-question 1–5 instrument from `#53` (signed-off anchor copy, live highest-answer readout, `Sets the level` tag) with info line `Default answers apply only to new <Type> assets that have no parent asset. Child assets start from their parent's answers. Existing N <Type> assets keep the answers they already have.`
- **New asset type & drawing picker (`54-10`; `580px` web dialog):** `Asset type name` (unique across org), `Extra fields` (`Start blank` or copy from an existing starter type), **SIG-02 Line drawing picker** offering `No drawing (uses fallback)` first alongside all 34 starter drawings, and default criticality note (`Not scored` until configured on the type page).
- **SIG-02 Orthographic Drawing Library (34 starter types + fallback, `54-02` light, `54-03` dark):**
  - **Drafting spec:** `24×24` viewBox, `2px` optical safe margin (`x/y ∈ [2, 22]`), `fill="none"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `stroke-width: 1.4px` at `36–48px` nameplate tiles and `1.55px` at `14–16px` list rows. Monochrome neutral ink (`#111317` light / `#F3F4F6` dark on `--bg-elevated` tile with `1px` `--border-hairline`). Covers all 34 Foundation rule 2 starter types (`Motor`, `Pump`, `Gearbox`, `Conveyor`, `Compressor`, `Fan or blower`, `Valve`, `Actuator`, `Heat exchanger`, `Boiler`, `Chiller`, `Cooling tower`, `Air handling unit`, `Tank or vessel`, `Piping section`, `Filter`, `Mixer or agitator`, `Electrical panel`, `Transformer`, `Variable speed drive`, `Generator`, `UPS or battery system`, `Sensor or instrument`, `Control system (PLC)`, `Robot`, `Machine tool`, `Press`, `Packaging machine`, `Crane or hoist`, `Forklift`, `Vehicle`, `Dock door or leveller`, `Fire protection system`, `Building or roof`).
  - **Fallback drawing (no drawing assigned, `54-04`, `54-28`):** chamfered corner registration brackets framing an orthographic isometric cube datum, rendered in `--text-muted` inside a `1px dashed --border-strong` tile so unassigned custom types read cleanly at `14px`–`48px` without looking broken.
- **Compact (`768–1279px`, `54-15` to `54-18`, `54-31`):** Tray collapses behind a `Types` button before the breadcrumb; right rail stacks below or opens via header menu.
- **Phones (`54-19` to `54-30`, `54-35`):** Pushed from `Manage › Asset types` for company-level Manager/Admin (no bottom tab bar). iOS uses Large Title, `All · 35 | Starter · 34 | Custom · 1` segmented switch, inset grouped rows with `36pt` SIG-02 tiles and chevrons, pinned `50pt` `+ New asset type` primary (or `Bring back` on archived custom types, `54-35`), and `formSheet` for field/criticality edits. Android uses Material 3 top app bar, segmented buttons, `66dp` hairline rows (no chevrons), `128dp` scroll fade + `88dp` bottom inset clearing the Extended FAB `+ New asset type` (`54-25`), Material primary tabs (`Details | Activity`), full-screen dialog for adding fields (`54-27`), and actionable Snackbar for refresh errors (`54-29`).
- **States:**
  - **Empty (`54-13`):** `Custom` filter with zero custom types shows dashed fallback tile + `No custom asset types yet` + `+ New asset type` / `Browse 34 starter types`; search with no hits shows `No asset types match "<query>"` + `Reset search` + `+ New type "<query>"`.
  - **Loading (`54-14`, `54-30`):** Geometry-matched skeletons in tray, nameplate, table, criticality block, and rail (`#E5E7EB` / `#1C222D`), zero blank spinners.
  - **Offline / No connection (`54-16`, Foundation rule 12):** Changing a type needs a connection. Offline shows saved types read-only with a neutral `No connection · Asset types are read-only` banner and omits create/edit/remove/archive actions.
  - **Error (`54-11`, `54-18`, `54-29`):** Validation errors inline under fields + linked top summary; save failure shows an inline redline banner with `Try again`; Android refresh failure preserves cached list + Snackbar `Couldn't refresh. Showing what this phone saved.` + `Try again` (canonical sync pill `Queued · N` or `Synced`).
  - **Long text & `200%` (`54-17`, `54-24`):** Long type names and field names wrap cleanly (`min-width: 0`, `overflow-wrap: anywhere`) without squeezing trailing `Type`, `Unit`, `Required`, 4-digit `Used on` counts (`1,248 / 1,248`), or `⋯` menus. At `200%` Dynamic Type, rows stack label over metadata and grow vertically while the nav bar stays native size.
- **Motion:** Filter segment switches and field type chips update at `0ms`; dialogs/sheets use standard `150ms` `--ease-out` entrances (`scale(0.95) + opacity: 0` web; native sheet phones); press `scale(0.97)` `100ms`; reduced motion drops transforms to opacity only.

### QR Labels & Scanning (#55)

Every asset and every location gets an assigned, editable short code unique within the site (`AST-0304`, `LOC-0213`) and a pure black-and-white printed QR label carrying a **permanent link** (never the editable code, so renaming a code or name never breaks printed stickers; Foundation rule 3). Paper: `M1 · #55 QR Labels & Scanning` (`p-E-0`), artboards `55-01` to `55-44`.

- **Printed QR label specimen (pure 1-bit B&W, zero gray halftones; `55-01`):**
  - **Ink & print contrast:** Pure `#000000` on `#FFFFFF` only (203/300 dpi thermal-printer and monochrome office laser safe). QR matrix uses ECC Level M (minimum) with a `≥2 mm` (`≥4`-module) pure white quiet zone; payload is an opaque permanent URL (`https://<host>/q/<permanent_id>`).
  - **Contents (exact 3 items):** QR code, mono code (`JetBrains Mono` Bold, `tabular-nums`, never shrinks), and asset/location name (`Geist` / print sans SemiBold). Locations carry a crisp `1.5px` monochrome pin mark beside the code; assets omit it so machine tags stay minimal.
  - **Printed before upload (phones only; Foundation rules 3 and 6, #68; `55-43`, `55-44`):** only the server gives codes, and only a phone can hold a record that hasn't uploaded (the web keeps no unsent changes), so this label is always printed from the phone that made the record. It has **two items: QR code and name, no code**. The name moves into the code slot, set in print sans **Bold** at the code's size (small sticker `9pt`, standard `13pt`; Paper `15px/18px` and `13px/16px`), and clamps to 3 lines with `…`. A location's pin mark moves beside the name, top-aligned to its first line. Nothing stands in for the code on paper (no `No code yet`, no dash, no blank box): it would be wrong the moment the code arrives. The QR already holds the permanent link made on the device, so the label works as soon as the record reaches Hum; reprinting is optional, only to add the code. Coded and code-less labels share a sheet in a mixed batch. On the phone print screen (`55-44`, the `55-25` pattern) the queued record gets an amber `Queued` chip and outline in the preview only (never printed), lists first with `No code yet` + `Queued`, and a note under the preview reads `<Name> hasn't uploaded yet, so its label prints with the QR code and name, no code. It opens the record once it reaches Hum; no need to reprint.` The sync pill reads `Queued · N`; the primary stays `Print N labels`.
  - **Wrapping (all three sizes):** Names wrap only at spaces, never inside a word or a code. Hyphens inside names become non-breaking (`U+2011`, so `C‑3`, `M‑304` stay whole) and codes are `white-space: nowrap`. A name longer than its line clamp ends in `…`; the code and QR never shrink.
  - **Three physical sizes:**
    1. **Small sticker (`25 × 50 mm` / `1" × 2"` landscape thermal roll):** `20 × 20 mm` QR left; mono code (`9pt` Bold) over 2-line clamped name (`7.5pt` SemiBold) right.
    2. **Standard label (`50 × 75 mm` / `2" × 3"` default industrial tag):** `40 × 40 mm` arm's-length QR top; `1pt` solid `#000000` divider rule; mono code (`13pt` Bold) + 2-line clamped name (`10pt` SemiBold) bottom.
    3. **Office printer sheet (`2 × 5 = 10 labels/sheet`, laser printer), two named stocks checked against Avery's own Word templates:**
       - **Avery 5163 on US Letter (8.5 × 11 in):** labels `4 × 2 in`; top margin `0.5 in`; left edge `0.16 in`; column gap `0.1875 in`; no row gap.
       - **Avery L7173 on A4 (210 × 297 mm):** labels `99.1 × 57 mm`; top margin `6 mm`; left edge `4.8 mm`; column gap `2.54 mm`; no row gap.
       - **Paper follows the organisation's units:** US units default to `5163 · Letter`, metric to `L7173 · A4`; the segmented control (`5163 · Letter | L7173 · A4`) overrides per print. A note under it says why the default was picked.
       - Preview draws the sheet at true proportions (Paper: Letter at `472 × 611px`, labels `222 × 111px`, `28px` top, `9px` sides, `10px` column gap). The light-grey die-cut outline (`#D5D8DD`, `4px` radius) is preview chrome only and never prints. Stock and page count sit in a mono caption above the sheet, not on the paper.
       - `Print cut guides (plain paper)` is **off by default** (die-cut stock needs none); when on, it prints `0.5pt` dashed `#000000` guides. Names wrap to 3 lines per label, then `…`.
- **Asset & Location page QR card + Pause code placeholder (`55-02`, `55-03`, `55-12`, `55-14`, `55-18`, `55-26`):**
  - Web right rail (`Details` tab) carries a `QR label` card (`--bg-elevated`, `10px` radius): pure `#FFFFFF`/`#000000` mini label preview, permanent link note (`Permanent link. Editing the code or name never breaks printed labels.`), and `Print QR label` button (also in header actions).
  - **Pause code placeholder (Admin only; Roles rule 7, built with requests):** Quiet hairline sub-row at the bottom of the `QR label` card reading `Pause code` + `Coming later` and `Pausing a code for public requests is added in a later version.` Zero interactive controls, zero milestone codes. Non-admin roles omit this row.
  - **Role permissions (Roles table):** `Technician`, `Team lead`, `Planner`, `Storekeeper`, `Supervisor`, `Manager`, and `Admin` can print QR labels (single & batch). `Viewer` (`55-14`) and `Requester` cannot print — `Print QR label` / `Print QR labels`, batch checkboxes, and print menu items are omitted (never disabled), while browsing and scanning stay available to `Viewer`.
- **Single-item & Batch Print flow (`55-04` to `55-11`, `55-13`, `55-15` to `55-17`, `55-25`, `55-31` to `55-33`, `55-44`):**
  - **Multi-select entry (`55-04`):** Checkboxes on the `#52` tree/contents table (both locations and assets) reveal a floating Obsidian action bar (`#111317`, `12px` radius, centered `24px` above status bar) with exact count (`6 selected · 2 locations, 4 assets`), primary `Print QR labels`, and `×` clear.
  - **Thermal printing:** Hum makes a PDF at the exact label size (`25 × 50 mm` or `50 × 75 mm`, one label per page) and hands it to the system print dialog or `Download PDF`. No direct printer integration. Size cards say `Thermal: PDF at exact label size`.
  - **Single-item modal (`55-08`, `576px` web dialog):** Live pure B&W label preview left; 3-size selector, copies stepper (`− 2 +`), permanent-link note, `Open batch print →` link, secondary `Download PDF`, and primary `Print N labels`.
  - **Batch Print studio (`55-05` to `55-07`, `55-11` dark):** 3-column workbench — left `320px` Alabaster picker (`All | Assets | Locations`, search `Find location, asset or code`, `Include child assets & locations` switch, per-row copies stepper `− 1× +`), center live pure B&W print bed (`#E5E7EB` light / `#0B0D11` dark surround holding true `#FFFFFF`/`#000000` paper preview + page/label pager), right `276px` settings rail (3 size cards, `5163 · Letter | L7173 · A4` + `Print cut guides (plain paper)` for Office sheet, batch total, primary `Print N labels`, secondary `Download PDF`).
  - **Compact (`768–1279px`, `55-15` to `55-17`):** Left picker collapses into a slide-over drawer behind `Choose labels · N` in the sheet header so the live B&W preview and settings rail stay unobstructed.
  - **Phones (`55-25` iOS, `55-31` Android; printing before upload `55-44`):** Pushed screen with 3-size chip bar (`Small`, `Standard`, `Office sheet`), live B&W mini preview strip, selected assets & locations list with per-row copies pills and `+ Add more`. iOS pins `Share PDF` + `50pt` `Print N labels` primary bar; Android uses `128dp` scroll fade + `88dp` bottom inset clearing the Material 3 Extended FAB `Print N labels`.
- **Phone QR Scanning (iOS & Android, `55-19` to `55-24`, `55-27` to `55-30`, `55-34` to `55-42`):**
  - **Live viewfinder (`55-19` iOS, `55-27` Android):** Full-bleed dark camera canvas (`#0B0D11`), top bar (`×` close `40–44px`, `Scan QR label` + current site name, canonical sync pill), `236×236px` corner-bracket reticle (`#FFFFFF` idle, `#34D399` lock, `#FBBF24` other-site/offline, `#F87171` unknown) with single-line caption `Point at a Hum QR label`, and two bottom `56×56` thumb buttons: **`Type code`** (left — damaged/oil-stained sticker fallback, `55-34`, works offline against saved site records) and **`Torch`** (right — inverted `#FFFFFF` fill when active).
  - **Opening an Asset (`55-20`, `55-28`) or Location (`55-21`):** Fast lock haptic (`impactAsync(Light)`) opens the `#53` Asset page or `#52` Location page directly with a dismissible top strip (`Opened from QR scan · AST-0304` + `Scan next`). `Documents & manuals` sits one tap below the state/criticality group (Documents rule 3), alongside `QR label`.
  - **Unknown code (`55-22`):** Non-blocking bottom sheet over paused viewfinder (`192×192` reticle shifted cleanly above sheet): crimson alert icon, `Code not recognised`, truncated mono raw payload (plain text only, never executable/clickable), `Scan again` primary + `Type code instead` secondary.
  - **Code from another site (`55-23` member, `55-29` no access):**
    - If the person belongs to that site (`55-23`): amber sheet `Asset is at <Other Site>` with SIG-02 preview card, reassurance that queued work at the current site stays saved on the phone, primary **`Switch to <Other Site> & open`**, secondary `Scan again`.
    - If the person does **not** belong to that site (`55-29`, Foundation rule 7): privacy-safe refusal `You don't have access to this site` — **never reveals the other site's name or asset/location name** — with `Scan again` and `Close scanner`.
  - **Scanning with no signal (offline, `55-24`, `55-27`, `55-28`):**
    - **Cached record (`55-28`):** Opens immediately with zero delay, showing canonical `Saved on device` sync pill and neutral `No connection · Opened from saved record` banner + offline-saved documents count.
    - **Uncached code (`55-24`):** Amber sheet `Can't look up this code offline` explaining the phone has no connection and no saved record for the scanned permanent link yet, offering `Search saved records` primary and `Scan again` secondary.
  - **A label whose record hasn't uploaded (Foundation rule 3, `55-35` to `55-42`; Android Light `55-37`/`55-38`, iOS OLED Dark `55-39`/`55-40`, Android OLED Dark `55-41`/`55-42`):** The QR holds only the permanent link, so a phone that doesn't have the record can't know its code, name, or why it's missing. Three cases:
    1. **On the device that made the record:** scanning opens the record as normal, from the device (`55-28` pattern), with its `Queued` sync pill.
    2. **On any other device (`55-35`):** one neutral sheet, the same for "not uploaded yet" and "refused", with **no code, name or link**. White idle reticle, grey clock tile (`#F3F4F6`, icon `#4B5563`), title `Hum doesn't know this label yet`, body `If it was printed recently on a device with no signal, it opens once that device syncs.`, `Scan again` primary + `Close` secondary. A non-Hum payload still shows `55-22` (`Code not recognised`).
    3. **Record refused (`55-36`, `55-38`, `55-40`, `55-42`), only on the device that made it:** a `Not applied` item in the Conflict Inbox (#57), the same pattern as `57-17`. Nav `‹ Needs review` (iOS) / top app bar `Not applied` (Android). Card: crimson `Needs review` pill + mono `Synced 10:14`, `This asset wasn't added`, the record tile (name, mono code, location), Hum's reason in one plain sentence (`Your roles at Dallas Plant 02 changed before your phone synced. They no longer let you add assets, so Hum didn't add it.`), and the amber note `A QR label may have been printed for it. That label opens nothing. Take it off the machine.` Pinned: one helper line, primary `Flag it instead`, secondary `Discard` (replaces the old `OK`; WO rule 21 never lets a refused change be waved away without a choice). `Flag it instead` opens `57-18`. Other devices keep showing `55-35` for that label.
  - **Camera permission denied (`55-30`):** Clean system surface with camera-off icon, `Camera access is turned off`, `Open Settings` primary, and `Type code instead` secondary.
  - **Out of scope kept out:** Unauthenticated requester scan flow (built with requests in a later version).
- **States:**
  - **Empty (`55-09`):** `0 selected` shows dashed preview card `No labels selected` + one-click `Select <current location> (N)`; search no hits shows `No results for "<query>"` + scope hint + `Reset search`.
  - **Loading (`55-13`, `55-32`):** Geometry-matched picker, preview sheet, and list skeletons (`#E5E7EB` / `#1C222D`), one state per screen.
  - **Error (`55-10`, `55-33`):** Web inline redline banner `Couldn't prepare the print sheet` + `Try again`; Android actionable Snackbar `Couldn't prepare PDF for print.` + `Try again` over the preserved selection list.
  - **Printing with no connection:**
    - **Phones (`55-44`):** every selected label prints at once, including records still `Queued` on this phone: the phone gives a record its permanent ID when it is created with no signal (Foundation rule 3), so the label never waits for sync. Queued records follow **Printed before upload**. On this phone the label opens the record. Elsewhere, a scan shows the neutral `55-35`; if Hum refuses the record, this phone gets the `55-36` `Needs review` item.
    - **Web (`55-16`, Foundation rule 6):** the web holds no unsent records, so every label it prints has its code. With no connection the selection stays chosen, `Print N labels` and `Download PDF` stay in place at `45%` (the #184 form rule), and a neutral banner reads `No connection. Making the print PDF needs a connection. Your 10 labels stay chosen here. Check Wi‑Fi or the network, then try again.` Batch total `10 · 1 page`; status bar `No connection` (grey dot), never `Queued`. Both buttons turn back on when the connection returns.
  - **Long text & `200%` (`55-01`, `55-17`, `55-26`):** `1,248 labels · 125 pages` tabular counts never clip or wrap buttons; long asset/location names wrap at spaces only and clamp to 3 lines with `…` inside 5163 labels while keeping QR size and mono code fixed; iOS `200%` Dynamic Type (`55-26`) stacks title, mono code, full QR, permanent-link note, pause placeholder, and full-width `Print QR label` cleanly without overlap.
- **Motion:** Size toggles and `Type code` filter update at `0ms`; floating batch bar enters in `150ms` `--ease-out` (`translateY(8px) + opacity: 0`); scanner bottom sheets use native interruptible sheet physics (`duration: 300, dampingRatio: 0.8`); reticle lock flashes opacity/color in `120ms` with `impactAsync(Light)` (no scale bounce under Reduce Motion).

### Audit Trail (#56)

Every change to a work order, asset, part, PM, role or setting records who, when, and the value before and after (Roles rule 9). It is visible on the record, can be exported, and nobody can edit or delete it, Admin included. Product rules: **Foundation rule 13** in `specs/hum-v1.md` (#130), including **Built for volume**, **Source filter** and **Busy records** (#132). Paper: `M1 · #56 Audit Trail` (`p-F-0`), artboards `56-01` to `56-21`, plus reference boards `56-22` (web light: search, Source filter, grouped runs, Agent entry, Run panel), `56-23` (web OLED dark: background export states) and `56-24` (phones: iOS light Activity kind chips + empty kind; Android OLED dark trail with search, Source chip, runs, loading more).

- **Two surfaces, one entry anatomy:**
  - **Record Activity:** the `Activity · N` tab on every record (right rail on web, segmented tab on iOS, tab row on Android). It is a newest-first timeline of that record's entries (`56-04`, `56-10`, `56-18`). It reuses the #53/#54 Activity entry: a 24px tray circle icon (28px on phones), title at 13/600 (15–16/600 on phones), and the meta line `<Name>, <Role> · <time>`. A reason shows in quotes underneath.
  - **Site audit trail:** `Manage › Audit trail` (`56-01`). It lists every change at the site, can be filtered, and holds `Export CSV`. Manager and Admin only, following the Manage group table.
  - **One Activity layout everywhere (Foundation rule 13):** every record's `Activity · N` tab uses this entry layout, including the person page rail (#51), the asset page (#53) and the asset type page (#54). Sentence-style Activity rows are replaced; no redraw is needed for those boards.
- **Marks (new):** two neutral chips, never signal colours. `Made offline` (with a 10px phone glyph) and `Company-wide`. Each is 18px tall with a 4px radius, tray fill, an inset 1px strong border and 11/500 `#4B5563`; dark uses `#1C222D`, `rgba(255,255,255,0.16)` and `#D1D5DB`. They sit after the change name in a row and under the title in the entry detail (`56-01`).
  - **Made offline:** the entry shows and sorts by the time it was made on the device. The entry detail and the export add `Received by Hum <time>`. If the device time is later than the received time, Hum uses the received time and the detail says `Device clock was ahead; showing when Hum received it.`
  - **Company-wide:** asset types and organisation settings show in every site's trail with this mark. The person's role reads `Manager (company)` (or `Admin (company)`) when it was a company-level role.
- **Was/Now block (new component):** two rows, each with a muted label column (`Was` / `Now`, 11/500 `#636A75`, fixed `32px` wide, `36px` at 200%) beside the value.
  - `Was` uses `#4B5563` regular. `Now` uses `#111317` at weight 600.
  - Dark mode: `Was` `#9CA3AF`, `Now` `#F3F4F6` at 600.
  - Codes, serials, units and counts are `JetBrains Mono` tabular (`SG-BX4-1187`, `1,240`).
  - An empty old value reads `Empty` in italic `#636A75`, never a blank.
  - An edit to several fields lists each field under an 11/600 `#4B5563` field label (`Serial number`, `Strap width`).
  - Before and after are **never** red and green. The Functional Signal Rule holds: the colour of a change says nothing about whether it was good.
  - In a table row the block collapses to one line: `old → new`, with the old value muted and the new value at 600.
  - At 200% text, `Was` and `Now` stack as a label above each value (`56-14`, `56-20`).
- **Ledger table (web 1440, `56-01`):**
  - Columns: `When` 56 (mono `HH:MM`, the time made) | `Who` 176 (name, then role muted, `(company)` for a company-level role; an automatic source shows its source label instead, see **Sources**) | `Record` 224 (14px kind icon, mono code, name) | `Change` flex (change name + any mark) | `Before → After` 250.
  - Rows are 34px with hairline `rgba(17,19,23,0.08)` dividers, under day group headers at 11/600 (`Today · Wed 2 Dec`).
  - The selected row uses the standard selection: tray fill with an inset 1px cobalt ring at 6px radius.
  - The kind icon starts every Record cell so the lanes line up: cube for an asset, person, pin for a location, table for an asset type, building for a site, flag for a flag.
  - Header: title `Audit trail` + mono count (`1,284 entries`). Subtitle `Every change at <Site>: who, when, and the value before and after. Entries are kept for good and can't be edited.`
  - Filter row, left to right: the search field (see **Search by code or name**), then the chips `Date`, `Person`, `Record`, `Change`, `Source`. The `Change` kinds in the foundation are Assets, Locations, Asset types, Sites, People and roles, Flags, Conflicts and review, Settings (Foundation rule 13); Work orders, PMs, Parts, Documents and Imports join in their milestones. An active chip uses the selection ring plus `×`, with a mono match count on the right (`38 matches`, `56-06`).
  - Footer: `Showing 50 of 12,480 · newest first` + `Load older entries`. Pages come from the server, 50 at a time; see **Paged loading**. No infinite scroll on web.
- **Entry rail (web, 260px, replaces Details while an entry is selected):**
  - `Entry` header with `×`; 15/600 title (`Conflict settled on Serial number`); record link (mono code + name).
  - `Who`: name, avatar, and the role held **when the change was made** (`Planner at Dallas Plant 02 when this happened`, or `Manager (company)`). The email shows to an Admin only; a Manager sees names. `When`: date, time made and site time zone; a `Made offline` entry adds `Received by Hum <time>` under it.
  - An entry from an automatic source shows `Source` in place of `Who`: the source tile, the source label and its name (`Sensor feed` / `Line 3 PLC`), then `Part of a run: 42 readings · 08:00–08:05`, which opens the run (see **Run groups**).
  - Below that, the Was/Now block and the reason.
  - Conflict entries add `Two values clashed`: one card per side (`From Dana's phone · 11:40`, `Already in Hum · Lena Okafor · 11:31`). The kept side gets an obsidian `Kept` chip; the dropped value is struck through. The outcome sentence follows (`Settled with "Keep device": the value from Dana's phone stands.`).
  - Footer: secondary `Open <record>` + lock icon + `Entries can't be edited or deleted. Every entry is in the export.` There is no edit, delete or undo control anywhere.
  - At 1024 the entry opens as a 340px overlay panel from the right, with a shadow and no scrim; the table drops `Before → After` (`56-08`). On phones it is a pushed `Entry` screen (`56-11`, `56-17`).
- **Export CSV dialog (`56-05`), 480px:**
  - Title `Export audit trail`. Body `A CSV file with every entry that matches your filters. Entries stay in Hum after you export.`
  - Tray summary: Site, Filters, Entries (mono).
  - `Each row has` list: When made (site time and UTC), Received by Hum, Made offline, Company-wide, Source, Run (file or feed name and start time; empty for a person), Who and their role at the time, Email (Admin exports only), Record code and name, Change, Field, Was, Now, Reason. CSV only; PDF comes with reports in milestone 5. The CSV is never grouped: a run of 1,248 changes is 1,248 rows.
  - Time zone note. Buttons: `Cancel` and primary `Export 1,284 entries` (the count is always on the button).
  - iOS/Android: `Export` sits in the top app bar.
  - At or under the background-export threshold this dialog is unchanged and the file downloads at once. Over it, see **Background export**.
- **Sources (Foundation rule 13, `56-22`, `56-24`):** every entry records one source: `Person`, `Import`, `Sensor feed` or `Agent`. In the foundation only people make changes, so every entry is `Person`; the field, the filter and the labels below are built now so later sources land without a redraw.
  - **Person:** unchanged. `<Name> · <Role>` in the `Who` cell, avatar and role in the entry panel.
  - **Automatic sources are never shown as people.** No avatar circle, no initials, no person silhouette, no made-up name. They use a line glyph drawn to the SIG-02 drafting spec (`24×24` viewBox, `2px` safe margin, round caps and joins, `1.55px` stroke at `14–16px`, `1.4px` at `20px` and up, monochrome ink):
    - `Import`: a tray with a down arrow.
    - `Sensor feed`: a dot with two pairs of arcs.
    - `Agent`: a chamfered square with two linked nodes. Never sparkles.
  - **Table `Who` cell (web):** 14px glyph in `#4B5563` (`#D1D5DB` dark) + label at 13/400 `#111317` + ` · <name>` muted `#636A75` (`Import · assets-dallas-02.csv`, `Sensor feed · Line 3 PLC`). With no name, the label stands alone. An agent uses the existing `Agent` audit badge (AI rule 7) + the agent's name, with no glyph: the badge is its mark.
  - **Source tile (entry panel, Run panel, phone rows):** a square, never a circle. `28px`, `6px` radius on web; `36px`, `8px` radius on phones. Tray fill `#F2F3F6` with an inset 1px hairline `rgba(17,19,23,0.08)` and the glyph in `#111317`; dark `#1C222D`, `rgba(255,255,255,0.08)`, `#F3F4F6`.
  - **Record Activity meta line:** `Sensor feed · Line 3 PLC · 08:05` in place of `<Name>, <Role> · <time>`, with the 12px glyph before it.
  - **`Started by`:** an import's panel adds `Started by <Name>, <Role>` under the source when the run recorded who started it (settled, Foundation rule 13). The entry stays an `Import` entry; the person is not its author.
- **Source filter (`56-22`, `56-24`):**
  - A `Source: All` chip right after `Change`, same chip as the others.
  - Web menu: 248px popover, 6px padding, 8px radius, inset 1px strong border + `--shadow-float` (popovers). Rows are 32px: checkbox, 14px glyph, label, and a mono count on the right that respects the other filters. `All sources` sits on top, then a hairline, then `Person`, `Import`, `Sensor feed`, `Agent`.
  - Several sources can be picked. The chip reads `Source: Import`, `Source: Import, Sensor feed`, or `Source: 3 sources`. An active chip uses the selection ring + `×`, like the others.
  - All four options are always listed, including those with a `0` count. Picking an empty one shows the filtered empty state with a source sentence, for example `No sensor feed has sent readings to Dallas Plant 02 in the last 30 days.`
  - Phones: the `Source` chip opens the platform bottom sheet with the same rows (44pt/48dp tall). An active Source chip moves to the front of the chip row and shows its glyph, label and `×` (`56-24`).
- **Run groups (Foundation rule 13, `56-22`, `56-24`):** entries that one automatic source made in one run are grouped into one line. A run of one entry is shown as a normal entry. Runs never mix sources. People's entries are never grouped.
  - **Collapsed row (web):**
    - `When`: the run's start time.
    - `Who`: the source label and name.
    - `Record`: the record when the run touched only one; otherwise counts by kind (`1,240 assets · 8 locations`; after two kinds, `+N kinds`).
    - `Change`: a 14px chevron + `<N> <things> from <the source>` at 13/500, with the count in mono 600: `1,248 changes from an import`, `42 readings from the sensor feed`, `12 changes from Parts helper`.
    - `Before → After`: the run's span in mono (`09:14–09:16`).
  - **Expand and collapse (web):**
    - The chevron, `→` and `←` expand and collapse the run in place. Clicking elsewhere on the row selects it and opens the Run panel.
    - Expanded, the run shows its 3 newest entries, then `Show <N> more from this run` (13/500 cobalt link), which adds 50 at a time. Once all are shown, the link reads `Collapse run`.
    - Child rows are 30px and keep every column lane. `When` is indented 14px, `Who` is blank (the run says it), the record code is muted, and there is no row hairline. A 2px `rgba(17,19,23,0.16)` rule (`rgba(255,255,255,0.16)` dark) runs down the left of the children.
  - **Run panel (web rail / 1024 overlay; pushed `Run` screen on phones):** header `Run` + `×`, then:
    - the source tile, the title (`1,248 changes from an import`, 15/600) and the name in mono;
    - `Source` (label, `Started by` when known);
    - `When`: date, span and site time zone;
    - `In this run`: counts by change (`Added 1,180`, `Edited 68`), a hairline, then counts by record kind;
    - the footer: secondary `Show each change` (expands the run in the table and scrolls to it; on phones it lists the entries, paged like the trail) and the lock note `Entries can't be edited or deleted. Every entry in this run is in the export.`
  - **Phones (`56-24`):** a run is a 72dp/pt row: source tile, the title line at 16/500 with a mono count, the second line `<name> · <span>` at 14/400 (truncates with `…`), and a chevron. Tapping it pushes the `Run` screen. Runs do not expand inline on phones.
  - **With filters or search:** a run counts only its matching entries (`38 of 1,248 changes from an import`) and expands to show just those. `Source: Person` hides every run.
  - A run that spans midnight sits under the day it started.
- **Search by code or name (Foundation rule 13, `56-22`, `56-24`):**
  - Web: a 248×30px field first in the filter row, 8px radius, 14px search icon, placeholder `Find by code or name`, and a `/` key hint. `/` focuses it unless the person is typing in a field.
  - It matches a record's code or name, without caring about case (`AST-03`, `motor`). It searches the server, 250ms after typing stops, from 2 characters.
  - While it is in use, the count on the right reads `38 matches`. The match in the `Record` cell is set at 600 weight, with no colour highlight. `Esc` or `×` clears it.
  - No hits: `No entries for "<query>"` + `Search looks at record codes and names. To find a person, use the Person filter.` + `Clear search`.
  - iOS: the native search field under the large title. Android: the M3 search bar under the top app bar (48dp, 24dp radius). Same placeholder on both.
  - Record Activity has no search; it has the kind filter.
- **Paged loading (Foundation rule 13):** the trail never loads all at once. Every page is 50 entries from the server, newest first; a run counts as one row.
  - **Web:** the footer has `Load older entries`. While it loads, the button reads `Loading…` and 3 skeleton rows sit below the last row, keeping the column lanes. The new rows come in under the old ones, and the scroll position does not move. Keyboard focus goes to the first new row.
  - **Web, loading older failed:** the footer says `Couldn't load older entries.` + `Try again`. Loaded rows stay.
  - **Phones (`56-24`):** the next page loads by itself when the person is 5 rows from the end. 3 skeleton rows (`72dp/pt`, tile + two bars) show meanwhile. If it fails, a row says `Couldn't load older entries.` + `Try again`.
  - **End of list:** the footer reads `That's all 12,480 entries for these filters.` When the `Date` filter is not `Any time`, it adds a `Look further back` link that sets `Date` to `Any time`. Phones show the same sentence centred under the last row.
  - The first load keeps the existing skeleton (`56-07` C, `56-15`).
- **Background export (Foundation rule 13, `56-23`):** an export of more than a few thousand entries is prepared in the background. The threshold is above 5,000 entries (settled, Foundation rule 13). It is an engineering setting, and the number never appears in the copy.
  - **Dialog over the threshold (A):** the same 480px dialog. The body reads `This is a large export, so Hum prepares it in the background. You can keep working or leave this page; you'll get a download link here when the file is ready. Entries stay in Hum after you export.` The primary reads `Prepare 12,480 entries`.
  - **Preparing (B):**
    - The dialog closes. On the trail, `Export CSV` is replaced by a status chip, not a button: `Preparing export…`, with a 12px ring (a cobalt arc on a hairline track). Under the title, a tray strip reads `Preparing your export of 12,480 entries` / `Started 09:40. You can keep working or leave this page; we'll tell you when it's ready.`
    - One export per person at a time, so there is no button to start a second.
  - **Ready (C):**
    - The strip reads `Your export is ready` / `12,480 entries · CSV · 09:46` + primary `Download CSV`.
    - Wherever the person is in Hum, a toast (web) or snackbar (Android) / banner (iOS) says `Audit trail export is ready` + `Download`.
    - If they were away, the strip is waiting on their next visit to the trail. After a download, the button reads `Download again`.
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

### Request Triage (#147)

The planner's queue of new requests: approve one into a work order, merge it into one already open, or reject it with a reason the requester sees, on the web and on the phone, with Hum's urgency and likely-duplicate suggestions and with AI off. Rules: work order rules 1, 3 and 6, AI rule 4 (every AI change is a proposal a person confirms) and stories 3, 39 and 43 in `specs/hum-v1.md`; Foundation rule 9 (no messages before the notifications work). Paper: `M2 · #147 Request Triage` (`p-L-0`), artboards `147-01` to `147-24`, including the open-question board `147-21` and the competitor boards `147-22` to `147-24` (their cropped screenshots sit in the shared `issue-147-request-triage/competitor-crops/` folder). Sample: Northfield Foods, Dallas Plant 02 (`D02`); planner Priya Nair (`PN`, the person triaging), planner Lena Okafor (the other planner, for conflicts), lead Dana Reyes on WO-1042, requester Rosalind Okafor-Abernathy from #146 (names from **Sample Cast**, PR #193).

- **Sample queue (every board uses it):** Thu 3 Dec, 07:46. `23 waiting` = `Before today 9` + `Today 14`, on 21 assets or places; filters `Likely duplicate 6`, `No photo 8`; `Decided today 11` (`Approved 7`, `Merged 3`, `Rejected 1`); 58 open work orders. The open request is Drive Motor M-304 (`AST-0304`, Crit A), 07:38, `Squealing from the drive end since the changeover. Housing is hot to touch.`, 1 photo, from the QR label, no account. Hum suggests `High` (Crit A + High = Priority 1, finish within 4 hours, by 11:46) and a likely duplicate, `WO-1042 Replace drive-end bearing` (Scheduled, Priority 3, lead Dana Reyes), plus the 07:30 request on the same motor. Approving makes `WO-1053`; a new request (Air compressor AC-01, High) arrives at 07:47 (24 waiting).
- **Pick: A, triage workbench (`147-01`).** The #144 shell: tray `300px` with `Requests 23 | Work orders 58` switch, search with `/`, filters with counts, groups `Before today 9` (collapsed, `oldest 22 h`) and `Today · Thu 3 Dec 14`, sorted by urgency then oldest (footer `By urgency, then oldest · 23 waiting`). Each row: place (Geist 13/600), time (mono), 2-line request text, AI urgency chip, `Likely WO-1042` link chip when Hum found one, photo count or `No photo`, `● Stopped` when the asset's condition is Stopped. The sheet: `Sent` pill + `Waiting for triage · sent 07:38, 8 min ago`, the request text as the title (Geist 20/600), asset · code · place · criticality chip · condition, who it updates and that the requester sees the state on their link, the photo, then **Hum's suggestion** (`AI · 2` + `Nothing changes until you decide.`): an urgency segmented control with Hum's choice pre-selected and dashed, its `Why:` line and `Sources:`, and the likely duplicate with `Merge into WO-1042`. Header actions in fixed places: `Reject…` `R`, `Merge…` `M`, primary `Approve into work order` `A`. The rail: the asset, `Open work on this asset`, `Waiting requests on this asset`, `Work history · 90 days`. Not picked: **B, dense table + bulk (`147-02`)**: fastest for many look-alike requests, but loses the photo and history beside each one and invites bulk approval without reading (bulk is a spec question); **C, grouped by asset (`147-03`)**: shows duplicates well, but hides urgency and age across assets, so an Emergency on a quiet asset sits below a busy one.
- **Approve (`147-04`):** an inline panel in the sheet (no modal): `Title` prefilled from the request (`From the request's words. The full request and photo stay on the work order.`), `Work type` (Corrective default), `Urgency` (Hum's pick pre-selected), a read-only `Priority 1 · Crit A with High urgency. Finish within 4 hours, by 11:46 today.` line, and when the asset has open work an amber note `M-304 already has open work, WO-1042 (Scheduled today, Priority 3). Approving makes a second work order on this motor. If it is the same problem, merge instead.` Line `Q13 open, drawn as A (see 147-21): the work order starts as Approved. The requester sees “Approved”.` Buttons `Cancel` + `Approve and create work order`. Esc closes; nothing is saved until you approve.
- **Merge (`147-05` web, `147-19` Android sheet):** search `Find a work order or waiting request`; Hum's match first with `AI · Hum's match`, then other open work on the asset, then waiting requests; checkbox `Also merge the 07:30 request` when Hum found one; the note `WO-1042 keeps Priority 3. Merging doesn't change its priority or schedule.` (whether a merge may raise the target's priority is a spec question) and `Q9b open: what the requester sees after a merge (147-21).` Button names the count and target: `Merge 2 requests into WO-1042`.
- **Reject (`147-06` web, `147-15` iOS):** `Reason the requester sees` is required; empty submit shows the field error `Write a reason to reject. The requester sees it on their link.`; starters `Already fixed`, `Not a maintenance job`, `Not enough detail to act on` fill the field and stay editable; a preview of the requester's card (neutral `Rejected` pill `#E5E7EB` / `#374151`, the reason). Crimson `Reject request`. Rejected is never red on the requester's side.
- **After a decision (`147-08`, web OLED dark):** a toast `Approved. WO-1053 made from the M-304 request, Priority 1.` + `Open WO-1053`; the next request in the same order opens (LB-2); counts move together: `22 waiting`, `Decided today 12`, `Likely duplicate 5`, `Work orders 59`. Merge and reject use the same toast pattern, naming what happened and the record it touched. No `Undo` (spec question).
- **Requester state words (decided):** `Sent`, `Approved`, `Merged`, `Rejected`, the same on the planner's preview and the requester's link (#146). Requests have no readable code; they are named by place and time (`M-304 · 07:38`).
- **AI off (`147-07`):** no AI chips and no suggestion block; the queue sorts oldest first (footer `Oldest first`); on the sheet `Urgency` starts empty and is required to approve (work order rule 6: a person picks the urgency); a neutral `Open work WO-1042` chip replaces `Likely WO-1042` (a record lookup, not a suggestion); Stopped assets still rise to the top of Today (from the asset's state, not from Hum).
- **Planner changes Hum's urgency (`147-09`):** the chosen segment fills, Hum's stays dashed with `AI`, and the priority line updates (`Priority 2 · Crit C with High urgency.`). No reason is asked for: priority is overridden with a reason only after the work order exists (work order rule 6).
- **New request arrives (`147-07`):** shown within 5 s (design target, as WO rule 4), slotted in by urgency with a cobalt `New` tag and a light tint; the list never scrolls under the planner and focus stays on the open request; if it lands above the scroll, nothing moves and `1 new above` shows at the top. Counts update. `role=status` says once `New request: Air compressor AC-01, High. 24 waiting.`; more within 10 s are grouped (`3 new requests.`).
- **Conflict (`147-11`, first decision wins):** `Lena Okafor merged this request into WO-1050 at 07:44.` + `Merged` pill; a note `by Lena Okafor · 07:44 · into WO-1050`; `What you had started` keeps the planner's unsent choice for reference, with `Copy title and open WO-1050`; `Next request` `J`. Phones show the same as `Needs review` after upload (`147-17`).
- **Keyboard (web):** while the queue has focus, `J` / `K` next and previous, `A` approve, `M` merge, `R` reject; `/` search; Esc closes a panel and returns focus to the button that opened it. Keys never act while typing in a field. Every key has a visible button.
- **No connection, web (`147-10`, 1024 OLED dark):** the web keeps no unsent changes: never `Queued` or `Saved on device`. Banner `No connection. Your reason stays in the box; reject when Hum is back. Nothing is saved or sent from this browser.`; the typed reason is kept and `Reject request` is disabled; the list header says `Last updated 07:44` and hides actions that need a connection (merge chips, keys). Status bar `No connection · since 07:44` with an amber dot.
- **No connection, phone (`147-16` iOS OLED dark, `147-20` Android dark; spec question, drawn as allowed):** decisions are kept on the phone: a `Waiting to upload 3` group with `Queued` rows (M-304 approved, CH-1 approved, the printer rejected), toast `Saved on device. Uploads when you're back.` (Android Snackbar `Saved on this phone. Uploads when you're back.` + `View`), header note `You can still decide. Decisions wait on this phone and upload when you're back. Another planner may decide first.` Back online (`147-17`): `2 uploaded` (M-304 → WO-1053, printer Rejected) and CH-1 `Needs review` because Lena merged it first.
- **Phones (`147-13` to `147-20`):** iOS Inbox › `Requests` list (large title, `23 waiting · by urgency, then oldest`, filter chips with counts, rows as on web), detail pushed with `6 of 14` and a pinned bottom bar: full-width primary `Approve into work order`, then `Merge…` and `Reject…` side by side (`50pt`); Reject and Merge open sheets. Android: top app bar, chips, navigation bar with the Inbox badge, Merge as a modal bottom sheet (`147-19`). The tab and nav badges show the waiting count.
- **Responsive:** web ≥1280: tray `300px` + sheet (fluid, min `540px`) + rail `260px`. Compact 768–1279 (`147-09`): the tray becomes a drawer opened from `Requests 23`, the rail folds into a side sheet. 200% zoom (`147-12`, 720 CSS px): a top bar replaces the dock, `Requests 23` goes back to the list, actions stack, urgency becomes a 2×2 grid, no sideways scroll. Phones 390×844 and 412×915 drawn.
- **Long text and counts of 1 (`147-09`, `147-18`):** long request text wraps in the sheet and clamps to 2 lines in rows; long place names wrap by word; `1 waiting`, `1 photo`; at 200% iOS text the chips stack under the text and nothing truncates.
- **States:**
  - **Empty (`147-07`):** `No requests waiting` / `New ones show up here within seconds of being sent.` + a `Decided today 11` card (`Approved 7 · Merged 3 · Rejected 1`, `See decided today`); footer `0 waiting`.
  - **Loading (`147-07`):** skeleton rows after `300ms` (none before), counts read `–` until loaded, the sheet waits with the same skeleton; Reduce Motion: flat blocks, no shimmer; screen readers hear `Loading requests` once.
  - **Load error (`147-07`):** `Requests didn't load` / `Hum couldn't reach the request list. Your filters are kept.` + `Try again`; nothing old is shown to decide on; after 3 failures `Still not loading. Check the status bar, or tell your admin.`; announced with `role=alert`.
  - **Validation:** reject reason (`147-06`, `147-15`).
  - **Conflict:** `147-11`, `147-17`.
  - **No connection:** web `147-10`, phones `147-16`, `147-20`.
  - **Dark:** web OLED `147-08`, `147-10`; iOS `147-16`; Android `147-20`: canvas `#0B0D11`, surface `#151921`, elevated `#1C222D`, text `#F3F4F6` / `#D1D5DB` / `#9CA3AF`, primary `#2563EB`, links `#60A5FA`, amber `#FBBF24`, emerald `#34D399`, red `#F87171`, AI chip border `rgba(96,165,250,0.40)` and text `#60A5FA`.
- **Tokens:** no new tokens. Meta text `11/500/15`; chips `11px` with `0 8px` padding, `22px` tall; AI chip as in #154 (`1px rgba(29,78,216,0.30)`, JetBrains Mono `10/700` `#1D4ED8`); `Likely WO-…` link chip cobalt on `#EFF6FF`; `Sent` pill cobalt on `#EFF6FF`, `Approved` and `Merged` emerald on `#ECFDF5`, `Rejected` neutral.
- **Motion:** approve, merge and reject panels open in place `200ms` ease-out (height + opacity), close `150ms`; after a decision the sheet crossfades to the next request `180ms` and the decided row collapses `200ms`; the new-request tint fades in `200ms` ease-out and holds until the request is opened or 60 s pass; phone sheets `280ms` in, `200ms` out. Reduce Motion: crossfades only, the new-request tint appears without a fade, rows below move only when the new one lands above the fold.
- **Spec-question variants (`147-21`, not decided, Ife picks):**
  - **Q8, who triages:** A Planners only (drawn on every board); B + Supervisors (same queue; conflicts more likely); C + Team lead on the phone Inbox (needs a rule for which requests a Team lead sees).
  - **Q9a, does the requester give urgency:** A requester picks (`Requester said Emergency` beside Hum's chip; the planner still picks; with AI off the queue sorts by the requester's urgency); B no requester urgency (drawn).
  - **Q9b, what the requester sees after a decision:** A the request state only (`Merged`); B also the work order's status (`Work: Scheduled today, Day shift`).
  - **Q13, starting status:** A starts Approved (drawn); another start changes only the Approve panel line and the toast.
- **References (Mobbin):** Linear (web, grouped list with counts), Klaviyo Helpdesk (web, three panes with actions in the header), Quo (web, matching records in a side rail, used for likely duplicates), Rover (iOS, request inbox rows and filter chips), Slack Later (iOS, inline row actions with counts). Taken as patterns only.
- **Competitor checks (`147-22` to `147-24`, same scale, cropped real screens):** `147-22` web queue vs Atlas (work orders table; requests are a menu item with a count) and UpKeep (work order grab cards; contact details in the capture blurred by us); `147-23` deciding vs Atlas's work order drawer; `147-24` phone vs MaintainX (work order with an AI brief and a sparkle button), UpKeep and Atlas (status-bucket homes). None of the captures shows a competitor approving, merging or rejecting a request, or any offline state. Better in ours: the request, photo, Hum's reasons and the asset's open work on one screen, so a duplicate is caught before it becomes a second work order.
- **Do:** keep Approve, Merge and Reject in the same places on every request; show why Hum suggested an urgency or a duplicate; show the priority and finish time before approving; require a reason to reject and show what the requester will see; open the next request after a decision; keep the typed reason when the connection drops.
- **Don't:** decide for the planner (Hum's choice is pre-selected, never applied); approve or reject in bulk (not in M2); show a requester's email to anyone but an Admin; mix requests into the Conflict Inbox without their own section; show `Queued` or `Saved on device` on web; send the requester or anyone a message (Foundation rule 9; they see the state on their link); colour `Rejected` red on the requester's side; give requests a readable code; use sparkle or star icons for AI.

- **Round 1 review decisions (product lead, 2026-12-03; boards redrawn after the character round picks the new direction):**
  - **Requester email:** only an Admin sees the address (Foundation rules 10 and 13). Everyone else sees `Email updates on`, with no address.
  - **Phone Inbox:** one `Inbox` tab with two named sections, `Requests` and `Conflicts and review` (#57, Foundation rule 14). `Requests` shows only for roles that triage and is hidden, not greyed, for everyone else. The tab bar stays the same for every role.
  - **Undo:** 10 seconds after Approve, Merge or Reject, the same as Conflict Inbox choices (Foundation rule 14). Offline on a phone, a decision can be undone until it uploads. A rejection's email goes out only after the undo window.
  - **Offline triage on phones:** allowed. Decisions queue on the device; the first decision to reach Hum stands, and a later one shows `Needs review` with who decided (WO rule 21). The web never queues.
  - **Merge and priority:** a merge never changes the target work order's priority. Hum may suggest a change, marked AI, and the planner overrides with a reason (WO rule 6; AI rule 1).
  - **Bulk approve or reject:** not in M2.
  - **Arrival:** a new request reaches the planner within 5 seconds online (spec acceptance table, Scope row "Requests").

**Skills used for this round:** design-system (component specs on the existing tokens, no new tokens), impeccable (critique, Operate mode, product guidance), emil-design-skills (break-ui: long text, counts of 1, 200% text), wcag-accessibility-audit (contrast, keyboard model, focus return, live region for new requests, target sizes, 200% zoom), ui-ux-pro-max (triage queue, destructive confirm, inline AI suggestion). Not used: ui-styling (production code is the builder's), design-kit-workflow (no kit handoff in this round), brand, banner-design, slides and design (no brand work).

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
