import assert from "node:assert/strict";
import test from "node:test";
import {
  applySavedVendorOffer,
  computeUnitPrice,
  createPartVendorState,
  type PartVendorSummary,
  partVendorApi,
  sortVendorOffers,
  type VendorAnswer,
  type VendorSummary,
  vendorTerms,
  vendorTermsDraft,
  vendorTermsPreview,
} from "../src/index.ts";

function offer(
  id: string,
  price: string | null,
  size: number,
  preferred = false,
): PartVendorSummary {
  return {
    id,
    site_id: "site",
    part_id: "part",
    vendor_id: id,
    vendor_name: id,
    vendor_scope: "local",
    vendor_site_id: "site",
    vendor_part_number: null,
    is_preferred: preferred,
    pack_size: size,
    pack_unit: "box",
    whole_pack_only: true,
    currency: "USD",
    last_price: price,
    lead_time_days: null,
    expected_arrival_date: null,
    ...computeUnitPrice(price, size),
  };
}

function deferred<T>() {
  let resolve: ((answer: T) => void) | undefined;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  assert.ok(resolve);
  return { promise, resolve };
}

function offerList(vendors: PartVendorSummary[]) {
  return { ok: true, value: { order_date: "2026-12-16", vendors } } as const;
}

test("pack edits preserve zero and preview full returned precision", () => {
  const draft = {
    ...vendorTermsDraft(),
    last_price: "60",
    pack_size: "12",
    lead_time_days: "0",
  };
  assert.deepEqual(vendorTermsPreview(draft), {
    unit_price: "5.00",
    unit_price_exact: true,
  });
  assert.equal(vendorTerms(draft).value?.lead_time_days, 0);
  assert.equal(
    vendorTerms({ ...draft, last_price: "0" }).value?.last_price,
    "0.00",
  );
  assert.equal(vendorTerms({ ...draft, pack_size: "0" }).field, "pack_size");
  assert.deepEqual(
    vendorTermsPreview({ ...draft, last_price: "1.00", pack_size: "3" }),
    {
      unit_price: "0.3333",
      unit_price_exact: false,
    },
  );
});

test("exact unit price orders offers and a confirmed preference keeps that order", () => {
  const north = offer("North", "60.00", 12, true);
  const river = offer("River", "36.00", 6);
  const unknown = offer("Unknown", null, 1);
  const free = offer("Free", "0.00", 1);
  const sorted = sortVendorOffers([river, unknown, north, free]);
  assert.deepEqual(
    sorted.map(({ id }) => id),
    ["Free", "North", "River", "Unknown"],
  );
  const confirmed = applySavedVendorOffer(sorted, {
    ...river,
    is_preferred: true,
  });
  assert.deepEqual(
    confirmed.map(({ id }) => id),
    sorted.map(({ id }) => id),
  );
  assert.deepEqual(
    confirmed.filter((row) => row.is_preferred).map(({ id }) => id),
    ["River"],
  );
  assert.equal(north.is_preferred, true);
});

test("inspection, a refused preferred write, and resume leave the last confirmed preference visible", async () => {
  const north = offer("North", "60.00", 12, true);
  const river = offer("River", "36.00", 6);
  let fresh:
    | ((
        answer: VendorAnswer<{
          order_date: string;
          vendors: PartVendorSummary[];
        }>,
      ) => void)
    | undefined;
  const controller = createPartVendorState({
    ...partVendorApi(
      async () => ({ ok: false, error: { error: "unreachable" } }),
      "site",
      "part",
    ),
    offers: () =>
      new Promise((resolve) => {
        fresh = resolve;
      }),
  });
  controller.load();
  fresh?.({
    ok: true,
    value: { order_date: "2026-12-16", vendors: [north, river] },
  });
  await Promise.resolve();
  controller.inspect("River");
  assert.equal(controller.snapshot().selectedId, "River");
  await controller.prefer("River");
  assert.equal(
    controller.snapshot().offers?.find(({ is_preferred }) => is_preferred)?.id,
    "North",
  );
  assert.equal(controller.snapshot().error?.error, "unreachable");
  const cancel = controller.load();
  cancel();
  fresh?.({ ok: true, value: { order_date: "2026-12-17", vendors: [] } });
  await Promise.resolve();
  assert.equal(controller.snapshot().offers?.length, 2);
});

