import { t } from "@hum/i18n/web";
import {
  AUDIT_SOURCES_HEADER,
  type AuditEntryView,
  type AuditExport,
  type AuditField,
  type AuditFilter,
  type AuditNameplateMark,
  type AuditPage,
  auditKinds,
  auditSources,
  isRole,
  nameByOf,
  parseAuditFilter,
  wordsByOf,
} from "@hum/session";
import * as api from "./api-call.ts";

export type {
  AuditEntryView,
  AuditExport,
  AuditField,
  AuditFilter,
  AuditKind,
  AuditPage,
  AuditSource,
  AuditTable,
} from "@hum/session";
export { auditKinds, auditSources, auditTables } from "@hum/session";

export interface AuditError {
  error: string;
}

export type AuditFailure = api.Failure<AuditError>;
export type AuditResult<T> = api.Result<T, AuditError>;

/** A CSV the browser saves: named by the server, `hum-audit.csv` otherwise. */
export interface AuditFile {
  blob: Blob;
  name: string;
}

export type ExportStarted =
  | { kind: "file"; file: AuditFile }
  | { kind: "job"; job: AuditExport };

export interface AuditApi {
  /** One page of 50, newest first. `automatic` when no person asks, so it tells them nothing. */
  page(
    siteId: string,
    filter: AuditFilter,
    automatic?: boolean,
  ): Promise<AuditResult<AuditPage>>;
  /** At or under the background threshold the file comes back at once. */
  startExport(
    siteId: string,
    filter: AuditFilter,
  ): Promise<AuditResult<ExportStarted>>;
  /** The signed-in person's latest export at this site, or null. */
  latestExport(siteId: string): Promise<AuditResult<AuditExport | null>>;
  download(siteId: string, id: string): Promise<AuditResult<AuditFile>>;
}

export function parseAuditError(body: unknown): AuditError | null {
  if (typeof body !== "object" || body === null) return null;
  const { error } = body as Record<string, unknown>;
  return typeof error === "string" ? { error } : null;
}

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
  const beforeBy = wordsByOf(field.before_by);
  const afterBy = wordsByOf(field.after_by);
  return {
    name: text(field.name, t("web.audit-api.parseField.name")),
    before: textOrNull(field.before, t("web.audit-api.parseField.before")),
    after: textOrNull(field.after, t("web.audit-api.parseField.after")),
    ...(typeof mark === "string" &&
    (nameplateMarks as readonly string[]).includes(mark)
      ? { nameplate: mark as AuditNameplateMark }
      : {}),
    ...(field.program === "integration" ? { program: field.program } : {}),
    ...(beforeBy ? { before_by: beforeBy } : {}),
    ...(afterBy ? { after_by: afterBy } : {}),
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
    ...nameByOf(e),
    kind: member(auditKinds, e.kind, "kind"),
    activityKind: text(e.activityKind, "activityKind"),
    action: text(e.action, "action"),
    fields: e.fields.map(parseField),
    ...(e.created === true ? { created: true } : {}),
    ...(e.clash === true ? { clash: true } : {}),
    ...(e.intervalDismissed === true ? { intervalDismissed: true } : {}),
    ...(e.restored === true ? { restored: true } : {}),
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
  if (e.proposedByKind === "integration")
    entry.proposedByKind = e.proposedByKind;
  if (typeof e.sourceBy === "object" && e.sourceBy !== null) {
    const by = e.sourceBy as Record<string, unknown>;
    entry.sourceBy = {
      name: text(by.name, "sourceBy.name"),
      role: typeof by.role === "string" && isRole(by.role) ? by.role : null,
      company: by.company === true,
    };
  }
  if (typeof e.ruleId === "string") entry.ruleId = e.ruleId;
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
        id: text(person.id, t("web.audit-api.parseAuditPage.people.id")),
        name: text(person.name, t("web.audit-api.parseAuditPage.people.name")),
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
    state: member(
      exportStates,
      job.state,
      t("web.audit-api.parseAuditExport.state"),
    ),
    id: text(job.id, t("web.audit-api.parseAuditExport.id")),
    count: count(job.count, t("web.audit-api.parseAuditExport.count")),
    startedAt: text(
      job.startedAt,
      t("web.audit-api.parseAuditExport.startedAt"),
    ),
    finishedAt: textOrNull(
      job.finishedAt,
      t("web.audit-api.parseAuditExport.finishedAt"),
    ),
    ...(filter ? { filter } : {}),
  };
}

