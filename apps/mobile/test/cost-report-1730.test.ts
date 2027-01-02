import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as costPageModel from "@hum/session/cost-page";
import {
  type CostPageAnswer,
  costPageFile,
  costPageQuery,
} from "@hum/session/cost-page";
import { csvText } from "@hum/session/csv-text";
import { humTheme } from "@hum/tokens";
import {
  answerOf,
  blind,
  december,
  FAN,
  november,
  olderBlind,
  PUMP,
  posting,
  SEAL,
  SERVICE,
  unrated,
  withoutLabour,
} from "../../../packages/session/test/cost-page-fixture.ts";
import { costReportApi } from "../src/reports/cost-api.ts";
import { type CostStore, costStore } from "../src/reports/cost-store.ts";
import { type Look, platforms, styleOf } from "./draw-part.ts";
import { at, settle } from "./phone-reports-1350-draw.ts";
import { overviewProps, walk } from "./phone-reports-1350-samples.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The Cost page on iPhone and Android (#1730): the store it reads through and
// the screens it draws, with the approved sample's invented figures.

const down = { kind: "unreachable" as const };
const ok = (value: CostPageAnswer) => ({ kind: "ok" as const, value });
const refused = (error: "not_found" | "session_ended") => ({
  kind: "refused" as const,
  error: { error },
});
type Reply = Awaited<
  ReturnType<Parameters<typeof costStore>[0]["api"]["read"]>
>;

/** A store whose answers a test gives when it is ready. */
function held() {
  const asked: { query: string; answer: (reply: Reply) => void }[] = [];
  const lost: string[] = [];
  const store = costStore({
    api: {
      read: (query) =>
        new Promise((answer) =>
          asked.push({ query, answer }),
        ) as Promise<Reply>,
    },
    now: () => Date.parse("2026-12-29T15:00:00.000Z"),
    onLost: (error) => lost.push(error),
  });
  const reply = async (n: number, answer: Reply) => {
    asked[n]?.answer(answer);
    await settle();
  };
  return { store, asked, lost, reply };
}

async function loaded(value: CostPageAnswer = answerOf()) {
  const net = held();
  void net.store.load();
  await net.reply(0, ok(value));
  return net;
}

const files = ["reports/CostScreen.tsx", "reports/ReportParts.tsx"];

interface Shown {
  drawn: () => Drawn;
  press: (label: string) => Promise<void>;
  says: () => string[];
  opened: { record: string; id: string }[];
  shared: { csv: string; name: string }[];
  messages: string[];
  closed: () => number;
  set: (props: Record<string, unknown>) => void;
}

function show(
  store: CostStore,
  look: Look = {},
  props: Record<string, unknown> = {},
): Shown {
  const opened: Shown["opened"] = [];
  const shared: Shown["shared"] = [];
  const messages: string[] = [];
  let closed = 0;
  let given = {
    store,
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    online: true,
    covered: false,
    ask: null,
    backLabel: "Reports",
    holds: () => true,
    onOpen: (to: { record: string; id: string }) => opened.push(to),
    share: async (csv: string, name: string) => shared.push({ csv, name }),
    onMessage: (text: string) => messages.push(text),
    onClose: () => {
      closed += 1;
    },
    ...props,
  };
  const page = at(
    "reports/CostScreen.tsx",
    "CostScreen",
    { ...look, more: files },
    {
      ...costPageModel,
      csvText,
      findNodeHandle: (node: unknown) => node,
    },
  );
  const drawn = () => page(given);
  return {
    drawn,
    says: () => heard(drawn()),
    press: async (label) => {
      const line = heard(drawn()).find((each) => each.startsWith(`[${label}`));
      const named = /^\[(.*)\]( chosen)?$/s.exec(line ?? "")?.[1];
      assert.ok(named, `no button ${label} in:\n${heard(drawn()).join("\n")}`);
      tap(drawn(), named);
      await settle();
    },
    opened,
    shared,
    messages,
    closed: () => closed,
    set: (next) => {
      given = { ...given, ...next };
    },
  };
}
const text = (page: Shown) => page.says().join("\n");

