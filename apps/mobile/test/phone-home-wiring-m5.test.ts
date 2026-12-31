import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { backToHome, homeOffset } from "../src/home/leaving.ts";
import { adminLinks, openPhoneHome } from "../src/home/phone-home.ts";
import { insightPlace, type RoleSectionKind } from "../src/home/role-today.ts";
import { phoneHomeDestinations } from "../src/home/shortcuts.ts";
import { showsOwnHome } from "../src/home/start.ts";
import type { HomeOpeners } from "../src/home/usePhoneHome.ts";
import { h, mount, type World } from "./render-bar.ts";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("a link on Home that opens another tab", () => {
  const left = {
    siteId: "s1",
    tab: "inbox",
    offset: { x: 0, y: 420 },
  } as const;

  it("comes back to Home where it was left, at that site only", () => {
    assert.equal(backToHome(left, "s1", "inbox"), true);
    assert.deepEqual(homeOffset(left, "s1"), { x: 0, y: 420 });
    assert.equal(backToHome(left, "s2", "inbox"), false);
    assert.equal(homeOffset(left, "s2"), undefined);
  });

  it("leaves Back alone on a tab opened another way", () => {
    assert.equal(backToHome(left, "s1", "requests"), false);
    assert.equal(backToHome(null, "s1", "inbox"), false);
    assert.equal(homeOffset(null, "s1"), undefined);
  });
});

for (const platform of ["ios", "android"] as const)
  it(`${platform}: opens an Admin's screens from Home, with the unread count`, () => {
    const opened: string[] = [];
    const admin = session.withRole(session.sampleSession, "Admin");
    const world: World = {
      platform,
      fontScale: 1,
      width: 360,
      sync: { kind: "synced" } as never,
    };
    const drawn = mount(
      world,
      "home/HomePanels.tsx",
      "AdminLinks",
      {
        ...session,
        t,
        adminLinks,
        linkNames: Object.fromEntries(adminLinks.map((id) => [id, () => id])),
      },
      ["home/HomeCards.tsx"],
    )
      .show(() => ({
        session: admin,
        personId: "person-1",
        destinations: phoneHomeDestinations({
          session: admin,
          ready: {
            "work-order": false,
            request: false,
            flag: false,
            asset: false,
          },
          runAdd: () => {},
          selectTab: (tab) => opened.push(`tab:${tab}`),
          openWeek: undefined,
          openInboxList: (list) => opened.push(`inbox:${list}`),
          openScreen: (screen) => opened.push(`screen:${screen}`),
          openPurchases: undefined,
          openMyRequests: undefined,
          unread: { inbox: 3, requests: 0 },
        }),
      }))
      .at(-1);
    assert.ok(drawn);
    for (const label of [/^people$/, /^site_settings$/, /^inbox, 3 new$/]) {
      const link = drawn.parts.find(
        ({ type, props }) =>
          type === "Press" && label.test(String(props.label)),
      );
      assert.ok(typeof link?.props.onPress === "function", String(label));
      link.props.onPress();
    }
    assert.deepEqual(opened, ["screen:people", "screen:sites", "tab:inbox"]);
  });

