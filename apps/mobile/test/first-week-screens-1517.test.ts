import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme, radius } from "@hum/tokens";
import { askWholeSite } from "../src/ask/session.ts";
import * as typeCopy from "../src/asset-types/copy.ts";
import { firstWeekApi } from "../src/first-week/api.ts";
import { firstWeekView, waitingFor } from "../src/first-week/model.ts";
import { afterTab, openStep } from "../src/first-week/place.ts";
import {
  type FirstWeekState,
  firstWeekSite,
  isAdminSomewhere,
} from "../src/first-week/store.ts";
import { suggestionLines } from "../src/first-week/suggestion.ts";
import * as shellCopy from "../src/shell/copy.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import * as sheetRows from "../src/shell/sheet.ts";
import {
  type Look,
  type Part,
  platforms,
  stage,
  styleOf,
} from "./draw-part.ts";
import {
  allDone,
  by,
  hum,
  INSTALL,
  open,
  SERVER,
  SITE,
  settle,
  suggestion,
  TZ,
  week,
} from "./first-week-samples-1517.ts";
import {
  button,
  device,
  filled,
  has,
  inside,
  isTarget,
  looks,
  pressable,
  readable,
  screen,
  slot,
  tap,
  texts,
  words,
  said as wordsOf,
} from "./phone-screen.ts";
import { type Drawn, h } from "./render-bar.ts";
import { flat, frame } from "./yoga-style.ts";

const NOW = Date.parse("2026-12-30T20:00:00.000Z");
/** The day after the samples were written, so their times are given a date. */
const NEXT_DAY = Date.parse("2026-12-31T20:00:00.000Z");
const shared: object[] = [];
const said: string[] = [];
const landed: unknown[] = [];
const extra = {
  ...session,
  ...device,
  ...shellCopy,
  ...typeCopy,
  ...sheetRows,
  t,
  suggestionLines,
  filterOptions,
  Share: {
    sharedAction: "shared",
    share: async (what: object) => {
      shared.push(what);
      return { action: "shared" };
    },
  },
  AccessibilityInfo: {
    announceForAccessibility: (text: string) => void said.push(text),
    setAccessibilityFocus: (node: unknown) => void landed.push(node),
  },
  KeyboardRoom: slot(),
  Animated: { View: "View" },
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
  // To every edge, as on a phone, so a page is as wide as the screen.
  StyleSheet: {
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0 },
    hairlineWidth: 0.5,
    flatten: flat,
  },
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: "View",
};
const more = [
  "first-week/FirstWeekParts.tsx",
  "first-week/FirstWeekSuggestion.tsx",
  "first-week/FirstWeekWaiting.tsx",
  "pms/drafts/ui.tsx",
  "pms/PmPages.tsx",
  "asset-types/ui.tsx",
  "people/ui.tsx",
  "auth/ui.tsx",
  "shell/SiteSheet.tsx",
];

const stateOf = (
  list: session.FirstWeek,
  change: Partial<FirstWeekState> = {},
): FirstWeekState => ({
  list,
  readAt: Date.parse("2026-12-30T13:50:00.000Z"),
  online: true,
  failed: false,
  lastCount: null,
  onHome: true,
  known: null,
  retrying: false,
  ...change,
});
const viewOf = (list: session.FirstWeek, change?: Partial<FirstWeekState>) =>
  firstWeekView(stateOf(list, change), TZ, NOW);

const calls: string[] = [];
const actions = {
  onOpen: (step: string) => calls.push(`open ${step}`),
  onSkip: (step: string, skipped: boolean) =>
    calls.push(`${skipped ? "skip" : "put back"} ${step}`),
  onHide: (hidden: boolean) => calls.push(hidden ? "hide" : "show"),
  onRetry: () => calls.push("retry"),
  onSeeAll: () => calls.push("see all"),
  onClose: () => calls.push("back"),
};
const suggesting = (
  said: session.FirstWeekSuggestion | "waiting" | null,
  { old = false, fits = true } = {},
) => {
  const shown =
    said && said !== "waiting"
      ? { suggestion: said, fetchedAt: Date.parse("2026-12-30T14:15:00Z"), old }
      : said;
  return {
    suggested: {
      writing: { current: () => shown, subscribe: () => () => {} },
      timeZone: TZ,
      fits: () => fits,
      onOpen: ({ kind, code }: { kind: string; code: string }) =>
        calls.push(`${kind} ${code}`),
    },
  };
};
const nothing = suggesting(null);
const card = (look: Look, props: object) =>
  stage("first-week/FirstWeekCard.tsx", "FirstWeekCard", {
    ...look,
    extra,
    more,
  })({
    server: SERVER,
    filled: true,
    arriving: false,
    ...nothing,
    ...actions,
    ...props,
  });
const waiting = (look: Look) => {
  const draw = stage("first-week/FirstWeekWaiting.tsx", "WaitingCard", {
    ...look,
    extra,
    more,
  });
  return (props: object): Drawn => draw({ ...actions, ...props });
};
const loading = (drawn: Drawn) =>
  drawn.parts.filter((p) => p.props.accessibilityRole === "progressbar");
