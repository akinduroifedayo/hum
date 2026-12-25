import assert from "node:assert/strict";
import * as session from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import { at } from "./phone-purchases-1357-draw.ts";
import { heard, tap, typeIn } from "./phone-requests-1358-draw.ts";
import { type Drawn, h } from "./render-bar.ts";

// Every purchase screen in every state, over invented records.

/** An answer that is there at once, so a frame settles on it. */
export const ready = (
  value: unknown,
): { then: (done: (v: unknown) => unknown) => unknown } => ({
  // biome-ignore lint/suspicious/noThenProperty: answers at once, so a frame settles.
  then: (done: (value: unknown) => unknown) => ready(done(value)),
});
const ok = (value: unknown) => ready({ kind: "ok", value });
const gone = () => ready({ kind: "refused", error: "unavailable" });
const lost = () => ready({ kind: "unreachable" });
const never = (): unknown => ({
  // biome-ignore lint/suspicious/noThenProperty: an answer that never comes.
  then: never,
});

export const zone = "America/Chicago";
const site = "site-1";

export const terms = (more: object = {}) => ({
  vendor_id: "vendor-a",
  pack_size: 4,
  whole_pack_only: true,
  pack_price: "20.00",
  unit_price: "5.00",
  unit_price_exact: true,
  packs: 3,
  stock_units: 12,
  total_minor: "6000",
  total_cost: "60.00",
  expected_date: "2027-01-08",
  currency: "USD",
  lead_time_days: 9,
  ...more,
});
const job = {
  work_order_id: "job-1",
  code: "WO-0031",
  title: "Reseal the pump",
  units: 5,
};
export const request = (more: object = {}) => ({
  id: "request-1",
  code: "PR-0012",
  site_id: site,
  version: 2,
  status: "pending",
  terms: terms(),
  part_id: "part-1",
  part_name: "Mechanical seal, 45 mm",
  part_unit: "each",
  part_bin_id: "bin-1",
  vendor_name: "Example Seal Supply",
  jobs: [job],
  available_actions: [],
  order: null,
  ...more,
});
const orderPart = (more: object = {}) => ({
  id: "order-1",
  code: "PO-0007",
  version: 1,
  status: "approved",
  terms: terms(),
  ...more,
});
const receipt = {
  id: "receipt-1",
  operation_id: "operation-1",
  received_at: "2026-12-18T15:30:00.000Z",
  accepted: 6,
  damaged: 1,
  held: 2,
  due: 4,
};
export const receiving = (more: object = {}) => ({
  enabled: true,
  due: 4,
  request_id: "request-1",
  request_code: "PR-0012",
  order_code: "PO-0007",
  jobs: ["job-1"],
  job_names: [job],
  history: [receipt],
  receiving_bin: "Main store · A1",
  ...more,
});
export const dispatch = {
  at: "2026-12-16T15:30:00.000Z",
  actor_name: "Sample Buyer",
  actor_role: "Storekeeper",
};
export const receivingOrder = (more: object = {}) => ({
  id: "order-1",
  code: "PO-0007",
  request_id: "request-1",
  site_id: site,
  part: "Mechanical seal, 45 mm",
  vendor: "Example Seal Supply",
  currency: "USD",
  version: 2,
  status: "dispatched",
  terms: terms(),
  jobs: [job],
  dispatch,
  receiving: receiving(),
  ...more,
});
export const ordered = (more: object = {}, order: object = {}) =>
  request({
    status: "approved",
    order: orderPart({ version: 2, status: "dispatched", dispatch, ...order }),
    ...more,
  });
