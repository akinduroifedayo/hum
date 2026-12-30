import { t } from "@hum/i18n/mobile";
import {
  type CloseOutDraft as AiDraft,
  type AssetDowntime,
  type CloseOut,
  type CloseOutAiField,
  type CloseOutChanges,
  type CloseOutProblem,
  type CloseOutRule,
  type CloseOutSetting,
  type CloseOutState,
  type CloseOutValueField,
  type CloseOutValues,
  type CloseOutView,
  type ComponentsKnown,
  type ConfirmReason,
  checklistCountLine,
  closeOutChangesProblem,
  closeOutRuleFor,
  closeOutView,
  componentId,
  confirmReasonLabels,
  confirmReasons,
  type DraftEdits,
  type DraftProposal,
  failedComponentLabel,
  followUpTitleProblem,
  isLocked,
  isWorkType,
  OTHER_KEY,
  type PickValue,
  type ProposalField,
  proposalFieldLabels,
  type Role,
  type SiteCrew,
  type SitePerson,
  spokenText,
  type TimeSheet,
  type WorkOrderEvent,
  type WorkOrderMove,
  type WorkOrderStatus,
  workTypeLabels,
} from "@hum/session";
import { phoneSizes, phoneType, radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { AiMark } from "../requests/AiMark";
import { useBack } from "../shell/back-handler.ts";
import {
  DetentSheet,
  type DetentSheetHandle,
  OverSheet,
  SheetFirstField,
  SheetScrollView,
} from "../shell/DetentSheet";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import {
  useFormChanged,
  useLeaveForm,
  useSentDraft,
} from "../sites/leave-form.ts";
import { Attachments, type PhoneMedia } from "./Attachments";
import { BarGap } from "./BarGap";
import type { ChecklistOnPhone } from "./checklist.ts";
import {
  afterSyncLine,
  attemptOf,
  completeFieldGaps,
  type DraftRecording,
  type DraftSource,
  draftValue,
  draftWaitingLine,
  offeredEdits,
  offlineCaptureLine,
  proposalOf,
  standInNeedsFollowUpOmission,
} from "./close-out-draft-model.ts";
import {
  addPart,
  type CloseOutDraft,
  type CloseOutGap,
  type CloseOutPanel,
  closeOutGapsOf,
  closeOutLayoutOf,
  closeOutPanelOf,
  closeOutRoleOf,
  componentOptionsOf,
  componentRowOf,
  confirmForProblemOf,
  draftChanges,
  draftOf,
  draftOnLatest,
  gapSummaryOf,
  gapsFromMissing,
  gapText,
  isValueField,
  listIntroOf,
  listOptionsOf,
  type PickField,
  partsTrailOf,
  pickRowOf,
  problemText,
  recordedLineOf,
  requiredCountOf,
  routineCloseOutNoteOf,
  type SummaryRow,
  slideReasonOf,
  stepPart,
  summaryRowsOf,
  timeRowsOf,
  toggleNoParts,
  type WaitingFor,
} from "./close-out-model.ts";
import type { CloseOutRead } from "./close-out-read.ts";
import { checklistCopy, closeOutCopy as words } from "./copy.ts";
import { codeOf } from "./model.ts";
import { CompleteBar } from "./SlideToComplete";
import { ChoiceRow } from "./step-blocks";
import type {
  CloseOutResult,
  CompleteResult,
  ConfirmResult,
  confirmWithCloseOut,
  DraftCommandResult,
  DraftIdentity,
  MoveResult,
  WorkOrderNode,
} from "./store.ts";
import type { VoicePreference } from "./voice-capture.ts";

type CloseOutOrder = { id: string; site_id: string; work_type: string };

/** What the work order page needs for close-out by hand (#162), all of it working with no signal. */
export interface PhoneCloseOut {
  shown: (workOrderId: string) => CloseOut | null;
  aiEnabled: boolean | null;
  draft: (id: string) => AiDraft | null;
  offlineRecording: (id: string) => boolean;
  recordingOf: (id: string) => DraftRecording | null;
  ledger: (id: string) => CloseOutAiField[];
  state: (order: CloseOutOrder, now: string) => CloseOutState;
  voice: VoicePreference;
  close: (
    order: CloseOutOrder,
    move: WorkOrderMove,
  ) => MoveResult | { ok: false; closeout: CloseOutState };
  /**
   * Whether the job takes a confirm or Complete as the phone holds it now, or
   * a confirm in `confirmFor`'s place. Every press asks it first, before it
   * checks or saves anything: a sync can land before the page redraws (#1725).
   */
  takes: (id: string, confirmFor?: string) => boolean;
  /** Whether the close-out still says what was on screen, null for none. */
  unchanged: (id: string, reviewed: CloseOut | null) => boolean;
  /** Confirm or Done on a completed job; `reviewed` was on screen before `changes`. */
  confirmTyped: (
    order: CloseOutOrder,
    reviewed: CloseOut | null,
    changes: CloseOutChanges,
    nowIso: string,
    known: ComponentsKnown,
  ) => ReturnType<typeof confirmWithCloseOut>;
  confirmDraft: (
    order: CloseOutOrder,
    expected: DraftIdentity,
    reviewed: CloseOut | null,
    edits: DraftEdits,
    standIn?: { for: string; reason: ConfirmReason; note: string | null },
  ) => DraftCommandResult;
  dismissDraft: (id: string, expected: DraftIdentity) => DraftCommandResult;
  retryDraft: (id: string) => Promise<boolean>;
  draftRefusalOf: (id: string) => { id: string; reason: string } | null;
  discardDraftRefusal: (id: string) => void;
  /** The site's lists and required fields as the phone last pulled them. */
  setting: CloseOutSetting;
  /** What a failed component can name on this work order (#1725). */
  components: (order: CloseOutOrder) => ComponentsKnown;
  /** False until the site's first pull lands: then each field is typed (P6, P7). */
  listsKnown: boolean;
  siteCode: string;
  suggestions: (typed: string) => string[];
  lateOf: (workOrderId: string) => boolean;
  save: (
    order: CloseOutOrder,
    changes: CloseOutChanges,
    known: ComponentsKnown,
  ) => CloseOutResult;
  complete: (
    order: CloseOutOrder & { status: string },
    reviewed: CloseOut | null,
    changes: CloseOutChanges,
    nowIso: string,
    known: ComponentsKnown,
  ) => CompleteResult | CloseOutResult;
  confirmFor: (
    workOrderId: string,
    input: { for: string; reason: ConfirmReason; note: string | null },
    reviewed: CloseOut | null,
  ) => ConfirmResult | { ok: false; problem: "draft_changed" };
}

/** The shared close-out view (web and phone read it the same way) for this work order. */
export function closeOutViewFor(input: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  viewer: { id: string; roles: readonly Role[]; guest?: boolean };
  people: readonly Pick<SitePerson, "id" | "name">[];
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  sheet: TimeSheet;
  now: string;
}): { view: CloseOutView; shown: CloseOut | null; rule: CloseOutRule } {
  const shown = input.closeOut.shown(input.order.id);
  const view = closeOutView({
    status: input.order.status,
    workType: input.order.work_type,
    plan: input.order,
    crews: input.crews,
    viewer: input.viewer,
    people: input.people,
    timePersonIds: input.sheet.people.map((p) => p.person_id),
    setting: input.closeOut.setting,
    closeOut: shown,
    workedMs: input.sheet.worked_ms,
  });
  const state = input.closeOut.state(input.order, input.now);
  return {
    shown,
    rule: closeOutRuleFor(input.closeOut.setting, input.order.work_type),
    view: { ...view, state },
  };
}

const typeLabel = (workType: string) =>
  isWorkType(workType) ? workTypeLabels[workType] : workType;

/**
 * The close-out sheet (#145 capture-first sheet A, #162 boards P1 to P11):
 * capture, What happened, Parts used, the note and Time, with slide to
 * complete pinned under it. Complete saves, confirms as the person typing
 * it and moves to Complete, all on the phone first.
 */
