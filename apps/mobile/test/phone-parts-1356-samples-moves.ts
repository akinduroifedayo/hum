import {
  as,
  audit,
  belt,
  bin,
  filter,
  grease,
  id,
  kept,
  lost,
  never,
  ok,
  onPart,
  opens,
  type Props,
  part,
  partShows,
  press,
  refused,
  room,
  type Show,
  SITE,
  type Step,
  service,
  stockShows,
  vendors,
} from "./phone-parts-1356-samples.ts";

// Every state of what is moved, issued, counted, bought and fitted, with
// invented parts and people.

const ZONE = "America/Chicago";

// What moved.

export const moved = (
  n: number,
  kind: string,
  quantity: string,
  over: Props = {},
) => ({
  id: id("7", n),
  kind,
  place: "Main store",
  binId: id("c", 1),
  bin: "A-01",
  madeAt: "2026-12-08T15:30:00Z",
  postedAt: "2026-12-08T15:30:00Z",
  quantity,
  amount: null,
  currency: null,
  originalIssue: null,
  workOrderId: null,
  workOrderCode: null,
  assetId: null,
  assetName: null,
  sourceRef: null,
  countedInId: null,
  pending: false,
  ...over,
});
export const page = (
  movements: unknown[],
  nextCursor: string | null = null,
) => ({
  movements,
  usage: { issued: "4", returned: "1", netUsed: "3" },
  nextCursor,
});
const everyMove = page(
  [
    moved(1, "issue", "3", {
      workOrderId: id("9", 1),
      workOrderCode: "WO-2041",
      assetName: "Feed pump 2",
      amount: "36.00",
      currency: "USD",
      pending: true,
      countedInId: id("8", 1),
      postedAt: "2026-12-09T15:30:00Z",
    }),
    moved(2, "return", "1", {
      workOrderCode: "WO-2041",
      amount: "12.00",
      currency: "USD",
      originalIssue: {
        id: id("7", 1),
        madeAt: "2026-12-08T15:30:00Z",
        quantity: "3",
        amount: "36.00",
        currency: "USD",
      },
    }),
    moved(3, "receipt", "10", { sourceRef: "PO-88" }),
    moved(4, "opening", "5", { sourceRef: "First count" }),
    moved(5, "count", "-2", { amount: "-24.00", currency: "USD" }),
    moved(6, "count_reversal", "2"),
    moved(7, "transfer_in", "4"),
    moved(8, "transfer_out", "-4"),
  ],
  "older",
);
const movement = (over: Props = {}): Props => ({
  site: SITE,
  part: filter,
  zone: ZONE,
  online: true,
  read: ok(everyMove),
  onSignedOut: press,
  onOpenWorkOrder: press,
  children: null,
  ...over,
});
export const usage = {
  room: id("e", 1),
  from: "2026-09-11",
  through: "2026-12-09",
  start: "2026-09-11T05:00:00.000Z",
  end: "2026-12-10T06:00:00.000Z",
};
export const onMoves = (over: Props = {}, ...steps: Step[]) =>
  opens(
    "PartMovementActivity",
    "PartMovementActivity",
    movement(over),
    ...steps,
  );
const MODE = "Stock movements, Activity";
/** One movement's row, which opens it. */
const row = (kind: string, quantity: string) =>
  `${kind}, ${quantity} ea, Tue 8 Dec, 09:30, Main store / A-01`;

export const moveShows: Record<string, Show> = {
  "moves: nothing chosen": onMoves(),
  "moves: choosing what is shown": onMoves({}, MODE),
  "moves: all of them, no dates yet": onMoves({}, MODE, "All movements"),
  "moves: no dates, and asked for": onMoves(
    {},
    MODE,
    "All movements",
    "Show movements",
  ),
  "moves: no storeroom": onMoves({ part: grease }, MODE, "All movements"),
  "moves: a period": onMoves({ suggestedUsage: usage }),
  "moves: a period, no storeroom it may open": onMoves({
    suggestedUsage: usage,
    onOpenWorkOrder: undefined,
  }),
  "moves: a period, loading": onMoves({ suggestedUsage: usage, read: never }),
  "moves: a period, empty": onMoves({
    suggestedUsage: usage,
    read: ok(page([])),
  }),
  "moves: a period, failed": onMoves({ suggestedUsage: usage, read: lost }),
  "moves: no signal": onMoves({ online: false }, MODE, "All movements"),
  "moves: an issue opened": onMoves(
    { suggestedUsage: usage },
    row("Issue", "−3"),
  ),
  "moves: a return opened": onMoves(
    { suggestedUsage: usage },
    row("Return", "+1"),
    "Original issue",
  ),
  "moves: a receipt opened": onMoves(
    { suggestedUsage: usage },
    row("Receipt", "+10"),
  ),
  "moves: a first balance opened": onMoves(
    { suggestedUsage: usage },
    row("Opening balance", "+5"),
  ),
  "moves: a count opened": onMoves(
    { suggestedUsage: usage },
    row("Count adjustment", "−2"),
  ),
};

