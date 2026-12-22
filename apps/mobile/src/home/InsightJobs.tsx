import { t } from "@hum/i18n/mobile";
import {
  backlogChangeCopy,
  backlogChangeSections,
  backlogChangeText,
  backlogCopy,
  backlogGapText,
  type Monitor,
  siteClock,
} from "@hum/session";
import { useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { InfoRow, Section, SkeletonRows } from "../asset-types/ui";
import { Note } from "../auth/ui";
import { Jobs } from "../backlog/BacklogChangeSection";
import { LoadFailed } from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { tabLabels } from "../shell/copy.ts";

interface InsightJobsProps {
  monitor: Pick<Monitor, "current" | "subscribe" | "retry">;
  timeZone: string;
  online: boolean;
  covered: boolean;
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

/** Online, access is checked again before the first job shows. */
export function InsightJobsBody({
  monitor,
  timeZone,
  online,
  covered,
  openable,
  onOpenOrder,
}: InsightJobsProps) {
  const pad = usePad();
  const [asked, setAsked] = useState(false);
  const [checked, setChecked] = useState(!online);
  const { lost, widgets, view } = useSyncExternalStore(
    monitor.subscribe,
    monitor.current,
  );
  const { value, stale, refreshing } = widgets.backlog;
  useEffect(() => {
    if (online && !covered)
      void monitor.retry("backlog").then(() => setAsked(true));
  }, [monitor, online, covered]);
  useEffect(() => {
    if (asked && !refreshing) setChecked(true);
  }, [asked, refreshing]);
  const retry = () => void monitor.retry("backlog");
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
  if (value === null)
    return (
      <View style={pad}>
        <LoadFailed
          title={backlogChangeCopy.loadFailed}
          body={online ? backlogCopy.errorBody : backlogCopy.offlineNothing}
          onRetry={online ? retry : undefined}
        />
      </View>
    );
  const { before } = value.data;
  const { evidence } = view;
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
              time: siteClock(value.as_of, timeZone),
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
