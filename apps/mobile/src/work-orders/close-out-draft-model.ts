import {
  type CloseOut,
  type CloseOutAiField,
  type CloseOutDraft,
  type CloseOutState,
  type CloseOutValues,
  can,
  type DraftEdits,
  type DraftProposal,
  draftOffer,
  draftOfferCount,
  draftProvenance,
  durationText,
  firstNameOf,
  isLocked,
  type ProposalField,
  proposalFieldLabels,
  proposalFields,
  type Role,
  type SiteCrew,
  type SitePerson,
  siteLanguageLabels,
  siteStepTime,
  type WorkOrderEvent,
  type WorkOrderPlan,
  type WorkOrderStatus,
} from "@hum/session";
import type { MediaItem } from "@hum/sync/device";
import type { KeyboardEvent, KeyboardMetrics } from "react-native";
import { closeOutCopy as words } from "./copy.ts";

export type DraftRecording = {
  speaker: string | null;
  durationMs: number | null;
  verifiedAt: string | null;
};

export type DraftSource = DraftRecording & {
  by: string | null;
  offline: boolean;
};

export function closeOutSourceOf(
  recording: DraftRecording | null,
  people: readonly Pick<SitePerson, "id" | "name">[],
  events: readonly WorkOrderEvent[],
  viewerId: string,
  recordedOffline: boolean,
): DraftSource {
  const speaker = recording?.speaker ?? null;
  const verifiedAt = recording?.verifiedAt ?? null;
  return {
    speaker,
    durationMs: recording?.durationMs ?? null,
    verifiedAt,
    by: people.find(({ id }) => id === speaker)?.name ?? null,
    offline:
      speaker === viewerId &&
      typeof verifiedAt === "string" &&
      (recordedOffline ||
        events.some(
          (event) =>
            event.to_status === "complete" &&
            event.made_offline &&
            event.made_at !== null &&
            event.made_at <= verifiedAt,
        )),
  };
}

/**
 * Who may decide Hum's draft as the job is now; nobody once it is Closed or
 * Cancelled. A supervisor may Complete the work without replacing its
 * speaker’s confirmation.
 */
export function draftDecisionOf(input: {
  status: WorkOrderStatus;
  speaker: string | null;
  viewer: { id: string; roles: readonly Role[] };
  canEdit: boolean;
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">;
  people: readonly Pick<SitePerson, "id" | "name">[];
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  timePersonIds: readonly string[];
}) {
  const { speaker, viewer, canEdit, plan, people, crews, timePersonIds } =
    input;
  if (isLocked(input.status)) return { kind: "read" as const };
  if (speaker === viewer.id && canEdit) return { kind: "own" as const };
  if (
    !speaker ||
    speaker === viewer.id ||
    !viewer.roles.some((role) => can(role, "confirmCloseOutForTechnician"))
  )
    return { kind: "read" as const };
  const assigned =
    plan.lead_id === speaker ||
    plan.assignee_ids.includes(speaker) ||
    crews.some(
      (crew) => crew.id === plan.crew_id && crew.member_ids.includes(speaker),
    ) ||
    timePersonIds.includes(speaker);
  const person = assigned ? people.find(({ id }) => id === speaker) : null;
  return person
    ? {
        kind: "standIn" as const,
        who: { ...person, first: firstNameOf(person.name) },
      }
    : { kind: "read" as const };
}

const language = (tag: string) => tag.split("-")[0]?.toLowerCase() ?? tag;

function languageName(tag: string): string {
  const base = language(tag);
  const known = siteLanguageLabels[base as keyof typeof siteLanguageLabels];
  if (known) return known;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(base) ?? tag;
  } catch {
    return tag;
  }
}

export function languageLine(spoken: string | null, fields: string) {
  return spoken && language(spoken) !== language(fields)
    ? words.ai.spoken(languageName(spoken), languageName(fields))
    : null;
}