// What it was worth when it came in.

const opening = [
  {
    id: id("6", 1),
    postedAt: "2026-11-02T16:00:00Z",
    currency: "USD",
    siteOpeningValue: "60.0000",
    averagePerStockUnit: "12.0000",
    storerooms: [
      {
        id: id("e", 1),
        name: "Main store",
        bins: [
          {
            id: id("c", 1),
            name: "A-01",
            lines: [
              {
                id: id("5", 1),
                quantity: "5",
                unitCost: "12.0000",
                value: "60.0000",
              },
            ],
          },
        ],
      },
    ],
  },
];
const activity = (api: Props, over: Props = {}, ...steps: Step[]) =>
  onPart({ api: service(api), ...over }, "Activity", ...steps);

export const openingShows: Record<string, Show> = {
  "opening: loading": activity({ openingBalanceActivity: never }),
  "opening: failed": activity({ openingBalanceActivity: lost }),
  "opening: no signal": activity({}, { online: false }),
  "opening: one": activity({ openingBalanceActivity: ok(opening) }),
  "opening: one, opened": activity(
    { openingBalanceActivity: ok(opening) },
    {},
    "Opening balance, Nov 2, 2026, 10:00 AM",
  ),
  "opening: with the movements": activity({
    openingBalanceActivity: ok(opening),
    partUsage: ok(everyMove),
  }),
};

// Levels the last months suggest.

const levels = {
  from: "2026-09-11",
  through: "2026-12-09",
  start: "2026-09-11T05:00:00.000Z",
  end: "2026-12-10T06:00:00.000Z",
  placement: true,
  issueDays: 12,
  activeBlocks: 3,
  netUsed: "34",
  leadDays: 7,
  observedAt: "2026-12-10T14:00:00Z",
  targets: { minimum: 4, maximum: 12 },
};
const onLevels = (read: unknown, over: Props = {}, ...steps: Step[]) =>
  opens(
    "StockTargetSuggestion",
    "StockTargetSuggestion",
    {
      site: SITE,
      part: kept.id,
      room: id("e", 1),
      unit: "ea",
      zone: ZONE,
      online: true,
      read,
      onSignedOut: press,
      onView: press,
      onReview: press,
      ...over,
    },
    ...steps,
  );
const LEVELS = "Suggested levels";

export const levelShows: Record<string, Show> = {
  "levels: not asked for": onLevels(ok(levels)),
  "levels: loading": onLevels(never, {}, LEVELS),
  "levels: failed": onLevels(lost, {}, LEVELS),
  "levels: there are some": onLevels(ok(levels), {}, LEVELS),
  "levels: not enough to go on": onLevels(
    ok({
      ...levels,
      placement: false,
      issueDays: 1,
      activeBlocks: 1,
      netUsed: "0",
      leadDays: null,
      targets: null,
    }),
    {},
    LEVELS,
  ),
};

// Who sells it.

const offer = (n: number, name: string, over: Props = {}) => ({
  id: id("4", n),
  site_id: SITE,
  part_id: filter.id,
  vendor_id: id("3", n),
  vendor_name: name,
  vendor_scope: "local",
  vendor_site_id: SITE,
  vendor_part_number: "HF-22",
  is_preferred: false,
  pack_size: 12,
  pack_unit: "box",
  whole_pack_only: true,
  currency: "USD",
  last_price: "144.00",
  unit_price: "12.00",
  unit_price_exact: true,
  lead_time_days: 7,
  expected_arrival_date: "2026-12-17",
  ...over,
});
const harbor = offer(1, "Harbor Supply", { is_preferred: true });
const lakeside = offer(2, "Lakeside Filters", {
  vendor_scope: "shared",
  vendor_site_id: null,
  vendor_part_number: null,
  whole_pack_only: false,
  last_price: null,
  unit_price: null,
  lead_time_days: null,
  expected_arrival_date: null,
});
const vendor = (n: number, name: string, over: Props = {}) => ({
  id: id("3", n),
  scope: "local",
  site_id: SITE,
  name,
  contact_name: "Sam Ortiz",
  contact_email: "orders@example.com",
  contact_phone: "555-0100",
  website: "https://example.com",
  notes: "Rings before noon",
  ...over,
});
const good = (value: unknown) => async () => ({ ok: true, value });
const bad = (error: string) => async () => ({ ok: false, error: { error } });
export const onVendors = (
  over: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "VendorOffers",
    "VendorOffers",
    {
      siteId: SITE,
      partId: filter.id,
      unit: "ea",
      session: as("Storekeeper"),
      api: service({
        partVendors: () =>
          vendors([harbor, lakeside], {
            vendors: good({ vendors: [vendor(5, "Mill Street Tools")] }),
            vendor: good(vendor(1, "Harbor Supply")),
            link: bad("already_linked"),
            editTerms: bad("role_refused"),
            prefer: bad("bad_request"),
            addVendor: bad("duplicate_name"),
            editVendor: bad("unreachable"),
            ...over,
          }),
      }),
      online: true,
      onSignedOut: press,
      ...props,
    },
    ...steps,
  );
