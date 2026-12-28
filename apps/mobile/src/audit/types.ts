import {
  type AuditEntryView,
  type AuditExport,
  type AuditField,
  type AuditPage,
  auditKinds,
  auditSources,
  nameByOf,
  parseAuditFilter,
  roles,
  wordsByOf,
} from "@hum/session";

/** The audit trail's wire shapes (#74) come from `@hum/session`, shared with the server. */
export {
  type AuditEntryView,
  type AuditExport,
  type AuditField,
  type AuditFilter,
  type AuditKind,
  type AuditPage,
  type AuditSource,
  type AuditTable,
  auditActivityKinds,
  auditKinds,
  auditSources,
} from "@hum/session";

/**
 * A refusal as the phone reads it: the server's code, and with
 * `export_running` the export already under way.
 */
export interface AuditError {
  error: string;
  export?: AuditExport;
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`${path} is not an object`);
  return value as Record<string, unknown>;
}

function str(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new Error(`${path}.${key} is not text`);
  return v;
}

function strOrNull(
  o: Record<string, unknown>,
  key: string,
  path: string,
): string | null {
  const v = o[key];
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new Error(`${path}.${key} is not text`);
  return v;
}

function num(o: Record<string, unknown>, key: string, path: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error(`${path}.${key} is not a number`);
  return v;
}

function bool(o: Record<string, unknown>, key: string): boolean {
  return o[key] === true;
}

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown,
  path: string,
): T {
  if (typeof value === "string" && (list as readonly string[]).includes(value))
    return value as T;
  throw new Error(`${path} is not one of ${list.join(", ")}`);
}

function parseField(value: unknown, path: string): AuditField {
  const o = object(value, path);
  const mark = o.nameplate;
  const before_by = wordsByOf(o.before_by);
  const after_by = wordsByOf(o.after_by);
  return {
    ...(o.format === "code" ? { format: "code" } : {}),
    ...(mark === "confirmed" ||
    mark === "edited" ||
    mark === "cleared" ||
    mark === "typed" ||
    mark === "also"
      ? { nameplate: mark }
      : {}),
    name: str(o, "name", path),
    before: strOrNull(o, "before", path),
    after: strOrNull(o, "after", path),
    ...(before_by && { before_by }),
    ...(after_by && { after_by }),
  };
}

export function parseAuditEntry(
  value: unknown,
  path = "entry",
): AuditEntryView {
  const o = object(value, path);
  const fields = o.fields;
  if (!Array.isArray(fields)) throw new Error(`${path}.fields is not a list`);
  const role = o.actorRole;
  const email = o.actorEmail;
  const ai = o.ai == null ? null : object(o.ai, `${path}.ai`);
  const by = o.sourceBy == null ? null : object(o.sourceBy, `${path}.sourceBy`);
  const request =
    o.request == null ? null : object(o.request, `${path}.request`);
  return {
    id: str(o, "id", path),
    table: str(o, "table", path),
    recordId: str(o, "recordId", path),
    code: strOrNull(o, "code", path),
    name: str(o, "name", path),
    ...nameByOf(o),
    kind: oneOf(auditKinds, o.kind, `${path}.kind`),
    activityKind: str(o, "activityKind", path),
    action: str(o, "action", path),
    fields: fields.map((f, i) => parseField(f, `${path}.fields[${i}]`)),
    ...(o.created === true ? { created: true } : {}),
    ...(o.clash === true ? { clash: true } : {}),
    ...(o.restored === true ? { restored: true } : {}),
    actorId: str(o, "actorId", path),
    actorName: str(o, "actorName", path),
    actorRole:
      role === null || role === undefined
        ? null
        : oneOf(roles, role, `${path}.actorRole`),
    companyRole: bool(o, "companyRole"),
    ...(typeof email === "string" ? { actorEmail: email } : {}),
    ...(typeof o.proposedBy === "string" ? { proposedBy: o.proposedBy } : {}),
    ...(o.proposedByKind === "integration"
      ? { proposedByKind: o.proposedByKind }
      : {}),
    ...(by
      ? {
          sourceBy: {
            name: str(by, "name", `${path}.sourceBy`),
            role:
              by.role == null
                ? null
                : oneOf(roles, by.role, `${path}.sourceBy.role`),
            company: bool(by, "company"),
          },
        }
      : {}),
    ...(Array.isArray(o.underGrant) &&
    o.underGrant.every((row) => typeof row === "string")
      ? { underGrant: o.underGrant }
      : {}),
    companyWide: bool(o, "companyWide"),
    madeAt: str(o, "madeAt", path),
    receivedAt: str(o, "receivedAt", path),
    offline: bool(o, "offline"),
    clockAhead: bool(o, "clockAhead"),
    source: oneOf(auditSources, o.source, `${path}.source`),
    reason: strOrNull(o, "reason", path),
    ...(ai
      ? {
          ai: {
            line: str(ai, "line", `${path}.ai`),
            summary: str(ai, "summary", `${path}.ai`),
          },
        }
      : {}),
    // A decided request on its asset's Activity (#764): plain text on phones.
    ...(request
      ? {
          request: {
            id: str(request, "id", `${path}.request`),
            state: oneOf(
              ["approved", "merged", "rejected"] as const,
              request.state,
              `${path}.request.state`,
            ),
            sentAt: str(request, "sentAt", `${path}.request`),
          },
        }
      : {}),
  };
}

export function parseAuditPage(body: unknown): AuditPage {
  const o = object(body, "page");
  const entries = o.entries;
  const people = o.people;
  const counts = o.activityCounts;
  if (!Array.isArray(entries)) throw new Error("page.entries is not a list");
  if (!Array.isArray(people)) throw new Error("page.people is not a list");
  const activityCounts: Record<string, number> = {};
  if (counts !== undefined && counts !== null)
    for (const [k, v] of Object.entries(object(counts, "page.activityCounts")))
      if (typeof v === "number") activityCounts[k] = v;
  return {
    entries: entries.map((e, i) => parseAuditEntry(e, `page.entries[${i}]`)),
    total: num(o, "total", "page"),
    nextCursor: strOrNull(o, "nextCursor", "page"),
    timeZone: str(o, "timeZone", "page"),
    people: people.map((p, i) => {
      const person = object(p, `page.people[${i}]`);
      return {
        id: str(person, "id", `page.people[${i}]`),
        name: str(person, "name", `page.people[${i}]`),
      };
    }),
    activityCounts,
  };
}

const exportStates = ["preparing", "ready", "failed", "expired"] as const;

export function parseAuditExport(body: unknown): AuditExport {
  const o = object(body, "export");
  const filter = parseAuditFilter(o.filter);
  return {
    state: oneOf(exportStates, o.state, "export.state"),
    id: str(o, "id", "export"),
    count: num(o, "count", "export"),
    startedAt: str(o, "startedAt", "export"),
    finishedAt: strOrNull(o, "finishedAt", "export"),
    ...(filter ? { filter } : {}),
  };
}

/** `null` is the server saying this person has no export job. */
export function parseLatestExport(body: unknown): AuditExport | null {
  return body === null || body === undefined ? null : parseAuditExport(body);
}

export function parseAuditError(body: unknown): AuditError | null {
  if (
    typeof body !== "object" ||
    body === null ||
    !("error" in body) ||
    typeof body.error !== "string"
  )
    return null;
  let running: AuditExport | undefined;
  try {
    running = "export" in body ? parseAuditExport(body.export) : undefined;
  } catch {
    running = undefined;
  }
  return running
    ? { error: body.error, export: running }
    : { error: body.error };
}