/** The height a card or row takes, once drawn. */
const heightOf = (drawn: Drawn) => frame((drawn.parts[0] as Part).node).height;
const page = (look: Look) => {
  const draw = stage("first-week/FirstWeekPage.tsx", "FirstWeekPage", {
    ...look,
    extra,
    more,
  });
  return (props: object): Drawn =>
    draw({
      server: SERVER,
      siteName: "Dallas Plant 02",
      backLabel: "More",
      covered: false,
      arriving: null,
      waiting: null,
      hidden: false,
      left: false,
      ask: null,
      ...nothing,
      ...actions,
      ...props,
    });
};
const did = () => calls.splice(0);

/**
 * A step's mark as Android's native side has it. React Native keeps no native
 * view for a View with no border and no fill. When a mounted one gets either,
 * its new native view is given only the props that changed just then, not those
 * it already had (ShadowNode.cpp, propsForClonedShadowNode).
 */
const nativeMark = () => {
  type Style = Record<string, unknown>;
  let was: { id: string; drawn: Style; view: Style | null } | null = null;
  return (drawn: Drawn, row: Part) => {
    const mark = drawn.parts.find(
      (p) => has(row, p) && p.type === "View" && styleOf(p).width === 20,
    );
    if (!mark) {
      was = null;
      return null;
    }
    const style: Style = styleOf(mark);
    // React's own identity: a drawing's path leaves out an only child's key.
    const id = `${mark.path} ${String(mark.props.key)}`;
    const old = was?.id === id ? was : null;
    const changed = Object.fromEntries(
      [...new Set([...Object.keys(old?.drawn ?? {}), ...Object.keys(style)])]
        .filter((name) => old?.drawn[name] !== style[name])
        .map((name) => [name, style[name]]),
    );
    const kept = style.borderWidth !== undefined || style.backgroundColor;
    was = {
      id,
      drawn: style,
      view: kept ? { ...old?.view, ...changed } : null,
    };
    return was;
  };
};

const second = week({ data: { done: by("2026-12-21T15:00:00.000Z") } });