const HARBOR = "Harbor Supply, Local, Preferred";
const LAKESIDE = "Lakeside Filters, Shared";

export const vendorShows: Record<string, Show> = {
  "vendors: loading": onVendors({ offers: never }),
  "vendors: failed": onVendors({ offers: bad("unreachable") }),
  "vendors: no access": onVendors({ offers: bad("not_found") }),
  "vendors: none": onVendors({ offers: good({ vendors: [] }) }),
  "vendors: two": onVendors(),
  "vendors: two, by a viewer": onVendors({}, { session: as("Viewer") }),
  "vendors: no signal, never loaded": onVendors({}, { online: false }),
  "vendors: one opened": onVendors({}, {}, HARBOR),
  "vendors: a shared one opened": onVendors({}, {}, LAKESIDE),
  "vendors: a shared one opened, by a viewer": onVendors(
    {},
    { session: as("Viewer") },
    LAKESIDE,
  ),
  "vendors: preferring one fails": onVendors(
    {},
    {},
    LAKESIDE,
    "Make preferred",
  ),
  "vendors: preferring one": onVendors(
    { prefer: never },
    {},
    LAKESIDE,
    "Make preferred",
  ),
  "vendors: choosing one": onVendors({}, {}, "Choose vendor"),
  "vendors: none to choose": onVendors(
    { vendors: good({ vendors: [] }) },
    {},
    "Choose vendor",
  ),
  "vendors: the terms": onVendors({}, {}, HARBOR, "Edit offer"),
  "vendors: the terms are refused": onVendors(
    {},
    {},
    HARBOR,
    "Edit offer",
    "Save",
  ),
  "vendors: a vendor": onVendors({}, {}, HARBOR, "Edit vendor"),
  "vendors: a vendor is not saved": onVendors(
    {},
    {},
    HARBOR,
    "Edit vendor",
    "Save",
  ),
};

// What fits an asset, or every asset of its type.

const fits = (one: typeof filter, over: Props = {}) => ({
  ...one,
  asset_specific: true,
  inherited_from_type: false,
  fit_sources: ["asset"],
  asset_part_id: id("2", 1),
  asset_type_part_id: null,
  asset_notes: null,
  asset_type_notes: null,
  document_count: 0,
  documents: [],
  ...over,
});
const pump = { id: id("9", 2), code: "PMP-02", name: "Feed pump 2" };
const kind = { id: id("9", 3), name: "Centrifugal pump" };
const assetParts = (parts: unknown[], over: Props = {}) => ({
  asset: { ...pump, asset_type: kind },
  parts,
  can_edit_asset_parts: true,
  can_edit_type_parts: true,
  ...over,
});
const fitted = [
  fits(filter, {
    inherited_from_type: true,
    fit_sources: ["asset", "asset_type"],
    asset_type_part_id: id("2", 2),
    asset_notes: "Drive end",
    asset_type_notes: "Every 500 hours",
    document_count: 2,
  }),
  fits(belt),
  fits(grease, {
    asset_specific: false,
    inherited_from_type: true,
    fit_sources: ["asset_type"],
    asset_part_id: null,
  }),
];
const costs = {
  movements: { cost: ok({ currency: "USD", parts_cost: "148.5000" }) },
};
const access = (api: Props, over: Props = {}) => ({
  siteId: SITE,
  siteName: "Riverside plant",
  session: as("Storekeeper"),
  api: service(api),
  online: true,
  auditAccess: audit,
  onPrintLabel: press,
  onSignedOut: press,
  ...over,
});
export const onAsset = (
  api: Props = {},
  over: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "SparePartsSection",
    "AssetSparePartsSection",
    {
      assetId: pump.id,
      assetName: pump.name,
      retired: false,
      access: access(
        {
          listAssetParts: ok(assetParts(fitted)),
          removeAssetPart: lost,
          addAssetPart: lost,
          ...costs,
          ...api,
        },
        over,
      ),
      ...props,
    },
    ...steps,
  );
/** Another asset, so that nothing kept from the one before shows. */
const other = { assetId: id("9", 12) };
const otherType = { assetTypeId: id("9", 13) };
const typed = (one: typeof filter, over: Props = {}) => ({
  ...one,
  asset_type_part_id: id("2", 3),
  notes: null,
  document_count: 0,
  documents: [],
  ...over,
});
const onType = (
  api: Props = {},
  over: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "SparePartsSection",
    "AssetTypeSparePartsSection",
    {
      assetTypeId: kind.id,
      assetTypeName: kind.name,
      archived: false,
      mayEditType: true,
      access: access(
        {
          listAssetTypeParts: ok({
            asset_type: kind,
            parts: [
              typed(grease, { notes: "Every 500 hours", document_count: 1 }),
            ],
            can_edit_type_parts: true,
          }),
          removeAssetTypePart: lost,
          addAssetTypePart: lost,
          ...api,
        },
        over,
      ),
      ...props,
    },
    ...steps,
  );
