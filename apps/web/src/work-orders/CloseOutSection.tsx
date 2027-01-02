import { t } from "@hum/i18n/web";
import {
  type ChecklistState,
  type CloseOut,
  type CloseOutRole,
  type CloseOutSetting,
  type CloseOutValueField,
  type CloseOutValues,
  type ComponentsKnown,
  type ConfirmReason,
  closeOutFieldLabels,
  closeOutMissing,
  closeOutRowsView,
  closeOutRuleFor,
  closeOutValueFields,
  componentId,
  confirmReasonLabels,
  confirmReasons,
  type DraftEdits,
  defaultCloseOutSetting,
  draftHoldsClose,
  failedComponentLabel,
  isLocked,
  MAX_CLOSE_OUT_SUBMISSIONS,
  madeFromPm,
  moveFrom,
  normaliseCloseOutChanges,
  OTHER_KEY,
  type PickList,
  pickLists,
  type RouteProgress,
  type SitePerson,
  seenMatches,
  type WorkOrderDetail,
} from "@hum/session";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { scrollParent } from "../activity-return-dom.ts";
import {
  checklistAnchor,
  closeOutChecklistLine,
  stepAnchor,
} from "../checklist-model.ts";
import { closeOutCopy as words } from "../close-out-copy.ts";
import {
  confirmBeforeComplete,
  confirmDraftCommand,
  confirmDraftForCommand,
  type ProvenanceField,
  proposalView,
  provenanceLines,
  webDraftPending,
} from "../close-out-draft-model.ts";
import {
  addPartRow,
  afterCompleteLine,
  type CloseOutDraft,
  type CloseOutErrorField,
  type CloseOutForm,
  type CloseOutRecovery,
  type CloseOutTimeRow,
  changePartRow,
  checkCloseOut,
  chooseComponent,
  choosePick,
  closeOutChanges,
  closeOutCheckpointLine,
  closeOutLayout,
  closeOutSubmission,
  closeOutSummary,
  componentField,
  componentText,
  confirmedLine,
  confirmForCommand,
  confirmForError,
  draftOfCloseOut,
  editCloseOutForm,
  faultyParts,
  finishSubmission,
  firstName,
  formatError,
  isCloseOutDirty,
  lateCloseOutLines,
  type PartOrigins,
  partOrigins,
  pickChoices,
  quantityWaits,
  recordedLine,
  recoverCloseOut,
  recoveryFailure,
  reenteredParts,
  removePartRow,
  seenOf,
  toggleNoParts,
  typeOther,
  unansweredSave,
  valuesOfDraft,
  waitingForConfirmation,
  withSaved,
  workedMsOf,
} from "../close-out-model.ts";
import {
  checkedMessage,
  choiceControls,
  dismissHelp,
  plainChoice,
} from "../guest/CloseOutChoices.tsx";
import {
  cutOff,
  reveal,
  roomFor,
  watchCheckResult,
} from "../guest/check-result.ts";
import {
  type Attempt,
  checkedChoices,
  checkedDraft,
  draftSays,
  type LostDraft,
  newerEdits,
  readGuest,
  refreshGuest,
  selectedDraft,
} from "../guest/close-out-choices.ts";
import { clearSpace, HoldPlace } from "../guest/HoldPlace.tsx";
import { trackPresses } from "../guest/presses.ts";
import { Icon } from "../shell/Icon.tsx";
import { reconnectWatch } from "../shell/reconnect.ts";
import { OfflineNote, TryAgain } from "../shell/States.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import type { WorkOrdersFailure } from "../work-orders-api.ts";
import { codeOf, refusalReloads, refusalText } from "../work-orders-model.ts";
import { CloseOutProposal } from "./CloseOutProposal.tsx";
import type { WorkOrders } from "./useWorkOrders.ts";

/** The site's close-out setting as the sheet has it. */
export type CloseOutSettingState =
  | { kind: "loading" }
  | { kind: "loaded"; setting: CloseOutSetting }
  | { kind: "failed" };

interface Shared {
  detail: WorkOrderDetail;
  setting: CloseOutSettingState;
  siteName: string;
  siteCode: string;
  timeZone: string;
  nowIso: string;
  viewer: { id: string; name: string };
  people: readonly SitePerson[];
  timeRows: readonly CloseOutTimeRow[];
  online: boolean;
  works: Pick<
    WorkOrders,
    | "partSuggestions"
    | "editCloseOut"
    | "confirmCloseOut"
    | "move"
    | "retryDraft"
  >;
  notify: (text: string, done?: boolean) => void;
  onRefused: (mode?: "observeParts") => void;
  /** The work order's checklist as read (#171); null when not read yet. */
  checklist: ChecklistState | null;
  /** The viewer may add a checklist (`buildChecklists`, #400). */
  mayBuildChecklists: boolean;
  /** The site's assets, to name the component that failed (#1725); a guest has none. */
  assets?: ComponentsKnown["assets"];
}

const NO_ASSETS: ComponentsKnown["assets"] = [];

/** What the failed component can name on this work order, once the site's list is read. */
const componentsOf = (
  setting: CloseOutSetting | null,
  order: WorkOrderDetail["work_order"],
  assets = NO_ASSETS,
): ComponentsKnown | null =>
  setting && {
    workType: order.work_type,
    assetId: order.asset_id,
    assets,
    entries: setting.components,
  };

const settingOf = (state: CloseOutSettingState) =>
  state.kind === "loaded" ? state.setting : null;

type DraftBusy = "confirm" | "dismiss" | "retry" | null;

/** `Drafted by Hum · confirmed by Dana Reyes` under a field Hum drafted (AI rule 6). */
function Provenance({ line }: { line: string | undefined }) {
  return line ? <p className="co-muted co-provenance">{line}</p> : null;
}

/** How long a check's result holds Complete and Cancel (guest web only). */
const RESULT_HOLD_MS = 500;

/**
 * Close-out in the work order sheet (#162, boards W1–W4): the site's
 * Problem, Cause and Remedy lists for the work type with Other last, typed
 * parts with a quantity, time from the timers, a note, then Complete. The
 * person's typing is confirmed by the Complete itself (WO rule 11).
 */
