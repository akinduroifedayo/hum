import { t } from "@hum/i18n/session";
import { plainQuoteText } from "./pm-ai-draft.ts";
import { formatLocale } from "./pm-interval-proposal.ts";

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
/** Lower case that keeps every letter's length, so positions still match. */
const foldCase = (text: string) =>
  text.replace(/\p{Lu}|ς/gu, (letter) => {
    if (letter === "ς") return "σ";
    const lower = letter.toLowerCase();
    return lower.length === letter.length ? lower : letter;
  });
/** A name of one or two characters counts only in its own case: "IT", not "it". */
const keepsCase = (name: string) =>
  name.length < 6 && [...name.trim()].length < 3;
const keyOf = (name: string) => (keepsCase(name) ? name : foldCase(name));

/** Live places by name, and the name lengths to look for, longest first. */
interface Names {
  readonly places: ReadonlyMap<string, readonly DraftLocation[]>;
  readonly lengths: readonly number[];
}

interface Index {
  /** A name only removed places have is here with no places. */
  readonly names: Names;
  /** Names up to their number, so "Line 7" reads as a place the site lacks. */
  readonly stems: Names;
  readonly phrases: Names;
  readonly patterns: readonly {
    readonly kind: Span["kind"];
    readonly pattern: RegExp;
  }[];
}

const namesOf = (places: Names["places"]): Names => ({
  places,
  lengths: [...new Set([...places.keys()].map(({ length }) => length))].sort(
    (a, b) => b - a,
  ),
});

function indexOf(
  places: readonly DraftLocation[],
  phrases: readonly string[],
): Index {
  const names = new Map<string, DraftLocation[]>();
  const stems = new Map<string, DraftLocation[]>();
  for (const place of places)
    for (const name of [place.name, place.code].map(plainQuoteText)) {
      const stem = /^(.*\P{N})\d+$/u.exec(name)?.[1] ?? "";
      if (/\p{L}/u.test(stem)) stems.set(keyOf(stem), []);
      if ([...name].length < 2) continue;
      const key = keyOf(name);
      const same = names.get(key) ?? [];
      if (place.live && same.at(-1) !== place) same.push(place);
      names.set(key, same);
    }
  const said = phrases.map((phrase) => foldCase(plainQuoteText(phrase)));

  const whole = (kind: Span["kind"], source: string) => ({
    kind,
    pattern: new RegExp(`(?<!${EDGE})(?:${source})(?!${EDGE})`, "giu"),
  });
  const nouns = anyOf(t("session.report-draft.words.place"));
  return {
    names: namesOf(names),
    stems: namesOf(stems),
    phrases: namesOf(
      new Map(said.filter((phrase) => phrase !== "").map((key) => [key, []])),
    ),
    patterns: [
      whole("place", `(?:${nouns})[ #-]*${NUMBER}`),
      whole("place", `(?:${nouns}) (\\p{L})`),
      whole("except", anyOf(t("session.report-draft.words.except"))),
      whole("leftOut", anyOf(t("session.report-draft.words.leftOut"))),
    ],
  };
}

/** Where a whole name can start and end in the text. */
function edgesOf(text: string) {
  const starts = new Set([0]);
  const ends = new Set<number>();
  const letter = new RegExp(EDGE, "u");
  let at = 0;
  for (const char of text) {
    const within = letter.test(char);
    if (!within) ends.add(at);
    at += char.length;
    if (!within) starts.add(at);
  }
  ends.add(at);
  return { starts, ends };
}

