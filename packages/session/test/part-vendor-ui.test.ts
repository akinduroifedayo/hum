import assert from "node:assert/strict";
import test from "node:test";
import {
  applySavedVendorOffer,
  computeUnitPrice,
  createPartVendorState,
  type PartVendorSummary,
  partVendorApi,
  SESSION_CHECK_MS,
  sortVendorOffers,
  type VendorAnswer,
  type VendorSummary,
  vendorMoney,
  vendorOfferCopy,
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

async function concurrentPreference() {
  const north = offer("North", "60.00", 12, true);
  const river = offer("River", "36.00", 6);
  const initial = offerList([north, river]);
  const write = deferred<VendorAnswer<PartVendorSummary>>();
  const read = deferred<VendorAnswer<typeof initial.value>>();
  let offers = Promise.resolve<VendorAnswer<typeof initial.value>>(initial);
  const controller = createPartVendorState({
    ...partVendorApi(
      async () => ({ ok: false, error: { error: "unreachable" } }),
      "site",
      "part",
    ),
    offers: () => offers,
    prefer: () => write.promise,
  });
  controller.load();
  await Promise.resolve();
  controller.inspect(river.id);
  const pending = controller.prefer(river.id);
  offers = read.promise;
  controller.load();
  return {
    controller,
    pending,
    save: () =>
      write.resolve({ ok: true, value: { ...river, is_preferred: true } }),
    read: read.resolve,
    initial,
  };
}

for (const error of ["role_refused", "not_found"] as const) {
  for (const order of ["write first", "read first"] as const) {
    test(`a concurrent ${error} offers read clears access, ${order}`, async () => {
      const { controller, pending, read, save } = await concurrentPreference();
      if (order === "write first") {
        save();
        await pending;
        assert.equal(
          controller.snapshot().offers?.find(({ is_preferred }) => is_preferred)
            ?.id,
          "River",
        );
      }

      read({ ok: false, error: { error } });
      await Promise.resolve();
      assert.equal(controller.snapshot().read, "denied");
      assert.equal(controller.snapshot().offers, null);
      assert.equal(controller.snapshot().selectedId, null);
      if (order === "read first") save();
      await pending;

      const state = controller.snapshot();
      assert.equal(state.read, "denied");
      assert.equal(state.offers, null);
      assert.equal(state.selectedId, null);
      assert.equal(state.busy, false);
    });
  }
}

test("an older offers snapshot cannot undo a confirmed preference", async () => {
  const { controller, pending, read, save, initial } =
    await concurrentPreference();
  save();
  await pending;
  read(initial);
  await Promise.resolve();

  const state = controller.snapshot();
  assert.equal(state.read, "ready");
  assert.deepEqual(
    state.offers?.map(({ id, is_preferred }) => [id, is_preferred]),
    [
      ["North", false],
      ["River", true],
    ],
  );
  assert.equal(state.selectedId, "River");
});

test("phone vendor prices need only format with numeric inputs", (t) => {
  const Native = Intl.NumberFormat;
  t.mock.method(
    Intl,
    "NumberFormat",
    function PhoneNumberFormat(...args: ConstructorParameters<typeof Native>) {
      const formatter = new Native(...args);
      return {
        format(value: number) {
          assert.equal(typeof value, "number");
          return formatter.format(value);
        },
      };
    },
  );
  const north = vendorOfferCopy(offer("North", "60.00", 12), "seal");
  assert.equal(north.pack, "$60.00 per box of 12 seal");
  assert.equal(north.unit, "$5.00 per seal");
  assert.equal(
    vendorOfferCopy(offer("River", "36.00", 6), "seal").unit,
    "$6.00 per seal",
  );
  assert.equal(
    vendorOfferCopy(offer("Third", "1.00", 3), "seal").unit,
    "About $0.3333 per seal",
  );
  assert.equal(vendorMoney("0.000009765625", "USD"), "$0.000009765625");
  assert.equal(vendorMoney("0.00", "USD"), "$0.00");
  assert.equal(vendorMoney("9999999999.99", "USD"), "$9,999,999,999.99");
  assert.equal(vendorMoney("0.3333", "EUR"), "€0.3333");
});

for (const error of ["role_refused", "not_found"] as const) {
  test(`open offers clear on idle ${error} and ignore late writes until reauthorized`, async (t) => {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const row = offer("River", "36.00", 6);
    const allowed = offerList([row]);
    let authorized = true;
    let visible = true;
    const write = deferred<VendorAnswer<PartVendorSummary>>();
    const controller = createPartVendorState({
      ...partVendorApi(
        async () => ({ ok: false, error: { error: "unreachable" } }),
        "site",
        "part",
      ),
      offers: async () =>
        authorized ? allowed : { ok: false, error: { error } },
      prefer: () => write.promise,
    });
    const observer = controller.observe(() => visible);
    t.after(observer.stop);
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
    await settle();
    assert.equal(controller.snapshot().offers?.length, 1);
    controller.inspect(row.id);
    const pending = controller.prefer(row.id);
    authorized = false;
    t.mock.timers.tick(SESSION_CHECK_MS);
    await settle();
    assert.equal(controller.snapshot().read, "denied");
    write.resolve({ ok: true, value: { ...row, is_preferred: true } });
    await pending;
    assert.equal(controller.snapshot().offers, null);
    assert.equal(controller.snapshot().selectedId, null);
    visible = false;
    authorized = true;
    t.mock.timers.tick(SESSION_CHECK_MS);
    await settle();
    assert.equal(controller.snapshot().offers, null);
    visible = true;
    observer.wake();
    await settle();
    assert.deepEqual(controller.snapshot().offers, [row]);
  });
}
