import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Kind =
  | "asset"
  | "location"
  | "part"
  | "person"
  | "pm"
  | "meter"
  | "work order";
type Fields = Readonly<
  Record<string, string | number | boolean | readonly string[]>
>;
type Outcome =
  | {
      kind: Kind;
      id: string;
      result: "new" | "refreshed" | "skipped" | "matched";
      fields: Fields;
    }
  | {
      kind: Kind;
      id: string;
      result: "error" | "duplicate" | "left out" | "not in this file";
      reason: string;
    };

interface Fixture {
  sha256: string;
  // Sheet names for Excel, "" for CSV. Each key is in data-row order, after the header.
  sheets: Readonly<Record<string, readonly Outcome[]>>;
}

export const fixtures = {
  "atlas-location.csv": {
    sha256: "0b8a043be385b67c6a01082807907aeaff9603a48fa72d50b896742ba9af9254",
    sheets: {
      "": [
        {
          kind: "location",
          id: "L1",
          result: "new",
          fields: { name: "Glintkiln Hall" },
        },
        {
          kind: "location",
          id: "L2",
          result: "new",
          fields: { name: "Coil Bay", parent: "L1" },
        },
      ],
    },
  },
  "atlas-asset.csv": {
    sha256: "d5f9392ca553b55d3da078ca029bc59f031cc5e298e7b73b03c7fa65495195f7",
    sheets: {
      "": [
        {
          kind: "asset",
          id: "A1",
          result: "new",
          fields: { name: "Coil pump", location: "L2", serial: "GL-001" },
        },
        {
          kind: "asset",
          id: "A2",
          result: "new",
          fields: { name: "Coil pump", location: "L2", serial: "GL-002" },
        },
        {
          kind: "asset",
          id: "A3",
          result: "error",
          reason: "Parent name Coil pump resolves to A1 and A2",
        },
        {
          kind: "asset",
          id: "A4",
          result: "error",
          reason: "Parent A3 is errored",
        },
        {
          kind: "asset",
          id: "A5",
          result: "new",
          fields: { name: "Quench fan", location: "L2" },
        },
      ],
    },
  },
  "atlas-part.csv": {
    sha256: "1beb128b23ffb44586e02a563639814e223c7aea583c59e86e67c4fb3462754c",
    sheets: {
      "": [
        {
          kind: "part",
          id: "P1",
          result: "new",
          fields: {
            name: "Coil seal",
            quantity: 8,
            unitCost: 2.5,
            openingValue: 20,
          },
        },
        {
          kind: "part",
          id: "P2",
          result: "new",
          fields: {
            name: "Shim ring",
            quantity: 4,
            unitCost: 0,
            openingValue: 0,
          },
        },
        {
          kind: "part",
          id: "P3",
          result: "error",
          reason: "Opening stock cost is blank",
        },
      ],
    },
  },
  "atlas-meter.csv": {
    sha256: "dce65ab21ef32aeaf48a327330d815f2f1d52fc37ae9cdde36035d6b138026a9",
    sheets: {
      "": [
        {
          kind: "meter",
          id: "M1",
          result: "new",
          fields: { name: "Fan run time", unit: "h", asset: "A5" },
        },
      ],
    },
  },
  "atlas-preventive-maintenance.csv": {
    sha256: "e695204c309d6425ea7f1b52378e198ab5e200904360f668eb48002e5c9cf704",
    sheets: {
      "": [
        {
          kind: "pm",
          id: "PM1",
          result: "new",
          fields: {
            name: "Fan review",
            title: "Inspect fan",
            asset: "A5",
            firstDue: "2026-10-01",
            cadenceDays: 7,
            status: "Switched off",
          },
        },
      ],
    },
  },
  "atlas-work-order.csv": {
    sha256: "564778b8c136dafa3dcabf426106b22e0bbf0312a589fb256142db660d771c61",
    sheets: {
      "": [
        {
          kind: "work order",
          id: "W1",
          result: "new",
          fields: {
            title: "Fit seal",
            status: "Closed",
            priority: "High",
            workType: "Corrective",
            due: "2026-09-29",
            completedOn: "2026-09-30",
            asset: "A5",
            completedBy: "Vexa Quillbeam",
            imported: true,
          },
        },
        {
          kind: "work order",
          id: "W2",
          result: "new",
          fields: {
            title: "Inspect fan",
            status: "To plan",
            priority: "Normal",
            workType: "Inspection",
            due: "2026-05-04",
            asset: "A5",
            sourceAssignees: ["Vexa Quillbeam", "Vexah Quillbeam"],
          },
        },
        {
          kind: "work order",
          id: "W3",
          result: "error",
          reason: "No status mapping confirmed for Mystery",
        },
        {
          kind: "work order",
          id: "W4",
          result: "new",
          fields: {
            title: "Inspect clip",
            status: "To plan",
            priority: "Normal",
            workType: "Inspection",
            due: "2026-05-05",
            asset: "A5",
          },
        },
      ],
    },
  },
  "plant-review.xlsx": {
    sha256: "1bff6d8353d01714276dfb07634f4877c6d141e0f2e7b235d47b570ef20ae637",
    sheets: {
      People: [
        {
          kind: "person",
          id: "Vexa Quillbeam",
          result: "new",
          fields: {
            name: "Vexa Quillbeam",
            email: "vexa@example.invalid",
            phone: "+1 202-555-0104",
            labourRate: 37.25,
            status: "Not invited",
          },
        },
        {
          kind: "person",
          id: "Vexah Quillbeam",
          result: "new",
          fields: {
            name: "Vexah Quillbeam",
            labourRate: 32.5,
            status: "Not invited",
          },
        },
      ],
      Mixed: [
        {
          kind: "location",
          id: "Resin Annex",
          result: "new",
          fields: { name: "Resin Annex" },
        },
        {
          kind: "asset",
          id: "Resin tumbler",
          result: "new",
          fields: { name: "Resin tumbler" },
        },
        {
          kind: "meter",
          id: "Tumbler cycles",
          result: "new",
          fields: {
            name: "Tumbler cycles",
            unit: "cycles",
            asset: "Resin tumbler",
          },
        },
        {
          kind: "pm",
          id: "Tumbler review",
          result: "new",
          fields: {
            name: "Tumbler review",
            asset: "Resin tumbler",
            status: "Switched off",
            steps: "1. Stop tumbler.\n2. Check guard & log result.",
          },
        },
      ],
    },
  },
  "duplicate-assets.csv": {
    sha256: "8dec6b27836f1ccb57a9e2ff660617aa4791185eab5feacefa8c323c1417d5c8",
    sheets: {
      "": [
        {
          kind: "asset",
          id: "A1",
          result: "new",
          fields: { name: "Coil pump", location: "L2", serial: "GL-001" },
        },
        {
          kind: "asset",
          id: "A2",
          result: "new",
          fields: { name: "Coil pump spare", location: "L2", serial: "GL-002" },
        },
      ],
    },
  },
  "refresh-assets.csv": {
    sha256: "e54ac6e30b43725032350f959865f91e11d7b5525827b4802171ca2f48c63505",
    sheets: {
      "": [
        {
          kind: "asset",
          id: "A1",
          result: "refreshed",
          fields: {
            name: "Coil pump rebuilt",
            location: "L2",
            serial: "GL-001",
          },
        },
        {
          kind: "asset",
          id: "A2",
          result: "skipped",
          fields: {
            name: "Coil pump with spare motor",
            location: "L2",
            serial: "GL-002",
          },
        },
        {
          kind: "asset",
          id: "A6",
          result: "new",
          fields: { name: "Coil guide", location: "L2", serial: "GL-006" },
        },
      ],
    },
  },
} as const satisfies Readonly<Record<string, Fixture>>;

export const crossFileKeys = {
  duplicates: {
    "atlas-asset.csv": {
      2: {
        kind: "asset",
        id: "A1",
        result: "new",
        fields: fixtures["atlas-asset.csv"].sheets[""][0].fields,
      },
      3: {
        kind: "asset",
        id: "A2",
        result: "error",
        reason: "A2 differs from duplicate-assets.csv row 3",
      },
    },
    "duplicate-assets.csv": {
      2: {
        kind: "asset",
        id: "A1",
        result: "duplicate",
        reason: "Same record as atlas-asset.csv row 2",
      },
      3: {
        kind: "asset",
        id: "A2",
        result: "error",
        reason: "A2 differs from atlas-asset.csv row 3",
      },
    },
  },
  refreshMissing: {
    kind: "asset",
    id: "A5",
    result: "not in this file",
    reason: "Keep Quench fan and its links",
  },
} as const satisfies {
  duplicates: Record<string, Record<number, Outcome>>;
  refreshMissing: Outcome;
};

export function checkFixture(bytes: Buffer, key: Fixture) {
  const actual = createHash("sha256").update(bytes).digest("hex");
  assert.equal(
    actual,
    key.sha256,
    "Fixture bytes disagree with the answer key",
  );
}
