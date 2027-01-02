import { t } from "@hum/i18n/mobile";
import { t as partText } from "@hum/i18n/session";
import {
  auditMonoValue,
  checklistValueOf,
  codeDifference,
  componentId,
  conflictFieldLabel,
  correctedValue,
  correctionFor,
  creditedWords,
  documentTextProblem,
  type FailedComponent,
  isApprovalHold,
  isWorkOrderStatus,
  type Keep,
  MAX_DOCUMENT_NOTE,
  MAX_REJECT_REASON_LENGTH,
  type MovementReviewDecision,
  parseConflictCommand,
  partRecharge,
  pendingStockReview,
  type Role,
  rejectReasonProblem,
  recheckWords as rw,
  spokenText,
  WORK_ORDER_ENTRY_TABLES,
} from "@hum/session";
import type { Change, Json } from "@hum/sync";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { CreatePreview } from "../agent-proposals/CreatePreview";
import {
  proposalsWaiting,
  REJECT_COUNTER_FROM,
  waitingRequestIds,
} from "../agent-proposals/model.ts";
import { ProposalsList } from "../agent-proposals/ProposalsList";
import {
  type InboxProposals,
  proposalOfItem,
} from "../agent-proposals/phone.ts";
import { RequestProposals } from "../agent-proposals/WorkOrderProposals";
import { WordsBy } from "../agents/WordsBy";
import { InfoRow, Section, Tag } from "../asset-types/ui";
import { timeText } from "../audit/model.ts";
import { newDeviceId } from "../auth/device-id.ts";
import {
  Field,
  FieldGroup,
  Note,
  PlainField,
  PrimaryButton,
  SearchField,
  SegmentedField,
  TextButton,
} from "../auth/ui";
import {
  discardOfflineDocumentNote,
  offlineNoteCopy,
  replaceRefusedDocumentNote,
} from "../documents/offline-notes.ts";
import { RowPill } from "../locations/LocationRow";
import { MovePicker } from "../locations/MovePicker";
import type { Tree } from "../locations/view.ts";
import { reviewedMovementFields } from "../parts/part-issue-review.ts";
import {
  type PhoneRequests,
  RequestSheet,
  RequestsSection,
  requestItemId,
} from "../requests/RequestsSection";
import { afterKeyboard } from "../shell/after-keyboard.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, LargeTitle, RecordTag, useShell } from "../shell/ui";
import { useFormChanged, useSentDraft } from "../sites/leave-form.ts";
import { ListRow, Notice, Panel, PanelRow } from "../work-orders/blocks";
import type { ComponentCorrection } from "../work-orders/close-out-correction.ts";
import { componentEntered } from "../work-orders/close-out-model.ts";
import { WorkSheet } from "../work-orders/FindingSheet";
import { StatusChip } from "../work-orders/StatusChip";
import {
  ChoiceCard,
  ChoiceRow,
  FieldWithButton,
  StepNote,
} from "../work-orders/step-blocks";
import type { WorkOrderNode } from "../work-orders/store.ts";
import {
  clashTitle,
  inboxCopy as copy,
  decisionText,
  deviceLabel,
  enteredRows,
  notAppliedReason,
  notAppliedRowTitle,
  notAppliedTitle,
  noun,
  settledFirstBody,
  settledFirstTitle,
  stopEntered,
  valueInWords,
} from "./copy.ts";
import { ItemButton } from "./ItemButton";
import {
  acceptEffectOf,
  acceptsAsNote,
  type Choice,
  type ChooseFrom,
  comparisonOf,
  correctedChecklistValue,
  type Decision,
  decisionEffect,
  discardedWith,
  type Inbox,
  type InboxItem,
  type LateItem,
  lateShownAt,
  madeAt,
  mayUndo,
  notAppliedChoices,
  type RecordRef,
  recordedLines,
  shownAt,
} from "./model.ts";
import {
  InboxHome,
  type InboxList,
  type PhoneNotifications,
  PushIn,
} from "./NotificationFeed";
import type { RowTarget } from "./notifications.ts";
import type { SwipeRead } from "./swipe-read.ts";

type RefusedNote = NonNullable<Inbox["documentNotes"]>[number];

/** What each refused note says now, and whether any was changed. */
function NoteReviews({
  notes,
  discardOnly,
  onChanged,
}: {
  notes: readonly RefusedNote[];
  discardOnly: boolean;
  onChanged: (changed: boolean) => void;
}) {
  const [typed, setTyped] = useState<
    Readonly<Record<string, { text: string; from: string }>>
  >({});
  useFormChanged(
    notes.some(({ noteId }) => {
      const draft = typed[noteId];
      return draft !== undefined && draft.text !== draft.from;
    }),
    onChanged,
  );
  return notes.map((note) => (
    <NoteReview
      key={note.noteId}
      item={note}
      discardOnly={discardOnly}
      text={typed[note.noteId]?.text ?? note.note}
      onText={(text) =>
        setTyped((was) => ({
          ...was,
          [note.noteId]: { from: note.note, ...was[note.noteId], text },
        }))
      }
    />
  ));
}

