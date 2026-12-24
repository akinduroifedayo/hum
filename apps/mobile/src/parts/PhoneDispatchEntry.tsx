import {
  type PurchaseOrderDispatch,
  purchaseDispatchActor,
  purchaseCopy as w,
} from "@hum/session";
import { Panel, PanelRow } from "../work-orders/blocks";
import { PurchaseWords } from "./PurchaseParts.tsx";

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
    <Panel>
      <PanelRow style={{ flexDirection: "column", alignItems: "flex-start" }}>
        <PurchaseWords strong>{w.dispatched}</PurchaseWords>
        <PurchaseWords>{actor ? `${actor} · ${when}` : when}</PurchaseWords>
      </PanelRow>
    </Panel>
  );
}
