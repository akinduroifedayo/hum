import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  filterRequests,
  type Session,
  type SiteRequest,
  spokenParts,
} from "@hum/session";
import { type RoleTodayInput, roleTodayOf } from "../src/home/role-today.ts";
import { recordPill, stateTag } from "../src/locations/view.ts";
import * as primitives from "../src/primitives.ts";
import {
  type ChosenRequestFilter,
  requestFilterOf,
} from "../src/requests/filter.ts";
import { metaLine, metaStacks } from "../src/work-orders/model.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const SITE = "site-1";
const ME = "person-1";
const now = new Date("2026-12-03T18:00:00.000Z");
const scope = JSON.stringify([ME, SITE, ["Requester"]]);
const platforms = ["ios", "android"] as const;

const shown: Session = {
  person: { name: "Rowan Pike", initials: "RP" },
  sites: [
    {
      id: SITE,
      code: "F01",
      name: "Sample Plant",
      time_zone: "America/Chicago",
      currency: "USD",
    },
  ],
  rolesAt: { F01: ["Requester"] },
  currentSiteCode: "F01",
  companyRole: null,
};

const request = (
  id: string,
  description: string,
  state: SiteRequest["state"],
  created_at: string,
): SiteRequest => ({
  id,
  site_id: SITE,
  asset_id: null,
  location_id: "location-1",
  description,
  state,
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at,
  created_by: ME,
  photos: [],
});

const history = [
  request("light", "Light flickers", "sent", "2026-12-03T15:00:00.000Z"),
  request("leak", "Leak by the door", "approved", "2026-12-02T15:00:00.000Z"),
  request("guard", "Guard is loose", "merged", "2026-11-20T15:00:00.000Z"),
];

const online = { syncedAt: now.getTime(), online: true, syncError: false };

/** The filter and the data behind it, held as the shell holds them. */
function phone({
  requests = history,
  unread = ["leak", "guard"],
  sync = online,
}: {
  requests?: SiteRequest[];
  unread?: string[];
  sync?: RoleTodayInput["sync"];
} = {}) {
  let chosen: ChosenRequestFilter | null = null;
  const marks = new Set(unread);
  const data = () => ({
    siteId: SITE,
    requests,
    unread: new Set(marks),
    canEdit: true,
  });
  const filter = () =>
    requestFilterOf({
      data: data(),
      loaded: sync.syncedAt !== null,
      scope,
      chosen,
      onChoose: (next) => {
        chosen = next;
      },
    });
  const section = () => {
    const found = roleTodayOf({
      shown,
      guest: false,
      personId: ME,
      siteName: "Sample Plant",
      timeZone: "America/Chicago",
      now,
      may: () => false,
      sync,
      workOrders: null,
      requests: {
        list: requests,
        unread: marks,
        filter: filter()?.value ?? "all",
        linked: () => null,
        opens: true,
      },
    }).sections.find((s) => s.kind === "requests");
    assert.ok(found?.kind === "requests");
    return found;
  };
  return { data, filter, section, read: (id: string) => marks.delete(id) };
}

const world = (platform: World["platform"], fontScale = 1): World => ({
  platform,
  fontScale,
  width: 358,
  sync: { kind: "synced", ago: "just-now" },
});

function homeScreen(
  held: ReturnType<typeof phone>,
  platform: World["platform"] = "ios",
  fontScale = 1,
) {
  const screen = mount(
    world(platform, fontScale),
    "home/RoleTodayScreen.tsx",
    "RequestsGroup",
    {
      ...primitives,
      t,
      metaLine,
      metaStacks,
      spokenParts,
      Children: { toArray: (children: unknown) => children },
      pending: () => false,
    },
    [
      "requests/MyRequests.tsx",
      "work-orders/MetaLine.tsx",
      "asset-types/ui.tsx",
    ],
  );
  return () =>
    screen
      .show(() => ({
        section: held.section(),
        actions: { requestFilter: held.filter(), onOpenRequest: held.read },
      }))
      .at(-1) as Drawn;
}

