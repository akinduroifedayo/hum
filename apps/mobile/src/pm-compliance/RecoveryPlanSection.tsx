import { t } from "@hum/i18n/mobile";
import {
  type PmRecoverySuggestion,
  type RecoveryPlanJob,
  recoveryPlanLines,
  shiftWeek,
  siteToday,
  spokenText,
  weekStartOf,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section, Segments, SkeletonRows } from "../asset-types/ui";
import { PrimaryButton } from "../auth/ui";
import { NothingRow } from "../reports/ReportParts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { MetaLine } from "../work-orders/MetaLine";
import type { WeekApi } from "../work-orders/week-api.ts";
import { recoveryCopy } from "./copy.ts";
import { LoadFailed, OfflineLines } from "./PmComplianceScreens";

export function RecoveryPlanSection({
  api,
  changes,
  online,
  covered,
  timeZone,
  onReview,
  onOpenPlanner,
}: {
  api: Pick<WeekApi, "recoveryPlan"> | null;
  /** Counts the changes made by hand beside this plan; each one reads it again. */
  changes: number;
  online: boolean;
  /** Another page is over this one; it reads again when that closes. */
  covered: boolean;
  timeZone: string;
  onReview: (weekStart: string) => void;
  onOpenPlanner: () => void;
}) {
  const [choice, setChoice] = useState<"this" | "next">("this");
  const weekStart = useMemo(() => {
    const thisWeek = weekStartOf(siteToday(new Date(), timeZone));
    return choice === "this" ? thisWeek : shiftWeek(thisWeek, 1);
  }, [choice, timeZone]);
  const [saved, setSaved] = useState<{
    plan: PmRecoverySuggestion;
    at: number;
  } | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void attempt;
    void changes;
    if (!api || !online || covered) return;
    let live = true;
    setStatus("loading");
    void api.recoveryPlan(weekStart).then((answer) => {
      if (!live) return;
      setStatus(answer.kind === "ok" ? "ok" : "failed");
      if (answer.kind === "ok")
        setSaved({ plan: answer.value, at: Date.now() });
      else if (answer.kind === "refused") setSaved(null);
    });
    return () => {
      live = false;
    };
  }, [api, online, covered, weekStart, attempt, changes]);

  const connected = online && api !== null;
  const shown = saved?.plan.week_start === weekStart ? saved : null;
  const plan = shown?.plan ?? null;
  const fits = plan?.jobs.some((job) => job.outcome.kind === "slot") ?? false;
  const line =
    plan === null
      ? null
      : plan.jobs.length === 0
        ? t("mobile.pm-recovery-plan.none")
        : !fits
          ? t("mobile.pm-recovery-plan.noneFit")
          : plan.can_apply
            ? null
            : t("mobile.pm-recovery-plan.plannerOnly");
  return (
    <>
      <Section
        title={t("mobile.pm-recovery-plan.title")}
        foot={t("mobile.pm-recovery-plan.note")}
      >
        <View style={styles.row}>
          <Segments
            label={t("mobile.pm-recovery-plan.week")}
            choices={[
              { value: "this", label: t("mobile.pm-recovery-plan.thisWeek") },
              { value: "next", label: t("mobile.pm-recovery-plan.nextWeek") },
            ]}
            value={choice}
            onChange={setChoice}
            stackLarge
          />
        </View>
        {plan?.jobs.map((job, i) => (
          <PlanRow
            key={job.work_order_id}
            job={job}
            rank={i + 1}
            onOpenPlanner={onOpenPlanner}
          />
        ))}
        {!connected && shown ? (
          <View style={styles.row}>
            <OfflineLines savedAt={shown.at} timeZone={timeZone} />
          </View>
        ) : null}
        {!connected && !shown ? (
          <LoadFailed
            inside
            title={t("mobile.pm-recovery-plan.failed")}
            body={t("mobile.pm-recovery-plan.offlineBody")}
          />
        ) : connected && status === "failed" ? (
          <LoadFailed
            inside
            title={t("mobile.pm-recovery-plan.failed")}
            body={recoveryCopy.failedBody}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : null}
        {line ? <NothingRow text={line} /> : null}
        {fits && plan?.can_apply && connected ? (
          <View style={styles.row}>
            <PrimaryButton
              tone="secondary"
              label={t("mobile.pm-recovery-plan.review")}
              disabled={status !== "ok"}
              onPress={() => onReview(weekStart)}
            />
          </View>
        ) : null}
      </Section>
      {connected && !plan && status === "loading" ? (
        <SkeletonRows rows={3} />
      ) : null}
    </>
  );
}

function PlanRow({
  job,
  rank,
  onOpenPlanner,
}: {
  job: RecoveryPlanJob;
  rank: number;
  onOpenPlanner: () => void;
}) {
  const { colors, type } = useShell();
  const { meta, outcome } = recoveryPlanLines(job, rank);
  const facts = [...(job.code ? [job.code] : []), ...meta];
  const late =
    job.outcome.kind === "held" && job.outcome.reason.kind === "late";
  return (
    <View>
      <View
        accessible
        accessibilityLabel={spokenText(
          [job.title, ...facts, outcome].join(", "),
        )}
        style={styles.row}
      >
        <HumText
          type="row-title"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {job.title}
        </HumText>
        <MetaLine
          parts={facts}
          type="meta"
          color={colors.textSecondary}
          style={type.rowMeta}
        />
        <View style={styles.inline}>
          <Icon
            name={job.outcome.kind === "slot" ? "calendar" : "pm-schedule"}
            size={16}
            color={colors.textPrimary}
          />
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textPrimary}
            style={styles.fill}
          >
            {outcome}
          </HumText>
        </View>
      </View>
      {late ? (
        <Press
          label={t("mobile.pm-recovery-plan.openPlannerFor", {
            code: job.code ?? job.title,
          })}
          onPress={onOpenPlanner}
          style={[styles.inline, styles.link]}
        >
          <Icon name="planner-week" size={16} color={colors.textSecondary} />
          <HumText
            type="body"
            text={type.fact}
            color={colors.textPrimary}
            style={styles.strong}
          >
            {t("mobile.pm-recovery-plan.openPlanner")}
          </HumText>
          <Icon name="chevron-right" size={15} color={colors.textSecondary} />
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  row: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  link: {
    minHeight: 48,
    alignSelf: "flex-start",
    paddingHorizontal: spacing.lg,
    marginTop: -spacing.sm,
  },
});
