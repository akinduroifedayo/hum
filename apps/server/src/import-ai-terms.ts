import {
  assetTypeDrawings,
  type ImportValueField,
  importValueFields,
  wordsOf,
} from "@hum/session";

/**
 * What the AI may say beyond a field's name (Import rule 24): what a listed
 * word of a column means, and which of Hum's own asset types an equipment
 * word is. The lists are the same for every file. Of the equipment words the AI
 * gets only those Hum finds in the file's asset names (`equipmentWord`).
 */

const phrases = (list: string): string[] =>
  list.split(",").map((phrase) => phrase.trim().replace(/\s+/g, " "));

/**
 * Each answer and the only listed words that can mean it. Hum counts whole
 * days, so a month or a year has none, and a unit is never turned into another.
 */
const MEANINGS: Record<ImportValueField, Record<string, string[]>> = {
  "part.stock_unit": Object.fromEntries(
    [
      // i18n-ignore: units matched in a customer's file, never shown
      "each, pcs, piece, pieces, unit, units",
      // i18n-ignore: units matched in a customer's file, never shown
      "box, boxes; pair, pairs; kit, kits; hour, hours, hr, hrs; metre, metres",
      // i18n-ignore: units matched in a customer's file, never shown
      "km, kilometers, kilometres; mm; cm; inch, inches; ft, feet; kg; lb, lbs",
      // i18n-ignore: units matched in a customer's file, never shown
      "gallon, gallons; litre, litres, liter, liters; ton, tons; tonne, tonnes",
    ]
      .flatMap((line) => line.split(";"))
      .map((line) => phrases(line))
      .map((words) => [words[0] ?? "", words]),
  ),
  "meter.meter_kind": {
    // i18n-ignore: units matched in a customer's file, never shown
    hours: phrases("hour, hours, hr, hrs"),
    // i18n-ignore: units matched in a customer's file, never shown
    counter: phrases(
      `cycle, cycles, km, kilometers, kilometres, mi, each, pcs, piece, pieces,
      unit, units, litre, litres, liter, liters, gallon, gallons, kwh`,
    ),
  },
  "pm.mode": {
    // i18n-ignore: words matched in a customer's file, never shown
    fixed: phrases("fixed, calendar"),
    // i18n-ignore: words matched in a customer's file, never shown
    floating: ["floating"],
  },
  "pm.interval_days": {
    // i18n-ignore: words matched in a customer's file, never shown
    "1": phrases("daily, day"),
    // i18n-ignore: words matched in a customer's file, never shown
    "7": phrases("weekly, week"),
  },
};

/**
 * The names those fields go by here. The AI isn't told that an import takes
 * PMs or meters: a person alone says a sheet holds them, and only then does an
 * answer about one of their words count.
 */
const SAID: Record<ImportValueField, string> = {
  "part.stock_unit": "unit",
  "meter.meter_kind": "count",
  "pm.mode": "schedule",
  "pm.interval_days": "days",
};
const answerOf = (field: ImportValueField, to: string) =>
  `${SAID[field]}:${to}`;

/** Every answer about a word, as the AI gets them. */
export const valueAnswers: readonly string[] = importValueFields.flatMap(
  (field) => Object.keys(MEANINGS[field]).map((to) => answerOf(field, to)),
);

/** Whether this listed word can mean that, by Hum's own table. */
export const canMean = (
  word: string,
  field: ImportValueField,
  to: string,
): boolean =>
  Object.hasOwn(MEANINGS[field], to) &&
  (MEANINGS[field][to]?.includes(word) ?? false);

/** The field and value one of `valueAnswers` names. */
export function readAnswer(
  answer: string,
): { field: ImportValueField; to: string } | null {
  const field = importValueFields.find((f) =>
    answer.startsWith(answerOf(f, "")),
  );
  return field ? { field, to: answer.slice(answerOf(field, "").length) } : null;
}

/** Hum's own asset types as the AI gets them: their number and name. */
export const starterTypes: readonly string[] = assetTypeDrawings.map(
  ({ id, name }) => `${id} ${name}`,
);
const TYPE_ANSWER = "asset_type:";

/** The starter type an `asset_type:02` names, or null. */
export function readTypeAnswer(answer: string): string | null {
  const key = answer.startsWith(TYPE_ANSWER)
    ? answer.slice(TYPE_ANSWER.length)
    : "";
  return assetTypeDrawings.some(({ id }) => id === key) ? key : null;
}

/** Other words a register uses for what those types name. */
const ALSO = phrases(
  // i18n-ignore: equipment words matched in a customer's file, never shown
  `gear reducer, belt conveyor, air compressor, exhaust fan, solenoid valve,
  cylinder, ahu, tank, silo, hopper, pipe, strainer, agitator, switchboard,
  distribution board, mcc, vfd, vsd, inverter, genset, battery, transmitter,
  thermocouple, plc, hmi, cobot, lathe, milling machine, palletiser,
  palletizer, case packer, labeller, labeler, lift truck, pallet truck, truck,
  van, roller door, sprinkler, fire pump, roof`,
);

/**
 * The words a rule may look for in an asset's name. They come from the type
 * names and the list above, never from a file.
 */
export const equipmentWords: readonly string[] = [
  ...new Set([
    ...assetTypeDrawings
      .flatMap(({ name }) => name.split(/ or |[()]/))
      .map((phrase) => wordsOf(phrase).join(" "))
      .filter((phrase) => phrase !== ""),
    ...ALSO,
  ]),
];

const inText = equipmentWords.map(
  (word) => [word, ` ${word} `, ` ${word}s `] as const,
);

/**
 * The one equipment word an asset's name has, as `nameContains` finds it. The
 * longest wins, so `Main air compressor` is `air compressor`. Null when it has
 * none, or two that aren't parts of one another, such as `Pump motor`: only a
 * person can say which that is.
 */
export function equipmentWord(name: string): string | null {
  const text = ` ${wordsOf(name).join(" ")} `;
  const found = inText.flatMap(([word, one, many]) =>
    text.includes(one) || text.includes(many) ? [word] : [],
  );
  const [longest = null] = found.toSorted((a, b) => b.length - a.length);
  return found.every((word) => ` ${longest} `.includes(` ${word} `))
    ? longest
    : null;
}

const WORD_TARGET = "word:";
export const wordTarget = (word: string) => `${WORD_TARGET}${word}`;
/** The words a target like `word:pump` is about, or null for another target. */
export const targetWord = (target: string): string | null =>
  target.startsWith(WORD_TARGET) ? target.slice(WORD_TARGET.length) : null;

/** `f1s1:parents`, about which column of a sheet shows each asset's parent. */
export const parentsTarget = (sheet: string) => `${sheet}:parents`;
/** `f1s1c3v2`, the second of the values sent for that column. */
export const valueTarget = (column: string, value: number) =>
  `${column}v${value + 1}`;
