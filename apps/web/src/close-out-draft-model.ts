import {
  type CloseOutDraft as AiDraft,
  type CloseOutAiField,
  type CloseOutCommand,
  type CloseOutState,
  type CloseOutValues,
  type ConfirmReason,
  closeOutChangesProblem,
  type DraftEdits,
  type DraftProposal,
  draftOffer,
  draftOfferCount,
  draftPendingFor,
  draftProvenance,
  durationText,
  followUpTitleProblem,
  type Media,
  type PartUsed,
  type PickLists,
  type ProposalField,
  proposalFieldLabels,
  proposalFields,
  siteLanguageLabels,
  type WorkOrderDetail,
} from "@hum/session";
import { closeOutCopy as words } from "./close-out-copy.ts";
import type { CloseOutRole } from "./close-out-model.ts";
import { nameplateCopy } from "./nameplate-copy.ts";

// Close-out from a spoken note on the web (#165; AI rules 4, 6 and 9; DESIGN
// "AI proposal" and "Close-out states for the build"): what the proposal
// block shows in each state, which rows Hum offers, what Confirm all sends,
// the provenance lines after it, and whether Complete waits for the typed
// fields. Hum's own rules come from `@hum/session` (`draftOffer`,
// `draftProvenance`, `closeOutMissing`).

const draftOf = (detail: Pick<WorkOrderDetail, "closeout_draft">) =>
  detail.closeout_draft ?? null;

/**
 * Whether the site drafts this work order's close-out, as the web can tell:
 * Hum makes a draft only where AI drafting is on, so a draft that isn't one
 * AI being off stopped stands for "drafting here". No draft is no drafting;
 * the close-out by hand is unchanged.
 */
const drafting = (draft: AiDraft | null) =>
  draft !== null &&
  !(draft.state === "failed" && draft.failed_reason === "ai_off");

const liveRecording = (media: readonly Media[]) =>
  media.some(
    (m) => m.kind === "recording" && m.deleted_at === null && !m.purged_at,
  );

/** An AI draft is on its way, so Complete waits for no typed field (WO rules 10 and 11). */
export function webDraftPending(
  detail: Pick<WorkOrderDetail, "closeout_draft" | "media">,
): boolean {
  const draft = draftOf(detail);
  return (
    draftPendingFor({
      drafting: drafting(draft),
      recording: liveRecording(detail.media),
      draft,
    }) === true
  );
}

const TYPED = ["problem", "cause", "remedy", "parts"] as const;

/**
 * Whether Complete confirms the close-out first: a typed field is required,
 * nobody confirmed, and every typed field Hum needs is there. With a draft
 * pending and fields still empty, the confirm waits for the draft.
 */
export function confirmBeforeComplete(state: CloseOutState): boolean {
  return (
    state.unconfirmed &&
    !state.missing.some((f) => (TYPED as readonly string[]).includes(f))
  );
}

// The proposal block.

export type ProposalRowState = "ai" | "edited" | "left_out";

export interface ProposalRow {
  field: ProposalField;
  label: string;
  value: string;
  /** `ai` carries the cobalt AI mark: still Hum's value, not confirmed. */
  state: ProposalRowState;
}

export type ProposalView =
  | {
      kind: "drafting";
      /** `Drafting from your 0:42 note…`. */
      line: string;
      /** One skeleton row per field Hum may still fill. */
      skeletons: ProposalField[];
    }
  | { kind: "failed"; line: string }
  | {
      kind: "ready";
      /** `AI · 4`: the fields Hum filled that it offers. */
      chip: string;
      chipLabel: string;
      excerpt: string;
      /** The whole transcript in the language spoken, for Show original. */
      transcript: string;
      /** Show original has more to show than the excerpt. */
      more: boolean;
      /** `Spoken in Spanish · fields in English`, or null when they match. */
      language: string | null;
      rows: ProposalRow[];
      proposal: DraftProposal;
      offer: DraftProposal;
    };

const EXCERPT_CHARS = 160;

/** The transcript's start, cut at a word, with an ellipsis when cut. */
export function transcriptExcerpt(transcript: string): {
  text: string;
  cut: boolean;
} {
  const flat = transcript.replace(/\s+/g, " ").trim();
  const chars = [...flat];
  if (chars.length <= EXCERPT_CHARS) return { text: flat, cut: false };
  const head = chars.slice(0, EXCERPT_CHARS).join("");
  const space = head.lastIndexOf(" ");
  return {
    text: `${(space > EXCERPT_CHARS / 2 ? head.slice(0, space) : head).trimEnd()}…`,
    cut: true,
  };
}

