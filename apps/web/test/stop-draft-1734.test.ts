import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { AssetStop } from "@hum/session";
import { offeredOrders, stopRights } from "../src/stop-form.ts";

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

  it("checks the connection before it sends anything", () => {
    const [, submit = ""] = read("AssetDowntime.tsx").split(
      "const submit = async () => {",
    );
    assert.ok(submit.indexOf("if (!online)") > 0);
    assert.ok(submit.indexOf("if (!online)") < submit.indexOf("setBusy(true)"));
  });
});
