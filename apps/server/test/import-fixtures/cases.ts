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

type Fixture = { sha256: string } & (
  | { rows: readonly Outcome[] }
  | { sheets: Readonly<Record<string, readonly Outcome[]>> }
);

export const fixtures = {
  "atlas-location.csv": {
    sha256: "46750efab9febb3718757f75a535e2a8ffadfddfdd0c629d2220a6327631fcae",
    rows: [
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
  "atlas-asset.csv": {
    sha256: "b155c76a12ab759e98ce4e1a0cabdd3dd7b013e17097cb8cbd2b1d58fb799be3",
    rows: [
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
  "atlas-part.csv": {
    sha256: "29fdead4867fd4674d08c8bd3cfc0242bba3fdcd6b9c83fd021a46637f0facba",
    rows: [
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
  "atlas-meter.csv": {
    sha256: "2da5d390a70bed8dc43e0c0bff653d4771d78452f497505928eb75cedf923f4b",
    rows: [
      {
        kind: "meter",
        id: "M1",
        result: "new",
        fields: { name: "Fan run time", unit: "h", asset: "A5" },
      },
    ],
  },
  "atlas-preventive-maintenance.csv": {
    sha256: "b071c75be392db4db5caeeb1a70f9ecfa4cb777dcdcef18f066bc439207c19d5",
    rows: [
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
  "atlas-work-order.csv": {
    sha256: "0c2100b21d33ac949b81525d203650ffda586adb1457e442510c5441ef096936",
    rows: [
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
  "plant-review.xlsx": {
    sha256: "2372f23a60d75b046991e3c550f329dded90e8c1e0411dca30e3193dd12651fd",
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
    sha256: "940f6a02e6625c33bb7c096bab9f71f878a1ddfb425037aea60763b24e1fbc89",
    rows: [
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
  "refresh-assets.csv": {
    sha256: "fc3c9149967d69a704413517b252bfb91d67cc9b69fa662b5f584c75f8d667c5",
    rows: [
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
} as const satisfies Readonly<Record<string, Fixture>>;

export const crossFileKeys = {
  duplicates: {
    "atlas-asset.csv": {
      2: {
        kind: "asset",
        id: "A1",
        result: "new",
        fields: fixtures["atlas-asset.csv"].rows[0].fields,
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

type GeneratedOutcome =
  | { status: "To plan" }
  | { status: "Closed"; imported: true };

export const generatedWorkOrderKey = {
  exports: {
    split: { pages: 2, rowsPerPage: 200, headings: "ID,Title,Status" },
    volume: {
      pages: 100,
      rowsPerPage: 500,
      headings: "Work Order ID,Work Order Title,Work Order Status",
    },
  },
  outcomes: {
    Queued: { status: "To plan" },
    "Signed off": { status: "Closed", imported: true },
  },
} as const satisfies {
  exports: Record<
    string,
    { pages: number; rowsPerPage: number; headings: string }
  >;
  outcomes: Record<string, GeneratedOutcome>;
};

export function expectedGeneratedWorkOrder(
  ordinal: number,
  outcomes: Readonly<
    Record<keyof typeof generatedWorkOrderKey.outcomes, GeneratedOutcome>
  > = generatedWorkOrderKey.outcomes,
) {
  return {
    id: `W-${ordinal}`,
    title: `Inspect fixture ${ordinal}`,
    ...outcomes[ordinal % 2 === 0 ? "Signed off" : "Queued"],
  };
}

const crossFileInputs = [
  "atlas-asset.csv",
  "duplicate-assets.csv",
  "refresh-assets.csv",
] as const;

const crossFileSha256 =
  "b7b26ffb0896f0ba4ffe1cfaee35513964396fe137413e8cb6a932b6ee8acc5e";

function sha256(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function checkFixture(bytes: Buffer, key: Fixture) {
  const { sha256: reviewed, ...outcomes } = key;
  assert.equal(
    sha256(JSON.stringify([sha256(bytes), outcomes])),
    reviewed,
    "Fixture input or answer key differs from the reviewed case",
  );
}

export function checkCrossFileKeys(
  read: (file: string) => Buffer,
  keys: {
    duplicates: Record<string, Record<number, Outcome>>;
    refreshMissing: Outcome;
  },
) {
  const inputs = crossFileInputs.map((file) => [file, sha256(read(file))]);
  assert.equal(
    sha256(JSON.stringify([inputs, keys])),
    crossFileSha256,
    "Fixture inputs or cross-file answer key differ from the reviewed case",
  );
}
