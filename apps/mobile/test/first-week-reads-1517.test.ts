import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import type { Front } from "../src/first-week/store.ts";
import { countedTables, onReturn, pulledFrom } from "../src/first-week/sync.ts";
import {
  allDone,
  by,
  hum,
  INSTALL,
  OTHER_INSTALL,
  OTHER_SITE,
  open,
  phone,
  SERVER,
  SITE,
  settle,
  week,
} from "./first-week-samples-1517.ts";

const today: Front = { place: "today", site: SITE };
const page: Front = { place: "page", site: SITE };
const gate = () => {
  let pass = () => {};
  const shut = new Promise<void>((resolve) => {
    pass = resolve;
  });
  return { shut, pass: () => pass() };
};
const admin = session.withRole(session.sampleSession, "Admin");
const here = session.currentSite(admin);

describe("when the phone reads the list (#1517)", () => {
  it("sends a report seen during the first read once, then reads again", async () => {
    const server = hum();
    const { shut, pass } = gate();
    server.readGate = shut;
    const { store } = open(server);
    store.reportOpened(SITE, null);
    store.reportOpened(SITE, null);
    assert.deepEqual(server.calls, ["read"]);
    pass();
    await settle();
    assert.deepEqual(server.calls, ["read", "report here null", "read"]);
    assert.deepEqual(server.marks, [INSTALL]);
  });

  it("drops an early report on loss of site access, even if restored", async () => {
    const server = hum(week({}, { site_id: here.id }));
    const { shut, pass } = gate();
    server.readGate = shut;
    const { store } = open(server);
    store.signedInAs(admin);
    store.reportOpened(here.id, null);
    store.signedInAs({ ...admin, companyRole: null, rolesAt: {} });
    store.reportOpened(here.id, null);
    store.signedInAs(admin);
    pass();
    await settle();
    assert.deepEqual(server.writes(), []);
  });

  it("never carries an early report from a failed read to a later install", async () => {
    const server = hum();
    server.fail.read = "no-connection";
    const app = open(server);
    app.store.reportOpened(SITE, null);
    await settle();
    server.fail = {};
    server.list = week({}, { install: OTHER_INSTALL });
    await app.back();
    assert.deepEqual(server.calls, ["read", "read"]);
  });

  it("keeps an early custom report offline only once its own list arrives", async () => {
    const server = hum();
    const app = open(server);
    const report = "20000000-0000-4000-8000-000000000001";
    app.store.reportOpened(SITE, report);
    app.store.reportOpened(OTHER_SITE, null);
    app.store.setOnline(false);
    await settle();
    assert.deepEqual(server.calls, ["read"]);
    await app.sync();
    assert.deepEqual(server.calls, ["read", `report here ${report}`, "read"]);
    assert.deepEqual(server.marks, [INSTALL]);
  });

  it("rechecks a stale first answer once for counted rows synced on Today", async () => {
    const server = hum(week({ data: { counts: { assets: 0 } } }));
    const { shut, pass } = gate();
    const read = server.api.read;
    server.api.read = async () => {
      const answer = await read();
      await shut;
      return answer;
    };
    const app = open(server);
    app.store.inFront(today);
    server.list = week({
      data: { done: by("2026-12-21T15:00:00.000Z"), counts: { assets: 1 } },
    });
    await app.bring(["asset"]);
    await app.bring(["work_order"]);
    pass();
    await settle();
    assert.deepEqual(server.calls, ["read", "read"]);
    assert.deepEqual(app.store.state().list, server.list);
  });

  it("ignores other sites and pulls still awaiting a successful sync on first read", async () => {
    const server = hum();
    const { shut, pass } = gate();
    server.readGate = shut;
    const app = open(server);
    app.store.inFront(today);
    await app.bring(["asset"], OTHER_SITE);
    app.store.pulled([{ site: SITE, tables: ["asset"] }]);
    pass();
    await settle();
    assert.equal(server.reads(), 1);
    await app.sync();
    assert.equal(server.reads(), 2);
  });

  it("reads once for an app start on Today, and never for idle syncs", async () => {
    const server = hum(week());
    const app = open(server);
    app.store.inFront(today);
    await app.sync();
    assert.equal(server.reads(), 1);
    for (let at = 0; at < 10; at++) await app.sync();
    await app.bring(["comment", "part_bin", "meter"]);
    await app.bring(["work_order"], OTHER_SITE);
    assert.equal(server.reads(), 1);
  });

  it("reads once for a sync that brought what a step counts, while in view", async () => {
    const server = hum(week());
    const app = open(server);
    app.store.inFront(today);
    await app.sync();
    for (const table of countedTables) {
      const before = server.reads();
      await app.bring([table, "comment"]);
      assert.equal(server.reads(), before + 1, table);
    }
  });

  it("only marks it out of date while out of view, and reads once on coming back", async () => {
    const server = hum(week());
    const app = open(server);
    app.store.inFront(today);
    await app.sync();
    app.store.inFront(null);
    await app.bring(["work_order"]);
    await app.bring(["asset"]);
    assert.equal(server.reads(), 1);
    app.store.inFront(today);
    await settle();
    assert.equal(server.reads(), 2);
    await app.sync();
    assert.equal(server.reads(), 2);
  });

  it("reads each time it comes into view, and on return from the background", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    let reads = server.reads();
    for (const front of [
      today,
      page,
      { place: "more", site: OTHER_SITE },
      { place: "sheet", site: OTHER_SITE },
    ] satisfies Front[]) {
      app.store.inFront(front);
      app.store.inFront({ ...front });
      await settle();
      assert.equal(server.reads(), ++reads, front.place);
    }
    app.store.inFront({ place: "today", site: OTHER_SITE });
    await settle();
    assert.equal(server.reads(), reads, "another site's Today has no card");
    await app.back();
    assert.equal(server.reads(), reads + 1);
  });

  it("doesn't take a Today without its card for the list in view", async () => {
    const server = hum(week({}, { hidden: true }));
    const app = open(server);
    app.store.inFront(today);
    await app.sync();
    app.store.inFront(null);
    app.store.inFront(today);
    await app.bring(["work_order"]);
    assert.equal(server.reads(), 1);
  });

  it("makes several changes during one read cost one more", async () => {
    const server = hum(week());
    const app = open(server);
    app.store.inFront(today);
    await app.sync();
    const { shut, pass } = gate();
    server.readGate = shut;
    await app.bring(["work_order"]);
    assert.equal(server.reads(), 2);
    await app.bring(["asset"]);
    await app.bring(["pm"]);
    server.readGate = null;
    pass();
    await settle();
    assert.equal(server.reads(), 3);
  });

  it("asks again for someone who left and came back during a read", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    const { shut, pass } = gate();
    server.readGate = shut;
    app.store.inFront(page);
    app.store.inFront(null);
    app.store.inFront(page);
    server.readGate = null;
    pass();
    await settle();
    assert.equal(server.reads(), 3);
  });

  it("sends three waiting choices, then reads once", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    app.store.setOnline(false);
    app.store.skip("labels", true);
    app.store.skip("people", true);
    app.store.setHidden(true);
    server.calls.length = 0;
    await app.sync();
    assert.deepEqual(server.calls, [
      "skip labels",
      "skip people",
      "hide",
      "read",
    ]);
  });

  it("costs an Admin without a list one read", async () => {
    const server = hum(null);
    const app = open(server);
    app.store.signedInAs(admin);
    app.store.inFront(today);
    await app.sync();
    for (let at = 0; at < 10; at++) await app.bring(["work_order", "asset"]);
    app.store.inFront({ place: "more", site: SITE });
    await app.back();
    app.store.setOnline(false);
    await app.sync();
    app.store.reportOpened(SITE, null);
    app.store.signedInAs({ ...admin });
    await settle();
    assert.deepEqual(server.calls, ["read"]);
    app.store.signedInAs({
      ...admin,
      rolesAt: { ...admin.rolesAt, [here.code]: ["Planner"] },
    });
    await settle();
    assert.deepEqual(server.calls, ["read", "read"]);
    app.store.close();
    await open(server, { files: app.files }).sync();
    assert.equal(server.reads(), 3, "and once at the next start");
  });

  it("counts the synced tables the server counts, and no others", () => {
    const sql = readFileSync(
      new URL("../../server/src/first-week.ts", import.meta.url),
      "utf8",
    );
    const read = new Set(
      [
        ...sql.matchAll(/\b(?:FROM|JOIN) ([a-z_]+)\b/g),
        ...sql.matchAll(/table_name = '([a-z_]+)'/g),
      ].map(([, table]) => table),
    );
    const synced = SYNC_REGISTRY.filter(({ table }) => read.has(table));
    assert.deepEqual(
      synced.map(({ table }) => table).toSorted(),
      [...countedTables].toSorted(),
    );
    assert.ok(synced.every(({ scope }) => scope !== "organisation"));
  });

  it("hears only which tables and sites a pull had rows for", () => {
    const row = { id: "r", version: 1, field_versions: {} };
    assert.deepEqual(
      pulledFrom({
        sites: [SITE, OTHER_SITE],
        pages: [
          {
            site_id: SITE,
            cursor: "c",
            more: false,
            rows: [
              { table: "asset", row },
              { table: "asset", row },
              { table: "pm", row },
            ],
          },
          { site_id: OTHER_SITE, cursor: "c", more: false, rows: [] },
        ],
      }),
      [{ site: SITE, tables: ["asset", "pm"] }],
    );
  });

  it("takes only the background for having been away", () => {
    let change = (_: string) => {};
    let times = 0;
    const stop = onReturn(
      {
        addEventListener: (_, hear) => {
          change = hear as typeof change;
          return {
            remove: () => {
              times = -1;
            },
          };
        },
      },
      () => times++,
    );
    for (const now of ["inactive", "active"]) change(now);
    assert.equal(times, 0);
    for (const now of ["background", "inactive", "active", "active"])
      change(now);
    assert.equal(times, 1);
    stop();
    assert.equal(times, -1);
  });
});

