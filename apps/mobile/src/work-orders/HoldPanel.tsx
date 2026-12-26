import { t } from "@hum/i18n/mobile";
import { type HoldReason, holdReasonIconOf, spokenText } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { useBottomInset } from "../shell/frame";
import { largeTextScale, recordTextMaxScale } from "../shell/layout.ts";
import { useKeyboardShown } from "../shell/pinned-bar";
import { TextScaleCap } from "../shell/textScale.ts";
import { HumText, useShell } from "../shell/ui";
import { Panel, PanelRow, StatusLine } from "./blocks";
import type { PhoneHoldPanelView, PhoneTimeStripView } from "./hold-model.ts";
import { StatusChip } from "./StatusChip";
import {
  ChoiceCard,
  ChoiceRow,
  FieldLabel,
  Lane,
  StepButton,
  StepNote,
  useStepType,
} from "./step-blocks";
import { totalParts } from "./step-model.ts";

// Hold and time on a work order. HoldSection.tsx keeps the
// state, the rules and what each action does.

/** The one figure a sheet is about, at the same height whatever it says. */
export function TimeTotal({ total, wrong }: { total: string; wrong: boolean }) {
  const { colors } = useShell();
  const type = useStepType();
  const ink = wrong ? colors.redlineText : colors.textPrimary;
  return (
    <View
      accessible
      accessibilityLabel={spokenText(total)}
      accessibilityLiveRegion="polite"
      style={styles.total}
    >
      {totalParts(total).map(({ text, figure }, i) => (
        <HumText
          key={i}
          type="title-page"
          text={figure ? type.total : type.totalUnit}
          tabular
          color={ink}
          // Already three times the size of other words.
          maxScale={1.4}
        >
          {text}
        </HumText>
      ))}
    </View>
  );
}

/** `panel.unmetSummary` is left out: the checks' own panel follows this one. */
export function HoldPanel({
  panel,
  label,
}: {
  panel: PhoneHoldPanelView;
  label: string;
}) {
  const { colors, type } = useShell();
  return (
    <View accessibilityRole="summary" accessibilityLabel={spokenText(label)}>
      <Panel kind="lead">
        <View style={styles.split}>
          <StatusChip status="on_hold" />
          <View style={styles.pair}>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {t("mobile.work-orders.HoldSection.PhoneHoldPanel.2")}
            </HumText>
            <HumText
              type="body"
              text={type.rowTitle}
              tabular
              color={colors.textPrimary}
            >
              {panel.duration}
            </HumText>
          </View>
        </View>
        <View style={styles.line}>
          <Lane icon={panel.icon} color={colors.amberText} />
          <View style={styles.words}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {panel.reason}
            </HumText>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {panel.heldByAt}
              {panel.pending
                ? t("mobile.work-orders.HoldSection.PhoneHoldPanel.3")
                : ""}
            </HumText>
            {panel.note ? (
              <HumText
                type="body-large"
                text={type.fact}
                color={colors.textPrimary}
                style={styles.note}
              >
                {panel.note}
              </HumText>
            ) : null}
          </View>
        </View>
      </Panel>
    </View>
  );
}

