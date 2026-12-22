// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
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
import { disabledOpacity, radius, spacing } from "@hum/tokens";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { type AskedChart, askAboutChart } from "../ask/chart-scope.ts";
import { Segments } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import type { PinnedChart } from "../reports/custom-report-store.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import {
  type ArrangeProblem,
  arrangePlace,
  type HomeEditing,
  isCompact,
} from "./arrange.ts";
import {
  askableChart,
  type PinOpening,
  type WidgetFace,
  widgetFace,
} from "./figures.ts";
import { HomeCard, HomeLink } from "./HomeCards";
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
      <Icon name="sliders" size={16} color={colors.textPrimary} />
      <HumText type="body" color={colors.textPrimary} style={styles.strong}>
        {t("mobile.home.m5.edit.open")}
      </HumText>
    </Press>
  );
}

export function HomeWidgets({
  home: { monitor, arrange },
  timeZone,
  onOpenBacklog,
  onOpenCompliance,
  onOpenReport,
  onAskChart,
}: {
  home: Arranging;
  timeZone: string;
  onOpenBacklog: (view: BacklogView) => void;
  onOpenCompliance: (view: PmComplianceViewSettings) => void;
  /** Opens the published report a pinned chart comes from, at that chart. */
  onOpenReport?: ((report: string, pinned: PinnedChart) => void) | undefined;
  /** Starts Ask Hum from a pinned chart. Absent while AI is off or offline. */
  onAskChart?: ((asked: AskedChart) => void) | undefined;
}) {
  const { colors, platform } = useShell();
  const shown = useSyncExternalStore(monitor.subscribe, monitor.current);
  const layout = useSyncExternalStore(arrange.subscribe, arrange.state);
  const [view, setView] = useState<HomeView>(() => openHomeLayout(null));
  const [said, setSaid] = useState<{ text: string; editing: boolean } | null>(
    null,
  );
  const listed = shown.widgets.pins;
  if (shown.lost !== null || layout.status === "lost") return null;
  if (listed.value === null)
    return listed.failure || listed.expired ? (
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

  const say = (text: string, whileEditing: boolean) => {
    setSaid({ text, editing: whileEditing });
    if (platform === "ios") AccessibilityInfo.announceForAccessibility(text);
  };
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
        true,
      );
  };
  const resize = (face: WidgetFace, size: HomePinSize) => {
    if (!arrange.resize(face.id, size)) return;
    say(
      isCompact(size)
        ? t("mobile.home.m5.edit.sizedCompact", { name: face.name })
        : t("mobile.home.m5.edit.sizedFull", { name: face.name }),
      true,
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
  const showSaid = said !== null && said.editing === (editing !== null);
  return (
    <View style={styles.stack}>
      {editing ? (
        <EditBar
          editing={editing}
          onResume={() => void arrange.resume()}
          onReset={() => {
            if (arrange.reset(shown.pins.map(({ id }) => id)))
              say(t("mobile.home.m5.edit.resetDone"), true);
          }}
          onDiscard={async () => {
            if (await arrange.discard())
              say(t("mobile.home.m5.edit.discarded"), false);
          }}
          onSave={async () => {
            if (await arrange.save())
              say(t("mobile.home.m5.edit.saved"), false);
          }}
          onReload={() => void arrange.reload()}
        />
      ) : null}
      <View accessibilityLiveRegion="polite">
        {showSaid ? (
          <HumText type="meta" color={colors.textSecondary}>
            {said.text}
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
            : widgets.map(({ pin, size, title }) => {
                const face = widgetFace(pin.id, pin.slot, title);
                return (
                  <WidgetCard
                    key={pin.id}
                    face={face}
                    compact={isCompact(size)}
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
                  type="row-title"
                  color={colors.textPrimary}
                  style={styles.fill}
                >
                  {name}
                </HumText>
                <TextButton
                  label={t("mobile.home.m5.edit.add")}
                  accessibilityLabel={spokenText(
                    t("mobile.home.m5.edit.addNamed", { name }),
                  )}
                  disabled={changing.busy}
                  onPress={() => {
                    if (arrange.add(pin.id))
                      say(t("mobile.home.m5.edit.added", { name }), true);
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

const problemText = (problem: ArrangeProblem) => {
  switch (problem) {
    case "changed":
      return t("mobile.home.m5.edit.changed");
    case "failed":
      return t("mobile.home.m5.edit.failed");
    case "draft_failed":
      return t("mobile.home.m5.edit.draftFailed");
  }
};

export function EditBar({
  editing: { phase, busy, dirty, problem },
  onResume,
  onReset,
  onDiscard,
  onSave,
  onReload,
}: {
  editing: HomeEditing;
  onResume: () => void;
  onReset: () => void;
  onDiscard: () => void;
  onSave: () => void;
  onReload: () => void;
}) {
  const { colors, platform } = useShell();
  const asking = phase === "asking";
  const main = asking
    ? { label: t("mobile.home.m5.edit.resume"), onPress: onResume, on: !busy }
    : {
        label: busy
          ? t("mobile.home.m5.edit.saving")
          : t("mobile.home.m5.edit.save"),
        onPress: onSave,
        on: !busy && dirty && problem !== "changed",
      };
  return (
    <HomeCard
      title={
        asking
          ? t("mobile.home.m5.edit.resumeTitle")
          : t("mobile.home.m5.edit.title")
      }
    >
      {asking ? null : (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.home.m5.edit.scope")}
        </HumText>
      )}
      {problem ? (
        <View accessibilityLiveRegion="assertive" style={styles.note}>
          <Line tone="amber" text={problemText(problem)} />
          {problem === "changed" ? (
            <TextButton
              label={t("mobile.home.m5.edit.reload")}
              align="start"
              disabled={busy}
              onPress={onReload}
            />
          ) : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        {asking ? null : (
          <TextButton
            label={t("mobile.home.m5.edit.reset")}
            disabled={busy}
            onPress={onReset}
          />
        )}
        <TextButton
          label={t("mobile.home.m5.edit.discard")}
          disabled={busy}
          onPress={onDiscard}
        />
        <Press
          label={main.label}
          state={{ busy }}
          onPress={main.on ? main.onPress : undefined}
          style={[
            styles.save,
            {
              minHeight: touchTarget[platform].size,
              backgroundColor: colors.ctaPrimaryBg,
            },
            !main.on && { opacity: disabledOpacity },
          ]}
        >
          <HumText
            type="body"
            color={colors.ctaPrimaryFg}
            style={styles.strong}
          >
            {main.label}
          </HumText>
        </Press>
      </View>
    </HomeCard>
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
  const { colors, platform } = useShell();
  const words = (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
      style={styles.fill}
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
        <Icon name="chevron-down" size={16} color={colors.textSecondary} />
      </View>
    </Press>
  );
}

export function Line({
  tone,
  text,
}: {
  tone: "amber" | "clear" | null;
  text: string;
}) {
  const { colors } = useShell();
  const color =
    tone === "amber"
      ? colors.amberText
      : tone === "clear"
        ? colors.clearText
        : colors.textSecondary;
  return (
    <View style={styles.line}>
      {tone ? (
        <Icon
          name={tone === "amber" ? "warning" : "check"}
          size={16}
          color={color}
        />
      ) : null}
      <HumText type="body" color={color} style={styles.shrink}>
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

/** Compact keeps the number, its target and any warning; Full adds the rest. */
export function WidgetCard({
  face,
  compact,
  timeZone,
  link,
  onAsk = null,
  onRetry,
  tools,
}: {
  face: WidgetFace;
  compact: boolean;
  timeZone: string;
  link: { label: string; onPress: () => void } | null;
  onAsk?: (() => void) | null;
  onRetry: (() => void) | null;
  tools: ReactNode;
}) {
  const { colors } = useShell();
  const missing = stateWords(face.state);
  const time = face.as_of && siteClock(face.as_of, timeZone);
  return (
    <HomeCard title={face.name}>
      {tools}
      {missing ? (
        <HumText type="body" color={colors.textSecondary}>
          {missing}
        </HumText>
      ) : null}
      {face.state === "failed" && onRetry ? (
        <TextButton
          label={t("mobile.home.m5.retry")}
          align="start"
          onPress={onRetry}
        />
      ) : null}
      {face.value ? (
        <HumText
          type={compact ? "title-section" : "large-title"}
          color={colors.textPrimary}
          style={styles.tabular}
        >
          {face.value}
        </HumText>
      ) : null}
      {face.detail && !compact ? (
        <HumText type="body" color={colors.textSecondary}>
          {face.detail}
        </HumText>
      ) : null}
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
                  type="meta"
                  color={colors.textPrimary}
                  style={styles.fill}
                >
                  {bar.label}
                </HumText>
                <HumText
                  type="meta"
                  color={colors.textSecondary}
                  style={styles.tabular}
                >
                  {bar.value}
                </HumText>
              </View>
              <View
                style={[
                  styles.track,
                  { backgroundColor: colors.surfaceSubtle },
                ]}
              >
                <View
                  style={[
                    styles.fillBar,
                    {
                      width: `${Math.round(bar.share * 100)}%`,
                      backgroundColor: colors.dataSeries1,
                    },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      )}
      {face.more && !compact ? (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.home.m5.showing", face.more)}
        </HumText>
      ) : null}
      {face.notes.map((note) => (
        <HumText key={note} type="meta" color={colors.textSecondary}>
          {note}
        </HumText>
      ))}
      {time ? (
        <HumText type="meta" color={colors.textSecondary}>
          {face.stale
            ? t("mobile.home.m5.couldNotRefresh", { time })
            : t("mobile.home.m5.saved", { time })}
        </HumText>
      ) : null}
      {link ? <HomeLink label={link.label} onPress={link.onPress} /> : null}
      {onAsk ? (
        <HomeLink
          label={t("mobile.ask.chart.ask")}
          spoken={t("mobile.ask.chart.askNamed", { chart: face.name })}
          onPress={onAsk}
        />
      ) : null}
    </HomeCard>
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
        <Icon name="chevron-down" size={18} color={colors.textPrimary} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  note: { gap: spacing.sm },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  edit: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  alone: { alignSelf: "flex-end" },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: spacing.lg,
  },
  save: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    borderRadius: radius.action,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  flip: { transform: [{ rotate: "180deg" }] },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  bars: { gap: spacing.md },
  bar: { gap: spacing.unit },
  barText: { flexDirection: "row", gap: spacing.sm },
  track: { height: 8, borderRadius: radius.xs },
  fillBar: { height: 8, borderRadius: radius.xs },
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
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
});
