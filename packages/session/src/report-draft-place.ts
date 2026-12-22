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
  /** `known` is a measure or an equipment type. */
  readonly kind: "place" | "known" | "except" | "leftOut";
  readonly places: readonly DraftLocation[];
}

interface Token {
  /** In lower case, without a possessive ending. */
  readonly word: string;
  readonly claim: Span | null;
  /** Starts the text or a sentence, where a capital says nothing. */
  readonly first: boolean;
  readonly capital: boolean;
}

const EDGE = "[\\p{L}\\p{N}]";
const NUMBER = `\\d${EDGE}*(?:[-./]${EDGE}+)*`;
const SENTENCE_END = /[.;:?!]/;

const escaped = (text: string) => text.replace(/[$()*+./?[\\\]^{|}]/g, "\\$&");
const anyOf = (words: string) =>
  plainQuoteText(words).split(",").map(escaped).join("|");
const setOf = (words: string) =>
  new Set(plainQuoteText(words).toLowerCase().split(","));
/** A name of one or two characters counts only in its own case: "IT", not "it". */
const caseOf = (name: string) => ([...name.trim()].length < 3 ? "gu" : "giu");

/** The site's names up to their number, so "Line 7" reads as a place it lacks. */
function numberedStems(names: readonly string[]): Set<string> {
  const stems = names.map((name) => /^(.*\P{N})\d+$/u.exec(name)?.[1] ?? "");
  return new Set(stems.filter((stem) => /\p{L}/u.test(stem)));
}

/** What the text names, longest first where names overlap, in reading order. */
function claimsIn(
  text: string,
  places: readonly DraftLocation[],
  phrases: readonly string[],
): Span[] {
  const spans: Span[] = [];
  const add = (
    source: string,
    flags: string,
    kind: Span["kind"],
    named: readonly DraftLocation[] = [],
    counts: (match: RegExpExecArray) => boolean = () => true,
  ) => {
    const whole = new RegExp(`(?<!${EDGE})(?:${source})(?!${EDGE})`, flags);
    for (const match of text.matchAll(whole))
      if (counts(match))
        spans.push({
          start: match.index,
          end: match.index + match[0].length,
          kind,
          places: named,
        });
  };

  const names: string[] = [];
  for (const place of places)
    for (const name of [place.name, place.code].map(plainQuoteText)) {
      names.push(name);
      if ([...name].length > 1)
        add(escaped(name), caseOf(name), "place", [place]);
    }
  for (const stem of numberedStems(names))
    add(`${escaped(stem)}${NUMBER}`, caseOf(stem), "place");
  const nouns = anyOf(t("session.report-draft.words.place"));
  add(`(?:${nouns})[ #-]*${NUMBER}`, "giu", "place");
  add(
    `(?:${nouns}) (\\p{L})`,
    "giu",
    "place",
    [],
    ([, letter = ""]) => letter !== letter.toLowerCase(),
  );
  for (const phrase of phrases)
    add(escaped(plainQuoteText(phrase)), "giu", "known");
  add(anyOf(t("session.report-draft.words.except")), "giu", "except");
  add(anyOf(t("session.report-draft.words.leftOut")), "giu", "leftOut");

  const claims = new Map<string, Span>();
  for (const span of spans) {
    const { start, end, kind } = span;
    const inLonger = spans.some(
      (other) =>
        other.start <= start &&
        other.end >= end &&
        other.end - other.start > end - start,
    );
    if (inLonger) continue;
    const key = `${start}:${end}`;
    const same = claims.get(key);
    if (!same || (kind === "place" && same.kind !== "place"))
      claims.set(key, span);
    else if (kind === "place")
      claims.set(key, { ...same, places: [...same.places, ...span.places] });
  }
  return [...claims.values()].sort((a, b) => a.start - b.start);
}

