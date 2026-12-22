import { t } from "@hum/i18n/session";
import { plainQuoteText } from "./pm-ai-draft.ts";

/** A location at the site, as an author may name it. */
export interface DraftLocation {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly parent_id: string | null;
  /** False once removed, so its name reads as missing and not as no name. */
  readonly live: boolean;
}

interface Span {
  readonly start: number;
  readonly end: number;
  /** Null for words that name something other than a place. */
  readonly places: readonly DraftLocation[] | null;
}

type Mention = Span & { readonly places: readonly DraftLocation[] };

const EDGE = "[\\p{L}\\p{N}]";
const NUMBER = `\\d${EDGE}*(?:[-./]${EDGE}+)*`;

const escaped = (text: string) => text.replace(/[$()*+./?[\\\]^{|}]/g, "\\$&");
const anyOf = (words: string) =>
  plainQuoteText(words).split(",").map(escaped).join("|");
/** A name of one or two characters counts only in its own case: "IT", not "it". */
const caseOf = (name: string) => ([...name.trim()].length < 3 ? "gu" : "giu");

/** The site's names up to their number, so "Line 7" reads as a place it lacks. */
function numberedStems(names: readonly string[]): Set<string> {
  const stems = names.map((name) => /^(.*\P{N})\d+$/u.exec(name)?.[1] ?? "");
  return new Set(stems.filter((stem) => /\p{L}/u.test(stem)));
}

function mentionsIn(
  text: string,
  places: readonly DraftLocation[],
  phrases: readonly string[],
): Mention[] {
  const spans: Span[] = [];
  const add = (
    source: string,
    flags: string,
    named: Span["places"],
    counts: (match: RegExpExecArray) => boolean = () => true,
  ) => {
    const whole = new RegExp(`(?<!${EDGE})(?:${source})(?!${EDGE})`, flags);
    for (const match of text.matchAll(whole))
      if (counts(match))
        spans.push({
          start: match.index,
          end: match.index + match[0].length,
          places: named,
        });
  };

  const names: string[] = [];
  for (const place of places)
    for (const name of [place.name, place.code].map(plainQuoteText)) {
      names.push(name);
      if ([...name].length > 1) add(escaped(name), caseOf(name), [place]);
    }
  for (const stem of numberedStems(names))
    add(`${escaped(stem)}${NUMBER}`, caseOf(stem), []);
  const nouns = anyOf(t("session.report-draft.words.place"));
  add(`(?:${nouns})[ #-]*${NUMBER}`, "giu", []);
  add(
    `(?:${nouns}) (\\p{L})`,
    "giu",
    [],
    ([, letter = ""]) => letter !== letter.toLowerCase(),
  );
  for (const phrase of phrases)
    add(escaped(plainQuoteText(phrase)), "giu", null);

  const mentions = new Map<string, Mention>();
  for (const { start, end, places: named } of spans) {
    const inLonger = spans.some(
      (other) =>
        other.start <= start &&
        other.end >= end &&
        other.end - other.start > end - start,
    );
    if (!named || inLonger) continue;
    const key = `${start}:${end}`;
    const known = mentions.get(key)?.places ?? [];
    mentions.set(key, { start, end, places: [...known, ...named] });
  }
  return [...mentions.values()];
}

/** Whether the words leave a place out, or go on to a second number. */
function readsAsOther(text: string, { start, end }: Mention): boolean {
  const before = new RegExp(
    `(?<!${EDGE})(?:${anyOf(t("session.report-draft.words.except"))})(?: [\\p{L}']+){0,2}[ -]["'(]*$`,
    "iu",
  );
  const after = new RegExp(
    `^["')]* ?(?:(?:${anyOf(t("session.report-draft.words.range"))}) ?\\d|(?:${anyOf(t("session.report-draft.words.leftOut"))})(?!${EDGE}))`,
    "iu",
  );
  return before.test(text.slice(0, start)) || after.test(text.slice(end));
}

/**
 * The one place the texts name, taking the first text that names any. Null
 * when none does. A place inside another named one is the one meant, so
 * "Packaging Line 3" tells two called Line 3 apart. Anything else is never
 * guessed: `missing` when the site has no such place, `unclear` when the words
 * fit several places or none together.
 */
export function placeNamedIn(
  texts: readonly string[],
  places: readonly DraftLocation[],
  /** Other names a request may hold, such as a measure or an equipment type. */
  phrases: readonly string[],
): DraftLocation | "missing" | "unclear" | null {
  const parents = new Map(places.map(({ id, parent_id }) => [id, parent_id]));
  const isWithin = (inner: string, outer: string) => {
    const seen = new Set<string>();
    let at: string | null = inner;
    while (at !== null && !seen.has(at)) {
      if (at === outer) return true;
      seen.add(at);
      at = parents.get(at) ?? null;
    }
    return false;
  };
  for (const said of texts) {
    const text = plainQuoteText(said);
    const mentions = mentionsIn(text, places, phrases);
    if (mentions.length === 0) continue;
    if (mentions.some((mention) => readsAsOther(text, mention)))
      return "unclear";
    const named = mentions.map((mention) =>
      mention.places.filter(({ live }) => live),
    );
    if (named.some((live) => live.length === 0)) return "missing";
    const [only, ...others] = [...new Set(named.flat())].filter(({ id }) =>
      named.every((live) => live.some((place) => isWithin(id, place.id))),
    );
    return only && others.length === 0 ? only : "unclear";
  }
  return null;
}
