import { t } from "@hum/i18n/mobile";
import {
  flagPreview,
  forecastAt,
  numberInput,
  previewPoint,
} from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { NotificationFeedbackType, notificationAsync } from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, FieldGroup, Note } from "../auth/ui";
import { HumText, RecordTag, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { StatusLine } from "../work-orders/blocks";
import { Lane } from "../work-orders/step-blocks";
import type { MeterAsset, MetersContext } from "./context.ts";
import { deltaText, flagText, meterDate, readingText } from "./copy.ts";
import { type MeterView, readingDraft, recordReadings } from "./data.ts";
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
  const { colors, platform, type } = useShell();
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
  const leaveForm = useLeaveForm(Object.values(typed).some(Boolean), null);
  const close = () => leaveForm(onClose);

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
      onClose={close}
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
          <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
            {asset.name}
          </HumText>
          {asset.code ? <RecordTag code={asset.code} /> : null}
        </View>
        <View style={styles.line}>
          <Lane
            icon={source.source === "scanned" ? "scan" : "pencil"}
            size={iconSize.compact}
            line={type.rowMeta.lineHeight}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            style={styles.fill}
            color={colors.textSecondary}
          >
            {source.label}
          </HumText>
        </View>
      </View>
      {views.length > 1 ? (
        <View style={styles.assetHead}>
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            accessibilityLiveRegion="polite"
          >
            {t("mobile.review.readings", {
              done: draft.filled,
              total: views.length,
            })}
          </HumText>
          <View style={styles.bars}>
            {views.map(({ meter }) => (
              <View
                key={meter.id}
                style={[
                  styles.bar,
                  {
                    backgroundColor: typed[meter.id]?.trim()
                      ? colors.focus
                      : colors.hairline,
                  },
                ]}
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
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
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
  const { colors, type } = useShell();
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
  const blur = () => {
    setBlurred(true);
    setPaused(value);
  };
  return (
    <View style={styles.block}>
      <FieldGroup>
        <Field
          label={meter.name}
          keyboardType="decimal-pad"
          value={value}
          onChangeText={onChange}
          onBlur={blur}
          placeholder={t("mobile.meters.skip")}
          unit={meter.unit}
          help={delta ? `${lastLine} · ${delta}` : lastLine}
          error={error}
        />
      </FieldGroup>
      {error ? (
        // The error takes the help's line, and the last reading shows what to type.
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {lastLine}
        </HumText>
      ) : null}
      {flag && previewValue !== null ? (
        <View style={styles.preview}>
          <StatusLine
            icon="warning"
            label={flagText(
              flag,
              meter,
              last,
              forecastAt(summary.recent_confirmed, at).average,
              previewValue,
              at,
            )}
            color={colors.amberText}
          />
          {flag === "lower" && meter.kind === "counter" ? (
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {t("mobile.meters.counterNext")}
            </HumText>
          ) : null}
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {t("mobile.meters.flagStillSaves")}
          </HumText>
          <View style={styles.line}>
            <Lane
              icon="sync"
              size={iconSize.compact}
              line={type.rowMeta.lineHeight}
            />
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
              style={styles.fill}
            >
              {t("mobile.meters.provisional")}
            </HumText>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  assetHead: { gap: spacing.unit },
  assetName: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  bars: { flexDirection: "row", gap: spacing.unit },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  block: { gap: spacing.sm },
  preview: { gap: spacing.unit },
});
