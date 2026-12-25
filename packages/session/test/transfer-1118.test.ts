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
import { transferView, transferWords } from "../src/transfer-view.ts";

/** Names each fact once, and gives the shipment's day in any time zone. */
function readsAsFacts(model: ReturnType<typeof transferView>) {
  const labels = model.snapshot().details.map((d) => d.label);
  assert.equal(new Set(labels).size, labels.length, "a name is used twice");
  const zone = process.env.TZ;
  try {
    for (const tz of ["Pacific/Pago_Pago", "UTC", "Pacific/Kiritimati"]) {
      process.env.TZ = tz;
      const { details, rows } = model.snapshot();
      const day = details.find((d) => d.label === transferWords.date)?.value;
      assert.deepEqual([day, rows[0]?.date], ["1 Jan 2026", "1 Jan 2026"], tz);
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
}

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
      readsAsFacts(model);
      assert.equal(
        model.snapshot().details.find((d) => d.label === "Original amount")
          ?.value,
        "USD 100.0000",
      );
      const allowed = role === "Manager" && receiving;
      const wrong = () =>
        model.snapshot().fields.find((field) => field.key === "rate")?.problem;
      model.edit("rate", "0");
      assert.equal(wrong(), allowed ? transferWords.rateInvalid : undefined);
      model.edit("rate", "0.90");
      assert.equal(wrong(), undefined);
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

test("tracked transfer dispatch uses the selected source serials as its quantity", async () => {
  const site = currentSite(sampleSession).id;
  const counts = { on_hand: 3, available: 3, reserved: 0, on_order: 0 };
  const store = { id: "store", name: "Store" };
  const part = parsePartDetail({
    part: {
      id: "part",
      scope: "shared",
      site_id: null,
      code: "TRACKED",
      qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
      name: "Tracked part",
      description: null,
      manufacturer: null,
      manufacturer_part_number: null,
      stock_unit: "each",
      tracks_serial_spares: true,
      totals: counts,
      storerooms: [
        {
          ...store,
          totals: counts,
          bins: ["first", "second"].map((id) => ({
            ...counts,
            id,
            bin_id: id + "-bin",
            bin_name: id,
            storeroom_id: store.id,
            storeroom_name: store.name,
          })),
        },
      ],
    },
  }).part;
  const transfers: unknown[] = [];
  let eligibleAtSecond = ["B", "C"];
  let stale = true;
  const api = transferClient(
    async (path, body) => {
      if (body) {
        transfers.push(body);
        if (stale) {
          stale = false;
          eligibleAtSecond = ["C", "D"];
          throw new Error("transfer_serials_changed");
        }
        const end = {
          site_id: site,
          site_name: "Here",
          bin_id: "bin",
          bin_name: "Bin",
          storeroom_name: store.name,
        };
        return {
          ...body,
          sync_id: "shipment",
          part_id: part.id,
          source: end,
          destination: end,
          status: "in_transit",
          shipment_date: "2026-01-01",
          needs_rate: false,
          cost: null,
        };
      }
      if (path.includes("available-serials"))
        return { serials: path.includes("/first/") ? ["A"] : eligibleAtSecond };
      if (path.endsWith("/storerooms"))
        return {
          storerooms: [
            {
              ...store,
              site_id: site,
              description: null,
              bins: [
                {
                  id: "target",
                  storeroom_id: store.id,
                  name: "Target",
                  part_count: 0,
                },
              ],
            },
          ],
        };
      return path.includes("part-transfers") ? { transfers: [] } : { part };
    },
    () => "shipment",
  );
  const model = transferView({
    site,
    session: { ...sampleSession, rolesAt: { D02: ["Storekeeper"] } },
    part,
    api,
    online: true,
    signedOut: () => assert.fail(),
    updated: () => {},
  });
  await model.load();
  model.choose("new");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(!model.snapshot().fields.some((f) => f.key === "quantity"));
  model.selectSerials(["A"]);
  model.edit("source", "second");
  assert.deepEqual(model.snapshot().serialPicker?.selected, []);
  await new Promise<void>((resolve) => setImmediate(resolve));
  model.edit("bin", "target");
  assert.equal(model.scanSerial("A"), false);
  assert.equal(model.scanSerial(" B "), true);
  assert.equal(model.scanSerial("B"), true);
  model.editScan("C");
  assert.equal(model.scanSerial(), true);
  assert.deepEqual(model.snapshot().serialPicker?.selected, ["B", "C"]);
  assert.equal(model.snapshot().valid, true);
  await model.submit();
  assert.equal(model.snapshot().active, "new");
  assert.equal(model.snapshot().valid, false);
  assert.match(model.snapshot().note, /Review the refreshed list/);
  assert.deepEqual(model.snapshot().serialPicker?.options, ["C", "D"]);
  assert.deepEqual(model.snapshot().serialPicker?.selected, []);
  assert.equal(
    model.snapshot().fields.find((f) => f.key === "bin")?.value,
    "target",
  );
  model.selectSerials(["C", "D"]);
  await model.submit();
  const [firstDispatch, dispatch] = transfers as {
    quantity: number;
    serial_numbers: string[];
  }[];
  assert.equal(firstDispatch?.quantity, 2);
  assert.deepEqual(firstDispatch?.serial_numbers, ["B", "C"]);
  assert.equal(dispatch?.quantity, 2);
  assert.deepEqual(dispatch?.serial_numbers, ["C", "D"]);
  assert.deepEqual(model.snapshot().details.find((d) => d.serials)?.serials, [
    "C",
    "D",
  ]);
  assert.equal(
    model.snapshot().details.find((d) => d.label === "Expected")?.value,
    "2 units",
  );
  model.dispose();
});
