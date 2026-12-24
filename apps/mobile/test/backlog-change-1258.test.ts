import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { BacklogChangeApi, BacklogError } from "../src/backlog/api.ts";
import { backlogChangeStore } from "../src/backlog/change-store.ts";
import type { InsightChoice } from "../src/backlog/insight-choice.ts";
import { backlogStore } from "../src/backlog/store.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

type Reply = Answer<session.BacklogChangeAnswer, BacklogError>;
type Write = Answer<null, BacklogError>;

const order = (id: string, priority: 1 | 3 = 3): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: "as-1", code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: "loc-1", code: null, name: "Line 3" }],
  assigned: [],
});
const backlog = (
  as_of: string,
  orders: session.BacklogOrder[],
): session.Backlog => ({
  state: "available",
  site_id: "s1",
  as_of,
  definition: "Definition words.",
  orders,
  limits: { count: 3, hours: null },
});
const answer = (
  insight: Partial<session.BacklogInsight> = {},
  minute = "00",
): session.BacklogChangeAnswer => ({
  before: backlog(`2026-12-15T15:${minute}:00.000Z`, [order("1")]),
  after: backlog(`2026-12-22T15:${minute}:00.000Z`, [
    order("1"),
    order("2", 1),
    order("3", 1),
    order("4"),
  ]),
  insight: { ai: true, hidden: false, offered: true, ...insight },
});
const ok = <T>(value: T) => ({ kind: "ok" as const, value });
const refused = { kind: "refused" as const, error: { error: "not_found" } };
const unreachable = { kind: "unreachable" as const };

function phone(first: Reply = ok(answer())) {
  const server = {
    next: first as Reply | Promise<Reply>,
    write: ok(null) as Write | Promise<Write>,
    reply: ok({ state: "answered", levels: [1] }) as Answer<
      session.BacklogFollowUpAnswer,
      BacklogError
    >,
    asked: [] as unknown[],
    ranges: [] as unknown[],
    saved: [] as InsightChoice[],
  };
  const api: BacklogChangeApi = {
    change: async (range) => {
      server.ranges.push(range);
      return server.next;
    },
    dismiss: async (as_of) => {
      server.asked.push(["dismiss", as_of]);
      return server.write;
    },
    setInsights: async (hidden) => {
      server.asked.push(["hidden", hidden]);
      return server.write;
    },
    causes: async (from, to) => {
      server.asked.push(["causes", from, to]);
      return ok({
        state: "answered" as const,
        causes: [{ kind: "shared_asset" as const, order_ids: ["2", "3"] }],
      });
    },
    followUp: async (question) => {
      server.asked.push(["follow-up", question]);
      return server.reply;
    },
  };
  const store = backlogChangeStore({
    api,
    now: () => 1,
    onLost: () => assert.fail("no session ends here"),
    onSaved: (choice) => server.saved.push(choice),
  });
  const offered = () => store.read().saved?.value.insight.offered;
  return { store, server, offered };
}

