import {
  type PartBinView,
  type PartSummary,
  type Session,
  sampleSession,
} from "@hum/session";
import type { Look } from "./draw-part.ts";
import { type At, inFront } from "./phone-parts-1356-draw.ts";
import { tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// Every state the parts and stock screens show, with invented parts.

export const SITE = "00000000-0000-4000-8000-000000000d02";
export const id = (kind: string, n: number) =>
  `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const press = () => {};
export const ok =
  <T>(value: T) =>
  async () => ({ kind: "ok" as const, value });
export const refused = (error: string) => async () => ({
  kind: "refused" as const,
  error: { error },
});
export const lost = async () => ({ kind: "unreachable" as const });
export const never = () => new Promise(() => {});

export const as = (...roles: string[]): Session =>
  ({
    ...sampleSession,
    rolesAt: { ...sampleSession.rolesAt, D02: roles },
  }) as Session;

export const counts = (on_hand = 0, reserved = 0, on_order = 0) => ({
  on_hand,
  reserved,
  available: on_hand - reserved,
  on_order,
});

export const bin = (
  n: number,
  on_hand: number,
  over: Partial<PartBinView> = {},
): PartBinView => ({
  id: id("b", n),
  bin_id: id("c", n),
  bin_name: `A-0${n}`,
  storeroom_id: id("e", 1),
  storeroom_name: "Main store",
  balance_version: n,
  ...counts(on_hand),
  ...over,
});

export const room = (
  n: number,
  name: string,
  bins: PartBinView[],
  over = {},
) => ({
  id: id("e", n),
  name,
  totals: bins.reduce(
    (sum, one) => ({
      on_hand: sum.on_hand + one.on_hand,
      reserved: sum.reserved + one.reserved,
      available: sum.available + one.available,
      on_order: sum.on_order + one.on_order,
    }),
    counts(),
  ),
  bins: bins.map((one) => ({
    ...one,
    storeroom_id: id("e", n),
    storeroom_name: name,
  })),
  ...over,
});

export const part = (
  n: number,
  name: string,
  rooms: ReturnType<typeof room>[] = [],
  over: Partial<PartSummary> = {},
): PartSummary =>
  ({
    id: id("a", n),
    scope: "local",
    site_id: SITE,
    code: `P-104${n}`,
    qr_token: `hum-part-${n}`,
    name,
    description: null,
    manufacturer: null,
    manufacturer_part_number: null,
    stock_unit: "ea",
    totals: room(
      0,
      "",
      rooms.flatMap((one) => one.bins),
    ).totals,
    storerooms: rooms,
    ...over,
  }) as PartSummary;

export const filter = part(1, "Oil filter", [
  room(1, "Main store", [
    bin(1, 6, { ...counts(6, 2), needs_count: true }),
    bin(2, 3, {
      count_schedule: { priority: true, due_at: null, due: true },
    }),
  ]),
  room(2, "Line 2 cage", [
    bin(3, 0, { ...counts(0, 0, 4), needs_count: true }),
  ]),
]);
export const belt = part(2, "Drive belt", [
  room(1, "Main store", [bin(4, 1, counts(1, 3))]),
]);
export const grease = part(3, "Bearing grease", [], {
  scope: "shared",
  site_id: null,
  stock_unit: "kg",
});
const catalogue = [filter, belt, grease];

export const audit = {
  api: {},
  scope: "main",
  siteName: "Riverside plant",
  timeZone: "America/Chicago",
  online: true,
  maySee: true,
  writes: 0,
  onOpenTrail: press,
  localEdits: [],
  onLost: press,
};

export type Props = Record<string, unknown>;

/** A phone's parts service: every call answers, and none keeps anything. */
export const service = (over: Props = {}) => ({
  listParts: ok({ parts: catalogue }),
  detail: ok({ part: filter }),
  openingBalanceActivity: ok([]),
  createPart: ok({ part: filter }),
  listStorerooms: ok({ storerooms: [] }),
  submitBinCount: ok({}),
  partVendors: () => vendors(),
  ...over,
});

export const vendors = (offers: unknown[] = [], over: Props = {}) => ({
  offers: async () => ({ ok: true, value: { vendors: offers } }),
  vendors: async () => ({ ok: true, value: { vendors: [] } }),
  ...over,
});

const stock = (over: Props = {}): Props => ({
  siteId: SITE,
  siteName: "Riverside plant",
  session: as("Storekeeper"),
  api: service(),
  online: true,
  syncedAt: "2026-12-10T14:30:00Z",
  auditAccess: audit,
  onClearInitialPart: press,
  onPrintLabel: press,
  onOpenRepairOrder: press,
  onSignedOut: press,
  onRecordOpenChange: press,
  showAddPart: true,
  quickAdd: { label: "New", onPress: press },
  ask: { strip: null, trigger: () => null },
  ...over,
});

export type Show = (at: At, look: Look) => Promise<Drawn> | Drawn;

/** A screen, and what is tapped and typed on it, in order. */
export type Step = string | [field: string, text: string];
export const opens =
  (file: string, name: string, props: Props, ...steps: Step[]): Show =>
  async (at, look) => {
    const screen = at(file, name, props, look);
    let drawn = await screen.show();
    for (const step of steps) {
      // Android's camera is a screen beside the sheet that opened it.
      if (typeof step === "string")
        tap(step.startsWith("(") ? drawn : inFront(drawn), step);
      else fill(drawn, ...step);
      drawn = await screen.show();
    }
    return drawn;
  };
export const onStock = (over: Props = {}, ...steps: Step[]) =>
  opens("StockScreen", "StockScreen", stock(over), ...steps);

/** Types into the field with this label, alone or before its unit. */
export function fill(drawn: Drawn, label: string, text: string) {
  const found = drawn.parts.find(
    (p) =>
      typeof p.type === "function" &&
      p.type.name === "TextInput" &&
      `${p.props.accessibilityLabel ?? p.props.placeholder},`.startsWith(
        `${label},`,
      ),
  );
  if (!found) throw new Error(`no field ${label}`);
  (found.props.onChangeText as (text: string) => void)(text);
}

const search = "Search parts by name or code";
const countOffline = {
  online: false,
  api: service({ cachedStockCounts: () => catalogue }),
};
const countFilter = "Count bin, Oil filter, Main store, A-01";

export const stockShows: Record<string, Show> = {
  "stock: loading": (at, look) =>
    at(
      "StockScreen",
      "StockScreen",
      stock({ api: service({ listParts: never }) }),
      look,
    ).now(),
  "stock: the list, by a storekeeper": onStock(),
  "stock: the list, by a viewer": onStock({
    session: as("Viewer"),
    quickAdd: null,
  }),
  "stock: the list, with the other things to add": onStock({
    showAddPart: false,
  }),
  "stock: none free": onStock({}, "None free 2"),
  "stock: nothing in that view": onStock(
    { api: service({ listParts: ok({ parts: [grease] }) }) },
    "On order 0",
  ),
  "stock: a search": onStock({}, [search, "filter"]),
  "stock: nothing found": onStock(
    { api: service({ listParts: ok({ parts: [] }) }) },
    [search, "gasket"],
  ),
  "stock: no parts yet, by a storekeeper": onStock({
    api: service({ listParts: ok({ parts: [] }) }),
  }),
  "stock: no parts yet, by a viewer": onStock({
    session: as("Viewer"),
    quickAdd: null,
    api: service({ listParts: ok({ parts: [] }) }),
  }),
  "stock: failed": onStock({ api: service({ listParts: lost }) }),
  "stock: no signal, nothing kept": onStock({ online: false }),
  "stock: no signal, the last list": onStock(countOffline),
  "stock: no access": onStock({ session: as(), quickAdd: null }),
  "stock: add a part, by a storekeeper": onStock({}, "Add part"),
  "stock: add a part, by a manager of all sites": onStock(
    { session: { ...as("Manager"), companyRole: "Manager" } },
    "Add part",
  ),
  "stock: add a part, not filled in": onStock({}, "Add part", "Save"),
  "stock: add a part, no unit": onStock(
    {},
    "Add part",
    ["Part name", "Oil filter"],
    "Save",
  ),
  "stock: add a part, the name is taken": onStock(
    { api: service({ createPart: refused("duplicate_name") }) },
    "Add part",
    ["Part name", "Oil filter"],
    ["Stock unit", "ea"],
    "Save",
  ),
  "stock: add a part, not allowed": onStock(
    { api: service({ createPart: refused("role_refused") }) },
    "Add part",
    ["Part name", "Oil filter"],
    ["Stock unit", "ea"],
    "Save",
  ),
  "stock: add a part, not saved": onStock(
    { api: service({ createPart: lost }) },
    "Add part",
    ["Part name", "Oil filter"],
    ["Stock unit", "ea"],
    "Save",
  ),
  "stock: add a part, no signal": onStock(countOffline, "Add part", "Save"),
  "stock: add a part, saving": onStock(
    { api: service({ createPart: never }) },
    "Add part",
    ["Part name", "Oil filter"],
    ["Stock unit", "ea"],
    "Save",
  ),
  "counts: due, by a storekeeper": onStock({}, "Counts"),
  "counts: due, by a viewer": onStock({ session: as("Viewer") }, "Counts"),
  "counts: a room": onStock({}, "Counts", "Main store, 2"),
  "counts: none due": onStock(
    { api: service({ listParts: ok({ parts: [grease] }) }) },
    "Counts",
  ),
  "counts: nothing found": onStock({}, "Counts", [
    "Search part, code or bin",
    "gasket",
  ]),
  "counts: saved here and not sent": onStock(
    { api: service({ pendingBinCounts: () => new Set([id("b", 1)]) }) },
    "Counts",
  ),
  "counts: no signal, may not count": onStock(countOffline, "Counts"),
  "counts: no signal, may count": onStock(
    {
      online: false,
      api: service({
        cachedStockCounts: () => catalogue,
        queueBinCount: () => true,
      }),
    },
    "Counts",
  ),
  "counts: a bin is counted": onStock({}, "Counts", countFilter),
};

const suggestion = {
  from: "2026-09-11T05:00:00Z",
  through: "2026-12-10T14:00:00Z",
  start: "2026-09-11",
  end: "2026-12-10",
  placement: true,
  issueDays: 12,
  activeBlocks: 3,
  netUsed: 34,
  leadDays: 7,
  observedAt: "2026-12-10T14:00:00Z",
  targets: { minimum: 4, maximum: 12 },
};
export const kept = part(4, "Seal kit", [
  room(1, "Main store", [bin(5, 0, counts(0, 0, 2))], {
    stock_targets: { minimum: 4, maximum: 12, version: 2 },
  }),
  room(2, "Line 2 cage", [bin(6, 2)], {
    stock_targets: { minimum: null, maximum: null, version: 0 },
  }),
]);

const record = (over: Props = {}): Props => ({
  siteId: SITE,
  siteName: "Riverside plant",
  session: as("Storekeeper"),
  api: service(),
  online: true,
  part: filter,
  auditAccess: audit,
  backLabel: "Back",
  onBack: press,
  onPartUpdated: press,
  onPrintLabel: press,
  onOpenRepairOrder: press,
  onSignedOut: press,
  ...over,
});
export const onPart = (over: Props = {}, ...steps: Step[]) =>
  opens("PartRecordView", "PartRecordView", record(over), ...steps);
const targets = (
  save: unknown = ok({ minimum: 4, maximum: 12, version: 3 }),
) => ({
  part: kept,
  api: service({ updateStockTargets: save }),
});
export const rooms = {
  listStorerooms: ok({
    storerooms: [
      {
        id: id("e", 1),
        site_id: SITE,
        name: "Main store",
        description: null,
        bins: [
          {
            id: id("c", 1),
            storeroom_id: id("e", 1),
            name: "A-01",
            part_count: 1,
          },
        ],
      },
    ],
  }),
  createStoreroom: ok({ storeroom: { id: id("e", 9) } }),
  createBin: ok({ bin: { id: id("c", 9) } }),
  placePartInBin: ok({ part: filter, placement: {} }),
};

export const partShows: Record<string, Show> = {
  "part: by a storekeeper": onPart(),
  "part: by a viewer": onPart({ session: as("Viewer") }),
  "part: no signal": onPart({ online: false }),
  "part: no bins": onPart({ part: grease }),
  "part: more reserved than there is": onPart({ part: belt }),
  "part: its label could not be opened": onPart(
    {
      onPrintLabel: () => {
        throw new Error("no printer");
      },
    },
    "QR label",
  ),
  "part: what changed on it": onPart({}, "Activity"),
  "part: stock targets, by a storekeeper": onPart(targets()),
  "part: stock targets, by a manager": onPart({
    ...targets(),
    session: as("Manager"),
    api: service({
      updateStockTargets: press,
      stockTargetSuggestion: ok(suggestion),
    }),
  }),
  "part: stock targets, no signal": onPart({ ...targets(), online: false }),
  "part: changing a target": onPart(targets(), "Edit stock targets"),
  "part: a target that is wrong": onPart(
    targets(),
    "Edit stock targets",
    ["Minimum", "20"],
    "Save stock targets",
  ),
  "part: a target someone else changed": onPart(
    targets(refused("version_changed")),
    "Edit stock targets",
    "Save stock targets",
  ),
  "part: a target not saved": onPart(
    targets(lost),
    "Edit stock targets",
    "Save stock targets",
  ),
  "part: a target, saving": onPart(
    targets(never),
    "Edit stock targets",
    "Save stock targets",
  ),
  "part: a bin, no storerooms yet": onPart({}, "Add bin"),
  "part: a bin, in a storeroom": onPart({ api: service(rooms) }, "Add bin"),
  "part: a new bin in a storeroom": onPart(
    { api: service(rooms) },
    "Add bin",
    "+ Bin",
  ),
  "part: a bin, no storeroom": onPart({}, "Add bin", "Save"),
  "part: a bin, no name": onPart(
    { api: service(rooms) },
    "Add bin",
    "+ Bin",
    "Save",
  ),
  "part: a bin that holds it already": onPart(
    {
      api: service({ ...rooms, placePartInBin: refused("already_placed") }),
    },
    "Add bin",
    "Save",
  ),
  "part: a bin not saved": onPart(
    { api: service({ ...rooms, placePartInBin: lost }) },
    "Add bin",
    "Save",
  ),
  "part: a bin, saving": onPart(
    { api: service({ ...rooms, placePartInBin: never }) },
    "Add bin",
    "Save",
  ),
  "part: only its new bin": onPart({
    placementOnly: true,
    api: service(rooms),
  }),
};
