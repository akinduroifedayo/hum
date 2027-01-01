import { t } from "@hum/i18n/web";
import {
  type CloseOut,
  type CloseOutValues,
  closeOutValueFields,
  type DraftEdits,
  type DraftProposal,
  type CloseOutValueField as Field,
  type PartUsed,
  pickLists,
  proposalFields,
  seenMatches,
  type WorkOrderDetail,
} from "@hum/session";
import { closeOutCopy as words } from "../close-out-copy.ts";
import { proposalView } from "../close-out-draft-model.ts";
import {
  type CloseOutDraft,
  type CloseOutForm,
  closeOutChanges,
  draftOfCloseOut,
  editCloseOutForm,
  quantityWaits,
  reenteredParts,
  savedSince,
  seenOf,
  valuesOfDraft,
  withSaved,
} from "../close-out-model.ts";

export type Press = "save" | "complete" | "confirm_draft";
export type Attempt = { press: Press; partial: boolean; noteOnly?: boolean };
type Choice = "mine" | "saved";
export interface Review {
  action: Attempt | null;
  fields: Partial<Record<Field, { choice?: Choice; again: boolean }>>;
  consent: string[];
  moved: (keyof DraftEdits)[];
  proposedRows: string[];
  saved: CloseOutDraft;
  check: boolean;
  unanswered?: { expected: CloseOutValues; edited: ReadonlySet<Field> };
  /** The unresolved check is for this press on Hum's draft, not for a save. */
  lostDraft?: LostDraft | undefined;
  revision: number;
}
/** A press on Hum's draft that Hum never answered, and the draft's recording. */
export interface LostDraft {
  press: "dismiss_draft" | "retry_draft";
  source: string | undefined;
}

export function reviewFields(review: Review) {
  // Follow the controls on the page, independently of the API field order.
  const order = [...pickLists, "component", "parts_used", "note"] as const;
  return order.filter((key) => review.fields[key]);
}

