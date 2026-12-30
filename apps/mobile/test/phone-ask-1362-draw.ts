import { t } from "@hum/i18n/mobile";
import type {
  AskAnswer,
  AskOutcome,
  AskRequest,
  AskScope,
  BacklogOrder,
} from "@hum/session";
import * as session from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import type { useAskHum } from "../src/ask/AskHum";
import * as asks from "../src/ask/session.ts";
import * as fieldLook from "../src/auth/look.ts";
import { skeletonRows } from "../src/shell/states-model.ts";
import { type Look, stage, styleOf } from "./draw-part.ts";
import { heard, isPress } from "./phone-requests-1358-draw.ts";
import { type Drawn, h } from "./render-bar.ts";

// Ask Hum on a phone from its shipped source: the button, the strip and the
// sheet over one real conversation, whose server is `Server` below.

export const SITE = "00000000-0000-4000-8000-000000000d02";
export const PERSON = "00000000-0000-4000-8000-0000000000e1";
export const JOB: AskScope = {
  source: "work_order",
  id: "00000000-0000-4000-8000-0000000000c1",
};
export const ASSET: AskScope = {
  source: "asset",
  id: "00000000-0000-4000-8000-0000000000a1",
};
export const BACKLOG = asks.askWholeSite("backlog");

export const job = (
  n: number,
  more: Partial<BacklogOrder> = {},
): BacklogOrder => ({
  id: `job-${n}`,
  code: `WO-01${String(n).padStart(2, "0")}`,
  title: `Replace the seal on feed pump ${n}`,
  status: "approved",
  priority: 1,
  scheduled_day: "2026-12-29",
  scheduled_shift_id: null,
  estimated_hours: null,
  planned_headcount: null,
  labour_hours_override: null,
  asset: { id: "a1", code: "PMP-204", name: "Feed pump" },
  locations: [],
  assigned: [],
  ...more,
});
export const jobs = (
  count: number,
  before: { as_of: string; count: number | null } | null = null,
): AskAnswer => ({
  kind: "jobs",
  levels: null,
  orders: Array.from({ length: count }, (_, i) => job(i + 1)),
  before,
});
export const draft: AskAnswer = {
  kind: "draft",
  draft: {
    source: { id: JOB.id, code: "WO-0101", title: "Replace the seal" },
    title: "Check the seal after one week",
    asset_id: null,
    location_id: null,
  },
};

const wait = () => new Promise((done) => setImmediate(done));

/** What the server says, and what it was asked. */
export class Server {
  sent: AskRequest[] = [];
  outcome: AskOutcome | null = null;
  answers: Record<string, AskAnswer> = {};
  names: string[] = ["Line 3"];
  hold = false;
  private held: (() => void)[] = [];
  ask = async (_site: string, request: AskRequest): Promise<AskOutcome> => {
    this.sent.push(request);
    if (this.hold) await new Promise<void>((go) => this.held.push(go));
    return (
      this.outcome ?? {
        state: "ready",
        access: "stamp",
        names: this.names,
        as_of: "2026-12-22T15:00:00.000Z",
        answers: request.questions.map((q) => this.answers[q] ?? jobs(2)),
      }
    );
  };
  release() {
    this.hold = false;
    for (const go of this.held.splice(0)) go();
  }
}

type Ask = NonNullable<ReturnType<typeof useAskHum>>;

export interface Page {
  here: AskScope;
  step?: session.FirstWeekStep | null;
  personId: string;
  siteId: string;
  held: string[];
  online: boolean;
  crowded: boolean;
  note: string | null;
  chartNote: string | null;
  /** The jobs this phone holds. */
  holds: string[];
  /** How long a job may be on its way before its row says so. */
  patience: number;
  reduceMotion: boolean;
}

