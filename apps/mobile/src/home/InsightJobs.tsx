import { t } from "@hum/i18n/mobile";
import {
  backlogChangeCopy,
  backlogChangeSections,
  backlogChangeText,
  backlogCopy,
  backlogGapText,
  siteClock,
} from "@hum/session";
import { useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { InfoRow, Section, SkeletonRows } from "../asset-types/ui";
import { Note } from "../auth/ui";
import { Jobs } from "../backlog/BacklogChangeSection";
import { LoadFailed } from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { tabLabels } from "../shell/copy.ts";
import type { InsightJobs as JobsReader } from "./insight-jobs.ts";

interface InsightJobsProps {
  jobs: Pick<JobsReader, "current" | "subscribe" | "refresh">;
  timeZone: string;
  online: boolean;
  covered: boolean;
  /** Ask Hum's sheet is open over the page. */
  asking: boolean;
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
}

/** The jobs behind Home's Insight, over Home so Back returns to the same place. */
export function InsightJobs({
  siteName,
  ask,
  onClose,
  ...body
}: InsightJobsProps & {
  siteName: string;
  ask: AskParts | null;
  onClose: () => void;
}) {
  return (
    <Layer covered={body.covered}>
      <PushedPage
        title={t("mobile.home.m5.insight.title")}
        detail={siteName}
        back={{ label: tabLabels.home, onPress: onClose }}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
      >
        <InsightJobsBody {...body} />
      </PushedPage>
    </Layer>
  );
}

/**
 * Online, access is checked again before the first job shows, and each time
 * the person comes back to the page or opens or closes Ask Hum over it.
 */
export function InsightJobsBody({
  jobs,
  timeZone,
  online,
  covered,
  asking,
  openable,
  onOpenOrder,
}: InsightJobsProps) {
  const pad = usePad();
  const { lost, checked, shown, stale, evidence } = useSyncExternalStore(
    jobs.subscribe,
    jobs.current,
  );
  const over = covered ? "page" : asking ? "ask" : null;
  useEffect(() => {
    if (online && over !== "page") void jobs.refresh();
  }, [jobs, online, over]);
  const retry = () => void jobs.refresh();
  if (lost !== null)
    return (
      <View style={pad}>
        <Note
          tone="redline"
          icon="alert"
          title={backlogCopy.accessTitle}
          body={backlogCopy.accessBody}
        />
      </View>
    );
  if (online && !checked) return <SkeletonRows rows={5} />;
  if (shown === null)
    return (
      <View style={pad}>
        <LoadFailed
          title={backlogChangeCopy.loadFailed}
          body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
          onRetry={online ? retry : undefined}
        />
      </View>
    );
  const { before } = shown.data;
  return (
    <>
      <Section>
        {before.state === "unavailable" ? (
          <InfoRow plain label={backlogGapText(before, timeZone)} />
        ) : null}
        {evidence ? (
          <InfoRow plain label={backlogChangeText(evidence, timeZone)} />
        ) : null}
        {stale ? (
          <InfoRow
            plain={!online}
            label={t("mobile.home.m5.couldNotRefresh", {
              time: siteClock(shown.as_of, timeZone),
            })}
            detail={online ? backlogCopy.refresh : undefined}
            onPress={online ? retry : undefined}
          />
        ) : null}
      </Section>
      {evidence ? (
        <Jobs
          compared={evidence}
          sections={backlogChangeSections(evidence, "jobs", timeZone)}
          openable={openable}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </>
  );
}
