import {
  type ChecklistFollowUp,
  type ChecklistResultInput,
  type ChecklistStep,
  type ChecklistValue,
  checklistCountLine,
  checklistProgress,
  followUpFor,
  type LateChecklistResult,
  limitsLine,
  MAX_CHECKLIST_NOTE,
  outsideLimitsLine,
  readingLine,
  type StepState,
  spokenParts,
  spokenText,
} from "@hum/session";
import type { SyncState } from "@hum/sync/device";
import {
  controlHeight,
  type HumColors,
  nativeType,
  radius,
  spacing,
} from "@hum/tokens";
import { selectionAsync } from "expo-haptics";
import { type ReactNode, useState } from "react";
import { AccessibilityInfo, StyleSheet, TextInput, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { rowPill } from "../locations/copy.ts";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { LoadFailedNote } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { NoConnectionBanner } from "../sites/ui";
import {
  type ChecklistOnPhone,
  type ChecklistOrder,
  checklistLoadOf,
  followUpsByStep,
  type RecordResult,
  type RefusedResult,
  readingInputOf,
  type SignOffResult,
  signedOffTextOf,
  stepKindIcon,
  stepLineOf,
  type Tone,
} from "./checklist.ts";
import { closeOutCopy, checklistCopy as words, workOrderCopy } from "./copy.ts";
import { refusalWhy, whyText } from "./model.ts";
import {
  Answer,
  AnswerPair,
  EntryField,
  Indent,
  StepBones,
  StepButton,
  StepFrame,
  StepInput,
  StepNote,
} from "./next/steps-kit";
import { activeStepOf, type PickedStep } from "./next/steps-model.ts";
import { routeRunCopy } from "./route-copy.ts";
import type { WorkOrderNode } from "./store.ts";
import type { WorkTarget } from "./WorkIndex";

export interface PhoneChecklist {
  read: (order: ChecklistOrder) => ChecklistOnPhone;
  record: (
    order: ChecklistOrder,
    step: ChecklistStep,
    input: ResultInput,
  ) => RecordResult;
  signOff: (order: ChecklistOrder) => SignOffResult;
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
  showMissing,
  connection,
  timeZone,
  personName,
  target,
  onStepLayout,
  onGroupLayout,
  onGoToStep,
  onFollowUp,
  onOpenOrder,
  onOpenInbox,
  onCloseOut,
  data,
}: {
  checklist: ChecklistOnPhone;
  order: WorkOrderNode;
  orders: readonly WorkOrderNode[];
  assetCode: string | null;
  canRecord: boolean;
  assigned: boolean;
  canFollowUp: boolean;
  showMissing: boolean;
  connection: "online" | "offline";
  timeZone: string;
  personName: string;
  target: WorkTarget;
  onStepLayout: (id: string, y: number) => void;
  onGroupLayout: (name: string, y: number) => void;
  onGoToStep: (id: string, number: number, remaining: number) => void;
  onFollowUp: (followUp: ChecklistFollowUp) => void;
  onOpenOrder: (id: string) => void;
  onOpenInbox: (id: string) => void;
  onCloseOut?: () => void;
  data: PhoneChecklist;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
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
    next && canRecord && !signoff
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
              if (next) setPicked({ id: first.step.id, reopened: false });
              onGoToStep(first.step.id, first.number, state.required_left);
            }}
          />
        ) : null}
      </View>
      {load === "loading" && next ? (
        <StepBones label={words.loading} />
      ) : load === "loading" ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={spokenText(words.loading)}
          style={styles.stack}
        >
          <HumText type="meta" color={colors.textSecondary}>
            {words.loading}
          </HumText>
          {[0, 1, 2].map((row) => (
            <View
              key={row}
              style={[styles.skeleton, { backgroundColor: colors.hairline }]}
            />
          ))}
        </View>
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
          style={next ? null : styles.stack}
          onLayout={(e) => onGroupLayout(section.name, e.nativeEvent.layout.y)}
        >
          {section.name || (state.sections.length > 1 && section.total > 1) ? (
            <View style={[styles.checkHead, next && styles.nextGroupHead]}>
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
            showMissing={showMissing}
            onStepLayout={onStepLayout}
            onFollowUp={onFollowUp}
            onOpenOrder={onOpenOrder}
            onOpenInbox={onOpenInbox}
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
        <TextButton
          label={closeOutCopy.title}
          align="start"
          onPress={onCloseOut}
        />
      ) : null}
    </View>
  );
}

