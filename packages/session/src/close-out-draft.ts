import { t } from "@hum/i18n/session";
import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutValues,
  closeOutChangesProblem,
  type DraftEdits,
  type DraftFollowUp,
  type DraftProposal,
  followUpTitleProblem,
  livePicks,
  normaliseCloseOutChanges,
  OTHER_KEY,
  type PickLists,
  type PickValue,
  type ProposalField,
  parseDraftEdits,
  parseDraftProposal,
  proposalFields,
} from "./close-out.ts";
import { isObject } from "./parse.ts";

// Close-out from a photo and a spoken note (#165; WO rules 10, 11; AI rules
// 1, 4, 6, 9, 10). Hum's AI drafts problem, cause, remedy, parts used and a
// follow-up from a work order's recording, never time worked. The draft is
// its own record beside the close-out, so the close-out's fields only ever
// hold what a person typed or accepted, and typed values always win: Hum
// offers a field only while it is empty. Every decision on a drafted field
// is kept as an add-only ledger row (AI rule 6).

export const draftStates = [
  "drafting",
  "ready",
  "failed",
  "dismissed",
  "confirmed",
] as const;
export type DraftState = (typeof draftStates)[number];

/**
 * Why Hum couldn't draft. Every one reads the same to the technician
 * ("Hum couldn't draft from your note"); the reason is for Admins and logs.
 */
export const draftFailures = [
  /** The provider didn't answer, or answered with an error. */
  "unreachable",
  /** It answered, but not in the documented shape. */
  "malformed",
  /** AI was switched off, or the feature, before the draft was sent. */
  "ai_off",
  /** The recording's bytes are gone, or longer than Hum sends. */
  "recording_unavailable",
] as const;
export type DraftFailure = (typeof draftFailures)[number];

/** The longest transcript Hum keeps from a provider. */
export const MAX_TRANSCRIPT_CHARS = 20_000;
/** The longest recording Hum sends to draft from: about 20 minutes of speech. */
export const MAX_DRAFT_RECORDING_BYTES = 10 * 1024 * 1024;
/** The largest close-out photo Hum sends with it. */
export const MAX_DRAFT_PHOTO_BYTES = 1_100_000;
/** Base64 text for `bytes` bytes. */
export const base64Chars = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** A BCP 47 language tag as a provider names the spoken language: `es`, `pt-BR`. */
const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
export const isLanguageTag = (v: unknown): v is string =>
  typeof v === "string" && LANGUAGE_TAG.test(v);

