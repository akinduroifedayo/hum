// The export dialog's People picker (#416; DESIGN.md › Export time sheets:
// People picker). Pure: picks, rows, the field summary and the one winning
// export state, all worked out from the picks and the Period answer held.
import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import { inRoleOrder, type Role, roleName } from "@hum/session";
import { exportsInBackground } from "./audit-model.ts";
import type { PeriodAnswer, PeriodPerson } from "./labour-api.ts";

/** Hum asks for the Period answer this long after the last change. */
export const RECOUNT_DELAY_MS = 300;
/** A search has settled, and its matches are spoken, this long after the last key. */
export const SEARCH_SETTLE_MS = 250;
/** A first load longer than this hands the skeleton over to the long-wait loader. */
export const LONG_WAIT_MS = 2000;

/**
 * How long the skeleton still has before the long-wait loader, for a count
 * asked for at `askedAt`: the 2s runs from the request, never from the picker
 * opening, so People opened 2.5s in shows the loader at once (0).
 */
export function longWaitLeft(askedAt: number, now: number): number {
  return Math.max(0, LONG_WAIT_MS - (now - askedAt));
}

/**
 * One count being asked for. A new one starts each time a count starts, even
 * for the same Period, so nothing recorded for an earlier ask can stand for it.
 */
export type Ask = { readonly key: string };

export function newAsk(key: string): Ask {
  return { key };
}

/** When a request was sent, and for which ask. */
export type Sent = { readonly ask: Ask; readonly at: number };

/** When the live ask's request went out; null before its send or with none. */
export function sentAt(live: Ask | null, sent: Sent | null): number | null {
  return live !== null && sent?.ask === live ? sent.at : null;
}

/** The long-wait loader shows once the live ask's request is 2s old. */
export function longWaitShown(
  live: Ask | null,
  sent: Sent | null,
  now: number,
): boolean {
  const at = sentAt(live, sent);
  return at !== null && longWaitLeft(at, now) === 0;
}

/** `everyone`, or the people picked by id, in pick order. */
export type Picks = "everyone" | readonly string[];

/** The Period answer for the current Period: asked for, failed or held. */
export type AnswerState =
  | { kind: "pending" }
  | { kind: "failed" }
  | { kind: "held"; answer: PeriodAnswer };

/** What the picker remembers about a person, so picked rows keep their words. */
export interface KnownPerson {
  person_id: string;
  name: string;
  guest: boolean;
  roles: readonly Role[];
  access_ended?: boolean;
  email?: string;
}

export interface PickerRow {
  id: string;
  name: string;
  /** The role words or `Access ended`; empty for a guest, who shows the badge. */
  detail: string;
  guest: boolean;
  ended: boolean;
  /** The person's entries in the Period; null until an answer is held. */
  entries: number | null;
  picked: boolean;
}

// Picking: Everyone and named people are never on together, and nothing
// falls back to Everyone on its own.

export function togglePerson(picks: Picks, id: string): string[] {
  if (picks === "everyone") return [id];
  return picks.includes(id)
    ? picks.filter((pick) => pick !== id)
    : [...picks, id];
}

export function toggleEveryone(picks: Picks): Picks {
  return picks === "everyone" ? [] : "everyone";
}

/** N: the site total with Everyone, else the picked people's rows summed. */
export function pickedEntries(
  picks: Picks,
  answer: PeriodAnswer | null,
): number | null {
  if (!answer) return null;
  if (picks === "everyone") return answer.total;
  const picked = new Set(picks);
  return answer.people.reduce(
    (sum, person) =>
      picked.has(person.person_id) ? sum + person.entries : sum,
    0,
  );
}

// The Period answer: keyed by the Period alone, and only the latest counts.

export function periodKey(period: { from: string; to: string }): string {
  return `${period.from}/${period.to}`;
}

