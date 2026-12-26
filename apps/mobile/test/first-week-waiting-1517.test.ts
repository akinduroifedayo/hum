import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import * as session from "@hum/session";
import type { Choice } from "../src/first-week/saved.ts";
import type { FirstWeekStore } from "../src/first-week/store.ts";
import {
  allDone,
  by,
  hum,
  INSTALL,
  OTHER_INSTALL,
  OTHER_SITE,
  open,
  SERVER,
  SITE,
  settle,
  week,
} from "./first-week-samples-1517.ts";

const REPORT = "30000000-0000-4000-8000-000000000001";
const OPENED = `report here ${REPORT}`;
const RETRY = 30_000;

type Phone = ReturnType<typeof open>;
const queued = ({ files }: Phone, person = "p-ana") =>
  files.shelf.open(SERVER, person).queue();
const waits = (app: Phone) =>
  queued(app).map(({ choice }) =>
    choice.kind === "step" ? choice.step : choice.kind,
  );
const after = async (ms: number) => {
  mock.timers.tick(ms);
  await settle();
};

/** A phone that has read the list, then lost its signal. */
async function offline(list = week()) {
  const server = hum(list);
  const app = open(server);
  await app.sync();
  app.store.setOnline(false);
  server.calls.length = 0;
  server.marks.length = 0;
  return { server, app };
}

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("a waiting choice and the Hum it was made on (#1517)", () => {
  const presses: [
    string,
    ReturnType<typeof week>,
    (store: FirstWeekStore) => void,
    Choice,
  ][] = [
    [
      "skip labels",
      week(),
      (store) => store.skip("labels", true),
      { kind: "step", step: "labels", skipped: true },
    ],
    [
      "hide",
      week(),
      (store) => store.setHidden(true),
      { kind: "visibility", hidden: true },
    ],
    [
      "completion seen",
      week(allDone),
      (store) => store.homeShown(true),
      { kind: "completion-seen" },
    ],
    [
      OPENED,
      week(),
      (store) => store.reportOpened(SITE, REPORT),
      { kind: "report", report: REPORT },
    ],
  ];
  for (const [call, list, press, choice] of presses) {
    it(`takes ${call}'s install from the list pressed on, and sends that one`, async () => {
      const { server, app } = await offline(list);
      press(app.store);
      assert.deepEqual(queued(app), [
        { choice, made: { install: INSTALL, site: SITE, person: "p-ana" } },
      ]);
      server.list = { ...list, install: OTHER_INSTALL };
      await app.sync();
      assert.deepEqual(server.calls, [call, "read"]);
      assert.deepEqual(server.marks, [INSTALL]);
      assert.deepEqual(queued(app), []);
      await after(RETRY);
      await app.back();
      assert.deepEqual(server.marks, [INSTALL], "and never as the new Hum's");
      assert.equal(app.store.state().list?.install, OTHER_INSTALL);
    });

    it(`keeps ${call}'s own install when another Hum's list lands before it is sent`, async () => {
      const server = hum(list);
      const app = open(server);
      await app.sync();
      let pass = () => {};
      server.readGate = new Promise((resolve) => {
        pass = resolve;
      });
      app.store.refresh();
      press(app.store);
      assert.equal(queued(app)[0]?.made.install, INSTALL);
      server.list = { ...list, install: OTHER_INSTALL };
      server.readGate = null;
      app.store.homeShown(false);
      pass();
      await settle();
      assert.deepEqual(server.writes(), []);
      assert.deepEqual(queued(app), []);
    });
  }

  it("sends nothing more for a Hum that answered it is another", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    app.store.skip("people", true);
    app.store.setHidden(true);
    server.list = week({}, { install: OTHER_INSTALL });
    server.fail.read = "no-connection";
    await app.sync();
    assert.deepEqual(server.calls, ["skip labels", "read"]);
    assert.deepEqual(queued(app), []);
  });

  it("records no report while the phone has no list", async () => {
    const app = open(hum(), { online: false });
    app.store.reportOpened(SITE, REPORT);
    assert.deepEqual(queued(app), []);
  });

  it("outlives a change of what the person may read, and goes with its own install", async () => {
    const admin = session.withRole(session.sampleSession, "Admin");
    const here = session.currentSite(admin);
    const list = week({}, { site_id: here.id });
    const server = hum(list);
    const app = open(server);
    app.store.signedInAs({ ...admin, companyRole: "Admin" });
    await app.sync();
    app.store.setOnline(false);
    app.store.skip("labels", true);
    app.store.signedInAs({
      ...admin,
      companyRole: null,
      rolesAt: { ...admin.rolesAt, [here.code]: ["Admin", "Planner"] },
    });
    await app.bring(["site", "asset", "work_order"], here.id);
    await app.sync();
    assert.deepEqual(server.writes(), ["skip labels"]);
    assert.deepEqual(server.marks, [INSTALL]);
    assert.deepEqual(queued(app), []);
  });

  it("drops what was saved with a mark no Hum makes, and a list without one", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    app.store.close();
    for (const file of app.files.files.values()) {
      const old = file.get("queue")?.replace(INSTALL, "41f0c2") ?? "";
      assert.ok(old.includes("41f0c2"));
      file.set("queue", old);
      file.set("list", file.get("list")?.replace(INSTALL, "") ?? "");
    }
    const again = open(server, { files: app.files });
    assert.equal(again.store.state().list, null);
    assert.deepEqual(queued(again), []);
    await settle();
    assert.deepEqual(server.calls, ["read"]);
    assert.deepEqual(again.store.state().list, week());
  });
});

