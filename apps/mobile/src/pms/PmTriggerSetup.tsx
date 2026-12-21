import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import {
  type PmDraft,
  type PmMeterField,
  type PmTriggerChoice,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet, SecondaryAction } from "../asset-types/ui";
import { ChoiceField, Field, FieldGroup, Footnote, Note } from "../auth/ui";
import type { MeterAsset, MetersContext } from "../meters/context.ts";
import type { PhoneMeterActions } from "../meters/data.ts";
import { MeterForm, Unit } from "../meters/MeterSheets";
import { Icon } from "../shell/icons";
import { Radio } from "../shell/SiteSheet";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { pmCopy } from "./copy.ts";
import type { MeterBlock } from "./meter-form.ts";
import type { ProblemFocus } from "./problem-focus.ts";

const TRIGGERS: readonly PmTriggerChoice[] = ["time", "meter", "both"];

/**
 * The setup's `Trigger` (DESIGN.md, PM setup (meter and whichever-first
 * triggers)): three cards, then the time block (`children`, the #518 fields
 * as the form has them), the divider and the meter block for the chosen one.
 */
export function PmTriggerSetup({
  draft,
  block,
  problem,
  failed,
  addMeter,
  onPickAsset,
  onPickTrigger,
  onPickMeter,
  onChange,
  onTouch,
  onRetry,
  onMeterAdded,
  children,
}: {
  draft: PmDraft;
  block: MeterBlock;
  /** Where a failed save takes focus. */
  problem: ProblemFocus;
  /** The asset's meters didn't load. */
  failed: boolean;
  /** Who may add a meter, online; null hides `Add meter`. */
  addMeter: {
    context: MetersContext;
    asset: MeterAsset;
    actions: PhoneMeterActions;
  } | null;
  onPickAsset: () => void;
  onPickTrigger: (trigger: PmTriggerChoice) => void;
  onPickMeter: (id: string) => void;
  onChange: (field: PmMeterField, text: string) => void;
  onTouch: (field: PmMeterField) => void;
  onRetry: () => void;
  /** The #517 sheet closed: read the meters again and pick the new one. */
  onMeterAdded: () => void;
  children: ReactNode;
}) {
  const trigger = draft.trigger ?? "time";
  return (
    <View style={styles.setup}>
      <TriggerCards trigger={trigger} onPick={onPickTrigger} />
      {trigger !== "meter" ? children : null}
      {trigger === "both" ? <Divider /> : null}
      {trigger === "time" ? null : !draft.asset_id ? (
        <SecondaryAction label={pmCopy.chooseAsset} onPress={onPickAsset} />
      ) : failed ? (
        <LoadFailedNote
          title={sessionText("session.pm-meter.loadFailed")}
          body={sessionText("session.pm-meter.loadFailedBody")}
          action={{ label: t("mobile.meters.tryAgain"), onPress: onRetry }}
        />
      ) : block.kind === "loading" ? (
        <SkeletonBars
          shape="lines"
          label={sessionText("session.pm-meter.loadingMeters")}
        />
      ) : block.kind === "none" ? (
        <NoMeter
          addMeter={addMeter}
          onUseTime={() => onPickTrigger("time")}
          onMeterAdded={onMeterAdded}
        />
      ) : (
        <MeterFields
          draft={draft}
          block={block}
          problem={problem}
          onPickMeter={onPickMeter}
          onChange={onChange}
          onTouch={onTouch}
        />
      )}
    </View>
  );
}

/** iOS: an inset group with a check on the chosen row. Android: radio rows. */
function TriggerCards({
  trigger,
  onPick,
}: {
  trigger: PmTriggerChoice;
  onPick: (trigger: PmTriggerChoice) => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={spokenText(pmCopy.trigger)}
      style={[
        styles.cards,
        ios && { backgroundColor: colors.surface, borderRadius: 10 },
      ]}
    >
      {TRIGGERS.map((choice, i) => {
        const chosen = choice === trigger;
        const label = sessionText(`session.pm-meter.trigger.${choice}`);
        const help = sessionText(`session.pm-meter.trigger.${choice}Help`);
        return (
          <Press
            key={choice}
            label={`${label}, ${help}`}
            role={ios ? "button" : "radio"}
            state={ios ? { selected: chosen } : { checked: chosen }}
            onPress={() => onPick(choice)}
            style={[
              styles.card,
              i > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.hairline,
              },
            ]}
          >
            {ios ? null : <Radio chosen={chosen} />}
            <View style={styles.fill}>
              <HumText type="body-large" color={colors.textPrimary}>
                {label}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {help}
              </HumText>
            </View>
            {ios && chosen ? (
              <Icon name="check" size={20} color={colors.textPrimary} />
            ) : null}
          </Press>
        );
      })}
    </View>
  );
}

