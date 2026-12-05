import {
  type Action,
  draftChanges,
  draftOf,
  draftProblems,
  emptyDraft,
  historyOf,
  hoursText,
  isLocked,
  latestEvent,
  moveFrom,
  type NewWorkOrder,
  nextStatus,
  searchWorkOrders,
  shownAt,
  stepperOf,
  subTypesFor,
  type WorkOrderChanges,
  type WorkOrderDraft,
  type WorkOrderEvent,
  type WorkOrderMove,
  type WorkOrderStatus,
  type WorkSubType,
  withWorkType,
  workOrderLists,
  workOrderStatusLabels,
  workTypeLabels,
  workTypeLine,
  workTypes,
} from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { Children, isValidElement, type ReactNode, useState } from "react";
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { type LateOnRecord, ReviewBanner } from "../inbox/ReviewBanner";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset, useSafeWidth, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { screenBarPillLayout, screenMargin } from "../shell/layout.ts";
import { BarPill } from "../shell/parts";
import { syncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { BarButton } from "../sites/ui";
import { workOrderCopy as words } from "./copy.ts";
import {
  clockTime,
  dayTime,
  type MoveRow,
  mayReopen,
  moveRows,
  newWorkOrderOf,
  refusalWhy,
  stepTime,
  syncWord,
} from "./model.ts";
import type { WorkOrderNode, WorkOrderResult } from "./store.ts";

export interface WorkAssetRef {
  id: string;
  name: string;
  code: string | null;
  location_id: string;
  parent_id: string | null;
  state: string;
}

export interface PhoneWorkOrders {
  orders: readonly WorkOrderNode[];
  subTypes: readonly WorkSubType[];
  eventsOf: (id: string) => WorkOrderEvent[];
  assets: readonly WorkAssetRef[];
  places: readonly {
    id: string;
    name: string;
    code: string | null;
    path: string;
  }[];
  siteName: string;
  timeZone: string;
  may: (action: Action) => boolean;
  create: (input: NewWorkOrder) => WorkOrderResult;
  edit: (id: string, changes: WorkOrderChanges) => WorkOrderResult;
  move: (id: string, move: WorkOrderMove) => WorkOrderResult;
  discard: (order: WorkOrderNode) => void;
  review: (
    table: string,
    id: string,
  ) => { fields: string[]; itemId: string | null } | null;
  late: (table: string, id: string) => LateOnRecord | null;
  audit: AuditAccess | null;
  revision: number;
}

export type WorkOrderOpen = { kind: "page"; id: string } | { kind: "new" };

const codeOf = (w: { code: string | null }) => w.code ?? words.codeOnUpload;

function placeOf(data: PhoneWorkOrders, w: WorkOrderNode): string {
  const asset = w.asset_id
    ? data.assets.find((a) => a.id === w.asset_id)
    : undefined;
  if (asset) return [asset.code, asset.name].filter(Boolean).join(" · ");
  return data.places.find((p) => p.id === w.location_id)?.name ?? words.none;
}

function StatusChip({ status }: { status: WorkOrderStatus }) {
  const { colors } = useShell();
  const cobalt = status === "in_progress";
  const lock = status === "cancelled" || status === "closed";
  return (
    <View
      style={[
        styles.pill,
        cobalt
          ? { backgroundColor: colors.focusBg, borderColor: "transparent" }
          : { borderColor: colors.hairlineStrong },
      ]}
    >
      {status === "complete" ? (
        <Icon name="check" size={12} color={colors.textPrimary} />
      ) : lock ? (
        <Icon name="lock" size={12} color={colors.textSecondary} />
      ) : null}
      <HumText
        type="meta"
        color={cobalt ? colors.focus : colors.textPrimary}
        style={styles.strong}
      >
        {workOrderStatusLabels[status]}
      </HumText>
    </View>
  );
}

/**
 * The work order page's bar (DESIGN.md 144-45): back, the shell's sync pill,
 * the order's own state and `Edit`. Like the asset page's bar it places the
 * pill itself, so it is one of the shell bars `test/sync-pill.test.ts` lists.
 */
function WorkOrderBar({
  code,
  order,
  onBack,
  onEdit,
}: {
  code: string;
  order: WorkOrderNode;
  onBack: () => void;
  onEdit: (() => void) | undefined;
}) {
  const { colors, platform, fontScale } = useShell();
  const status = useShellStatus();
  const safeWidth = useSafeWidth();
  const ios = platform === "ios";
  const layout = screenBarPillLayout({
    platform,
    fontScale,
    windowWidth: safeWidth,
    action: onEdit ? words.edit : "",
    trailing: false,
    pillLabel: syncPill(status.sync).label,
  });
  return (
    <View style={styles.nav}>
      <Press label={words.back} onPress={onBack} style={styles.navButton}>
        <Icon
          name={ios ? "chevron-left" : "arrow-left"}
          size={22}
          color={ios ? colors.focus : colors.textPrimary}
        />
        {ios ? (
          <HumText type="body-large" color={colors.focus}>
            {words.back}
          </HumText>
        ) : (
          <HumText type="body-large" color={colors.textPrimary} mono>
            {code}
          </HumText>
        )}
      </Press>
      <View style={styles.fill} />
      <BarPill fit={layout.pill} />
      <SyncWord order={order} />
      {onEdit ? (
        <BarButton label={words.edit} align="end" onPress={onEdit} />
      ) : null}
    </View>
  );
}

function SyncWord({ order }: { order: WorkOrderNode }) {
  const { colors } = useShell();
  const word = syncWord(order.sync);
  if (!word) return null;
  return (
    <HumText
      type="meta"
      color={
        order.sync === "needs_review" ? colors.redlineText : colors.amberText
      }
    >
      {word}
    </HumText>
  );
}

export function WorkOrdersList({
  data,
  onOpen,
}: {
  data: PhoneWorkOrders;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const [view, setView] = useState<"open" | "closed">("open");
  const [query, setQuery] = useState("");
  const lists = workOrderLists(data.orders);
  const rows = searchWorkOrders(
    view === "open" ? lists.open : lists.closed,
    query,
  );
  return (
    <View style={styles.stack}>
      <TextInput
        accessibilityLabel={words.search}
        placeholder={words.search}
        placeholderTextColor={colors.textMuted}
        value={query}
        onChangeText={setQuery}
        selectionColor={colors.focus}
        style={[
          styles.input,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: colors.hairline,
          },
        ]}
      />
      <View style={styles.chips} accessibilityLabel={words.views}>
        {(["open", "closed"] as const).map((v) => (
          <Press
            key={v}
            label={
              v === "open"
                ? words.open(lists.open.length)
                : words.closedAndCancelled(lists.closed.length)
            }
            state={{ selected: view === v }}
            onPress={() => setView(v)}
            style={[
              styles.chip,
              {
                borderColor: view === v ? colors.focus : colors.hairline,
                backgroundColor: view === v ? colors.focusBg : colors.surface,
              },
            ]}
          >
            <HumText
              type="body"
              color={view === v ? colors.focus : colors.textPrimary}
            >
              {v === "open"
                ? words.open(lists.open.length)
                : words.closedAndCancelled(lists.closed.length)}
            </HumText>
          </Press>
        ))}
      </View>
      {rows.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="check" size={24} color={colors.textMuted} />
          <HumText type="body-large" color={colors.textPrimary}>
            {query.trim()
              ? words.noMatches(query.trim())
              : view === "open"
                ? words.noOpenTitle
                : words.noClosedTitle}
          </HumText>
          {query.trim() ? null : (
            <HumText type="body" color={colors.textSecondary}>
              {view === "open"
                ? words.noOpenBody(data.siteName)
                : words.noClosedBody}
            </HumText>
          )}
        </View>
      ) : (
        <Group>
          {rows.map((w) => (
            <Press
              key={w.id}
              label={`${codeOf(w)}, ${w.title}, ${workOrderStatusLabels[w.status]}`}
              onPress={() => onOpen(w.id)}
              style={styles.row}
            >
              <View style={styles.fill}>
                <HumText type="meta" mono color={colors.textSecondary}>
                  {codeOf(w)}
                </HumText>
                <HumText type="body-large" color={colors.textPrimary}>
                  {w.title}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {placeOf(data, w)}
                </HumText>
              </View>
              <View style={styles.rowEnd}>
                <StatusChip status={w.status} />
                <SyncWord order={w} />
              </View>
            </Press>
          ))}
        </Group>
      )}
    </View>
  );
}

