import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { isCompact } from "../src/home/arrange.ts";
import { publishedFaces } from "../src/home/published-board.ts";
import { createPhoneStart, showsOwnHome } from "../src/home/start.ts";
import { type Drawn, h, mount } from "./render-bar.ts";

const DAYS = "60000000-0000-4000-8000-000000000001";
const NIGHTS = "60000000-0000-4000-8000-000000000002";
const NOW = "2026-12-12T18:00:00.000Z";
const settle = async () => {
  for (let at = 0; at < 4; at++)
    await new Promise((resolve) => setImmediate(resolve));
};

const published = (
  id: string,
  name: string,
  revision = 1,
): session.HomeDefault => ({
  id,
  revision,
  name,
  summary: `${name} summary`,
  audience: { level: "site" },
  widgets: [
    {
      kind: "backlog",
      name: "Open work",
      size: "small",
      settings: session.backlogViewSettings(session.openingBacklogView),
    },
    {
      kind: "pm_compliance",
      name: "PMs on time",
      size: "large",
      settings: session.openingPmComplianceView,
    },
  ],
});
const LINE = published("30000000-0000-4000-8000-000000000001", "Line start");
const CREW = published("30000000-0000-4000-8000-000000000002", "Crew start");
const cardOf = ({ widgets: _, ...card }: session.HomeDefault) => card;

const none = { early: 0, late: 0, overdue: 0, skipped: 0 };
const compliance = session.parsePmComplianceAnswer({
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  site: {
    due: 4,
    left_out: 0,
    rate: 100,
    counts: { ...none, on_time: 4, paused: 0, switched_off: 0 },
    shares: { ...none, on_time: 100 },
    target: null,
    state: "no_target_set",
    more_on_time_needed: null,
  },
  crews: [],
  assets: [],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 0,
  definition: { metric: "Counted.", target: null, route: "By asset." },
});
const backlog: session.MonitorSlot<session.BacklogChangeAnswer> = {
  value: {
    site_id: "s1",
    as_of: NOW,
    filters: session.openingBacklogView.filters,
    data: {
      before: {
        state: "available",
        site_id: "s1",
        as_of: NOW,
        definition: "Definition words.",
        orders: [],
        limits: { count: null, hours: null },
      },
      after: {
        state: "available",
        site_id: "s1",
        as_of: NOW,
        definition: "Definition words.",
        orders: [],
        limits: { count: null, hours: null },
      },
      insight: { ai: false, hidden: false, offered: false },
    },
  },
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
};

type Call = "start" | "choose" | "preview" | "names" | "startPhone" | "summary";

/** Hum's side: what is published, and the two starts it keeps. */
function hum() {
  const held = {
    published: [LINE],
    preference: null as session.HomePreference | null,
    phone: null as session.StartingHomeLayout | null,
    layouts: [
      { id: DAYS, revision: 1, name: "Days" },
      { id: NIGHTS, revision: 1, name: "Nights" },
    ],
    refuse: {} as Partial<Record<Call, string>>,
    writes: [] as unknown[],
    previews: [] as string[],
    beforeChoose: () => {},
  };
  const answer = <T>(call: Call, value: () => T) => {
    const error = held.refuse[call];
    if (error === "unreachable") return { kind: "unreachable" as const };
    return error
      ? { kind: "refused" as const, error: { error } }
      : { kind: "ok" as const, value: value() };
  };
  const start = (): session.HomeStartAnswer => {
    const defaults = held.published.map(cardOf);
    return {
      start: session.homeStartOf({
        preference: held.preference,
        hasOwn: false,
        defaults,
      }),
      defaults,
      has_own: false,
    };
  };
  const names = (): session.HomeLayoutNames => ({
    layouts: held.layouts,
    starting: null,
    phone_starting: held.phone,
  });
  return {
    held,
    api: {
      defaults: {
        start: async () => answer("start", start),
        choose: async (choice: session.HomeChoice) => {
          held.beforeChoose();
          return answer("choose", () => {
            held.writes.push(["choose", choice]);
            held.preference = choice;
            return start();
          });
        },
        preview: async (id: string) => {
          held.previews.push(id);
          const found = held.published.find((each) => each.id === id);
          return found
            ? answer("preview", () => found)
            : { kind: "refused" as const, error: { error: "not_found" } };
        },
      },
      layouts: {
        names: async () => answer("names", names),
        startPhone: async (own: session.StartingHomeLayout | null) =>
          answer("startPhone", () => {
            held.writes.push(["startPhone", own]);
            held.phone = own;
            return names();
          }),
      },
      summary: async () => answer("summary", () => compliance),
    },
  };
}

