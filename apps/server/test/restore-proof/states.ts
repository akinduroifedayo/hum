import {
  makesNotification,
  NOTIFICATION_EVENTS,
  type NotificationKind,
} from "@hum/session";
import pg from "pg";
import { EXPORT_RECORDS } from "../../src/full-export-records.ts";

// Which record types and which allowed values the invented plant stores
// (#1507). The database says what it allows; `unstored.ts` holds the lists.

export interface AllowedList {
  table: string;
  /** The column, or a key of a JSON column. */
  column: string;
  key: string | null;
  values: string[];
  /** False for a value a CHECK only names, which is no list by itself. */
  own: boolean;
}

const nameOf = ({ table, column, key }: AllowedList) =>
  `${table}.${column}${key ? `.${key}` : ""}`;

/** A column, or a JSON column's key, that is not a function's argument. */
const COLUMN = String.raw`(?<![a-z_0-9]\(?)(?:COALESCE\()?\(?([a-z_]+)(?: ->> '([a-z_]+)')?\)?(?:, ''\))?`;
const LIST = String.raw`(?: = ANY \(+| <> ALL \(+| <@ \(?)ARRAY\[('[^\]]*)\]`;

/** The values one CHECK names for each column it tests. */
export function allowedBy(table: string, check: string): AllowedList[] {
  const plain = check.replaceAll(/::[a-z]+(?:\[\])?/g, "");
  const lists = [...plain.matchAll(new RegExp(COLUMN + LIST, "g"))];
  if (lists.length !== plain.split("ARRAY['").length - 1)
    throw new Error(`${table}: the state guard can't read ${check}`);
  // `column = 'x'` is one more value of a listed column, or a list by itself
  // when the CHECK says nothing else.
  const equals = new RegExp(`${COLUMN} = ('[^']*')`, "g");
  const alone = /^CHECK [ ()OR]*$/.test(plain.replaceAll(equals, ""));
  return [
    ...lists.map((match) => ({ match, own: true })),
    ...[...plain.matchAll(equals)].map((match) => ({ match, own: alone })),
  ].map(({ match: [, column = "", key = null, values = ""], own }) => ({
    table,
    column,
    key,
    own,
    values: [...values.matchAll(/'([^']*)'/g)].map(([, value]) => value ?? ""),
  }));
}

const emailed = ["invite", "password_reset", "report_schedule", "full_export"];
const requesterTold = ["request_decided", "requester_message"];
const events = Object.keys(NOTIFICATION_EVENTS) as NotificationKind[];
// The registry keeps `approval_waiting` as a queue event, and the sender still
// writes it as the notice of an approval asked for or handed on (#1481).
const notices = events.filter(
  (kind) => makesNotification(kind) || kind === "approval_waiting",
);

// A switch-off goes directly to Admins, without raising another event.
const inbox = [...notices, "webhook_switched_off"];

/** Kinds with no CHECK: the server's own registry limits them. */
const IN_CODE: AllowedList[] = [
  // The due-work sweep leaves its own mark beside the registry's kinds.
  { table: "hum_event", values: [...events, "work_due_sweep"] },
  { table: "notification", values: inbox },
  {
    table: "mail_delivery",
    values: [...emailed, ...requesterTold, ...inbox],
  },
].map(({ table, values }) => ({
  table,
  column: table === "mail_delivery" ? "event" : "kind",
  key: null,
  values,
  own: true,
}));

/** Every list of values an exported table is held to, one for each column. */
export async function allowedLists(db: pg.Pool): Promise<AllowedList[]> {
  const exported = [Object.keys(EXPORT_RECORDS)];
  const checks = await db.query<{ table: string; check: string }>(
    `SELECT conrelid::regclass::text AS table, pg_get_constraintdef(oid) AS check
     FROM pg_constraint WHERE contype = 'c' AND conrelid::regclass::text = ANY($1)`,
    exported,
  );
  const enums = await db.query<{
    table: string;
    column: string;
    values: string[];
  }>(
    `SELECT a.attrelid::regclass::text AS table, a.attname AS column,
       array_agg(e.enumlabel::text) AS values
     FROM pg_attribute a JOIN pg_enum e ON e.enumtypid = a.atttypid
     WHERE a.attrelid::regclass::text = ANY($1) GROUP BY 1, 2`,
    exported,
  );
  return merged([
    ...checks.rows.flatMap(({ table, check }) => allowedBy(table, check)),
    ...enums.rows.map((row) => ({ ...row, key: null, own: true })),
    ...IN_CODE,
  ]);
}

/** One list for each column, with every value any of `lists` has for it. */
function merged(lists: readonly AllowedList[]): AllowedList[] {
  const byColumn = new Map<string, AllowedList>();
  for (const list of lists) {
    const known = byColumn.get(nameOf(list));
    byColumn.set(nameOf(list), {
      ...list,
      own: list.own || known?.own === true,
      values: [...new Set([...(known?.values ?? []), ...list.values])],
    });
  }
  return [...byColumn.values()].filter(({ own }) => own);
}

export const statesOf = (lists: readonly AllowedList[]): string[] =>
  lists.flatMap((list) => list.values.map((v) => `${nameOf(list)}=${v}`));

/** How many records of the plant hold each value of those columns. */
export async function storedStates(
  db: pg.Pool,
  lists: readonly AllowedList[],
): Promise<Map<string, number>> {
  const { rows } = await db.query<{ state: string; records: number }>(
    lists
      .map((list) => {
        const column = pg.escapeIdentifier(list.column);
        const value = list.key
          ? `${column} ->> ${pg.escapeLiteral(list.key)}`
          : `unnest(CASE WHEN pg_typeof(${column}) = 'text[]'::regtype
               THEN ${column}::text::text[] ELSE ARRAY[${column}::text] END)`;
        return `SELECT ${pg.escapeLiteral(nameOf(list))} || '=' || value AS state,
            count(*)::int AS records
          FROM (SELECT ${value} AS value FROM ${pg.escapeIdentifier(list.table)}) AS held
          WHERE value IS NOT NULL GROUP BY 1`;
      })
      .join(" UNION ALL "),
  );
  return new Map(rows.map(({ state, records }) => [state, records]));
}

/** The exported record types the plant has none of. */
export async function missingTypes(
  db: pg.Pool,
  types: readonly string[] = Object.keys(EXPORT_RECORDS),
): Promise<string[]> {
  const { rows } = await db.query<{ type: string }>(
    types
      .map(
        (type) => `SELECT ${pg.escapeLiteral(type)} AS type
          WHERE NOT EXISTS (SELECT FROM ${pg.escapeIdentifier(type)})`,
      )
      .join(" UNION ALL "),
  );
  return rows.map(({ type }) => type).sort();
}

/**
 * What is wrong with the list of things the plant doesn't store. It must name
 * each of `wanted` that isn't `stored`, and nothing else.
 */
export function listProblems(
  wanted: readonly string[],
  stored: Iterable<string>,
  listed: readonly string[],
): string[] {
  const [all, held, named] = [
    new Set(wanted),
    new Set(stored),
    new Set(listed),
  ];
  return [
    ...wanted
      .filter((name) => !held.has(name) && !named.has(name))
      .map((name) => `${name}: the plant stores none, and no list says why`),
    ...listed
      .filter((name) => held.has(name))
      .map((name) => `${name}: stored now, so take it off the list`),
    ...listed
      .filter((name) => !all.has(name))
      .map((name) => `${name}: listed, but Hum has no such thing`),
    ...[...held]
      .filter((name) => !all.has(name))
      .map((name) => `${name}: stored, but not a value Hum allows`),
  ].sort();
}
