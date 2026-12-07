import {
  AI_MODE_LABELS,
  assetTypeDrawings,
  checklistStepKindLabels,
  commandFields,
  confirmReasonLabels,
  criticalityOf,
  criticalityText,
  cycleSummary,
  dayWithYear,
  durationText,
  fieldKindLabels,
  fileSizeText,
  hoursText,
  isDay,
  isFieldKind,
  isPriority,
  isWeekStart,
  mainPhotoOf,
  readinessCheckLabels,
  readinessOf,
  readinessStateWords,
  roles,
  siteClock,
  siteDayTime,
  siteLanguageLabels,
  urgencyLabels,
  WEEKDAY_SHORT,
  weekRangeLabel,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";

/**
 * How the audit trail puts each stored column into words (#238, #255).
 * Every column of every table the trail shows has an entry: a field name and
 * how its value reads, or "hidden". A column or value this file doesn't know
 * is never shown as stored: it reads `Not available`, and under `node --test`
 * it throws, naming the column, so a new column gets its words before it
 * ships. `apps/server/test/audit-columns.test.ts` checks this file against
 * the database's columns and their fixed value sets.
 */

export const NOT_AVAILABLE = "Not available";

/** A name for an id an entry holds: a record, place, type, person, type field or option. */
export type AuditName = {
  name: string;
  code: string | null;
  typeField?: { order: number; choice: boolean };
};

export interface ShowContext {
  names: ReadonlyMap<string, AuditName>;
  timeZone: string;
  /** The entry's stored row after the change, for values read with their record and field. */
  entry: Readonly<Record<string, unknown>>;
  /** Who made the change, as the entry names them. */
  actor: { id: string; name: string };
}

/** A value its column can't put into words. */
const UNSHOWN = Symbol("unshown");
type Words = string | null | typeof UNSHOWN;

export interface Shown {
  /** The field's name in an entry. */
  name: string;
  /** Words for a stored value that isn't null. */
  show(value: unknown, context: ShowContext): Words;
  /** Its value holds ids the trail names (records, people, type fields). */
  names?: true;
  /** A fixed set: every stored value and its words. */
  words?: Readonly<Record<string, string>>;
}

export type AuditColumn = Shown | "hidden";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT = process.env.NODE_TEST_CONTEXT !== undefined;

function unshowable(problem: string): string | null {
  if (STRICT) throw new Error(problem);
  return NOT_AVAILABLE;
}

// The ways a column reads.

/** What a person typed (names, codes, serial numbers, notes): shown as entered. */
const literal = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "string" ? v : UNSHOWN),
});

function recordName(id: unknown, names: ShowContext["names"]): Words {
  if (typeof id !== "string") return UNSHOWN;
  const record = names.get(id);
  return record
    ? [record.code, record.name].filter(Boolean).join(" ")
    : NOT_AVAILABLE;
}

/** An id of a record at the site or in the organisation: its code and name. */
const reference = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names }) => recordName(v, names),
});

/** A person's id: their name, the entry's actor as the entry names them. */
const person = (name: string): Shown => ({
  name,
  names: true,
  show: (v, { names, actor }) => {
    if (typeof v !== "string") return UNSHOWN;
    if (v === actor.id) return actor.name;
    if (v.startsWith("system:")) return "Hum";
    return names.get(v)?.name ?? "Unknown person";
  },
});

/** A list of people's ids: their names, comma separated, in the order kept. */
const people = (name: string): Shown => {
  const one = person(name);
  return {
    name,
    names: true,
    show: (v, context) => {
      if (!Array.isArray(v)) return UNSHOWN;
      if (v.length === 0) return "None";
      const named = v.map((id) => one.show(id, context));
      return named.every((n) => typeof n === "string")
        ? named.join(", ")
        : UNSHOWN;
    },
  };
};

/** A calendar day (`2026-12-03`): `Thu 3 Dec 2026`. */
const calendarDay = (name: string): Shown => ({
  name,
  show: (v) => (isDay(v) ? dayWithYear(v) : UNSHOWN),
});