function Divider() {
  const { colors } = useShell();
  return (
    <View style={styles.divider}>
      <View style={[styles.dash, { borderColor: colors.hairlineStrong }]} />
      <HumText type="meta" color={colors.textSecondary}>
        {sessionText("session.pm-meter.trigger.divider")}
      </HumText>
      <View style={[styles.dash, { borderColor: colors.hairlineStrong }]} />
    </View>
  );
}

/** The #517 empty state: `Add meter`, or a time trigger until then. */
function NoMeter({
  addMeter,
  onUseTime,
  onMeterAdded,
}: {
  addMeter: {
    context: MetersContext;
    asset: MeterAsset;
    actions: PhoneMeterActions;
  } | null;
  onUseTime: () => void;
  onMeterAdded: () => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <View style={styles.block}>
      <Note
        tone="neutral"
        icon="reading"
        title={sessionText("session.pm-meter.noMeter.title")}
        body={sessionText("session.pm-meter.noMeter.body")}
      />
      {addMeter ? (
        <SecondaryAction
          label={sessionText("session.pm-meter.noMeter.add")}
          onPress={() => setAdding(true)}
        />
      ) : (
        <Footnote>
          {sessionText("session.pm-meter.noMeter.askPlanner")}
        </Footnote>
      )}
      {addMeter ? (
        <Footnote>
          {sessionText("session.pm-meter.noMeter.draftStays")}
        </Footnote>
      ) : (
        <SecondaryAction
          label={sessionText("session.pm-meter.noMeter.useTime")}
          onPress={onUseTime}
        />
      )}
      {addMeter && adding ? (
        <MeterForm
          context={{
            ...addMeter.context,
            synced: () => {
              addMeter.context.synced();
              onMeterAdded();
            },
          }}
          asset={addMeter.asset}
          actions={addMeter.actions}
          view={null}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </View>
  );
}

function MeterFields({
  draft,
  block,
  problem,
  onPickMeter,
  onChange,
  onTouch,
}: {
  draft: PmDraft;
  block: Extract<MeterBlock, { kind: "ready" }>;
  problem: ProblemFocus;
  onPickMeter: (id: string) => void;
  onChange: (field: PmMeterField, text: string) => void;
  onTouch: (field: PmMeterField) => void;
}) {
  const [picking, setPicking] = useState(false);
  const meterLabel = sessionText("session.pm-meter.meter");
  const unit = block.unit ? <Unit unit={block.unit} /> : undefined;
  return (
    <View style={styles.block}>
      <FieldGroup>
        <ChoiceField
          ref={problem.choice("meter_id")}
          label={meterLabel}
          value={block.value || meterLabel}
          error={block.errors.meter_id}
          help={block.help}
          onPress={() => setPicking(true)}
        />
      </FieldGroup>
      <FieldGroup>
        <Field
          ref={problem.input("meter_interval")}
          label={sessionText("session.pm-meter.interval")}
          spoken={block.spoken.interval}
          value={draft.meter_interval ?? ""}
          onChangeText={(text) => onChange("meter_interval", text)}
          onEndEditing={() => onTouch("meter_interval")}
          error={block.errors.meter_interval}
          help={sessionText("session.pm-meter.intervalHelp")}
          keyboardType="decimal-pad"
          mono
          trailing={unit}
        />
      </FieldGroup>
      <FieldGroup>
        <Field
          ref={problem.input("start_reading")}
          label={sessionText("session.pm-meter.start")}
          value={draft.start_reading ?? ""}
          onChangeText={(text) => onChange("start_reading", text)}
          onEndEditing={() => onTouch("start_reading")}
          error={block.errors.start_reading}
          help={block.startHelp ?? undefined}
          keyboardType="decimal-pad"
          mono
          trailing={unit}
        />
      </FieldGroup>
      <FieldGroup>
        <Field
          ref={problem.input("meter_lead_percent")}
          label={sessionText("session.pm-meter.lead")}
          spoken={block.spoken.lead}
          value={draft.meter_lead_percent ?? ""}
          onChangeText={(text) => onChange("meter_lead_percent", text)}
          onEndEditing={() => onTouch("meter_lead_percent")}
          error={block.errors.meter_lead_percent}
          help={sessionText("session.pm-meter.leadHelp")}
          keyboardType="number-pad"
          mono
          // i18n-ignore: the percent sign as a unit
          trailing={<Unit unit="%" />}
        />
      </FieldGroup>
      {block.readout ? <Readout text={block.readout} /> : null}
      {picking ? (
        <OptionSheet
          title={meterLabel}
          options={block.options}
          selected={block.picked?.id}
          onPick={(id) => {
            setPicking(false);
            onPickMeter(id);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

/** The live lead readout, read out as it changes. */
function Readout({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View accessibilityLiveRegion="polite" style={styles.readout}>
      <HumText type="body" color={colors.textPrimary}>
        {text}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  setup: { gap: spacing.lg },
  fill: { flex: 1, gap: 2 },
  cards: { overflow: "hidden" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dash: { flex: 1, borderTopWidth: 1, borderStyle: "dashed" },
  block: { gap: spacing.lg },
  readout: { paddingHorizontal: spacing.lg },
});
