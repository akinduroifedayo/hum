import { t } from "@hum/i18n/mobile";
import {
  flagPreview,
  forecastAt,
  numberInput,
  previewPoint,
  spokenText,
} from "@hum/session";
import { nativeMonoFallback, nativeTextStyle, spacing } from "@hum/tokens";
import { NotificationFeedbackType, notificationAsync } from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { FormSheet, Section } from "../asset-types/ui";
import { Field, FieldGroup, Note } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, RecordTag, useShell } from "../shell/ui";
import type { MeterAsset, MetersContext } from "./context.ts";
import {
  deltaText,
  flagText,
  meterDate,
  meterIcon,
  readingText,
} from "./copy.ts";
import { type MeterView, readingDraft, recordReadings } from "./data.ts";
import { Unit } from "./MeterSheets";
import {
  noneConfirmed,
  readingSource,
  savedMessage,
  saveLabel,
} from "./view.ts";

export function RecordReadingsSheet({
  context,
  asset,
  views,
  onClose,
}: {
  context: MetersContext;
  asset: MeterAsset;
  views: readonly MeterView[];
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const [at] = useState(() => new Date());
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const tz = context.timeZone;
  const source = readingSource(context.scan, asset.id, at.getTime(), tz);
  const draft = readingDraft(
    views.map((v) => v.meter),
    typed,
  );

  const save = () => {
    setTried(true);
    if (!draft.ready) return;
    try {
      recordReadings(
        context.store,
        context.siteId,
        draft.entries,
        source.source,
        at,
      );
    } catch {
      setFailed(true);
      return;
    }
    context.wrote();
    if (!context.online)
      context.notify(savedMessage(draft.entries.length, platform));
    onClose();
  };

  return (
    <FormSheet
      title={t(
        platform === "ios"
          ? "mobile.meters.readingsSheet"
          : "mobile.meters.recordMany",
      )}
      confirm={{
        label: saveLabel(draft.filled, platform),
        disabled: draft.filled === 0,
        busy: false,
        onPress: save,
      }}
      onClose={onClose}
    >
      {failed ? (
        <Note
          tone="redline"
          icon="alert"
          body={t("mobile.meters.recordFailed")}
        />
      ) : null}
      <View style={styles.assetHead}>
        <View style={styles.assetName}>
          <HumText type="title-section" color={colors.textPrimary}>
            {asset.name}
          </HumText>
          {asset.code ? <RecordTag code={asset.code} /> : null}
        </View>
        <View style={styles.line}>
          <Icon
            name={source.source === "scanned" ? "scan" : "pencil"}
            size={14}
            color={colors.textSecondary}
          />
          <HumText type="meta" style={styles.fill} color={colors.textSecondary}>
            {source.label}
          </HumText>
        </View>
      </View>
      {views.length > 1 ? (
        <View style={styles.assetHead}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            accessibilityLiveRegion="polite"
          >
            {t("mobile.review.readings", {
              done: draft.filled,
              total: views.length,
            })}
          </HumText>
          <View style={{ flexDirection: "row", gap: spacing.unit }}>
            {views.map(({ meter }) => (
              <View
                key={meter.id}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: typed[meter.id]?.trim()
                    ? colors.focus
                    : colors.hairline,
                }}
              />
            ))}
          </View>
        </View>
      ) : null}
      {views.map((view) => (
        <MeterInput
          key={view.meter.id}
          view={view}
          at={at.toISOString()}
          timeZone={tz}
          value={typed[view.meter.id] ?? ""}
          onChange={(value) =>
            setTyped((now) => ({ ...now, [view.meter.id]: value }))
          }
          tried={tried}
        />
      ))}
      <HumText type="meta" color={colors.textSecondary}>
        {t("mobile.meters.taken", { when: meterDate(at.toISOString(), tz) })}
      </HumText>
    </FormSheet>
  );
}

