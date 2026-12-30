import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type AssetStop, openStopDraft } from "@hum/session";
import {
  offeredOrders,
  readStopForm,
  type StopMode,
  stopInForm,
  stopRights,
} from "../src/stop-form.ts";

const fan = { id: "wo-fan", label: "WO-0004 · Secure fan guard" };
const belt = { id: "wo-belt", label: "WO-0002 · Tighten belt" };
const stop = (over: Partial<AssetStop>) =>
  ({ id: "s1", work_order_id: null, restarted_at: null, ...over }) as AssetStop;
const rights = (over: Partial<Parameters<typeof stopRights>[0]> = {}) =>
  stopRights({
    state: "in_service",
    stops: [],
    recordable: [],
    mayRecordHere: false,
    ...over,
  });

describe("what a person may do with a machine's stops (#1734)", () => {
  it("lets the permission, or one assigned work order, record", () => {
    assert.equal(rights().record, false);
    assert.equal(rights({ mayRecordHere: true }).record, true);
    assert.equal(rights({ recordable: [fan] }).record, true);
  });

  it("asks which work order when there are several and no permission", () => {
    const own = rights({ recordable: [fan, belt] });
    assert.deepEqual([own.record, own.several], [false, true]);
    const any = rights({ recordable: [fan, belt], mayRecordHere: true });
    assert.deepEqual([any.record, any.several], [true, false]);
  });

  it("offers no new stop on a stopped or retired machine", () => {
    const running = stop({});
    const stopped = rights({ mayRecordHere: true, stops: [running] });
    assert.equal(stopped.record, false);
    assert.equal(stopped.running, running);
    const retired = rights({ mayRecordHere: true, state: "retired" });
    assert.deepEqual([retired.active, retired.record], [false, false]);
    assert.equal(retired.restart(running), false);
  });

  it("restarts a stop on the person's own work, or any with the permission", () => {
    const own = rights({ recordable: [fan] });
    assert.equal(own.restart(stop({ work_order_id: fan.id })), true);
    assert.equal(own.restart(stop({ work_order_id: belt.id })), false);
    assert.equal(own.restart(stop({})), true);
    assert.equal(rights().restart(stop({})), false);
    const any = rights({ mayRecordHere: true });
    assert.equal(any.restart(stop({ work_order_id: belt.id })), true);
    assert.equal(
      any.restart(stop({ restarted_at: "2026-12-30T10:00:00.000Z" })),
      false,
    );
  });
});

describe("the work order chosen in an open form (#1734)", () => {
  it("stays in view once it is no longer offered", () => {
    assert.deepEqual(offeredOrders([belt], fan), [belt, fan]);
    assert.deepEqual(offeredOrders([], fan), [fan]);
  });

  it("adds nothing while it is offered, or when none is chosen", () => {
    const orders = [fan, belt];
    assert.equal(offeredOrders(orders, fan), orders);
    assert.equal(offeredOrders(orders, null), orders);
  });
});

