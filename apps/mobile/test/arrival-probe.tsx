// Stand-in screens for title-arrival.test.ts (#754): each draws one heading
// and moves TalkBack's focus with a screen's own arrival hook, as shipped.
// The screens themselves need too much of the app to mount here.
import type { PlaceRef } from "@hum/session";
import { View } from "react-native";
import { useLevelArrival } from "../src/locations/AssetsTab";
import { HumText } from "../src/shell/ui";
import { useRecordArrival } from "../src/work-orders/WorkOrdersScreen";

/** A level of the Assets tab: its title, while the level has one. */
export function LevelProbe({ placeRef }: { placeRef: PlaceRef | null }) {
  const arrival = useLevelArrival(placeRef);
  return (
    <View>
      {placeRef ? (
        <HumText ref={arrival.title} type="title-page">
          {placeRef.id}
        </HumText>
      ) : null}
    </View>
  );
}

/** A work order's page: its title, except while Activity is up. */
export function RecordProbe({
  orderId,
  step,
}: {
  orderId: string;
  step: { kind: string };
}) {
  const arrival = useRecordArrival(orderId, step);
  return (
    <View>
      {step.kind === "activity" ? null : (
        <HumText ref={arrival.title} type="title-page">
          {orderId}
        </HumText>
      )}
    </View>
  );
}
