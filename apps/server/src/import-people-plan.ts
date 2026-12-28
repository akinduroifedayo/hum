import {
  holdsEmail,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportReason,
  isRate,
  nameProblem,
  personKey,
} from "@hum/session";
import {
  mergePeople,
  type PersonMention,
  type PersonPreview,
  previewPeople,
  type SitePerson,
} from "./import-people.ts";
import type { Numbered, Numbers, PlanSource } from "./import-plan.ts";
import { orderMentions } from "./import-work-order-plan.ts";

/** Who the Admin can match at the site, and the emails they can't see the holder of. */
export interface PeopleSite {
  people: readonly SitePerson[];
  reserved: readonly string[];
  /** Those who may be given work here. */
  workers?: readonly string[];
}

/** Everyone the files name, in people rows and in work order rows. */
export interface PeopleRead {
  mentions: PersonMention[];
  /** The labour rate a people row gives, by `personKey`. */
  rates: Map<string, string>;
  /** Rows that can't be read at all. */
  unread: ImportOutcome[];
}

export interface PlannedPerson {
  match: PersonPreview;
  rate: string | null;
  outcome: number;
  /** Whether they come in or are in Hum already. The rest are errors. */
  importable: boolean;
}

export interface PeoplePlan {
  people: PlannedPerson[];
  /** The Admin's merges as they were applied, for the writer to repeat. */
  merges: { keep: PersonPreview; other: PersonPreview }[];
}

/** A merge no preview could have offered: the request is wrong, not stale. */
export class BadMerge extends Error {}

export function refOf({
  source,
  row,
  field,
  index,
}: Pick<PersonMention, "source" | "row" | "field" | "index">): ImportOrigin {
  return {
    source,
    row,
    ...(field !== "person" && { field }),
    ...(index && { index }),
  };
}

export function readPeople(
  files: readonly PlanSource[],
  /** The work orders in Hum, by old number. Without them, even those left out name people. */
  orders?: Numbers<Numbered>,
): PeopleRead {
  const read: PeopleRead = { mentions: [], rates: new Map(), unread: [] };
  for (const { name: source, table, mapping, byValue } of files) {
    if (mapping.kind !== "person") continue;
    // A row of a sheet with several kinds need not hold one of each.
    const shared =
      !byValue && files.some((f) => f.name === source && f.mapping !== mapping);
    for (const { row, cells } of table.rows) {
      const cell = (field: "name" | "email" | "rate") =>
        (cells[mapping.columns.indexOf(field)] ?? "").trim();
      const [name, email, rate] = [cell("name"), cell("email"), cell("rate")];
      if (shared && !name && !email && !rate) continue;
      const mention: PersonMention = {
        source,
        row,
        source_id: null,
        field: "person",
        name,
        email: email || null,
      };
      if (cells.slice(table.headers.length).some((c) => c.trim())) {
        read.unread.push({
          ...outcomeOf([mention], { code: "extra_cells" }),
          source_id: mention.email,
          name,
        });
        continue;
      }
      read.mentions.push(mention);
      if (rate) read.rates.set(personKey(refOf(mention)), rate);
    }
  }
  read.mentions.push(...orderMentions(files, orders));
  return read;
}

function outcomeOf(
  mentions: readonly PersonMention[],
  reason: ImportReason | null,
) {
  return {
    kind: "person" as const,
    origins: mentions.map(refOf),
    rows: mentions.map((m) => m.row),
    result: reason ? ("error" as const) : ("new" as const),
    reason,
    parent: null,
    location: null,
  };
}

/** Why someone can't come in. Nothing here says whose email it is. */
function problemOf(
  { action, email, name, mentions }: PersonPreview,
  rates: readonly string[],
): ImportReason | null {
  if (action === "no_change") return null;
  if (action === "unavailable") return { code: "email_unavailable" };
  if (action === "invalid" && email) return { code: "email_invalid" };
  if (!mentions.some((m) => m.name)) return { code: "name_missing" };
  if (nameProblem(name)) return { code: "too_long", field: "name" };
  // History shows a name to everyone.
  if (holdsEmail(name)) return { code: "name_unusable" };
  if (action === "ambiguous") return { code: "name_ambiguous" };
  if (!rates.every(isRate)) return { code: "rate_invalid" };
  return new Set(rates.map(Number)).size > 1 ? { code: "rates_differ" } : null;
}

const groupAt = (people: readonly PersonPreview[], ref: ImportOrigin) => {
  const key = personKey(ref);
  return people.find((p) =>
    p.mentions.some((m) => personKey(refOf(m)) === key),
  );
};

/** Applies the Admin's merges in order. One that the site has overtaken is dropped, so it is asked again. */
function applyMerges(
  first: PersonPreview[],
  choices: ImportPeopleChoice["merges"],
  rates: ReadonlyMap<string, string>,
) {
  const merges: PeoplePlan["merges"] = [];
  const given = new Map(
    first.map((p) => [
      p,
      p.mentions.flatMap((m) => rates.get(personKey(refOf(m))) ?? []),
    ]),
  );
  let current = first;
  for (const choice of choices) {
    const keep = groupAt(current, choice.keep);
    const other = groupAt(current, choice.other);
    if (!keep || !other) throw new BadMerge();
    const next = mergePeople(current, keep, other);
    if (next === "different_emails") throw new BadMerge();
    if (typeof next === "string") continue;
    merges.push({ keep, other });
    current = next;
    // Whoever gives the name gives the rate, where they have one.
    const kept = given.get(keep) ?? [];
    const merged = groupAt(current, choice.keep);
    if (merged)
      given.set(merged, kept.length > 0 ? kept : (given.get(other) ?? []));
  }
  return { current, merges, given };
}

/** Plans everyone the files name. Each row ends in exactly one outcome. */
export function planPeople(
  { mentions, rates, unread }: PeopleRead,
  site: PeopleSite,
  choices: ImportPeopleChoice["merges"] = [],
) {
  const hum = new Map(site.people.map((p) => [p.id, p.name]));
  const { current, merges, given } = applyMerges(
    previewPeople(mentions, site.people, site.reserved),
    choices,
    rates,
  );
  const outcomes: ImportOutcome[] = [...unread];
  const existing: (string | null)[] = unread.map(() => null);
  const people = current.map((match): PlannedPerson => {
    const own = given.get(match) ?? [];
    const reason = problemOf(match, own);
    const named = match.mentions.some((m) => m.name);
    const outcome = outcomes.length;
    const rate = match.action === "new" && !reason ? (own[0] ?? null) : null;
    outcomes.push({
      ...outcomeOf(match.mentions, reason),
      source_id: match.email,
      name: named ? match.name : (hum.get(match.existing ?? "") ?? ""),
      rate,
      ...(match.action === "no_change" && { result: "no_change" }),
    });
    existing.push(match.existing);
    return {
      match,
      rate,
      outcome,
      importable: !reason,
    };
  });
  return { outcomes, existing, people, merges };
}

/** The person a row names, by the row and never by the name. Throws for a row that was never planned. */
export function plannedPerson(
  { people }: Pick<PeoplePlan, "people">,
  ref: ImportOrigin,
): PlannedPerson {
  const key = personKey(ref);
  const found = people.find(({ match }) =>
    match.mentions.some((m) => personKey(refOf(m)) === key),
  );
  if (!found) throw new Error("no person was planned for this row");
  return found;
}