function listScreen(
  held: ReturnType<typeof phone>,
  queued: readonly Record<string, unknown>[] = [],
  platform: World["platform"] = "ios",
) {
  const screen = mount(
    world(platform),
    "requests/MyRequests.tsx",
    "MyRequests",
    {
      ...primitives,
      t,
      filterRequests,
      words: {
        title: t("mobile.requests.mine.title"),
        empty: t("mobile.requests.mine.empty"),
        thisLabel: t("mobile.requests.mine.thisLabel"),
        unread: t("mobile.requests.mine.unread"),
        state: {
          sent: t("mobile.requests.mine.sent"),
          approved: t("mobile.requests.mine.approved"),
          merged: t("mobile.requests.mine.merged"),
          rejected: t("mobile.requests.mine.rejected"),
        },
      },
      tabLabels: { home: "Home" },
      useBottomInset: () => 0,
      useBack: () => {},
      requestLabels: () => ({}),
      requestPlace: () => null,
      placeOf: () => null,
      stateTag,
      recordPill,
      RowPill: () => h("View"),
      ScreenBar: () => h("View"),
      ScrollView: ({ children }: { children: unknown }) =>
        h("View", { children }),
      LocalList: ({
        rows,
        children,
      }: {
        rows: readonly unknown[];
        children: (visible: readonly unknown[]) => unknown;
      }) => h("View", { children: children(rows) }),
      RequestPage: ({ request: open }: { request: SiteRequest }) =>
        h("HumText", { type: "body", children: `Reading ${open.id}` }),
    },
    ["asset-types/ui.tsx"],
  );
  return () =>
    screen
      .show(() => ({
        data: {
          ...held.data(),
          queued,
          store: { recordSyncState: () => "synced" },
          onRead: held.read,
          onWrite: () => {},
        },
        filter: held.filter(),
      }))
      .at(-1) as Drawn;
}

const presses = (drawn: Drawn) =>
  drawn.parts.filter((part) => part.type === "Press");
const labels = (drawn: Drawn) =>
  presses(drawn).map(({ props }) => String(props.label));
const rows = (drawn: Drawn) =>
  labels(drawn).filter((label) => !/^(All|Unread · \d+)$/.test(label));
const press = (drawn: Drawn, label: RegExp) => {
  const part = presses(drawn).find(({ props }) =>
    label.test(String(props.label)),
  );
  assert.ok(typeof part?.props.onPress === "function", `draws ${label}`);
  part.props.onPress();
};
const says = (drawn: Drawn, text: string) =>
  drawn.parts.find(
    ({ type, props }) => type === "HumText" && props.children === text,
  );

describe("a Requester's All | Unread choice", () => {
  const data = {
    siteId: SITE,
    requests: history,
    unread: new Set(["leak", "not-mine"]),
    canEdit: true,
  };
  const given = {
    data,
    loaded: true,
    scope,
    chosen: null,
    onChoose: () => {},
  };

  it("starts on All and counts only their own unread requests", () => {
    const filter = requestFilterOf(given);
    assert.equal(filter?.value, "all");
    assert.deepEqual([...(filter?.unread ?? [])], ["leak"]);
  });

  it("goes back to All at another site, person or access", () => {
    const chosen = { scope, filter: "unread" } as const;
    assert.equal(requestFilterOf({ ...given, chosen })?.value, "unread");
    for (const other of [
      [ME, "site-2", ["Requester"]],
      ["person-2", SITE, ["Requester"]],
      [ME, SITE, ["Planner", "Requester"]],
    ]) {
      const moved = { ...given, chosen, scope: JSON.stringify(other) };
      assert.equal(requestFilterOf(moved)?.value, "all");
    }
  });

  it("is absent without the Requester role, a site or a saved copy", () => {
    for (const over of [
      { data: null },
      { data: { siteId: null } },
      { data: { ...data, canEdit: false } },
      { loaded: false },
    ])
      assert.equal(requestFilterOf({ ...given, ...over }), undefined);
  });
});