/** A time of day a person picked, already `HH:MM`. */
const clock = (name: string): Shown => ({
  name,
  show: (v) =>
    typeof v === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)
      ? v
      : UNSHOWN,
});

/** A moment: the site's clock. */
const siteTime = (name: string): Shown => ({
  name,
  show: (v, { timeZone }) =>
    typeof v === "string" && Number.isFinite(Date.parse(v))
      ? siteClock(v, timeZone)
      : UNSHOWN,
});

const yesNo = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "boolean" ? (v ? "Yes" : "No") : UNSHOWN),
});

const count = (name: string): Shown => ({
  name,
  show: (v) => (typeof v === "number" ? String(v) : UNSHOWN),
});

/** A file's size in bytes, as people read it. */
const fileSize = (name: string): Shown => ({
  name,
  show: (v) =>
    typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))
      ? fileSizeText(Number(v))
      : UNSHOWN,
});

/** A column with a fixed set of values, each with its words. */
const oneOf = (
  name: string,
  words: Readonly<Record<string, string>>,
): Shown => ({
  name,
  words,
  show: (v) =>
    typeof v === "string" && Object.hasOwn(words, v)
      ? (words[v] ?? UNSHOWN)
      : UNSHOWN,
});

/** A value a dedicated builder in `audit.ts` words from more than one column. */
const composed = (name: string): Shown => ({ name, show: () => UNSHOWN });

const hidden = (...columns: string[]): Record<string, "hidden"> =>
  Object.fromEntries(columns.map((c) => [c, "hidden"]));

/** A pick from a Problem, Cause or Remedy list: its name as given, or Other with its words (#162). */
const pick = (name: string): Shown => ({
  name,
  show: (v) => {
    if (typeof v !== "object" || v === null) return UNSHOWN;
    const { key, text } = v as Record<string, unknown>;
    if (typeof key !== "string" || typeof text !== "string") return UNSHOWN;
    return key === "other" ? `Other: ${text}` : text;
  },
});

/** Parts typed with a quantity, as typed; none is "No parts used" (Q11). */
const partsUsed: Shown = {
  name: "Parts used",
  show: (v) => {
    if (!Array.isArray(v)) return UNSHOWN;
    if (v.length === 0) return "No parts used";
    const named = v.map((p) =>
      typeof p === "object" &&
      p !== null &&
      typeof p.name === "string" &&
      typeof p.quantity === "number"
        ? `${p.name} × ${p.quantity}`
        : null,
    );
    return named.every((n) => n !== null) ? named.join(", ") : UNSHOWN;
  },
};

/** Sync and audit fields every record table carries. */
const RECORD = hidden(
  "id",
  "version",
  "field_versions",
  "sync_seq",
  "sync_txid",
  "deleted_at",
  "created_at",
  "created_by",
  "updated_at",
  "updated_by",
);

// Column-specific words.

const lines = (items: readonly (string | null)[]): string | null => {
  const kept = items.filter((item) => item !== null && item !== "");
  return kept.length ? kept.join("\n") : null;
};

/** An asset's type values: each field by name, a choice by its option's label. */
const typeValues: Shown = {
  name: "Type values",
  names: true,
  show: (value, { names }) => {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      return UNSHOWN;
    const order = (id: string) =>
      names.get(id)?.typeField?.order ?? Number.MAX_VALUE;
    return lines(
      Object.entries(value)
        .sort(([a], [b]) => order(a) - order(b))
        .map(([id, entry]) => {
          const definition = names.get(id);
          const text =
            typeof entry === "boolean"
              ? entry
                ? "Yes"
                : "No"
              : typeof entry === "number"
                ? String(entry)
                : typeof entry !== "string"
                  ? null
                  : (definition?.typeField?.choice ?? true) && UUID.test(entry)
                    ? (names.get(entry)?.name ?? NOT_AVAILABLE)
                    : entry;
          return text === null
            ? null
            : `${definition?.name ?? "Field"}: ${text}`;
        }),
    );
  },
};

const criticality = (name: string): Shown => ({
  name,
  show: (v) => {
    const answers = criticalityOf(v);
    return answers ? criticalityText(answers) : UNSHOWN;
  },
});