describe("an open downtime form outlives the connection (#1734)", () => {
  const read = (file: string) =>
    readFileSync(
      new URL(`../src/work-orders/${file}`, import.meta.url),
      "utf8",
    );

  it("keeps the section mounted while a form is open", () => {
    const section = read("AssetStops.tsx");
    const [body = ""] = section.split("export function AssetStops").slice(1);
    const [before = ""] = body.split('<section className="asset-section">');
    const guard = before.indexOf("if (!form) {");
    assert.ok(guard > 0);
    assert.ok(before.indexOf("return null") > guard);
    assert.match(section, /\{form \? \(\s*<DowntimeDialog/);
  });

  it("keeps downtime mounted when the work can't be read", () => {
    assert.match(
      read("AssetWork.tsx"),
      /state\.kind === "failed"\)\s*return \(\s*<>\s*\{downtime\}/,
    );
  });
});

describe("the stop an open form is about (#1734)", () => {
  const opened = stop({
    version: 1,
    stopped_at: "2026-12-30T08:00:00.000Z",
  });
  const earlier = {
    ...opened,
    version: 2,
    stopped_at: "2026-12-30T07:00:00.000Z",
  };
  const closed = {
    ...opened,
    version: 2,
    restarted_at: "2026-12-30T09:00:00.000Z",
  };
  const another = stop({ id: "s2", stopped_at: "2026-12-30T10:00:00.000Z" });
  const form = (
    mode: StopMode,
    over: Partial<Parameters<typeof stopInForm>[0]> = {},
  ) =>
    stopInForm({
      mode,
      opened: mode === "stop" ? null : opened,
      stops: [opened],
      read: "read",
      online: true,
      order: "",
      sent: null,
      ...over,
    });
  const modes: StopMode[] = ["stop", "restart", "correct", "link", "unlink"];

  it("holds every form offline and lets it go on reconnect", () => {
    for (const mode of modes) {
      assert.equal(form(mode, { online: false }).hold, "offline", mode);
      assert.equal(form(mode).hold, null, mode);
    }
  });

  it("holds a form on a stop until that stop is read again", () => {
    for (const mode of modes.slice(1)) {
      assert.equal(form(mode, { read: "reading" }).hold, "reading", mode);
      assert.equal(form(mode, { read: "failed" }).hold, "failed", mode);
    }
    assert.equal(form("stop", { read: "failed" }).hold, null);
  });

  it("shows a restart the corrected start of the same stop", () => {
    const now = form("restart", { stops: [earlier] });
    assert.equal(now.stop?.stopped_at, earlier.stopped_at);
    assert.equal(now.hold, null);
    assert.equal(
      form("restart", { stops: [earlier], read: "reading" }).hold,
      "reading",
    );
  });

  it("checks the typed end against the start as it is now", () => {
    const draft = {
      ...openStopDraft(opened, "UTC"),
      restartDay: "2026-12-30",
      restartTime: "09:00",
    };
    const end = (mode: StopMode, start: string) =>
      readStopForm(mode, draft, opened, { ...opened, stopped_at: start }, "UTC")
        ?.restarted_at;
    const typed = "2026-12-30T09:00:00.000Z";
    assert.equal(end("restart", earlier.stopped_at), typed);
    assert.equal(end("restart", "2026-12-30T09:30:00.000Z"), undefined);
    // A correction sends the start the person typed.
    assert.equal(end("correct", "2026-12-30T09:30:00.000Z"), typed);
  });

  it("holds a correction and an unlink when the stop changed", () => {
    for (const mode of ["correct", "unlink"] as const) {
      const now = form(mode, { stops: [earlier] });
      assert.equal(now.hold, "changed", mode);
      assert.equal(now.stop?.version, opened.version, mode);
    }
  });

  it("holds a restart once somebody closed the stop", () => {
    assert.equal(form("restart", { stops: [closed] }).hold, "restarted");
    // The form's own save landed and its answer was lost.
    const own = form("restart", { stops: [closed], sent: closed.restarted_at });
    assert.equal(own.hold, null);
  });

  it("never moves to the stop that runs now", () => {
    const replaced = form("restart", { stops: [another, closed] });
    assert.deepEqual([replaced.stop?.id, replaced.hold], ["s1", "restarted"]);
    for (const mode of modes.slice(1)) {
      const gone = form(mode, { stops: [another] });
      assert.deepEqual([gone.stop?.id, gone.hold], ["s1", "gone"], mode);
    }
  });

  it("holds a link when the stop is on another work order", () => {
    const linked = { ...opened, version: 2, work_order_id: belt.id };
    const link = (order: string) =>
      form("link", { stops: [linked], order }).hold;
    assert.equal(link(fan.id), "linked");
    assert.equal(link(belt.id), null);
    assert.equal(form("link", { stops: [earlier], order: fan.id }).hold, null);
  });
});
