import type { ComponentType, ReactNode } from "react";
import { StopsSection, StopsSheet } from "../src/assets/Stops";
import { CustomReportScreen } from "../src/reports/CustomReportScreen";
import { Modal } from "../src/shell/window";

// The shell's root as a job opens over it (#1734): a report with its Records,
// or a machine's page, and the job in a window of its own beside them.
// `wired` is what `PhoneShell` itself hands `CustomReportScreen`.

type Any = ComponentType<Record<string, unknown>>;
const HandoffReport = CustomReportScreen as unknown as Any;
const HandoffStops = StopsSection as unknown as Any;

function Job({ children }: { children: ReactNode }) {
  return (
    <Modal visible presentationStyle="overFullScreen">
      {children}
    </Modal>
  );
}

export function HandoffProbe({
  from,
  report,
  machine,
  wired,
  job,
}: {
  from: "records" | "asset";
  report: Record<string, unknown>;
  machine: Record<string, unknown>;
  wired: (parts: Record<string, unknown>) => Record<string, unknown>;
  /** The open job's page, once this phone has the job. */
  job: ReactNode;
}) {
  return (
    <>
      {from === "records" ? (
        <HandoffReport {...report} {...wired({ StopsSheet })} />
      ) : (
        <HandoffStops {...machine} />
      )}
      {job ? <Job>{job}</Job> : null}
    </>
  );
}
