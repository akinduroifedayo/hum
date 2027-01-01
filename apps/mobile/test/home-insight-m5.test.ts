import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, type TestContext } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { BacklogError } from "../src/backlog/api.ts";
import type { InsightChoice } from "../src/backlog/insight-choice.ts";
import { createHomeInsight, homeInsightView } from "../src/home/insight.ts";
import { createInsightJobs } from "../src/home/insight-jobs.ts";
import { codeOf } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const THEN = "2026-12-15T15:00:00.000Z";
const NOW = "2026-12-22T15:00:00.000Z";
const LATER = "2026-12-22T15:05:00.000Z";
const OBSERVED = { from: THEN, to: NOW };
const HEADLINE =
  "Backlog went from 1 on 15 Dec 2026, 09:00 to 4 on 22 Dec 2026, 09:00.";
const FLOAT_ERROR = 0.01;
const copy = session.backlogChangeCopy;
const settle = () => new Promise((resolve) => setImmediate(resolve));

const order = (id: string): session.BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: null,
  locations: [{ id: "loc-1", code: null, name: "Line 3" }],
  assigned: [],
});
const backlog = (as_of: string, ids: string[]): session.Backlog => ({
  state: "available",
  site_id: "s1",
  as_of,
  definition: "Definition words.",
  orders: ids.map(order),
  limits: { count: 2, hours: null },
});
const answer = (
  insight: Partial<session.BacklogInsight> = {},
  as_of = NOW,
): session.BacklogChangeAnswer => ({
  before: backlog(THEN, ["1"]),
  after: backlog(as_of, ["1", "2", "3", "4"]),
  insight: { ai: true, hidden: false, offered: true, ...insight },
});
type Write = Answer<null, BacklogError>;
type Read = session.MonitorRead<session.BacklogChangeAnswer>;
const read = (data = answer()): Read => ({
  kind: "ok",
  value: {
    site_id: "s1",
    as_of: data.after.as_of,
    filters: session.openingBacklogView.filters,
    data,
  },
});
const failed: Read = { kind: "failed", reason: "no_connection" };

async function phone(test: TestContext, first: Read = read()) {
  const server = {
    next: first as Read | Promise<Read>,
    write: { kind: "ok", value: null } as Write | Promise<Write>,
    asked: [] as unknown[],
    lost: [] as string[],
    saved: [] as InsightChoice[],
  };
  const monitor = session.createMonitor({
    reads: {
      widget: async (widget) =>
        (widget === "backlog" ? await server.next : failed) as never,
      pin: async () => ({ kind: "failed", reason: "failed" }),
    },
    filters: session.openingBacklogView.filters,
  });
  const insight = createHomeInsight({
    api: {
      dismiss: async (as_of) => {
        server.asked.push(["dismiss", as_of]);
        return server.write;
      },
      setInsights: async (hidden) => {
        server.asked.push(["hidden", hidden]);
        return server.write;
      },
    },
    monitor,
    onLost: (error) => server.lost.push(error),
    onSaved: (choice) => server.saved.push(choice),
  });
  test.after(() => {
    monitor.close();
    insight.close();
  });
  await settle();
  const view = () => homeInsightView(monitor.current(), insight.state());
  return { server, monitor, insight, view };
}