export const service = {
  line_kind: "service",
  part_id: "part-9",
  work_order_id: "job-2",
  work_order_code: "WO-0040",
  work_order_title: "Balance the fan",
};
const directTerms = terms({
  pack_size: 1,
  whole_pack_only: false,
  packs: null,
  stock_units: 1,
  pack_price: "300.00",
  unit_price: "300.00",
  total_minor: "30000",
  total_cost: "300.00",
});
const listed = {
  id: "split-1",
  code: "PO-0009",
  status: "pending",
  vendor_name: "Sample Bearing Co",
  total_cost: "144.00",
  currency: "USD",
  line_count: 2,
  first_part_name: "Conveyor bearing",
  first_part_unit: "each",
  first_quantity: 12,
};
export const rows = [
  request({
    id: "request-2",
    code: "PR-0010",
    status: "approved",
    part_name: "Conveyor bearing",
    allocation_remaining: 8,
    available_actions: ["create"],
  }),
  request({ available_actions: ["approve", "reject"] }),
  request({
    id: "request-3",
    code: undefined,
    status: "rejected",
    part_name: "Gear oil",
    part_unit: undefined,
    terms: terms({ total_cost: "1240.50", stock_units: 40 }),
  }),
  ordered({ id: "request-4", code: "PR-0008", allocation_orders: [listed] }),
];
export const line = (more: object = {}) => ({
  id: "line-1",
  request_id: "request-1",
  request_code: "PR-0012",
  part_name: "Mechanical seal, 45 mm",
  part_unit: "each",
  assigned_units: 12,
  terms: terms(),
  jobs: [job],
  ...more,
});
export const secondLine = (more: object = {}) =>
  line({
    id: "line-2",
    request_id: "request-2",
    request_code: "PR-0010",
    part_name: "Conveyor bearing",
    assigned_units: 7,
    jobs: [],
    terms: terms({
      packs: 2,
      stock_units: 8,
      total_minor: "4000",
      total_cost: "40.00",
      expected_date: null,
    }),
    ...more,
  });
export const splitOrder = (order: object = {}, more: object = {}) => ({
  order: {
    id: "split-1",
    code: "PO-0009",
    site_id: site,
    status: "pending",
    version: 3,
    decision_reason: null,
    ...order,
  },
  vendor_name: "Sample Bearing Co",
  can_edit: false,
  vendors: [],
  available_actions: [],
  lines: [line(), secondLine()],
  ...more,
});

const offer = {
  id: "offer-1",
  vendor_name: "Example Seal Supply",
  is_preferred: true,
  last_price: "5.00",
  lead_time_days: 9,
};
const other = {
  id: "offer-2",
  vendor_name: "Sample Bearing Co",
  is_preferred: false,
  last_price: "5.50",
  lead_time_days: null,
};
const part = {
  id: "part-1",
  code: "P-0045",
  name: "Mechanical seal, 45 mm",
  stock_unit: "each",
  storerooms: [
    { bins: [{ id: "bin-1", bin_name: "A1", storeroom_name: "Main store" }] },
  ],
};
/** The parts a buyer may use: who has them, and where they go. */
export const catalogue = (more: object = {}) => ({
  listParts: () => ok({ parts: [part] }),
  detail: () => ok({ part }),
  partVendors: () => ({
    offers: () => ready({ ok: true, value: { vendors: [offer, other] } }),
  }),
  ...more,
});
export const suggestion = {
  part_id: "part-1",
  storeroom_id: "room-1",
  part_bin_id: "bin-1",
  minimum: 4,
  maximum: 12,
  available: 1,
  onOrder: 0,
  matchingPending: 0,
  jobShortages: 0,
  moreToRequest: 11,
  jobs: [],
};
export const preview = () =>
  ok({
    terms: terms(),
    currency: "USD",
    demand: { needed: 12, pending: 0, remaining: 12 },
    projection: { projected_available: 14, excess_over_maximum: 2 },
  });

export type Shown = {
  drawn: Drawn;
  show: (more?: Record<string, unknown>) => Drawn;
};
type Screen = (
  platform: NativePlatform,
  look?: { fontScale?: number; scheme?: "light" | "dark" },
) => Shown;

const screen =
  (file: string, name: string, props: Record<string, unknown>, extra = {}) =>
  (platform: NativePlatform, look: object = {}): Shown => {
    const drawn = at(file, name, { platform, ...look, extra });
    let given = props;
    const show = (more: Record<string, unknown> = {}) => {
      given = { ...given, ...more };
      return drawn(given);
    };
    return { drawn: show(), show };
  };