const FIND = "Search parts by name or code";

export const fitShows: Record<string, Show> = {
  "fit: loading": onAsset({ listAssetParts: never }, {}, other),
  "fit: three parts": onAsset(),
  "fit: three parts, by someone who may not change them": onAsset({
    listAssetParts: ok(assetParts(fitted, { can_edit_asset_parts: false })),
  }),
  "fit: a retired asset": onAsset({}, {}, { retired: true }),
  "fit: none": onAsset({ listAssetParts: ok(assetParts([])) }),
  "fit: failed": onAsset({ listAssetParts: lost }, {}, other),
  "fit: failed, the last list is kept": async (at, look) => {
    const third = { assetId: id("9", 14) };
    await onAsset({}, {}, third)(at, look);
    return onAsset({ listAssetParts: lost }, {}, third)(at, look);
  },
  "fit: refused": onAsset({ listAssetParts: refused("not_found") }),
  "fit: no signal": onAsset(
    { listAssetParts: lost },
    { siteId: id("9", 9), online: false },
  ),
  "fit: removing one fails": onAsset(
    {},
    {},
    {},
    "Remove from this asset, Drive belt",
  ),
  "fit: removing one": onAsset(
    { removeAssetPart: never },
    {},
    {},
    "Remove from this asset, Drive belt",
  ),
  "fit: linking one": onAsset({}, {}, {}, "Add spare part"),
  "fit: linking one, none chosen": onAsset(
    {},
    {},
    {},
    "Add spare part",
    "Link part",
  ),
  "fit: linking one, nothing found": onAsset(
    { listParts: ok({ parts: [] }) },
    {},
    {},
    "Add spare part",
    [FIND, "gasket"],
  ),
  "fit: linking one, no parts at all": onAsset(
    { listParts: ok({ parts: [] }) },
    {},
    {},
    "Add spare part",
  ),
  "fit: linking one, the list failed": onAsset(
    { listParts: lost },
    {},
    {},
    "Add spare part",
  ),
  "fit: a type": onType(),
  "fit: a type, by someone who may not change it": onType(
    {},
    {},
    { mayEditType: false },
  ),
  "fit: an archived type": onType({}, {}, { archived: true }),
  "fit: a type, none": onType({
    listAssetTypeParts: ok({
      asset_type: kind,
      parts: [],
      can_edit_type_parts: true,
    }),
  }),
  "fit: a type, failed": onType({ listAssetTypeParts: lost }, {}, otherType),
  "fit: a type, failed, the last list is kept": async (at, look) => {
    const third = { assetTypeId: id("9", 15) };
    await onType({}, {}, third)(at, look);
    return onType({ listAssetTypeParts: lost }, {}, third)(at, look);
  },
  "fit: a type, linking one": onType({}, {}, {}, "Add spare part"),
};

// Taking a part for a job, and bringing the rest back.

const taken = (n: number, one: typeof filter, over: Props = {}) => ({
  id: id("7", n),
  site_id: SITE,
  part_id: one.id,
  part_bin_id: one.storerooms[0]?.bins[0]?.id,
  quantity: 3,
  work_order_id: id("9", 1),
  checkpoint_id: null,
  asset_id: pump.id,
  location_id: null,
  cost_centre: null,
  reason: null,
  unit_cost: "12.0000",
  amount: "36.0000",
  currency: "USD",
  no_cost: false,
  made_at: "2026-12-08T15:30:00Z",
  created_at: "2026-12-08T15:30:00Z",
  created_by: id("1", 1),
  returned_quantity: 0,
  remaining_quantity: 3,
  pending: false,
  ...over,
});
const brought = {
  id: id("7", 20),
  issue_id: id("7", 2),
  site_id: SITE,
  part_id: belt.id,
  part_bin_id: id("b", 4),
  quantity: 1,
  unit_cost: "8.0000",
  amount: "8.0000",
  currency: "USD",
  no_cost: false,
  made_at: "2026-12-09T15:30:00Z",
  created_at: "2026-12-09T15:30:00Z",
  pending: false,
};
const four = [
  taken(1, filter),
  taken(2, belt, { returned_quantity: 1, remaining_quantity: 2 }),
  taken(3, filter, { no_cost: true, unit_cost: null, amount: null }),
  taken(4, filter, {
    pending: true,
    counted_in_id: id("8", 1),
    variance: "-4.0000",
  }),
];
export const kit = part(
  5,
  "Mechanical seal",
  [room(1, "Main store", [bin(7, 2)])],
  {
    tracks_serial_spares: true,
  },
);
const moves = (over: Props = {}) => ({
  detail: ok({ returns: [brought] }),
  list: ok({ issues: four }),
  cost: ok({ currency: "USD", parts_cost: "148.5000" }),
  assets: ok({
    assets: [
      { id: pump.id, name: pump.name, state: "active" },
      { id: id("9", 4), name: "Old press", state: "retired" },
    ],
  }),
  cachedAssets: () => [{ id: pump.id, name: pump.name }],
  scan: async () => filter.id,
  snapshot: () => null,
  onHand: () => null,
  queue: () => false,
  ...over,
});
export const job = {
  id: id("9", 1),
  code: "WO-2041",
  assetName: pump.name,
  route: false,
  checkpoints: [],
};
export const onIssues = (
  movements: Props = {},
  props: Props = {},
  api: Props = {},
  ...steps: Step[]
) =>
  opens(
    "PartIssues",
    "PhonePartIssues",
    {
      access: {
        siteId: SITE,
        api: service({ movements: moves(movements), ...api }),
        revision: 0,
      },
      online: true,
      mayIssue: true,
      mayReturn: true,
      job,
      timeZone: ZONE,
      ...props,
    },
    ...steps,
  );