function MeterInput({
  view,
  at,
  timeZone,
  value,
  onChange,
  tried,
}: {
  view: MeterView;
  at: string;
  timeZone: string;
  value: string;
  onChange: (value: string) => void;
  tried: boolean;
}) {
  const { colors, platform } = useShell();
  const { meter, summary } = view;
  const [paused, setPaused] = useState("");
  const [blurred, setBlurred] = useState(false);
  const warned = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(value), 500);
    return () => clearTimeout(timer);
  }, [value]);

  const typed = numberInput(value);
  const previewValue = numberInput(paused);
  const last = previewPoint(summary, at);
  const flag =
    previewValue === null ? null : flagPreview(summary, previewValue, at);
  useEffect(() => {
    if (!flag || warned.current) return;
    warned.current = true;
    void notificationAsync(NotificationFeedbackType.Warning).catch(() => {});
  }, [flag]);

  const error =
    value.trim() && typed === null && (blurred || tried)
      ? t("mobile.meters.numberError")
      : undefined;
  const lastLine = last
    ? t("mobile.meters.lastLine", {
        reading: readingText(last.value, meter.unit),
        when: meterDate(last.at, timeZone),
      })
    : noneConfirmed(view.history.readings);
  const delta =
    last && typed !== null
      ? t("mobile.meters.delta", {
          value: deltaText(typed - last.value, meter.unit),
          date: meterDate(last.at, timeZone, false),
        })
      : null;
  const preview =
    flag && previewValue !== null ? (
      <View
        style={[styles.preview, platform === "android" && styles.androidInset]}
      >
        <View style={styles.line}>
          <Icon name="warning" size={16} color={colors.amberText} />
          <HumText type="body" color={colors.amberText} style={styles.fill}>
            {flagText(
              flag,
              meter,
              last,
              forecastAt(summary.recent_confirmed, at).average,
              previewValue,
              at,
            )}
          </HumText>
        </View>
        {flag === "lower" && meter.kind === "counter" ? (
          <HumText
            type="body"
            color={colors.textSecondary}
            style={styles.underHeading}
          >
            {t("mobile.meters.counterNext")}
          </HumText>
        ) : null}
        <HumText
          type="body"
          color={colors.textSecondary}
          style={styles.underHeading}
        >
          {t("mobile.meters.flagStillSaves")}
        </HumText>
        <View style={[styles.line, styles.underHeading]}>
          <Icon name="sync" size={14} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
            {t("mobile.meters.provisional")}
          </HumText>
        </View>
      </View>
    ) : null;
  const blur = () => {
    setBlurred(true);
    setPaused(value);
  };

  if (platform === "android")
    return (
      <View style={styles.androidBlock}>
        <FieldGroup>
          <Field
            label={meter.name}
            labelIcon={
              <Icon
                name={meterIcon(meter.kind)}
                size={14}
                color={colors.textSecondary}
              />
            }
            labelUp
            mono
            keyboardType="decimal-pad"
            value={value}
            onChangeText={onChange}
            onBlur={blur}
            placeholder={t("mobile.meters.skip")}
            trailing={<Unit unit={meter.unit} />}
            help={delta ? `${lastLine} · ${delta}` : lastLine}
            error={error}
          />
        </FieldGroup>
        {preview}
      </View>
    );

  const readout = nativeTextStyle(
    "ios",
    value ? "readout-total" : "body-large",
  );
  return (
    <Section>
      <View style={styles.iosBlock}>
        <View style={styles.line}>
          <Icon
            name={meterIcon(meter.kind)}
            size={16}
            color={colors.textSecondary}
          />
          <HumText
            type="body-large"
            color={colors.textPrimary}
            lines={{ normal: 2, large: "wrap" }}
            style={styles.fill}
          >
            {meter.name}
          </HumText>
        </View>
        <View style={styles.valueLine}>
          <TextInput
            accessibilityLabel={spokenText(meter.name)}
            keyboardType="decimal-pad"
            value={value}
            onChangeText={onChange}
            onBlur={blur}
            placeholder={t("mobile.meters.skip")}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.focus}
            style={[
              styles.fill,
              {
                color: colors.textPrimary,
                fontSize: readout.fontSize,
                fontWeight: readout.fontWeight,
              },
              value
                ? {
                    fontFamily: nativeMonoFallback.ios,
                    fontVariant: ["tabular-nums"],
                  }
                : { fontFamily: readout.fontFamily },
            ]}
          />
          <HumText type="body-large" mono color={colors.textMuted}>
            {meter.unit}
          </HumText>
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {lastLine}
        </HumText>
        {delta ? (
          <HumText type="meta" mono color={colors.textSecondary}>
            {delta}
          </HumText>
        ) : null}
        {error ? (
          <HumText type="meta" color={colors.redlineText}>
            {error}
          </HumText>
        ) : null}
      </View>
      {preview ? <View style={styles.iosBlock}>{preview}</View> : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  assetHead: { gap: spacing.unit },
  assetName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  androidBlock: { gap: spacing.sm },
  iosBlock: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  valueLine: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  preview: { gap: spacing.unit },
  androidInset: { paddingHorizontal: spacing.lg },
  underHeading: { paddingLeft: 16 + spacing.sm },
});