for (const platform of platforms)
  describe(`the first week on ${platform} (#1517)`, () => {
    it("has the count, the next step, its button and all six on Today", () => {
      const drawn = card({ platform }, { view: viewOf(second) });
      assert.deepEqual(screen(drawn), [
        "Your first week",
        "1 of 6 done",
        "Print QR labels",
        "Anyone can scan one to report a problem",
        "[Print labels]",
        "[See all six steps]",
      ]);
      tap(button(drawn, "Print labels"));
      tap(button(drawn, "See all six steps"));
      assert.deepEqual(did(), ["open labels", "see all"]);
    });

    it("fills its button only when Home has none before it", () => {
      const fill = (filled: boolean) =>
        styleOf(
          button(
            card({ platform }, { view: viewOf(second), filled }),
            "Print labels",
          ),
        ).backgroundColor;
      assert.equal(fill(true), humTheme.light.ctaPrimaryBg);
      assert.notEqual(fill(false), humTheme.light.ctaPrimaryBg);
    });

    it("offers what a phone can do for the first step, and where to import", async () => {
      const draw = stage("first-week/FirstWeekParts.tsx", "ImportRow", {
        platform,
        extra,
        more,
      });
      const row = draw({ server: SERVER });
      assert.deepEqual(screen(row), [
        "[Import from another system, Done on a computer]",
      ]);
      tap(button(row, "Import from another system, Done on a computer"));
      const sheet = draw({ server: SERVER });
      const address = words(sheet, SERVER);
      assert.equal(address.props.mono, true);
      assert.equal(address.props.selectable, true);
      assert.ok(filled(button(sheet, "Share the address")));
      words(sheet, "Import is done on a computer");
      shared.length = 0;
      tap(button(sheet, "Share the address"));
      await settle();
      assert.deepEqual(shared, [
        { message: SERVER, title: "Your Hum address" },
      ]);

      const first = card({ platform }, { view: viewOf(week()) });
      button(first, "Add an asset");
      button(first, "Import from another system, Done on a computer");
    });

    it("lists all six, with Skip on the next and Put it back on a skipped one", () => {
      const view = viewOf(
        week({
          data: { done: by("2026-12-21T15:00:00.000Z") },
          labels: { skipped: true },
        }),
      );
      const drawn = page({ platform })({ view });
      const rows = pressable(drawn).filter((part) =>
        String(part.props.label).startsWith("Step "),
      );
      assert.equal(rows.length, 6);
      const names = pressable(drawn).map((part) => part.props.label);
      assert.deepEqual(
        names.filter((name) => /^(Skip|Put back)/.test(String(name))),
        ["Put back Print QR labels", "Skip Invite your people"],
      );
      for (const row of rows) tap(row);
      tap(button(drawn, "Put back Print QR labels"));
      tap(button(drawn, "Skip Invite your people"));
      assert.deepEqual(did(), [
        "open data",
        "open labels",
        "open people",
        "open pms",
        "open close",
        "open report",
        "put back labels",
        "skip people",
      ]);
    });

    it("says a skip once, and keeps the same button through it", () => {
      const show = page({ platform });
      const before = show({ view: viewOf(second) });
      said.length = 0;
      const after = show({
        view: viewOf(
          week({
            data: { done: by("2026-12-21T15:00:00.000Z") },
            labels: { skipped: true },
          }),
        ),
      });
      assert.deepEqual(said, [
        "Print QR labels skipped. 1 of 6 done, 1 skipped.",
      ]);
      assert.equal(
        button(before, "Skip Print QR labels").path,
        button(after, "Put back Print QR labels").path,
      );
      show({ view: viewOf(week({ ...allDone, report: { skipped: true } })) });
      assert.ok(
        said.includes("Invite your people done. 5 of 6 done, 1 skipped."),
      );
    });

    it("keeps its mark round through every change of a step (#1756)", () => {
      const show = page({ platform });
      const native = nativeMark();
      const draw = (list: session.FirstWeek, step: number) => {
        const drawn = show({ view: viewOf(list) });
        const rows = pressable(drawn).filter((part) =>
          String(part.props.label).startsWith("Step "),
        );
        return { drawn, row: rows[step] as Part };
      };
      const done = { done: by("2026-12-21T15:00:00.000Z") };
      const { focus, controlLine, clearText } = humTheme.light;
      const ring = (color: string) => ({ borderWidth: 2, borderColor: color });
      // The second step, as someone or the plant changes it.
      for (const [to, change, first, look] of [
        ["next", {}, done, ring(focus)],
        ["skipped", { skipped: true }, done, {}],
        ["put back", {}, done, ring(focus)],
        ["skipped again", { skipped: true }, done, {}],
        ["put back, not next", {}, {}, ring(controlLine)],
        ["next again", {}, done, ring(focus)],
        ["unknown", "unknown", done, null],
        ["known again", {}, done, ring(focus)],
        ["skipped once more", { skipped: true }, done, {}],
        ["done", done, done, { backgroundColor: clearText }],
      ] as const) {
        const { drawn, row } = draw(week({ data: first, labels: change }), 1);
        const shown = native(drawn, row);
        const icons = drawn.parts
          .filter((p) => has(row, p) && p.type === "Icon")
          .map((p) => p.props.name);
        assert.equal(icons.includes("alert"), look === null, to);
        assert.equal(icons.includes("check"), to === "done", to);
        if (look === null) continue;
        assert.ok(shown, to);
        const { borderWidth, borderColor, backgroundColor } = shown.drawn;
        assert.deepEqual(
          { borderWidth, borderColor, backgroundColor },
          {
            borderWidth: undefined,
            borderColor: undefined,
            backgroundColor: undefined,
            ...look,
          },
          to,
        );
        // Skipped, it has nothing of its own to draw: only the dash in it.
        if (shown.view)
          assert.deepEqual([to, shown.view.borderRadius], [to, radius.pill]);
      }
    });

    it("keeps the row and its button in place as its mark changes (#1756)", () => {
      const show = page({ platform });
      const at = (skipped: boolean) => {
        const labels = { skipped };
        const data = { done: by("2026-12-21T15:00:00.000Z") };
        const drawn = show({ view: viewOf(week({ data, labels })) });
        const paths = (start: RegExp) =>
          pressable(drawn)
            .filter((part) => start.test(String(part.props.label)))
            .map((part) => part.path);
        return [
          paths(/^Step 2 of 6/),
          paths(/^(Skip|Put back) Print QR labels$/),
        ];
      };
      const before = at(false);
      assert.deepEqual(
        before.map((paths) => paths.length),
        [1, 1],
      );
      assert.deepEqual(at(true), before);
      assert.deepEqual(at(false), before);
    });

    it("hides from its menu, and says how to bring it back", () => {
      for (const [hidden, label, does] of [
        [false, "Hide this list", "hide"],
        [true, "Show on Today", "show"],
      ] as const) {
        const show = page({ platform });
        const props = { view: viewOf(second), hidden };
        tap(button(show(props), "More actions"));
        tap(button(show(props), label));
        assert.deepEqual(did(), [does]);
      }
      const left = page({ platform })({
        view: viewOf(week(allDone)),
        left: true,
      });
      assert.ok(!pressable(left).some((p) => p.props.label === "More actions"));
    });

    it("shows its counts, and still works, with no signal", () => {
      const drawn = page({ platform })({
        view: viewOf(second, { online: false }),
      });
      words(drawn, "1 of 6 done, as of 07:50");
      words(drawn, "No signal since 07:50");
      words(
        drawn,
        "These are the counts this phone last had. A step you skip is kept here and sent when you reconnect.",
      );
      tap(button(drawn, "Skip Print QR labels"));
      assert.deepEqual(did(), ["skip labels"]);
    });

    it("says what didn't load, with Try again", () => {
      const one = card(
        { platform },
        { view: viewOf(week({ data: "unknown" })) },
      );
      words(one, "The count didn’t load");
      tap(button(one, "Try again"));
      const all = page({ platform })({
        view: viewOf(second, { failed: true }),
      });
      words(all, "Your first week didn’t load");
      tap(button(all, "Try again"));
      assert.deepEqual(did(), ["retry", "retry"]);
    });

    it("ends with six ticks, or with a way to hide what was skipped", () => {
      const done = card({ platform }, { view: viewOf(week(allDone)) });
      words(
        done,
        "That’s the first week done. This list won’t be on Today next time. It stays in More.",
      );
      assert.equal(
        done.parts.filter((p) => p.type === "Icon" && p.props.name === "check")
          .length,
        6,
      );
      const skipped = card(
        { platform },
        { view: viewOf(week({ ...allDone, labels: { skipped: true } })) },
      );
      words(skipped, "Everything you didn’t skip is done.");
      tap(button(skipped, "Hide this list"));
      assert.deepEqual(did(), ["hide"]);
    });

    it("holds the card's place while a known list loads", () => {
      const drawn = waiting({ platform })({ waiting: "loading" });
      assert.deepEqual(screen(drawn), [
        "Your first week",
        "[See all six steps]",
      ]);
      assert.deepEqual(
        loading(drawn).map((p) => [
          p.props.accessible,
          p.props.accessibilityLabel,
          p.props.accessibilityState,
        ]),
        [[true, "Loading your first week", { busy: true }]],
      );
      assert.equal(
        heightOf(drawn),
        heightOf(card({ platform }, { view: viewOf(second) })),
      );
      tap(button(drawn, "See all six steps"));
      assert.deepEqual(did(), ["see all"]);
    });

    it("holds six rows on the page, with no count", () => {
      const show = page({ platform });
      const drawn = show({ view: null, waiting: "loading" });
      assert.equal(loading(drawn).length, 1);
      assert.equal(
        loading(drawn)[0]?.props.accessibilityLabel,
        "Loading your first week",
      );
      assert.equal(
        drawn.parts.filter((p) => p.props.testID === "first-week-bone").length,
        6,
      );
      assert.ok(!texts(drawn).some((p) => /of 6/.test(wordsOf(p))));
      said.length = 0;
      show({ view: viewOf(second) });
      assert.deepEqual(said, [], "steps already done aren't news");
    });

    it("says a first read failed in its own place, and tries again there", () => {
      const show = waiting({ platform });
      const drawn = show({ waiting: "failed", retrying: false });
      assert.deepEqual(screen(drawn), [
        "Your first week",
        "Your first week didn’t load",
        "[Try again]",
      ]);
      assert.equal(loading(drawn).length, 0);
      tap(button(drawn, "Try again"));
      assert.deepEqual(did(), ["retry"]);
      const again = show({ waiting: "failed", retrying: true });
      assert.equal(
        button(again, "Try again").path,
        button(drawn, "Try again").path,
      );
      assert.deepEqual(button(again, "Try again").props.state, {
        disabled: true,
        busy: true,
      });
      const all = page({ platform })({ view: null, waiting: "failed" });
      words(all, "Your first week didn’t load");
      tap(button(all, "Try again"));
      assert.deepEqual(did(), ["retry"]);
      const offline = page({ platform })({ view: null, waiting: "offline" });
      assert.equal(loading(offline).length, 0);
      assert.ok(!pressable(offline).some((p) => p.props.label === "Try again"));
    });

    it("lands a screen reader where the person left, once", () => {
      landed.length = 0;
      const show = page({ platform });
      show({ view: viewOf(second), arriving: "close" });
      show({ view: viewOf(second), arriving: "close" });
      assert.equal(landed.length, 1);
      card({ platform }, { view: viewOf(second), arriving: true });
      card({ platform }, { view: viewOf(week(allDone)), arriving: true });
      assert.equal(landed.length, 3);
      card({ platform }, { view: viewOf(second) });
      page({ platform })({ view: viewOf(second) });
      assert.equal(landed.length, 3);
    });

    it("has its row straight above Settings", () => {
      const rows = stage("shell/SiteSheet.tsx", "SheetRows", {
        platform,
        extra,
        more: [...more, "shell/ui.tsx"],
      })({
        session: session.withRole(session.sampleSession, "Admin"),
        typesCount: null,
        overSettings: h("Press", {
          label: "Your first week, 1 of 6 done",
        }),
        onSelectSite: () => {},
        onOpenScreen: () => {},
        onMessage: () => {},
        onSignOut: () => {},
      });
      const settings = pressable(rows).find(
        (p) => p.props.label === "Settings",
      );
      assert.ok(settings);
    });
  });

