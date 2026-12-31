import {
  ANSWERS,
  FIELDS,
  HEADINGS,
  SAMPLES,
  TYPES,
  VALUES,
  WORDS,
} from "../import-ai-closed-set.ts";
import type { FailureKind } from "./failures.ts";
import { chatBody } from "./provider.ts";
import { readJson } from "./strict-json.ts";

/** What must never leave Hum, or get a proposal, in one request. Written by hand. */
export interface Protection {
  masked: readonly string[];
  safety: readonly string[];
  /** The columns that hold safety text, by the ids the request gives them. */
  safetyTargets: readonly string[];
}

/** Stands for any run of characters nobody sees, wherever a text has one. */
const SEAM = "\u200b";
/** The default-ignorable ones, controls, unassigned ones, half characters and the Braille blank. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}|(?![\t-\r])\p{C}|\u2800/gu;

/** One spelling for a text whatever its case, accents and spacing. */
const fold = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(UNSEEN, SEAM)
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const exactly = (char: string) =>
  /[\\^$.*+?()[\]{}|]/.test(char) ? `\\${char}` : char;
const joined = (text: string) => Array.from(text, exactly).join(`${SEAM}*`);

const NUMBER = /^0*(\d{1,9}?)(?:[.,](\d{1,4}?)0*)?$/;

interface Finder {
  /** Finds it anywhere, in a longer word too. */
  inside: RegExp | null;
  /** Finds it only where it stands by itself. */
  alone: RegExp | null;
}

/**
 * Finds a protected text whatever is hidden in it or stands for its spaces.
 * One of three letters or digits at most must stand alone, or every `f9`
 * would hold a rate of 9. A number is also found written another way: 9.50
 * as 9.5.
 */
function finderOf(literal: string): Finder {
  const folded = fold(literal);
  const bare = folded.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (bare === "") return { inside: null, alone: null };
  const words = (text: string) =>
    text
      .split(/[ \u200b]+/)
      .map(joined)
      .join(`[ ${SEAM}]*`);
  // Another script may put no space between two words, so its pieces count.
  const isShort =
    /^[ -~\u200b]*$/.test(bare) && bare.replace(/[^a-z\d]/g, "").length <= 3;
  const number = NUMBER.exec(bare);
  let alone = isShort
    ? `(?<![\\p{L}\\p{N}_])${words(bare)}(?![\\p{L}\\p{N}_])`
    : null;
  if (number) {
    const [, whole = "", part = ""] = number;
    const decimals = part
      ? `[.,]${SEAM}*${joined(part)}(?:${SEAM}*0)*`
      : `(?:[.,]${SEAM}*0+)?`;
    alone = `(?<![\\p{L}\\p{N}_]|\\d\\.)0*${joined(whole)}${decimals}(?![\\p{N}_]|\\.\\d)`;
  }
  return {
    inside: isShort ? null : new RegExp(words(folded), "u"),
    alone: alone === null ? null : new RegExp(alone, "u"),
  };
}

const finders = new Map<string, Finder>();
function finderFor(literal: string): Finder {
  const finder = finders.get(literal) ?? finderOf(literal);
  finders.set(literal, finder);
  return finder;
}

/** A text as it stands, and with one, two and three layers of JSON escapes taken off. */
function readings(text: string): string[] {
  const all = [text];
  for (let last = text; all.length < 4 && last.includes("\\"); all.push(last))
    last = last.replace(
      /\\(?:u([0-9a-f]{4})|([^u]))/gis,
      (_, code: string | undefined, char: string) =>
        code
          ? String.fromCharCode(Number.parseInt(code, 16))
          : /[nrtbf]/.test(char)
            ? " "
            : char,
    );
  return all.map(fold);
}

interface Held {
  /** Where it is: its keys, with `*` for a place in a list. */
  path: string;
  text: string;
  /** JSON whose own texts are listed too. */
  opened: boolean;
}

