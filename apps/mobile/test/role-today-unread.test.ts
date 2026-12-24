import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it, type TestContext } from "node:test";
import { t } from "@hum/i18n/mobile";
import { labelToken, type Session, siteRequestOf } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import * as tokens from "@hum/tokens";
import { roleTodayOf } from "../src/home/role-today.ts";
import { queuedRequests } from "../src/requests/offline.ts";
import { requestUpdates } from "../src/requests/unread.ts";
import { unbroken } from "../src/work-orders/model.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

const me = randomUUID();
const site = randomUUID();
const updated = randomUUID();
const settled = randomUUID();
const now = new Date("2026-12-03T18:00:00.000Z");

const shown: Session = {
  person: { name: "Rowan Pike", initials: "RP" },
  sites: [
    {
      id: site,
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

function phone(t: TestContext) {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  t.after(() => store.close());
  const row = (id: string, over: Record<string, string>) => ({
    table: "request",
    row: {
      id,
      version: 1,
      field_versions: {},
      site_id: site,
      location_id: randomUUID(),
      created_by: me,
      ...over,
    },
  });
  store.applyPull({
    sites: [site],
    pages: [
      {
        site_id: site,
        cursor: "current",
        more: false,
        rows: [
          row(updated, {
            description: "Leak by the door",
            state: "approved",
            created_at: "2026-12-02T15:00:00.000Z",
            requester_update_id: randomUUID(),
          }),
          row(settled, {
            description: "Light flickers",
            state: "sent",
            created_at: "2026-12-03T15:00:00.000Z",
          }),
        ],
      },
    ],
  });
  return store;
}

function homeRequests(store: DeviceStore, unread: ReadonlySet<string>) {
  const section = roleTodayOf({
    shown,
    guest: false,
    personId: me,
    siteName: "Sample Plant",
    timeZone: "America/Chicago",
    now,
    may: () => false,
    sync: { syncedAt: now.getTime(), online: true, syncError: false },
    workOrders: null,
    requests: {
      list: store
        .confirmedRecords("request")
        .flatMap(({ data }) => siteRequestOf(data) ?? []),
      unread,
      linked: () => null,
      opens: true,
    },
  }).sections.find((s) => s.kind === "requests");
  assert.ok(section?.kind === "requests");
  return section;
}

const unreadIn = (store: DeviceStore) =>
  new Set(
    [...requestUpdates(store, site, me)]
      .filter(([, updates]) => updates.length > 0)
      .map(([id]) => id),
  );

function home(platform: World["platform"] = "ios", fontScale = 1) {
  const opened: string[] = [];
  const screen = mount(
    {
      platform,
      fontScale,
      width: 358,
      sync: { kind: "synced", ago: "just-now" },
    },
    "home/RoleTodayScreen.tsx",
    "RequestsGroup",
    {
      useShell: () => ({
        colors: new Proxy({}, { get: (_, name) => String(name) }),
        type: tokens.phoneType[platform],
        platform,
        fontScale,
        scheme: "light",
      }),
      t,
      unbroken,
      pending: () => false,
    },
  );
  return {
    opened,
    show: (section: ReturnType<typeof homeRequests>) =>
      screen
        .show(() => ({
          section,
          actions: { onOpenRequest: (id: string) => opened.push(id) },
        }))
        .at(-1) as Drawn,
  };
}

type Part = Drawn["parts"][number];
const rowOf = (drawn: Drawn, description: string): Part => {
  const row = drawn.parts.find(
    (p) => p.type === "Press" && String(p.props.label).startsWith(description),
  );
  assert.ok(row, `draws ${description}`);
  return row;
};
const inside = (drawn: Drawn, row: Part) =>
  drawn.parts.filter((p) => p !== row && p.path.startsWith(row.path));
const isMark = (p: Part) =>
  p.type === "HumText" && p.props.children === "New update";
const marksIn = (drawn: Drawn, row: Part) => inside(drawn, row).filter(isMark);

describe("unread updates on a Requester's Home", () => {
  it("marks and announces only the request with an unread update", (t) => {
    const store = phone(t);
    const drawn = home().show(homeRequests(store, unreadIn(store)));
    const unread = rowOf(drawn, "Leak by the door");
    const read = rowOf(drawn, "Light flickers");
    assert.equal(marksIn(drawn, unread).length, 1);
    assert.equal(
      unread.props.label,
      "Leak by the door. Approved · Wed 2 Dec. New update",
    );
    assert.equal(marksIn(drawn, read).length, 0);
    assert.equal(read.props.label, "Light flickers. Sent · Thu 3 Dec");
  });

  for (const platform of ["ios", "android"] as const)
    for (const fontScale of [1, 2])
      it(`${platform} at ${fontScale}x text: words on a line of their own, inside the row`, (t) => {
        const store = phone(t);
        const drawn = home(platform, fontScale).show(
          homeRequests(store, unreadIn(store)),
        );
        const row = rowOf(drawn, "Leak by the door");
        const parts = inside(drawn, row);
        const [mark] = marksIn(drawn, row);
        assert.ok(mark);
        assert.equal(mark.props.color, "textPrimary");
        const at = frame(mark.node);
        assert.ok(at.width > 0 && at.height > 0);
        const edge = frame(row.node);
        for (const words of parts.filter((p) => p.type === "HumText")) {
          const text = frame(words.node);
          assert.ok(text.x + text.width <= edge.x + edge.width);
          if (words !== mark) assert.ok(text.y + text.height <= at.y + 1);
        }
      });

  it("still opens the request, and clears the mark once it's read", (t) => {
    const store = phone(t);
    const { show, opened } = home();
    const before = rowOf(
      show(homeRequests(store, unreadIn(store))),
      "Leak by the door",
    );
    (before.props.onPress as () => void)();
    assert.deepEqual(opened, [updated]);

    const after = show(homeRequests(store, new Set()));
    const row = rowOf(after, "Leak by the door");
    assert.equal(marksIn(after, row).length, 0);
    assert.doesNotMatch(String(row.props.label), /New update/);
  });

  it("never marks a request still waiting to send", (t) => {
    const store = phone(t);
    const { record_id } = store.create("request", site, {
      label_token: labelToken({ kind: "asset", id: randomUUID() }),
      description: "The guard is loose",
    });
    assert.deepEqual(
      queuedRequests(store, site, new Set([site])).map(({ id }) => id),
      [record_id],
    );
    const unread = unreadIn(store);
    assert.deepEqual([...unread], [updated]);

    const section = homeRequests(store, new Set([...unread, record_id]));
    assert.equal(section.unread, 1);
    const drawn = home().show(section);
    assert.equal(drawn.parts.filter(isMark).length, 1);
    assert.ok(
      drawn.parts.every(
        (p) => !String(p.props.label).includes("The guard is loose"),
      ),
    );
  });
});
