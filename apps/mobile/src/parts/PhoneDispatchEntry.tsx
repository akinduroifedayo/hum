import {
  type PurchaseOrderDispatch,
  purchaseDispatchActor,
  purchaseCopy as w,
} from "@hum/session";
import { View } from "react-native";
import { VendorNote as Note } from "./vendor-controls.tsx";

/** A recorded dispatch in order Activity: the result, who and when. */
export function PhoneDispatchEntry({
  dispatch,
  zone,
}: {
  dispatch: PurchaseOrderDispatch;
  zone: string;
}) {
  const actor = purchaseDispatchActor(dispatch);
  const when = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: zone,
  }).format(new Date(dispatch.at));
  return (
    <View>
      <Note>{w.dispatched}</Note>
      <Note>{actor ? `${actor} · ${when}` : when}</Note>
    </View>
  );
}