/** The answer for `key`; one kept for another Period is never shown. */
export function answerFor(
  kept: { key: string; state: AnswerState } | null,
  key: string,
): AnswerState {
  return kept?.key === key ? kept.state : { kind: "pending" };
}

/**
 * What the dialog keeps once the Period changes: nothing from another
 * Period, so going back to one recounts it instead of reusing its answer.
 */
export function periodChanged(
  kept: { key: string; state: AnswerState } | null,
  key: string,
): { key: string; state: AnswerState } | null {
  return kept?.key === key ? kept : null;
}

export function heldAnswer(state: AnswerState): PeriodAnswer | null {
  return state.kind === "held" ? state.answer : null;
}

// Email search is an Admin's alone. Everything the dialog keeps passes
// through the role at the moment it is kept: an answer asked for as Admin
// that lands after a downgrade keeps no email, and a downgrade drops them.

function withoutEmail<T extends { email?: string | null }>(person: T): T {
  const { email: _email, ...rest } = person;
  return rest as T;
}

/**
 * Remembers who people are, so picked rows keep a name with no answer held;
 * with `admin` false (the role now), no one remembered keeps an email.
 */
export function knownNames(
  kept: ReadonlyMap<string, KnownPerson>,
  people: readonly KnownPerson[],
  admin: boolean,
): Map<string, KnownPerson> {
  const known = new Map(kept);
  for (const person of people) known.set(person.person_id, person);
  return admin
    ? known
    : new Map([...known].map(([id, person]) => [id, withoutEmail(person)]));
}

/** The answer as the dialog may keep it under the role now. */
export function answerToKeep(state: AnswerState, admin: boolean): AnswerState {
  return state.kind === "held" && !admin
    ? {
        kind: "held",
        answer: {
          ...state.answer,
          people: state.answer.people.map(withoutEmail),
        },
      }
    : state;
}

// Rows.

function roleWords(roles: readonly Role[]): string {
  return inRoleOrder([...roles])
    .map(roleName)
    .join(sessionText("session.spoken.separator"));
}

function detailOf(person: KnownPerson, ended: boolean): string {
  if (ended) return t("web.labour.pickerAccessEnded");
  return person.guest ? "" : roleWords(person.roles);
}

function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

function byName(a: PickerRow, b: PickerRow): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * The menu's rows, A–Z. With an answer: its people plus anyone picked who
 * isn't in it (a former worker with no time here). With none: only the
 * picked rows. A search matches name and role, and email for an Admin only;
 * it never changes the picks, and hides the Everyone row.
 */
export function pickerRows({
  answer,
  picks,
  names,
  query,
  admin,
}: {
  answer: PeriodAnswer | null;
  picks: Picks;
  names: ReadonlyMap<string, KnownPerson>;
  query: string;
  admin: boolean;
}): { everyone: boolean; rows: PickerRow[] } {
  const picked = new Set(picks === "everyone" ? [] : picks);
  const rows: PickerRow[] = [];
  const emails = new Map<string, string>();
  const listed = new Set<string>();
  for (const person of answer?.people ?? []) {
    listed.add(person.person_id);
    if (person.email) emails.set(person.person_id, person.email);
    rows.push(personRow(person, person.entries, picked));
  }
  for (const id of picked) {
    if (listed.has(id)) continue;
    const known = names.get(id);
    if (!known) continue;
    if (known.email) emails.set(id, known.email);
    // In an answer that doesn't list them, their access has ended.
    rows.push(
      answer
        ? personRow({ ...known, access_ended: true }, 0, picked)
        : personRow(known, null, picked),
    );
  }
  const term = folded(query.trim());
  const shown = term
    ? rows.filter((row) =>
        [row.name, row.detail, admin ? (emails.get(row.id) ?? "") : ""].some(
          (text) => folded(text).includes(term),
        ),
      )
    : rows;
  return { everyone: term === "", rows: shown.sort(byName) };
}