const englishNames = new Intl.DisplayNames(["en"], { type: "language" });
const primary = (tag: string) => tag.split("-")[0]?.toLowerCase() ?? tag;

/** `Spanish` for `es` or `es-MX`. */
export function languageName(tag: string): string {
  const base = primary(tag);
  const known = siteLanguageLabels[base as keyof typeof siteLanguageLabels];
  if (known) return known;
  try {
    return englishNames.of(base) ?? tag;
  } catch {
    return tag;
  }
}

/** The language meta line, or null when Hum heard the site's language. */
export function languageLine(
  spoken: string | null,
  fields: string,
): string | null {
  if (!spoken || primary(spoken) === primary(fields)) return null;
  return words.draft.spoken(languageName(spoken), languageName(fields));
}

/** A proposal value as one line. */
export function proposalValueText(
  field: ProposalField,
  value: DraftProposal[ProposalField],
): string {
  if (value === null) return words.notGiven;
  if (field === "follow_up")
    return words.draft.followUp((value as { title: string }).title);
  if (field === "parts_used") {
    const parts = value as PartUsed[];
    return parts.length === 0
      ? words.noPartsUsed
      : parts.map((p) => words.partLine(p.name, p.quantity)).join(", ");
  }
  return (value as { text: string }).text;
}

const TYPED_PROPOSAL: readonly ProposalField[] = [
  "problem",
  "cause",
  "remedy",
  "parts_used",
];

/**
 * The proposal block for the work order's draft, or null when none shows:
 * no draft, a draft dismissed or confirmed, or one AI being off stopped
 * (AI rule 11: the close-out by hand is unchanged). Offered rows are only
 * the fields `values` (what the person sees typed) still has empty.
 */
export function proposalView({
  draft,
  values,
  edits,
  media,
  viewerId,
}: {
  draft: AiDraft | null;
  values: CloseOutValues | null;
  edits: DraftEdits;
  media: readonly Media[];
  viewerId: string;
}): ProposalView | null {
  if (!draft || !drafting(draft)) return null;
  const source = media.find((m) => m.id === draft.source_media_id) ?? null;
  const own = source?.created_by === viewerId;
  if (draft.state === "drafting")
    return {
      kind: "drafting",
      line: words.draft.drafting(
        source?.duration_ms != null ? durationText(source.duration_ms) : null,
        own,
      ),
      skeletons: [
        ...TYPED_PROPOSAL.filter(
          (f) => (values?.[f as keyof CloseOutValues] ?? null) === null,
        ),
        "follow_up",
      ],
    };
  if (draft.state === "failed")
    return { kind: "failed", line: words.draft.failed(own) };
  if (draft.state !== "ready" || !draft.proposal) return null;
  const offer = draftOffer(draft.proposal, values);
  const count = draftOfferCount(offer);
  const rows: ProposalRow[] = proposalFields
    .filter((f) => offer[f] !== null)
    .map((field) => {
      const edited = field in edits;
      const value = edits[field];
      return {
        field,
        label: proposalFieldLabels[field],
        value: edited
          ? value === null || value === undefined
            ? words.draft.leftOut
            : proposalValueText(field, value)
          : proposalValueText(field, offer[field]),
        state: !edited ? "ai" : value === null ? "left_out" : "edited",
      };
    });
  const transcript = draft.transcript ?? "";
  const excerpt = transcriptExcerpt(transcript);
  const language = languageLine(draft.spoken_language, draft.language);
  return {
    kind: "ready",
    chip: nameplateCopy.aiChip(count),
    chipLabel: words.draft.chipLabel(count),
    excerpt: excerpt.text,
    transcript,
    more: excerpt.cut || language !== null,
    language,
    rows,
    proposal: draft.proposal,
    offer,
  };
}

// Editing a row before confirming.

/** The close-out values a row editor starts from: the row's value in its own field. */
export function rowSeed(
  field: Exclude<ProposalField, "follow_up">,
  value: DraftProposal[ProposalField] | undefined,
): CloseOutValues {
  return {
    problem: null,
    cause: null,
    remedy: null,
    parts_used: null,
    note: null,
    [field]: value ?? null,
  };
}

/**
 * The edits after a row editor's Done: Hum's own value again drops the
 * edit, so the row keeps its AI mark and confirms unchanged.
 */
export function withRowEdit(
  edits: DraftEdits,
  offer: DraftProposal,
  field: ProposalField,
  value: DraftProposal[ProposalField],
): DraftEdits {
  const next: DraftEdits = { ...edits };
  if (JSON.stringify(value) === JSON.stringify(offer[field]))
    delete next[field];
  else Object.assign(next, { [field]: value });
  return next;
}