describe("the phone's Backlog change copy", () => {
  it("drops the observation once dismissed, even if the refresh fails", async () => {
    const { store, server, offered } = phone();
    await store.load();
    assert.equal(offered(), true);
    server.next = unreachable;
    await store.dismiss();
    assert.deepEqual(server.asked, [["dismiss", "2026-12-22T15:00:00.000Z"]]);
    assert.equal(offered(), false);
    assert.equal(store.read().saved?.value.after.orders.length, 4);
  });

  it("ignores a read that started before the dismissal", async () => {
    const { store, server, offered } = phone();
    await store.load();
    let late = (_: Reply) => {};
    server.next = new Promise<Reply>((done) => {
      late = done;
    });
    const running = store.load();
    const dismissing = store.dismiss();
    server.next = ok(answer({ offered: false }, "02"));
    await dismissing;
    late(ok(answer({}, "01")));
    await running;
    assert.equal(offered(), false);
    assert.match(store.read().saved?.value.after.as_of ?? "", /15:02/);
  });

  it("takes a choice saved on Home, even if the refresh fails", async () => {
    const { store, server, offered } = phone();
    const dismissed = {
      kind: "dismiss",
      as_of: "2026-12-22T15:00:00.000Z",
    } as const;
    await store.settle(dismissed);
    assert.deepEqual(server.ranges, []);
    await store.load();
    server.next = unreachable;
    await store.settle(dismissed);
    assert.equal(offered(), false);
    assert.deepEqual([server.asked, server.saved], [[], []]);
    await store.settle({ kind: "hide", hidden: true });
    assert.equal(store.read().saved?.value.insight.hidden, true);
  });

  it("keeps its observation when Home dismisses another date", async () => {
    const { store, server, offered } = phone();
    await store.load();
    server.next = unreachable;
    await store.settle({ kind: "dismiss", as_of: "2026-12-22T15:05:00.000Z" });
    assert.equal(offered(), true);
  });

  it("dismisses only the dates shown when it was asked, not those opened since", async () => {
    const { store, server, offered } = phone();
    await store.load();
    let saved = (_: Write) => {};
    server.write = new Promise<Write>((done) => {
      saved = done;
    });
    const dismissing = store.dismiss();
    server.next = ok(answer({}, "05"));
    store.compare(
      { from: "2026-12-15T15:05:00.000Z", to: "2026-12-22T15:05:00.000Z" },
      "jobs",
    );
    await store.load();
    server.next = unreachable;
    saved(ok(null));
    await dismissing;
    assert.deepEqual(server.saved, [
      { kind: "dismiss", as_of: "2026-12-22T15:00:00.000Z" },
    ]);
    assert.match(store.read().saved?.value.after.as_of ?? "", /15:05/);
    assert.equal(offered(), true);
  });

  it("follows Hum's next answer over the saved choice on the same dates", async () => {
    const { store, server, offered } = phone();
    const hidden = () => store.read().saved?.value.insight.hidden;
    await store.load();
    server.next = unreachable;
    await store.setHidden(true);
    assert.deepEqual([hidden(), offered()], [true, false]);
    server.next = ok(answer());
    await store.load();
    assert.deepEqual([hidden(), offered()], [false, true]);
  });

  it("passes on its own choice only once Hum saved it", async () => {
    const { store, server } = phone();
    await store.load();
    server.write = unreachable;
    await store.dismiss();
    assert.deepEqual(server.saved, []);
    server.write = ok(null);
    await store.dismiss();
    await store.setHidden(true);
    assert.deepEqual(server.saved, [
      { kind: "dismiss", as_of: "2026-12-22T15:00:00.000Z" },
      { kind: "hide", hidden: true },
    ]);
  });

  it("compares the dates asked for, never showing others, until it compares now", async () => {
    const { store, server } = phone();
    const shown = () => store.read().saved?.value.after.as_of;
    await store.load();
    const range = {
      from: "2026-12-15T15:05:00.000Z",
      to: "2026-12-22T15:05:00.000Z",
    };
    server.next = ok(answer({}, "05"));
    store.compare(range, "jobs");
    assert.equal(shown(), undefined);
    assert.equal(store.panel().view, "jobs");
    await store.load();
    assert.equal(shown(), range.to);
    server.next = ok(answer({}, "09"));
    store.compareNow();
    await store.load();
    assert.equal(shown(), "2026-12-22T15:09:00.000Z");
    assert.deepEqual(server.ranges, [null, range, null]);
  });

  it("keeps the observation and says so when a dismissal fails", async () => {
    const { store, server, offered } = phone();
    await store.load();
    server.write = unreachable;
    await store.dismiss();
    assert.equal(offered(), true);
    assert.equal(store.panel().work, "failed");
  });

  it("drops its copy when a write shows access has ended", async () => {
    const { store, server } = phone();
    await store.load();
    server.next = refused;
    server.write = refused;
    await store.setHidden(true);
    await store.load();
    assert.deepEqual(store.read(), { saved: null, status: "gone" });
  });

  it("shows possible causes only beside the dates they were asked about", async () => {
    const { store, server } = phone();
    await store.load();
    await store.findCauses();
    assert.equal(store.panel().causes?.state, "answered");
    server.next = ok(answer({}, "05"));
    await store.load();
    assert.equal(store.panel().causes, null);
  });

  it("keeps a follow-up on its own dates until the jobs change", async () => {
    const { store, server } = phone();
    await store.load();
    await store.askFollowUp("show P1");
    server.next = ok(answer({}, "05"));
    await store.load();
    assert.equal(
      store.panel().followUp?.about.after.as_of,
      "2026-12-22T15:00:00.000Z",
    );
    server.next = unreachable;
    await store.load();
    assert.notEqual(store.panel().followUp, null);

    const changed = answer({}, "06");
    changed.after.orders.pop();
    server.next = ok(changed);
    await store.load();
    assert.equal(store.panel().followUp, null);
  });

  it("drops the last follow-up when the next one fails or access ends", async () => {
    const { store, server } = phone();
    await store.load();
    await store.askFollowUp("show P1");
    server.reply = unreachable;
    await store.askFollowUp("by priority");
    assert.equal(store.panel().followUp, null);
    assert.equal(store.panel().work, "failed");
    server.reply = refused;
    server.next = refused;
    await store.askFollowUp("by priority");
    await store.load();
    assert.equal(store.read().status, "gone");
    assert.equal(store.panel().followUp, null);
  });
});

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);

