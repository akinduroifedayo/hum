import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  type HomeDefaultCard,
  type HomeLayoutNames,
  type HomeOpening,
  type PmComplianceViewSettings,
  type HomeStart as SharedStart,
  spokenText,
} from "@hum/session";
import { disabledOpacity, iconSize, spacing } from "@hum/tokens";
import { useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { isCompact } from "./arrange.ts";
import type { WidgetFace } from "./figures.ts";
import { HomeCard, HomeLink } from "./HomeParts";
import { Line, openingText, WidgetCard } from "./HomeWidgets";
import type { PhoneHome } from "./phone-home.ts";
import { type PublishedBoard, publishedFaces } from "./published-board.ts";
import type { StartProblem } from "./start.ts";

function ownName({ layouts }: HomeLayoutNames, id: string | null): string {
  return (
    layouts.find((each) => each.id === id)?.name ??
    t("mobile.home.m5.start.own")
  );
}

function openingName(
  opening: HomeOpening | SharedStart,
  names: HomeLayoutNames,
): string {
  switch (opening.kind) {
    case "default":
      return opening.default.name;
    case "choose":
      return t("mobile.home.m5.start.notChosen");
    case "role":
      return ownName(names, names.starting);
    case "own":
      return ownName(
        names,
        "view" in opening ? opening.view.layout_id : names.starting,
      );
  }
}

function startProblemText(problem: StartProblem): string {
  switch (problem) {
    case "failed":
      return t("mobile.home.m5.start.failed");
    case "gone":
      return t("mobile.home.m5.start.gone");
    case "changed":
      return t("mobile.home.m5.start.changed");
    case "phone_kept":
      return t("mobile.home.m5.start.phoneKept");
  }
}

/** The layout Home opens with on this phone, and the ways to change it. */
export function HomeStart({
  home: { monitor, arrange, start },
  online,
  refreshNoted = false,
  timeZone,
}: {
  home: Pick<PhoneHome, "monitor" | "arrange" | "start">;
  online: boolean;
  /** Home already says it couldn’t refresh, with its own `Try again`. */
  refreshNoted?: boolean;
  timeZone: string;
}) {
  const { colors, type, platform } = useShell();
  const { status, opened, shown, preview, busy, problem } =
    useSyncExternalStore(start.subscribe, start.state);
  const { editing } = useSyncExternalStore(arrange.subscribe, arrange.state);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  if (editing || status === "lost") return null;
  if (!opened || !shown)
    return status === "failed" && !refreshNoted ? (
      <View style={styles.tight}>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {t("mobile.home.m5.start.loadFailed")}
        </HumText>
        <TextButton
          label={t("mobile.home.m5.retry")}
          align="start"
          onPress={() => void start.load()}
        />
      </View>
    ) : null;

  const { names } = opened;
  const { defaults, start: shared } = opened.start;
  const own = names.phone_starting;
  if (defaults.length === 0 && names.layouts.length === 0 && own === null)
    return null;
  const choosing = shown.kind === "choose";
  const current = openingName(shown, names);
  const off = !online || busy;
  const previewed = defaults.find(({ id }) => id === preview?.id);
  const save = async (saving: Promise<boolean>, done: string) => {
    if (!(await saving)) return;
    setSaid(done);
    if (platform === "ios") AccessibilityInfo.announceForAccessibility(done);
  };
  const card = (each: HomeDefaultCard) => (
    <PublishedRow
      key={each.id}
      card={each}
      current={shown.kind === "default" && shown.default.id === each.id}
      previewing={preview?.id === each.id}
      off={off}
      onPreview={() => start.preview(preview?.id === each.id ? null : each.id)}
      onUse={() =>
        void save(
          start.use(each),
          t("mobile.home.m5.start.adopted", { name: each.name }),
        )
      }
    />
  );
  return (
    <View style={styles.stack}>
      {choosing ? (
        <HomeCard title={t("mobile.home.m5.start.chooseTitle")}>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {t("mobile.home.m5.start.siteScope")}
          </HumText>
          {shown.options.map(card)}
        </HomeCard>
      ) : (
        <HomeLink
          label={current}
          spoken={t("mobile.home.m5.start.spoken", { name: current })}
          expanded={open}
          onPress={() => {
            if (open) start.preview(null);
            setOpen(!open);
          }}
        />
      )}
      {open && !choosing ? (
        <HomeCard title={t("mobile.home.m5.start.phoneTitle")}>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={spokenText(
              t("mobile.home.m5.start.phoneTitle"),
            )}
          >
            <LayoutChoice
              name={t("mobile.home.m5.start.shared")}
              detail={openingName(shared, names)}
              chosen={own === null}
              off={off}
              onChoose={() =>
                void save(
                  start.startPhone(null),
                  t("mobile.home.m5.start.savedShared"),
                )
              }
            />
            {[null, ...names.layouts.map(({ id }) => id)].map((id) => (
              <LayoutChoice
                key={id ?? "own"}
                name={ownName(names, id)}
                chosen={own !== null && own.layout_id === id}
                off={off}
                onChoose={() =>
                  void save(
                    start.startPhone({ layout_id: id }),
                    t("mobile.home.m5.start.saved", {
                      name: ownName(names, id),
                    }),
                  )
                }
              />
            ))}
          </View>
        </HomeCard>
      ) : null}
      {open && !choosing && defaults.length > 0 ? (
        <HomeCard title={t("mobile.home.m5.start.siteTitle")}>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {t("mobile.home.m5.start.siteScope")}
          </HumText>
          {defaults.map(card)}
          {shared.kind === "default" ? (
            <ActionButton
              label={t("mobile.home.m5.start.useOwn")}
              tone="secondary"
              size="list"
              disabled={off}
              onPress={() =>
                void save(
                  start.useOwn(),
                  t("mobile.home.m5.start.adopted", {
                    name: ownName(names, names.starting),
                  }),
                )
              }
            />
          ) : null}
        </HomeCard>
      ) : null}
      {!online && (open || choosing) ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {t("mobile.home.m5.start.offline")}
        </HumText>
      ) : null}
      {problem ? (
        <View accessibilityLiveRegion="assertive">
          <Line tone="amber" text={startProblemText(problem)} />
        </View>
      ) : null}
      <View accessibilityLiveRegion="polite">
        {said && !problem ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {said}
          </HumText>
        ) : null}
      </View>
      {preview && previewed ? (
        <View style={styles.stack}>
          <HumText
            type="body"
            text={{ ...type.rowMeta, lineHeight: 20, fontWeight: "600" }}
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {t("mobile.home.m5.start.previewTitle", { name: previewed.name })}
          </HumText>
          <PublishedWidgets
            key={preview.id}
            board={preview}
            monitor={monitor}
            timeZone={timeZone}
          />
        </View>
      ) : null}
    </View>
  );
}