it("offers a Storekeeper's pick list only while the shell can open it, and refreshes open jobs on their dates", async () => {
  const refused = async () => ({
    kind: "refused" as const,
    error: { error: "server_error" } as never,
  });
  const ranges: unknown[] = [];
  const failed = async () =>
    ({ kind: "failed", reason: "no_connection" }) as const;
  const unread = async () => ({ kind: "failed" }) as const;
  const board: session.ShortageBoard = {
    today: "2026-12-03",
    shortages: [],
    kits: [
      {
        work_order_id: "wo-1",
        code: "WO-1",
        title: "Fit seal",
        status: "scheduled",
        scheduled_day: "2026-12-03",
        lines: 2,
        short: 0,
      },
    ],
    deliveries: [],
  };
  let held = session.withRole(session.sampleSession, "Storekeeper");
  const openers: { current: HomeOpeners } = { current: {} };
  const home = openPhoneHome({
    reads: {
      monitor: { widget: failed, pin: failed },
      insight: {
        change: async (range) => {
          ranges.push(range);
          return refused();
        },
        dismiss: refused,
        setInsights: refused,
      },
      layout: {
        names: refused,
        saveName: refused,
        removeName: refused,
        start: refused,
        startPhone: refused,
        read: refused,
        draft: refused,
        saveDraft: refused,
        save: refused,
        discardDraft: refused,
      },
      defaults: { start: refused, choose: refused, preview: refused },
      summary: refused,
      site: { performance: unread, breakdown: unread, approvals: unread },
      shortages: async () => ({
        kind: "ok",
        value: {
          site_id: session.currentSite(held).id,
          as_of: new Date().toISOString(),
          filters: session.openingBacklogView.filters,
          data: board,
        },
      }),
    },
    access: () => ({
      person_id: "person-1",
      session: held,
      ...openers.current,
    }),
    onLost: () => assert.fail("a failed read isn't a lost session"),
  });
  try {
    await settle();
    const { shortages } = home;
    assert.ok(shortages);
    const pick = { kind: "pick_list", work_order_id: "wo-1" } as const;
    const place = { row: null, expanded: [], offset: 0 };
    assert.equal(shortages.canOpen(pick), false);

    const opened: string[] = [];
    openers.current = { openPickList: (id) => opened.push(id) };
    assert.equal(shortages.canOpen(pick), true);
    assert.equal(shortages.open(pick, place), true);
    assert.deepEqual(opened, ["wo-1"]);

    held = session.withRole(held, "Requester");
    assert.equal(shortages.open(pick, place), false);
    assert.deepEqual(opened, ["wo-1"]);

    const dates = {
      from: "2026-11-26T15:00:00.000Z",
      to: "2026-12-03T15:00:00.000Z",
    };
    const leave = home.insightJobs(dates).subscribe(() => {});
    await home.refresh();
    assert.deepEqual(ranges, [dates]);
    leave();
    await home.refresh();
    assert.deepEqual(ranges, [dates]);
  } finally {
    home.close();
  }
});

describe("Home's Insight and chart questions beside the layout it opens with", () => {
  const cards = [
    "HomeStart",
    "BlockedCards",
    "SiteCards",
    "StoreCards",
    "SummaryCard",
    "AdminLinks",
    "HomeInsight",
    "PublishedWidgets",
    "HomeWidgets",
  ];
  const stubs = Object.fromEntries(
    cards.map((name) => [name, { [name]: () => h("View") }[name]]),
  );
  const own = { status: "ready", shown: { kind: "own" }, board: null };
  const published = {
    status: "ready",
    shown: { kind: "default" },
    board: { id: "published-1" },
  };
  const onAskChart = () => {};

  function draw(
    start: unknown,
    editing: unknown = null,
    {
      role = "Storekeeper",
      site = false,
      shortages = false,
      plate = false,
      placedAbove = false,
      kinds = [],
      refreshNoted = false,
    }: {
      role?: session.Role;
      site?: boolean;
      shortages?: boolean;
      plate?: boolean;
      placedAbove?: boolean;
      kinds?: readonly RoleSectionKind[];
      refreshNoted?: boolean;
    } = {},
  ) {
    const held = (value: unknown) => ({
      subscribe: () => () => {},
      state: () => value,
      current: () => value,
    });
    const drawn = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 360,
        sync: { kind: "synced" } as never,
      },
      "home/HomePanels.tsx",
      "HomePanels",
      {
        showsOwnHome,
        useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
        ...stubs,
      },
    )
      .show(() => ({
        home: {
          monitor: held({}),
          start: held(start),
          arrange: held({ editing }),
          site: site ? {} : null,
          shortages: shortages ? {} : null,
        },
        session: session.withRole(session.sampleSession, role),
        personId: "person-1",
        timeZone: "UTC",
        online: true,
        refreshNoted,
        insight: placedAbove ? null : h(stubs.HomeInsight),
        plate,
        sections: kinds.map((kind) => ({ kind })),
        onAskChart,
      }))
      .at(-1);
    assert.ok(drawn);
    return drawn.parts.flatMap(({ type, props }) =>
      typeof type === "function" && cards.includes(type.name)
        ? [{ name: type.name, props }]
        : [],
    );
  }
  const names = (shown: ReturnType<typeof draw>) =>
    shown.map(({ name }) => name);

  it("keeps both on the person's own layout", () => {
    const shown = draw(own);
    assert.deepEqual(names(shown), [
      "BlockedCards",
      "HomeInsight",
      "HomeStart",
      "HomeWidgets",
    ]);
    const propsOf = (name: string) =>
      shown.find((each) => each.name === name)?.props;
    assert.equal(propsOf("HomeWidgets")?.onAskChart, onAskChart);
  });

  it("tells both when Home already says it couldn't refresh", () => {
    for (const refreshNoted of [true, false])
      assert.deepEqual(
        draw(own, null, { refreshNoted })
          .filter(({ name }) => /^Home(Start|Widgets)$/.test(name))
          .map(({ props }) => props.refreshNoted),
        [refreshNoted, refreshNoted],
      );
  });

  it("puts the Insight right after the first of the role's own cards, and the layout picker after them all", () => {
    for (const [given, order] of [
      [
        { role: "Manager", site: true, shortages: true },
        ["SiteCards", "HomeInsight", "StoreCards"],
      ],
      [{ role: "Storekeeper", shortages: true }, ["StoreCards", "HomeInsight"]],
      [{ role: "Admin" }, ["SummaryCard", "AdminLinks", "HomeInsight"]],
      [
        { role: "Viewer", site: true, plate: true },
        ["HomeInsight", "SiteCards"],
      ],
      [
        { role: "Manager", site: true, shortages: true, placedAbove: true },
        ["SiteCards", "StoreCards"],
      ],
    ] as const)
      assert.deepEqual(names(draw(own, null, given)), [
        "BlockedCards",
        ...order,
        "HomeStart",
        "HomeWidgets",
      ]);
  });

  it("draws no card again that a group above already draws", () => {
    assert.deepEqual(
      names(
        draw(own, null, {
          role: "Manager",
          site: true,
          shortages: true,
          placedAbove: true,
          kinds: ["site", "blocked", "stores", "existing"],
        }),
      ),
      ["HomeStart", "HomeWidgets"],
    );
  });

  it("keeps the Insight over a published layout, which gives way to editing", () => {
    assert.deepEqual(names(draw(published)), [
      "BlockedCards",
      "HomeInsight",
      "HomeStart",
      "PublishedWidgets",
    ]);
    assert.deepEqual(names(draw(published, { phase: "editing" })), [
      "BlockedCards",
      "HomeInsight",
      "HomeStart",
      "HomeWidgets",
    ]);
  });
});

