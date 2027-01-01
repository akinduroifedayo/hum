import { t } from "@hum/i18n/session";
import { roleName } from "./code-words.ts";
import type { Role } from "./roles.ts";
import type { NameBy, WordsBy } from "./words-by.ts";

/**
 * The audit trail's API shapes (#74, Foundation rule 13). The server builds
 * every entry from `audit_entry`: one access and redaction boundary, so a
 * client never sees a raw row.
 */

/** The `Change` filter's kinds in the foundation. */
// i18n-ignore: audit kind codes stored in records and compared in code; screens show them through a catalog lookup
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
export type AuditKind = (typeof auditKinds)[number];

/**
 * Every entry's source, in the source filter's order. An outside program is
 * an Agent or an Integration by its kind (#1464).
 */
// i18n-ignore: audit source codes stored in records and compared in code; screens show them through a catalog lookup
export const auditSources = [
  "Person",
  "Import",
  "Sensor feed",
  "Agent",
  "Integration",
  "Automation rule",
  "Hum",
] as const;
export type AuditSource = (typeof auditSources)[number];

/**
 * The client's own `auditSources`, sent on every audit call. A client refuses
 * a whole page over one source it doesn't know, so the server sends it only
 * the sources it lists, and any other as its older category.
 */
export const AUDIT_SOURCES_HEADER = "x-hum-audit-sources";

// i18n-ignore: audit source codes compared in code; screens show them through a catalog lookup
const olderSource: Partial<Record<AuditSource, AuditSource>> = {
  Integration: "Agent",
  "Automation rule": "Hum",
};

/** The records an Activity tab can open on. */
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
export type AuditTable = (typeof auditTables)[number];

/**
 * A record's Activity kinds (DESIGN.md, Kind filter on record Activity). A
 * site or the organisation has one kind, and so does a flag.
 */
// i18n-ignore: audit activity codes stored in records and compared in code; screens show them through a catalog lookup
export const auditActivityKinds = {
  asset: [
    "Comments",
    "Field edits",
    "State and moves",
    "Flags",
    "Work",
    "Readings",
    "Documents",
    "Conflicts",
  ],
  meter_reading: ["Readings"],
  location: [
    "Field edits",
    "State and moves",
    "Flags",
    "Work",
    "Documents",
    "Conflicts",
  ],
  asset_type: ["Fields", "Defaults and drawing", "Archive", "Documents"],
  person: ["Roles and access", "Details"],
  site: ["Field edits"],
  organisation: ["Field edits"],
  equipment_flag: ["Flags"],
  work_order: ["Comments", "Work", "Conflicts"],
  request: ["Comments", "Work"],
  part: ["Field edits", "Placements", "Opening balances", "Documents"],
  vendor: ["Field edits"],
} as const satisfies Record<AuditTable, readonly string[]>;

export interface AuditFilter {
  /** Record code or name, from 2 characters. */
  q?: string;
  /** A person id. */
  actor?: string;
  /** A record id. With `table`, this is that record's Activity. */
  record?: string;
  table?: AuditTable | "pm";
  kind?: AuditKind;
  /** Comma-separated `AuditSource` values. */
  source?: string;
  /** Inclusive `YYYY-MM-DD`, in the site's time zone. */
  from?: string;
  to?: string;
  /** One of the record's Activity kinds. */
  activity?: string;
  /** Server-opaque. */
  cursor?: string;
}

/**
 * On an add from a nameplate photo (#178): what became of a field Hum read
 * or tried to, or `also` for a field Hum doesn't read. An edited or cleared
 * field's `before` is what Hum read.
 */
export type AuditNameplateMark =
  | "confirmed"
  | "edited"
  | "cleared"
  | "typed"
  | "also";

export interface AuditField {
  name: string;
  before: string | null;
  after: string | null;
  format?: "code";
  nameplate?: AuditNameplateMark;
  /** Sent only when `after` names an integration (#1464). */
  program?: "integration";
  /** The program whose words `before` or `after` still is (#1475). */
  before_by?: WordsBy;
  after_by?: WordsBy;
}