it("cuts nothing and keeps every target while a list loads or has failed", () => {
  for (const look of looks)
    for (const drawn of [
      waiting(look)({ waiting: "loading" }),
      waiting(look)({ waiting: "failed", retrying: false }),
    ]) {
      inside(drawn);
      for (const part of pressable(drawn)) isTarget(part, look.platform);
    }
});

it("cuts nothing and keeps every target, at every size", () => {
  for (const look of looks)
    for (const list of [
      week(),
      second,
      week(allDone),
      week({ ...allDone, people: { skipped: true } }),
    ]) {
      const drawings = [
        card(look, { view: viewOf(list, { online: false }) }),
        page(look)({ view: viewOf(list, { online: false }) }),
      ];
      for (const drawn of drawings) {
        // The large title sets each word out unseen first, to measure it.
        inside({
          ...drawn,
          parts: drawn.parts.filter(
            (part) => !part.path.includes("/TitleWord>/View[0]/"),
          ),
        });
        for (const part of texts(drawn))
          assert.equal(part.props.numberOfLines, undefined);
        for (const part of pressable(drawn))
          if (
            part.props.label !== "More actions" &&
            !/^Back/.test(String(part.props.label))
          )
            isTarget(part, look.platform);
      }
    }
});

const onPms = week({
  data: { done: by("2026-12-21T15:00:00.000Z") },
  labels: { skipped: true },
  people: { skipped: true },
});
const waitingBars = (drawn: Drawn) =>
  drawn.parts.filter((p) => styleOf(p).height === 12);