for (const [name, open] of [
  ["Home", homeScreen],
  [
    "My requests",
    (held: ReturnType<typeof phone>, platform?: World["platform"]) =>
      listScreen(held, [], platform),
  ],
] as const)
  describe(`All | Unread on ${name}`, () => {
    for (const platform of platforms)
      it(`${platform}: is a named choice that says which is on`, () => {
        const held = phone();
        const show = open(held, platform);
        const ios = platform === "ios";
        const state = (drawn: Drawn) =>
          presses(drawn)
            .slice(0, 2)
            .map(({ props }) => [props.label, props.role, props.state]);
        const on = (yes: boolean) =>
          ios ? { selected: yes } : { checked: yes };
        const role = ios ? "tab" : "radio";
        const before = show();
        const track = before.parts.find(
          ({ props }) =>
            props.accessibilityRole === (ios ? "tablist" : "radiogroup"),
        );
        assert.equal(track?.props.accessibilityLabel, "Requests to show");
        assert.deepEqual(state(before), [
          ["All", role, on(true)],
          ["Unread · 2", role, on(false)],
        ]);
        press(before, /^Unread · 2$/);
        assert.deepEqual(state(show()), [
          ["All", role, on(false)],
          ["Unread · 2", role, on(true)],
        ]);
      });

    it("shows only unread requests, then all of them again", () => {
      const show = open(phone());
      assert.equal(rows(show()).length, 3);
      press(show(), /^Unread · 2$/);
      const unread = rows(show());
      assert.equal(unread.length, 2);
      assert.match(unread[0] ?? "", /Leak by the door/);
      assert.match(unread[1] ?? "", /Guard is loose/);
      press(show(), /^All$/);
      assert.equal(rows(show()).length, 3);
    });

    it("says when nothing is unread, with All still there", () => {
      const show = open(phone({ unread: [] }));
      press(show(), /^Unread · 0$/);
      const empty = show();
      assert.deepEqual(rows(empty), []);
      assert.equal(
        says(empty, "No unread updates.")?.props.accessibilityLiveRegion,
        "polite",
      );
      press(empty, /^All$/);
      assert.equal(rows(show()).length, 3);
    });

    it("keeps the first-use words under All with no history", () => {
      const show = open(phone({ requests: [], unread: [] }));
      const first = show();
      assert.ok(says(first, "Your sent requests appear here."));
      assert.equal(says(first, "No unread updates."), undefined);
    });

    it("filters the saved copy offline", () => {
      const held = phone({ sync: { ...online, online: false } });
      const show = open(held);
      press(show(), /^Unread · 2$/);
      assert.equal(rows(show()).length, 2);
      assert.equal(held.section().state, "offline-cached");
    });
  });

describe("a request opened under Unread", () => {
  it("leaves Home's list and count once it's read", () => {
    const show = homeScreen(phone());
    press(show(), /^Unread · 2$/);
    press(show(), /^Leak by the door/);
    const after = show();
    assert.ok(labels(after).includes("Unread · 1"));
    assert.equal(rows(after).length, 1);
    assert.match(rows(after)[0] ?? "", /Guard is loose/);
  });

  it("stays open on My requests though it's now read", () => {
    const show = listScreen(phone());
    press(show(), /^Unread · 2$/);
    press(show(), /Leak by the door/);
    const reading = show();
    assert.ok(says(reading, "Reading leak"));
    assert.ok(labels(reading).includes("Unread · 1"));
  });

  it("never counts or lists a request still waiting to send as unread", () => {
    const show = listScreen(phone(), [
      {
        id: "queued",
        description: "Fan is noisy",
        madeAt: "2026-12-03T17:00:00.000Z",
        label: { kind: "asset", id: "asset-1" },
        formerSite: false,
        refusal: null,
        sync: "queued",
      },
    ]);
    assert.ok(rows(show()).some((label) => label.includes("Fan is noisy")));
    press(show(), /^Unread · 2$/);
    assert.equal(rows(show()).length, 2);
    assert.ok(rows(show()).every((label) => !label.includes("Fan is noisy")));
  });
});

it("offers no choice on Home before the first copy arrives offline", () => {
  const held = phone({
    sync: { syncedAt: null, online: false, syncError: false },
  });
  assert.equal(held.section().state, "unavailable");
  assert.equal(held.filter(), undefined);
});

it("stacks the choices at the largest text", () => {
  const drawn = homeScreen(phone(), "ios", 3.12)();
  const [all, unread] = presses(drawn);
  assert.ok(all && unread);
  assert.ok(
    unread.node.getComputedTop() >=
      all.node.getComputedTop() + all.node.getComputedHeight(),
  );
});

it("shares one choice between Home and My requests, and drops it with its scope", () => {
  const shell = readFileSync(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(shell, /filter: requestFilter\?\.value \?\? "all",/);
  assert.match(shell, /const roleActions = \{[\s\S]*?\n {4}requestFilter,\n/);
  assert.equal(
    shell.match(/<MyRequests\s[^>]*?filter=\{requestFilter\}/g)?.length,
    2,
  );
  assert.match(
    shell,
    /setChosenRequestFilter\(\(was\) => \(was\?\.scope === requestScope \? was : null\)\);\s*\}, \[requestScope\]\);/,
  );
});