const nothing = () => {};
/** The purchases sheet over `api`, for a person who may do what `more` says. */
export const notice = (
  api: Record<string, unknown>,
  target: object | null = null,
  more: Record<string, unknown> = {},
  extra: object = {},
) =>
  screen(
    "PurchaseOrderNotice.tsx",
    "PurchaseOrderNotice",
    {
      api,
      target,
      siteId: site,
      siteName: "Main Plant",
      currency: "USD",
      timeZone: zone,
      prepare: catalogue(),
      jobs: [job],
      canReceive: true,
      renderReceiptFab: (open: () => void, label: string) =>
        h("Press", { label, onPress: open }),
      online: true,
      onClose: nothing,
      onOpenJob: nothing,
      ...more,
    },
    extra,
  );
export const list = (more: object = {}) => ({
  list: () => ok({ rows, next: null, ...more }),
});
export const opened = (
  record: object,
  more: Record<string, unknown> = {},
  kind = "request",
) =>
  notice(
    { record: () => ok(record) },
    { kind, id: kind === "order" ? "order-1" : "request-1" },
    more,
  );
export const split = (
  record: object,
  more: Record<string, unknown> = {},
  api: object = {},
) =>
  notice(
    { allocatedOrder: () => ok(record), ...api },
    { kind: "allocation", id: "split-1" },
    more,
  );

const then =
  (from: Screen, ...steps: ((shown: Shown) => void)[]): Screen =>
  (platform, look) => {
    const shown = from(platform, look);
    for (const step of steps) {
      step(shown);
      shown.drawn = shown.show();
    }
    return shown;
  };
/** Presses what is called this, or what has more behind that name. */
export const press = (label: string) => (shown: Shown) => {
  const named = heard(shown.drawn).flatMap(
    (line) => /^\[(.*)\]/.exec(line)?.[1] ?? [],
  );
  tap(
    shown.drawn,
    named.includes(label)
      ? label
      : (named.find((name) => name.startsWith(`${label}, `)) ?? label),
  );
};
export const type = (label: string, text: string) => (shown: Shown) =>
  typeIn(shown.drawn, label, text);
const goOffline = (shown: Shown) => {
  shown.drawn = shown.show({ online: false });
};

export const receivingShow = (
  order: object,
  more: Record<string, unknown> = {},
) =>
  screen("PhonePurchaseReceiving.tsx", "PhonePurchaseReceiving", {
    api: {},
    order,
    online: true,
    onOpenRequest: nothing,
    onOpenJob: nothing,
    onChanged: nothing,
    onSaved: nothing,
    leave: { to: "PO-0007", onPress: nothing },
    siteName: "Main Plant",
    ...more,
  });
export const splitReceiving = (more: Record<string, unknown> = {}) =>
  screen("PhoneAllocatedReceiving.tsx", "PhoneAllocatedReceiving", {
    api: {},
    order: splitOrder(
      { status: "dispatched" },
      {
        lines: [
          line({ receiving: receiving({ history: [], due: 12 }) }),
          secondLine({
            receiving: receiving({
              history: [],
              due: 8,
              request_id: "request-2",
              request_code: "PR-0010",
              job_names: [],
              jobs: [],
            }),
          }),
        ],
      },
    ),
    online: true,
    onOpenRequest: nothing,
    onOpenJob: nothing,
    onUnconfirmed: nothing,
    onChanged: nothing,
    onSaved: nothing,
    leave: { to: "PO-0009", onPress: nothing },
    siteName: "Main Plant",
    instead: null,
    ...more,
  });
export const resolution = (
  more: object = {},
  props: Record<string, unknown> = {},
) =>
  screen("PhoneDeliveryResolution.tsx", "PhoneDeliveryResolution", {
    api: {
      previewHeldAmendment: () =>
        ok({ order_total_minor: "7000", request_total_minor: "7000" }),
    },
    order: receivingOrder({
      receiving: receiving({
        can_resolve: true,
        can_close: true,
        close_jobs: [
          { id: "job-1", code: "WO-0031", title: job.title, lead: "Sam" },
        ],
        ...more,
      }),
    }),
    online: true,
    reload: nothing,
    ...props,
  });
