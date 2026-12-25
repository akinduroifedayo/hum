// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  type HomeChartColor,
  type HomeLayoutDraft,
  type HomePinSize,
  type HomeView,
  homeScreen,
  openHomeLayout,
  type PmComplianceViewSettings,
  plainHomeDesign,
  siteClock,
  spokenText,
} from "@hum/session";
import { disabledOpacity, iconSize, radius, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { type AskedChart, askAboutChart } from "../ask/chart-scope.ts";
import { Segments } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { authorColor } from "../charts/author-color.ts";
import type { PinnedChart } from "../reports/custom-report-store.ts";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { PinnedActionBar } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import {
  type ArrangeProblem,
  type ArrangeState,
  arrangePlace,
  type HomeEditing,
  isCompact,
} from "./arrange.ts";
import {
  askableChart,
  type LineTone,
  type PinOpening,
  type WidgetFace,
  widgetFace,
} from "./figures.ts";
import { CardBody, HomeCard, HomeLink } from "./HomeParts";
import type { PhoneHome } from "./phone-home.ts";
import { showsOwnHome } from "./start.ts";

const PLAIN_LAYOUT: Pick<
  HomeLayoutDraft,
  "layout_id" | "placements" | "design" | "to_add"
> = { layout_id: null, placements: [], design: plainHomeDesign, to_add: [] };

type Arranging = Pick<PhoneHome, "monitor" | "arrange">;

/** `Edit` beside Home's title. It arranges pinned widgets, so none on show means no button. */
export function HomeEditButton({
  home: { monitor, arrange, start },
  online,
  alone = false,
}: {
  home: Arranging & Pick<PhoneHome, "start">;
  online: boolean;
  /** On its own line, where the title can't hold it. */
  alone?: boolean;
}) {
  const { colors, platform } = useShell();
  const { pins } = useSyncExternalStore(monitor.subscribe, monitor.current);
  const { status, editing } = useSyncExternalStore(
    arrange.subscribe,
    arrange.state,
  );
  const own = showsOwnHome(useSyncExternalStore(start.subscribe, start.state));
  if (!own || pins.length === 0 || status !== "ready" || editing) return null;
  return (
    <Press
      label={t("mobile.home.m5.edit.openSpoken")}
      hint={online ? undefined : t("mobile.home.m5.edit.offline")}
      onPress={online ? arrange.start : undefined}
      style={[
        styles.edit,
        alone && styles.alone,
        {
          minHeight: touchTarget[platform].size,
          borderColor: colors.controlLine,
          backgroundColor: colors.surface,
        },
        !online && { opacity: disabledOpacity },
      ]}
    >
      <Icon name="sliders" size={iconSize.small} color={colors.textPrimary} />
      <HumText type="body" color={colors.textPrimary} style={styles.strong}>
        {t("mobile.home.m5.edit.open")}
      </HumText>
    </Press>
  );
}

export function HomeWidgets({
  home: { monitor, arrange },
  refreshNoted = false,
  timeZone,
  onOpenBacklog,
  onOpenCompliance,
  onOpenReport,
  onAskChart,
}: {
  home: Arranging;
  /** Home already says it couldn’t refresh, with its own `Try again`. */
  refreshNoted?: boolean;
  timeZone: string;
  onOpenBacklog: (view: BacklogView) => void;
  onOpenCompliance: (view: PmComplianceViewSettings) => void;
  /** Opens the published report a pinned chart comes from, at that chart. */
  onOpenReport?: ((report: string, pinned: PinnedChart) => void) | undefined;
  /** Starts Ask Hum from a pinned chart. Absent while AI is off or offline. */
  onAskChart?: ((asked: AskedChart) => void) | undefined;
}) {
  const { colors, type, platform } = useShell();
  const shown = useSyncExternalStore(monitor.subscribe, monitor.current);
  const layout = useSyncExternalStore(arrange.subscribe, arrange.state);
  const [view, setView] = useState<HomeView>(() => openHomeLayout(null));
  const [said, setSaid] = useState<string | null>(null);
  const say = (text: string) => {
    setSaid(text);
    if (platform === "ios") AccessibilityInfo.announceForAccessibility(text);
  };
  // `Save` is in the shell's bar, so what ended an edit is read off the store.
  const arranging = layout.editing !== null;
  const wasArranging = useRef(arranging);
  useEffect(() => {
    if (wasArranging.current === arranging) return;
    wasArranging.current = arranging;
    const ended = arranging ? null : endedText(layout.ended);
    setSaid(ended);
    if (ended && platform === "ios")
      AccessibilityInfo.announceForAccessibility(ended);
  }, [arranging, layout.ended, platform]);
  const listed = shown.widgets.pins;
  if (shown.lost !== null || layout.status === "lost") return null;
  if (listed.value === null)
    return (listed.failure || listed.expired) && !refreshNoted ? (
      <View style={styles.note}>
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.widgets.listFailed")}
        </HumText>
        <TextButton
          label={t("mobile.home.m5.retry")}
          align="start"
          onPress={() => void monitor.retry("pins")}
        />
      </View>
    ) : null;

  const { editing } = layout;
  const changing = editing?.phase === "editing" ? editing : null;
  const base = changing?.draft ?? layout.saved ?? PLAIN_LAYOUT;
  const at =
    view.layout_id === base.layout_id ? view : openHomeLayout(base.layout_id);
  const screen = homeScreen(
    shown.pins,
    base,
    changing
      ? {
          ...at,
          folded: Object.fromEntries(
            base.design.sections.map(({ id }) => [id, false]),
          ),
        }
      : at,
  );
  if (!screen || (shown.pins.length === 0 && !editing)) return null;

  const move = (face: WidgetFace, to: "earlier" | "later") => {
    if (!arrange.move(face.id, to)) return;
    const draft = arrange.state().editing?.draft;
    const place = draft && arrangePlace(draft, face.id);
    if (place)
      say(
        t("mobile.home.m5.edit.moved", {
          name: face.name,
          position: place.position,
          count: place.count,
        }),
      );
  };
  const resize = (face: WidgetFace, size: HomePinSize) => {
    if (!arrange.resize(face.id, size)) return;
    say(
      isCompact(size)
        ? t("mobile.home.m5.edit.sizedCompact", { name: face.name })
        : t("mobile.home.m5.edit.sizedFull", { name: face.name }),
    );
  };
  const openPin = (id: string) => {
    const now = monitor.current();
    const slot = now.pins.find((pin) => pin.id === id)?.slot;
    const opens = now.lost === null && slot ? widgetFace(id, slot).opens : null;
    if (opens?.kind === "backlog") onOpenBacklog(opens.view);
    else if (opens?.kind === "pm_compliance") onOpenCompliance(opens.view);
    else if (opens?.kind === "custom")
      onOpenReport?.(opens.report, opens.pinned);
    else void monitor.retryPin(id);
  };
  const askPin = (id: string, title: string | null) => {
    const now = monitor.current();
    const slot = now.pins.find((pin) => pin.id === id)?.slot;
    const chart =
      now.lost === null && slot ? askableChart(id, slot, title) : null;
    if (chart) onAskChart?.(askAboutChart({ kind: "pin", pin: id }, chart));
    else void monitor.retryPin(id);
  };
  const opener = ({ id, opens }: WidgetFace) => {
    if (changing || !opens || (opens.kind === "custom" && !onOpenReport))
      return null;
    return { label: openingText(opens.kind), onPress: () => openPin(id) };
  };
  const warnings = changing
    ? []
    : screen.out_of_sight.flatMap(({ id, slot }) => {
        const look = base.design.widgets.find(({ pin_id }) => pin_id === id);
        const { name, warning } = widgetFace(id, slot, look?.title ?? null);
        return warning ? [{ id, name, warning }] : [];
      });
  return (
    <View style={styles.stack}>
      {editing ? (
        <EditBar
          editing={editing}
          onResume={() => void arrange.resume()}
          onReset={() => {
            if (arrange.reset(shown.pins.map(({ id }) => id)))
              say(t("mobile.home.m5.edit.resetDone"));
          }}
          onDiscard={() => void arrange.discard()}
          onReload={() => void arrange.reload()}
        />
      ) : null}
      <View accessibilityLiveRegion="polite">
        {said ? (
          <HumText type="meta" color={colors.textSecondary}>
            {said}
          </HumText>
        ) : null}
      </View>
      {layout.status === "failed" ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.home.m5.widgets.layoutFailed")}
        </HumText>
      ) : null}
      {screen.tabs.length > 1 ? (
        <Segments
          label={t("mobile.home.m5.widgets.tabs")}
          choices={screen.tabs.map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
          value={screen.tab_id ?? ""}
          onChange={(tab_id) => setView({ ...at, tab_id })}
          stackLarge
        />
      ) : null}
      {screen.groups.map(({ section, folded, widgets }) => (
        <View key={section?.id ?? "top"} style={styles.stack}>
          {section?.heading ? (
            <SectionHeading
              text={section.heading}
              folded={folded}
              onPress={
                section.fold === "fixed" || changing
                  ? null
                  : () =>
                      setView({
                        ...at,
                        folded: { ...at.folded, [section.id]: !folded },
                      })
              }
            />
          ) : null}
          {folded
            ? null
            : widgets.map(({ pin, size, title, color }) => {
                const face = widgetFace(pin.id, pin.slot, title);
                return (
                  <WidgetCard
                    key={pin.id}
                    face={face}
                    compact={isCompact(size)}
                    color={color}
                    timeZone={timeZone}
                    link={opener(face)}
                    onAsk={
                      onAskChart &&
                      !changing &&
                      askableChart(pin.id, pin.slot, title)
                        ? () => askPin(pin.id, title)
                        : null
                    }
                    onRetry={
                      changing ? null : () => void monitor.retryPin(pin.id)
                    }
                    tools={
                      changing ? (
                        <WidgetTools
                          face={face}
                          size={size}
                          place={arrangePlace(changing.draft, pin.id)}
                          busy={changing.busy}
                          onMove={(to) => move(face, to)}
                          onResize={(next) => resize(face, next)}
                        />
                      ) : null
                    }
                  />
                );
              })}
        </View>
      ))}
      {warnings.length > 0 ? (
        <HomeCard title={t("mobile.home.m5.widgets.hiddenTitle")}>
          {warnings.map(({ id, name, warning }) => (
            <Line
              key={id}
              tone="amber"
              text={t("mobile.home.m5.widgets.hiddenWarning", {
                name,
                warning,
              })}
            />
          ))}
        </HomeCard>
      ) : null}
      {changing && screen.to_add.length > 0 ? (
        <HomeCard title={t("mobile.home.m5.edit.addTitle")}>
          {screen.to_add.map(({ pin, title }) => {
            const { name } = widgetFace(pin.id, pin.slot, title);
            return (
              <View key={pin.id} style={styles.addRow}>
                <HumText
                  type="body-large"
                  text={type.rowTitle}
                  color={colors.textPrimary}
                  style={styles.shrink}
                >
                  {name}
                </HumText>
                <ActionButton
                  label={t("mobile.home.m5.edit.add")}
                  spoken={t("mobile.home.m5.edit.addNamed", { name })}
                  tone="secondary"
                  size="list"
                  disabled={changing.busy}
                  onPress={() => {
                    if (arrange.add(pin.id))
                      say(t("mobile.home.m5.edit.added", { name }));
                  }}
                />
              </View>
            );
          })}
        </HomeCard>
      ) : null}
    </View>
  );
}

export function openingText(kind: PinOpening["kind"]): string {
  switch (kind) {
    case "backlog":
      return t("mobile.home.m5.backlog.report");
    case "pm_compliance":
      return t("mobile.home.m5.widgets.openCompliance");
    case "custom":
      return t("mobile.customReport.open");
  }
}

function problemText(problem: ArrangeProblem) {
  switch (problem) {
    case "changed":
      return t("mobile.home.m5.edit.changed");
    case "failed":
      return t("mobile.home.m5.edit.failed");
    case "draft_failed":
      return t("mobile.home.m5.edit.draftFailed");
  }
}

function endedText(ended: ArrangeState["ended"]) {
  switch (ended) {
    case "saved":
      return t("mobile.home.m5.edit.saved");
    case "discarded":
      return t("mobile.home.m5.edit.discarded");
    case null:
      return null;
  }
}

/** What arranging Home changes, over its widgets. `Save` is in the bottom bar. */
export function EditBar({
  editing: { phase, busy, problem },
  onResume,
  onReset,
  onDiscard,
  onReload,
}: {
  editing: HomeEditing;
  onResume: () => void;
  onReset: () => void;
  onDiscard: () => void;
  onReload: () => void;
}) {
  const { colors, type } = useShell();
  const asking = phase === "asking";
  const actions = asking
    ? [
        { label: t("mobile.home.m5.edit.discard"), onPress: onDiscard },
        { label: t("mobile.home.m5.edit.resume"), onPress: onResume },
      ]
    : [
        { label: t("mobile.home.m5.edit.reset"), onPress: onReset },
        { label: t("mobile.home.m5.edit.discard"), onPress: onDiscard },
      ];
  return (
    <HomeCard
      title={
        asking
          ? t("mobile.home.m5.edit.resumeTitle")
          : t("mobile.home.m5.edit.title")
      }
    >
      {asking ? null : (
        <HumText type="body" text={type.fact} color={colors.textSecondary}>
          {t("mobile.home.m5.edit.scope")}
        </HumText>
      )}
      {asking && problem ? (
        <View accessibilityLiveRegion="assertive">
          <Line tone="amber" text={problemText(problem)} />
        </View>
      ) : null}
      <View style={styles.actions}>
        {asking && problem === "changed" ? (
          <ActionButton
            label={t("mobile.home.m5.edit.reload")}
            tone="secondary"
            size="list"
            disabled={busy}
            style={styles.action}
            onPress={onReload}
          />
        ) : null}
        {actions.map(({ label, onPress }) => (
          <ActionButton
            key={label}
            label={label}
            tone="secondary"
            size="list"
            disabled={busy}
            style={styles.action}
            onPress={onPress}
          />
        ))}
      </View>
    </HomeCard>
  );
}

/**
 * `Save` in a bottom bar while Home is arranged, under what stopped a change.
 * Where another device changed this Home, reading it again takes its place.
 */
export function HomeSaveBar({
  arrange,
  editing: { busy, dirty, problem },
  below,
}: {
  arrange: Pick<PhoneHome["arrange"], "save" | "reload">;
  editing: HomeEditing;
  /** The room the tabs take over this bar's end; none where they are under it. */
  below: number;
}) {
  return (
    <PinnedActionBar inset={below}>
      {problem ? (
        <View accessibilityLiveRegion="assertive">
          <Line tone="amber" text={problemText(problem)} />
        </View>
      ) : null}
      {problem === "changed" ? (
        <ActionButton
          label={t("mobile.home.m5.edit.reload")}
          tone="secondary"
          disabled={busy}
          onPress={() => void arrange.reload()}
        />
      ) : (
        <ActionButton
          label={
            busy
              ? t("mobile.home.m5.edit.saving")
              : t("mobile.home.m5.edit.save")
          }
          busy={busy}
          disabled={!busy && !dirty}
          onPress={() => void arrange.save()}
        />
      )}
    </PinnedActionBar>
  );
}

function SectionHeading({
  text,
  folded,
  onPress,
}: {
  text: string;
  folded: boolean;
  onPress: (() => void) | null;
}) {
  const { colors, type, platform } = useShell();
  const words = (
    <HumText
      type="body"
      text={{ ...type.rowMeta, lineHeight: 20, fontWeight: "600" }}
      color={colors.textPrimary}
      accessibilityRole="header"
      style={styles.shrink}
    >
      {text}
    </HumText>
  );
  if (!onPress) return <View style={styles.sectionHead}>{words}</View>;
  return (
    <Press
      label={text}
      state={{ expanded: !folded }}
      onPress={onPress}
      style={[styles.sectionHead, { minHeight: touchTarget[platform].size }]}
    >
      {words}
      <View style={folded ? undefined : styles.flip}>
        <Icon
          name="chevron-down"
          size={iconSize.small}
          color={colors.textSecondary}
        />
      </View>
    </Press>
  );
}

export function Line({ tone, text }: { tone: LineTone; text: string }) {
  const { colors, type, fontScale } = useShell();
  const color =
    tone === "amber"
      ? colors.amberText
      : tone === "clear"
        ? colors.clearText
        : colors.textSecondary;
  return (
    <View style={styles.line}>
      {tone ? (
        <View
          style={[
            styles.lineIcon,
            { height: type.rowMeta.lineHeight * fontScale },
          ]}
        >
          <Icon
            name={tone === "clear" ? "check" : "warning"}
            size={iconSize.small}
            color={color}
          />
        </View>
      ) : null}
      <HumText
        type="body"
        text={type.rowMeta}
        color={color}
        style={styles.shrink}
      >
        {text}
      </HumText>
    </View>
  );
}

function stateWords(state: WidgetFace["state"]): string | null {
  switch (state) {
    case "shown":
      return null;
    case "loading":
      return t("mobile.home.m5.widgets.loading");
    case "failed":
      return t("mobile.home.m5.widgets.failed");
    case "expired":
      return t("mobile.home.m5.expired");
    case "source_removed":
      return t("mobile.home.m5.widgets.removed");
    case "unavailable":
      return t("mobile.home.m5.widgets.unavailable");
  }
}

/**
 * One widget, its name inside the card, so a section's heading on the ground
 * stays the only one there. Compact keeps the number, its target and any
 * warning; Full adds the rest.
 */
export function WidgetCard({
  face,
  compact,
  color = "iris",
  timeZone,
  link,
  onAsk = null,
  onRetry,
  tools,
}: {
  face: WidgetFace;
  compact: boolean;
  /** The colour the person chose for its chart. */
  color?: HomeChartColor;
  timeZone: string;
  link: { label: string; onPress: () => void } | null;
  onAsk?: (() => void) | null;
  onRetry: (() => void) | null;
  tools: ReactNode;
}) {
  const { colors, type, scheme } = useShell();
  const missing = stateWords(face.state);
  const time = face.as_of && siteClock(face.as_of, timeZone);
  const quiet = (words: string, key?: string) => (
    <HumText
      key={key}
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
    >
      {words}
    </HumText>
  );
  return (
    <Panel>
      <CardBody>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {face.name}
        </HumText>
        {tools}
        {missing ? quiet(missing) : null}
        {face.state === "failed" && onRetry ? (
          <TextButton
            label={t("mobile.home.m5.retry")}
            align="start"
            onPress={onRetry}
          />
        ) : null}
        {face.value ? (
          <HumText
            type="title-section"
            text={{ ...type.rowTitle, fontSize: 24, lineHeight: 30 }}
            tabular
            color={colors.textPrimary}
          >
            {face.value}
          </HumText>
        ) : null}
        {face.detail && !compact ? quiet(face.detail) : null}
        {face.lines.map((line) => (
          <Line key={line.key} tone={line.tone} text={line.text} />
        ))}
        {compact || face.bars.length === 0 ? null : (
          <View style={styles.bars}>
            {face.bars.map((bar) => (
              <View
                key={bar.key}
                accessible
                accessibilityLabel={spokenText(`${bar.label}, ${bar.value}`)}
                style={styles.bar}
              >
                <View style={styles.barText}>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textPrimary}
                    style={styles.shrink}
                  >
                    {bar.label}
                  </HumText>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    tabular
                    color={colors.textPrimary}
                    style={styles.strong}
                  >
                    {bar.value}
                  </HumText>
                </View>
                <View
                  style={[
                    styles.mark,
                    {
                      width: `${Math.round(bar.share * 100)}%`,
                      backgroundColor: authorColor(color, scheme),
                    },
                  ]}
                />
              </View>
            ))}
          </View>
        )}
        {face.more && !compact
          ? quiet(t("mobile.home.m5.showing", face.more))
          : null}
        {face.notes.map((note) => quiet(note, note))}
        {time
          ? quiet(
              face.stale
                ? t("mobile.home.m5.couldNotRefresh", { time })
                : t("mobile.home.m5.saved", { time }),
            )
          : null}
        {link ? <HomeLink label={link.label} onPress={link.onPress} /> : null}
        {onAsk ? (
          <HomeLink
            label={t("mobile.ask.chart.ask")}
            spoken={t("mobile.ask.chart.askNamed", { chart: face.name })}
            onPress={onAsk}
          />
        ) : null}
      </CardBody>
    </Panel>
  );
}