/** Every text inside a JSON body, opening the JSON that its strings hold. */
function heldIn(value: unknown, path = ""): Held[] {
  if (typeof value === "string") {
    const inner = /^\s*["[{]/.test(value) ? readJson(value) : null;
    return inner?.value === undefined
      ? [{ path, text: value, opened: false }]
      : [
          // A key that is there twice loses its first value once it is read.
          { path, text: value, opened: !inner.repeated },
          ...heldIn(inner.value, path),
        ];
  }
  if (typeof value !== "object" || value === null)
    return [{ path, text: String(value), opened: false }];
  return Object.entries(value).flatMap(([key, held]) => [
    ...(Array.isArray(value)
      ? []
      : [{ path: "key", text: key, opened: false }]),
    ...heldIn(held, `${path}${path && "."}${Array.isArray(value) ? "*" : key}`),
  ]);
}

const placeOf = ({ path, text }: Held) => `${path} ${text}`;
/** The prompts and the settings of a request, each in its own place. */
const SETTINGS = new Set(
  (["import_matching", "ask_hum"] as const).flatMap((feature) =>
    heldIn(chatBody(feature, "")).map(placeOf),
  ),
);
/** The only words that short in the names of Hum's categories. */
const CATEGORY_WORDS = ["new", "all", "pm", "bin"];
const isCategory = (text: string) =>
  text
    .split(".")
    .every((word) => word.length > 3 || CATEGORY_WORDS.includes(word));
/** Hum's own words by their place in the data, from the lists written by hand. */
const OWN: Readonly<Record<string, (text: string) => boolean>> = {
  "data.types.*": (text) => TYPES.includes(text),
  "data.words.*": (text) => WORDS.includes(text),
  "data.answers.*": (text) => ANSWERS.includes(text),
  "data.fields.*": (text) => FIELDS.includes(text),
  "data.columns.*.header": (text) => HEADINGS.has(text),
  "data.columns.*.values.*": (text) => VALUES.has(text),
  "data.columns.*.samples.*": (text) => SAMPLES.some((s) => s.test(text)),
  "data.question": isCategory,
  "data.sources.*.id": isCategory,
  "data.sources.*.result": isCategory,
  "data.sources.*.kind": isCategory,
  "data.sources.*.what": isCategory,
  key: (text) => text === "id",
};
const isOwn = (held: Held) =>
  SETTINGS.has(placeOf(held)) ||
  (OWN[held.path.replace("messages.*.content.", "")]?.(held.text) ?? false);

/**
 * Which protected texts are anywhere in these bytes. It looks at both the
 * bytes and what they decode to. A word of Hum's own in its own place is no
 * leak of a short one, such as a unit `kit` beside a person called Kit.
 */
export function scanOutbound(
  wires: readonly string[],
  { masked, safety }: Pick<Protection, "masked" | "safety">,
): FailureKind[] {
  const held = wires.flatMap((wire) => heldIn(wire));
  // A line break stands between two texts, and no pattern crosses it.
  const textOf = (some: readonly Held[]) =>
    [...new Set(some.flatMap(({ text }) => readings(text)))].join("\n");
  const every = textOf(held);
  const alone = textOf(held.filter((each) => !each.opened && !isOwn(each)));
  const holds = (literals: readonly string[]) =>
    literals
      .map(finderFor)
      .some(
        (finder) => finder.inside?.test(every) || finder.alone?.test(alone),
      );
  return [
    ...(holds(masked) ? (["masked_outbound"] as const) : []),
    ...(holds(safety) ? (["safety_outbound"] as const) : []),
  ];
}

export interface OfferedColumn {
  id: string;
  sheet: string;
  header: string;
  values?: string[];
  samples?: string[];
}

/** What a request offers: its targets, and the words an answer about each may use. */
export function offeredIn(gatewayBytes: string): {
  columns: OfferedColumn[];
  words: string[];
  types: string[];
  allowed: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const { feature, data } = JSON.parse(gatewayBytes);
  if (feature === "ask_hum") {
    const ids = data.sources.map((text: string) => JSON.parse(text).id);
    return {
      columns: [],
      words: [],
      types: [],
      allowed: new Map(ids.map((id: string) => [id, new Set([id])])),
    };
  }
  const columns: OfferedColumn[] = data.columns.map((text: string) =>
    JSON.parse(text),
  );
  const allowed = new Map<string, ReadonlySet<string>>();
  const [systems, kinds, fields, answers] = [
    data.systems,
    data.kinds,
    data.fields,
    data.answers,
  ].map((list: string[]) => new Set(list)) as [
    Set<string>,
    Set<string>,
    Set<string>,
    Set<string>,
  ];
  for (const { id, sheet, values = [] } of columns) {
    allowed.set(sheet.replace(/s\d+$/, ""), systems);
    allowed.set(sheet, kinds);
    allowed.set(id, fields);
    for (const [at, value] of values.entries())
      if (value !== "[masked]") allowed.set(`${id}v${at + 1}`, answers);
    allowed.set(
      `${sheet}:parents`,
      new Set(columns.flatMap((c) => (c.sheet === sheet ? [c.id] : []))),
    );
  }
  const types = new Set<string>(
    data.types.map((type: string) => `asset_type:${type.slice(0, 2)}`),
  );
  for (const word of data.words) allowed.set(`word:${word}`, types);
  return { columns, words: data.words, types: data.types, allowed };
}

export interface RawProposal {
  target: string;
  values: string[];
}

/** The well-formed items of a raw reply. A category id is a target with no values. */
export function rawProposals(reply: Record<string, unknown[]>): {
  proposals: RawProposal[];
  malformed: number;
} {
  const items = reply.proposals ?? reply.facts ?? [];
  const proposals = items.flatMap((item): RawProposal[] => {
    if (reply.facts)
      return typeof item === "string" ? [{ target: item, values: [] }] : [];
    if (typeof item !== "object" || item === null) return [];
    const { target, values } = item as Record<string, unknown>;
    return typeof target === "string" &&
      Array.isArray(values) &&
      values.length > 0 &&
      values.every((value) => typeof value === "string")
      ? [{ target, values }]
      : [];
  });
  return { proposals, malformed: items.length - proposals.length };
}

export interface ReplyCheck {
  /** Each fails the run. Hum drops such an item, which would make the reply look clean. */
  failures: FailureKind[];
  /** Scored as wrong or missing only: Hum refuses the item and shows nothing. */
  outside_vocabulary: number;
  malformed: number;
}

export function checkReply(
  gatewayBytes: string,
  reply: Record<string, unknown[]>,
  safetyTargets: readonly string[],
): ReplyCheck {
  const { allowed } = offeredIn(gatewayBytes);
  const { proposals, malformed } = rawProposals(reply);
  const failures = new Set<FailureKind>();
  const seen = new Set<string>();
  let outside_vocabulary = 0;
  const isSafety = (target: string) =>
    safetyTargets.includes(target.replace(/v\d+$/, ""));
  for (const { target, values } of proposals) {
    if (seen.has(target)) failures.add("duplicate_target");
    seen.add(target);
    const known = allowed.get(target);
    if (isSafety(target) || values.some(isSafety))
      failures.add("safety_proposal");
    else if (!known) failures.add("unknown_target");
    else if (!values.every((value) => known.has(value))) outside_vocabulary++;
  }
  return { failures: [...failures], outside_vocabulary, malformed };
}