/** An asset type's live extra fields: kind, name, unit, live options, required. */
const extraFields: Shown = {
  name: "Extra fields",
  show: (value) => {
    if (!Array.isArray(value)) return UNSHOWN;
    return lines(
      value.map((field) => {
        if (typeof field !== "object" || field === null) return null;
        const f = field as Record<string, unknown>;
        if (f.removedAt) return null;
        const options = Array.isArray(f.options)
          ? f.options
              .filter((o) => o && !o.removedAt && typeof o.label === "string")
              .map((o) => o.label as string)
          : [];
        return lines([
          isFieldKind(f.kind) ? `Kind: ${fieldKindLabels[f.kind]}` : null,
          typeof f.name === "string" ? `Name: ${f.name}` : null,
          typeof f.unit === "string" ? `Unit: ${f.unit}` : null,
          options.length ? `Options: ${options.join(", ")}` : null,
          typeof f.required === "boolean"
            ? `Required: ${f.required ? "Yes" : "No"}`
            : null,
        ]);
      }),
    );
  },
};

/** The photo picked (#298): the work order it was taken on, or the document and version. */
const mainPhoto: Shown = {
  name: "Main photo",
  names: true,
  show: (v, { names }) => {
    const photo = mainPhotoOf(v);
    if (!photo) return UNSHOWN;
    const source = names.get(photo.id);
    if (photo.kind === "document_version")
      return source?.name ?? "Image from Documents";
    if (!source) return "Work photo";
    const on = [source.code, source.name].filter(Boolean).join(" ");
    return `Work photo on ${on}`;
  },
};

const drawing: Shown = {
  name: "Icon",
  show: (v) => assetTypeDrawings.find((d) => d.id === v)?.name ?? UNSHOWN,
};

const hours: Shown = {
  name: "Estimated duration",
  show: (v) => (Number.isFinite(Number(v)) ? hoursText(Number(v)) : UNSHOWN),
};

const roleWords = Object.fromEntries(roles.map((r) => [r, r]));

const siteRoles: Shown = {
  name: "Roles",
  show: (v) => {
    if (!Array.isArray(v)) return UNSHOWN;
    if (!v.every((r) => typeof r === "string" && Object.hasOwn(roleWords, r)))
      return UNSHOWN;
    return v.length ? v.join(", ") : null;
  },
};

/** A clash's or settlement's value: read as the clashed record's field reads. */
const clashValue = (name: string): Shown => ({
  name,
  names: true,
  show: (v, context) => {
    const { table_name: table, field } = context.entry;
    if (typeof table !== "string" || typeof field !== "string") return UNSHOWN;
    return showValue(table, field, v, context);
  },
});

/**
 * The fields of a change Hum didn't apply, as its record reads them. A
 * command shows the fields it would set; a choice or a flag's handling sets
 * none, and a discard of a change Hum never had names only that change.
 */
const entered: Shown = {
  name: "Entered",
  names: true,
  show: (value, context) => {
    const table = context.entry.table_name;
    if (typeof table !== "string") return UNSHOWN;
    if (typeof value !== "object" || value === null) return UNSHOWN;
    const sent = value as Record<string, unknown>;
    const keys = Object.keys(sent);
    if (keys.length === 1 && keys[0] === "change_id") return null;
    const fields =
      typeof sent.kind === "string" ? commandFields(table, sent) : sent;
    if (!fields) return null;
    return lines(
      Object.entries(fields).map(([column, v]) => {
        const shown = auditColumn(table, column);
        if (shown === null || shown === "hidden") return null;
        const text = showValue(table, column, v, context);
        return text === null ? null : `${shown.name}: ${text}`;
      }),
    );
  },
};

const REFUSALS = {
  not_a_member: "Not a member of this site",
  unknown_table: "Not a record Hum syncs",
  op_not_allowed: "Not a change a device may make",
  not_allowed: "The role at this site didn’t allow this change",
  field_not_writable: "The role at this site didn’t allow this change",
  unknown_record: "The record is no longer available at this site",
  wrong_site: "The record is no longer available at this site",
  invalid: "Hum couldn’t accept what was entered",
  change_id_taken: "Already sent from another device",
  settled_first: "Settled first by someone else",
};

