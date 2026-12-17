import { t } from "@hum/i18n/mobile";
import {
  type PurchaseClient,
  type PurchaseDraft,
  type PurchaseEntry,
  type PurchaseFixturePort,
  type PurchaseQuote,
  purchaseFixture,
  purchaseRoles,
  purchaseWrites,
  purchaseCopy as w,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { AndroidModalFrame, FullScreenTask } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as ui,
  VendorValue as Value,
} from "./vendor-controls";

function Choice({
  label,
  selected,
  choose,
}: {
  label: string;
  selected: boolean;
  choose: () => void;
}) {
  const { colors } = useShell();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={choose}
      style={[
        ui.button,
        {
          backgroundColor: selected ? colors.ctaPrimaryBg : colors.surface,
          borderColor: selected ? colors.ctaPrimaryBg : colors.hairlineStrong,
        },
      ]}
    >
      <HumText
        type="row-title"
        color={selected ? colors.ctaPrimaryFg : colors.textPrimary}
      >
        {label}
      </HumText>
    </Pressable>
  );
}

function Field({
  label,
  value,
  change,
  numeric = false,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  numeric?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View style={ui.body}>
      <Note>{label}</Note>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={change}
        keyboardType={numeric ? "decimal-pad" : "default"}
        autoCorrect={false}
        style={[
          styles.field,
          {
            color: colors.textPrimary,
            borderColor: colors.controlLine,
            backgroundColor: colors.surface,
          },
        ]}
      />
    </View>
  );
}

function Quote({ quote, title }: { quote: PurchaseQuote; title: string }) {
  const { colors } = useShell();
  const { terms: q } = quote;
  return (
    <View style={[ui.card, { borderColor: colors.hairlineStrong }]}>
      <HumText type="title-section" color={colors.textPrimary}>
        {title}
      </HumText>
      <Value label={w.vendor} value={quote.vendor} />
      <View style={styles.grid}>
        {q.packs !== null ? (
          <Value label={w.packs} value={`${q.packs} × ${q.pack_size}`} />
        ) : null}
        <Value label={w.stockUnits} value={String(q.stock_units)} />
        <Value label={w.packPrice} value={`$${q.pack_price}`} />
        <Value
          label={w.unitPrice}
          value={
            q.unit_price === null
              ? w.unknown
              : `${q.unit_price_exact ? "" : "≈ "}$${q.unit_price}`
          }
        />
        <Value label={w.expected} value={q.expected_date ?? w.unknown} />
        <Value label={w.total} value={`$${q.total_cost}`} />
        <Value label={w.projected} value={String(quote.projected)} />
        <Value label={w.excess} value={String(quote.excess)} />
      </View>
    </View>
  );
}

function Settings({
  client,
  refresh,
}: {
  client: PurchaseClient;
  refresh: () => void;
}) {
  const [limit, setLimit] = useState(client.limit);
  const [manager, setManager] = useState(client.escalation);
  return (
    <View style={ui.body}>
      <Field label={w.limit} value={limit} change={setLimit} numeric />
      <Note>{w.limitsOff}</Note>
      <Field label={w.escalation} value={manager} change={setManager} />
      <Button
        disabled={!client.online}
        onPress={() => {
          client.configure(limit, manager);
          refresh();
        }}
      >
        {w.save}
      </Button>
    </View>
  );
}

function Editor({
  client,
  draft,
  setDraft,
  editing,
}: {
  editing: boolean;
  client: PurchaseClient;
  draft: PurchaseDraft;
  setDraft: (v: PurchaseDraft) => void;
}) {
  return (
    <View style={ui.body}>
      <Note>{w.vendor}</Note>
      <View style={ui.actions}>
        {client.offers.map((o) => (
          <Choice
            key={o.id}
            label={o.preferred ? `${o.name} · ${w.preferred}` : o.name}
            selected={draft.offer === o.id}
            choose={() => setDraft({ ...draft, offer: o.id })}
          />
        ))}
      </View>
      <Field
        label={w.units}
        value={draft.units}
        numeric
        change={(units) => setDraft({ ...draft, units })}
      />
      {editing ? (
        <Field
          label={w.date}
          value={draft.date}
          change={(date) => setDraft({ ...draft, date })}
        />
      ) : (
        <Field
          label={w.jobUnits}
          value={draft.jobUnits}
          numeric
          change={(jobUnits) => setDraft({ ...draft, jobUnits })}
        />
      )}
    </View>
  );
}

