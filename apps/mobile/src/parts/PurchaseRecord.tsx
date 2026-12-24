import { t } from "@hum/i18n/mobile";
import {
  directPurchaseCopy,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchaseServiceDatePath,
  receivingCopy,
  spokenParts,
  purchaseCopy as w,
} from "@hum/session";
import { Section } from "../asset-types/ui";
import { ActionButton } from "../shell/action-button";
import { ListRow, PanelRow } from "../work-orders/blocks";
import { PhoneDeliveryResolution } from "./PhoneDeliveryResolution.tsx";
import { PhoneOrderActivity } from "./PhoneOrderActivity.tsx";
import { PhoneReceiptSources } from "./PhonePurchaseReceiving.tsx";
import { PhoneServiceVendorDate } from "./PhoneServiceVendorDate.tsx";
import type { PurchaseOpened } from "./PurchaseList.tsx";
import {
  type PurchaseBarAction,
  type PurchaseLeave,
  type PurchaseMessage,
  PurchasePage,
} from "./PurchasePage.tsx";
import {
  PurchaseDelivery,
  PurchaseQuoteView,
  PurchaseStatus,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import {
  filledPurchaseAction,
  type PurchaseAction,
  purchaseDecisionNote,
  purchaseDecisions,
  purchaseHead,
} from "./purchase-look.ts";
import type {
  PhonePurchaseAction,
  PhonePurchaseRecord,
  PhonePurchases,
} from "./purchase-order-api.ts";

/** One request, or the order made from it. */
export function PurchaseRecord({
  api,
  record,
  leave,
  siteId,
  siteName,
  timeZone,
  currency,
  mayPrepare,
  online,
  busy,
  confirming,
  message,
  commentId,
  onAct,
  onCancel,
  onEdit,
  onSplit,
  onReceive,
  onOpen,
  onOpenJob,
  onUnknown,
  reload,
}: {
  api: PhonePurchases;
  record: PhonePurchaseRecord;
  leave: PurchaseLeave;
  siteId: string;
  siteName: string;
  timeZone: string;
  /** The site's, which an approval limit is in. */
  currency: string | undefined;
  mayPrepare: boolean;
  online: boolean;
  busy: boolean;
  /** Asked once more before the order is recorded as sent. */
  confirming: boolean;
  message: PurchaseMessage | null;
  commentId: string | undefined;
  onAct: (action: PhonePurchaseAction) => void;
  onCancel: () => void;
  onEdit: () => void;
  onSplit: () => void;
  onReceive: () => void;
  onOpen: (opened: PurchaseOpened) => void;
  onOpenJob: ((id: string) => void) | undefined;
  /** A change went out and nothing came back. */
  onUnknown: () => void;
  reload: () => void;
}) {
  const version = record.order ?? record;
  const head = purchaseHead(record);
  const actions = online ? record.available_actions : [];
  const order = record.receivingOrder;
  const receiving = order?.receiving;
  const destination = record.destination;
  const approved =
    mayPrepare && online && !record.order && record.status === "approved";
  const remaining = record.allocation_remaining ?? 0;
  const decide = purchaseDecisions.filter((action) => actions.includes(action));
  const split = approved && remaining > 0;
  const receive = online && Boolean(receiving?.enabled);
  const edit = Boolean(record.order) && mayPrepare && actions.includes("edit");
  const has: PurchaseAction[] = [
    ...decide,
    ...(split ? (["split"] as const) : []),
    ...(receive ? (["receive"] as const) : []),
    ...(edit ? (["edit"] as const) : []),
  ];
  const filled = filledPurchaseAction(has);
  const other: Record<"split" | "receive" | "edit", PurchaseBarAction> = {
    split: {
      id: "split",
      label: `${w.split} · ${w.remaining} ${remaining}`,
      onPress: onSplit,
    },
    receive: {
      id: "receive",
      label:
        order?.destination?.line_kind === "service"
          ? directPurchaseCopy.completeService
          : receivingCopy.open,
      onPress: onReceive,
    },
    edit: { id: "edit", label: w.edit, disabled: busy, onPress: onEdit },
  };
  /** The filled one is in the bar, and the others stay where they belong. */
  const inPlace = (action: keyof typeof other) => {
    const { id, ...button } = other[action];
    return filled === action ? null : (
      <ActionButton key={id} size="list" tone="secondary" {...button} />
    );
  };
  const bar: PurchaseBarAction[] =
    confirming && online
      ? [
          {
            id: "confirm",
            label: w.confirm,
            filled: true,
            disabled: !actions.includes("dispatch"),
            onPress: () => onAct("dispatch"),
          },
          { id: "cancel", label: w.cancel, onPress: onCancel },
        ]
      : [
          ...(filled === "split" || filled === "receive" || filled === "edit"
            ? [{ ...other[filled], filled: true }]
            : []),
          // Whoever may only reject still finds it beside the filled button.
          ...decide.map((action) => ({
            id: action,
            label: w[action],
            filled: action === filled,
            rejects: action === "reject",
            disabled: busy,
            onPress: () => onAct(action),
          })),
        ];
  return (
    <PurchasePage
      leave={leave}
      name={head.code ?? (record.order ? w.order : w.title)}
      title={head.title}
      state={<PurchaseStatus status={head.status} version={head.version} />}
      site={siteName}
      offline={online ? undefined : w.live}
      message={message}
      notes={
        confirming && online
          ? [w.dispatchHelp]
          : [
              online
                ? purchaseDecisionNote({
                    status: head.status,
                    actions,
                    sameCurrency: version.terms.currency === currency,
                  })
                : null,
            ]
      }
      actions={bar}
    >
      {split ? inPlace("split") : null}
      {approved && !split ? <PurchaseWords>{w.noBalance}</PurchaseWords> : null}
      {online && record.allocation_orders?.length ? (
        <Section flush title={w.orders}>
          {record.allocation_orders.map((made) => (
            <ListRow
              key={made.id}
              title={made.vendor_name}
              titleLines={2}
              under={made.code}
              state={<PurchaseStatus size="row" status={made.status} />}
              label={spokenParts([
                ...(made.code ? [made.code] : []),
                made.vendor_name,
                w[made.status],
              ])}
              onPress={() => onOpen({ kind: "allocation", id: made.id })}
            />
          ))}
        </Section>
      ) : null}
      <PurchaseQuoteView
        part={record.part_name}
        quote={{
          terms: version.terms,
          currency: version.terms.currency,
          vendor: record.vendor_name,
          lead_days: version.terms.lead_time_days,
        }}
      />
      {online && receiving && receiving.history.length > 0 ? (
        <PhoneReceiptSources
          source={receiving}
          part={record.part_name}
          onOpenRequest={(id) => onOpen({ kind: "request", id })}
          onOpenJob={onOpenJob}
        />
      ) : null}
      {receive ? inPlace("receive") : null}
      {online
        ? receiving?.history.map((entry) => (
            <PurchaseDelivery
              key={entry.id}
              entry={entry}
              code={order?.code ?? record.order?.code}
              zone={timeZone}
            />
          ))
        : null}
      {destination || record.jobs.length > 0 ? (
        <Section flush title={t("mobile.purchases.madeFor")}>
          {destination ? (
            <ListRow
              title={purchaseDestinationLabel(destination)}
              titleLines="wrap"
              under={
                <PurchaseWords>
                  {directPurchaseCopy.label(destination.line_kind)}
                </PurchaseWords>
              }
              label={spokenParts([
                directPurchaseCopy.label(destination.line_kind),
                purchaseDestinationLabel(destination),
              ])}
              onPress={
                online && onOpenJob
                  ? () => onOpenJob(destination.work_order_id)
                  : undefined
              }
            />
          ) : null}
          {record.jobs.map((job) => (
            <PanelRow key={job.work_order_id}>
              <PurchaseWords>
                {`${purchaseJobLabel(job)} · ${job.units} ${w.units}`}
              </PurchaseWords>
            </PanelRow>
          ))}
        </Section>
      ) : null}
      {order?.destination?.line_kind === "service" ? (
        <PhoneServiceVendorDate
          key={order.service_date?.version ?? 0}
          api={api}
          path={purchaseServiceDatePath(siteId, order.id)}
          saved={order.service_date ?? null}
          dispatched={order.status === "dispatched"}
          editable={online && Boolean(order.can_record_service_date)}
          zone={timeZone}
          onUnknown={onUnknown}
          refresh={reload}
        />
      ) : null}
      {order ? (
        <PhoneDeliveryResolution
          api={api}
          order={order}
          online={online}
          reload={reload}
        />
      ) : null}
      {record.order ? (
        <PhoneOrderActivity
          key={record.order.id}
          dispatch={
            online ? (order?.dispatch ?? record.order.dispatch) : undefined
          }
          timeZone={timeZone}
          comments={{
            id: record.order.id,
            siteId,
            label: record.part_name,
            commentId,
          }}
        />
      ) : null}
      {edit && !confirming ? inPlace("edit") : null}
    </PurchasePage>
  );
}
