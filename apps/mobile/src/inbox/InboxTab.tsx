import { t } from "@hum/i18n/mobile";
import { t as partText } from "@hum/i18n/session";
import {
  auditMonoValue,
  checklistValueOf,
  codeDifference,
  conflictFieldLabel,
  correctedValue,
  correctionFor,
  dayWithYear,
  documentTextProblem,
  isApprovalHold,
  isDay,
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
  spokenText,
  WORK_ORDER_ENTRY_TABLES,
  wasNowOf,
  workOrderStatusLabels,
} from "@hum/session";
import type { Json } from "@hum/sync";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useState } from "react";
import { AccessibilityInfo, StyleSheet, TextInput, View } from "react-native";
import { CreatePreview } from "../agent-proposals/CreatePreview";
import {
  proposalsWaiting,
  waitingRequestIds,
} from "../agent-proposals/model.ts";
import { ProposalsList } from "../agent-proposals/ProposalsList";
import {
  type InboxProposals,
  proposalOfItem,
} from "../agent-proposals/phone.ts";
import { RequestProposals } from "../agent-proposals/WorkOrderProposals";
import { InfoRow, Section, WideButton } from "../asset-types/ui";
import { timeText } from "../audit/model.ts";
import { newDeviceId } from "../auth/device-id.ts";
import {
  discardOfflineDocumentNote,
  offlineNoteCopy,
  replaceRefusedDocumentNote,
} from "../documents/offline-notes.ts";
import { DocumentField } from "../documents/ui";
import { RowPill } from "../locations/LocationRow";
import { MovePicker } from "../locations/MovePicker";
import type { Tree } from "../locations/view.ts";
import { reviewedMovementFields } from "../parts/part-issue-review.ts";
import { buttonLook } from "../primitives.ts";
import {
  type PhoneRequests,
  RequestSheet,
  RequestsSection,
  requestItemId,
} from "../requests/RequestsSection";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin, touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import {
  clashTitle,
  inboxCopy as copy,
  decisionText,
  deviceLabel,
  notAppliedReason,
  notAppliedTitle,
  noun,
  settledFirstBody,
  settledFirstTitle,
} from "./copy.ts";
import {
  acceptEffectOf,
  acceptsAsNote,
  type Choice,
  correctedChecklistValue,
  type Decision,
  decisionEffect,
  type Inbox,
  type InboxItem,
  type LateItem,
  lateShownAt,
  madeAt,
  mayUndo,
  notAppliedChoices,
  type RecordRef,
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

function NoteReview({
  item,
  discardOnly,
}: {
  item: NonNullable<Inbox["documentNotes"]>[number];
  discardOnly: boolean;
}) {
  const [text, setText] = useState(item.note);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { colors } = useShell();
  async function resolve(discard: boolean) {
    setBusy(true);
    try {
      if (discard) await discardOfflineDocumentNote(item.noteId);
      else await replaceRefusedDocumentNote(item.noteId, text, newDeviceId());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: spacing.md, gap: spacing.sm }}>
      <HumText type="meta" color={colors.textSecondary}>
        {item.refusal?.reason}
      </HumText>
      <DocumentField
        label={t("mobile.documents.refusedNote", {
          version: item.versionNumber,
        })}
        value={text}
        setValue={setText}
        maxLength={MAX_DOCUMENT_NOTE}
        editable={!discardOnly && !busy}
        multiline
      />
      {failed ? (
        <HumText type="body" color={colors.textPrimary}>
          {t("mobile.documents.noteStorageFailed")}
        </HumText>
      ) : null}
      {!discardOnly ? (
        <WideButton
          label={offlineNoteCopy.editRetry}
          disabled={busy || !!documentTextProblem(text, MAX_DOCUMENT_NOTE)}
          onPress={() => void resolve(false)}
        />
      ) : null}
      <WideButton
        label={offlineNoteCopy.discard}
        tone="text"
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
  list: InboxList | null;
  onList: (list: InboxList) => void;
  /** The person's notification feed; left out where they have none. */
  feed?: PhoneNotifications | undefined;
  /** Swipe to mark read's held marks and Undo (#824 G2). */
  swipeRead?: SwipeRead | undefined;
  /** A feed row was tapped: open its record, or wait for it to arrive. */
  onTarget: (target: RowTarget) => void;
  /** Outside agents' proposals (#572); its queue is hidden where the person has none to decide. */
  proposals?: InboxProposals | undefined;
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
}: Props) {
  const now = useTicking(
    inbox.items.some(
      (i) => i.kind === "clash" && i.choice && mayUndo(i.choice, Date.now()),
    ) ||
      inbox.review.some((i) => i.decision && mayUndo(i.decision, Date.now())),
  );
  const items = inbox.items.filter((i) => shownAt(i, now));
  const review = inbox.review.filter((i) => lateShownAt(i, now));
  const show = (value: unknown) => shownValue(value, nameOf);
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
      <View style={styles.page}>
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
          onDone={() => onOpen(null)}
          onOpenOrder={(order) =>
            actions.openRecord({
              table: "work_order",
              id: order.id,
              code: order.code,
              name: order.title,
            })
          }
        />
      </View>
    );

  if (late)
    return (
      <View style={styles.page}>
        <LateSheet
          item={late}
          now={now}
          reviewer={reviewing !== undefined}
          timeZone={timeZone}
          show={show}
          actions={actions}
          onDone={() => onOpen(null)}
        />
      </View>
    );

  if (item)
    return (
      <View style={styles.page}>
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
          />
        ) : item.kind === "not_applied" ? (
          <NotAppliedSheet
            item={item}
            discardOnly={inbox.discardOnly}
            show={show}
            actions={actions}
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

  // All done (#822): the quiet line on the wash, no card or tile.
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
      {notes.length > 0 ? (
        <Section title={copy.notAppliedYours} count={notes.length}>
          {notes.map((note) => (
            <NoteReview
              key={note.noteId}
              item={note}
              discardOnly={inbox.discardOnly}
            />
          ))}
        </Section>
      ) : null}
      {items.length > 0 ? (
        <Section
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
              onOpen={() => onOpen(i.id)}
            />
          ))}
        </Section>
      ) : null}
      {review.length > 0 ? (
        <LateSection
          title={copy.reviewQueue}
          count={review.filter((i) => !i.decision).length}
        >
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
                onOpen={() => onOpen(i.id)}
              />
            ),
          )}
        </LateSection>
      ) : null}
      {inbox.sent.length > 0 ? (
        <LateSection title={copy.sentForReview} count={inbox.sent.length}>
          {inbox.sent.map((i) => (
            <LateRow
              key={i.id}
              item={i}
              reviewer={false}
              timeZone={timeZone}
              onOpen={() => onOpen(i.id)}
            />
          ))}
        </LateSection>
      ) : null}
    </PushIn>
  );
}

function LateSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  if (platform === "ios")
    return (
      <Section title={title} count={count}>
        {children}
      </Section>
    );
  return (
    <View style={[styles.lateSection, { borderColor: colors.hairlineStrong }]}>
      <View style={styles.lateSectionHeader}>
        <HumText
          type="body"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={[styles.fill, styles.lateSectionTitle]}
        >
          {title}
        </HumText>
        <HumText type="meta" mono color={colors.textSecondary}>
          {count.toLocaleString("en-US")}
        </HumText>
      </View>
      {children}
    </View>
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
  const { colors, platform } = useShell();
  const { entry } = item;
  const comparison = wasNowOf(entry);
  const first = comparison.length === 1 ? comparison[0]?.field : undefined;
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
  return (
    <Press
      label={[item.record?.code, lateName(item), line, meta, lateLabel(entry)]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <KindTile table={entry.table_name} />
      <View style={styles.rowText}>
        <RowCode code={item.record?.code ?? null} table={entry.table_name} />
        <HumText type="body-large" color={colors.textPrimary}>
          {lateName(item)}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {line}
        </HumText>
        <HumText type="meta" color={colors.textMuted}>
          {meta}
        </HumText>
        <RowPill
          icon="warning"
          pill={{ label: lateLabel(entry), tone: "amber", reason: null }}
          style={styles.latePill}
        />
      </View>
      {platform === "ios" ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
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
  const { colors, platform } = useShell();
  return (
    <View
      style={[
        styles.decided,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <View style={styles.recordName}>
        {item.record?.code ? (
          <RowCode code={item.record.code} table={item.record.table ?? null} />
        ) : null}
        <HumText
          type="meta"
          color={colors.textSecondary}
          lines={{ normal: 1, large: "wrap" }}
        >
          {lateName(item)}
        </HumText>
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
  const { colors } = useShell();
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
        : null;
  return (
    <View style={[styles.chosen, { backgroundColor: colors.surfaceSubtle }]}>
      <View style={styles.fill}>
        <HumText type="body" color={colors.textPrimary}>
          {line}
        </HumText>
        {state ? (
          <HumText type="meta" color={colors.textSecondary}>
            {state}
          </HumText>
        ) : null}
      </View>
      {mayUndo(decision, now) && decision.state !== "uploading" ? (
        <WideButton
          tone="text"
          label={copy.undo}
          onPress={() => actions.undoDecision(decision)}
        />
      ) : null}
    </View>
  );
}

function LateSheet({
  item,
  now,
  reviewer,
  timeZone,
  show,
  actions,
  onDone,
}: {
  item: LateItem;
  now: number;
  reviewer: boolean;
  timeZone: string;
  show: (value: unknown) => string;
  actions: InboxActions;
  onDone: () => void;
}) {
  const { colors } = useShell();
  const { entry, decision } = item;
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [charge, setCharge] = useState<"asset" | "centre" | null>(null);
  const [target, setTarget] = useState("");
  const [assetQuery, setAssetQuery] = useState("");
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
  useEffect(() => {
    if (rejecting && error) AccessibilityInfo.announceForAccessibility(error);
  }, [error, rejecting]);
  const decider = entry.resolved_name ?? "";
  const outcome =
    entry.pending || entry.status === "open" ? null : entry.resolution;
  const result =
    outcome === "rejected"
      ? { label: copy.rejected, icon: "ban" as const }
      : outcome === "noted"
        ? { label: copy.keptAsNote, icon: "note" as const }
        : { label: copy.accepted, icon: "check" as const };
  const rows = stock ? [] : wasNowOf(entry);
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
    : copy.rejectHelp(name, noun(entry.table_name));
  return (
    <View style={styles.sheet}>
      {!reviewer && outcome ? (
        <View
          style={[
            styles.card,
            {
              borderColor: colors.hairline,
              backgroundColor: colors.surfaceSubtle,
            },
          ]}
        >
          <View style={styles.lateOutcomeHeading}>
            <RowPill
              icon={result.icon}
              pill={{ label: result.label, tone: "slate", reason: null }}
              style={{ backgroundColor: colors.surface }}
            />
            <HumText type="meta" color={colors.textSecondary}>
              {[decider, at(entry.resolved_at)].filter(Boolean).join(" · ")}
            </HumText>
          </View>
          {outcome === "rejected" && entry.reject_reason ? (
            <HumText type="body" color={colors.textPrimary}>
              {copy.quotedReason(entry.reject_reason)}
            </HumText>
          ) : null}
        </View>
      ) : null}
      <RecordLine record={item.record} actions={actions} />
      <View style={styles.heading}>
        <RowPill
          icon="warning"
          pill={{ label: lateLabel(entry), tone: "amber", reason: null }}
          style={styles.latePill}
        />
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {entry.late_reason === "retired"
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
                          : copy.lateTitleAccess(name)}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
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
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {stock ? (
          <>
            <InfoRow
              label={partText("session.part-issue.stockRecorded")}
              value={[stock.part, stock.movement, stock.quantity]
                .filter(Boolean)
                .join(" · ")}
            />
            {isWorkOrderStatus(item.now.state) ? (
              <HumText type="meta" color={colors.textSecondary}>
                {workOrderStatusLabels[item.now.state]}
              </HumText>
            ) : null}
            {item.now.assetRetired && entry.late_reason !== "retired" ? (
              <HumText type="meta" color={colors.textSecondary}>
                {copy.lateTitleAssetRetired}
              </HumText>
            ) : null}
            {stock.charge !== null ? (
              <InfoRow label={stock.chargeLabel} value={stock.charge} />
            ) : null}
          </>
        ) : null}
        {rows.map((row) => {
          const was =
            showCurrent && field && current ? current[field] : row.was;
          const mono =
            /serial|code/i.test(row.field) ||
            typeof was === "number" ||
            typeof row.now === "number";
          return (
            <View key={row.field} style={styles.lateComparison}>
              <HumText type="meta" color={colors.textSecondary}>
                {row.field}
              </HumText>
              {!showCurrent && (was === null || was === "") ? null : (
                <>
                  <HumText type="meta" color={colors.textMuted}>
                    {showCurrent ? copy.currentLabel : copy.wasLabel}
                  </HumText>
                  <HumText type="body" mono={mono} color={colors.textSecondary}>
                    {was === undefined ? copy.newRecord : show(was)}
                  </HumText>
                </>
              )}
              <HumText type="meta" color={colors.textMuted}>
                {entry.op === "choice" ? copy.pickedLabel(name) : copy.nowLabel}
              </HumText>
              <HumText type="body" mono={mono} color={colors.textPrimary}>
                {show(row.now)}
              </HumText>
            </View>
          );
        })}
      </View>
      <Section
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
          label={picked ? copy.choiceReceived : copy.receivedByHum}
          value={at(entry.client_received_at)}
        />
      </Section>
      {!reviewer || (entry.status !== "open" && !decision) ? (
        outcome === null ? (
          <View
            style={[styles.chosen, { backgroundColor: colors.surfaceSubtle }]}
          >
            <HumText type="body" color={colors.textPrimary} style={styles.fill}>
              {copy.waitingForReview}
            </HumText>
          </View>
        ) : null
      ) : decision ? (
        <DecisionBar
          item={item}
          decision={decision}
          now={now}
          actions={actions}
        />
      ) : rejecting ? (
        <View style={styles.correct}>
          <HumText type="meta" color={colors.textSecondary}>
            {reasonLabel}
          </HumText>
          <CorrectedField
            accessibilityLabel={spokenText(reasonLabel)}
            value={reason}
            onChange={(t) => setReason(t)}
            problem={error}
            date={false}
          />
          <HumText type="meta" mono color={colors.textMuted}>
            {copy.reasonCount(
              [...reason.trim()].length,
              MAX_REJECT_REASON_LENGTH,
            )}
          </HumText>
          {isMovement && (
            <View style={styles.correct}>
              <HumText type="meta" color={colors.textSecondary}>
                {stock?.targetLabel ??
                  partText("session.part-issue.rechargeTarget")}
              </HumText>
              <WideButton
                label={partText("session.part-issue.centre")}
                tone={charge === "centre" ? "primary" : "text"}
                onPress={() => {
                  setCharge("centre");
                  setTarget("");
                }}
              />
              <WideButton
                label={partText("session.part-issue.asset")}
                tone={charge === "asset" ? "primary" : "text"}
                onPress={() => {
                  setCharge("asset");
                  setTarget("");
                }}
              />
              {charge === "centre" ? (
                <CorrectedField
                  accessibilityLabel={spokenText(
                    partText("session.part-issue.centre"),
                  )}
                  value={target}
                  onChange={setTarget}
                  date={false}
                  problem={null}
                />
              ) : charge === "asset" ? (
                <>
                  <CorrectedField
                    accessibilityLabel={spokenText(
                      partText("session.part-issue.asset"),
                    )}
                    value={assetQuery}
                    onChange={setAssetQuery}
                    date={false}
                    problem={null}
                  />
                  {actions.partRechargeAssets
                    ?.filter(
                      ({ id, name }) =>
                        id === selectedAsset?.id ||
                        name
                          .toLowerCase()
                          .includes(assetQuery.trim().toLowerCase()),
                    )
                    .map(({ id, name }) => (
                      <WideButton
                        key={id}
                        label={name}
                        tone={target === id ? "primary" : "text"}
                        onPress={() => setTarget(id)}
                      />
                    ))}
                </>
              ) : null}
            </View>
          )}
          <WideButton
            label={copy.rejectEntry}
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
          <WideButton
            tone="text"
            label={copy.cancel}
            onPress={() => setRejecting(false)}
          />
        </View>
      ) : (
        <>
          <View style={styles.choiceCard}>
            <HumText type="meta" color={colors.textSecondary}>
              {note
                ? [
                    item.now.state === "retired"
                      ? copy.staysRetired(lateName(item))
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
                    : copy.acceptHelp(name)}
            </HumText>
            <WideButton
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
          </View>
          <View style={styles.choiceCard}>
            <HumText type="meta" color={colors.textSecondary}>
              {[picked ? copy.rejectChoiceEffect : unchanged, rejectHelp]
                .filter(Boolean)
                .join(" ")}
            </HumText>
            <SecondaryButton
              label={copy.rejectWithReason}
              onPress={() => {
                setTried(false);
                setRejecting(true);
              }}
            />
          </View>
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

function shownValue(
  value: unknown,
  nameOf: (id: string) => string | undefined,
): string {
  if (value === null || value === undefined || value === "") return copy.none;
  if (typeof value === "string")
    return nameOf(value) ?? (isDay(value) ? dayWithYear(value) : value);
  // A list of people (#157): their names, in order.
  if (Array.isArray(value))
    return value.length === 0
      ? copy.none
      : value.map((v) => shownValue(v, nameOf)).join(", ");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([k, v]) => `${nameOf(k) ?? k}: ${shownValue(v, nameOf)}`)
      .join("\n");
  return String(value);
}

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
  const { colors, platform } = useShell();
  const record = item.record;
  const pill =
    item.kind === "clash" && item.choice
      ? {
          label: copy.chosenWaiting.split(" · ")[0] ?? "",
          tone: "amber" as const,
          reason: null,
        }
      : null;
  const status =
    pill?.label ?? (item.kind === "settled_first" ? null : copy.needsReview);
  const title =
    record?.name ||
    (item.kind === "not_applied" ? notAppliedTitle(item.refusal) : "");
  return (
    <Press
      label={[record?.code, title, rowLine(item, timeZone, now), status]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[
        styles.row,
        { paddingHorizontal: platform === "ios" ? spacing.lg : screenMargin },
      ]}
    >
      <KindTile table={record?.table ?? null} />
      <View style={styles.rowText}>
        <RowCode
          code={record?.code ?? null}
          table={
            record?.table ??
            (item.kind === "not_applied" ? item.refusal.change.table : null)
          }
        />
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {title}
        </HumText>
        <HumText
          type="meta"
          color={colors.textSecondary}
          lines={{ normal: 3, large: "wrap" }}
        >
          {rowLine(item, timeZone, now)}
        </HumText>
      </View>
      {pill ? (
        <RowPill pill={pill} />
      ) : (
        <View
          style={[
            styles.dot,
            {
              backgroundColor:
                item.kind === "settled_first"
                  ? colors.textMuted
                  : colors.redline,
            },
          ]}
        />
      )}
      {platform === "ios" ? (
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function KindTile({ table }: { table: string | null }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
      ]}
    >
      <Icon
        name={
          table === "document_note"
            ? "document-file"
            : table === "location"
              ? "pin"
              : "assets-tile"
        }
        size={20}
        color={colors.textSecondary}
      />
    </View>
  );
}

function RowCode({
  code,
  table,
}: {
  code: string | null;
  table: string | null;
}) {
  const { colors } = useShell();
  if (!code && table !== "asset" && table !== "location") return null;
  // A work order or asset code is the tag chip (as on web, recordCodeClass);
  // any other code stays plain mono.
  if (code && (table === "work_order" || table === "asset")) {
    return <RecordTag code={code} />;
  }
  return (
    <HumText
      type="meta"
      mono={Boolean(code)}
      color={code ? colors.textSecondary : colors.textMuted}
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
  const { colors } = useShell();
  return (
    <View style={styles.heading}>
      <RowPill
        icon={neutral ? "history" : "alert"}
        pill={{
          label: pill,
          tone: neutral ? "slate" : "redline",
          reason: null,
        }}
      />
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      {body ? (
        <HumText type="body" color={colors.textSecondary}>
          {body}
        </HumText>
      ) : null}
    </View>
  );
}

function SecondaryButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, scheme, platform, motion } = useShell();
  const look = buttonLook(colors, scheme, "secondary", "default", motion);
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.secondary,
        {
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
          borderWidth: look.borderWidth,
          borderRadius: platform === "ios" ? radius.lg : radius.pill,
          minHeight: platform === "ios" ? 50 : touchTarget.android.size,
        },
      ]}
    >
      <HumText type="body-large" color={look.color} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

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
  children?: React.ReactNode;
}) {
  const { colors } = useShell();
  const mono = auditMonoValue(field, value);
  const difference =
    mono && comparedWith ? codeDifference(value, comparedWith) : null;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairlineStrong },
      ]}
    >
      <View style={styles.cardHead}>
        <HumText
          type="body"
          color={colors.textPrimary}
          style={[styles.fill, styles.strong]}
        >
          {label}
        </HumText>
        <View style={[styles.cardTag, { borderColor: colors.hairlineStrong }]}>
          <HumText
            type="meta"
            mono
            color={colors.textPrimary}
            lines={{ normal: 1, large: 1 }}
          >
            {tag}
          </HumText>
        </View>
      </View>
      <HumText
        type="title-section"
        mono={mono}
        color={colors.textPrimary}
        style={mono ? styles.monoValue : null}
        accessibilityLabel={spokenText(difference ? value : undefined)}
      >
        {difference ? (
          <>
            {difference.before}
            <HumText
              type="title-section"
              mono
              color={colors.textPrimary}
              style={[
                styles.monoValue,
                {
                  backgroundColor: colors.focusBg,
                  textDecorationLine: "underline",
                },
              ]}
            >
              {difference.changed}
            </HumText>
            {difference.after}
          </>
        ) : (
          value
        )}
      </HumText>
      {meta.map((line) => (
        <HumText key={line} type="meta" color={colors.textMuted}>
          {line}
        </HumText>
      ))}
      {was ? (
        <View style={[styles.was, { borderTopColor: colors.hairline }]}>
          <HumText type="meta" color={colors.textSecondary}>
            {was}
          </HumText>
        </View>
      ) : null}
      {children}
    </View>
  );
}

function CorrectedField({
  accessibilityLabel,
  value,
  onChange,
  problem,
  date,
  numeric,
}: {
  accessibilityLabel?: string;
  value: string;
  onChange: (text: string) => void;
  problem: string | null;
  date: boolean;
  numeric?: boolean;
}) {
  const { colors, platform } = useShell();
  return (
    <View style={styles.field}>
      <TextInput
        accessibilityLabel={spokenText(accessibilityLabel)}
        value={value}
        onChangeText={onChange}
        placeholder={
          date
            ? t("mobile.inbox.InboxTab.CorrectedField.placeholder")
            : undefined
        }
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        keyboardType={
          numeric
            ? platform === "ios"
              ? "numbers-and-punctuation"
              : "numeric"
            : undefined
        }
        style={[
          styles.input,
          {
            borderColor: problem ? colors.redline : colors.hairlineStrong,
            backgroundColor: colors.surface,
            color: colors.textPrimary,
            minHeight: touchTarget[platform].size,
          },
        ]}
      />
      {problem ? (
        <HumText type="meta" color={colors.redlineText}>
          {problem}
        </HumText>
      ) : null}
    </View>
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
}: {
  item: Clash;
  now: number;
  deviceId: string;
  timeZone: string;
  locationTree: Tree;
  siteName: string;
  show: (value: unknown) => string;
  actions: InboxActions;
}) {
  const { colors } = useShell();
  const c = item.conflict;
  const at = (iso: string) => timeText(iso, new Date(now), timeZone);
  const made = madeAt(c.client_made_at, c.client_received_at);
  const kind = correctionFor(c.table_name, c.field);
  const [correcting, setCorrecting] = useState(false);
  const [text, setText] = useState("");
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
      />
      <ValueCard
        label={copy.alreadyInHum}
        tag={copy.server}
        field={field}
        value={show(item.now.value)}
        comparedWith={show(c.client_value)}
        meta={last ? [`${last.name ?? ""} · ${at(last.at)}`] : []}
        was={serverWas}
      />
      {item.choice ? (
        <ChosenBar
          choice={item.choice}
          now={now}
          show={show}
          item={item}
          actions={actions}
        />
      ) : (
        <>
          <SecondaryButton
            label={copy.keepDevice}
            onPress={() => actions.settle(item, "device")}
          />
          <SecondaryButton
            label={copy.keepServer}
            onPress={() => actions.settle(item, "server")}
          />
          {kind === "location" ? (
            correcting ? (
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
              <SecondaryButton
                label={copy.enterCorrected}
                onPress={() => setCorrecting(true)}
              />
            )
          ) : null}
          {kind === "text" || kind === "date" ? (
            correcting ? (
              <View style={styles.correct}>
                <CorrectedField
                  value={text}
                  onChange={(t) => {
                    setText(t);
                    setProblem(null);
                  }}
                  problem={problem}
                  date={kind === "date"}
                />
                <HumText type="meta" color={colors.textSecondary}>
                  {copy.correctedHelp}
                </HumText>
                <WideButton label={copy.saveCorrected} onPress={save} />
                <WideButton
                  tone="text"
                  label={copy.cancel}
                  onPress={() => setCorrecting(false)}
                />
              </View>
            ) : (
              <View style={styles.correct}>
                <HumText type="body" color={colors.textSecondary}>
                  {copy.neither}
                </HumText>
                <SecondaryButton
                  label={copy.enterCorrected}
                  onPress={() => {
                    setText(
                      typeof item.now.value === "string" ? item.now.value : "",
                    );
                    setCorrecting(true);
                  }}
                />
              </View>
            )
          ) : null}
        </>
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
  const { colors } = useShell();
  const waiting =
    choice.state === "saved_on_device" || choice.state === "queued";
  const kept =
    choice.keep === "device"
      ? show(item.conflict.client_value)
      : choice.keep === "server"
        ? show(item.now.value)
        : show(choice.value);
  const line = waiting
    ? copy.chosenWaiting
    : choice.state === "uploading"
      ? copy.chosenSending
      : copy.chosen(
          kept,
          choice.keep === "device" ? copy.fromDevice : copy.fromHum,
        );
  return (
    <View style={[styles.chosen, { backgroundColor: colors.surfaceSubtle }]}>
      <HumText type="body" color={colors.textPrimary} style={styles.fill}>
        {line}
      </HumText>
      {mayUndo(choice, now) && choice.state !== "uploading" ? (
        <WideButton
          tone="text"
          label={copy.undo}
          onPress={() => actions.undo(choice)}
        />
      ) : null}
    </View>
  );
}

function RecordLine({
  record,
  actions,
}: {
  record: RecordRef | null;
  actions: InboxActions;
}) {
  const { colors, fontScale } = useShell();
  if (!record) return null;
  const stacked = fontScale >= largeTextScale;
  return (
    <View style={[styles.recordLine, stacked && styles.recordLineStacked]}>
      <View style={[styles.recordName, stacked ? undefined : styles.fill]}>
        {record.code ? <RecordTag code={record.code} /> : null}
        <HumText type="body" color={colors.textSecondary}>
          {record.name}
        </HumText>
      </View>
      {record.table === "request" ? null : (
        <WideButton
          tone="text"
          label={copy.openRecord(noun(record.table))}
          onPress={() => actions.openRecord(record)}
        />
      )}
    </View>
  );
}

function Footer({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.footer}>
      <Icon name="lock" size={14} color={colors.textMuted} />
      <HumText type="meta" color={colors.textMuted} style={styles.fill}>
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
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[styles.told, { backgroundColor: colors.surfaceSubtle }]}
    >
      <HumText type="body" color={colors.textPrimary}>
        {text}
      </HumText>
    </View>
  );
}

function NotAppliedSheet({
  item,
  discardOnly,
  show,
  actions,
  onDone,
  onDiscarded,
}: {
  item: Extract<InboxItem, { kind: "not_applied" }>;
  discardOnly: boolean;
  show: (value: unknown) => string;
  actions: InboxActions;
  onDone: () => void;
  onDiscarded?: () => void;
}) {
  const { colors } = useShell();
  const { refusal } = item;
  const { change } = refusal;
  const choices = notAppliedChoices(refusal, !discardOnly);
  const movementBalance = !discardOnly ? item.movementBalance : undefined;
  const readingUnavailable =
    Boolean(change.nameplate) && refusal.detail === "nameplate_read_not_found";
  const [correcting, setCorrecting] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(change.fields).map(([k, v]) => [
        k,
        typeof v === "string" || typeof v === "number" ? String(v) : "",
      ]),
    ),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const checklistEntry = change.table === "checklist_result";
  const checklistValue = checklistEntry
    ? checklistValueOf(change.fields)
    : null;
  const entered =
    change.table === "sync_conflict" ||
    change.table === "request" ||
    change.table === "checklist_signoff"
      ? []
      : checklistEntry
        ? Object.entries(change.fields).filter(
            ([field]) =>
              field === checklistValue?.kind ||
              (field === "outcome" && checklistValue?.kind === "pass_fail"),
          )
        : Object.entries(change.fields);
  const labelOf = (field: string) =>
    checklistEntry
      ? ({
          reading: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.reading"),
          note: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.note"),
          outcome: t("mobile.inbox.InboxTab.NotAppliedSheet.labelOf.outcome"),
        }[field] ?? field)
      : conflictFieldLabel(change.table, field);

  const send = () => {
    if (!choices.correct) return;
    const fields: Record<string, Json> = {};
    for (const f of choices.fields) {
      const value = checklistEntry
        ? correctedChecklistValue(f, drafts[f] ?? "")
        : correctedValue(change.table, f, drafts[f] ?? "");
      if (!value) return setProblem(copy.correctedProblem);
      fields[f] = value.value;
    }
    actions.resend(change.change_id, fields);
    onDone();
  };

  return (
    <View style={styles.sheet}>
      <RecordLine record={item.record} actions={actions} />
      <Heading
        pill={copy.needsReview}
        title={notAppliedTitle(refusal)}
        body={
          readingUnavailable
            ? t("mobile.inbox.InboxTab.NotAppliedSheet.body")
            : notAppliedReason(refusal, item.decided)
        }
      />
      {change.table === "request" ? (
        <Section title={copy.whatYouEntered}>
          <InfoRow
            label={copy.yourDecision}
            value={decisionText(change.fields)}
            plain={discardOnly}
          />
        </Section>
      ) : null}
      {entered.length > 0 ? (
        <Section title={copy.whatYouEntered}>
          {entered.map(([field, value]) => (
            <InfoRow
              key={field}
              // Discard-only (#259, #304): plain text, never a button.
              plain={discardOnly}
              label={labelOf(field)}
              value={
                field === "outcome" && checklistEntry
                  ? value === "pass"
                    ? t("mobile.inbox.InboxTab.NotAppliedSheet.value")
                    : t("mobile.inbox.InboxTab.NotAppliedSheet.value.2")
                  : show(value)
              }
            />
          ))}
        </Section>
      ) : null}
      {movementBalance && (
        <View style={styles.correct}>
          <HumText type="body" color={colors.textSecondary}>
            {partText("session.part-issue.balanceChanged")}
          </HumText>
          <HumText type="body" color={colors.textPrimary}>
            {movementBalance.kind === "issue"
              ? `${partText("session.part-issue.onHand")} · ${movementBalance.onHand}`
              : `${partText("session.part-issue.returned")} · ${movementBalance.returned} · ${partText("session.part-issue.remaining")} · ${movementBalance.remaining}`}
          </HumText>
          <CorrectedField
            accessibilityLabel={spokenText(
              partText("session.part-issue.quantity"),
            )}
            value={drafts.quantity ?? ""}
            onChange={(quantity) => {
              setDrafts((old) => ({ ...old, quantity }));
              setProblem(null);
            }}
            problem={problem}
            date={false}
          />
          <WideButton
            label={copy.resend}
            onPress={() => {
              const fields = reviewedMovementFields(
                movementBalance,
                drafts.quantity ?? "",
              );
              if (!fields) {
                setProblem(
                  partText(
                    movementBalance.kind === "return"
                      ? "session.part-issue.returnLimit"
                      : "session.part-issue.invalid",
                  ),
                );
                return;
              }
              actions.resend(change.change_id, fields);
              onDone();
            }}
          />
        </View>
      )}
      {correcting && choices.correct ? (
        <View style={styles.correct}>
          {choices.fields.map((f) => (
            <View key={f} style={styles.field}>
              <HumText type="meta" color={colors.textSecondary}>
                {labelOf(f)}
              </HumText>
              <CorrectedField
                value={drafts[f] ?? ""}
                onChange={(t) => {
                  setDrafts((d) => ({ ...d, [f]: t }));
                  setProblem(null);
                }}
                problem={null}
                accessibilityLabel={spokenText(labelOf(f))}
                date={correctionFor(change.table, f) === "date"}
                numeric={checklistEntry && f === "reading"}
              />
            </View>
          ))}
          {problem ? (
            <HumText type="meta" color={colors.redlineText}>
              {problem}
            </HumText>
          ) : null}
          <WideButton label={copy.resend} onPress={send} />
          <WideButton
            tone="text"
            label={copy.cancel}
            onPress={() => setCorrecting(false)}
          />
        </View>
      ) : (
        <>
          {readingUnavailable ? (
            <WideButton
              label={t("mobile.inbox.InboxTab.NotAppliedSheet.label")}
              onPress={() => {
                actions.resend(change.change_id, {});
                onDone();
              }}
            />
          ) : choices.correct && !movementBalance ? (
            <View style={styles.choiceCard}>
              <HumText type="meta" color={colors.textSecondary}>
                {copy.correctHelp}
              </HumText>
              <WideButton
                label={copy.correctAndResend}
                onPress={() => setCorrecting(true)}
              />
            </View>
          ) : null}
          <View style={styles.choiceCard}>
            <HumText type="meta" color={colors.textSecondary}>
              {copy.discardHelp}
            </HumText>
            <SecondaryButton
              label={copy.discard}
              onPress={() => {
                actions.discard(change.change_id);
                onDiscarded?.();
                onDone();
              }}
            />
          </View>
        </>
      )}
      <Footer text={copy.notAppliedFooter} />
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
        <SecondaryButton
          label={copy.editField(field)}
          onPress={() => item.record && actions.openRecord(item.record)}
        />
      ) : null}
      <WideButton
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
  page: { gap: spacing.md },
  told: {
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  lateSection: {
    marginTop: spacing.sm,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
  },
  lateSectionTitle: { fontWeight: "500" },
  lateSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
  },
  lateOutcomeHeading: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  lateComparison: { gap: spacing.unit, paddingVertical: spacing.sm },
  sheet: { gap: spacing.md },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowText: { flex: 1, gap: spacing.unit / 2 },
  latePill: {
    alignSelf: "flex-start",
    minHeight: 22,
    borderRadius: radius.status,
  },
  tile: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  heading: { gap: spacing.sm, alignItems: "flex-start" },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.unit,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  cardTag: {
    minHeight: 20,
    justifyContent: "center",
    paddingHorizontal: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.tag,
  },
  monoValue: { fontSize: 24, lineHeight: 30 },
  was: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    marginTop: spacing.unit,
  },
  secondary: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  strong: { fontWeight: "600" },
  correct: { gap: spacing.sm },
  field: { gap: spacing.unit },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  chosen: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  recordLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  recordName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  recordLineStacked: { flexDirection: "column", alignItems: "stretch" },
  footer: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  choiceCard: { gap: spacing.sm },
  fill: { flex: 1 },
  decided: { gap: spacing.unit, paddingVertical: spacing.sm },
});
