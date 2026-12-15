import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SecondaryAction, Section } from "../asset-types/ui";
import { PrimaryButton } from "../auth/ui";
import { RowGroup, SectionHeader } from "../locations/AssetsTab";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner } from "../sites/ui";
import type { MeterAsset, MetersContext } from "./context.ts";
import { meterDate, planForecasts } from "./copy.ts";
import { type MeterView, metersOf, phoneMeterActions } from "./data.ts";
import { MeterPage } from "./MeterPage";
import { MeterForm } from "./MeterSheets";
import { RecordReadingsSheet } from "./RecordReadingsSheet";
import { groupRow } from "./view.ts";

export function MetersGroup({
  context,
  asset,
  retired,
  openActivity,
}: {
  context: MetersContext;
  asset: MeterAsset;
  retired: boolean;
  openActivity: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [page, setPage] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"record" | "add" | null>(null);
  const { store, siteId, me, revision, savedAt } = context;
  const views = useMemo(() => {
    void revision;
    void savedAt;
    return metersOf(store, siteId, asset.id, me);
  }, [store, siteId, asset.id, me, revision, savedAt]);
  const actions = phoneMeterActions(context.session, context.online, retired);
  if (!actions.read) return null;
  const open = views.find((v) => v.meter.id === page) ?? null;
  const known = context.load === "ready" || context.load === "refresh_failed";
  const add = () => setSheet("add");

  const body = () => {
    if (context.load === "loading")
      return (
        <View style={styles.pad}>
          <SkeletonBars shape="lines" label={t("mobile.meters.loading")} />
        </View>
      );
    if (context.load === "offline")
      return (
        <Banner
          icon="no-connection"
          lead={t("mobile.meters.loadFailedTitle")}
          body={t("mobile.meters.offlineBody")}
          inset={ios}
          stacked
        />
      );
    if (context.load === "failed")
      return (
        <LoadFailedNote
          title={t("mobile.meters.loadFailedTitle")}
          action={{
            label: t("mobile.meters.tryAgain"),
            onPress: context.retry,
          }}
        />
      );
    if (views.length === 0)
      return (
        <View style={styles.empty}>
          <HumText type="body-large" color={colors.textPrimary}>
            {t("mobile.meters.noMeters")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {t(
              actions.edit
                ? "mobile.meters.noMetersEditor"
                : "mobile.meters.noMetersReader",
            )}
          </HumText>
          {actions.edit ? (
            <SecondaryAction label={t("mobile.meters.add")} onPress={add} />
          ) : null}
        </View>
      );
    const rows = [
      ...views.map((view) => (
        <MeterRow
          key={view.meter.id}
          view={view}
          timeZone={context.timeZone}
          onOpen={() => setPage(view.meter.id)}
        />
      )),
      ...(actions.edit ? [<AddRow key="add" onPress={add} />] : []),
    ];
    return ios ? <Section>{rows}</Section> : <RowGroup>{rows}</RowGroup>;
  };

  const title = t("mobile.meters.meters");
  const count = known ? views.length : undefined;
  return (
    <View style={[styles.group, ios && styles.inset]}>
      {ios ? (
        <Section title={title} count={count} />
      ) : (
        <SectionHeader title={title} count={count} />
      )}
      {context.load === "refresh_failed" ? (
        <Banner
          icon="alert"
          lead={t("mobile.meters.refreshFailed")}
          body=""
          inset={ios}
          action={{
            label: t("mobile.meters.tryAgain"),
            onPress: context.retry,
          }}
        />
      ) : null}
      {body()}
      {known && !context.online && context.savedAt !== null ? (
        <HumText type="meta" color={colors.textSecondary} style={styles.pad}>
          {t("mobile.meters.offlineSaved", {
            when: meterDate(
              new Date(context.savedAt).toISOString(),
              context.timeZone,
            ),
          })}
        </HumText>
      ) : null}
      {known && actions.record && views.length > 0 ? (
        <View style={ios ? undefined : styles.pad}>
          <PrimaryButton
            label={t("mobile.meters.recordMany")}
            tone="secondary"
            onPress={() => setSheet("record")}
          />
        </View>
      ) : null}
      {open ? (
        <MeterPage
          context={context}
          asset={asset}
          view={open}
          actions={actions}
          onBack={() => setPage(null)}
          openActivity={openActivity}
        />
      ) : null}
      {sheet === "record" ? (
        <RecordReadingsSheet
          context={context}
          asset={asset}
          views={views}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "add" ? (
        <MeterForm
          context={context}
          asset={asset}
          actions={actions}
          view={null}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}

function MeterRow({
  view,
  timeZone,
  onOpen,
}: {
  view: MeterView;
  timeZone: string;
  onOpen: () => void;
}) {
  const { colors, platform } = useShell();
  const row = groupRow(view, timeZone);
  const plans = planForecasts(view, timeZone);
  return (
    <Press
      label={[
        row.name,
        row.reading,
        row.when,
        ...plans.map((plan) => plan.text),
        row.forecast,
        row.toCheck,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={[styles.row, { minHeight: platform === "ios" ? 56 : 72 }]}
    >
      <View style={styles.lead}>
        <Icon name={row.icon} size={20} color={colors.textSecondary} />
      </View>
      <View style={styles.fill}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          lines={{ normal: 2, large: 2 }}
        >
          {row.name}
        </HumText>
        <HumText
          type="body"
          mono={!row.empty}
          color={row.empty ? colors.textSecondary : colors.textPrimary}
        >
          {row.reading}
          {row.when ? (
            <HumText type="body" color={colors.textSecondary}>
              {` · ${row.when}`}
            </HumText>
          ) : null}
        </HumText>
        {plans.map((plan) => (
          <HumText key={plan.id} type="meta" color={colors.textSecondary}>
            {plan.text}
          </HumText>
        ))}
        {row.forecast ? (
          <HumText
            type="meta"
            color={row.noForecast ? colors.textMuted : colors.textSecondary}
          >
            {row.forecast}
          </HumText>
        ) : null}
        {row.toCheck ? (
          <View style={styles.line}>
            <Icon name="warning" size={14} color={colors.amberText} />
            <HumText type="meta" color={colors.amberText} style={styles.fill}>
              {row.toCheck}
            </HumText>
          </View>
        ) : null}
        {row.pending ? (
          <RowPill
            pill={{ ...stateTag(row.pending), reason: null }}
            fit
            style={styles.pill}
          />
        ) : null}
      </View>
      {platform === "ios" ? (
        <View style={styles.chevron}>
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        </View>
      ) : null}
    </Press>
  );
}

function AddRow({ onPress }: { onPress: () => void }) {
  const { colors } = useShell();
  const label = t("mobile.meters.add");
  return (
    <Press label={label} onPress={onPress} style={styles.addRow}>
      <Icon name="plus" size={20} strokeWidth={2} color={colors.textPrimary} />
      <HumText type="body-large" color={colors.textPrimary} style={styles.bold}>
        {label}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  inset: { marginHorizontal: screenMargin },
  fill: { flex: 1 },
  pad: { paddingHorizontal: screenMargin },
  lead: { minHeight: 24, justifyContent: "center" },
  chevron: { alignSelf: "center" },
  pill: { alignSelf: "flex-start", marginTop: spacing.unit },
  bold: { fontWeight: "600" },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
  },
  empty: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