describe("the phone's cost figures", () => {
  it("are read for the dates chosen, signed in, from the site's own address", async () => {
    const calls: [string, string | null][] = [];
    const api = costReportApi("https://hum.example.test", "tok", "s 1", {
      fetch: async (url, init) => {
        calls.push([
          String(url),
          new Headers(init?.headers as HeadersInit).get("authorization"),
        ]);
        return Response.json(answerOf());
      },
    });
    const query = costPageQuery({
      period: { kind: "fixed", from: "2026-12-01", to: "2026-12-28" },
      compare: false,
    });
    assert.equal((await api.read(query)).kind, "ok");
    assert.deepEqual(calls, [
      [
        "https://hum.example.test/api/sites/s%201/cost-report?from=2026-12-01&to=2026-12-28&compare=none",
        "Bearer tok",
      ],
    ]);
  });

  it("stay until the new dates replace them all at once", async () => {
    const { store, asked, reply } = await loaded();
    store.choose({ period: { kind: "rolling", days: 84 } });
    assert.equal(asked.at(-1)?.query, "days=84");
    assert.equal(store.state().waiting, true);
    assert.equal(store.state().shown?.value.current.postings.length, 8);
    await reply(1, ok(answerOf([posting("2026-12-04", "parts", 7, "Belt")])));
    assert.equal(store.state().waiting, false);
    assert.equal(store.state().shown?.value.current.postings.length, 1);
  });

  it("never come from an answer to dates left since", async () => {
    const { store, reply } = await loaded();
    store.choose({ period: { kind: "rolling", days: 84 } });
    store.choose({ period: { kind: "rolling", days: 1 } });
    await reply(1, ok(answerOf([])));
    assert.equal(store.state().waiting, true);
    assert.equal(store.state().shown?.value.current.postings.length, 8);
  });

  for (const [error, lost] of [
    ["not_found", []],
    ["session_ended", ["session_ended"]],
  ] as const)
    it(`leave nothing behind once Hum answers ${error}`, async () => {
      const net = await loaded();
      net.store.choose({ asset: PUMP.id, open: { by: "all" } });
      void net.store.load();
      await net.reply(1, refused(error));
      assert.equal(net.store.state().shown, null);
      assert.equal(net.store.place().asset, null);
      assert.equal(net.store.place().open, null);
      assert.deepEqual(net.lost, lost);
    });

  it("say nothing after the page's access has closed", async () => {
    const net = held();
    void net.store.load();
    net.store.close();
    await net.reply(0, ok(answerOf()));
    assert.equal(net.store.state().shown, null);
  });
});

const closed = (version = 2) => ({ cost: false, version });
const opened = (version = 1) => ({ cost: true, version });
/** Anything only labour brings: its person, its money, or a total with it. */
const LABOUR = /Dana Reyes|1,900|5,400|38 h/;