export interface AuditEntryView extends NameBy {
  id: string;
  table: string;
  recordId: string;
  code: string | null;
  /**
   * The record `code` belongs to, which can differ from `table`: a timer row
   * (work_order_time) carries its work order's code (#647).
   */
  codeTable?: string;
  name: string;
  kind: AuditKind;
  activityKind: string;
  action: string;
  created?: boolean;
  /** The fields describe a dismissed interval proposal's outcome. */
  intervalDismissed?: true;
  /** A restore from a full export. Its one field is the point Hum went back to, not a value it has now. */
  restored?: true;
  /**
   * Two values clashed (#238): the one field holds both side by side,
   * `before` already in Hum and `after` entered. Neither replaced the other.
   */
  clash?: true;
  fields: AuditField[];
  actorId: string;
  /** Who made it. An automation rule's or a named import's is the rule's or the file's name. */
  actorName: string;
  /** The role held when the change was made; null when Hum doesn't know it. */
  actorRole: Role | null;
  companyRole: boolean;
  /** Only for a viewer who may see people's emails (an Admin). */
  actorEmail?: string;
  companyWide: boolean;
  /** When it was made: the device's time for an offline change, never later than `receivedAt`. */
  madeAt: string;
  receivedAt: string;
  offline: boolean;
  /** The device's time was later than when Hum received it, so `madeAt` is `receivedAt`. */
  clockAhead: boolean;
  source: AuditSource;
  /**
   * The person behind an automation rule or a named import, with the role
   * they held (#1464): the rule's author, or who ran the import. Not who
   * made the change.
   */
  sourceBy?: { name: string; role: Role | null; company: boolean };
  /** The automation rule that made it, for a reader who may build rules, while it is on the list (#1494). */
  ruleId?: string;
  reason: string | null;
  /** A work order change confirmed from an agent's proposal: the agent's name (#572). */
  proposedBy?: string;
  /** Sent only when `proposedBy` is an integration (#1464). */
  proposedByKind?: "integration";
  /** A change an agent wrote under grants: each Role table row it used, in words (#573). */
  underGrant?: string[];
  /**
   * An add from a nameplate photo (#178): the AI line (`Hum read 8 fields.
   * Priya confirmed all 8 as read.`) and the ledger's `Hum read 8 ·
   * confirmed 8`.
   */
  ai?: { line: string; summary: string };
  /**
   * A request's decision on its asset's Activity (#764): the request the
   * title opens, its decision and when it was sent.
   */
  request?: {
    id: string;
    state: "approved" | "merged" | "rejected";
    sentAt: string;
  };
}

export const auditDisplayWords = {
  get edited() {
    return t("session.audit.display.edited");
  },
  get priorityGiven() {
    return t("session.audit.display.priorityGiven");
  },
  get finishBy() {
    return t("session.audit.display.finishBy");
  },
  get installedOn() {
    return t("session.audit.display.installedOn");
  },
  get checkpoint() {
    return t("session.audit.display.checkpoint");
  },
  get reasonForSkipping() {
    return t("session.audit.display.reasonForSkipping");
  },
  get step() {
    return t("session.audit.display.step");
  },
  get result() {
    return t("session.audit.display.result");
  },
  get reading() {
    return t("session.audit.display.reading");
  },
  get note() {
    return t("session.audit.display.note");
  },
  get linkedWorkOrder() {
    return t("session.audit.display.linkedWorkOrder");
  },
  get whyNoAction() {
    return t("session.findings.reason");
  },
  get whyWaived() {
    return t("session.findings.waiverReason");
  },
  get temporaryFixReason() {
    return t("session.audit.display.temporaryFixReason");
  },
};

const auditCreatedFields: Partial<
  Record<string, readonly (keyof typeof auditDisplayWords)[]>
> = {
  work_order: ["finishBy", "priorityGiven"],
  checkpoint_result: ["checkpoint", "reasonForSkipping"],
  checklist_result: ["step", "result", "reading", "note"],
  checklist_finding_response: ["step", "linkedWorkOrder", "whyNoAction"],
  checklist_finding_recheck: ["step", "reading", "whyWaived"],
  temporary_fix_record: ["linkedWorkOrder", "temporaryFixReason"],
};

export function auditEntryTitle(entry: AuditEntryView, ledger = false): string {
  if (entry.action !== auditDisplayWords.edited) return entry.action;
  const [field] = entry.fields;
  if (!field) return entry.action;
  if (entry.fields.length === 1)
    return ledger
      ? t("session.audit.auditEntryTitle", { name: field.name })
      : t("session.audit.auditEntryTitle.2", { name: field.name });
  return t("session.audit.auditEntryTitle.3", { length: entry.fields.length });
}

/**
 * `Proposed by Plant Copilot`, the detail line of a confirmed proposal. An
 * integration's name never stands without its word: `Proposed by Integration
 * Line Watch`.
 */
export function auditProposedBy(entry: AuditEntryView): string | null {
  if (!entry.proposedBy) return null;
  return t(
    entry.proposedByKind === "integration"
      ? "session.audit.auditProposedByIntegration"
      : "session.audit.auditProposedBy",
    { agent: entry.proposedBy },
  );
}

/** `Rule by Priya Nair, Planner`, or `Started by` for an import (#1464); null when nobody is named. */
export function auditSourceBy(entry: AuditEntryView): string | null {
  const by = entry.sourceBy;
  if (!by) return null;
  const rule = entry.source === "Automation rule";
  if (!by.role)
    return t(
      rule ? "session.audit.sourceBy.rule" : "session.audit.sourceBy.import",
      { name: by.name },
    );
  const role = by.company
    ? t("session.audit.sourceBy.companyRole", { role: roleName(by.role) })
    : roleName(by.role);
  return t(
    rule
      ? "session.audit.sourceBy.ruleRole"
      : "session.audit.sourceBy.importRole",
    { name: by.name, role },
  );
}

