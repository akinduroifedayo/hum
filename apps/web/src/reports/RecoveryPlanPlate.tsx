import { t } from "@hum/i18n/web";
import {
  type RecoveryPlanJob,
  recoveryPlanLines,
  shiftWeek,
  siteToday,
  weekStartOf,
} from "@hum/session";
import { useCallback, useMemo, useState } from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/item.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { pmComplianceOfflineText } from "../pm-compliance-copy.ts";
import { usePmRead } from "../pms/usePms.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { createWeekApi } from "../week-api.ts";

const api = createWeekApi();

/** An on-time slot for each open PM job, or why it has none (#1265). It changes nothing itself. */
export function RecoveryPlanPlate({
  siteId,
  changes,
  online,
  timeZone,
  onReview,
  onOpenPlanner,
  onSignedOut,
}: {
  siteId: string;
  /** Counts the changes made by hand beside this plan; each one reads it again. */
  changes: number;
  online: boolean;
  timeZone: string;
  onReview: (weekStart: string) => void;
  onOpenPlanner: () => void;
  onSignedOut: () => void;
}) {
  const [choice, setChoice] = useState<"this" | "next">("this");
  const weekStart = useMemo(() => {
    const thisWeek = weekStartOf(siteToday(new Date(), timeZone));
    return choice === "this" ? thisWeek : shiftWeek(thisWeek, 1);
  }, [choice, timeZone]);
  const load = useCallback(() => {
    void changes;
    return api.recoveryPlan(siteId, weekStart);
  }, [siteId, weekStart, changes]);
  const { saved, failed, busy, reload } = usePmRead(
    `${siteId}/${weekStart}`,
    true,
    online,
    load,
    onSignedOut,
  );
  const plan = saved?.value;
  const fits = plan?.jobs.some((job) => job.outcome.kind === "slot");
  return (
    <section className="pmc-plate wash-card">
      <header className="pmc-plate-head">
        <h2 className="hum-type-title-section">
          {t("web.pm-recovery-plan.title")}
        </h2>
        <p className="pmc-note">{t("web.pm-recovery-plan.note")}</p>
        <SegmentedControl
          aria-label={t("web.pm-recovery-plan.week")}
          selectedKeys={[choice]}
          onSelectionChange={onChoice<"this" | "next">(setChoice)}
        >
          <SegmentedControlItem id="this" fitLabel>
            {t("web.pm-recovery-plan.thisWeek")}
          </SegmentedControlItem>
          <SegmentedControlItem id="next" fitLabel>
            {t("web.pm-recovery-plan.nextWeek")}
          </SegmentedControlItem>
        </SegmentedControl>
      </header>
      {saved && !online ? (
        <p className="pmc-offline pmc-cycles-none" role="status">
          <Icon id="wifi-off" size={14} />
          <span>{pmComplianceOfflineText(saved.at, timeZone)}</span>
        </p>
      ) : null}
      {(failed && online) || (!saved && !online) ? (
        <LoadFailed
          className="pmc-failed"
          title={t("web.pm-recovery-plan.failed")}
          body={
            online
              ? t("web.pm-recovery.failedBody")
              : t("web.pm-recovery-plan.offlineBody")
          }
          offline={!online}
          onRetry={reload}
          busy={busy}
        />
      ) : null}
      {plan?.jobs.length === 0 ? (
        <p className="pmc-cycles-none">{t("web.pm-recovery-plan.none")}</p>
      ) : plan ? (
        <>
          <ItemGroup className="pmc-cycle-rows">
            {plan.jobs.map((job, i) => (
              <PlanRow
                key={job.work_order_id}
                job={job}
                rank={i + 1}
                onOpenPlanner={onOpenPlanner}
              />
            ))}
          </ItemGroup>
          <footer className="pmc-plate-foot">
            {!fits ? (
              <p>{t("web.pm-recovery-plan.noneFit")}</p>
            ) : plan.can_apply ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy || failed !== null}
                onClick={() => onReview(weekStart)}
              >
                {t("web.pm-recovery-plan.review")}
              </button>
            ) : (
              <p>{t("web.pm-recovery-plan.plannerOnly")}</p>
            )}
          </footer>
        </>
      ) : online && !failed ? (
        <div className="pmc-skeleton">
          <SkeletonLines rows={3} label={t("web.pm-recovery-plan.loading")} />
        </div>
      ) : null}
    </section>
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
  const { meta, outcome } = recoveryPlanLines(job, rank);
  const late =
    job.outcome.kind === "held" && job.outcome.reason.kind === "late";
  return (
    <Item className="pmc-cycle-record">
      <ItemContent>
        <span className="pmc-off-title">
          <ItemTitle className="hum-type-row-title">{job.title}</ItemTitle>
          {job.code ? <span className="pmc-code">{job.code}</span> : null}
        </span>
        <ItemDescription className="pmc-meta">
          {meta.join(" · ")}
        </ItemDescription>
        <span className="pmc-cycle-status">
          <Icon
            id={job.outcome.kind === "slot" ? "calendar" : "pm-schedule"}
            size={14}
          />
          <span>{outcome}</span>
        </span>
      </ItemContent>
      {late ? (
        <ItemActions>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-label={t("web.pm-recovery-plan.openPlannerFor", {
              code: job.code ?? job.title,
            })}
            onClick={onOpenPlanner}
          >
            {t("web.pm-recovery-plan.openPlanner")}
          </button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