export function WorkOrderScreens({
  data,
  open,
  onOpen,
  onClose,
  onMessage,
  onSettle,
}: {
  data: PhoneWorkOrders;
  open: WorkOrderOpen;
  onOpen: (open: WorkOrderOpen | null) => void;
  onClose: () => void;
  onMessage: (text: string) => void;
  onSettle: (itemId: string) => void;
}) {
  if (open.kind === "new")
    return (
      <WorkOrderForm
        data={data}
        order={null}
        onCancel={onClose}
        onSaved={(id) => {
          onMessage(words.createdToast);
          onOpen({ kind: "page", id });
        }}
      />
    );
  const order = data.orders.find((w) => w.id === open.id);
  if (!order) return null;
  return (
    <WorkOrderPage
      data={data}
      order={order}
      onClose={onClose}
      onMessage={onMessage}
      onSettle={onSettle}
    />
  );
}

type Step =
  | { kind: "page" }
  | { kind: "sheet" }
  | { kind: "reason"; move: "back" | "cancel" | "reopen"; to: WorkOrderStatus }
  | { kind: "edit" }
  | { kind: "activity" };

function WorkOrderPage({
  data,
  order,
  onClose,
  onMessage,
  onSettle,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode;
  onClose: () => void;
  onMessage: (text: string) => void;
  onSettle: (itemId: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const [step, setStep] = useState<Step>({ kind: "page" });
  const back = () =>
    step.kind === "page" ? onClose() : setStep({ kind: "page" });
  useBack(back);
  const events = data.eventsOf(order.id);
  const rows = moveRows(order.status, data.may);
  const reopenable =
    order.status === "closed" && mayReopen(order.status, data.may);
  const editable = !isLocked(order.status) && data.may("editWorkOrders");
  const code = codeOf(order);
  const metaLine = `${code} · ${workTypeLine(order, data.subTypes)}`;
  const activity = useRecordActivity(
    data.audit,
    "work_order",
    order.version > 0 ? order.id : "",
  );

  const queue = (move: WorkOrderMove, done: string) => {
    const result = data.move(order.id, move);
    if (result.ok) {
      setStep({ kind: "page" });
      onMessage(done);
    }
    return result;
  };
  const pick = (row: MoveRow) => {
    if (row.kind === "close") {
      setStep({ kind: "page" });
      Alert.alert(words.closeTitle(code), words.closeBody, [
        { text: words.cancel, style: "cancel" },
        {
          text: words.closeWorkOrder,
          onPress: () =>
            queue(moveFrom(order.status, "close"), words.closed(code)),
        },
      ]);
      return;
    }
    if (row.kind === "back" || row.kind === "cancel") {
      setStep({ kind: "reason", move: row.kind, to: row.to });
      return;
    }
    queue(moveFrom(order.status, row.kind), words.moved(code, row.to));
  };

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={back}
    >
      <View
        style={[
          styles.fill,
          { backgroundColor: colors.canvas, paddingTop: topInset },
        ]}
      >
        <WorkOrderBar
          code={code}
          order={order}
          onBack={step.kind === "activity" ? back : onClose}
          onEdit={editable ? () => setStep({ kind: "edit" }) : undefined}
        />
        <ScrollView
          style={styles.fill}
          contentContainerStyle={[
            styles.body,
            { paddingBottom: spacing["3xl"] },
          ]}
        >
          {step.kind === "activity" && data.audit ? (
            <ActivityPanel
              activity={activity}
              access={data.audit}
              name={order.title}
              code={order.code}
            />
          ) : (
            <>
              <View style={styles.titleBlock}>
                <HumText type="meta" mono color={colors.textSecondary}>
                  {metaLine}
                </HumText>
                <HumText
                  type="large-title"
                  color={colors.textPrimary}
                  accessibilityRole="header"
                  style={styles.title}
                >
                  {order.title}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {placeOf(data, order)}
                </HumText>
              </View>
              {order.sync === "saved_on_device" ? (
                <HumText type="body" color={colors.amberText}>
                  {words.noSignal}
                </HumText>
              ) : null}
              {order.refusal ? (
                <RefusedCard
                  order={order}
                  timeZone={data.timeZone}
                  onDiscard={() => data.discard(order)}
                />
              ) : null}
              <ReviewBanner
                table="work_order"
                review={data.review("work_order", order.id)}
                late={data.late("work_order", order.id)}
                onSettle={onSettle}
              />
              <StatusCard
                order={order}
                events={events}
                timeZone={data.timeZone}
              />
              <Group title={words.plan}>
                <Fact
                  label={order.asset_id ? words.asset : words.location}
                  value={placeOf(data, order)}
                />
                <Fact
                  label={words.estimatedDuration}
                  value={
                    order.estimated_hours === null
                      ? words.none
                      : hoursText(order.estimated_hours)
                  }
                />
                <Fact
                  label={words.problem}
                  value={order.description ?? words.none}
                />
              </Group>
            </>
          )}
        </ScrollView>
        {step.kind === "activity" ? null : (
          <View
            style={[
              styles.footer,
              fontScale >= 1.5 && styles.footerStacked,
              {
                paddingBottom: bottomInset + spacing.md,
                borderTopColor: colors.hairline,
                backgroundColor: colors.canvas,
              },
            ]}
          >
            {data.audit && order.version > 0 ? (
              <TextButton
                label={activityTabLabel(activity)}
                onPress={() => setStep({ kind: "activity" })}
              />
            ) : null}
            {reopenable ? (
              <View style={styles.fill}>
                <PrimaryButton
                  label={words.reopenAction}
                  onPress={() =>
                    setStep({
                      kind: "reason",
                      move: "reopen",
                      to: "in_progress",
                    })
                  }
                />
              </View>
            ) : rows.length > 0 ? (
              <View style={styles.fill}>
                <PrimaryButton
                  label={words.changeStatus}
                  onPress={() => setStep({ kind: "sheet" })}
                />
              </View>
            ) : null}
          </View>
        )}
      </View>
      {step.kind === "sheet" ? (
        <MoveSheet
          order={order}
          rows={rows}
          timeZone={data.timeZone}
          onPick={pick}
          onClose={back}
        />
      ) : null}
      {step.kind === "reason" ? (
        <ReasonScreen
          code={code}
          move={step.move}
          to={step.to}
          onCancel={back}
          onSubmit={(reason) =>
            queue(
              moveFrom(order.status, step.move, reason),
              step.move === "cancel"
                ? words.cancelled(code)
                : step.move === "reopen"
                  ? words.reopened(code)
                  : words.moved(code, step.to),
            )
          }
        />
      ) : null}
      {step.kind === "edit" ? (
        <WorkOrderForm
          data={data}
          order={order}
          onCancel={back}
          onSaved={() => {
            setStep({ kind: "page" });
            onMessage(words.savedToast(code));
          }}
        />
      ) : null}
    </Modal>
  );
}

function RefusedCard({
  order,
  timeZone,
  onDiscard,
}: {
  order: WorkOrderNode;
  timeZone: string;
  onDiscard: () => void;
}) {
  const { colors } = useShell();
  const refusal = order.refusal;
  if (!refusal) return null;
  const why = words.why[refusalWhy(refusal)];
  const time = clockTime(refusal.made_at, timeZone);
  const to = refusal.move
    ? (nextStatus(refusal.move.from, refusal.move.kind)?.to ?? null)
    : null;
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.card,
        { backgroundColor: colors.redlineBg, borderColor: colors.redline },
      ]}
    >
      <HumText
        type="body-large"
        color={colors.redlineText}
        style={styles.strong}
      >
        {words.refusedTitle}
      </HumText>
      <HumText type="body" color={colors.textPrimary}>
        {to
          ? words.refusedMove(codeOf(order), to, time, why)
          : words.refusedEdit(codeOf(order), time, why)}
      </HumText>
      <TextButton label={words.discard} align="start" onPress={onDiscard} />
    </View>
  );
}