/** `Under grant: Create, assign and schedule work orders`, the detail line of a granted write. */
export function auditUnderGrant(entry: AuditEntryView): string | null {
  return entry.underGrant?.length
    ? t("session.audit.auditUnderGrant", {
        rows: entry.underGrant.join(t("session.audit.auditUnderGrantJoin")),
      })
    : null;
}

export function auditDisplayFields(
  entry: AuditEntryView,
): readonly AuditField[] {
  if (entry.created && !entry.ai)
    return (auditCreatedFields[entry.table] ?? []).flatMap((word) =>
      entry.fields.filter(
        (field) => field.name === auditDisplayWords[word] && field.after,
      ),
    );
  return entry.fields.map((field) => ({
    name: field.name,
    before: auditValueText(field.name, field.before),
    after: auditValueText(field.name, field.after),
    ...(field.format ? { format: field.format } : {}),
    ...(field.nameplate ? { nameplate: field.nameplate } : {}),
    ...(field.program ? { program: field.program } : {}),
    ...(field.before_by ? { before_by: field.before_by } : {}),
    ...(field.after_by ? { after_by: field.after_by } : {}),
  }));
}

/** Whether a field's own name stands where `Now` would: a restore's date is never now. */
export function auditNamedValue(entry: AuditEntryView): boolean {
  return entry.restored === true;
}

function auditValueText(name: string, value: string | null): string | null {
  if (
    value === null ||
    (name !== auditDisplayWords.installedOn && !/date|installed/i.test(name)) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  )
    return value;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
}

export function auditMonoValue(name: string, value: string): boolean {
  return (
    /(?:code|serial number|model)/i.test(name) || /^[A-Z]+-\d+$/.test(value)
  );
}

export interface AuditPage {
  entries: AuditEntryView[];
  total: number;
  nextCursor: string | null;
  timeZone: string;
  people: { id: string; name: string }[];
  /**
   * Record Activity: each of the record's Activity kinds. Site trail: each
   * `AuditKind` and each `AuditSource`. Counts respect every other filter
   * and include 0.
   */
  activityCounts: Record<string, number>;
}

export type AuditExport = {
  state: "preparing" | "ready" | "failed" | "expired";
  id: string;
  count: number;
  startedAt: string;
  finishedAt: string | null;
  filter?: AuditFilter;
};

export function readableAuditSources(
  header: string | undefined,
): readonly AuditSource[] {
  const listed = new Set(header?.split(",").map((name) => name.trim()));
  return auditSources.filter((s) => !olderSource[s] || listed.has(s));
}

const sourceAs = (source: AuditSource, readable: readonly AuditSource[]) =>
  readable.includes(source) ? source : (olderSource[source] ?? source);

const isSource = (name: string): name is AuditSource =>
  (auditSources as readonly string[]).includes(name);

/** Null for a source the client hasn't said it can read: a server before that source refused it too. */
export function exactAuditFilter(
  filter: AuditFilter,
  readable: readonly AuditSource[],
): AuditFilter | null {
  if (!filter.source) return filter;
  const picked = filter.source.split(",").filter(isSource);
  if (!picked.every((s) => readable.includes(s))) return null;
  return {
    ...filter,
    source: picked
      .flatMap((pick) =>
        auditSources.filter((s) => sourceAs(s, readable) === pick),
      )
      .join(","),
  };
}

export function auditPageAs(
  page: AuditPage,
  readable: readonly AuditSource[],
): AuditPage {
  const activityCounts: Record<string, number> = {};
  for (const [key, n] of Object.entries(page.activityCounts)) {
    const as = isSource(key) ? sourceAs(key, readable) : key;
    activityCounts[as] = (activityCounts[as] ?? 0) + n;
  }
  return {
    ...page,
    entries: page.entries.map((e) => ({
      ...e,
      source: sourceAs(e.source, readable),
    })),
    activityCounts,
  };
}

export function auditExportAs(
  job: AuditExport,
  readable: readonly AuditSource[],
): AuditExport {
  if (!job.filter?.source) return job;
  const sources = job.filter.source
    .split(",")
    .filter(isSource)
    .map((s) => sourceAs(s, readable));
  return {
    ...job,
    filter: { ...job.filter, source: [...new Set(sources)].join(",") },
  };
}

export type AuditError =
  | { error: "bad_request" }
  | { error: "signed_out" }
  | { error: "session_ended" }
  | { error: "not_allowed" }
  | { error: "not_found" }
  | { error: "export_running"; export: AuditExport }
  | { error: "expired" };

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

/**
 * Reads a filter from query strings or a JSON body. Unknown keys, a bad id,
 * kind, source, table or day answer `null`. A search under 2 characters
 * searches nothing.
 */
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