async function open(test: TestContext, server = hum()) {
  const lost: string[] = [];
  const rights = { held: true };
  let changes = 0;
  const start = createPhoneStart({
    siteId: "s1",
    api: server.api,
    may: () => rights.held,
    onLost: (error) => lost.push(error),
    onChanged: () => {
      changes += 1;
    },
  });
  test.after(() => start.close());
  await start.load();
  await settle();
  return { start, held: server.held, lost, rights, changes: () => changes };
}

describe("how Home opens on this phone", () => {
  it("opens the site's default, unless the phone has a start of its own", async (test) => {
    const { start, held } = await open(test);
    assert.equal(start.state().shown?.kind, "default");
    assert.equal(start.state().board?.id, LINE.id);
    assert.equal(showsOwnHome(start.state()), false);

    held.phone = { layout_id: DAYS };
    await start.load();
    assert.partialDeepStrictEqual(start.state().shown, {
      kind: "own",
      view: { layout_id: DAYS },
    });
    assert.equal(start.state().board, null);
    assert.equal(showsOwnHome(start.state()), true);
  });

  it("sets only this phone's start, and shares the others' again", async (test) => {
    const { start, held, changes } = await open(test);
    assert.equal(await start.startPhone({ layout_id: NIGHTS }), true);
    assert.equal(start.state().shown?.kind, "own");
    assert.equal(await start.startPhone(null), true);
    assert.equal(start.state().shown?.kind, "default");
    assert.deepEqual(held.writes, [
      ["startPhone", { layout_id: NIGHTS }],
      ["startPhone", null],
    ]);
    assert.equal(held.preference, null);
    assert.equal(changes(), 2);
  });

  it("refuses a layout removed on another device before it saves", async (test) => {
    const { start, held } = await open(test);
    held.layouts = held.layouts.filter(({ id }) => id !== DAYS);
    assert.equal(await start.startPhone({ layout_id: DAYS }), false);
    assert.equal(start.state().problem, "gone");
    assert.deepEqual(held.writes, []);
  });

  it("adopts a default over the phone's own start, in that order", async (test) => {
    const server = hum();
    server.held.phone = { layout_id: DAYS };
    const { start, held } = await open(test, server);
    assert.equal(await start.use(cardOf(LINE)), true);
    assert.deepEqual(held.writes, [
      ["choose", { kind: "default", id: LINE.id, revision: 1 }],
      ["startPhone", null],
    ]);
    assert.equal(start.state().board?.id, LINE.id);
  });

  it("says so when only the other devices changed, and a retry finishes it", async (test) => {
    const server = hum();
    server.held.phone = { layout_id: DAYS };
    server.held.refuse.startPhone = "unreachable";
    const { start, held } = await open(test, server);
    assert.equal(await start.use(cardOf(LINE)), false);
    assert.equal(start.state().problem, "phone_kept");
    assert.equal(start.state().shown?.kind, "own");
    held.refuse = {};
    assert.equal(await start.use(cardOf(LINE)), true);
    assert.equal(start.state().problem, null);
    assert.equal(start.state().shown?.kind, "default");
  });

  it("goes back to the person's own layout on every device", async (test) => {
    const { start, held } = await open(test);
    assert.equal(await start.useOwn(), true);
    assert.deepEqual(held.writes, [["choose", { kind: "own" }]]);
    assert.equal(showsOwnHome(start.state()), true);
  });
});

