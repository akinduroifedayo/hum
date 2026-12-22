import { t } from "@hum/i18n/mobile";
import {
  type CrewRow,
  dayLabel,
  type NextDelivery,
  readinessCheckLabels,
  type ShortageOrder,
  type ShortageRow,
  type ShortageTarget,
  type ShortageView,
} from "@hum/session";
import { codeOf } from "../work-orders/model.ts";

export interface StoreRow {
  key: string;
  code: string;
  title: string;
  facts: string[];
  /** What the row opens, when this person may open it. */
  target: ShortageTarget | null;
}

export interface StoreGroup {
  id: "stockouts" | "low" | "short" | "kits" | "receipts";
  title: string;
  urgent: boolean;
  rows: StoreRow[];
}

const present = (parts: (string | null | false)[]) =>
  parts.filter((part): part is string => Boolean(part));

function deliveryText(delivery: NextDelivery): string | null {
  switch (delivery.state) {
    case "expected":
      return t("mobile.home.m5.stores.due", { day: dayLabel(delivery.on) });
    case "unknown":
      return t("mobile.home.m5.stores.undated");
    case "none":
      return t("mobile.home.m5.stores.notOrdered");
    case "withheld":
      return null;
  }
}

const stockRow = (row: ShortageRow): StoreRow => ({
  key: row.key,
  code: row.part.code,
  title: row.part.name,
  facts: present([
    row.storeroom?.name ?? null,
    [
      t("mobile.home.m5.stores.available", {
        amount: row.available,
        unit: row.part.stock_unit,
      }),
      row.minimum === null
        ? null
        : t("mobile.home.m5.stores.minimum", { amount: row.minimum }),
    ]
      .filter(Boolean)
      .join(", "),
    row.jobs_today > 0 &&
      t("mobile.home.m5.stores.today", { count: row.jobs_today }),
    deliveryText(row.delivery),
  ]),
  target: null,
});

const receiptRow = (order: ShortageOrder): StoreRow => ({
  key: order.id,
  code: order.code,
  title: order.vendor,
  facts: [
    order.expected_date === null
      ? t("mobile.home.m5.stores.undated")
      : t("mobile.home.m5.stores.due", { day: dayLabel(order.expected_date) }),
  ],
  target: { kind: "receipt", order_id: order.id },
});

/** Shortages first, then what to pick and what to receive. */
export function storeGroups(
  view: ShortageView,
  canOpen: (target: ShortageTarget) => boolean,
): StoreGroup[] {
  const groups: StoreGroup[] = [
    {
      id: "stockouts",
      title: t("mobile.home.m5.stores.stockouts"),
      urgent: true,
      rows: view.stockouts.map(stockRow),
    },
    {
      id: "low",
      title: t("mobile.home.m5.stores.low"),
      urgent: true,
      rows: view.low_stock.map(stockRow),
    },
    {
      id: "short",
      title: t("mobile.home.m5.stores.short"),
      urgent: true,
      rows: view.job_short.map(stockRow),
    },
    {
      id: "kits",
      title: t("mobile.home.m5.stores.kits"),
      urgent: false,
      rows: view.kits.map((kit) => ({
        key: kit.work_order_id,
        code: codeOf(kit),
        title: kit.title,
        facts: present([
          t("mobile.home.m5.stores.lines", { count: kit.lines }),
          kit.short > 0 &&
            t("mobile.home.m5.stores.lineShort", { count: kit.short }),
        ]),
        target: { kind: "pick_list", work_order_id: kit.work_order_id },
      })),
    },
    {
      id: "receipts",
      title: t("mobile.home.m5.stores.receipts"),
      urgent: false,
      rows: [
        ...(view.receipts?.due ?? []),
        ...(view.receipts?.undated ?? []),
      ].map(receiptRow),
    },
  ];
  return groups
    .filter(({ rows }) => rows.length > 0)
    .map((group) => ({
      ...group,
      rows: group.rows.map((row) => ({
        ...row,
        target: row.target && canOpen(row.target) ? row.target : null,
      })),
    }));
}

function reasonText(
  reason: CrewRow["reasons"][number],
  order: CrewRow["order"],
): string {
  switch (reason) {
    case "on_hold":
      return present([
        t("mobile.home.m5.blocked.onHold"),
        order.hold?.reason ?? null,
      ]).join(": ");
    case "not_ready":
      return t("mobile.home.m5.blocked.notReady", {
        checks: order.unmet
          .map((check) => readinessCheckLabels[check])
          .join(", "),
      });
    case "late":
      return t("mobile.home.m5.blocked.late");
    case "complete":
      return t("mobile.home.m5.blocked.complete");
  }
}

/** Why a job is stuck, in the words its record uses. */
export const blockedText = ({ order, reasons }: CrewRow): string =>
  reasons.map((reason) => reasonText(reason, order)).join(" · ");
