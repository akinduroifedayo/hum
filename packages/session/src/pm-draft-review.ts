import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { AI_FEATURES, type AiFeature, aiFeatures } from "./ai.ts";
import { aiOverviewCopy } from "./ai-overview.ts";
import { type ChecklistStepFields, limitsLine } from "./checklist.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import {
  type DraftPartMatch,
  isPmDraftKey,
  type PmDraftDecision,
  type PmDraftField,
  type PmDraftFieldState,
  type PmDraftKey,
  type PmDraftPage,
  type PmDraftPlanKey,
  type PmDraftSource,
  pmDraftDecisions,
  pmDraftPlanKeys,
  pmDraftValue,
  readsAsSafety,
  samePmDraftValue,
} from "./pm-ai-draft.ts";
import { pmPartLine } from "./pm-contents.ts";
import type { PmDraft } from "./pms.ts";
import { dayWithYear, isDay } from "./schedule.ts";
import { urgencyLabels } from "./work-order-priority.ts";
import { estimateValue } from "./work-orders.ts";

// The review of a PM Hum drafted, and what it left on the saved PM (#525;
// DESIGN.md, AI PM drafts). Web and phone draw it; the words and the states
// are decided here once.

/** Why Hum made no draft. */
export const pmDraftNoneReasons = [
  "ai_off",
  "unavailable",
  "document_not_pdf",
  "document_unreadable",
  "document_locked",
  "document_too_large",
  "document_no_text",
] as const;
export type PmDraftNoneReason = (typeof pmDraftNoneReasons)[number];

export type PmDraftOrigin =
  | {
      kind: "document";
      document_id: string | null;
      version_id: string;
      title: string | null;
      number: number | null;
      file_name: string | null;
      pages_read: number | null;
      pages_total: number | null;
    }
  | { kind: "description"; text: string };

export interface PmDraftProcedure {
  document_id: string;
  title: string;
  asset_id: string;
  asset_name: string;
  pm_id: string;
  pm_title: string;
  version_id: string;
  number: number;
  file_name: string;
  approved_at: string;
  approved_by_name: string;
}

export interface PmDraftCounts {
  drafted: number;
  ai: number;
  confirmed: number;
  edited: number;
  cleared: number;
}

export interface PmDraftView {
  id: string;
  state: "ready" | "approved" | "rejected";
  pm_id: string | null;
  asset: { id: string; name: string; code: string };
  start_on: string | null;
  source: PmDraftOrigin;
  language: string;
  requested_by: string;
  requested_by_name: string;
  created_at: string;
  decided_by_name: string | null;
  decided_at: string | null;
  reject_reason: string | null;
  /** Send it back with each decision: an answer on an older one is refused. */
  revision: number;
  fields: PmDraftField[];
  counts: PmDraftCounts;
  cited_pages: PmDraftPage[];
  safety_left_out: number[];
  procedure_id: string | null;
  procedures: PmDraftProcedure[];
  may_decide: boolean;
  /** Catalogue match status for each drafted part key (`parts.1`, …) (#1115). */
  part_matches?: Record<string, DraftPartMatch>;
  /** AI-drafted part keys still missing a catalogue item link (#1115). */
  unlinked_parts?: PmDraftKey[];
}

export interface PmDraftListItem {
  id: string;
  asset: PmDraftView["asset"];
  title: string | null;
  source: PmDraftOrigin;
  requested_by_name: string;
  created_at: string;
  counts: PmDraftCounts;
}

export interface PmDraftList {
  from_documents: boolean;
  /** Whether this person can ask Hum for a draft here now. */
  available: boolean;
  drafts: PmDraftListItem[];
}

export type PmDraftCreated =
  | { kind: "draft"; draft: PmDraftView }
  | { kind: "none"; reason: PmDraftNoneReason };

export interface PmDraftError {
  error:
    | "not_found"
    | "role_refused"
    | "bad_request"
    | "pm_asset_retired"
    | "pm_draft_changed"
    | "pm_draft_decided"
    | "pm_draft_part_changed"
    | "pm_draft_part_unlinked"
    | "pm_procedure_unapproved";
  /** The field a save or decision refused, and why. */
  field: string | null;
  problem: string | null;
  index: number | null;
}

export interface PmAiMark {
  key: PmDraftKey;
  decision: PmDraftDecision;
  decided_by_name: string;
  source: PmDraftSource | null;
  /** Null where a person typed it: not drafted by Hum. */
  ai_value: unknown;
  saved_value: unknown;
  /** Whether the PM still carries the approved value. */
  current: boolean;
}

/** What an approved draft left on a PM: the detail's `ai_drafted`. */
export interface PmAiMarks {
  draft_id: string;
  approved_by_name: string;
  approved_at: string;
  fields: PmAiMark[];
}

export interface AiKept {
  days: number;
  drafted: number;
  confirmed: number;
  edited: number;
  cleared: number;
}

export interface AiProposalsDecided {
  days: number;
  /** Approved as Hum proposed them: approving never changes a proposal. */
  approved: number;
  dismissed: number;
}

export interface AiAcceptance {
  features: {
    feature: AiFeature;
    on: boolean;
    kept: AiKept | null;
    /** Null on the features that propose nothing, and from an older server. */
    proposals: AiProposalsDecided | null;
  }[];
}

const fieldStates: readonly PmDraftFieldState[] = [
  "ai",
  "no_support",
  "confirmed",
  "edited",
  "cleared",
  "added",
];

