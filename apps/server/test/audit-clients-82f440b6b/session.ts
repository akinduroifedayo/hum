// FROZEN TEST FIXTURE: the code clients built from 82f440b6b run, copied from
// packages/session/src/audit.ts and roles.ts at that commit. Never bring it up to
// date: it stands for open tabs and installed phones that can't change.

import type { AuditFilter } from "@hum/session";

export const roles = [
  "Requester",
  "Viewer",
  "Technician",
  "Team lead",
  "Planner",
  "Storekeeper",
  "Supervisor",
  "Manager",
  "Admin",
] as const;
type Role = (typeof roles)[number];

export function isRole(value: string): value is Role {
  return (roles as readonly string[]).includes(value);
}

export const auditKinds = [
  "Assets",
  "Locations",
  "Asset types",
  "Sites",
  "People and roles",
  "Flags",
  "Work orders",
  "Documents",
  "Comments",
  "Conflicts and review",
  "Readings",
  "Parts",
  "Settings",
] as const;
type AuditKind = (typeof auditKinds)[number];

export const auditSources = [
  "Person",
  "Import",
  "Sensor feed",
  "Agent",
  "Hum",
] as const;

export const auditTables = [
  "asset",
  "meter_reading",
  "location",
  "asset_type",
  "site",
  "person",
  "equipment_flag",
  "work_order",
  "request",
  "part",
  "vendor",
  "organisation",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILTER_KEYS: ReadonlySet<string> = new Set([
  "q",
  "actor",
  "record",
  "table",
  "kind",
  "source",
  "from",
  "to",
  "activity",
  "cursor",
]);

function isDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function parseAuditFilter(value: unknown): AuditFilter | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const input = value as Record<string, unknown>;
  const filter: AuditFilter = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!FILTER_KEYS.has(key)) return null;
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw !== "string" || raw.length > 200 || raw.includes("\0"))
      return null;
    switch (key) {
      case "q": {
        const q = raw.trim();
        if (q.length >= 2) filter.q = q;
        break;
      }
      case "actor":
      case "record":
        if (!UUID.test(raw)) return null;
        filter[key] = raw.toLowerCase();
        break;
      case "table":
        if (raw !== "pm" && !(auditTables as readonly string[]).includes(raw))
          return null;
        filter.table = raw as NonNullable<AuditFilter["table"]>;
        break;
      case "kind":
        if (!(auditKinds as readonly string[]).includes(raw)) return null;
        filter.kind = raw as AuditKind;
        break;
      case "source": {
        const picked = raw.split(",").map((s) => s.trim());
        if (
          picked.some((s) => !(auditSources as readonly string[]).includes(s))
        )
          return null;
        filter.source = [...new Set(picked)].join(",");
        break;
      }
      case "from":
      case "to":
        if (!isDay(raw)) return null;
        filter[key] = raw;
        break;
      case "activity":
        filter.activity = raw;
        break;
      case "cursor":
        filter.cursor = raw;
        break;
    }
  }
  if (filter.table && !filter.record) return null;
  return filter;
}