function NoteReview({
  item,
  discardOnly,
  text,
  onText,
}: {
  item: RefusedNote;
  discardOnly: boolean;
  text: string;
  onText: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { colors, type } = useShell();
  async function resolve(discard: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (discard) await discardOfflineDocumentNote(item.noteId);
      else await replaceRefusedDocumentNote(item.noteId, text, newDeviceId());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const label = t("mobile.documents.refusedNote", {
    version: item.versionNumber,
  });
  return (
    <View style={styles.note}>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {item.refusal?.reason}
      </HumText>
      {discardOnly ? (
        <PlainField label={label} value={text} />
      ) : (
        <Field
          label={label}
          value={text}
          onChangeText={onText}
          maxLength={MAX_DOCUMENT_NOTE}
          editable={!busy}
          multiline
        />
      )}
      {failed ? (
        <Note
          tone="redline"
          icon="alert"
          body={t("mobile.documents.noteStorageFailed")}
        />
      ) : null}
      {!discardOnly ? (
        <ItemButton
          label={offlineNoteCopy.editRetry}
          disabled={busy || !!documentTextProblem(text, MAX_DOCUMENT_NOTE)}
          onPress={() => void resolve(false)}
        />
      ) : null}
      <ItemButton
        label={offlineNoteCopy.discard}
        tone="danger"
        disabled={busy}
        onPress={() => void resolve(true)}
      />
    </View>
  );
}

type Clash = Extract<InboxItem, { kind: "clash" }>;

export interface InboxActions {
  settle: (item: Clash, keep: Keep, value?: Json) => void;
  undo: (choice: Choice) => void;
  discard: (changeId: string) => void;
  resend: (changeId: string, fields: Record<string, Json>) => void;
  /** Sends what was recorded on a refused follow-up to the job the person chose (#1701). */
  move: (changeIds: string[], workOrderId: string) => void;
  /** The jobs the person can choose for them, nearest first, as this phone holds them now. */
  jobsToChoose: (from: ChooseFrom) => readonly WorkOrderNode[];
  /** Whether a change corrects rejected work, which only the web does (#1523). */
  correctedOnWeb?: (
    change: Pick<Change, "table" | "record_id" | "fields">,
  ) => boolean;
  /** Whether a comment's record isn't available, so it can't be sent again yet (#1701). */
  held?: (change: Change) => boolean;
  /** What a refused failed component can become (#1725); null leaves Discard only. */
  componentCorrection?: (change: Change) => ComponentCorrection | null;
  /**
   * Sends the close-out again with this component, as the person agreed to:
   * `completes` is what the screen said when they chose to correct it. What
   * stopped it, `moved` when the job no longer fits that, or null when it went.
   */
  correctComponent?: (
    change: Change,
    component: FailedComponent | null,
    agreed: Pick<ComponentCorrection, "known" | "completes">,
  ) => string | { moved: true } | null;
  openRecord: (record: RecordRef) => void;
  partRechargeAssets?: readonly { id: string; name: string }[];
  /** Accepts or rejects a late entry (#77); saved on this phone, sent when it syncs. */
  decide: (item: LateItem, decision: MovementReviewDecision) => void;
  /** Withdraws a decision not yet sent, or sends its undo within the Undo time. */
  undoDecision: (decision: Decision) => void;
}

interface Props {
  inbox: Inbox;
  openId: string | null;
  onOpen: (id: string | null) => void;
  deviceId: string;
  timeZone: string;
  locationTree: Tree;
  siteName: string;
  nameOf: (id: string) => string | undefined;
  actions: InboxActions;
  /** Triage (#168): only for a person who triages requests; hidden otherwise. */
  requests?: PhoneRequests | undefined;
  held: readonly Role[];
  /** The list a *Waiting for you* row opened, or null for the tab's first screen (#409). */
  list: Exclude<InboxList, "approvals"> | null;
  onList: (list: InboxList) => void;
  /** The person's notification feed; left out where they have none. */
  feed?: PhoneNotifications | undefined;
  /** Swipe to mark read's held marks and Undo (#824 G2). */
  swipeRead?: SwipeRead | undefined;
  /** A feed row was tapped: open its record, or wait for it to arrive. */
  onTarget: (target: RowTarget) => void;
  /** Outside agents' proposals (#572); its queue is hidden where the person has none to decide. */
  proposals?: InboxProposals | undefined;
  /** Whether what is open here has something typed that isn't saved. */
  onChanged: (changed: boolean) => void;
  /** Runs what would drop it, once the person agrees. */
  leave: (onLeave: () => void) => void;
}

function useTicking(on: boolean): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return Date.now();
}

export function InboxTab({
  inbox,
  openId,
  onOpen,
  deviceId,
  timeZone,
  locationTree,
  siteName,
  nameOf,
  actions,
  requests,
  held,
  list,
  onList,
  feed,
  swipeRead,
  onTarget,
  proposals,
  onChanged,
  leave,
}: Props) {
  const now = useTicking(
    inbox.items.some(
      (i) => i.kind === "clash" && i.choice && mayUndo(i.choice, Date.now()),
    ) ||
      inbox.review.some((i) => i.decision && mayUndo(i.decision, Date.now())),
  );
  const items = inbox.items.filter((i) => shownAt(i, now));
  const review = inbox.review.filter((i) => lateShownAt(i, now));
  const show = (value: unknown) => valueInWords(value, nameOf);
  const item = items.find((i) => i.id === openId);
  const reviewing = review.find((i) => i.id === openId);
  const late = reviewing ?? inbox.sent.find((i) => i.id === openId);
  const requestRow = requests?.data.rows.find(
    (r) => requestItemId(r.request.id) === openId,
  );
  const priorityOf = (workOrderId: string) =>
    requests?.orders.find((o) => o.id === workOrderId)?.priority ?? null;
  // A Viewer's last Discard (#259, #304): say what happened, then let it go.
  const [told, setTold] = useState<string | null>(null);
  useEffect(() => {
    if (told === null) return;
    const timer = setTimeout(() => setTold(null), TOLD_MS);
    return () => clearTimeout(timer);
  }, [told]);
  const discarded = () => {
    if (
      inbox.discardOnly &&
      inbox.items.filter((i) => i.kind === "not_applied").length <= 1
    )
      setTold(copy.discardedKept);
  };
  const notice = told ? <ToldNotice text={told} /> : null;

  if (requests && requestRow)
    return (
      <View style={styles.fill}>
        <RequestSheet
          row={requestRow}
          requests={requests}
          now={now}
          agent={
            proposals ? (
              <RequestProposals
                proposals={proposals.phone}
                requestId={requestRow.request.id}
                code={requests.placeOf(requestRow.request)}
                timeZone={timeZone}
                lists={proposals.lists}
                toast={proposals.toast}
                priorityOf={priorityOf}
                onOpenMade={proposals.onOpenWorkOrder}
              />
            ) : null
          }
          onChanged={onChanged}
          onDone={() => onOpen(null)}
          onOpenOrder={(order) =>
            actions.openRecord({
              table: "work_order",
              id: order.id,
              code: order.code,
              name: order.title,
              by: order.title_by,
            })
          }
        />
      </View>
    );

  if (late)
    return (
      <View style={[styles.page, late.record?.inspection && styles.inspection]}>
        <LateSheet
          item={late}
          now={now}
          reviewer={reviewing !== undefined}
          timeZone={timeZone}
          show={show}
          actions={actions}
          onChanged={onChanged}
          leave={leave}
          onDone={() => onOpen(null)}
        />
      </View>
    );

  if (item)
    return (
      <View
        style={[
          styles.page,
          item.kind === "not_applied" &&
            item.record?.inspection &&
            styles.inspection,
        ]}
      >
        {item.kind === "clash" ? (
          <ClashSheet
            item={item}
            now={now}
            deviceId={deviceId}
            timeZone={timeZone}
            locationTree={locationTree}
            siteName={siteName}
            show={show}
            actions={actions}
            onChanged={onChanged}
            leave={leave}
          />
        ) : item.kind === "not_applied" ? (
          <NotAppliedSheet
            item={item}
            timeZone={timeZone}
            discardOnly={inbox.discardOnly}
            show={show}
            actions={actions}
            onChanged={onChanged}
            leave={leave}
            onDone={() => onOpen(null)}
            onDiscarded={discarded}
          />
        ) : (
          <SettledFirstSheet
            item={item}
            timeZone={timeZone}
            show={show}
            actions={actions}
            onDone={() => onOpen(null)}
          />
        )}
      </View>
    );

  if (list === null)
    return (
      <>
        {notice}
        <InboxHome
          sections={
            <>
              {items.length ? (
                <Section flush title={copy.needsReview} count={items.length}>
                  {items.map((i) => (
                    <InboxRow
                      key={i.id}
                      item={i}
                      now={now}
                      timeZone={timeZone}
                      onOpen={() => onOpen(i.id)}
                    />
                  ))}
                </Section>
              ) : null}
              {inbox.sent.length ? (
                <Section
                  flush
                  title={copy.sentForReview}
                  count={inbox.sent.length}
                >
                  {inbox.sent.map((i) => (
                    <LateRow
                      key={i.id}
                      item={i}
                      reviewer={false}
                      timeZone={timeZone}
                      onOpen={() => onOpen(i.id)}
                    />
                  ))}
                </Section>
              ) : null}
              {review.length || inbox.unassigned?.length ? (
                <Section
                  flush
                  title={copy.reviewQueue}
                  count={
                    review.filter((i) => !i.decision).length +
                    (inbox.unassigned?.length ?? 0)
                  }
                >
                  {inbox.unassigned?.map((r) => (
                    <TextButton
                      key={r.step}
                      label={[r.code, r.name, rw.unassigned].join(" · ")}
                      onPress={() => actions.openRecord(r)}
                    />
                  ))}
                  {review
                    .filter((i) => !i.decision)
                    .map((i) => (
                      <LateRow
                        key={i.id}
                        item={i}
                        reviewer
                        timeZone={timeZone}
                        onOpen={() => onOpen(i.id)}
                      />
                    ))}
                </Section>
              ) : null}
            </>
          }
          held={held}
          inbox={inbox}
          requests={requests?.data}
          agentProposals={
            proposals ? proposalsWaiting(proposals.queue.state) : null
          }
          timeZone={timeZone}
          feed={feed}
          swipeRead={swipeRead}
          onList={onList}
          onTarget={onTarget}
        />
      </>
    );

  if (list === "agent_proposals") {
    if (!proposals || proposals.queue.state.hidden) return null;
    const opened = proposalOfItem(openId);
    return opened ? (
      <View style={styles.page}>
        <CreatePreview
          key={opened}
          proposals={proposals.phone}
          proposalId={opened}
          timeZone={timeZone}
          lists={proposals.lists}
          toast={proposals.toast}
          onOpenWorkOrder={proposals.onOpenWorkOrder}
          onOpenRecord={proposals.onOpenRecord}
          onOpenRequest={proposals.onOpenRequest}
          priorityOf={priorityOf}
          onDone={() => onOpen(null)}
        />
      </View>
    ) : (
      <PushIn>
        <ProposalsList
          proposals={proposals.queue}
          siteName={siteName}
          onOpen={proposals.onOpen}
        />
      </PushIn>
    );
  }

  // All done (#822): the quiet line on the ground, no card or tile.
  const nothing = (
    <QuietLine text={copy.listEmpty[list]} spaceAbove={spacing.lg} />
  );

  if (list === "requests")
    return (
      <PushIn>
        {requests && requests.data.rows.length > 0 ? (
          <RequestsSection
            requests={requests}
            now={now}
            waiting={
              proposals ? waitingRequestIds(proposals.queue.state) : undefined
            }
            onOpen={onOpen}
          />
        ) : (
          nothing
        )}
      </PushIn>
    );

  const notes = inbox.documentNotes ?? [];
  if (
    notes.length === 0 &&
    items.length === 0 &&
    !inbox.unassigned?.length &&
    review.length === 0 &&
    inbox.sent.length === 0
  )
    return (
      <PushIn>
        {notice}
        {nothing}
      </PushIn>
    );

  return (
    <PushIn>
      {notice}
      <View style={styles.lists}>
        {notes.length > 0 ? (
          <Section flush title={copy.notAppliedYours} count={notes.length}>
            <NoteReviews
              notes={notes}
              discardOnly={inbox.discardOnly}
              onChanged={onChanged}
            />
          </Section>
        ) : null}
        {items.length > 0 ? (
          <Section
            flush
            title={inbox.discardOnly ? copy.notAppliedYours : copy.section}
            count={
              inbox.needsReview -
              notes.length -
              inbox.review.filter((i) => !i.decision).length
            }
          >
            {items.map((i) => (
              <InboxRow
                key={i.id}
                item={i}
                now={now}
                timeZone={timeZone}
                onOpen={() => leave(() => onOpen(i.id))}
              />
            ))}
          </Section>
        ) : null}
        {review.length > 0 || inbox.unassigned?.length ? (
          <Section
            flush
            title={copy.reviewQueue}
            count={
              review.filter((i) => !i.decision).length +
              (inbox.unassigned?.length ?? 0)
            }
          >
            {inbox.unassigned?.map((r) => (
              <TextButton
                key={r.step}
                label={[r.code, r.name, rw.unassigned].join(" · ")}
                onPress={() => actions.openRecord(r)}
              />
            ))}
            {review.map((i) =>
              i.decision ? (
                <DecidedRow
                  key={i.id}
                  item={i}
                  decision={i.decision}
                  now={now}
                  actions={actions}
                />
              ) : (
                <LateRow
                  key={i.id}
                  item={i}
                  reviewer
                  timeZone={timeZone}
                  onOpen={() => leave(() => onOpen(i.id))}
                />
              ),
            )}
          </Section>
        ) : null}
        {inbox.sent.length > 0 ? (
          <Section flush title={copy.sentForReview} count={inbox.sent.length}>
            {inbox.sent.map((i) => (
              <LateRow
                key={i.id}
                item={i}
                reviewer={false}
                timeZone={timeZone}
                onOpen={() => leave(() => onOpen(i.id))}
              />
            ))}
          </Section>
        ) : null}
      </View>
    </PushIn>
  );
}

/** `Late entry`, or `Awaiting approval` for a held count. */
function lateLabel(entry: LateItem["entry"]) {
  return isApprovalHold(entry) ? copy.awaitingApproval : copy.lateEntry;
}

function lateName(item: LateItem): string {
  const sent =
    item.entry.table_name === "document_note"
      ? item.entry.fields.title
      : item.entry.fields.name;
  return (
    item.record?.name || (typeof sent === "string" ? sent : copy.newRecord)
  );
}

function LateRow({
  item,
  reviewer,
  timeZone,
  onOpen,
}: {
  item: LateItem;
  reviewer: boolean;
  timeZone: string;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const { entry } = item;
  const comparison = comparisonOf(item);
  // A temporary fix's first row says what it is, and the rest which one.
  const first =
    comparison.length === 1 || entry.table_name === "temporary_fix_record"
      ? comparison[0]?.field
      : undefined;
  const field = !first
    ? copy.editedFields
    : entry.op === "choice"
      ? copy.valuePicked(first)
      : first;
  const what = {
    retired: copy.editToRetired,
    closed: copy.editToClosed,
    cancelled: copy.editToCancelled,
    access_ended: copy.afterAccessEnded,
    completed: copy.afterCompleted,
    signed_off: copy.resultAfterSignOff,
    count_discrepancy: copy.countDiscrepancy,
    count_timing: copy.countTiming,
    count_replayed: copy.countReplayed,
  }[entry.late_reason];
  const received = timeText(entry.client_received_at, new Date(), timeZone);
  const final = !entry.pending && entry.status === "resolved";
  const meta = reviewer
    ? [entry.client_name, received].filter(Boolean).join(" · ")
    : final
      ? copy.outcomeHere(received)
      : copy.sentOutcome(received);
  const line = [
    field,
    what,
    !reviewer && !final ? copy.waitingSupervisor : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const code = item.record?.code ?? null;
  return (
    <ListRow
      leading={<KindIcon table={entry.table_name} />}
      title={item.record?.inspection?.title ?? lateName(item)}
      by={item.record?.by}
      titleLines={2}
      under={
        hasCode(code, entry.table_name) ? (
          <RowCode code={code} table={entry.table_name} />
        ) : null
      }
      state={
        <RowPill
          pill={{ label: lateLabel(entry), tone: "amber", icon: "warning" }}
        />
      }
      label={[
        item.record?.code,
        creditedWords(lateName(item), item.record?.by),
        line,
        meta,
        lateLabel(entry),
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
    >
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {line}
      </HumText>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {meta}
      </HumText>
    </ListRow>
  );
}

/** A decided entry collapsed in the review queue: what was decided, and Undo while it shows. */
function DecidedRow({
  item,
  decision,
  now,
  actions,
}: {
  item: LateItem;
  decision: Decision;
  now: number;
  actions: InboxActions;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.decided}>
      <View style={styles.recordName}>
        {item.record?.code ? (
          <RowCode code={item.record.code} table={item.record.table ?? null} />
        ) : null}
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
          style={styles.shrink}
        >
          {lateName(item)}
        </HumText>
        <WordsBy by={item.record?.by} />
      </View>
      <DecisionBar
        item={item}
        decision={decision}
        now={now}
        actions={actions}
      />
    </View>
  );
}

function DecisionBar({
  item,
  decision,
  now,
  actions,
}: {
  item: LateItem;
  decision: Decision;
  now: number;
  actions: InboxActions;
}) {
  const effect = decisionEffect(item, decision);
  const line =
    effect.kind === "reject"
      ? copy.decidedReject(effect.reason)
      : effect.kind === "note"
        ? copy.decidedNote
        : copy.decidedAccept(item.entry.client_name ?? "");
  const state =
    decision.state === "saved_on_device" || decision.state === "queued"
      ? copy.decisionSends
      : decision.state === "uploading"
        ? copy.decisionSending
        : undefined;
  return (
    <KeptLine
      line={line}
      state={state}
      onUndo={
        mayUndo(decision, now) && decision.state !== "uploading"
          ? () => actions.undoDecision(decision)
          : undefined
      }
    />
  );
}

/** What was chosen or decided, how far it got, and its `Undo` while there is time. */
function KeptLine({
  line,
  state,
  onUndo,
}: {
  line: string;
  state?: string;
  onUndo?: () => void;
}) {
  const { colors, fontScale, type } = useShell();
  const stacked = fontScale >= largeTextScale;
  return (
    <View style={[styles.kept, stacked && styles.stacked]}>
      <View style={stacked ? undefined : styles.fill}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {line}
        </HumText>
        {state ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {state}
          </HumText>
        ) : null}
      </View>
      {onUndo ? (
        <TextButton
          align={stacked ? "start" : "row"}
          label={copy.undo}
          onPress={onUndo}
        />
      ) : null}
    </View>
  );
}

/** One line of help over the button it explains. */
function Choose({ help, children }: { help: string; children: ReactNode }) {
  const { colors, type } = useShell();
  return (
    <View style={styles.choose}>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {help}
      </HumText>
      {children}
    </View>
  );
}

/** A label and its value in the columns that `Was` and `Now` share. */
function Aligned({
  label,
  value,
  mono,
  quiet = false,
}: {
  label: string;
  value: string;
  mono: boolean;
  quiet?: boolean;
}) {
  const { colors, fontScale, type } = useShell();
  const stacked = fontScale >= largeTextScale;
  return (
    <View style={[styles.aligned, stacked && styles.stacked]}>
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textSecondary}
        style={stacked ? undefined : styles.alignedLabel}
      >
        {label}
      </HumText>
      <HumText
        type="body-large"
        text={type.fact}
        mono={mono}
        tabular
        color={quiet ? colors.textSecondary : colors.textPrimary}
        style={stacked ? undefined : styles.fill}
      >
        {value}
      </HumText>
    </View>
  );
}

function InspectionFrame({
  children,
  bar,
}: {
  children: ReactNode;
  bar: ReactNode;
}) {
  return (
    <PinnedBarScope bar={bar ? <PinnedActionBar>{bar}</PinnedActionBar> : null}>
      {(clearance) => (
        <SheetScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: (clearance ?? 0) + spacing.lg,
          }}
        >
          {children}
        </SheetScrollView>
      )}
    </PinnedBarScope>
  );
}
function LateSheet({
  item,
  now,
  reviewer,
  timeZone,
  show,
  actions,
  onChanged,
  leave,
  onDone,
}: {
  item: LateItem;
  now: number;
  reviewer: boolean;
  timeZone: string;
  show: (value: unknown) => string;
  actions: InboxActions;
  onChanged: (changed: boolean) => void;
  leave: (onLeave: () => void) => void;
  onDone: () => void;
}) {
  const { colors, platform, type } = useShell();
  const { entry, decision } = item;
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [charge, setCharge] = useState<"asset" | "centre" | null>(null);
  const [target, setTarget] = useState("");
  const [assetQuery, setAssetQuery] = useState("");
  useFormChanged(
    !decision && (reason !== "" || charge !== null || target !== ""),
    onChanged,
  );
  const isMovement = entry.table_name === "part_movement";
  const stock = isMovement ? pendingStockReview(item.now.fields) : null;
  const selectedAsset =
    charge === "asset"
      ? actions.partRechargeAssets?.find(({ id }) => id === target)
      : undefined;
  const recharge =
    isMovement && charge
      ? partRecharge(
          charge,
          charge === "asset" ? (selectedAsset?.id ?? "") : target,
        )
      : null;
  const at = (iso: string | null) => timeText(iso ?? "", new Date(), timeZone);
  const name = entry.client_name ?? "";
  const reasonLabel = copy.rejectReason(name);
  const made = madeAt(entry.client_made_at, entry.client_received_at).at;
  const problem = rejectReasonProblem(reason);
  const error = !(tried || (isMovement && reason !== ""))
    ? null
    : problem === "blank"
      ? copy.rejectProblem
      : problem === "too_long"
        ? copy.rejectTooLong
        : null;
  // Android reads the field's own live region; iOS has none, so it is told.
  useEffect(() => {
    if (platform === "ios" && rejecting && error)
      AccessibilityInfo.announceForAccessibility(error);
  }, [error, platform, rejecting]);
  const decider = entry.resolved_name ?? "";
  const outcome =
    entry.pending || entry.status === "open" ? null : entry.resolution;
  const result =
    outcome === "rejected"
      ? { label: copy.rejected, icon: "ban" as const }
      : outcome === "noted"
        ? { label: copy.keptAsNote, icon: "note" as const }
        : { label: copy.accepted, icon: "check" as const };
  const rows = stock ? [] : comparisonOf(item);
  const picked = entry.op === "choice" ? rows[0] : undefined;
  const field = Object.keys(entry.fields)[0];
  const current = item.now.fields;
  const showCurrent =
    entry.op === "choice" &&
    entry.status === "open" &&
    !!field &&
    !!current &&
    Object.hasOwn(current, field);
  const unchanged =
    rows.length === 1 &&
    rows[0] &&
    field &&
    current &&
    Object.hasOwn(current, field) &&
    current[field] != null &&
    current[field] !== ""
      ? copy.fieldStays(rows[0].field, show(current[field]))
      : null;
  const note = acceptsAsNote(item);
  const waiting = outcome === null && !decision;
  const rejectHelp = stock
    ? partText("session.part-issue.stockSettlementHelp")
    : item.record?.inspection
      ? rw.rejectEffect
      : copy.rejectHelp(name, noun(entry.table_name));
  const title =
    entry.late_reason === "retired"
      ? isMovement || WORK_ORDER_ENTRY_TABLES.includes(entry.table_name)
        ? copy.lateTitleAssetRetired
        : copy.lateTitleRetired(noun(entry.table_name))
      : entry.late_reason === "closed"
        ? copy.lateTitleLocked("closed")
        : entry.late_reason === "cancelled"
          ? copy.lateTitleLocked("cancelled")
          : entry.late_reason === "completed"
            ? copy.lateTitleCompleted(name)
            : entry.late_reason === "signed_off"
              ? copy.resultAfterSignOff
              : entry.late_reason === "count_replayed"
                ? copy.countReplayed
                : entry.late_reason === "count_timing"
                  ? copy.countTiming
                  : entry.late_reason === "count_discrepancy"
                    ? copy.countDiscrepancy
                    : copy.lateTitleAccess(name);
  const reasonLength = [...reason.trim()].length;
  const search = assetQuery.trim().toLowerCase();
  const assets =
    actions.partRechargeAssets?.filter(
      (asset) =>
        asset.id === selectedAsset?.id ||
        asset.name.toLowerCase().includes(search),
    ) ?? [];
  const body = (
    <View style={styles.sheet}>
      {!reviewer && outcome ? (
        <Panel kind="lead" style={styles.outcome}>
          <RowPill
            pill={{ label: result.label, tone: "slate", icon: result.icon }}
          />
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {[decider, at(entry.resolved_at)].filter(Boolean).join(" · ")}
          </HumText>
          {outcome === "rejected" && entry.reject_reason ? (
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
            >
              {copy.quotedReason(entry.reject_reason)}
            </HumText>
          ) : null}
        </Panel>
      ) : null}
      <RecordLine record={item.record} actions={actions} />
      {item.record?.inspection ? (
        <View>
          <HumText type="body" color={colors.textPrimary}>
            {item.record.inspection.title}
          </HumText>
          {waiting ? (
            <HumText type="body" color={colors.textSecondary}>
              {rw.heldText}
            </HumText>
          ) : null}
          {item.record.inspection.lines.map((line) => (
            <HumText key={line} type="body" color={colors.textPrimary}>
              {line}
            </HumText>
          ))}
          <TextButton
            label={rw.step(item.record.inspection.number)}
            onPress={() => item.record && actions.openRecord(item.record)}
          />
        </View>
      ) : null}
      <View style={styles.heading}>
        <RowPill
          pill={{ label: lateLabel(entry), tone: "amber", icon: "warning" }}
        />
        <LargeTitle kind="record" text={title} />
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textSecondary}
        >
          {picked
            ? copy.lateChoiceBody(
                name,
                show(picked.now),
                at(made),
                at(entry.client_received_at),
                waiting,
              )
            : isMovement
              ? partText("session.part-issue.stockArrival", {
                  name,
                  made: at(made),
                  received: at(entry.client_received_at),
                })
              : copy.lateBody(
                  name,
                  at(made),
                  at(entry.client_received_at),
                  waiting,
                )}
        </HumText>
      </View>
      {stock ? (
        <Panel>
          <InfoRow
            plain
            label={partText("session.part-issue.stockRecorded")}
            detail={[stock.part, stock.movement, stock.quantity]
              .filter(Boolean)
              .join(" · ")}
          />
          {isWorkOrderStatus(item.now.state) ? (
            <PanelRow>
              <StatusChip status={item.now.state} />
            </PanelRow>
          ) : null}
          {item.now.assetRetired && entry.late_reason !== "retired" ? (
            <PanelRow>
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {copy.lateTitleAssetRetired}
              </HumText>
            </PanelRow>
          ) : null}
          {stock.charge !== null ? (
            <InfoRow plain label={stock.chargeLabel} detail={stock.charge} />
          ) : null}
        </Panel>
      ) : null}
      {rows.length > 0 ? (
        <Panel>
          {rows.map((row) => {
            const was =
              showCurrent && field && current ? current[field] : row.was;
            const mono = /serial|code/i.test(row.field);
            return (
              <PanelRow key={row.field} style={styles.compared}>
                <HumText
                  type="body-large"
                  text={type.rowTitle}
                  color={colors.textPrimary}
                >
                  {row.field}
                </HumText>
                {!showCurrent && (was === null || was === "") ? null : (
                  <Aligned
                    label={showCurrent ? copy.currentLabel : copy.wasLabel}
                    value={was === undefined ? copy.newRecord : show(was)}
                    mono={mono}
                    quiet
                  />
                )}
                <Aligned
                  label={
                    entry.op === "choice"
                      ? copy.pickedLabel(name)
                      : copy.nowLabel
                  }
                  value={show(row.now)}
                  mono={mono}
                />
              </PanelRow>
            );
          })}
        </Panel>
      ) : null}
      <Section
        flush
        title={
          isApprovalHold(entry) ? copy.whyApprovalIsNeeded : copy.whyItsLate
        }
        foot={
          !isApprovalHold(entry)
            ? undefined
            : entry.late_reason === "access_ended"
              ? copy.guestAccessEnded
              : copy.approvalNeededExplained
        }
      >
        <InfoRow
          plain
          label={
            picked
              ? entry.client_made_offline
                ? copy.pickedOffline
                : copy.pickedOnDevice
              : entry.client_made_offline
                ? copy.recordedOffline
                : copy.recordedOnDevice
          }
          value={at(made)}
        />
        <InfoRow
          plain
          label={
            {
              retired: copy.retiredAt,
              closed: copy.closedAt,
              cancelled: copy.cancelledAt,
              access_ended: copy.accessEndedAt,
              completed: copy.completedAt,
              signed_off: copy.signedOffAt,
              count_discrepancy: copy.countDiscrepancy,
              count_timing: copy.countTiming,
              count_replayed: copy.countReplayed,
            }[entry.late_reason]
          }
          value={at(entry.late_at)}
        />
        <InfoRow
          plain
          label={picked ? copy.choiceReceived : copy.receivedByHum}
          value={at(entry.client_received_at)}
        />
      </Section>
      {!reviewer || (entry.status !== "open" && !decision) ? (
        outcome === null ? (
          <Notice color={colors.textPrimary} title={copy.waitingForReview} />
        ) : null
      ) : decision ? (
        <Panel>
          <PanelRow>
            <DecisionBar
              item={item}
              decision={decision}
              now={now}
              actions={actions}
            />
          </PanelRow>
        </Panel>
      ) : rejecting ? (
        <View style={styles.form}>
          <FieldWithButton>
            <Field
              label={reasonLabel}
              multiline
              value={reason}
              onChangeText={setReason}
              error={error ?? undefined}
              help={
                reasonLength >= REJECT_COUNTER_FROM
                  ? copy.reasonCount(reasonLength, MAX_REJECT_REASON_LENGTH)
                  : undefined
              }
            />
            {isMovement ? (
              <SegmentedField
                label={
                  stock?.targetLabel ??
                  partText("session.part-issue.rechargeTarget")
                }
                choices={[
                  {
                    value: "centre",
                    label: partText("session.part-issue.centre"),
                  },
                  {
                    value: "asset",
                    label: partText("session.part-issue.asset"),
                  },
                ]}
                value={charge}
                onChange={(next) => {
                  setCharge(next);
                  setTarget("");
                }}
              />
            ) : null}
            {isMovement && charge === "centre" ? (
              <Field
                label={partText("session.part-issue.centre")}
                value={target}
                onChangeText={setTarget}
                autoCorrect={false}
              />
            ) : isMovement && charge === "asset" ? (
              <>
                <SearchField
                  label={partText("session.part-issue.asset")}
                  value={assetQuery}
                  onChangeText={setAssetQuery}
                />
                {assets.length > 0 ? (
                  <ChoiceCard label={partText("session.part-issue.asset")}>
                    {assets.map(({ id, name }) => (
                      <ChoiceRow
                        key={id}
                        label={name}
                        chosen={target === id}
                        onPress={() => setTarget(id)}
                      />
                    ))}
                  </ChoiceCard>
                ) : null}
              </>
            ) : null}
            <ItemButton
              label={copy.rejectEntry}
              tone="danger"
              disabled={isMovement && (!!problem || !recharge)}
              onPress={() => {
                setTried(true);
                if (problem || (isMovement && !recharge)) return;
                actions.decide(item, {
                  kind: "reject",
                  reason,
                  ...(recharge && { recharge }),
                });
                // A refused stock settlement returns to this draft when sync clears the pending decision.
                if (!isMovement) onDone();
              }}
            />
          </FieldWithButton>
          <TextButton
            align="stretch"
            label={copy.cancel}
            onPress={() =>
              leave(() => {
                setRejecting(false);
                setReason("");
                setCharge(null);
                setTarget("");
                setAssetQuery("");
              })
            }
          />
        </View>
      ) : item.record?.inspection ? (
        <Section flush title={rw.decision}>
          <HumText type="body" color={colors.textPrimary}>
            {item.record.inspection.accept}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {rw.rejectEffect}
          </HumText>
        </Section>
      ) : (
        <>
          <Choose
            help={
              note
                ? [
                    item.now.state === "retired"
                      ? copy.staysRetired(
                          creditedWords(lateName(item), item.record?.by),
                        )
                      : null,
                    unchanged,
                    copy.noteHelp(name),
                  ]
                    .filter(Boolean)
                    .join(" ")
                : picked
                  ? copy.acceptChoiceHelp(name, picked.field, show(picked.now))
                  : isMovement
                    ? partText("session.part-issue.acceptStockHelp")
                    : (item.record?.inspection?.accept ?? copy.acceptHelp(name))
            }
          >
            <ItemButton
              tone="primary"
              label={
                {
                  keep_as_note: copy.keepAsNote,
                  attach_as_note: copy.acceptAndAttach,
                  reopen_then_apply: copy.acceptAndReopen,
                  attach: copy.acceptAndAttach,
                  apply: copy.accept,
                }[acceptEffectOf(item)]
              }
              onPress={() => {
                actions.decide(item, { kind: "accept" });
                onDone();
              }}
            />
          </Choose>
          <Choose
            help={[picked ? copy.rejectChoiceEffect : unchanged, rejectHelp]
              .filter(Boolean)
              .join(" ")}
          >
            <ItemButton
              label={copy.rejectWithReason}
              tone="danger"
              onPress={() => {
                setTried(false);
                setRejecting(true);
              }}
            />
          </Choose>
        </>
      )}
      <Footer
        text={
          reviewer
            ? copy.reviewFooter(name)
            : outcome
              ? copy.sentFinalFooter
              : copy.sentFooter
        }
      />
    </View>
  );
  return item.record?.inspection ? (
    <InspectionFrame
      bar={
        reviewer && entry.status === "open" && !decision && !rejecting ? (
          <>
            <ItemButton
              label={copy.rejectWithReason}
              tone="danger"
              onPress={() => {
                setTried(false);
                setRejecting(true);
              }}
            />
            <ItemButton
              label={copy.accept}
              tone="primary"
              onPress={() => {
                actions.decide(item, { kind: "accept" });
                onDone();
              }}
            />
          </>
        ) : null
      }
    >
      {body}
    </InspectionFrame>
  ) : (
    body
  );
}

