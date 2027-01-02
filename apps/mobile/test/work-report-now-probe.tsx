import type { ComponentType, ReactNode } from "react";
import { View } from "react-native";
import { PushedPage } from "../src/pms/PmPages";
import { WorkReportScreen } from "../src/reports/WorkReportScreen";
import { Press } from "../src/shell/ui";
import { CountedWorkPage } from "../src/work-orders/CountedWorkPage";

// The Work report and what its `Right now` counts open, as the shell stacks
// them (#1707). Backlog, the week and a job are plain pages here: each has its
// own tests.

type Any = ComponentType<Record<string, unknown>>;
type Given = Record<string, unknown>;
const Report = WorkReportScreen as unknown as Any;
const Counted = CountedWorkPage as unknown as Any;

function Over({
  title,
  back,
  children,
}: {
  title: string;
  back: { label: string; onPress: () => void };
  children?: ReactNode;
}) {
  return (
    <PushedPage title={title} back={back}>
      {children}
      <Press label={`On ${title}`} onPress={() => {}}>
        <View />
      </Press>
    </PushedPage>
  );
}

export function WorkReportNowProbe({
  report,
  counted,
  over,
}: {
  report: Given | null;
  counted: Given | null;
  over: { title: string; back: { label: string; onPress: () => void } } | null;
}) {
  return (
    <>
      {report ? <Report {...report} /> : null}
      {counted ? <Counted {...counted} /> : null}
      {over ? <Over key={over.title} {...over} /> : null}
    </>
  );
}