describe("rights to a published layout", () => {
  it("previews without saving, and only what is offered to the person", async (test) => {
    const server = hum();
    server.held.published = [LINE, CREW];
    const { start, held } = await open(test, server);
    assert.equal(start.state().shown?.kind, "choose");
    assert.deepEqual(held.previews, []);
    start.preview("30000000-0000-4000-8000-000000000009");
    assert.equal(start.state().preview, null);
    start.preview(CREW.id);
    await settle();
    assert.deepEqual(held.previews, [CREW.id]);
    assert.deepEqual(start.state().preview?.state().layout.value?.data, CREW);
    assert.deepEqual(held.writes, []);
    assert.equal(start.state().shown?.kind, "choose");
  });

  it("closes a preview withdrawn while it is open", async (test) => {
    const server = hum();
    server.held.published = [LINE, CREW];
    const { start, held } = await open(test, server);
    start.preview(CREW.id);
    await settle();
    held.published = [LINE];
    await start.refresh();
    await settle();
    assert.equal(start.state().preview, null);
    assert.equal(start.state().problem, "gone");
  });

  it("saves nothing once the layout was withdrawn", async (test) => {
    const { start, held } = await open(test);
    held.published = [];
    assert.equal(await start.use(cardOf(LINE)), false);
    assert.equal(start.state().problem, "gone");
    assert.deepEqual(held.writes, []);
    assert.equal(showsOwnHome(start.state()), true);
  });

  it("asks for another look when it was published again since", async (test) => {
    const { start, held } = await open(test);
    const next = published(LINE.id, "Line start", 2);
    held.published = [next];
    assert.equal(await start.use(cardOf(LINE)), false);
    assert.equal(start.state().problem, "changed");
    assert.deepEqual(held.writes, []);
    assert.equal(await start.use(cardOf(next)), true);
  });

  it("takes Hum's refusal when it changed between the check and the save", async (test) => {
    const { start, held } = await open(test);
    held.beforeChoose = () => {
      held.published = [published(LINE.id, "Line start", 2)];
      held.refuse.choose = "home_default_changed";
    };
    assert.equal(await start.use(cardOf(LINE)), false);
    assert.equal(start.state().problem, "changed");
    assert.equal(start.state().opened?.start.defaults[0]?.revision, 2);
  });

  it("neither previews nor saves after the person's role ends", async (test) => {
    const { start, held, rights } = await open(test);
    const before = held.previews.length;
    rights.held = false;
    start.preview(LINE.id);
    assert.equal(await start.use(cardOf(LINE)), false);
    assert.equal(await start.startPhone({ layout_id: DAYS }), false);
    assert.equal(held.previews.length, before);
    assert.deepEqual(held.writes, []);
  });

  it("drops everything when access or the session ends", async (test) => {
    for (const [error, told] of [
      ["session_ended", ["session_ended"]],
      ["not_found", []],
    ] as const) {
      const { start, held, lost } = await open(test);
      held.refuse.start = error;
      await start.load();
      assert.partialDeepStrictEqual(start.state(), {
        status: "lost",
        opened: null,
        shown: null,
        board: null,
      });
      assert.deepEqual(lost, told);
    }
  });

  it("keeps the person's own widgets on show when the start can't be read", async (test) => {
    const server = hum();
    server.held.refuse.start = "unreachable";
    const { start } = await open(test, server);
    assert.equal(start.state().status, "failed");
    assert.equal(showsOwnHome(start.state()), true);
  });
});

