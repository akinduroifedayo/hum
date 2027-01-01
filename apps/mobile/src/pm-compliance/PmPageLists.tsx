import {
  type CriticalityLevel,
  PM_COVERAGE_TABS,
  PM_DUE_TABS,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmCoverageAnswer,
  type PmCoverageMachine,
  type PmDueFacts,
  type PmMarkKind,
  pmColumnText,
  pmComplianceCycleId,
  pmCoverageRows,
  pmCoverageTabCounts,
  pmCoverageTabText,
  pmCoveredText,
  pmDueRows,
  pmDueTabText,
  pmDueText,
  pmExceptionByText,
  pmExceptionText,
  pmGapReason,
  pmGapText,
  pmLevelText,
  pmMarkBrief,
  pmMarkKind,
  pmMarkName,
  pmMarkOpen,
  pmMarkWord,
  pmNotCountedText,
  pmPageDays,
  pmPageText,
  pmRowLines,
  pmWeekGrid,
  pmWeekHead,
  pmWeekTotalText,
  pmWeekWindow,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type Ref, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import { OptionSheet, Segments } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import {
  PmCard,
  PmCounted,
  PmIconLine,
  PmLink,
  PmMachineName,
  PmOpenRow,
  PmPicker,
  PmQuiet,
  pmLayoutKey,
} from "./PmPageParts";
import {
  type PhonePmPage,
  pmFirstRows,
  pmFold,
  pmGapIcons,
  pmLevelKey,
  pmMachineGroups,
  pmMarkIcons,
  pmSearching,
} from "./page-model.ts";

export type PmExceptionAct = {
  kind: "write" | "withdraw";
  machine: PmCoverageMachine;
};

/** Gives a row its ref when it is the one the page goes to. */
export type PmRowRef = (key: string) => Ref<HostInstance> | undefined;

type SetPage = (next: (was: PhonePmPage) => PhonePmPage) => void;

/** One of a card's lists, chosen in a sheet: `No active PM 10`. */
function PmListPicker<T extends string>({
  title,
  tabs,
  tab,
  text,
  counts,
  onPick,
}: {
  title: string;
  tabs: readonly T[];
  tab: T;
  text: (tab: T) => string;
  counts: Record<T, number>;
  onPick: (tab: T) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <PmPicker
        label={text(tab)}
        spoken={`${title}, ${text(tab)}, ${counts[tab]}`}
        count={counts[tab]}
        onPress={() => setChoosing(true)}
      />
      {choosing ? (
        <OptionSheet
          title={title}
          selected={tab}
          options={tabs.map((id) => ({
            id,
            label: text(id),
            detail: String(counts[id]),
          }))}
          onPick={(id) => {
            setChoosing(false);
            const picked = tabs.find((of) => of === id);
            if (picked) onPick(picked);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}

function PmNone({ query }: { query: string }) {
  return (
    <View style={styles.none}>
      <PmQuiet>
        {query.trim() ? pmPageText.noMatch(query) : pmPageText.noneHere()}
      </PmQuiet>
    </View>
  );
}

function PmShowAll({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useShell();
  return (
    <View style={[styles.rest, { borderTopColor: colors.hairline }]}>
      <PmLink label={label} onPress={onPress} />
    </View>
  );
}

/**
 * `Show all` goes away as it is pressed, so a screen reader goes to the first
 * row it added. `from` takes that row's place; the page doesn't scroll for it.
 */
function useShowAll() {
  const row = useRef<HostInstance>(null);
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    if (from === null) return;
    if (row.current)
      AccessibilityInfo.sendAccessibilityEvent(row.current, "focus");
    setFrom(null);
  }, [from]);
  return {
    from: setFrom,
    ref: (place: string) => (place === from ? row : undefined),
  };
}

/** Every machine in scope and what looks after it now, critical first. */
export function PmMachinesCard({
  shown,
  page,
  setPage,
  marked,
  rowRef,
  onOpen,
  onExcept,
}: {
  /** Coverage inside Assets and Locations. */
  shown: PmCoverageAnswer;
  page: PhonePmPage;
  setPage: SetPage;
  marked: boolean;
  rowRef: PmRowRef;
  /** Null for a machine this phone doesn't hold. */
  onOpen: (id: string) => (() => void) | null;
  onExcept: (act: PmExceptionAct) => void;
}) {
  const { colors } = useShell();
  const { tab } = page.machines;
  const rows = pmCoverageRows(shown, { tab, query: page.query });
  const groups = pmMachineGroups(rows, page);
  const more = useShowAll();
  const opened = groups.flatMap((of) =>
    of.open ? [pmLevelKey(of.level)] : [],
  );
  const notCounted = pmNotCountedText(shown);
  const set = (next: Partial<PhonePmPage["machines"]>) =>
    setPage((was) => ({ ...was, machines: { ...was.machines, ...next } }));
  return (
    <PmCard
      title={pmPageText.machinesTitle()}
      line={false}
      control={
        <PmListPicker
          title={pmPageText.machinesTitle()}
          tabs={PM_COVERAGE_TABS}
          tab={tab}
          text={pmCoverageTabText}
          counts={pmCoverageTabCounts(shown)}
          onPick={(tab) => set({ tab, all: false, open: null })}
        />
      }
    >
      {rows.length === 0 ? <PmNone query={page.query} /> : null}
      {groups.map(({ level, count, open, rows }) => (
        <View key={level ?? "none"}>
          <PmGroupHead
            level={level}
            count={count}
            open={open}
            onFold={
              pmSearching(page)
                ? null
                : () => set({ open: pmFold(opened, pmLevelKey(level)) })
            }
          />
          {rows.map((machine, at) => (
            <PmMachineRow
              key={machine.asset.id}
              machine={machine}
              shown={shown}
              marked={marked}
              rowRef={
                rowRef(machine.asset.id) ??
                more.ref(`${pmLevelKey(level)} ${at}`)
              }
              onOpen={onOpen(machine.asset.id)}
              onExcept={onExcept}
            />
          ))}
          {open && rows.length < count ? (
            <PmShowAll
              label={pmPageText.showAllMachines(count)}
              onPress={() => {
                more.from(`${pmLevelKey(level)} ${rows.length}`);
                set({ all: true });
              }}
            />
          ) : null}
        </View>
      ))}
      {notCounted ? (
        <View style={[styles.rest, { borderTopColor: colors.hairline }]}>
          <PmQuiet>{notCounted}</PmQuiet>
        </View>
      ) : null}
    </PmCard>
  );
}

/** A group's criticality and count: a fold, or a plain heading in a search. */
function PmGroupHead({
  level,
  count,
  open,
  onFold,
}: {
  level: CriticalityLevel | null;
  count: number;
  open: boolean;
  /** Null while a search shows every group. */
  onFold: (() => void) | null;
}) {
  const { colors, platform, type } = useShell();
  const spoken = `${pmLevelText(level)}, ${count}`;
  const look = [
    styles.group,
    {
      minHeight: touchTarget[platform].size,
      backgroundColor: colors.surfaceElevated,
      borderTopColor: colors.hairline,
    },
  ];
  const words = (
    <View style={styles.main}>
      <PmCounted
        label={
          <HumText
            type="body"
            text={type.rowMeta}
            color={
              level === "A"
                ? colors.amberText
                : level === null
                  ? colors.textSecondary
                  : colors.textPrimary
            }
            style={[styles.strong, styles.shrink]}
          >
            {pmLevelText(level)}
          </HumText>
        }
        count={count}
      />
    </View>
  );
  return onFold ? (
    <Press
      label={spoken}
      state={{ expanded: open }}
      onPress={onFold}
      style={look}
    >
      {words}
      <Icon
        name={open ? "chevron-up" : "chevron-down"}
        size={18}
        color={colors.textSecondary}
      />
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={spokenText(spoken)}
      style={look}
    >
      {words}
    </View>
  );
}

function PmMachineRow({
  machine,
  shown,
  marked,
  rowRef,
  onOpen,
  onExcept,
}: {
  machine: PmCoverageMachine;
  shown: PmCoverageAnswer;
  marked: boolean;
  rowRef: Ref<HostInstance> | undefined;
  onOpen: (() => void) | null;
  onExcept: (act: PmExceptionAct) => void;
}) {
  const { colors } = useShell();
  const { asset, cover, exception } = machine;
  const why =
    cover === "gap"
      ? pmGapText(machine)
      : cover === "covered"
        ? pmCoveredText(machine)
        : (exception?.reason ?? "");
  const by = exception
    ? `${cover === "covered" ? `${pmExceptionText.onFile()} · ` : ""}${pmExceptionByText(exception, shown.as_of)}`
    : null;
  const act = (kind: PmExceptionAct["kind"], label: string, spoken: string) => (
    <PmLink
      label={label}
      spoken={spoken}
      onPress={() => onExcept({ kind, machine })}
    />
  );
  const acts = !shown.may_except ? null : exception ? (
    <>
      {cover === "covered"
        ? null
        : act(
            "write",
            pmExceptionText.edit(),
            pmExceptionText.editFor(asset.name),
          )}
      {act(
        "withdraw",
        pmExceptionText.withdraw(),
        pmExceptionText.withdrawFor(asset.name),
      )}
    </>
  ) : cover === "gap" ? (
    act(
      "write",
      pmExceptionText.document(),
      pmExceptionText.documentFor(asset.name),
    )
  ) : null;
  return (
    <View
      style={[
        { borderTopWidth: 1, borderTopColor: colors.hairline },
        marked && { backgroundColor: colors.focusBg },
      ]}
    >
      <PmOpenRow
        ref={rowRef}
        first
        spoken={spokenText(
          [asset.name, asset.code, pmLevelText(machine.criticality), why, by]
            .filter(Boolean)
            .join(", "),
        )}
        onPress={onOpen}
      >
        <View style={styles.main}>
          <PmMachineName name={asset.name} code={asset.code} />
          <PmIconLine
            icon={
              cover === "gap"
                ? pmGapIcons[pmGapReason(machine).reason]
                : cover === "covered"
                  ? "check"
                  : "document-file"
            }
            color={colors.textSecondary}
          >
            {why}
          </PmIconLine>
          {by ? <PmQuiet>{by}</PmQuiet> : null}
        </View>
      </PmOpenRow>
      {acts ? <View style={styles.acts}>{acts}</View> : null}
    </View>
  );
}

/** Each due cycle in the open list, by date, or as marks by week. */
export function PmDueWorkCard({
  work,
  facts,
  dates,
  page,
  setPage,
  marked,
  rowRef,
  onOpen,
}: {
  work: PmComplianceCyclesAnswer;
  facts: PmDueFacts;
  dates: string;
  page: PhonePmPage;
  setPage: SetPage;
  marked: boolean;
  rowRef: PmRowRef;
  /** Opens these in words, with their PM and work order. */
  onOpen: (cycles: readonly PmComplianceCycle[]) => void;
}) {
  const { colors, type, fontScale } = useShell();
  const { query, due } = page;
  const { tab, all } = due;
  // A squeezed grid would cut its words, so large text always lists by date.
  const narrow = fontScale >= largeTextScale;
  const view = narrow ? "date" : due.view;
  const { today } = work.range;
  const rows = useMemo(
    () => pmDueRows(work.cycles, { tab, query }),
    [work, tab, query],
  );
  const set = (next: Partial<PhonePmPage["due"]>) =>
    setPage((was) => ({ ...was, due: { ...was.due, ...next } }));
  const first = pmFirstRows(rows, all);
  const more = useShowAll();
  const keyOf = (c: PmComplianceCycle) => pmComplianceCycleId(c);
  return (
    <PmCard
      title={pmPageText.dueWorkTitle()}
      note={pmPageText.dueDates(dates)}
      line={false}
    >
      <View style={styles.tools}>
        <PmListPicker
          title={pmPageText.dueWorkTitle()}
          tabs={PM_DUE_TABS}
          tab={tab}
          text={pmDueTabText}
          counts={facts.tabs}
          onPick={(tab) => set({ tab, all: false })}
        />
        {narrow ? null : (
          <View style={styles.main}>
            <Segments
              tablist
              label={pmPageText.view()}
              choices={[
                { value: "date" as const, label: pmPageText.byDate() },
                { value: "week" as const, label: pmPageText.byWeek() },
              ]}
              value={view}
              onChange={(view) => set({ view, all: false })}
            />
          </View>
        )}
      </View>
      {rows.length === 0 ? (
        <PmNone query={query} />
      ) : view === "week" ? (
        <PmWeeksGrid
          work={work}
          page={page}
          onBack={(back) => set({ back })}
          onAll={() => set({ all: true })}
          onOpen={onOpen}
        />
      ) : (
        <>
          {narrow ? null : (
            <View
              style={[
                styles.columns,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderTopColor: colors.hairline,
                  borderBottomColor: colors.headerRule,
                },
              ]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <PmQuiet>{pmColumnText.machine()}</PmQuiet>
              <PmQuiet>{pmColumnText.due()}</PmQuiet>
            </View>
          )}
          {first.map((cycle, at) => {
            const kind = pmMarkKind(cycle);
            const open = pmMarkOpen(kind);
            const color = open ? colors.redlineText : colors.textSecondary;
            const lines = pmRowLines(cycle, today);
            return (
              <PmOpenRow
                key={keyOf(cycle)}
                ref={at === 0 ? rowRef("due") : more.ref(String(at))}
                first={at === 0 && !narrow}
                marked={marked}
                spoken={spokenText(pmMarkName(cycle, today))}
                onPress={() => onOpen([cycle])}
              >
                <View
                  key={pmLayoutKey(narrow)}
                  style={[styles.cycle, narrow && styles.stacked]}
                >
                  <View style={narrow ? styles.words : styles.main}>
                    <PmMachineName
                      name={cycle.asset.name}
                      code={cycle.asset.code}
                    />
                    {lines.length > 1 ? <PmQuiet>{lines[0]}</PmQuiet> : null}
                    <PmIconLine
                      icon={pmMarkIcons[kind]}
                      color={color}
                      strong={open}
                    >
                      {lines.at(-1)}
                    </PmIconLine>
                  </View>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    tabular
                    color={color}
                    style={[narrow ? null : styles.due, open && styles.strong]}
                  >
                    {narrow
                      ? pmPageText.dueDates(pmDueText(cycle, today))
                      : pmDueText(cycle, today)}
                  </HumText>
                </View>
              </PmOpenRow>
            );
          })}
          {first.length < rows.length ? (
            <PmShowAll
              label={pmPageText.showAllWork(rows.length)}
              onPress={() => {
                more.from(String(first.length));
                set({ all: true });
              }}
            />
          ) : null}
        </>
      )}
    </PmCard>
  );
}

/** A dashed rule down the side of the week with today in it. */
function PmDash() {
  const { colors } = useShell();
  return (
    <View style={styles.dash}>
      <View style={[styles.dashes, { borderColor: colors.hairlineStrong }]} />
    </View>
  );
}

/** One row a machine, an icon for each cycle under the week it fell due. */
function PmWeeksGrid({
  work,
  page,
  onBack,
  onAll,
  onOpen,
}: {
  work: PmComplianceCyclesAnswer;
  page: PhonePmPage;
  onBack: (back: number) => void;
  onAll: () => void;
  onOpen: (cycles: readonly PmComplianceCycle[]) => void;
}) {
  const { colors, type } = useShell();
  const { tab, all, back } = page.due;
  const { query } = page;
  const { today } = work.range;
  const grid = useMemo(
    () => pmWeekGrid(work, { tab, query }),
    [work, tab, query],
  );
  const more = useShowAll();
  const window = pmWeekWindow(grid.weeks.length, back);
  const weeks = grid.weeks.slice(window.from, window.to);
  const rows = pmFirstRows(grid.rows, all);
  const kinds = [
    ...new Set(
      grid.rows.flatMap((row) => row.cells.flat()).map((c) => pmMarkKind(c)),
    ),
  ];
  const inkOf = (kind: PmMarkKind) =>
    pmMarkOpen(kind) ? colors.redlineText : colors.textSecondary;
  const wide = (soFar: boolean) => (soFar ? styles.soFar : styles.week);
  const small = { ...type.rowMeta, fontSize: 12, lineHeight: 15 };
  const tiny = { ...type.rowMeta, fontSize: 11, lineHeight: 13 };
  const covered = {
    from: weeks[0]?.from ?? work.range.from,
    to: weeks.at(-1)?.to ?? work.range.to,
  };
  return (
    <>
      {window.earlier || window.later ? (
        <View style={[styles.steps, { borderTopColor: colors.hairline }]}>
          <View style={styles.main}>
            <PmQuiet>{pmPageDays(covered, today)}</PmQuiet>
          </View>
          {window.earlier ? (
            <PmLink
              label={pmPageText.earlierWeeks()}
              onPress={() => onBack(back + 1)}
            />
          ) : null}
          {window.later ? (
            <PmLink
              label={pmPageText.laterWeeks()}
              onPress={() => onBack(back - 1)}
            />
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.weekHead,
          {
            backgroundColor: colors.surfaceElevated,
            borderTopColor: colors.hairline,
            borderBottomColor: colors.headerRule,
          },
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <PmQuiet grow>{pmPageText.weekStarting()}</PmQuiet>
        {weeks.map((week) => {
          const { day, under } = pmWeekHead(week);
          return (
            <View key={week.from} style={[styles.cell, wide(week.so_far)]}>
              {week.so_far ? <PmDash /> : null}
              {/* Its column keeps its width, and large text has the list by date. */}
              <HumText
                type="meta"
                text={small}
                tabular
                maxScale={1}
                color={week.so_far ? colors.textPrimary : colors.textSecondary}
                style={week.so_far && styles.strong}
              >
                {day}
              </HumText>
              <HumText
                type="meta"
                text={tiny}
                maxScale={1}
                color={colors.textSecondary}
              >
                {under}
              </HumText>
            </View>
          );
        })}
        <View style={styles.end} />
      </View>
      {rows.map((row, at) => {
        const marks = row.cells.flat();
        return (
          <Press
            key={row.asset.id}
            ref={more.ref(String(at))}
            label={spokenText(
              [
                row.asset.name,
                row.asset.code,
                ...marks.map((c) => pmMarkBrief(c, today)),
              ]
                .filter(Boolean)
                .join(". "),
            )}
            onPress={() => onOpen(marks)}
            style={[
              styles.weekRow,
              at > 0 && { borderTopWidth: 1, borderTopColor: colors.hairline },
            ]}
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
          >
            <View style={styles.main}>
              <HumText
                type="row-title"
                text={{ ...type.rowTitle, fontSize: 15, lineHeight: 19 }}
                color={colors.textPrimary}
              >
                {row.asset.name}
              </HumText>
              {row.asset.code ? (
                <HumText
                  type="meta"
                  text={{ ...type.rowMeta, fontSize: 13 }}
                  mono
                  color={colors.textSecondary}
                >
                  {row.asset.code}
                </HumText>
              ) : null}
            </View>
            {weeks.map((week, n) => (
              <View
                key={week.from}
                style={[styles.cell, styles.marks, wide(week.so_far)]}
              >
                {week.so_far ? <PmDash /> : null}
                {row.cells[window.from + n]?.map((c) => {
                  const kind = pmMarkKind(c);
                  return (
                    <Icon
                      key={pmComplianceCycleId(c)}
                      name={pmMarkIcons[kind]}
                      size={17}
                      color={inkOf(kind)}
                      strokeWidth={1.9}
                    />
                  );
                })}
              </View>
            ))}
            <View style={styles.end}>
              <Icon
                name="chevron-right"
                size={16}
                color={colors.textSecondary}
              />
            </View>
          </Press>
        );
      })}
      {rows.length < grid.rows.length ? (
        <PmShowAll
          label={pmPageText.showAllMachines(grid.rows.length)}
          onPress={() => {
            more.from(String(rows.length));
            onAll();
          }}
        />
      ) : null}
      <View
        accessible
        accessibilityLabel={spokenText(
          [
            pmPageText.allOnTime(),
            ...weeks.map((week, n) =>
              pmWeekTotalText(
                week,
                grid.totals[window.from + n] ?? { on_time: 0, due: 0 },
                today,
              ),
            ),
          ].join(". "),
        )}
        style={[
          styles.totals,
          {
            backgroundColor: colors.surfaceElevated,
            borderTopColor: colors.headerRule,
          },
        ]}
      >
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textPrimary}
          style={[styles.main, styles.strong]}
        >
          {pmPageText.onTime()}
        </HumText>
        {weeks.map((week, n) => {
          const total = grid.totals[window.from + n];
          return (
            <View key={week.from} style={[styles.cell, wide(week.so_far)]}>
              {week.so_far ? <PmDash /> : null}
              <HumText
                type="meta"
                text={{ ...type.rowMeta, lineHeight: 17 }}
                tabular
                maxScale={1}
                color={colors.textPrimary}
                style={styles.strong}
              >
                {total?.on_time ?? 0}
              </HumText>
              <HumText
                type="meta"
                text={tiny}
                tabular
                maxScale={1}
                color={colors.textSecondary}
                style={styles.middle}
              >
                {pmPageText.ofDue(total?.due ?? 0)}
              </HumText>
            </View>
          );
        })}
        <View style={styles.end} />
      </View>
      <View style={[styles.legend, { borderTopColor: colors.hairline }]}>
        {kinds.map((kind) => (
          <PmIconLine
            key={kind}
            icon={pmMarkIcons[kind]}
            color={inkOf(kind)}
            strong={pmMarkOpen(kind)}
          >
            {pmMarkWord(kind)}
          </PmIconLine>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  main: { flex: 1, gap: 3 },
  words: { gap: 3 },
  cycle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  /** Large text: the due date goes under the words, which keep the width. */
  stacked: { flexDirection: "column", alignItems: "stretch" },
  middle: { textAlign: "center" },
  none: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  rest: {
    minHeight: 42,
    justifyContent: "center",
    alignItems: "flex-start",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.unit,
    borderTopWidth: 1,
  },
  group: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: 14,
    borderTopWidth: 1,
  },
  acts: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
  },
  columns: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 32,
    paddingLeft: spacing.lg,
    paddingRight: 38,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  due: { flexShrink: 0, maxWidth: "40%", textAlign: "right" },
  steps: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    borderTopWidth: 1,
  },
  weekHead: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    paddingLeft: spacing.lg,
    paddingRight: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingLeft: spacing.lg,
    paddingRight: 10,
  },
  totals: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingLeft: spacing.lg,
    paddingRight: 10,
    borderTopWidth: 1,
  },
  cell: {
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
  },
  week: { width: 34 },
  soFar: { width: 48, paddingLeft: spacing.unit },
  marks: { gap: 2, paddingVertical: spacing.unit },
  end: { width: 18, alignItems: "flex-end" },
  dash: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 1,
    overflow: "hidden",
  },
  // Android and iPhone only dash a whole border, so the rest of it is cut off.
  dashes: { flex: 1, width: 4, borderWidth: 1, borderStyle: "dashed" },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    columnGap: spacing.md,
    rowGap: spacing.unit,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
  },
});