const filterOrder = [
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
] as const satisfies readonly (keyof AuditFilter)[];

/** `?kind=Assets&from=…` in a fixed order, empty values left out. */
export function auditQuery(filter: AuditFilter): string {
  const params = new URLSearchParams();
  for (const key of filterOrder) {
    const value = filter[key];
    if (value !== undefined && value !== "") params.set(key, value);
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/** The export takes the site filters only: never a cursor or a record Activity kind. */
export function exportBody(filter: AuditFilter): AuditFilter {
  const { cursor: _cursor, activity: _activity, ...rest } = filter;
  return rest;
}

function fileName(res: Response): string {
  const header = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(header);
  const name = match?.[1]?.trim();
  return name && /^[\w.-]+\.csv$/i.test(name) ? name : "hum-audit.csv";
}

const isCsv = (res: Response) =>
  (res.headers.get("content-type") ?? "").toLowerCase().startsWith("text/csv");

function namingSources(fetchImpl: api.Fetch): api.Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(AUDIT_SOURCES_HEADER, auditSources.join(","));
    return fetchImpl(input, { ...init, headers });
  };
}

export function createAuditApi(net: api.Fetch = api.humFetch): AuditApi {
  const fetchImpl = namingSources(net);
  const call = api.createCaller(fetchImpl, parseAuditError);
  const callAgain = api.createCaller(
    api.automaticReads(fetchImpl),
    parseAuditError,
  );
  const sitePath = (siteId: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/audit`;

  // Exports answer a file or JSON, so they read the response themselves.
  async function send(
    path: string,
    init: RequestInit,
  ): Promise<AuditResult<Response>> {
    let res: Response;
    try {
      res = await fetchImpl(path, {
        credentials: "same-origin",
        cache: "no-store",
        ...init,
      });
    } catch {
      return { ok: false, error: { error: "no_connection" } };
    }
    if (res.ok) return { ok: true, value: res };
    const body: unknown = await res.json().catch(() => undefined);
    return {
      ok: false,
      error: parseAuditError(body) ?? {
        error: "server_error",
        status: res.status,
      },
    };
  }

  async function readFile(res: Response): Promise<AuditResult<AuditFile>> {
    try {
      return {
        ok: true,
        value: { blob: await res.blob(), name: fileName(res) },
      };
    } catch {
      return { ok: false, error: { error: "no_connection" } };
    }
  }

  return {
    page: (siteId, filter, automatic = false) =>
      (automatic ? callAgain : call)(
        `${sitePath(siteId)}${auditQuery(filter)}`,
        { method: "GET" },
        parseAuditPage,
      ),
    async startExport(siteId, filter) {
      const sent = await send(`${sitePath(siteId)}/exports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(exportBody(filter)),
      });
      if (!sent.ok) return sent;
      const res = sent.value;
      if (isCsv(res)) {
        const file = await readFile(res);
        return file.ok
          ? { ok: true, value: { kind: "file", file: file.value } }
          : file;
      }
      try {
        const job = parseAuditExport(await res.json());
        return { ok: true, value: { kind: "job", job } };
      } catch {
        return {
          ok: false,
          error: { error: "server_error", status: res.status },
        };
      }
    },
    latestExport: (siteId) =>
      call(`${sitePath(siteId)}/exports`, { method: "GET" }, (body) =>
        body === null ? null : parseAuditExport(body),
      ),
    async download(siteId, id) {
      const sent = await send(
        `${sitePath(siteId)}/exports/${encodeURIComponent(id)}`,
        { method: "GET" },
      );
      if (!sent.ok) return sent;
      if (!isCsv(sent.value))
        return {
          ok: false,
          error: { error: "server_error", status: sent.value.status },
        };
      return readFile(sent.value);
    },
  };
}