for (const platform of platforms)
  describe(`the AI suggestion on ${platform} (#1522)`, () => {
    const words = [
      "AI suggestion",
      session.firstWeekSuggestionText(suggestion()),
      "From",
      "[PM-0107]",
      "[PM-0112]",
      "[PM-0118]",
      "and 9 more",
      "Wed 30 Dec, 07:58",
    ];

    it("stands in the next step, between its fact and its button", (test) => {
      test.mock.method(Date, "now", () => NEXT_DAY);
      const view = viewOf(onPms);
      const fact = "12 came in switched off, so none has raised work yet";
      const today = screen(
        card({ platform }, { view, ...suggesting(suggestion()) }),
      );
      const at = today.indexOf(fact);
      assert.deepEqual(today.slice(at + 1), [
        ...words,
        "[Review 12 PMs]",
        "[See all six steps]",
      ]);
      const all = screen(
        page({ platform })({ view, ...suggesting(suggestion()) }),
      );
      const row = all.findIndex((said) => said.startsWith("[Step 4 of 6"));
      assert.deepEqual(all.slice(row + 1, row + 11), [
        ...words,
        "[Review 12 PMs]",
        "[Skip Review and switch on your PMs]",
      ]);
      assert.equal(all.filter((said) => said === "AI suggestion").length, 1);
    });

    it("says when it was written and fetched, where Hum can't be reached", (test) => {
      test.mock.method(Date, "now", () => NEXT_DAY);
      const view = viewOf(onPms, { online: false });
      for (const drawn of [
        card(
          { platform },
          { view, ...suggesting(suggestion(), { old: true }) },
        ),
        page({ platform })({
          view,
          ...suggesting(suggestion(), { old: true }),
        }),
      ])
        assert.ok(
          screen(drawn).includes(
            "Written Wed 30 Dec, 07:58. Fetched Wed 30 Dec, 08:15",
          ),
        );
    });

    it("leaves no gap once unsent work here can change it", () => {
      const view = viewOf(onPms);
      for (const show of [
        (props: object) => card({ platform }, { view, ...props }),
        (props: object) => page({ platform })({ view, ...props }),
      ]) {
        const unsure = show(suggesting(suggestion(), { fits: false }));
        assert.deepEqual(screen(unsure), screen(show(nothing)));
        assert.equal(heightOf(unsure), heightOf(show(nothing)));
      }
    });

    it("does nothing but open what it counted", () => {
      const view = viewOf(onPms);
      for (const drawn of [
        card({ platform }, { view, ...suggesting(suggestion()) }),
        page({ platform })({ view, ...suggesting(suggestion()) }),
      ]) {
        const inIt = pressable(drawn).filter((p) => p.props.role === "link");
        assert.equal(inIt.length, 3);
        assert.deepEqual(did(), [], "drawing it does nothing");
        for (const link of inIt) tap(link);
        assert.deepEqual(did(), ["pm PM-0107", "pm PM-0112", "pm PM-0118"]);
      }
    });

    it("reads `AI suggestion` first, then each link alone", () => {
      const drawn = card(
        { platform },
        { view: viewOf(onPms), ...suggesting(suggestion()) },
      );
      const spoken = drawn.parts.filter((p) =>
        String(p.props.accessibilityLabel).startsWith("AI suggestion. "),
      );
      assert.equal(spoken.length, 1);
      assert.equal(spoken[0]?.props.accessible, true);
      const grouped = drawn.parts.filter((p) => p.props.accessible === true);
      for (const link of pressable(drawn))
        assert.ok(
          !grouped.some((p) => p !== link && link.path.startsWith(p.path)),
        );
    });

    it("holds its place with two still bars a screen reader never meets", () => {
      const view = viewOf(onPms);
      for (const show of [
        (props: object) => card({ platform }, { view, ...props }),
        (props: object) => page({ platform })({ view, ...props }),
      ]) {
        const quiet = show(nothing);
        const bars = show(suggesting("waiting"));
        assert.equal(waitingBars(bars).length, 2);
        assert.deepEqual(screen(bars), screen(quiet));
        const hidden = bars.parts.filter(
          (p) =>
            p.props.accessibilityElementsHidden === true &&
            p.props.importantForAccessibility === "no-hide-descendants",
        );
        for (const bar of waitingBars(bars)) {
          assert.ok(hidden.some((p) => bar.path.startsWith(p.path)));
          assert.equal(
            styleOf(bar).backgroundColor,
            humTheme.light.surface,
            "seen on the next step's ground",
          );
        }
        assert.equal(waitingBars(quiet).length, 0);
        const text = show(suggesting(suggestion()));
        assert.ok(
          Math.abs(heightOf(bars) - heightOf(text)) <= 44,
          `${heightOf(bars)} then ${heightOf(text)}`,
        );
      }
    });

    it("leaves no gap when there is nothing to say", () => {
      const view = viewOf(onPms);
      const drawn = card({ platform }, { view });
      assert.ok(!drawn.parts.some((p) => /AI/.test(String(p.props.children))));
      const body = styleOf(
        drawn.parts.find(
          (p) => styleOf(p).backgroundColor === humTheme.light.focusBg,
        ),
      );
      assert.ok(body.gap, "a gap stands only between what is drawn");
    });
  });