/** `On Pia’s phone` inside a sentence: only its first word drops the capital. */
function isBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** A stop's times, as this phone queued them. */
const isInstant = (value: string) =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d.*Z$/.test(value);

function rowLine(item: InboxItem, timeZone: string, now: number): string {
  const at = (iso: string) => timeText(iso, new Date(now), timeZone);
  switch (item.kind) {
    case "clash": {
      const c = item.conflict;
      const field = conflictFieldLabel(c.table_name, c.field);
      return t("mobile.inbox.InboxTab.rowLine", {
        field,
        value: c.client_name ?? "",
        value2: c.server_steps.at(-1)?.name ?? copy.alreadyInHum,
        at: at(c.created_at),
      });
    }
    case "not_applied":
      return notAppliedReason(item.refusal, item.decided);
    case "settled_first":
      return settledFirstTitle(item.conflict);
  }
}

function InboxRow({
  item,
  now,
  timeZone,
  onOpen,
}: {
  item: InboxItem;
  now: number;
  timeZone: string;
  onOpen: () => void;
}) {
  const { colors, type } = useShell();
  const record = item.record;
  const chosen =
    item.kind === "clash" && item.choice
      ? (copy.chosenWaiting.split(" · ")[0] ?? "")
      : null;
  const status =
    chosen ?? (item.kind === "settled_first" ? null : copy.needsReview);
  const title =
    (item.kind === "not_applied" ? notAppliedRowTitle(item) : record?.name) ||
    "";
  const code = record?.code ?? null;
  const table =
    record?.table ??
    (item.kind === "not_applied" ? item.refusal.change.table : null);
  return (
    <ListRow
      leading={<KindIcon table={record?.table ?? null} />}
      title={title}
      by={title === record?.name ? record.by : undefined}
      titleLines={2}
      under={
        hasCode(code, table) ? <RowCode code={code} table={table} /> : null
      }
      state={
        status ? (
          <RowPill
            pill={
              chosen
                ? { label: status, tone: "amber" }
                : { label: status, tone: "redline" }
            }
          />
        ) : null
      }
      label={[
        record?.code,
        creditedWords(title, title === record?.name ? record.by : undefined),
        rowLine(item, timeZone, now),
        status,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
    >
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textSecondary}
        lines={{ normal: 3, large: "wrap" }}
      >
        {rowLine(item, timeZone, now)}
      </HumText>
    </ListRow>
  );
}

function KindIcon({ table }: { table: string | null }) {
  const { colors } = useShell();
  return (
    <Icon
      name={
        table === "document_note"
          ? "document-file"
          : table === "location"
            ? "pin"
            : "assets-tile"
      }
      size={iconSize.prominent}
      color={colors.textSecondary}
    />
  );
}

/** Whether `RowCode` has something to say: a code, or that a coded thing has none yet. */
function hasCode(code: string | null, table: string | null): boolean {
  return Boolean(code) || table === "asset" || table === "location";
}

function RowCode({
  code,
  table,
}: {
  code: string | null;
  table: string | null;
}) {
  const { colors, type } = useShell();
  if (!hasCode(code, table)) return null;
  // A work order or asset code is the tag chip (as on web, recordCodeClass);
  // any other code stays plain mono.
  if (code && (table === "work_order" || table === "asset")) {
    return <RecordTag code={code} />;
  }
  return (
    <HumText
      type="body"
      text={type.rowMeta}
      mono={Boolean(code)}
      color={colors.textSecondary}
      lines={{ normal: 1, large: 1 }}
    >
      {code || copy.noCode}
    </HumText>
  );
}

function Heading({
  pill,
  title,
  body,
  neutral = false,
}: {
  pill: string;
  title: string;
  body?: string;
  neutral?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.heading}>
      <RowPill
        pill={{
          label: pill,
          tone: neutral ? "slate" : "redline",
          icon: neutral ? "history" : "alert",
        }}
      />
      <LargeTitle kind="record" text={title} />
      {body ? (
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textSecondary}
        >
          {body}
        </HumText>
      ) : null}
    </View>
  );
}