describe("Home's Insight among the role's groups", () => {
  const place = (name: string) => ({ [name]: () => h("View") })[name];
  const insight = place("insight");
  const panels = place("panels");

  function order(kinds: RoleSectionKind[], plate: boolean) {
    const drawn = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 360,
        sync: { kind: "synced" } as never,
      },
      "home/RoleTodayScreen.tsx",
      "RoleSections",
      {
        insightPlace,
        Fragment: "Fragment",
        SectionView: () => h("View"),
      },
    )
      .show(() => ({
        sections: kinds.map((kind) => ({ kind })),
        timeZone: "UTC",
        plate,
        insight: h(insight),
        panels: h(panels),
      }))
      .at(-1);
    assert.ok(drawn);
    return drawn.parts.flatMap(({ type, props }) => {
      if (typeof type !== "function" || type.name === "RoleSections") return [];
      return type.name === "SectionView"
        ? [(props.section as { kind: RoleSectionKind }).kind]
        : [type.name];
    });
  }

  it("follows the main work and comes before every other group", () => {
    assert.deepEqual(order(["week", "requests"], false), [
      "week",
      "insight",
      "requests",
      "panels",
    ]);
    assert.deepEqual(order(["crew", "review", "backlog"], false), [
      "crew",
      "review",
      "insight",
      "backlog",
      "panels",
    ]);
  });

  it("keeps the crew right under the plate, then the Insight, then the measures", () => {
    assert.deepEqual(
      order(["crew", "backlog", "site", "review", "existing"], true),
      ["crew", "insight", "backlog", "site", "review", "panels", "existing"],
    );
    assert.deepEqual(order(["backlog", "site", "existing"], true), [
      "insight",
      "backlog",
      "site",
      "panels",
      "existing",
    ]);
  });

  it("follows an idle plate, then the measures and the crew", () => {
    assert.deepEqual(
      order(["backlog", "site", "crew", "review", "existing"], true),
      ["insight", "backlog", "site", "crew", "review", "panels", "existing"],
    );
  });

  it("follows the whole site group, the stores or an Admin's reviews", () => {
    assert.deepEqual(order(["backlog", "site", "existing"], false), [
      "backlog",
      "site",
      "insight",
      "panels",
      "existing",
    ]);
    assert.deepEqual(order(["stores", "existing"], false), [
      "stores",
      "insight",
      "panels",
      "existing",
    ]);
    assert.deepEqual(order(["review"], false), ["review", "insight", "panels"]);
  });

  it("leaves it to the panels where the main work is there", () => {
    assert.deepEqual(order([], false), ["panels"]);
    assert.deepEqual(order([], true), ["panels"]);
  });
});

