import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import {
  iconSize,
  nativeFontFamilies,
  phoneSizes,
  radius,
  spacing,
} from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { Segments } from "../asset-types/ui";
import { ActionButton } from "../shell/action-button";
import { Icon, type IconName } from "../shell/icons";
import {
  chip,
  largeTextScale,
  recordTextMaxScale,
  rootTitleMaxScale,
  screenMargin,
  wholeWordScale,
} from "../shell/layout.ts";
import { HumText, LargeTitle, Press, useShell } from "../shell/ui";
import { RailCard } from "./blocks";
import { workOrderCopy } from "./copy.ts";
import { formatPhoneDuration } from "./hold-model.ts";
import {
  activeFilters,
  clockText,
  type ListChoice,
  runningJobOf,
  startingChoice,
  workListOf,
  workRowOf,
} from "./list.ts";
import { unbroken } from "./model.ts";
import { firstUnrecordedStep } from "./record-page.ts";
import { WorkFilterSheet } from "./WorkFilterSheet";
import { WorkOrderRow } from "./WorkOrderRow";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";

/** A control's icon. Its target reaches past it on every side. */
const toolIcon = 22;

function useClock(every: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

function Tool({
  icon,
  label,
  marked = false,
  expanded,
  onPress,
}: {
  icon: IconName;
  label: string;
  marked?: boolean;
  expanded?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const size = phoneSizes.target[platform];
  return (
    <Press
      label={label}
      state={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={[styles.tool, { width: size, height: size }]}
    >
      <Icon
        name={icon}
        size={toolIcon}
        color={marked ? colors.focus : colors.textPrimary}
      />
      {marked ? (
        <View
          style={[
            styles.mark,
            { backgroundColor: colors.focus, borderColor: colors.canvas },
          ]}
        />
      ) : null}
    </Press>
  );
}

function Search({
  query,
  field,
  onChange,
  onClose,
}: {
  query: string;
  field: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  onChange: (query: string) => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const [focused, setFocused] = useState(false);
  const size = phoneSizes.target[platform];
  return (
    <View
      style={[
        styles.search,
        {
          minHeight: size,
          backgroundColor: colors.surface,
          borderColor: focused ? colors.focus : colors.hairlineStrong,
        },
      ]}
    >
      <Icon
        name="search"
        size={iconSize.standard}
        color={colors.textSecondary}
      />
      <TextInput
        ref={field}
        autoFocus
        accessibilityLabel={spokenText(t("mobile.workQueue.find"))}
        placeholder={t("mobile.workQueue.find")}
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        returnKeyType="search"
        value={query}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        selectionColor={colors.focus}
        style={[styles.input, { color: colors.textPrimary }]}
      />
      <Press
        label={
          query
            ? t("mobile.work-orders.WorkOrdersScreen.clearSearch")
            : t("mobile.work-orders.list.searchClose")
        }
        onPress={() => {
          if (!query) return onClose();
          onChange("");
          field.current?.focus();
        }}
        style={[styles.tool, { width: size, height: size }]}
      >
        <Icon
          name="close"
          size={iconSize.standard}
          color={colors.textSecondary}
        />
      </Press>
    </View>
  );
}

/** Ticks by itself, so a second passing redraws only these digits. */
function RunningClock({ since }: { since: string }) {
  const { colors } = useShell();
  const now = useClock(1000);
  return (
    <HumText
      type="title-section"
      tabular
      color={colors.railText}
      // One figure, whole: beside the title or, at large text, under it.
      lines={{ normal: 1, large: 1 }}
      style={styles.clock}
    >
      {clockText(now - Date.parse(since))}
    </HumText>
  );
}

function RunningJob({
  title,
  step,
  since,
  now,
  onPress,
}: {
  title: string;
  step: string | null;
  since: string;
  now: number;
  onPress: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const large = fontScale >= largeTextScale;
  return (
    <RailCard
      label={[
        t("mobile.work-orders.list.running"),
        title,
        step,
        formatPhoneDuration(Math.max(0, now - Date.parse(since))),
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={styles.running}
    >
      <View style={[styles.runningWords, large && styles.runningStack]}>
        <View style={large ? undefined : styles.fill}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.railText}
            lines={{ normal: 1, large: "wrap" }}
            maxScale={wholeWordScale(
              title,
              type.rowTitle.fontSize,
              width -
                screenMargin * 2 -
                phoneSizes.panel.padding * 2 -
                iconSize.standard -
                spacing.md,
            )}
          >
            {unbroken(title)}
          </HumText>
          {step ? (
            <HumText
              type="body"
              text={type.rowMeta}
              tabular
              color={colors.railTextQuiet}
            >
              {step}
            </HumText>
          ) : null}
        </View>
        <RunningClock since={since} />
      </View>
      <Icon
        name="chevron-right"
        size={iconSize.standard}
        color={colors.railTextQuiet}
      />
    </RailCard>
  );
}

function FilterChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  const { colors, type, platform } = useShell();
  return (
    <Press
      label={t("mobile.work-orders.list.remove", { filter: label })}
      onPress={onRemove}
      hitSlop={(phoneSizes.target[platform] - chip.height) / 2}
      style={[styles.chip, { backgroundColor: colors.focusBg }]}
    >
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.focus}
        style={[styles.shrink, styles.strong]}
      >
        {label}
      </HumText>
      <Icon name="close" size={iconSize.compact} color={colors.focus} />
    </Press>
  );
}

/** What there is to say in place of the rows, and at most one thing to do. */
function Notice({
  title,
  body,
  action,
  problem = false,
}: {
  title: string;
  body?: string | null;
  action?: { label: string; onPress: () => void } | null;
  /** Something went wrong, so it gets a card and its action leads. */
  problem?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        problem && [
          styles.problem,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ],
      ]}
    >
      <View style={styles.noticeWords}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {title}
        </HumText>
        {body ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {body}
          </HumText>
        ) : null}
      </View>
      {action ? (
        <ActionButton
          tone={problem ? "primary" : "secondary"}
          size="list"
          label={action.label}
          onPress={action.onPress}
          style={styles.noticeAction}
        />
      ) : null}
    </View>
  );
}

/** The tabs and rows to come, at the sizes they will have. */
function LoadingRows() {
  const { colors, type, platform, fontScale } = useShell();
  const bone = { backgroundColor: colors.skeleton };
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spokenText(t("mobile.work-orders.list.loading"))}
      accessibilityState={{ busy: true }}
    >
      <View
        style={[
          bone,
          {
            height: phoneSizes.tabs.height[platform],
            borderRadius: phoneSizes.tabs.radius,
          },
        ]}
      />
      <View style={styles.rows}>
        {[62, 48, 70, 55, 66, 50, 60, 44].map((width, i) => (
          <View
            key={`${i}-${width}`}
            style={[
              styles.loadingRow,
              {
                borderBottomColor: colors.hairline,
                height:
                  phoneSizes.row.paddingVertical * 2 +
                  (type.rowTitle.lineHeight + 26) * fontScale +
                  1,
              },
            ]}
          >
            <View style={[bone, styles.bone, { width: `${width}%` }]} />
            <View
              style={[
                bone,
                styles.bone,
                { width: `${Math.round(width * 0.6)}%` },
              ]}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/** The title and its controls. A page with no list shows the title alone. */
export function WorkListTitle({
  shown = true,
  children,
}: {
  /** Off where the page around the list has its own title: just the controls. */
  shown?: boolean;
  children?: ReactNode;
}) {
  return (
    <View style={styles.top}>
      {shown ? (
        <LargeTitle
          text={t("mobile.work-orders.list.title")}
          kind="root"
          maxScale={rootTitleMaxScale}
        />
      ) : null}
      {children}
    </View>
  );
}

export function WorkOrderList({
  titled,
  data,
  loaded,
  offline,
  failure,
  add,
  onOpen,
  onOpenWeek,
}: {
  /** The Work tab's own title. Home has one of its own above the list. */
  titled: boolean;
  data: PhoneWorkOrders;
  /** This phone has had the site's work orders at least once. */
  loaded: boolean;
  offline: boolean;
  /** The first load failed: what is safe, and how to try again. */
  failure: { body: string; label: string; retry: () => void } | null;
  /** Offered when no work is open. */
  add: { label: string; onPress: () => void } | null;
  onOpen: (id: string) => void;
  onOpenWeek?: () => void;
}) {
  const { colors, type, platform, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const [choice, setChoice] = useState<ListChoice>(startingChoice);
  const [searching, setSearching] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const field = useRef<React.ComponentRef<typeof TextInput>>(null);
  const now = useClock(60_000);

  const list = workListOf(data, choice, now);
  const on = activeFilters(choice);
  const query = choice.query.trim();
  const narrowed = choice.mine || choice.unplanned;
  const running = runningJobOf(data.orders, data.personId, (id) =>
    data.timeSheetOf(id, new Date(now).toISOString()),
  );
  const checklist = running ? data.checklist?.read(running.order) : undefined;
  const step =
    running && checklist?.known && !data.route?.read(running.order, checklist)
      ? firstUnrecordedStep(checklist.state)
      : null;

  const clearSearch = () => setChoice({ ...choice, query: "" });
  const showOpen = {
    label: t("mobile.work-orders.list.showOpen"),
    onPress: () => setChoice({ ...choice, tab: "open" }),
  };
  const empty = narrowed ? (
    <Notice
      title={
        query ? workOrderCopy.noMatches(query) : t("mobile.workQueue.none")
      }
      action={{
        label: t("mobile.workQueue.clear"),
        onPress: () =>
          setChoice({ ...choice, query: "", mine: false, unplanned: false }),
      }}
    />
  ) : query ? (
    <Notice
      title={workOrderCopy.noMatches(query)}
      action={{
        label: t("mobile.work-orders.WorkOrdersScreen.clearSearch"),
        onPress: clearSearch,
      }}
    />
  ) : choice.tab === "waiting" ? (
    <Notice title={t("mobile.work-orders.list.noneReady")} action={showOpen} />
  ) : choice.tab === "closed" ? (
    <Notice
      title={workOrderCopy.noClosedTitle}
      body={workOrderCopy.noClosedBody}
      action={showOpen}
    />
  ) : (
    <Notice title={workOrderCopy.noOpenTitle} action={add} />
  );

  return (
    <View>
      <WorkListTitle shown={titled}>
        <View
          style={[
            styles.tools,
            // The last icon, not its target, ends on the margin.
            { marginRight: (toolIcon - phoneSizes.target[platform]) / 2 },
          ]}
        >
          {onOpenWeek ? (
            <Press
              label={t(
                "mobile.work-orders.WorkOrdersScreen.WorkOrdersList.label",
              )}
              largeContentTitle={t("mobile.workQueue.week")}
              onPress={onOpenWeek}
              style={[styles.week, { minHeight: phoneSizes.target[platform] }]}
            >
              <Icon
                name="calendar"
                size={iconSize.standard}
                color={colors.focus}
              />
              <HumText
                type="body-large"
                text={type.rowTitle}
                color={colors.focus}
                // Never larger than the title it sits beside.
                maxScale={recordTextMaxScale}
                style={styles.shrink}
              >
                {t("mobile.workQueue.week")}
              </HumText>
            </Press>
          ) : null}
          <Tool
            icon="search"
            label={t("mobile.work-orders.list.search")}
            expanded={searching}
            onPress={() => {
              if (searching) field.current?.focus();
              else setSearching(true);
            }}
          />
          <Tool
            icon="sliders"
            label={
              on.length > 0
                ? t("mobile.work-orders.list.filterOn", { count: on.length })
                : t("mobile.work-orders.list.filter")
            }
            marked={on.length > 0}
            onPress={() => setFiltering(true)}
          />
        </View>
      </WorkListTitle>
      {searching ? (
        <Search
          query={choice.query}
          field={field}
          onChange={(text) => setChoice({ ...choice, query: text })}
          onClose={() => setSearching(false)}
        />
      ) : null}
      {loaded ? (
        <>
          <Segments
            tablist
            label={workOrderCopy.views}
            choices={[
              {
                value: "open",
                label: t("mobile.work-orders.list.open"),
                count: list.counts.open,
              },
              {
                value: "waiting",
                label: t("mobile.work-orders.list.notReady"),
                count: list.counts.waiting,
              },
              {
                value: "closed",
                label: t("mobile.work-orders.list.history"),
                count: list.counts.closed,
              },
            ]}
            value={choice.tab}
            onChange={(tab) => setChoice({ ...choice, tab })}
          />
          {running ? (
            <RunningJob
              title={running.order.title}
              step={
                step && checklist?.known
                  ? t("mobile.today.continue", {
                      number: step.number,
                      total: checklist.state.total,
                    })
                  : null
              }
              since={running.since}
              now={now}
              onPress={() => onOpen(running.order.id)}
            />
          ) : null}
          {on.length > 0 || query ? (
            <View style={styles.chips}>
              {on.map(({ key, label, without }) => (
                <FilterChip
                  key={key}
                  label={label}
                  onRemove={() => setChoice(without)}
                />
              ))}
              {narrowed || query ? (
                <HumText
                  accessibilityLiveRegion="polite"
                  type="body"
                  text={type.rowMeta}
                  tabular
                  color={colors.textSecondary}
                >
                  {t("mobile.workQueue.results", {
                    shown: list.rows.length,
                    total: list.counts[choice.tab],
                  })}
                </HumText>
              ) : null}
            </View>
          ) : null}
          {list.rows.length > 0 ? (
            <View style={styles.rows}>
              {list.rows.map((order) => (
                <WorkOrderRow
                  key={order.id}
                  row={workRowOf(order, data, {
                    now,
                    plan: choice.plan,
                    large,
                  })}
                  onPress={() => onOpen(order.id)}
                />
              ))}
            </View>
          ) : (
            empty
          )}
        </>
      ) : failure ? (
        <Notice
          title={t("mobile.work-orders.list.failed")}
          body={failure.body}
          action={{ label: failure.label, onPress: failure.retry }}
          problem
        />
      ) : offline ? (
        <Notice
          title={t("mobile.work-orders.list.offline")}
          body={t("mobile.work-orders.list.offlineBody")}
        />
      ) : (
        <LoadingRows />
      )}
      {filtering ? (
        <WorkFilterSheet
          choice={choice}
          list={list}
          onChange={setChoice}
          onClose={() => setFiltering(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  top: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    marginBottom: spacing.sm,
  },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flexGrow: 1,
  },
  tool: { alignItems: "center", justifyContent: "center" },
  mark: {
    position: "absolute",
    top: 8,
    right: 7,
    width: 10,
    height: 10,
    borderWidth: 2,
    borderRadius: 5,
  },
  week: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm - 2,
    paddingHorizontal: spacing.sm,
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderWidth: 1,
    borderRadius: phoneSizes.tabs.radius,
    marginBottom: spacing.md,
  },
  input: {
    flex: 1,
    fontFamily: nativeFontFamilies.sans,
    fontSize: 16,
    paddingVertical: spacing.sm,
  },
  running: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  runningWords: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  runningStack: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  clock: {
    flexShrink: 0,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "600",
    letterSpacing: 0,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm - 2,
    minHeight: chip.height,
    maxWidth: "100%",
    paddingHorizontal: spacing.md,
    // A second line at large text stays clear of the corner.
    borderRadius: chip.height / 2,
  },
  rows: { marginTop: spacing.unit },
  notice: { gap: spacing.lg, marginTop: spacing.xl },
  problem: {
    marginTop: spacing.sm,
    padding: phoneSizes.panel.padding,
    borderWidth: 1,
    borderRadius: phoneSizes.card.radius,
  },
  noticeWords: { gap: spacing.unit },
  noticeAction: { alignSelf: "flex-start", paddingHorizontal: spacing.lg },
  loadingRow: {
    justifyContent: "center",
    gap: spacing.md,
    borderBottomWidth: 1,
    paddingLeft: phoneSizes.sidePadding + spacing.sm,
  },
  bone: { height: 12, borderRadius: radius.sm },
});