/** One side of a clash. Both sides are drawn alike: neither is marked or preferred. */
function ValueCard({
  comparedWith,
  label,
  tag,
  field,
  value,
  meta,
  was,
  children,
}: {
  label: string;
  tag: string;
  field: string;
  comparedWith?: string;
  value: string;
  meta: string[];
  was?: string;
  /** The button that keeps this side. */
  children?: ReactNode;
}) {
  const { colors, fontScale, type } = useShell();
  // DESIGN.md "Inbox and requests to decide": the value a side holds is 22/28 600.
  const valueText = { ...type.rowTitle, fontSize: 22, lineHeight: 28 };
  const mono = auditMonoValue(field, value);
  const figure = /^[-+]?\d[\d,.]*(?:\s+[A-Za-z%/]+)?$/.test(value);
  const difference =
    (mono || figure) && comparedWith
      ? codeDifference(value, comparedWith)
      : null;
  const stacked = fontScale >= largeTextScale;
  return (
    <Panel kind="lead">
      <View style={styles.value}>
        <View style={[styles.valueHead, stacked && styles.stacked]}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
            style={stacked ? undefined : styles.fill}
          >
            {label}
          </HumText>
          <Tag label={tag} />
        </View>
        <HumText
          type="body-large"
          text={valueText}
          mono={mono}
          tabular={figure}
          color={colors.textPrimary}
          accessibilityLabel={spokenText(difference ? value : undefined)}
        >
          {difference ? (
            <>
              {difference.before}
              <HumText
                type="body-large"
                text={valueText}
                mono={mono}
                tabular={figure}
                color={colors.textPrimary}
                style={{
                  backgroundColor: colors.focusBg,
                  textDecorationLine: "underline",
                }}
              >
                {difference.changed}
              </HumText>
              {difference.after}
            </>
          ) : (
            value
          )}
        </HumText>
        {[...meta, ...(was ? [was] : [])].map((line) => (
          <HumText
            key={line}
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
          >
            {line}
          </HumText>
        ))}
      </View>
      {children}
    </Panel>
  );
}