it("tells the screen about a panel change until it stops listening", () => {
  const { store } = phone();
  let heard = 0;
  const stop = store.subscribe(() => {
    heard += 1;
  });
  const version = store.version();
  store.show("jobs");
  assert.equal(heard, 1);
  assert.notEqual(store.version(), version);
  stop();
  store.show(null);
  assert.equal(heard, 1);
});

for (const platform of ["ios", "android"] as const)
  it(`${platform}: keeps the change on the report while a filter narrows the jobs`, async () => {
    let current = answer().after;
    const store = backlogStore({
      api: { read: async () => ok(current) },
      now: () => 1,
      onLost: () => assert.fail("no session ends here"),
    });
    await store.load();
    const m = mount(
      { platform, fontScale: 1, width: 390, sync: { kind: "synced" } as never },
      "backlog/BacklogScreen.tsx",
      "BacklogBody",
      {
        ...session,
        codeOf,
        usePad: () => ({}),
        useComplianceStore: () => {},
        ...Object.fromEntries(
          ["InfoRow", "QuietLine", "SearchEmpty", "Section", "Segments"].map(
            (name) => [name, stub(name)],
          ),
        ),
      },
    );
    const show = (priority: string | null) => {
      store.show(
        session.filterBacklog(session.openingBacklogView, "priority", priority),
      );
      const drawn = m
        .show(() => ({
          store,
          timeZone: "America/Chicago",
          online: true,
          covered: true,
          openable: null,
          change: h(stub("BacklogChange")),
          onOpenOrder: () => {},
        }))
        .at(-1);
      assert.ok(drawn);
      assert.equal(named(drawn, "BacklogChange").length, 1);
      return {
        count: named(drawn, "InfoRow")[0]?.label,
        targets: named(drawn, "InfoRow")
          .map((row) => String(row.detail))
          .filter((detail) => detail.startsWith("target at most")),
        clear: named(drawn, "QuietLine").map((line) => line.text),
        noMatches: named(drawn, "SearchEmpty").length,
      };
    };
    const filtered = { targets: [], clear: [], noMatches: 0 };
    assert.deepEqual(show(null), {
      ...filtered,
      count: "4 work orders",
      targets: ["target at most 3 · Over target"],
    });
    assert.deepEqual(show("1"), { ...filtered, count: "2 work orders" });
    const none = { ...filtered, count: "0 work orders", noMatches: 1 };
    assert.deepEqual(show("4"), none);

    current = backlog("2026-12-22T15:05:00.000Z", []);
    await store.load();
    assert.deepEqual(show("1"), none);
    assert.deepEqual(show(null), {
      ...filtered,
      count: "0 work orders",
      targets: ["target at most 3 · On target"],
      clear: ["Backlog is clear"],
    });
  });

