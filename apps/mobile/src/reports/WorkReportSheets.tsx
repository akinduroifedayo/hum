import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  type BacklogFilterField,
  type BacklogFilters,
  backlogChoiceText,
  backlogFilterFields,
  backlogReportCopy,
  creditedWords,
  formatLocale,
  spokenText,
  WEEKDAY_SHORT,
} from "@hum/session";
import {
  type DatedWorkReport,
  dayCount,
  WORK_MOVES_PAGE,
  type WorkBucketRead,
  type WorkDates,
  workFilterCount,
  workPresets,
  workRowSize,
} from "@hum/session/work-report";
import {
  type WorkDaysAt,
  workDatesName,
  workDay,
  workJobsCounts,
  workJobsEmpty,
  workJobsTitle,
  workMoreText,
} from "@hum/session/work-report-words";
import { phoneSizes, spacing } from "@hum/tokens";
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import {
  FormSheet,
  OptionSheet,
  type SheetOption,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { Chip } from "../audit/ui";
import { ChoiceField, FieldGroup } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { DetentSheet, SheetScrollView } from "../shell/DetentSheet";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { SheetCard, SheetScrim, useSheetMotion } from "../shell/sheet-motion";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { SheetHeader } from "../sites/ui";
import {
  type CalendarDay,
  calendarWeeks,
  type DatesDraft,
  draftDates,
  FIRST_PRESETS,
  type FilterName,
  type JobRow,
  jobRow,
  kindChoices,
  monthStep,
  openDatesDraft,
  pickDay,
  pickEnd,
  pickPreset,
  type WorkFilterChoices,
} from "./work-report-model.ts";
import {
  type JobsState,
  moveKey,
  type WorkAnswer,
  type WorkReportStore,
} from "./work-report-store.ts";

const moveFocus = (node: HostInstance | null) => {
  if (node) AccessibilityInfo.sendAccessibilityEvent(node, "focus");
};

/**
 * Says each failure that shows, though its words are the same. Android says the
 * first by itself as it comes on screen; an iPhone says none. 0 is no failure.
 */
export function useSaid(words: string, failures: number) {
  const { platform } = useShell();
  const last = useRef(0);
  useEffect(() => {
    const was = last.current;
    last.current = failures;
    if (failures === 0 || failures === was) return;
    if (was !== 0 || platform === "ios")
      AccessibilityInfo.announceForAccessibility(words);
  }, [words, failures, platform]);
}

/** How far down a list was left, and where its row then stood on screen. */
export interface JobsPlace {
  y: number;
  gap: number;
}

/** The jobs behind a figure: one row for each move, newest first. */
export function WorkJobsSheet({
  store,
  answer,
  jobs,
  report,
  row,
  at,
  timeZone,
  online,
  openable,
  left,
  onOpenOrder,
  onClose,
}: {
  store: WorkReportStore;
  /** What is drawn here, for a press to say what it was on. */
  answer: WorkAnswer;
  jobs: JobsState;
  report: DatedWorkReport;
  row: WorkBucketRead | null;
  at: WorkDaysAt;
  timeZone: string;
  online: boolean;
  openable: ReadonlySet<string> | null;
  /** Where this list was left. Read as it opens, then forgotten. */
  left: RefObject<JobsPlace | null>;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const bottom = useBottomInset();
  const title = useRef<HostInstance>(null);
  const [place] = useState(() => left.current);
  const y = useRef(place?.y ?? 0);
  const scroll = useRef<ScrollViewInstance>(null);
  const rowsTop = useRef(0);
  const tops = useRef(new Map<string, number>());
  /** Where the row to come back to belongs on screen; null to leave the list. */
  const held = useRef(place?.gap ?? null);
  /**
   * Where this list has put itself, to tell those from the person's scroll.
   * All since that scroll: one place can be told after the next is set.
   */
  const own = useRef([y.current]);
  const backRow = useRef<HostInstance>(null);
  const { back } = jobs;
  /** Puts the row back where it stood, wherever newer moves have put it. */
  const settle = useCallback((key: string | null) => {
    const top = key === null ? undefined : tops.current.get(key);
    if (top === undefined || held.current === null) return;
    const to = Math.max(0, rowsTop.current + top - held.current);
    if (to !== own.current.at(-1)) own.current.push(to);
    scroll.current?.scrollTo({ y: to, animated: false });
  }, []);
  const up = useRef(false);
  /**
   * The person scrolled the list or pressed a button in it, so focus is
   * theirs. Nothing tells the app of a screen reader's move with no scroll.
   */
  const moved = useRef(false);
  /**
   * The row focus was put on as the list opened; null for the title, and
   * undefined once that row has left the screen with focus on it.
   */
  const focused = useRef<string | null | undefined>(null);
  const latest = useRef(back);
  useEffect(() => {
    latest.current = back;
  });
  useEffect(() => {
    left.current = null;
    // Once the sheet is up: its window coming up moves the focus first.
    const timer = setTimeout(() => {
      up.current = true;
      focused.current = backRow.current && latest.current;
      settle(latest.current);
      moveFocus(backRow.current ?? title.current);
    }, 400);
    return () => clearTimeout(timer);
  }, [left, settle]);
  // The row went while the job was open: the one in its place is next.
  useEffect(() => settle(back), [back, settle]);

  const { list, kind, notice, busy } = jobs;
  useSaid(
    sessionText("session.work-report.listFailed"),
    notice === "failed" ? jobs.failures : 0,
  );
  /** What was pressed, until its answer: that button goes with it. */
  const pressed = useRef<
    | { what: "more"; y: number; rows: number }
    | { what: "again"; y: number }
    | null
  >(null);
  const noticeButton = useRef<HostInstance>(null);
  /** The first of the rows `Show more` brought last. */
  const added = useRef<HostInstance>(null);
  const [from, setFrom] = useState<string | null>(null);
  const openOrder = useRef(onOpenOrder);
  useEffect(() => {
    openOrder.current = onOpenOrder;
  });
  const rows = list?.rows;
  useEffect(() => {
    // An answer after that first move can put another row in its place.
    if (!rows && focused.current) focused.current = undefined;
    if (!up.current || moved.current || !rows || back === focused.current)
      return;
    focused.current = back;
    moveFocus(backRow.current ?? title.current);
  }, [back, rows]);
  useEffect(() => {
    const was = pressed.current;
    if (!was || busy) return;
    if (was.what === "more" && !notice) {
      // `Show more` itself stays while there are more to come.
      const first = list?.cursor === null ? rows?.[was.rows] : undefined;
      const key = first ? moveKey(first) : null;
      // Drawn once more, so that row is there to go to.
      if (key !== null && key !== from) return setFrom(key);
    }
    pressed.current = null;
    // They have gone on by themselves, so focus is theirs.
    if (Math.abs(was.y - y.current) > 1) return;
    if (was.what === "again") {
      if (notice !== "failed") moveFocus(title.current);
    } else if (notice) moveFocus(noticeButton.current);
    else if (list?.cursor === null) moveFocus(added.current);
  }, [busy, notice, from, list, rows]);
  /** The person moved the list, so it keeps what they look at from here. */
  const look = () => {
    moved.current = true;
    own.current = [y.current];
    if (!busy) {
      held.current = null;
      return;
    }
    const first =
      y.current <= rowsTop.current
        ? undefined
        : rows?.findLast(
            (each) =>
              rowsTop.current + (tops.current.get(moveKey(each)) ?? Infinity) <=
              y.current,
          );
    const key = first ? moveKey(first) : null;
    const top = key === null ? undefined : tops.current.get(key);
    held.current = top === undefined ? null : rowsTop.current + top - y.current;
    store.hold(key);
  };
  // A page is 100 rows: drawn when they change, not each time the shell is.
  const drawn = useMemo(
    () =>
      rows?.map((each) => {
        const job = jobRow(each, { kind, timeZone, today: at.today });
        return (
          <View
            key={job.key}
            onLayout={({ nativeEvent }) => {
              tops.current.set(job.key, nativeEvent.layout.y);
              if (job.key === back) settle(back);
            }}
          >
            <Job
              job={job}
              by={each.title_by}
              spoken={creditedWords(job.spoken, each.title_by)}
              rowRef={
                job.key === from
                  ? added
                  : job.key === back
                    ? backRow
                    : undefined
              }
              onPress={
                openable?.has(job.id)
                  ? () => {
                      const top = tops.current.get(job.key) ?? 0;
                      left.current = {
                        y: y.current,
                        gap: rowsTop.current + top - y.current,
                      };
                      store.leaveFor(job.key);
                      openOrder.current(job.id);
                    }
                  : null
              }
            />
          </View>
        );
      }),
    [rows, kind, timeZone, at.today, openable, back, from, left, store, settle],
  );
  const more = list
    ? Math.min(WORK_MOVES_PAGE, list.total - list.rows.length)
    : 0;
  const counts = list
    ? workJobsCounts(
        { ...list, moves: list.rows, next_cursor: list.cursor },
        kind,
        row ? row.running : !report.ended,
      )
    : [];
  /** The sideways kinds start where the chosen one is, until they are moved. */
  const sideways = useRef<ScrollViewInstance>(null);
  const first = useRef<typeof kind | undefined>(kind);
  const spot = useRef<number | null>(null);
  const showKind = () => {
    if (spot.current === null) return;
    const x = Math.max(0, spot.current - spacing.lg);
    sideways.current?.scrollTo({ x, animated: false });
  };
  const leaveKinds = () => {
    first.current = undefined;
    spot.current = null;
  };
  const kinds = kindChoices(report, row, jobs.totals, kind).map(
    ({ kind: each, name, figure }) => {
      const chip = (
        <Chip
          key={name}
          label={figure === null ? name : `${name}, ${figure}`}
          name={name}
          detail={figure ?? undefined}
          radio
          wrap={large}
          chosen={each === kind}
          onPress={() => {
            pressed.current = null;
            moved.current = true;
            leaveKinds();
            store.chooseKind(each, answer);
          }}
        />
      );
      return large ? (
        chip
      ) : (
        <View
          key={name}
          onLayout={({ nativeEvent }) => {
            if (each !== first.current) return;
            spot.current = nativeEvent.layout.x;
            showKind();
          }}
        >
          {chip}
        </View>
      );
    },
  );
  const changed = (
    <Told
      words={sessionText("session.work-report.changed")}
      action={sessionText("session.work-report.refreshList")}
      buttonRef={noticeButton}
      onPress={() => {
        moved.current = true;
        store.refreshJobs();
        // The button goes with the notice, and the list starts again.
        held.current = null;
        own.current = [0];
        scroll.current?.scrollTo({ y: 0, animated: false });
        moveFocus(title.current);
      }}
    />
  );
  return (
    <DetentSheet
      kept
      background={colors.surface}
      words={{
        showAll: t("mobile.workReport.fullHeight"),
        showFewer: t("mobile.workReport.halfHeight"),
      }}
      onClose={onClose}
    >
      <SheetHeader
        title={workJobsTitle(report, row, workRowSize(dayCount(report)), at)}
        titleRef={title}
        cancel={t("mobile.workReport.close")}
        style={styles.header}
        onClose={onClose}
      />
      <SheetScrollView
        ref={scroll}
        style={styles.fill}
        contentOffset={place ? { x: 0, y: place.y } : undefined}
        // Android scrolls before it has drawn the rows the scroll is for, and
        // stops at the list's old end. Each of these goes the rest of the way.
        onContentSizeChange={() => settle(back)}
        onScroll={({ nativeEvent: at }) => {
          y.current = at.contentOffset.y;
          // With no rows the phone itself scrolls the short list up.
          if (!rows) return;
          const end = at.contentSize.height - at.layoutMeasurement.height;
          const short = (to: number) =>
            to - y.current > 1 && y.current >= end - 1;
          // A screen reader scrolls with no drag, so any move but its own.
          if (
            own.current.some((to) => Math.abs(to - y.current) <= 1 || short(to))
          ) {
            if (short(own.current.at(-1) ?? 0)) settle(back);
          } else if (up.current) look();
        }}
        contentContainerStyle={{ paddingBottom: bottom + spacing.lg }}
      >
        <View style={styles.counts} accessibilityLiveRegion="polite">
          {counts.map((line) => (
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
        {large ? (
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={spokenText(
              sessionText("session.work-report.kindOfMove"),
            )}
            style={[styles.kinds, styles.wrap]}
          >
            {kinds}
          </View>
        ) : (
          <ScrollView
            ref={sideways}
            horizontal
            onContentSizeChange={showKind}
            onScrollBeginDrag={leaveKinds}
            showsHorizontalScrollIndicator={false}
            accessibilityRole="radiogroup"
            accessibilityLabel={spokenText(
              sessionText("session.work-report.kindOfMove"),
            )}
            contentContainerStyle={styles.kinds}
          >
            {kinds}
          </ScrollView>
        )}
        {notice === "changed" && !jobs.foundByMore && online ? changed : null}
        <View
          onLayout={({ nativeEvent }) => {
            rowsTop.current = nativeEvent.layout.y;
            settle(back);
          }}
          style={{ borderTopWidth: 1, borderTopColor: colors.headerRule }}
        >
          {drawn}
        </View>
        {list && list.total === 0 ? (
          <HumText
            type="body"
            text={type.fact}
            color={colors.textSecondary}
            style={styles.none}
          >
            {workJobsEmpty(list.totals, kind)}
          </HumText>
        ) : null}
        {!list && busy && notice === null ? (
          <SkeletonRows
            rows={6}
            label={sessionText("session.work-report.loadingJobs")}
          />
        ) : null}
        {!online && (!list || more > 0) ? (
          <Told words={t("mobile.workReport.connectJobs")} />
        ) : notice === "changed" ? (
          // In the place of the button that was pressed for more.
          jobs.foundByMore ? (
            changed
          ) : null
        ) : notice === "failed" ? (
          <Told
            words={sessionText("session.work-report.listFailed")}
            action={t("mobile.workReport.tryAgain")}
            buttonRef={noticeButton}
            busy={busy}
            onPress={() => {
              moved.current = true;
              pressed.current = { what: "again", y: y.current };
              store.retryJobs();
            }}
          />
        ) : list && more > 0 && notice === null ? (
          <View style={styles.more}>
            <ActionButton
              label={workMoreText(more)}
              tone="secondary"
              size="list"
              busy={busy}
              onPress={
                busy
                  ? undefined
                  : () => {
                      moved.current = true;
                      pressed.current = {
                        what: "more",
                        y: y.current,
                        rows: list.rows.length,
                      };
                      store.moreJobs(answer);
                    }
              }
            />
          </View>
        ) : null}
      </SheetScrollView>
    </DetentSheet>
  );
}

/** What the list can't show, and the one thing to do about it. */
function Told({
  words,
  action,
  buttonRef,
  busy = false,
  onPress,
}: {
  words: string;
  action?: string;
  buttonRef?: Ref<HostInstance>;
  /** It is reading, and its button stays. */
  busy?: boolean;
  onPress?: (() => void) | undefined;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.told}>
      <HumText
        type="body"
        text={type.fact}
        color={colors.textPrimary}
        accessibilityLiveRegion="polite"
      >
        {words}
      </HumText>
      {action ? (
        <ActionButton
          {...(buttonRef ? { ref: buttonRef } : {})}
          label={action}
          busy={busy}
          tone="secondary"
          size="list"
          style={styles.start}
          onPress={onPress}
        />
      ) : null}
    </View>
  );
}

function Job({
  job,
  by,
  spoken,
  rowRef,
  onPress,
}: {
  job: JobRow;
  by: DatedTitle;
  spoken: string;
  rowRef: RefObject<HostInstance | null> | undefined;
  /** Null for a job this phone doesn't hold. */
  onPress: (() => void) | null;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const pair = [styles.pair, large ? styles.stacked : null];
  const body = (
    <>
      <View style={pair}>
        <View style={large ? null : styles.shrink}>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
          >
            {job.title}
          </HumText>
          <WordsBy by={by} />
        </View>
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textPrimary}
          style={large ? null : styles.when}
        >
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.strong}
          >
            {job.move}
          </HumText>
          {` ${job.when}`}
        </HumText>
      </View>
      <View style={pair}>
        {job.place ? (
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={large ? null : styles.shrink}
          >
            {job.place}
          </HumText>
        ) : (
          <View />
        )}
        <View style={styles.now}>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {sessionText("session.work-report.now")}
          </HumText>
          <Icon name={job.icon} size={14} color={colors.textSecondary} />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {job.status}
          </HumText>
        </View>
      </View>
      {job.path ? (
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textPrimary}
          style={styles.path}
        >
          {job.path}
        </HumText>
      ) : null}
    </>
  );
  const look = [styles.job, { borderBottomColor: colors.hairline }];
  return onPress ? (
    <Press
      ref={rowRef}
      label={spoken}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceSubtle }}
      style={look}
    >
      {body}
    </Press>
  ) : (
    <View
      {...(rowRef ? { ref: rowRef } : {})}
      accessible
      accessibilityLabel={spokenText(spoken)}
      style={look}
    >
      {body}
    </View>
  );
}