export function WidgetTools({
  face: { name },
  size,
  place,
  busy,
  onMove,
  onResize,
}: {
  face: Pick<WidgetFace, "name">;
  size: HomePinSize;
  place: ReturnType<typeof arrangePlace>;
  busy: boolean;
  onMove: (to: "earlier" | "later") => void;
  onResize: (size: HomePinSize) => void;
}) {
  return (
    <View style={styles.tools}>
      <View style={styles.moves}>
        <MoveButton
          up
          label={t("mobile.home.m5.edit.up", { name })}
          onPress={!busy && place?.earlier ? () => onMove("earlier") : null}
        />
        <MoveButton
          up={false}
          label={t("mobile.home.m5.edit.down", { name })}
          onPress={!busy && place?.later ? () => onMove("later") : null}
        />
      </View>
      <View style={styles.sizes}>
        <Segments
          label={t("mobile.home.m5.edit.size", { name })}
          choices={[
            { value: "small", label: t("mobile.home.m5.edit.compact") },
            { value: "medium", label: t("mobile.home.m5.edit.full") },
          ]}
          value={isCompact(size) ? "small" : "medium"}
          onChange={(next) => {
            if (isCompact(next) !== isCompact(size)) onResize(next);
          }}
          stackLarge
        />
      </View>
    </View>
  );
}

function MoveButton({
  up,
  label,
  onPress,
}: {
  up: boolean;
  label: string;
  onPress: (() => void) | null;
}) {
  const { colors, platform } = useShell();
  const { size } = touchTarget[platform];
  return (
    <Press
      label={label}
      onPress={onPress ?? undefined}
      style={[
        styles.move,
        { width: size, height: size, borderColor: colors.controlLine },
        !onPress && { opacity: disabledOpacity },
      ]}
    >
      <View style={up ? styles.flip : undefined}>
        <Icon
          name="chevron-down"
          size={iconSize.standard}
          color={colors.textPrimary}
        />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  note: { gap: spacing.sm },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  edit: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  alone: { alignSelf: "flex-end" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: { flexGrow: 1 },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  flip: { transform: [{ rotate: "180deg" }] },
  line: { flexDirection: "row", gap: spacing.sm },
  lineIcon: { justifyContent: "center" },
  bars: { gap: spacing.md },
  bar: { gap: spacing.unit },
  barText: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: spacing.md,
  },
  mark: { height: 8 },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  moves: { flexDirection: "row", gap: spacing.sm },
  move: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.md,
  },
  sizes: { flexGrow: 1, minWidth: 160 },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});