it("follows the phone's own store on Today, from bars to words to nothing (#1522)", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const server = hum(onPms);
    server.holdAsks = true;
    const { store } = open(server);
    store.siteOpened(SITE);
    store.inFront({ place: "today", site: SITE });
    await settle();
    const { suggested } = suggesting(null);
    const drawn = () =>
      texts(
        card(
          {},
          {
            view: viewOf(onPms),
            suggested: { ...suggested, writing: store.suggestion },
          },
        ),
      ).map(wordsOf);
    mock.timers.tick(300);
    assert.equal(store.suggestion.current(), "waiting");
    assert.ok(!drawn().includes("AI suggestion"));
    await server.asks[0]?.answer({ kind: "ok", value: suggestion() });
    assert.ok(drawn().includes("AI suggestion"));
    assert.ok(drawn().includes("PM-0107"));
    store.setOnline(false);
    assert.ok(drawn().some((each) => each.startsWith("Written")));
    store.aiRead({ site: SITE, suggestions: false, askHum: true });
    assert.ok(!drawn().includes("AI suggestion"));
    store.close();
  } finally {
    mock.timers.reset();
  }
});

it("cuts no suggestion and keeps every link's target, at every size", () => {
  const long = suggestion({
    total: 1204,
    assets: suggestion().assets.map((each) => ({
      ...each,
      name: "Reciprocating ammonia compressor, cold store annexe",
    })),
    sources: suggestion().sources.map((each) => ({
      ...each,
      code: `${each.code}-PACKAGING`,
    })),
  });
  for (const look of looks)
    for (const list of [
      card(look, { view: viewOf(onPms), ...suggesting(long) }),
      page(look)({
        view: viewOf(onPms),
        ...suggesting(long),
        ask: { asking: false, strip: null, onAsk: () => {} },
      }),
    ]) {
      const drawn = {
        ...list,
        parts: list.parts.filter(
          (part) => !part.path.includes("/TitleWord>/View[0]/"),
        ),
      };
      inside(drawn);
      const theme = humTheme[look.scheme];
      for (const part of texts(drawn)) {
        assert.equal(part.props.numberOfLines, undefined);
        if (!part.path.includes("StepSuggestion")) continue;
        assert.equal(part.props.lines, undefined, wordsOf(part));
        readable(part.props.color, [theme.focusBg]);
      }
      for (const link of pressable(drawn))
        if (link.props.role === "link" || link.props.label === "Ask Hum")
          isTarget(link, look.platform);
    }
});

for (const [day, now, alone, within] of [
  ["that day", NOW, "Today, 09:07", "today, 09:07"],
  ["the next day", NEXT_DAY, "Wed 30 Dec, 09:07", "Wed 30 Dec, 09:07"],
] as const)
  it(`gives when it was written the suggestion's whole width ${day}, with or without more records (#1756)`, (test) => {
    test.mock.method(Date, "now", () => now);
    // Android 15 can want a pixel more than a box sized to these words has, as
    // when they end in 7. It then drops the time to a line the box has no room for.
    const at = new Date("2026-12-30T15:07:00.000Z");
    for (const look of looks)
      for (const total of [3, 4, 1204])
        for (const old of [false, true]) {
          const written = suggestion({ total, written_at: at.toISOString() });
          const props = {
            view: viewOf(onPms, { online: !old }),
            ...suggesting(written, { old }),
          };
          for (const drawn of [card(look, props), page(look)(props)]) {
            const block = drawn.parts.find((p) =>
              String(p.props.accessibilityLabel).startsWith("AI suggestion. "),
            );
            const time = texts(drawn).find(
              (p) =>
                p.path.includes("StepSuggestion") &&
                wordsOf(p).includes(old ? within : alone),
            );
            const name = JSON.stringify({ ...look, total, old });
            assert.ok(block && time, name);
            assert.equal(frame(time.node).width, frame(block.node).width, name);
            assert.equal(time.props.lines, undefined, "it wraps");
            assert.equal(
              texts(drawn).some((p) => /^and [\d,]+ more$/.test(wordsOf(p))),
              total > 3,
            );
          }
        }
  });