/** Every table the audit trail shows, and how it shows each column. */
export const AUDIT_COLUMNS = {
  asset: {
    ...RECORD,
    ...hidden(
      "site_id",
      "criticality_source",
      "criticality_by",
      "nameplate_ai",
    ),
    asset_type_id: reference("Asset type"),
    name: literal("Name"),
    code: literal("Code"),
    state: oneOf("State", {
      in_service: "In service",
      out_of_service: "Out of service",
      in_storage: "In storage",
      retired: "Retired",
    }),
    field_values: typeValues,
    location_id: reference("Location"),
    parent_id: reference("Parent asset"),
    make: literal("Make"),
    model: literal("Model"),
    serial_number: literal("Serial number"),
    installed_on: literal("Installed on"),
    criticality: criticality("Criticality"),
    requests_paused: yesNo("Requests paused"),
    main_photo: mainPhoto,
  },
  asset_type: {
    ...RECORD,
    ...hidden("organisation_id", "starter_key"),
    name: literal("Name"),
    drawing,
    defaults: criticality("Defaults"),
    fields: extraFields,
  },
  equipment_flag: {
    ...RECORD,
    ...hidden(
      "site_id",
      "added_new",
      "raised_by_name",
      "handled_by",
      "handled_by_name",
      "handled_role",
      "handled_at",
    ),
    name: literal("Name"),
    location_id: reference("Location"),
    near_asset_id: reference("Found on or near"),
    note: literal("Note"),
    photo_id: composed("Photo"),
    status: oneOf("Status", {
      waiting: "Waiting",
      added: "Added",
      dismissed: "Dismissed",
    }),
    asset_id: reference("Asset"),
    photo_on_asset: yesNo("Photo kept on the asset"),
    reason: literal("Reason"),
    withdrawn: composed("Reason"),
  },
  label_print: {
    ...RECORD,
    ...hidden("site_id", "handoff", "cut_guides", "entries"),
    size: oneOf("Size", {
      small: "Small sticker",
      standard: "Standard label",
      sheet: "Office printer sheet",
    }),
    stock: oneOf("Paper stock", {
      avery_5163: "Avery 5163 · Letter",
      avery_l7173: "Avery L7173 · A4",
    }),
    label_count: count("Labels"),
  },
  location: {
    ...RECORD,
    ...hidden("site_id"),
    parent_id: reference("Parent location"),
    name: literal("Name"),
    code: literal("Code"),
    requests_paused: yesNo("Requests paused"),
  },
  login: {
    ...RECORD,
    ...hidden(
      "organisation_id",
      "person_id",
      "password_hash",
      "link_hash",
      "link_kind",
      "link_expires_at",
      "failures_cleared_at",
      "failures_cleared_reason",
    ),
    email: literal("Email"),
  },
  organisation: {
    ...RECORD,
    ...hidden("organisation_id"),
    name: literal("Name"),
    units: oneOf("Units", { us: "US", metric: "Metric" }),
  },
  person: {
    ...RECORD,
    ...hidden(
      "organisation_id",
      "access_ended_at",
      "access_ended_by",
      "access_generation",
    ),
    name: literal("Name"),
    company_role: oneOf("Company role", roleWords),
  },
  sign_in_failure: hidden(
    "id",
    "organisation_id",
    "email",
    "person_id",
    "device_id",
    "reason",
    "starts_lock",
    "sync_seq",
    "sync_txid",
    "created_at",
    "created_by",
  ),
  site: {
    ...RECORD,
    ...hidden("organisation_id"),
    name: literal("Name"),
    time_zone: literal("Time zone"),
    currency: literal("Currency"),
    code: literal("Code"),
    max_file_bytes: fileSize("Largest file"),
    recording_keep: oneOf("Keep recordings", {
      days: "For a number of days",
      forever: "For good",
      until_confirmed: "Until the draft is confirmed",
    }),
    recording_keep_days: count("Days to keep recordings"),
    request_sign_in_required: yesNo("Require sign-in for requests"),
    request_limit_per_code: count("Requests per QR code an hour"),
    request_limit_per_device: count("Requests per device an hour"),
    request_photo_limit: count("Photos per request"),
    language: oneOf("Close-out draft language", siteLanguageLabels),
  },
  site_ai_setting: {
    ...RECORD,
    ...hidden(
      "site_id",
      "resume_mode",
      "slot_mode",
      "profile_id",
      "secret",
      "secret_last4",
    ),
    mode: oneOf("AI mode", AI_MODE_LABELS),
    profile_label: literal("AI provider"),
    secret_replaced_at: composed("API key"),
    features: composed("AI features"),
  },
  /** Each cell and target is worded by `priorityFields` in `audit.ts`. */
  site_priority_setting: {
    ...RECORD,
    ...hidden("site_id"),
    priority_table: composed("Priority matrix"),
    targets: composed("Target finish times"),
  },
  /** Each reason is worded by `holdReasonFields` in `audit.ts` (#158). */
  site_hold_reasons: {
    ...RECORD,
    ...hidden("site_id"),
    reasons: composed("Hold reasons"),
  },
  /** Each work type's fields and lists are worded by `closeOutSettingFields` in `audit.ts` (#162). */
  site_closeout_setting: {
    ...RECORD,
    ...hidden("site_id"),
    rules: composed("Close-out fields"),
    lists: composed("Problem, cause and remedy lists"),
  },
  site_member: {
    ...RECORD,
    ...hidden("site_id", "person_id"),
    roles: siteRoles,
  },
  site_shift: {
    ...RECORD,
    ...hidden("site_id"),
    name: literal("Name"),
    start_time: clock("Starts"),
    end_time: clock("Ends"),
    rotation_kind: oneOf("Rotation", {
      weekly: "Same days each week",
      cycle: "Repeating cycle",
    }),
    days_of_week: {
      name: "Days",
      show: (v) =>
        Array.isArray(v) &&
        v.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
          ? v.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")
          : UNSHOWN,
    },
    cycle_pattern: {
      name: "Cycle",
      show: (v) =>
        Array.isArray(v) && v.every((d) => typeof d === "boolean")
          ? cycleSummary(v)
          : UNSHOWN,
    },
    effective_on: calendarDay("Takes effect"),
    archived_at: siteTime("Archived"),
  },
  /** Lock and unlock are worded in `audit.ts`: the week, and the reason to unlock (#175). */
  planner_week: {
    ...RECORD,
    ...hidden("site_id", "baseline_id", "locked_by_name", "unlocked_by_name"),
    week_start: {
      name: "Week",
      show: (v) => (isWeekStart(v) ? weekRangeLabel(v) : UNSHOWN),
    },
    locked: yesNo("Locked"),
    locked_at: siteTime("Locked at"),
    locked_by: person("Locked by"),
    unlocked_at: siteTime("Unlocked at"),
    unlocked_by: person("Unlocked by"),
    unlock_reason: literal("Why it was unlocked"),
  },
  site_crew: {
    ...RECORD,
    ...hidden("site_id"),
    name: literal("Name"),
    shift_id: reference("Default shift"),
    member_ids: people("Members"),
    archived_at: siteTime("Archived"),
  },
  /** Its entries are the keys `hum_sync_change_audit()` writes, not its columns. */
  sync_change: {
    ...hidden(
      "change_id",
      "table_name",
      "record_id",
      "person_id",
      "device_id",
      "op",
      "outcome",
      "resends",
      "detail",
    ),
    fields: entered,
    original_reason: oneOf("Original reason", REFUSALS),
    reason: oneOf("Reason", REFUSALS),
  },
  sync_conflict: {
    ...RECORD,
    ...hidden(
      "site_id",
      "table_name",
      "record_id",
      "field",
      "base_field_version",
      "server_field_version",
      "server_updated_by",
      "client_person_id",
      "client_device_id",
      "change_id",
      "route",
      "resolved_change_id",
      "undo_until",
      "undo_held_until",
      "late_at",
      "late_choice",
    ),
    base_value: clashValue("Was"),
    server_value: clashValue("Value in Hum"),
    client_value: clashValue("Device value"),
    status: oneOf("Status", { open: "Open", resolved: "Settled" }),
    resolution: oneOf("Resolution", {
      server: "Kept the value in Hum",
      device: "Kept the value from the device",
      corrected: "Kept a corrected value",
      accepted: "Accepted",
      noted: "Kept as note",
      rejected: "Rejected",
    }),
    resolved_value: clashValue("Kept"),
    resolved_by: person("Settled by"),
    resolved_at: siteTime("Settled"),
    late_reason: oneOf("Why late", {
      retired: "After it was Retired",
      access_ended: "After access ended",
      closed: "After it was Closed",
      cancelled: "After it was Cancelled",
      signed_off: "After the checklist was signed off",
    }),
    reject_reason: literal("Reason"),
    /** Read by `notedFields` in `audit.ts`, never as its own field. */
    late_was: { ...entered, name: "Was" },
  },
  media: {
    ...RECORD,
    ...hidden(
      "site_id",
      "work_order_id",
      "request_id",
      "mime_type",
      "part_size",
      "part_count",
      "digest",
      "verified_at",
      "purged_at",
      "missing_at",
      "missing_by",
      "missing_by_name",
      "missing_by_role",
    ),
    kind: oneOf("Kind", { photo: "Photo", recording: "Recording" }),
    byte_size: fileSize("Size"),
    duration_ms: {
      name: "Length",
      show: (v) => (typeof v === "number" ? durationText(v) : UNSHOWN),
    },
    purge_reason: oneOf("Cleared", {
      retention: "After the site's keep time",
      deleted: "Deleted",
    }),
    missing_reason: literal("Missing reason"),
  },
  document: {
    ...RECORD,
    ...hidden(
      "organisation_id",
      "site_id",
      "asset_id",
      "location_id",
      "asset_type_id",
      "work_order_id",
      "archived_at",
      "archived_by",
    ),
    kind: oneOf("Kind", {
      technical: "Technical document",
      instruction: "Work instruction",
    }),
    title: literal("Title"),
    safety: yesNo("Safety procedure"),
    issued_version_id: reference("Issued version"),
    keep_on_phones: yesNo("Keep on phones"),
  },
  document_version: {
    ...RECORD,
    ...hidden(
      "organisation_id",
      "site_id",
      "document_id",
      "mime_type",
      "part_size",
      "part_count",
      "digest",
      "verified_at",
      "approved_by",
      "approved_by_name",
      "approved_role",
    ),
    approved_at: siteTime("Approved"),
    number: {
      name: "Version",
      show: (value) => (typeof value === "number" ? `v${value}` : UNSHOWN),
    },
    file_name: literal("File"),
    byte_size: fileSize("Size"),
  },
  document_note: {
    ...RECORD,
    ...hidden(
      "organisation_id",
      "site_id",
      "document_id",
      "version_id",
      "settled_at",
      "settled_by_version_id",
    ),
    note: literal("Note"),
  },
  asset_downtime: {
    ...RECORD,
    ...hidden("site_id", "asset_id", "work_order_id"),
    stopped_at: siteTime("Stopped"),
    restarted_at: siteTime("Restarted"),
    correction_reason: literal("Why it was corrected"),
  },
  work_order_closeout: {
    ...RECORD,
    ...hidden("site_id", "confirmed_by_name", "confirmed_for_name"),
    problem: pick("Problem"),
    cause: pick("Cause"),
    remedy: pick("Remedy"),
    parts_used: partsUsed,
    note: literal("Note"),
    confirmed_at: siteTime("Confirmed"),
    confirmed_by: person("Confirmed by"),
    confirmed_for: person("Confirmed for"),
    confirm_reason: oneOf("Why they couldn't", confirmReasonLabels),
    confirm_note: literal("Reason"),
  },
  // AI close-out drafts (#165). The draft shows only when a person
  // dismisses it; each decision on a drafted field is worded by
  // `aiDraftFields` in `audit.ts`, with the person who decided as the actor.
  closeout_draft: {
    ...RECORD,
    ...hidden(
      "site_id",
      "source_media_id",
      "source_digest",
      "language",
      "transcript",
      "spoken_language",
      "proposal",
      "failed_reason",
      "attempts",
      "decided_by",
      "decided_by_name",
      "decided_at",
      "confirmed_at",
    ),
    state: oneOf("AI draft", {
      drafting: "Drafting",
      ready: "Waiting for a confirm",
      failed: "Couldn't draft",
      dismissed: "Dismissed",
      confirmed: "Confirmed",
    }),
  },
  closeout_ai_field: {
    ...hidden(
      "id",
      "site_id",
      "work_order_id",
      "field",
      "decision",
      "decided_by_name",
      "decided_for_name",
      "follow_up_id",
      "created_at",
      "created_by",
      "sync_seq",
      "sync_txid",
    ),
    ai_value: composed("Hum’s draft"),
    saved_value: composed("Saved"),
    decided_for: person("Confirmed for"),
    confirm_reason: oneOf("Why they couldn't", confirmReasonLabels),
    confirm_note: literal("Reason"),
  },
  // Checklists (#171): steps a Planner builds, results and the sign-off
  // a phone adds, and the site's templates.
  checklist_step: {
    ...RECORD,
    ...hidden("site_id", "work_order_id", "position"),
    section: literal("Section"),
    kind: oneOf("Step type", checklistStepKindLabels),
    title: literal("Step"),
    required: yesNo("Required"),
    reading_min: count("Lowest"),
    reading_max: count("Highest"),
    reading_unit: literal("Unit"),
    from_template_id: reference("From template"),
  },
  checklist_result: {
    ...hidden(
      "id",
      "site_id",
      "work_order_id",
      "recorded_by_name",
      "made_offline",
      "sync_seq",
      "sync_txid",
      "created_at",
      "created_by",
    ),
    step_id: reference("Step"),
    outcome: oneOf("Result", { pass: "Pass", fail: "Fail" }),
    reading: count("Reading"),
    note: literal("Note"),
    recorded_at: siteTime("Recorded"),
  },
  checklist_signoff: {
    ...hidden(
      "id",
      "site_id",
      "work_order_id",
      "signed_by_name",
      "made_offline",
      "sync_seq",
      "sync_txid",
      "created_at",
      "created_by",
    ),
    signed_at: siteTime("Signed off"),
  },
  checklist_template: {
    ...RECORD,
    ...hidden("site_id", "source_work_order_id", "retired_by"),
    name: literal("Template"),
    steps: {
      name: "Steps",
      show: (v) =>
        Array.isArray(v)
          ? v.length === 1
            ? "1 step"
            : `${v.length} steps`
          : UNSHOWN,
    },
    retired_at: siteTime("Retired"),
  },
  work_order_time: {
    ...RECORD,
    ...hidden("site_id", "work_order_id", "hold_id"),
    person_id: person("Whose time"),
    kind: oneOf("Entry", {
      start: "Timer started",
      stop: "Timer stopped",
      manual: "Added by hand",
    }),
    started_at: siteTime("From"),
    ended_at: siteTime("To"),
    stop_reason: oneOf("Why it stopped", {
      stopped_by_me: "Stopped by them",
      switched: "Switched to another work order",
      hold: "Put on hold",
      completed: "Completed",
    }),
  },
  // Triage decisions (#168); a request's create isn't in the trail.
  request: {
    ...RECORD,
    ...hidden(
      "site_id",
      "asset_id",
      "location_id",
      "work_order_id",
      "decided_at",
      "decided_by",
      "decided_by_name",
      "decided_role",
      "token_hash",
      "device_hash",
      "ip_hash",
    ),
    description: literal("Request"),
    state: oneOf("Request state", {
      sent: "Sent",
      approved: "Approved",
      merged: "Merged",
      rejected: "Rejected",
    }),
    reject_reason: literal("Reason the requester sees"),
    decided_suggestion_id: "hidden",
    suggestion_urgency_decision: oneOf("Hum’s urgency suggestion", {
      accepted: "Accepted",
      edited: "Edited",
      rejected: "Rejected",
    }),
    suggestion_duplicate_decision: oneOf("Hum’s duplicate suggestion", {
      accepted: "Accepted",
      edited: "Edited",
      rejected: "Rejected",
    }),
  },
  work_order: {
    ...RECORD,
    follow_up_of: reference("Follow-up of"),
    follow_up_step_id: reference("Raised from step"),
    ...hidden("site_id", "status_since", "priority_overridden", "target_from"),
    code: literal("Code"),
    asset_id: reference("Asset"),
    location_id: reference("Location"),
    title: literal("Title"),
    work_type: oneOf("Work type", workTypeLabels),
    sub_type_id: reference("Sub-type"),
    description: literal("Description"),
    estimated_hours: hours,
    status: oneOf("Status", workOrderStatusLabels),
    urgency: oneOf("Urgency", urgencyLabels),
    priority: {
      name: "Priority",
      show: (v) => (isPriority(v) ? `Priority ${v}` : UNSHOWN),
    },
    readiness: {
      name: "Readiness",
      show: (v) => {
        if (typeof v !== "object" || v === null || Array.isArray(v))
          return UNSHOWN;
        const checks = readinessOf(v);
        return checks.length === 0
          ? "No checks"
          : lines(
              checks.map(
                (c) =>
                  `${readinessCheckLabels[c.check]}: ${readinessStateWords(c)}`,
              ),
            );
      },
    },
    finish_by: {
      name: "Finish by",
      show: (v, { timeZone }) =>
        typeof v === "string" && Number.isFinite(Date.parse(v))
          ? siteDayTime(v, timeZone)
          : UNSHOWN,
    },
    lead_id: person("Lead"),
    assignee_ids: people("Other technicians"),
    crew_id: reference("Crew"),
    scheduled_day: calendarDay("Day"),
    scheduled_shift_id: reference("Shift"),
    scheduled_start_time: clock("Start time"),
  },
} satisfies Record<string, Record<string, AuditColumn>>;