export function draftValue(
  field: ProposalField,
  value: DraftProposal[ProposalField],
) {
  if (value === null) return words.ai.leftOut;
  if ("title" in value) return words.ai.followUp(value.title);
  if (Array.isArray(value))
    return value.length === 0
      ? words.noPartsUsed
      : value
          .map((part) => words.partLine(part.name, part.quantity))
          .join("\n");
  return field === "follow_up" ? words.ai.leftOut : value.text;
}

export function proposalOf(
  draft: CloseOutDraft | null,
  values: CloseOutValues | null,
  source: DraftSource,
) {
  if (!draft || draft.failed_reason === "ai_off") return null;
  if (draft.state === "drafting")
    return {
      kind: "drafting" as const,
      line: words.ai.drafting(
        source.durationMs === null ? null : durationText(source.durationMs),
      ),
      skeletons: proposalFields.filter(
        (field) => field === "follow_up" || values?.[field] == null,
      ),
    };
  if (draft.state === "failed") return { kind: "failed" as const };
  if (draft.state !== "ready" || !draft.proposal) return null;
  const offer = draftOffer(draft.proposal, values);
  const transcript = draft.transcript ?? "";
  const flat = transcript.replace(/\s+/g, " ").trim();
  const chars = [...flat];
  const cut = chars.length > 160;
  const head = chars.slice(0, 160).join("");
  const space = head.lastIndexOf(" ");
  const excerpt = cut
    ? `${(space > 80 ? head.slice(0, space) : head).trimEnd()}…`
    : flat;
  const languages = languageLine(draft.spoken_language, draft.language);
  return {
    kind: "ready" as const,
    offer,
    rows: proposalFields
      .filter((field) => offer[field] !== null)
      .map((field) => ({ field, label: proposalFieldLabels[field] })),
    count: draftOfferCount(offer),
    transcript,
    excerpt,
    languages,
    showOriginal: cut || languages !== null,
  };
}

export function offeredEdits(
  offer: DraftProposal,
  edits: DraftEdits,
): DraftEdits {
  return Object.fromEntries(
    proposalFields
      .filter((field) => offer[field] !== null && field in edits)
      .map((field) => [field, edits[field]]),
  );
}

/** A local file can be promised for sync once its capture was saved and accepted by the device. */
export function offlineCaptureLine(
  items: readonly Pick<
    MediaItem,
    "data" | "path" | "verified" | "refusal" | "missing" | "failure"
  >[],
) {
  const local = items.filter(
    (item) =>
      item.path &&
      !item.verified &&
      !item.refusal &&
      !item.missing &&
      !item.failure,
  );
  const photos = local.filter((item) => item.data.kind === "photo").length;
  const notes = local.filter((item) => item.data.kind === "recording").length;
  return words.ai.offline(photos, notes);
}

export function draftWaitingLine(mayDecide: boolean, source: DraftSource) {
  return !mayDecide && source.by ? words.waitingFor(source.by) : null;
}

/** Another version is another proposal: nothing typed carries over to it. */
export const attemptOf = (draft: CloseOutDraft) =>
  `${draft.id}:${draft.source_digest}:${draft.attempts}:${draft.version}`;

/** Q8 may confirm the fields, but keeping a follow-up also needs Planner permission. */
export function standInNeedsFollowUpOmission(
  proposal: DraftProposal | null,
  edits: DraftEdits,
  mayPlan: boolean,
) {
  return !mayPlan && proposal?.follow_up != null && edits.follow_up !== null;
}

export function afterSyncLine(
  draft: CloseOutDraft | null,
  source: DraftSource,
  timeZone: string,
) {
  if (draft?.state !== "ready" || !source.verifiedAt || !source.offline)
    return null;
  return words.ai.afterSync(
    source.durationMs === null ? null : durationText(source.durationMs),
    siteStepTime(source.verifiedAt, timeZone),
    source.by === null ? null : firstNameOf(source.by),
  );
}