export function CloseOutSheet({
  closeOut,
  order,
  rule,
  view,
  shown,
  read,
  sheet,
  personId,
  source,
  siteName,
  timeZone,
  online,
  asset,
  media,
  checklist,
  catalogueParts = false,
  partMovements,
  onGoToChecklist,
  onChecklistBlocked,
  mayDecideDraft,
  onConfirmForDraft,
  draftWaitingFor,
  mayKeepFollowUp,
  onCompleted,
  onClose,
}: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  rule: CloseOutRule;
  view: CloseOutView;
  shown: CloseOut | null;
  read: CloseOutRead;
  sheet: TimeSheet;
  personId: string;
  source: DraftSource;
  siteName: string;
  timeZone: string;
  online: boolean;
  asset: { name: string; downtime: AssetDowntime | null } | null;
  media?: PhoneMedia;
  checklist?: ChecklistOnPhone;
  catalogueParts?: boolean;
  partMovements?: ReactNode;
  onGoToChecklist?: (id?: string, number?: number, remaining?: number) => void;
  onChecklistBlocked?: () => void;
  mayDecideDraft: boolean;
  onConfirmForDraft?: (edits: DraftEdits, reviewed: CloseOut | null) => void;
  draftWaitingFor?: WaitingFor;
  mayKeepFollowUp: boolean;
  onCompleted: () => void;
  onClose: () => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const [base, setBase] = useState(shown);
  const [typed, setDraft] = useState<CloseOutDraft>(() => draftOf(shown));
  const draft = draftOnLatest(typed, base, shown);
  const [, setVoiceBusy] = useState(false);
  const voiceBusy = useRef(false);
  const voiceStatus = (on: boolean) => {
    voiceBusy.current = on;
    setVoiceBusy(on);
  };
  const [tried, setTried] = useState(false);
  const [draftChanged, setDraftChanged] = useState(false);
  // Opening this is reading it: it shows the whole close-out and the draft.
  useEffect(() => read.opened(shown, closeOut.draft(order.id)), []);
  const [stale, setStale] = useState(false);
  const [hubGaps, setHubGaps] = useState<CloseOutGap[]>([]);
  const [saveError, setSaveError] = useState<{
    field: CloseOutValueField;
    text: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Opened to confirm a completed job, it never turns into Complete, even if
  // someone reopens the job under it (#1725).
  const [toConfirm] = useState(order.status === "complete");
  const confirming = toConfirm || order.status === "complete";
  /** The status a confirm or Complete was refused at, till the page hears why. */
  const [refusedAt, setRefusedAt] = useState<string | null>(null);
  const locked = isLocked(order.status) || refusedAt === order.status;
  useEffect(() => {
    if (locked) AccessibilityInfo.announceForAccessibility(words.cantDecide);
  }, [locked]);
  const [picking, setPicking] = useState<PickField | "component" | null>(null);
  const known = useMemo(() => closeOut.components(order), [closeOut, order]);
  const componentOptions = componentOptionsOf(known, draft.component);
  const scroll = useRef<ScrollViewInstance>(null);
  const at = useRef<Record<string, number>>({});
  const [barHeight, setBarHeight] = useState<number | null>(null);

  const code = codeOf(order);
  const layout = closeOutLayoutOf(view);
  const routineNote = routineCloseOutNoteOf({
    workType: order.work_type,
    rule,
    state: view.state,
  });
  const checklistState = checklist?.state;
  const requiredSteps = checklistState?.required_left ?? 0;
  const firstStep = checklistState?.sections
    .flatMap((section) => section.steps)
    .find((step) => step.missing);
  const checklistUnknown = checklist?.known === false;
  // Complete waits for a checklist and the phone holds none (#400).
  const noChecklist = view.state.checklistGap === "none";
  const needsChecklist = words.needsChecklist(typeLabel(order.work_type));
  const goToChecklist = () =>
    leaveForm(() => {
      keepTyped();
      onGoToChecklist?.(firstStep?.step.id, firstStep?.number, requiredSteps);
    });
  const lists = closeOut.listsKnown ? "lists" : online ? "loading" : "typed";
  const Answers = lists === "typed" ? FieldGroup : Box;
  const local = closeOutGapsOf(
    draft,
    rule,
    sheet.worked_ms,
    catalogueParts,
  ).filter(
    ({ field, reason }) =>
      reason === "other_blank" ||
      completeFieldGaps(view.state, [field]).length > 0,
  );
  const aiDraft = closeOut.draft(order.id);
  const current = { ...shown, ...draftChanges(draft, shown, true) };
  const values: CloseOutValues = {
    problem: current.problem ?? null,
    cause: current.cause ?? null,
    remedy: current.remedy ?? null,
    parts_used: current.parts_used ?? null,
    note: current.note ?? null,
  };
  const gaps = tried ? (local.length > 0 ? local : hubGaps) : [];
  const gapOf = (field: string) => gaps.find((g) => g.field === field) ?? null;
  const summary = gapSummaryOf(gaps, order.work_type);
  const count = requiredCountOf(draft, rule);
  const time = timeRowsOf(
    sheet,
    personId,
    asset?.downtime && asset.downtime.work_order_id === order.id
      ? asset.downtime
      : null,
    timeZone,
  );

  const change = (next: CloseOutDraft) => {
    setBase(shown);
    setDraft(next);
    setHubGaps([]);
    setSaveError(null);
    setError(null);
    setStale(false);
  };
  const keepTyped = () => {
    const keep = draftChanges(draft, shown, true);
    if (Object.keys(keep).length === 0) return true;
    const saved = read.write(() => closeOut.save(order, keep, known));
    if (!saved.ok) {
      setSaveError({
        field: saved.field,
        text: problemText(saved.field, saved.problem),
      });
      return false;
    }
    return true;
  };
  const cancel = () => {
    keepTyped();
    onClose();
  };
  // #824 G1: Cancel and Back let the sheet leave, then cancel.
  const sheetRef = useRef<DetentSheetHandle>(null);
  const leave = () => sheetRef.current?.dismiss();
  useBack(leave);
  // Closing keeps the answers, but not a part or an Other still being typed,
  // and none of them once one is refused.
  const [addingPart, setAddingPart] = useState(false);
  const [typingOther, setTypingOther] = useState(false);
  const wouldLose = () =>
    addingPart ||
    typingOther ||
    closeOutChangesProblem(
      draftChanges(draft, shown, true),
      closeOut.setting.lists[order.work_type],
      known,
    ) !== null;
  const leaveForm = useLeaveForm(wouldLose(), null, keepTyped);
  const leavePick = useLeaveForm(typingOther, null);
  const discarded = useRef(false);
  const askThenLeave = (then?: () => void) =>
    leaveForm(() => {
      discarded.current = true;
      sheetRef.current?.dismiss(then);
    });
  const mayClose = () => {
    if (discarded.current || !wouldLose()) return true;
    askThenLeave();
    return false;
  };

  const toTop = (announce: string) => {
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
    AccessibilityInfo.announceForAccessibility(announce);
  };
  /** Opens a missing field: its list, or the field itself. */
  const openGap = (field: string) => {
    setTried(true);
    goTo(field);
    const picks =
      field === "problem" || field === "cause" || field === "remedy";
    if (picks && lists === "lists") setPicking(field);
  };
  /** The bar already says it, so the page stays or moves to the field. */
  const showGaps = (summary: ReturnType<typeof gapSummaryOf>) => {
    if (!summary) return;
    const text = `${summary.title}. ${summary.body}`;
    if (!confirming) {
      goTo(summary.first);
      AccessibilityInfo.announceForAccessibility(text);
    } else toTop(text);
  };
  const goTo = (field: string) => {
    const spot = at.current;
    const y =
      field === "problem" || field === "cause" || field === "remedy"
        ? (spot.group ?? 0) + (spot.box ?? 0) + (spot[field] ?? 0)
        : spot[field];
    if (y !== undefined)
      scroll.current?.scrollTo({
        y: Math.max(0, y - spacing.lg),
        animated: !reduceMotion,
      });
  };

  /**
   * What was confirmed isn't what Hum holds now (#1725). Saying so isn't
   * reading it: they leave, which keeps what they typed, and open this again.
   */
  const readAgain = () => {
    setStale(true);
    toTop(words.confirmChanged);
  };
  /** Says so in the bar when the job takes no confirm or Complete now. */
  const refused = () => {
    if (closeOut.takes(order.id)) return false;
    setRefusedAt(order.status);
    return true;
  };
  /** Completes, or shows what stops it; answers whether it completed. */
  const attempt = (): boolean => {
    if (refused()) return false;
    if (voiceBusy.current) return false;
    if (!read.stands("closeOut")) {
      readAgain();
      return false;
    }
    setStale(false);
    if (noChecklist) {
      setTried(true);
      keepTyped();
      toTop(needsChecklist);
      return false;
    }
    if (checklistUnknown || requiredSteps > 0) {
      if (requiredSteps > 0) onChecklistBlocked?.();
      setTried(true);
      keepTyped();
      toTop(
        checklistUnknown
          ? checklistCopy.unavailableTitle
          : checklistCopy.stepsLeft(requiredSteps),
      );
      return false;
    }
    if (local.length > 0) {
      setTried(true);
      keepTyped();
      showGaps(gapSummaryOf(local, order.work_type));
      return false;
    }
    const result = read.write(() =>
      closeOut.complete(
        order,
        read.reviewed(),
        draftChanges(draft, shown),
        new Date().toISOString(),
        known,
      ),
    );
    if (result.ok) {
      onCompleted();
      return true;
    }
    if ("closeout" in result) {
      const gate = result.closeout.checklist;
      if (gate?.attached && gate.required_left > 0) {
        onGoToChecklist?.(gate.first_missing_step_id ?? undefined);
        return false;
      }
      if (result.closeout.checklistGap === "none") {
        setTried(true);
        toTop(needsChecklist);
        return false;
      }
      const found = gapsFromMissing(result.closeout.complete.missing);
      if (found.length === 0) {
        setError(words.completeFailed);
        return false;
      }
      setTried(true);
      setHubGaps(found);
      showGaps(gapSummaryOf(found, order.work_type));
      return false;
    }
    if ("field" in result && isValueField(result.field) && "problem" in result)
      setSaveError({
        field: result.field,
        text: problemText(result.field, result.problem as CloseOutProblem),
      });
    else if ("problem" in result && result.problem === "cant_confirm")
      setRefusedAt(order.status);
    else setError(words.completeFailed);
    return false;
  };
  // #824 G3: what locks the slide, in the words of the summary `attempt`
  // brings up; with something missing, `attempt` only brings it up.
  const slideReason = slideReasonOf({
    checklist: noChecklist
      ? [needsChecklist]
      : checklistUnknown
        ? [checklistCopy.unavailableTitle]
        : requiredSteps > 0
          ? [
              checklistCopy.stepsLeft(requiredSteps),
              ...(onGoToChecklist
                ? [
                    firstStep
                      ? checklistCopy.goToStep(firstStep.number)
                      : checklistCopy.title,
                  ]
                : []),
            ]
          : null,
    gaps: local,
    workType: order.work_type,
  });
  const waiting = gapSummaryOf(
    hubGaps.length > 0 ? hubGaps : local,
    order.work_type,
  );
  const barGap = noChecklist
    ? { title: needsChecklist }
    : checklistUnknown || requiredSteps > 0
      ? {
          title: checklistUnknown
            ? checklistCopy.unavailableTitle
            : checklistCopy.stepsLeft(requiredSteps),
          action: !onGoToChecklist
            ? null
            : firstStep
              ? checklistCopy.goToStep(firstStep.number)
              : checklistCopy.title,
          onPress: goToChecklist,
        }
      : waiting
        ? {
            title: waiting.title,
            body:
              (hubGaps.length > 0 ? hubGaps : local).length > 1
                ? waiting.body
                : null,
            action: waiting.goTo,
            onPress: () => openGap(waiting.first),
          }
        : null;
  const button = () => {
    if (refused()) return;
    if (voiceBusy.current) return;
    if (local.length > 0) {
      attempt();
      return;
    }
    Alert.alert(words.confirmTitle(code), words.confirmBody, [
      { text: words.cancel, style: "cancel" },
      { text: words.confirmAct, onPress: () => void attempt() },
    ]);
  };

  const place = (key: string) => (y: number) => {
    at.current[key] = y;
  };

  const body = (
    // The DetentSheet keeps its content above the keyboard (#824 G1).
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <View
        style={styles.fill}
        importantForAccessibility={
          picking && !ios ? "no-hide-descendants" : "auto"
        }
      >
        <PinnedBarScope
          onBarHeight={setBarHeight}
          bar={
            locked ? (
              // Nothing to press: Cancel keeps what they typed.
              <PinnedActionBar>
                <BarGap title={words.cantDecide} />
              </PinnedActionBar>
            ) : confirming ? (
              <PinnedActionBar style={styles.footer}>
                <PrimaryButton
                  label={
                    !view.state.draftOpen && view.state.unconfirmed
                      ? words.ai.confirmTyped
                      : words.done
                  }
                  disabled={voiceBusy.current}
                  onPress={() => {
                    if (refused()) return;
                    if (!read.stands("closeOut")) {
                      readAgain();
                      return;
                    }
                    const result = read.write(() =>
                      closeOut.confirmTyped(
                        order,
                        read.reviewed(),
                        draftChanges(draft, shown, true),
                        new Date().toISOString(),
                        known,
                      ),
                    );
                    if (result.ok) onClose();
                    else if ("closeout" in result) {
                      setTried(true);
                      const found = gapsFromMissing(result.closeout.missing);
                      setHubGaps(found);
                      const first = gapSummaryOf(found, order.work_type);
                      if (first) toTop(`${first.title}. ${first.body}`);
                      else setError(words.completeFailed);
                    } else if ("field" in result && isValueField(result.field))
                      setSaveError({
                        field: result.field,
                        text: problemText(
                          result.field,
                          result.problem as CloseOutProblem,
                        ),
                      });
                    else if (result.problem === "cant_confirm")
                      setRefusedAt(order.status);
                    else readAgain();
                  }}
                />
              </PinnedActionBar>
            ) : (
              <CompleteBar
                code={code}
                disabled={
                  voiceBusy.current ||
                  (lists === "loading" && view.state.draftPending === false)
                }
                gap={barGap}
                missing={slideReason}
                onComplete={attempt}
                onMissing={() => void attempt()}
                onButton={button}
              />
            )
          }
        >
          {(clearance) => (
            <SheetScrollView
              ref={scroll}
              obscured={clearance}
              style={styles.fill}
              contentContainerStyle={[
                styles.content,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              keyboardDismissMode={ios ? "interactive" : "on-drag"}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.header}>
                <Press
                  label={words.cancel}
                  onPress={leave}
                  style={styles.cancel}
                >
                  <HumText type="body-large" color={colors.textPrimary}>
                    {words.cancel}
                  </HumText>
                </Press>
                <View style={styles.titleRow}>
                  <HumText
                    type="title-page"
                    text={phoneType[platform].recordTitle}
                    color={colors.textPrimary}
                    accessibilityRole="header"
                  >
                    {words.title}
                  </HumText>
                  <RecordTag code={code} />
                </View>
                <HumText type="body" color={colors.textSecondary}>
                  {words.metaLine(
                    typeLabel(order.work_type),
                    asset?.name ?? null,
                    order.priority,
                  )}
                </HumText>
              </View>

              {tried &&
              confirming &&
              !locked &&
              (requiredSteps > 0 || checklistUnknown || noChecklist) ? (
                <View
                  style={[
                    styles.summary,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.redline,
                    },
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <HumText type="body" color={colors.redlineText}>
                    {checklistUnknown
                      ? checklistCopy.unavailableTitle
                      : noChecklist
                        ? needsChecklist
                        : checklistCopy.stepsLeft(requiredSteps)}
                  </HumText>
                  {onGoToChecklist && !noChecklist ? (
                    <TextButton
                      label={
                        firstStep
                          ? checklistCopy.goToStep(firstStep.number)
                          : checklistCopy.title
                      }
                      align="start"
                      onPress={goToChecklist}
                    />
                  ) : null}
                </View>
              ) : null}
              {summary && confirming && !locked ? (
                <View
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.summary,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.redline,
                    },
                  ]}
                >
                  <Icon name="alert" size={22} color={colors.redlineText} />
                  <View style={styles.fill}>
                    <HumText
                      type="body-large"
                      color={colors.redlineText}
                      style={styles.strong}
                    >
                      {summary.title}
                    </HumText>
                    <HumText type="body" color={colors.textPrimary}>
                      {summary.body}
                    </HumText>
                    <Press
                      label={summary.goTo}
                      onPress={() => goTo(summary.first)}
                      style={styles.link}
                    >
                      <HumText
                        type="body"
                        color={colors.textPrimary}
                        style={styles.underline}
                      >
                        {summary.goTo}
                      </HumText>
                    </Press>
                  </View>
                </View>
              ) : null}

              {media ? (
                // The capture row is the first field: the sheet opens at half
                // only when half shows it whole above the bar (#824 G1).
                <SheetFirstField bar={barHeight}>
                  <Attachments
                    record={{ media, order }}
                    heading={false}
                    voice={
                      closeOut.aiEnabled === true ? closeOut.voice : undefined
                    }
                    onVoiceBusy={voiceStatus}
                    online={online}
                  />
                </SheetFirstField>
              ) : null}

              {closeOut.aiEnabled === true &&
              !online &&
              aiDraft === null &&
              media ? (
                <InfoLine icon="no-connection">
                  <HumText type="body" color={colors.textSecondary}>
                    {offlineCaptureLine(media.itemsOf(order.id))}
                  </HumText>
                </InfoLine>
              ) : null}
              {stale && !locked ? (
                <FieldError text={words.confirmChanged} />
              ) : null}
              {draftChanged ? (
                <FieldError text={words.ai.refusalChanged} />
              ) : null}
              {aiDraft ? (
                <CloseOutAiProposal
                  key={attemptOf(aiDraft)}
                  closeOut={closeOut}
                  order={order}
                  draft={aiDraft}
                  values={values}
                  read={read}
                  onChanged={readAgain}
                  source={source}
                  siteName={siteName}
                  timeZone={timeZone}
                  online={online}
                  mayDecide={mayDecideDraft}
                  onConfirmFor={
                    onConfirmForDraft &&
                    ((edits, reviewed) =>
                      askThenLeave(() => onConfirmForDraft(edits, reviewed)))
                  }
                  waitingFor={draftWaitingFor}
                  mayKeepFollowUp={mayKeepFollowUp}
                  beforeDecision={keepTyped}
                  onDraftChanged={() => setDraftChanged(true)}
                  onDecided={() => {
                    setDraftChanged(false);
                    const shown = closeOut.shown(order.id);
                    setBase(shown);
                    setDraft(draftOf(shown));
                    setHubGaps([]);
                  }}
                />
              ) : null}

              {lists === "typed" ? (
                <InfoLine icon="no-connection">
                  <HumText type="body" color={colors.textPrimary}>
                    <HumText
                      type="body"
                      color={colors.textPrimary}
                      style={styles.strong}
                    >
                      {words.noConnection}
                    </HumText>
                    {words.noLists(siteName)}
                  </HumText>
                </InfoLine>
              ) : closeOut.aiEnabled === false ? (
                <InfoLine icon="info">
                  <HumText type="body" color={colors.textSecondary}>
                    {words.aiOff(siteName)}
                  </HumText>
                </InfoLine>
              ) : !locked &&
                !layout.failure &&
                (routineNote || rule.close_automatically) ? (
                <InfoLine icon="info">
                  <HumText type="body" color={colors.textSecondary}>
                    {(
                      routineNote +
                      (rule.close_automatically
                        ? words.closesItself(siteName)
                        : "")
                    ).trimStart()}
                  </HumText>
                </InfoLine>
              ) : null}

              {layout.failure ? (
                <View onLayout={(e) => place("group")(e.nativeEvent.layout.y)}>
                  <SectionHead
                    title={words.whatHappened}
                    trail={
                      lists === "loading" || count.of === 0
                        ? null
                        : words.requiredCount(count.filled, count.of)
                    }
                  />
                  {lists === "loading" ? (
                    <>
                      <Skeleton />
                      <InfoLine icon="clock">
                        <HumText type="body" color={colors.textSecondary}>
                          {words.gettingLists(siteName)}
                        </HumText>
                      </InfoLine>
                    </>
                  ) : (
                    <View
                      onLayout={(e) => place("box")(e.nativeEvent.layout.y)}
                    >
                      <Answers>
                        {(["problem", "cause", "remedy"] as const).map(
                          (field, i) => (
                            <View
                              key={field}
                              onLayout={(e) =>
                                place(field)(e.nativeEvent.layout.y)
                              }
                            >
                              <PickRow
                                row={pickRowOf(field, draft[field], {
                                  required: rule.required.includes(field),
                                  typed: lists === "typed",
                                })}
                                typed={lists === "typed"}
                                gap={gapOf(field)}
                                refusal={
                                  saveError?.field === field
                                    ? saveError.text
                                    : null
                                }
                                first={i === 0}
                                onOpen={() => setPicking(field)}
                                text={draft[field]?.text ?? ""}
                                onType={(text) =>
                                  change({
                                    ...draft,
                                    [field]:
                                      text === ""
                                        ? null
                                        : { key: OTHER_KEY, text },
                                  })
                                }
                              />
                            </View>
                          ),
                        )}
                        {lists === "lists" && componentOptions ? (
                          <PickRow
                            row={componentRowOf(draft.component)}
                            refusal={
                              saveError?.field === "component"
                                ? saveError.text
                                : null
                            }
                            onOpen={() => setPicking("component")}
                          />
                        ) : null}
                      </Answers>
                    </View>
                  )}
                </View>
              ) : null}

              {layout.checklist ||
              checklistUnknown ||
              (checklistState?.total ?? 0) > 0 ? (
                <View>
                  <SectionHead
                    title={words.checklist}
                    trail={
                      requiredSteps > 0
                        ? checklistCopy.stepsLeft(requiredSteps)
                        : null
                    }
                  />
                  <Box>
                    <View style={styles.row}>
                      <Icon
                        name={
                          tried && (requiredSteps > 0 || noChecklist)
                            ? "alert"
                            : "checklist"
                        }
                        size={20}
                        color={
                          tried && (requiredSteps > 0 || noChecklist)
                            ? colors.redlineText
                            : colors.textSecondary
                        }
                      />
                      <View style={styles.fill}>
                        <HumText type="body" color={colors.textPrimary}>
                          {checklistUnknown
                            ? checklistCopy.unavailableTitle
                            : checklistState?.total
                              ? checklistCountLine(checklistState)
                              : words.noChecklist}
                        </HumText>
                        {onGoToChecklist &&
                        (checklistUnknown || checklistState?.total) ? (
                          <TextButton
                            label={
                              firstStep
                                ? checklistCopy.goToStep(firstStep.number)
                                : checklistCopy.title
                            }
                            align="start"
                            onPress={goToChecklist}
                          />
                        ) : null}
                      </View>
                    </View>
                  </Box>
                </View>
              ) : null}

              {partMovements}
              {layout.parts ? (
                <View onLayout={(e) => place("parts")(e.nativeEvent.layout.y)}>
                  <PartsSection
                    draft={draft}
                    trail={partsTrailOf(draft, layout)}
                    gap={gapOf("parts")}
                    refusal={
                      saveError?.field === "parts_used" ? saveError.text : null
                    }
                    siteCode={closeOut.siteCode}
                    suggestions={closeOut.suggestions}
                    large={large}
                    onAdding={setAddingPart}
                    onChange={change}
                  />
                </View>
              ) : null}

              {layout.note || draft.note !== "" ? (
                <Field
                  label={words.noteOptional}
                  multiline
                  value={draft.note}
                  onChangeText={(note) => change({ ...draft, note })}
                  placeholder={words.notePlaceholder}
                  error={
                    saveError?.field === "note" ? saveError.text : undefined
                  }
                />
              ) : null}

              <View onLayout={(e) => place("time")(e.nativeEvent.layout.y)}>
                <SectionHead
                  title={words.time}
                  trail={words.fromTimer}
                  tone={gapOf("time") ? "error" : "normal"}
                />
                {gapOf("time") ? (
                  <View style={styles.errorAbove}>
                    <FieldError
                      text={gapText({ field: "time", reason: "empty" })}
                    />
                  </View>
                ) : null}
                <Box>
                  <TimeRow
                    icon="timer"
                    label={words.myTime}
                    value={time.mine}
                    none={words.noneLogged}
                    large={large}
                    first
                  />
                  {asset ? (
                    <TimeRow
                      icon="pause"
                      label={words.downtimeOn(asset.name)}
                      value={time.downtime}
                      none={words.noneRecorded}
                      large={large}
                    />
                  ) : null}
                </Box>
              </View>

              {error && !locked ? <FieldError text={error} /> : null}
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </View>
      {picking === "component" ? (
        <PickListScreen
          title={failedComponentLabel()}
          options={componentOptions ?? []}
          intro={words.componentIntro(
            componentOptions?.some((o) => o.value.kind === "asset")
              ? (asset?.name ?? null)
              : null,
            siteName,
          )}
          value={
            draft.component && {
              key: componentId(draft.component),
              text: draft.component.text,
            }
          }
          onPick={({ key }) => {
            const picked = componentOptions?.find((o) => o.key === key);
            if (picked) change({ ...draft, component: picked.value });
            setPicking(null);
          }}
          onLeaveOut={
            draft.component
              ? () => {
                  change({ ...draft, component: null });
                  setPicking(null);
                }
              : undefined
          }
          onBack={() => setPicking(null)}
        />
      ) : picking ? (
        <PickListScreen
          title={words.fieldName[picking]}
          options={listOptionsOf(closeOut.setting, order.work_type, picking)}
          intro={listIntroOf(
            closeOut.setting,
            order.work_type,
            picking,
            siteName,
          )}
          value={draft[picking]}
          onPick={(pick) => {
            change({ ...draft, [picking]: pick });
            setPicking(null);
          }}
          onChanged={setTypingOther}
          onBack={() => leavePick(() => setPicking(null))}
        />
      ) : null}
    </View>
  );

  // #824 G1: half and full detents on both platforms; Back is Android's
  // predictive back. A pick list drawn inside the sheet holds it full.
  return (
    <DetentSheet
      ref={sheetRef}
      full={picking !== null && !ios}
      mayClose={mayClose}
      onClose={cancel}
      firstField={Boolean(media)}
    >
      {body}
    </DetentSheet>
  );
}

/** The line between two rows of a `Box`. */
function useDivider() {
  const { colors } = useShell();
  return {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  };
}

function InfoLine({ icon, children }: { icon: IconName; children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View style={styles.infoLine}>
      <Icon name={icon} size={20} color={colors.textSecondary} />
      <View style={styles.fill}>{children}</View>
    </View>
  );
}

function SectionHead({
  title,
  trail,
  tone = "normal",
}: {
  title: string;
  trail: string | null;
  tone?: "normal" | "error";
}) {
  const { colors, fontScale } = useShell();
  const color = tone === "error" ? colors.redlineText : colors.textPrimary;
  return (
    <View
      style={[
        styles.sectionHead,
        fontScale >= largeTextScale && styles.sectionHeadStacked,
      ]}
    >
      <HumText
        type="title-section"
        color={color}
        accessibilityRole="header"
        style={styles.shrink}
      >
        {title}
      </HumText>
      {trail ? (
        <HumText
          type="meta"
          color={tone === "error" ? colors.redlineText : colors.textSecondary}
          style={styles.shrink}
        >
          {trail}
        </HumText>
      ) : null}
    </View>
  );
}

function Box({ children }: { children: ReactNode }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

function FieldError({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.fieldError} accessibilityLiveRegion="polite">
      <Icon name="alert" size={18} color={colors.redlineText} />
      <HumText type="body" color={colors.redlineText} style={styles.fill}>
        {text}
      </HumText>
    </View>
  );
}

/** P6: static field skeletons, never animated, on the first online open only. */
function Skeleton() {
  const { colors } = useShell();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.box,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {[120, 100, 132].map((w, i) => (
        <View
          key={w}
          style={[
            styles.skeletonRow,
            i > 0 && {
              borderTopWidth: 1,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          <View
            style={[
              styles.bar,
              { width: w * 0.6, backgroundColor: colors.skeleton },
            ]}
          />
          <View
            style={[
              styles.bar,
              styles.barTall,
              { width: w * 1.9, backgroundColor: colors.skeleton },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

function PickRow({
  row,
  typed = false,
  gap = null,
  refusal,
  first = false,
  onOpen,
  text = "",
  onType,
}: {
  row: ReturnType<typeof pickRowOf>;
  typed?: boolean;
  gap?: CloseOutGap | null;
  refusal: string | null;
  first?: boolean;
  onOpen: () => void;
  text?: string;
  onType?: (text: string) => void;
}) {
  const { colors, platform } = useShell();
  const line = useDivider();
  const wrong = gap !== null || refusal !== null;
  const labelColor = wrong ? colors.redlineText : colors.textSecondary;
  const label = (
    <HumText type="meta" color={labelColor}>
      {row.label.map((s, i) => (
        <HumText
          key={s.text}
          type="meta"
          color={
            wrong
              ? colors.redlineText
              : s.strong
                ? colors.textPrimary
                : labelColor
          }
          style={s.strong ? styles.strong : undefined}
        >
          {i > 0 ? ` · ${s.text}` : s.text}
        </HumText>
      ))}
    </HumText>
  );
  const message = refusal ?? (gap ? gapText(gap) : null);
  const divider = first ? null : line;
  if (typed)
    return (
      <Field
        label={row.label.map((s) => s.text).join(" · ")}
        wraps="always"
        submitBehavior="newline"
        value={text}
        onChangeText={onType}
        placeholder={row.placeholder}
        error={message ?? undefined}
      />
    );
  return (
    <Press
      label={`${row.label.map((s) => s.text).join(", ")}: ${row.value ?? row.placeholder}`}
      hint={message ?? undefined}
      onPress={onOpen}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={[styles.pickRow, divider]}
    >
      <View style={styles.pickLine}>
        <View style={styles.fill}>
          {label}
          <HumText
            type="body-large"
            text={phoneType[platform][row.value ? "rowTitle" : "fact"]}
            color={row.value ? colors.textPrimary : colors.textSecondary}
          >
            {row.value ?? row.placeholder}
          </HumText>
        </View>
        <Icon name="chevron-right" size={18} color={colors.textSecondary} />
      </View>
      {message ? <FieldError text={message} /> : null}
    </Press>
  );
}

function PartsSection({
  draft,
  trail,
  gap,
  refusal,
  siteCode,
  suggestions,
  large,
  onAdding,
  onChange,
}: {
  draft: CloseOutDraft;
  trail: string;
  gap: CloseOutGap | null;
  refusal: string | null;
  siteCode: string;
  suggestions: (typed: string) => string[];
  large: boolean;
  /** Told whether a part is typed but not added yet. */
  onAdding: (typed: boolean) => void;
  onChange: (draft: CloseOutDraft) => void;
}) {
  const { colors, platform } = useShell();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  useFormChanged(text !== "", onAdding);
  const parts = draft.parts ?? [];
  const offered = adding
    ? suggestions(text)
        .filter((name) => !parts.some((p) => p.name === name))
        .slice(0, 5)
    : [];
  const commit = (name: string, picked: boolean) => {
    const typed = name.trim();
    if (typed === "") return;
    onChange(
      addPart(draft, typed, picked || suggestions(typed).includes(typed)),
    );
    setText("");
    setAdding(false);
  };
  const divider = useDivider();
  const message = refusal ?? (gap ? gapText(gap) : null);
  return (
    <View style={styles.section}>
      <SectionHead
        title={words.partsUsed}
        trail={trail}
        tone={message ? "error" : "normal"}
      />
      {message ? <FieldError text={message} /> : null}
      <Box>
        {parts.map((part, i) => (
          <View
            key={part.name}
            style={[
              styles.partRow,
              large && styles.partRowStacked,
              i > 0 && divider,
            ]}
          >
            <View style={styles.partName}>
              <Icon name="part" size={20} color={colors.textSecondary} />
              <View style={styles.fill}>
                <HumText type="body-large" color={colors.textPrimary}>
                  {part.name}
                </HumText>
                {part.typedBefore ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {words.typedBefore(siteCode)}
                  </HumText>
                ) : null}
              </View>
            </View>
            <View
              accessible
              accessibilityLabel={spokenText(
                words.quantityOf(part.name, part.quantity),
              )}
              accessibilityRole="adjustable"
              accessibilityActions={[
                { name: "increment" },
                { name: "decrement" },
              ]}
              onAccessibilityAction={(e) =>
                onChange(
                  stepPart(
                    draft,
                    i,
                    e.nativeEvent.actionName === "increment" ? 1 : -1,
                  ),
                )
              }
              style={[
                styles.stepper,
                {
                  borderColor: colors.controlLine,
                },
              ]}
            >
              <Press
                label={
                  part.quantity === 1
                    ? words.removePart(part.name)
                    : words.fewer(part.name)
                }
                onPress={() => onChange(stepPart(draft, i, -1))}
                style={styles.step}
              >
                <HumText type="body-large" color={colors.textPrimary}>
                  −
                </HumText>
              </Press>
              <HumText
                type="body-large"
                tabular
                color={colors.textPrimary}
                style={styles.quantity}
              >
                {part.quantity}
              </HumText>
              <Press
                label={words.more(part.name)}
                onPress={() => onChange(stepPart(draft, i, 1))}
                style={styles.step}
              >
                <Icon name="plus" size={18} color={colors.textPrimary} />
              </Press>
            </View>
          </View>
        ))}
        {adding ? (
          <View style={[styles.addRow, parts.length > 0 && divider]}>
            <Field
              label={words.addPart}
              autoFocus
              value={text}
              onChangeText={setText}
              placeholder={words.partNamePlaceholder}
              returnKeyType="done"
              onSubmitEditing={() => commit(text, false)}
              trailing={
                <View style={{ minWidth: phoneSizes.target[platform] }}>
                  <TextButton
                    label={words.addThisPart}
                    align="stretch"
                    onPress={() => commit(text, false)}
                  />
                </View>
              }
            />
            {offered.map((name) => (
              <Press
                key={name}
                label={words.suggestion(name)}
                onPress={() => commit(name, true)}
                style={styles.suggestion}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {name}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {words.typedBefore(siteCode)}
                </HumText>
              </Press>
            ))}
          </View>
        ) : (
          <Press
            label={words.addPart}
            onPress={() => setAdding(true)}
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            style={[styles.row, parts.length > 0 && divider]}
          >
            <Icon name="part" size={20} color={colors.textPrimary} />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {words.addPart}
            </HumText>
            <Icon name="plus" size={20} color={colors.textPrimary} />
          </Press>
        )}
        {parts.length === 0 ? (
          <Press
            label={words.noPartsUsed}
            role="radio"
            state={{ checked: draft.parts !== null }}
            onPress={() => onChange(toggleNoParts(draft))}
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            style={[styles.row, divider]}
          >
            <Radio on={draft.parts !== null} />
            <HumText
              type="body-large"
              color={colors.textPrimary}
              style={styles.fill}
            >
              {words.noPartsUsed}
            </HumText>
          </Press>
        ) : null}
      </Box>
    </View>
  );
}

function Radio({ on }: { on: boolean }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.radio,
        { borderColor: on ? colors.focus : colors.controlLine },
      ]}
    >
      {on ? (
        <View style={[styles.radioDot, { backgroundColor: colors.focus }]} />
      ) : null}
    </View>
  );
}

function TimeRow({
  icon,
  label,
  value,
  none,
  large,
  first = false,
}: {
  icon: IconName;
  label: string;
  value: string | null;
  none: string;
  large: boolean;
  first?: boolean;
}) {
  const { colors } = useShell();
  const divider = useDivider();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(`${label}: ${value ?? none}`)}
      style={[styles.row, large && styles.timeStacked, !first && divider]}
    >
      <View style={[styles.partName, !large && styles.fill]}>
        <Icon name={icon} size={20} color={colors.textSecondary} />
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.fill}
        >
          {label}
        </HumText>
      </View>
      <HumText
        type="body-large"
        tabular
        color={value ? colors.textPrimary : colors.textSecondary}
        style={large ? styles.timeValueStacked : undefined}
      >
        {value ?? none}
      </HumText>
    </View>
  );
}

/**
 * A screen stacked over the sheet: an iOS form sheet, or on Android drawn
 * over the sheet (or page) in its own window.
 */
function Layer({
  over,
  onClose,
  children,
}: {
  /** `sheet`: drawn inside the close-out sheet on Android, already clear of the status bar. */
  over: "sheet" | "page" | "proposal";
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const topInset = useTopInset();
  if (platform === "ios" || over === "proposal")
    return (
      <Modal
        animationType={reduceMotion ? "fade" : "slide"}
        presentationStyle="formSheet"
        onRequestClose={onClose}
      >
        <View
          style={[
            styles.fill,
            { backgroundColor: colors.canvas, paddingTop: spacing.md },
          ]}
        >
          <OverSheet>{children}</OverSheet>
        </View>
      </Modal>
    );
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: colors.canvas,
          paddingTop: over === "page" ? topInset : spacing.md,
        },
      ]}
    >
      <OverSheet>{children}</OverSheet>
    </View>
  );
}

/** Room over the keyboard for the line under an empty answer. */
const emptyLineRoom = spacing["3xl"];

const nothingTyped = () => {};

/** P2: a site list in a stacked sheet, ending in Other, which asks for the words. */
function PickListScreen({
  title,
  options,
  intro,
  value,
  onPick,
  onLeaveOut,
  onChanged,
  onBack,
  over = "sheet",
}: {
  title: string;
  over?: "page" | "sheet" | "proposal";
  options: ReturnType<typeof listOptionsOf>;
  intro: string;
  value: PickValue | null;
  onPick: (pick: PickValue) => void;
  onLeaveOut?: () => void;
  onChanged?: (changed: boolean) => void;
  onBack: () => void;
}) {
  const { colors, platform } = useShell();
  const divider = useDivider();
  const bottomInset = useBottomInset();
  const [other, setOther] = useState(value?.key === OTHER_KEY);
  const [text, setText] = useState(value?.key === OTHER_KEY ? value.text : "");
  const { changed } = useSentDraft(text);
  useFormChanged(changed, onChanged ?? nothingTyped);
  const [blank, setBlank] = useState(false);
  const [doneHeight, setDoneHeight] = useState(0);
  useBack(onBack);
  const done = () => {
    if (text.trim() === "") {
      setBlank(true);
      return;
    }
    onPick({ key: OTHER_KEY, text });
  };
  return (
    <Layer over={over} onClose={onBack}>
      <KeyboardRoom>
        <SheetScrollView
          obscured={
            other ? doneHeight + styles.otherBox.gap + emptyLineRoom : 0
          }
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <Press label={words.back} onPress={onBack} style={styles.back}>
            <Icon name="chevron-left" size={22} color={colors.textPrimary} />
            <HumText type="body-large" color={colors.textPrimary}>
              {words.back}
            </HumText>
          </Press>
          <View style={styles.header}>
            <HumText
              type="title-page"
              text={phoneType[platform].recordTitle}
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {title}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {intro}
            </HumText>
          </View>
          <Box>
            {options.map((option, i) => {
              const isOther = option.key === OTHER_KEY;
              const choose = () =>
                isOther
                  ? setOther(true)
                  : onPick({ key: option.key, text: option.name });
              const on = isOther ? other : !other && value?.key === option.key;
              return (
                <View key={option.key} style={i > 0 && divider}>
                  <ChoiceRow
                    label={option.name}
                    detail={option.hint}
                    chosen={on}
                    onPress={choose}
                  />
                  {isOther && other ? (
                    <View style={styles.otherBox}>
                      <Field
                        label={title}
                        spoken={`${title}, ${words.other}`}
                        multiline
                        autoFocus
                        value={text}
                        onChangeText={(next) => {
                          setText(next);
                          setBlank(false);
                        }}
                        placeholder={words.otherPlaceholder}
                        error={blank ? words.otherBlank : undefined}
                      />
                      <View
                        onLayout={(e) =>
                          setDoneHeight(e.nativeEvent.layout.height)
                        }
                      >
                        <PrimaryButton label={words.done} onPress={done} />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Box>
          {onLeaveOut ? (
            <TextButton
              label={words.ai.leaveOut}
              tone="neutral"
              onPress={onLeaveOut}
            />
          ) : null}
        </SheetScrollView>
      </KeyboardRoom>
    </Layer>
  );
}

/** Why the technician can't confirm, as typed so far. */
export type TypedReason = { reason: ConfirmReason | null; note: string };

/**
 * Confirm in someone's place (Q8, #145-34): why they can't, with Other in
 * words; the person confirming and the reason are recorded. Confirm, never edit.
 */
export function ConfirmForScreen({
  who,
  me,
  confirmsDraft = false,
  onChanged,
  refused,
  onSubmit,
  onCancel,
  over = "page",
  typed = null,
  changed = null,
  onReview,
  review = null,
}: {
  who: WaitingFor;
  me: string;
  confirmsDraft?: boolean;
  onChanged: (changed: boolean) => void;
  /** Leaves this, keeping what they typed, when they can't confirm now. */
  refused: (typed: TypedReason) => boolean;
  onSubmit: (
    reason: ConfirmReason,
    note: string | null,
  ) => ConfirmResult | DraftCommandResult;
  over?: "page" | "sheet";
  onCancel: () => void;
  /** What they typed before a new proposal sent them back to the page. */
  typed?: TypedReason | null;
  /** What moved on since they read it, which they read again from here. */
  changed?: "closeOut" | "draft" | null;
  onReview?: (typed: TypedReason) => void;
  /** The review, open over this so that what is typed stays. */
  review?: ReactNode;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const covered = review !== null && platform !== "ios";
  const divider = useDivider();
  const [reason, setReason] = useState<ConfirmReason | null>(
    typed?.reason ?? null,
  );
  const [note, setNote] = useState(typed?.note ?? "");
  useFormChanged(reason !== null || note !== "", onChanged);
  const [error, setError] = useState<string | null>(null);
  useBack(onCancel);
  const scroll = useRef<ScrollViewInstance>(null);
  /** Where what stopped it is on the page, null while nothing says so. */
  const whyAt = useRef<number | null>(null);
  const bringWhy = useRef(false);
  /** It comes last, so the keyboard and its bar can cover it (#1725). */
  const showWhy = () => {
    if (whyAt.current === null) return;
    bringWhy.current = false;
    scroll.current?.scrollTo({
      y: Math.max(0, whyAt.current - spacing.lg),
      animated: !reduceMotion,
    });
  };
  const submit = () => {
    if (refused({ reason, note })) return;
    const problem = confirmForProblemOf(reason, note, who.first);
    if (problem || reason === null) {
      setError(problem);
      return;
    }
    const result = onSubmit(reason, note.trim() === "" ? null : note.trim());
    if (result.ok || result.problem === "cant_confirm") return;
    const aboutReason =
      "field" in result && result.field === "note"
        ? confirmForProblemOf(reason, note, who.first)
        : null;
    if (aboutReason) {
      setError(aboutReason);
      return;
    }
    const why =
      result.problem === "draft_changed"
        ? words.ai.refusalChanged
        : words.confirmChanged;
    setError(why);
    AccessibilityInfo.announceForAccessibility(why);
    bringWhy.current = true;
    showWhy();
  };
  const reasonLabel =
    reason === "other"
      ? `${words.reason} · ${words.required}`
      : words.reasonOptional;
  const aboutNote =
    reason !== null &&
    error !== null &&
    error === confirmForProblemOf(reason, note, who.first);
  const why =
    changed === "closeOut"
      ? words.confirmChanged
      : changed === "draft"
        ? words.ai.refusalChanged
        : aboutNote
          ? null
          : error;
  useEffect(() => {
    if (!why) whyAt.current = null;
  }, [why]);
  return (
    <Layer over={over} onClose={onCancel}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={review !== null}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      >
        <KeyboardRoom>
          <PinnedBarScope
            bar={
              <PinnedActionBar style={styles.footer}>
                <PrimaryButton
                  label={
                    confirmsDraft
                      ? words.ai.confirmAllFor(who.first)
                      : words.confirmForAct(who.first)
                  }
                  onPress={submit}
                />
                <TextButton
                  label={words.cancel}
                  tone="neutral"
                  onPress={onCancel}
                />
              </PinnedActionBar>
            }
          >
            {(clearance) => (
              <SheetScrollView
                ref={scroll}
                obscured={clearance}
                contentContainerStyle={[
                  styles.content,
                  clearance === null ? null : { paddingBottom: clearance },
                ]}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.header}>
                  <HumText
                    type="title-page"
                    text={phoneType[platform].recordTitle}
                    color={colors.textPrimary}
                    accessibilityRole="header"
                  >
                    {words.confirmForTitle(who.name)}
                  </HumText>
                  <HumText type="body" color={colors.textSecondary}>
                    {words.confirmForIntro(who.first)}
                  </HumText>
                </View>
                <View style={styles.section}>
                  <SectionHead title={words.whyCant(who.first)} trail={null} />
                  <Box>
                    {confirmReasons.map((r, i) => {
                      const choose = () => {
                        setReason(r);
                        setError(null);
                      };
                      return (
                        <View key={r} style={i > 0 && divider}>
                          <ChoiceRow
                            label={confirmReasonLabels[r]}
                            chosen={reason === r}
                            onPress={choose}
                          />
                        </View>
                      );
                    })}
                  </Box>
                </View>
                <Field
                  label={reasonLabel}
                  multiline
                  value={note}
                  onChangeText={(next) => {
                    setNote(next);
                    setError(null);
                  }}
                  accessibilityHint={words.reasonHelp(who.first)}
                  help={words.reasonHelp(who.first)}
                  error={aboutNote ? (error ?? undefined) : undefined}
                />
                <HumText type="body" color={colors.textSecondary}>
                  {recordedLineOf(me, who.name, reason, note)}
                </HumText>
                {why ? (
                  <View
                    onLayout={(e) => {
                      whyAt.current = e.nativeEvent.layout.y;
                      if (bringWhy.current) showWhy();
                    }}
                  >
                    <FieldError text={why} />
                  </View>
                ) : null}
                {changed && onReview ? (
                  <PrimaryButton
                    label={words.ai.review}
                    tone="secondary"
                    onPress={() => {
                      setError(null);
                      onReview({ reason, note });
                    }}
                  />
                ) : null}
              </SheetScrollView>
            )}
          </PinnedBarScope>
        </KeyboardRoom>
      </View>
      {review}
    </Layer>
  );
}

/**
 * The close-out and Hum's proposal to read and nothing else, for someone who
 * confirms in a technician's place (#1725). It writes nothing: opening it is
 * the reading, and Back returns to what they were doing.
 */
export function CloseOutReview({
  order,
  shown,
  ledger,
  who,
  changed,
  proposal,
  onBack,
}: {
  order: WorkOrderNode;
  shown: CloseOut | null;
  ledger: ReturnType<PhoneCloseOut["ledger"]>;
  /** Null for someone who may edit it themselves, in Close out. */
  who: WaitingFor | null;
  /** What moved on since this opened, so reading it takes opening it again. */
  changed: "closeOut" | "draft" | null;
  proposal: ReactNode;
  onBack: () => void;
}) {
  const { colors, platform } = useShell();
  useBack(onBack);
  const rows = shown ? summaryRowsOf(shown, ledger) : [];
  return (
    <Layer over="page" onClose={onBack}>
      <PinnedBarScope
        bar={
          <PinnedActionBar style={styles.footer}>
            <PrimaryButton
              label={words.back}
              tone="secondary"
              onPress={onBack}
            />
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <SheetScrollView
            obscured={clearance}
            style={styles.fill}
            contentContainerStyle={[
              styles.content,
              clearance === null ? null : { paddingBottom: clearance },
            ]}
          >
            <View style={styles.titleRow}>
              <HumText
                type="title-page"
                text={phoneType[platform].recordTitle}
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {words.ai.review}
              </HumText>
              <RecordTag code={codeOf(order)} />
            </View>
            {changed ? (
              <FieldError
                text={
                  changed === "closeOut"
                    ? words.confirmChanged
                    : words.ai.refusalChanged
                }
              />
            ) : null}
            {rows.length > 0 ? (
              <SummaryRows rows={rows} divided={false} />
            ) : proposal === null ? (
              <HumText type="body" color={colors.textSecondary}>
                {words.nothingFilledIn}
              </HumText>
            ) : null}
            {proposal}
            {who ? (
              <InfoLine icon="lock">
                <HumText type="body" color={colors.textSecondary}>
                  {words.lockNote(who.first)}
                </HumText>
              </InfoLine>
            ) : null}
          </SheetScrollView>
        )}
      </PinnedBarScope>
    </Layer>
  );
}

/** The close-out block on the work order page (P8, P12, P13). */
export function CloseOutBlock({
  closeOut,
  order,
  rule,
  view,
  shown,
  events,
  timeZone,
  onContinue,
  onConfirmFor,
  draftOpen,
}: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  rule: CloseOutRule;
  view: CloseOutView;
  shown: CloseOut | null;
  events: readonly WorkOrderEvent[];
  timeZone: string;
  onContinue: () => void;
  onConfirmFor: (who: WaitingFor) => void;
  draftOpen: boolean;
}) {
  const { colors } = useShell();
  const completedAt =
    [...events].reverse().find((e) => e.to_status === "complete")?.made_at ??
    order.status_since;
  const panel: CloseOutPanel = closeOutPanelOf({
    status: order.status,
    closeOut: shown,
    rule,
    role: closeOutRoleOf(view),
    sync: order.sync,
    completedAt,
    late: closeOut.lateOf(order.id),
    timeZone,
    ledger: closeOut.ledger(order.id),
  });
  if (panel.kind === "none") return null;
  return (
    <View
      style={[
        styles.block,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {panel.kind === "summary" ? (
        <>
          {panel.saved ? (
            <View style={styles.savedLine}>
              <Icon name="phone" size={18} color={colors.textPrimary} />
              <HumText type="body" color={colors.textPrimary}>
                {panel.saved}
              </HumText>
            </View>
          ) : null}
          {panel.note ? (
            <HumText type="body" color={colors.textSecondary}>
              {panel.note}
            </HumText>
          ) : null}
          {panel.late ? (
            <View style={styles.infoLine}>
              <Icon name="history" size={20} color={colors.textPrimary} />
              <View style={styles.fill}>
                <HumText
                  type="body-large"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {words.lateTitle}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {words.lateBody}
                </HumText>
              </View>
            </View>
          ) : null}
          <SummaryRows
            rows={panel.rows}
            divided={panel.saved !== null || panel.late}
          />
        </>
      ) : panel.kind === "draft" ? (
        <>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.strong}
          >
            {words.savedNotConfirmed}
          </HumText>
          <SummaryRows rows={panel.rows} divided />
          <PrimaryButton
            label={words.continueCloseOut}
            tone="secondary"
            onPress={onContinue}
          />
        </>
      ) : (
        <WaitingBlock
          panel={panel}
          complete={(order.status as WorkOrderStatus) === "complete"}
          showPerson={!draftOpen}
          onConfirmFor={draftOpen ? undefined : onConfirmFor}
        />
      )}
    </View>
  );
}

function WaitingBlock({
  panel,
  complete,
  showPerson,
  onConfirmFor,
}: {
  panel: Extract<CloseOutPanel, { kind: "waiting" }>;
  complete: boolean;
  showPerson: boolean;
  onConfirmFor?: (who: WaitingFor) => void;
}) {
  const { colors } = useShell();
  const who = panel.confirmFor;
  return (
    <>
      {complete ? (
        <HumText type="meta" color={colors.textSecondary}>
          {words.cantCloseYet}
        </HumText>
      ) : null}
      {who && showPerson ? (
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.strong}
        >
          {words.waitingFor(who.name)}
        </HumText>
      ) : null}
      <SummaryRows rows={panel.rows} divided={who !== null} />
      <View style={styles.infoLine}>
        <Icon name="lock" size={18} color={colors.textSecondary} />
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {who ? words.lockNote(who.first) : words.lockNoteNoConfirm}
        </HumText>
      </View>
      {who && onConfirmFor ? (
        <>
          <InfoLine icon="info">
            <HumText type="meta" color={colors.textSecondary}>
              {words.confirmForLine(who.first)}
            </HumText>
          </InfoLine>
          <PrimaryButton
            label={words.confirmFor(who.first)}
            tone="secondary"
            onPress={() => onConfirmFor(who)}
          />
        </>
      ) : null}
    </>
  );
}

function SummaryRows({
  rows,
  divided,
}: {
  rows: readonly SummaryRow[];
  divided: boolean;
}) {
  const { colors, platform } = useShell();
  const divider = useDivider();
  if (rows.length === 0) return null;
  return (
    <View
      style={[
        styles.summaryRows,
        !divided && styles.summaryTop,
        divided && divider,
      ]}
    >
      {rows.map((row, i) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={spokenText(
            [row.label, row.value, row.provenance].filter(Boolean).join(". "),
          )}
          style={[
            styles.summaryRow,
            styles.summaryRowStacked,
            i > 0 && divider,
          ]}
        >
          <HumText
            type="body"
            text={phoneType[platform].rowMeta}
            color={colors.textSecondary}
          >
            {row.label}
          </HumText>
          <View>
            <HumText
              type="body-large"
              text={phoneType[platform].rowTitle}
              color={colors.textPrimary}
            >
              {row.value}
            </HumText>
            {row.provenance ? (
              <HumText type="meta" color={colors.textSecondary}>
                {row.provenance}
              </HumText>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function DraftRefusedCard({
  reason,
  onDiscard,
  onInbox,
}: {
  reason: string;
  onDiscard: () => void;
  onInbox: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.block,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <HumText type="body-large" color={colors.textPrimary}>
        {words.ai.refused}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
        {reason}
      </HumText>
      <TextButton align="start" label={words.ai.inbox} onPress={onInbox} />
      <TextButton align="start" label={words.ai.discard} onPress={onDiscard} />
    </View>
  );
}

/** The proposal appears in the sheet and again from a Complete work order. */
export function CloseOutAiProposal({
  closeOut,
  order,
  draft,
  values,
  read,
  onChanged,
  source,
  siteName,
  timeZone,
  online,
  mayDecide,
  beforeDecision,
  onDraftChanged,
  onDecided,
  onConfirmFor,
  onCantConfirmFor,
  waitingFor,
  mayKeepFollowUp,
}: {
  closeOut: PhoneCloseOut;
  order: WorkOrderNode;
  draft: AiDraft;
  values: CloseOutValues | null;
  read: CloseOutRead;
  /** The close-out isn't the one they read, so nothing was decided. */
  onChanged: () => void;
  source: DraftSource;
  siteName: string;
  timeZone: string;
  online: boolean;
  mayDecide: boolean;
  beforeDecision?: () => boolean;
  onDraftChanged: () => void;
  onDecided?: () => void;
  onConfirmFor?: (edits: DraftEdits, reviewed: CloseOut | null) => void;
  /** Says they can't confirm for `waitingFor` now; without it, this does. */
  onCantConfirmFor?: (who: WaitingFor) => void;
  waitingFor?: WaitingFor;
  mayKeepFollowUp: boolean;
}) {
  const { colors, fontScale, platform } = useShell();
  const divider = useDivider();
  const [original, showOriginal] = useState(false);
  const edits = read.edits(draft);
  const [editing, setEditing] = useState<ProposalField | null>(null);
  const [changed, setChanged] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proposal = proposalOf(draft, values, source);
  const leaveForm = useLeaveForm(changed, null);
  if (!proposal) return null;
  const ai = words.ai;
  const afterSync = afterSyncLine(draft, source, timeZone);
  const waitingLine = draftWaitingLine(mayDecide, source);
  const needsOmission =
    proposal.kind === "ready" &&
    standInNeedsFollowUpOmission(proposal.offer, edits, mayKeepFollowUp);
  const cancelEdit = () => leaveForm(() => setEditing(null));
  const edit = (field: ProposalField, value: DraftProposal[ProposalField]) => {
    if (proposal.kind !== "ready") return;
    const next = { ...edits };
    if (JSON.stringify(value) === JSON.stringify(proposal.offer[field]))
      delete next[field];
    else Object.assign(next, { [field]: value });
    read.edit(draft, next);
    setError(null);
    setEditing(null);
  };
  /**
   * Saves what was typed around the proposal: the close-out now reviewed, or
   * nothing when that or the draft isn't what was read, or didn't save.
   */
  const settled = (): { reviewed: CloseOut | null } | null => {
    if (!read.stands("closeOut")) {
      onChanged();
      return null;
    }
    if (!read.stands("draft")) {
      onDraftChanged();
      return null;
    }
    if (beforeDecision?.() === false) return null;
    return { reviewed: read.reviewed() };
  };
  const refused = (standsInFor?: WaitingFor) => {
    if (closeOut.takes(order.id, standsInFor?.id)) return false;
    if (standsInFor && onCantConfirmFor) onCantConfirmFor(standsInFor);
    else setError(words.cantDecide);
    return true;
  };
  const decide = (confirm: boolean) => {
    if (proposal.kind !== "ready" || refused()) return;
    if (!confirm && !read.stands("draft")) {
      onDraftChanged();
      return;
    }
    const now = confirm ? settled() : null;
    if (confirm ? !now : beforeDecision?.() === false) return;
    const result = now
      ? read.write(() =>
          closeOut.confirmDraft(
            order,
            draft,
            now.reviewed,
            offeredEdits(proposal.offer, edits),
          ),
        )
      : closeOut.dismissDraft(order.id, draft);
    if (result.ok) onDecided?.();
    else if (result.problem === "closeout_changed") onChanged();
    else if (result.problem === "draft_changed") onDraftChanged();
    else
      setError(
        "field" in result &&
          isValueField(result.field) &&
          result.field !== "note"
          ? problemText(result.field, result.problem as CloseOutProblem)
          : result.problem === "cant_confirm"
            ? words.cantDecide
            : ai.refusalChanged,
      );
  };
  const retry = async () => {
    if (!online || retrying || refused()) return;
    if (beforeDecision?.() === false) return;
    setRetrying(true);
    setError(null);
    try {
      if (!(await closeOut.retryDraft(order.id))) setError(ai.retryFailed);
    } catch {
      setError(ai.retryFailed);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View
      style={[
        styles.block,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
        { backgroundColor: colors.surface },
      ]}
    >
      {waitingLine && proposal.kind === "ready" ? (
        <HumText type="body" color={colors.textPrimary}>
          {waitingLine}
        </HumText>
      ) : null}
      {proposal.kind === "drafting" ? (
        <>
          <View style={styles.infoLine}>
            <Icon name="waveform" size={20} color={colors.textSecondary} />
            <HumText type="body" color={colors.textPrimary} style={styles.fill}>
              {proposal.line}
            </HumText>
          </View>
          {proposal.skeletons.map((field) => (
            <View
              key={field}
              style={[
                [styles.aiSkeleton, { backgroundColor: colors.hairline }],
                { backgroundColor: colors.skeleton },
              ]}
            />
          ))}
        </>
      ) : proposal.kind === "failed" ? (
        <>
          <HumText type="body" color={colors.textPrimary}>
            {ai.failed}
          </HumText>
          {mayDecide || onConfirmFor ? (
            <>
              <PrimaryButton
                label={ai.retry}
                disabled={!online}
                loading={retrying}
                tone="secondary"
                onPress={() => void retry()}
              />
              {!online ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {ai.needsConnection}
                </HumText>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <>
          {afterSync ? (
            <View style={styles.section}>
              <HumText
                type="body-large"
                color={colors.textPrimary}
                style={styles.strong}
              >
                {ai.afterSyncTitle}
              </HumText>
              <HumText type="body" color={colors.textSecondary}>
                {afterSync}
              </HumText>
            </View>
          ) : null}
          <AiMark kind="chip" value={String(proposal.count)} />
          <HumText type="body" color={colors.textSecondary}>
            {ai.proposal}
          </HumText>
          {proposal.excerpt ? (
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.transcript}
            >
              {original ? proposal.transcript : proposal.excerpt}
            </HumText>
          ) : null}
          {proposal.languages ? (
            <HumText type="meta" color={colors.textSecondary}>
              {proposal.languages}
            </HumText>
          ) : null}
          {proposal.showOriginal ? (
            <TextButton
              align="start"
              label={original ? ai.hideOriginal : ai.showOriginal}
              onPress={() => showOriginal(!original)}
            />
          ) : null}
          {proposal.rows.map(({ field, label }) => {
            const edited = field in edits;
            const value = draftValue(
              field,
              edited ? (edits[field] ?? null) : proposal.offer[field],
            );
            const row = (
              <>
                <View style={styles.fill}>
                  <HumText type="meta" color={colors.textSecondary}>
                    {label}
                  </HumText>
                  <HumText
                    type="body-large"
                    text={phoneType[platform].rowTitle}
                    color={colors.textPrimary}
                  >
                    {value}
                  </HumText>
                </View>
                {edited ? (
                  <HumText type="meta" color={colors.textSecondary}>
                    {ai.edited}
                  </HumText>
                ) : (
                  <AiMark kind="row" />
                )}
                {mayDecide ? (
                  <Icon
                    name="chevron-right"
                    size={18}
                    color={colors.textSecondary}
                  />
                ) : null}
              </>
            );
            const style = [styles.row, divider, styles.offer];
            return mayDecide ? (
              <Press
                key={field}
                label={`${label}. ${value}. ${edited ? ai.edited : t("mobile.work-orders.CloseOutSheet.CloseOutAiProposal.label")}`}
                onPress={() => setEditing(field)}
                pressedStyle={{ backgroundColor: colors.surfaceElevated }}
                style={style}
              >
                {row}
              </Press>
            ) : (
              <View key={field}>
                <View style={style}>{row}</View>
                {onConfirmFor && field === "follow_up" ? (
                  <TextButton
                    align="start"
                    tone="neutral"
                    label={edited ? ai.restoreFollowUp : ai.leaveOutFollowUp}
                    onPress={() =>
                      edit(field, edited ? proposal.offer[field] : null)
                    }
                  />
                ) : null}
              </View>
            );
          })}
          {mayDecide ? (
            <>
              <PrimaryButton
                label={ai.confirm}
                // The bar below holds the page's one filled button.
                tone={"secondary"}
                onPress={() => decide(true)}
              />
              <PrimaryButton
                label={ai.dismiss}
                tone="secondary"
                onPress={() => decide(false)}
              />
              <HumText type="meta" color={colors.textSecondary}>
                {ai.dismissHelp}
              </HumText>
            </>
          ) : onConfirmFor && waitingFor ? (
            <>
              {needsOmission ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {ai.standInFollowUp}
                </HumText>
              ) : null}
              <HumText type="meta" color={colors.textSecondary}>
                {words.confirmForLine(waitingFor.first)}
              </HumText>
              <PrimaryButton
                disabled={needsOmission}
                label={words.confirmFor(waitingFor.first)}
                tone="secondary"
                onPress={() => {
                  if (refused(waitingFor)) return;
                  const now = needsOmission ? null : settled();
                  if (now)
                    onConfirmFor(
                      offeredEdits(proposal.offer, edits),
                      now.reviewed,
                    );
                }}
              />
            </>
          ) : null}
          {editing ? (
            <ProposalEditor
              key={editing}
              field={editing}
              value={
                editing in edits
                  ? (edits[editing] ?? null)
                  : proposal.offer[editing]
              }
              closeOut={closeOut}
              order={order}
              siteName={siteName}
              large={fontScale >= largeTextScale}
              onChanged={setChanged}
              onSave={(next) => edit(editing, next)}
              onCancel={cancelEdit}
            />
          ) : null}
        </>
      )}
      {error ? <FieldError text={error} /> : null}
    </View>
  );
}

function ProposalEditor({
  field,
  value,
  closeOut,
  order,
  siteName,
  large,
  onChanged,
  onSave,
  onCancel,
}: {
  field: ProposalField;
  value: DraftProposal[ProposalField];
  closeOut: PhoneCloseOut;
  order: CloseOutOrder;
  siteName: string;
  large: boolean;
  onChanged: (changed: boolean) => void;
  onSave: (value: DraftProposal[ProposalField]) => void;
  onCancel: () => void;
}) {
  if (field === "problem" || field === "cause" || field === "remedy")
    return (
      <PickListScreen
        title={words.fieldName[field]}
        options={listOptionsOf(closeOut.setting, order.work_type, field)}
        intro={listIntroOf(closeOut.setting, order.work_type, field, siteName)}
        value={value && "key" in value ? value : null}
        onPick={onSave}
        onLeaveOut={() => onSave(null)}
        onChanged={onChanged}
        onBack={onCancel}
        over="proposal"
      />
    );
  return (
    <ProposalTextEditor
      field={field}
      initial={value}
      large={large}
      closeOut={closeOut}
      order={order}
      onChanged={onChanged}
      onSave={onSave}
      onCancel={onCancel}
    />
  );
}

function ProposalTextEditor({
  field,
  initial,
  large,
  closeOut,
  order,
  onChanged,
  onSave,
  onCancel,
}: {
  field: "follow_up" | "parts_used";
  initial: DraftProposal[ProposalField];
  large: boolean;
  closeOut: PhoneCloseOut;
  order: CloseOutOrder;
  onChanged: (changed: boolean) => void;
  onSave: (value: DraftProposal[ProposalField]) => void;
  onCancel: () => void;
}) {
  const [parts, setParts] = useState<CloseOutDraft>(() => ({
    ...draftOf(null),
    parts: Array.isArray(initial)
      ? initial.map((part) => ({ ...part, typedBefore: false }))
      : null,
  }));
  const [title, setTitle] = useState(
    initial && "title" in initial ? initial.title : "",
  );
  const [adding, setAdding] = useState(false);
  const { changed } = useSentDraft({ parts: parts.parts, title });
  useFormChanged(changed || adding, onChanged);
  const [error, setError] = useState<string | null>(null);
  useBack(onCancel);
  const done = () => {
    if (field === "follow_up") {
      const problem = followUpTitleProblem(title);
      if (problem)
        setError(
          problem === "blank" ? words.ai.titleBlank : words.ai.titleLong,
        );
      else onSave({ title: title.trim() });
      return;
    }
    if (parts.parts === null) {
      setError(words.fieldError.parts);
      return;
    }
    const value = parts.parts.map(({ name, quantity }) => ({ name, quantity }));
    const workType = isWorkType(order.work_type)
      ? order.work_type
      : "corrective";
    const problem = closeOutChangesProblem(
      { parts_used: value },
      closeOut.setting.lists[workType],
    );
    if (problem) setError(problemText(problem.field, problem.problem));
    else onSave(value);
  };
  return (
    <Layer over="proposal" onClose={onCancel}>
      <KeyboardRoom>
        <PinnedBarScope
          bar={
            <PinnedActionBar style={styles.footer}>
              <PrimaryButton label={words.done} onPress={done} />
              <TextButton
                label={words.ai.leaveOut}
                align="stretch"
                tone="neutral"
                onPress={() => onSave(null)}
              />
              <TextButton
                label={words.cancel}
                align="stretch"
                tone="neutral"
                onPress={onCancel}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <SheetScrollView
              obscured={clearance}
              contentContainerStyle={[
                styles.content,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {field === "parts_used" ? (
                <PartsSection
                  draft={parts}
                  trail={words.optional}
                  gap={null}
                  refusal={null}
                  siteCode={closeOut.siteCode}
                  suggestions={closeOut.suggestions}
                  large={large}
                  onAdding={setAdding}
                  onChange={(next) => {
                    setParts(next);
                    setError(null);
                  }}
                />
              ) : (
                <Field
                  label={proposalFieldLabels[field]}
                  value={title}
                  onChangeText={(next) => {
                    setTitle(next);
                    setError(null);
                  }}
                  error={error ?? undefined}
                />
              )}
              {error && field === "parts_used" ? (
                <FieldError text={error} />
              ) : null}
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </Layer>
  );
}

const styles = StyleSheet.create({
  aiSkeleton: { height: spacing.sm, borderRadius: radius.xs },
  transcript: { fontStyle: "italic" },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  underline: { textDecorationLine: "underline", fontWeight: "600" },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing["3xl"],
    gap: spacing.xl,
  },
  header: { gap: spacing.sm, paddingTop: spacing.sm },
  cancel: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
  },
  back: {
    alignSelf: "flex-start",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  summary: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
  },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  infoLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  section: { gap: spacing.sm },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sectionHeadStacked: { flexDirection: "column", alignItems: "flex-start" },
  box: {
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pickRow: {
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
  pickLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  fieldError: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginTop: spacing.unit,
  },
  /** An error above its card; elsewhere the error sits under the field. */
  errorAbove: { marginBottom: spacing.sm },
  partRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  partRowStacked: { flexDirection: "column", alignItems: "flex-start" },
  partName: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  stepper: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.action,
    paddingHorizontal: spacing.unit,
  },
  step: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  suggestion: {
    minHeight: 48,
    justifyContent: "center",
    paddingLeft: spacing.lg,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioDot: { width: 8, height: 8, borderRadius: radius.pill },
  timeStacked: { flexDirection: "column", alignItems: "flex-start" },
  timeValueStacked: { paddingLeft: 20 + spacing.md },
  skeletonRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  bar: { height: 12, borderRadius: radius.pill },
  barTall: { height: 16 },
  otherBox: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
    paddingTop: spacing.lg,
  },
  footer: { gap: spacing.unit },
  block: {
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: phoneSizes.panel.radius,
    padding: phoneSizes.panel.padding,
  },
  savedLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  summaryRows: { paddingTop: 0, gap: 0, marginBottom: -spacing.md },
  summaryRow: { flexDirection: "row", gap: spacing.md },
  summaryRowStacked: {
    flexDirection: "column",
    gap: 2,
    paddingVertical: spacing.md,
  },
  // Two digits wide, so the buttons beside it hold still.
  quantity: { minWidth: 28, textAlign: "center" },
  summaryTop: { marginTop: -spacing.md },
  offer: {
    marginHorizontal: -phoneSizes.panel.padding,
    paddingHorizontal: phoneSizes.panel.padding,
  },
});