function personRow(
  person: KnownPerson | PeriodPerson,
  entries: number | null,
  picked: ReadonlySet<string>,
): PickerRow {
  const ended = person.access_ended === true;
  return {
    id: person.person_id,
    name: person.name,
    detail: detailOf(person, ended),
    guest: person.guest && !ended,
    ended,
    entries,
    picked: picked.has(person.person_id),
  };
}

function entriesSpoken(entries: number | null): string {
  return entries === null
    ? t("web.labour.pickerNoCountSpoken")
    : t("web.labour.pickerEntries", {
        count: entries,
        entries: entries.toLocaleString(),
      });
}

/** A row's accessible name; the checkbox carries the checked state. */
export function rowLabel(row: PickerRow): string {
  const detail = row.guest ? t("web.labour.roleGuest") : row.detail;
  return [row.name, detail, entriesSpoken(row.entries)]
    .filter(Boolean)
    .join(sessionText("session.spoken.separator"));
}

export function everyoneLabel(site: string, total: number | null): string {
  return [
    t("web.labour.pickerEveryoneAt", { site }),
    entriesSpoken(total),
  ].join(sessionText("session.spoken.separator"));
}

export function matchesSpoken(count: number): string {
  return t("web.labour.pickerMatches", { count });
}

// The field and the footer.

/**
 * The field's words, longest first: the dialog shows the first that fits on
 * one line, never a clipped name. Its accessible name carries the full state.
 */
export function fieldSummary({
  picks,
  answer,
  names,
  site,
}: {
  picks: Picks;
  answer: PeriodAnswer | null;
  names: ReadonlyMap<string, KnownPerson>;
  site: string;
}): { options: string[]; muted: boolean; label: string } {
  if (picks === "everyone") {
    if (!answer)
      return {
        options: [
          t("web.labour.pickerEveryoneAt", { site }),
          t("web.labour.pickerEveryone"),
        ],
        muted: false,
        label: t("web.labour.pickerFieldEveryoneAt", { site }),
      };
    const count = answer.people.length;
    return {
      options: [
        t("web.labour.everyone", { site, count }),
        t("web.labour.pickerEveryoneShort", { count }),
      ],
      muted: false,
      label: t("web.labour.pickerFieldEveryone", { site, count }),
    };
  }
  if (picks.length === 0)
    return {
      options: [t("web.labour.pickerNobody")],
      muted: true,
      label: t("web.labour.pickerFieldNobody"),
    };
  const people = new Map(names);
  for (const person of answer?.people ?? [])
    people.set(person.person_id, person);
  const named = picks.map((id) => people.get(id)?.name);
  const all = named.every((name) => name !== undefined);
  const count = picks.length;
  const short = t("web.labour.peopleCount", { count });
  const [first, second] = named;
  const options =
    !all || count > 2
      ? [short]
      : count === 1
        ? [first ?? "", short]
        : [
            t("web.labour.pickerTwo", {
              first: first ?? "",
              second: second ?? "",
            }),
            short,
          ];
  return {
    options,
    muted: false,
    label: all
      ? t("web.labour.pickerFieldPicked", {
          count,
          names: named.join(sessionText("session.spoken.separator")),
        })
      : t("web.labour.pickerFieldPickedCount", { count }),
  };
}

export function pickerFooter(picks: Picks): {
  text: string;
  count: number | null;
  clear: boolean;
} {
  if (picks === "everyone")
    return { text: t("web.labour.pickerEveryone"), count: null, clear: false };
  const count = picks.length;
  return { text: t("web.labour.pickerPicked", { count }), count, clear: true };
}

// The primary and the one export message: the first table row that applies.

export interface ExportState {
  /** The DESIGN.md table row that won (2–8; row 1 closes the dialog). */
  row: 2 | 3 | 4 | 5 | 6 | 7 | 8;
  primary: {
    label: string;
    /** N as written in the label, set in mono; null for the pending dash. */
    entries: string | null;
    disabled: boolean;
    hidden: boolean;
    prepare: boolean;
  };
  message: {
    text: string;
    where: "fields" | "people" | "period" | "primary";
    retry: boolean;
    offline: boolean;
    muted: boolean;
  } | null;
  /** What the export view's live region says for this row. */
  spoken: string;
}