describe("Home's Insight on the phone", () => {
  it("drops a dismissed change even when the refresh fails, and keeps the rest", async (test) => {
    const { server, monitor, insight, view } = await phone(test);
    assert.equal(view().change?.after.orders.length, 4);
    server.next = failed;
    await insight.dismiss(NOW);
    assert.deepEqual(server.asked, [["dismiss", NOW]]);
    assert.equal(view().change, null);
    const now = monitor.current().view;
    assert.equal(now.evidence?.joined.length, 3);
    assert.deepEqual(now.warnings, [{ measure: "count", limit: 2 }]);
  });

  for (const [choice, choose] of [
    ["dismissed", (insight) => insight.dismiss(NOW)],
    ["hidden", (insight) => insight.setHidden(true)],
  ] as [
    string,
    (insight: ReturnType<typeof createHomeInsight>) => Promise<void>,
  ][])
    it(`stays ${choice} when an answer asked for before lands late`, async (test) => {
      const { server, monitor, insight, view } = await phone(test);
      let late = (_: Read) => {};
      server.next = new Promise<Read>((resolve) => {
        late = resolve;
      });
      const reading = monitor.retry("backlog");
      server.next = failed;
      await choose(insight);
      late(read(answer({}, LATER)));
      await reading;
      await settle();
      assert.equal(view().change, null);
      assert.equal(view().hidden, choice === "hidden");
    });

  it("takes a choice saved in Reports, and passes on its own once saved", async (test) => {
    const { server, insight, view } = await phone(test);
    server.next = failed;
    await insight.settle({ kind: "dismiss", as_of: NOW });
    assert.equal(view().change, null);
    assert.deepEqual([server.asked, server.saved], [[], []]);
    await insight.setHidden(true);
    server.write = { kind: "unreachable" };
    await insight.setHidden(false);
    assert.deepEqual(server.saved, [{ kind: "hide", hidden: true }]);
  });

  it("keeps the current change when Reports dismisses an earlier date", async (test) => {
    const { server, insight, view } = await phone(test);
    server.next = failed;
    await insight.settle({ kind: "dismiss", as_of: THEN });
    assert.equal(view().change?.after.as_of, NOW);
    assert.equal(view().hidden, false);
  });

  it("keeps a newer change that arrived while a dismissal was being saved", async (test) => {
    const { server, monitor, insight, view } = await phone(test);
    let saved = (_: Write) => {};
    server.write = new Promise<Write>((resolve) => {
      saved = resolve;
    });
    const dismissing = insight.dismiss(NOW);
    server.next = read(answer({}, LATER));
    await monitor.retry("backlog");
    server.next = failed;
    saved({ kind: "ok", value: null });
    await dismissing;
    assert.equal(view().change?.after.as_of, LATER);
    assert.deepEqual(server.saved, [{ kind: "dismiss", as_of: NOW }]);
  });

  it("stays hidden when a dismissal from Reports settles afterwards", async (test) => {
    const { server, insight, view } = await phone(test);
    server.next = failed;
    await insight.setHidden(true);
    for (const as_of of [THEN, NOW]) {
      await insight.settle({ kind: "dismiss", as_of });
      assert.deepEqual([view().change, view().hidden], [null, true]);
    }
  });

  it("follows Hum's next answer over the saved choice, even on the same date", async (test) => {
    const { server, monitor, insight, view } = await phone(test);
    server.next = failed;
    await insight.setHidden(true);
    assert.equal(view().hidden, true);
    server.next = read(answer());
    await monitor.retry("backlog");
    assert.equal(view().hidden, false);
    assert.equal(view().change?.after.as_of, NOW);
  });

  it("offers a later change that Hum finds material again", async (test) => {
    const { server, insight, monitor, view } = await phone(test);
    server.next = read(answer({ offered: false }));
    await insight.dismiss(NOW);
    assert.equal(view().change, null);
    server.next = read(answer({}, LATER));
    await monitor.retry("backlog");
    assert.equal(view().change?.after.as_of, LATER);
  });

  it("hides and shows Insights again", async (test) => {
    const { server, insight, view } = await phone(test);
    server.next = failed;
    await insight.setHidden(true);
    assert.deepEqual([view().change, view().hidden], [null, true]);
    server.next = read(answer({}, LATER));
    await insight.setHidden(false);
    assert.deepEqual(server.asked, [
      ["hidden", true],
      ["hidden", false],
    ]);
    assert.equal(view().hidden, false);
    assert.ok(view().change);
  });

  it("keeps the change and says so when a choice isn't saved", async (test) => {
    const { server, insight, view } = await phone(test);
    server.write = { kind: "unreachable" };
    await insight.dismiss(NOW);
    assert.ok(view().change);
    assert.equal(insight.state().work, "failed");
  });

  it("shows nothing with AI off, after access ends or unconfirmed too long", async (test) => {
    const off = await phone(
      test,
      read(answer({ ai: false, hidden: true, offered: false })),
    );
    const nothing = { change: null, hidden: false, staleSince: null };
    assert.deepEqual(off.view(), nothing);
    assert.ok(off.monitor.current().view.evidence);

    const refused = await phone(test);
    refused.server.write = {
      kind: "refused",
      error: { error: "not_found" },
    };
    refused.server.next = { kind: "lost", loss: "access" };
    await refused.insight.dismiss(NOW);
    assert.deepEqual(refused.view(), nothing);
    assert.deepEqual(refused.server.lost, []);

    const old = await phone(test);
    const later = Date.now() + session.MONITOR_EXPIRES_MS;
    test.mock.method(Date, "now", () => later);
    assert.deepEqual(old.view(), nothing);
  });

  it("reports an ended session once and reads nothing more", async (test) => {
    const { server, insight, monitor } = await phone(test);
    server.write = { kind: "refused", error: { error: "session_ended" } };
    server.next = read(answer({}, LATER));
    await insight.dismiss(NOW);
    assert.deepEqual(server.lost, ["session_ended"]);
    assert.equal(monitor.current().widgets.backlog.value?.as_of, NOW);
  });
});

