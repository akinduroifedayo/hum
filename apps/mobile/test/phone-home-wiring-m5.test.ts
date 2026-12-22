import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { backToHome, homeOffset } from "../src/home/leaving.ts";
import { adminLinks, openPhoneHome } from "../src/home/phone-home.ts";
import { phoneHomeDestinations } from "../src/home/shortcuts.ts";
import type { HomeOpeners } from "../src/home/usePhoneHome.ts";
import { mount, type World } from "./render-bar.ts";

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

it("offers a Storekeeper's pick list only while the shell can open it", async () => {
  const refused = async () => ({
    kind: "refused" as const,
    error: { error: "server_error" } as never,
  });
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
      insight: { dismiss: refused, setInsights: refused },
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
  } finally {
    home.close();
  }
});

describe("Home in the shell", () => {
  const shell = source("shell/PhoneShell.tsx");

  it("draws the panels on every kind of Home", () => {
    assert.match(shell, /panels=\{homePanels\(roleFrame\.sections\)\}/);
    assert.match(
      shell,
      /<TodayScreen\s+underTitle=\{myRequests\}[\s\S]*?panels=\{homePanels\(under\.sections, editHome\(true\)\)\}/,
    );
    assert.match(
      shell,
      /tab === "home" && !todaySource && !roleFrame && phoneHome \? \([\s\S]{0,120}homePanels\(\[\], editHome\(true\)\)/,
    );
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
    assert.match(shell, /openPickList: workOrders && openHomeOrder/);
    assert.match(shell, /closePurchase\(\);\s*openHeldOrder\(/);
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
      /const askBacklog = ask\s*\? \(from: string \| null\) => \{\s*ask\.setTyped\(""\);\s*ask\.session\.start\(askWholeSite\("backlog", from\)\);/,
    );
    assert.match(shell, /onAskHum=\{askBacklog\}/);
    assert.match(
      shell,
      /onAskBacklog:\s*askBacklog &&\s*backlogAskFrom !== undefined &&\s*status\.connection === "online"\s*\? \(\) => askBacklog\(backlogAskFrom\)\s*: undefined,/,
    );
    assert.match(source("SignedIn.tsx"), /ask=\{askHum\}/);
  });

  it("gives the shell the openers its reads use", () => {
    const signedIn = source("SignedIn.tsx");
    assert.match(signedIn, /openers: homeOpeners,/);
    assert.match(signedIn, /phoneHome=\{phoneHome\}/);
    assert.match(signedIn, /homeOpeners=\{homeOpeners\}/);
  });
});