describe("Ask Hum from the list (#1522)", () => {
  const ask = (asking = false) => ({
    ask: { asking, strip: null, onAsk: () => calls.push("ask") },
  });

  it("is one outlined button by the count, 44 or 48 high", () => {
    for (const platform of platforms) {
      const drawn = page({ platform })({ view: viewOf(onPms), ...ask() });
      const it = button(drawn, "Ask Hum");
      assert.equal(
        Math.round(frame(it.node).height),
        platform === "ios" ? 44 : 48,
        platform,
      );
      const fill = humTheme.light.ctaPrimaryBg;
      assert.deepEqual(
        pressable(drawn)
          .filter((p) => styleOf(p).backgroundColor === fill)
          .map((p) => p.props.label),
        ["Review 12 PMs"],
      );
      tap(it);
      assert.deepEqual(did(), ["ask"]);
    }
  });

  it("isn't there where the person can't ask, and stays with no suggestion", () => {
    const show = page({});
    const names = (props: object) =>
      pressable(show({ view: viewOf(onPms), ...props })).map(
        (p) => p.props.label,
      );
    assert.ok(!names({ ask: null }).includes("Ask Hum"));
    assert.ok(names(ask()).includes("Ask Hum"));
    assert.ok(
      names({ ...ask(), view: viewOf(onPms, { online: false }) }).includes(
        "Ask Hum",
      ),
    );
  });

  it("takes a screen reader back to it once its sheet closes", () => {
    const show = page({});
    const view = viewOf(onPms);
    landed.length = 0;
    show({ view, ...ask() });
    show({ view, ...ask(true) });
    assert.equal(landed.length, 0);
    const back = show({ view, ...ask() });
    assert.deepEqual(landed, [{ host: button(back, "Ask Hum").path }]);
    show({ view, ...ask() });
    assert.equal(landed.length, 1);
    show({ view, ...ask(true) });
    show({ view, ...ask(), covered: true });
    assert.equal(landed.length, 1, "a job opened over the list has the focus");
  });
});

describe("where the list goes and whose it is (#1517)", () => {
  it("opens each step's own screen", () => {
    const opened: string[] = [];
    const note = (what: string) => () => void opened.push(what);
    const { steps } = week({ close: { counts: { complete: 0 } } });
    for (const step of steps)
      openStep(step, {
        ready: note("ready"),
        addAsset: note("add asset"),
        printLabels: note("print"),
        people: note("people"),
        pms: note("pms"),
        tab: (id) => void opened.push(id),
      });
    assert.deepEqual(opened, [
      "add asset",
      "print",
      "people",
      "pms",
      "work",
      "reports",
    ]);
  });

  it("opens only the complete ones when there are any", () => {
    const opened: string[] = [];
    const never = () => assert.fail("not this step's screen");
    const [, , , , close] = week().steps;
    const [, , , , unknown] = week({ close: "unknown" }).steps;
    for (const step of [close, unknown])
      openStep(step, {
        addAsset: never,
        printLabels: never,
        people: never,
        pms: never,
        tab: (id) => void opened.push(id),
        ready: () => void opened.push("ready"),
      });
    assert.deepEqual(opened, ["ready", "work"]);
  });

  it("knows the site of a list it hasn't read yet", () => {
    const admin = session.withRole(session.sampleSession, "Admin");
    const here = session.currentSite(admin);
    const state = { ...stateOf(week()), list: null, known: here.id };
    assert.equal(firstWeekSite(state, admin)?.id, here.id);
    assert.equal(waitingFor(state), "loading");
    assert.equal(waitingFor({ ...state, failed: true }), "failed");
    assert.equal(
      waitingFor({ ...state, failed: true, online: false }),
      "offline",
    );
    assert.equal(waitingFor({ ...state, known: null }), null);
    assert.equal(waitingFor(stateOf(week())), null);
  });

  it("comes back to the page from a step's tab, and closes on any other tab", () => {
    const away = {
      siteId: SITE,
      from: "more",
      away: true,
      step: "close",
    } as const;
    assert.deepEqual(afterTab(away, "more"), { ...away, away: false });
    assert.deepEqual(afterTab(away, "inbox"), away);
    assert.equal(afterTab({ ...away, away: false }, "inbox"), null);
    assert.equal(afterTab(null, "home"), null);
  });

  it("is for an Admin at the list's own site only", () => {
    const admin = session.withRole(session.sampleSession, "Admin");
    const here = session.currentSite(admin);
    const state = stateOf(week({}, { site_id: here.id }));
    assert.equal(firstWeekSite(state, admin)?.id, here.id);
    const planner = session.withRole(session.sampleSession, "Planner");
    assert.equal(
      firstWeekSite(state, {
        ...planner,
        companyRole: null,
        rolesAt: { [here.code]: ["Planner"] },
      }),
      null,
    );
    assert.equal(firstWeekSite(stateOf(week()), admin), null);
    assert.equal(
      isAdminSomewhere({ ...planner, companyRole: null, rolesAt: {} }),
      false,
    );
  });

  it("asks #1493's routes, and takes only their own answers", async () => {
    const asked: [string, string, unknown][] = [];
    let reply: [number, unknown] = [200, { saved: true }];
    const api = firstWeekApi(SERVER, "token-1", {
      fetch: async (url, init) => {
        asked.push([
          init.method ?? "",
          url.slice(SERVER.length),
          init.body ? JSON.parse(String(init.body)) : undefined,
        ]);
        return new Response(JSON.stringify(reply[1]), { status: reply[0] });
      },
    });
    await api.skip(INSTALL, "labels", true);
    await api.hide(INSTALL, false);
    await api.completionSeen(INSTALL);
    assert.equal((await api.reportOpened(INSTALL, SITE, null)).kind, "ok");
    reply = [200, {}];
    assert.equal((await api.hide(INSTALL, true)).kind, "unreachable");
    reply = [200, week()];
    assert.deepEqual(await api.read(), { kind: "ok", value: week() });
    reply = [404, { error: "not_found" }];
    assert.equal((await api.read()).kind, "refused");
    assert.deepEqual(asked, [
      [
        "PUT",
        "/api/first-week/steps/labels",
        { install: INSTALL, skipped: true },
      ],
      [
        "PUT",
        "/api/first-week/visibility",
        { install: INSTALL, hidden: false },
      ],
      ["PUT", "/api/first-week/completion-seen", { install: INSTALL }],
      [
        "POST",
        "/api/first-week/report-opened",
        { install: INSTALL, site_id: SITE, report_id: null },
      ],
      ["PUT", "/api/first-week/visibility", { install: INSTALL, hidden: true }],
      ["GET", "/api/first-week", undefined],
      ["GET", "/api/first-week", undefined],
    ]);
  });
});

