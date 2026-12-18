import assert from "node:assert/strict";
import test from "node:test";
import {
  parseShipment,
  receiptPreview,
  transferClient,
  transferQuantity,
  transferRate,
} from "../src/transfer-client.ts";

test("shipment-date value rounds once in four-place money", () => {
  assert.equal(receiptPreview("100.0000", "0.90"), "90.0000");
  assert.equal(receiptPreview("0.0001", "0.50000000"), "0.0001");
  for (const invalid of ["0", "-1", "0.000000001", "NaN", "1e2"])
    assert.equal(transferRate(invalid), false);
  for (const invalid of ["0", "-1", "1.1111", "1e2"])
    assert.equal(transferQuantity(invalid), null);
  assert.equal(transferQuantity("1.125"), 1.125);
});
test("ambiguous dispatch survives reload for the same actor only, stale refusal clears it", async () => {
  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  };
  let reason = "no_connection";
  const client = (a: string) =>
    transferClient(
      async () => {
        throw new Error(reason);
      },
      () => "a",
      store,
      a,
    )("site", "part");
  const intent = client("one").dispatch("bin", "other", "dest", 2, 5);
  await assert.rejects(client("one").send(intent), /no_connection/);
  assert.equal(client("two").retry(), null);
  assert.deepEqual(client("one").retry(), intent);
  reason = "transfer_review_required";
  await assert.rejects(client("one").send(intent), /review_required/);
  assert.equal(client("one").retry(), null);
});
test("history rejects unrelated site and part", () => {
  const end = {
    site_id: "one",
    site_name: "One",
    bin_id: "b",
    bin_name: "B",
    storeroom_name: "S",
  };
  const row = {
    source: end,
    destination: { ...end, site_id: "two" },
    id: "m",
    part_id: "p",
    sync_id: "s",
    quantity: 1,
    status: "in_transit",
    needs_rate: true,
    cost: null,
  };
  assert.equal(parseShipment(row, "two", "p").id, "m");
  assert.throws(() => parseShipment(row, "three", "p"));
  assert.throws(() => parseShipment(row, "one", "q"));
});

import { parsePartDetail } from "../src/parts.ts";
import {
  currentSite,
  type Session,
  sampleSession,
} from "../src/sample-session.ts";
import { transferView } from "../src/transfer-view.ts";

test("both clients gate shipment-date conversion on the receiving cost role and hide value offline", async () => {
  const site = currentSite(sampleSession).id;
  const part = parsePartDetail({
    part: {
      id: "00000000-0000-4000-8000-000000000001",
      scope: "shared",
      site_id: null,
      code: "SEAL",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Seal",
      description: null,
      manufacturer: null,
      manufacturer_part_number: null,
      stock_unit: "each",
      totals: { on_hand: 0, available: 0, reserved: 0, on_order: 0 },
      storerooms: [],
    },
  }).part;
  const end = {
    site_id: site,
    site_name: "Here",
    bin_id: "b",
    bin_name: "Bin",
    storeroom_name: "Store",
  };
  for (const receiving of [true, false]) {
    for (const role of ["Manager", "Technician"] as const) {
      const session: Session = { ...sampleSession, rolesAt: { D02: [role] } };
      const row = {
        id: "shipment",
        sync_id: "id",
        part_id: part.id,
        source: { ...end, site_id: receiving ? "away" : site },
        destination: { ...end, site_id: receiving ? site : "away" },
        quantity: 1,
        status: "in_transit",
        shipment_date: "2026-01-01",
        needs_rate: true,
        cost: {
          original_value: "100.0000",
          original_currency: "USD",
          receiving_currency: "EUR",
          rate: null,
          converted_value: null,
        },
      };
      const api = transferClient(
        async (path) =>
          path.includes("part-transfers") ? { transfers: [row] } : { part },
        () => "id",
      );
      const model = transferView({
        site,
        session,
        part,
        api,
        online: true,
        signedOut: () => assert.fail(),
        updated: () => {},
      });
      await model.load();
      assert.ok(model.snapshot().loaded);
      model.choose("shipment");
      model.edit("rate", "0.90");
      const allowed = role === "Manager" && receiving;
      assert.equal(model.snapshot().valid, allowed);
      assert.equal(
        model.snapshot().details.some((d) => d.value === "EUR 90.0000"),
        allowed,
      );
      model.connect(false);
      assert.equal(model.snapshot().valid, false);
      assert.ok(!JSON.stringify(model.snapshot()).includes("100.0000"));
      model.dispose();
    }
  }
});

test("the exact Inbox shipment opens and posts its rate only as receiving cost manager", async () => {
  const site = currentSite(sampleSession).id;
  const part = parsePartDetail({
    part: {
      id: "00000000-0000-4000-8000-000000000001",
      scope: "shared",
      site_id: null,
      code: "SEAL",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Seal",
      description: null,
      manufacturer: null,
      manufacturer_part_number: null,
      stock_unit: "each",
      totals: { on_hand: 0, available: 0, reserved: 0, on_order: 0 },
      storerooms: [],
    },
  }).part;
  const end = {
    site_id: site,
    site_name: "Here",
    bin_id: "b",
    bin_name: "Bin",
    storeroom_name: "Store",
  };
  for (const receiving of [true, false]) {
    for (const role of ["Manager", "Technician"] as const) {
      const session: Session = { ...sampleSession, rolesAt: { D02: [role] } };
      const row = {
        id: "shipment",
        sync_id: "id",
        part_id: part.id,
        source: { ...end, site_id: receiving ? "away" : site },
        destination: { ...end, site_id: receiving ? site : "away" },
        quantity: 1,
        status: "in_transit",
        shipment_date: "2026-01-01",
        needs_rate: true,
        cost: {
          original_value: "100.0000",
          original_currency: "USD",
          receiving_currency: "EUR",
          rate: null,
          converted_value: null,
        },
      };
      const writes: unknown[] = [];
      const api = transferClient(
        async (path, body) => {
          if (body) {
            writes.push({ path, body });
            row.needs_rate = false;
            return row;
          }
          assert.ok(
            !path.includes("part-transfers"),
            "record entry never loads the transfer list",
          );
          return { part };
        },
        () => "id",
      );
      const model = transferView({
        site,
        session,
        part,
        api,
        record: {
          id: row.id,
          read: async () => parseShipment(row, site, part.id),
        },
        online: true,
        signedOut: () => assert.fail(),
        updated: () => {},
      });
      await model.load();
      assert.ok(model.snapshot().loaded);
      assert.equal(model.snapshot().active, row.id);
      model.edit("rate", "0.90");
      const allowed = role === "Manager" && receiving;
      assert.equal(model.snapshot().valid, allowed);
      assert.equal(
        model.snapshot().details.some((d) => d.value === "EUR 90.0000"),
        allowed,
      );
      if (allowed) await model.submit();
      assert.deepEqual(
        writes,
        allowed
          ? [
              {
                path: `/api/sites/${site}/part-transfers/${row.id}/rate`,
                body: { rate: "0.90" },
              },
            ]
          : [],
      );
      model.connect(false);
      assert.equal(model.snapshot().valid, false);
      assert.ok(!JSON.stringify(model.snapshot()).includes("100.0000"));
      model.dispose();
    }
  }
});