describe("the phone's cost once labour cost is closed or opened here", () => {
  it("drops every figure, charge, filter and place, and reads again", async () => {
    const { store, asked, reply } = await loaded();
    store.setLabour(opened());
    assert.ok(store.state().shown, "the setting it was read under");
    store.choose({
      asset: PUMP.id,
      location: "l-1",
      view: "change",
      compare: false,
      open: { by: "asset", key: PUMP.id },
      earlier: true,
    });
    await reply(1, ok(answerOf()));
    store.scroll.page.current = 400;
    store.setLabour(closed());
    assert.equal(store.state().shown, null);
    assert.equal(store.state().waiting, false);
    const { period, ...place } = store.place();
    assert.deepEqual(
      [place.asset, place.location, place.open, place.earlier],
      [null, null, null, false],
    );
    // The dates and the view say nothing about labour.
    assert.deepEqual([place.compare, place.view], [false, "change"]);
    assert.ok(period);
    assert.equal(store.scroll.page.current, 0);
    void store.load();
    assert.equal(asked.length, 3);
    await reply(2, ok(withoutLabour()));
    assert.equal(store.state().shown?.value.current.excludes_labour, true);
  });

  it("never takes labour from a read that began before it", async () => {
    const { store, asked, reply } = await loaded();
    store.setLabour(opened());
    void store.load();
    store.setLabour(closed());
    // The same dates, asked again although the first answer is still out.
    void store.load();
    assert.equal(asked.length, 3);
    await reply(1, ok(answerOf()));
    assert.equal(store.state().shown, null);
    await reply(2, ok(withoutLabour()));
    await reply(1, ok(answerOf()));
    assert.equal(store.state().shown?.value.current.excludes_labour, true);
  });

  it("reads again when it is opened, rather than bring an old answer back", async () => {
    const { store, reply } = await loaded(withoutLabour());
    store.setLabour(closed());
    void store.load();
    await reply(1, ok(withoutLabour()));
    store.setLabour(opened(3));
    assert.equal(store.state().shown, null);
    void store.load();
    await reply(2, ok(answerOf()));
    assert.equal(store.state().shown?.value.current.excludes_labour, false);
  });

  it("drops what it read when it opened and closed again between two syncs", async () => {
    const { store } = await loaded();
    store.setLabour(closed(2));
    const again = await loaded();
    again.store.setLabour(opened(1));
    again.store.setLabour(opened(5));
    assert.ok(again.store.state().shown, "another change to the setting");
    again.store.setLabour(closed(6));
    void again.store.load();
    await again.reply(1, ok(answerOf()));
    again.store.setLabour(closed(8));
    assert.equal(again.store.state().shown, null);
    assert.equal(store.state().shown, null);
  });

  it("takes nothing away while the phone doesn't know, or for a Manager", async () => {
    const { store } = await loaded();
    store.setLabour(null);
    store.setLabour({ cost: true, version: 0 });
    store.setLabour({ cost: true, version: 0 });
    store.setLabour(null);
    assert.ok(store.state().shown);
  });
});