function StatusCard({
  order,
  events,
  timeZone,
}: {
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  timeZone: string;
}) {
  const { colors } = useShell();
  const cancelled = order.status === "cancelled";
  const last = latestEvent(events);
  const cancel = cancelled && last?.kind === "cancelled" ? last : null;
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <View style={styles.statusRow}>
        <HumText type="meta" color={colors.textSecondary}>
          {words.status}
        </HumText>
        <StatusChip status={order.status} />
      </View>
      <HumText type="body" color={colors.textSecondary}>
        {cancel
          ? words.cancelledBy(
              dayTime(shownAt(cancel), timeZone),
              [cancel.actor_name, cancel.role].filter(Boolean).join(", "),
            )
          : `${words.since(dayTime(order.status_since, timeZone))}${order.status === "closed" ? ` · ${words.locked}` : ""}`}
      </HumText>
      {cancel?.reason ? (
        <HumText type="body-large" color={colors.textPrimary}>
          {words.quoted(cancel.reason)}
        </HumText>
      ) : null}
      {cancelled ? (
        <>
          <HumText type="body" color={colors.textSecondary}>
            {words.cancelledNote}
          </HumText>
          <HumText type="meta" mono color={colors.textMuted}>
            {historyOf(events)
              .map(
                (e) =>
                  `${workOrderStatusLabels[e.to_status]} ${stepTime(shownAt(e), timeZone)}`,
              )
              .join(" · ")}
          </HumText>
        </>
      ) : (
        <View accessibilityLabel={words.history} style={styles.history}>
          {stepperOf(order.status, events).map((s) => {
            const made = events.find(
              (e) => e.to_status === s.status && e.made_offline,
            );
            return (
              <View key={s.status} style={styles.historyRow}>
                <View
                  style={[
                    styles.dot,
                    s.state === "done" && {
                      backgroundColor: colors.textPrimary,
                    },
                    s.state === "current" && {
                      borderColor: colors.focus,
                      borderWidth: 2,
                    },
                    s.state !== "done" && {
                      borderColor: colors.hairlineStrong,
                    },
                  ]}
                />
                <HumText
                  type="body"
                  color={
                    s.state === "future" ? colors.textMuted : colors.textPrimary
                  }
                  style={[styles.fill, s.state !== "future" && styles.strong]}
                >
                  {workOrderStatusLabels[s.status]}
                </HumText>
                {made && s.state !== "future" ? (
                  <HumText type="meta" mono color={colors.textMuted}>
                    {words.madeOffline}
                  </HumText>
                ) : null}
                <HumText type="meta" mono color={colors.textSecondary}>
                  {s.at ? stepTime(s.at, timeZone) : words.notReached}
                </HumText>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function MoveSheet({
  order,
  rows,
  timeZone,
  onPick,
  onClose,
}: {
  order: WorkOrderNode;
  rows: readonly MoveRow[];
  timeZone: string;
  onPick: (row: MoveRow) => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const code = codeOf(order);
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Press label={words.cancel} onPress={onClose} style={styles.scrim}>
        <View />
      </Press>
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: ios ? colors.canvas : colors.surface,
            paddingBottom: bottomInset + spacing.md,
          },
        ]}
      >
        {ios ? null : (
          <View
            style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
          />
        )}
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.strong}
        >
          {ios ? words.moveHeader(code, order.status) : words.moveTitle}
        </HumText>
        {ios ? null : (
          <HumText type="meta" mono color={colors.textSecondary}>
            {words.moveMeta(
              code,
              order.status,
              clockTime(order.status_since, timeZone),
            )}
          </HumText>
        )}
        <Group>
          {rows.map((row) => (
            <Press
              key={row.kind}
              label={`${row.label}. ${row.effect}`}
              onPress={() => onPick(row)}
              style={styles.row}
            >
              <View style={styles.fill}>
                <HumText
                  type="body-large"
                  color={
                    row.kind === "cancel"
                      ? colors.redlineText
                      : colors.textPrimary
                  }
                  style={styles.strong}
                >
                  {row.label}
                </HumText>
                <HumText type="body" color={colors.textSecondary}>
                  {row.effect}
                </HumText>
              </View>
              {row.kind === "cancel" ? null : (
                <Icon name="chevron-right" size={16} color={colors.textMuted} />
              )}
            </Press>
          ))}
        </Group>
        {ios ? (
          <TextButton label={words.cancel} onPress={onClose} />
        ) : (
          <HumText type="body" color={colors.textSecondary}>
            {words.sheetFooter}
          </HumText>
        )}
      </View>
    </Modal>
  );
}

function ReasonScreen({
  code,
  move,
  to,
  onCancel,
  onSubmit,
}: {
  code: string;
  move: "back" | "cancel" | "reopen";
  to: WorkOrderStatus;
  onCancel: () => void;
  onSubmit: (reason: string) => WorkOrderResult;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const text = {
    back: {
      title: words.backTitle(code, to),
      intro: words.backIntro,
      label: words.reason,
      act: words.moveBack,
      keep: words.cancel,
    },
    cancel: {
      title: words.cancelTitle(code),
      intro: `${words.cancelIntro} ${words.cancelledForGood}`,
      label: words.cancelReason,
      act: words.cancelWorkOrder,
      keep: words.keepWorkOrder,
    },
    reopen: {
      title: words.reopenTitle(code),
      intro: words.reopenIntro,
      label: words.reason,
      act: words.reopenWorkOrder,
      keep: words.keepClosed,
    },
  }[move];
  const submit = () => {
    const result = onSubmit(reason);
    if (!result.ok)
      setProblem(
        result.problem === "too_long"
          ? words.reasonLong
          : move === "cancel"
            ? words.cancelReasonBlank(code)
            : words.reasonBlank,
      );
  };
  return (
    <Modal
      animationType="slide"
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={onCancel}
    >
      <View
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: platform === "ios" ? spacing.md : topInset,
          },
        ]}
      >
        <View style={styles.nav}>
          <Press label={text.keep} onPress={onCancel} style={styles.navButton}>
            <Icon name="close" size={22} color={colors.textPrimary} />
          </Press>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={[styles.fill, styles.strong]}
          >
            {text.title}
          </HumText>
        </View>
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <HumText type="body" color={colors.textSecondary}>
            {text.intro}
          </HumText>
          <Input
            label={text.label}
            value={reason}
            onChange={setReason}
            multiline
            error={problem}
          />
        </ScrollView>
        <View
          style={[
            styles.formFooter,
            { paddingBottom: bottomInset + spacing.md },
          ]}
        >
          <PrimaryButton label={text.act} onPress={submit} />
          <TextButton label={text.keep} tone="neutral" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

function WorkOrderForm({
  data,
  order,
  onCancel,
  onSaved,
}: {
  data: PhoneWorkOrders;
  order: WorkOrderNode | null;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const editing = order !== null;
  const [draft, setDraft] = useState<WorkOrderDraft>(() =>
    order ? draftOf(order) : emptyDraft(),
  );
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<WorkOrderDraft>) =>
    setDraft((was) => ({ ...was, ...patch }));
  const problems = tried ? draftProblems(draft, editing) : {};
  const subs = subTypesFor(data.subTypes, draft.work_type);
  const save = () => {
    setTried(true);
    if (Object.keys(draftProblems(draft, editing)).length > 0) return;
    if (order) {
      const result = data.edit(order.id, draftChanges(draft, order));
      if (result.ok) onSaved(order.id);
      return;
    }
    const input = newWorkOrderOf(draft, data.assets);
    if (!input) return;
    const result = data.create(input);
    if (result.ok) onSaved(result.id);
  };
  const title = order ? words.editTitle(codeOf(order)) : words.newTitle;
  const act = editing ? words.save : words.create;
  return (
    <Modal
      animationType="slide"
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={onCancel}
    >
      <View
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: ios ? spacing.md : topInset,
          },
        ]}
      >
        <View style={styles.nav}>
          {ios ? (
            <BarButton label={words.cancel} onPress={onCancel} />
          ) : (
            <Press
              label={words.close}
              onPress={onCancel}
              style={styles.navButton}
            >
              <Icon name="close" size={22} color={colors.textPrimary} />
            </Press>
          )}
          <HumText
            type="body-large"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={[styles.fill, styles.strong, ios && styles.centred]}
          >
            {title}
          </HumText>
          <BarButton label={act} strong align="end" onPress={save} />
        </View>
        <ScrollView
          contentContainerStyle={[
            styles.body,
            { paddingBottom: bottomInset + spacing["3xl"] },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {editing ? null : (
            <>
              <HumText type="body" color={colors.textSecondary}>
                {words.workIsOn}
              </HumText>
              <View style={styles.chips}>
                {(["asset", "location"] as const).map((on) => (
                  <Press
                    key={on}
                    label={on === "asset" ? words.anAsset : words.aLocation}
                    state={{ selected: draft.on === on }}
                    onPress={() => set({ on })}
                    style={[
                      styles.chip,
                      {
                        borderColor:
                          draft.on === on ? colors.focus : colors.hairline,
                        backgroundColor:
                          draft.on === on ? colors.focusBg : colors.surface,
                      },
                    ]}
                  >
                    <HumText
                      type="body"
                      color={
                        draft.on === on ? colors.focus : colors.textPrimary
                      }
                    >
                      {on === "asset" ? words.anAsset : words.aLocation}
                    </HumText>
                  </Press>
                ))}
              </View>
              {draft.on === "asset" ? (
                <Choice
                  label={words.asset}
                  value={draft.asset_id}
                  placeholder={words.chooseAsset}
                  error={problems.place ? words.pickAsset : null}
                  options={data.assets
                    .filter((a) => a.state !== "retired")
                    .map((a) => ({
                      value: a.id,
                      label: a.name,
                      sub: a.code ?? undefined,
                    }))}
                  onChange={(asset_id) => set({ asset_id })}
                />
              ) : (
                <>
                  <HumText type="body" color={colors.textSecondary}>
                    {words.locationNote}
                  </HumText>
                  <Choice
                    label={words.location}
                    value={draft.location_id}
                    placeholder={words.chooseLocation}
                    error={problems.place ? words.pickLocation : null}
                    options={data.places.map((p) => ({
                      value: p.id,
                      label: p.name,
                      sub: p.path || undefined,
                    }))}
                    onChange={(location_id) => set({ location_id })}
                  />
                </>
              )}
            </>
          )}
          <Choice
            label={words.workType}
            value={draft.work_type}
            options={workTypes.map((t) => ({
              value: t,
              label: workTypeLabels[t],
            }))}
            onChange={(t) =>
              setDraft((was) => withWorkType(was, t, data.subTypes))
            }
          />
          {subs.length > 0 ? (
            <Choice
              label={words.subType}
              value={draft.sub_type_id}
              options={[
                { value: null, label: words.noSubType },
                ...subs.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(sub_type_id) => set({ sub_type_id })}
            />
          ) : null}
          <Input
            label={words.title}
            value={draft.title}
            onChange={(title) => set({ title })}
            error={
              problems.title ? words.problems[`title_${problems.title}`] : null
            }
          />
          <Input
            label={words.hoursLabel}
            help={words.hoursHelp}
            value={draft.hours}
            keyboard="decimal-pad"
            onChange={(hours) => set({ hours })}
            error={
              problems.hours ? words.problems.estimated_hours_not_hours : null
            }
          />
          <Input
            label={words.problemOptional}
            value={draft.description}
            multiline
            onChange={(description) => set({ description })}
            error={
              problems.description ? words.problems.description_too_long : null
            }
          />
          <HumText type="body" color={colors.textSecondary}>
            {editing ? words.editFooter : words.formFooter}
          </HumText>
        </ScrollView>
      </View>
    </Modal>
  );
}

export function AssetWorkSection({
  open,
  history,
  childAssets,
  onOpen,
}: {
  open: readonly WorkOrderNode[];
  history: readonly WorkOrderNode[];
  childAssets: number;
  onOpen: (id: string) => void;
}) {
  const { colors } = useShell();
  const rows = (list: readonly WorkOrderNode[]) =>
    list.map((w) => (
      <Press
        key={w.id}
        label={`${codeOf(w)}, ${w.title}`}
        onPress={() => onOpen(w.id)}
        style={styles.row}
      >
        <View style={styles.fill}>
          <HumText
            type="meta"
            mono
            color={
              w.status === "cancelled" ? colors.textMuted : colors.textSecondary
            }
          >
            {codeOf(w)}
          </HumText>
          <HumText
            type="body-large"
            color={
              w.status === "cancelled" ? colors.textMuted : colors.textPrimary
            }
          >
            {w.title}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {workTypeLabels[w.work_type]}
          </HumText>
        </View>
        <StatusChip status={w.status} />
      </Press>
    ));
  const note = childAssets > 0 ? words.includesChildren(childAssets) : null;
  return (
    <>
      <Group title={words.openWork(open.length)} note={note}>
        {open.length > 0 ? rows(open) : <Empty text={words.noOpenWork} />}
      </Group>
      <Group title={words.workHistory(history.length)} note={note}>
        {history.length > 0 ? (
          rows(history)
        ) : (
          <Empty text={words.noWorkHistory} />
        )}
      </Group>
    </>
  );
}

function Empty({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.row}>
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
    </View>
  );
}

function Group({
  title,
  note,
  children,
}: {
  title?: string;
  note?: string | null;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {title ? (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityRole="header"
        >
          {title}
        </HumText>
      ) : null}
      {note ? (
        <HumText type="meta" color={colors.textMuted}>
          {note}
        </HumText>
      ) : null}
      <View
        style={[
          styles.groupBox,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        {items.map((child, i) => (
          <View key={child.key}>
            {i > 0 ? (
              <View
                style={[styles.divider, { backgroundColor: colors.hairline }]}
              />
            ) : null}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.row}>
      <View style={styles.fill}>
        <HumText type="body" color={colors.textSecondary}>
          {label}
        </HumText>
        <HumText type="body-large" color={colors.textPrimary}>
          {value}
        </HumText>
      </View>
    </View>
  );
}

function Input({
  label,
  help,
  error,
  value,
  onChange,
  multiline,
  keyboard,
}: {
  label: string;
  help?: string;
  error?: string | null;
  value: string;
  onChange: (text: string) => void;
  multiline?: boolean;
  keyboard?: "decimal-pad";
}) {
  const { colors } = useShell();
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={keyboard}
        selectionColor={colors.focus}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.textPrimary,
            backgroundColor: colors.surface,
            borderColor: error ? colors.redline : colors.hairline,
          },
        ]}
      />
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : help ? (
        <HumText type="body" color={colors.textSecondary}>
          {help}
        </HumText>
      ) : null}
    </View>
  );
}

function Choice<T extends string | null>({
  label,
  value,
  placeholder,
  error,
  options,
  onChange,
}: {
  label: string;
  value: T;
  placeholder?: string;
  error?: string | null;
  options: readonly { value: T; label: string; sub?: string }[];
  onChange: (value: T) => void;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <View style={styles.field}>
      <HumText type="body" color={colors.textSecondary}>
        {label}
      </HumText>
      <Press
        label={`${label}: ${chosen?.label ?? placeholder ?? ""}`}
        onPress={() => setOpen(!open)}
        style={[
          styles.input,
          styles.inline,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.redline : colors.hairline,
          },
        ]}
      >
        <View style={styles.fill}>
          <HumText
            type="body-large"
            color={chosen ? colors.textPrimary : colors.textMuted}
          >
            {chosen?.label ?? placeholder ?? ""}
          </HumText>
          {chosen?.sub ? (
            <HumText type="meta" mono color={colors.textSecondary}>
              {chosen.sub}
            </HumText>
          ) : null}
        </View>
        <Icon name="chevron-up-down" size={18} color={colors.textSecondary} />
      </Press>
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : null}
      {open ? (
        <View
          style={[
            styles.groupBox,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {options.map((o, i) => (
            <View key={o.value ?? "none"}>
              {i > 0 ? (
                <View
                  style={[styles.divider, { backgroundColor: colors.hairline }]}
                />
              ) : null}
              <Press
                label={o.label}
                state={{ selected: o.value === value }}
                onPress={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                style={styles.row}
              >
                <View style={styles.fill}>
                  <HumText type="body-large" color={colors.textPrimary}>
                    {o.label}
                  </HumText>
                  {o.sub ? (
                    <HumText type="meta" mono color={colors.textSecondary}>
                      {o.sub}
                    </HumText>
                  ) : null}
                </View>
                {o.value === value ? (
                  <Icon name="check" size={16} color={colors.focus} />
                ) : null}
              </Press>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.md },
  strong: { fontWeight: "600" },
  centred: { textAlign: "center" },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: screenMargin,
    paddingBottom: spacing.sm,
  },
  navButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minWidth: 44,
    minHeight: 44,
  },
  body: { padding: screenMargin, gap: spacing.lg },
  titleBlock: { gap: spacing.unit },
  title: { fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["3xl"],
  },
  group: { gap: spacing.sm },
  groupBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowEnd: { alignItems: "flex-end", gap: spacing.unit },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 24,
    paddingHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
  },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  history: { gap: spacing.sm, marginTop: spacing.unit },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerStacked: { flexDirection: "column-reverse", alignItems: "stretch" },
  scrim: { flex: 1, backgroundColor: shadows.scrim },
  sheet: {
    gap: spacing.md,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.md,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    alignSelf: "center",
    width: 32,
    height: 4,
    borderRadius: radius.pill,
  },
  formFooter: { paddingHorizontal: screenMargin, gap: spacing.sm },
  field: { gap: spacing.unit },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  input: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: 17,
  },
  multiline: { minHeight: 88, textAlignVertical: "top" },
});