type Reply = Answer<session.BacklogChangeAnswer, BacklogError>;
const noConnection: Reply = { kind: "unreachable" };
const refusedAs = (error: BacklogError["error"]): Reply => ({
  kind: "refused",
  error: { error },
});

async function jobsOf(test: TestContext) {
  const home = await phone(test);
  const asked = {
    reply: { kind: "ok", value: answer() } as Reply | Promise<Reply>,
    ranges: [] as unknown[],
    lost: [] as string[],
  };
  const heard = new Set<() => void>();
  const jobs = createInsightJobs({
    api: {
      change: async (range) => {
        asked.ranges.push(range);
        return asked.reply;
      },
    },
    monitor: home.monitor,
    dates: OBSERVED,
    onLost: (loss) => asked.lost.push(loss),
    refreshes: (listener) => {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  });
  const ids = () => jobs.current().evidence?.after.orders.map(({ id }) => id);
  return { ...home, asked, heard, jobs, ids };
}

describe("the jobs behind Home's Insight", () => {
  it("keeps the dates observed while Home moves on to later ones", async (test) => {
    const { server, monitor, asked, heard, jobs, ids } = await jobsOf(test);
    const stop = jobs.subscribe(() => {});
    test.after(stop);
    await jobs.refresh();
    server.next = read(answer({}, LATER));
    await monitor.retry("backlog");
    assert.equal(monitor.current().view.evidence?.after.as_of, LATER);

    const fewer = answer();
    fewer.after.orders.pop();
    asked.reply = { kind: "ok", value: fewer };
    for (const again of heard) again();
    await settle();
    assert.deepEqual(asked.ranges, [OBSERVED, OBSERVED]);
    assert.equal(jobs.current().evidence?.before.as_of, THEN);
    assert.equal(jobs.current().evidence?.after.as_of, NOW);
    assert.deepEqual(ids(), ["1", "2", "3"]);
    assert.equal(jobs.current().evidence?.joined.length, 2);
  });

  it("refreshes only while its page is open", async (test) => {
    const { heard, jobs } = await jobsOf(test);
    assert.equal(heard.size, 0);
    const stops = [jobs.subscribe(() => {}), jobs.subscribe(() => {})];
    assert.equal(heard.size, 1);
    for (const stop of stops) stop();
    assert.equal(heard.size, 0);
  });

  it("never shows an answer for other dates", async (test) => {
    const { asked, jobs, ids } = await jobsOf(test);
    await jobs.refresh();
    asked.reply = { kind: "ok", value: answer({}, LATER) };
    await jobs.refresh();
    assert.equal(jobs.current().stale, true);
    assert.equal(jobs.current().evidence?.after.as_of, NOW);
    assert.equal(ids()?.length, 4);
  });

  it("keeps what Home showed after a failed read, until Home reads again", async (test) => {
    const { server, monitor, asked, jobs, ids } = await jobsOf(test);
    asked.reply = noConnection;
    await jobs.refresh();
    assert.equal(jobs.current().checked, true);
    assert.equal(jobs.current().stale, true);
    assert.equal(ids()?.length, 4);
    server.next = read(answer({}, LATER));
    await monitor.retry("backlog");
    assert.equal(jobs.current().shown, null);
  });

  it("drops every job once access or the session ends", async (test) => {
    for (const [error, loss] of [
      ["not_found", "access"],
      ["session_ended", "session"],
    ] as const) {
      const { asked, jobs } = await jobsOf(test);
      await jobs.refresh();
      asked.reply = refusedAs(error);
      await jobs.refresh();
      const { lost, shown, evidence } = jobs.current();
      assert.deepEqual([lost, shown, evidence], [loss, null, null]);
      assert.deepEqual(asked.lost, [loss]);
    }

    const { server, monitor, jobs } = await jobsOf(test);
    await jobs.refresh();
    server.next = { kind: "lost", loss: "access" };
    await monitor.retry("backlog");
    assert.equal(jobs.current().lost, "access");
    assert.equal(jobs.current().evidence, null);
  });

  it("shows nothing unconfirmed too long", async (test) => {
    const { jobs } = await jobsOf(test);
    await jobs.refresh();
    const later = Date.now() + session.MONITOR_EXPIRES_MS;
    test.mock.method(Date, "now", () => later);
    assert.equal(jobs.current().shown, null);
    assert.equal(jobs.current().evidence, null);
  });
});

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const stubs = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, stub(name)]));
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter(({ type }) => typeof type === "function" && type.name === name)
    .map(({ props }) => props);
