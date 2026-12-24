import { t } from "@hum/i18n/mobile";
import { iconSize, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SecondaryAction, SectionTitle } from "../asset-types/ui";
import { PrimaryButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { ActionRow } from "../people/ui";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { LoadFailedNote, SkeletonBars } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { Banner } from "../sites/ui";
import { ListRow, Panel, PanelRow, StatusLine } from "../work-orders/blocks";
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
  const { colors, type } = useShell();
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
        <Panel>
          <PanelRow>
            <View style={styles.fill}>
              <SkeletonBars shape="lines" label={t("mobile.meters.loading")} />
            </View>
          </PanelRow>
        </Panel>
      );
    if (context.load === "offline")
      return (
        <Banner
          icon="no-connection"
          lead={t("mobile.meters.loadFailedTitle")}
          body={t("mobile.meters.offlineBody")}
          inset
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
        <Panel>
          <PanelRow style={styles.empty}>
            <HumText
              type="body"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {t("mobile.meters.noMeters")}
            </HumText>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {t(
                actions.edit
                  ? "mobile.meters.noMetersEditor"
                  : "mobile.meters.noMetersReader",
              )}
            </HumText>
            {actions.edit ? (
              <SecondaryAction label={t("mobile.meters.add")} onPress={add} />
            ) : null}
          </PanelRow>
        </Panel>
      );
    return (
      <Panel>
        {views.map((view) => (
          <MeterRow
            key={view.meter.id}
            view={view}
            timeZone={context.timeZone}
            onOpen={() => setPage(view.meter.id)}
          />
        ))}
        {actions.edit ? (
          <ActionRow icon="plus" label={t("mobile.meters.add")} onPress={add} />
        ) : null}
      </Panel>
    );
  };

  return (
    <View style={styles.group}>
      <SectionTitle
        title={t("mobile.meters.meters")}
        count={known ? views.length : undefined}
      />
      {context.load === "refresh_failed" ? (
        <Banner
          icon="alert"
          lead={t("mobile.meters.refreshFailed")}
          body=""
          inset
          action={{
            label: t("mobile.meters.tryAgain"),
            onPress: context.retry,
          }}
        />
      ) : null}
      {body()}
      {known && !context.online && context.savedAt !== null ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {t("mobile.meters.offlineSaved", {
            when: meterDate(
              new Date(context.savedAt).toISOString(),
              context.timeZone,
            ),
          })}
        </HumText>
      ) : null}
      {known && actions.record && views.length > 0 ? (
        <PrimaryButton
          label={t("mobile.meters.recordMany")}
          tone="secondary"
          onPress={() => setSheet("record")}
        />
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
  const { colors, type } = useShell();
  const row = groupRow(view, timeZone);
  const plans = planForecasts(view, timeZone);
  const pending = row.pending && stateTag(row.pending);
  return (
    <ListRow
      leading={
        <Icon
          name={row.icon}
          size={iconSize.standard}
          color={colors.textSecondary}
        />
      }
      title={row.name}
      titleLines={2}
      label={[
        row.name,
        row.reading,
        row.when,
        ...plans.map((plan) => plan.text),
        row.forecast,
        row.toCheck,
        pending?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
    >
      <HumText
        type="body"
        text={type.fact}
        tabular
        color={row.empty ? colors.textSecondary : colors.textPrimary}
      >
        {row.reading}
        {row.when ? (
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {` · ${row.when}`}
          </HumText>
        ) : null}
      </HumText>
      {[
        ...plans,
        ...(row.forecast === null
          ? []
          : [{ id: "forecast", text: row.forecast }]),
      ].map((line) => (
        <HumText
          key={line.id}
          type="body"
          text={type.rowMeta}
          tabular
          color={colors.textSecondary}
        >
          {line.text}
        </HumText>
      ))}
      {row.toCheck ? (
        <StatusLine
          size="row"
          icon="warning"
          label={row.toCheck}
          color={colors.amberText}
        />
      ) : null}
      {pending ? <RowPill pill={{ ...pending, reason: null }} /> : null}
    </ListRow>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm, marginHorizontal: screenMargin },
  fill: { flex: 1 },
  empty: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
});
