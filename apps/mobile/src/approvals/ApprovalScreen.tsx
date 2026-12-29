import { t } from "@hum/i18n/mobile";
import {
  type ApprovalItem,
  type ApprovalQueueItem,
  creditedWords,
  estimatedCostText,
  labourEstimateText,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  roleName,
  spokenText,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccessibilityInfo,
  Clipboard,
  FlatList,
  findNodeHandle,
  ScrollView,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { FormSheet, InfoRow, OptionSheet } from "../asset-types/ui";
import { timeText } from "../audit/model.ts";
import { Field, SegmentedField } from "../auth/ui";
import { ItemButton } from "../inbox/ItemButton";
import { ageText } from "../inbox/notifications.ts";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar } from "../shell/pinned-bar";
import { useSheetMotion } from "../shell/sheet-motion";
import { SkeletonBars } from "../shell/states";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { useTapGuard } from "../shell/use-tap-guard.ts";
import { useFormChanged } from "../sites/leave-form.ts";
import { ListRow, Panel } from "../work-orders/blocks";
import type { PhoneFix } from "../work-orders/similar-fixes.ts";
import { ChoiceRow } from "../work-orders/step-blocks";
import { ApprovalBrief, ApprovalSimilar } from "./ApprovalEvidence";
import {
  approvalChange,
  approvalEnd,
  decisionText,
  matchedText,
  readinessText,
  reassignmentText,
} from "./copy.ts";
import { type Action, type ApprovalState, canAnswer } from "./store.ts";
import type { PhoneApprovals } from "./useApprovals.ts";

type Summary = ApprovalItem | ApprovalQueueItem;
function asked(row: Summary) {
  const who = row.asked_by;
  switch (who.kind) {
    case "person":
      return t("mobile.approvals.asked", { name: who.name });
    case "pm":
      return t("mobile.approvals.pm", { name: who.name });
    case "agent":
      return t("mobile.approvals.raised", { name: who.name });
    case "hum":
      return t("mobile.approvals.hum");
  }
}
function waiting(row: Summary, barred = false) {
  const who = row.waits_for;
  if (!who || who.kind === "nobody") return t("mobile.approvals.nobody");
  const name =
    who.kind === "role"
      ? barred
        ? t("mobile.approvals.another", { role: roleName(who.role) })
        : t("mobile.approvals.role", { role: roleName(who.role) })
      : who.name;
  return row.backup && (who.kind !== "person" || row.backup.id !== who.id)
    ? t("mobile.approvals.or", { name, backup: row.backup.name })
    : name;
}
const started = (row: Summary) =>
  row.started === "emergency"
    ? t("mobile.approvals.emergency")
    : row.started
      ? t("mobile.approvals.started")
      : null;
function Line({
  children,
  heading = false,
  amber = false,
}: {
  children: ReactNode;
  heading?: boolean;
  amber?: boolean;
}) {
  const { colors } = useShell();
  return (
    <HumText
      type={heading ? "title-section" : "body"}
      accessibilityRole={heading ? "header" : undefined}
      color={amber ? colors.amberText : colors.textPrimary}
    >
      {children}
    </HumText>
  );
}
function Pair({ children }: { children: ReactNode }) {
  const { fontScale } = useShell();
  return (
    <View style={fontScale >= largeTextScale ? styles.stack : styles.row}>
      {children}
    </View>
  );
}
function Draft({ text }: { text: string }) {
  return text ? (
    <Panel style={styles.card}>
      <Line heading>{t("mobile.approvals.typed")}</Line>
      <Line>{text}</Line>
      <ItemButton
        label={t("mobile.approvals.copy")}
        onPress={() => Clipboard.setString(text)}
      />
    </Panel>
  ) : null;
}
function Loading() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return show ? (
    <SkeletonBars shape="lines" label={t("mobile.approvals.title")} />
  ) : null;
}