describe("when a waiting choice stays (#1517)", () => {
  for (const [why, fail] of [
    [
      "no connection, a timeout, a 5xx or an unreadable answer",
      "no-connection",
    ],
    ["a reply that never came", "lost-reply"],
    ["an ended session", "session_ended"],
    ["a signed-out answer", "signed_out"],
    ["too many requests", "too_many_requests"],
    ["a refusal it doesn't know", "forbidden"],
    ["a write's 404 while the list is there", "not_found"],
  ] as const)
    it(`waits, unsent and for its own Hum, after ${why}`, async () => {
      const { server, app } = await offline();
      app.store.skip("labels", true);
      const [made] = queued(app);
      server.fail.write = fail;
      await app.sync();
      assert.deepEqual(queued(app), [made]);
      assert.equal(server.writes().length, 1, "no busy loop");
      await app.sync();
      assert.equal(server.writes().length, 1, "nor one at each sync");
      await after(RETRY);
      assert.equal(server.writes().length, 2);
      app.store.close();
      server.fail = {};
      const again = open(server, { files: app.files });
      await settle();
      assert.deepEqual(waits(again), []);
      assert.deepEqual(new Set(server.marks), new Set([INSTALL]));
      const [, labels] = server.list?.steps ?? [];
      assert.ok(labels?.known && labels.skipped);
    });

  it("waits while its step can't be read", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    server.fail.write = "no-connection";
    server.list = week({ labels: "unknown" });
    await app.sync();
    assert.ok(!app.store.state().list?.steps[1].known);
    assert.deepEqual(waits(app), ["labels"]);
  });

  it("holds up no other choice", async () => {
    for (const fail of ["forbidden", "not_found", "no-connection"]) {
      const { server, app } = await offline();
      app.store.skip("labels", true);
      app.store.skip("people", true);
      app.store.setHidden(true);
      server.fail["skip labels"] = fail;
      await app.sync();
      await after(RETRY);
      assert.deepEqual(waits(app), ["labels"], fail);
      server.fail = {};
      await after(RETRY);
      assert.deepEqual(waits(app), [], fail);
      app.store.close();
    }
  });

  it("still reads the list when a choice can't be sent", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    app.store.close();
    app.files.shelf.forgetList(SERVER, "p-ana");
    server.fail.write = "no-connection";
    const again = open(server, { files: app.files });
    await settle();
    assert.deepEqual(server.calls, ["skip labels", "read"]);
    assert.ok(again.store.state().list);
  });

  it("asks Hum nothing while Hum says there is no list, then sends it to an Admin again", async () => {
    const admin = session.withRole(session.sampleSession, "Admin");
    const here = session.currentSite(admin);
    const list = week({}, { site_id: here.id });
    const { server, app } = await offline(list);
    app.store.signedInAs(admin);
    app.store.skip("labels", true);
    app.store.skip("people", true);
    server.list = null;
    await app.sync();
    assert.deepEqual(server.calls, ["skip labels", "read"]);
    assert.equal(app.store.state().list, null);
    assert.deepEqual(waits(app), ["labels", "people"]);
    await after(10 * RETRY);
    await app.back();
    await app.bring(["work_order"], here.id);
    assert.equal(server.calls.length, 2);
    server.list = list;
    app.store.signedInAs({
      ...admin,
      rolesAt: { ...admin.rolesAt, [here.code]: ["Admin", "Planner"] },
    });
    await settle();
    assert.deepEqual(server.writes().slice(1), ["skip labels", "skip people"]);
    assert.deepEqual(new Set(server.marks), new Set([INSTALL]));
    assert.deepEqual(waits(app), []);
  });

  it("stays when a read finds no list, and through being an Admin nowhere", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    server.fail = { write: "no-connection", read: "not_found" };
    await app.sync();
    assert.equal(app.store.state().list, null);
    app.store.close();
    app.files.shelf.forget(SERVER, "p-ana");
    const again = open(server, { files: app.files, online: false });
    assert.deepEqual(
      [again.store.state().list, again.store.state().known, waits(again)],
      [null, null, ["labels"]],
    );
    server.fail = {};
    await again.sync();
    assert.deepEqual(waits(again), []);
    const { list } = again.store.state();
    assert.ok(list?.steps[1].known && list.steps[1].skipped);
  });

  it("is never seen, sent or dropped by another person on the phone", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    app.store.close();
    app.files.shelf.forgetList(SERVER, "p-ana");
    const theirs = hum(week({}, { install: OTHER_INSTALL }));
    const ben = open(theirs, { files: app.files, person: "p-ben" });
    await ben.sync();
    const list = ben.store.state().list;
    assert.ok(list?.steps[1].known && !list.steps[1].skipped);
    assert.deepEqual(theirs.writes(), []);
    ben.store.close();
    app.files.shelf.forget(SERVER, "p-ben");
    const again = open(server, { files: app.files });
    await settle();
    assert.deepEqual(server.writes(), ["skip labels"]);
    assert.deepEqual(waits(again), []);
  });
});

