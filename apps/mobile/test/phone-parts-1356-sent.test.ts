import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { at } from "./phone-parts-1356-draw.ts";
import {
  as,
  belt,
  filter,
  id,
  kept,
  ok,
  onPart,
  onStock,
  type Props,
  rooms,
  type Show,
  SITE,
  type Step,
  service,
} from "./phone-parts-1356-samples.ts";
import {
  alone,
  counted,
  job,
  kit,
  none,
  onAsset,
  onCount,
  onIssues,
  onRepair,
  onSpares,
  onTransfers,
  onVendors,
  repairDevice,
} from "./phone-parts-1356-samples-moves.ts";

// What the parts and stock screens hand over to be sent, or kept on the phone,
// field by field (#1356): the same as before they were redrawn.

/** Writes down what a call was given; without an answer it stays under way. */
type Notes = (
  what: string,
  answer?: unknown,
) => (...given: unknown[]) => unknown;

const sent = async (
  show: (notes: Notes) => Show,
  platform: "ios" | "android",
) => {
  const calls: unknown[][] = [];
  await show((what, answer = new Promise(() => {})) => (...given) => {
    calls.push([what, ...given]);
    return answer;
  })(at, { platform });
  await new Promise(setImmediate);
  return JSON.parse(JSON.stringify(calls)) as unknown[][];
};

const A01 = "Main store / A-01";
/** The id and, in a count, the time the phone gives in these tests. */
const newId = id("d", 1);
const inA01 = { id: newId, part_bin_id: id("b", 1), seen_on_hand: 6 };
const issue = (note: Notes, props: Props, ...steps: Step[]) =>
  onIssues(
    { ...none, queue: note("kept", true) },
    props,
    {
      listParts: ok({ parts: [filter, kit] }),
      availableSerials: ok(["MS-0007", "MS-0011"]),
    },
    "Issue part",
    ...steps,
  );
const issued = (input: Props) => [
  ["kept", SITE, { kind: "issue", input: { ...inA01, ...input } }],
];
const count = {
  id: newId,
  counted_at: "2026-12-10T15:00:00.000Z",
  balance_version: 1,
  quantity: "5",
  reason: "Monthly count",
};