for (const platform of ["ios", "android"] as const)
  describe(`${platform}: a role's own cards among the groups`, () => {
    const world: World = {
      platform,
      fontScale: 1,
      width: 360,
      sync: { kind: "synced" } as never,
    };
    const card = (name: string) => ({ [name]: () => h("View") })[name];

    it("draws each where the order puts it", () => {
      const kinds = ["site", "blocked", "stores"] as const;
      const cards = new Map<string, unknown>(
        kinds.map((kind) => [kind, card(kind)]),
      );
      const drawn = mount(world, "home/RoleTodayScreen.tsx", "RoleSections", {
        insightPlace,
        Fragment: "Fragment",
      })
        .show(() => ({
          sections: kinds.map((kind) => ({ kind, above: [] })),
          timeZone: "UTC",
          rolePanel: ({ kind }: { kind: string }) => h(cards.get(kind)),
        }))
        .at(-1);
      assert.ok(drawn);
      const shown = drawn.parts.flatMap(({ type }) =>
        typeof type === "function" && cards.has(type.name) ? [type.name] : [],
      );
      assert.deepEqual(shown, [...kinds]);
    });

    it("tells the site card which measures are already above it", () => {
      const SiteCards = card("SiteCards");
      const onOpenApproval = () => {};
      const drawn = mount(world, "home/HomePanels.tsx", "RolePanel", {
        SiteCards,
        useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
      })
        .show(() => ({
          section: { kind: "site", above: ["pm_compliance", "backlog"] },
          home: {
            monitor: { subscribe: () => () => {}, current: () => ({}) },
            site: {},
          },
          onOpenApproval,
        }))
        .at(-1);
      const props = drawn?.parts.find(({ type }) => type === SiteCards)?.props;
      assert.deepEqual(props?.above, ["pm_compliance", "backlog"]);
      assert.equal(props?.onOpenApproval, onOpenApproval);
    });
  });

