import type { ComponentType } from "react";
import { useEffect } from "react";
import { View } from "react-native";
import { WorkReportBody } from "../src/reports/WorkReportScreen";
import { Press } from "../src/shell/ui";
import { Modal } from "../src/shell/window";
import { useJobLeft } from "../src/work-orders/job-layer.ts";
import { RecordWindow } from "../src/work-orders/WorkOrdersScreen";

// The Work report and a job opened from its jobs sheet, as the shell draws
// them (#1707). `wired` is what `PhoneShell` hands each of them.

type Any = ComponentType<Record<string, unknown>>;
type Wired = Record<string, unknown>;
const Report = WorkReportBody as unknown as Any;

export function WorkReportBackProbe({
  report,
  wired,
  job,
  onLeft,
  sheet,
}: {
  report: Wired;
  wired: (closing: boolean) => { report: Wired; job: Wired };
  /** The job the shell is asked for, and whether this phone has it. */
  job: { id: string; here: boolean } | null;
  onLeft: () => void;
  /** One of the job's own sheets is up. */
  sheet: boolean;
}) {
  const left = useJobLeft(job?.id ?? null, job?.here ?? false);
  const given = wired(left);
  useEffect(() => {
    if (left) onLeft();
  }, [left]);
  return (
    <>
      <Report {...report} {...given.report} />
      {job?.here ? (
        <RecordWindow
          layered={given.job.layered as false | "app"}
          onCovered={() => {}}
          presentationStyle="overFullScreen"
        >
          <Press label="Back to Work" onPress={given.job.onClose as () => void}>
            <View />
          </Press>
          {sheet ? (
            <Modal visible presentationStyle="formSheet">
              <View accessible accessibilityLabel="job’s sheet" />
            </Modal>
          ) : null}
        </RecordWindow>
      ) : null}
    </>
  );
}