for (const platform of ["ios", "android"] as const)
  describe(`the Backlog change on ${platform}`, () => {
    const world: World = {
      platform,
      fontScale: 1,
      width: 390,
      sync: { kind: "synced" } as never,
    };
    function screen(store: ReturnType<typeof phone>["store"]) {
      const opened: string[] = [];
      const announced: string[] = [];
      const m = mount(
        world,
        "backlog/BacklogChangeSection.tsx",
        "BacklogChangeSection",
        {
          ...session,
          codeOf,
          usePad: () => ({}),
          useComplianceStore: () => {},
          Keyboard: { dismiss: () => {} },
          AccessibilityInfo: {
            announceForAccessibility: (text: string) => announced.push(text),
          },
          ...Object.fromEntries(
            [
              "Field",
              "FieldGroup",
              "InfoRow",
              "LoadFailed",
              "Section",
              "SkeletonRows",
              "ActionButton",
            ].map((name) => [name, stub(name)]),
          ),
        },
      );
      const show = async ({ online = true, covered = false } = {}) => {
        const props = {
          store,
          timeZone: "America/Chicago",
          online,
          covered,
          openable: new Set(["2"]),
          onOpenOrder: (id: string) => opened.push(id),
        };
        m.show(() => props);
        await new Promise((done) => setImmediate(done));
        const drawn = m.show(() => props).at(-1);
        assert.ok(drawn);
        return drawn;
      };
      const labels = async (over = {}) =>
        named(await show(over), "InfoRow").map((row) => String(row.label));
      const press = async (label: string) => {
        const row = named(await show(), "InfoRow").find(
          (r) => r.label === label,
        );
        assert.ok(typeof row?.onPress === "function", label);
        row.onPress();
      };
      const ask = async (question: string) => {
        const type = named(await show(), "Field")[0]?.onChangeText;
        assert.ok(typeof type === "function");
        type(question);
        const send = named(await show(), "ActionButton")[0]?.onPress;
        assert.ok(typeof send === "function");
        send();
        return show();
      };
      return { opened, announced, show, labels, press, ask };
    }

    it("answers a typed question with links, and keeps it on return", async () => {
      const { store, server } = phone();
      const page = screen(store);
      await page.show();
      await page.press("Ask Hum");
      assert.equal(named(await page.show(), "Field")[0]?.autoFocus, true);
      await page.ask("show P1");
      const text =
        "2 matching work orders on 22 Dec 2026, 09:00, compared with 15 Dec 2026, 09:00.";
      assert.deepEqual(server.asked, [["follow-up", "show P1"]]);
      assert.deepEqual(page.announced, [text]);
      await page.press("Job 2");
      assert.deepEqual(page.opened, ["2"]);
      await page.show({ covered: true });
      const labels = await page.labels();
      assert.ok(labels.includes(text));
      assert.deepEqual(
        labels.filter((label) => label.startsWith("Job ")),
        ["Job 2", "Job 3"],
      );
    });

    it("says what it can answer, beside the buttons that still work", async () => {
      const { store, server } = phone(
        ok(answer({ hidden: true, offered: false })),
      );
      server.reply = ok({ state: "unsupported" });
      const page = screen(store);
      await page.show();
      await page.press("Ask Hum");
      await page.ask("why did it rise?");
      const labels = await page.labels();
      assert.ok(labels.some((l) => /only answer about priority here/.test(l)));
      assert.ok(!labels.some((label) => label.startsWith("Job ")));
      for (const label of ["View jobs", "By priority", "Show Insights"])
        assert.ok(labels.includes(label), label);
      const offline = await page.show({ online: false });
      assert.equal(named(offline, "ActionButton")[0]?.disabled, true);
    });

    it("states the change, opens the dated jobs and keeps them open on return", async () => {
      const page = screen(phone().store);
      assert.equal(
        named(await page.show(), "Section")[0]?.title,
        "Whole-site change over 7 days",
      );
      const [headline] = await page.labels();
      assert.equal(
        headline,
        "Backlog went from 1 on 15 Dec 2026, 09:00 to 4 on 22 Dec 2026, 09:00.",
      );
      await page.press("View jobs");
      await page.press("Job 2");
      assert.deepEqual(page.opened, ["2"]);
      await page.show({ covered: true });
      const back = await page.show();
      assert.deepEqual(
        named(back, "Section")
          .slice(1)
          .map((s) => s.title),
        [
          "1 work order on 15 Dec 2026, 09:00",
          "4 work orders on 22 Dec 2026, 09:00",
        ],
      );
    });

    it("answers by priority and separates facts from possible causes", async () => {
      const page = screen(phone().store);
      await page.show();
      await page.press("By priority");
      assert.deepEqual(
        named(await page.show(), "Section")
          .slice(1)
          .map((s) => s.title),
        ["P1 went from 0 to 2.", "P3 went from 1 to 2."],
      );
      await page.press("Explain");
      await page.press("Find possible causes");
      const sections = named(await page.show(), "Section");
      assert.deepEqual(
        sections.slice(1).map((s) => s.title),
        ["What changed", "Possible causes"],
      );
      assert.match(String(sections[2]?.foot), /Not confirmed/);
    });

    it("keeps the facts and jobs with AI off, and nothing after access ends", async () => {
      const off = screen(
        phone(ok(answer({ ai: false, offered: false }))).store,
      );
      assert.deepEqual(await off.labels(), [
        "View jobs",
        "Explain",
        "By priority",
      ]);
      const { store } = phone(refused);
      await assert.rejects(screen(store).show(), /the screen draws nothing/);
      assert.equal(store.read().status, "gone");
    });
  });