describe("when a waiting choice goes (#1517)", () => {
  it("goes once Hum saved it, or a newer one took its place", async () => {
    const { server, app } = await offline();
    app.store.skip("labels", true);
    app.store.skip("labels", false);
    assert.equal(queued(app).length, 1);
    await app.sync();
    assert.deepEqual(server.calls, ["put back labels", "read"]);
    assert.deepEqual(waits(app), []);
  });

  for (const [what, list] of [
    ["another install", week({}, { install: OTHER_INSTALL })],
    ["another site", week({}, { site_id: OTHER_SITE })],
  ] as const)
    it(`goes, unsent, when the list read has ${what}`, async () => {
      const server = hum(week());
      const app = open(server);
      await app.sync();
      server.fail.write = "no-connection";
      app.store.skip("labels", true);
      await settle();
      server.list = list;
      await app.back();
      assert.deepEqual(waits(app), []);
      const tried = server.writes().length;
      server.fail = {};
      await after(RETRY);
      await app.back();
      assert.equal(server.writes().length, tried);
      assert.deepEqual(app.store.state().list, list);
    });

  for (const refusal of ["not_finished", "bad_request"])
    it(`goes after ${refusal}, and Hum is read again`, async () => {
      const { server, app } = await offline();
      app.store.skip("labels", true);
      server.fail.write = refusal;
      await app.sync();
      await after(RETRY);
      assert.deepEqual(server.calls, ["skip labels", "read"]);
      assert.deepEqual(waits(app), []);
      assert.deepEqual(app.store.state().list, week());
    });

  it("goes, if a report, once the list says that step is done", async () => {
    const { server, app } = await offline();
    app.store.reportOpened(SITE, REPORT);
    app.store.skip("labels", true);
    server.fail.write = "no-connection";
    server.list = week({ report: { done: by("2026-12-30T13:00:00.000Z") } });
    await app.sync();
    assert.deepEqual(waits(app), ["labels"]);
  });
});

describe("a 404 to an opened report (#1517)", () => {
  it("was about the report when the same list is there: it goes, and the rest are sent", async () => {
    const { server, app } = await offline();
    app.store.reportOpened(SITE, REPORT);
    app.store.skip("labels", true);
    server.fail[OPENED] = "not_found";
    await app.sync();
    assert.deepEqual(server.calls, [OPENED, "read", "skip labels", "read"]);
    assert.deepEqual(waits(app), []);
    await after(RETRY);
    assert.equal(server.calls.length, 4);
  });

  for (const read of ["not_found", "no-connection", "forbidden"])
    it(`says nothing when the read answers ${read}: it stays`, async () => {
      const { server, app } = await offline();
      app.store.reportOpened(SITE, REPORT);
      server.fail = { [OPENED]: "not_found", read };
      await app.sync();
      assert.deepEqual(server.calls, [OPENED, "read"]);
      assert.deepEqual(waits(app), ["report"]);
      app.store.close();
      server.fail = {};
      const again = open(server, { files: app.files });
      await settle();
      assert.deepEqual(waits(again), []);
      assert.deepEqual(server.writes(), [OPENED, OPENED]);
    });
});
