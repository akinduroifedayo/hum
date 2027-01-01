import type { DeviceStore } from "@hum/sync/device";
import { filterKey, type Trail } from "./model.ts";
import type { AuditFilter } from "./types.ts";

const anyKind = (key: string): string =>
  key
    .split("&")
    .filter((part) => !part.startsWith("activity="))
    .join("&");

/** One key for a record's Activity, whatever Kind is picked. */
export function recordKey(filter: AuditFilter): string {
  return anyKind(filterKey(filter));
}

/**
 * Who is looking and with what access: the server, the person, the site and
 * the roles they hold there. Any change in it empties the memory.
 */
export interface AuditScope {
  server: string;
  personId: string;
  siteId: string;
  /** The person's roles here, company role included, as one stable string. */
  access: string;
}

export function scopeKey(scope: AuditScope): string {
  return JSON.stringify([
    scope.server,
    scope.personId,
    scope.siteId,
    scope.access,
  ]);
}

/** The access part of a scope: company role, then roles at the site, sorted. */
export function accessKey(
  companyRole: string | null,
  rolesHere: readonly string[],
): string {
  return `${companyRole ?? "-"}|${[...rolesHere].sort().join(",")}`;
}

/** The person's own store, which keeps a refusal past this session (#1701). */
export type RefusalMarks = Pick<
  DeviceStore,
  "refuseRecord" | "confirmRecord" | "isRefusedRecord"
>;

/** Enough recent filter sets to step back through, small enough to forget fast. */
const KEEP = 24;

/** One person's site, whatever roles they hold there. */
const placeKey = ({ server, personId, siteId }: AuditScope): string =>
  JSON.stringify([server, personId, siteId]);
const recordAt = (scope: AuditScope, record: AuditFilter): string =>
  `${placeKey(scope)} ${recordKey(record)}`;

/** The store holds it in memory first, so a failed write only ends with the app. */
function mark(
  marks: RefusalMarks | undefined,
  as: "refuseRecord" | "confirmRecord",
  { siteId }: AuditScope,
  { table, record }: AuditFilter,
): void {
  if (!marks || !table || !record) return;
  try {
    marks[as](siteId, table, record);
  } catch (error) {
    console.error("could not save whether a record is available:", error);
  }
}

/**
 * The audit answers this phone has had, for showing with no connection.
 * Held in memory only, never written to disk, and only for one scope at a
 * time: another person, site or set of roles finds it empty, so entries
 * a person could once see never outlive their access (#74).
 *
 * What Hum said about whether a record is there is kept apart (#1701), by
 * the order it was asked. A refusal is a boundary for good: nothing asked for
 * before it is used again, wherever the person has been since. It holds the
 * record back until an answer to a later ask, and only ever hides. Where the
 * person's store is given, it holds the refusal, so it outlives this memory;
 * orders are only this process's, as no ask outlives it.
 */
export class AuditMemory {
  private scope: string | null = null;
  private place: string | null = null;
  private readonly trails = new Map<string, { trail: Trail; asked: number }>();
  private readonly records = new Map<
    string,
    {
      /** The last ask before the record was last refused. */
      refused: number;
      /** The newest ask Hum answered with its Activity. */
      confirmed: number;
      /** The store holds the refusal, and a pull may end it there. */
      kept?: boolean;
    }
  >();
  private asked = 0;
  /** The last ask before signing out. */
  private ended = 0;
  private changes = 0;
  private readonly listeners = new Set<() => void>();

  private enter(scope: AuditScope): void {
    const key = scopeKey(scope);
    if (key === this.scope) return;
    this.trails.clear();
    this.scope = key;
    this.place = placeKey(scope);
  }

  private of(scope: AuditScope, record: AuditFilter) {
    return (
      this.records.get(recordAt(scope, record)) ?? {
        refused: 0,
        confirmed: 0,
        kept: false,
      }
    );
  }

  private changed(): void {
    this.changes += 1;
    for (const listener of this.listeners) listener();
  }

  /** Redraws what shows a record when what Hum said about one changes. */
  readonly listen = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly version = () => this.changes;

  /** Numbers a request as it starts. */
  ask(): number {
    this.asked += 1;
    return this.asked;
  }

  /** The person signed out since: the answer is no one's. */
  isOver(ask: number): boolean {
    return ask <= this.ended;
  }

  /** From before the record was refused, or before someone signed out. */
  isRefused(scope: AuditScope, record: AuditFilter, ask: number): boolean {
    return this.isOver(ask) || ask <= this.of(scope, record).refused;
  }

  read(scope: AuditScope, key: string): Trail | null {
    this.enter(scope);
    return this.trails.get(key)?.trail ?? null;
  }

  /** Keeps an answer, unless this filter set has one to a later ask. */
  write(scope: AuditScope, trail: Trail, ask = this.ask()): void {
    if (this.isOver(ask)) return;
    this.enter(scope);
    if ((this.trails.get(trail.key)?.asked ?? 0) > ask) return;
    this.trails.delete(trail.key);
    this.trails.set(trail.key, { trail, asked: ask });
    while (this.trails.size > KEEP) {
      const oldest = this.trails.keys().next().value;
      if (oldest === undefined) break;
      this.trails.delete(oldest);
    }
  }

  /** The server refused this filter set: nothing of it stays. */
  forget(scope: AuditScope, key: string): void {
    this.enter(scope);
    this.trails.delete(key);
  }

  /**
   * Hum said the record isn't available: every Kind held for it goes. False
   * when a later ask has been answered since, so it is old news.
   */
  refuse(
    scope: AuditScope,
    record: AuditFilter,
    ask: number,
    marks?: RefusalMarks,
  ): boolean {
    const now = this.of(scope, record);
    if (this.isRefused(scope, record, ask) || ask < now.confirmed) return false;
    // Before anything redraws, so ending the app in between can't lose it.
    mark(marks, "refuseRecord", scope, record);
    this.records.set(recordAt(scope, record), {
      ...now,
      refused: this.asked,
      kept: marks !== undefined,
    });
    // Another site's trails aren't this record's, and stay as they are.
    if (placeKey(scope) === this.place) {
      const of = recordKey(record);
      for (const key of [...this.trails.keys()])
        if (anyKind(key) === of) this.trails.delete(key);
    }
    this.changed();
    return true;
  }

  /** Hum gave the record's Activity. False when a refusal or a later answer passed it. */
  confirm(
    scope: AuditScope,
    record: AuditFilter,
    ask: number,
    marks?: RefusalMarks,
  ): boolean {
    const now = this.of(scope, record);
    if (this.isRefused(scope, record, ask) || ask < now.confirmed) return false;
    const was = this.isGone(scope, record, marks);
    mark(marks, "confirmRecord", scope, record);
    this.records.set(recordAt(scope, record), { ...now, confirmed: ask });
    if (was) this.changed();
    return true;
  }

  isGone(
    scope: AuditScope,
    record: AuditFilter,
    marks?: RefusalMarks,
  ): boolean {
    const { refused, confirmed, kept } = this.of(scope, record);
    if (marks && record.table && record.record && (kept || refused === 0))
      return marks.isRefusedRecord(scope.siteId, record.table, record.record);
    return refused > 0 && confirmed <= refused;
  }

  /** Signed out: nothing stays, and nothing still on its way counts. */
  clear(): void {
    this.trails.clear();
    this.records.clear();
    this.scope = null;
    this.place = null;
    this.ended = this.asked;
    this.changed();
  }

  get size(): number {
    return this.trails.size;
  }
}

/** The one memory the app uses; signing out clears it. */
export const auditMemory = new AuditMemory();