const said = (drawn: Drawn) =>
  drawn.parts
    .filter(({ type }) => type === "HumText")
    .map(({ props }) => String(props.children));
const run = (value: unknown) => {
  assert.ok(typeof value === "function");
  value();
};
const useSyncExternalStore = (_: unknown, current: () => unknown) => current();

for (const platform of ["ios", "android"] as const)
  describe(`the Insight on ${platform}`, () => {
    const world: World = {
      platform,
      fontScale: 1,
      width: 360,
      sync: { kind: "synced" } as never,
    };

    async function card(test: TestContext, first?: Read) {
      const home = await phone(test, first);
      const opened: unknown[] = [];
      const mounted = mount(
        world,
        "home/HomeInsight.tsx",
        "HomeInsight",
        {
          ...session,
          t,
          homeInsightView,
          useSyncExternalStore,
          ...stubs("TextButton"),
        },
        ["home/HomeCards.tsx", "home/HomeWidgets.tsx"],
      );
      const show = (online = true) => {
        const drawn = mounted
          .show(() => ({
            home,
            timeZone: "America/Chicago",
            online,
            onOpenJobs: (dates: unknown) => opened.push(["jobs", dates]),
            onOpenReport: (dates: unknown) => opened.push(["report", dates]),
            onAsk: online
              ? (dates: unknown) => opened.push(["ask", dates])
              : undefined,
          }))
          .at(-1);
        assert.ok(drawn);
        return drawn;
      };
      const link = (label: string, online = true) => {
        const found = show(online).parts.find(
          ({ type, props }) => type === "Press" && props.label === label,
        );
        assert.ok(found, label);
        return found;
      };
      const button = (label: string, online = true) => {
        const found = named(show(online), "TextButton").find(
          (props) => props.label === label,
        );
        assert.ok(found, label);
        return found;
      };
      return { ...home, opened, show, link, button };
    }

    it("states the change and where, and leads to its evidence", async (test) => {
      const { opened, show, link } = await card(test);
      assert.ok(said(show()).includes(HEADLINE));
      assert.ok(said(show()).includes("Line 3 went from 1 to 4."));
      for (const label of [copy.viewJobs, "Open in Reports", copy.askHum]) {
        const found = link(label);
        const { height } = frame(found.node);
        const target = platform === "ios" ? 44 : 48;
        assert.ok(height > target - FLOAT_ERROR, `${label}: ${height}`);
        run(found.props.onPress);
      }
      assert.deepEqual(opened, [
        ["jobs", OBSERVED],
        ["report", OBSERVED],
        ["ask", OBSERVED],
      ]);
    });

    it("explains with recorded facts only", async (test) => {
      const { show, link } = await card(test);
      assert.ok(!said(show()).includes("3 work orders joined."));
      run(link(copy.explain).props.onPress);
      const facts = said(show());
      assert.ok(facts.includes("3 work orders joined."));
      assert.equal(facts.filter((text) => text === HEADLINE).length, 1);
      assert.equal(link(copy.closeExplain).props.state instanceof Object, true);
    });

    it("dismisses the change it shows, and only online", async (test) => {
      const { server, link } = await card(test);
      const off = (label: string, online: boolean) => {
        const { state } = link(label, online).props;
        return (
          state instanceof Object &&
          "disabled" in state &&
          state.disabled === true
        );
      };
      for (const label of [copy.dismiss, copy.hide]) {
        assert.equal(off(label, false), true);
        assert.equal(off(label, true), false);
      }
      run(link(copy.dismiss).props.onPress);
      assert.deepEqual(server.asked, [["dismiss", NOW]]);
    });

    it("leaves a way back once Insights are hidden", async (test) => {
      const { server, show, button } = await card(
        test,
        read(answer({ hidden: true, offered: false })),
      );
      assert.ok(!said(show()).includes(HEADLINE));
      run(button(copy.show).onPress);
      assert.deepEqual(server.asked, [["hidden", false]]);
    });

    it("asks without a date once the change is out of date", async (test) => {
      const { server, monitor, opened, show, link } = await card(test);
      server.next = failed;
      await monitor.retry("backlog");
      assert.ok(said(show()).some((text) => /^Couldn’t refresh/.test(text)));
      run(link(copy.askHum).props.onPress);
      assert.deepEqual(opened, [["ask", null]]);
    });

    async function jobs(test: TestContext) {
      const home = await jobsOf(test);
      const opened: string[] = [];
      const mounted = mount(
        world,
        "home/InsightJobs.tsx",
        "InsightJobsBody",
        {
          ...session,
          t,
          codeOf,
          useSyncExternalStore,
          usePad: () => ({}),
          ...stubs("InfoRow", "LoadFailed", "Note", "Section", "SkeletonRows"),
        },
        ["backlog/BacklogChangeSection.tsx"],
      );
      const show = (over: Record<string, unknown> = {}) => {
        const drawn = mounted
          .show(() => ({
            jobs: home.jobs,
            timeZone: "America/Chicago",
            online: true,
            covered: false,
            asking: false,
            openable: new Set(["2"]),
            onOpenOrder: (id: string) => opened.push(id),
            ...over,
          }))
          .at(-1);
        assert.ok(drawn);
        return drawn;
      };
      return { ...home, opened, show };
    }

    it("checks access before it lists the dated jobs", async (test) => {
      const { asked, opened, show } = await jobs(test);
      let reply = (_: Reply) => {};
      asked.reply = new Promise<Reply>((resolve) => {
        reply = resolve;
      });
      const waiting = show();
      assert.equal(named(waiting, "SkeletonRows").length, 1);
      assert.equal(named(waiting, "InfoRow").length, 0);
      reply({ kind: "ok", value: answer() });
      await settle();
      const ready = show();
      assert.deepEqual(
        named(ready, "Section").flatMap(({ title }) => title ?? []),
        [
          "1 work order on 15 Dec 2026, 09:00",
          "4 work orders on 22 Dec 2026, 09:00",
        ],
      );
      const rows = named(ready, "InfoRow");
      run(rows.find(({ label }) => label === "Job 2")?.onPress);
      assert.deepEqual(opened, ["2"]);
      assert.equal(
        rows.find(({ label }) => label === "Job 3")?.onPress,
        undefined,
      );
    });

    it("checks the same dates again on return and around Ask Hum, dropping a revoked job", async (test) => {
      const { asked, show } = await jobs(test);
      show();
      await settle();
      const visit = async (over: Record<string, unknown>, reads: number) => {
        show(over);
        await settle();
        assert.equal(asked.ranges.length, reads, JSON.stringify(over));
      };
      await visit({}, 1);
      await visit({ covered: true }, 1);
      const fewer = answer();
      fewer.after.orders = fewer.after.orders.filter(({ id }) => id !== "2");
      asked.reply = { kind: "ok", value: fewer };
      await visit({}, 2);
      await visit({ asking: true }, 3);
      await visit({}, 4);
      assert.ok(asked.ranges.every((range) => range === OBSERVED));

      const back = show();
      const labels = named(back, "InfoRow").map(({ label }) => label);
      assert.ok(!labels.includes("Job 2"));
      assert.ok(labels.includes(HEADLINE.replace("to 4 on", "to 3 on")));
      assert.deepEqual(
        named(back, "Section").flatMap(({ title }) => title ?? []),
        [
          "1 work order on 15 Dec 2026, 09:00",
          "3 work orders on 22 Dec 2026, 09:00",
        ],
      );
    });

    it("lists no job once access has ended", async (test) => {
      const { asked, show } = await jobs(test);
      asked.reply = refusedAs("not_found");
      show();
      await settle();
      const ended = show();
      assert.equal(named(ended, "Note").length, 1);
      assert.equal(named(ended, "InfoRow").length, 0);
    });

    it("keeps confirmed jobs readable offline", async (test) => {
      const { show } = await jobs(test);
      const drawn = show({ online: false });
      assert.ok(named(drawn, "InfoRow").some(({ label }) => label === "Job 2"));
    });
  });