function LayoutChoice({
  name,
  detail,
  chosen,
  off,
  onChoose,
}: {
  name: string;
  detail?: string;
  chosen: boolean;
  off: boolean;
  onChoose: () => void;
}) {
  const { colors, type, platform } = useShell();
  return (
    <Press
      label={[name, detail].filter(Boolean).join(", ")}
      role="radio"
      state={{ checked: chosen }}
      onPress={off || chosen ? undefined : onChoose}
      style={[
        styles.choice,
        { minHeight: touchTarget[platform].size },
        off && { opacity: disabledOpacity },
      ]}
    >
      <View style={styles.words}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {name}
        </HumText>
        {detail ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {detail}
          </HumText>
        ) : null}
      </View>
      {chosen ? (
        <Icon name="check" size={iconSize.standard} color={colors.focus} />
      ) : null}
    </Press>
  );
}

function PublishedRow({
  card: { name, summary },
  current,
  previewing,
  off,
  onPreview,
  onUse,
}: {
  card: HomeDefaultCard;
  current: boolean;
  previewing: boolean;
  off: boolean;
  onPreview: () => void;
  onUse: () => void;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.tight}>
      <HumText
        type="body-large"
        text={type.rowTitle}
        color={colors.textPrimary}
      >
        {name}
      </HumText>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {summary}
      </HumText>
      {current ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {t("mobile.home.m5.start.current")}
        </HumText>
      ) : null}
      <View style={styles.actions}>
        <ActionButton
          label={
            previewing
              ? t("mobile.home.m5.start.previewClose")
              : t("mobile.home.m5.start.preview")
          }
          spoken={
            previewing
              ? t("mobile.home.m5.start.previewCloseNamed", { name })
              : t("mobile.home.m5.start.previewNamed", { name })
          }
          tone="secondary"
          size="list"
          style={styles.action}
          disabled={off && !previewing}
          onPress={onPreview}
        />
        {current ? null : (
          <ActionButton
            label={t("mobile.home.m5.start.use")}
            spoken={t("mobile.home.m5.start.useNamed", { name })}
            tone="secondary"
            size="list"
            style={styles.action}
            disabled={off}
            onPress={onUse}
          />
        )}
      </View>
    </View>
  );
}

/** A published layout's widgets. Without `onOpen` they only show, as in a preview. */
export function PublishedWidgets({
  board,
  monitor,
  timeZone,
  onOpen,
}: {
  board: PublishedBoard;
  monitor: PhoneHome["monitor"];
  timeZone: string;
  onOpen?: {
    backlog: (view: BacklogView) => void;
    compliance: (view: PmComplianceViewSettings) => void;
  };
}) {
  const { colors, type } = useShell();
  const state = useSyncExternalStore(board.subscribe, board.state);
  const { widgets } = useSyncExternalStore(monitor.subscribe, monitor.current);
  const { layout } = state;
  const retry = () => {
    void board.refresh();
    void monitor.retry("backlog");
  };
  if (layout.value === null)
    return (
      <View style={styles.tight}>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {layout.expired
            ? t("mobile.home.m5.expired")
            : layout.failure
              ? t("mobile.home.m5.start.layoutFailed")
              : t("mobile.home.m5.widgets.loading")}
        </HumText>
        {layout.expired || layout.failure ? (
          <TextButton
            label={t("mobile.home.m5.retry")}
            align="start"
            onPress={retry}
          />
        ) : null}
      </View>
    );
  const openNow = (id: string) => {
    const opens = publishedFaces(
      board.state(),
      monitor.current().widgets.backlog,
    ).find(({ face }) => face.id === id)?.face.opens;
    if (opens?.kind === "backlog") onOpen?.backlog(opens.view);
    else if (opens?.kind === "pm_compliance") onOpen?.compliance(opens.view);
    else retry();
  };
  const link = ({ id, opens }: WidgetFace) =>
    onOpen && opens
      ? { label: openingText(opens.kind), onPress: () => openNow(id) }
      : null;
  return (
    <View style={styles.stack}>
      {publishedFaces(state, widgets.backlog).map(({ face, size }) => (
        <WidgetCard
          key={face.id}
          face={face}
          compact={isCompact(size)}
          timeZone={timeZone}
          link={link(face)}
          onRetry={retry}
          tools={null}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  tight: { gap: spacing.sm },
  words: { flex: 1, gap: spacing.unit },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: { flexGrow: 1 },
});