// Supplied only by the separate native test entry. No production transport.
export const PurchaseHarness = createContext<{
  port: PurchaseFixturePort;
  personId: string;
  open: (enter: (() => void) | null) => void;
  ready: (
    client: PurchaseClient,
    writes: ReturnType<typeof purchaseWrites>,
    refresh: () => void,
  ) => void;
} | null>(null);

export function PurchaseFixtureScreen({
  visible,
  port,
  online,
  close,
}: {
  visible: boolean;
  port?: PurchaseFixturePort;
  online: boolean;
  close: () => void;
}) {
  const [client] = useState(() => purchaseFixture(!port));
  const [writes] = useState(() => purchaseWrites(client, port));
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const { colors, platform, fontScale } = useShell();
  const [orders, setOrders] = useState(!port);
  const [query, setQuery] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PurchaseDraft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const origin = useRef<HostInstance | null>(null);
  const row = client.rows.find((r) => r.id === id);
  const detail = Boolean(row || draft);
  useLayoutEffect(() => {
    client.online = online;
    if (!online) setConfirm(false);
    refresh();
  }, [client, online]);
  useLayoutEffect(() => {
    if (!detail && origin.current) {
      const target = origin.current;
      origin.current = null;
      const frame = requestAnimationFrame(() =>
        AccessibilityInfo.sendAccessibilityEvent(target, "focus"),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [detail]);
  const harness = useContext(PurchaseHarness);
  useLayoutEffect(() => {
    if (visible && online && harness) harness.ready(client, writes, refresh);
  }, [visible, online, harness, client, writes]);
  if (!visible) return null;
  const back = () => {
    if (confirm) setConfirm(false);
    else if (draft) setDraft(null);
    else if (row) setId(null);
    else close();
  };
  const queue = client.rows.filter((r) => !orders || r.orderId);
  const matches = queue.filter((r) =>
    [
      r.id,
      r.orderId,
      (orders ? r.quote : r.original).vendor,
      w[orders ? r.status : r.requestStatus],
      client.site,
      client.part,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const original = !orders && Boolean(row?.orderId);
  const quote = draft
    ? client.preview(draft, row)
    : original
      ? row?.original
      : row?.quote;
  const actions = row && !original && online ? client.actions(row) : [];
  const blocked = row && !original ? client.blocked(row) : "";
  const onOrder = row?.status === "dispatched" || actions.includes("dispatch");
  const submit = async () => {
    if (!draft || !online) return;
    if (row) {
      if (await writes.act(row, "edit", draft)) setDraft(null);
    } else {
      const next = await writes.submit(draft);
      if (next) {
        setDraft(null);
        setId(next);
      }
    }
    refresh();
  };
  const controls = (
    <View style={[styles.controls, { borderTopColor: colors.hairline }]}>
      {client.notice ? <Note>{client.notice}</Note> : null}
      {quote ? (
        <Value label={w.total} value={`$${quote.terms.total_cost}`} />
      ) : null}
      <View style={ui.actions}>
        {original && row?.orderId ? (
          <Button onPress={() => setOrders(true)}>{row.orderId}</Button>
        ) : null}
        {confirm ? <Note>{w.dispatchHelp}</Note> : null}
        {draft ? (
          <Button onPress={submit} disabled={!quote || !online}>
            {row ? w.save : w.submit}
          </Button>
        ) : row ? (
          actions
            .filter((action) => !confirm || action === "dispatch")
            .map((action) => (
              <Button
                key={action}
                onPress={async () => {
                  if (action === "edit") setDraft(client.draft(row));
                  else if (action === "dispatch" && !confirm) setConfirm(true);
                  else {
                    const ok = await writes.act(row, action);
                    if (ok && action === "create") setOrders(true);
                    setConfirm(false);
                    refresh();
                  }
                }}
              >
                {confirm ? w.confirm : w[action]}
              </Button>
            ))
        ) : null}
        {confirm || draft ? <Button onPress={back}>{w.cancel}</Button> : null}
      </View>
    </View>
  );
  const footerInline = fontScale > 1.35;
  return (
    <FullScreenTask onRequestClose={back}>
      <AndroidModalFrame style={{ backgroundColor: colors.surface }}>
        <KeyboardAvoidingView
          style={styles.fill}
          behavior={platform === "ios" ? "padding" : undefined}
        >
          <View style={[styles.header, { borderBottomColor: colors.hairline }]}>
            <Button onPress={back}>{w.back}</Button>
            <View style={styles.fill}>
              <HumText
                accessibilityRole="header"
                type="title-section"
                color={colors.textPrimary}
              >
                {(orders ? row?.orderId : null) ??
                  row?.id ??
                  (draft ? w.newRequest : w.title)}
              </HumText>
              <Note>
                {client.site} · {w.fixture}
              </Note>
            </View>
          </View>
          {!online ? (
            <Note>
              {w.offline} · {w.live}
            </Note>
          ) : null}
          <ScrollView
            style={detail ? styles.hidden : styles.fill}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={[
                ui.card,
                {
                  borderColor: colors.hairline,
                  backgroundColor: colors.surfaceElevated,
                },
              ]}
            >
              <Note>
                {client.actor} · {w[client.role]}
              </Note>
              <View style={ui.actions}>
                {!port &&
                  purchaseRoles.map((role) => (
                    <Choice
                      label={w[role]}
                      key={role}
                      selected={client.role === role}
                      choose={() => {
                        client.as(role);
                        refresh();
                      }}
                    />
                  ))}
                {!port && client.escalation ? (
                  <Button
                    onPress={() => {
                      client.escalate();
                      refresh();
                    }}
                  >
                    {client.escalation}
                  </Button>
                ) : null}
              </View>
              {client.role === "Admin" ? (
                <Settings client={client} refresh={refresh} />
              ) : null}
              {client.inbox.map((key) => (
                <Button
                  key={key}
                  onPress={() => {
                    setId(key);
                    setOrders(
                      Boolean(client.rows.find((r) => r.id === key)?.orderId),
                    );
                  }}
                >{`${w.inbox} · ${key}`}</Button>
              ))}
            </View>
            {client.notice ? <Note>{client.notice}</Note> : null}
            <View style={ui.actions}>
              <Choice
                label={w.requests}
                selected={!orders}
                choose={() => setOrders(false)}
              />
              <Choice
                label={w.orders}
                selected={orders}
                choose={() => setOrders(true)}
              />
            </View>
            {!orders && client.role === "Storekeeper" ? (
              <Button onPress={() => setDraft(client.draft())}>
                {w.newRequest}
              </Button>
            ) : null}
            <Field label={w.search} value={query} change={setQuery} />
            {query ? (
              <Button onPress={() => setQuery("")}>{w.clear}</Button>
            ) : null}
            {!matches.length ? (
              <Note>{queue.length ? w.noMatches : w.empty}</Note>
            ) : null}
            {matches.map((item) => (
              <QueueRow
                key={item.id}
                item={item}
                orders={orders}
                open={(target) => {
                  origin.current = target;
                  setId(item.id);
                }}
              />
            ))}
          </ScrollView>
          {detail ? (
            <View style={styles.fill}>
              <ScrollView
                key={draft ? "draft" : id}
                contentContainerStyle={styles.body}
                keyboardShouldPersistTaps="handled"
              >
                <HumText type="title-section" color={colors.textPrimary}>
                  {client.part} · {client.bin}
                </HumText>
                {row ? (
                  <Note>
                    {w.request} {row.id} · {row.requester} · {w.version}{" "}
                    {row.version} · {w[orders ? row.status : row.requestStatus]}
                  </Note>
                ) : null}
                <View style={styles.grid}>
                  <Value label={w.onOrder} value={String(client.onOrder)} />
                  <Value label={w.need} value={String(client.demand.needed)} />
                  <Value
                    label={w.pending}
                    value={String(client.demand.pending)}
                  />
                  <Value
                    label={w.remaining}
                    value={String(client.demand.remaining)}
                  />
                </View>
                {draft ? (
                  <>
                    <Value label={w.job} value={client.job} />
                    <Editor
                      editing={Boolean(row)}
                      client={client}
                      draft={draft}
                      setDraft={setDraft}
                    />
                  </>
                ) : (
                  row?.jobs.map((job) => (
                    <Value
                      key={job.work_order_id}
                      label={job.work_order_id}
                      value={`${w.jobUnits} · ${job.units}`}
                    />
                  ))
                )}
                {!original &&
                row?.approved &&
                (draft || row.status === "pending") ? (
                  <Quote quote={row.approved} title={w.approved} />
                ) : null}
                {quote ? (
                  <Quote
                    quote={quote}
                    title={
                      !original &&
                      row?.approved &&
                      (draft || row.status === "pending")
                        ? w.proposed
                        : w.terms
                    }
                  />
                ) : (
                  <Note error>{w.invalid}</Note>
                )}
                {!draft && blocked ? <Note>{blocked}</Note> : null}
                {!draft && !original && row && onOrder ? (
                  <Value
                    label={
                      row.status === "dispatched" ? w.onOrder : w.afterDispatch
                    }
                    value={String(row.quote.terms.stock_units)}
                  />
                ) : null}
                {!draft && actions.includes("dispatch") ? (
                  <Note>{w.dispatchHelp}</Note>
                ) : null}
                {row ? (
                  <PurchaseActivity
                    key={row.id}
                    row={row}
                    client={client}
                    refresh={refresh}
                    order={Boolean(row.orderId && !original)}
                  />
                ) : null}
                {footerInline ? controls : null}
              </ScrollView>
              {footerInline ? null : controls}
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </AndroidModalFrame>
    </FullScreenTask>
  );
}

type ActivityProps = {
  row: PurchaseEntry;
  client: PurchaseClient;
  refresh: () => void;
};

function PurchaseActivity({
  row,
  client,
  refresh,
  order,
}: ActivityProps & { order: boolean }) {
  const { colors } = useShell();
  const [commentsOnly, setCommentsOnly] = useState(false);
  const comments = order ? client.comments(row) : [];
  const items = [
    ...comments.map((comment) => ({ comment, at: comment.at })),
    ...(order && commentsOnly
      ? []
      : row.history.map((event) => ({ event, at: event.at }))),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <View style={ui.body}>
      <HumText
        accessibilityRole="header"
        type="title-section"
        color={colors.textPrimary}
      >
        {w.activity}
      </HumText>
      {order ? (
        <>
          <View style={ui.actions}>
            <Choice
              label={w.comments}
              selected={commentsOnly}
              choose={() => setCommentsOnly(!commentsOnly)}
            />
          </View>
          <Composer client={client} row={row} refresh={refresh} />
        </>
      ) : null}
      {!items.length ? <Note>{w.empty}</Note> : null}
      {items.map((item) => {
        if ("comment" in item)
          return (
            <CommentCard
              key={item.comment.id}
              item={item.comment}
              client={client}
              row={row}
              refresh={refresh}
            />
          );
        const h = item.event;
        return (
          <Value
            key={`${h.version}/${h.at}/${h.action}`}
            label={`${h.actor} · ${h.at}`}
            value={`${h.action} · ${w.version} ${h.version}`}
          />
        );
      })}
    </View>
  );
}

type CommentItem = ReturnType<PurchaseClient["comments"]>[number];

function CommentCard({
  item,
  client,
  row,
  refresh,
}: ActivityProps & { item: CommentItem }) {
  const { colors } = useShell();
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState(false);
  return (
    <View style={[ui.card, { borderColor: colors.hairline }]}>
      <Note>
        {item.author} · {item.at}
        {!item.withdrawn &&
        (item.previous.length > 0 || ("edited" in item && item.edited === true))
          ? ` · ${t("mobile.comments.edited")}`
          : ""}
        {item.queued ? ` · ${w.queued}` : ""}
      </Note>
      <HumText type="body" color={colors.textPrimary}>
        {item.withdrawn ? w.withdrawn : item.body}
      </HumText>
      {item.previous.length > 0 &&
      (client.role === "Admin" || client.role === "Manager") ? (
        <>
          <View style={ui.actions}>
            <Choice
              label={w.previous}
              selected={history}
              choose={() => setHistory(!history)}
            />
          </View>
          {history ? <Note>{item.previous.join("\n\n")}</Note> : null}
        </>
      ) : null}
      {item.refusedEdit ? (
        <View style={ui.body}>
          <Note error>{w.late}</Note>
          <Note>{item.refusedEdit}</Note>
          <View style={ui.actions}>
            <Button
              onPress={() => {
                client.resolveEdit(row, item.id, true);
                refresh();
              }}
            >
              {w.postNew}
            </Button>
            <Button
              onPress={() => {
                client.resolveEdit(row, item.id, false);
                refresh();
              }}
            >
              {w.discard}
            </Button>
          </View>
        </View>
      ) : null}
      {item.mine && !item.withdrawn ? (
        editing ? (
          <Composer
            client={client}
            row={row}
            refresh={refresh}
            edit={item}
            finish={() => setEditing(false)}
          />
        ) : (
          <View style={ui.actions}>
            {item.editable ? (
              <Button onPress={() => setEditing(true)}>{w.editComment}</Button>
            ) : null}
            <Button
              onPress={() => {
                client.withdraw(row, item.id);
                refresh();
              }}
            >
              {w.withdraw}
            </Button>
          </View>
        )
      ) : null}
    </View>
  );
}

function Composer({
  client,
  row,
  refresh,
  edit,
  finish,
}: ActivityProps & { edit?: CommentItem; finish?: () => void }) {
  const { colors } = useShell();
  const [body, setBody] = useState(edit?.body ?? "");
  const [refused, setRefused] = useState("");
  const post = () => {
    if (client.comment(row, body, refused ? undefined : edit?.id)) {
      setBody("");
      setRefused("");
      finish?.();
    } else if (edit && client.notice === w.late) {
      setRefused(w.late);
    }
    refresh();
  };
  return (
    <View style={ui.body}>
      <TextInput
        multiline
        autoFocus={Boolean(edit)}
        value={body}
        onChangeText={setBody}
        accessibilityLabel={edit ? w.editComment : w.postComment}
        placeholder={t("mobile.comments.write")}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.field,
          {
            color: colors.textPrimary,
            borderColor: colors.controlLine,
            backgroundColor: colors.surface,
          },
        ]}
      />
      {refused ? <Note error>{refused}</Note> : null}
      <View style={ui.actions}>
        <Button disabled={!body.trim()} onPress={post}>
          {refused ? w.postNew : edit ? w.save : w.postComment}
        </Button>
        {finish ? <Button onPress={finish}>{w.discard}</Button> : null}
      </View>
    </View>
  );
}

function QueueRow({
  item,
  orders,
  open,
}: {
  item: PurchaseEntry;
  orders: boolean;
  open: (node: HostInstance | null) => void;
}) {
  const { colors } = useShell();
  const ref = useRef<HostInstance | null>(null);
  const quote = orders ? item.quote : item.original;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      onPress={() => open(ref.current)}
      style={({ pressed }) => [
        ui.card,
        {
          backgroundColor: pressed ? colors.surfaceElevated : colors.surface,
          borderColor: colors.hairlineStrong,
        },
      ]}
    >
      <Note>
        {orders ? item.orderId : item.id} ·{" "}
        {w[orders ? item.status : item.requestStatus]}
      </Note>
      <View style={styles.grid}>
        <HumText type="row-title" color={colors.textPrimary}>
          {quote.vendor}
        </HumText>
        <HumText mono type="row-title" color={colors.textPrimary}>
          ${quote.terms.total_cost}
        </HumText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: "none" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderBottomWidth: 1,
  },
  field: {
    minHeight: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    padding: spacing.sm,
  },
  body: { padding: spacing.lg, gap: spacing.md },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    justifyContent: "space-between",
  },
  controls: { borderTopWidth: 1, padding: spacing.md, gap: spacing.sm },
});
