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

/** Enough recent filter sets to step back through, small enough to forget fast. */
const KEEP = 24;

/**
 * The audit answers this phone has had, for showing with no connection.
 * Held in memory only, never written to disk, and only for one scope at a
 * time: another person, site or set of roles finds it empty, so entries
 * a person could once see never outlive their access (#74).
 */
export class AuditMemory {
  private scope: string | null = null;
  private readonly trails = new Map<string, Trail>();
  /** Records Hum said aren't available, until it gives one of them again. */
  private readonly gone = new Set<string>();

  private enter(scope: AuditScope): void {
    const key = scopeKey(scope);
    if (key === this.scope) return;
    this.trails.clear();
    this.gone.clear();
    this.scope = key;
  }

  read(scope: AuditScope, key: string): Trail | null {
    this.enter(scope);
    return this.trails.get(key) ?? null;
  }

  write(scope: AuditScope, trail: Trail): void {
    this.enter(scope);
    this.trails.delete(trail.key);
    this.trails.set(trail.key, trail);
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

  /** The record isn't available any more: every Kind held for it goes, and it is remembered. */
  forgetRecord(scope: AuditScope, record: AuditFilter): void {
    this.enter(scope);
    const of = recordKey(record);
    for (const key of [...this.trails.keys()])
      if (anyKind(key) === of) this.trails.delete(key);
    this.gone.add(of);
  }

  isGone(scope: AuditScope, record: AuditFilter): boolean {
    this.enter(scope);
    return this.gone.has(recordKey(record));
  }

  /** Hum gave the record's Activity again. */
  isBack(scope: AuditScope, record: AuditFilter): void {
    this.enter(scope);
    this.gone.delete(recordKey(record));
  }

  clear(): void {
    this.trails.clear();
    this.gone.clear();
    this.scope = null;
  }

  get size(): number {
    return this.trails.size;
  }
}

/** The one memory the app uses; signing out clears it. */
export const auditMemory = new AuditMemory();