for (const platform of platforms)
  describe(`the Cost page on ${platform}`, () => {
    const look: Look = { platform };

    it("shows where it went, with every figure in words", async () => {
      const { store } = await loaded();
      const page = show(store, look);
      const says = page.says();
      for (const line of [
        "What maintenance cost, US dollars",
        "$5,400",
        "$900 more in US dollars than 3 to 30 Nov",
        "€260 Freight is not in this total.",
        "[Open it on WO-2857]",
        "Services, $2,000",
        "Labour, $1,900",
        "Parts, $1,000",
        "Other, $500",
        "[GP-401 Glycol Pump, 4,200, 78% of spend, 2,800 before]",
        "[EF-3 Exhaust Fan, 1,200, 22% of spend, 1,700 before]",
        "[Corrective, 3,900, 72% of spend, 2,600 before]",
        "[Direct, no job, 500, 9% of spend, 400 before]",
        "[Show 6 charges and 1 return]",
      ])
        assert.ok(says.includes(line), `${line}\n\nin:\n${says.join("\n")}`);
    });

    it("shows what changed, and only what opens is a button", async () => {
      const { store } = await loaded();
      const page = show(store, look);
      await page.press("What changed");
      const says = page.says();
      for (const line of [
        "3 to 30 Nov, $4,500",
        "[Corrective, $1,300 more in US dollars, 2,600 to 3,900]",
        "[Preventive, $500 less in US dollars, 1,500 to 1,000]",
        "1 to 28 Dec, $5,400",
        "Cost more in US dollars",
        "Cost less in US dollars",
        "[GP-401 Glycol Pump, $1,400 more in US dollars, 2,800 to 4,200]",
      ])
        assert.ok(says.includes(line), `${line}\n\nin:\n${says.join("\n")}`);
    });

    it("draws each bar on one scale, less as an outline", async () => {
      const { store } = await loaded();
      const page = show(store, look);
      const bars = (drawn: Drawn) =>
        drawn.parts
          .filter(
            (part) =>
              styleOf(part).height === 12 &&
              styleOf(part).flexDirection === "row",
          )
          .map(({ kids, node }) => ({ ...frame(node), kids: kids.map(frame) }));
      const filled = (drawn: Drawn, color: string) =>
        drawn.parts
          .filter((part) => styleOf(part).backgroundColor === color)
          .map(({ node }) => frame(node))
          .filter(({ height }) => height === 12);
      const { dataSeries1, dataLastPeriod } = humTheme.light;
      const near = (a: number, b: number) =>
        assert.ok(Math.abs(a - b) <= 2, `${a} is not ${b}`);
      const spend = page.drawn();
      const across = bars(spend)[0]?.width ?? 0;
      assert.equal(bars(spend).length, 4);
      // 1,000 of each asset's services on a scale to 2,000, 2 apart.
      const [lead] = filled(spend, dataSeries1);
      const [rest] = filled(spend, dataLastPeriod);
      assert.ok(lead && rest);
      near(lead.width, across / 2);
      assert.equal(Math.round(rest.x - (lead.x + lead.width)), 2);
      await page.press("What changed");
      const change = page.drawn();
      const outlined = change.parts
        .filter((part) => styleOf(part).borderWidth === 1.5)
        .map(({ node }) => frame(node))
        .filter(({ height }) => height === 12);
      // 4,500, then +1,300, −500 and +100, then 5,400, on a scale to 6,000.
      const solid = filled(change, dataSeries1);
      const at = (value: number) => lead.x + (across * value) / 6000;
      assert.equal(outlined.length, 1);
      near(solid[0]?.x ?? 0, at(4500));
      near(solid[0]?.width ?? 0, (across * 1300) / 6000);
      near(outlined[0]?.x ?? 0, at(5300));
      near(outlined[0]?.width ?? 0, (across * 500) / 6000);
      near(solid[1]?.x ?? 0, at(5300));
      near(solid[2]?.width ?? 0, (across * 5400) / 6000);
    });

    it("is a row at the end of Reports", async () => {
      let went = 0;
      const page = await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        overviewProps({
          props: {
            onOpenCost: () => {
              went += 1;
            },
          },
        }),
        ["Cost"],
        look,
      );
      assert.ok(heard(page.drawn).includes("[Cost, What maintenance cost]"));
      assert.equal(went, 1);
    });

    it("opens a row's charges on a page of their own, and comes back", async () => {
      const { store } = await loaded();
      const page = show(store, look);
      await page.press("What changed");
      await page.press("Corrective");
      const says = text(page);
      assert.match(says, /Cost, 1 to 28 Dec/);
      assert.match(says, /\$3,900/);
      assert.match(says, /\$1,300 more in US dollars than 3 to 30 Nov/);
      assert.match(says, /\[Show 3 to 30 Nov\]/);
      assert.match(says, /\[Open WO-2857, Replace mechanical seal\]/);
      assert.match(says, /\[Seal kit and bearings, 900, Parts, 8 Dec\]/);
      assert.match(says, /\[Freight, €260, Other, 10 Dec\. Not in total\]/);
      await page.press("Show 3 to 30 Nov");
      assert.match(text(page), /Cost, 3 to 30 Nov/);
      assert.match(text(page), /\$2,600/);
      await page.press("Show 1 to 28 Dec");
      await page.press("Seal kit and bearings");
      assert.deepEqual(page.opened, [{ record: "work_order", id: SEAL.id }]);
      store.choose({ open: null });
      assert.equal(store.place().view, "change");
      assert.match(text(page), /Cost more in US dollars/);
    });

    it("starts at the first 50 charges each time its dates are swapped", async () => {
      const many = (day: string, name: string) =>
        Array.from({ length: 60 }, (_, n) =>
          posting(day, "parts", 10, `${name} ${n}`),
        );
      const { store } = await loaded(
        answerOf(many("2026-12-10", "New"), many("2026-11-10", "Old")),
      );
      const page = show(store, look);
      await page.press("What changed");
      await page.press("Corrective");
      const count = (name: string) =>
        page.says().filter((line) => line.startsWith(`[${name} `)).length;
      // A page drawn again would open where it was last scrolled to.
      const opensAt = () =>
        page
          .drawn()
          .parts.filter(({ props }) => props.onScroll)
          .map(({ props }) => props.contentOffset);
      const first = opensAt();
      store.scroll.charges.current = 400;
      assert.equal(count("New"), 50);
      for (const [dates, name, other] of [
        ["3 to 30 Nov", "Old", "New"],
        ["1 to 28 Dec", "New", "Old"],
        ["3 to 30 Nov", "Old", "New"],
      ] as const) {
        await page.press("Show all 60");
        assert.equal(count(other), 60);
        await page.press(`Show ${dates}`);
        assert.deepEqual([count(name), count(other)], [50, 0], dates);
        assert.deepEqual(opensAt(), first, "the same page");
        assert.equal(store.scroll.charges.current, 400);
      }
    });

    it("links only to records this phone holds", async () => {
      const { store } = await loaded();
      const page = show(store, look, { holds: () => false });
      assert.doesNotMatch(text(page), /\[Open it on/);
      await page.press("Show 6 charges");
      const says = text(page);
      assert.match(says, /^Seal kit and bearings, 900, Parts, 8 Dec$/m);
      assert.doesNotMatch(says, /\[Seal kit|\[Open WO/);
    });

    it("leaves no trace of labour for someone who may not see it", async () => {
      const labourJob = {
        id: "0b000000-0000-4000-8000-000000009999",
        code: "WO-9999",
        work_type: "safety" as const,
      };
      const seen = async (rows: ReturnType<typeof december>) => {
        const { store } = await loaded(withoutLabour(rows));
        const page = show(store, look);
        const spend = text(page);
        await page.press("What changed");
        const change = text(page);
        await page.press("Show 5 charges and 1 return");
        return [spend, change, text(page)];
      };
      const same = december();
      const more = [
        ...same,
        posting("2026-12-20", "labour", 777, "Example Person", {
          work_order: labourJob,
        }),
      ];
      const shown = await seen(same);
      assert.deepEqual(shown, await seen(more));
      const [spend = "", change = ""] = shown;
      assert.match(spend, /\$3,500\nExcluding labour/);
      assert.match(spend, /Labour, Not shown/);
      assert.match(spend, /66% of spend/);
      assert.doesNotMatch(
        spend,
        /\d before|Compared with|38 h|have a labour rate/,
      );
      assert.match(
        change,
        /Not compared with 3 to 30 Nov, because these figures leave labour out\./,
      );
      assert.doesNotMatch(change, /\[Corrective|Cost more/);
    });

    it("says what has no rate, and compares nothing until it has one", async () => {
      const { store } = await loaded(
        answerOf(unrated(), november(), {
          cost: { states_missing_rates: true } as never,
        }),
      );
      const page = show(store, look);
      const says = text(page);
      assert.match(says, /What maintenance cost, known so far, US dollars/);
      assert.match(
        says,
        /\$5,000\n8 h have no rate\n\[Open the 8 h on WO-2857\]/,
      );
      assert.match(says, /\[GP-401 Glycol Pump, 3,800, 8 h\]/);
      assert.doesNotMatch(says, /% of spend|\d before|Compared with/);
      await page.press("What changed");
      assert.match(
        text(page),
        /Not compared with 3 to 30 Nov while hours have no rate\./,
      );
      assert.doesNotMatch(text(page), /Cost more/);
    });

    it("says a part from another currency has no price, and never a zero", async () => {
      const { store } = await loaded(
        answerOf([
          ...december(),
          posting("2026-12-20", "parts", 0, "Coupling", {
            currency: "EUR",
            no_cost: true,
            assets: [FAN],
            work_order: SERVICE,
          }),
          posting("2026-12-21", "parts", 0, "Shim", {
            currency: "EUR",
            no_cost: true,
            assets: [FAN],
            work_order: SERVICE,
          }),
        ]),
      );
      const page = show(store, look);
      const says = text(page);
      assert.match(says, /known so far/);
      assert.match(says, /2 part charges have no price/);
      assert.match(says, /€260 Freight is not in this total/);
      assert.match(says, /EF-3 Exhaust Fan.*2 parts/);
      await page.press("Open it on");
      assert.deepEqual(page.opened, [{ record: "work_order", id: SERVICE.id }]);
      store.choose({ open: { by: "unpriced" } });
      const charges = text(page);
      assert.match(charges, /No price/);
      assert.doesNotMatch(`${says}${charges}`, /€0|Coupling is not/);
      assert.doesNotMatch(charges, /\$0|\b0\b(?! of)/);
    });

    it("never says spending fell when only the dollars did", async () => {
      const dollars = (day: string, amount: number) =>
        posting(day, "services", amount, "Sample service", {
          work_order: SERVICE,
        });
      const euros = (day: string) =>
        posting(day, "services", 900, "Crane visit", {
          currency: "EUR",
          work_order: SERVICE,
        });
      for (const [now, before, left] of [
        [
          [dollars("2026-12-04", 100), euros("2026-12-05")],
          [dollars("2026-11-04", 150)],
          "€900 Crane visit is not in this total.",
        ],
        [
          [dollars("2026-12-04", 100)],
          [dollars("2026-11-04", 150), euros("2026-11-05")],
          "€900 Crane visit is not in the total for 3 to 30 Nov.",
        ],
      ] as const) {
        const { store } = await loaded(answerOf([...now], [...before]));
        const page = show(store, look);
        const pages = [text(page)];
        await page.press("What changed");
        pages.push(text(page));
        await page.press("Preventive");
        pages.push(text(page));
        assert.match(pages[0] ?? "", /\$100\n\$50 less in US dollars than/);
        for (const said of pages.slice(0, 2)) assert.ok(said.includes(left));
        for (const said of pages)
          for (const line of said.split("\n"))
            if (/less|\bfell\b|\bdown\b/.test(line))
              assert.match(line, /less in US dollars/);
      }
    });

    it("keeps what it read without a connection, and asks for nothing", async () => {
      const { store, asked } = await loaded();
      const page = show(store, look, { online: false });
      const says = text(page);
      assert.match(says, /\$5,400/);
      assert.match(says, /No connection|offline/i);
      assert.doesNotMatch(says, /\[Dates|\[Export|\[Compare/);
      assert.match(says, /\[All assets\]/);
      assert.equal(asked.length, 1);
    });

    it("says so when nothing was read without a connection", () => {
      const page = show(held().store, look, { online: false });
      assert.match(text(page), /Cost didn’t load/);
      assert.doesNotMatch(text(page), /\[Try again\]/);
    });

    it("offers Try again, and drops figures for dates it couldn't read", async () => {
      const net = await loaded();
      const page = show(net.store, look);
      page.drawn();
      await settle();
      await net.reply(1, ok(answerOf()));
      net.store.choose({ period: { kind: "rolling", days: 84 } });
      await net.reply(2, down);
      assert.match(text(page), /Cost didn’t load/);
      assert.doesNotMatch(text(page), /\$5,400/);
      await page.press("Try again");
      assert.equal(net.asked.at(-1)?.query, "days=84");
      await net.reply(3, ok(answerOf()));
      assert.match(text(page), /\$5,400/);
    });

    it("says access has ended, with no figure, date or filter left", async () => {
      const net = await loaded();
      const page = show(net.store, look);
      page.drawn();
      await settle();
      await net.reply(1, refused("not_found"));
      const says = text(page);
      assert.match(says, /You can’t open Cost here/);
      assert.doesNotMatch(says, /\$|Dec|GP-401|\[All assets/);
    });

    it("compares nothing for someone who may not know what has no rate", async () => {
      const why =
        "Not compared with 3 to 30 Nov, because only an Admin can see whether every hour has a rate.";
      const older = olderBlind();
      for (const answer of [blind(), blind(unrated()), older]) {
        const { store } = await loaded(answer);
        const page = show(store, look);
        const spend = text(page);
        assert.equal(spend.split(why).length, 2, "says it once");
        assert.match(spend, /€260 Freight is not in this total/);
        assert.ok(spend.includes("[Compare with the dates before]"));
        await page.press("What changed");
        const change = text(page);
        assert.equal(change.split(why).length, 2, "says it once");
        await page.press("Where it went");
        await page.press("Corrective");
        for (const said of [spend, change, text(page)])
          assert.doesNotMatch(
            said,
            /Compared with|more than|less than|\d before|no rate|Show 3 to 30/,
          );
      }
    });

    it("shares the file the web would, for the same reader", async () => {
      for (const answer of [answerOf(), withoutLabour(), olderBlind()]) {
        const { store } = await loaded(answer);
        const page = show(store, look);
        page.drawn();
        await settle();
        // The page reads again as it opens; the file waits for no one.
        await page.press("Export CSV");
        const { name, rows } = costPageFile(answer, store.place());
        assert.deepEqual(page.shared, [{ name, csv: csvText(rows) }]);
      }
    });

    it("leaves no labour on screen once it is closed here, with or without a connection", async () => {
      const net = await loaded();
      net.store.setLabour(opened());
      const page = show(net.store, look);
      page.drawn();
      await settle();
      await net.reply(1, ok(answerOf()));
      await page.press("GP-401");
      assert.match(text(page), /Dana Reyes/);
      net.store.setLabour(closed());
      assert.doesNotMatch(text(page), /\$|Dana Reyes|38 h|GP-401/);
      await settle();
      page.drawn();
      assert.equal(net.asked.length, 3, "the page asks again by itself");
      await net.reply(2, ok(withoutLabour()));
      assert.match(text(page), /Excluding labour/);
      assert.doesNotMatch(text(page), LABOUR);

      const away = await loaded();
      away.store.setLabour(opened());
      const offline = show(away.store, look, { online: false });
      assert.match(text(offline), /\$5,400/);
      away.store.setLabour(closed());
      assert.match(text(offline), /Cost didn’t load/);
      assert.doesNotMatch(text(offline), /\$|Dana Reyes|GP-401/);
      assert.equal(away.asked.length, 1);
      offline.set({ online: true });
      offline.drawn();
      await settle();
      await away.reply(1, ok(withoutLabour()));
      assert.match(text(offline), /Excluding labour/);
      assert.doesNotMatch(text(offline), LABOUR);
    });

    it("stops a file on its way to the share sheet when labour closes", async () => {
      const net = await loaded();
      net.store.setLabour(opened());
      const ready = Promise.withResolvers<void>();
      const sent: string[] = [];
      const page = show(net.store, look, {
        // As `shareReportCsv` does: it asks once more before it hands over.
        share: async (csv: string, _: string, current: () => boolean) => {
          await ready.promise;
          if (current()) sent.push(csv);
        },
      });
      page.drawn();
      await settle();
      await net.reply(1, ok(answerOf()));
      await page.press("Export CSV");
      net.store.setLabour(closed());
      ready.resolve();
      await settle();
      assert.deepEqual(sent, []);
    });

    it("narrows by asset without asking Hum again", async () => {
      const { store, asked } = await loaded();
      const page = show(store, look);
      await page.press("All assets");
      const before = asked.length;
      await page.press("EF-3 Exhaust Fan");
      assert.equal(asked.length, before);
      assert.equal(store.place().asset, FAN.id);
      assert.match(text(page), /\$1,200/);
    });

    it("shows 12 assets, then all of them, with totals over every one", async () => {
      const many = Array.from({ length: 200 }, (_, i) =>
        posting("2026-12-04", "parts", 10, `Filter ${i}`, {
          assets: [
            {
              id: `0a000000-0000-4000-8000-${String(i + 1000).padStart(12, "0")}`,
              code: `EX-${i}`,
              name: "Example Fan",
            },
          ],
        }),
      );
      const { store } = await loaded(answerOf(many, []));
      const page = show(store, look);
      const rows = () => page.says().filter((line) => line.startsWith("[EX-"));
      assert.match(text(page), /\$2,000/);
      assert.equal(rows().length, 12);
      await page.press("Show all 200");
      assert.equal(rows().length, 200);
    });

    it("gives every button a full touch target, and lets large text wrap", async () => {
      const least = platform === "ios" ? 44 : 48;
      for (const fontScale of [1, 2]) {
        const { store } = await loaded();
        const page = show(store, { ...look, fontScale });
        for (const open of [null, { by: "all" as const }]) {
          store.choose({ open });
          for (const part of page.drawn().parts) {
            if (part.props.numberOfLines !== undefined)
              assert.fail(`a clamp on ${JSON.stringify(part.props.children)}`);
            const style = styleOf(part);
            if (
              typeof part.type === "function" &&
              part.type.name === "Press" &&
              style.minHeight !== undefined
            )
              assert.ok(
                Number(style.minHeight) >= Math.min(least, 44),
                `${part.props.label}: ${style.minHeight}`,
              );
          }
        }
      }
    });
  });