for (const scope of ["local", "shared"] as const) {
  test(`a delayed offers read preserves a confirmed ${scope} vendor rename`, async () => {
    const vendor: VendorSummary = {
      id: "valve-supply",
      scope,
      site_id: scope === "local" ? "site" : null,
      name: "Valve Supply",
      contact_name: null,
      contact_email: null,
      contact_phone: null,
      website: null,
      notes: null,
    };
    const row = {
      ...offer("offer-a", "24.00", 6),
      vendor_id: vendor.id,
      vendor_name: vendor.name,
      vendor_scope: vendor.scope,
      vendor_site_id: vendor.site_id,
    };
    const lateRead = deferred<ReturnType<typeof offerList>>();
    let offers = Promise.resolve(offerList([row]));
    const controller = createPartVendorState({
      ...partVendorApi(
        async () => ({ ok: false, error: { error: "unreachable" } }),
        "site",
        "part",
      ),
      offers: () => offers,
      vendor: async () => ({ ok: true, value: vendor }),
      editVendor: async (_id, draft) => ({
        ok: true,
        value: { ...vendor, name: draft.name },
      }),
    });
    controller.load();
    await Promise.resolve();
    controller.inspect(row.id);
    await controller.editVendor(vendor.id);
    const { editor } = controller.snapshot();
    assert.ok(editor?.kind === "vendor");
    const savedName = "Valve and Seal Supply";
    controller.updateVendor({ ...editor.draft, name: savedName });

    offers = lateRead.promise;
    controller.load();
    await controller.saveVendor();
    assert.equal(controller.snapshot().offers?.[0]?.vendor_name, savedName);

    lateRead.resolve(offerList([{ ...row, lead_time_days: 4 }]));
    await Promise.resolve();
    assert.equal(controller.snapshot().offers?.[0]?.vendor_name, savedName);
    assert.equal(controller.snapshot().offers?.[0]?.lead_time_days, 4);
    assert.equal(controller.snapshot().selectedId, row.id);
    assert.equal(controller.snapshot().read, "ready");

    offers = Promise.resolve(
      offerList([{ ...row, vendor_name: "Valve Depot" }]),
    );
    controller.load();
    await Promise.resolve();
    assert.equal(controller.snapshot().offers?.[0]?.vendor_name, "Valve Depot");
  });
}

test("a delayed preference success leaves offers cleared after access is denied", async () => {
  const row = offer("Seal Supply", "24.00", 6);
  const write = deferred<VendorAnswer<PartVendorSummary>>();
  let offers: VendorAnswer<ReturnType<typeof offerList>["value"]> = offerList([
    row,
  ]);
  const controller = createPartVendorState({
    ...partVendorApi(
      async () => ({ ok: false, error: { error: "unreachable" } }),
      "site",
      "part",
    ),
    offers: async () => offers,
    prefer: () => write.promise,
  });
  controller.load();
  await Promise.resolve();
  controller.inspect(row.id);
  const pending = controller.prefer(row.id);

  offers = { ok: false, error: { error: "not_found" } };
  controller.load();
  await Promise.resolve();
  assert.equal(controller.snapshot().read, "denied");
  assert.equal(controller.snapshot().offers, null);

  write.resolve({ ok: true, value: { ...row, is_preferred: true } });
  await pending;
  assert.equal(controller.snapshot().read, "denied");
  assert.equal(controller.snapshot().offers, null);
  assert.equal(controller.snapshot().selectedId, null);
  assert.equal(controller.snapshot().busy, false);
});
