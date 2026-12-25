import { t as mobileWords } from "@hum/i18n/mobile";
import { t as sessionWords } from "@hum/i18n/session";
import type { PartSummary, Session } from "@hum/session";
import { sampleSession } from "@hum/session";
import * as buying from "./phone-purchases-1357-samples.ts";
import { h } from "./render-bar.ts";
import { stylesOf } from "./yoga-style.ts";

// Invented parts, vendors and purchases for the forms of #1363.

/** The half-height sheet, where every way out but Cancel asks `mayClose`. */
export const DetentSheet = ({
  mayClose,
  onClose,
  children,
}: {
  mayClose?: () => boolean;
  onClose: () => void;
  children: unknown;
}) =>
  h("View", {
    testID: "window",
    onRequestClose: () => {
      if (mayClose?.() ?? true) onClose();
    },
    children,
  });

const nothing = () => {};
const never = () => new Promise<never>(() => {});
const ok = (value: unknown) => async () => ({ kind: "ok", value });

export const SITE = "00000000-0000-4000-8000-000000000d02";
export const as = (role: string): Session =>
  ({
    ...sampleSession,
    rolesAt: { ...sampleSession.rolesAt, D02: [role] },
  }) as Session;
const counts = { on_hand: 6, reserved: 0, available: 6, on_order: 0 };
export const filter = {
  id: "part-7",
  scope: "local",
  site_id: SITE,
  code: "P-1041",
  name: "Oil filter",
  stock_unit: "ea",
  totals: counts,
  storerooms: [
    {
      id: "room-1",
      name: "Main store",
      totals: counts,
      bins: [
        {
          id: "stock-1",
          bin_id: "bin-1",
          bin_name: "A-01",
          storeroom_id: "room-1",
          storeroom_name: "Main store",
          balance_version: 1,
          ...counts,
        },
      ],
    },
  ],
} as unknown as PartSummary;
export const service = (over: object = {}) => ({
  listParts: ok({ parts: [filter] }),
  detail: ok({ part: filter }),
  ...over,
});
export const rooms = {
  listStorerooms: ok({
    storerooms: [
      {
        id: "room-1",
        name: "Main store",
        bins: [{ id: "bin-1", name: "A-01" }],
      },
    ],
  }),
  createBin: ok({ bin: { id: "bin-9" } }),
  placePartInBin: ok({ part: filter }),
};
/** A repair job with one spare taken off, and two costs it may be linked to. */
export const repair = {
  asset: "Feed pump 2",
  installed: [],
  removed: [
    {
      id: "spare-4",
      part: "Mechanical seal",
      serial: "MS-0008",
      expense: null,
      can_link: true,
    },
  ],
  expenses: [
    { id: "cost-1", description: "Seal shop" },
    { id: "cost-2", description: "Courier" },
  ],
};
/** Hum's side of a transfer, which never answers one unless `over` does. */
export const transferClient =
  (over: object = {}) =>
  () => ({
    retry: () => null,
    list: async () => [],
    detail: async () => filter,
    bins: async () => [
      { id: "bin-1", label: "Main store / A-01", onHand: 6 },
      { id: "bin-2", label: "Main store / A-02", onHand: 3 },
    ],
    dispatch: () => ({ id: "move-1" }),
    send: async () => {
      throw new Error("unreachable");
    },
    ...over,
  });

const vendorStyles = stylesOf("parts/vendor-controls.tsx", "vendorStyles");
type Say = (key: string, values?: object) => string;
/** What the phone itself gives these forms, and both lists of words. */
export const phone = {
  t: (key: string, values?: object) =>
    ((key.startsWith("session.") ? sessionWords : mobileWords) as Say)(
      key,
      values,
    ),
  AppState: { addEventListener: () => ({ remove: nothing }) },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: nothing,
  ui: vendorStyles,
  vendorStyles,
  usePhoneComments: () => null,
  usePhoneCommentControls: () => ({}),
};
/** Who sells the parts a purchase may be for. */
const seller = {
  id: "offer-1",
  part_id: "part-1",
  vendor_id: "vendor-a",
  vendor_name: "Example Seal Supply",
  is_preferred: true,
  last_price: "20.00",
  pack_size: 4,
  whole_pack_only: true,
  currency: "USD",
  lead_time_days: 9,
};
const seal = {
  id: "part-1",
  code: "P-0045",
  name: "Mechanical seal, 45 mm",
  stock_unit: "each",
  storerooms: [
    { bins: [{ id: "bin-1", bin_name: "A1", storeroom_name: "Main store" }] },
  ],
};
export const buyable = {
  listParts: async () => ({ kind: "ok", value: { parts: [seal] } }),
  detail: async () => ({ kind: "ok", value: { part: seal } }),
  partVendors: () => ({
    offers: async () => ({ ok: true, value: { vendors: [seller] } }),
  }),
};
/** The purchases sheet, open at `target` or at its list. */
export const purchases = (
  purchasesApi: object,
  target: object | null = null,
) => ({
  file: "parts/PurchaseOrderNotice.tsx",
  name: "PurchaseOrderNotice",
  names: phone,
  props: (onClose: () => void) => ({
    api: purchasesApi,
    target,
    siteId: "site-1",
    siteName: "Main Plant",
    currency: "USD",
    timeZone: "UTC",
    prepare: buyable,
    jobs: [],
    canReceive: true,
    renderReceiptFab: () => null,
    online: true,
    onOpenJob: nothing,
    onClose,
  }),
});
export const received = {
  kind: "ok",
  value: buying.ordered({ receivingOrder: buying.receivingOrder() }),
};
const harbor = {
  id: "offer-1",
  vendor_id: "vendor-1",
  vendor_name: "Harbor Supply",
  vendor_scope: "local",
  vendor_part_number: "HF-22",
  is_preferred: true,
  pack_size: 12,
  pack_unit: "box",
  whole_pack_only: true,
  currency: "USD",
  last_price: "144.00",
  unit_price: "12.00",
  unit_price_exact: true,
  lead_time_days: 7,
  expected_arrival_date: "2026-12-17",
};
const mill = {
  id: "vendor-2",
  scope: "local",
  name: "Mill Street Tools",
  contact_name: null,
  contact_email: null,
  contact_phone: null,
  website: null,
  notes: null,
};
/** A part's vendors, where every save answers as `save` does. */
export const vendorsAnswer = (save: () => Promise<unknown>) => ({
  api: service({
    partVendors: () => ({
      offers: async () => ({ ok: true, value: { vendors: [harbor] } }),
      vendors: async () => ({ ok: true, value: { vendors: [mill] } }),
      vendor: async () => ({
        ok: true,
        value: { ...mill, id: "vendor-1", name: "Harbor Supply" },
      }),
      link: save,
      editTerms: save,
      addVendor: save,
      editVendor: save,
    }),
  }),
});
export const unheard = async () => ({
  ok: false,
  error: { error: "unreachable" },
});
export const vendors = {
  file: "parts/VendorOffers.tsx",
  name: "VendorOffers",
  names: phone,
  props: () => ({
    siteId: SITE,
    partId: filter.id,
    unit: "ea",
    session: as("Storekeeper"),
    ...vendorsAnswer(never),
    online: true,
    onSignedOut: nothing,
  }),
};
