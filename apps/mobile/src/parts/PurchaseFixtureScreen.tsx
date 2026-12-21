import { t } from "@hum/i18n/mobile";
import {
  can,
  dayWithYear,
  formatMinor,
  isDay,
  MAX_PURCHASE_UNITS,
  MEDIA_MIME_TYPES,
  MEDIA_PART_BYTES,
  type PurchaseClient,
  type PurchaseComment,
  type PurchaseCommentPhotoDraft,
  type PurchaseDraft,
  type PurchaseEntry,
  type PurchaseFixturePort,
  type PurchaseOrderRecord,
  type PurchaseQuote,
  partCountOf,
  purchaseBasis,
  purchaseFixture,
  purchaseIncrease,
  purchaseRoles,
  purchaseWrites,
  siteToday,
  spokenText,
  vendorCopy,
  vendorMoney,
  purchaseCopy as w,
} from "@hum/session";
import { sha256Hex } from "@hum/sync";
import { radius, spacing } from "@hum/tokens";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { File } from "expo-file-system";
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Segments } from "../asset-types/ui";
import { timeText } from "../audit/model.ts";
import { KindFilter } from "../audit/ui";
import { newDeviceId } from "../auth/device-id";
import { PhoneComments } from "../comments/Thread.tsx";
import { RowPill } from "../locations/LocationRow";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import {
  PinnedActionBar,
  PinnedBarScope,
  useKeyboardShown,
} from "../shell/pinned-bar";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { BackControl } from "../sites/ui";
import { PhotoCamera } from "../work-orders/Attachments";
import { fileDigest } from "../work-orders/media.ts";
import { readPart } from "../work-orders/media-files.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as ui,
} from "./vendor-controls";

export function PurchaseChoice({
  label,
  selected,
  choose,
  disabled = false,
  hint,
}: {
  label: string;
  selected: boolean;
  choose: () => void;
  disabled?: boolean;
  hint?: string;
}) {
  const { colors } = useShell();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={choose}
      style={[
        ui.button,
        {
          backgroundColor: selected ? colors.surfaceElevated : colors.surface,
          borderColor: selected ? colors.textSecondary : colors.hairlineStrong,
        },
      ]}
    >
      <View style={styles.line}>
        {selected ? (
          <Icon name="check" color={colors.textPrimary} size={16} />
        ) : null}
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.shrink}
        >
          {label}
        </HumText>
      </View>
    </Pressable>
  );
}

function Action({
  children,
  onPress,
  disabled = false,
  ref,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  ref?: Ref<HostInstance>;
}) {
  const { colors } = useShell();
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        ui.button,
        {
          backgroundColor: colors.ctaPrimaryBg,
          borderColor: colors.ctaPrimaryBg,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <HumText type="row-title" color={colors.ctaPrimaryFg}>
        {children}
      </HumText>
    </Pressable>
  );
}

type FieldFocus = {
  ref: Ref<HostInstance>;
  onFocus: () => void;
  onBlur: () => void;
  onLayout: () => void;
};

export function PurchaseField({
  label,
  value,
  change,
  numeric = false,
  decimal = false,
  error,
  disabled = false,
  focus,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  focus?: FieldFocus | undefined;
  numeric?: boolean;
  decimal?: boolean;
  error?: string | undefined;
  disabled?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View ref={focus?.ref} onLayout={focus?.onLayout} style={ui.body}>
      <Note>{label}</Note>
      <TextInput
        accessibilityLabel={spokenText(label)}
        onFocus={focus?.onFocus}
        onBlur={focus?.onBlur}
        editable={!disabled}
        value={value}
        onChangeText={change}
        keyboardType={
          decimal ? "decimal-pad" : numeric ? "number-pad" : "default"
        }
        autoCorrect={false}
        style={[
          styles.field,
          {
            color: colors.textPrimary,
            borderColor: error ? colors.redlineText : colors.controlLine,
            backgroundColor: colors.surface,
          },
        ]}
      />
      {error ? <Note error>{error}</Note> : null}
    </View>
  );
}

function Value({
  label,
  value,
  mono = false,
  warning = false,
  total = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  warning?: boolean;
  total?: boolean;
}) {
  const { colors, fontScale } = useShell();
  return (
    <View
      style={[
        styles.pair,
        fontScale > 1.35 && styles.stackedPair,
        { borderBottomColor: colors.hairline },
        warning && { backgroundColor: colors.amberBg },
      ]}
    >
      <HumText
        type={total ? "row-title" : "body"}
        color={
          warning
            ? colors.amberText
            : total
              ? colors.textPrimary
              : colors.textSecondary
        }
        style={fontScale <= 1.35 ? styles.pairText : undefined}
      >
        {label}
      </HumText>
      <HumText
        type={total || warning ? "row-title" : "body"}
        mono={mono}
        color={warning ? colors.amberText : colors.textPrimary}
        style={[
          fontScale <= 1.35 && styles.pairText,
          fontScale <= 1.35 && styles.right,
          { fontVariant: ["tabular-nums"] },
          total && { fontWeight: "700", fontSize: 18, lineHeight: 24 },
        ]}
      >
        {value}
      </HumText>
    </View>
  );
}