describe("the Insight in the shell", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const shell = source("shell/PhoneShell.tsx");

  it("opens its jobs over Home, for the Home they came from", () => {
    assert.match(
      shell,
      /tab === "home" && insightIn\?\.home === phoneHome \? insightIn : null/,
    );
    assert.match(
      shell,
      /const rootCovered =[\s\S]*?insightJobs !== null \|\|[\s\S]*?;/,
    );
    assert.match(shell, /jobs: phoneHome\.insightJobs\(dates\)/);
    assert.match(shell, /jobs=\{insightJobs\.jobs\}/);
    assert.match(shell, /askWholeSite\("backlog", insightJobs\.jobs\.dates\)/);
  });

  it("opens the whole site's change in Reports on its dates, until Reports closes", () => {
    assert.match(
      shell,
      /backlog\.visit\(openingBacklogView\);\s*if \(status\.connection === "online"\)\s*backlogChange\.compare\(dates, "jobs"\);\s*else backlogChange\.show\("jobs"\);\s*setBacklogSite\(site\.id\);/,
    );
    assert.match(
      shell,
      /if \(backlogOpen\) return;\s*backlog\?\.leave\(\);\s*backlogChange\?\.compareNow\(\);/,
    );
  });

  it("shares a saved choice between Home and Reports", () => {
    const signedIn = source("SignedIn.tsx");
    assert.match(signedIn, /homeInsight\.current\?\.settle\(choice\)/);
    assert.match(signedIn, /backlogChange\?\.settle\(choice\)/);
    assert.match(
      signedIn,
      /homeInsight\.current = phoneHome\?\.insight \?\? null;/,
    );
  });
});