export const alone = { job: undefined, part: filter };
export const none = { list: ok({ issues: [] }) };
const FILTER = "Oil filter, P-1041";
const queued = {
  issues: [],
  returns: [],
  pending: [
    {
      id: id("7", 30),
      issueId: null,
      quantity: 2,
      binId: id("b", 1),
      serial: null,
    },
  ],
  queuedIssues: [
    {
      id: id("7", 30),
      quantity: 2,
      part_bin_id: id("b", 1),
      work_order_id: job.id,
      asset_id: null,
      cost_centre: null,
      made_at: "2026-12-10T14:30:00Z",
      remaining_quantity: 2,
      returned_quantity: 0,
    },
  ],
};
const lastKnown = {
  snapshot: () => ({ ...queued, issues: [taken(1, filter)] }),
};
const away = { online: false, currentCatalogue: [filter, belt, grease] };

export const issueShows: Record<string, Show> = {
  "issues: loading": onIssues({ list: never }),
  "issues: none": onIssues(none),
  "issues: four, by a storekeeper": onIssues(),
  "issues: four, by a viewer": onIssues(
    {},
    { mayIssue: false, mayReturn: false },
  ),
  "issues: all brought back": onIssues({
    list: ok({
      issues: [
        taken(1, filter, { returned_quantity: 3, remaining_quantity: 0 }),
      ],
    }),
  }),
  "issues: what came back": onIssues({}, {}, {}, "Return history"),
  "issues: failed": onIssues({ list: lost }),
  "issues: no signal, nothing kept": onIssues({}, away),
  "issues: no signal, kept": onIssues(lastKnown, away),
  "issues: saved here and not sent": onIssues({
    ...none,
    snapshot: () => queued,
  }),
  "issues: less than nothing in a bin": onIssues(
    { ...none, onHand: () => -2 },
    alone,
  ),
  "issues: a job that was closed": onIssues({
    list: ok({
      issues: [taken(1, filter)],
      closeout: {
        catalogue: [
          {
            part_id: filter.id,
            asset_id: pump.id,
            name: "Oil filter",
            quantity: 3,
          },
        ],
        typed: [
          { name: "Gasket paper", asset_id: pump.id, quantity: "1 sheet" },
        ],
      },
    }),
  }),
  "issue: for a job": onIssues(none, {}, {}, "Issue part"),
  "issue: for a job, nothing found": onIssues(none, {}, {}, "Issue part", [
    "Search parts",
    "gasket",
  ]),
  "issue: for a job, no signal, no parts": onIssues(
    none,
    { online: false },
    {},
    "Issue part",
  ),
  "issue: for a job, a part": onIssues(none, {}, {}, "Issue part", FILTER),
  "issue: for a job, a part and its bin": onIssues(
    none,
    {},
    {
      reservations: async () => ({
        kit: {
          result: {
            kit: { picks: [{ part_bin_id: id("b", 1), quantity: 2 }] },
          },
        },
      }),
    },
    "Issue part",
    FILTER,
    "Main store / A-01",
  ),
  "issue: for a route": onIssues(
    none,
    {
      job: {
        ...job,
        route: true,
        checkpoints: [
          { id: id("1", 5), name: "Feed pump 2" },
          { id: id("1", 6), name: "Cooling fan" },
        ],
      },
    },
    {},
    "Issue part",
    FILTER,
  ),
  "issue: a part with no bins": onIssues(
    none,
    {},
    {},
    "Issue part",
    "Bearing grease, P-1043",
  ),
  "issue: more than there is": onIssues(
    none,
    {},
    {},
    "Issue part",
    "Drive belt, P-1042",
    ["Quantity, ea", "4"],
  ),
  "issue: with no job": onIssues(none, alone, {}, "Issue part"),
  "issue: with no job, a cost centre": onIssues(
    none,
    alone,
    {},
    "Issue part",
    "Cost centre",
  ),
  "issue: with no job, not filled in": onIssues(
    none,
    alone,
    {},
    "Issue part",
    "Main store / A-01",
    "Issue 1 ea",
  ),
  "issue: not saved": onIssues(
    none,
    {},
    {},
    "Issue part",
    "Drive belt, P-1042",
    "Issue 1 ea",
  ),
  "issue: one with a number": onIssues(
    none,
    { job, currentCatalogue: [] },
    {
      listParts: ok({ parts: [kit] }),
      availableSerials: ok(["MS-0007", "MS-0011"]),
    },
    "Issue part",
    "Mechanical seal, P-1045",
  ),
  "issue: one with a number, chosen": onIssues(
    none,
    {},
    {
      listParts: ok({ parts: [kit] }),
      availableSerials: ok(["MS-0007", "MS-0011"]),
    },
    "Issue part",
    "Mechanical seal, P-1045",
    "MS-0011",
  ),
  "issue: one with a number, none left": onIssues(
    none,
    {},
    { listParts: ok({ parts: [kit] }), availableSerials: ok([]) },
    "Issue part",
    "Mechanical seal, P-1045",
  ),
  "issue: one with a number, reading them": onIssues(
    none,
    {},
    { listParts: ok({ parts: [kit] }), availableSerials: never },
    "Issue part",
    "Mechanical seal, P-1045",
  ),
  "issue: one with a number, they failed": onIssues(
    none,
    {},
    { listParts: ok({ parts: [kit] }), availableSerials: lost },
    "Issue part",
    "Mechanical seal, P-1045",
  ),
  "return: some": onIssues({}, {}, {}, "Return unused"),
  "return: too many": onIssues(
    {},
    {},
    {},
    "Return unused",
    ["Quantity, ea", "9"],
    "Return 9 ea",
  ),
  "return: not saved": onIssues({}, {}, {}, "Return unused", "Return 1 ea"),
};

