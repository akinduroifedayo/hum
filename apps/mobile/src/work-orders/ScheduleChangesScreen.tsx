import { t } from "@hum/i18n/mobile";
import { isoWeekNumber } from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { SectionTitle, Tag } from "../asset-types/ui";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar, useArrivalFocus } from "../sites/ui";
import { Panel, StatusLine } from "./blocks";
import { unbroken } from "./model.ts";
import { BreakInTag, DialogFailure } from "./WeekParts";
import {
  type ChangeRow,
  siteTimeWords,
  type WeekLockView,
  weekCopy,
} from "./week-lock.ts";

/**
 * L5 on the phone: a pushed screen with the week's baselines, current
 * first, then its changes newest first; earlier baselines' changes fold
 * away. Read from the synced rows, so it works offline and for every role.
 */
export function ScheduleChangesScreen({
  view,
  weekStart,
  siteName,
  timeZone,
  onBack,
  failed,
  onRetry,
}: {
  view: WeekLockView;
  weekStart: string;
  siteName: string;
  timeZone: string;
  onBack: () => void;
  failed: boolean;
  onRetry: () => void;
}) {
  const { colors, type } = useShell();
  const bottomInset = useBottomInset();
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const loading = view.state.kind !== "never" && !view.state.baseline;
  const number = view.state.kind === "never" ? 1 : view.state.number;
  // TalkBack's focus on the heading once per opening (#754): the count is
  // read from synced rows, so it waits only while the baselines load. A
  // failed load's heading names the failure (DESIGN.md: `Couldn’t load`).
  const [visit] = useState(() => ({}));
  const waiting = loading && !failed;
  const arrival = useArrivalFocus(visit, waiting, waiting ? null : visit);

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={t(
          "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.week",
          { isoWeekNumber: isoWeekNumber(weekStart) },
        )}
        titleIsLabel
        back={{
          label: t(
            "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.back.label",
          ),
          onPress: onBack,
        }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={styles.fill}
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["2xl"] },
        ]}
      >
        <View style={styles.head}>
          <HumText
            ref={arrival.title}
            type="title-page"
            text={type.recordTitle}
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {failed
              ? weekCopy.changesFailed
              : `${weekCopy.changes} · ${view.changeCount}`}
          </HumText>
          <Tag
            label={t(
              "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.summary",
              {
                siteName,
                siteTimeWords: siteTimeWords(timeZone),
              },
            )}
          />
        </View>

        {failed ? (
          <DialogFailure
            text={t(
              "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.text",
            )}
            onRetry={onRetry}
          />
        ) : loading ? (
          <Panel kind="lead">
            <SkeletonBars shape="lines" label={t("mobile.week-pm.loading")} />
          </Panel>
        ) : (
          <>
            <View style={styles.section}>
              <SectionTitle
                title={t(
                  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title",
                )}
              />
              <Panel>
                {view.baselines.map((b) => (
                  <View key={b.number} style={styles.row}>
                    <HumText
                      type="body"
                      text={type.rowTitle}
                      color={colors.textPrimary}
                    >
                      {b.title}
                    </HumText>
                    <Tag label={b.meta} />
                    {b.unlockReason ? (
                      <HumText
                        type="body"
                        text={type.fact}
                        color={colors.textPrimary}
                      >
                        {b.unlockReason}
                      </HumText>
                    ) : null}
                  </View>
                ))}
              </Panel>
            </View>

            <View style={styles.section}>
              <SectionTitle
                title={t(
                  "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title.2",
                  { number },
                )}
              />
              {view.changes.length === 0 ? (
                <Panel kind="lead">
                  <HumText
                    type="body"
                    text={type.fact}
                    color={colors.textSecondary}
                  >
                    {weekCopy.noChanges}
                  </HumText>
                </Panel>
              ) : (
                <Changes key={number} rows={view.changes} />
              )}
            </View>

            {view.earlier.map((group) => {
              const shown = open.has(group.number);
              return (
                <View key={group.number} style={styles.section}>
                  <Press
                    label={t(
                      "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.label",
                      { number: group.number, length: group.rows.length },
                    )}
                    state={{ expanded: shown }}
                    onPress={() =>
                      setOpen((s) => {
                        const next = new Set(s);
                        if (shown) next.delete(group.number);
                        else next.add(group.number);
                        return next;
                      })
                    }
                    style={styles.fold}
                  >
                    <HumText
                      type="body"
                      text={type.rowTitle}
                      color={colors.textPrimary}
                      style={styles.fill}
                    >
                      {t(
                        "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.2",
                        { number: group.number, length: group.rows.length },
                      )}
                    </HumText>
                    <Icon
                      name={shown ? "chevron-down" : "chevron-right"}
                      size={iconSize.standard}
                      color={colors.textSecondary}
                    />
                  </Press>
                  {shown ? <Changes rows={group.rows} /> : null}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Changes({ rows }: { rows: readonly ChangeRow[] }) {
  const list = (items: readonly ChangeRow[]) => (
    <Panel>
      {items.map((row) => (
        <Change key={row.id} row={row} />
      ))}
    </Panel>
  );
  if (rows.length <= 7) return list(rows);
  return (
    <LocalList
      rows={rows}
      name={weekCopy.changes}
      text={(row) =>
        [row.code, row.title, row.line, row.who, row.reason].join(" ")
      }
    >
      {list}
    </LocalList>
  );
}

function Change({ row }: { row: ChangeRow }) {
  const { colors, type } = useShell();
  return (
    <View style={[styles.row, styles.change]}>
      <Icon
        name={row.icon}
        size={iconSize.prominent}
        color={
          row.icon === "break-in" ? colors.redlineText : colors.textSecondary
        }
      />
      <View style={[styles.fill, styles.changeText]}>
        {row.code ? (
          <HumText
            type="meta"
            text={type.rowMeta}
            mono
            color={colors.textSecondary}
          >
            {unbroken(row.code)}
          </HumText>
        ) : null}
        <HumText type="body" text={type.rowTitle} color={colors.textPrimary}>
          {row.title}
        </HumText>
        <WordsBy by={row.title_by} />
        <HumText type="body" text={type.fact} color={colors.textPrimary}>
          {row.line}
        </HumText>
        {row.who ? <Tag label={row.who} /> : null}
        {row.reason ? (
          <Tag
            label={t("mobile.work-orders.ScheduleChangesScreen.Change", {
              reason: row.reason,
            })}
          />
        ) : null}
        {row.breakIn ? <BreakInTag /> : null}
        {row.sync ? (
          <>
            <StatusLine
              icon="clock"
              color={row.sync === "uploading" ? colors.link : colors.amberText}
              label={weekCopy.syncWords[row.sync]}
              size="row"
            />
            <Tag label={weekCopy.waiting} />
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  head: { gap: spacing.unit },
  section: { gap: spacing.sm },
  row: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
    gap: spacing.unit,
  },
  change: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  changeText: { gap: spacing.unit },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
  },
});
