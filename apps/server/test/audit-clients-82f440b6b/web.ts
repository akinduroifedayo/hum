// FROZEN TEST FIXTURE: the code clients built from 82f440b6b run, copied from
// apps/web/src/audit-api.ts at that commit. Never bring it up to
// date: it stands for open tabs and installed phones that can't change.

import type {
  AuditEntryView,
  AuditExport,
  AuditField,
  AuditNameplateMark,
  AuditPage,
} from "@hum/session";
import {
  auditKinds,
  auditSources,
  isRole,
  parseAuditFilter,
} from "./session.ts";

function fail(what: string): never {
  throw new Error(`audit: bad ${what}`);
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(what);
  return value as Record<string, unknown>;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string") fail(what);
  return value;
}

function textOrNull(value: unknown, what: string): string | null {
  return value === null || value === undefined ? null : text(value, what);
}

function count(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    fail(what);
  return value;
}

function member<T extends string>(
  values: readonly T[],
  value: unknown,
  what: string,
): T {
  if (
    typeof value !== "string" ||
    !(values as readonly string[]).includes(value)
  )
    fail(what);
  return value as T;
}

const nameplateMarks = [
  "confirmed",
  "edited",
  "cleared",
  "typed",
  "also",
] as const satisfies readonly AuditNameplateMark[];

function parseField(value: unknown): AuditField {
  const field = record(value, "field");
  const mark = field.nameplate;
  return {
    name: text(field.name, "name"),
    before: textOrNull(field.before, "before"),
    after: textOrNull(field.after, "after"),
    ...(typeof mark === "string" &&
    (nameplateMarks as readonly string[]).includes(mark)
      ? { nameplate: mark as AuditNameplateMark }
      : {}),
  };
}

export function parseAuditEntry(value: unknown): AuditEntryView {
  const e = record(value, "entry");
  const role = e.actorRole;
  if (!Array.isArray(e.fields)) fail("fields");
  const entry: AuditEntryView = {
    id: text(e.id, "id"),
    table: text(e.table, "table"),
    recordId: text(e.recordId, "recordId"),
    code: textOrNull(e.code, "code"),
    name: text(e.name, "name"),
    kind: member(auditKinds, e.kind, "kind"),
    activityKind: text(e.activityKind, "activityKind"),
    action: text(e.action, "action"),
    fields: e.fields.map(parseField),
    ...(e.created === true ? { created: true } : {}),
    ...(e.clash === true ? { clash: true } : {}),
    ...(e.intervalDismissed === true ? { intervalDismissed: true } : {}),
    actorId: text(e.actorId, "actorId"),
    actorName: text(e.actorName, "actorName"),
    actorRole: typeof role === "string" && isRole(role) ? role : null,
    companyRole: e.companyRole === true,
    companyWide: e.companyWide === true,
    madeAt: text(e.madeAt, "madeAt"),
    receivedAt: text(e.receivedAt, "receivedAt"),
    offline: e.offline === true,
    clockAhead: e.clockAhead === true,
    source: member(auditSources, e.source, "source"),
    reason: textOrNull(e.reason, "reason"),
  };
  if (typeof e.actorEmail === "string") entry.actorEmail = e.actorEmail;
  if (typeof e.proposedBy === "string") entry.proposedBy = e.proposedBy;
  if (
    Array.isArray(e.underGrant) &&
    e.underGrant.every((row) => typeof row === "string")
  )
    entry.underGrant = e.underGrant;
  // Whose code `code` is, so a timer row chips its work order code (#647).
  if (typeof e.codeTable === "string") entry.codeTable = e.codeTable;
  if (typeof e.ai === "object" && e.ai !== null && !Array.isArray(e.ai)) {
    const ai = e.ai as Record<string, unknown>;
    if (typeof ai.line === "string" && typeof ai.summary === "string")
      entry.ai = { line: ai.line, summary: ai.summary };
  }
  if (typeof e.request === "object" && e.request !== null) {
    const r = e.request as Record<string, unknown>;
    const state = r.state;
    if (
      typeof r.id === "string" &&
      typeof r.sentAt === "string" &&
      (state === "approved" || state === "merged" || state === "rejected")
    )
      entry.request = { id: r.id, state, sentAt: r.sentAt };
  }
  return entry;
}

export function parseAuditPage(value: unknown): AuditPage {
  const page = record(value, "page");
  if (!Array.isArray(page.entries)) fail("entries");
  const people = Array.isArray(page.people) ? page.people : [];
  const counts =
    typeof page.activityCounts === "object" && page.activityCounts !== null
      ? (page.activityCounts as Record<string, unknown>)
      : {};
  const activityCounts: Record<string, number> = {};
  for (const [kind, n] of Object.entries(counts))
    if (typeof n === "number" && Number.isInteger(n) && n >= 0)
      activityCounts[kind] = n;
  return {
    entries: page.entries.map(parseAuditEntry),
    total: count(page.total, "total"),
    nextCursor: textOrNull(page.nextCursor, "nextCursor"),
    timeZone: text(page.timeZone, "timeZone"),
    people: people.map((p) => {
      const person = record(p, "person");
      return {
        id: text(person.id, "id"),
        name: text(person.name, "name"),
      };
    }),
    activityCounts,
  };
}

const exportStates = ["preparing", "ready", "failed", "expired"] as const;

export function parseAuditExport(value: unknown): AuditExport {
  const job = record(value, "export");
  const filter = parseAuditFilter(job.filter);
  return {
    state: member(exportStates, job.state, "state"),
    id: text(job.id, "id"),
    count: count(job.count, "count"),
    startedAt: text(job.startedAt, "startedAt"),
    finishedAt: textOrNull(job.finishedAt, "finishedAt"),
    ...(filter ? { filter } : {}),
  };
}

/** `whoText` and `whoLine` from apps/web/src/audit/AuditEntry.tsx and audit-model.ts, their catalog words in place. */
export function whoText(entry: AuditEntryView): string {
  if (entry.source === "Hum") return "Hum";
  if (entry.source !== "Person") return `${entry.source} · ${entry.actorName}`;
  const role = entry.actorRole;
  return role
    ? `${entry.actorName}, ${role}${entry.companyRole ? ", company role" : ""}`
    : entry.actorName;
}