const sources = (more: object = {}) => [
  request({ status: "approved", allocation_remaining: 12, ...more }),
];
export const allocations = (props: Record<string, unknown> = {}) =>
  screen("PhonePurchaseAllocations.tsx", "PhonePurchaseAllocations", {
    api: {},
    catalogue: catalogue(),
    leave: { to: "PR-0012", onPress: nothing },
    site,
    siteName: "Main Plant",
    sources: sources({ allocation_jobs: [job] }),
    online: true,
    loading: false,
    onChanged: nothing,
    onSaved: nothing,
    refresh: nothing,
    ...props,
  });
export const drafting = (props: Record<string, unknown> = {}) =>
  screen("PurchaseDraftScreen.tsx", "PurchaseDraftScreen", {
    api: { preview, previewDirect: preview },
    parts: catalogue(),
    jobs: [job],
    leave: { to: w.title, onPress: nothing },
    site: { id: site, name: "Main Plant", timeZone: zone },
    record: null,
    offline: false,
    onSave: nothing,
    onChanged: nothing,
    onOpenJob: nothing,
    onOpenRequest: nothing,
    ...props,
  });

const w = session.purchaseCopy;
const received = session.receivingCopy;
const returns = session.purchaseExceptionCopy;

export const decisions = { available_actions: ["approve", "reject"] };
const history = (more: object) =>
  receiving({ history: [{ ...receipt, ...more }] });
const amendment = (more: object = {}) => ({
  id: "amendment-1",
  operation_id: "operation-2",
  acceptance_operation_id: null,
  version: 1,
  status: "pending",
  units: 2,
  created_at: "2026-12-19T15:30:00.000Z",
  created_by: "Sample Buyer",
  decided_at: null,
  decided_by: null,
  accepted_by: null,
  order_total_minor: "7000",
  request_total_minor: "7000",
  ...more,
});