function quoteFields(
  quote:
    | PurchaseQuote
    | Pick<PurchaseOrderRecord, "terms" | "currency" | "vendor" | "lead_days">,
): { label: string; value: string; mono?: boolean; warning?: boolean }[] {
  const q = quote.terms;
  const amount = (price: string) =>
    "currency" in quote ? vendorMoney(price, quote.currency) : `$${price}`;
  return [
    { label: w.vendor, value: quote.vendor },
    {
      label: q.packs == null ? w.basis : w.packs,
      value: purchaseBasis(q),
      mono: q.packs !== null,
    },
    { label: w.stockUnits, value: String(q.stock_units), mono: true },
    { label: w.packPrice, value: amount(q.pack_price), mono: true },
    {
      label: w.unitPrice,
      value:
        q.unit_price === null
          ? w.unknown
          : `${q.unit_price_exact ? "" : "≈ "}${amount(q.unit_price)}`,
      mono: q.unit_price !== null,
    },
    {
      label: vendorCopy.lead,
      value:
        "lead_days" in quote && quote.lead_days !== null
          ? vendorCopy.days(quote.lead_days)
          : vendorCopy.unknown,
    },
    {
      label: w.expected,
      value: q.expected_date ? dayWithYear(q.expected_date) : w.unknown,
    },
    { label: w.total, value: amount(q.total_cost), mono: true },
    ...("projected" in quote
      ? [
          {
            label: w.projected,
            value: `${quote.projected} · ${w.projectionBreakdown(quote.projected - q.stock_units, q.stock_units)}`,
          },
          {
            label: w.excess,
            value: String(quote.excess),
            mono: true,
            warning: quote.excess > 0,
          },
        ]
      : []),
  ];
}