const cases: Record<string, [show: (note: Notes) => Show, calls: unknown[]]> = {
  "a part for a job": [
    (note) =>
      issue(
        note,
        {},
        "Oil filter, P-1041",
        A01,
        ["Quantity", "3"],
        "Issue 3 ea",
      ),
    issued({ quantity: 3, work_order_id: job.id }),
  ],
  "a part for one stop of a route": [
    (note) =>
      issue(
        note,
        {
          job: {
            ...job,
            route: true,
            checkpoints: [{ id: id("1", 5), name: "Cooling fan" }],
          },
        },
        "Oil filter, P-1041",
        A01,
        "Cooling fan",
        "Issue 1 ea",
      ),
    issued({ quantity: 1, work_order_id: job.id, checkpoint_id: id("1", 5) }),
  ],
  "a part for an asset": [
    (note) =>
      issue(
        note,
        alone,
        A01,
        "Feed pump 2",
        ["Reason", " Spare "],
        "Issue 1 ea",
      ),
    issued({ quantity: 1, asset_id: id("9", 2), reason: "Spare" }),
  ],
  "a part for a cost centre": [
    (note) =>
      issue(
        note,
        alone,
        A01,
        "Cost centre",
        ["Cost centre", " Line 2 "],
        ["Reason", "Spare"],
        "Issue 1 ea",
      ),
    issued({ quantity: 1, cost_centre: "Line 2", reason: "Spare" }),
  ],
  "a part with a number": [
    (note) =>
      issue(note, {}, "Mechanical seal, P-1045", "MS-0011", "Issue 1 unit"),
    issued({
      part_bin_id: id("b", 7),
      seen_on_hand: 2,
      quantity: 1,
      work_order_id: job.id,
      serial_number: "MS-0011",
    }),
  ],
  "what is left over": [
    (note) =>
      onIssues(
        { queue: note("kept", true) },
        {},
        {},
        "Return unused",
        ["Quantity", "2"],
        "Return 2 ea",
      ),
    [
      [
        "kept",
        SITE,
        {
          kind: "return",
          issueId: id("7", 1),
          input: { id: newId, quantity: 2, seen_returned: 0 },
        },
      ],
    ],
  ],
  "a count": [
    (note) => onCount(note("sent"), {}, ...counted),
    [["sent", SITE, id("b", 1), count]],
  ],
  "a count of an order": [
    (note) => onCount(note("sent"), { assignmentId: id("8", 3) }, ...counted),
    [["sent", SITE, id("b", 1), { ...count, id: id("8", 3) }]],
  ],
  "a count with no signal": [
    (note) =>
      onCount(
        note("sent"),
        { online: false, queue: note("kept", true) },
        ...counted.slice(0, 2),
        "Save on device",
      ),
    [["kept", SITE, id("b", 1), count]],
  ],
  "stock for another bin": [
    (note) =>
      onTransfers(
        {
          dispatch: note("made", { path: "a transfer" }),
          send: note("sent"),
        },
        {},
        "Transfer stock",
        "Destination bin, Choose…",
        "Main store / A-02",
        ["Quantity", "2"],
        "Dispatch 2 ea",
      ),
    [
      ["made", id("b", 1), SITE, id("c", 2), 2, 6, null],
      ["sent", { path: "a transfer" }],
    ],
  ],
  "stock that came in": [
    (note) =>
      onTransfers(
        { receive: note("made", { path: "came in" }), send: note("sent") },
        { history: true },
        "In transit, 2 ea, Hillside depot / Stores / D-02 to Riverside plant / Main store / A-01, 2026-12-09",
        "Receive 2 ea",
      ),
    [
      ["made", id("5", 40), 6],
      ["sent", { path: "came in" }],
    ],
  ],
  "a storeroom's targets": [
    (note) =>
      onPart(
        { part: kept, api: service({ updateStockTargets: note("sent") }) },
        "Edit stock targets",
        ["Minimum", "5"],
        ["Maximum", ""],
        "Save stock targets",
      ),
    [
      [
        "sent",
        SITE,
        kept.id,
        id("e", 1),
        { minimum: 5, maximum: null, version: 2 },
      ],
    ],
  ],
  "a bin for a part": [
    (note) =>
      onPart(
        { api: service({ ...rooms, placePartInBin: note("sent") }) },
        "Add bin",
        "Save",
      ),
    [["sent", SITE, filter.id, id("c", 1)]],
  ],
  "a new bin for a part": [
    (note) =>
      onPart(
        { api: service({ ...rooms, createBin: note("sent") }) },
        "Add bin",
        "+ Bin",
        ["New bin name", " B-02 "],
        "Save",
      ),
    [["sent", SITE, id("e", 1), { name: "B-02" }]],
  ],
  "a new part": [
    (note) =>
      onStock(
        {
          session: { ...as("Manager"), companyRole: "Manager" },
          api: service({ createPart: note("sent") }),
        },
        "Add part",
        ["Part name", " Oil filter "],
        ["Stock unit", "ea"],
        "Shared",
        "Save",
      ),
    [["sent", SITE, { name: "Oil filter", stock_unit: "ea", scope: "shared" }]],
  ],
  "a spare part of an asset": [
    (note) =>
      onAsset(
        { addAssetPart: note("sent") },
        {},
        {},
        "Add spare part",
        "Drive belt, P-1042, Local, -2 available, ea",
        ["Note (optional)", " Drive end "],
        "Link part",
      ),
    [["sent", SITE, id("9", 2), { part_id: belt.id, notes: "Drive end" }]],
  ],
  "a spare that passed": [
    (note) =>
      onSpares(
        { serialSpareAction: note("sent") },
        {},
        "MS-0007, WO-2050, Awaiting inspection",
        "Pass",
        "Record inspection",
      ),
    [
      [
        "sent",
        SITE,
        id("1", 10),
        { id: newId, kind: "inspect", outcome: "pass" },
      ],
    ],
  ],
  "a spare taken off for a repair": [
    (note) =>
      onRepair(
        { serialRepair: note("sent") },
        {},
        "Record removal",
        "Record removal",
      ),
    [
      [
        "sent",
        SITE,
        newId,
        { original_issue_id: id("6", 1), repair_work_order_id: job.id },
      ],
    ],
  ],
  "a spare taken off, no signal": [
    (note) =>
      onRepair(
        {
          serialRepair: note("sent"),
          serialSparesDevice: repairDevice({
            queueRemoval: note("kept", true),
          }),
        },
        { online: false },
        "Record removal",
        "Record removal",
      ),
    [["kept", SITE, job.id, id("6", 1), newId]],
  ],
  "a repair's cost for a spare": [
    (note) =>
      onRepair(
        { serialRepair: note("sent") },
        {},
        "Link repair cost",
        "Courier",
        "Link repair cost",
      ),
    [["sent", SITE, id("6", 4), { repair_cost_id: id("6", 12) }]],
  ],
  "a vendor's terms": [
    (note) =>
      onVendors(
        { editTerms: note("sent") },
        {},
        "Harbor Supply, Local, Preferred",
        "Edit offer",
        ["Last pack price (USD)", "150"],
        "Save",
      ),
    [
      [
        "sent",
        id("4", 1),
        {
          last_price: "150.00",
          lead_time_days: 7,
          pack_size: 12,
          pack_unit: "box",
          vendor_part_number: "HF-22",
          whole_pack_only: true,
        },
      ],
    ],
  ],
};

describe("parts and stock send what they sent before", () => {
  for (const [name, [show, calls]] of Object.entries(cases))
    it(name, async () => {
      for (const platform of ["ios", "android"] as const)
        assert.deepEqual(await sent(show, platform), calls, platform);
    });
});