/**
 * The report's filters, each with its own list. The list comes up over this
 * sheet and leaves it there: an iPhone refuses a window as another one goes.
 */
export function WorkFiltersSheet({
  filters,
  choices,
  nameOf,
  onFilters,
  onClear,
  onClose,
}: {
  filters: BacklogFilters;
  choices: WorkFilterChoices;
  nameOf: FilterName;
  onFilters: (filters: BacklogFilters) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const title = useRef<HostInstance>(null);
  // Each empties as its field goes, so a late focus finds nothing.
  const [fields] = useState(
    () =>
      Object.fromEntries(
        backlogFilterFields.map((each) => [each, { current: null }]),
      ) as Record<BacklogFilterField, RefObject<HostInstance | null>>,
  );
  const [field, setField] = useState<BacklogFilterField | null>(null);
  useEffect(() => {
    const up = setTimeout(() => moveFocus(title.current), 400);
    return () => clearTimeout(up);
  }, []);
  const named = (each: BacklogFilterField, id: string) =>
    nameOf(each, id) ?? sessionText("session.work-report.notKnown");
  const optionsOf = (each: BacklogFilterField): SheetOption[] => {
    const id = filters[each];
    return [
      { id: "", label: backlogReportCopy.all[each] },
      ...choices[each].map((choice) => ({
        id: choice.id,
        label: backlogChoiceText(choice),
        ...(choice.detail ? { detail: choice.detail } : {}),
      })),
      ...(id !== null && !choices[each].some((choice) => choice.id === id)
        ? [{ id, label: named(each, id) }]
        : []),
    ];
  };
  const back = () => {
    setField(null);
    // The list's window goes first, or its going would take the focus.
    setTimeout(() => {
      if (field) moveFocus(fields[field].current);
    }, 100);
  };
  return (
    <FormSheet
      title={t("mobile.workReport.filter")}
      titleRef={title}
      dismiss={{ label: t("mobile.workReport.close") }}
      onClose={onClose}
    >
      <FieldGroup>
        {backlogFilterFields.map((each) => {
          const id = filters[each];
          return (
            <ChoiceField
              key={each}
              ref={fields[each]}
              label={backlogReportCopy.fields[each]}
              value={
                id === null ? backlogReportCopy.all[each] : named(each, id)
              }
              onPress={() => setField(each)}
            />
          );
        })}
      </FieldGroup>
      {workFilterCount(filters) > 0 ? (
        <TextAction label={backlogReportCopy.clearFilters} onPress={onClear} />
      ) : null}
      {field ? (
        <OptionSheet
          title={backlogReportCopy.fields[field]}
          selected={filters[field] ?? ""}
          options={optionsOf(field)}
          onPick={(id) => {
            back();
            onFilters({ ...filters, [field]: id === "" ? null : id });
          }}
          onClose={back}
        />
      ) : null}
    </FormSheet>
  );
}

const monthText = (month: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}T12:00:00Z`));

/** Ready-made dates, the two ends and a calendar. Nothing changes until `Show`. */
export function WorkDatesSheet({
  dates,
  at,
  onShow,
  onClose,
}: {
  dates: WorkDates;
  at: WorkDaysAt;
  onShow: (dates: WorkDates) => void;
  onClose: () => void;
}) {
  const { colors, scheme, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const bottom = useBottomInset();
  const motion = useSheetMotion();
  const title = useRef<HostInstance>(null);
  const [draft, setDraft] = useState(() => openDatesDraft(dates, at.today));
  const [more, setMore] = useState(
    draft.preset !== null && !FIRST_PRESETS.includes(draft.preset),
  );
  useEffect(() => {
    const up = setTimeout(() => moveFocus(title.current), 400);
    return () => clearTimeout(up);
  }, []);
  const close = () => motion.leave(onClose);
  const days = dayCount(draft);
  return (
    <Modal
      visible
      transparent
      {...motion.modal}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.over}>
        <SheetScrim motion={motion} onPress={close} />
        <SheetCard
          motion={motion}
          onAccessibilityEscape={close}
          style={[
            styles.sheet,
            {
              backgroundColor:
                scheme === "dark" ? colors.surface : colors.surfaceElevated,
            },
          ]}
        >
          <View
            style={[styles.handle, { backgroundColor: colors.hairlineStrong }]}
          />
          <SheetHeader
            title={t("mobile.workReport.dates")}
            titleRef={title}
            cancel={t("mobile.workReport.close")}
            style={styles.header}
            onClose={close}
          />
          <ScrollView
            style={styles.shrink}
            contentContainerStyle={[
              styles.dates,
              { paddingBottom: bottom + spacing.lg },
            ]}
          >
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={spokenText(t("mobile.workReport.dates"))}
              style={[styles.presets, styles.wrap]}
            >
              {(more ? workPresets : FIRST_PRESETS).map((preset) => (
                <Chip
                  key={preset}
                  label={workDatesName(preset)}
                  wrap
                  radio
                  chosen={draft.preset === preset}
                  onPress={() => setDraft(pickPreset(preset, at.today))}
                />
              ))}
              {more ? null : (
                <Chip
                  label={t("mobile.workReport.more")}
                  menu
                  chosen={false}
                  onPress={() => setMore(true)}
                />
              )}
            </View>
            <View style={[styles.ends, large && styles.endsStacked]}>
              {(["from", "to"] as const).map((end) => (
                <EndField
                  key={end}
                  label={
                    end === "from"
                      ? sessionText("session.work-report.from")
                      : sessionText("session.work-report.to")
                  }
                  day={workDay(draft[end], at.today)}
                  open={draft.end === end}
                  onPress={() => setDraft(pickEnd(draft, end))}
                />
              ))}
            </View>
            <Calendar
              draft={draft}
              at={at}
              onMonth={(month) => setDraft({ ...draft, month })}
              onDay={(day) => setDraft(pickDay(draft, day))}
            />
            <ActionButton
              label={t("mobile.workReport.show", {
                count: days,
                n: days.toLocaleString(formatLocale()),
              })}
              onPress={() => {
                onShow(draftDates(draft));
                close();
              }}
            />
          </ScrollView>
        </SheetCard>
      </View>
    </Modal>
  );
}

/** One end of the dates, whose day the calendar below chooses. */
function EndField({
  label,
  day,
  open,
  onPress,
}: {
  label: string;
  day: string;
  open: boolean;
  onPress: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <View style={large ? null : styles.fill}>
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textSecondary}
        style={styles.endLabel}
        // The button under it says both.
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {label}
      </HumText>
      <Press
        label={t("mobile.workReport.field", { label, day })}
        state={{ selected: open }}
        onPress={onPress}
        style={[
          styles.end,
          {
            backgroundColor: colors.surface,
            borderColor: open ? colors.link : colors.controlLine,
            borderWidth: open ? 2 : 1,
            paddingHorizontal: open ? 11 : 12,
          },
        ]}
      >
        <HumText
          type="body-large"
          text={type.fact}
          color={colors.textPrimary}
          style={styles.fill}
        >
          {day}
        </HumText>
        <Icon
          name="calendar"
          size={20}
          color={open ? colors.link : colors.textSecondary}
        />
      </Press>
    </View>
  );
}

/** Seven days share the width: past this two digits would be cut. */
const DAY_WORDS = 2;

/** One month from Monday, with a finger's room for each day. */
function Calendar({
  draft,
  at,
  onMonth,
  onDay,
}: {
  draft: DatesDraft;
  at: WorkDaysAt;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
}) {
  const { colors, type, platform } = useShell();
  const target = touchTarget[platform].size;
  const step = (way: "previous" | "next") => {
    const to = monthStep(draft.month, way, at);
    return (
      <Press
        label={
          way === "previous"
            ? to
              ? t("mobile.workReport.previousMonth", { month: monthText(to) })
              : t("mobile.workReport.noPreviousMonth")
            : to
              ? t("mobile.workReport.nextMonth", { month: monthText(to) })
              : t("mobile.workReport.noNextMonth")
        }
        state={to ? undefined : { disabled: true }}
        onPress={to ? () => onMonth(to) : undefined}
        style={[styles.day, { width: target, height: target }]}
      >
        <Icon
          name={way === "previous" ? "chevron-left" : "chevron-right"}
          size={20}
          color={to ? colors.textPrimary : colors.controlLine}
        />
      </Press>
    );
  };
  const cell = (day: CalendarDay) => {
    const end = day.mark !== null && day.mark !== "between";
    const ink = end
      ? colors.ctaPrimaryFg
      : day.off
        ? colors.textSecondary
        : colors.textPrimary;
    return (
      <Press
        key={day.day}
        label={day.spoken}
        state={{ selected: end, disabled: day.off !== null }}
        onPress={day.off ? undefined : () => onDay(day.day)}
        style={[
          styles.day,
          styles.fill,
          {
            minHeight: target,
            borderRadius: day.mark === "between" ? 0 : 10,
            backgroundColor: end
              ? colors.ctaPrimaryBg
              : day.mark === "between"
                ? colors.focusBg
                : "transparent",
          },
        ]}
      >
        <HumText
          type="body-large"
          text={end ? type.rowTitle : type.fact}
          maxScale={DAY_WORDS}
          color={ink}
          // A day's number is one word, capped to fit its seventh.
          lines={{ normal: 1, large: 1 }}
          tabular
          style={day.off === "no_record" ? styles.struck : null}
        >
          {day.number}
        </HumText>
      </Press>
    );
  };
  return (
    <View>
      <View style={styles.month}>
        {step("previous")}
        <HumText
          // Two arrows share its line: past this a long month's word would break.
          maxScale={DAY_WORDS}
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          accessibilityLiveRegion="polite"
          style={[styles.fill, styles.centre]}
        >
          {monthText(draft.month)}
        </HumText>
        {step("next")}
      </View>
      <View
        style={styles.week}
        // Each day says its own weekday.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {WEEKDAY_SHORT.map((name) => (
          <HumText
            key={name}
            type="meta"
            text={type.rowMeta}
            maxScale={DAY_WORDS}
            color={colors.textSecondary}
            style={[styles.fill, styles.centre]}
          >
            {name.slice(0, 2)}
          </HumText>
        ))}
      </View>
      {calendarWeeks(draft, at).map((week, n) => (
        <View key={n} style={styles.week}>
          {week.map((day, place) =>
            day ? cell(day) : <View key={place} style={styles.fill} />,
          )}
        </View>
      ))}
    </View>
  );
}

type DatedTitle = Parameters<typeof WordsBy>[0]["by"];

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  centre: { textAlign: "center" },
  start: { alignSelf: "flex-start" },
  wrap: { flexWrap: "wrap" },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  header: { paddingHorizontal: spacing.lg },
  counts: { paddingHorizontal: spacing.lg, gap: 2 },
  kinds: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  none: { padding: spacing.lg },
  more: { padding: spacing.lg },
  told: { gap: spacing.md, padding: spacing.lg },
  job: {
    gap: 2,
    minHeight: 72,
    justifyContent: "center",
    paddingVertical: 11,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: 1,
  },
  pair: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    columnGap: spacing.md,
  },
  when: { flexShrink: 0 },
  now: { flexDirection: "row", alignItems: "center", gap: 6 },
  path: { paddingTop: 4 },
  over: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: phoneSizes.card.radius,
    borderTopRightRadius: phoneSizes.card.radius,
    overflow: "hidden",
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 3,
    marginTop: spacing.sm,
  },
  dates: { gap: spacing.lg, paddingHorizontal: spacing.lg },
  presets: { flexDirection: "row", gap: spacing.sm },
  ends: { flexDirection: "row", gap: spacing.md },
  // Each end takes the whole width, or its day would have none.
  endsStacked: { flexDirection: "column", alignItems: "stretch" },
  endLabel: { fontWeight: "500", marginBottom: 6 },
  end: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: 12,
  },
  month: { flexDirection: "row", alignItems: "center" },
  week: { flexDirection: "row" },
  day: { alignItems: "center", justifyContent: "center" },
  struck: { textDecorationLine: "line-through" },
});