/** The steps of a checklist group or of a route's checkpoint (#522), each with the work it raised. */
export function ChecklistStepList({
  rows,
  sectionName = "",
  checklist: { state, pending, refused, editableResults },
  order,
  orders,
  assetCode,
  canRecord,
  canFollowUp,
  showMissing,
  checkpoint = false,
  active = null,
  onPick,
  onStepLayout,
  onFollowUp,
  onOpenOrder,
  onOpenInbox,
  data,
}: {
  rows: readonly StepState[];
  sectionName?: string;
  checklist: Pick<
    ChecklistOnPhone,
    "state" | "pending" | "refused" | "editableResults"
  >;
  /** At a checkpoint, the work order with that checkpoint's asset. */
  order: WorkOrderNode;
  orders: readonly WorkOrderNode[];
  assetCode: string | null;
  canRecord: boolean;
  canFollowUp: boolean;
  showMissing: boolean;
  /** A checkpoint says what a Fail, a reading outside limits and a missing step mean for Done. */
  checkpoint?: boolean;
  /** The new look's one step in use, and how a person moves it. */
  active?: string | null;
  onPick?: (picked: PickedStep) => void;
  onStepLayout: (id: string, y: number) => void;
  onFollowUp: (followUp: ChecklistFollowUp) => void;
  onOpenOrder: (id: string) => void;
  onOpenInbox: (id: string) => void;
  data: Pick<PhoneChecklist, "record" | "hasInboxItem">;
}) {
  const { colors, look } = useShell();
  const next = look === "next";
  const followUps = followUpsByStep(orders, order.id);
  const { signoff } = state;
  return (
    <>
      {rows.map((row, i) => {
        const linked = followUps.get(row.step.id) ?? [];
        const offer =
          canFollowUp && linked.length === 0
            ? followUpFor(order, assetCode, row)
            : null;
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
            showPads={canRecord && !signoff}
            sectionName={sectionName}
            onStepLayout={
              !checkpoint && row === rows[0]
                ? (id) => onStepLayout(id, 0)
                : onStepLayout
            }
            save={
              canRecord &&
              !signoff &&
              (!row.counted ||
                (row.step.kind === "pass_fail" &&
                  linked.length === 0 &&
                  editableResults.has(row.counted.id)))
                ? (input) => data.record(order, row.step, input)
                : undefined
            }
            onOpenInbox={onOpenInbox}
            hasInboxItem={data.hasInboxItem}
          >
            {linked.length > 0 || offer ? (
              <View
                style={
                  next
                    ? styles.nextFollowUp
                    : [styles.followUp, { borderTopColor: colors.hairline }]
                }
              >
                {linked.map((other) => (
                  <View key={other.id}>
                    <Press
                      label={other.code ?? workOrderCopy.codeOnUpload}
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
                        color={colors.textPrimary}
                        style={styles.fill}
                      >
                        {other.code ?? workOrderCopy.codeOnUpload}
                      </HumText>
                    </Press>
                    {other.refusal ? (
                      <RefusedFeedback
                        refusal={other.refusal}
                        onOpen={onOpenInbox}
                        hasInboxItem={data.hasInboxItem}
                      />
                    ) : (
                      <Pending state={other.sync} />
                    )}
                  </View>
                ))}
                {offer ? (
                  <>
                    {checkpoint ? (
                      <>
                        {row.status === "fail" ? (
                          <HumText type="body" color={colors.textPrimary}>
                            {routeRunCopy.stepFailed}
                          </HumText>
                        ) : null}
                        {next ? (
                          <StepButton
                            label={routeRunCopy.followUp}
                            onPress={() => onFollowUp(offer)}
                          />
                        ) : (
                          <PrimaryButton
                            tone="secondary"
                            label={routeRunCopy.followUp}
                            onPress={() => onFollowUp(offer)}
                          />
                        )}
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
              </View>
            ) : null}
          </ChecklistRow>
        );
      })}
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
  showPads,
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
  showPads: boolean;
  checkpoint: boolean;
  active: boolean;
  first: boolean;
  onPick?: (picked: PickedStep) => void;
  sectionName: string;
  onStepLayout: (id: string, y: number) => void;
  save?: (input: ResultInput) => RecordResult;
  onOpenInbox: (id: string) => void;
  hasInboxItem: (id: string) => boolean;
  children: ReactNode;
}) {
  const { colors, fontScale, platform, look } = useShell();
  const stackPads = fontScale >= largeTextScale;
  const { step } = row;
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const line = stepLineOf(row, showMissing);
  const limits = step.kind === "reading" ? limitsLine(step) : null;
  // A checkpoint can be done with a reading outside its limits, so it says so.
  const flagged =
    checkpoint && showMissing && row.status === "outside_limits"
      ? [limits, routeRunCopy.savedAndFlagged].filter(Boolean).join(" · ")
      : null;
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
  const showChoice = showPads && step.kind === "pass_fail";
  if (look === "next") {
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
    const asks = [
      step.required ? words.required : null,
      open && step.kind === "reading" ? null : limits,
    ]
      .filter(Boolean)
      .join(" · ");
    const result = row.counted ? line?.text : null;
    const quiet = row.status === "pass" || row.status === "in_limits";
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
          // The limits have their own line while the reading is open.
          open ? "" : (flagged ?? limits ?? ""),
        ])}
        hint={sectionName || undefined}
        detail={result ? [result, flagged].filter(Boolean).join("\n") : asks}
        detailColor={quiet && !open ? colors.textSecondary : ink}
        done={row.counted !== null}
        active={active}
        open={open}
        first={first}
        onOpen={save && pick}
        onLayout={(event) => onStepLayout(step.id, event.nativeEvent.layout.y)}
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
            <>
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
            </>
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
  return (
    <View
      style={[styles.step, { borderTopColor: colors.hairline }]}
      onLayout={(event) => onStepLayout(step.id, event.nativeEvent.layout.y)}
    >
      <View style={styles.iconRow}>
        <Icon
          name={stepKindIcon[step.kind]}
          size={20}
          color={colors.textSecondary}
        />
        <View
          style={styles.fill}
          accessible
          accessibilityLabel={spokenText(
            words.stepA11y(row.number, step.title, step.required),
          )}
          accessibilityHint={sectionName || undefined}
        >
          <HumText
            type="body-large"
            color={colors.textPrimary}
            style={styles.strong}
          >
            {row.number}. {step.title}
          </HumText>
          {step.required && !(row.missing && showMissing) ? (
            <HumText type="meta" color={colors.textSecondary}>
              {words.required}
            </HumText>
          ) : null}
        </View>
      </View>
      {!flagged &&
      (limits || (step.kind === "reading" && step.reading_unit)) ? (
        <HumText type="meta" color={colors.textSecondary}>
          {limits ?? step.reading_unit}
        </HumText>
      ) : null}
      {line && !(showChoice && row.counted) ? (
        <Signal
          icon={line.icon}
          tone={checkpoint && row.missing ? "amber" : line.tone}
        >
          {line.text}
        </Signal>
      ) : null}
      {flagged ? (
        <HumText type="meta" color={colors.textSecondary}>
          {flagged}
        </HumText>
      ) : null}
      {showChoice ? (
        <View style={[styles.pads, stackPads && styles.padsStacked]}>
          <ResultPad
            outcome="pass"
            title={step.title}
            selected={row.status === "pass"}
            stacked={stackPads}
            onPress={
              save ? () => commit({ outcome: "pass" }, words.pass) : undefined
            }
          />
          <ResultPad
            outcome="fail"
            title={step.title}
            selected={row.status === "fail"}
            stacked={stackPads}
            onPress={
              save ? () => commit({ outcome: "fail" }, words.fail) : undefined
            }
          />
        </View>
      ) : null}
      {save && step.kind !== "pass_fail" ? (
        <>
          <TextInput
            accessibilityLabel={spokenText(
              step.kind === "reading"
                ? words.readingLabel(step.title, step.reading_unit)
                : words.noteLabel(step.title),
            )}
            value={input}
            onChangeText={(value) => {
              setInput(value);
              setError(null);
            }}
            placeholder={
              step.kind === "reading"
                ? words.readingPlaceholder
                : words.notePlaceholder
            }
            placeholderTextColor={colors.textMuted}
            keyboardType={
              step.kind === "reading"
                ? platform === "ios"
                  ? "numbers-and-punctuation"
                  : "numeric"
                : "default"
            }
            multiline={step.kind === "note"}
            selectionColor={colors.focus}
            style={[
              styles.input,
              {
                color: colors.textPrimary,
                borderColor: error ? colors.redline : colors.hairline,
                backgroundColor: colors.surface,
                fontSize: nativeType[platform].body.size,
              },
            ]}
          />
          {outside ? (
            <Signal icon="warning" tone="amber">
              {words.outsideLimits} · {outside}
            </Signal>
          ) : null}
          {input.trim() || step.required ? (
            <TextButton
              label={
                step.kind === "reading" ? words.saveReading : words.saveNote
              }
              align="start"
              onPress={saveText}
            />
          ) : null}
        </>
      ) : null}
      {error ? (
        <Signal icon="alert" tone="redline">
          {error}
        </Signal>
      ) : null}
      {row.results.map((result) => (
        <Pending key={result.id} state={pending.get(result.id)} />
      ))}
      {refused ? (
        <View style={styles.stack}>
          <HumText type="body" color={colors.textPrimary}>
            {resultText(refused.result.value, step)}
          </HumText>
          <RefusedFeedback
            refusal={refused}
            onOpen={onOpenInbox}
            hasInboxItem={hasInboxItem}
          />
        </View>
      ) : null}
      {row.after_signoff &&
      row.results.some((result) => result.sync_seq !== null) &&
      !row.late.some((item) => item.late_reason === "signed_off") ? (
        <Signal icon="history" tone="secondary">
          {words.recordedAfterSignOff}
        </Signal>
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
    </View>
  );
}

function ResultPad({
  outcome,
  title,
  selected,
  stacked,
  onPress,
}: {
  outcome: "pass" | "fail";
  title: string;
  selected: boolean;
  stacked: boolean;
  onPress?: () => void;
}) {
  const { colors } = useShell();
  const pass = outcome === "pass";
  const ink = selected
    ? pass
      ? colors.clearText
      : colors.redlineText
    : colors.textPrimary;
  return (
    <Press
      label={pass ? words.passA11y(title) : words.failA11y(title)}
      state={{ selected, disabled: !onPress }}
      onPress={
        onPress &&
        (() => {
          if (selected) return;
          void selectionAsync().catch(() => {});
          onPress();
        })
      }
      pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
      style={[
        styles.pad,
        !stacked && styles.padHalf,
        {
          borderColor: selected
            ? pass
              ? colors.clear
              : colors.redline
            : colors.hairline,
          borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <Icon name={pass ? "status-complete" : "alert"} size={20} color={ink} />
      <HumText type="body" color={ink} style={styles.padLabel}>
        {pass ? words.pass : words.fail}
      </HumText>
    </Press>
  );
}

export function RefusedFeedback({
  refusal,
  onOpen,
  hasInboxItem,
}: {
  refusal: Pick<RefusedResult, "reason" | "detail" | "change_id">;
  onOpen: (id: string) => void;
  hasInboxItem: (id: string) => boolean;
}) {
  return (
    <View style={styles.stack}>
      <Signal icon="alert" tone="redline">
        {words.refused(whyText(refusalWhy(refusal, []), null))}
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
  const { look } = useShell();
  if (!id || !available(id)) return null;
  const link = (
    <TextButton
      label={words.openInInbox}
      align="start"
      onPress={() => onOpen(id)}
    />
  );
  return look === "next" ? <Indent>{link}</Indent> : link;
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
  const { colors, look } = useShell();
  const ink = toneInk(colors, tone);
  if (look === "next")
    return (
      <StepNote icon={icon} color={ink}>
        {children}
      </StepNote>
    );
  return (
    <View style={styles.iconRow} accessibilityLiveRegion="polite">
      <Icon name={icon} size={20} color={ink} />
      <HumText type="body" color={ink} style={styles.fill}>
        {children}
      </HumText>
    </View>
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
  step: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  iconRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  pads: { flexDirection: "row", gap: spacing.sm },
  padsStacked: { flexDirection: "column" },
  padHalf: { flex: 1 },
  pad: {
    minHeight: controlHeight.native.button,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  padLabel: { fontWeight: "700", flexShrink: 1 },
  input: {
    minHeight: controlHeight.native.button,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  linked: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: controlHeight.native.button,
  },
  followUp: {
    gap: spacing.unit,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
  },
  // Lined up with the step's words, past its icon.
  nextGroupHead: { paddingBottom: spacing.sm },
  nextFollowUp: { gap: spacing.sm, paddingLeft: 36 },
  skeleton: { height: controlHeight.native.button, borderRadius: radius.lg },
});