function whole(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a whole number`);
  return value;
}
const wholeOrNull = (value: unknown, path: string) =>
  value === null ? null : whole(value, path);
const textOrNull = (value: unknown, path: string) =>
  value === null ? null : str(value, path);
function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value;
}
function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function fieldSource(value: unknown, path: string): PmDraftSource | null {
  if (value === null) return null;
  const source = object(value, path);
  if (source.kind === "page")
    return {
      kind: "page",
      page: whole(source.page, `${path}.page`),
      heading: textOrNull(source.heading, `${path}.heading`),
      quote: str(source.quote, `${path}.quote`),
    };
  if (source.kind === "description")
    return { kind: "description", quote: str(source.quote, `${path}.quote`) };
  throw new SessionViewError(`${path}.kind is unknown`);
}

function key(value: unknown, path: string): PmDraftKey {
  if (!isPmDraftKey(value)) throw new SessionViewError(`${path} is unknown`);
  return value;
}

/** A value as the PM save path keeps it, or null. */
function saved(at: PmDraftKey, value: unknown, path: string): unknown {
  if (value === null) return null;
  const kept = pmDraftValue(at, value);
  if (kept === undefined)
    throw new SessionViewError(`${path} is not a value Hum saves`);
  return kept;
}

function draftField(value: unknown, path: string): PmDraftField {
  const field = object(value, path);
  const at = key(field.key, `${path}.key`);
  const state = field.state as PmDraftFieldState;
  if (!fieldStates.includes(state))
    throw new SessionViewError(`${path}.state is unknown`);
  return {
    key: at,
    value: saved(at, field.value, `${path}.value`),
    ai_value: saved(at, field.ai_value, `${path}.ai_value`),
    why: textOrNull(field.why, `${path}.why`),
    source: fieldSource(field.source, `${path}.source`),
    state,
    decided_by_name: textOrNull(
      field.decided_by_name,
      `${path}.decided_by_name`,
    ),
    decided_at: textOrNull(field.decided_at, `${path}.decided_at`),
  };
}

function counts(value: unknown, path: string): PmDraftCounts {
  const c = object(value, path);
  return {
    drafted: whole(c.drafted, `${path}.drafted`),
    ai: whole(c.ai, `${path}.ai`),
    confirmed: whole(c.confirmed, `${path}.confirmed`),
    edited: whole(c.edited, `${path}.edited`),
    cleared: whole(c.cleared, `${path}.cleared`),
  };
}

function asset(value: unknown, path: string): PmDraftView["asset"] {
  const a = object(value, path);
  return {
    id: str(a.id, `${path}.id`),
    name: str(a.name, `${path}.name`),
    code: str(a.code, `${path}.code`),
  };
}

function origin(value: unknown, path: string): PmDraftOrigin {
  const s = object(value, path);
  if (s.kind === "description")
    return { kind: "description", text: str(s.text, `${path}.text`) };
  if (s.kind !== "document")
    throw new SessionViewError(`${path}.kind is unknown`);
  return {
    kind: "document",
    document_id: textOrNull(s.document_id, `${path}.document_id`),
    version_id: str(s.version_id, `${path}.version_id`),
    title: textOrNull(s.title, `${path}.title`),
    number: wholeOrNull(s.number, `${path}.number`),
    file_name: textOrNull(s.file_name, `${path}.file_name`),
    pages_read: wholeOrNull(s.pages_read, `${path}.pages_read`),
    pages_total: wholeOrNull(s.pages_total, `${path}.pages_total`),
  };
}

function procedure(value: unknown, path: string): PmDraftProcedure {
  const p = object(value, path);
  const text = (name: keyof PmDraftProcedure) =>
    str(p[name], `${path}.${name}`);
  return {
    document_id: text("document_id"),
    title: text("title"),
    asset_id: text("asset_id"),
    asset_name: text("asset_name"),
    pm_id: text("pm_id"),
    pm_title: text("pm_title"),
    version_id: text("version_id"),
    number: whole(p.number, `${path}.number`),
    file_name: text("file_name"),
    approved_at: text("approved_at"),
    approved_by_name: text("approved_by_name"),
  };
}

/** One draft as Hum sends it, or a `SessionViewError`. */
export function parsePmDraftView(body: unknown): PmDraftView {
  const d = object(body, "draft");
  if (d.state !== "ready" && d.state !== "approved" && d.state !== "rejected")
    throw new SessionViewError("draft.state is unknown");
  return {
    id: str(d.id, "draft.id"),
    state: d.state,
    pm_id: textOrNull(d.pm_id, "draft.pm_id"),
    asset: asset(d.asset, "draft.asset"),
    start_on: textOrNull(d.start_on, "draft.start_on"),
    source: origin(d.source, "draft.source"),
    language: str(d.language, "draft.language"),
    requested_by: str(d.requested_by, "draft.requested_by"),
    requested_by_name: str(d.requested_by_name, "draft.requested_by_name"),
    created_at: str(d.created_at, "draft.created_at"),
    decided_by_name: textOrNull(d.decided_by_name, "draft.decided_by_name"),
    decided_at: textOrNull(d.decided_at, "draft.decided_at"),
    reject_reason: textOrNull(d.reject_reason, "draft.reject_reason"),
    revision: whole(d.revision, "draft.revision"),
    fields: list(d.fields, "draft.fields").map((f, i) =>
      draftField(f, `draft.fields.${i}`),
    ),
    counts: counts(d.counts, "draft.counts"),
    cited_pages: list(d.cited_pages, "draft.cited_pages").map((p, i) => {
      const page = object(p, `draft.cited_pages.${i}`);
      return {
        page: whole(page.page, `draft.cited_pages.${i}.page`),
        text: str(page.text, `draft.cited_pages.${i}.text`),
      };
    }),
    safety_left_out: list(d.safety_left_out, "draft.safety_left_out").map(
      (p, i) => whole(p, `draft.safety_left_out.${i}`),
    ),
    procedure_id: textOrNull(d.procedure_id, "draft.procedure_id"),
    procedures: list(d.procedures, "draft.procedures").map((p, i) =>
      procedure(p, `draft.procedures.${i}`),
    ),
    may_decide: bool(d.may_decide, "draft.may_decide"),
    ...(isObject(d.part_matches) && {
      part_matches: d.part_matches as Record<string, DraftPartMatch>,
    }),
    ...(Array.isArray(d.unlinked_parts) && {
      unlinked_parts: d.unlinked_parts.filter(isPmDraftKey),
    }),
  };
}

/** `{ draft }`, the answer to opening, deciding on or rejecting a draft. */
export function parsePmDraftReply(body: unknown): PmDraftView {
  return parsePmDraftView(object(body, "answer").draft);
}

/** The answer to `Create draft`: a draft, or why there is none. */
export function parsePmDraftCreated(body: unknown): PmDraftCreated {
  const answer = object(body, "answer");
  if (answer.draft !== null)
    return { kind: "draft", draft: parsePmDraftView(answer.draft) };
  const reason = answer.reason as PmDraftNoneReason;
  if (!pmDraftNoneReasons.includes(reason))
    throw new SessionViewError("reason is unknown");
  return { kind: "none", reason };
}

export function parsePmDraftList(body: unknown): PmDraftList {
  const answer = object(body, "drafts");
  return {
    from_documents: bool(answer.from_documents, "from_documents"),
    available: bool(answer.available, "available"),
    drafts: list(answer.drafts, "drafts").map((raw, i) => {
      const path = `drafts.${i}`;
      const d = object(raw, path);
      return {
        id: str(d.id, `${path}.id`),
        asset: asset(d.asset, `${path}.asset`),
        title: textOrNull(d.title, `${path}.title`),
        source: origin(d.source, `${path}.source`),
        requested_by_name: str(
          d.requested_by_name,
          `${path}.requested_by_name`,
        ),
        created_at: str(d.created_at, `${path}.created_at`),
        counts: counts(d.counts, `${path}.counts`),
      };
    }),
  };
}

const errors: readonly PmDraftError["error"][] = [
  "not_found",
  "role_refused",
  "bad_request",
  "pm_asset_retired",
  "pm_draft_changed",
  "pm_draft_decided",
  "pm_draft_part_changed",
  "pm_draft_part_unlinked",
  "pm_procedure_unapproved",
];

/** A refusal from the draft routes, or null when it isn't one of theirs. */
export function parsePmDraftError(body: unknown): PmDraftError | null {
  if (!isObject(body)) return null;
  const error = body.error as PmDraftError["error"];
  if (!errors.includes(error)) return null;
  return {
    error,
    field: typeof body.field === "string" ? body.field : null,
    problem: typeof body.problem === "string" ? body.problem : null,
    index:
      typeof body.index === "number" && Number.isInteger(body.index)
        ? body.index
        : null,
  };
}

/** The PM detail's `ai_drafted`: null on a PM built by hand. */
export function parsePmAiMarks(value: unknown): PmAiMarks | null {
  if (value === null || value === undefined) return null;
  const m = object(value, "ai_drafted");
  return {
    draft_id: str(m.draft_id, "ai_drafted.draft_id"),
    approved_by_name: str(m.approved_by_name, "ai_drafted.approved_by_name"),
    approved_at: str(m.approved_at, "ai_drafted.approved_at"),
    fields: list(m.fields, "ai_drafted.fields").map((raw, i) => {
      const path = `ai_drafted.fields.${i}`;
      const f = object(raw, path);
      const at = key(f.key, `${path}.key`);
      const decision = f.decision as PmDraftDecision;
      if (!pmDraftDecisions.includes(decision))
        throw new SessionViewError(`${path}.decision is unknown`);
      return {
        key: at,
        decision,
        decided_by_name: str(f.decided_by_name, `${path}.decided_by_name`),
        source: fieldSource(f.source, `${path}.source`),
        ai_value: saved(at, f.ai_value, `${path}.ai_value`),
        saved_value: saved(at, f.saved_value, `${path}.saved_value`),
        current: bool(f.current, `${path}.current`),
      };
    }),
  };
}

/** The PM detail's `linked_procedures`: documents another PM owns. */
export function parseLinkedProcedures(value: unknown): string[] {
  return list(value ?? [], "linked_procedures").map((id, i) =>
    str(id, `linked_procedures.${i}`),
  );
}

export function parseAiAcceptance(body: unknown): AiAcceptance {
  const answer = object(body, "acceptance");
  return {
    features: list(answer.features, "features").map((raw, i) => {
      const path = `features.${i}`;
      const f = object(raw, path);
      const feature = f.feature as AiFeature;
      if (!aiFeatures.includes(feature))
        throw new SessionViewError(`${path}.feature is unknown`);
      let kept: AiKept | null = null;
      if (f.kept !== null) {
        const k = object(f.kept, `${path}.kept`);
        kept = {
          days: whole(k.days, `${path}.kept.days`),
          drafted: whole(k.drafted, `${path}.kept.drafted`),
          confirmed: whole(k.confirmed, `${path}.kept.confirmed`),
          edited: whole(k.edited, `${path}.kept.edited`),
          cleared: whole(k.cleared, `${path}.kept.cleared`),
        };
      }
      let proposals: AiProposalsDecided | null = null;
      if (f.proposals !== undefined) {
        const p = object(f.proposals, `${path}.proposals`);
        proposals = {
          days: whole(p.days, `${path}.proposals.days`),
          approved: whole(p.approved, `${path}.proposals.approved`),
          dismissed: whole(p.dismissed, `${path}.proposals.dismissed`),
        };
      }
      return { feature, on: bool(f.on, `${path}.on`), kept, proposals };
    }),
  };
}

/** The words both surfaces show that take nothing from the draft. */
export const pmDraftReviewCopy = perLanguage(() => ({
  draftWithHum: t("session.pm-draft-review.draftWithHum"),
  entryHead: t("session.pm-draft-review.entryHead"),
  fromDocument: t("session.pm-draft-review.fromDocument"),
  fromWords: t("session.pm-draft-review.fromWords"),
  pickAsset: t("session.pm-draft-review.pickAsset"),
  noDocuments: t("session.pm-draft-review.noDocuments"),
  wordsPlaceholder: t("session.pm-draft-review.wordsPlaceholder"),
  entryFoot: t("session.pm-draft-review.entryFoot"),
  cancel: t("session.pm-draft-review.cancel"),
  createDraft: t("session.pm-draft-review.createDraft"),
  emptyChecklist: t("session.pm-draft-review.emptyChecklist"),
  emptyChecklistAiOff: t("session.pm-draft-review.emptyChecklistAiOff"),
  drafting: t("session.pm-draft-review.drafting"),
  stopDrafting: t("session.pm-draft-review.stopDrafting"),
  reviewTitle: t("session.pm-draft-review.reviewTitle"),
  reviewTitleShort: t("session.pm-draft-review.reviewTitleShort"),
  backToForm: t("session.pm-draft-review.backToForm"),
  backToReview: t("session.pm-draft-review.backToReview"),
  approve: t("session.pm-draft-review.approve"),
  reject: t("session.pm-draft-review.reject"),
  confirm: t("session.pm-draft-review.confirm"),
  edit: t("session.pm-draft-review.edit"),
  clear: t("session.pm-draft-review.clear"),
  undo: t("session.pm-draft-review.undo"),
  aiChip: t("session.pm-draft-review.aiChip"),
  noSupportChip: t("session.pm-draft-review.noSupportChip"),
  noSupportHint: t("session.pm-draft-review.noSupportHint"),
  openDocument: t("session.pm-draft-review.openDocument"),
  schedule: t("session.pm-draft-review.schedule"),
  safety: t("session.pm-draft-review.safety"),
  safetyShort: t("session.pm-draft-review.safetyShort"),
  checklist: t("session.pm-draft-review.checklist"),
  parts: t("session.pm-draft-review.parts"),
  notDrafted: t("session.pm-draft-review.notDrafted"),
  openProcedure: t("session.pm-draft-review.openProcedure"),
  removeLink: t("session.pm-draft-review.removeLink"),
  pickAnother: t("session.pm-draft-review.pickAnother"),
  rejectTitle: t("session.pm-draft-review.rejectTitle"),
  rejectBody: t("session.pm-draft-review.rejectBody"),
  rejectReason: t("session.pm-draft-review.rejectReason"),
  keepReviewing: t("session.pm-draft-review.keepReviewing"),
  failedChip: t("session.pm-draft-review.failedChip"),
  failedTitle: t("session.pm-draft-review.failedTitle"),
  failedBody: t("session.pm-draft-review.failedBody"),
  loadFailedChip: t("session.pm-draft-review.loadFailedChip"),
  loadFailedTitle: t("session.pm-draft-review.loadFailedTitle"),
  tryAgain: t("session.pm-draft-review.tryAgain"),
  dismiss: t("session.pm-draft-review.dismiss"),
  offlineTitle: t("session.pm-draft-review.offlineTitle"),
  offlineBody: t("session.pm-draft-review.offlineBody"),
  draftFromWords: t("session.pm-draft-review.draftFromWords"),
  procedureNote: t("session.pm-draft-review.procedureNote"),
  acceptanceNote: (site: string) =>
    t("session.pm-draft-review.acceptanceNote", { site }),
  on: t("session.pm-draft-review.on"),
  off: t("session.pm-draft-review.off"),
}));

const labelKeys: Record<PmDraftPlanKey, () => string> = {
  title: () => t("session.pm-draft-review.label.title"),
  mode: () => t("session.pm-draft-review.label.mode"),
  interval_days: () => t("session.pm-draft-review.label.interval_days"),
  lead_days: () => t("session.pm-draft-review.label.lead_days"),
  estimated_hours: () => t("session.pm-draft-review.label.estimated_hours"),
  urgency: () => t("session.pm-draft-review.label.urgency"),
};

const groupOf = (at: PmDraftKey) =>
  at.startsWith("checklist.")
    ? "checklist"
    : at.startsWith("parts.")
      ? "parts"
      : null;
const placeOf = (at: PmDraftKey) => Number(at.split(".")[1] ?? 0);
const isPlan = (at: PmDraftKey): at is PmDraftPlanKey => groupOf(at) === null;

/** `Interval`, `Step 2`, `Part 1`. */
export function pmDraftLabel(at: PmDraftKey): string {
  if (isPlan(at)) return labelKeys[at]();
  return groupOf(at) === "checklist"
    ? t("session.pm-draft-review.label.step", { place: placeOf(at) })
    : t("session.pm-draft-review.label.part", { place: placeOf(at) });
}

/** A field's value in words, or null when empty. */
export function pmDraftValueText(
  at: PmDraftKey,
  value: unknown,
): string | null {
  if (value === null || value === undefined) return null;
  switch (at) {
    case "title":
      return String(value);
    case "mode":
      return value === "floating"
        ? t("session.pm-draft-review.floating")
        : t("session.pm-draft-review.fixed");
    case "interval_days":
      return t("session.pm-draft-review.everyDays", { count: Number(value) });
    case "lead_days":
      return t("session.pm-draft-review.days", { count: Number(value) });
    case "estimated_hours":
      return t("session.pm-draft-review.hours", { count: Number(value) });
    case "urgency":
      return urgencyLabels[value as keyof typeof urgencyLabels];
  }
  if (groupOf(at) === "parts")
    return pmPartLine(value as { name: string; quantity: number });
  const step = value as ChecklistStepFields;
  const limits = step.kind === "reading" ? limitsLine(step) : null;
  return limits
    ? t("session.pm-draft-review.stepWithLimits", { title: step.title, limits })
    : step.title;
}

export type PmDraftAction = "confirm" | "edit" | "clear" | "undo";

/** Where a field's words come from, as its link (or plain text) reads. */
export interface PmDraftSourceLink {
  /** Null for the planner's own words. */
  page: number | null;
  text: string;
  /** While its page shows beside the draft on the wide web. */
  textShown: string;
}

interface RowBase {
  key: PmDraftKey;
  label: string;
  /** What approving saves, in words; null when empty. */
  shown: string | null;
  /** The value as the form control takes it. */
  value: unknown;
  /** `Why: …`, while Hum's value is in play. */
  why: string | null;
  source: PmDraftSourceLink | null;
  /** The line under the field. */
  note: string | null;
  /** The buttons for this person, now: none offline or without the build row. */
  actions: PmDraftAction[];
  /** Whether the value itself can be typed in. */
  editable: boolean;
}

/** One field of the review; `state` decides how it looks (DESIGN.md table). */
export type PmDraftRow =
  | (RowBase & {
      state: "ai";
      drafted: string;
      why: string;
      source: PmDraftSourceLink;
      decidedBy: null;
      /** `Interval, drafted by Hum, not confirmed`. */
      accessibleName: string;
    })
  | (RowBase & {
      state: "confirmed" | "edited" | "cleared";
      drafted: string;
      decidedBy: string;
      note: string;
    })
  | (RowBase & {
      state: "no_support";
      drafted: null;
      /** Someone emptied a value they had typed; null when Hum found nothing. */
      decidedBy: string | null;
      hint: string;
    })
  | (RowBase & { state: "added"; drafted: null; decidedBy: string });

export type PmDraftSectionId = "schedule" | "checklist" | "parts";

export interface PmDraftSection {
  id: PmDraftSectionId;
  title: string;
  note: string | null;
  /** How many of its fields approving saves. */
  count: number;
  rows: PmDraftRow[];
}

export interface PmDraftViewer {
  /** The reader's own name, to say `you` for their decisions. */
  me: string | null;
  online: boolean;
}

function sourceLink(source: PmDraftSource | null): PmDraftSourceLink | null {
  if (!source) return null;
  if (source.kind === "description") {
    const text = t("session.pm-draft-review.fromDescription");
    return { page: null, text, textShown: text };
  }
  const text = source.heading
    ? t("session.pm-draft-review.pageHeading", {
        page: source.page,
        heading: source.heading,
      })
    : t("session.pm-draft-review.page", { page: source.page });
  return {
    page: source.page,
    text,
    textShown: t("session.pm-draft-review.shownOnRight", { link: text }),
  };
}

const fromText = (source: PmDraftSource | null) =>
  source?.kind === "page"
    ? t("session.pm-draft-review.fromPage", { page: source.page })
    : t("session.pm-draft-review.fromYourDescription");

function decidedNote(
  field: PmDraftField,
  drafted: string,
  mine: boolean,
  by: string,
): string {
  const from = fromText(field.source);
  switch (field.state) {
    case "confirmed":
      return mine
        ? t("session.pm-draft-review.confirmedByYou", { from })
        : t("session.pm-draft-review.confirmedBy", { name: by, from });
    case "edited":
      return mine
        ? t("session.pm-draft-review.editedByYou", { drafted, from })
        : t("session.pm-draft-review.editedBy", { name: by, drafted, from });
    default:
      return mine
        ? t("session.pm-draft-review.clearedByYou", { from })
        : t("session.pm-draft-review.clearedBy", { name: by, from });
  }
}

const gapKeys: Record<PmDraftPlanKey, () => [manual: string, words: string]> = {
  title: () => [
    t("session.pm-draft-review.gap.manual.title"),
    t("session.pm-draft-review.gap.words.title"),
  ],
  mode: () => [
    t("session.pm-draft-review.gap.manual.mode"),
    t("session.pm-draft-review.gap.words.mode"),
  ],
  interval_days: () => [
    t("session.pm-draft-review.gap.manual.interval_unverified"),
    t("session.pm-draft-review.gap.words.interval_unverified"),
  ],
  lead_days: () => [
    t("session.pm-draft-review.gap.manual.lead_days"),
    t("session.pm-draft-review.gap.words.lead_days"),
  ],
  estimated_hours: () => [
    t("session.pm-draft-review.gap.manual.estimated_hours"),
    t("session.pm-draft-review.gap.words.estimated_hours"),
  ],
  urgency: () => [
    t("session.pm-draft-review.gap.manual.urgency"),
    t("session.pm-draft-review.gap.words.urgency"),
  ],
};

/** `The manual gives no time for this job. Hum doesn't guess.` */
function pmDraftNoSupportNote(
  at: PmDraftPlanKey,
  origin: PmDraftOrigin["kind"],
): string {
  const [manual, words] = gapKeys[at]();
  return t("session.pm-draft-review.noSupport", {
    gap: origin === "document" ? manual : words,
  });
}

/** Whether this person can decide on the draft now: offline it is read only. */
export const pmDraftMayDecide = (view: PmDraftView, online: boolean) =>
  view.state === "ready" && view.may_decide && online;

function rowOf(
  view: PmDraftView,
  field: PmDraftField,
  label: string,
  viewer: PmDraftViewer,
): PmDraftRow {
  const may = pmDraftMayDecide(view, viewer.online);
  const shown = pmDraftValueText(field.key, field.value);
  const drafted = pmDraftValueText(field.key, field.ai_value);
  const source = sourceLink(field.source);
  const why = field.why
    ? t("session.pm-draft-review.why", { why: field.why })
    : null;
  const by = field.decided_by_name;
  const base = { key: field.key, label, value: field.value, shown };
  if (field.state === "ai" && drafted !== null && source && why)
    return {
      ...base,
      state: "ai",
      drafted,
      why,
      source,
      note: null,
      decidedBy: null,
      actions: may ? ["confirm", "edit", "clear"] : [],
      editable: false,
      accessibleName: t("session.pm-draft-review.aiName", { label }),
    };
  if (
    (field.state === "confirmed" ||
      field.state === "edited" ||
      field.state === "cleared") &&
    drafted !== null &&
    by !== null
  )
    return {
      ...base,
      state: field.state,
      drafted,
      why: field.state === "cleared" ? null : why,
      source,
      note: decidedNote(field, drafted, by === viewer.me, by),
      decidedBy: by,
      actions: may ? ["undo"] : [],
      editable: may && field.state !== "cleared",
    };
  if (field.state === "added" && by !== null)
    return {
      ...base,
      state: "added",
      drafted: null,
      why: null,
      source: null,
      note: null,
      decidedBy: by,
      actions: [],
      editable: may,
    };
  return {
    ...base,
    state: "no_support",
    drafted: null,
    why: null,
    source: null,
    note:
      by === null && isPlan(field.key)
        ? pmDraftNoSupportNote(field.key, view.source.kind)
        : null,
    decidedBy: by,
    hint:
      isPlan(field.key) && REQUIRED.includes(field.key)
        ? t("session.pm-draft-review.requiredNoSupportHint")
        : t("session.pm-draft-review.noSupportHint"),
    actions: [],
    editable: may,
  };
}

/**
 * The review's plates in order: Schedule, Checklist, Planned parts. A step or
 * part nobody drafted and nobody kept is left out; steps and parts are
 * numbered as they show.
 */
export function pmDraftSections(
  view: PmDraftView,
  viewer: PmDraftViewer,
): PmDraftSection[] {
  const plan = pmDraftPlanKeys.flatMap((at) => {
    const field = view.fields.find((f) => f.key === at);
    return field ? [rowOf(view, field, pmDraftLabel(at), viewer)] : [];
  });
  const listed = (group: "checklist" | "parts") =>
    view.fields
      .filter(
        (f) =>
          groupOf(f.key) === group &&
          !(f.state === "no_support" && f.ai_value === null),
      )
      .map((f, i) =>
        rowOf(
          view,
          f,
          group === "checklist"
            ? t("session.pm-draft-review.label.step", { place: i + 1 })
            : t("session.pm-draft-review.label.part", { place: i + 1 }),
          viewer,
        ),
      );
  const kept = (rows: PmDraftRow[]) =>
    rows.filter((r) => r.value !== null).length;
  const steps = listed("checklist");
  const parts = listed("parts");
  const cleared = steps.filter((r) => r.state === "cleared").length;
  const inPm = t("session.pm-draft-review.inPm", { count: kept(steps) });
  return [
    {
      id: "schedule",
      title: t("session.pm-draft-review.schedule"),
      note: view.start_on
        ? t("session.pm-draft-review.scheduleNote", {
            asset: view.asset.name,
            day: dayWithYear(view.start_on),
          })
        : t("session.pm-draft-review.scheduleNoteNoDay", {
            asset: view.asset.name,
          }),
      count: kept(plan),
      rows: plan,
    },
    {
      id: "checklist",
      title: t("session.pm-draft-review.checklist"),
      note:
        cleared > 0
          ? t("session.pm-draft-review.inPmCleared", {
              inPm,
              cleared: String(cleared),
            })
          : inPm,
      count: kept(steps),
      rows: steps,
    },
    {
      id: "parts",
      title: t("session.pm-draft-review.parts"),
      note: null,
      count: kept(parts),
      rows: parts,
    },
  ];
}

/** `6 still marked AI · 2 confirmed · 1 edited · 1 cleared`, zero parts left out. */
export function pmDraftCountLine(
  c: Pick<PmDraftCounts, "confirmed" | "edited" | "cleared"> & { ai?: number },
): string {
  return [
    c.ai ? t("session.pm-draft-review.count.ai", { n: c.ai }) : null,
    c.confirmed
      ? t("session.pm-draft-review.count.confirmed", { n: c.confirmed })
      : null,
    c.edited
      ? t("session.pm-draft-review.count.edited", { n: c.edited })
      : null,
    c.cleared
      ? t("session.pm-draft-review.count.cleared", { n: c.cleared })
      : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

export interface PmDraftBanner {
  /** `AI · 10`: what Hum drafted. */
  chip: string;
  title: string;
  /** Below `768px` and on phones: `Hum drafted 10 fields`. */
  titleShort: string;
  body: string;
  counts: string;
  /** Below `768px`: the counts, then that nothing is a PM yet. */
  countsShort: string;
}

export function pmDraftBanner(view: PmDraftView): PmDraftBanner {
  const count = view.counts.drafted;
  const document = view.source.kind === "document";
  const counts = pmDraftCountLine(view.counts);
  return {
    chip: t("session.pm-draft-review.chip", { n: count }),
    title: document
      ? t("session.pm-draft-review.bannerManual", { count })
      : t("session.pm-draft-review.bannerWords", { count }),
    titleShort: t("session.pm-draft-review.bannerShort", { count }),
    body: document
      ? t("session.pm-draft-review.proposalManual")
      : t("session.pm-draft-review.proposalWords"),
    counts,
    countsShort: counts
      ? t("session.pm-draft-review.countsShort", { counts })
      : t("session.pm-draft-review.nothingYet"),
  };
}

/** `Air Compressor AC-2 · drafted from “Compressor service manual, rev C”, 84 pages`. */
export function pmDraftSubtitle(
  view: Pick<PmDraftView, "asset" | "source">,
  short = false,
): string {
  const { asset, source } = view;
  if (source.kind === "description")
    return t("session.pm-draft-review.subtitleWords", { asset: asset.name });
  const title = source.title ?? source.file_name ?? "";
  if (short)
    return t("session.pm-draft-review.subtitleShort", {
      asset: asset.name,
      title,
    });
  return source.pages_total === null
    ? t("session.pm-draft-review.subtitleNoPages", { asset: asset.name, title })
    : t("session.pm-draft-review.subtitle", {
        asset: asset.name,
        title,
        count: source.pages_total,
      });
}

/**
 * A document's place under its name in the source choice: `On Air Compressor
 * AC-2 · 84 pages`. The page count shows only once Hum has read it.
 */
export function pmDraftDocumentPlace(document: {
  on: "asset" | "asset_type";
  name: string;
  pages: number | null;
}): string {
  const on =
    document.on === "asset"
      ? t("session.pm-draft-review.onAsset", { name: document.name })
      : t("session.pm-draft-review.onAssetType", { name: document.name });
  return document.pages === null
    ? on
    : t("session.pm-draft-review.withPages", { on, count: document.pages });
}

/** `Reading “Compressor service manual, rev C”, 84 pages. You can keep building by hand.` */
export function pmDraftReading(title: string, pages: number | null): string {
  return pages === null
    ? t("session.pm-draft-review.readingNoPages", { title })
    : t("session.pm-draft-review.reading", { title, count: pages });
}

/** The fields Hum's PM can't be saved without, in the order the form shows them. */
const REQUIRED: readonly PmDraftPlanKey[] = [
  "title",
  "interval_days",
  "lead_days",
];

export interface PmDraftApproving {
  /** What `Approve and save PM` does now. */
  line: string;
  /** Required fields still empty: approving stops at the first. */
  missing: PmDraftPlanKey[];
  missingLine: string | null;
  /** Whether `Approve and save PM` is the page's one filled button. */
  filled: boolean;
}

export function pmDraftApproving(view: PmDraftView): PmDraftApproving {
  const { ai } = view.counts;
  const missing = REQUIRED.filter(
    (at) => (view.fields.find((f) => f.key === at)?.value ?? null) === null,
  );
  const decided = pmDraftCountLine({ ...view.counts, ai: 0 });
  return {
    line:
      ai > 0
        ? t("session.pm-draft-review.stillMarked", { count: ai })
        : decided
          ? t("session.pm-draft-review.noneMarked", { counts: decided })
          : t("session.pm-draft-review.noneMarkedNothing"),
    missing,
    missingLine:
      missing.length > 0
        ? t("session.pm-draft-review.missing", {
            count: missing.length,
            fields: andList(missing.map((at) => labelKeys[at]())),
          })
        : null,
    filled: ai === 0 && missing.length === 0,
  };
}

// The phone's Hermes has no Intl.ListFormat (#501), so the catalog joins.
function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  if (items.length === 2)
    return t("session.pm-draft-review.listTwo", {
      first: items[0] ?? "",
      last,
    });
  return t("session.pm-draft-review.listMany", {
    rest: items.slice(0, -1).join(", "),
    last,
  });
}

/** The first field the review opens on: the first still marked AI. */
export function pmDraftFirstKey(view: PmDraftView): PmDraftKey | null {
  const rows = pmDraftSections(view, { me: null, online: false }).flatMap(
    (s) => s.rows,
  );
  return (
    rows.find((r) => r.state === "ai")?.key ??
    rows.find((r) => r.source !== null)?.key ??
    null
  );
}

const QUOTE_MARKS: Record<string, string> = {
  "'": "['‘’]",
  "‘": "['‘’]",
  "’": "['‘’]",
  '"': '["“”]',
  "“": '["“”]',
  "”": '["“”]',
};

/**
 * The text around the quoted words, so they can be marked in the text itself.
 * Case, spacing and typographic marks don't count, as when Hum checked the
 * quote. Null when the words can't be found.
 */
export function pmDraftQuoteSplit(
  text: string,
  quote: string,
): { before: string; quote: string; after: string } | null {
  let pattern = "";
  for (const part of quote.trim().split(/(\s+)/u)) {
    if (/^\s+$/u.test(part)) {
      pattern += "\\s+";
      continue;
    }
    for (const char of part)
      pattern +=
        QUOTE_MARKS[char] ??
        (/[-‐-―−]/u.test(char)
          ? "[-‐-―−]"
          : char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
  if (pattern === "") return null;
  const found = new RegExp(pattern, "iu").exec(text);
  if (!found) return null;
  return {
    before: text.slice(0, found.index),
    quote: found[0],
    after: text.slice(found.index + found[0].length),
  };
}

export interface PmDraftPlate {
  kind: "page" | "words";
  title: string;
  /** `Technical document on Air Compressor AC-2 · showing the page for Interval`. */
  context: string;
  /** `42 / 84`; null for the planner's words. */
  pageOf: string | null;
  page: number | null;
  /** The page or the words; null when Hum kept no text for the page. */
  text: string | null;
  marked: { before: string; quote: string; after: string } | null;
  foot: string;
  /** Said once, politely, when the plate changes. */
  announce: string;
}

/** What the source plate shows for one field, or null when it has no source. */
export function pmDraftSourcePlate(
  view: PmDraftView,
  at: PmDraftKey,
  me: string | null,
): PmDraftPlate | null {
  const field = view.fields.find((f) => f.key === at);
  const source = field?.source;
  if (!field || !source) return null;
  const label =
    pmDraftSections(view, { me, online: false })
      .flatMap((s) => s.rows)
      .find((r) => r.key === at)?.label ?? pmDraftLabel(at);
  if (source.kind === "page" && view.source.kind === "document") {
    const text =
      view.cited_pages.find((p) => p.page === source.page)?.text ?? null;
    return {
      kind: "page",
      title: view.source.title ?? view.source.file_name ?? "",
      context: t("session.pm-draft-review.plateDocument", {
        asset: view.asset.name,
        label,
      }),
      pageOf:
        view.source.pages_total === null
          ? String(source.page)
          : t("session.pm-draft-review.pageOf", {
              page: source.page,
              total: view.source.pages_total,
            }),
      page: source.page,
      text,
      marked: text === null ? null : pmDraftQuoteSplit(text, source.quote),
      foot: t("session.pm-draft-review.plateFootPage", { label }),
      announce: t("session.pm-draft-review.announcePage", {
        page: source.page,
        label,
      }),
    };
  }
  if (view.source.kind !== "description") return null;
  const text = view.source.text;
  return {
    kind: "words",
    title: t("session.pm-draft-review.yourDescription"),
    context:
      view.requested_by_name === me
        ? t("session.pm-draft-review.plateWordsYou", { label })
        : t("session.pm-draft-review.plateWords", {
            name: view.requested_by_name,
            label,
          }),
    pageOf: null,
    page: null,
    text,
    marked: pmDraftQuoteSplit(text, source.quote),
    foot: t("session.pm-draft-review.plateFootWords", { label }),
    announce: t("session.pm-draft-review.announceWords", { label }),
  };
}

export interface PmDraftSafety {
  /** The linked procedure, as approved; Hum never changes its text. */
  procedure: PmDraftProcedure | null;
  /** `Version 3`. */
  version: string | null;
  note: string;
}

/** The safety block: the linked procedure and why, or why none is linked. */
export function pmDraftSafety(
  view: PmDraftView,
  timeZone: string,
): PmDraftSafety {
  const procedure =
    view.procedures.find((p) => p.document_id === view.procedure_id) ?? null;
  const page = view.safety_left_out[0];
  if (procedure) {
    const approved = t("session.pm-draft-review.safetyApproved", {
      name: procedure.approved_by_name,
      day: dayOn(procedure.approved_at, timeZone),
    });
    return {
      procedure,
      version: t("session.pm-draft-review.version", {
        number: procedure.number,
      }),
      note: [
        approved,
        page === undefined
          ? null
          : t("session.pm-draft-review.safetyBecause", { page }),
        t("session.pm-draft-review.safetyNever"),
      ]
        .filter((part) => part !== null)
        .join(" "),
    };
  }
  if (view.source.kind === "description")
    return {
      procedure: null,
      version: null,
      note: readsAsSafety(view.source.text)
        ? t("session.pm-draft-review.noProcedureWordsNamed")
        : t("session.pm-draft-review.noProcedureWords"),
    };
  return {
    procedure: null,
    version: null,
    note: t("session.pm-draft-review.noProcedure"),
  };
}

/** Why Hum made no draft, in plain words, and whether to offer typed words. */
export function pmDraftNoneText(
  reason: PmDraftNoneReason,
  site: string,
): { title: string; body: string; offerWords: boolean } {
  const words = (title: string, body: string) => ({
    title,
    body,
    offerWords: true,
  });
  switch (reason) {
    case "ai_off":
      return {
        title: t("session.pm-draft-review.aiOffTitle"),
        body: t("session.pm-draft-review.aiOff", { site }),
        offerWords: false,
      };
    case "unavailable":
      return {
        title: t("session.pm-draft-review.failedTitle"),
        body: t("session.pm-draft-review.failedBody"),
        offerWords: false,
      };
    case "document_no_text":
      return words(
        t("session.pm-draft-review.noTextTitle"),
        t("session.pm-draft-review.noText"),
      );
    case "document_not_pdf":
      return words(
        t("session.pm-draft-review.notPdfTitle"),
        t("session.pm-draft-review.notPdf"),
      );
    case "document_unreadable":
      return words(
        t("session.pm-draft-review.unreadableTitle"),
        t("session.pm-draft-review.unreadable"),
      );
    case "document_locked":
      return words(
        t("session.pm-draft-review.lockedTitle"),
        t("session.pm-draft-review.locked"),
      );
    case "document_too_large":
      return words(
        t("session.pm-draft-review.tooLargeTitle"),
        t("session.pm-draft-review.tooLarge"),
      );
  }
}

/** A refusal in words, or null where the PM form's own field error shows it. */
export function pmDraftErrorText(error: PmDraftError): string | null {
  switch (error.error) {
    case "pm_draft_changed":
      return t("session.pm-draft-review.error.changed");
    case "pm_draft_decided":
      return t("session.pm-draft-review.error.decided");
    case "pm_procedure_unapproved":
      return t("session.pm-draft-review.error.unapproved");
    case "pm_asset_retired":
      return t("session.pm-draft-review.error.retired");
    case "role_refused":
    case "not_found":
      return t("session.pm-draft-review.error.gone");
    case "pm_draft_part_unlinked":
      return null;
    case "pm_draft_part_changed":
      return t("session.pm-part-choice.changed");
    case "bad_request":
      return error.field === null
        ? t("session.pm-draft-review.error.field")
        : null;
  }
}

const UNSET: unique symbol = Symbol("unset");

function typedOf(form: PmDraft, fresh: PmDraft): Record<string, unknown> {
  const typed: Record<string, unknown> = {};
  const keep = (at: PmDraftPlanKey, value: unknown) => {
    if (value === UNSET) return;
    const kept = pmDraftValue(at, value);
    if (kept !== undefined) typed[at] = kept;
  };
  const whole = (text: string) =>
    /^\d+$/.test(text.trim()) ? Number(text.trim()) : UNSET;
  if (form.title.trim() !== fresh.title.trim()) keep("title", form.title);
  if (form.mode !== fresh.mode) keep("mode", form.mode);
  if (form.interval_days.trim() !== fresh.interval_days.trim())
    keep("interval_days", whole(form.interval_days));
  if (form.lead_days.trim() !== fresh.lead_days.trim())
    keep("lead_days", whole(form.lead_days));
  if (form.estimated_hours.trim() !== fresh.estimated_hours.trim())
    keep("estimated_hours", estimateValue(form.estimated_hours) ?? UNSET);
  if (form.urgency !== fresh.urgency) keep("urgency", form.urgency);
  const checklist = form.checklist
    .map((step) => pmDraftValue("checklist.1", step))
    .filter((step) => step !== undefined);
  const parts = form.parts
    .map((part) =>
      pmDraftValue("parts.1", {
        ...part,
        quantity: Number(part.quantity.trim().replace(",", ".")),
      }),
    )
    .filter((part) => part !== undefined);
  if (checklist.length > 0) typed.checklist = checklist;
  if (parts.length > 0) typed.parts = parts;
  return typed;
}

/**
 * The body `Create draft` sends from New PM. A field that differs from a fresh
 * form is the planner's own: Hum drafts around it and never marks it AI. One
 * Hum can't save yet is left to the draft; an emptied start date goes back to
 * the fresh form's, because the review has no start date to fill in.
 */
export function pmDraftCreateBody(
  form: PmDraft,
  from: { document_id: string } | { description: string },
  fresh: PmDraft,
): Record<string, unknown> {
  const typed = typedOf(form, fresh);
  const start = form.start_on.trim();
  return {
    asset_id: form.asset_id,
    ...from,
    start_on: isDay(start) ? start : fresh.start_on,
    ...(Object.keys(typed).length > 0 && { typed }),
  };
}

export type PmDraftSave =
  | {
      kind: "send";
      body: {
        revision: number;
        field: PmDraftKey;
        decision: PmDraftAction;
        value?: unknown;
      };
    }
  /** Saved as it was: nothing to record. */
  | { kind: "unchanged" }
  | { kind: "invalid" };

/** One of a row's buttons, as the body `…/fields` takes. */
export function pmDraftActionBody(
  view: PmDraftView,
  at: PmDraftKey,
  decision: "confirm" | "clear" | "undo",
): Extract<PmDraftSave, { kind: "send" }>["body"] {
  return { revision: view.revision, field: at, decision };
}

/**
 * What saving an opened field records. Saving Hum's value unchanged confirms
 * it; a value the person typed, saved unchanged, records nothing; an empty
 * field clears.
 */
export function pmDraftSaveField(
  view: PmDraftView,
  at: PmDraftKey,
  value: unknown,
): PmDraftSave {
  const field = view.fields.find((f) => f.key === at);
  const current = field?.value ?? null;
  const send = (decision: PmDraftAction, typed?: unknown): PmDraftSave => ({
    kind: "send",
    body: {
      revision: view.revision,
      field: at,
      decision,
      ...(typed !== undefined && { value: typed }),
    },
  });
  if (value === null || value === undefined || value === "")
    return current === null ? { kind: "unchanged" } : send("clear");
  const kept = pmDraftValue(at, value);
  if (kept === undefined) return { kind: "invalid" };
  if (field?.state === "ai" && samePmDraftValue(kept, field.ai_value))
    return send("confirm");
  if (current !== null && samePmDraftValue(kept, current))
    return { kind: "unchanged" };
  return send("edit", kept);
}

/** The key a new step or part takes: the next place in its list. */
export function pmDraftNextKey(
  view: PmDraftView,
  group: "checklist" | "parts",
): PmDraftKey {
  const taken = view.fields.filter((f) => groupOf(f.key) === group).length;
  return `${group}.${taken + 1}`;
}

/** The body `Approve and save PM` sends: the person's own fields beside Hum's. */
export function pmDraftApproveBody(
  view: PmDraftView,
  form: Pick<PmDraft, "sub_type_id" | "default_crew_id" | "start_on"> & {
    tolerance_share?: number | null;
  },
): Record<string, unknown> {
  return {
    revision: view.revision,
    procedure_id: view.procedure_id,
    start_on: form.start_on.trim() || view.start_on,
    sub_type_id: form.sub_type_id || null,
    default_crew_id: form.default_crew_id || null,
    ...(form.tolerance_share !== undefined && {
      tolerance_share: form.tolerance_share,
    }),
  };
}

export interface PmSavedProvenance {
  /** `9 fields drafted by Hum · 7 confirmed, 2 edited by Priya Nair on 12 Dec 2026`. */
  plate: string | null;
  plan: Partial<Record<PmDraftPlanKey, string>>;
  /** By the PM's own step and part order; null where nothing is noted. */
  checklist: (string | null)[];
  parts: (string | null)[];
  /** Under a linked procedure. */
  procedure: string;
  foot: string;
}

/** `12 Dec 2026` in the site's time zone. */
function dayOn(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(at));
}

function markNote(mark: PmAiMark): string | null {
  if (!mark.current || mark.decision === "cleared") return null;
  if (mark.ai_value === null)
    return t("session.pm-draft-review.savedTyped", {
      name: mark.decided_by_name,
    });
  const where =
    mark.source?.kind === "page"
      ? t("session.pm-draft-review.savedPage", { page: mark.source.page })
      : t("session.pm-draft-review.savedWords");
  return mark.decision === "edited"
    ? t("session.pm-draft-review.savedEdited", {
        name: mark.decided_by_name,
        where,
      })
    : t("session.pm-draft-review.savedConfirmed", {
        name: mark.decided_by_name,
        where,
      });
}

/**
 * Where each field of a saved PM came from. A note belongs to the approved
 * version: a field changed since loses it.
 */
export function pmSavedProvenance(
  marks: PmAiMarks,
  pm: { checklist: readonly unknown[]; parts: readonly unknown[] },
  timeZone: string,
): PmSavedProvenance {
  const drafted = marks.fields.filter(
    (m) =>
      m.ai_value !== null &&
      (m.decision === "confirmed" || m.decision === "edited"),
  );
  const confirmed = drafted.filter((m) => m.decision === "confirmed").length;
  const edited = drafted.filter((m) => m.decision === "edited").length;
  const plate =
    drafted.length === 0
      ? null
      : t("session.pm-draft-review.savedPlate", {
          count: drafted.length,
          decided: [
            confirmed
              ? t("session.pm-draft-review.savedConfirmedCount", {
                  n: confirmed,
                })
              : null,
            edited
              ? t("session.pm-draft-review.savedEditedCount", { n: edited })
              : null,
          ]
            .filter((part) => part !== null)
            .join(", "),
          name: marks.approved_by_name,
          day: dayOn(marks.approved_at, timeZone),
        });
  const plan: Partial<Record<PmDraftPlanKey, string>> = {};
  for (const mark of marks.fields) {
    const note = isPlan(mark.key) ? markNote(mark) : null;
    if (note && isPlan(mark.key)) plan[mark.key] = note;
  }
  const notesFor = (
    group: "checklist" | "parts",
    items: readonly unknown[],
  ) => {
    const unused = marks.fields.filter(
      (m) => groupOf(m.key) === group && markNote(m) !== null,
    );
    return items.map((item) => {
      const at = unused.findIndex((m) => samePmDraftValue(m.saved_value, item));
      if (at === -1) return null;
      const [mark] = unused.splice(at, 1);
      return mark ? markNote(mark) : null;
    });
  };
  const cleared = marks.fields.flatMap((m) => {
    if (m.decision !== "cleared" || m.ai_value === null) return [];
    const from =
      m.source?.kind === "page"
        ? t("session.pm-draft-review.fromPage", { page: m.source.page })
        : t("session.pm-draft-review.savedWords");
    const group = groupOf(m.key);
    return [
      group === "checklist"
        ? t("session.pm-draft-review.savedClearedStep", { from })
        : group === "parts"
          ? t("session.pm-draft-review.savedClearedPart", { from })
          : t("session.pm-draft-review.savedClearedField", {
              label: pmDraftLabel(m.key),
              from,
            }),
    ];
  });
  return {
    plate,
    plan,
    checklist: notesFor("checklist", pm.checklist),
    parts: notesFor("parts", pm.parts),
    procedure: t("session.pm-draft-review.procedureNote"),
    foot: [...cleared, t("session.pm-draft-review.savedAudit")].join(" "),
  };
}

/** `14 of 22 drafted fields confirmed unchanged · 64%`, then the rest. */
export function aiKeptLines(kept: AiKept): {
  line: string;
  detail: string | null;
} {
  if (kept.drafted === 0)
    return {
      line: t("session.pm-draft-review.keptNothing", { days: kept.days }),
      detail: null,
    };
  return {
    line: t("session.pm-draft-review.kept", {
      confirmed: kept.confirmed,
      count: kept.drafted,
      percent: Math.round((kept.confirmed / kept.drafted) * 100),
    }),
    detail: [
      t("session.pm-draft-review.keptDays", { days: kept.days }),
      kept.edited
        ? t("session.pm-draft-review.count.edited", { n: kept.edited })
        : null,
      kept.cleared
        ? t("session.pm-draft-review.count.cleared", { n: kept.cleared })
        : null,
    ]
      .filter((part) => part !== null)
      .join(" · "),
  };
}

/** `3 of 5 proposals approved unchanged · 60%`, then the rest. */
export function aiProposalLines(decided: AiProposalsDecided): {
  line: string;
  detail: string | null;
} {
  const { days, approved, dismissed } = decided;
  const count = approved + dismissed;
  if (count === 0)
    return {
      line: t("session.pm-draft-review.keptNothing", { days }),
      detail: null,
    };
  return {
    line: t("session.pm-interval-proposal.rate", {
      approved,
      count,
      percent: Math.round((approved / count) * 100),
    }),
    detail: [
      t("session.pm-draft-review.keptDays", { days }),
      dismissed
        ? t("session.pm-interval-proposal.rateDismissed", { n: dismissed })
        : null,
    ]
      .filter((part) => part !== null)
      .join(" · "),
  };
}

function acceptanceWhere(feature: AiFeature, on: boolean): string | null {
  if (feature === "approver_brief" && on)
    return aiOverviewCopy.sends(AI_FEATURES[feature].sends.map((s) => s.label));
  if (feature === "pm_drafts") return t("session.pm-draft-review.keptWhere");
  if (feature === "pm_interval_proposals")
    return t("session.pm-interval-proposal.rateWhere");
  return null;
}

export interface AiAcceptanceRow {
  feature: AiFeature;
  label: string;
  /** Where people meet the feature, or what the enabled approver’s brief sends. */
  where: string | null;
  /** `On` or `Off`, as text: only an Admin changes it. */
  state: string;
  kept: { line: string; detail: string | null } | null;
}

/** A Manager's `AI settings`: each feature, on or off, and how often kept. */
export function aiAcceptanceRows(answer: AiAcceptance): AiAcceptanceRow[] {
  return answer.features.map(({ feature, on, kept, proposals }) => ({
    feature,
    label: AI_FEATURES[feature].label,
    where: acceptanceWhere(feature, on),
    state: on
      ? t("session.pm-draft-review.on")
      : t("session.pm-draft-review.off"),
    kept: kept
      ? aiKeptLines(kept)
      : proposals
        ? aiProposalLines(proposals)
        : null,
  }));
}