export function exportState({
  online,
  periodValid,
  picks,
  answer,
  site,
  locale,
}: {
  online: boolean;
  periodValid: boolean;
  picks: Picks;
  answer: AnswerState;
  site: string;
  locale: string;
}): ExportState {
  const message = (
    text: string,
    where: NonNullable<ExportState["message"]>["where"],
    more: Partial<NonNullable<ExportState["message"]>> = {},
  ) => ({ text, where, retry: false, offline: false, muted: false, ...more });
  const counted = (entries: number, disabled: boolean) => {
    const written = entries.toLocaleString(locale);
    const prepare = exportsInBackground(entries);
    return {
      label: prepare
        ? t("web.labour.exportPrepareEntries", { entries: written })
        : t("web.labour.exportEntries", { count: entries, entries: written }),
      entries: written,
      disabled,
      hidden: false,
      prepare,
    };
  };
  const pending = {
    label: t("web.labour.exportPending"),
    entries: null,
    disabled: true,
    hidden: false,
    prepare: false,
  };
  const at = (
    row: ExportState["row"],
    primary: ExportState["primary"],
    note: ExportState["message"],
  ): ExportState => ({ row, primary, message: note, spoken: note?.text ?? "" });

  if (!online) {
    const note = message(t("web.labour.exportNeedsConnection"), "fields", {
      offline: true,
    });
    return at(2, { ...pending, hidden: true }, note);
  }
  if (picks !== "everyone" && picks.length === 0)
    return at(
      3,
      counted(0, true),
      message(t("web.labour.exportPickOne"), "people"),
    );
  if (!periodValid)
    return at(4, pending, message(t("web.labour.periodInvalid"), "period"));
  if (answer.kind === "pending")
    return at(
      4,
      pending,
      message(t("web.labour.exportCountingNote"), "primary", { muted: true }),
    );
  if (answer.kind === "failed")
    return at(
      5,
      pending,
      message(t("web.labour.exportCountFailed"), "primary", { retry: true }),
    );
  if (!answer.answer.any_entries)
    return at(
      6,
      counted(0, true),
      message(t("web.labour.exportNoTimeYet", { site }), "period"),
    );
  const entries = pickedEntries(picks, answer.answer) ?? 0;
  if (entries === 0)
    return at(
      7,
      counted(0, true),
      message(
        picks === "everyone"
          ? t("web.labour.exportEmptySite", { site })
          : t("web.labour.exportEmptyPeople"),
        "period",
      ),
    );
  const primary = counted(entries, false);
  return {
    row: 8,
    primary,
    message: null,
    spoken: t("web.labour.exportSpokenEntries", {
      count: entries,
      entries: primary.entries ?? "",
    }),
  };
}

// Menu states, wide menu and narrow People view alike.

export type MenuState =
  | "loading"
  | "failed"
  | "offline-held"
  | "offline-none"
  | "ready"
  | "no-match";

export function menuState({
  online,
  answer,
  query,
  shown,
}: {
  online: boolean;
  answer: AnswerState;
  query: string;
  shown: number;
}): MenuState {
  if (!online) return answer.kind === "held" ? "offline-held" : "offline-none";
  if (answer.kind === "pending") return "loading";
  if (answer.kind === "failed") return "failed";
  return query.trim() !== "" && shown === 0 ? "no-match" : "ready";
}

/** The words a menu state speaks once when it appears; none when ready. */
export function menuSpoken(state: MenuState): string {
  switch (state) {
    case "loading":
      return t("web.labour.pickerLoading");
    case "failed":
      return t("web.labour.pickerFailed");
    case "offline-held":
    case "offline-none":
      return t("web.labour.pickerOffline");
    default:
      return "";
  }
}
