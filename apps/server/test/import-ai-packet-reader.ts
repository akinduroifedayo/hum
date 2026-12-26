import assert from "node:assert/strict";
import { HEADINGS, SAMPLES, VALUES } from "./import-ai-closed-set.ts";

/**
 * Every answer and type word an import question may send, listed again by
 * hand. Never import these from `src`: a word added there must fail here until
 * someone reviews it too.
 */
const ANSWERS: Readonly<Record<string, readonly string[]>> = {
  "asset.state": ["in_service", "out_of_service", "in_storage", "retired"],
  "work_order.status": [
    "requested",
    "approved",
    "planned",
    "scheduled",
    "in_progress",
    "on_hold",
    "complete",
    "closed",
    "cancelled",
  ],
  "work_order.work_type": [
    "breakdown",
    "corrective",
    "preventive",
    "inspection",
    "improvement",
  ],
  "work_order.urgency": ["emergency", "high", "normal", "low"],
  "asset.type": [
    "Motor",
    "Pump",
    "Gearbox",
    "Conveyor",
    "Compressor",
    "Fan or blower",
    "Valve",
    "Actuator",
    "Heat exchanger",
    "Boiler",
    "Chiller",
    "Cooling tower",
    "Air handling unit",
    "Tank or vessel",
    "Piping section",
    "Filter",
    "Mixer or agitator",
    "Electrical panel",
    "Transformer",
    "Variable speed drive",
    "Generator",
    "UPS or battery system",
    "Sensor or instrument",
    "Control system (PLC)",
    "Robot",
    "Machine tool",
    "Press",
    "Packaging machine",
    "Crane or hoist",
    "Forklift",
    "Vehicle",
    "Dock door or leveller",
    "Fire protection system",
    "Building or roof",
  ],
  "pm.interval": ["1 day", "7 days"],
  "pm.mode": ["fixed", "floating"],
  dates: ["day", "month"],
  list: [";", ",", "/", "\n", "none"],
  parent: ["name", "number"],
};
const TYPE_WORDS: readonly string[] = [
  "motor",
  "pump",
  "gearbox",
  "conveyor",
  "compressor",
  "fan",
  "blower",
  "valve",
  "actuator",
  "heat exchanger",
  "boiler",
  "chiller",
  "cooling tower",
  "air handling unit",
  "tank",
  "vessel",
  "piping section",
  "filter",
  "mixer",
  "agitator",
  "electrical panel",
  "transformer",
  "variable speed drive",
  "generator",
  "ups",
  "battery system",
  "sensor",
  "instrument",
  "control system",
  "plc",
  "robot",
  "machine tool",
  "press",
  "packaging machine",
  "crane",
  "hoist",
  "forklift",
  "vehicle",
  "dock door",
  "leveller",
  "fire protection system",
  "building",
  "roof",
];

function record(value: unknown): Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null);
  assert.ok(!Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}

function text(value: unknown): string {
  assert.ok(typeof value === "string");
  return value;
}

function texts(value: unknown): string[] {
  assert.ok(Array.isArray(value));
  return value.map(text);
}

const PLACE = "f[1-9]\\d{0,2}s[1-9]\\d{0,2}";

export interface SentQuestion {
  id: string;
  ask: string;
  /** Its keys in the order they came, with each value checked. */
  packet: Record<string, unknown>;
}

/**
 * Reads the exact bytes a provider got for import questions, and fails on any
 * text in them that isn't a position, a listed word or a listed shape.
 */
export function readQuestionBody(body: string): {
  questions: SentQuestion[];
  kinds: string[];
} {
  const { data: sent } = record(JSON.parse(body));
  const data = record(sent);
  const columns = texts(data.columns);
  const kinds = texts(data.kinds);
  assert.equal(
    body,
    JSON.stringify({
      feature: "import_matching",
      data: { columns, kinds, fields: [], systems: [] },
    }),
    "a key or a byte beside the known ones",
  );
  const questions = columns.map((column): SentQuestion => {
    const packet = record(JSON.parse(column));
    const id = text(packet.id);
    const ask = text(packet.ask);
    const sheet = text(packet.sheet);
    const at = (rest: string) =>
      assert.match(id, new RegExp(`^${sheet}${rest}$`), ask);
    assert.match(sheet, new RegExp(`^${PLACE}$`));
    assert.ok(Object.hasOwn(ANSWERS, ask), `ask ${JSON.stringify(ask)}`);
    const header = text(ask === "parent" ? packet.name : packet.header);
    assert.ok(HEADINGS.has(header), `heading ${JSON.stringify(header)}`);
    const values =
      packet.values === undefined ? undefined : texts(packet.values);
    const samples =
      packet.samples === undefined ? undefined : texts(packet.samples);
    for (const value of values ?? [])
      assert.ok(value === "[masked]" || VALUES.has(value), value);
    for (const sample of samples ?? [])
      assert.ok(
        SAMPLES.some((shape) => shape.test(sample)),
        sample,
      );
    assert.ok((values?.length ?? 0) <= 50 && (samples?.length ?? 0) <= 20);

    let known: Record<string, unknown>;
    if (ask === "parent") {
      at(":parent");
      const number =
        packet.number === undefined ? undefined : text(packet.number);
      assert.ok(number === undefined || HEADINGS.has(number));
      assert.equal(samples === undefined, number === undefined);
      known = { sheet, ask, name: header, number, samples, id };
    } else if (ask === "dates" || ask === "list") {
      at(`c[1-9]\\d{0,2}:${ask}`);
      known = { sheet, id, header, values, samples, ask };
    } else {
      at(`c[1-9]\\d{0,2}:${ask.replace(".", "\\.")}:[1-9]\\d*`);
      if (ask === "asset.type") {
        const contains = text(packet.contains);
        assert.ok(TYPE_WORDS.includes(contains), contains);
        known = { sheet, ask, header, contains, id };
      } else {
        const value = text(packet.value);
        assert.ok(VALUES.has(value), `value ${JSON.stringify(value)}`);
        known = { sheet, ask, header, value, id };
      }
    }
    assert.equal(column, JSON.stringify(known), "a key beside the known ones");
    return { id, ask, packet };
  });
  assert.equal(new Set(questions.map(({ id }) => id)).size, questions.length);
  assert.equal(new Set(kinds).size, kinds.length);
  const asked = new Set(questions.map(({ ask }) => ask));
  for (const kind of kinds) {
    const [, field = "", answer = ""] = /^([^:]+):(.*)$/s.exec(kind) ?? [];
    assert.ok(asked.has(field), `answers ${field}, which isn't asked`);
    assert.ok(ANSWERS[field]?.includes(answer), `answer ${kind}`);
    if (kind === "parent:number")
      assert.ok(
        questions.some(({ packet }) => packet.number !== undefined),
        "an answer about a number column that isn't sent",
      );
  }
  return { questions, kinds };
}