export function CloseOutEditor({
  onCancel,
  onCompleted,
  onRetryLists,
  onReconnect,
  onChecklistBlocked,
  checklistReady,
  checkpointProgress,
  mayDecideDraft,
  recovery,
  pendingSave,
  finalMove,
  memory,
  canSubmit,
  saveForLater = false,
  guest = saveForLater,
  catalogueParts = false,
  onPress,
  readAfterPatch,
  onCheck,
  onRecoveryNotice,
  ...shared
}: Shared & {
  /**
   * `Save for later` beside Complete: keeps what is typed without
   * confirming or completing (a guest's web, #152 board 13).
   */
  saveForLater?: boolean;
  guest?: boolean;
  recovery?: CloseOutRecovery | undefined;
  memory?: import("../guest/close-out-saves.ts").GuestSaves | undefined;
  finalMove?: "pending" | "check" | undefined;
  pendingSave?: { values: CloseOutValues; origins: PartOrigins } | undefined;
  canSubmit?: () => boolean;
  catalogueParts?: boolean;
  onCancel: () => void;
  onCompleted: () => void;
  onRetryLists: () => void;
  /** The connection came back: reload what the editor shows. */
  onReconnect: () => void;
  /** Complete found blank required steps: the checklist marks them (#171). */
  onChecklistBlocked: () => void;
  checklistReady: boolean;
  checkpointProgress?: RouteProgress | null;
  mayDecideDraft: boolean;
  readAfterPatch?: CloseOutValues | undefined;
  onRecoveryNotice?: (text: string, actionId: string) => void;
  onCheck?: () => Promise<WorkOrderDetail | null>;
  /** A press is about to send its first step: all three can save first. */
  onPress?: (
    press: "save" | "complete" | "confirm_draft",
    origins: PartOrigins,
    expected: CloseOutValues,
    form: CloseOutForm,
    prior?: { expected: CloseOutValues; origins: PartOrigins }[],
  ) => void;
}) {
  const {
    detail,
    setting,
    siteName,
    siteCode,
    nowIso,
    viewer,
    people,
    timeRows,
    online,
    works,
    notify,
    onRefused,
    checklist,
    mayBuildChecklists,
  } = shared;
  const order = detail.work_order;
  const route = madeFromPm(order) && order.asset_id === null;
  const checklistFor = {
    workType: order.work_type,
    mayAuthor: mayBuildChecklists,
  };
  // The offline note has no Try again; the editor reloads when Hum is back.
  const reconnected = useRef(reconnectWatch(!online));
  const reconnect = useRef(onReconnect);
  useEffect(() => {
    if (reconnected.current(!online)) reconnect.current();
  }, [online]);
  const base = useId();
  const proposalKey =
    detail.closeout_draft?.state === "ready"
      ? JSON.stringify(detail.closeout_draft)
      : undefined;
  const [resume] = useState(() => memory?.resume());
  const nextRow = useRef(resume?.nextRow ?? 1);
  const newId = () => `${base}-part-${nextRow.current++}`;
  const [edits, setEdits] = useState<DraftEdits>(() => {
    const previous = memory?.proposal();
    return previous && previous.proposal === proposalKey ? previous.edits : {};
  });
  const [identity, setIdentity] = useState(proposalKey);
  if (identity !== proposalKey) {
    setIdentity(proposalKey);
    if (guest) setEdits({});
  }
  const [form, setForm] = useState<CloseOutForm>(() => {
    if (resume) {
      // Opening the job is a fresh read. Compare before retiring the
      // unanswered requests, keeping edits typed after the last press.
      const next = readGuest(
        resume.form,
        detail,
        newId,
        resume.form.confirmation ? resume.edits : edits,
        null,
        resume.form.recovered?.compareUntil,
      );
      return next.uncertain?.length === MAX_CLOSE_OUT_SUBMISSIONS
        ? { ...next, uncertain: undefined }
        : next;
    }
    if (recovery?.original)
      return refreshGuest(
        recovery.original,
        detail.closeout,
        newId,
        edits,
        null,
      );
    return recoverCloseOut(
      { held: detail.closeout, draft: draftOfCloseOut(detail.closeout, newId) },
      recovery,
      newId,
    );
  });
  const attempt = useRef<Attempt | null>(null);
  const refused = useRef<Attempt | null>(null);
  const [read, setRead] = useState({ detail, recovery, pendingSave });
  if (read.detail !== detail || read.recovery !== recovery) {
    setRead({ detail, recovery, pendingSave });
    setForm((form) => {
      const next =
        guest && !pendingSave
          ? readGuest(
              form,
              detail,
              newId,
              edits,
              refused.current,
              readAfterPatch,
            )
          : withSaved(form, detail.closeout, newId);
      // A GET sent before a loss can still show the original row, even
      // after four commits. Only a read started after the latest loss can
      // settle every remaining candidate, including when all were dropped.
      if (
        readAfterPatch &&
        readAfterPatch === form.uncertain?.[0]?.expected &&
        read.detail !== detail
      )
        return { ...next, uncertain: undefined };
      if (recovery?.original && !form.edited)
        return refreshGuest(
          recovery.original,
          detail.closeout,
          newId,
          edits,
          null,
        );
      const restored = recoverCloseOut(next, recovery, newId);
      if (read.pendingSave && recovery && restored.recovered)
        return {
          ...restored,
          recovered: { ...restored.recovered, compareUntil: recovery.expected },
        };
      return restored;
    });
  }
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setBusy] = useState(false);
  const [issue, setIssue] = useState<{
    text: string;
    /** The answer it is about, or Hum's draft. */
    about?: CloseOutValueField | "draft" | "row" | undefined;
  } | null>(null);
  const problem = issue?.text ?? null;
  const openRow = useRef<(() => string | true | null) | null>(null);
  const guestRow = {
    check: openRow,
    onSettled: () => setIssue((last) => (last?.about === "row" ? null : last)),
  };
  const setProblem = (
    text: string | null,
    about?: CloseOutValueField | "draft" | "row",
  ) => setIssue(text === null ? null : { text, about });
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [typing, setTyping] = useState("");

  const [draftBusy, setDraftBusy] = useState<DraftBusy>(null);
  const { held } = form;
  // A pending view is read-only. Keep it out of the editable form so a
  // refused request is recovered exactly once, with its original row IDs.
  const submitted = useMemo(() => {
    if (!pendingSave) return;
    let row = 0;
    return draftOfCloseOut(pendingSave.values, () => {
      const origin = pendingSave.origins[row++];
      return origin == null
        ? newId()
        : (form.draft.parts[origin]?.id ?? newId());
    });
  }, [pendingSave, form.draft.parts]);
  const draft = submitted ?? form.draft;
  const review = guest && !submitted ? form.review : undefined;
  const selected = review ? selectedDraft(form) : draft;
  const failed = recoveryFailure(form);
  const dirty =
    isCloseOutDirty(held, form.draft) ||
    reenteredParts(form) ||
    form.followUpEdit !== undefined;
  useUnsavedDraft("close-out", dirty || Object.keys(edits).length > 0);
  useLayoutEffect(() => {
    if (!memory || pendingSave || saving) return;
    memory.remember(
      dirty || form.review || Object.keys(edits).length
        ? { form, edits, proposal: proposalKey, nextRow: nextRow.current }
        : undefined,
    );
  }, [memory, pendingSave, form, saving, dirty, edits, proposalKey]);
  const saveButton = useRef<HTMLButtonElement>(null);
  const saveTop = useRef<number | undefined>(undefined);
  const [localResult, setLocalResult] = useState<{
    press: number;
    text: string;
    checked: boolean;
    version: number | undefined;
    /** The comparison it was shown with. A newer one replaces it. */
    revision?: number;
    /** It says what Hum's draft is now, so it changes when the draft does. */
    lostDraft?: LostDraft | undefined;
  } | null>(null);
  // The external store can release the final move before onCheck returns,
  // including on a reconnect. Render its receipt in the same commit that
  // unlocks the controls. A late callback must never restore an old result.
  const [previousMove, setPreviousMove] = useState(finalMove);
  if (previousMove !== finalMove) {
    setPreviousMove(finalMove);
    if (
      previousMove === "check" &&
      !finalMove &&
      order.status === "in_progress"
    )
      setLocalResult((last) => ({
        press: (last?.press ?? 0) + 1,
        checked: true,
        version: held?.version,
        revision: form.review?.revision ?? 0,
        text: t("web.guestChoice.checkedInProgress"),
      }));
  }
  // What a check found stays true when staff save something else, so only a
  // newer comparison replaces it. Save's own feedback is about one version.
  const result =
    localResult &&
    (localResult.checked
      ? (form.review?.revision ?? 0) <= (localResult.revision ?? 0)
      : localResult.version === held?.version)
      ? localResult
      : null;
  // Closing a comparison and wrapping the result can both move the actions.
  // Keep the next tap on Save even if the browser already anchored the scroll.
  useLayoutEffect(() => {
    const button = saveButton.current;
    const top = saveTop.current;
    saveTop.current = undefined;
    if (button && top !== undefined)
      scrollParent(button).scrollTop +=
        button.getBoundingClientRect().top - top;
  }, [localResult]);
  // The comparison explains the refusal, but has no row for a follow-up.
  const followUpWarning =
    form.followUpEdit !== undefined
      ? t("web.guestChoice.followUpUnsent", {
          value: form.followUpEdit?.title ?? words.draft.leftOut,
        })
      : null;
  const inline =
    problem ??
    (failed ? refusalText(failed, codeOf(order), null, checklistFor) : null);
  const [savingLater, setSavingLater] = useState(false);
  const savingGuest = (!!submitted && !finalMove) || savingLater;
  const busy =
    !!finalMove ||
    savingGuest ||
    saving ||
    draftBusy === "confirm" ||
    draftBusy === "dismiss";
  // Disabling a focused native button can leave focus on the document.
  // Return only to the pressed control, never away from a newer target.
  const pressedControl = useRef<Element | null>(null);
  useEffect(() => {
    if (busy) return;
    const control = pressedControl.current;
    pressedControl.current = null;
    if (!control || !problem || document.activeElement !== document.body)
      return;
    (control as HTMLElement).focus({ preventScroll: true });
    // A finger may still be over the spot. A keyboard's has a visible ring.
    reveal(document.getElementById?.(problemId)?.parentElement);
    if (control.matches?.(":focus-visible")) reveal(control);
  }, [busy, problem]);
  const [checking, setChecking] = useState(false);
  const checkMove = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (
      finalMove === "check" &&
      !checking &&
      typeof document !== "undefined" &&
      document.activeElement === document.body
    ) {
      checkMove.current?.focus({ preventScroll: true });
      reveal(checkMove.current?.parentElement);
    }
  }, [finalMove, checking]);
  // A matching read proves the earlier answers. Only the reconciled
  // editor can say whether there is still work to save.
  const [receipt, setReceipt] = useState<{
    text: string;
    saveOnly?: boolean;
    confirmed?: boolean;
    /** It is about Hum's draft, whatever the guest has typed since. */
    lostDraft?: LostDraft;
    /** What the unanswered press sent. */
    sent?: CloseOutValues | undefined;
  } | null>(null);
  useLayoutEffect(() => {
    if (!receipt || (receipt.confirmed && form.confirmation)) return;
    setReceipt(null);
    // Keep the entire recovery sequence in the editor. A floating receipt
    // would outlive this check and cover the next action.
    setLocalResult((last) => ({
      press: (last?.press ?? 0) + 1,
      checked: true,
      version: held?.version,
      revision: form.review?.revision ?? 0,
      lostDraft: receipt.lostDraft,
      text: (
        receipt.lostDraft
          ? false
          : receipt.confirmed
            ? dirty && newer.current
            : form.followUpEdit !== undefined ||
              newerEdits(form, receipt.sent, editedSince.current)
      )
        ? t("web.guestChoice.newer", {
            result: receipt.saveOnly
              ? t("web.guestChoice.earlier")
              : receipt.text,
          })
        : receipt.text,
    }));
  }, [receipt, held, form]);
  // Changes to the saved list or a proposal disappearing can make the
  // draft dirty without the guest changing anything after Confirm all.
  const newer = useRef(false);
  const editedSince = useRef<ReadonlySet<CloseOutValueField>>(new Set());
  useLayoutEffect(() => {
    if (!review?.check) return;
    editedSince.current = review.unanswered?.edited ?? new Set();
    newer.current =
      !!review.unanswered?.edited.size ||
      (!!form.confirmation &&
        JSON.stringify(edits) !== JSON.stringify(form.confirmation.edits));
  }, [review, edits, form.confirmation]);
  const [byProposal, setByProposal] = useState(false);
  // A result Check again's place can't show, beside the actions instead.
  const [placed, setPlaced] = useState<{
    result: object;
    at: "above" | "below";
  } | null>(null);
  const place = placed && placed.result === result ? placed.at : null;
  const checkRegion = useRef<HTMLDivElement>(null);
  // The guest's own edit may move the page. HoldPlace lets only that through.
  const [ownEdits, countEdit] = useReducer((n: number) => n + 1, 0);
  // A guest pressed Check again and has no result yet. A reconnect that
  // finishes that check still owes them the focus.
  const asked = useRef(false);
  // Hum came back while a check begun before that was still pending.
  const missedReconnect = useRef(false);
  const startCheck = (automatic: boolean) => {
    missedReconnect.current = false;
    setByProposal(
      !finalMove &&
        (review?.lostDraft
          ? review.lostDraft.press === "dismiss_draft"
          : review?.action?.press === "confirm_draft"),
    );
    if (!automatic) asked.current = true;
    setLocalResult(null);
    setChecking(true);
  };
  const checkAgain = async (automatic = false) => {
    if (!online || checking || !onCheck) return null;
    startCheck(automatic);
    const latest = await onCheck();
    setChecking(false);
    if (latest) missedReconnect.current = false;
    return latest;
  };
  const told = useRef<object | null>(null);
  const resultText = result?.lostDraft
    ? draftSays(result.lostDraft, detail, viewer.id)
    : (result?.text ?? "");
  useLayoutEffect(() => {
    if (finalMove || !result?.checked) return;
    const shown = document.getElementById?.(`${base}-result`);
    const room = !place && shown && roomFor(shown, saveButton.current);
    if (room) return setPlaced({ result, at: room });
    if (!asked.current) {
      // Nobody pressed, so the guest can be far from it. The page stays put.
      if (!place && shown && cutOff(shown) && told.current !== result) {
        told.current = result;
        onRecoveryNotice?.(resultText, `${base}-complete`);
      }
      return;
    }
    asked.current = false;
    // Focus can already be on another input by the time the read lands.
    // Never send a repeated activation to a write action.
    if (document.activeElement !== document.body) return;
    const status = document.getElementById?.(`${base}-result`);
    if (!status) return;
    status.focus({ preventScroll: true });
    return watchCheckResult(status, saveButton.current);
  }, [finalMove, result, resultText, base, place, onRecoveryNotice]);
  const checkChoices = async (automatic = false) => {
    if (!review?.check) return;
    const latest = await checkAgain(automatic);
    if (!latest) {
      // Disabling Check again can blur it. The same warning stays
      // mounted on failure, so its usual focus effect won't run.
      if (!automatic && document.activeElement === document.body)
        document
          .getElementById?.(`${base}-review`)
          ?.focus({ preventScroll: true });
      return;
    }
    setProblem(null);
    const lost = review.lostDraft;
    if (lost) {
      setForm((f) =>
        checkedDraft(refreshGuest(f, latest.closeout, newId, edits, null)),
      );
      if (latest.work_order.status === "in_progress")
        setReceipt({ text: "", lostDraft: lost });
      return;
    }
    // The detail render has the current row edits. This callback
    // still has the edits from when Check again was pressed.
    if (
      !(
        review.action?.press === "confirm_draft" &&
        latest.closeout_draft?.state === "confirmed" &&
        form.confirmation
      )
    )
      setForm((f) =>
        checkedChoices(refreshGuest(f, latest.closeout, newId, edits, null)),
      );
    const action = review.action;
    const decided = latest.closeout_draft;
    if (
      action?.press === "confirm_draft" &&
      decided?.state === "confirmed" &&
      decided.source_media_id === detail.closeout_draft?.source_media_id
    ) {
      setReceipt({ text: words.draft.confirmedToast, confirmed: true });
    } else if (
      action &&
      review.unanswered &&
      seenMatches(review.unanswered.expected, latest.closeout) &&
      latest.work_order.status === "in_progress" &&
      (action.press !== "confirm_draft" || decided?.state === "ready")
    )
      setReceipt({
        sent: review.unanswered.expected,
        saveOnly: action.press === "save",
        text:
          action.press === "complete" && latest.closeout?.confirmed_at
            ? t("web.guestChoice.confirmedIncomplete")
            : checkedMessage(action.press, action.noteOnly),
      });
    else if (latest.work_order.status === "in_progress")
      setReceipt({
        sent: review.unanswered?.expected,
        text:
          review.unanswered &&
          !seenMatches(review.unanswered.expected, latest.closeout)
            ? t("web.guestChoice.checkedDifferent")
            : t("web.guestChoice.checkedInProgress"),
      });
  };
  reconnect.current = () => {
    if (!review?.check || !onCheck) return onReconnect();
    onRetryLists();
    if (checking) missedReconnect.current = true;
    else void checkChoices(true);
  };
  // The pending check failed, so read once more. This waits for the render
  // after it, to compare with what the guest has typed by now. Offline, it
  // sends nothing: the next reconnect checks.
  useEffect(() => {
    if (checking || !missedReconnect.current) return;
    missedReconnect.current = false;
    void checkChoices(true);
  }, [checking]);
  const choices =
    review &&
    choiceControls(
      review,
      draft,
      seenOf(held),
      base,
      busy,
      (next) => {
        countEdit();
        setLocalResult(null);
        setForm((f) => (f.review === review ? { ...f, review: next } : f));
      },
      () => void checkChoices(),
      online && !checking,
      detail.closeout_draft?.state === "ready",
      saveForLater,
      memory ? !memory.hasSent() : !attempt.current && !recovery,
    );
  // A check's result holds Complete and Cancel for a moment, so the end of a
  // double tap can't press them. Decided in the render, so no render shows the
  // result with either of them open. Nothing else waits, and no press is kept.
  const shown = guest && result?.checked ? result : null;
  const [settled, setSettled] = useState<object | null>(null);
  const paused =
    (!!shown && (checking || settled !== shown)) ||
    (!!guest && !!receipt && !(receipt.confirmed && form.confirmation));
  useEffect(() => {
    if (!shown || checking) return;
    let timer: ReturnType<typeof setTimeout>;
    // From the frame that puts the result on screen.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setSettled(shown), RESULT_HOLD_MS);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [shown, checking]);
  const holding = useRef(paused);
  holding.current = paused;
  const shownNow = useRef<object | null>(null);
  shownNow.current = shown;
  const [presses] = useState(() => trackPresses(() => shownNow.current));
  const lock = useRef(false);
  lock.current = !!choices?.locked;
  // Dismiss and Try again wait for this alone, never for a choice.
  const unresolvedCheck = !!review?.check || finalMove === "check";
  const checkLock = useRef(false);
  const reviewNow = useRef(review);
  reviewNow.current = review;
  checkLock.current = unresolvedCheck;
  const wrap = (key: keyof CloseOutValues, content: React.ReactNode) =>
    choices
      ? choices.field(key, content)
      : guest
        ? plainChoice(key, content)
        : content;
  const summaryRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLHeadingElement>(null);
  const known = settingOf(setting);
  const rule = closeOutRuleFor(
    known ?? defaultCloseOutSetting,
    order.work_type,
  );
  const lists = known?.lists[order.work_type] ?? null;
  const components = useMemo(
    () =>
      componentField(
        componentsOf(known, order, shared.assets),
        draft.component,
      ),
    [known, order, shared.assets, draft.component],
  );
  const values = valuesOfDraft(selected);
  const workedMs = workedMsOf(detail, nowIso);
  const layout = closeOutLayout(
    order.work_type,
    closeOutRowsView({ rule, closeOut: values, workedMs }),
    route,
  );
  // Typing after Complete (Dismiss and type instead) saves and confirms, with no move.
  const completed = order.status === "complete";
  const pending = webDraftPending(detail);
  const check = lists
    ? checkCloseOut({
        draft: selected,
        rule,
        lists,
        workedMs,
        workType: order.work_type,
        checklist,
        fromPm: madeFromPm(order),
        mayBuildChecklists,
        draftPending: pending,
        catalogueParts,
      })
    : null;
  const visible = { ...values };
  const offered = { ...edits };
  for (const key of review?.moved ?? []) {
    if (key !== "follow_up") visible[key] = null;
    // A deliberately cleared answer must not fall back to the proposal.
    offered[key] = null;
  }
  // An explicit blank is also a decision when the guest edited the
  // ordinary control rather than moving an edit out of the proposal.
  if (review && detail.closeout_draft?.state === "ready") {
    for (const key of [...pickLists, "parts_used"] as const)
      if (
        review.fields[key]?.choice &&
        values[key] === null &&
        detail.closeout_draft.proposal?.[key]
      )
        offered[key] = null;
  }
  const proposal = proposalView({
    draft: detail.closeout_draft ?? null,
    values: visible,
    edits: offered,
    media: detail.media,
    viewerId: viewer.id,
  });
  const moved = review?.moved ?? [];
  const retained = Object.keys(
    closeOutChanges(null, valuesOfDraft(draft)),
  ) as (keyof CloseOutValues)[];
  const helper =
    review && proposal?.kind === "ready" && retained.length
      ? dismissHelp(
          proposal.rows
            .filter((row) => !moved.includes(row.field))
            .map((row) => row.field),
          retained,
        )
      : undefined;
  const provenance = provenanceLines(values, detail.closeout_ai_fields);
  const errors = showErrors && check ? { ...check.errors } : {};
  // A guest's row with a quantity and no name is the same mistake for
  // Complete as for Save for later, not a missing answer.
  if (
    guest &&
    showErrors &&
    check?.summary &&
    quantityWaits(selected) &&
    (!errors.parts || errors.parts === words.missingParts)
  )
    errors.parts = words.partBlank;
  const fieldId = (field: CloseOutErrorField) => `${base}-${field}`;
  const errorId = (field: CloseOutErrorField) => `${base}-${field}-error`;
  const listId = `${base}-parts-list`;

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, []);

  const wasChecking = useRef(false);
  useEffect(() => {
    // Only a press moves the focus here, never the end of its check.
    const ended = wasChecking.current;
    wasChecking.current = !!review?.check;
    if (!review) return;
    // The comparison now explains the refusal, including after the last
    // choice unlocks the actions. Do not repeat the old inline warning.
    if (refused.current) setProblem(null);
    refused.current = null;
    if (typeof document === "undefined") return;
    if (
      !ended &&
      !asked.current &&
      !result?.checked &&
      (review.action || review.check) &&
      // i18n-ignore: CSS selector for controls that retain focus.
      !document.activeElement?.matches?.(
        'input, textarea, select, [role="option"], [role="listbox"], [aria-haspopup="listbox"]',
      )
    ) {
      const summary = document.getElementById?.(`${base}-review`);
      summary?.focus({ preventScroll: true });
      reveal(summary);
    }
  }, [base, review?.revision, review?.check]);

  // Part names typed earlier at the site (Q11), for the row being typed.
  useEffect(() => {
    if (!online) return;
    let live = true;
    const timer = setTimeout(() => {
      void works.partSuggestions(typing).then((result) => {
        if (live && result.ok) setSuggestions(result.value);
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [typing, online]);

  const edit = (next: CloseOutDraft) => {
    if (submitted) return;
    countEdit();
    // A check's result outlives typing. Taking it away would pull the
    // actions up to where Check again was.
    setLocalResult((last) => (last?.checked ? last : null));
    setForm((form) => {
      const changed = saveForLater
        ? editCloseOutForm(form, next)
        : { ...form, draft: next };
      return changed.review && next.parts !== form.draft.parts
        ? { ...changed, review: { ...changed.review, consent: [] } }
        : changed;
    });
    setProblem(null);
  };

  // A comparison can end on a PATCH reply or a matching read. Keep its
  // omissions with the proposal at the press, so neither response can
  // restore discarded edits or replace newer choices.
  const retainOmissions = () => {
    if (review && proposal?.kind === "ready")
      setEdits((current) => {
        // The open parts row may have settled during this same press.
        const next = { ...current };
        for (const key of Object.keys(offered) as (keyof DraftEdits)[])
          if (offered[key] === null && offered[key] !== edits[key])
            next[key] = null;
        return next;
      });
  };

  /** `values`, as sent, are saved now; typing since then stays. */
  const settle = (saved: CloseOut | null) => {
    setForm((form) =>
      withSaved(
        form.review ? { ...form, draft: selectedDraft(form) } : form,
        saved,
        newId,
        values,
      ),
    );
  };

  const goTo = (field: CloseOutErrorField) => {
    document.getElementById(fieldId(field))?.focus();
  };
  const goToStep = (stepId: string) => {
    const row = document.getElementById(stepAnchor(stepId));
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
  };
  // The Checklist section is read-only while closing out, so leave close-out
  // first; the planner can then add a step (#400).
  const goToChecklist = () => {
    onCancel();
    requestAnimationFrame(() => {
      const section = document.getElementById(checklistAnchor(order.id));
      section?.scrollIntoView({ block: "start" });
      section?.focus({ preventScroll: true });
    });
  };

  const fail = (failure: WorkOrdersFailure, draft?: LostDraft["press"]) => {
    const retry = draft === "retry_draft";
    // A proposal retry may finish beside a Save it does not own.
    if (!retry) {
      sending.current = false;
      setBusy(false);
      setSavingLater(false);
    }
    setDraftBusy(null);
    if (failure.error === "work_order_closeout_incomplete") {
      onChecklistBlocked();
    }
    // Try again can finish beside a Save, after the comparison it began in.
    const compared = retry ? reviewNow.current : review;
    // A lost save beside it keeps its own check, which reads the draft too.
    if (guest && draft && unansweredSave(failure) && !compared?.check) {
      const source = detail.closeout_draft?.source_media_id;
      if (compared) {
        lock.current = true;
        checkLock.current = true;
      }
      setForm((f) =>
        f.review
          ? {
              ...f,
              review: {
                ...f.review,
                check: true,
                lostDraft: { press: draft, source },
              },
            }
          : f,
      );
    }
    if (guest && !draft) {
      if (
        failure.error === "work_order_closeout_changed" ||
        failure.error === "work_order_closeout_unconfirmed"
      )
        refused.current = attempt.current;
      if (review && unansweredSave(failure)) {
        // Every write is held from here, not from the next render.
        lock.current = true;
        checkLock.current = true;
        setForm((f) => ({
          ...f,
          review: {
            ...(f.review ?? review),
            check: true,
            unanswered: { expected, edited: new Set() },
            lostDraft: undefined,
            action: attempt.current,
          },
        }));
      }
    }
    const message = refusalText(failure, codeOf(order), null, checklistFor);
    setProblem(
      compared && ((!draft && refused.current) || unansweredSave(failure))
        ? null
        : message,
      draft
        ? "draft"
        : failure.error === "invalid"
          ? closeOutValueFields.find((key) => key === failure.field)
          : undefined,
    );
    if (
      failure.error.startsWith("work_order_closeout_draft_") &&
      refusalReloads(failure)
    )
      notify(message);
    if (
      refusalReloads(failure) ||
      (guest && failure.error === "work_order_closeout_unconfirmed")
    )
      onRefused();
  };

  const reviewed = guest ? (form.reviewed ?? seenOf(held)) : undefined;
  // A retry has to express even edits undone since an earlier attempt.
  // Only snapshots from this same review can be alternative starting points.
  const prior =
    reviewed && seenMatches(reviewed, held)
      ? (form.uncertain?.filter((entry) => seenMatches(entry.seen, reviewed)) ??
        [])
      : [];
  const previous = prior.map((entry) => entry.expected);
  const changes = closeOutChanges(held, values);
  if (guest && reenteredParts(form)) changes.parts_used = values.parts_used;
  for (const candidate of previous)
    Object.assign(changes, closeOutChanges(candidate, values));
  const expected = {
    ...(reviewed ?? seenOf(held)),
    ...normaliseCloseOutChanges(
      changes,
      lists ?? defaultCloseOutSetting.lists[order.work_type],
    ),
  };
  const beginPress = (press: "save" | "complete" | "confirm_draft") => {
    // Partial saves need only the selected list's format check. A blank
    // row can still wait while the named parts and other answers save.
    if (guest && changes.parts_used) {
      const problem = formatError(
        values,
        "parts_used",
        lists ?? defaultCloseOutSetting.lists[order.work_type],
      );
      if (problem) {
        setProblem(problem, "parts_used");
        return false;
      }
    }
    // Bound retained snapshots even when a hidden staff change prevents
    // sending any of them as alternatives. An exact
    // retry is still safe. A distinct revision needs a fresh read first.
    const retained = form.uncertain ?? [];
    if (
      retained.length >= MAX_CLOSE_OUT_SUBMISSIONS &&
      !retained.some((entry) => seenMatches(entry.expected, expected))
    ) {
      // The limit is evidence of unanswered requests, not a staff edit.
      setProblem(t("web.guestChoice.unanswered"));
      onRefused();
      return false;
    }
    if (
      guest &&
      typeof document !== "undefined" &&
      document.activeElement?.id === `${base}-${press}`
    )
      pressedControl.current = document.activeElement;
    asked.current = false;
    clearSpace(saveButton.current?.parentElement ?? null, checkRegion.current);
    attempt.current = {
      press,
      partial: false,
      noteOnly: Object.keys(changes).length === 1 && "note" in changes,
    };
    refused.current = null;
    sending.current = true;
    retainOmissions();
    onPress?.(
      press,
      partOrigins(form),
      expected,
      form,
      prior.map((entry) => ({
        expected: entry.expected,
        origins: partOrigins({ ...form, beforeParts: entry.rows }),
      })),
    );
    return true;
  };
  const patch = async () => {
    // Publish the rows before dispatch. A timer or detail read may render
    // the committed values while the PATCH response is still pending.
    const submission =
      reviewed && closeOutSubmission(selected, reviewed, expected);
    if (submission) setForm((form) => ({ ...form, sending: submission }));
    // Hum already accepts a repeat of the same answers over `reviewed`.
    // Only a revision needs to name what an earlier request may have saved.
    const revised = previous.filter((entry) => !seenMatches(entry, expected));
    const result = await works.editCloseOut(
      order.id,
      changes,
      reviewed,
      revised.length > 1 ? revised : revised[0],
    );
    if (submission) {
      const unanswered = !result.ok && unansweredSave(result.error);
      setForm((form) => finishSubmission(form, submission, unanswered));
      // Observe the first lost list while it may still be visible. As
      // before, a read after consecutive losses settles the retry window.
      if (!review && unanswered) {
        if (previous.length) onRefused();
        else if ("parts_used" in changes) onRefused("observeParts");
      }
    }
    return result;
  };
  const saveBeforeConfirm = async () => {
    if (Object.keys(changes).length === 0)
      return { current: detail, seen: reviewed ?? seenOf(detail.closeout) };
    const edited = await patch();
    if (!edited.ok) return fail(edited.error);
    if (attempt.current) attempt.current.partial = true;
    const current = edited.value;
    // A guest only reviewed the original fields plus their own normalized
    // changes. A detail response cannot grant consent to any other values.
    const seen = reviewed ? expected : seenOf(current.closeout);
    if (reviewed && !seenMatches(seen, current.closeout))
      return fail({ error: "work_order_closeout_changed" });
    settle(current.closeout);
    return { current, seen };
  };

  // Recheck ownership at invocation, including callbacks captured before
  // the disabled controls rendered or on a visit that has since ended.
  const sending = useRef(false);
  const blocked = () => busy || sending.current || canSubmit?.() === false;
  const complete = async () => {
    if (
      holding.current ||
      lock.current ||
      !online ||
      blocked() ||
      !lists ||
      !check ||
      !checklistReady
    )
      return;
    setLocalResult(null);
    setShowErrors(true);
    if (check.checklist?.gap === "blank_required") onChecklistBlocked();
    if (check.summary || check.checklist) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (saveForLater && quantityWaits(selected))
      return setProblem(words.partBlank, "parts_used");
    const row = openRow.current?.();
    if (typeof row === "string") return setProblem(row, "row");
    if (!beginPress("complete")) return;
    setBusy(true);
    setProblem(null);
    const saved = await saveBeforeConfirm();
    if (!saved) return;
    let { current } = saved;
    const state = closeOutMissing({
      closeOut: current.closeout,
      rule,
      workedMs,
      draftPending: webDraftPending(current),
      catalogueParts,
    });
    if (confirmBeforeComplete(state)) {
      const confirmed = await works.confirmCloseOut(order.id, {
        kind: "confirm",
        seen: saved.seen,
      });
      if (!confirmed.ok) return fail(confirmed.error);
      current = confirmed.value;
    }
    if (completed) {
      sending.current = false;
      setBusy(false);
      notify(words.draft.savedToast, true);
      onCompleted();
      return;
    }
    // Keeping every saved answer needs no PATCH. Retire the unselected
    // draft too, so a dropped move restores exactly what was submitted.
    if (review && Object.keys(changes).length === 0) settle(current.closeout);
    const moved = await works.move(
      order.id,
      moveFrom(current.work_order.status, "complete"),
    );
    if (!moved.ok) {
      if (!memory || !unansweredSave(moved.error)) return fail(moved.error);
      // The final step has its own read-only check across visits. A lost
      // move says nothing about the already accepted close-out choices.
      sending.current = false;
      setBusy(false);
      return;
    }
    sending.current = false;
    setBusy(false);
    notify(words.completed(codeOf(moved.value.work_order)), true);
    onCompleted();
  };

  const saveLater = async () => {
    if (lock.current || !online || blocked()) return;
    const row = openRow.current?.();
    if (typeof row === "string") return setProblem(row, "row");
    const incomplete = quantityWaits(selected);
    if (Object.keys(changes).length === 0) {
      if (incomplete) return setProblem(words.partBlank, "parts_used");
      // Save for later cannot revise a follow-up created by Confirm all.
      if (form.followUpEdit !== undefined) {
        saveTop.current = saveButton.current?.getBoundingClientRect().top;
        if (review) settle(held);
        setProblem(null);
        setLocalResult((last) => ({
          press: (last?.press ?? 0) + 1,
          checked: false,
          version: held?.version,
          text: review
            ? t("web.guestChoice.keptSaved")
            : t("web.guestChoice.followUpFixed"),
        }));
        return;
      }
      setLocalResult(null);
      // A proposal edit alone is local until Confirm all. Cancel would
      // discard it even though the guest just asked us to keep it.
      if (!review && (row || edits.parts_used)) return;
      if (!Object.values(offered).includes(null)) return onCancel();
      // A choice of the saved value needs no PATCH. Cancel would remount
      // the editor and forget which proposal fields were left out.
      retainOmissions();
      settle(held);
      setProblem(null);
      return;
    }
    setLocalResult(null);
    if (!beginPress("save")) return;
    setSavingLater(true);
    setProblem(null);
    const edited = await patch();
    if (!edited.ok) return fail(edited.error);
    settle(edited.value.closeout);
    sending.current = false;
    setSavingLater(false);
    setShowErrors(false);
    if (incomplete) setProblem(words.partBlank, "parts_used");
    else notify(words.savedForLater, true);
    firstFieldRef.current?.focus();
    onCompleted();
  };

  // Typed values win (AI rule 4): what the person typed is saved first, so
  // Hum fills only the fields still empty.
  const confirmAll = async () => {
    if (
      lock.current ||
      !online ||
      blocked() ||
      draftBusy ||
      proposal?.kind !== "ready"
    )
      return;
    if (saveForLater && quantityWaits(selected))
      return setProblem(words.partBlank, "parts_used");
    setLocalResult(null);
    if (!beginPress("confirm_draft")) return;
    setDraftBusy("confirm");
    setProblem(null);
    const saved = await saveBeforeConfirm();
    if (!saved) return;
    const result = await works.confirmCloseOut(
      order.id,
      confirmDraftCommand(proposal.proposal, saved.seen, offered),
    );
    if (!result.ok) {
      const source = detail.closeout_draft?.source_media_id;
      if (guest && source && unansweredSave(result.error))
        setForm((f) => ({
          ...f,
          // Compare later edits with the visible controls at the press.
          // The wire command also includes omissions for moved fields.
          confirmation: { source, offer: proposal.offer, edits },
        }));
      return fail(result.error);
    }
    sending.current = false;
    setDraftBusy(null);
    settle(result.value.closeout);
    setEdits({});
    notify(words.draft.confirmedToast, true);
  };

  const dismiss = async () => {
    if (checkLock.current || !online || blocked() || draftBusy) return;
    setLocalResult(null);
    setDraftBusy("dismiss");
    setProblem(null);
    const result = await works.confirmCloseOut(order.id, {
      kind: "dismiss_draft",
    });
    if (!result.ok) return fail(result.error, "dismiss_draft");
    setDraftBusy(null);
    setEdits({});
    notify(words.draft.dismissedToast, true);
  };

  const retry = async () => {
    if (
      checkLock.current ||
      !online ||
      savingGuest ||
      draftBusy ||
      canSubmit?.() === false
    )
      return;
    setLocalResult(null);
    setDraftBusy("retry");
    setProblem(null);
    const result = await works.retryDraft(order.id);
    if (!result.ok) return fail(result.error, "retry_draft");
    setDraftBusy(null);
  };

  // A refused press on Hum's draft shows even while choices are due.
  const inlineShown =
    !finalMove &&
    inline &&
    (!review || (problem && (!choices?.locked || issue?.about === "draft")));
  // Ties a guest's save error to the input it is about.
  const problemId = `${base}-issue`;
  const about = guest && inlineShown ? issue?.about : undefined;
  const faulty = (is: boolean, by = problemId) =>
    is ? { "aria-invalid": true, "aria-describedby": by } : undefined;
  const saveFault = about === "parts_used" ? problem : null;
  const partFault = saveFault ?? (guest && errors.parts);
  const partFaultId = saveFault ? problemId : errorId("parts");
  const partFaults = partFault
    ? faultyParts(
        draft,
        partFault,
        lists ?? defaultCloseOutSetting.lists[order.work_type],
      )
    : undefined;

  const pickField = (which: PickList) => {
    const label = closeOutFieldLabels[which];
    const current = draft[which];
    const error = errors[which];
    const id = fieldId(which);
    return (
      <div key={which} className="co-field">
        <label
          htmlFor={id}
          className={`hum-label${error ? " is-invalid" : ""}`}
        >
          {label}
        </label>
        {wrap(
          which,
          <>
            {lists ? (
              <Select
                id={id}
                className="hum-input co-select"
                value={current?.key ?? ""}
                disabled={busy}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId(which) : undefined}
                {...faulty(
                  !error && about === which && current?.key !== OTHER_KEY,
                )}
                onChange={(e) =>
                  edit(choosePick(draft, which, e.target.value, lists[which]))
                }
              >
                <option value="">{words.choose}</option>
                {pickChoices(lists[which], which, current).map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.name}
                  </option>
                ))}
              </Select>
            ) : (
              <span className="hum-skeleton co-skeleton" aria-hidden="true" />
            )}
            {current?.key === OTHER_KEY ? (
              <input
                type="text"
                className="hum-input co-other"
                aria-label={words.otherLabel(label)}
                placeholder={words.otherPlaceholder}
                value={current.text}
                disabled={busy}
                aria-invalid={error ? true : undefined}
                {...faulty(!error && about === which)}
                onChange={(e) => edit(typeOther(draft, which, e.target.value))}
              />
            ) : null}
            {error ? (
              <p id={errorId(which)} className="co-error">
                {error}
              </p>
            ) : null}
            <Provenance line={provenance[which]} />
          </>,
        )}
      </div>
    );
  };

  const clearedComponent = review?.fields.component && !draft.component;
  const componentPick = components ? (
    <div className="co-field">
      <label htmlFor={`${base}-component`} className="hum-label">
        {words.optionalLabel(failedComponentLabel())}
      </label>
      {wrap(
        "component",
        <Select
          id={`${base}-component`}
          className={
            clearedComponent
              ? "hum-input co-select co-choice-empty"
              : "hum-input co-select"
          }
          value={draft.component ? componentId(draft.component) : ""}
          disabled={busy}
          {...faulty(about === "component")}
          onChange={(e) =>
            edit(chooseComponent(draft, e.target.value, components))
          }
        >
          <option value="">
            {clearedComponent ? t("web.guestChoice.youCleared") : words.choose}
          </option>
          {components.kept ? (
            <option value={components.kept.id}>{components.kept.name}</option>
          ) : null}
          {components.groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {componentText(c)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>,
      )}
    </div>
  ) : null;

  // Keep the result beside the group that contained Check again, even
  // when confirming the proposal removes its controls.
  const atProposal = review?.check ? choices?.inProposal : byProposal && !place;
  const below = place === "below" && !review?.check;
  const recoveryStatus = (here: boolean) =>
    guest && (
      <div
        className="co-recovery-result"
        role="status"
        id={here ? `${base}-result` : undefined}
        tabIndex={here && result?.checked ? -1 : undefined}
        data-near={place === "above" || undefined}
      >
        {here && !finalMove && result?.checked && (
          <p key={result.press} className="wo-note">
            {resultText}
          </p>
        )}
      </div>
    );
  const partsError = errors.parts;
  const settingFailed = setting.kind === "failed";

  return (
    <section
      className={`co-section${busy || draftBusy !== null ? " is-busy" : ""}`}
      aria-labelledby={`${base}-heading`}
      {...(guest ? presses : undefined)}
    >
      {!online ? <OfflineNote body={words.offlineBody} /> : null}
      <div className="co-head">
        <h2
          id={`${base}-heading`}
          ref={firstFieldRef}
          tabIndex={-1}
          className="hum-type-title-section"
        >
          {words.heading}
        </h2>
        <p className="co-needs">{layout.needs}</p>
      </div>

      <div className="co-proposal-region">
        {proposal && !finalMove ? (
          <CloseOutProposal
            view={proposal}
            moved={moved}
            {...(guest && { guestRow })}
            choiceSummary={choices?.inProposal ? choices.summary : null}
            choiceInstruction={choices?.proposalInstruction}
            choiceLocked={!!choices?.locked}
            unresolvedCheck={unresolvedCheck}
            choiceHelp={helper}
            confirmId={`${base}-confirm_draft`}
            decide={mayDecideDraft}
            lists={lists}
            edits={edits}
            onEdits={(next) => {
              countEdit();
              setLocalResult(null);
              setEdits(next);
            }}
            busy={draftBusy}
            online={online && !saving && !savingGuest}
            onConfirmAll={() => void confirmAll()}
            onDismiss={() => void dismiss()}
            onRetry={mayDecideDraft ? () => void retry() : undefined}
          />
        ) : null}

        {atProposal && recoveryStatus(true)}
      </div>
      {setting.kind === "loading" ? (
        <p className="co-muted" role="status">
          {words.loadingLists(siteName)}
        </p>
      ) : settingFailed ? (
        <div className="wo-note" role="alert">
          <Icon id="alert" size={16} />
          <p>{words.listsFailed(siteName)}</p>
          {online ? <TryAgain onClick={onRetryLists} /> : null}
        </div>
      ) : null}

      {showErrors && check?.checklist ? (
        <div
          ref={check.summary ? undefined : summaryRef}
          tabIndex={-1}
          className="co-summary-error"
          role="alert"
        >
          <Icon id="alert" size={18} />
          <div>
            <p className="co-summary-title">{check.checklist.title}</p>
            {check.checklist.gap === "blank_required" ? (
              <p>
                {check.checklist.body}{" "}
                <button
                  type="button"
                  className="co-goto"
                  onClick={() =>
                    check.checklist?.gap === "blank_required" &&
                    goToStep(check.checklist.stepId)
                  }
                >
                  {check.checklist.goTo}
                </button>
              </p>
            ) : check.checklist.goTo ? (
              <p>
                <button
                  type="button"
                  className="co-goto"
                  onClick={goToChecklist}
                >
                  {check.checklist.goTo}
                </button>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {showErrors && check?.summary ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          className="co-summary-error"
          role="alert"
        >
          <Icon id="alert" size={18} />
          <div>
            <p className="co-summary-title">{check.summary.title}</p>
            <p>
              {check.summary.body}{" "}
              <button
                type="button"
                className="co-goto"
                onClick={() => goTo(check.summary?.goTo.field ?? "problem")}
              >
                {check.summary.goTo.label}
              </button>
            </p>
          </div>
        </div>
      ) : null}

      {layout.failure ||
      review?.fields.parts_used ||
      review?.fields.problem ||
      review?.fields.cause ||
      review?.fields.remedy ? (
        <>
          {layout.pickCount && !(showErrors && check?.summary) ? (
            <p className="co-count">{layout.pickCount}</p>
          ) : null}
          <div className="co-picks">
            {pickLists.map(pickField)}
            {componentPick}
          </div>

          <fieldset
            className="co-parts"
            aria-describedby={partsError ? errorId("parts") : undefined}
          >
            <legend className={`hum-label${partsError ? " is-invalid" : ""}`}>
              {closeOutFieldLabels.parts}
              <span className="co-help">{words.partsHelp(siteCode)}</span>
            </legend>
            {wrap(
              "parts_used",
              <>
                {draft.parts.map((part, i) => (
                  <div key={part.id} className="co-part-row">
                    <div className="co-part-name">
                      <Icon id="part" size={16} />
                      <input
                        id={i === 0 ? fieldId("parts") : undefined}
                        type="text"
                        className="hum-input"
                        list={listId}
                        aria-label={words.partNameLabel(i + 1)}
                        placeholder={words.partName}
                        value={part.name}
                        disabled={busy}
                        aria-invalid={!guest && partsError ? true : undefined}
                        {...faulty(
                          partFaults?.get(part.id) === "name",
                          partFaultId,
                        )}
                        onFocus={() => setTyping(part.name)}
                        onChange={(e) => {
                          edit(
                            changePartRow(draft, part.id, {
                              name: e.target.value,
                            }),
                          );
                          setTyping(e.target.value);
                        }}
                      />
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      className="hum-input co-quantity wo-mono"
                      aria-label={words.quantityLabel(i + 1)}
                      value={part.quantity}
                      disabled={busy}
                      {...faulty(
                        partFaults?.get(part.id) === "quantity",
                        partFaultId,
                      )}
                      onChange={(e) =>
                        edit(
                          changePartRow(draft, part.id, {
                            quantity: e.target.value,
                          }),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="co-icon-button"
                      aria-label={words.removePart(part.name, i + 1)}
                      disabled={busy}
                      onClick={() => edit(removePartRow(draft, part.id))}
                    >
                      <Icon id="close" size={16} />
                    </button>
                    {review?.proposedRows.includes(part.id) ? (
                      <strong className="co-choice-origin">
                        {t("web.guestChoice.origin")}
                      </strong>
                    ) : null}
                  </div>
                ))}
                <datalist id={listId}>
                  {suggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <div className="co-part-actions">
                  <button
                    id={draft.parts.length === 0 ? fieldId("parts") : undefined}
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={busy}
                    onClick={() => edit(addPartRow(draft, newId()))}
                  >
                    <Icon id="plus" size={14} />
                    {words.addPart}
                  </button>
                  {review?.fields.parts_used && draft.noParts ? null : (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary co-toggle"
                      aria-pressed={draft.noParts}
                      disabled={busy}
                      onClick={() => edit(toggleNoParts(draft))}
                    >
                      {draft.noParts ? <Icon id="check" size={14} /> : null}
                      {words.noPartsUsed}
                    </button>
                  )}
                </div>
                {partsError ? (
                  <p id={errorId("parts")} className="co-error">
                    {partsError}
                  </p>
                ) : null}
                <Provenance line={provenance.parts} />
              </>,
            )}
          </fieldset>
        </>
      ) : componentPick ? (
        <div className="co-picks">{componentPick}</div>
      ) : null}

      {route ? (
        <div className="co-time-row">
          <Icon id="checklist" size={16} />
          <span className="co-time-label">{t("web.routes.checkpoints")}</span>
          <span className="co-time-value co-muted">
            {checkpointProgress
              ? closeOutCheckpointLine(checkpointProgress)
              : t("web.routes.closeOutProgressUnavailable")}
          </span>
        </div>
      ) : layout.checklist || (checklist && checklist.total > 0) ? (
        <div className="co-time-row">
          <Icon id="checklist" size={16} />
          <span className="co-time-label">{closeOutFieldLabels.checklist}</span>
          <span className="co-time-value co-muted">
            {checklistReady
              ? closeOutChecklistLine(checklist)
              : t("web.work-orders.CloseOutSection.CloseOutEditor")}
          </span>
        </div>
      ) : null}

      <TimeRows
        rows={timeRows}
        id={fieldId("time")}
        error={errors.time ?? null}
        errorId={errorId("time")}
      />

      <div className="co-field">
        <label htmlFor={fieldId("note")} className="hum-label">
          {words.optionalLabel(words.note)}
        </label>
        {wrap(
          "note",
          <textarea
            id={fieldId("note")}
            className="hum-input co-note"
            rows={2}
            placeholder={words.notePlaceholder}
            value={draft.note}
            disabled={busy}
            aria-invalid={errors.note ? true : undefined}
            {...faulty(!errors.note && about === "note")}
            onChange={(e) => edit({ ...draft, note: e.target.value })}
          />,
        )}
        {errors.note ? <p className="co-error">{errors.note}</p> : null}
      </div>

      {!finalMove && followUpWarning ? (
        <div className="wo-note is-redline">
          <Icon id="alert" size={16} />
          <div className="co-follow-up-warning">
            <div role="alert">
              <p>{followUpWarning}</p>
            </div>
            <p className="co-follow-up-result" role="status">
              {result && !result.checked && (
                <span key={result.press}>{result.text}</span>
              )}
            </p>
          </div>
        </div>
      ) : null}
      {inlineShown ? (
        <div className="wo-note is-redline" role="alert">
          <Icon id="alert" size={16} />
          <p id={problemId}>{inline}</p>
        </div>
      ) : null}

      <div ref={checkRegion} className="co-check-region">
        {guest ? (
          <HoldPlace
            holding={checking || !!receipt || unresolvedCheck || paused}
            edits={ownEdits}
            action={saveButton}
            region={checkRegion}
            check={`${base}-check`}
            result={`${base}-result`}
            atProposal={!!atProposal}
            shown={!!result?.checked}
          />
        ) : null}
        {!atProposal && recoveryStatus(!below)}
        {finalMove === "check" ? (
          <div className="co-choice-summary" role="alert">
            <strong className="co-choice-line">
              <Icon id="warning" size={18} />
              {t("web.guestChoice.moveUnanswered")}
            </strong>
            <p>{t("web.guestChoice.moveCheck")}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              ref={checkMove}
              id={`${base}-check`}
              disabled={!online || checking}
              onClick={() => void checkAgain()}
            >
              {t("web.guestChoice.check")}
            </button>
          </div>
        ) : null}
        {choices && !choices.inProposal ? choices.summary : null}
      </div>
      <div className="co-actions">
        <button
          id={`${base}-complete`}
          type="button"
          className={`hum-btn ${paused ? "hum-btn--secondary is-locked" : proposal?.kind === "ready" ? "hum-btn--secondary" : "hum-btn--primary"}`}
          aria-disabled={paused || undefined}
          disabled={
            checking ||
            choices?.locked ||
            !online ||
            busy ||
            draftBusy !== null ||
            !lists ||
            !checklistReady
          }
          aria-busy={saving ? true : undefined}
          onClick={() => void complete()}
        >
          <Icon id="check" size={14} />
          {completed
            ? saving
              ? words.draft.saving
              : words.draft.saveAndConfirm
            : saving || finalMove === "pending"
              ? words.completing
              : words.complete}
        </button>
        {saveForLater && !completed ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            ref={saveButton}
            id={`${base}-save`}
            disabled={choices?.locked || !online || busy}
            aria-busy={savingGuest || undefined}
            onClick={() => void saveLater()}
          >
            {savingGuest ? words.draft.saving : words.saveForLater}
          </button>
        ) : null}
        <button
          type="button"
          className={`hum-btn hum-btn--secondary${paused ? " is-locked" : ""}`}
          aria-disabled={paused || undefined}
          disabled={busy}
          onClick={() => {
            if (!holding.current && !blocked()) onCancel();
          }}
        >
          {words.cancel}
        </button>
        {choices?.link}
        {recoveryStatus(below)}
        {finalMove ||
        (online && pending && !completed && choices?.locked) ? null : (
          <p className="co-after">
            {!online
              ? words.needsConnection
              : pending && !completed
                ? words.draft.completeLine
                : afterCompleteLine(layout, people, viewer.id)}
          </p>
        )}
      </div>
    </section>
  );
}

function TimeRows({
  rows,
  id,
  error,
  errorId,
}: {
  rows: readonly CloseOutTimeRow[];
  id: string;
  error: string | null;
  errorId: string;
}) {
  return (
    <div className="co-time" id={id} tabIndex={-1}>
      <ul className="co-time-list" aria-label={words.notEditable}>
        {rows.map((row) => (
          <li key={row.label} className="co-time-row">
            <Icon id={row.icon} size={16} />
            <span className="co-time-label">
              {row.label}
              <span className="co-muted"> · {row.detail}</span>
            </span>
            <span className="co-time-value wo-mono-reading">{row.value}</span>
          </li>
        ))}
      </ul>
      {error ? (
        <p id={errorId} className="co-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The close-out read-only (P12, P13): what was recorded, who confirmed it,
 * and for a Planner, Supervisor, Manager or Admin who can't type, `Confirm
 * for <name>…` with the #145-34 panel. Late entries after Close read as
 * sent to the supervisor review queue (WO rule 18).
 */
export function CloseOutSummary({
  draftRole,
  mayConfirmOwn,
  mayKeepFollowUp,
  speakerId,
  candidates: peopleOnWork,
  onPanel,
  onTypeInstead,
  ...shared
}: Shared & {
  /** Opens the close-out for typing (#165: after Dismiss and type instead). */
  onTypeInstead: () => void;
  draftRole: CloseOutRole;
  /** The technician on a Complete work order whose close-out lost its confirm. */
  mayConfirmOwn: boolean;
  mayKeepFollowUp: boolean;
  speakerId?: string;
  candidates: readonly { id: string; name: string }[];
  /** The page hides its header actions while the confirm-for panel is open. */
  onPanel: (open: boolean) => void;
}) {
  const {
    detail,
    setting,
    timeZone,
    nowIso,
    viewer,
    timeRows,
    online,
    works,
    notify,
    onRefused,
  } = shared;
  const order = detail.work_order;
  const base = useId();
  const rule = closeOutRuleFor(
    settingOf(setting) ?? defaultCloseOutSetting,
    order.work_type,
  );
  const closeOut = detail.closeout;
  const rowsView = closeOutRowsView({
    rule,
    closeOut,
    workedMs: workedMsOf(detail, nowIso),
  });
  const layout = closeOutLayout(
    order.work_type,
    rowsView,
    madeFromPm(order) && order.asset_id === null,
  );
  const provenance: Partial<Record<ProvenanceField, string>> = provenanceLines(
    closeOut,
    detail.closeout_ai_fields,
  );
  const known = settingOf(setting);
  const lists = known?.lists[order.work_type] ?? null;
  const confirmed = confirmedLine(closeOut, timeZone);
  const pending = draftHoldsClose(detail.closeout_draft?.state);
  const waiting =
    !isLocked(order.status) && (pending || rowsView.state.unconfirmed);
  const late = lateCloseOutLines(detail.late_closeout);
  const candidates = speakerId
    ? peopleOnWork.filter((c) => c.id === speakerId)
    : peopleOnWork;
  const candidate = candidates[0];
  const speaker = shared.people.find((p) => p.id === speakerId);
  const [panel, setPanel] = useState(false);
  const [forId, setForId] = useState("");
  const [reason, setReason] = useState<ConfirmReason>("has_left");
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [edits, setEdits] = useState<DraftEdits>({});
  const [draftBusy, setDraftBusy] = useState<DraftBusy>(null);
  const [omittedFollowUp, setOmittedFollowUp] = useState<string | null>(null);
  useUnsavedDraft(
    "close-out",
    Object.keys(edits).length > 0 ||
      (panel &&
        (note.trim() !== "" ||
          (forId !== "" && forId !== candidate?.id) ||
          reason !== "has_left" ||
          omittedFollowUp !== null)),
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLHeadingElement>(null);
  const technician = draftRole === "edit" && !isLocked(order.status);
  const proposal = isLocked(order.status)
    ? null
    : proposalView({
        draft: detail.closeout_draft ?? null,
        values: closeOut,
        edits,
        media: detail.media,
        viewerId: viewer.id,
      });
  const rows = closeOutSummary(
    closeOut,
    layout,
    provenance,
    proposal?.kind === "ready" ? proposal.rows.map((row) => row.field) : [],
    componentsOf(known, order, shared.assets),
  );
  const person = candidates.find((c) => c.id === forId) ?? candidate;
  const followUp = proposal?.kind === "ready" ? proposal.offer.follow_up : null;
  const leaveOutFollowUp =
    followUp !== null && omittedFollowUp === followUp.title;
  const mustLeaveOutFollowUp = followUp !== null && !mayKeepFollowUp;
  const first = person ? firstName(person.name) : "";
  const reasonError = person ? confirmForError(reason, note, first) : null;

  useEffect(() => {
    onPanel(panel);
    if (panel) panelRef.current?.focus();
  }, [panel, onPanel]);
  useEffect(() => () => onPanel(false), [onPanel]);

  const closePanel = () => {
    setPanel(false);
    setShown(false);
    setProblem(null);
    setOmittedFollowUp(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const fail = (failure: WorkOrdersFailure) => {
    setBusy(false);
    setDraftBusy(null);
    const message = refusalText(failure, codeOf(order), null, {
      workType: order.work_type,
      mayAuthor: shared.mayBuildChecklists,
    });
    if (refusalReloads(failure)) {
      // A concurrent decision can remove the close-out block on reload.
      notify(message);
      onRefused();
    } else {
      setProblem(message);
    }
  };

  const confirmFor = async () => {
    if (
      !person ||
      busy ||
      !online ||
      (mustLeaveOutFollowUp && !leaveOutFollowUp)
    )
      return;
    setShown(true);
    if (reasonError) return;
    setBusy(true);
    setProblem(null);
    const result = await works.confirmCloseOut(
      order.id,
      proposal?.kind === "ready"
        ? confirmDraftForCommand(
            proposal.proposal,
            seenOf(closeOut),
            person.id,
            reason,
            note,
            leaveOutFollowUp,
          )
        : confirmForCommand(seenOf(closeOut), person.id, reason, note),
    );
    if (!result.ok) return fail(result.error);
    setBusy(false);
    setPanel(false);
    setOmittedFollowUp(null);
    notify(words.confirmedToast(person.name), true);
  };

  const confirmOwn = async () => {
    if (busy || !online) return;
    setBusy(true);
    setProblem(null);
    const result = await works.confirmCloseOut(order.id, {
      kind: "confirm",
      seen: seenOf(closeOut),
    });
    if (!result.ok) return fail(result.error);
    setBusy(false);
    notify(words.confirmedOwnToast, true);
  };

  const confirmAll = async () => {
    if (busy || draftBusy || !online || proposal?.kind !== "ready") return;
    setDraftBusy("confirm");
    setProblem(null);
    const result = await works.confirmCloseOut(
      order.id,
      confirmDraftCommand(proposal.proposal, seenOf(closeOut), edits),
    );
    if (!result.ok) return fail(result.error);
    setDraftBusy(null);
    setEdits({});
    notify(words.draft.confirmedToast, true);
  };

  const dismiss = async () => {
    if (busy || draftBusy || !online) return;
    setDraftBusy("dismiss");
    setProblem(null);
    const result = await works.confirmCloseOut(order.id, {
      kind: "dismiss_draft",
    });
    if (!result.ok) return fail(result.error);
    setDraftBusy(null);
    setEdits({});
    notify(words.draft.dismissedToast, true);
    if (technician) onTypeInstead();
  };

  const retry = async () => {
    if (draftBusy || !online) return;
    setDraftBusy("retry");
    setProblem(null);
    const result = await works.retryDraft(order.id);
    if (!result.ok) return fail(result.error);
    setDraftBusy(null);
  };

  return (
    <section
      className={`co-section${busy || draftBusy !== null ? " is-busy" : ""}`}
      aria-labelledby={`${base}-heading`}
    >
      <div className="co-head">
        <h2 id={`${base}-heading`} className="hum-type-title-section">
          {words.heading}
        </h2>
        <p className="co-needs">{layout.needs}</p>
      </div>
      {proposal ? (
        <CloseOutProposal
          view={proposal}
          decide={technician}
          lists={lists}
          edits={edits}
          onEdits={setEdits}
          busy={draftBusy}
          online={online && !busy}
          onConfirmAll={() => void confirmAll()}
          onDismiss={() => void dismiss()}
          onRetry={
            technician || draftRole === "confirm_for"
              ? () => void retry()
              : undefined
          }
        />
      ) : null}
      {rows.length > 0 ? (
        <dl className="co-read">
          {rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd className={row.value === words.notGiven ? "co-muted" : ""}>
                {row.value}
              </dd>
              {row.provenance ? (
                <dd className="co-muted co-provenance">{row.provenance}</dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}
      <TimeRows rows={timeRows} id={`${base}-time`} error={null} errorId="" />
      {confirmed ? (
        <p className="co-line">
          <Icon id="check-circle" size={16} />
          {confirmed}
        </p>
      ) : waiting ? (
        <p className="co-line">
          <Icon id="clock" size={16} />
          {waitingForConfirmation(draftRole, speaker?.name ?? candidate?.name)}
        </p>
      ) : null}
      {waiting && pending && order.status === "complete" ? (
        <p className="co-line">
          <Icon id="lock" size={16} />
          {words.draft.closeWaits}
        </p>
      ) : null}
      {late.map((line) => (
        <p key={line} className="co-line">
          <Icon id="history" size={16} />
          {line}
        </p>
      ))}

      {waiting &&
      draftRole === "confirm_for" &&
      person &&
      !panel &&
      (!pending || proposal?.kind === "ready") ? (
        <div className="co-confirm-for">
          <button
            ref={triggerRef}
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            onClick={() => setPanel(true)}
          >
            {words.confirmFor(firstName(person.name))}
          </button>
          <p className="co-after">
            {words.confirmForLine(firstName(person.name))}
          </p>
        </div>
      ) : null}

      {waiting && draftRole === "confirm_for" && person && panel ? (
        <div className="co-panel">
          <h3
            ref={panelRef}
            tabIndex={-1}
            className="hum-type-title-section co-panel-title"
          >
            {words.panelTitle(person.name)}
          </h3>
          <p className="co-muted">{words.panelIntro(first)}</p>
          {candidates.length > 1 ? (
            <div className="co-field">
              <label htmlFor={`${base}-for`} className="hum-label">
                {words.confirmingFor}
              </label>
              <Select
                id={`${base}-for`}
                className="hum-input co-select"
                value={person.id}
                disabled={busy}
                onChange={(e) => setForId(e.target.value)}
              >
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <RadioGroup
            aria-labelledby={`${base}-reason-legend`}
            name={`${base}-reason`}
            value={reason}
            onChange={(r) => setReason(r as ConfirmReason)}
            isDisabled={busy}
            optionsClassName=""
          >
            <fieldset role="presentation" className="co-reasons">
              <legend id={`${base}-reason-legend`} className="hum-label">
                {words.why(first)}
              </legend>
              {confirmReasons.map((r) => (
                <Radio key={r} className="co-reason" value={r}>
                  {confirmReasonLabels[r]}
                </Radio>
              ))}
            </fieldset>
          </RadioGroup>
          <div className="co-field">
            <label htmlFor={`${base}-note`} className="hum-label">
              {reason === "other" ? (
                <>
                  {words.reason}
                  <span className="co-required"> · {words.required}</span>
                </>
              ) : (
                words.optionalLabel(words.reason)
              )}
            </label>
            <textarea
              id={`${base}-note`}
              className="hum-input co-note"
              rows={2}
              value={note}
              disabled={busy}
              aria-invalid={shown && reasonError ? true : undefined}
              aria-describedby={`${base}-note-help`}
              onChange={(e) => setNote(e.target.value)}
            />
            {shown && reasonError ? (
              <p id={`${base}-note-help`} className="co-error">
                {reasonError}
              </p>
            ) : (
              <p id={`${base}-note-help`} className="co-help">
                {words.reasonHelp(first)}
              </p>
            )}
          </div>
          <p className="co-muted">
            {words.recorded(
              recordedLine(viewer.name, person.name, reason, note),
            )}
          </p>
          {followUp ? (
            <div className="co-field">
              <Checkbox
                isSelected={leaveOutFollowUp}
                isDisabled={busy}
                onChange={(on) =>
                  setOmittedFollowUp(on ? followUp.title : null)
                }
              >
                {words.draft.leaveOutFollowUp}
              </Checkbox>
              {mustLeaveOutFollowUp ? (
                <p className="co-help">{words.draft.standInFollowUp}</p>
              ) : null}
            </div>
          ) : null}
          {problem ? (
            <div className="wo-note is-redline" role="alert">
              <Icon id="alert" size={16} />
              <p>{problem}</p>
            </div>
          ) : null}
          <div className="co-actions">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={
                !online || busy || (mustLeaveOutFollowUp && !leaveOutFollowUp)
              }
              aria-busy={busy ? true : undefined}
              onClick={() => void confirmFor()}
            >
              {busy
                ? words.confirming
                : proposal?.kind === "ready"
                  ? words.confirmAllFor(first)
                  : words.panelTitle(first)}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={closePanel}
            >
              {words.cancel}
            </button>
            {!online ? (
              <p className="co-after">{words.confirmNeedsConnection}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {waiting && mayConfirmOwn && !pending ? (
        <div className="co-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online || busy}
            aria-busy={busy ? true : undefined}
            onClick={() => void confirmOwn()}
          >
            {busy ? words.confirming : words.confirmOwn}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onTypeInstead}
          >
            <Icon id="pencil" size={14} />
            {words.draft.typeFields}
          </button>
        </div>
      ) : null}
      {problem && !panel ? (
        <div className="wo-note is-redline" role="alert">
          <Icon id="alert" size={16} />
          <p>{problem}</p>
        </div>
      ) : null}
    </section>
  );
}