function ClashSheet({
  item,
  now,
  deviceId,
  timeZone,
  locationTree,
  siteName,
  show,
  actions,
  onChanged,
  leave,
}: {
  item: Clash;
  now: number;
  deviceId: string;
  timeZone: string;
  locationTree: Tree;
  siteName: string;
  show: (value: unknown) => string;
  actions: InboxActions;
  onChanged: (changed: boolean) => void;
  leave: (onLeave: () => void) => void;
}) {
  const { colors, platform, type } = useShell();
  const c = item.conflict;
  const at = (iso: string) => timeText(iso, new Date(now), timeZone);
  const made = madeAt(c.client_made_at, c.client_received_at);
  const kind = correctionFor(c.table_name, c.field);
  const [correcting, setCorrecting] = useState(false);
  const [openedAt, setOpenedAt] = useState("");
  const [text, setText] = useState("");
  useFormChanged(correcting && !item.choice && text !== openedAt, onChanged);
  const [problem, setProblem] = useState<string | null>(null);
  const steps = c.server_steps;
  const last = steps.at(-1);
  const field = conflictFieldLabel(c.table_name, c.field);
  const firstValue = isBlank(c.base_value);
  const serverWas =
    steps.length > 1
      ? t("mobile.inbox.InboxTab.ClashSheet.serverWas.3", {
          show: show(c.base_value),
          join: steps
            .slice(0, -1)
            .map((s) =>
              t("mobile.inbox.InboxTab.ClashSheet.serverWas", {
                show: show(s.value),
                at: at(s.at),
              }),
            )
            .join(t("mobile.inbox.InboxTab.ClashSheet.serverWas.2")),
        })
      : firstValue
        ? undefined
        : t("mobile.inbox.InboxTab.ClashSheet.serverWas.4", {
            show: show(c.base_value),
          });
  const save = () => {
    const value = correctedValue(c.table_name, c.field, text);
    if (!value) return setProblem(copy.correctedProblem);
    actions.settle(item, "corrected", value.value);
    setCorrecting(false);
  };

  return (
    <View style={styles.sheet}>
      <RecordLine record={item.record} actions={actions} />
      <Heading
        pill={copy.needsReview}
        title={clashTitle(c)}
        body={t("mobile.inbox.InboxTab.ClashSheet.pending")}
      />
      <ValueCard
        label={deviceLabel(c, deviceId)}
        tag={copy.device}
        field={field}
        value={show(c.client_value)}
        comparedWith={show(item.now.value)}
        meta={[
          ...(c.client_device_id === deviceId && c.client_name
            ? [c.client_name]
            : []),
          t("mobile.inbox.InboxTab.ClashSheet.meta", {
            at: at(made.at),
            value: c.client_made_offline ? ` · ${copy.noSignal}` : "",
            value2: made.clockAhead ? ` · ${copy.clockAhead}` : "",
          }),
          t("mobile.inbox.InboxTab.ClashSheet.meta.2", {
            at: at(c.client_received_at),
          }),
        ]}
        was={
          firstValue
            ? undefined
            : t("mobile.inbox.InboxTab.ClashSheet.was", {
                show: show(c.base_value),
              })
        }
      >
        {item.choice ? null : (
          <ItemButton
            label={copy.keepDevice}
            onPress={() => actions.settle(item, "device")}
          />
        )}
      </ValueCard>
      <ValueCard
        label={copy.alreadyInHum}
        tag={copy.server}
        field={field}
        value={show(item.now.value)}
        comparedWith={show(c.client_value)}
        meta={last ? [`${last.name ?? ""} · ${at(last.at)}`] : []}
        was={serverWas}
      >
        {item.choice ? null : (
          <ItemButton
            label={copy.keepServer}
            onPress={() => actions.settle(item, "server")}
          />
        )}
      </ValueCard>
      {item.choice ? (
        <ChosenBar
          choice={item.choice}
          now={now}
          show={show}
          item={item}
          actions={actions}
        />
      ) : !kind ? null : !correcting ? (
        <Panel>
          <PanelRow
            label={`${copy.neither} ${copy.enterCorrected}`}
            onPress={() => {
              const now =
                typeof item.now.value === "string" ? item.now.value : "";
              setOpenedAt(now);
              setText(now);
              setProblem(null);
              setCorrecting(true);
            }}
          >
            <View style={styles.fill}>
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {copy.neither}
              </HumText>
              <HumText
                type="body-large"
                text={type.rowTitle}
                color={colors.link}
              >
                {copy.enterCorrected}
              </HumText>
            </View>
            {platform === "ios" ? (
              <Icon
                name="chevron-right"
                size={iconSize.compact}
                color={colors.textMuted}
              />
            ) : null}
          </PanelRow>
        </Panel>
      ) : kind === "location" ? (
        <MovePicker
          tree={locationTree}
          site={siteName}
          moving={c.record_id}
          onMove={(parent) => {
            actions.settle(item, "corrected", parent);
            return { ok: true, id: c.record_id };
          }}
          onMessage={() => {}}
          onCancel={() => setCorrecting(false)}
          onComplete={() => setCorrecting(false)}
        />
      ) : (
        <View style={styles.form}>
          <FieldWithButton>
            <Field
              label={field}
              value={text}
              onChangeText={(next) => {
                setText(next);
                setProblem(null);
              }}
              autoCorrect={false}
              placeholder={
                kind === "date"
                  ? t("mobile.inbox.InboxTab.CorrectedField.placeholder")
                  : undefined
              }
              error={problem ?? undefined}
              help={copy.correctedHelp}
            />
            <ItemButton
              label={copy.saveCorrected}
              tone="primary"
              onPress={save}
            />
          </FieldWithButton>
          <TextButton
            align="stretch"
            label={copy.cancel}
            onPress={() => leave(() => setCorrecting(false))}
          />
        </View>
      )}
      <Footer text={copy.clashFooter} />
    </View>
  );
}

