import type { ComponentType } from "react";
import { useEffect } from "react";
import { View } from "react-native";
import { StopsSection, StopsSheet } from "../src/assets/Stops";
import { CustomReportScreen } from "../src/reports/CustomReportScreen";
import { HumText, Press } from "../src/shell/ui";
import { Modal } from "../src/shell/window";
import { useJobLeft } from "../src/work-orders/job-layer.ts";
import {
  RecordWindow,
  useRecordArrival,
} from "../src/work-orders/WorkOrdersScreen";

// The shell's root as a job opens over it (#1734): a report with its Records,
// or a machine's page, and the job beside them, in the window or the layer its
// page draws itself in. `wired` is what `PhoneShell` hands each of them.

type Any = ComponentType<Record<string, unknown>>;
type Wired = Record<string, unknown>;
const HandoffReport = CustomReportScreen as unknown as Any;
const HandoffStops = StopsSection as unknown as Any;

/** One of the job's own, over it. */
function JobSheet() {
  return (
    <Modal visible presentationStyle="formSheet">
      <View accessible accessibilityLabel="job’s sheet" />
    </Modal>
  );
}

function Job({
  id,
  layered,
  onClose,
  sheet,
  onSheet,
}: {
  id: string;
  layered: false | "app";
  onClose: () => void;
  sheet: boolean;
  onSheet: () => void;
}) {
  const arrival = useRecordArrival(id, { kind: "page" }, layered === "app");
  return (
    <RecordWindow
      layered={layered}
      onCovered={() => {}}
      presentationStyle="overFullScreen"
    >
      <Press label="Back" onPress={onClose}>
        <View />
      </Press>
      <HumText ref={arrival.title} type="title-page">
        job
      </HumText>
      <Press label="Change status" onPress={onSheet}>
        <View />
      </Press>
      {sheet ? <JobSheet /> : null}
    </RecordWindow>
  );
}

export function HandoffProbe({
  from,
  report,
  machine,
  wired,
  job,
  onLeft,
  sheet,
  onSheet,
}: {
  from: "records" | "asset";
  report: Record<string, unknown>;
  machine: Record<string, unknown>;
  wired: (parts: Record<string, unknown>) => { report: Wired; job: Wired };
  /** The job the shell is asked for, and whether this phone has it. */
  job: { id: string; here: boolean } | null;
  onLeft: () => void;
  sheet: boolean;
  onSheet: () => void;
}) {
  const jobClosing = useJobLeft(job?.id ?? null, job?.here ?? false);
  useEffect(() => {
    if (jobClosing) onLeft();
  }, [jobClosing]);
  const given = wired({ StopsSheet, jobClosing });
  return (
    <>
      {from === "records" ? (
        <HandoffReport {...report} {...given.report} />
      ) : (
        <HandoffStops {...machine} />
      )}
      {job?.here ? (
        <Job
          key={job.id}
          id={job.id}
          {...(given.job as { layered: false | "app"; onClose: () => void })}
          sheet={sheet}
          onSheet={onSheet}
        />
      ) : null}
    </>
  );
}
