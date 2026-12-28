import { t } from "@hum/i18n/mobile";
import {
  type WordsBy as Program,
  spokenText,
  workOrderStatusLabels,
} from "@hum/session";
import {
  iconSize,
  phoneSizes,
  radius,
  spacing,
  workOrderStatusIcon,
} from "@hum/tokens";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
} from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AgentName } from "../agents/ui";
import { AssetPicture } from "../assets/picture";
import type { Pill } from "../locations/view.ts";
import { dottedText } from "../primitives.ts";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  recordTextMaxScale,
  screenMargin,
  wholeWordScale,
} from "../shell/layout.ts";
import { HumText, LargeTitle, Press, useShell } from "../shell/ui";
import { Panel, PanelRow, StatusLine, toneLook } from "./blocks";
import {
  checklistCopy,
  recordPageCopy as recordCopy,
  workOrderCopy as words,
} from "./copy.ts";
import type { RowState } from "./list.ts";
import { unbroken } from "./model.ts";
import { RecordCode } from "./RecordBar";
import type { RecordFact } from "./record-view.ts";
import { statusLook } from "./status-color.ts";
import { Lane, StepButton, StepNote } from "./step-blocks";
import type { WorkAssetRef } from "./WorkOrdersScreen";

// The record's top: what it is, on which machine, and what is next.