function ChosenBar({
  choice,
  now,
  show,
  item,
  actions,
}: {
  choice: Choice;
  now: number;
  show: (value: unknown) => string;
  item: Clash;
  actions: InboxActions;
}) {
  const waiting =
    choice.state === "saved_on_device" || choice.state === "queued";
  const kept =
    choice.keep === "device"
      ? show(item.conflict.client_value)
      : choice.keep === "server"
        ? show(item.now.value)
        : show(choice.value);
  return (
    <Panel>
      <PanelRow>
        <KeptLine
          line={
            waiting
              ? copy.chosenWaiting
              : choice.state === "uploading"
                ? copy.chosenSending
                : copy.chosen(
                    kept,
                    choice.keep === "device" ? copy.fromDevice : copy.fromHum,
                  )
          }
          onUndo={
            mayUndo(choice, now) && choice.state !== "uploading"
              ? () => actions.undo(choice)
              : undefined
          }
        />
      </PanelRow>
    </Panel>
  );
}

function RecordLine({
  record,
  actions,
}: {
  record: RecordRef | null;
  actions: InboxActions;
}) {
  const { colors, fontScale, type } = useShell();
  if (!record) return null;
  const stacked = fontScale >= largeTextScale;
  return (
    <View style={[styles.recordLine, stacked && styles.stacked]}>
      <View style={[styles.recordName, stacked ? undefined : styles.fill]}>
        {record.code ? <RecordTag code={record.code} /> : null}
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textSecondary}
          style={styles.shrink}
        >
          {record.name}
        </HumText>
        <WordsBy by={record.by} />
      </View>
      {record.table === "request" ? null : (
        <TextButton
          align={stacked ? "start" : "row"}
          label={copy.openRecord(noun(record.table))}
          onPress={() => actions.openRecord(record)}
        />
      )}
    </View>
  );
}

function Footer({ text }: { text: string }) {
  const { colors, fontScale, type } = useShell();
  return (
    <View style={styles.footer}>
      <View
        style={[
          styles.footerIcon,
          { height: type.rowMeta.lineHeight * fontScale },
        ]}
      >
        <Icon name="lock" size={iconSize.compact} color={colors.textMuted} />
      </View>
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textSecondary}
        style={styles.fill}
      >
        {text}
      </HumText>
    </View>
  );
}

/** How long the phone says a Viewer's last Discard happened. */
const TOLD_MS = 4000;

/** A short message read out politely, like the web's toast (#304). */
function ToldNotice({ text }: { text: string }) {
  const { colors } = useShell();
  return <Notice color={colors.textPrimary} title={text} style={styles.told} />;
}

