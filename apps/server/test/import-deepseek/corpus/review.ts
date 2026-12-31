import type { ImportMapping } from "@hum/session";
import type { Group } from "./registry.ts";

/**
 * What the Ask Hum jobs ask about: one invented import, its second run and the
 * questions. A request holds Hum's category names alone, the same for every
 * import, so more files would add no case. The answers are in `review-keys.ts`.
 */

export const askStates = [
  "new",
  "skipped",
  "all",
  "refreshed",
  "no_change",
  "left_out",
  "error",
  "blocked",
  "missing",
  "decisions",
] as const;
export type AskState = (typeof askStates)[number];

export interface Question {
  id: string;
  family: string;
  group: Group;
  state: AskState;
  kind: "location" | "asset" | "part" | "person" | null;
  text: string;
}

const NOUNS = {
  location: "locations",
  asset: "assets",
  part: "parts",
  person: "people",
} as const;
const SAID: Record<AskState, (noun: string) => string> = {
  new: (noun) => `Which ${noun} are new?`,
  skipped: (noun) => `Which ${noun} were skipped?`,
  all: (noun) => `What ${noun} will come in?`,
  refreshed: (noun) => `Which ${noun} are refreshed?`,
  no_change: (noun) => `Which ${noun} have no change?`,
  left_out: (noun) => `Which ${noun} are left out?`,
  error: (noun) => `Which ${noun} have errors?`,
  blocked: (noun) => `Which ${noun} are blocked?`,
  missing: (noun) => `Which ${noun} are missing something?`,
  decisions: () => "What is left for me to decide?",
};

/** One wording each: Hum sends the state it read and never the words, so another wording is a repeat. */
export const questions: readonly Question[] = askStates.flatMap((state) =>
  (state === "decisions"
    ? [null]
    : ([null, "location", "asset", "part", "person"] as const)
  ).map((kind) => ({
    id: `ask-${state}/${kind ?? "every-kind"}`,
    family: `ask-${state}`,
    group:
      state === "new" || state === "skipped"
        ? ("calibration" as const)
        : ("held-out" as const),
    state,
    kind,
    text: SAID[state](kind ? NOUNS[kind] : "records"),
  })),
);

export interface ReviewFile {
  text: string;
  mapping: ImportMapping;
  /** Rows with no place that a person leaves out of the second run. */
  left_out?: readonly number[];
}

const places: ImportMapping = {
  kind: "location",
  columns: [null, "name"],
  identify: 0,
};
const machines: ImportMapping = {
  kind: "asset",
  columns: [null, "name", "location", "parent", null],
  identify: 0,
};
const crew: ImportMapping = {
  kind: "person",
  columns: ["name", "email"],
  identify: null,
};

/** The first run. A person then renames one asset in Hum. */
export const firstRun: readonly ReviewFile[] = [
  {
    text: `Code,Place
P1,Tumbling Hall
P2,Rinse Alley
`,
    mapping: places,
  },
  {
    text: `Code,Machine,Location,Belongs to,Lockout steps
M1,Barrel tumbler,Tumbling Hall,,1. Stop tumbler. 2. Check guard.
M2,Rinse trough,Rinse Alley,,
M3,Drip tray,Rinse Alley,,
`,
    mapping: machines,
  },
];
export const renamedInHum = {
  from: "Barrel tumbler",
  to: "Barrel tumbler, east",
};

/** The run the questions and the summary are about. */
export const secondRun: readonly ReviewFile[] = [
  {
    text: `Code,Place
P1,Tumbling Hall
P2,Rinse Alley
P3,Polish Loft
P4,
`,
    mapping: places,
  },
  {
    text: `Code,Machine,Location,Belongs to,Lockout steps
M1,Barrel tumbler mark two,Tumbling Hall,,
M2,Rinse trough,Rinse Alley,,
M3,Drip tray wide,Rinse Alley,,
M4,Sorting tray,Polish Loft,,
M5,Spare crate,,,
M6,,Polish Loft,,
M7,Buffing wheel,Lost Annex,,
M8,Buffing guard,Polish Loft,Buffing wheel,
`,
    mapping: machines,
    left_out: [6],
  },
  {
    text: `Person,Email
Quillon Varnish,quillon.varnish@example.invalid
`,
    mapping: crew,
  },
];

/** What the review page still asks of the person, by its own count. */
export const openDecisions = [
  { sheet: "f1s1", what: "identify", kind: "location", column: null, count: 1 },
  { sheet: "f2s1", what: "column", kind: "asset", column: 1, count: 1 },
  { sheet: "f2s1", what: "values", kind: "asset", column: 2, count: 2 },
  { sheet: "f2s1", what: "column", kind: "asset", column: 4, count: 1 },
] as const;