describe("a published layout's widgets", () => {
  it("shows this reader's figures in the published order", async (test) => {
    const { start } = await open(test);
    const state = start.state().board?.state();
    assert.ok(state);
    const faces = publishedFaces(state, backlog);
    assert.deepEqual(
      faces.map(({ face, size }) => [face.name, face.state, size]),
      [
        ["Open work", "shown", "small"],
        ["PMs on time", "shown", "large"],
      ],
    );
    assert.deepEqual(faces[1]?.face.opens, {
      kind: "pm_compliance",
      view: session.openingPmComplianceView,
    });
  });

  it("withholds the layout once access has gone unconfirmed too long", async (test) => {
    const { start } = await open(test);
    const board = start.state().board;
    assert.ok(board?.state().layout.value);
    const later = Date.now() + session.MONITOR_EXPIRES_MS;
    test.mock.method(Date, "now", () => later);
    assert.equal(board.state().layout.expired, true);
    assert.deepEqual(publishedFaces(board.state(), backlog), []);
  });
});

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: choosing how Home opens`, () => {
    async function screen(
      test: TestContext,
      server = hum(),
      online = true,
      refreshNoted = false,
    ) {
      const opened = await open(test, server);
      const spoken: string[] = [];
      const mounted = mount(
        {
          platform,
          fontScale: 1,
          width: 360,
          sync: { kind: "synced" } as never,
        },
        "home/HomeStart.tsx",
        "HomeStart",
        {
          ...session,
          t,
          isCompact,
          publishedFaces,
          useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
          AccessibilityInfo: {
            announceForAccessibility: (text: string) => spoken.push(text),
          },
          TextButton: ({
            label,
            accessibilityLabel = label,
            disabled,
            onPress,
          }: Record<string, unknown>) =>
            h("Press", {
              label: accessibilityLabel,
              onPress: disabled ? undefined : onPress,
            }),
        },
        ["home/HomeCards.tsx", "home/HomeWidgets.tsx"],
      );
      const show = (): Drawn => {
        const drawn = mounted
          .show(() => ({
            home: {
              start: opened.start,
              arrange: { subscribe: () => () => {}, state: () => ({}) },
              monitor: {
                subscribe: () => () => {},
                current: () => ({ widgets: { backlog } }),
                retry: async () => {},
              },
            },
            online,
            refreshNoted,
            timeZone: "America/Chicago",
          }))
          .at(-1);
        assert.ok(drawn);
        return drawn;
      };
      const button = (label: string) => {
        const found = show().parts.find(
          ({ type, props }) => type === "Press" && props.label === label,
        );
        assert.ok(found, `no button ${label}`);
        return found.props;
      };
      const press = async (label: string) => {
        const { onPress } = button(label);
        assert.ok(typeof onPress === "function", `${label} is off`);
        onPress();
        await settle();
      };
      const said = () =>
        show()
          .parts.filter(({ type }) => type === "HumText")
          .map(({ props }) => String(props.children));
      return { ...opened, button, press, said, spoken };
    }

    it("says it couldn't load only where Home doesn't say so already", async (test) => {
      const refusing = () => {
        const server = hum();
        server.held.refuse.start = "unreachable";
        return server;
      };
      const alone = await screen(test, refusing());
      assert.deepEqual(alone.said(), [t("mobile.home.m5.start.loadFailed")]);
      alone.button(t("mobile.home.m5.retry"));
      const noted = await screen(test, refusing(), true, true);
      assert.throws(noted.said, /the screen draws nothing/);
    });

    it("gives this phone its own start from the layout's name", async (test) => {
      const { press, button, held, said, spoken } = await screen(test);
      await press("Home layout, Line start");
      assert.deepEqual(button("Same as your other devices, Line start").state, {
        checked: true,
      });
      await press("Nights");
      assert.deepEqual(held.writes, [["startPhone", { layout_id: NIGHTS }]]);
      assert.deepEqual(button("Nights").state, { checked: true });
      button("Home layout, Nights");
      const done = "This phone now opens with Nights";
      assert.ok(said().includes(done));
      assert.deepEqual(spoken, platform === "ios" ? [done] : []);
    });

    it("asks about a tie, and previews before anything is saved", async (test) => {
      const server = hum();
      server.held.published = [LINE, CREW];
      const { press, button, held, said } = await screen(test, server);
      assert.ok(said().includes("Choose how Home opens"));
      assert.ok(said().includes("Crew start summary"));
      await press("Preview Crew start");
      assert.ok(said().includes("Preview of Crew start"));
      assert.ok(said().includes("PMs on time"));
      assert.deepEqual(held.writes, []);
      await press("Use Crew start");
      assert.deepEqual(held.writes, [
        ["choose", { kind: "default", id: CREW.id, revision: 1 }],
      ]);
      button("Home layout, Crew start");
    });

    it("turns every change off while offline and says why", async (test) => {
      const { press, button, said } = await screen(test, hum(), false);
      await press("Home layout, Line start");
      assert.equal(button("Nights").onPress, undefined);
      assert.equal(button("Preview Line start").onPress, undefined);
      assert.ok(said().includes("Connect to Hum to change how Home opens."));
    });
  });