/** Time worked, a row to each person, with time on hold apart from it. */
export function TimeStrip({
  strip,
  startGuarded,
  startInBar = false,
  stopInNextStep = false,
  onStartTimer,
  onStopTimer,
  onAddTime,
}: {
  strip: PhoneTimeStripView;
  startGuarded: boolean;
  /** `Start timer` is the pinned bar's primary, so the strip doesn't repeat it. */
  startInBar?: boolean;
  /** The `Next step` card has `Stop timer`. */
  stopInNextStep?: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const { stepTitle } = useStepType();
  const { myTimer } = strip;
  const quiet = { type: "body" as const, text: type.rowMeta };
  const whileOnHold = t(
    "mobile.work-orders.HoldSection.PhoneTimeStrip.9",
  ).trim();
  return (
    <Panel>
      <View style={styles.block}>
        <View style={styles.split}>
          <HumText
            type="title-section"
            text={type.rowTitle}
            color={colors.textPrimary}
            style={styles.shrink}
          >
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip")}
          </HumText>
          <HumText
            type="title-section"
            text={stepTitle}
            tabular
            color={colors.textPrimary}
          >
            {strip.workedText}
          </HumText>
        </View>
        {strip.timersStopped ? (
          <HumText {...quiet} color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.2")}
          </HumText>
        ) : null}
        {strip.heldText ? (
          <HumText {...quiet} tabular color={colors.textSecondary}>
            {[
              t("mobile.work-orders.HoldSection.PhoneTimeStrip.3"),
              strip.heldText,
              t("mobile.work-orders.HoldSection.PhoneTimeStrip.4"),
            ].join(" ")}
          </HumText>
        ) : null}
        {myTimer.stoppedByHoldLine ? (
          <StepNote icon="hold">{myTimer.stoppedByHoldLine}</StepNote>
        ) : null}
        {strip.people.length === 0 ? (
          <HumText {...quiet} color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.5")}
          </HumText>
        ) : null}
      </View>
      {strip.people.map((person) => (
        <PanelRow key={person.personId} style={styles.person}>
          <View style={styles.words}>
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
            >
              {person.name}
              {person.isViewer
                ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.6")
                : ""}
            </HumText>
            <StatusLine
              icon={person.running ? "timer" : "pause"}
              label={t(
                person.running
                  ? "mobile.work-orders.HoldSection.PhoneTimeStrip.7"
                  : "mobile.work-orders.HoldSection.PhoneTimeStrip.8",
              )}
              color={
                person.whileOnHold
                  ? colors.amberText
                  : person.running
                    ? colors.textPrimary
                    : colors.textSecondary
              }
              note={person.whileOnHold ? whileOnHold : undefined}
              size="row"
            />
          </View>
          <HumText
            type="body-large"
            text={type.fact}
            tabular
            color={colors.textPrimary}
          >
            {person.duration}
          </HumText>
        </PanelRow>
      ))}
      {myTimer.canLog || myTimer.canStop ? (
        <View
          style={[
            styles.block,
            styles.actions,
            fontScale >= largeTextScale && { flexDirection: "column" },
          ]}
        >
          {myTimer.canStart ? (
            startInBar ? null : (
              <StepButton
                icon="timer"
                label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label")}
                disabled={startGuarded}
                onPress={onStartTimer}
                style={styles.action}
              />
            )
          ) : myTimer.canStop && !stopInNextStep ? (
            <StepButton
              icon="pause"
              label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.2")}
              onPress={onStopTimer}
              style={styles.action}
            />
          ) : null}
          {myTimer.canLog ? (
            <StepButton
              label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.3")}
              onPress={onAddTime}
              style={styles.action}
            />
          ) : null}
        </View>
      ) : null}
    </Panel>
  );
}

/** What is asked, the reasons, then the note; an error takes the question's place. */
export function HoldFields({
  intro,
  reasons,
  reasonKey,
  reasonError,
  site,
  onChoose,
  children,
}: {
  intro: string;
  reasons: readonly HoldReason[];
  reasonKey: string | null;
  reasonError: string | null;
  site: string;
  onChoose: (key: string) => void;
  /** The note. */
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  const ask = t("mobile.work-orders.HoldSection.PutOnHoldSheet.3");
  return (
    <>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {intro}
      </HumText>
      {reasonError ? (
        <StepNote icon="alert" color={colors.redlineText}>
          {reasonError}
        </StepNote>
      ) : (
        <FieldLabel>{ask}</FieldLabel>
      )}
      <ChoiceCard label={ask} invalid={!!reasonError}>
        {reasons.map((reason) => (
          <ChoiceRow
            key={reason.key}
            label={reason.name}
            icon={holdReasonIconOf(reason)}
            chosen={reasonKey === reason.key}
            onPress={() => onChoose(reason.key)}
          />
        ))}
      </ChoiceCard>
      <HumText type="body" text={type.checkReason} color={colors.textSecondary}>
        {site}
      </HumText>
      {children}
    </>
  );
}

/**
 * What stops with the hold, and a failed save, right above the button. Its
 * words stop growing where a pinned bar's do, so the reasons stay in view.
 */
export function HoldFooter({
  timers,
  error,
  onRetry,
  children,
}: {
  timers: string | null;
  error: string | null;
  onRetry?: () => void;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const keyboard = useKeyboardShown();
  return (
    <View
      style={[
        styles.footer,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.hairline,
          paddingBottom: (keyboard ? 0 : bottomInset) + spacing.md,
        },
      ]}
    >
      <TextScaleCap.Provider value={recordTextMaxScale}>
        <View style={styles.footerRows}>
          {timers ? (
            <StepNote icon="timer" color={colors.amberText}>
              {timers}
            </StepNote>
          ) : null}
          {error ? (
            <StepNote icon="alert" color={colors.redlineText}>
              {error}
            </StepNote>
          ) : null}
          {error && onRetry ? (
            <TextButton
              label={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label.2")}
              onPress={onRetry}
            />
          ) : null}
          {children}
        </View>
      </TextScaleCap.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  total: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  split: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: spacing.md,
    rowGap: spacing.unit,
  },
  pair: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  words: { flex: 1, gap: 2 },
  shrink: { flexShrink: 1 },
  note: { marginTop: spacing.unit },
  block: { padding: phoneSizes.panel.padding, gap: spacing.unit },
  person: { alignItems: "flex-start" },
  actions: { flexDirection: "row", gap: spacing.sm },
  action: { flexGrow: 1 },
  footer: {
    marginHorizontal: -spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  footerRows: { gap: spacing.md },
});
