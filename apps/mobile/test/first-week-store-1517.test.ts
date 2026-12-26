import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type FirstWeek, firstWeekProgress } from "@hum/session";
import { installOf } from "../src/first-week/store.ts";
import {
  allDone,
  by,
  hum,
  OTHER_SITE,
  open,
  phone,
  SERVER,
  SITE,
  settle,
  week,
} from "./first-week-samples-1517.ts";

const stateOf = (list: FirstWeek | null, step: string) =>
  list &&
  firstWeekProgress(list.steps).steps.find((each) => each.step === step)?.state;

describe("the first week on a phone (#1517)", () => {
  it("shows what Hum has, and a choice sticks on Hum", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    assert.equal(store.state().list, null);
    await sync();
    assert.deepEqual(store.state().list, week());
    store.skip("labels", true);
    assert.equal(stateOf(store.state().list, "labels"), "skipped");
    await settle();
    assert.deepEqual(server.writes(), ["skip labels"]);
    assert.equal(stateOf(server.list, "labels"), "skipped");
    assert.equal(stateOf(store.state().list, "labels"), "skipped");
  });

  it("keeps the last list with no signal, across a restart", async () => {
    const server = hum(week());
    const first = open(server);
    await first.sync();
    first.store.close();
    const again = open(server, { files: first.files, online: false });
    const { list, readAt, online } = again.store.state();
    assert.deepEqual(list, week());
    assert.equal(readAt, first.now);
    assert.equal(online, false);
  });

  it("keeps offline choices through a restart and sends only the last of each, after a sync", async () => {
    const server = hum(week());
    const first = open(server);
    await first.sync();
    first.store.setOnline(false);
    first.store.skip("labels", true);
    first.store.skip("labels", false);
    first.store.skip("labels", true);
    first.store.setHidden(true);
    first.store.setHidden(false);
    first.store.skip("people", true);
    await settle();
    assert.deepEqual(server.writes(), []);
    first.store.close();

    const again = open(server, { files: first.files, online: false });
    assert.equal(stateOf(again.store.state().list, "labels"), "skipped");
    again.store.setOnline(true);
    await settle();
    assert.deepEqual(server.writes(), [], "not before a sync proves the Hum");
    await again.sync();
    assert.deepEqual(server.writes(), ["skip labels", "show", "skip people"]);
    await again.sync();
    assert.equal(server.writes().length, 3);
  });

  it("asks again after a lost reply, and shows the choice meanwhile", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    server.fail.write = "lost-reply";
    store.skip("labels", true);
    await settle();
    assert.equal(stateOf(store.state().list, "labels"), "skipped");
    server.fail = {};
    await sync();
    assert.deepEqual(server.writes(), ["skip labels", "skip labels"]);
    await sync();
    assert.equal(server.writes().length, 2);
    store.close();
  });

  it("sends a choice changed while the first was on its way", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    let pass = () => {};
    server.gate = new Promise((resolve) => {
      pass = resolve;
    });
    store.skip("labels", true);
    await settle();
    store.skip("labels", false);
    pass();
    server.gate = null;
    await settle();
    assert.deepEqual(server.writes(), ["skip labels", "put back labels"]);
    assert.equal(stateOf(store.state().list, "labels"), "to_do");
  });

  it("never counts a step as done before Hum does", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    store.setOnline(false);
    store.reportOpened(SITE, null);
    store.skip("labels", true);
    const { list } = store.state();
    assert.equal(stateOf(list, "report"), "to_do");
    assert.equal(list && firstWeekProgress(list.steps).done, 0);
  });

  it("leaves a done step done, whatever waits for it", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    store.setOnline(false);
    store.skip("labels", true);
    server.list = week({ labels: { done: by("2026-12-30T13:00:00.000Z") } });
    await sync();
    assert.equal(stateOf(store.state().list, "labels"), "done");
  });

  for (const [what, changed] of [
    ["another Hum behind the address", { install: "install-2" }],
    ["another person", { person: "p-ben" }],
    ["another server", { at: "https://other.example.test" }],
  ] as const)
    it(`never sends a waiting choice to ${what}`, async () => {
      const server = hum(week());
      const first = open(server);
      await first.sync();
      first.store.setOnline(false);
      first.store.skip("labels", true);
      first.store.setHidden(true);
      first.store.close();
      const again = open(server, { files: first.files, ...changed });
      await again.sync();
      assert.deepEqual(server.writes(), []);
      assert.equal(again.store.state().list?.hidden, false);
      assert.equal(stateOf(again.store.state().list, "labels"), "to_do");
    });

  it("drops a choice for good after a restore while the app stays open", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    app.store.setOnline(false);
    app.store.skip("labels", true);
    app.install = "install-2";
    await app.sync();
    app.install = "install-1";
    await app.sync();
    assert.deepEqual(server.writes(), []);
  });

  // Today's limit, not a wish: the phone has no install id, and the hash it
  // uses instead changes with what the person may read.
  it("drops an offline choice when the same Hum's cursor hash changes", async () => {
    const server = hum();
    const app = open(server);
    const cursor = (hash: string) =>
      installOf({ [SITE]: `${hash}:4.1.` }, SITE);
    app.install = cursor("hash-1");
    await app.sync();
    app.store.setOnline(false);
    app.store.skip("labels", true);
    app.install = cursor("hash-2");
    await app.sync();
    assert.deepEqual(server.writes(), []);
    const labels = app.store.state().list?.steps[1];
    assert.ok(labels?.known && !labels.skipped);
  });

  it("drops a choice made about another site's list", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    store.setOnline(false);
    store.skip("labels", true);
    server.list = week({}, { site_id: OTHER_SITE });
    await sync();
    assert.deepEqual(server.writes(), []);
  });

  it("keeps choices when the session expires, and sends them after signing in again", async () => {
    const server = hum(week());
    const app = open(server);
    await app.sync();
    server.fail.write = "session_ended";
    app.store.skip("labels", true);
    await settle();
    assert.deepEqual(app.lost, ["session_ended"]);
    app.store.close();
    app.files.shelf.forgetList(SERVER, "p-ana");
    server.fail = {};
    const again = open(server, { files: app.files });
    assert.equal(again.store.state().list, null);
    await again.sync();
    assert.deepEqual(server.writes(), ["skip labels", "skip labels"]);
  });

  it("doesn't bring the list back when a read lands after signing out", async () => {
    const server = hum(week());
    const app = open(server);
    app.store.synced();
    app.files.shelf.forgetList(SERVER, "p-ana");
    await settle();
    app.store.close();
    const again = open(server, { files: app.files, online: false });
    assert.equal(again.store.state().list, null);
  });

  it("goes, with what waited, once the person is no longer its Admin", async () => {
    const server = hum(week());
    const { store, sync, files } = open(server);
    await sync();
    store.setOnline(false);
    store.skip("labels", true);
    const { list } = server;
    server.list = null;
    await sync();
    assert.equal(store.state().list, null);
    store.close();
    server.list = list;
    const again = open(server, { files });
    assert.equal(again.store.state().list, null);
    await again.sync();
    assert.deepEqual(server.writes(), []);
  });

  it("keeps the list when Hum refuses an opened report", async () => {
    const server = hum(week());
    const { store, sync } = open(server);
    await sync();
    server.refuseReport = true;
    store.reportOpened(SITE, "30000000-0000-4000-8000-000000000001");
    await settle();
    assert.deepEqual(store.state().list, week());
    await sync();
    assert.equal(server.writes().length, 1, "and doesn't ask again");
  });

  it("tells Hum of a report only at the list's site, and only until the step is done", async () => {
    const server = hum(week());
    const { store, sync, back } = open(server);
    await sync();
    store.reportOpened(OTHER_SITE, null);
    await settle();
    assert.deepEqual(server.writes(), []);
    store.reportOpened(SITE, null);
    await settle();
    assert.deepEqual(server.writes(), ["report here null"]);
    server.list = week({ report: { done: by("2026-12-30T13:00:00.000Z") } });
    await back();
    store.reportOpened(SITE, null);
    await settle();
    assert.equal(server.writes().length, 1);
  });

  it("shows a finished list on Home once, and counts it as seen", async () => {
    const server = hum(week(allDone));
    const { store, sync, files } = open(server);
    await sync();
    assert.equal(store.state().onHome, true);
    assert.deepEqual(server.writes(), []);
    store.homeShown(true);
    await settle();
    assert.deepEqual(server.writes(), ["completion seen"]);
    assert.equal(store.state().onHome, true, "still up while Home is");
    store.homeShown(false);
    store.homeShown(true);
    assert.equal(store.state().onHome, false);
    store.close();
    const again = open(server, { files, online: false });
    assert.equal(again.store.state().onHome, false);
    assert.ok(again.store.state().list, "it stays in More");
  });

  it("asks once when Hum says the list isn't finished after all", async () => {
    const server = hum(week(allDone));
    const { store, sync } = open(server);
    await sync();
    server.fail.write = "not_finished";
    store.homeShown(true);
    await settle();
    await sync();
    assert.deepEqual(server.writes(), ["completion seen"]);
    assert.equal(store.state().onHome, true);
  });

  it("follows a list hidden or finished on the web", async () => {
    const server = hum(week());
    const { store, sync, back } = open(server);
    await sync();
    server.list = week({}, { hidden: true });
    await back();
    assert.equal(store.state().onHome, false);
    server.list = week(allDone, { completion_seen: true });
    await back();
    assert.equal(store.state().onHome, false);
  });

  it("keeps the last count while one step can't be read", async () => {
    const server = hum(
      week({ data: { done: by("2026-12-21T15:00:00.000Z") } }),
    );
    const { store, sync, back } = open(server);
    await sync();
    server.list = week({ labels: "unknown" });
    await back();
    assert.ok(!store.state().list?.steps[1].known);
    assert.deepEqual(store.state().lastCount, { done: 1, skipped: 0 });
  });

  it("says a read failed and keeps the list, then tries again", async () => {
    const server = hum(week());
    const { store, sync, back } = open(server);
    await sync();
    server.fail.read = "no-connection";
    await back();
    assert.equal(store.state().failed, true);
    assert.deepEqual(store.state().list, week());
    server.fail = {};
    store.refresh();
    await settle();
    assert.equal(store.state().failed, false);
  });

  it("reads nothing from a damaged file", () => {
    const files = phone();
    const server = hum(week());
    open(server, { files }).store.close();
    for (const file of files.files.values())
      for (const key of ["list", "queue"]) file.set(key, "{");
    assert.equal(open(server, { files }).store.state().list, null);
  });
});
