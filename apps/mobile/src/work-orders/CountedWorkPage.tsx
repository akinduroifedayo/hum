import type { ComponentProps } from "react";
import { View } from "react-native";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { workOrderCopy } from "./copy.ts";
import type { ListChoice } from "./list.ts";
import { WorkOrderList } from "./WorkOrderList";

/**
 * The work orders behind a `Right now` count, over the Work report. It is the
 * Work tab's list with a choice of its own, so the tab stays as it was left.
 */
export function CountedWorkPage({
  visit,
  covered,
  siteName,
  back,
  ...list
}: Omit<
  ComponentProps<typeof WorkOrderList>,
  "titled" | "visit" | "searchTakesBack" | "listedOnly"
> & {
  visit: { choice: ListChoice };
  /** A job or the week is over it. */
  covered: boolean;
  siteName: string;
  back: { label: string; onPress: () => void };
}) {
  const pad = usePad();
  return (
    <Layer covered={covered}>
      <PushedPage
        title={workOrderCopy.workOrders}
        detail={siteName}
        back={back}
        hasField
      >
        <View style={pad}>
          <WorkOrderList
            {...list}
            titled={false}
            visit={visit}
            searchTakesBack
            listedOnly
          />
        </View>
      </PushedPage>
    </Layer>
  );
}
