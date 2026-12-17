import assert from "node:assert/strict";
import type { KitScope, PartKit } from "../src/part-kit-client.ts";
import type { PartKitCommand } from "../src/part-reservation-command.ts";
import type { ReservationClient } from "../src/reservation-client.ts";
import { readinessOf } from "../src/work-order-readiness.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";

export const actor = id(6);
export const kitScope: KitScope = {
  siteId: id(2),
  orderId: id(1),
  viewerId: actor,
};

export function kitFixture(): PartKit {
  return {
    work_order_id: id(1),
    staging_spot: "Bay A",
    kit_marked_ready: false,
    kit_ready_at: null,
    kit_ready_by: null,
    non_stock_pending: false,
    policy: { allow_reserved_as_kitted: false, has_storekeeper: true },
    readiness: readinessOf({ parts_kitted: {}, permit_or_lockout: {} }),
    reservations: [
      {
        id: id(4),
        work_order_id: id(1),
        part_bin_id: id(5),
        moved_from_id: null,
        queue_position: 12,
        requested: 2,
        reserved: 1,
        picked: 1,
        shortage: 0,
      },
    ],
    picks: [
      {
        id: id(7),
        work_order_id: id(1),
        reservation_id: id(4),
        part_bin_id: id(5),
        quantity: 1,
        staging_spot: "Bay A",
        picked_by: actor,
        picked_at: "2026-12-17T20:00:00.000Z",
      },
    ],
  };
}

export const fixturePick = {
  kind: "pick_part_reservation",
  pick_id: id(9),
  reservation_id: id(4),
  staging_spot: "bay A",
  quantity: 1,
} as const satisfies PartKitCommand;

export function pickedKit(command = fixturePick): PartKit {
  const kit = kitFixture();
  kit.staging_spot = null;
  kit.reservations[0] = { ...kit.reservations[0]!, reserved: 0, picked: 2 };
  kit.picks.push({
    ...kit.picks[0]!,
    id: command.pick_id,
    quantity: command.quantity,
    staging_spot: command.staging_spot,
  });
  return kit;
}

export async function checkKitAdapter(
  factory: (fetchImpl: typeof fetch) => ReservationClient | undefined,
  phone = false,
) {
  const host = reservationFixture();
  const calls: { path: string; payload: unknown }[] = [];
  let current = kitFixture();
  let visible = true;
  const ready = {
    ...pickedKit(),
    kit_marked_ready: true,
    staging_spot: "Bay B",
    kit_ready_at: "2026-12-17T20:30:00.000Z",
    kit_ready_by: actor,
  };
  const load = factory(async (url, init) => {
    const path = new URL(String(url), "https://example.invalid").pathname;
    const order = `/api/work-orders/${id(1)}`;
    const site = `/api/sites/${id(2)}`;
    if (phone)
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        "Bearer fixture",
      );
    else assert.equal(init?.credentials, "same-origin");
    if (
      !visible &&
      (path === `${order}/part-kit` || path === `${order}/part-reservations`)
    )
      return Response.json({ error: "not_found" }, { status: 404 });
    if (path === `${site}/parts`)
      return Response.json({
        parts: host.source.catalog.map((p) => ({
          ...p,
          scope: "local",
          description: null,
          manufacturer: null,
          manufacturer_part_number: null,
          qr_token: "sample",
          totals: p.storerooms[0]?.totals,
        })),
      });
    if (path === `${order}/part-reservations`)
      return Response.json({ reservations: current.reservations });
    if (path === `${site}/pick-list`)
      return Response.json({
        policy: current.policy,
        items: [
          {
            ...current,
            title: host.order.title,
            code: host.order.code,
            status: host.order.status,
          },
        ],
      });
    const payload = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, payload });
    if (path === `${order}/part-kit/picks`) {
      current = pickedKit();
      throw Error("fixture response was lost");
    }
    if (path === `${order}/part-kit/ready`) {
      current = ready;
      return Response.json(ready);
    }
    assert.equal(path, `${order}/part-kit`);
    assert.equal(init?.method, "GET");
    return Response.json(current);
  });
  assert.ok(load);
  const source = await load(
    id(2),
    id(1),
    new AbortController().signal,
    () => {},
    kitScope.viewerId,
  );
  assert.ok(source.kit && "kit" in source.kit.result);
  assert.ok(load.cached?.(id(2), id(1), actor));
  assert.equal(load.cached?.(id(2), id(1), id(8)), undefined);
  const api = source.kit.api;
  const queue = await api.sitePickList(id(2));
  assert.ok("items" in queue);
  assert.equal(queue.items[0]?.code, "WO-1");
  assert.equal(source.kit.result.kit.reservations[0]?.reserved, 1);
  assert.equal(
    await api.submit(kitScope, fixturePick, fixturePick.staging_spot),
    "uncertain",
  );
  assert.equal(await api.reconcile(kitScope), "saved");
  assert.equal(
    await api.submit(
      kitScope,
      { kind: "mark_part_kit_ready", staging_spot: "Bay B" },
      "Bay B",
    ),
    "saved",
  );
  assert.ok(!api.pending(kitScope));
  assert.deepEqual(
    calls.map((call) => [call.path.split("/").at(-1), call.payload]),
    [
      ["part-kit", null],
      [
        "picks",
        {
          pick_id: id(9),
          reservation_id: id(4),
          staging_spot: "bay A",
          quantity: 1,
        },
      ],
      ["part-kit", null],
      ["ready", { staging_spot: "Bay B" }],
    ],
  );
  visible = false;
  await assert.rejects(
    load(id(2), id(1), new AbortController().signal, () => {}, actor),
  );
  assert.equal(load.cached?.(id(2), id(1), actor), undefined);
}