function tokensOf(text: string, claims: readonly Span[]): Token[] {
  const tokens: Token[] = [];
  let end = 0;
  let last: Span | null = null;
  for (const match of text.matchAll(
    new RegExp(`${EDGE}+(?:'${EDGE}+)*`, "gu"),
  )) {
    const [raw] = match;
    const start = match.index;
    const first =
      tokens.length === 0 || SENTENCE_END.test(text.slice(end, start));
    end = start + raw.length;
    const claim =
      claims.find((each) => each.start < end && each.end > start) ?? null;
    if (claim && claim === last) continue;
    last = claim;
    tokens.push({
      word: raw.toLowerCase().replace(/'s$/, ""),
      claim,
      first,
      capital: /^\p{Lu}/u.test(raw),
    });
  }
  return tokens;
}

/**
 * Reads the words where a location can stand: after "in" or "for", before a
 * measure or "instead", beside a named place, after "except", or as a name with
 * a capital. Each must be a name Hum knows or a plain request word, or the
 * scope is `unclear`: an unknown place there never reads as no place.
 */
function scopeWords(
  text: string,
  claims: readonly Span[],
): "unclear" | "everywhere" | null {
  const tokens = tokensOf(text, claims);
  const plain = setOf(t("session.report-draft.words.plain"));
  const filler = setOf(t("session.report-draft.words.filler"));
  const joins = setOf(t("session.report-draft.words.range"));
  const leads = setOf(t("session.report-draft.words.leadsToPlace"));
  const swap = setOf(t("session.report-draft.words.swap"));
  const nouns = setOf(t("session.report-draft.words.place"));
  const whole = setOf(t("session.report-draft.words.wholeSite"));
  const groupedBy = setOf(t("session.report-draft.words.groupedBy"));
  const chart = setOf(t("session.report-draft.words.chart"));
  const filter = setOf(t("session.report-draft.words.filter"));
  const requestWords = [
    plain,
    filler,
    joins,
    leads,
    swap,
    nouns,
    whole,
    groupedBy,
    chart,
    filter,
  ];

  const isIn = (words: ReadonlySet<string>, i: number) => {
    const token = tokens[i];
    return token !== undefined && !token.claim && words.has(token.word);
  };
  /** "Hall A" and "in A" name something; "a" doesn't. */
  const isLetterName = ({ word, capital, first }: Token) =>
    capital && !first && word.length === 1 && word !== "i";
  const isWhole = (i: number) => isIn(whole, i) && !isIn(groupedBy, i - 1);
  const isBareNoun = (i: number) =>
    isIn(nouns, i) &&
    !isIn(whole, i) &&
    !isIn(chart, i + 1) &&
    !isIn(groupedBy, i - 1);
  const isKnown = (i: number) => {
    const token = tokens[i];
    if (!token || token.claim) return true;
    if (isBareNoun(i) || isLetterName(token)) return false;
    return (
      /^\d+(?:st|nd|rd|th)?$/.test(token.word) ||
      requestWords.some((words) => words.has(token.word))
    );
  };
  const nextOf = (i: number): number | null => {
    for (let at = i + 1; ; at += 1) {
      const token = tokens[at];
      if (!token || token.first) return null;
      if (isLetterName(token) || !(isIn(filler, at) || isIn(joins, at)))
        return at;
    }
  };
  const knownAfter = (i: number) => {
    const next = nextOf(i);
    return next === null || isKnown(next);
  };
  const isNamed = (i: number | null) => {
    const kind = i === null ? undefined : tokens[i]?.claim?.kind;
    return kind === "place" || kind === "known";
  };

  let everywhere = false;
  for (const [i, { claim, first, capital }] of tokens.entries()) {
    const knownBefore = first || isKnown(i - 1);
    if (claim) {
      const { kind } = claim;
      if (kind !== "except" && !knownBefore) return "unclear";
      if ((kind === "place" || kind === "except") && !knownAfter(i))
        return "unclear";
    } else if (isWhole(i)) {
      if (!knownBefore) return "unclear";
      everywhere = true;
    } else if (
      isBareNoun(i) ||
      (isIn(filter, i) && !isNamed(i - 1) && !isNamed(nextOf(i))) ||
      (isIn(leads, i) && !knownAfter(i)) ||
      (isIn(swap, i) && !knownBefore) ||
      (capital && !first && !isKnown(i))
    )
      return "unclear";
  }
  return everywhere ? "everywhere" : null;
}

/** Whether the words leave a place out, or go on to a second number. */
function readsAsOther(text: string, { start, end }: Span): boolean {
  const before = new RegExp(
    `(?<!${EDGE})(?:${anyOf(t("session.report-draft.words.except"))})(?: [\\p{L}']+){0,4}[ -]["'(]*$`,
    "iu",
  );
  const after = new RegExp(
    `^["')]* ?(?:(?:${anyOf(t("session.report-draft.words.range"))}) ?\\d|(?:${anyOf(t("session.report-draft.words.leftOut"))})(?!${EDGE}))`,
    "iu",
  );
  return before.test(text.slice(0, start)) || after.test(text.slice(end));
}

/** Whether places named together are one path, as in "Line 3 in Packaging". */
function readsAsPath(text: string, mentions: readonly Span[]): boolean {
  const joined = new RegExp(
    `^(?:'s|["')]*),? ?(?:[>›»→/|-]{1,2}|${anyOf(t("session.report-draft.words.path"))})? ?["'(]*$`,
    "iu",
  );
  return mentions.every((mention, i) => {
    const before = mentions[i - 1];
    if (!before) return true;
    const same =
      before.places.length === mention.places.length &&
      before.places.every((place) => mention.places.includes(place));
    return same || joined.test(text.slice(before.end, mention.start));
  });
}

/**
 * The one place the texts name, taking the first text that names any. Null
 * when none does, and `everywhere` when they ask for the whole site. A place
 * inside another named one is the one meant when the words read as a path, so
 * "Packaging Line 3" tells two called Line 3 apart. Anything else is never
 * guessed: `missing` when the site has no such place, `unclear` when the words
 * fit several places or none together, or hold a scope Hum can't read.
 */
export function placeNamedIn(
  texts: readonly string[],
  places: readonly DraftLocation[],
  /** Other names a request may hold, such as a measure or an equipment type. */
  phrases: readonly string[],
): DraftLocation | "missing" | "unclear" | "everywhere" | null {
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
  let everywhere = false;
  for (const said of texts) {
    const text = plainQuoteText(said);
    const claims = claimsIn(text, places, phrases);
    const mentions = claims.filter(({ kind }) => kind === "place");
    if (mentions.some((mention) => readsAsOther(text, mention)))
      return "unclear";
    const named = mentions.map((mention) =>
      mention.places.filter(({ live }) => live),
    );
    if (named.some((live) => live.length === 0)) return "missing";
    const scope = scopeWords(text, claims);
    if (scope === "unclear") return "unclear";
    if (scope === "everywhere") everywhere = true;
    if (mentions.length === 0) continue;
    if (everywhere || !readsAsPath(text, mentions)) return "unclear";
    const [only, ...others] = [...new Set(named.flat())].filter(({ id }) =>
      named.every((live) => live.some((place) => isWithin(id, place.id))),
    );
    return only && others.length === 0 ? only : "unclear";
  }
  return everywhere ? "everywhere" : null;
}
