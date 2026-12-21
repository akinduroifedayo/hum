import { t } from "@hum/i18n/mobile";
import { isoWeekNumber } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { LocalList } from "../shell/LocalList";
import { toneColors } from "../shell/parts";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { ScreenBar, useArrivalFocus } from "../sites/ui";
import { BreakInPill, DialogFailure } from "./WeekParts";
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
  const { colors } = useShell();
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
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {failed
              ? weekCopy.changesFailed
              : `${weekCopy.changes} · ${view.changeCount}`}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {t(
              "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.summary",
              {
                siteName,
                siteTimeWords: siteTimeWords(timeZone),
              },
            )}
          </HumText>
        </View>

        {failed ? (
          <DialogFailure
            text={t(
              "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.text",
            )}
            onRetry={onRetry}
          />
        ) : loading ? (
          [0, 1, 2].map((i) => (
            <View
              key={i}
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairline,
                },
              ]}
            >
              <View
                style={[
                  styles.skeleton,
                  { width: "60%", backgroundColor: colors.surfaceSubtle },
                ]}
              />
              <View
                style={[
                  styles.skeleton,
                  { width: "85%", backgroundColor: colors.surfaceSubtle },
                ]}
              />
            </View>
          ))
        ) : (
          <>
            <Section
              title={t(
                "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title",
              )}
            >
              {view.baselines.map((b) => (
                <View
                  key={b.number}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.hairline,
                    },
                  ]}
                >
                  <HumText
                    type="body"
                    color={colors.textPrimary}
                    style={styles.bold}
                  >
                    {b.title}
                  </HumText>
                  <HumText type="meta" color={colors.textSecondary}>
                    {b.meta}
                  </HumText>
                  {b.unlockReason ? (
                    <HumText type="body" color={colors.textPrimary}>
                      {b.unlockReason}
                    </HumText>
                  ) : null}
                </View>
              ))}
            </Section>

            <Section
              title={t(
                "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.title.2",
                { number },
              )}
            >
              {view.changes.length === 0 ? (
                <HumText type="body" color={colors.textSecondary}>
                  {weekCopy.noChanges}
                </HumText>
              ) : (
                <Changes key={number} rows={view.changes} />
              )}
            </Section>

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
                      color={colors.textPrimary}
                      style={[styles.fill, styles.bold]}
                    >
                      {t(
                        "mobile.work-orders.ScheduleChangesScreen.ScheduleChangesScreen.2",
                        { number: group.number, length: group.rows.length },
                      )}
                    </HumText>
                    <Icon
                      name={shown ? "chevron-down" : "chevron-right"}
                      size={18}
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

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.section}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      {children}
    </View>
  );
}

function Changes({ rows }: { rows: readonly ChangeRow[] }) {
  const list = (items: readonly ChangeRow[]) =>
    items.map((row) => <Change key={row.id} row={row} />);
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
  const { colors } = useShell();
  const pill = row.sync
    ? toneColors(colors, row.sync === "uploading" ? "focus" : "amber")
    : null;
  return (
    <View
      style={[
        styles.card,
        styles.change,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      <Icon
        name={row.icon}
        size={20}
        color={row.icon === "break-in" ? colors.redline : colors.textSecondary}
      />
      <View style={[styles.fill, styles.changeText]}>
        <View style={styles.titleLine}>
          {row.code ? <RecordTag code={row.code} /> : null}
          <HumText
            type="body"
            color={colors.textPrimary}
            lines={{ normal: 2, large: "wrap" }}
            style={styles.fill}
          >
            {row.title}
          </HumText>
        </View>
        <HumText type="meta" color={colors.textPrimary}>
          {row.line}
        </HumText>
        {row.who ? (
          <HumText type="meta" color={colors.textSecondary}>
            {row.who}
          </HumText>
        ) : null}
        {row.reason ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.work-orders.ScheduleChangesScreen.Change", {
              reason: row.reason,
            })}
          </HumText>
        ) : null}
        {row.breakIn ? <BreakInPill /> : null}
        {row.sync && pill ? (
          <View style={styles.pending}>
            <View style={[styles.pill, { backgroundColor: pill.bg }]}>
              <View style={[styles.dot, { backgroundColor: pill.dot }]} />
              {/* A sync pill keeps its state word on one line. */}
              <HumText
                type="meta"
                color={pill.text}
                lines={{ normal: 1, large: 1 }}
              >
                {weekCopy.syncWords[row.sync]}
              </HumText>
            </View>
            <HumText type="meta" color={colors.textSecondary}>
              {weekCopy.waiting}
            </HumText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bold: { fontWeight: "600" },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  head: { gap: 2 },
  section: { gap: spacing.sm },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.unit,
  },
  change: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  changeText: { gap: spacing.unit },
  titleLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
  },
  pending: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: radius.pill },
  skeleton: { height: 14, borderRadius: radius.xs },
});