/** One phone with Ask Hum on its page. */
export function phone(look: Look = {}, over: Partial<Page> = {}) {
  const server = new Server();
  const page: Page = {
    here: ASSET,
    personId: PERSON,
    siteId: SITE,
    held: ["Planner"],
    online: true,
    crowded: false,
    note: null,
    chartNote: null,
    holds: [],
    patience: asks.CITED_WAIT_MS,
    reduceMotion: false,
    ...over,
  };
  const did: string[] = [];
  const announced: string[] = [];
  const focused: unknown[] = [];
  const scrolled: { y: number; animated?: boolean }[] = [];
  let onAppState: (now: string) => void = () => {};
  const passes = ({ children }: { children?: unknown }) => children ?? null;
  function DetentSheet(props: Record<string, unknown>) {
    const ref = props.ref as { current: unknown } | undefined;
    if (ref)
      ref.current = {
        dismiss(next?: () => void) {
          (props.onClose as () => void)();
          if (!next) return;
          did.push("the sheet has gone");
          next();
        },
      };
    return h("View", {
      testID: props.full ? "sheet, full" : "sheet",
      style: { backgroundColor: props.background },
      children: props.children,
    });
  }
  function SheetScrollView(props: Record<string, unknown>) {
    const ref = props.ref as { current: unknown } | undefined;
    if (ref)
      ref.current = {
        scrollTo: (to: { y: number; animated?: boolean }) => scrolled.push(to),
      };
    return h("View", {
      style: props.contentContainerStyle,
      children: props.children,
    });
  }
  function TextInput(props: Record<string, unknown>) {
    const ref = props.ref as { current: unknown } | undefined;
    if (ref) ref.current = { focus: () => did.push("focus the question box") };
    return h("View", {
      testID: "input",
      accessible: true,
      accessibilityLabel: `${props.accessibilityLabel} = ${
        props.value || `(${props.placeholder})`
      }`,
      style: props.style,
      children: h("View", { style: { height: 22 } }),
    });
  }
  const show = stage("../test/phone-ask-1362-probe.tsx", "AskOnPhone", {
    ...look,
    more: [
      "ask/AskHum.tsx",
      "auth/ui.tsx",
      "shell/pinned-bar.tsx",
      "shell/states.tsx",
    ],
    extra: {
      ...session,
      ...asks,
      CITED_WAIT_MS: page.patience,
      ...fieldLook,
      t,
      skeletonRows,
      askApi: () => ({ ask: server.ask, charts: () => null }),
      AskIcon: (props: Record<string, unknown>) => h("Icon", props),
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
      AppState: {
        addEventListener: (_: string, on: typeof onAppState) => {
          onAppState = on;
          return { remove() {} };
        },
      },
      AccessibilityInfo: {
        announceForAccessibility: (words: string) => announced.push(words),
        setAccessibilityFocus: (node: unknown) => focused.push(node),
      },
      findNodeHandle: (host: unknown) => host ?? null,
      Keyboard: {
        isVisible: () => false,
        addListener: () => ({ remove: () => {} }),
      },
      useContext: () => ({ keyboard: false }),
      useFormLook: () => fieldLook.formLook(false),
      BarScope: { Provider: passes },
      useBottomInset: () => 34,
      DetentSheet,
      SheetInsets: passes,
      SheetScrollView,
      TextInput,
      useShell: () => {
        const { platform = "ios", scheme = "light", fontScale = 1 } = look;
        return {
          platform,
          scheme,
          fontScale,
          reduceMotion: page.reduceMotion,
          motion: { pressScale: 0.97 },
          colors: humTheme[scheme],
          type: phoneType[platform],
        };
      },
    },
  });
  let ask: Ask | null = null;
  const options = {
    server: "https://hum.example",
    token: "token",
    refreshed: "the same session",
    syncedAt: 1,
    onSignedOut: (error: string) => did.push(error),
  };
  const draw = (): Drawn => {
    ask = null;
    return show({
      options: {
        ...options,
        personId: page.personId,
        siteId: page.siteId,
        held: page.held,
        online: page.online,
      },
      seen: (now: Ask) => {
        ask = now;
      },
      crowded: page.crowded,
      here: page.here,
      step: page.step,
      onOpenSource: ({
        kind,
        id,
      }: session.FirstWeekSuggestion["sources"][number]) =>
        did.push(`open ${kind} ${id}`),
      note: page.note,
      chartNote: page.chartNote,
      timeZone: "America/Chicago",
      hasOrder: (id: string) => page.holds.includes(id),
      onFetchOrder: () => did.push("sync"),
      onOpenOrder: (id: string) => did.push(`open ${id}`),
      onReviewDraft: (review: asks.AskReview) =>
        did.push(`review ${review.draft.title}`),
    });
  };
  draw();
  return {
    server,
    page,
    did,
    announced,
    focused,
    scrolled,
    draw,
    ask: () => {
      draw();
      if (!ask) throw new Error("no Ask Hum here");
      return ask as Ask;
    },
    appState: (now: string) => onAppState(now),
    /** Draws it once what was asked for has come back. */
    async settle(): Promise<Drawn> {
      for (let i = 0; i < 4; i++) {
        draw();
        await wait();
      }
      return draw();
    },
  };
}
export type Phone = ReturnType<typeof phone>;

const labelled = (label: string) => (p: Drawn["parts"][number]) =>
  isPress(p) && p.props.label === label && p.props.onPress !== undefined;

/** Presses a button and draws what comes of it. */
export async function press(on: Phone, label: string): Promise<Drawn> {
  const drawn = on.draw();
  const found = drawn.parts.find(labelled(label));
  if (!found)
    throw new Error(`no button ${label} in:\n${heard(drawn).join("\n")}`);
  (found.props.onPress as () => void)();
  return on.settle();
}

export const box = (drawn: Drawn) => {
  const found = drawn.parts.find(
    (p) => typeof p.type === "function" && p.type.name === "TextInput",
  );
  if (!found) throw new Error("no question box");
  return found.props as {
    value: string;
    onChangeText: (text: string) => void;
    onSubmitEditing: () => void;
    onFocus: () => void;
    onBlur: () => void;
  };
};

/** Opens Ask Hum on the page shown and asks each question in turn. */
export async function asked(on: Phone, ...questions: string[]) {
  await press(on, "Ask Hum");
  for (const question of questions) {
    box(on.draw()).onChangeText(question);
    await press(on, "Send question");
  }
  return on.settle();
}

/**
 * What the screen says in order, then what a screen reader adds to it: hints,
 * what is open, and what speaks up by itself.
 */
export function read(drawn: Drawn): string[] {
  const hosts = drawn.parts.filter((p) => typeof p.type === "string");
  const hinted = new Map<unknown, Set<unknown>>();
  for (const { hint, label } of hosts.map((p) => p.props))
    if (hint) hinted.set(hint, (hinted.get(hint) ?? new Set()).add(label));
  const asides = [
    ...[...hinted].map(([hint, labels]) =>
      labels.size === 1
        ? `hint of ${[...labels][0]}: ${hint}`
        : `hint of ${labels.size} buttons: ${hint}`,
    ),
    ...hosts.flatMap(({ props }) => {
      const open = (props.state as { expanded?: boolean } | undefined)
        ?.expanded;
      return [
        ...(open === undefined
          ? []
          : [`${props.label}: ${open ? "open" : "shut"}`]),
        ...(props.accessibilityLiveRegion
          ? [`speaks up: ${props.accessibilityLabel ?? "its words"}`]
          : []),
      ];
    }),
  ];
  return [...heard(drawn), ...[...new Set(asides)].map((line) => `(${line})`)];
}

export { styleOf };