/** What the text names, longest first where names overlap, in reading order. */
function claimsIn(
  text: string,
  { names, stems, phrases, patterns }: Index,
): Span[] {
  const spans: Span[] = [];
  const folded = foldCase(text);
  const { starts, ends } = edgesOf(text);
  const keyAt = (start: number, end: number) => {
    const said = text.slice(start, end);
    return keepsCase(said) ? said : folded.slice(start, end);
  };

  for (const start of starts) {
    for (const length of names.lengths) {
      const end = start + length;
      const places = ends.has(end) && names.places.get(keyAt(start, end));
      if (places) spans.push({ start, end, kind: "place", places });
    }
    for (const length of phrases.lengths) {
      const end = start + length;
      if (ends.has(end) && phrases.places.has(folded.slice(start, end)))
        spans.push({ start, end, kind: "known", places: [] });
    }
  }
  const numbers = new RegExp(`(?<=\\P{N})(?=(${NUMBER}))`, "gu");
  for (const { index, 1: number = "" } of text.matchAll(numbers)) {
    const stem = stems.lengths.find(
      (length) =>
        starts.has(index - length) &&
        stems.places.has(keyAt(index - length, index)),
    );
    if (stem !== undefined)
      spans.push({
        start: index - stem,
        end: index + number.length,
        kind: "place",
        places: [],
      });
  }
  for (const { kind, pattern } of patterns)
    for (const { index, 0: said, 1: letter } of text.matchAll(pattern))
      if (letter === undefined || letter !== letter.toLowerCase())
        spans.push({
          start: index,
          end: index + said.length,
          kind,
          places: [],
        });

  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const claims: Span[] = [];
  for (const span of spans) {
    const last = claims.at(-1);
    if (!last || span.end > last.end) claims.push(span);
    else if (
      span.start === last.start &&
      span.end === last.end &&
      span.kind === "place" &&
      last.places.length === 0
    )
      claims[claims.length - 1] = span;
  }
  return claims;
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

/** The units and months that make a number a length of time or a date. */
function timeWords(): ReadonlySet<string> {
  const locale = formatLocale();
  const units = ["minute", "hour", "day", "week", "month", "year"].flatMap(
    (unit) =>
      (["long", "short", "narrow"] as const).flatMap((unitDisplay) => {
        const format = new Intl.NumberFormat(locale, {
          style: "unit",
          unit,
          unitDisplay,
        });
        return [format.format(1), format.format(2)];
      }),
  );
  const months = (["long", "short"] as const).flatMap((month) => {
    const format = new Intl.DateTimeFormat(locale, { month, timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, i) =>
      format.format(Date.UTC(2026, i, 1)),
    );
  });
  return new Set(
    [...units, ...months].flatMap(
      (text) => text.toLowerCase().match(/\p{L}+/gu) ?? [],
    ),
  );
}

/**
 * Reads the words where a location can stand: after "in" or "for", before a
 * measure or "instead", beside a named place, after "except", or as a name with
 * a capital or a number. Each must be a name Hum knows or a plain request word, or the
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
  /** A number is only as known as the word it follows: "dockside 2" isn't. */
  const isKnown = (i: number): boolean => {
    const token = tokens[i];
    if (!token || token.claim) return true;
    if (isBareNoun(i) || isLetterName(token)) return false;
    if (/^\d+(?:st|nd|rd|th)?$/.test(token.word))
      return token.first || isKnown(i - 1);
    return requestWords.some((words) => words.has(token.word));
  };
  const startsWithDigit = (i: number) => /^\d/.test(tokens[i]?.word ?? "");
  let times: ReadonlySet<string> | undefined;
  const isTime = (word: string) => {
    times ??= timeWords();
    return times.has(word);
  };
  /** "dockside2" or "dockside 2", but not "over 30 days" or "trend 2026". */
  const isNumberedName = (i: number) => {
    const token = tokens[i];
    if (!token || token.claim) return false;
    const { word, first } = token;
    if (/\p{L}\d/u.test(word)) {
      const isCode = /^\p{L}\d+$/u.test(word) && isIn(plain, i - 1);
      return !isKnown(i) && !isCode;
    }
    if (!startsWithDigit(i) || startsWithDigit(i - 1)) return false;
    if (first || isKnown(i - 1) || /^(?:19|20)\d\d$/.test(word)) return false;
    let at = i + 1;
    while (startsWithDigit(at)) at += 1;
    const next = tokens[at];
    const unit = word.replace(/^\d+(?:st|nd|rd|th)?/, "") || next?.word;
    if (unit !== undefined && isTime(unit)) return false;
    return !tokens[i - 1]?.first || isKnown(at);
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
      isNumberedName(i) ||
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
    if (joined.test(text.slice(before.end, mention.start))) return true;
    if (before.places === mention.places) return true;
    const here = new Set(mention.places);
    return (
      before.places.length === here.size &&
      before.places.every((place) => here.has(place))
    );
  });
}

/** The named places that sit inside, or are, one of each mention's places. */
function placesInAll(
  mentions: readonly Span[],
  places: readonly DraftLocation[],
): DraftLocation[] {
  const parents = new Map(places.map(({ id, parent_id }) => [id, parent_id]));
  const isWithin = (inner: string, outer: ReadonlySet<string>) => {
    const seen = new Set<string>();
    let at: string | null = inner;
    while (at !== null && !seen.has(at)) {
      if (outer.has(at)) return true;
      seen.add(at);
      at = parents.get(at) ?? null;
    }
    return false;
  };
  const named = [...new Set(mentions.map((mention) => mention.places))];
  const outers = named.map((each) => new Set(each.map(({ id }) => id)));
  return [...new Set(named.flat())].filter(({ id }) =>
    outers.every((outer) => isWithin(id, outer)),
  );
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
  const index = indexOf(places, phrases);
  let everywhere = false;
  for (const said of texts) {
    const text = plainQuoteText(said);
    const claims = claimsIn(text, index);
    const mentions = claims.filter(({ kind }) => kind === "place");
    if (mentions.some((mention) => readsAsOther(text, mention)))
      return "unclear";
    if (mentions.some((mention) => mention.places.length === 0))
      return "missing";
    const scope = scopeWords(text, claims);
    if (scope === "unclear") return "unclear";
    if (scope === "everywhere") everywhere = true;
    if (mentions.length === 0) continue;
    if (everywhere || !readsAsPath(text, mentions)) return "unclear";
    const [only, ...others] = placesInAll(mentions, places);
    return only && others.length === 0 ? only : "unclear";
  }
  return everywhere ? "everywhere" : null;
}