/** Occurrences, not a set: a second identical saved line needs a second match. */
export function omissions(saved: PartUsed[] | null, draft: CloseOutDraft) {
  const left = [...(valuesOfDraft(draft).parts_used ?? [])];
  return (saved ?? []).filter((row) => {
    const i = left.findIndex(
      (p) => p.name.trim() === row.name && p.quantity === row.quantity,
    );
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

export function duplicates(draft: CloseOutDraft) {
  const groups = new Map<string, string[]>();
  for (const row of draft.parts) {
    const name = row.name.trim();
    if (name) groups.set(name, [...(groups.get(name) ?? []), row.quantity]);
  }
  return [...groups]
    .filter(([, rows]) => rows.length > 1)
    .map(([name, rows]) => ({ name, rows, id: JSON.stringify([name, rows]) }));
}

export function outstanding(review: Review, draft: CloseOutDraft) {
  return reviewFields(review).filter((key) => {
    const choice = review.fields[key]?.choice;
    return (
      !choice ||
      (key === "parts_used" &&
        choice === "mine" &&
        duplicates(draft).some((d) => !review.consent.includes(d.id)))
    );
  });
}

export function choose(review: Review, field: Field, choice: Choice): Review {
  return {
    ...review,
    fields: { ...review.fields, [field]: { choice, again: false } },
  };
}

function copyField(target: CloseOutDraft, source: CloseOutDraft, key: Field) {
  if (key === "parts_used") {
    target.parts = source.parts;
    target.noParts = source.noParts;
  } else Object.assign(target, { [key]: source[key] });
}

/** Keep the controls independent of what the next explicit press will send. */
export function selectedDraft(
  form: CloseOutForm,
  preserve?: ReadonlySet<Field>,
) {
  if (!form.review) return form.draft;
  const selected = { ...form.draft };
  const saved = form.review.saved;
  for (const field of reviewFields(form.review))
    if (!preserve?.has(field) && form.review.fields[field]?.choice === "saved")
      copyField(selected, saved, field);
  return selected;
}

export function refreshGuest(
  form: CloseOutForm,
  answer: CloseOut | null,
  id: () => string,
  edits: DraftEdits,
  action: Attempt | null,
  readAfterPatch?: CloseOutValues,
): CloseOutForm {
  if (savedSince(form.held, answer)) return form;
  const latest = seenOf(answer);
  const changed = closeOutChanges(form.held, latest);
  // A reopened pending save unlocks against the page immediately. Its
  // first reconciliation read may still be in flight. Compare the
  // submitted fields it changes just as if it landed before the failure.
  if (form.recovered?.compareUntil) {
    const edited = new Set(form.edited);
    for (const key of form.recovered.unresolved)
      if (key in changed) edited.add(key);
    form = {
      ...form,
      edited,
      recovered:
        readAfterPatch === form.recovered.compareUntil
          ? { ...form.recovered, compareUntil: undefined }
          : form.recovered,
    };
  }
  if (!Object.keys(changed).length) return { ...form, held: answer };
  const receipts = [form.sending, ...(form.uncertain ?? [])];
  const own = receipts.find((r) => r && seenMatches(r.expected, answer));
  if (
    own &&
    form.review &&
    own === form.uncertain?.[0] &&
    !outstanding(form.review, form.draft).length
  ) {
    // Check again observed the entire selected list and all other fields.
    // Retire this comparison, without sending the action again.
    return withSaved(
      {
        ...form,
        review: undefined,
        draft: selectedDraft(form, form.review.unanswered?.edited),
      },
      answer,
      id,
    );
  }
  if (own && !form.review) return withSaved(form, answer, id);
  const old = form.review;
  const fields = { ...old?.fields };
  const moved = [...(old?.moved ?? [])];
  const proposedRows = [...(old?.proposedRows ?? [])];
  const local = closeOutChanges(form.held, valuesOfDraft(form.draft));
  const different = closeOutChanges(answer, valuesOfDraft(form.draft));
  let reopened = false;
  for (const key of closeOutValueFields) {
    if (!(key in changed)) continue;
    const fromProposal =
      key in edits && !moved.includes(key as keyof DraftEdits);
    const mine =
      (key in local || (key === "parts_used" && reenteredParts(form))) &&
      key in different &&
      (!form.recovered?.unresolved.includes(key) || form.edited?.has(key));
    if (!fields[key] && !mine && !fromProposal && !action?.partial) continue;
    if (
      !fields[key] &&
      receipts.some((r) => r && !(key in closeOutChanges(r.expected, latest)))
    )
      continue;
    fields[key] = { again: !!fields[key] };
    reopened = true;
  }
  if (!old && !reopened) return withSaved(form, answer, id);
  // Move proposal edits into their ordinary controls once, keeping row IDs.
  const typed = { ...form.draft };
  for (const key of [...pickLists, "parts_used"] as const) {
    const value = edits[key];
    if (!value || moved.includes(key) || key in local) continue;
    moved.push(key);
    if (key === "parts_used") {
      const parts = draftOfCloseOut(
        { ...latest, parts_used: edits.parts_used ?? null },
        id,
      );
      copyField(typed, parts, key);
      proposedRows.push(...parts.parts.map((p) => p.id));
    } else Object.assign(typed, { [key]: value });
  }
  const base = editCloseOutForm(form, typed);
  const next = withSaved(base, answer, id);
  // Only the initial parts comparison uses the occurrence-aware merge.
  for (const key of closeOutValueFields) {
    if (
      fields[key] &&
      (key !== "parts_used" || old?.fields.parts_used || typed.noParts)
    )
      copyField(next.draft, typed, key);
  }
  // The saved alternative can become the editable draft on a reply or
  // on a read. Allocate once per occurrence, including identical rows.
  const saved = draftOfCloseOut(latest, id);
  if (old && !("parts_used" in changed)) saved.parts = old.saved.parts;
  return {
    ...next,
    reviewed: latest,
    review: {
      fields,
      saved,
      moved,
      proposedRows,
      action: action ?? old?.action ?? null,
      consent: "parts_used" in changed ? [] : (old?.consent ?? []),
      revision: (old?.revision ?? 0) + Number(reopened),
      check: old?.check ?? false,
      ...(!action && old?.unanswered ? { unanswered: old.unanswered } : {}),
      ...(old?.lostDraft ? { lostDraft: old.lostDraft } : {}),
    },
  };
}

/** A read answers a lost Dismiss or Try again. It says nothing about an
 * older save, so every choice and answer stays as the read left it. */
export function checkedDraft(form: CloseOutForm): CloseOutForm {
  const { review } = form;
  return review
    ? { ...form, review: { ...review, check: false, lostDraft: undefined } }
    : form;
}

/** What a read shows of Hum's draft. It can't show who changed it. */
export function draftSays(
  lost: LostDraft,
  detail: Pick<WorkOrderDetail, "closeout_draft" | "media">,
  viewerId: string,
): string {
  const draft = detail.closeout_draft ?? null;
  if (draft?.state === "dismissed") return words.draft.dismissedToast;
  if (draft?.state === "confirmed") return words.draft.confirmedToast;
  const view = proposalView({
    draft,
    values: null,
    edits: {},
    media: detail.media,
    viewerId,
  });
  if (!view) return t("web.guestChoice.checkedInProgress");
  if (view.kind !== "ready") return view.line;
  return lost.press === "dismiss_draft" &&
    draft?.source_media_id === lost.source
    ? t("web.guestChoice.stillProposed")
    : words.draft.heading;
}

/** A read proves current contents, never the author of a write. Retire
 * only the selected answers it actually shows. Keep divergent choices
 * and any newer typing independent of the read. */
export function checkedChoices(form: CloseOutForm): CloseOutForm {
  const review = form.review;
  if (!review) return form;
  const fields = { ...review.fields };
  const draft = { ...form.draft };
  if (review.unanswered) {
    const different = closeOutChanges(
      review.unanswered.expected,
      seenOf(form.held),
    );
    const selected = selectedDraft(form, review.unanswered.edited);
    for (const key of reviewFields(review)) {
      if (key in different) continue;
      copyField(draft, selected, key);
      delete fields[key];
    }
  }
  return {
    ...form,
    draft,
    review: Object.keys(fields).length
      ? { ...review, fields, check: false, revision: review.revision + 1 }
      : undefined,
  };
}

/** Whether the guest changed an answer after the press that Hum never
 * answered and hasn't saved it. What staff saved since is not their edit. */
export function newerEdits(
  form: CloseOutForm,
  sent: CloseOutValues | undefined,
  edited: ReadonlySet<Field>,
): boolean {
  const now = valuesOfDraft(form.draft);
  const since = closeOutChanges(sent ?? seenOf(form.held), now);
  return (Object.keys(closeOutChanges(form.held, now)) as Field[]).some(
    (key) =>
      key in since &&
      (edited.has(key) || (key === "parts_used" && quantityWaits(form.draft))),
  );
}

export interface Confirmation {
  source: string;
  offer: DraftProposal;
  edits: DraftEdits;
}

/** A confirmation settles the proposal as sent. Later row decisions belong
 * to the editable close-out, including explicit blanks and No parts used. */
export function readGuest(
  form: CloseOutForm,
  detail: WorkOrderDetail,
  id: () => string,
  edits: DraftEdits,
  action: Attempt | null,
  readAfterPatch?: CloseOutValues,
): CloseOutForm {
  const sent = form.confirmation;
  const decision = detail.closeout_draft;
  if (
    !sent ||
    decision?.state !== "confirmed" ||
    decision.source_media_id !== sent.source
  )
    return refreshGuest(
      form,
      detail.closeout,
      id,
      edits,
      action,
      readAfterPatch,
    );

  const next = checkedChoices(
    refreshGuest(
      { ...form, confirmation: undefined },
      detail.closeout,
      id,
      {},
      null,
    ),
  );
  const saved = seenOf(next.held);
  const local = closeOutChanges(next.held, valuesOfDraft(next.draft));
  const changes: DraftEdits = {};
  for (const key of proposalFields) {
    const original = sent.offer[key];
    if (original === null || key in local || form.review?.moved.includes(key))
      continue;
    const before = key in sent.edits ? sent.edits[key] : original;
    const after = key in edits ? edits[key] : original;
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    if (key === "follow_up") {
      next.followUpEdit =
        "follow_up" in edits ? (edits.follow_up ?? null) : sent.offer.follow_up;
      continue;
    }
    Object.assign(changes, {
      [key]: key === "parts_used" && after === null ? [] : after,
    });
  }
  const wanted = { ...saved, ...changes };
  const fields = Object.keys(closeOutChanges(next.held, wanted)) as Field[];
  if (!fields.length) return next;
  const draft = { ...next.draft };
  const replacement = draftOfCloseOut(wanted, id);
  const review: Review = next.review ?? {
    fields: {},
    saved: draftOfCloseOut(saved, id),
    moved: [],
    proposedRows: [],
    action: null,
    consent: [],
    revision: 0,
    check: false,
  };
  for (const key of fields) {
    copyField(draft, replacement, key);
    review.fields[key] = { again: false };
  }
  if (fields.includes("parts_used")) {
    review.consent = [];
    review.proposedRows = draft.parts.map((row) => row.id);
  }
  return {
    ...editCloseOutForm(next, draft),
    reviewed: saved,
    review: { ...review, revision: review.revision + 1 },
  };
}