export function PurchaseQuoteView({
  quote,
  approved,
}: {
  quote:
    | PurchaseQuote
    | Pick<PurchaseOrderRecord, "terms" | "currency" | "vendor" | "lead_days">;
  approved?:
    | PurchaseQuote
    | Pick<PurchaseOrderRecord, "terms" | "currency" | "vendor" | "lead_days">
    | undefined;
}) {
  const { colors } = useShell();
  const fields = quoteFields(quote);
  const previous = approved ? quoteFields(approved) : [];
  return (
    <View style={ui.body}>
      <HumText type="title-section" color={colors.textPrimary}>
        {approved ? w.review : w.terms}
      </HumText>
      <View
        style={[
          styles.group,
          {
            backgroundColor: colors.surfaceElevated,
            borderColor: colors.hairline,
          },
        ]}
      >
        {fields.map((field, index) => {
          const before = previous[index];
          if (!before) return <Value key={field.label} {...field} />;
          const changed = before.value !== field.value;
          return (
            <View
              key={field.label}
              style={[
                styles.comparison,
                { borderBottomColor: colors.hairline },
              ]}
            >
              <View style={styles.compareHeading}>
                <HumText type="row-title" color={colors.textPrimary}>
                  {before.label === field.label ? field.label : w.basis}
                </HumText>
                {changed && (
                  <HumText type="meta" color={colors.tabCurrentFg}>
                    {w.changedValue}
                  </HumText>
                )}
              </View>
              <Value
                label={w.approved}
                value={before.value}
                mono={before.mono ?? false}
                warning={before.warning ?? false}
              />
              <Value
                label={w.proposed}
                value={field.value}
                total={changed}
                mono={field.mono ?? false}
                warning={field.warning ?? false}
              />
            </View>
          );
        })}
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
      <PurchaseField label={w.limit} value={limit} change={setLimit} decimal />
      <Note>{w.limitsOff}</Note>
      <PurchaseField label={w.escalation} value={manager} change={setManager} />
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

export function PurchaseDateField({
  value,
  change,
  disabled,
  timeZone,
  label = w.date,
}: {
  value: string;
  change: (date: string) => void;
  disabled: boolean;
  timeZone: string;
  label?: string;
}) {
  const { platform } = useShell();
  const [picking, setPicking] = useState(false);
  // The picker edits a calendar day at local noon; the site supplies today's date.
  const selected = new Date(
    `${isDay(value) ? value : siteToday(new Date(), timeZone)}T12:00:00`,
  );
  const choose = (date: Date) => {
    change(
      [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((part) => String(part).padStart(2, "0"))
        .join("-"),
    );
  };
  return (
    <View style={ui.body}>
      <Note>{label}</Note>
      <View style={ui.actions}>
        <Button
          disabled={disabled}
          onPress={() => {
            if (platform === "android") {
              DateTimePickerAndroid.open({
                mode: "date",
                value: selected,
                onValueChange: (_, date) => choose(date),
              });
            } else setPicking(!picking);
          }}
        >
          {value ? dayWithYear(value) : w.unknown}
        </Button>
        {value ? (
          <Button
            disabled={disabled}
            onPress={() => {
              change("");
              setPicking(false);
            }}
          >
            {w.clear}
          </Button>
        ) : null}
      </View>
      {picking && !disabled ? (
        <DateTimePicker
          mode="date"
          display="inline"
          value={selected}
          onValueChange={(_, date) => choose(date)}
        />
      ) : null}
    </View>
  );
}

function Editor({
  client,
  draft,
  setDraft,
  editing,
  quote,
  busy,
  timeZone,
  unitsFocus,
}: {
  editing: boolean;
  unitsFocus?: FieldFocus | undefined;
  timeZone: string;
  quote: PurchaseQuote | null | undefined;
  busy: boolean;
  client: PurchaseClient;
  draft: PurchaseDraft;
  setDraft: (v: PurchaseDraft) => void;
}) {
  const units = Number(draft.units);
  const unitsInvalid =
    !/^\d+$/.test(draft.units) ||
    !Number.isSafeInteger(units) ||
    units < 1 ||
    units > MAX_PURCHASE_UNITS;
  const jobInvalid =
    !editing &&
    (!/^\d*$/.test(draft.jobUnits) || Number(draft.jobUnits) > units);
  return (
    <View style={ui.body}>
      <Note>{w.vendor}</Note>
      <View style={ui.actions}>
        {client.offers.map((o) => (
          <PurchaseChoice
            key={o.id}
            label={o.preferred ? `${o.name} · ${w.preferred}` : o.name}
            selected={draft.offer === o.id}
            disabled={busy}
            choose={() => setDraft({ ...draft, offer: o.id })}
          />
        ))}
      </View>
      <PurchaseField
        label={w.units}
        focus={unitsFocus}
        value={draft.units}
        numeric
        disabled={busy}
        error={
          unitsInvalid
            ? t("mobile.purchases.unitsInvalid")
            : !quote && !jobInvalid
              ? w.invalid
              : undefined
        }
        change={(units) => setDraft({ ...draft, units })}
      />
      {editing ? (
        <PurchaseDateField
          value={quote ? (quote.terms.expected_date ?? "") : draft.date}
          disabled={busy}
          timeZone={timeZone}
          change={(date) => setDraft({ ...draft, date })}
        />
      ) : (
        <PurchaseField
          label={w.jobUnits}
          value={draft.jobUnits}
          numeric
          disabled={busy}
          error={jobInvalid ? t("mobile.purchases.jobUnitsInvalid") : undefined}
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
  siteName,
  timeZone,
  top,
  bottom,
  rootBar,
  rootTitle,
  navigation,
}: {
  visible: boolean;
  port?: PurchaseFixturePort;
  online: boolean;
  close: () => void;
  siteName: string;
  timeZone: string;
  top: number;
  bottom: number;
  rootBar: ReactNode;
  rootTitle: ReactNode;
  navigation: (back: string, onBack: () => void) => ReactNode;
}) {
  const [client] = useState(() => purchaseFixture(!port));
  const [writes] = useState(() => purchaseWrites(client, port));
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const { colors, platform, fontScale } = useShell();
  const keyboard = useKeyboardShown();
  const safeBottom = useBottomInset();
  const [orders, setOrders] = useState(!port);
  const [query, setQuery] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PurchaseDraft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const origin = useRef<HostInstance | null>(null);
  const newRequest = useRef<HostInstance | null>(null);
  const queueScroll = useRef<ScrollViewInstance>(null);
  const detailScroll = useRef<ScrollViewInstance>(null);
  const unitsField = useRef<HostInstance>(null);
  const unitsFocused = useRef(false);
  const detailHeight = useRef(0);

  function revealUnits() {
    if (
      platform !== "android" ||
      !unitsFocused.current ||
      !Keyboard.isVisible()
    )
      return;
    const scroll = detailScroll.current;
    const content = scroll?.getInnerViewRef();
    if (!scroll || !content || detailHeight.current <= 0) return;
    unitsField.current?.measureLayout(content, (_x, y, _width, height) => {
      if (!unitsFocused.current || !Keyboard.isVisible()) return;
      // Reveal the label, input and error together above the docked actions.
      scroll.scrollTo({
        y: Math.max(0, y + height + spacing.md - detailHeight.current),
        animated: false,
      });
    });
  }

  function layoutDetail(event: LayoutChangeEvent) {
    detailHeight.current = event.nativeEvent.layout.height;
    revealUnits();
  }
  const queuePosition = useRef(0);
  const [actorControls, setActorControls] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const row = client.rows.find((r) => r.id === id);
  const detail = Boolean(row || draft);
  useLayoutEffect(() => {
    client.online = online;
    if (!online) setConfirm(false);
    refresh();
  }, [client, online]);
  useLayoutEffect(() => {
    if (visible && !detail) {
      const target = origin.current;
      origin.current = null;
      const frame = requestAnimationFrame(() => {
        queueScroll.current?.scrollTo({
          y: queuePosition.current,
          animated: false,
        });
        if (target) AccessibilityInfo.sendAccessibilityEvent(target, "focus");
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [detail, visible]);
  const harness = useContext(PurchaseHarness);
  useLayoutEffect(() => {
    if (visible && online && harness) harness.ready(client, writes, refresh);
  }, [visible, online, harness, client, writes]);
  const back = () => {
    if (writing.current) return;
    Keyboard.dismiss();
    if (confirm) setConfirm(false);
    else if (draft) {
      setDraft(null);
      if (!row) setId(null);
      if (client.notice !== w.sendAgain) client.notice = "";
    } else if (row) {
      setId(null);
      if (client.notice !== w.sendAgain) client.notice = "";
    } else close();
  };
  useBack(back, visible);
  if (!visible) return null;
  const queue = client.rows.filter((r) => !orders || r.orderId);
  const matches = queue.filter((r) =>
    [
      r.id,
      r.orderId,
      (orders ? r.quote : r.original).vendor,
      w[orders ? r.status : r.requestStatus],
      siteName,
      client.site,
      client.part,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const original = !orders && Boolean(row?.orderId);
  const recordStatus = row ? (orders ? row.status : row.requestStatus) : null;
  const quote = draft
    ? id && !row
      ? null
      : client.preview(draft, row)
    : original
      ? row?.original
      : row?.quote;
  const actions =
    row && !original && online && client.online ? client.actions(row) : [];
  const blocked = row && !original ? client.blocked(row) : "";
  const onOrder = row?.status === "dispatched" || actions.includes("dispatch");
  const runWrite = async (write: () => Promise<void>) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      await write();
    } finally {
      writing.current = false;
      setBusy(false);
      refresh();
    }
  };
  const startDraft = (next: PurchaseDraft) => {
    client.notice = "";
    setDraft(next);
  };
  const submit = () =>
    runWrite(async () => {
      if (
        !draft ||
        !online ||
        !client.online ||
        (id && !row) ||
        client.notice === w.sendAgain
      )
        return;
      if (row) {
        if (await writes.act(row, "edit", draft)) setDraft(null);
      } else {
        const next = await writes.submit(draft);
        if (next) {
          setDraft(null);
          setId(next);
        }
      }
    });
  const controls = (
    <View style={ui.body}>
      {client.notice ? <Note>{client.notice}</Note> : null}
      {quote ? (
        <Value
          label={w.total}
          value={`$${quote.terms.total_cost}`}
          mono
          total
        />
      ) : null}
      {!draft && blocked ? <Note>{blocked}</Note> : null}
      <View style={ui.actions}>
        {original && row?.orderId ? (
          <Button onPress={() => setOrders(true)}>{row.orderId}</Button>
        ) : null}
        {confirm ? <Note>{w.dispatchHelp}</Note> : null}
        {draft ? (
          <Action
            onPress={submit}
            disabled={
              !quote ||
              !online ||
              !client.online ||
              busy ||
              client.notice === w.sendAgain
            }
          >
            {row ? w.save : w.submit}
          </Action>
        ) : row ? (
          actions
            .filter((action) => !confirm || action === "dispatch")
            .map((action) => {
              const DecisionButton =
                action === "approve" ||
                action === "create" ||
                action === "dispatch"
                  ? Action
                  : Button;
              return (
                <DecisionButton
                  key={action}
                  disabled={busy}
                  onPress={() => {
                    if (action === "edit") startDraft(client.draft(row));
                    else if (action === "dispatch" && !confirm)
                      setConfirm(true);
                    else
                      void runWrite(async () => {
                        const ok = await writes.act(row, action);
                        if (ok && action === "create") setOrders(true);
                        setConfirm(false);
                      });
                  }}
                >
                  {confirm ? w.confirm : w[action]}
                </DecisionButton>
              );
            })
        ) : null}
        {confirm || draft ? (
          <Button disabled={busy} onPress={back}>
            {w.cancel}
          </Button>
        ) : null}
      </View>
    </View>
  );
  const footerInline = fontScale > 1.35;
  const bottomSpace = keyboard ? 0 : bottom;
  const detailBottom = footerInline
    ? bottomSpace
    : Math.max(0, bottomSpace - safeBottom);
  return (
    <KeyboardAvoidingView
      style={[
        styles.fill,
        { paddingTop: top },
        detail && { backgroundColor: colors.surface },
      ]}
      behavior="padding"
    >
      {detail ? navigation(w.title, back) : rootBar}
      <ScrollView
        ref={queueScroll}
        style={detail ? styles.hidden : styles.fill}
        accessibilityElementsHidden={detail}
        importantForAccessibility={detail ? "no-hide-descendants" : "auto"}
        contentContainerStyle={[styles.body, { paddingBottom: bottomSpace }]}
        keyboardShouldPersistTaps="handled"
        onScroll={(event) => {
          if (!detail)
            queuePosition.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
      >
        <View style={styles.line}>
          <View style={styles.shrink}>{rootTitle}</View>
          {!orders && client.role === "Storekeeper" ? (
            <Action
              ref={newRequest}
              disabled={client.notice === w.sendAgain}
              onPress={() => {
                Keyboard.dismiss();
                origin.current = newRequest.current;
                setId(null);
                startDraft(client.draft());
              }}
            >
              {w.newRequest}
            </Action>
          ) : null}
        </View>
        <View style={styles.line}>
          <BackControl
            label={t("mobile.shell.copy.tabLabels.more")}
            showLabelOnAndroid
            onPress={back}
          />
          <Note>
            {w.fixture} · {client.actor} · {w[client.role]}
          </Note>
        </View>
        {!online || !client.online ? (
          <Note>
            {w.offline} · {w.live}
          </Note>
        ) : null}
        {!port ? (
          <Button onPress={() => setActorControls(!actorControls)}>
            {t("mobile.purchases.fixtureControls")}
          </Button>
        ) : null}
        {actorControls && !port ? (
          <View
            style={[
              ui.card,
              {
                borderColor: colors.hairline,
                backgroundColor: colors.surfaceElevated,
              },
            ]}
          >
            <View style={ui.actions}>
              {!port &&
                purchaseRoles.map((role) => (
                  <PurchaseChoice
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
          </View>
        ) : null}
        {client.inbox.map((key) => (
          <Button
            key={key}
            onPress={() => {
              Keyboard.dismiss();
              setId(key);
              setOrders(
                Boolean(client.rows.find((r) => r.id === key)?.orderId),
              );
            }}
          >{`${w.inbox} · ${key}`}</Button>
        ))}
        {client.notice && !detail ? <Note>{client.notice}</Note> : null}
        <Segments
          choices={[
            { value: "requests", label: w.requests },
            { value: "orders", label: w.orders },
          ]}
          value={orders ? "orders" : "requests"}
          onChange={(value) => setOrders(value === "orders")}
          label={w.title}
          stackLarge
        />
        <View
          style={[
            styles.search,
            {
              backgroundColor: colors.surface,
              borderColor: colors.hairlineStrong,
            },
          ]}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            accessibilityLabel={spokenText(w.search)}
            placeholder={w.search}
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            style={[styles.searchInput, { color: colors.textPrimary }]}
            autoCorrect={false}
          />
          {query ? (
            <Button onPress={() => setQuery("")}>{w.clear}</Button>
          ) : null}
        </View>
        {!matches.length ? (
          <Note>{queue.length ? w.noMatches : w.empty}</Note>
        ) : null}
        {matches.length ? (
          <View
            style={[
              styles.group,
              { borderColor: colors.hairline, backgroundColor: colors.surface },
            ]}
          >
            {matches.map((item, index) => (
              <QueueRow
                key={item.id}
                item={item}
                orders={orders}
                separator={index > 0}
                open={(target) => {
                  Keyboard.dismiss();
                  origin.current = target;
                  if (client.notice === w.submitted) client.notice = "";
                  setId(item.id);
                }}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
      {detail ? (
        <PinnedBarScope
          style={{ marginBottom: detailBottom }}
          bar={
            footerInline ? null : (
              <PinnedActionBar background={colors.surface}>
                {controls}
              </PinnedActionBar>
            )
          }
        >
          {(clearance) => (
            <ScrollView
              key={draft ? "draft" : id}
              ref={detailScroll}
              onLayout={layoutDetail}
              contentContainerStyle={[
                styles.body,
                clearance ? { paddingBottom: clearance + spacing.lg } : null,
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.line}>
                <LargeTitle
                  style={styles.amount}
                  kind="record"
                  text={
                    (orders ? row?.orderId : null) ?? row?.id ?? w.newRequest
                  }
                />
                {recordStatus ? (
                  <RowPill
                    fit
                    pill={{
                      label: w[recordStatus],
                      tone:
                        recordStatus === "pending"
                          ? "amber"
                          : recordStatus === "rejected"
                            ? "redline"
                            : "clear",
                      reason: null,
                    }}
                  />
                ) : null}
              </View>
              <Note>
                {siteName} · {w.fixture}
              </Note>
              {row ? (
                <Note>
                  {w.request} {row.id} · {row.requester} · {w.version}{" "}
                  {row.version}
                </Note>
              ) : null}
              <HumText type="title-section" color={colors.textPrimary}>
                {client.part}
              </HumText>
              <Value label={w.bin} value={client.bin} mono />
              {!online || !client.online ? (
                <Note>
                  {w.offline} · {w.live}
                </Note>
              ) : null}
              <View
                style={[
                  styles.metricsWrap,
                  {
                    backgroundColor: colors.surfaceElevated,
                    borderColor: colors.hairline,
                  },
                ]}
              >
                {(
                  [
                    [w.need, client.demand.needed],
                    [w.pending, client.demand.pending],
                    [w.remaining, client.demand.remaining],
                    [w.onOrder, client.onOrder],
                  ] as const
                ).map(([label, value]) => (
                  <View
                    key={label}
                    style={[
                      styles.metricCell,
                      { flexBasis: fontScale > 1.35 ? "100%" : "45%" },
                    ]}
                  >
                    <HumText type="meta" color={colors.textSecondary}>
                      {label}
                    </HumText>
                    <HumText
                      type="title-section"
                      mono
                      color={colors.textPrimary}
                    >
                      {value}
                    </HumText>
                  </View>
                ))}
              </View>
              {draft ? (
                <>
                  <Value label={w.job} value={client.job} mono />
                  <Editor
                    editing={Boolean(row)}
                    client={client}
                    draft={draft}
                    setDraft={setDraft}
                    quote={quote}
                    busy={busy}
                    timeZone={timeZone}
                    unitsFocus={
                      platform === "android"
                        ? {
                            ref: unitsField,
                            onFocus: () => {
                              unitsFocused.current = true;
                              revealUnits();
                            },
                            onBlur: () => {
                              unitsFocused.current = false;
                            },
                            onLayout: revealUnits,
                          }
                        : undefined
                    }
                  />
                </>
              ) : null}
              {row?.jobs.map((job) => (
                <Value
                  key={job.work_order_id}
                  label={job.work_order_id}
                  value={`${w.jobUnits} · ${job.units}`}
                />
              ))}
              {quote ? (
                <PurchaseQuoteView
                  quote={quote}
                  approved={
                    !original &&
                    row?.approved &&
                    (draft || row.status === "pending")
                      ? row.approved
                      : undefined
                  }
                />
              ) : !draft ? (
                <Note error>{w.invalid}</Note>
              ) : null}
              {quote &&
              !original &&
              row?.approved &&
              (draft || row.status === "pending") &&
              purchaseIncrease(row.approved.terms, quote.terms) ? (
                <Reapproval before={row.approved} after={quote} />
              ) : null}
              {!draft && !original && row && onOrder ? (
                <Value
                  label={
                    row.status === "dispatched" ? w.onOrder : w.afterDispatch
                  }
                  value={String(row.quote.terms.stock_units)}
                />
              ) : null}
              {!draft && !confirm && actions.includes("dispatch") ? (
                <Note>{w.dispatchHelp}</Note>
              ) : null}
              {row && !draft ? (
                <PurchaseActivity
                  key={JSON.stringify([row.id, client.actor, client.role])}
                  row={row}
                  client={client}
                  refresh={refresh}
                  order={Boolean(row.orderId && !original && visible)}
                  writes={writes}
                  timeZone={timeZone}
                />
              ) : null}
              {footerInline ? controls : null}
            </ScrollView>
          )}
        </PinnedBarScope>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Reapproval({
  before,
  after,
}: {
  before: PurchaseQuote;
  after: PurchaseQuote;
}) {
  const b = before.terms;
  const a = after.terms;
  const delta = BigInt(a.total_minor) - BigInt(b.total_minor);
  const unitIncrease =
    BigInt(a.pack_price.replace(".", "")) * BigInt(b.pack_size) >
    BigInt(b.pack_price.replace(".", "")) * BigInt(a.pack_size);
  return (
    <View style={ui.body}>
      <Note>{w.reapproval}</Note>
      {b.vendor_id !== a.vendor_id ? (
        <Note>
          {t("mobile.purchases.vendorChanged", {
            before: before.vendor,
            after: after.vendor,
          })}
        </Note>
      ) : null}
      {a.stock_units > b.stock_units ? (
        <Note>
          {t("mobile.purchases.unitsIncreased", {
            count: a.stock_units - b.stock_units,
          })}
        </Note>
      ) : null}
      {delta > 0n ? (
        <Note>
          {t("mobile.purchases.costIncreased", {
            amount: `$${formatMinor(delta)}`,
          })}
        </Note>
      ) : null}
      {unitIncrease ? (
        <Note>{t("mobile.purchases.unitCostIncreased")}</Note>
      ) : null}
    </View>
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
  timeZone,
  writes,
}: ActivityProps & {
  order: boolean;
  timeZone: string;
  writes: ReturnType<typeof purchaseWrites>;
}) {
  const { colors } = useShell();
  const [kind, setKind] = useState<string | null>(null);
  const [thread, setThread] = useState<{
    comments: PurchaseComment[];
    mayComment: boolean;
  }>();
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const online = client.online;
  const persistent = writes.persistentComments;
  const access = useContext(PhoneComments);
  const orderId = access && writes.commentOrderId(row, access.siteId);
  const scope =
    access && orderId
      ? JSON.stringify([
          access.viewer.id,
          access.siteId,
          access.viewer.roles,
          client.role,
          orderId,
        ])
      : null;
  const allowedScope = useRef<string | null>(null);
  const composerScope = useRef<string | null>(null);
  useLayoutEffect(() => {
    composerScope.current = scope;
    return () => {
      composerScope.current = null;
    };
  }, [scope]);
  const queuePhoto =
    !online &&
    scope &&
    scope === allowedScope.current &&
    orderId &&
    access?.queuePurchasePhoto
      ? (body: string, uri: string) =>
          access.queuePurchasePhoto?.(
            orderId,
            body,
            uri,
            () =>
              composerScope.current === scope &&
              writes.commentOrderId(row, access.siteId) === orderId,
          ) ?? Promise.resolve(w.denied)
      : undefined;
  const queued =
    order && access && orderId
      ? access.store
          .outbox()
          .some(
            ({ change, receipt }) =>
              change.table === "comment" &&
              change.site_id === access.siteId &&
              change.fields.purchase_order_id === orderId &&
              change.fields.photos !== undefined &&
              (!receipt || receipt.outcome === "late"),
          )
      : false;
  useEffect(() => {
    setThread(undefined);
    setUnavailable(false);
    if (!persistent || !order || !online) return;
    let active = true;
    void writes.orderComments(row).then(
      (value) => {
        if (active) {
          allowedScope.current = value.mayComment ? scope : null;
          setThread(value);
        }
      },
      () => {
        if (active) {
          allowedScope.current = null;
          setUnavailable(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [persistent, order, online, row, writes, retry, scope]);
  const comments = order
    ? persistent
      ? online
        ? (thread?.comments ?? [])
        : []
      : client.comments(row)
    : [];
  async function change(
    change: NonNullable<Parameters<typeof writes.orderComments>[1]>,
  ) {
    setBusy(true);
    try {
      setThread(await writes.orderComments(row, change));
      return "";
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "not_found") {
        setThread(undefined);
        setUnavailable(true);
        return w.denied;
      }
      return code === "comment_edit_window" ? w.late : w.badComment;
    } finally {
      setBusy(false);
    }
  }
  const controls = {
    change: persistent ? change : undefined,
    busy:
      busy || (persistent && !queuePhoto && (!online || !thread?.mayComment)),
    queuePhoto,
    photos: writes.commentPhotos,
    onPhotoUploaded: () => setRetry((value) => value + 1),
  };
  const items = [
    ...comments.map((comment) => ({ comment, at: comment.at })),
    ...(order && kind === "Comments"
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
        <KindFilter
          chips={[
            {
              value: null,
              label: t("mobile.audit.copy.activity.all"),
              count: row.history.length + comments.length,
            },
            // i18n-ignore: Internal audit kind key. The label uses localized copy.
            { value: "Comments", label: w.comments, count: comments.length },
          ]}
          value={kind}
          onChange={setKind}
        />
      ) : null}
      {order && persistent && (unavailable || !online) ? (
        <View style={ui.actions}>
          <Note error>{online ? w.denied : w.live}</Note>
          {online ? (
            <Button onPress={() => setRetry((n) => n + 1)}>{w.retry}</Button>
          ) : null}
        </View>
      ) : null}
      {queued && <Note>{w.queued}</Note>}
      {!items.length && (!order || !persistent || thread) ? (
        <Note>{w.empty}</Note>
      ) : null}
      {items.map((item) => {
        if ("comment" in item)
          return (
            <CommentCard
              key={item.comment.id}
              {...controls}
              item={item.comment}
              client={client}
              row={row}
              refresh={refresh}
              timeZone={timeZone}
            />
          );
        const h = item.event;
        return (
          <View
            key={`${h.version}/${h.at}/${h.action}`}
            style={[styles.event, { borderBottomColor: colors.hairline }]}
          >
            <Icon name="history" size={20} color={colors.textSecondary} />
            <View style={styles.shrink}>
              <HumText type="row-title" color={colors.textPrimary}>
                {h.action}
              </HumText>
              <Note>
                {h.actor} · {timeText(h.at, new Date(), timeZone)} · {w.version}{" "}
                {h.version}
              </Note>
            </View>
          </View>
        );
      })}
      {order &&
      (persistent
        ? (online && thread?.mayComment) || queuePhoto
        : can(client.role, "commentOnRecords")) ? (
        <Composer {...controls} client={client} row={row} refresh={refresh} />
      ) : null}
    </View>
  );
}

type CommentItem = PurchaseComment;
type CommentControls = {
  change:
    | ((
        input: NonNullable<
          Parameters<ReturnType<typeof purchaseWrites>["orderComments"]>[1]
        >,
      ) => Promise<string>)
    | undefined;
  busy: boolean;
  photos?: ReturnType<typeof purchaseWrites>["commentPhotos"];
  queuePhoto?: ((body: string, uri: string) => Promise<string>) | undefined;
  onPhotoUploaded?: () => void;
};

function CommentCard({
  item,
  client,
  row,
  refresh,
  timeZone,
  change,
  busy,
  photos,
}: ActivityProps & CommentControls & { item: CommentItem; timeZone: string }) {
  const { colors } = useShell();
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState(false);
  const [failure, setFailure] = useState("");
  return (
    <View style={[styles.comment, { borderBottomColor: colors.hairline }]}>
      <View style={styles.line}>
        <Icon name="comment" size={20} color={colors.textSecondary} />
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.shrink}
        >
          {item.author}
        </HumText>
      </View>
      <Note>
        {timeText(item.at, new Date(), timeZone)}
        {!item.withdrawn &&
        (item.previous.length > 0 || ("edited" in item && item.edited === true))
          ? ` · ${t("mobile.comments.edited")}`
          : ""}
        {item.queued ? ` · ${w.queued}` : ""}
      </Note>
      <HumText type="body" color={colors.textPrimary}>
        {item.withdrawn ? w.withdrawn : item.body}
      </HumText>
      {!item.withdrawn &&
        photos &&
        item.photos?.map((id) => (
          <Image
            key={id}
            source={photos.content(id)}
            accessibilityLabel={spokenText(t("mobile.comments.photo"))}
            style={{ width: 72, height: 72, borderRadius: radius.sm }}
          />
        ))}
      {item.previous.length > 0 &&
      (change !== undefined ||
        client.role === "Admin" ||
        client.role === "Manager") ? (
        <>
          <View style={ui.actions}>
            <PurchaseChoice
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
      {failure ? <Note error>{failure}</Note> : null}
      {item.mine && !item.withdrawn ? (
        editing ? (
          <Composer
            change={change}
            busy={busy}
            client={client}
            row={row}
            refresh={refresh}
            edit={item}
            finish={() => setEditing(false)}
          />
        ) : (
          <View style={ui.actions}>
            {item.editable ? (
              <Button disabled={busy} onPress={() => setEditing(true)}>
                {w.editComment}
              </Button>
            ) : null}
            <Button
              disabled={busy}
              onPress={async () => {
                if (change) {
                  setFailure(await change({ withdraw: item.id }));
                  return;
                }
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
  change,
  busy,
  photos,
  queuePhoto,
  onPhotoUploaded,
}: ActivityProps &
  CommentControls & { edit?: CommentItem; finish?: () => void }) {
  const { colors } = useShell();
  const [body, setBody] = useState(edit?.body ?? "");
  const [refused, setRefused] = useState("");
  const [camera, setCamera] = useState(false);
  const [uri, setUri] = useState<string>();
  const [draft, setDraft] = useState<{
    postId: string;
    photo: PurchaseCommentPhotoDraft;
  }>();
  const [posting, setPosting] = useState(false);
  const inFlight = useRef(false);
  const posted = useRef(false);
  const post = async () => {
    if (busy || inFlight.current) return;
    if (queuePhoto && uri && !edit && !draft) {
      inFlight.current = true;
      setPosting(true);
      setRefused("");
      try {
        const problem = await queuePhoto(body, uri);
        if (problem) setRefused(problem);
        else {
          setBody("");
          setUri(undefined);
          refresh();
        }
      } catch {
        setRefused(w.badComment);
      } finally {
        inFlight.current = false;
        setPosting(false);
      }
      return;
    }
    if (change && photos && uri && !edit) {
      inFlight.current = true;
      setPosting(true);
      setRefused("");
      try {
        let attempt = draft;
        if (!attempt) {
          const size = new File(uri).size;
          if (!size || !Number.isSafeInteger(size))
            throw new Error("photo_size");
          attempt = {
            postId: newDeviceId(),
            photo: {
              id: newDeviceId(),
              byte_size: size,
              part_size: MEDIA_PART_BYTES,
              part_count: partCountOf(size, MEDIA_PART_BYTES),
              mime_type: MEDIA_MIME_TYPES.photo,
              digest: await fileDigest(uri, size, MEDIA_PART_BYTES, readPart),
            },
          };
          setDraft(attempt);
        }
        if (!posted.current) {
          const failure = await change({ body, ...attempt });
          if (failure) {
            setRefused(failure);
            return;
          }
          posted.current = true;
        }
        const { photo } = attempt;
        for (let index = 0; index < photo.part_count; index++) {
          const offset = index * photo.part_size;
          const size = Math.min(photo.part_size, photo.byte_size - offset);
          const bytes = await readPart(uri, offset, size);
          await photos.putPart(photo.id, index, bytes, sha256Hex(bytes));
        }
        setUri(undefined);
        setDraft(undefined);
        posted.current = false;
        setBody("");
        onPhotoUploaded?.();
      } catch {
        setRefused(
          posted.current ? t("mobile.comments.uploadFailed") : w.badComment,
        );
      } finally {
        inFlight.current = false;
        setPosting(false);
      }
      return;
    }
    const id = refused === w.late ? undefined : edit?.id;
    if (change) {
      const failure = await change({ body, ...(id ? { id } : {}) });
      if (failure) {
        setRefused(failure);
        return;
      }
    } else if (!client.comment(row, body, id)) {
      setRefused(client.notice);
      client.notice = "";
      refresh();
      return;
    }
    setBody("");
    setRefused("");
    finish?.();
    refresh();
  };
  return (
    <View style={ui.body}>
      {camera && (
        <PhotoCamera
          onClose={() => setCamera(false)}
          onTaken={(next) => {
            setUri(next);
            setCamera(false);
          }}
        />
      )}
      {uri && (
        <Image
          source={{ uri }}
          accessibilityLabel={spokenText(t("mobile.comments.photo"))}
          style={{ width: 72, height: 72, borderRadius: radius.sm }}
        />
      )}
      <TextInput
        multiline
        editable={!draft && !posting}
        autoFocus={Boolean(edit)}
        value={body}
        onChangeText={setBody}
        accessibilityLabel={spokenText(edit ? w.editComment : w.postComment)}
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
        {photos &&
          !edit &&
          !draft &&
          !posting &&
          (uri ? (
            <Button onPress={() => setUri(undefined)}>
              {t("mobile.comments.removePhoto")}
            </Button>
          ) : (
            <Button onPress={() => setCamera(true)}>
              {t("mobile.comments.attachPhoto")}
            </Button>
          ))}
        <Button
          disabled={
            busy ||
            posting ||
            !body.trim() ||
            (Boolean(queuePhoto) && (!uri || Boolean(draft)))
          }
          onPress={post}
        >
          {draft && refused
            ? t("mobile.comments.retry")
            : refused === w.late
              ? w.postNew
              : edit
                ? w.save
                : w.postComment}
        </Button>
        {finish ? <Button onPress={finish}>{w.discard}</Button> : null}
      </View>
    </View>
  );
}

function QueueRow({
  item,
  orders,
  separator,
  open,
}: {
  item: PurchaseEntry;
  orders: boolean;
  separator: boolean;
  open: (node: HostInstance | null) => void;
}) {
  const { colors } = useShell();
  const ref = useRef<HostInstance | null>(null);
  const quote = orders ? item.quote : item.original;
  const status = orders ? item.status : item.requestStatus;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      onPress={() => open(ref.current)}
      style={({ pressed }) => [
        styles.queueRow,
        { backgroundColor: pressed ? colors.surfaceElevated : colors.surface },
        separator && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.line}>
        <HumText
          type="row-title"
          color={colors.textPrimary}
          style={styles.shrink}
        >
          {quote.vendor}
        </HumText>
        <HumText
          mono
          type="row-title"
          color={colors.textPrimary}
          style={styles.amount}
        >
          ${quote.terms.total_cost}
        </HumText>
      </View>
      <View style={styles.line}>
        <HumText type="meta" mono color={colors.textSecondary}>
          {orders ? item.orderId : item.id}
        </HumText>
        {status === "pending" ? (
          <RowPill
            fit
            pill={{ label: w.pending, tone: "amber", reason: null }}
          />
        ) : (
          <Note>{w[status]}</Note>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: "none" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  shrink: { flexShrink: 1, flexGrow: 1, gap: spacing.unit },
  metricsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  metricCell: { flexGrow: 1, minWidth: 96, gap: spacing.unit },
  compareHeading: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: spacing.sm,
  },
  comparison: {
    padding: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  group: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  queueRow: { minHeight: 60, padding: spacing.lg, gap: spacing.unit },
  pair: {
    minHeight: 48,
    padding: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stackedPair: { flexDirection: "column", alignItems: "stretch" },
  pairText: { flexShrink: 1, flexGrow: 1, flexBasis: 0 },
  right: { textAlign: "right" },
  amount: { flexShrink: 1 },
  search: {
    minHeight: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  searchInput: { minHeight: 48, flex: 1, fontSize: 16 },
  event: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    minHeight: 48,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  comment: {
    minHeight: 48,
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  field: {
    minHeight: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
    padding: spacing.sm,
    fontSize: 16,
  },
  body: { padding: spacing.lg, gap: spacing.md },
});