function NotAppliedSheet({
  item,
  timeZone,
  discardOnly,
  show,
  actions,
  onChanged,
  leave,
  onDone,
  onDiscarded,
}: {
  item: Extract<InboxItem, { kind: "not_applied" }>;
  timeZone: string;
  discardOnly: boolean;
  show: (value: unknown) => string;
  actions: InboxActions;
  onChanged: (changed: boolean) => void;
  leave: (onLeave: () => void) => void;
  onDone: () => void;
  onDiscarded?: () => void;
}) {
  const { colors, platform, type } = useShell();
  const { refusal } = item;
  const { change } = refusal;
  const correction =
    change.table === "work_order_closeout" && !discardOnly
      ? (actions.componentCorrection?.(change) ?? null)
      : null;
  const choices = notAppliedChoices(
    refusal,
    !discardOnly &&
      (change.table !== "work_order_closeout" || correction !== null),
  );
  const { move } = item;
  const followUp = change.table === "work_order";
  const movementBalance = !discardOnly ? item.movementBalance : undefined;
  const readingUnavailable =
    Boolean(change.nameplate) && refusal.detail === "nameplate_read_not_found";
  const [correcting, setCorrecting] = useState(false);
  // What the screen said a corrected component would do when it was agreed to.
  const [agreed, setAgreed] = useState(false);
  // Here, not in its form: what is picked outlives the form when the job moves.
  const [component, setComponent] = useState<ComponentDraft | null>(null);
  const [jobMoved, setJobMoved] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const chooser = useRef<HostInstance>(null);
  const [openedAt] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(change.fields).map(([k, v]) => [
        k,
        typeof v === "string" || typeof v === "number" ? String(v) : "",
      ]),
    ),
  );
  const [drafts, setDrafts] = useState(openedAt);
  const typed = useSentDraft(drafts).changed;
  const picked =
    correction !== null &&
    component !== null &&
    component.picked !== component.openedAt;
  useFormChanged(typed || picked, onChanged);
  const [problem, setProblem] = useState<{
    field: string;
    text: string;
  } | null>(null);
  const checklistEntry = change.table === "checklist_result";
  const checklistValue = checklistEntry
    ? checklistValueOf(change.fields)
    : null;
  const worded = enteredRows(refusal);
  const entered =
    item.record?.inspection ||
    worded !== null ||
    item.lines ||
    change.table === "sync_conflict" ||
    change.table === "request" ||
    change.table === "asset_downtime" ||
    change.table === "checklist_signoff" ||
    (move && !followUp)
      ? []
      : checklistEntry
        ? Object.entries(change.fields).filter(
            ([field]) =>
              field === checklistValue?.kind ||
              (field === "outcome" && checklistValue?.kind === "pass_fail"),
          )
        : Object.entries(change.fields);
  const stopRows =
    change.table === "asset_downtime"
      ? stopEntered(change.fields, timeZone, show)
      : [];
  const labelOf = (field: string) =>
    checklistEntry
      ? ({
          reading: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.reading"),
          note: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.note"),
          outcome: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.outcome"),
        }[field] ?? field)
      : conflictFieldLabel(change.table, field);

  const webOnly = actions.correctedOnWeb?.(change) ?? false;
  const held = actions.held?.(change) ?? false;
  const send = () => {
    if (!choices.correct || actions.correctedOnWeb?.(change)) return;
    if (actions.held?.(change)) return;
    const fields: Record<string, Json> = {};
    for (const f of choices.fields) {
      const value = checklistEntry
        ? correctedChecklistValue(f, drafts[f] ?? "")
        : correctedValue(change.table, f, drafts[f] ?? "");
      if (!value) return setProblem({ field: f, text: copy.correctedProblem });
      fields[f] = value.value;
    }
    actions.resend(change.change_id, fields);
    onDone();
  };

  const body = (
    <View style={styles.sheet}>
      {item.record?.inspection ? null : (
        <RecordLine record={item.record} actions={actions} />
      )}
      <Heading
        pill={item.record?.inspection ? rw.notApplied : copy.needsReview}
        title={notAppliedTitle(refusal)}
        body={
          readingUnavailable
            ? t("mobile.inbox.InboxTab.NotAppliedSheet.body")
            : notAppliedReason(refusal, item.decided)
        }
      />
      {item.record?.inspection ? (
        <View>
          <RecordLine record={item.record} actions={actions} />
          <HumText type="body" color={colors.textPrimary}>
            {rw.entered} · {item.record.inspection.submitted}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {rw.current} · {item.record.inspection.current}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {rw.privateEntry}
          </HumText>
        </View>
      ) : null}
      {change.table === "request" ? (
        <Section flush title={copy.whatYouEntered}>
          <PanelRow>
            <PlainField
              label={copy.yourDecision}
              value={decisionText(change.fields)}
            />
          </PanelRow>
        </Section>
      ) : null}
      {worded && worded.length > 0 ? (
        <Section flush title={copy.whatYouEntered}>
          {worded.map(({ label, value }) => (
            <PanelRow key={label}>
              <PlainField label={label} value={value} />
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {stopRows.length > 0 ? (
        <Section flush title={copy.whatYouEntered}>
          {stopRows.map((row) => (
            <PanelRow key={row.label}>
              <PlainField label={row.label} value={row.value} />
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {entered.length > 0 ? (
        <Section flush title={copy.whatYouEntered}>
          {entered.map(([field, value]) => (
            <PanelRow key={field}>
              <PlainField
                label={labelOf(field)}
                value={
                  field === "outcome" && checklistEntry
                    ? value === "pass"
                      ? t("mobile.inbox.InboxTab.NotAppliedSheet.value")
                      : t("mobile.inbox.InboxTab.NotAppliedSheet.value.2")
                    : show(value)
                }
              />
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {!item.record?.inspection && item.lines && item.lines.length > 0 ? (
        <Section flush title={copy.whatYouEntered}>
          {item.lines.map((line) => (
            <PanelRow key={line.field}>
              <PlainField label={line.field} value={show(line.now)} />
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {move && stopRows.length === 0 ? (
        <Section
          flush
          title={followUp ? copy.recordedOnIt : copy.whatYouEntered}
        >
          {recordedLines(move.entries).map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two photos read the same, and the lines never reorder
            <PanelRow key={i}>
              <PlainField
                label={line.field}
                value={
                  typeof line.now === "string" && isInstant(line.now)
                    ? timeText(line.now, new Date(), timeZone)
                    : show(line.now)
                }
              />
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {item.movedTo ? (
        <Notice color={colors.textPrimary} title={copy.movedTo(item.movedTo)} />
      ) : null}
      {movementBalance ? (
        <View style={styles.form}>
          <View>
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textSecondary}
            >
              {partText("session.part-issue.balanceChanged")}
            </HumText>
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
            >
              {movementBalance.kind === "issue"
                ? `${partText("session.part-issue.onHand")} · ${movementBalance.onHand}`
                : `${partText("session.part-issue.returned")} · ${movementBalance.returned} · ${partText("session.part-issue.remaining")} · ${movementBalance.remaining}`}
            </HumText>
          </View>
          <Field
            label={partText("session.part-issue.quantity")}
            value={drafts.quantity ?? ""}
            onChangeText={(quantity) => {
              setDrafts((old) => ({ ...old, quantity }));
              setProblem(null);
            }}
            autoCorrect={false}
            error={problem?.text}
          />
          <ItemButton
            tone="primary"
            label={copy.resend}
            onPress={() => {
              const fields = reviewedMovementFields(
                movementBalance,
                drafts.quantity ?? "",
              );
              if (!fields) {
                setProblem({
                  field: "quantity",
                  text: partText(
                    movementBalance.kind === "return"
                      ? "session.part-issue.returnLimit"
                      : "session.part-issue.invalid",
                  ),
                });
                return;
              }
              actions.resend(change.change_id, fields);
              onDone();
            }}
          />
        </View>
      ) : null}
      {correcting && choices.correct && correction && component ? (
        <CorrectComponent
          change={change}
          correction={correction}
          agreed={agreed}
          picked={component.picked}
          onPick={(key) => setComponent({ ...component, picked: key })}
          send={actions.correctComponent}
          onDone={() => {
            setComponent(null);
            onDone();
          }}
          onMoved={() => {
            setJobMoved(true);
            setCorrecting(false);
          }}
          onCancel={() =>
            leave(() => {
              setComponent(null);
              setCorrecting(false);
            })
          }
        />
      ) : correcting && choices.correct ? (
        <View style={styles.form}>
          <FieldGroup>
            {choices.fields.map((f) => (
              <Field
                key={f}
                label={labelOf(f)}
                value={drafts[f] ?? ""}
                onChangeText={(text) => {
                  setDrafts((d) => ({ ...d, [f]: text }));
                  setProblem(null);
                }}
                autoCorrect={false}
                placeholder={
                  correctionFor(change.table, f) === "date"
                    ? t("mobile.inbox.InboxTab.CorrectedField.placeholder")
                    : undefined
                }
                keyboardType={
                  checklistEntry && f === "reading"
                    ? platform === "ios"
                      ? "numbers-and-punctuation"
                      : "numeric"
                    : undefined
                }
                error={problem?.field === f ? problem.text : undefined}
              />
            ))}
          </FieldGroup>
          {webOnly ? (
            <Notice
              color={colors.textPrimary}
              title={t("mobile.approvals.planner")}
            />
          ) : (
            <ItemButton
              label={copy.resend}
              tone="primary"
              disabled={held}
              onPress={send}
            />
          )}
          <TextButton
            align="stretch"
            label={copy.cancel}
            onPress={() =>
              leave(() => {
                setCorrecting(false);
                setDrafts(openedAt);
                setProblem(null);
              })
            }
          />
        </View>
      ) : (
        <>
          {jobMoved ? (
            <StepNote icon="alert">
              {correction
                ? copy.correctComponentChanged
                : copy.correctComponentGone}
            </StepNote>
          ) : null}
          {readingUnavailable ? (
            <ItemButton
              tone="primary"
              label={t("mobile.inbox.InboxTab.NotAppliedSheet.label")}
              onPress={() => {
                actions.resend(change.change_id, {});
                onDone();
              }}
            />
          ) : choices.correct && webOnly ? (
            <Notice
              color={colors.textPrimary}
              title={t("mobile.approvals.planner")}
            />
          ) : choices.correct && !movementBalance ? (
            <Choose
              help={
                correction
                  ? correction.completes
                    ? copy.correctComponentCompletes
                    : correction.review
                      ? copy.correctComponentReview
                      : copy.correctComponentHelp
                  : copy.correctHelp
              }
            >
              <ItemButton
                tone="primary"
                label={copy.correctAndResend}
                disabled={held}
                onPress={() => {
                  if (correction) {
                    setAgreed(correction.completes);
                    setComponent(
                      (was) => was ?? componentDraft(change, correction),
                    );
                  }
                  setJobMoved(false);
                  setCorrecting(true);
                }}
              />
            </Choose>
          ) : null}
          {move && !discardOnly
            ? move.destinations.map((job, i) => (
                <Choose key={job.id} help={copy.moveHelp(job, followUp)}>
                  <ItemButton
                    tone={
                      i === 0 && !choices.correct && !movementBalance
                        ? "primary"
                        : "secondary"
                    }
                    label={copy.moveTo(job.code ?? job.name)}
                    onPress={() => {
                      actions.move(
                        move.entries.map((e) => e.change.change_id),
                        job.id,
                      );
                      onDone();
                    }}
                  />
                </Choose>
              ))
            : null}
          {move?.choose && !discardOnly ? (
            <Choose help={copy.chooseWorkHelp(followUp)}>
              <ItemButton
                ref={chooser}
                tone="primary"
                label={copy.chooseWork}
                onPress={() => setChoosing(true)}
              />
            </Choose>
          ) : null}
          {move && !move.choose && move.destinations.length === 0 ? (
            <Notice color={colors.textPrimary} title={copy.noMove} />
          ) : null}
          {item.record?.inspection ? null : (
            <Choose
              help={
                move
                  ? followUp
                    ? copy.discardFollowUpHelp
                    : copy.discardRecordedHelp
                  : copy.discardHelp
              }
            >
              <ItemButton
                label={copy.discard}
                tone="danger"
                onPress={() => {
                  for (const id of discardedWith(item)) actions.discard(id);
                  onDiscarded?.();
                  onDone();
                }}
              />
            </Choose>
          )}
        </>
      )}
      <Footer text={copy.notAppliedFooter} />
      {choosing && move?.choose && !discardOnly ? (
        <WorkSheet
          title={copy.moveToChosen.title}
          intro={copy.moveToChosen.intro}
          confirm={copy.moveToChosen.confirm}
          gone={copy.moveToChosen.gone}
          work={actions.jobsToChoose(move.choose)}
          onConfirm={(jobId) => {
            actions.move(
              move.entries.map((e) => e.change.change_id),
              jobId,
            );
            onDone();
            return null;
          }}
          onClose={() => {
            setChoosing(false);
            afterKeyboard(platform === "ios", () => {
              if (chooser.current)
                AccessibilityInfo.sendAccessibilityEvent(
                  chooser.current,
                  "focus",
                );
            });
          }}
        />
      ) : null}
    </View>
  );
  const inspection = item.record?.inspection;
  return inspection ? (
    <InspectionFrame
      bar={
        <>
          <ItemButton
            label={copy.discard}
            tone="danger"
            onPress={() => {
              for (const id of discardedWith(item)) actions.discard(id);
              onDiscarded?.();
              onDone();
            }}
          />{" "}
          <PrimaryButton
            label={rw.step(inspection.number)}
            onPress={() => item.record && actions.openRecord(item.record)}
          />
        </>
      }
    >
      {body}
    </InspectionFrame>
  ) : (
    body
  );
}

const LEFT_OUT = "left-out";

/** The component picked for a refused close-out, and what was picked as it opened. */
interface ComponentDraft {
  openedAt: string | null;
  picked: string | null;
}

/** What was entered starts chosen only when Hum would take it now. */
function componentDraft(
  change: Change,
  { options }: ComponentCorrection,
): ComponentDraft {
  const entered = componentEntered(change);
  const key =
    options.find((o) => entered && o.key === componentId(entered))?.key ?? null;
  return { openedAt: key, picked: key };
}

/**
 * Another failed component, or none, for a close-out Hum refused (#1725).
 * When sending would no longer do what was agreed to, nothing goes and the
 * person sees what it does now before choosing again.
 */
function CorrectComponent({
  change,
  correction,
  agreed,
  picked,
  onPick,
  send,
  onDone,
  onMoved,
  onCancel,
}: {
  change: Change;
  correction: ComponentCorrection;
  agreed: boolean;
  picked: string | null;
  onPick: (key: string) => void;
  send: InboxActions["correctComponent"];
  onDone: () => void;
  onMoved: () => void;
  onCancel: () => void;
}) {
  const { colors, type } = useShell();
  const { options, intro, known } = correction;
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (key: string) => {
    onPick(key);
    setProblem(null);
  };
  const label = conflictFieldLabel(change.table, "component");
  const resend = () => {
    if (correction.completes !== agreed) return onMoved();
    const option = options.find((o) => o.key === picked);
    if (!option && picked !== LEFT_OUT)
      return setProblem(copy.componentNotPicked);
    const stopped =
      send?.(change, option?.value ?? null, { known, completes: agreed }) ??
      null;
    if (stopped === null) onDone();
    else if (typeof stopped === "string") setProblem(stopped);
    else onMoved();
  };
  return (
    <View style={styles.form}>
      <View>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        {intro ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {intro}
          </HumText>
        ) : null}
      </View>
      <ChoiceCard label={label} invalid={problem !== null}>
        {options.map((option) => (
          <ChoiceRow
            key={option.key}
            label={option.name}
            detail={option.hint}
            chosen={picked === option.key}
            onPress={() => pick(option.key)}
          />
        ))}
        <ChoiceRow
          label={copy.leaveComponentOut}
          chosen={picked === LEFT_OUT}
          onPress={() => pick(LEFT_OUT)}
        />
      </ChoiceCard>
      {problem ? <StepNote icon="alert">{problem}</StepNote> : null}
      <ItemButton label={copy.resend} tone="primary" onPress={resend} />
      <TextButton align="stretch" label={copy.cancel} onPress={onCancel} />
    </View>
  );
}

function SettledFirstSheet({
  item,
  timeZone,
  show,
  actions,
  onDone,
}: {
  item: Extract<InboxItem, { kind: "settled_first" }>;
  timeZone: string;
  show: (value: unknown) => string;
  actions: InboxActions;
  onDone: () => void;
}) {
  const c = item.conflict;
  const at = (iso: string) => timeText(iso, new Date(), timeZone);
  const attempt = parseConflictCommand(item.attempt.change.fields);
  const keep = attempt?.kind === "settle" ? attempt.keep : "device";
  const choiceLabel =
    keep === "device"
      ? copy.keepDevice
      : keep === "server"
        ? copy.keepServer
        : copy.enterCorrected;
  const attemptValue =
    keep === "device"
      ? show(c?.client_value)
      : keep === "corrected" && attempt?.kind === "settle"
        ? show(attempt.value)
        : show(c?.server_value);
  const field = c ? conflictFieldLabel(c.table_name, c.field) : "";
  return (
    <View style={styles.sheet}>
      <RecordLine record={item.record} actions={actions} />
      <Heading
        neutral
        pill={copy.settledFirstPill}
        title={settledFirstTitle(c)}
        body={settledFirstBody(c, choiceLabel, attemptValue)}
      />
      <ValueCard
        label={copy.kept}
        tag={c?.resolution === "device" ? copy.device : copy.server}
        field={field}
        value={show(c?.resolved_value)}
        meta={[
          [
            c?.resolved_name,
            c?.resolved_device === "web" ? "web" : "phone",
            c?.resolved_at ? at(c.resolved_at) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        ]}
      />
      <ValueCard
        label={copy.notApplied}
        tag={choiceLabel}
        field={field}
        value={attemptValue}
        meta={[
          t("mobile.inbox.InboxTab.SettledFirstSheet.meta", {
            at: at(item.attempt.change.made_at),
            value: item.attempt.change.made_offline
              ? ` · ${copy.noSignal}`
              : "",
          }),
        ]}
      />
      {item.record ? (
        <ItemButton
          label={copy.editField(field)}
          onPress={() => item.record && actions.openRecord(item.record)}
        />
      ) : null}
      <ItemButton
        tone="primary"
        label={copy.ok}
        onPress={() => {
          actions.discard(item.attempt.change.change_id);
          onDone();
        }}
      />
      <Footer text={copy.settledFirstFooter} />
    </View>
  );
}

const styles = StyleSheet.create({
  inspection: { flex: 1 },
  page: { gap: spacing.md },
  told: { marginBottom: spacing.sm },
  lists: { gap: spacing.lg },
  outcome: { gap: spacing.unit },
  compared: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.unit,
  },
  aligned: { flexDirection: "row", alignItems: "baseline", gap: spacing.md },
  alignedLabel: { width: 88 },
  sheet: { gap: spacing.lg },
  heading: { gap: spacing.sm, alignItems: "flex-start" },
  value: { gap: spacing.unit },
  valueHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  form: { gap: spacing.md },
  note: { padding: phoneSizes.panel.padding, gap: spacing.md },
  kept: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  recordLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  recordName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  footer: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  footerIcon: { justifyContent: "center" },
  choose: { gap: spacing.sm },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  decided: {
    gap: spacing.unit,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
});
