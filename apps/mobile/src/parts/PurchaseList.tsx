import { t } from "@hum/i18n/mobile";
import {
  allocatedPurchaseRows,
  type PurchaseRequestRecord,
  purchaseQueueDetail,
  receivingCopy,
  spokenParts,
  vendorMoney,
  purchaseCopy as w,
} from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Section, Segments } from "../asset-types/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { Press, useShell } from "../shell/ui";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { type PurchaseLeave, PurchasePage } from "./PurchasePage.tsx";
import {
  PurchaseCodeLine,
  PurchaseStatus,
  PurchaseWords,
} from "./PurchaseParts.tsx";
import { waitsForYou } from "./purchase-look.ts";

export type PurchaseOpened = {
  kind: "request" | "order" | "allocation";
  id: string;
};

/** The site's requests or orders, what waits for this person first. */
export function PurchaseList({
  leave,
  siteName,
  rows,
  orders,
  showOrders,
  picked,
  room,
  onPick,
  onCombine,
  onNew,
  onReceive,
  onOpen,
  onPrevious,
  onNext,
}: {
  leave: PurchaseLeave;
  siteName: string;
  rows: readonly PurchaseRequestRecord[];
  orders: boolean;
  showOrders: (orders: boolean) => void;
  /** Requests chosen to be ordered together. */
  picked: readonly string[];
  room: number;
  /** Null when this person can't prepare orders: nothing to choose. */
  onPick: ((id: string) => void) | null;
  onCombine: () => void;
  onNew: (() => void) | null;
  onReceive: (() => void) | null;
  onOpen: (opened: PurchaseOpened) => void;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const split = orders ? allocatedPurchaseRows(rows) : [];
  const listed = rows.flatMap((row) => {
    const shown = orders ? row.order : row;
    // A request with its order made has nothing left to decide itself.
    const waits = waitsForYou(row) && Boolean(row.order) === orders;
    return shown ? [{ row, shown, waits }] : [];
  });
  const combining = !orders && onPick !== null && picked.length > 0;
  const units = rows
    .filter((row) => picked.includes(row.id))
    .reduce((sum, row) => sum + (row.allocation_remaining ?? 0), 0);
  const line = ({ row, shown }: (typeof listed)[number]) => (
    <PurchaseRow
      key={shown.id}
      title={orders ? row.vendor_name : row.part_name}
      code={shown.code}
      siteName={siteName}
      status={shown.status}
      amount={vendorMoney(shown.terms.total_cost, shown.terms.currency)}
      detail={
        orders
          ? purchaseQueueDetail({
              partName: row.part_name,
              quantity: shown.terms.stock_units,
              unit: row.part_unit,
            })
          : [
              row.vendor_name,
              [shown.terms.stock_units, row.part_unit]
                .filter(Boolean)
                .join(" "),
            ].join(" · ")
      }
      beside={
        !orders && onPick && (row.allocation_remaining ?? 0) > 0 ? (
          <PurchasePick
            part={row.part_name}
            chosen={picked.includes(row.id)}
            onPress={() => onPick(row.id)}
          />
        ) : undefined
      }
      onPress={() =>
        onOpen({ kind: orders ? "order" : "request", id: shown.id })
      }
    />
  );
  const waiting = listed.filter(({ waits }) => waits);
  const rest = listed.filter(({ waits }) => !waits);
  // The list doesn't say who decides a split order, so while one is pending
  // nobody knows how many wait for this person.
  const counted = !split.some((order) => order.status === "pending");
  return (
    <PurchasePage
      leave={leave}
      name={w.title}
      site={siteName}
      room={room}
      actions={
        combining
          ? [
              {
                id: "combine",
                label: `${w.combine} · ${picked.length} · ${units} ${w.stockUnits}`,
                filled: true,
                onPress: onCombine,
              },
            ]
          : []
      }
    >
      <Segments
        label={w.title}
        stackLarge
        choices={[
          { value: "requests", label: w.requests },
          { value: "orders", label: w.orders },
        ]}
        value={orders ? "orders" : "requests"}
        onChange={(view) => showOrders(view === "orders")}
      />
      {onReceive ? (
        <ActionButton
          size="list"
          label={receivingCopy.open}
          onPress={onReceive}
        />
      ) : null}
      {onNew ? (
        <ActionButton
          size="list"
          tone={combining ? "secondary" : "primary"}
          icon="plus"
          label={w.newRequest}
          onPress={onNew}
        />
      ) : null}
      {waiting.length > 0 ? (
        <Section
          flush
          title={t("mobile.purchases.waiting")}
          count={counted ? waiting.length : undefined}
        >
          {waiting.map(line)}
        </Section>
      ) : null}
      {split.length + rest.length > 0 ? (
        <Section flush>
          {split.map((order) => (
            <PurchaseRow
              key={order.id}
              title={order.vendor_name}
              code={order.code}
              siteName={siteName}
              status={order.status}
              amount={vendorMoney(order.total_cost, order.currency)}
              detail={purchaseQueueDetail({
                partName: order.first_part_name,
                quantity: order.first_quantity,
                unit: order.first_part_unit,
                lineCount: order.line_count,
              })}
              onPress={() => onOpen({ kind: "allocation", id: order.id })}
            />
          ))}
          {rest.map(line)}
        </Section>
      ) : waiting.length === 0 ? (
        <Panel>
          <PanelRow>
            <PurchaseWords>
              {orders
                ? t("mobile.purchases.noOrders")
                : t("mobile.purchases.noRequests")}
            </PurchaseWords>
          </PanelRow>
        </Panel>
      ) : null}
      {onPrevious ? (
        <ActionButton
          size="list"
          tone="secondary"
          label={t("mobile.documents.DocumentViewer.DocumentViewer.label.4")}
          onPress={onPrevious}
        />
      ) : null}
      {onNext ? (
        <ActionButton
          size="list"
          tone="secondary"
          label={t("mobile.documents.DocumentViewer.DocumentViewer.label.5")}
          onPress={onNext}
        />
      ) : null}
    </PurchasePage>
  );
}

/** A request by its part, or an order by its vendor, with its total. */
function PurchaseRow({
  title,
  code,
  siteName,
  status,
  amount,
  detail,
  beside,
  onPress,
}: {
  title: string;
  code: string | undefined;
  siteName: string;
  status: PurchaseRequestRecord["status"] | "dispatched";
  amount: string;
  detail: string;
  beside?: ReactNode;
  onPress: () => void;
}) {
  const place = [code, siteName].filter(Boolean);
  return (
    <ListRow
      title={title}
      titleLines={2}
      figure={amount}
      beside={beside}
      under={<PurchaseCodeLine text={place.join(" · ")} code={code} />}
      state={<PurchaseStatus size="row" status={status} />}
      label={spokenParts(
        [title, ...place, amount, String(w[status]), ...detail.split(" · ")]
          .filter((part) => part !== undefined)
          .filter(Boolean),
      )}
      onPress={onPress}
    >
      {detail ? <PurchaseWords>{detail}</PurchaseWords> : null}
    </ListRow>
  );
}

/** Chooses a request to be ordered with others; its row opens it. */
function PurchasePick({
  part,
  chosen,
  onPress,
}: {
  part: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press
      label={part}
      role="checkbox"
      state={{ checked: chosen }}
      onPress={onPress}
      style={styles.pick}
    >
      <View
        style={[
          styles.tick,
          { borderColor: chosen ? colors.link : colors.controlLine },
        ]}
      >
        {chosen ? (
          <Icon name="check" size={iconSize.compact} color={colors.link} />
        ) : null}
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  pick: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 48,
    minHeight: 48,
    margin: -spacing.unit,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
