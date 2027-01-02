import {
  type ChecklistFinding,
  type ChecklistFollowUp,
  type ChecklistResultInput,
  type ChecklistStep,
  type ChecklistValue,
  checklistCountLine,
  checklistProgress,
  type FindingRecheckInput,
  type FindingResponseInput,
  findingAnswers,
  findingLines,
  findingWords,
  followUpFor,
  type LateChecklistResult,
  limitsLine,
  linkableWork,
  MAX_CHECKLIST_NOTE,
  outsideLimitsLine,
  type ReviewDetail,
  readingLine,
  recheckDraft,
  recheckView,
  recheckWords as rw,
  type StepState,
  siteDayTime,
  spokenParts,
  workOrderStatusLabels,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import { controlHeight, type HumColors, radius, spacing } from "@hum/tokens";
import { selectionAsync } from "expo-haptics";
import { type ReactNode, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { rowPill } from "../locations/copy.ts";
import { afterKeyboard } from "../shell/after-keyboard.ts";
import { Icon, type IconName } from "../shell/icons";
import { LoadFailedNote } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { NoConnectionBanner } from "../sites/ui";
import {
  type AnswerFindingResult,
  type ChecklistOnPhone,
  type ChecklistOrder,
  checklistLoadOf,
  type RecordResult,
  type RefusedResult,
  readingInputOf,
  type SignOffResult,
  signedOffTextOf,
  stepAnswers,
  stepKindIcon,
  stepLineOf,
  type Tone,
} from "./checklist.ts";
import {
  closeOutCopy,
  findingRefusal,
  checklistCopy as words,
  workOrderCopy,
} from "./copy.ts";
import { FindingSheet } from "./FindingSheet";
import { refusalWhy, whyText } from "./model.ts";
import { routeRunCopy } from "./route-copy.ts";
import { StatusChip } from "./StatusChip";
import {
  Answer,
  AnswerPair,
  EntryField,
  FieldWithButton,
  Indent,
  StepBones,
  StepButton,
  StepFrame,
  StepInput,
  StepNote,
} from "./step-blocks";
import { activeStepOf, type PickedStep } from "./step-model.ts";
import type { WorkOrderNode } from "./store.ts";
import type { WorkTarget } from "./WorkIndex";

export interface PhoneChecklist {
  canReadAgain: (order: WorkOrderNode) => boolean;
  canWaive: boolean;
  heldRecheck: (id: string) => { id: string; entry: ReviewDetail } | undefined;
  recheck: (
    order: WorkOrderNode,
    id: string,
    input: FindingRecheckInput,
  ) => void;
  read: (order: ChecklistOrder) => ChecklistOnPhone;
  record: (
    order: ChecklistOrder,
    step: ChecklistStep,
    input: ResultInput,
  ) => RecordResult;
  signOff: (order: ChecklistOrder) => SignOffResult;
  answer: (
    order: ChecklistOrder,
    resultId: string,
    answer: FindingResponseInput,
  ) => AnswerFindingResult;
  syncFailed: boolean;
  retry: () => void;
  hasInboxItem: (id: string) => boolean;
}

type ResultInput = Pick<ChecklistResultInput, "outcome" | "reading" | "note">;

export function ChecklistSection({
  checklist,
  order,
  orders,
  assetCode,
  canRecord,
  assigned,
  canFollowUp,
  canAnswer,
  showMissing,
  connection,
  timeZone,
  personName,
  target,
  onStepLayout,
  onReturnTo,
  onGroupLayout,
  onGoToStep,
  onFollowUp,
  onOpenOrder,
  onOpenInbox,
  onCloseOut,
  nameOf,
  data,
}: {
  checklist: ChecklistOnPhone;
  order: WorkOrderNode;
  orders: readonly WorkOrderNode[];
  assetCode: string | null;
  canRecord: boolean;
  assigned: boolean;
  canFollowUp: boolean;
  /** May link work to a finding, or say why a failed step needs none. */
  canAnswer: boolean;
  showMissing: boolean;
  connection: "online" | "offline";
  timeZone: string;
  personName: string;
  target: WorkTarget;
  onStepLayout: (id: string, y: number, focus: () => void) => void;
  onReturnTo: (id: string) => void;
  onGroupLayout: (name: string, y: number) => void;
  onGoToStep: (id: string, number: number, remaining: number) => void;
  onFollowUp: (followUp: ChecklistFollowUp) => void;
  onOpenOrder: (id: string) => void;
  onOpenInbox: (id: string) => void;
  onCloseOut?: () => void;
  nameOf: (personId: string) => string | null;
  data: PhoneChecklist;
}) {
  const { colors } = useShell();
  const [issue, setIssue] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedStep | null>(null);
  const { state, pending, refused, late, signoffIssue } = checklist;
  const load = checklistLoadOf({
    known: checklist.known,
    connection,
    syncFailed: data.syncFailed,
  });
  const steps = state.sections.flatMap((section) => section.steps);
  const first = steps.find((row) => row.missing);
  const knownSteps = new Set(steps.map(({ step }) => step.id));
  const signoff = state.signoff;
  const active =
    canRecord && !signoff
      ? activeStepOf(stepRowsOf(steps), picked, showMissing)
      : null;
  const signOff = () => {
    const result = data.signOff(order);
    setIssue(result.ok ? null : words.signOffChanged);
    AccessibilityInfo.announceForAccessibility(
      result.ok ? words.signedOffToast : words.signOffChanged,
    );
  };

  return (
    <View style={styles.section} {...target}>
      <View style={styles.checkHead}>
        <HumText
          type="body-large"
          accessibilityRole="header"
          color={colors.textPrimary}
          style={styles.strong}
        >
          {words.title}
        </HumText>

        {first && onCloseOut && (first.number > 1 || showMissing) ? (
          <TextButton
            label={words.goToStep(first.number)}
            accessibilityLabel={spokenParts([
              words.stepsLeft(state.required_left),
              words.goToStep(first.number),
            ])}
            align="start"
            onPress={() => {
              setPicked({ id: first.step.id, reopened: false });
              onGoToStep(first.step.id, first.number, state.required_left);
            }}
          />
        ) : null}
      </View>
      {load === "loading" ? (
        <StepBones label={words.loading} />
      ) : load === "error" ? (
        <LoadFailedNote
          title={words.errorTitle}
          body={words.errorBody}
          action={{
            label: words.tryAgain,
            onPress: data.retry,
          }}
        />
      ) : load === "unavailable" ? (
        <NoConnectionBanner inset body={words.unavailableBody} />
      ) : state.total === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {words.none}
        </HumText>
      ) : (
        <View style={styles.stack}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            accessibilityLiveRegion="polite"
          >
            {checklistCountLine(state)}
          </HumText>
          {state.total > 1 ? (
            <View style={styles.progress} accessible={false}>
              {checklistProgress(state).map(({ id, fraction }) => (
                <View
                  key={id}
                  style={[
                    styles.track,
                    { backgroundColor: colors.hairlineStrong },
                  ]}
                >
                  <View
                    style={{
                      width: `${100 * fraction}%`,
                      height: 4,
                      backgroundColor: colors.focus,
                    }}
                  />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      )}
      {first && onCloseOut && showMissing ? (
        <Signal icon="alert" tone="redline">
          {words.holdsComplete}
        </Signal>
      ) : null}
      {state.sections.map((section) => (
        <View
          key={section.name}
          onLayout={(e) => onGroupLayout(section.name, e.nativeEvent.layout.y)}
        >
          {section.name || (state.sections.length > 1 && section.total > 1) ? (
            <View style={[styles.checkHead, styles.groupHead]}>
              {section.name ? (
                <HumText
                  type="body"
                  accessibilityRole="header"
                  color={colors.textPrimary}
                  style={styles.strong}
                >
                  {section.name}
                </HumText>
              ) : null}
              {state.sections.length > 1 && section.total > 1 ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {checklistCountLine(section)}
                </HumText>
              ) : null}
            </View>
          ) : null}
          <ChecklistStepList
            rows={section.steps}
            active={active}
            onPick={setPicked}
            sectionName={section.name}
            checklist={checklist}
            order={order}
            orders={orders}
            assetCode={assetCode}
            canRecord={canRecord}
            canFollowUp={canFollowUp}
            canAnswer={canAnswer}
            showMissing={showMissing}
            onStepLayout={onStepLayout}
            onReturnTo={onReturnTo}
            onFollowUp={onFollowUp}
            onOpenOrder={onOpenOrder}
            onOpenInbox={onOpenInbox}
            timeZone={timeZone}
            nameOf={nameOf}
            data={data}
          />
        </View>
      ))}
      {[...refused]
        .filter(([id]) => !knownSteps.has(id))
        .map(([id, refusal]) => (
          <View key={id} style={styles.stack}>
            <HumText type="body" color={colors.textPrimary}>
              {resultText(refusal.result.value, null)}
            </HumText>
            <RefusedFeedback
              refusal={refusal}
              onOpen={onOpenInbox}
              hasInboxItem={data.hasInboxItem}
            />
          </View>
        ))}
      {late
        .filter((item) => !knownSteps.has(item.step_id))
        .map((item) => (
          <LateFeedback
            key={item.review_id}
            item={item}
            step={null}
            onOpen={onOpenInbox}
            hasInboxItem={data.hasInboxItem}
          />
        ))}
      {signoff ? (
        <View style={styles.stack}>
          <Signal icon="status-complete" tone="clear">
            {signedOffTextOf(signoff, timeZone)}
          </Signal>
          <Pending state={pending.get(signoff.id)} />
        </View>
      ) : canRecord && assigned && checklist.canSign ? (
        <View style={styles.stack}>
          <TextButton label={words.signOff} align="start" onPress={signOff} />
          <HumText type="meta" color={colors.textSecondary}>
            {words.signOffNote(personName)}
          </HumText>
        </View>
      ) : null}
      {signoffIssue ? (
        <View style={styles.stack}>
          <Signal
            icon={signoffIssue.changeId ? "alert" : "history"}
            tone={signoffIssue.changeId ? "redline" : "secondary"}
          >
            {signoffIssue.text}
          </Signal>
          <InboxLink
            id={signoffIssue.changeId}
            onOpen={onOpenInbox}
            available={data.hasInboxItem}
          />
        </View>
      ) : null}
      {issue ? (
        <Signal icon="alert" tone="redline">
          {issue}
        </Signal>
      ) : null}
      {onCloseOut && state.total > 0 ? (
        <StepButton label={closeOutCopy.title} onPress={onCloseOut} />
      ) : null}
    </View>
  );
}

const ANSWER_PROBLEMS = {
  invalid: "checklist_finding_invalid",
  linked: "checklist_finding_linked",
  decided: "checklist_finding_decided",
  needs_recheck: "checklist_finding_needs_recheck",
  work_missing: "checklist_finding_work_missing",
} as const satisfies Record<
  Extract<AnswerFindingResult, { ok: false }>["problem"],
  keyof typeof findingWords.refused
>;

/** The steps of a checklist group or of a route's checkpoint (#522), each with the work it raised. */
export function ChecklistStepList({
  rows,
  sectionName = "",
  checklist,
  order,
  orders,
  assetCode,
  canRecord,
  canFollowUp,
  canAnswer,
  showMissing,
  checkpoint = false,
  active = null,
  onPick,
  onStepLayout,
  onReturnTo,
  onFollowUp,
  onOpenOrder,
  onOpenInbox,
  timeZone,
  nameOf,
  data,
}: {
  rows: readonly StepState[];
  sectionName?: string;
  checklist: Pick<
    ChecklistOnPhone,
    | "state"
    | "pending"
    | "refused"
    | "editableResults"
    | "steps"
    | "results"
    | "responses"
    | "raisedAt"
    | "noRepair"
    | "removed"
    | "rechecks"
    | "refusedRechecks"
    | "moves"
    | "refusedAnswers"
  >;
  /** At a checkpoint, the work order with that checkpoint's asset. */
  order: WorkOrderNode;
  orders: readonly WorkOrderNode[];
  assetCode: string | null;
  canRecord: boolean;
  canFollowUp: boolean;
  /** May link work to a finding, or say why a failed step needs none. */
  canAnswer: boolean;
  showMissing: boolean;
  /** A checkpoint says what a Fail, a reading outside limits and a missing step mean for Done. */
  checkpoint?: boolean;
  /** The one step in use, and how a person moves it. */
  active?: string | null;
  onPick?: (picked: PickedStep) => void;
  onStepLayout: (id: string, y: number, focus: () => void) => void;
  /** Brings an answered step back into view. */
  onReturnTo: (id: string) => void;
  onFollowUp: (followUp: ChecklistFollowUp) => void;
  onOpenOrder: (id: string) => void;
  onOpenInbox: (id: string) => void;
  timeZone: string;
  nameOf: (personId: string) => string | null;
  data: Pick<
    PhoneChecklist,
    | "canReadAgain"
    | "canWaive"
    | "heldRecheck"
    | "recheck"
    | "record"
    | "answer"
    | "hasInboxItem"
  >;
}) {
  const { colors, platform } = useShell();
  const { state, pending, refused, editableResults } = checklist;
  const { findings, work } = stepAnswers(
    {
      ...checklist,
      rechecks: checklist.rechecks.filter((r) => !pending.has(r.id)),
    },
    orders,
    order.id,
  );
  const { signoff } = state;
  const finished = order.status === "complete" || order.status === "closed";
  const [asking, setAsking] = useState<{
    kind: FindingResponseInput["kind"];
    resultId: string;
    stepId: string;
    number: number;
  } | null>(null);
  const openers = useRef(new Map<string, HostInstance>());
  const landing = useRef<HostInstance | null>(null);
  const [answeredStep, setAnsweredStep] = useState<string | null>(null);
  const { responses, refusedAnswers } = checklist;
  const close = (saved = false) => {
    if (!asking) return;
    const from = `${asking.resultId} ${asking.kind}`;
    const { stepId } = asking;
    setAsking(null);
    // The page moves under a keyboard and again as it goes, so this waits for
    // that, then lands on the answer or on the button that opened the sheet.
    afterKeyboard(platform === "ios", (covered) => {
      if (saved || covered) onReturnTo(stepId);
      const target = landing.current ?? openers.current.get(from);
      if (target) AccessibilityInfo.sendAccessibilityEvent(target, "focus");
    });
  };
  /** A link this phone still has to sync, to work Hum may already hold. */
  const linkPending = (workId: string) => {
    const link = responses.findLast((r) => r.linked_work_order_id === workId);
    return link && pending.get(link.id);
  };
  const save = (answer: FindingResponseInput) => {
    if (!asking) return null;
    const result = data.answer(order, asking.resultId, answer);
    if (!result.ok)
      return findingWords.refused[ANSWER_PROBLEMS[result.problem]];
    setAnsweredStep(asking.stepId);
    AccessibilityInfo.announceForAccessibility(
      answer.kind === "link"
        ? findingWords.linkSaved
        : findingWords.reasonSaved,
    );
    close(true);
    return null;
  };
  return (
    <>
      {rows.map((row, i) => {
        const linked = work.get(row.step.id) ?? [];
        // A follow-up Hum refused shows here and answers nothing.
        const accepted = linked.filter((other) => !other.refused_create);
        const finding = findings.get(row.step.id);
        const lines =
          finding && finding.kind !== "reading"
            ? findingLines(finding, { finished, timeZone, nameOf })
            : [];
        // One job answers a step (#1701); a cancelled one answers nothing.
        const submitting =
          finding?.kind === "reading" &&
          (checklist.rechecks.some(
            (r) => r.result_id === finding.id && pending.has(r.id),
          ) ||
            data.heldRecheck(finding.id)?.entry.status === "open");
        const unanswered =
          !submitting &&
          (finding?.another_repair ||
            (!finding?.work_order_id &&
              !finding?.decision &&
              !finding?.settled_by &&
              accepted.every((other) => other.status === "cancelled")));
        const offer =
          (canFollowUp || (canAnswer && finding?.kind === "reading")) &&
          unanswered
            ? followUpFor(order, assetCode, row)
            : null;
        const answers =
          canAnswer && unanswered && finding
            ? findingAnswers(finding.kind)
            : [];
        // Until it is discarded, whatever answers the step now.
        const lost = refusedAnswers.get(row.step.id) ?? [];
        const landed = row.step.id === answeredStep ? landing : undefined;
        const waiting = finding?.decision
          ? pending.get(finding.decision.id)
          : undefined;
        const jobs = (
          <>
            {" "}
            {lost.map((refusal) => (
              <RefusedFeedback
                key={refusal.change_id}
                refusal={refusal}
                what={refusal.kind}
                onOpen={onOpenInbox}
                hasInboxItem={data.hasInboxItem}
              />
            ))}
            {linked.map((other) => (
              <View key={other.id}>
                <Press
                  ref={
                    other.status === "cancelled" || other.refused_create
                      ? undefined
                      : landed
                  }
                  label={spokenParts([
                    other.code ?? workOrderCopy.codeOnUpload,
                    ...(other.refusal
                      ? []
                      : [workOrderStatusLabels[other.status]]),
                  ])}
                  onPress={() => onOpenOrder(other.id)}
                  style={styles.linked}
                >
                  <Icon
                    name="work-order"
                    size={20}
                    color={colors.textSecondary}
                  />
                  <HumText
                    type="body"
                    color={
                      finding?.kind === "reading"
                        ? colors.link
                        : colors.textPrimary
                    }
                    style={styles.fill}
                  >
                    {finding?.kind === "reading"
                      ? [
                          other.title,
                          other.code ?? workOrderCopy.codeOnUpload,
                        ].join("\n")
                      : (other.code ?? workOrderCopy.codeOnUpload)}
                  </HumText>
                  {finding?.kind === "reading" ? (
                    <Icon
                      name="chevron-right"
                      color={colors.textSecondary}
                      size={18}
                    />
                  ) : null}
                  {/* A job Hum refused has no status there. */}
                  {other.refusal ? null : <StatusChip status={other.status} />}
                </Press>
                {other.refusal ? (
                  <RefusedFeedback
                    what="work"
                    refusal={other.refusal}
                    onOpen={onOpenInbox}
                    hasInboxItem={data.hasInboxItem}
                  />
                ) : (
                  <Pending state={linkPending(other.id) ?? other.sync} />
                )}
              </View>
            ))}
          </>
        );
        const actions = (
          <>
            {" "}
            {offer ? (
              <>
                {checkpoint || finding?.kind === "reading" ? (
                  <>
                    {row.status === "fail" ? (
                      <HumText type="body" color={colors.textPrimary}>
                        {routeRunCopy.stepFailed(answers.length > 0)}
                      </HumText>
                    ) : null}
                    <StepButton
                      label={
                        checkpoint ? routeRunCopy.followUp : words.raiseFollowUp
                      }
                      onPress={() => onFollowUp(offer)}
                    />
                  </>
                ) : (
                  <TextButton
                    label={words.raiseFollowUp}
                    align="start"
                    onPress={() => onFollowUp(offer)}
                  />
                )}
                <HumText type="meta" color={colors.textSecondary}>
                  {offer.line}
                </HumText>
              </>
            ) : null}
            {finding
              ? answers.map((kind) => {
                  const label =
                    kind === "link" ? findingWords.link : findingWords.noAction;
                  const props = {
                    label,
                    spoken: spokenParts([label, row.step.title]),
                    ref: (node: HostInstance | null) => {
                      const key = `${finding.id} ${kind}`;
                      if (node) openers.current.set(key, node);
                      else openers.current.delete(key);
                    },
                    onPress: () => {
                      setAsking({
                        kind,
                        resultId: finding.id,
                        stepId: row.step.id,
                        number: row.number,
                      });
                    },
                  };
                  return checkpoint || finding.kind === "reading" ? (
                    <StepButton key={kind} {...props} />
                  ) : (
                    <TextButton
                      key={kind}
                      ref={props.ref}
                      label={label}
                      accessibilityLabel={spokenParts([label, row.step.title])}
                      align="start"
                      onPress={props.onPress}
                    />
                  );
                })
              : null}
          </>
        );
        return (
          <ChecklistRow
            key={row.step.id}
            row={row}
            pending={pending}
            refused={refused.get(row.step.id)}
            showMissing={showMissing}
            checkpoint={checkpoint}
            active={row.step.id === active}
            first={i === 0 || rows[i - 1]?.step.id === active}
            onPick={onPick}
            sectionName={sectionName}
            onStepLayout={
              !checkpoint && row === rows[0]
                ? (id, _y, focus) => onStepLayout(id, 0, focus)
                : onStepLayout
            }
            save={
              canRecord &&
              !signoff &&
              (!row.counted ||
                (row.step.kind === "pass_fail" &&
                  accepted.length === 0 &&
                  editableResults.has(row.counted.id)))
                ? (input) => data.record(order, row.step, input)
                : undefined
            }
            onOpenInbox={onOpenInbox}
            hasInboxItem={data.hasInboxItem}
          >
            {finding?.kind === "reading" ? (
              <PhoneRecheck
                f={finding}
                jobs={jobs}
                actions={actions}
                row={row}
                data={data}
                order={order}
                nameOf={nameOf}
                zone={timeZone}
                orders={orders}
                checklist={checklist}
                onOpen={onOpenInbox}
                back={() => onReturnTo(row.step.id)}
              />
            ) : linked.length > 0 ||
              lines.length > 0 ||
              offer ||
              lost.length > 0 ||
              answers.length > 0 ? (
              <View style={styles.followUp}>
                {jobs}{" "}
                {lines.length > 0 ? (
                  <View ref={finding?.decision ? landed : undefined} accessible>
                    {lines.map((text) => (
                      <HumText
                        key={text}
                        type="meta"
                        color={colors.textSecondary}
                      >
                        {text}
                      </HumText>
                    ))}
                  </View>
                ) : null}
                <Pending state={waiting} />
                {actions}{" "}
              </View>
            ) : null}
          </ChecklistRow>
        );
      })}
      {asking ? (
        <FindingSheet
          kind={asking.kind}
          number={asking.number}
          work={linkableWork(orders, order, order.asset_id).filter(
            (o) =>
              !findings.get(asking.stepId)?.repairs?.some((r) => r.id === o.id),
          )}
          onSave={save}
          onClose={() => close()}
        />
      ) : null}
    </>
  );
}

const stepRowsOf = (rows: readonly StepState[]) =>
  rows.map((row) => ({
    id: row.step.id,
    open: row.counted === null,
    missing: row.missing,
  }));

function ChecklistRow({
  row,
  pending,
  refused,
  showMissing,
  checkpoint,
  active,
  first,
  onPick,
  sectionName,
  onStepLayout,
  save,
  onOpenInbox,
  hasInboxItem,
  children,
}: {
  row: StepState;
  pending: ReadonlyMap<string, SyncState>;
  refused?: RefusedResult;
  showMissing: boolean;
  checkpoint: boolean;
  active: boolean;
  first: boolean;
  onPick?: (picked: PickedStep) => void;
  sectionName: string;
  onStepLayout: (id: string, y: number, focus: () => void) => void;
  save?: (input: ResultInput) => RecordResult;
  onOpenInbox: (id: string) => void;
  hasInboxItem: (id: string) => boolean;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const { step } = row;
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const line = stepLineOf(row, showMissing);
  const limits = step.kind === "reading" ? limitsLine(step) : null;
  const commit = (value: ResultInput, description: string) => {
    const result = save?.(value);
    const message = result?.ok
      ? words.recorded(step.title, description)
      : words.stepChanged;
    setError(result?.ok ? null : message);
    if (result?.ok) {
      setInput("");
      onPick?.({ id: step.id, reopened: false });
    }
    AccessibilityInfo.announceForAccessibility(message);
  };
  const showError = (message: string) => {
    setError(message);
    if (platform === "ios") AccessibilityInfo.announceForAccessibility(message);
  };
  const reading = step.kind === "reading" ? readingInputOf(input) : null;
  const outside = reading?.ok ? outsideLimitsLine(step, reading.reading) : null;
  const saveText = () => {
    if (reading) {
      if (reading.ok)
        commit(
          { reading: reading.reading },
          readingLine(step, reading.reading),
        );
      else
        showError(
          reading.problem === "too_big"
            ? words.readingTooBig
            : words.readingInvalid,
        );
    } else {
      const note = input.trim();
      if (note.length > MAX_CHECKLIST_NOTE)
        showError(words.noteTooLong(MAX_CHECKLIST_NOTE));
      else if (note) commit({ note }, note);
      else if (step.required) showError(words.noteRequired);
    }
  };
  const heading = useRef<HostInstance | null>(null);
  const pick = () => onPick?.({ id: step.id, reopened: !!row.counted });
  const open = !!save && (active || input !== "" || !!error);
  const missing = row.missing && showMissing;
  const ink = missing
    ? checkpoint
      ? colors.amberText
      : colors.redlineText
    : line && line.tone !== "secondary"
      ? toneInk(colors, line.tone)
      : colors.textSecondary;
  const result = row.counted ? line?.text : null;
  const range = [
    // An open reading has its limits and unit by its field; a result has its unit.
    step.kind === "reading" && !open
      ? (limits ?? (result ? null : step.reading_unit))
      : null,
    // A checkpoint can be done with a reading outside its limits, so it says so.
    checkpoint && showMissing && row.status === "outside_limits"
      ? routeRunCopy.savedAndFlagged
      : null,
  ].filter(Boolean);
  const asks = [step.required ? words.required : null, ...range]
    .filter(Boolean)
    .join(" · ");
  const synced = row.results.every((r) => !pendingWords(pending.get(r.id)));
  const afterSignoff =
    row.after_signoff &&
    row.results.some((r) => r.sync_seq !== null) &&
    !row.late.some((item) => item.late_reason === "signed_off");
  return (
    <StepFrame
      icon={line && !open ? line.icon : stepKindIcon[step.kind]}
      iconColor={open ? undefined : ink}
      title={`${row.number}. ${step.title}`}
      spoken={spokenParts([
        words.stepA11y(row.number, step.title, step.required),
        result ?? "",
        range.join(" · "),
      ])}
      hint={sectionName || undefined}
      detail={result || asks}
      detailColor={ink}
      asks={result ? asks : null}
      done={row.counted !== null}
      active={active}
      open={open}
      first={first}
      onOpen={save && pick}
      heading={heading}
      onLayout={(event) =>
        onStepLayout(step.id, event.nativeEvent.layout.y, () =>
          requestAnimationFrame(() => {
            if (heading.current)
              AccessibilityInfo.sendAccessibilityEvent(
                heading.current,
                "focus",
              );
          }),
        )
      }
      control={
        step.kind === "pass_fail" ? (
          <AnswerPair>
            {(["pass", "fail"] as const).map((outcome) => {
              const pass = outcome === "pass";
              const selected = row.status === outcome;
              return (
                <Answer
                  key={outcome}
                  label={pass ? words.pass : words.fail}
                  spoken={
                    pass
                      ? words.passA11y(step.title)
                      : words.failA11y(step.title)
                  }
                  icon={pass ? "status-complete" : "alert"}
                  selected={selected}
                  color={pass ? colors.clearText : colors.redlineText}
                  edge={pass ? colors.clear : colors.redline}
                  onPress={() => {
                    // The same answer again only puts the step away.
                    if (selected) {
                      onPick?.({ id: step.id, reopened: false });
                      return;
                    }
                    void selectionAsync().catch(() => {});
                    commit({ outcome }, pass ? words.pass : words.fail);
                  }}
                />
              );
            })}
          </AnswerPair>
        ) : (
          <FieldWithButton>
            {step.kind === "reading" ? (
              <>
                <EntryField
                  label={words.readingLabel(step.title, step.reading_unit)}
                  unit={step.reading_unit}
                  placeholder={words.readingPlaceholder}
                  value={input}
                  onChange={(value) => {
                    setInput(value);
                    setError(null);
                  }}
                  onFocus={active ? undefined : pick}
                  keyboard={
                    platform === "ios" ? "numbers-and-punctuation" : "numeric"
                  }
                  invalid={!!error}
                />
                {outside ? (
                  <StepNote icon="warning" color={colors.amberText}>
                    {`${words.outsideLimits} · ${outside}`}
                  </StepNote>
                ) : limits ? (
                  <StepNote>{limits}</StepNote>
                ) : null}
                {/* TalkBack reads words that change in a line already there. */}
                {outside && limits ? (
                  <StepNote polite={false}>{limits}</StepNote>
                ) : null}
              </>
            ) : (
              <StepInput
                label={words.noteLabel(step.title)}
                value={input}
                onChange={(value) => {
                  setInput(value);
                  setError(null);
                }}
                onFocus={active ? undefined : pick}
                placeholder={words.notePlaceholder}
                invalid={!!error}
                multiline
              />
            )}
            <StepButton
              label={
                step.kind === "reading" ? words.saveReading : words.saveNote
              }
              disabled={!input.trim() && !step.required}
              onPress={saveText}
            />
          </FieldWithButton>
        )
      }
      noted={
        !!error ||
        !synced ||
        !!refused ||
        afterSignoff ||
        row.late.length > 0 ||
        !!children
      }
    >
      {error ? (
        <StepNote icon="alert" color={colors.redlineText}>
          {error}
        </StepNote>
      ) : null}
      {row.results.map((r) => (
        <Pending key={r.id} state={pending.get(r.id)} />
      ))}
      {refused ? (
        <>
          <StepNote>{resultText(refused.result.value, step)}</StepNote>
          <RefusedFeedback
            refusal={refused}
            onOpen={onOpenInbox}
            hasInboxItem={hasInboxItem}
          />
        </>
      ) : null}
      {afterSignoff ? (
        <StepNote icon="history">{words.recordedAfterSignOff}</StepNote>
      ) : null}
      {row.late.map((item) => (
        <LateFeedback
          key={item.review_id}
          item={item}
          step={step}
          onOpen={onOpenInbox}
          hasInboxItem={hasInboxItem}
        />
      ))}
      {children}
    </StepFrame>
  );
}

export function RefusedFeedback({
  refusal,
  what = "result",
  onOpen,
  hasInboxItem,
}: {
  refusal: Pick<RefusedResult, "reason" | "detail" | "change_id">;
  /** What Hum didn't take. */
  what?: keyof typeof words.refused;
  onOpen: (id: string) => void;
  hasInboxItem: (id: string) => boolean;
}) {
  return (
    <View style={styles.stack}>
      <Signal icon="alert" tone="redline">
        {words.refused[what](
          (what === "link" || what === "no_action"
            ? findingRefusal(refusal)
            : null) ?? whyText(refusalWhy(refusal, []), null),
        )}
      </Signal>
      <InboxLink
        id={refusal.change_id}
        onOpen={onOpen}
        available={hasInboxItem}
      />
    </View>
  );
}

function resultText(value: ChecklistValue, step: ChecklistStep | null): string {
  if (value.kind === "pass_fail")
    return value.outcome === "pass" ? words.pass : words.fail;
  if (value.kind === "note") return value.note;
  return readingLine(step ?? { reading_unit: null }, value.reading);
}

function LateFeedback({
  item,
  step,
  onOpen,
  hasInboxItem,
}: {
  item: LateChecklistResult;
  step: ChecklistStep | null;
  onOpen: (id: string) => void;
  hasInboxItem: (id: string) => boolean;
}) {
  const heading =
    item.late_reason === "signed_off"
      ? words.recordedAfterSignOff
      : item.late_reason === "access_ended"
        ? words.afterAccessEnded
        : item.late_at === null
          ? null
          : words.lateRecord;
  const status =
    item.status === "open"
      ? words.inReview
      : item.resolution === "accepted"
        ? words.reviewAccepted
        : item.resolution === "rejected"
          ? words.reviewRejected
          : words.reviewNoted;
  return (
    <View style={styles.stack}>
      <Signal icon="history" tone="secondary">
        {heading ? `${heading} · ` : ""}
        {status}
        {item.value ? ` · ${resultText(item.value, step)}` : ""}
      </Signal>
      <InboxLink id={item.review_id} onOpen={onOpen} available={hasInboxItem} />
    </View>
  );
}

function InboxLink({
  id,
  onOpen,
  available,
}: {
  id: string | null;
  onOpen: (id: string) => void;
  available: (id: string) => boolean;
}) {
  if (!id || !available(id)) return null;
  const link = (
    <TextButton
      label={words.openInInbox}
      align="start"
      onPress={() => onOpen(id)}
    />
  );
  return <Indent>{link}</Indent>;
}

const pendingWords = (state?: SyncState) =>
  !state || state === "synced" || state === "needs_review"
    ? null
    : rowPill[state];

export function Pending({ state }: { state?: SyncState }) {
  const text = pendingWords(state);
  if (!text) return null;
  return (
    <Signal icon="history" tone="secondary">
      {text}
    </Signal>
  );
}

const toneInk = (colors: HumColors, tone: Tone) =>
  tone === "clear"
    ? colors.clearText
    : tone === "redline"
      ? colors.redlineText
      : tone === "amber"
        ? colors.amberText
        : colors.textSecondary;

export function Signal({
  icon,
  tone,
  children,
}: {
  icon: IconName;
  tone: Tone;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const ink = toneInk(colors, tone);
  return (
    <StepNote icon={icon} color={ink}>
      {children}
    </StepNote>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  checkHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  progress: { flexDirection: "row", gap: spacing.unit },
  track: { flex: 1, borderRadius: radius.sm, overflow: "hidden" },
  stack: { gap: spacing.sm },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  linked: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
    rowGap: spacing.unit,
    minHeight: controlHeight.native.button,
  },
  // Lined up with the step's words, past its icon.
  groupHead: { paddingBottom: spacing.sm },
  followUp: { gap: spacing.sm, paddingLeft: 36 },
});

function PhoneRecheck({
  jobs,
  actions,
  f,
  row,
  data,
  order,
  orders,
  nameOf,
  zone,
  checklist,
  onOpen,
  back,
}: {
  jobs: ReactNode;
  actions: ReactNode;
  f: ChecklistFinding;
  row: StepState;
  data: Pick<
    PhoneChecklist,
    "canReadAgain" | "canWaive" | "heldRecheck" | "recheck" | "hasInboxItem"
  >;
  order: WorkOrderNode;
  orders: readonly WorkOrderNode[];
  nameOf: (id: string) => string | null;
  zone: string;
  checklist: Pick<ChecklistOnPhone, "pending" | "rechecks" | "refusedRechecks">;
  onOpen: (id: string) => void;
  back: () => void;
}) {
  const { colors, platform } = useShell();
  const [waive, setWaive] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string>();
  const writing = useRef(false);
  const view = recheckView(
    f,
    row.step,
    zone,
    (id) => orders.find((o) => o.id === id)?.code,
  );
  const local = checklist.rechecks.find(
    (r) => r.result_id === f.id && checklist.pending.has(r.id),
  );
  const held = local ? undefined : data.heldRecheck(f.id);
  const rejected = held?.entry.resolution === "rejected";
  const WaiveButton = f.repairs?.length ? StepButton : TextButton;
  const refused = checklist.refusedRechecks?.find(
    (r) => r.entry.result_id === f.id,
  );
  const first = row.counted?.value;
  const sent = held?.entry.fields ?? local ?? refused?.entry;
  const close = () => {
    setWaive(null);
    setDraft("");
    setError(undefined);
    afterKeyboard(platform === "ios", back);
  };
  const save = () => {
    if (waive === null || writing.current || local || held) return;
    const input = recheckDraft(waive, draft);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    if (
      !f.open ||
      (waive ? !data.canWaive : !view.canRead || !data.canReadAgain(order))
    ) {
      setError(rw.race);
      return;
    }
    writing.current = true;
    data.recheck(order, f.id, input);
    close();
  };
  return (
    <View
      style={[
        styles.followUp,
        {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
          paddingTop: spacing.md,
        },
      ]}
    >
      {row.counted ? (
        <HumText type="meta" color={colors.textSecondary}>
          {[
            row.counted.recorded_by_name || nameOf(row.counted.recorded_by),
            siteDayTime(row.counted.recorded_at, zone),
          ]
            .filter(Boolean)
            .join(" · ")}
        </HumText>
      ) : null}
      <View style={styles.linked}>
        <Icon
          name={
            view.again
              ? "history"
              : view.waiting
                ? "work-order"
                : f.status === "waived"
                  ? "shield-check"
                  : f.status === "verified"
                    ? "status-complete"
                    : "reading"
          }
          color={
            view.waiting && !view.again
              ? colors.link
              : f.open
                ? colors.amberText
                : colors.textSecondary
          }
          size={20}
        />
        <HumText
          type="body"
          color={
            view.waiting && !view.again
              ? colors.link
              : f.status === "verified"
                ? colors.clearText
                : f.open
                  ? colors.amberText
                  : colors.textSecondary
          }
        >
          {view.status}
        </HumText>
      </View>
      {view.detail ? (
        <HumText type="body" color={colors.textPrimary}>
          {view.detail}
        </HumText>
      ) : null}
      {view.explanation ? (
        <HumText type="body" color={colors.textSecondary}>
          {view.explanation}
        </HumText>
      ) : null}
      <HumText type="meta" color={colors.textSecondary}>
        {rw.responsible(
          (f.responsible_id && nameOf(f.responsible_id)) || rw.unassigned,
        )}
      </HumText>
      {jobs}
      {sent ? (
        <View accessibilityLiveRegion="polite">
          <HumText
            type="body"
            color={
              rejected || (refused && !held && !local)
                ? colors.redlineText
                : colors.textPrimary
            }
          >
            {rejected
              ? rw.refused
              : held
                ? rw.held
                : local
                  ? rw.saved
                  : rw.refused}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {[
              typeof sent.reading === "number"
                ? view.measure(sent.reading)
                : sent.reason,
              typeof sent.recorded_at === "string"
                ? siteDayTime(sent.recorded_at, zone)
                : null,
              rejected
                ? held?.entry.reject_reason
                : held
                  ? rw.reviewer
                  : local
                    ? rw.pending
                    : refused
                      ? whyText(refusalWhy(refused, []), null)
                      : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </HumText>
          {held || refused ? (
            <TextButton
              label={rw.inbox}
              onPress={() => onOpen(held?.id ?? refused?.change_id ?? "")}
            />
          ) : null}
        </View>
      ) : null}
      {(!sent || rejected) && f.open ? (
        <>
          {view.canRead && data.canReadAgain(order) ? (
            <PrimaryButton
              label={rw.record}
              onPress={() => {
                writing.current = false;
                setWaive(false);
              }}
            />
          ) : null}
          {actions}
          {data.canWaive ? (
            <WaiveButton
              label={rw.waive}
              onPress={() => {
                writing.current = false;
                setWaive(true);
              }}
            />
          ) : null}
        </>
      ) : null}
      {view.history.map((e) => (
        <HumText key={e.at + e.text} type="meta" color={colors.textSecondary}>
          {e.time} · {e.text}
        </HumText>
      ))}
      {waive !== null ? (
        <FormSheet
          title={waive ? rw.waiveTitle(row.number) : rw.title(row.number)}
          wholeTitle
          confirm={{
            label: waive ? rw.waive : rw.save,
            disabled: false,
            busy: false,
            onPress: save,
          }}
          onClose={close}
        >
          <HumText type="body" color={colors.textPrimary}>
            {waive && first?.kind === "reading"
              ? rw.intro(view.measure(first.reading))
              : row.step.title}
          </HumText>
          <FieldGroup>
            <Field
              label={waive ? rw.why : rw.reading}
              unit={waive ? undefined : (row.step.reading_unit ?? undefined)}
              value={draft}
              onChangeText={(v) => {
                setDraft(v);
                setError(undefined);
              }}
              multiline={waive}
              keyboardType={waive ? "default" : "decimal-pad"}
              autoFocus
              error={error}
            />
          </FieldGroup>
          {waive ? null : (
            <HumText type="meta" color={colors.textSecondary}>
              {view.bounds}
            </HumText>
          )}
        </FormSheet>
      ) : null}
    </View>
  );
}
