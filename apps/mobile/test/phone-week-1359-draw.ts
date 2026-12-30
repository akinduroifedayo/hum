import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import * as fieldLook from "../src/auth/look.ts";
import { choiceLook } from "../src/primitives.ts";
import { tabLabels } from "../src/shell/copy.ts";
import * as states from "../src/shell/states-model.ts";
import { noConnection } from "../src/sites/copy.ts";
import * as approval from "../src/work-orders/approval.ts";
import * as draftWeek from "../src/work-orders/draft-week.ts";
import { codeOf, unbroken } from "../src/work-orders/model.ts";
import * as weekHours from "../src/work-orders/week-hours.ts";
import * as weekLock from "../src/work-orders/week-lock.ts";
import * as weekPm from "../src/work-orders/week-pm-phone.ts";
import * as weekRowMark from "../src/work-orders/week-row-mark.ts";
import { type Look, stage } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";

// Draws the planner's week, its sheets and the Backlog page from their shipped
// source, with the shared parts drawn too. `today` is Wed 16 Dec 2026.

const more = [
  "work-orders/blocks.tsx",
  "work-orders/step-blocks.tsx",
  "work-orders/WeekParts.tsx",
  "work-orders/WeekAgendaRows.tsx",
  "work-orders/WeekPmParts.tsx",
  "work-orders/WeekConflicts.tsx",
  "work-orders/WeekBacklogSheet.tsx",
  "work-orders/WeekGroupSheet.tsx",
  "work-orders/WeekLockSheets.tsx",
  "work-orders/ScheduleChangesScreen.tsx",
  "work-orders/DraftWeekSheet.tsx",
  "work-orders/useWeekControls.ts",
  "asset-types/ui.tsx",
  "auth/ui.tsx",
  "pms/PmPages.tsx",
  "pm-compliance/PmComplianceScreens.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
  "shell/LocalList.tsx",
];

/** What a person types in: its lines, or its placeholder. */
function TextInput(props: Record<string, unknown>) {
  const value = String(props.value ?? "");
  return h("View", {
    testID: "input",
    accessible: true,
    accessibilityLabel: `${props.accessibilityLabel} = ${
      value || `(${props.placeholder ?? ""})`
    }${props.editable === false ? " dimmed" : ""}`,
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}

/** Where a page or the day strip was sent to, newest last. */
export const scrolls: { x?: number; y?: number; animated?: boolean }[] = [];
function ScrollView({
  ref,
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  if (ref)
    (ref as { current: unknown }).current = {
      scrollTo: (to: { x?: number; y?: number }) => scrolls.push(to),
      scrollToEnd: () => scrolls.push({ y: Number.POSITIVE_INFINITY }),
    };
  return h("View", { ...props, children: h("View", { style, children }) });
}

const passes = ({ children }: { children?: unknown }) => children ?? null;

/** What the phone asked in its own dialog, newest last. */
export const alerts: {
  title: string;
  buttons: { text: string; onPress?: () => void }[];
}[] = [];

/** A sheet of the phone's own, drawn only while it is up. */
function Modal({ visible = true, children }: Record<string, unknown>) {
  return visible ? h("View", { style: { flex: 1 }, children }) : null;
}

/** An iPhone sheet's room for the keyboard. */
function KeyboardRoom(props: Record<string, unknown>) {
  return h("View", props);
}
function KeyboardAvoidingView(props: Record<string, unknown>) {
  return h("View", props);
}

const base = {
  ...session,
  ...fieldLook,
  ...states,
  ...approval,
  ...draftWeek,
  ...weekLock,
  ...weekPm,
  ...weekHours,
  ...weekRowMark,
  choiceLook,
  t,
  tabLabels,
  codeOf,
  unbroken,
  noConnection,
  siteToday: () => "2026-12-16",
  WeekOptionsMenu: null,
  RevealField: "reveal",
  TextScaleOverride: "scale",
  useContext: (context: string) =>
    context === "reveal" ? () => {} : context === "scale" ? undefined : {},
  BarScope: { Provider: passes },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  useFormLook: () => fieldLook.formLook(false),
  useBottomInset: () => 34,
  useBack: () => {},
  useKeyboardShown: () => false,
  TextInput,
  ScrollView,
  Modal,
  AndroidModalFrame: passes,
  KeyboardRoom,
  KeyboardAvoidingView,
  Animated: { View: "View" },
  AccessibilityInfo: {
    announceForAccessibility: () => {},
    sendAccessibilityEvent: () => {},
    setAccessibilityFocus: () => {},
  },
  Alert: {
    alert: (
      title: string,
      _: unknown,
      buttons: { text: string; onPress?: () => void }[],
    ) => alerts.push({ title, buttons }),
  },
};

export type Draw = (props: Record<string, unknown>) => Drawn;

export const at = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
): Draw =>
  stage(file, name, {
    ...look,
    more: [...more, ...(look.more ?? [])],
    extra: {
      ...base,
      Platform: { OS: look.platform ?? "ios" },
      colors: humTheme[look.scheme ?? "light"],
      ...extra,
    },
  });