export function completeFieldGaps(
  state: Pick<CloseOutState, "draftPending">,
  local: CloseOutState["complete"]["missing"],
) {
  return state.draftPending === false
    ? local
    : local.filter((field) => field === "time" || field === "checklist");
}

export const provenanceOf = (
  shown: CloseOut,
  ledger: readonly CloseOutAiField[],
) => draftProvenance(shown, ledger);

export function draftRefusal(detail: string | null | undefined): string | null {
  switch (detail) {
    case "work_order_closeout_draft_missing":
      return words.ai.refusalMissing;
    case "work_order_closeout_draft_decided":
      return words.ai.refusalDecided;
    case "work_order_closeout_draft_not_ready":
      return words.ai.refusalNotReady;
    case "work_order_closeout_draft_changed":
      return words.ai.refusalChanged;
    case "work_order_closeout_draft_ai_off":
      return words.ai.refusalOff;
    default:
      return null;
  }
}

/**
 * The compact iPhone form sheet ends at the window's bottom. Both values
 * use window coordinates, avoiding the sheet-local layout used by
 * KeyboardAvoidingView (#390). iOS can report 0 for Prefer Cross-Fade.
 */
export function formSheetKeyboardInset(
  windowHeight: number,
  keyboardTop: number | null,
): number {
  if (keyboardTop === null || keyboardTop <= 0) return 0;
  return Math.max(windowHeight - keyboardTop, 0);
}

type KeyboardSource = {
  metrics(): KeyboardMetrics | null | undefined;
  addListener(
    name:
      | "keyboardWillShow"
      | "keyboardWillChangeFrame"
      | "keyboardWillHide"
      | "keyboardDidShow"
      | "keyboardDidHide",
    listener: (event: KeyboardEvent) => void,
  ): { remove(): void };
};

// Did-hide only clears the stale metrics of an editor opened mid-dismissal.
// After a will-show or will-hide it can be an earlier hide ending late, under
// a keyboard that is coming back, so it moves nothing.
export function followKeyboardTop(
  keyboard: KeyboardSource,
  onMove: (top: number | null, event: KeyboardEvent | null) => void,
): () => void {
  let top = keyboard.metrics()?.screenY ?? null;
  let metricsOnly = true;
  onMove(top, null);
  const move = (next: number | null, event: KeyboardEvent) => {
    if (next === top) return;
    top = next;
    onMove(next, event);
  };
  const turn = (next: number | null, event: KeyboardEvent) => {
    metricsOnly = false;
    move(next, event);
  };
  const subscriptions = [
    keyboard.addListener("keyboardWillShow", (e) =>
      turn(e.endCoordinates.screenY, e),
    ),
    keyboard.addListener("keyboardWillChangeFrame", (e) => {
      if (top !== null) move(e.endCoordinates.screenY, e);
    }),
    keyboard.addListener("keyboardWillHide", (e) => turn(null, e)),
    keyboard.addListener("keyboardDidHide", (e) => {
      if (metricsOnly) move(null, e);
    }),
  ];
  return () => {
    for (const subscription of subscriptions) subscription.remove();
  };
}

/**
 * The keyboard's top a detent sheet pads above (#824 G1): iOS follows the
 * will-events, so the sheet moves with the keyboard. Android sends did-events
 * only, and its edge-to-edge Modal window keeps its full height under the
 * keyboard, so the sheet pads there too.
 */
export function followSheetKeyboardTop(
  keyboard: KeyboardSource,
  ios: boolean,
  onMove: (top: number | null) => void,
): () => void {
  if (ios) return followKeyboardTop(keyboard, (top) => onMove(top));
  onMove(keyboard.metrics()?.screenY ?? null);
  const subscriptions = [
    keyboard.addListener("keyboardDidShow", (e) =>
      onMove(e.endCoordinates.screenY),
    ),
    keyboard.addListener("keyboardDidHide", () => onMove(null)),
  ];
  return () => {
    for (const subscription of subscriptions) subscription.remove();
  };
}