describe("Home in the shell", () => {
  const shell = source("shell/PhoneShell.tsx");

  it("draws the panels on every kind of Home", () => {
    assert.match(shell, /panels=\{homePanels\(roleFrame\.sections\)\}/);
    assert.match(
      shell,
      /<TodayScreen\s+underTitle=\{myRequests\}[\s\S]*?plate\s+panels=\{homePanels\(\s*under\.sections,\s*editHome\(true\),\s*true,\s*\)\}\s*insight=\{homeInsight\}/,
    );
    assert.match(
      shell,
      /<RoleTodayScreen\s[\s\S]*?panels=\{homePanels\(roleFrame\.sections\)\}\s*insight=\{homeInsight\}/,
    );
    assert.match(
      shell,
      /insight=\{insightPlace\(sections, plate\) === null \? homeInsight : null\}/,
    );
    assert.match(
      shell,
      /roleToday && !todaySource && !roleFrame && phoneHome \? \([\s\S]*?<RoleSections\s[\s\S]*?sections=\{existingSections\}[\s\S]*?panels=\{homePanels\(existingSections, editHome\(true\)\)\}/,
    );
  });

  it("hands the plate whether to contract, by the roles held now", () => {
    assert.match(
      shell,
      /<TodayScreen\s[\s\S]*?contractIdle=\{\s*roleInput !== null && contractsIdlePlate\(roleInput\)\s*\}/,
    );
    const plates = source("work-orders/TodayScreen.tsx").match(
      /<NowPlate\s[^>]*?contractIdle=\{contractIdle\}/g,
    );
    assert.equal(plates?.length, 2);
  });

  it("gets a job this phone lacks, so an empty page never covers Home", () => {
    const wait = shell.match(
      /const jobWait = useJobWait<[\s\S]*?\n {2}\}\);/,
    )?.[0];
    assert.ok(wait);
    assert.match(wait, /scope: workOrders \? requestScope : null/);
    assert.match(wait, /place:\s*rootCovered \|\|[\s\S]*?\? null\s*: tab,/);
    assert.match(
      wait,
      /holds: \(id\) =>\s*workOrders\?\.orders\.some\(\(order\) => order\.id === id\)/,
    );
    assert.match(wait, /onFetch: onRetrySync/);
    assert.match(wait, /mobile\.home\.m5\.jobAccessChanged/);
    assert.match(
      wait,
      /mobile\.home\.m5\.jobNotHere[\s\S]*?jobWait\.retry\(ended\)/,
    );
    assert.match(
      shell,
      /openHeldOrder = \(open: WorkOrderPageOpen\) =>\s*jobWait\.ask\(open, tab\)/,
    );
    assert.match(
      shell,
      /openHomeOrder = \(id: string\) =>\s*openHeldOrder\(\{ kind: "page", id, fromToday: true \}\)/,
    );
    assert.match(
      shell,
      /openPickList = \(id: string\) =>\s*openHeldOrder\(\{ kind: "page", id, fromToday: true, toPickList: true \}\)/,
    );
    assert.match(shell, /openPickList: workOrders && openPickList/);
    assert.equal(shell.match(/toPickList: true/g)?.length, 1);
    // The purchase's window closes first, and its order opens once it has gone.
    assert.match(
      shell,
      /onClose=\{closePurchase\}\s*onOpenJob=\{\(id\) =>\s*notice\.current\?\.dismiss\(\(\) =>\s*openHeldOrder\(/,
    );
  });

  it("closes the page of an order an undone import took out, which would cover the shell with nothing (#1489)", () => {
    assert.match(
      shell,
      /const orderRemoved =\s*jobLeft \|\|\s*\(workOrderOpenIn\?\.open\.kind === "page" &&\s*\(workOrders\?\.removed\(workOrderOpenIn\.open\.id\) \?\? false\)\);/,
    );
    assert.match(
      shell,
      /if \(!orderRemoved\) return;\s*if \(jobId !== null\) reader\?\.closeRecords\(\);\s*setWorkOrderOpenIn\(null\);\s*setLater\(/,
    );
    assert.match(
      shell,
      /const workOrderOpen =[^;]*&&\s*!orderRemoved\s*\? workOrderOpenIn\.open\s*: null;/,
    );
  });

  it("reads approvals again after a purchase closes", () => {
    assert.match(
      shell,
      /const closePurchase = \(\) => \{\s*setPurchaseNotice\(null\);\s*void phoneHome\?\.site\?\.refresh\(\);/,
    );
    assert.match(shell, /onClose=\{closePurchase\}/);
  });

  it("keeps Ask Hum on Home's bar, and asks its Backlog card's question online", () => {
    assert.match(
      shell,
      /const rootBar = \([\s\S]*?<HeaderBar \{\.\.\.headerProps\} \/>[\s\S]*?\{askParts\?\.strip\}/,
    );
    assert.match(
      shell,
      /const askBacklog = ask\s*\? \(dates: BacklogRange \| null\) => \{\s*ask\.setTyped\(""\);\s*ask\.session\.start\(askWholeSite\("backlog", dates\)\);/,
    );
    assert.match(
      shell,
      /onAskHum=\{\s*ask\s*\? \(dates\) => \{\s*ask\.setTyped\(""\);\s*ask\.session\.start\(\s*askBacklogChange\(dates, backlog\.view\(\)\.filters\),?\s*\);/,
    );
    assert.match(
      shell,
      /<HomeInsight\s[\s\S]*?onAsk=\{status\.connection === "online" \? askBacklog : undefined\}/,
    );
    assert.match(
      shell,
      /onAskBacklog:\s*askBacklog &&\s*homeAskDates !== undefined &&\s*status\.connection === "online"\s*\? \(\) => askBacklog\(homeAskDates\)\s*: undefined,/,
    );
    assert.match(source("SignedIn.tsx"), /ask=\{askHum\}/);
  });

  it("shows a published layout in place of the person's widgets, never while they edit", () => {
    const panels = source("home/HomePanels.tsx");
    assert.match(panels, /<HomeStart\s+home=\{home\}\s+online=\{online\}/);
    assert.match(
      panels,
      /\{start\.board && !editing \? \(\s*<PublishedWidgets/,
    );
    assert.match(
      panels,
      /\{editing \|\| showsOwnHome\(start\) \? \(\s*<HomeWidgets/,
    );
    assert.match(
      shell,
      /<HomePanels\s[\s\S]*?online=\{status\.connection === "online"\}\s*sections=/,
    );
  });

  it("tells the panels which Home they stand on, for its own note", () => {
    assert.match(
      shell,
      /refreshNotedOn\(\{\s*page: roleFrame \? "role" : todaySource \? "today" : null,/,
    );
    assert.match(shell, /refreshNoted=\{refreshNoted\}/);
  });

  it("gives the shell the openers its reads use", () => {
    const signedIn = source("SignedIn.tsx");
    assert.match(signedIn, /openers: homeOpeners,/);
    assert.match(signedIn, /phoneHome=\{phoneHome\}/);
    assert.match(signedIn, /homeOpeners=\{homeOpeners\}/);
  });
});
