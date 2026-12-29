import {
  type ImportOrigin,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportPreview,
  personKey,
} from "@hum/session";
import type { Draft, SourceQuestion } from "./import-model.ts";

type Choice = ImportPeopleChoice;

const originOf = (person: ImportOutcome): ImportOrigin | undefined =>
  person.origins?.[0];
export const keyOf = (person: ImportOutcome): string => {
  const origin = originOf(person);
  return origin ? personKey(origin) : "";
};

/** Someone who comes in, or would once a merge says who they are. */
const isNew = ({ result, reason }: ImportOutcome) =>
  result === "new" || reason?.code === "name_ambiguous";
export const mayTick = (person: ImportOutcome) =>
  isNew(person) || person.result === "no_change";

/** Why two people stay two, or null when they can be merged. */
export function apart(
  a: ImportOutcome,
  b: ImportOutcome,
): "emails" | "inHum" | null {
  if (!isNew(a) || !isNew(b)) return "inHum";
  return a.source_id && b.source_id && a.source_id !== b.source_id
    ? "emails"
    : null;
}

const wordsOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .sort();
function prepareName(name: string) {
  const words = wordsOf(name);
  const text = words.join(" ");
  const full = words.filter((word) => word.length > 1);
  return {
    words,
    text,
    digits: text.replace(/\D+/g, " ").trim(),
    full: full.length > 1 ? full.join(" ") : null,
  };
}
type PreparedName = ReturnType<typeof prepareName>;

/** Whether one letter added, dropped, changed or swapped with the next turns one into the other. */
function oneSlip(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at++;
  if (long.length > short.length) return short.slice(at) === long.slice(at + 1);
  return (
    short.slice(at + 1) === long.slice(at + 1) ||
    (short[at] === long[at + 1] &&
      short[at + 1] === long[at] &&
      short.slice(at + 2) === long.slice(at + 2))
  );
}

const isInitial = (a: string, b: string) =>
  a !== b && (a.length === 1 || b.length === 1) && a[0] === b[0];

function isNear(left: PreparedName, right: PreparedName): boolean {
  const { text: one, words: a } = left;
  const { text: two, words: b } = right;
  if (one === two) return true;
  if (left.digits !== right.digits) return false;
  if (Math.min(one.length, two.length) >= 5 && oneSlip(one, two)) return true;
  // A middle initial that only one of them has.
  if (left.full !== null && left.full === right.full) return true;
  const onlyA = a.filter((w) => !b.includes(w));
  const onlyB = b.filter((w) => !a.includes(w));
  return (
    a.length === b.length &&
    onlyA.length < a.length &&
    onlyA.length === onlyB.length &&
    onlyA.every((word, i) => isInitial(word, onlyB[i] ?? ""))
  );
}

/** What two near names have in common, so that only those are compared. */
function* sharedBy({ words, text }: PreparedName) {
  yield text;
  for (let i = 0; i < text.length; i++)
    yield text.slice(0, i) + text.slice(i + 1);
  for (const word of words) if (word.length > 1) yield `:${word}`;
}

/** Pairs whose names nearly match and nothing says are two people. A notice, which decides nothing. */
export function nearPairs(
  outcomes: readonly ImportOutcome[],
): [ImportOutcome, ImportOutcome][] {
  const people = outcomes
    .filter((o) => o.kind === "person" && isNew(o) && o.name)
    .map((person) => ({ person, name: prepareName(person.name) }));
  const groups = new Map<string, number[]>();
  const near = new Map<number, Set<number>>();
  for (const [at, { person, name }] of people.entries()) {
    if (name.words.length === 0) continue;
    const seen = new Set<number>();
    for (const key of new Set(sharedBy(name))) {
      const group = groups.get(key) ?? [];
      groups.set(key, group);
      for (const other of group) seen.add(other);
      group.push(at);
    }
    for (const earlier of seen) {
      const other = people[earlier];
      if (other && !apart(other.person, person) && isNear(other.name, name)) {
        const found = near.get(earlier) ?? new Set();
        near.set(earlier, found.add(at));
      }
    }
  }
  return people.flatMap(({ person }, at) =>
    [...(near.get(at) ?? [])].flatMap((other) => {
      const match = people[other]?.person;
      return match ? [[person, match] as [ImportOutcome, ImportOutcome]] : [];
    }),
  );
}

/** Everyone in a pair, each pair together and nobody twice. */
export function pairedPeople(
  pairs: readonly (readonly [ImportOutcome, ImportOutcome])[],
): ImportOutcome[] {
  const near = new Map<ImportOutcome, ImportOutcome[]>();
  for (const [a, b] of pairs) {
    near.set(a, [...(near.get(a) ?? []), b]);
    near.set(b, [...(near.get(b) ?? []), a]);
  }
  const shown = new Set<ImportOutcome>();
  const show = (person: ImportOutcome) => {
    if (shown.has(person)) return;
    shown.add(person);
    for (const other of near.get(person) ?? []) show(other);
  };
  for (const person of near.keys()) show(person);
  return [...shown];
}

export const peopleChoice = (drafts: readonly Draft[]): Choice =>
  drafts.find((d) => d.people)?.people ?? { confirmed: false, merges: [] };

/** The first file that holds people, or else work orders, which name some. */
const namesPeople = (drafts: readonly Draft[]): Draft | undefined =>
  (["person", "work_order"] as const)
    .map((kind) => drafts.find((d) => d.matches.some((m) => m.kind === kind)))
    .find((d) => d);

/** The choice goes with that file, for the people of every file. */
export function choosePeople(drafts: readonly Draft[], people: Choice) {
  const first = namesPeople(drafts);
  const at = drafts.findIndex((d) => d === first);
  return drafts.map((d, i) => ({
    ...d,
    people: i === at ? people : undefined,
  }));
}

/** Two people as one, under the first one's name. What was confirmed is asked again. */
export function mergeInto(
  { merges }: Choice,
  keep: ImportOutcome,
  other: ImportOutcome,
): Choice {
  const pair = { keep: originOf(keep), other: originOf(other) };
  return {
    confirmed: false,
    merges:
      pair.keep && pair.other
        ? [...merges, { keep: pair.keep, other: pair.other }]
        : merges,
  };
}

/** Takes back the last thing said about the people: the confirm, or else a merge. */
export const undoLast = ({ confirmed, merges }: Choice): Choice => ({
  confirmed: false,
  merges: confirmed ? merges : merges.slice(0, -1),
});

/** The name the last merge kept, while that is what `Undo` takes back. */
export function lastMerged(
  { confirmed, merges }: Choice,
  outcomes: readonly ImportOutcome[],
): string | null {
  const keep = merges.at(-1)?.keep;
  if (confirmed || !keep) return null;
  const key = personKey(keep);
  return (
    outcomes.find((o) => o.origins?.some((at) => personKey(at) === key))
      ?.name ?? null
  );
}

export const newPeople = (outcomes: readonly ImportOutcome[]): number =>
  outcomes.filter((o) => o.kind === "person" && o.result === "new").length;

/** The one thing asked about people, once a check has found who is new. */
export function peopleQuestions(
  drafts: readonly Draft[],
  preview: ImportPreview | null,
): (SourceQuestion & { d: Draft })[] {
  const d = namesPeople(drafts);
  return d &&
    preview &&
    newPeople(preview.outcomes) > 0 &&
    !peopleChoice(drafts).confirmed
    ? [{ d, kind: "person", target: "people" }]
    : [];
}