// Spares with a number of their own.

const spare = (n: number, serial: string, over: Props = {}) => ({
  cycle: { id: id("1", n), serial_number: serial },
  state: { kind: "awaiting_inspection" },
  eligibility: { inspect: true, release: false },
  inspection_pending: false,
  inspector: null,
  repair_order: { id: id("9", 7), code: "WO-2050" },
  return_bin: "Main store / A-07",
  projected_available: 3,
  ...over,
});
const inspected = {
  inspector: { name: "Dana Reyes", at: "2026-12-09T15:30:00Z" },
};
const spares = [
  spare(10, "MS-0007"),
  spare(11, "MS-0008", {
    ...inspected,
    state: { kind: "passed", inspection: { id: id("1", 21) } },
    eligibility: { inspect: false, release: true },
  }),
  spare(12, "MS-0009", {
    ...inspected,
    state: { kind: "failed", inspection: { id: id("1", 22) } },
    eligibility: { inspect: false, release: false },
    repair_order: null,
  }),
  spare(13, "MS-0010", {
    ...inspected,
    state: { kind: "released", inspection: { id: id("1", 23) } },
    eligibility: { inspect: false, release: false },
  }),
  spare(14, "MS-0011", { inspection_pending: true }),
];
export const onSpares = (
  api: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "SerialSpares",
    "PhoneSerialSpares",
    {
      api: service({
        serialSpares: ok({ tracked: true, spares }),
        serialSpareAction: lost,
        ...api,
      }),
      site: SITE,
      part: kit,
      online: true,
      mayInspect: true,
      onOpenRepairOrder: press,
      onStockChanged: press,
      onSignedOut: press,
      ...props,
    },
    ...steps,
  );

export const spareShows: Record<string, Show> = {
  "spares: loading": onSpares({ serialSpares: never }),
  "spares: failed": onSpares({ serialSpares: lost }),
  "spares: none": onSpares({ serialSpares: ok({ tracked: true, spares: [] }) }),
  "spares: five": onSpares(),
  "spares: one to inspect": onSpares(
    {},
    {},
    "MS-0007, WO-2050, Awaiting inspection",
  ),
  "spares: one to inspect, by someone who may not": onSpares(
    {},
    { mayInspect: false },
    "MS-0007, WO-2050, Awaiting inspection",
  ),
  "spares: one that failed the inspection": onSpares(
    {},
    {},
    "MS-0007, WO-2050, Awaiting inspection",
    "Fail",
  ),
  "spares: an inspection not sent": onSpares(
    {},
    {},
    "MS-0007, WO-2050, Awaiting inspection",
    "Pass",
    "Record inspection",
  ),
  "spares: one to release": onSpares(
    {},
    {},
    "MS-0008, WO-2050, Passed, awaiting release",
  ),
  "spares: one that failed": onSpares({}, {}, "MS-0009, Failed, unavailable"),
  "spares: one released": onSpares(
    {},
    {},
    "MS-0010, WO-2050, Released to stock",
  ),
};

// A repair job's numbered spares: what is installed, and what was taken off.