interface Props {
  phone?: PhoneApprovals | null;
  id: string | null;
  zone: string;
  siteName: string;
  onChanged: (dirty: boolean) => void;
  leave: (move: () => void) => void;
  onOpen: (id: string | null) => void;
  onDone: (message: string) => void;
  confirmation?: ReactNode;
  onOrder: (id: string, code: string) => void;
  /** The name of an asset's type, if this phone knows it. */
  typeName?: (asset: string) => string | undefined;
  /** Similar work from this phone's own records, read as it is drawn. */
  heldSimilar?: (item: ApprovalItem) => PhoneFix[] | null;
}
export function ApprovalScreen(props: Props) {
  return props.phone ? (
    <ConnectedScreen {...props} phone={props.phone} />
  ) : (
    <Line>{t("mobile.approvals.denied")}</Line>
  );
}
type LivePhone = { store: PhoneApprovals["store"]; state: ApprovalState };
function ConnectedScreen({
  phone,
  id,
  zone,
  siteName,
  onOpen,
  onChanged,
  leave,
  onDone,
  confirmation,
  onOrder,
  typeName,
  heldSimilar,
}: Props & { phone: PhoneApprovals }) {
  const { platform } = useShell();
  const { store } = phone;
  const state = useSyncExternalStore(store.subscribe, store.state);
  useFormChanged(!!state.reason, onChanged);
  useEffect(() => {
    if (!id) void store.queue(undefined, true);
  }, [store, id]);
  const { queue, online, failed } = state;
  function open(next: string | null) {
    store.open(next);
    onOpen(next);
  }
  if (id) {
    if (state.id !== id) return <Line>{t("mobile.approvals.denied")}</Line>;
    return (
      <Detail
        key={id}
        phone={{ store, state }}
        zone={zone}
        siteName={siteName}
        open={(next) => leave(() => open(next))}
        afterDecision={open}
        onOrder={onOrder}
        onDone={onDone}
        confirmation={confirmation}
        typeName={typeName}
        heldSimilar={heldSimilar}
      />
    );
  }
  return (
    <FlatList
      style={styles.fill}
      contentContainerStyle={styles.page}
      data={queue?.items ?? []}
      keyExtractor={(row) => row.approval_id}
      ListHeaderComponent={
        <View style={styles.stack}>
          {platform === "ios" ? (
            <LargeTitle text={t("mobile.approvals.title")} kind="root" />
          ) : null}
          {!online && !state.denied ? (
            <Line>{t("mobile.approvals.noSignal")}</Line>
          ) : null}
          {state.denied ? (
            <Line>{t("mobile.approvals.denied")}</Line>
          ) : failed ? (
            <ItemButton
              label={t("mobile.approvals.retry")}
              onPress={() => void store.queue(undefined, true)}
            />
          ) : null}
          {queue?.may_see_everyone && online ? (
            <SegmentedField
              label={t("mobile.approvals.waitingFor")}
              choices={[
                { value: "me", label: t("mobile.approvals.me") },
                { value: "everyone", label: t("mobile.approvals.everyone") },
              ]}
              value={queue.scope}
              onChange={(scope: "me" | "everyone") =>
                void store.queue(scope, true)
              }
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        queue ? (
          <Line>
            {queue.scope === "me"
              ? t("mobile.approvals.empty")
              : t("mobile.approvals.allEmpty")}
          </Line>
        ) : online && !failed ? (
          <Loading />
        ) : undefined
      }
      renderItem={({ item: row }) => {
        const cost =
          row.estimated_cost === null
            ? t("mobile.approvals.noEstimate")
            : estimatedCostText(row.currency, row.estimated_cost);
        const meta = [
          row.asset?.name,
          ageText(row.asked_at, Date.now()),
          asked(row),
          started(row),
          queue?.scope === "everyone"
            ? row.waits_for.kind === "nobody"
              ? t("mobile.approvals.nobody")
              : t("mobile.approvals.wait", { name: waiting(row) })
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Panel>
            <ListRow
              title={row.work_order.title}
              by={row.work_order.title_by}
              label={[
                creditedWords(row.work_order.title, row.work_order.title_by),
                meta,
                cost,
              ].join(", ")}
              onPress={() => open(row.approval_id)}
            >
              <Line>{meta}</Line>
              <Line>{cost}</Line>
            </ListRow>
          </Panel>
        );
      }}
    />
  );
}

function Facts({
  item,
  zone,
  admin,
}: {
  item: ApprovalItem;
  zone: string;
  admin: boolean;
}) {
  const match = matchedText(item);
  const { facts, asked: named } = item;
  return (
    <>
      <Panel style={styles.card}>
        <InfoRow
          plain
          label={t("mobile.approvals.cost")}
          value={
            facts.estimated_cost === null
              ? t("mobile.approvals.none")
              : estimatedCostText(item.currency, facts.estimated_cost)
          }
        />
        <InfoRow
          plain
          label={t("mobile.approvals.machine")}
          detail={
            [item.asset?.code, item.asset?.name, item.location?.name]
              .filter(Boolean)
              .join(" · ") || t("mobile.approvals.none")
          }
        />
        <Line>
          {asked(item)} · {timeText(item.asked_at, new Date(), zone)}
        </Line>
        <InfoRow
          plain
          label={t("mobile.approvals.rule")}
          detail={item.rule.name}
        />
        <InfoRow
          plain
          label={t("mobile.approvals.labour")}
          detail={labourEstimateText(facts.labour_hours)}
        />
        <InfoRow
          plain
          label={t("mobile.approvals.finish")}
          value={timeText(facts.finish_by, new Date(), zone)}
        />
      </Panel>
      <Panel style={styles.card}>
        <Line heading>{t("mobile.approvals.why")}</Line>
        <Line>{facts.description || t("mobile.approvals.none")}</Line>
        <WordsBy by={facts.description_by} />
        <Line>
          {[
            asked(item),
            workTypeLabels[facts.work_type],
            t("mobile.approvals.priority", { number: facts.priority }),
            urgencyLabels[facts.urgency],
          ].join(" · ")}
        </Line>
      </Panel>
      <Panel style={styles.card}>
        <Line heading>
          {admin && !item.waits_for_me
            ? t("mobile.approvals.about")
            : t("mobile.approvals.whyAsked")}
        </Line>
        <Line>{item.rule.name}</Line>
        {match ? <Line>{match}</Line> : null}
        <Line>
          {asked(item)} · {timeText(item.asked_at, new Date(), zone)}
        </Line>
        <InfoRow
          plain
          label={t("mobile.approvals.decider")}
          detail={
            named.approver.kind === "person"
              ? named.approver.name
              : t("mobile.approvals.role", {
                  role: roleName(named.approver.role),
                })
          }
        />
        <InfoRow
          plain
          label={t("mobile.approvals.alternate")}
          detail={named.backup.name}
        />
        {item.waits_for?.kind === "nobody" ? (
          <Line amber>{t("mobile.approvals.nobody")}</Line>
        ) : null}
      </Panel>
      <Panel style={styles.card}>
        <Line heading>{t("mobile.approvals.before")}</Line>
        {item.readiness.length ? (
          item.readiness.map((check) => (
            <Line key={check.check}>{readinessText(check)}</Line>
          ))
        ) : (
          <Line>
            {t("mobile.work-orders.copy.workOrderCopy.readinessNone")}
          </Line>
        )}
      </Panel>
    </>
  );
}

function Outcome({
  item,
  zone,
  mine,
}: {
  item: ApprovalItem;
  zone: string;
  mine: boolean;
}) {
  const { decided, ended } = item;
  if (decided) {
    const name = decided.by.name,
      time = timeText(decided.at, new Date(), zone);
    return (
      <Panel style={styles.card}>
        <Line heading>
          {mine
            ? decided.decision === "approved"
              ? t("mobile.approvals.approvedResult")
              : t("mobile.approvals.rejectedResult")
            : t("mobile.approvals.first", { name })}
        </Line>
        <Line>
          {decided.decision === "approved"
            ? t("mobile.approvals.approved", { name, time })
            : t("mobile.approvals.rejected", { name, time })}
        </Line>
        <Line>
          {decided.decided_as === "backup"
            ? t("mobile.approvals.backup", { name })
            : t("mobile.approvals.approver", { name })}
        </Line>
        {decided.reason ? (
          <>
            <Line>{decided.reason}</Line>
            <Line>
              {decided.started_before
                ? t("mobile.approvals.lateReason")
                : t("mobile.approvals.planner")}
            </Line>
          </>
        ) : null}
      </Panel>
    );
  }
  if (!ended) return null;
  return (
    <Panel style={styles.card}>
      <Line heading>{t("mobile.approvals.ended")}</Line>
      <Line>{approvalEnd(ended, item.rule.name, zone)}</Line>
    </Panel>
  );
}

function Detail({
  phone,
  zone,
  siteName,
  open,
  afterDecision,
  onDone,
  confirmation,
  onOrder,
  typeName,
  heldSimilar,
}: {
  phone: LivePhone;
  zone: string;
  siteName: string;
  open: Props["onOpen"];
  afterDecision: Props["onOpen"];
  onDone: Props["onDone"];
  confirmation?: ReactNode;
  onOrder: Props["onOrder"];
  typeName: Props["typeName"];
  heldSimilar: Props["heldSimilar"];
}) {
  const { store, state } = phone;

  const { item, id, queue, reason, pending, online, failed, uncertain } = state;
  const busy = pending !== null;
  // A lost reply hides the sheet until Check again reads the same approval.
  const [selection, setSelection] = useState<{
    version: string;
    person: string;
  } | null>(null);
  const { evidence } = state;
  type Sheet = "reject" | "reassign" | "more";
  const [dialog, setDialog] = useState<{ kind: Sheet; version: string } | null>(
    null,
  );
  const title = useRef<ViewInstance>(null);
  const order = item?.work_order;
  const mine = item?.decided?.by.id === store.personId;
  useEffect(() => {
    if (!order?.id) return;
    const node = findNodeHandle(title.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [order?.id]);
  const rows = queue?.items ?? [];
  const index = rows.findIndex((row) => row.approval_id === id);
  const next = rows[index + 1]?.approval_id;
  const previous = rows[index - 1]?.approval_id;
  const available =
    online &&
    !state.checking &&
    !failed &&
    !uncertain &&
    item?.state === "waiting";
  const answer = available && canAnswer(item);
  const assign = available && item.reassign;
  const changeNotice =
    state.changed && item?.state === "waiting" ? (
      <View accessibilityLiveRegion="polite">
        {state.changes.length ? (
          state.changes.map((change) => (
            <Line key={change.field}>{approvalChange(change, item, zone)}</Line>
          ))
        ) : (
          <Line>{t("mobile.approvals.changed")}</Line>
        )}
      </View>
    ) : null;
  const version = JSON.stringify([
    item?.facts_version,
    item?.version,
    item?.started,
    answer,
    !!assign,
  ]);
  const guarded = useTapGuard(version);
  const sheet = dialog?.version === version ? dialog.kind : null;
  useEffect(() => {
    if (dialog && dialog.version !== version) setDialog(null);
  }, [dialog, version]);
  function setSheet(kind: Sheet | null) {
    setDialog(kind ? { kind, version } : null);
  }
  const check = () => {
    void store.load(true);
    void store.queue(undefined, true);
  };
  const goOrder = () => {
    if (order) onOrder(order.id, order.code ?? order.title);
  };
  async function send(action: Action) {
    if (!item || guarded || (action.kind === "approve" && sheet)) return;
    if (action.kind === "reassign")
      setSelection({ version, person: action.person });
    const done = await store.send(item, action);
    if (done && store.state().id === id) {
      onDone(
        action.kind === "approve"
          ? t("mobile.approvals.approvedResult")
          : action.kind === "reject"
            ? t("mobile.approvals.rejectedResult")
            : t("mobile.approvals.reassigned"),
      );
      afterDecision(next ?? previous ?? null);
    }
  }
  return (
    <>
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        {!online && !state.denied ? (
          <>
            <Line>{t("mobile.approvals.noSignal")}</Line>
            {item ? <Line>{t("mobile.approvals.offline")}</Line> : null}
          </>
        ) : null}
        {state.denied ? (
          <Line>{t("mobile.approvals.denied")}</Line>
        ) : uncertain || failed ? (
          <>
            <Line>
              {uncertain
                ? t("mobile.approvals.unknown")
                : t("mobile.approvals.failed")}
            </Line>
            {online ? (
              <ItemButton
                label={
                  uncertain
                    ? t("mobile.approvals.check")
                    : t("mobile.approvals.retry")
                }
                onPress={check}
              />
            ) : null}
          </>
        ) : null}
        {item && order ? <ApprovalTitle titleRef={title} item={item} /> : null}
        {item ? <Outcome item={item} zone={zone} mine={mine} /> : null}
        {!mine && item?.decided && reason ? (
          <Line>{t("mobile.approvals.unsent")}</Line>
        ) : null}
        {mine && reason ? (
          <ItemButton
            label={t("mobile.approvals.copy")}
            onPress={() => Clipboard.setString(reason)}
          />
        ) : null}
        {!mine && (sheet !== "reject" || !answer) ? (
          <Draft text={reason} />
        ) : null}
        {item ? (
          <>
            {online ? (
              <ItemButton
                label={t("mobile.approvals.open")}
                onPress={goOrder}
              />
            ) : null}
            {index >= 0 ? (
              <Line>
                {t("mobile.approvals.position", {
                  position: index + 1,
                  count: rows.length,
                })}
              </Line>
            ) : null}
            {item.state === "waiting" && rows.length > 1 ? (
              <Pair>
                <View style={styles.grow}>
                  <ItemButton
                    label={t("mobile.approvals.previous")}
                    disabled={!previous || busy}
                    onPress={() => previous && open(previous)}
                  />
                </View>
                <View style={styles.grow}>
                  <ItemButton
                    label={t("mobile.approvals.next")}
                    disabled={!next || busy}
                    onPress={() => next && open(next)}
                  />
                </View>
              </Pair>
            ) : null}
            {evidence && item.state === "waiting" ? (
              <ApprovalBrief
                brief={evidence.brief}
                order={item.work_order}
                zone={zone}
                online={online}
                onOrder={onOrder}
              />
            ) : null}
            <Facts
              item={item}
              zone={zone}
              admin={!!queue?.may_see_everyone || !!item.reassign}
            />

            {evidence ? (
              <ApprovalSimilar
                evidence={evidence}
                item={item}
                type={item.asset ? typeName?.(item.asset.id) : undefined}
                zone={zone}
                online={online}
                onOrder={onOrder}
                held={() => heldSimilar?.(item) ?? null}
                retry={store.retrySimilar}
              />
            ) : null}
            {answer || assign ? null : changeNotice}
            {answer && assign ? (
              <ItemButton
                label={t("mobile.approvals.more")}
                disabled={busy}
                onPress={() => setSheet("more")}
              />
            ) : null}
          </>
        ) : online && !failed ? (
          <Loading />
        ) : null}
      </ScrollView>
      {confirmation ? (
        <ScrollView
          style={styles.confirmation}
          contentContainerStyle={styles.message}
        >
          {confirmation}
        </ScrollView>
      ) : null}
      {item && !state.checking && !failed && !uncertain ? (
        <View style={styles.foot}>
          <ScrollView>
            <PinnedActionBar inset={0}>
              {answer || assign ? changeNotice : null}
              {!online ? (
                <>
                  <Line>{t("mobile.approvals.offlineBar")}</Line>
                  <ItemButton
                    label={t("mobile.approvals.open")}
                    onPress={goOrder}
                  />
                </>
              ) : item.state !== "waiting" ? (
                <ItemButton
                  label={t("mobile.approvals.next")}
                  onPress={() => open(next ?? previous ?? null)}
                />
              ) : answer ? (
                <>
                  {item.you.own_request ? (
                    <Line>{t("mobile.approvals.self")}</Line>
                  ) : null}
                  <Line>{decisionText(item, store.personId).foot}</Line>
                  <Pair>
                    <View style={styles.grow}>
                      <ItemButton
                        label={t("mobile.approvals.reject")}
                        disabled={busy || guarded}
                        onPress={() => setSheet("reject")}
                      />
                    </View>
                    <View style={styles.grow}>
                      <ItemButton
                        label={t("mobile.approvals.approve")}
                        tone="primary"
                        busy={pending === "approve"}
                        disabled={
                          (busy && pending !== "approve") ||
                          guarded ||
                          sheet !== null
                        }
                        onPress={() => void send({ kind: "approve" })}
                      />
                    </View>
                  </Pair>
                </>
              ) : (
                <>
                  <Line amber={item.waits_for?.kind === "nobody"}>
                    {item.waits_for?.kind === "nobody"
                      ? t("mobile.approvals.nobody")
                      : item.you.barred_own_request
                        ? t("mobile.approvals.barred", {
                            name: waiting(item, true),
                          })
                        : t("mobile.approvals.decides", {
                            name: waiting(item),
                          })}
                  </Line>
                  {assign ? (
                    <ItemButton
                      label={t("mobile.approvals.reassign")}
                      disabled={busy}
                      onPress={() => setSheet("reassign")}
                    />
                  ) : null}
                </>
              )}
            </PinnedActionBar>
          </ScrollView>
        </View>
      ) : null}
      {sheet === "more" && assign ? (
        <OptionSheet
          title={t("mobile.approvals.more")}
          options={[{ id: "reassign", label: t("mobile.approvals.reassign") }]}
          onClose={() => setSheet(null)}
          onPick={() => setSheet("reassign")}
        />
      ) : null}
      {item &&
      ((sheet === "reject" && answer) || (sheet === "reassign" && assign)) ? (
        <Confirm
          key={item.version}
          phone={phone}
          item={item}
          reject={sheet === "reject"}
          siteName={siteName}
          initialPerson={selection?.version === version ? selection.person : ""}
          close={() => {
            if (sheet === "reassign") setSelection(null);
            setSheet(null);
          }}
          send={send}
        />
      ) : null}
    </>
  );
}

function ApprovalTitle({
  titleRef,
  item,
}: {
  titleRef: React.Ref<ViewInstance>;
  item: ApprovalItem;
}) {
  const { colors } = useShell();
  return (
    <View>
      <View
        ref={titleRef}
        accessible
        accessibilityRole="header"
        accessibilityLabel={spokenText(item.work_order.title)}
      >
        <HumText
          type="title-section"
          color={colors.textPrimary}
          lines={{ normal: 2, large: "wrap" }}
        >
          {item.work_order.title}
        </HumText>
      </View>
      <WordsBy by={item.work_order.title_by} />
      <Line>
        {[
          item.work_order.code,
          item.asset?.name,
          item.location?.name,
          started(item),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Line>
    </View>
  );
}

function Confirm({
  phone,
  item,
  reject,
  initialPerson,
  siteName,
  close,
  send,
}: {
  phone: LivePhone;
  item: ApprovalItem;
  reject: boolean;
  initialPerson: string;
  siteName: string;
  close: () => void;
  send: (action: Action) => void;
}) {
  const {
    state: { reason, pending },
    store,
  } = phone;
  const busy = pending !== null;
  const { platform } = useShell();
  const title = reject
    ? t("mobile.approvals.rejectTitle")
    : t("mobile.approvals.reassignTitle");
  const [person, setPerson] = useState(initialPerson);
  const [attempt, setAttempt] = useState(false);
  const problem = moveReasonProblem(reason);
  const people = item.reassign?.people ?? [];
  const chosen = people.some((p) => p.id === person);
  const reassign = reassignmentText(item, siteName);
  const motion = useSheetMotion();
  const leave = () => {
    if (!busy) motion.leave(close);
  };
  function submit() {
    if (busy) return;
    if (reject && problem) {
      setAttempt(true);
      return;
    }
    if (!reject && !chosen) return;
    send(reject ? { kind: "reject", reason } : { kind: "reassign", person });
  }
  return (
    <FormSheet title={title} bottom={motion} onClose={leave}>
      {platform === "android" ? <Line heading>{title}</Line> : null}
      {reject ? (
        <>
          <Line>{decisionText(item, store.personId).reject}</Line>
          <Field
            label={t("mobile.approvals.reason")}
            help={t("mobile.approvals.help")}
            value={reason}
            multiline
            editable={!busy}
            onChangeText={(text) => store.draft(item.approval_id, text)}
            error={
              problem === "too_long"
                ? t("mobile.approvals.long", {
                    limit: MAX_WORK_ORDER_REASON_LENGTH,
                  })
                : attempt && problem
                  ? t("mobile.approvals.blank")
                  : undefined
            }
          />
        </>
      ) : (
        <>
          <Line>{reassign.notice}</Line>
          <Line heading>{t("mobile.approvals.new")}</Line>
          {people.map((p) => (
            <ChoiceRow
              key={p.id}
              label={p.name}
              chosen={person === p.id}
              onPress={busy ? undefined : () => setPerson(p.id)}
            />
          ))}
          {!people.length ? (
            <Line>{t("mobile.approvals.noPeople")}</Line>
          ) : null}
          {item.asked.backup.can_decide ? (
            <Line>
              {t("mobile.approvals.excluded", { name: item.asked.backup.name })}
            </Line>
          ) : null}
          {reassign.next ? <Line>{reassign.next}</Line> : null}
        </>
      )}
      <Pair>
        <View style={styles.grow}>
          <ItemButton
            label={
              reject
                ? t("mobile.approvals.back")
                : t("mobile.approvals.keep", { name: reassign.keep })
            }
            disabled={busy}
            onPress={leave}
          />
        </View>
        <View style={styles.grow}>
          <ItemButton
            label={
              reject
                ? t("mobile.approvals.confirmReject")
                : t("mobile.approvals.confirmReassign")
            }
            tone="primary"
            disabled={!reject && !chosen}
            busy={pending === (reject ? "reject" : "reassign")}
            onPress={submit}
          />
        </View>
      </Pair>
    </FormSheet>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: spacing.lg, gap: spacing.md },
  card: { padding: spacing.md, gap: spacing.sm },
  stack: { gap: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
  confirmation: { flexGrow: 0, maxHeight: "50%" },
  message: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  foot: { maxHeight: "50%" },
});