/** What is wrong with a row's edited value, in words, or null. */
export function rowEditProblem(
  field: ProposalField,
  value: DraftProposal[ProposalField],
  lists: PickLists | null,
): string | null {
  if (field === "follow_up") {
    const problem = followUpTitleProblem(
      (value as { title: string } | null)?.title ?? "",
    );
    return problem === "blank"
      ? words.draft.titleBlank
      : problem === "too_long"
        ? words.draft.titleLong
        : null;
  }
  if (value === null)
    return field === "parts_used" ? words.missingParts : words.otherBlank;
  if (!lists) return null;
  const found = closeOutChangesProblem({ [field]: value }, lists);
  if (!found) return null;
  switch (found.problem) {
    case "too_long":
      return field === "parts_used" ? words.partLong : words.otherLong;
    case "entry_unknown":
      return words.entryGone;
    case "part_name_blank":
      return words.partBlank;
    case "quantity":
      return words.quantity;
    case "too_many_parts":
      return words.tooManyParts;
    default:
      return words.otherBlank;
  }
}

/** The person's edits, limited to the rows Hum still offers against `seen`. */
export function offeredEdits(
  proposal: DraftProposal,
  seen: CloseOutValues | null,
  edits: DraftEdits,
): DraftEdits {
  const offer = draftOffer(proposal, seen);
  const out: DraftEdits = {};
  for (const field of proposalFields)
    if (field in edits && offer[field] !== null)
      Object.assign(out, { [field]: edits[field] ?? null });
  return out;
}

/** Confirm all, by the technician: Hum's values and the edits into empty fields. */
export function confirmDraftCommand(
  proposal: DraftProposal,
  seen: CloseOutValues,
  edits: DraftEdits,
): Extract<CloseOutCommand, { kind: "confirm_draft" }> {
  return {
    kind: "confirm_draft",
    seen,
    proposal,
    edits: offeredEdits(proposal, seen, edits),
  };
}

/** Confirm all in someone's place (Q8), with why. */
export function confirmDraftForCommand(
  proposal: DraftProposal,
  seen: CloseOutValues,
  forId: string,
  reason: ConfirmReason,
  note: string,
  leaveOutFollowUp = false,
): Extract<CloseOutCommand, { kind: "confirm_draft_for" }> {
  return {
    kind: "confirm_draft_for",
    seen,
    proposal,
    edits: leaveOutFollowUp ? { follow_up: null } : {},
    for: forId,
    reason,
    note: note.trim() === "" ? null : note.trim(),
  };
}

// After confirming (AI rule 6).

/** The close-out field each provenance line sits under. */
export type ProvenanceField = "problem" | "cause" | "remedy" | "parts";

/**
 * `Drafted by Hum · confirmed by Dana Reyes` under each field that still
 * holds what a confirm saved; a typed field, or one changed since, has none.
 */
export function provenanceLines(
  values: CloseOutValues | null,
  ledger: readonly CloseOutAiField[] | undefined,
): Partial<Record<ProvenanceField, string>> {
  const found = draftProvenance(values, ledger ?? []);
  const out: Partial<Record<ProvenanceField, string>> = {};
  if (found.problem) out.problem = found.problem;
  if (found.cause) out.cause = found.cause;
  if (found.remedy) out.remedy = found.remedy;
  if (found.parts_used) out.parts = found.parts_used;
  return out;
}

/** The draft still asks someone to decide: drafting, ready or failed. */
export function draftOpen(
  detail: Pick<WorkOrderDetail, "closeout_draft">,
): boolean {
  const draft = draftOf(detail);
  return (
    drafting(draft) &&
    (draft?.state === "drafting" ||
      draft?.state === "ready" ||
      draft?.state === "failed")
  );
}

/** WO rule 8 lets a Supervisor Complete work. Q8 still applies to another person's draft. */
export function draftConfirmation(
  detail: Pick<WorkOrderDetail, "closeout_draft" | "media">,
  viewerId: string,
  role: CloseOutRole,
  mayConfirmFor: boolean,
): { role: CloseOutRole; speakerId: string | undefined } {
  const speakerId = draftOpen(detail)
    ? detail.media.find((m) => m.id === detail.closeout_draft?.source_media_id)
        ?.created_by || undefined
    : undefined;
  if (role !== "edit" || !speakerId || speakerId === viewerId)
    return { role, speakerId };
  return { role: mayConfirmFor ? "confirm_for" : "read", speakerId };
}