export function RecordTitle({
  code,
  title,
  by,
  titleRef,
  status,
  note,
  approval,
  children,
}: {
  /** The ID when the bar can't hold it, or the words before Hum gives one. */
  code: { text: string; given: boolean } | null;
  title: string;
  /** The program whose words the title is. */
  by: Program | undefined;
  titleRef: Ref<HostInstance>;
  status: keyof typeof workOrderStatusIcon;
  note: string;
  /** On a line of its own under the status; `note` is what the phone last knew. */
  approval: (RowState & { note?: string; spoken: string }) | null;
  children?: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.title}>
      {code ? <RecordCode code={code.text} given={code.given} /> : null}
      <LargeTitle ref={titleRef} text={unbroken(title)} kind="record" />
      {by ? <AgentName kind={by.kind} name={by.agent_name} /> : null}
      <StatusLine
        icon={workOrderStatusIcon[status]}
        label={workOrderStatusLabels[status]}
        {...statusLook(colors, status)}
        note={note}
      />
      {approval ? (
        <View accessible accessibilityLabel={spokenText(approval.spoken)}>
          <StatusLine
            icon={approval.icon}
            label={approval.label}
            color={
              approval.tone === "amber"
                ? colors.amberText
                : colors.textSecondary
            }
            note={approval.note}
          />
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Who cancelled it, when and why, before anything else. */
export function CancelledCard({
  line,
  reason,
}: {
  line: string;
  reason: string | null;
}) {
  const { colors, type } = useShell();
  return (
    <Panel kind="lead">
      <View style={styles.text}>
        <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
          {`${workOrderStatusLabels.cancelled} ${line}`}
        </HumText>
        {reason ? (
          <HumText type="body" text={type.fact} color={colors.textPrimary}>
            {words.quoted(reason)}
          </HumText>
        ) : null}
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {words.cancelledNote}
        </HumText>
      </View>
    </Panel>
  );
}

/** What has not reached Hum yet, or was refused, in words. */
export function SyncLine({ pill }: { pill: Pill }) {
  const { colors } = useShell();
  return (
    <StepNote
      icon={pill.tone === "redline" ? "alert" : "clock"}
      color={toneLook(colors, pill.tone).color}
    >
      {pill.reason ? `${pill.label}. ${pill.reason}` : pill.label}
    </StepNote>
  );
}

/** The machine panel: the picture, which opens the photo, beside what it is. */
export function PicturePanel({
  picture,
  children,
}: {
  picture: Omit<
    ComponentProps<typeof AssetPicture>,
    "slot" | "openable" | "lane" | "style"
  >;
  children: ReactNode;
}) {
  const large = useShell().fontScale >= largeTextScale;
  const pictured = Boolean(picture.mainPhoto || picture.type);
  const words = (
    <View
      style={[
        large ? styles.text : styles.fillText,
        // Under the picture: the card's width, so a wrapped line can't pass it.
        large && pictured && styles.wide,
      ]}
    >
      {children}
    </View>
  );
  if (!pictured)
    return (
      <Panel>
        <PanelRow>{words}</PanelRow>
      </Panel>
    );
  return (
    <Panel
      kind="lead"
      fill="focus"
      style={large ? styles.machineTall : styles.machine}
    >
      <AssetPicture {...picture} slot="header" openable />
      {words}
    </Panel>
  );
}

/** The machine the work is on. */
export function MachinePanel({
  asset,
  type: machineType,
}: {
  asset: WorkAssetRef;
  type: { drawing: string | null } | null;
}) {
  const { colors, type } = useShell();
  return (
    <PicturePanel
      picture={{
        assetId: asset.id,
        name: asset.name,
        mainPhoto: asset.main_photo,
        type: machineType,
      }}
    >
      <HumText
        type="body"
        text={type.rowTitle}
        color={colors.textPrimary}
        maxScale={recordTextMaxScale}
      >
        {asset.name}
      </HumText>
      {asset.code ? (
        <HumText
          type="body"
          text={type.rowMeta}
          mono
          color={colors.textSecondary}
        >
          {unbroken(asset.code)}
        </HumText>
      ) : null}
    </PicturePanel>
  );
}

/** Work at a place, or a route, has no machine to picture. */
export function PlaceRow({
  text,
  spoken,
}: {
  text: string;
  /** The line with its whole date, where `text` shortens it. */
  spoken?: string;
}) {
  const { colors, type } = useShell();
  return (
    <Panel>
      <PanelRow style={styles.top}>
        <Lane icon="pin" line={type.rowTitle.lineHeight} />
        <HumText
          type="body"
          text={type.rowTitle}
          color={colors.textPrimary}
          accessibilityLabel={spokenText(spoken)}
          style={styles.fill}
        >
          {dottedText(text)}
        </HumText>
      </PanelRow>
    </Panel>
  );
}

export function NextStepCard({
  sentence,
  lifted,
  jump,
  timer,
}: {
  sentence: string;
  /** This person's timer is running. */
  lifted: boolean;
  jump: { number: number; open: () => void } | null;
  /** That timer, when this person may stop it here. */
  timer: { elapsed: string; onStop: () => void } | null;
}) {
  const { colors, platform, type } = useShell();
  const said = useRef(sentence);
  useEffect(() => {
    if (said.current === sentence) return;
    said.current = sentence;
    // Android's live region below says it; iOS has none.
    if (platform === "ios")
      AccessibilityInfo.announceForAccessibility(spokenText(sentence));
  }, [sentence, platform]);
  if (!lifted && jump?.number === 1) return null;
  const top = (
    <View
      style={[
        styles.next,
        timer && jump && { minHeight: phoneSizes.target[platform] },
      ]}
    >
      <View style={styles.fillText}>
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.textSecondary}
          accessibilityRole="header"
        >
          {recordCopy.nextStep}
        </HumText>
        <HumText
          type="body"
          text={type.rowTitle}
          tabular
          color={colors.textPrimary}
          accessibilityLiveRegion="polite"
        >
          {sentence}
        </HumText>
      </View>
      {jump ? (
        <Icon
          name="chevron-down"
          color={colors.textSecondary}
          size={iconSize.compact}
        />
      ) : null}
    </View>
  );
  const line = lifted && { borderColor: colors.focus };
  const tappable = (children: ReactNode) =>
    jump ? (
      <Press
        onPress={jump.open}
        label={`${sentence}. ${checklistCopy.goToStep(jump.number)}`}
      >
        {children}
      </Press>
    ) : (
      children
    );
  if (!timer)
    return tappable(
      <Panel kind="lead" style={line}>
        {top}
      </Panel>,
    );
  return (
    <Panel kind="lead" style={line}>
      {tappable(top)}
      <RunningTimer {...timer} />
    </Panel>
  );
}

/** This person's running timer. Nothing reads it out as it changes. */
function RunningTimer({
  elapsed,
  onStop,
}: {
  elapsed: string;
  onStop: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  return (
    <View
      style={[styles.timer, fontScale >= largeTextScale && styles.timerTall]}
    >
      <View
        accessible
        accessibilityLabel={spokenText(
          t("mobile.work-orders.record.timerRunning", { elapsed }),
        )}
        style={styles.elapsed}
      >
        <Icon
          name="timer"
          color={colors.textPrimary}
          size={iconSize.standard}
        />
        <HumText
          type="body-large"
          text={type.barButton}
          tabular
          color={colors.textPrimary}
          style={styles.shrink}
        >
          {elapsed}
        </HumText>
      </View>
      <StepButton
        label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.2")}
        onPress={onStop}
      />
    </View>
  );
}

export function RecordFacts({
  children,
  facts,
  onOpen,
}: {
  children?: ReactNode;
  facts: readonly RecordFact[];
  onOpen: (opens: NonNullable<RecordFact["opens"]>) => void;
}) {
  return (
    <View>
      {facts.map((fact) => (
        <FactRow key={fact.id} fact={fact} onOpen={onOpen} />
      ))}
      {children}
    </View>
  );
}

function FactRow({
  fact,
  onOpen,
}: {
  fact: RecordFact;
  onOpen: (opens: NonNullable<RecordFact["opens"]>) => void;
}) {
  const { colors, type } = useShell();
  const { width } = useWindowDimensions();
  const { opens } = fact;
  const ink =
    fact.tone === "late"
      ? colors.redlineText
      : fact.tone === "warn"
        ? colors.amberText
        : null;
  const line = type.fact.lineHeight;
  return (
    <FactBox
      spoken={fact.spoken}
      onPress={opens ? () => onOpen(opens) : undefined}
    >
      <Lane icon={fact.icon} color={ink ?? undefined} line={line} />
      <View style={styles.fillText}>
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={ink ?? colors.textPrimary}
          maxScale={wholeWordScale(
            fact.text,
            type.fact.fontSize,
            width -
              (screenMargin + styles.fact.paddingHorizontal) * 2 -
              (iconSize.large + spacing.md) * 2,
          )}
        >
          {unbroken(fact.text)}
        </HumText>
        {fact.sub ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {fact.sub}
          </HumText>
        ) : null}
      </View>
      {opens ? (
        <Lane
          icon={opens === "planSection" ? "chevron-down" : "chevron-right"}
          size={iconSize.compact}
          line={line}
        />
      ) : null}
    </FactBox>
  );
}

/** Said as one, whether or not it opens anything. */
export function FactBox({
  spoken,
  onPress,
  children,
}: {
  spoken: string;
  onPress: (() => void) | undefined;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const { minHeight, tappable } = phoneSizes.fact;
  return onPress ? (
    <Press
      label={spoken}
      onPress={onPress}
      style={[styles.fact, { minHeight: tappable[platform] }]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {children}
    </Press>
  ) : (
    <View
      accessible
      accessibilityLabel={spokenText(spoken)}
      style={[styles.fact, { minHeight }]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { gap: spacing.sm },
  text: { gap: spacing.unit, flexShrink: 1 },
  wide: { alignSelf: "stretch" },
  fill: { flex: 1 },
  fillText: { flex: 1, gap: 2 },
  top: { alignItems: "flex-start" },
  machine: { flexDirection: "row", alignItems: "center" },
  machineTall: { alignItems: "flex-start" },
  next: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  timer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  timerTall: { flexDirection: "column", alignItems: "stretch" },
  elapsed: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexShrink: 1,
  },
  shrink: { flexShrink: 1 },
  fact: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    // Rows on the page start where a card's content does, inside its line.
    paddingHorizontal: phoneSizes.panel.padding + 1,
    paddingVertical: 9,
    borderRadius: radius.lg,
  },
});