describe("where a list is known to exist (#1517)", () => {
  const known = (files: ReturnType<typeof phone>, person = "p-ana") =>
    files.shelf.open(SERVER, person).known();

  it("remembers only the site, through signing out, for that person", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    app.store.close();
    app.files.shelf.forgetList(SERVER, "p-ana");
    assert.equal(known(app.files), SITE);
    assert.equal(known(app.files, "p-ben"), null);
    const again = open(server, { files: app.files });
    assert.deepEqual(
      [again.store.state().list, again.store.state().known],
      [null, SITE],
    );
  });

  it("knows of none for anyone else while the first read runs", () => {
    const { store } = open(hum(null));
    assert.deepEqual([store.state().list, store.state().known], [null, null]);
  });

  it("holds from first run until Hum says otherwise", async () => {
    const files = phone();
    files.shelf.open(SERVER, "p-ana").saveKnown(SITE);
    const app = open(hum(null), { files });
    assert.equal(app.store.state().known, SITE);
    await app.sync();
    assert.equal(app.store.state().known, null);
    assert.equal(known(files), null);
  });

  it("goes when the list is hidden, and when it is finished and seen", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    app.store.setHidden(true);
    assert.equal(known(app.files), null);
    app.store.setHidden(false);
    assert.equal(known(app.files), SITE);
    await settle();
    server.list = week(allDone, { completion_seen: true });
    await app.back();
    assert.equal(known(app.files), null);
  });

  it("goes with the person's Admin role at that site", async () => {
    const server = hum(week({}, { site_id: here.id }));
    const app = open(server);
    app.store.signedInAs(admin);
    await app.sync();
    assert.equal(known(app.files), here.id);
    server.list = null;
    app.store.signedInAs({
      ...admin,
      companyRole: null,
      rolesAt: { ...admin.rolesAt, [here.code]: ["Planner"] },
    });
    assert.equal(known(app.files), null);
    await settle();
    assert.equal(known(app.files), null);
    app.files.shelf.open(SERVER, "p-ana").saveKnown(SITE);
    app.files.shelf.forget(SERVER, "p-ana");
    assert.equal(known(app.files), null);
  });

  it("says a first read failed, tries again, and forgets that with the signal", async () => {
    const server = hum(week());
    const app = open(server);
    server.fail.read = "no-connection";
    await app.back();
    assert.equal(app.store.state().failed, true);
    const { shut, pass } = gate();
    server.readGate = shut;
    server.fail = {};
    app.store.refresh();
    assert.equal(app.store.state().retrying, true);
    server.readGate = null;
    pass();
    await settle();
    const { list, failed, retrying } = app.store.state();
    assert.deepEqual([list, failed, retrying], [week(), false, false]);

    server.fail.read = "no-connection";
    const fresh = open(server);
    await fresh.back();
    fresh.store.setOnline(false);
    assert.equal(fresh.store.state().failed, false);
  });
});