const numbered = (
  n: number,
  part: string,
  serial: string,
  over: Props = {},
) => ({
  id: id("6", n),
  part,
  serial,
  ...over,
});
export const repair = {
  asset: pump.name,
  installed: [
    numbered(1, kit.name, "MS-0007"),
    numbered(2, kit.name, "MS-0011"),
    numbered(3, belt.name, "DB-0102"),
  ],
  removed: [
    numbered(4, kit.name, "MS-0008", { expense: null, can_link: true }),
    numbered(5, kit.name, "MS-0009", {
      expense: "Seal shop",
      can_link: false,
    }),
  ],
  expenses: [
    { id: id("6", 11), description: "Seal shop" },
    { id: id("6", 12), description: "Courier" },
  ],
};
/** What the phone keeps about them; `sync` is how far each removal got. */
export const repairDevice = (over: Props = {}, sync: Props = {}) => ({
  removalRevision: () => "",
  repair: () => repair,
  saveRepair: press,
  removalStatus: (_site: string, _order: string, issue: string) => sync[issue],
  canQueue: () => true,
  queueRemoval: () => true,
  ...over,
});
export const onRepair = (
  api: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "SerialRepair",
    "PhoneSerialRepair",
    {
      api: service({
        serialRepairOrder: ok(repair),
        serialSparesDevice: repairDevice(),
        ...api,
      }),
      site: SITE,
      order: job.id,
      code: job.code,
      online: true,
      revision: 0,
      ...props,
    },
    ...steps,
  );
const REMOVE = "Record removal";
const LINK = "Link repair cost";
const offline = { online: false };

export const repairShows: Record<string, Show> = {
  "repair: five": onRepair(),
  "repair: a removal not sent yet, and one refused": onRepair({
    serialSparesDevice: repairDevice(
      {},
      { [id("6", 1)]: "queued", [id("6", 2)]: "needs_review" },
    ),
  }),
  "repair: no access any more": onRepair({
    serialRepairOrder: refused("not_found"),
  }),
  "repair: no signal, may be kept": onRepair({}, offline),
  "repair: no signal, may not be kept": onRepair(
    { serialSparesDevice: repairDevice({ canQueue: () => false }) },
    offline,
  ),
  "repair: a removal": onRepair({}, {}, REMOVE),
  "repair: a removal, saving": onRepair(
    { serialRepair: never },
    {},
    REMOVE,
    REMOVE,
  ),
  "repair: a removal, not saved": onRepair(
    { serialRepair: lost },
    {},
    REMOVE,
    REMOVE,
  ),
  "repair: a removal, no signal": onRepair({}, offline, REMOVE),
  "repair: a removal, no signal, not kept": onRepair(
    { serialSparesDevice: repairDevice({ queueRemoval: () => false }) },
    offline,
    REMOVE,
    REMOVE,
  ),
  "repair: a cost": onRepair({}, {}, LINK),
  "repair: a cost, chosen": onRepair({}, {}, LINK, "Courier"),
  "repair: a cost, saving": onRepair(
    { serialRepair: never },
    {},
    LINK,
    "Courier",
    LINK,
  ),
  "repair: a cost, none to link": onRepair(
    { serialRepairOrder: ok({ ...repair, expenses: [] }) },
    {},
    LINK,
  ),
};

// Moving stock to another bin.

const place = (over: Props = {}) => ({
  site_id: SITE,
  site_name: "Riverside plant",
  bin_id: id("c", 1),
  storeroom_name: "Main store",
  bin_name: "A-01",
  ...over,
});
export const shipment = (over: Props = {}) => ({
  id: id("5", 40),
  sync_id: id("5", 41),
  part_id: filter.id,
  part_name: filter.name,
  part_code: filter.code,
  quantity: 2,
  status: "in_transit",
  shipment_date: "2026-12-09",
  received_at: null,
  needs_rate: false,
  source: place({
    site_id: id("0", 2),
    site_name: "Hillside depot",
    storeroom_name: "Stores",
    bin_name: "D-02",
  }),
  destination: place(),
  cost: null,
  ...over,
});
const fails = async () => {
  throw new Error("unreachable");
};
export const transferClient =
  (over: Props = {}) =>
  () => ({
    retry: () => null,
    list: async () => [
      shipment(),
      shipment({
        id: id("5", 42),
        status: "received",
        received_at: "2026-12-09",
      }),
    ],
    availableSerials: async () => ["MS-0007", "MS-0011"],
    detail: async () => filter,
    bins: async () => [
      { id: id("c", 1), label: "Main store / A-01", onHand: 6 },
      { id: id("c", 2), label: "Main store / A-02", onHand: 3 },
    ],
    dispatch: () => ({ id: id("5", 43) }),
    send: fails,
    ...over,
  });
export const onTransfers = (
  over: Props = {},
  props: Props = {},
  ...steps: Step[]
) =>
  opens(
    "Transfers",
    "Transfers",
    {
      api: transferClient({
        detail: async () => props.part ?? filter,
        ...over,
      }),
      site: SITE,
      session: as("Storekeeper"),
      part: filter,
      online: true,
      signedOut: press,
      updated: press,
      history: false,
      ...props,
    },
    ...steps,
  );
