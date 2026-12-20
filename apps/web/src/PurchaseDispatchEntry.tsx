import {
  type PurchaseOrderDispatch,
  purchaseDispatchActor,
  purchaseCopy as w,
} from "@hum/session";

/** A recorded dispatch in order Activity: the result, who and when. */
export function PurchaseDispatchEntry({
  dispatch,
  zone,
}: {
  dispatch: PurchaseOrderDispatch;
  zone: string;
}) {
  const actor = purchaseDispatchActor(dispatch);
  return (
    <article className="purchase-dispatch-entry">
      <p className="comment-title">{w.dispatched}</p>
      <p className="comment-meta">
        {actor && `${actor} · `}
        <time dateTime={dispatch.at}>
          {new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: zone,
          }).format(new Date(dispatch.at))}
        </time>
      </p>
    </article>
  );
}