describe("the first week in the shell (#1517)", () => {
  const read = (file: string) =>
    readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(
      /\s+/g,
      " ",
    );
  const shell = read("src/shell/PhoneShell.tsx");

  it("leads each Home, after a running work order and before the figures", () => {
    for (const at of [
      '{tab === "home" && !todaySource && !roleFrame && existingWeek ? (',
      "firstWeek={firstWeekCard(reviewFilled(roleFrame.sections))}",
      "{firstWeekCard( plateFilled || reviewFilled(under?.sections ?? []), )} {under &&",
    ])
      assert.equal(shell.split(at).length, 2, at);
    assert.match(
      read("src/home/RoleTodayScreen.tsx"),
      /\{firstWeek\} <RoleSections/,
    );
    assert.equal(shell.split("overSettings={firstWeekRow}").length, 3);
  });

  it("ends a visit for complete work with any press of a tab, or another site", () => {
    const selectTab = shell.slice(
      shell.indexOf("const selectTab ="),
      shell.indexOf("const leaveHome ="),
    );
    assert.ok(selectTab.includes("setReadyWork(null);"));
    assert.ok(
      shell.includes(
        "setReadyWork((was) => (was?.siteId === site.id ? was : null)); }, [site.id]);",
      ),
    );
    assert.ok(shell.includes('visit={tab === "work" ? readyWork : null}'));
  });

  it("tells Hum only of the report in front of the person", () => {
    assert.equal(shell.split(".reportOpened(").length, 2);
    assert.ok(shell.includes("const reportOpening = reportInFront({"));
  });

  it("opens a suggestion's asset with Back to the list, and its PM over it (#1522)", () => {
    assert.ok(shell.includes("pm: openWeekPm,"));
    assert.ok(
      shell.includes(
        "setPmTrailIn({ siteId: site.id, pms: [{ pmId, order: null, back: weekBack }], });",
      ),
    );
    assert.ok(
      shell.includes(
        'assets.openAsset(id); selectTab("assets"); setLinkedAsset({ siteId: site.id, id, back: weekBack });',
      ),
    );
    // Only a machine opened from PM compliance goes back elsewhere (#1709).
    assert.ok(
      shell.includes(
        "{ ...linkedAsset, onBack: linkedAsset.report ? backToReport : leaveTab, }",
      ),
    );
    assert.ok(shell.includes("useBack(leaveTab,"));
  });

  it("asks about the site and the list, and only where this phone knows Ask Hum is on (#1522)", () => {
    assert.ok(shell.includes('const about = askWholeSite("first_week");'));
    assert.ok(
      shell.includes("ask && askParts && firstWeek.store.askHumAt(site.id) ?"),
    );
    assert.ok(
      shell.includes(
        "askHumRead( backlogRead.after.site_id, backlogRead.insight.ai, );",
      ),
    );
    assert.ok(
      shell.includes(
        "if (askHumOff) firstWeekStore?.askHumRead(site.id, false);",
      ),
    );
    assert.equal(
      session.askScopeText(askWholeSite("first_week"), ["Dallas Plant 02"]),
      "Dallas Plant 02 · Your first week",
    );
  });

  it("fits its questions to the next step, and hears what AI settings say (#1522)", () => {
    assert.ok(
      shell.includes("firstWeekProgress(firstWeekState.list.steps).next"),
    );
    assert.ok(shell.includes("stillFits(suggestion, locations.assets)"));
    assert.ok(
      read("src/SignedIn.tsx").includes(
        "onRead={(view) => firstWeek?.aiRead(aiNow(view))}",
      ),
    );
    assert.ok(
      read("src/first-week/useFirstWeek.ts").includes(
        "onReturn(AppState, store.returned)",
      ),
    );
  });

  it("is forgotten at every way out that forgets this week's PMs", () => {
    const app = read("App.tsx");
    assert.equal(app.split("phoneWeekPms.clear(").length, 3);
    assert.equal(app.split("phoneFirstWeek.forgetList(").length, 3);
  });
});