const past = { history: true };
const TRANSFER = "Transfer stock";
const A02 = "Main store / A-02";

export const transferShows: Record<string, Show> = {
  "transfers: loading": onTransfers({ list: never }),
  "transfers: the start of one": onTransfers(),
  "transfers: failed": onTransfers({ list: fails }),
  "transfers: before now": onTransfers({}, past),
  "transfers: before now, none": onTransfers({ list: async () => [] }, past),
  "transfers: before now, no signal": onTransfers(
    {},
    { ...past, online: false },
  ),
  "transfers: a new one": onTransfers({}, {}, TRANSFER),
  "transfers: a new one, choosing its bin": onTransfers(
    {},
    {},
    TRANSFER,
    "Destination bin, Choose…",
  ),
  "transfers: a new one, filled in": onTransfers(
    {},
    {},
    TRANSFER,
    "Destination bin, Choose…",
    A02,
    ["Quantity", "2"],
  ),
  "transfers: a new one, too many": onTransfers(
    {},
    {},
    TRANSFER,
    "Destination bin, Choose…",
    A02,
    ["Quantity", "9"],
  ),
  "transfers: a new one, not sent": onTransfers(
    {},
    {},
    TRANSFER,
    "Destination bin, Choose…",
    A02,
    ["Quantity", "2"],
    "Dispatch 2 ea",
  ),
  "transfers: no other bin": onTransfers(
    { bins: async () => [] },
    {},
    TRANSFER,
  ),
  "transfers: parts with a number": onTransfers({}, { part: kit }, TRANSFER),
  "transfers: parts with a number, one chosen": onTransfers(
    {},
    { part: kit },
    TRANSFER,
    "MS-0011",
  ),
  "transfers: parts with a number, not here": onTransfers(
    {},
    { part: kit },
    TRANSFER,
    ["Scan or enter the serial number", "MS-9"],
    "Select serial",
  ),
  "transfers: parts with a number, none": onTransfers(
    { availableSerials: async () => [] },
    { part: kit },
    TRANSFER,
  ),
  "transfers: parts with a number, not read": onTransfers(
    { availableSerials: fails },
    { part: kit },
    TRANSFER,
  ),
  "transfers: one on its way": onTransfers(
    {},
    past,
    "In transit, 2 ea, Hillside depot / Stores / D-02 to Riverside plant / Main store / A-01, 9 Dec 2026",
  ),
  "notice: loading": onNotice({ lookup: never }),
  "notice: a transfer": onNotice(),
  "notice: not found": onNotice({
    lookup: async () => {
      throw new Error("not_found");
    },
  }),
  "notice: failed": onNotice({ lookup: fails }),
  "notice: no signal": onNotice({}, { online: false }),
};
export function onNotice(
  over: Props = {},
  props: Props = {},
  ...steps: Step[]
) {
  return opens(
    "TransferNotice",
    "TransferNotice",
    {
      api: {
        lookup: async () => shipment(),
        transfers: transferClient(),
        ...over,
      },
      projectionId: id("5", 41),
      site: SITE,
      session: as("Storekeeper"),
      online: true,
      onSignedOut: press,
      onClose: press,
      ...props,
    },
    ...steps,
  );
}

// Counting a bin.

export const onCount = (send: unknown, props: Props = {}, ...steps: Step[]) =>
  opens(
    "BinCountSheet",
    "BinCountSheet",
    {
      siteId: SITE,
      siteName: "Riverside plant",
      part: filter.name,
      unit: "ea",
      bin: { id: id("b", 1), storeroom_name: "Main store", bin_name: "A-01" },
      version: 1,
      send,
      online: true,
      onClose: press,
      onSaved: press,
      onSignedOut: press,
      ...props,
    },
    ...steps,
  );
const HOW_MANY = "Counted quantity";
export const counted: Step[] = [
  [HOW_MANY, "5"],
  ["Reason", "Monthly count"],
  "Record count",
];

export const countShows: Record<string, Show> = {
  "count: open": onCount(ok("posted")),
  "count: for an order": onCount(ok("posted"), { assignmentId: id("8", 3) }),
  "count: refused": onCount(refused("stale"), {}, ...counted),
  "count: not saved": onCount(lost, {}, ...counted),
  "count: saving": onCount(never, {}, ...counted),
  "count: no signal, may be kept": onCount(ok("posted"), {
    online: false,
    queue: () => true,
  }),
  "count: no signal, may not be kept": onCount(ok("posted"), { online: false }),
};

export const shows: Record<string, Show> = {
  ...stockShows,
  ...partShows,
  ...moveShows,
  ...openingShows,
  ...levelShows,
  ...vendorShows,
  ...fitShows,
  ...issueShows,
  ...spareShows,
  ...repairShows,
  ...transferShows,
  ...countShows,
};