export interface CloseOutDraft {
  /** The work order's id: one draft per work order. */
  id: string;
  site_id: string;
  state: DraftState;
  /** The recording it was drafted from, and its digest then: one draft per digest. */
  source_media_id: string;
  source_digest: string;
  /** In the language spoken (AI rule 9); null until Hum has drafted. */
  transcript: string | null;
  spoken_language: string | null;
  /** The site's language the fields were drafted in. */
  language: string;
  proposal: DraftProposal | null;
  failed_reason: DraftFailure | null;
  attempts: number;
  /** Who dismissed or confirmed it. */
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  /** When it was confirmed; set once, never cleared, so retention can count from it. */
  confirmed_at: string | null;
  /** When Hum last wrote it: "drafted after sync at 11:30". */
  updated_at: string | null;
  version: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const chars = (s: string) => [...s].length;

export function closeOutDraftOf(row: unknown): CloseOutDraft | null {
  if (!isObject(row)) return null;
  const orderId = id(row.id);
  const site = id(row.site_id);
  const media = id(row.source_media_id);
  const state = draftStates.find((s) => s === row.state);
  if (!orderId || !site || !media || !state) return null;
  const proposal =
    row.proposal === null || row.proposal === undefined
      ? null
      : parseDraftProposal(row.proposal);
  if (row.proposal && !proposal) return null;
  return {
    id: orderId,
    site_id: site,
    state,
    source_media_id: media,
    source_digest: text(row.source_digest) ?? "",
    transcript: text(row.transcript),
    spoken_language: isLanguageTag(row.spoken_language)
      ? row.spoken_language
      : null,
    language: text(row.language) ?? "en",
    proposal,
    failed_reason: draftFailures.find((f) => f === row.failed_reason) ?? null,
    attempts: typeof row.attempts === "number" ? row.attempts : 1,
    decided_by: text(row.decided_by),
    decided_by_name: text(row.decided_by_name),
    decided_at: time(row.decided_at),
    confirmed_at: time(row.confirmed_at),
    updated_at: time(row.updated_at),
    version: typeof row.version === "number" ? row.version : 0,
  };
}

// The ledger (AI rule 6).

export const draftDecisions = ["confirmed", "edited", "dismissed"] as const;
export type DraftDecision = (typeof draftDecisions)[number];

/** One decision on one drafted field. Values are `DraftProposal` field values. */
export interface CloseOutAiField {
  id: string;
  work_order_id: string;
  field: ProposalField;
  decision: DraftDecision;
  ai_value: unknown;
  /** What was saved: Hum's value, the person's, or null when left out. */
  saved_value: unknown;
  decided_by: string;
  decided_by_name: string | null;
  /** Confirmed in this technician's place (Q8). */
  decided_for: string | null;
  decided_for_name: string | null;
  /** The follow-up work order a kept follow-up made. */
  follow_up_id: string | null;
  created_at: string;
}

export function closeOutAiFieldOf(row: unknown): CloseOutAiField | null {
  if (!isObject(row)) return null;
  const rowId = id(row.id);
  const order = id(row.work_order_id);
  const field = proposalFields.find((f) => f === row.field);
  const decision = draftDecisions.find((d) => d === row.decision);
  const at = time(row.created_at);
  // A database row names the author `created_by`; Hum's answer, `decided_by`.
  const by = text(row.created_by) ?? text(row.decided_by);
  if (!rowId || !order || !field || !decision || !at || !by) return null;
  return {
    id: rowId,
    work_order_id: order,
    field,
    decision,
    ai_value: row.ai_value ?? null,
    saved_value: row.saved_value ?? null,
    decided_by: by,
    decided_by_name: text(row.decided_by_name),
    decided_for: id(row.decided_for),
    decided_for_name: text(row.decided_for_name),
    follow_up_id: id(row.follow_up_id),
    created_at: at,
  };
}

// What the provider answers.

const hasExactly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length &&
  Object.keys(value).every((k) => keys.includes(k));

/** `{ key }` from the site's live list, or `{ key: "other", text }`. */
function answerPick(
  value: unknown,
  list: PickLists[keyof PickLists],
): PickValue | null | undefined {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  if (value.key === OTHER_KEY) {
    if (!hasExactly(value, ["key", "text"]) || typeof value.text !== "string")
      return undefined;
    const typed = value.text.trim();
    return typed === "" || chars(typed) > 200
      ? undefined
      : { key: OTHER_KEY, text: typed };
  }
  if (!hasExactly(value, ["key"]) || typeof value.key !== "string")
    return undefined;
  const entry = livePicks(list).find((e) => e.key === value.key);
  return entry ? { key: entry.key, text: entry.name } : undefined;
}

export interface DraftAnswer {
  transcript: string;
  spoken_language: string;
  proposal: DraftProposal;
}

const ANSWER_KEYS = [
  "transcript",
  "spoken_language",
  "problem",
  "cause",
  "remedy",
  "parts_used",
  "follow_up",
];

/**
 * The provider's answer exactly as README's "Connect AI" documents it, held
 * against the work type's lists at the site, or null: an unknown key, a
 * pick that isn't a live entry or Other with words, a bad part or quantity,
 * or a follow-up with no title all make the whole answer a failure. Time
 * worked is never part of it.
 */
export function parseDraftAnswer(
  body: unknown,
  lists: PickLists,
): DraftAnswer | null {
  if (!isObject(body) || !hasExactly(body, ANSWER_KEYS)) return null;
  const { transcript, spoken_language } = body;
  if (
    typeof transcript !== "string" ||
    transcript.trim() === "" ||
    chars(transcript) > MAX_TRANSCRIPT_CHARS ||
    !isLanguageTag(spoken_language)
  )
    return null;
  const problem = answerPick(body.problem, lists.problem);
  const cause = answerPick(body.cause, lists.cause);
  const remedy = answerPick(body.remedy, lists.remedy);
  if (problem === undefined || cause === undefined || remedy === undefined)
    return null;
  const rest = parseDraftEdits({
    parts_used: body.parts_used,
    follow_up: body.follow_up,
  });
  if (!rest) return null;
  const parts = rest.parts_used ?? null;
  if (parts && closeOutChangesProblem({ parts_used: parts }, lists) !== null)
    return null;
  const followUp = rest.follow_up ?? null;
  if (followUp && followUpTitleProblem(followUp.title)) return null;
  return {
    transcript: transcript.trim(),
    spoken_language,
    proposal: {
      problem,
      cause,
      remedy,
      parts_used:
        parts?.map((p) => ({ name: p.name.trim(), quantity: p.quantity })) ??
        null,
      follow_up: followUp && { title: followUp.title.trim() },
    },
  };
}

// Offering and confirming.

type TypedField = Exclude<ProposalField, "follow_up">;
const TYPED_FIELDS: readonly TypedField[] = [
  "problem",
  "cause",
  "remedy",
  "parts_used",
];

const isEmpty = (closeOut: CloseOutValues | null, field: TypedField) =>
  (closeOut?.[field] ?? null) === null;

/**
 * What Hum offers from a proposal now: each drafted field the close-out
 * still has empty (typed values win, through drafting, failure and Try
 * again), and a drafted follow-up. The rest are null.
 */
export function draftOffer(
  proposal: DraftProposal,
  closeOut: CloseOutValues | null,
): DraftProposal {
  const offer = { ...proposal };
  for (const field of TYPED_FIELDS)
    if (!isEmpty(closeOut, field)) offer[field] = null;
  return offer;
}

/** The fields Hum filled, for the `AI · N` chip. */
export function draftOfferCount(offer: DraftProposal): number {
  return proposalFields.filter((f) => offer[f] !== null).length;
}

export interface DraftLedgerEntry {
  field: ProposalField;
  decision: DraftDecision;
  ai_value: DraftProposal[ProposalField];
  saved_value: DraftProposal[ProposalField] | null;
}

export type DraftConfirmProblem = {
  field: ProposalField;
  problem:
    | "not_offered"
    | "blank"
    | "too_long"
    | "entry_unknown"
    | "part_name_blank"
    | "quantity"
    | "too_many_parts";
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * What confirming a draft writes (AI rules 4 and 6): Hum's value, or the
 * person's edit, into each offered field, and a ledger entry per offered
 * field saying whether it was confirmed unchanged, edited or left out
 * (an edit of null; Parts used left out saves "No parts used"). A follow-up kept or edited comes back to be made. An
 * edit on a field Hum didn't offer is refused: a person types those as a
 * normal close-out edit.
 */
export function draftConfirmation(
  proposal: DraftProposal,
  closeOut: CloseOutValues | null,
  edits: DraftEdits,
  lists: PickLists,
):
  | {
      values: CloseOutChanges;
      followUp: DraftFollowUp | null;
      ledger: DraftLedgerEntry[];
    }
  | DraftConfirmProblem {
  const offer = draftOffer(proposal, closeOut);
  for (const field of proposalFields)
    if (field in edits && offer[field] === null)
      return { field, problem: "not_offered" };
  const typed: CloseOutChanges = {};
  for (const field of TYPED_FIELDS) {
    const edit = edits[field];
    if (field in edits && edit !== null && edit !== undefined)
      Object.assign(typed, { [field]: edit });
  }
  const problem = closeOutChangesProblem(typed, lists);
  if (problem)
    return {
      field: problem.field as ProposalField,
      problem: problem.problem as DraftConfirmProblem["problem"],
    };
  const followTitle = edits.follow_up?.title;
  if (followTitle !== undefined) {
    const titleProblem = followUpTitleProblem(followTitle);
    if (titleProblem) return { field: "follow_up", problem: titleProblem };
  }
  const normal = normaliseCloseOutChanges(typed, lists);
  const values: CloseOutChanges = {};
  const ledger: DraftLedgerEntry[] = [];
  for (const field of TYPED_FIELDS) {
    const ai = offer[field];
    if (ai === null) continue;
    if (!(field in edits)) {
      Object.assign(values, normaliseCloseOutChanges({ [field]: ai }, lists));
      ledger.push({
        field,
        decision: "confirmed",
        ai_value: ai,
        saved_value: values[field] ?? null,
      });
    } else if (edits[field] === null) {
      // Parts used left out is an answer: no parts used (#837). It fills a
      // required Parts used, so the confirmed close-out can close. A pick
      // left out stays empty.
      if (field === "parts_used") values.parts_used = [];
      ledger.push({
        field,
        decision: "dismissed",
        ai_value: ai,
        saved_value: null,
      });
    } else {
      const saved = normal[field] ?? null;
      Object.assign(values, { [field]: saved });
      ledger.push({
        field,
        decision: same(
          saved,
          normaliseCloseOutChanges({ [field]: ai }, lists)[field],
        )
          ? "confirmed"
          : "edited",
        ai_value: ai,
        saved_value: saved,
      });
    }
  }
  let followUp: DraftFollowUp | null = null;
  const aiFollow = offer.follow_up;
  if (aiFollow) {
    if (!("follow_up" in edits)) {
      followUp = aiFollow;
      ledger.push({
        field: "follow_up",
        decision: "confirmed",
        ai_value: aiFollow,
        saved_value: aiFollow,
      });
    } else if (edits.follow_up === null) {
      ledger.push({
        field: "follow_up",
        decision: "dismissed",
        ai_value: aiFollow,
        saved_value: null,
      });
    } else {
      followUp = { title: (followTitle ?? "").trim() };
      ledger.push({
        field: "follow_up",
        decision: followUp.title === aiFollow.title ? "confirmed" : "edited",
        ai_value: aiFollow,
        saved_value: followUp,
      });
    }
  }
  return { values, followUp, ledger };
}

/**
 * Whether Complete may go ahead without the typed fields because an AI
 * draft is pending (#165): the work order has a live recording, the site
 * drafts close-outs (`drafting`; null when that isn't known here) and no
 * one dismissed its draft. Null: not known here, so Hum decides.
 */
export function draftPendingFor({
  drafting,
  recording,
  draft,
}: {
  drafting: boolean | null;
  recording: boolean;
  draft: Pick<CloseOutDraft, "state"> | null;
}): boolean | null {
  if (!recording || draft?.state === "dismissed") return false;
  return drafting;
}

/**
 * The provenance line under each close-out field Hum drafted (AI rule 6,
 * DESIGN "Close-out states for the build"): `Drafted by Hum · confirmed by
 * Dana Reyes` or `· edited by`, while the field still holds what was saved
 * then. A field typed by hand, or changed by hand since, has none.
 */
export function draftProvenance(
  closeOut: CloseOutValues | null,
  ledger: readonly CloseOutAiField[],
): Partial<Record<TypedField, string>> {
  const out: Partial<Record<TypedField, string>> = {};
  for (const field of TYPED_FIELDS) {
    const last = ledger
      .filter((e) => e.field === field && e.decision !== "dismissed")
      .at(-1);
    if (!last || !same(last.saved_value, closeOut?.[field] ?? null)) continue;
    const who =
      last.decided_by_name ?? t("session.close-out-draft.draftProvenance.who");
    const forWhom = last.decided_for_name
      ? t("session.close-out-draft.draftProvenance.forWhom", {
          decided_for_name: last.decided_for_name,
        })
      : "";
    out[field] = t(
      last.decision === "confirmed"
        ? "session.close-out-draft.draftProvenance.confirmed"
        : "session.close-out-draft.draftProvenance.edited",
      { who, forWhom },
    );
  }
  return out;
}

/** The close-out values to compare a confirm's `seen` against. */
export const closeOutValuesOf = (c: CloseOut | null): CloseOutValues | null =>
  c && {
    problem: c.problem,
    cause: c.cause,
    remedy: c.remedy,
    parts_used: c.parts_used,
    note: c.note,
    // Left out when there is none, so a confirm reads as it did before #1725.
    ...(c.component && { component: c.component }),
  };
