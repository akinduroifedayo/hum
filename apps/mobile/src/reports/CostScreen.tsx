import { backlogCopy, siteToday, spokenText } from "@hum/session";
import {
  COST_CHARGES,
  COST_ROWS,
  type CostChargeGroup,
  type CostCharges,
  type CostLink,
  type CostNote,
  type CostOpen,
  type CostPageAnswer,
  type CostPageView,
  type CostRow,
  type CostScale,
  type CostTarget,
  costAt,
  costCharges,
  costChoices,
  costFirstCharges,
  costGroupText,
  costOpenKey,
  costPage,
  costPageFile,
  costShowAllText,
  costStack,
} from "@hum/session/cost-page";
import { csvText } from "@hum/session/csv-text";
import { iconSize, spacing } from "@hum/tokens";
import {
  Fragment,
  type ReactNode,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  type HostInstance,
  StyleSheet,
  View,
} from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  OptionSheet,
  Segments,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import { complianceCopy } from "../pm-compliance/copy.ts";
import {
  DatesSheet,
  LoadFailed,
  OfflineLines,
  RangeButton,
  RefreshFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import {
  costBeforeText,
  costComparedText,
  costCopy,
  costOpenJobText,
  costPageDatesText,
  costShareText,
} from "./cost-copy.ts";
import type { CostStore } from "./cost-store.ts";
import {
  chosenPeriodText,
  exportEndText,
  overviewCopy,
} from "./overview-copy.ts";
import { periodChoices } from "./overview-model.ts";
import { FilterChips } from "./ReportParts";

export interface CostScreenProps {
  store: CostStore;
  siteName: string;
  timeZone: string;
  online: boolean;
  covered: boolean;
  ask?: AskParts | null;
  backLabel: string;
  /** Whether this phone holds the record a charge is on. */
  holds: (to: CostTarget) => boolean;
  onOpen: (to: CostTarget) => void;
  /** Offers the page as a file in the phone's own share sheet. */
  share: (
    csv: string,
    name: string,
    current: () => boolean,
  ) => Promise<unknown>;
  onMessage: (text: string) => void;
  onClose: () => void;
}

type OpenRecord = (to: CostTarget, from: string) => void;

/**
 * What maintenance cost, where it went and what changed (#1730), pushed over
 * Reports. What a row or a link opens is a page of its own over it.
 */
export function CostScreen({
  store,
  siteName,
  timeZone,
  online,
  covered,
  ask,
  backLabel,
  holds,
  onOpen,
  share,
  onMessage,
  onClose,
}: CostScreenProps) {
  useComplianceStore(store);
  const { platform } = useShell();
  const { shown, status, waiting } = store.state();
  const place = store.place();
  const { open } = place;
  useEffect(() => {
    if (online && !covered) void store.load();
  }, [store, online, covered]);
  // A change to who sees labour cost took the figures away.
  const dropped = status === "idle";
  useEffect(() => {
    if (dropped && online && !covered) void store.load();
  }, [store, dropped, online, covered]);
  const failed = online && status === "failed";
  // Dates Hum couldn't read must not stand over another period's figures.
  const figures = waiting && (failed || !online) ? null : shown;
  const charges =
    figures && open ? costCharges(figures.value, place, open) : null;
  const pageReturn = useReturn(covered || charges !== null);
  const openRecord: OpenRecord = (to, from) => {
    pageReturn.leave(from);
    onOpen(to);
  };
  const leave = () => {
    store.leave();
    onClose();
  };
  const body = (() => {
    if (status === "gone") return <Refused />;
    if (figures)
      return (
        <Statement
          store={store}
          answer={figures.value}
          rowRef={pageReturn.refOf}
          onFollow={({ to }) => {
            if ("record" in to) return openRecord(to, to.id);
            pageReturn.leave(costOpenKey(to.open));
            store.choose({ open: to.open, earlier: to.earlier });
          }}
          holds={holds}
          onShare={
            online && !waiting
              ? async () => {
                  const { name, rows } = costPageFile(figures.value, place);
                  try {
                    await share(
                      csvText(rows),
                      name,
                      () => store.state().shown === figures,
                    );
                  } catch {
                    onMessage(exportEndText("failed") ?? "");
                  }
                }
              : null
          }
        />
      );
    return null;
  })();
  return (
    <>
      <Layer covered={covered || charges !== null}>
        <PushedPage
          title={costCopy.name}
          detail={siteName}
          back={{ label: backLabel, onPress: leave }}
          trailing={ask?.trigger(true)}
          underBar={ask?.strip}
          scrollY={store.scroll.page}
        >
          {status === "gone" ? null : (
            <Controls
              store={store}
              answer={figures?.value ?? null}
              timeZone={timeZone}
              online={online}
              waiting={status === "loading" && (waiting || shown === null)}
            />
          )}
          <States
            savedAt={figures?.savedAt ?? null}
            timeZone={timeZone}
            online={online}
            failed={failed}
            snackbar={platform === "android" && figures !== null}
            gone={status === "gone"}
            onRetry={() => void store.load()}
          />
          {body}
        </PushedPage>
        {platform === "android" && failed && figures ? (
          <RefreshFailed
            title={costCopy.loadFailed}
            body={costCopy.refreshFailed}
            onRetry={() => void store.load()}
          />
        ) : null}
      </Layer>
      {charges && open ? (
        <ChargesPage
          key={costOpenKey(open)}
          store={store}
          charges={charges}
          open={open}
          covered={covered}
          ask={ask}
          holds={holds}
          onOpen={onOpen}
        />
      ) : null}
    </>
  );
}

/**
 * Where a screen reader goes back to: the row that opened something, once what
 * it opened has closed.
 */
function useReturn(away: boolean) {
  const [from, leave] = useState<string | null>(null);
  const node = useRef<HostInstance>(null);
  const was = useRef(away);
  useEffect(() => {
    const back = was.current && !away;
    was.current = away;
    const row = back ? findNodeHandle(node.current) : null;
    if (row) AccessibilityInfo.setAccessibilityFocus(row);
  }, [away]);
  return {
    leave,
    refOf: (key: string): Ref<HostInstance> | undefined =>
      key === from ? node : undefined,
  };
}

function Refused() {
  const pad = usePad();
  return (
    <View style={pad}>
      <Note
        tone="redline"
        icon="alert"
        title={costCopy.accessTitle}
        body={costCopy.accessBody}
      />
    </View>
  );
}

/** What stands over the figures, or in their place. */
function States({
  savedAt,
  timeZone,
  online,
  failed,
  snackbar,
  gone,
  onRetry,
}: {
  /** When the figures shown were read; null with none. */
  savedAt: number | null;
  timeZone: string;
  online: boolean;
  failed: boolean;
  snackbar: boolean;
  gone: boolean;
  onRetry: () => void;
}) {
  const pad = usePad();
  if (gone) return null;
  if (!online)
    return (
      <View style={pad}>
        {savedAt === null ? (
          <LoadFailed
            title={costCopy.loadFailed}
            body={backlogCopy.offlineNothing}
          />
        ) : (
          <OfflineLines savedAt={savedAt} timeZone={timeZone} />
        )}
      </View>
    );
  if (failed)
    return snackbar ? null : (
      <View style={pad}>
        <LoadFailed
          title={costCopy.loadFailed}
          body={
            savedAt === null ? costCopy.loadFailedBody : costCopy.refreshFailed
          }
          onRetry={onRetry}
        />
      </View>
    );
  return savedAt === null ? (
    <SkeletonRows rows={6} label={costCopy.loading} />
  ) : null;
}

type Sheet = "period" | "dates" | "compare" | "asset" | "location";

/** The dates, what they are compared with and the filters. */
function Controls({
  store,
  answer,
  timeZone,
  online,
  waiting,
}: {
  store: CostStore;
  answer: CostPageAnswer | null;
  timeZone: string;
  online: boolean;
  /** Other figures are on their way. */
  waiting: boolean;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const nothing = answer === null;
  useEffect(() => {
    if (!online || nothing) setSheet(null);
  }, [online, nothing]);
  const place = store.place();
  const asked = answer && costPage(answer, place).asked;
  const choices = costChoices(answer, place);
  const close = () => setSheet(null);
  const pick = (next: Parameters<CostStore["choose"]>[0]) => {
    close();
    store.choose(next);
  };
  const label =
    waiting || !asked ? chosenPeriodText(place.period) : asked.dates;
  const detail = waiting
    ? costCopy.loading
    : asked?.compared
      ? costComparedText(asked.compared)
      : null;
  const chipOf = (
    field: "asset" | "location",
    list: readonly { id: string; name: string }[],
    every: string,
  ) => {
    const name = list.find(({ id }) => id === place[field])?.name;
    return list.length === 0
      ? []
      : [
          {
            key: field,
            label: name ? `${costCopy[field]}, ${name}` : every,
            shown: name ?? every,
            chosen: name !== undefined,
            onPress: () => setSheet(field),
          },
        ];
  };
  const samePeriod = (period: typeof place.period) =>
    JSON.stringify(period) === JSON.stringify(place.period);
  const listed =
    sheet === "asset"
      ? { every: costCopy.allAssets, list: choices.assets }
      : sheet === "location"
        ? { every: costCopy.allLocations, list: choices.locations }
        : null;
  return (
    <>
      {online ? (
        <RangeButton
          label={label}
          detail={detail}
          onPress={() => setSheet("period")}
        />
      ) : asked ? (
        <View style={pad}>
          <HumText type="body-large" color={colors.textPrimary}>
            {asked.dates}
          </HumText>
          {asked.compared ? (
            <HumText type="body" color={colors.textSecondary}>
              {costComparedText(asked.compared)}
            </HumText>
          ) : null}
        </View>
      ) : null}
      <View style={pad}>
        <FilterChips
          chips={[
            {
              key: "compare",
              label: place.compare
                ? costCopy.comparePrevious
                : costCopy.compareNothing,
              chosen: false,
              // New dates need Hum, so without it these are plain words.
              ...(online && { onPress: () => setSheet("compare") }),
            },
            ...chipOf("asset", choices.assets, costCopy.allAssets),
            ...chipOf("location", choices.locations, costCopy.allLocations),
          ]}
        />
      </View>
      {sheet === "period" ? (
        <OptionSheet
          title={complianceCopy.rangeTitle}
          selected={
            periodChoices.find(({ period }) => samePeriod(period))?.id ??
            "fixed"
          }
          options={[
            ...periodChoices.map(({ id, period }) => ({
              id,
              label: chosenPeriodText(period),
            })),
            { id: "fixed", label: complianceCopy.chooseDates },
          ]}
          onPick={(id) => {
            const picked = periodChoices.find((each) => each.id === id);
            if (picked) pick({ period: picked.period });
            else setSheet("dates");
          }}
          onClose={close}
        />
      ) : null}
      {sheet === "dates" ? (
        <DatesSheet
          start={answer?.current.range ?? null}
          today={answer?.current.range.today ?? siteToday(new Date(), timeZone)}
          onClose={close}
          onApply={(from, to) => pick({ period: { kind: "fixed", from, to } })}
        />
      ) : null}
      {sheet === "compare" ? (
        <OptionSheet
          title={costCopy.comparison}
          selected={place.compare ? "previous" : "none"}
          options={[
            { id: "previous", label: costCopy.comparePrevious },
            { id: "none", label: costCopy.compareNothing },
          ]}
          onPick={(id) => pick({ compare: id === "previous" })}
          onClose={close}
        />
      ) : null}
      {listed && (sheet === "asset" || sheet === "location") ? (
        <OptionSheet
          title={costCopy[sheet]}
          selected={place[sheet] ?? ""}
          options={[
            { id: "", label: listed.every },
            ...listed.list.map(({ id, name }) => ({ id, label: name })),
          ]}
          onPick={(id) => pick({ [sheet]: id || null })}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function Statement({
  store,
  answer,
  rowRef,
  onFollow,
  holds,
  onShare,
}: {
  store: CostStore;
  answer: CostPageAnswer;
  rowRef: (key: string) => Ref<HostInstance> | undefined;
  onFollow: (link: CostLink) => void;
  holds: (to: CostTarget) => boolean;
  /** Null while the page can't be exported. */
  onShare: (() => void) | null;
}) {
  const { colors, type } = useShell();
  const pad = usePad();
  const place = store.place();
  const view = useMemo(() => costPage(answer, place), [answer, place]);
  const changed = place.view === "change";
  const foot = changed && view.moves ? view.moves.foot : view.foot;
  const openSet = (open: CostOpen) =>
    onFollow({ label: "", to: { open, earlier: false } });
  const nothing = view.empty !== null && view.show === null;
  const quiet = (text: string | null) =>
    text ? (
      <HumText type="body-large" text={type.fact} color={colors.textSecondary}>
        {text}
      </HumText>
    ) : null;
  return (
    <>
      <View style={pad}>
        <Panel kind="lead" style={styles.card}>
          <Headline
            title={view.titleIn}
            total={view.total}
            change={view.change}
            missing={view.missing}
            leftOut={view.leftOut}
            holds={holds}
            onFollow={onFollow}
          />
          <View style={styles.switch}>
            <Segments
              tablist
              stackLarge
              label={costCopy.view}
              choices={costCopy.views}
              value={place.view}
              onChange={(next) => store.choose({ view: next })}
            />
          </View>
          {changed ? (
            view.moves ? (
              <Changes moves={view.moves} rowRef={rowRef} onOpen={openSet} />
            ) : (
              quiet(view.withheld)
            )
          ) : nothing ? (
            quiet(view.empty)
          ) : (
            <Spend view={view} rowRef={rowRef} onOpen={openSet} />
          )}
          {view.show ? (
            <Press
              ref={rowRef("all")}
              label={view.show}
              onPress={() => openSet({ by: "all" })}
              style={[styles.all, { borderTopColor: colors.hairline }]}
              pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            >
              <HumText
                type="body"
                text={{ ...type.status, fontWeight: "600" }}
                color={colors.link}
                style={styles.fill}
              >
                {view.show}
              </HumText>
              <Chevron />
            </Press>
          ) : null}
        </Panel>
      </View>
      <View style={pad}>
        {foot ? (
          <HumText type="body" color={colors.textSecondary}>
            {foot}
          </HumText>
        ) : null}
        {onShare ? (
          <ActionButton
            tone="secondary"
            size="list"
            label={overviewCopy.exportCsv}
            style={styles.export}
            onPress={onShare}
          />
        ) : null}
      </View>
    </>
  );
}

/** A text button in line with the words over it, not set in by its padding. */
function LinkAction(props: { label: string; onPress: () => void }) {
  return (
    <View style={styles.link}>
      <TextAction {...props} />
    </View>
  );
}

function Chevron() {
  const { colors } = useShell();
  return <Icon name="chevron-right" size={18} color={colors.textMuted} />;
}

/** The total, how it changed, and what it leaves out. */
function Headline({
  title,
  total,
  change,
  missing = [],
  leftOut = [],
  holds,
  onFollow,
}: {
  title: string | null;
  total: string;
  change: string | null;
  missing?: readonly CostNote[];
  leftOut?: readonly CostNote[];
  holds?: (to: CostTarget) => boolean;
  onFollow?: (link: CostLink) => void;
}) {
  const { colors, type } = useShell();
  const note = ({ text, link }: CostNote, warns: boolean) => {
    const opens =
      link && onFollow && (!("record" in link.to) || holds?.(link.to));
    return (
      <View key={text} style={styles.note}>
        <View style={styles.noteLine}>
          {warns ? (
            <Icon
              name="warning"
              size={iconSize.small}
              color={colors.amberText}
            />
          ) : null}
          <HumText
            type="body"
            text={{ ...type.rowMeta, lineHeight: 20 }}
            color={warns ? colors.textPrimary : colors.textSecondary}
            style={styles.fill}
          >
            {text}
          </HumText>
        </View>
        {opens && link ? (
          <LinkAction label={link.label} onPress={() => onFollow(link)} />
        ) : null}
      </View>
    );
  };
  return (
    <View>
      {title ? (
        <HumText
          type="body"
          text={{ ...type.rowMeta, lineHeight: 20 }}
          color={colors.textSecondary}
        >
          {title}
        </HumText>
      ) : null}
      <HumText
        type="title-section"
        text={
          /\d/.test(total)
            ? { ...type.rowTitle, fontSize: 40, lineHeight: 46 }
            : { ...type.rowTitle, fontSize: 24, lineHeight: 32 }
        }
        tabular
        color={colors.textPrimary}
      >
        {total}
      </HumText>
      {change ? (
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {change}
        </HumText>
      ) : null}
      {missing.map((each) => note(each, true))}
      {leftOut.map((each) => note(each, false))}
    </View>
  );
}

/** Two words on one line, or one under the other once text is large. */
function Pair({ start, end }: { start: ReactNode; end: ReactNode }) {
  const { fontScale } = useShell();
  const stacks = fontScale >= largeTextScale;
  return (
    <View style={[styles.pair, stacks && styles.stack]}>
      <View style={stacks ? undefined : styles.fill}>{start}</View>
      {end}
    </View>
  );
}

interface Block {
  key: string;
  from: number;
  to: number;
  fill: "lead" | "rest" | "less";
  /** It stands on the block before it, 2 apart. */
  on?: boolean;
}

/** A bar on the page's one scale. Its figures are in words beside it. */
function Bar({ blocks }: { blocks: readonly Block[] }) {
  const { colors } = useShell();
  const placed = [...blocks].sort((a, b) => a.from - b.from);
  return (
    <View
      style={styles.bar}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {placed.map(({ key, from, to, fill, on }, i) => {
        const before = placed[i - 1];
        const space = from - (before?.to ?? 0);
        return (
          <Fragment key={key}>
            {space > 0 ? <View style={{ flex: space }} /> : null}
            {/* The outline is inside, so its width doesn't move the scale. */}
            <View
              style={{
                flex: to - from,
                marginLeft: before && (on || before.on) ? 2 : 0,
              }}
            >
              <View style={[styles.fillBar, blockFill(colors, fill)]} />
            </View>
          </Fragment>
        );
      })}
      <View style={{ flex: 1 - (placed.at(-1)?.to ?? 0) }} />
    </View>
  );
}

function blockFill(
  colors: ReturnType<typeof useShell>["colors"],
  fill: "lead" | "rest" | "less",
) {
  if (fill === "less")
    return {
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.dataSeries1,
    };
  return {
    backgroundColor:
      fill === "lead" ? colors.dataSeries1 : colors.dataLastPeriod,
  };
}

/** What each fill means, in words. */
function Key({
  of,
}: {
  of: readonly { fill: "lead" | "rest" | "less"; name: string }[];
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.key}>
      {of.map(({ fill, name }) => (
        <View key={fill} style={styles.keyItem}>
          <View style={[styles.swatch, blockFill(colors, fill)]} />
          <HumText
            type="meta"
            text={{ ...type.rowMeta, fontSize: 13 }}
            color={colors.textPrimary}
            style={styles.shrink}
          >
            {name}
          </HumText>
        </View>
      ))}
    </View>
  );
}

interface Opens {
  rowRef: (key: string) => Ref<HostInstance> | undefined;
  onOpen: (open: CostOpen) => void;
}

function Spend({ view, rowRef, onOpen }: Opens & { view: CostPageView }) {
  const { colors, type } = useShell();
  const { chart } = view;
  return (
    <>
      <View style={styles.bars}>
        {chart.columns.map(({ kind, name, parts }) => {
          const amount = view.all.cells[kind].text;
          return (
            <View
              key={kind}
              accessible
              accessibilityRole="text"
              accessibilityLabel={spokenText(`${name}, ${amount}`)}
              style={styles.figure}
            >
              <Pair
                start={
                  <HumText
                    type="body-large"
                    text={type.fact}
                    color={parts ? colors.textPrimary : colors.textSecondary}
                  >
                    {name}
                  </HumText>
                }
                end={
                  parts ? (
                    <HumText
                      type="body-large"
                      text={type.rowTitle}
                      tabular
                      color={colors.textPrimary}
                    >
                      {amount}
                    </HumText>
                  ) : (
                    <View style={styles.withheld}>
                      <Icon
                        name="eye-off"
                        size={iconSize.small}
                        color={colors.textSecondary}
                      />
                      <HumText
                        type="body"
                        text={type.rowMeta}
                        color={colors.textSecondary}
                      >
                        {amount}
                      </HumText>
                    </View>
                  )
                }
              />
              {parts ? (
                <Bar
                  blocks={costStack(parts, chart.scale).map(
                    ({ who, ...block }) => ({ ...block, key: who, fill: who }),
                  )}
                />
              ) : null}
            </View>
          );
        })}
      </View>
      <Key
        of={[
          ...(chart.lead
            ? [{ fill: "lead" as const, name: chart.lead.name }]
            : []),
          ...(chart.rest ? [{ fill: "rest" as const, name: chart.rest }] : []),
        ]}
      />
      <List title={costCopy.byAsset} count={view.assets.length}>
        {(most) =>
          view.assets
            .slice(0, most)
            .map((row, i) => (
              <SpendRow key={row.key} {...{ row, rowRef, onOpen }} first={!i} />
            ))
        }
      </List>
      <List title={costCopy.byWorkType} count={view.workTypes.length}>
        {(most) =>
          view.workTypes
            .slice(0, most)
            .map((row, i) => (
              <SpendRow key={row.key} {...{ row, rowRef, onOpen }} first={!i} />
            ))
        }
      </List>
    </>
  );
}

/** A named list: its first rows, then all of them when asked. */
function List({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: (most: number) => ReactNode;
}) {
  const { colors, type } = useShell();
  const [all, setAll] = useState(false);
  const more = !all && count > COST_ROWS;
  return (
    <View>
      <View style={styles.listHead}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {title}
        </HumText>
      </View>
      {children(more ? COST_ROWS : count)}
      {more ? (
        <LinkAction
          label={costShowAllText(count)}
          onPress={() => setAll(true)}
        />
      ) : null}
    </View>
  );
}

/** A row that opens its charges: its name, two figures and a chevron. */
function OpenRow({
  name,
  under,
  figure,
  note,
  spoken,
  first,
  pressRef,
  onPress,
}: {
  name: string;
  under: string | null;
  figure: string;
  note: string | null;
  spoken?: string;
  first: boolean;
  pressRef: Ref<HostInstance> | undefined;
  onPress: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const stacks = fontScale >= largeTextScale;
  const quiet = (text: string | null) =>
    text ? (
      <HumText
        type="body"
        text={type.rowMeta}
        tabular
        color={colors.textSecondary}
      >
        {text}
      </HumText>
    ) : null;
  return (
    <Press
      ref={pressRef}
      label={spoken ?? [name, figure, under, note].filter(Boolean).join(", ")}
      onPress={onPress}
      style={[
        styles.row,
        !first && { borderTopWidth: 1, borderTopColor: colors.hairline },
      ]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={styles.fill}>
        <Pair
          start={
            <>
              <HumText
                type="body-large"
                text={{ ...type.fact, fontWeight: "500" }}
                color={colors.textPrimary}
              >
                {name}
              </HumText>
              {quiet(under)}
            </>
          }
          end={
            <View style={stacks ? undefined : styles.figures}>
              <HumText
                type="body-large"
                text={type.rowTitle}
                tabular
                color={colors.textPrimary}
              >
                {figure}
              </HumText>
              {quiet(note)}
            </View>
          }
        />
      </View>
      <Chevron />
    </Press>
  );
}

function SpendRow({
  row,
  first,
  rowRef,
  onOpen,
}: Opens & { row: CostRow; first: boolean }) {
  const { open } = row;
  if (!open) return null;
  return (
    <OpenRow
      name={row.name}
      under={row.share ? costShareText(row.share) : row.gap}
      figure={row.total.text}
      note={row.earlier ? costBeforeText(row.earlier) : null}
      first={first}
      pressRef={rowRef(costOpenKey(open))}
      onPress={() => onOpen(open)}
    />
  );
}

function Changes({
  moves,
  rowRef,
  onOpen,
}: Opens & { moves: NonNullable<CostPageView["moves"]> }) {
  return (
    <>
      <View>
        {moves.steps.map((step) => (
          <ChangeRow
            key={step.key}
            step={step}
            scale={moves.scale}
            {...{ rowRef, onOpen }}
          />
        ))}
      </View>
      <Key
        of={[
          { fill: "lead", name: moves.more },
          { fill: "less", name: moves.less },
        ]}
      />
      <List title={costCopy.byAsset} count={moves.assets.length}>
        {(most) =>
          moves.assets
            .slice(0, most)
            .map(({ key, open, name, change, between, spoken }, i) => (
              <OpenRow
                key={key}
                name={name}
                under={null}
                figure={change}
                note={between}
                spoken={spoken}
                first={!i}
                pressRef={rowRef(costOpenKey(open))}
                onPress={() => onOpen(open)}
              />
            ))
        }
      </List>
    </>
  );
}

/** One step from the earlier total to this one, on the running total. */
function ChangeRow({
  step: { key, open, name, between, amount, spoken, kind, from, to },
  scale,
  rowRef,
  onOpen,
}: Opens & {
  step: NonNullable<CostPageView["moves"]>["steps"][number];
  scale: CostScale;
}) {
  const { colors, type } = useShell();
  const body = (
    <>
      <View style={styles.stepWords}>
        <View style={styles.fill}>
          <Pair
            start={
              <View style={styles.stepName}>
                <HumText
                  type="body-large"
                  text={{ ...type.fact, fontWeight: open ? "500" : "400" }}
                  color={colors.textPrimary}
                >
                  {name}
                </HumText>
                {between ? (
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    tabular
                    color={colors.textSecondary}
                  >
                    {between}
                  </HumText>
                ) : null}
              </View>
            }
            end={
              <HumText
                type="body-large"
                text={type.rowTitle}
                tabular
                color={colors.textPrimary}
              >
                {amount}
              </HumText>
            }
          />
        </View>
        {/* The totals open nothing; their figures keep in line with the rest. */}
        {open ? <Chevron /> : <View style={styles.noChevron} />}
      </View>
      <Bar
        blocks={[
          {
            key,
            from: costAt(Math.min(from, to), scale),
            to: costAt(Math.max(from, to), scale),
            fill: key === "before" ? "rest" : kind === "less" ? "less" : "lead",
          },
        ]}
      />
    </>
  );
  return open ? (
    <Press
      ref={rowRef(costOpenKey(open))}
      label={spoken}
      onPress={() => onOpen(open)}
      style={styles.step}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenText(spoken)}
      style={styles.step}
    >
      {body}
    </View>
  );
}

/** The charges behind a row or a link, by asset and job. */
function ChargesPage({
  store,
  charges,
  open,
  covered,
  ask,
  holds,
  onOpen,
}: {
  store: CostStore;
  charges: CostCharges;
  open: CostOpen;
  covered: boolean;
  ask: AskParts | null | undefined;
  holds: (to: CostTarget) => boolean;
  onOpen: (to: CostTarget) => void;
}) {
  const { colors, type } = useShell();
  const pad = usePad();
  const { leave, refOf } = useReturn(covered);
  const { other } = charges;
  return (
    <Layer covered={covered}>
      <PushedPage
        title={charges.name}
        detail={costPageDatesText(charges.dates)}
        back={{
          label: costCopy.name,
          onPress: () => store.choose({ open: null, earlier: false }),
        }}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
        scrollY={store.scroll.charges}
      >
        <View style={pad}>
          <Panel kind="lead" style={styles.card}>
            <View>
              <Headline
                title={null}
                total={charges.total}
                change={charges.change}
              />
              {other ? (
                <LinkAction
                  label={other.label}
                  onPress={() => store.choose({ earlier: other.earlier })}
                />
              ) : null}
            </View>
          </Panel>
        </View>
        {/* A new list starts at its first charges. */}
        <ChargeList
          key={charges.title}
          charges={charges}
          by={open.by}
          holds={holds}
          rowRef={refOf}
          onOpen={(to, from) => {
            leave(from);
            onOpen(to);
          }}
        />
      </PushedPage>
    </Layer>
  );
}

function ChargeList({
  charges,
  ...group
}: Omit<Parameters<typeof ChargeGroup>[0], "group"> & {
  charges: CostCharges;
}) {
  const { colors, type } = useShell();
  const pad = usePad();
  const [all, setAll] = useState(false);
  const groups = all ? charges.groups : costFirstCharges(charges.groups);
  return (
    <>
      {groups.map((each) => (
        <View key={each.key} style={pad}>
          <ChargeGroup group={each} {...group} />
        </View>
      ))}
      {charges.none ? (
        <View style={pad}>
          <HumText
            type="body-large"
            text={type.fact}
            color={colors.textSecondary}
          >
            {charges.none}
          </HumText>
        </View>
      ) : null}
      {!all && charges.count > COST_CHARGES ? (
        <View style={pad}>
          <LinkAction
            label={costShowAllText(charges.count)}
            onPress={() => setAll(true)}
          />
        </View>
      ) : null}
    </>
  );
}

function ChargeGroup({
  group,
  by,
  holds,
  rowRef,
  onOpen,
}: {
  group: CostChargeGroup;
  by: CostOpen["by"];
  holds: (to: CostTarget) => boolean;
  rowRef: (key: string) => Ref<HostInstance> | undefined;
  onOpen: OpenRecord;
}) {
  const { colors, type, platform } = useShell();
  const { job } = group;
  const jobTarget: CostTarget | null = job && {
    record: "work_order",
    id: job.id,
  };
  const jobOpens = jobTarget !== null && holds(jobTarget);
  const words = job ? (
    <>
      {job.title ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {job.title}
        </HumText>
      ) : null}
      <HumText
        type="body"
        text={type.rowMeta}
        mono
        color={jobOpens ? colors.link : colors.textSecondary}
      >
        {job.code}
      </HumText>
    </>
  ) : null;
  return (
    <Panel style={styles.cardRadius}>
      <View style={styles.groupHead}>
        <Pair
          start={
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {costGroupText(group, by)}
            </HumText>
          }
          end={
            <HumText
              type="body-large"
              text={type.rowTitle}
              tabular
              color={colors.textPrimary}
            >
              {group.subtotal}
            </HumText>
          }
        />
        {job && jobTarget && jobOpens ? (
          <Press
            ref={rowRef(group.key)}
            label={costOpenJobText(job.code, job.title)}
            onPress={() => onOpen(jobTarget, group.key)}
            style={[styles.job, { minHeight: touchTarget[platform].size }]}
          >
            {words}
          </Press>
        ) : (
          words
        )}
      </View>
      {group.charges.map(({ id, text, meta, amount, note, excluded, to }) => {
        const opens = to !== null && holds(to);
        const ink = excluded ? colors.textSecondary : colors.textPrimary;
        const figure = amount || note;
        const row = (
          <>
            <View style={styles.fill}>
              <Pair
                start={
                  <>
                    <HumText type="body" text={type.status} color={ink}>
                      {text}
                    </HumText>
                    <HumText
                      type="meta"
                      text={{ ...type.rowMeta, fontSize: 13 }}
                      color={colors.textSecondary}
                    >
                      {meta}
                    </HumText>
                  </>
                }
                end={
                  <HumText type="body" text={type.status} tabular color={ink}>
                    {figure}
                  </HumText>
                }
              />
            </View>
            {opens ? <Chevron /> : <View style={styles.noChevron} />}
          </>
        );
        const spoken = [text, figure, meta].filter(Boolean).join(", ");
        return opens ? (
          <Press
            key={id}
            ref={rowRef(id)}
            label={spoken}
            onPress={() => onOpen(to, id)}
            style={styles.charge}
            pressedStyle={{ backgroundColor: colors.surfaceElevated }}
          >
            {row}
          </Press>
        ) : (
          <View
            key={id}
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenText(spoken)}
            style={styles.charge}
          >
            {row}
          </View>
        );
      })}
    </Panel>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  link: { marginLeft: -spacing.sm, alignItems: "flex-start" },
  cardRadius: { borderRadius: 18 },
  card: { borderRadius: 18, padding: spacing.lg, gap: 0 },
  switch: { marginTop: 20, marginBottom: spacing.lg },
  note: { marginTop: spacing.md, alignItems: "flex-start" },
  noteLine: { flexDirection: "row", gap: 6 },
  pair: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  stack: { flexDirection: "column", gap: 2 },
  bars: { gap: spacing.lg },
  figure: { gap: 6 },
  withheld: { flexDirection: "row", alignItems: "center", gap: 6 },
  bar: { height: 12, flexDirection: "row" },
  fillBar: { height: 12 },
  key: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
    rowGap: 6,
    marginTop: spacing.md,
  },
  keyItem: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: spacing.sm,
  },
  swatch: { width: 10, height: 10 },
  listHead: { minHeight: 34, marginTop: 28, justifyContent: "center" },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  figures: { alignItems: "flex-end" },
  all: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
  },
  step: { minHeight: 58, paddingVertical: spacing.sm, gap: 6 },
  stepWords: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  stepName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  noChevron: { width: 18 },
  groupHead: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  job: { justifyContent: "center", alignItems: "flex-start" },
  charge: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  export: { marginTop: spacing.md, alignSelf: "flex-start" },
});
