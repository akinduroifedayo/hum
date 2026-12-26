import { t } from "@hum/i18n/web";
import type { AgentDetail, AgentRow, PersonRow } from "@hum/session";
import { dateText } from "./audit-model.ts";
import type { OffSince } from "./off-since-restore-api.ts";

/**
 * What a restore left off, as People & roles shows it (#1487, DESIGN.md
 * "Full export and restore").
 */

/** What the open site's lists mark, and the day of the restore there. */
export interface RestoreMarks {
  day: string;
  agents: ReadonlySet<string>;
  invitations: ReadonlySet<string>;
  passwords: ReadonlySet<string>;
}

export const marksOf = (
  off: OffSince | null,
  timeZone: string,
): RestoreMarks | null =>
  off && {
    day: dateText(off.since, timeZone),
    agents: new Set(off.agents),
    invitations: new Set(off.invitations),
    passwords: new Set(off.passwords),
  };

/** `link`: their invite link is off. `password`: they have to set one again. */
export type PersonOff = "link" | "password" | null;

export function personOff(
  marks: RestoreMarks | null,
  person: Pick<PersonRow, "id" | "access">,
): PersonOff {
  // Without a password, everyone reads as invited; anyone else has settled it.
  if (person.access !== "invited") return null;
  if (marks?.invitations.has(person.id)) return "link";
  return marks?.passwords.has(person.id) ? "password" : null;
}

export const agentOff = (marks: RestoreMarks | null, id: string): boolean =>
  marks?.agents.has(id) ?? false;

export const personOffText = (off: "link" | "password", day: string): string =>
  off === "link"
    ? t("web.offSinceRestore.link", { day })
    : t("web.offSinceRestore.password");

export const agentOffText = (day: string): string =>
  t("web.offSinceRestore.agent", { day });

/** The choices a restore adds to the lists' Access filter. */
const RESTORE_FILTERS = ["link_off", "no_password", "agent_off"] as const;
export type RestoreFilter = (typeof RESTORE_FILTERS)[number];

export const isRestoreFilter = (value: string): value is RestoreFilter =>
  RESTORE_FILTERS.some((filter) => filter === value);

const FILTER_LABELS: Record<RestoreFilter, () => string> = {
  link_off: () => t("web.offSinceRestore.filter.link"),
  no_password: () => t("web.offSinceRestore.password"),
  agent_off: () => t("web.offSinceRestore.filter.agent"),
};

type Listed = Pick<PersonRow, "id" | "access"> | Pick<AgentRow, "id">;

function matches(
  filter: RestoreFilter,
  row: Listed,
  marks: RestoreMarks,
): boolean {
  if (filter === "agent_off") return agentOff(marks, row.id);
  return (
    "access" in row &&
    personOff(marks, row) === (filter === "link_off" ? "link" : "password")
  );
}

/** The ones one list offers now: with a match, or chosen already. */
export function restoreFilters(
  list: "people" | "agents",
  rows: readonly Listed[],
  marks: RestoreMarks | null,
  chosen: string,
): { value: RestoreFilter; label: string }[] {
  if (!marks) return [];
  return RESTORE_FILTERS.filter(
    (filter) =>
      (filter === "agent_off") === (list === "agents") &&
      (filter === chosen || rows.some((row) => matches(filter, row, marks))),
  ).map((value) => ({ value, label: FILTER_LABELS[value]() }));
}

/** Which line of the list after a restore opened People & roles. */
export type RestoreLanding = "agents" | "invitations" | "passwords";

const LANDING_FILTER = {
  agents: "agent_off",
  invitations: "link_off",
  passwords: "no_password",
} as const satisfies Record<RestoreLanding, RestoreFilter>;

/** The filter to land on with its first match; null when this site has none. */
export function landingOn(
  landing: RestoreLanding,
  view: { people: readonly Listed[]; agents: readonly Listed[] },
  marks: RestoreMarks | null,
): { filter: RestoreFilter; id: string } | null {
  if (!marks) return null;
  const filter = LANDING_FILTER[landing];
  const rows = landing === "agents" ? view.agents : view.people;
  const first = rows.find((row) => matches(filter, row, marks));
  return first ? { filter, id: first.id } : null;
}

/**
 * Whether the restore, and nobody by choice, made an agent read-only. It does
 * that and turns the keys off at one moment. Hum undoes it with the new key.
 */
export function restoreMadeReadOnly(
  agent: Pick<AgentDetail, "read_only" | "revoked">,
): boolean {
  return !!agent.read_only && agent.read_only.at === agent.revoked?.at;
}
