import type { ComponentProps, ComponentType } from "react";
import { StopLead, StopsSection, StopsSheet } from "../src/assets/Stops";
import { AppInsets } from "../src/shell/frame";
import { PhoneWorkOrderDowntime } from "../src/work-orders/WorkOrdersScreen";

// Every way into a stop's windows (#1734), inside what the app itself puts
// round them: `App`'s insets, and a report's Records as `PhoneShell` fills it.

/** `CustomReportScreen`'s own, which the scene draws by its name. */
declare const RecordsSheet: ComponentType<Record<string, unknown>>;

type Data = ComponentProps<typeof StopsSheet>["data"];

export function StopWindowsProbe({
  from,
  ...props
}: { from: "records" | "sheet" | "lead" | "section" | "order" } & Record<
  string,
  unknown
>) {
  const given = props as never;
  const data = props.data as Data;
  return (
    <AppInsets>
      {from === "records" ? (
        <RecordsSheet
          {...props}
          stops={{
            holds: (assetId: string, id: string) =>
              data.stopsOf?.(assetId).some((s) => s.id === id) ?? false,
            sheet: (assetId: string, id: string, onClose: () => void) => (
              <StopsSheet
                data={data}
                assetId={assetId}
                start={{ kind: "stop", id }}
                onOpenOrder={(order) => {
                  onClose();
                  (props.onOpenOrder as (id: string) => void)(order);
                }}
                onClose={onClose}
              />
            ),
          }}
        />
      ) : from === "sheet" ? (
        <StopsSheet {...(given as ComponentProps<typeof StopsSheet>)} />
      ) : from === "lead" ? (
        <StopLead {...(given as ComponentProps<typeof StopLead>)} />
      ) : from === "section" ? (
        <StopsSection {...(given as ComponentProps<typeof StopsSection>)} />
      ) : (
        <PhoneWorkOrderDowntime
          {...(given as ComponentProps<typeof PhoneWorkOrderDowntime>)}
        />
      )}
    </AppInsets>
  );
}