export const shows: Record<string, Screen> = {
  "list, requests": notice(list()),
  "list, requests, may only read": notice(list(), null, {
    prepare: undefined,
    canReceive: false,
  }),
  "list, one request picked": then(notice(list()), press("Conveyor bearing")),
  "list, orders": then(notice(list()), press(w.orders)),
  "list, orders, may only read": then(
    notice(list(), null, { prepare: undefined, canReceive: false }),
    press(w.orders),
  ),
  "list, no requests": notice(list({ rows: [] })),
  "list, no orders": then(notice(list({ rows: [] })), press(w.orders)),
  "list, more to come": notice(list({ next: "2" })),
  "list, loading": notice({ list: never }),
  "list, failed": notice({ list: lost }),
  "list, not allowed": notice({ list: gone }),
  "list, no signal": notice(list(), null, { online: false }),
  "record, waiting for this person": opened(request(decisions)),
  "record, waiting for someone else": opened(request()),
  "record, above this person's limit": opened(
    request({ available_actions: ["reject"] }),
  ),
  "record, rejected": opened(request({ status: "rejected" })),
  "record, approved": opened(
    request({
      status: "approved",
      available_actions: ["create"],
      allocation_remaining: 12,
    }),
  ),
  "record, approved, may only read": opened(
    request({ status: "approved", allocation_remaining: 12 }),
    { prepare: undefined },
  ),
  "record, all of it ordered": opened(
    request({
      status: "approved",
      allocation_remaining: 0,
      allocation_orders: [listed],
    }),
  ),
  "record, an item for a job": opened(
    request({
      part_bin_id: null,
      jobs: [],
      destination: { ...service, line_kind: "item" },
      terms: directTerms,
    }),
  ),
  "order, ready to send": opened(
    ordered(
      { available_actions: ["edit", "dispatch"] },
      { status: "approved", dispatch: undefined },
    ),
    {},
    "order",
  ),
  "order, sending it": then(
    opened(
      ordered(
        { available_actions: ["edit", "dispatch"] },
        { status: "approved", dispatch: undefined },
      ),
      {},
      "order",
    ),
    press(w.dispatch),
  ),
  "order, amended and waiting": opened(
    ordered(
      { available_actions: ["edit", "approve", "reject"] },
      { status: "pending", dispatch: undefined },
    ),
    {},
    "order",
  ),
  "order, part of it received": opened(
    ordered({ receivingOrder: receivingOrder() }),
    {},
    "order",
  ),
  "order, held units to settle": opened(
    ordered({
      receivingOrder: receivingOrder({
        receiving: receiving({ can_resolve: true, can_close: true }),
      }),
    }),
    {},
    "order",
  ),
  "order, held units accepted": opened(
    ordered({
      receivingOrder: receivingOrder({
        receiving: {
          ...history({
            held_acceptance: {
              amendment_id: "amendment-1",
              actor: "Sample Manager",
            },
          }),
          enabled: false,
        },
      }),
    }),
    {},
    "order",
  ),
  "order, a service": opened(
    ordered({
      part_bin_id: null,
      jobs: [],
      destination: service,
      receivingOrder: receivingOrder({
        destination: service,
        service_date: null,
        can_record_service_date: true,
        receiving: receiving({ history: [], due: 1 }),
      }),
    }),
    {},
    "order",
  ),
  "order, a service with its date": opened(
    ordered({
      part_bin_id: null,
      jobs: [],
      destination: service,
      receivingOrder: receivingOrder({
        destination: service,
        service_date: {
          vendor_date: "2027-01-11",
          version: 1,
          updated_at: "2026-12-19T15:30:00.000Z",
          activity: [
            {
              at: "2026-12-19T15:30:00.000Z",
              vendor_date: "2027-01-11",
              version: 1,
            },
          ],
        },
        can_record_service_date: true,
        receiving: receiving({ history: [], due: 1 }),
      }),
    }),
    {},
    "order",
  ),
  "record, no signal after it loaded": then(
    opened(request(decisions)),
    goOffline,
  ),
  "record, loading": notice(
    { record: never },
    { kind: "request", id: "request-1" },
  ),
  "record, failed": notice(
    { record: lost },
    { kind: "request", id: "request-1" },
  ),
  "record, not allowed": notice(
    { record: gone },
    { kind: "request", id: "request-1" },
  ),
  "record, no signal": notice(
    { record: never },
    { kind: "request", id: "request-1" },
    { online: false },
  ),
  "split order, waiting for this person": split(splitOrder({}, decisions)),
  "split order, a reason written": then(
    split(splitOrder({}, decisions)),
    type(w.decisionReason, "Too many"),
  ),
  "split order, waiting for someone else": split(splitOrder()),
  "split order, two currencies": split(
    splitOrder(
      {},
      {
        lines: [
          line(),
          secondLine({ terms: terms({ currency: "EUR", packs: null }) }),
        ],
      },
    ),
  ),
  "split order, rejected": split(
    splitOrder({ status: "rejected", decision_reason: "Too many" }),
  ),
  "split order, may amend": split(
    splitOrder({ status: "approved" }, { can_edit: true }),
  ),
  "split order, amending": then(
    split(
      splitOrder(
        { status: "approved" },
        {
          can_edit: true,
          vendors: [{ id: "vendor-b", name: "Example Seal Supply" }],
        },
      ),
    ),
    press(w.edit),
  ),
  "split order, sent and part received": split(
    splitOrder(
      { status: "dispatched" },
      {
        dispatch,
        lines: [line({ receiving: receiving() }), secondLine()],
      },
    ),
  ),
  "split order, a service line": split(
    splitOrder(
      { status: "dispatched" },
      {
        lines: [
          line({
            destination: service,
            terms: directTerms,
            jobs: [],
            can_record_service_date: true,
            service_date: null,
            receiving: receiving({ history: [], due: 1 }),
          }),
        ],
      },
    ),
  ),
  "split order, loading": notice(
    { allocatedOrder: never },
    { kind: "allocation", id: "split-1" },
  ),
  "split order, failed": notice(
    { allocatedOrder: lost },
    { kind: "allocation", id: "split-1" },
  ),
  "split order, no signal": notice(
    { allocatedOrder: never },
    { kind: "allocation", id: "split-1" },
    { online: false },
  ),
  "choose an order to receive": then(
    notice({
      ...list(),
      receivable: () =>
        ok([
          {
            id: "order-1",
            code: "PO-0007",
            kind: "order",
            vendor: "Example Seal Supply",
            due: 4,
          },
          { id: "split-1", kind: "allocation", vendor: "Sample Co", due: 20 },
        ]),
    }),
    press(w.orders),
    press(received.open),
  ),
  "choose an order, none": then(
    notice({ ...list(), receivable: () => ok([]) }),
    press(w.orders),
    press(received.open),
  ),
  "choose an order, failed": then(
    notice({ ...list(), receivable: lost }),
    press(w.orders),
    press(received.open),
  ),
  "choose an order, no signal": then(
    notice({ ...list(), receivable: never }),
    press(w.orders),
    press(received.open),
    goOffline,
  ),
  "receive, enter": receivingShow(receivingOrder()),
  "receive, wrong numbers": then(
    receivingShow(receivingOrder()),
    type(received.packs, "9"),
  ),
  "receive, review": then(
    receivingShow(receivingOrder()),
    type(received.packs, "1"),
    type(received.damaged, "1"),
    press(received.review),
  ),
  "receive, no signal": receivingShow(receivingOrder(), { online: false }),
  "receive, a service": receivingShow(
    receivingOrder({
      destination: service,
      terms: directTerms,
      jobs: [],
      receiving: receiving({ history: [], due: 1, job_names: [], jobs: [] }),
    }),
  ),
  "receive a split order, first item": splitReceiving(),
  "receive a split order, second item": then(
    splitReceiving(),
    type(received.packs, "2"),
    press(received.nextItem("Conveyor bearing")),
  ),
  "receive a split order, review": then(
    splitReceiving(),
    type(received.packs, "2"),
    press(received.nextItem("Conveyor bearing")),
    type(received.packs, "1"),
    press(received.review),
  ),
  "held units, may settle": resolution(),
  "held units, may only read": resolution({
    can_resolve: false,
    can_close: false,
  }),
  "held units, returned": resolution({
    history: [
      {
        ...receipt,
        supplier_return: {
          operation_id: "operation-3",
          created_at: "2026-12-20T15:30:00.000Z",
          units: 2,
        },
      },
    ],
  }),
  "held units, an amendment to decide": resolution({
    can_decide_amendment: true,
    history: [{ ...receipt, amendment: amendment() }],
  }),
  "held units, an amendment approved": resolution({
    history: [{ ...receipt, amendment: amendment({ status: "approved" }) }],
  }),
  "held units, closed": resolution({
    can_close: false,
    closure: {
      id: "closure-1",
      operation_id: "operation-4",
      created_at: "2026-12-20T15:30:00.000Z",
      units: 4,
      reason: "Discontinued",
    },
  }),
  "held units, closing": then(resolution(), press(returns.close)),
  "combine or split, enter": allocations(),
  "combine or split, loading": allocations({ sources: [], loading: true }),
  "combine or split, not allowed": allocations({ sources: [] }),
  "combine or split, no signal": allocations({ sources: [], online: false }),
  "combine or split, nothing left": allocations({
    sources: sources({ allocation_remaining: 0 }),
  }),
  "draft, new": drafting(),
  "draft, amend": drafting({
    record: ordered(
      { available_actions: ["edit"] },
      { status: "approved", dispatch: undefined },
    ),
  }),
  "draft, from a low stock alert": drafting({
    suggestion,
    alertId: "alert-1",
  }),
  "draft, parts did not load": drafting({
    parts: catalogue({ listParts: lost }),
  }),
};

/** Draws again once the answers that take a moment have come in. */
export const settle = async (shown: Shown, wait = 0) => {
  if (wait) await new Promise((done) => setTimeout(done, wait));
  for (let turn = 0; turn < 4; turn++) {
    await new Promise(setImmediate);
    shown.drawn = shown.show();
  }
  return shown;
};

/** The search for an order waits this long after the last letter. */
const typed = 260;
export const read = async (name: string, platform: NativePlatform) => {
  const draws = shows[name] as Screen;
  // With nothing to say and nothing to do there, there is no card either.
  if (name === "held units, may only read") {
    assert.throws(() => draws(platform), /draws nothing/);
    return [];
  }
  return heard(
    (
      await settle(
        draws(platform),
        name.startsWith("choose an order") ? typed : 0,
      )
    ).drawn,
  );
};