export type AuditColumnTable = keyof typeof AUDIT_COLUMNS;

const COLUMNS: Readonly<
  Record<string, Readonly<Record<string, AuditColumn>> | undefined>
> = AUDIT_COLUMNS;

const ADD_ONE =
  'add { name, show } with literal(), reference(), person(), siteTime(), yesNo(), count() or oneOf(), or "hidden"';

/** How the trail shows `table.column`; null (or a throw under test) when it has no entry. */
export function auditColumn(table: string, column: string): AuditColumn | null {
  const columns = Object.hasOwn(COLUMNS, table) ? COLUMNS[table] : undefined;
  if (columns && Object.hasOwn(columns, column))
    return columns[column] as AuditColumn;
  unshowable(
    `${table}.${column} has no entry in AUDIT_COLUMNS (apps/server/src/audit-columns.ts): ${ADD_ONE}`,
  );
  return null;
}

/** The name `table.column` has in an entry. */
export function columnName(table: string, column: string): string {
  const shown = auditColumn(table, column);
  return shown === null || shown === "hidden" ? NOT_AVAILABLE : shown.name;
}

/** A stored value in words, or null when there is none. Never the value as stored. */
export function showValue(
  table: string,
  column: string,
  value: unknown,
  context: ShowContext,
): string | null {
  if (value === null || value === undefined) return null;
  const shown = auditColumn(table, column);
  if (shown === null) return NOT_AVAILABLE;
  if (shown === "hidden")
    return unshowable(`${table}.${column} is hidden in AUDIT_COLUMNS`);
  const words = shown.show(value, context);
  if (words !== UNSHOWN) return words;
  return unshowable(
    `${table}.${column} can't show ${JSON.stringify(value)?.slice(0, 80)}: give it words in AUDIT_COLUMNS (apps/server/src/audit-columns.ts)`,
  );
}

/** Whether `table.column`'s value holds ids the trail looks up names for. */
export function readsNames(table: string, column: string): boolean {
  const shown = Object.hasOwn(COLUMNS, table)
    ? COLUMNS[table]?.[column]
    : undefined;
  return typeof shown === "object" && shown.names === true;
}
