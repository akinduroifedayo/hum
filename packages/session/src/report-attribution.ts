import { t } from "@hum/i18n/session";
import {
  loggedTime,
  type ReportAnswer,
  type ReportLabour,
  type ReportOrder,
} from "./report-relationships.ts";

/** Who gets credit for a work order several people share. */
export const creditMethods = ["lead", "assigned", "logged", "hours"] as const;
export type CreditMethod = (typeof creditMethods)[number];

export const creditMethodText = (method: CreditMethod): string =>
  ({
    lead: t("session.report.credit.lead"),
    assigned: t("session.report.credit.assigned"),
    logged: t("session.report.credit.logged"),
    hours: t("session.report.credit.hours"),
  })[method];

/** Why the uncredited work orders have nobody to credit. */
export const uncreditedText = (method: CreditMethod): string =>
  ({
    lead: t("session.report.uncredited.lead"),
    assigned: t("session.report.uncredited.assigned"),
    logged: t("session.report.uncredited.time"),
    hours: t("session.report.uncredited.time"),
  })[method];

export interface PersonCredit {
  person_id: string;
  /** Work orders, or shares of them by hours. Not rounded. */
  credit: number;
  work_orders: string[];
}

export interface WorkCredit {
  method: CreditMethod;
  /** Each work order once, however many people share it. */
  work_orders: number;
  credited: number;
  /** Work orders with nobody to credit, kept apart until a record says who. */
  uncredited: string[];
  /** Work orders with a timer still running, whose shares can change. */
  running: string[];
  /** Whether people's credits can add up to more than `credited`. */
  overlaps: boolean;
  /** Most credit first. */
  people: PersonCredit[];
}

type Shares = ReadonlyMap<string, number>;

const whole = (people: Iterable<string>): Shares =>
  new Map([...people].map((person) => [person, 1]));

const sharesOf: Record<
  CreditMethod,
  (order: ReportOrder, logged: Shares) => Shares
> = {
  lead: ({ lead_id }) => whole(lead_id === null ? [] : [lead_id]),
  assigned: ({ assigned_ids }) => whole(assigned_ids),
  logged: (_, logged) => whole(logged.keys()),
  hours: (_, logged) => {
    const total = [...logged.values()].reduce((sum, ms) => sum + ms, 0);
    return new Map([...logged].map(([person, ms]) => [person, ms / total]));
  },
};

/** Credits the work orders from their records now, so a correction moves it. */
export function creditWork(
  orders: readonly ReportOrder[],
  labour: readonly ReportLabour[],
  method: CreditMethod,
): WorkCredit {
  const logged = loggedTime(labour);
  const timers = new Set(
    labour
      .filter((entry) => entry.ms === null)
      .map((entry) => entry.work_order_id),
  );
  const people = new Map<string, PersonCredit>();
  const uncredited: string[] = [];
  for (const order of orders) {
    const shares = sharesOf[method](order, logged.get(order.id) ?? new Map());
    if (shares.size === 0) uncredited.push(order.id);
    for (const [person_id, share] of shares) {
      const person = people.get(person_id) ?? {
        person_id,
        credit: 0,
        work_orders: [],
      };
      person.credit += share;
      person.work_orders.push(order.id);
      people.set(person_id, person);
    }
  }
  return {
    method,
    work_orders: orders.length,
    credited: orders.length - uncredited.length,
    uncredited,
    running: orders
      .filter((order) => timers.has(order.id))
      .map((order) => order.id),
    overlaps: method === "assigned" || method === "logged",
    people: [...people.values()].sort(
      (a, b) => b.credit - a.credit || a.person_id.localeCompare(b.person_id),
    ),
  };
}

/**
 * Credits a report's work orders. Credit by time covers the same work orders
 * and labour as its hours, so a route's time, which stays with its location,
 * earns nothing in a report on some of its assets.
 */
export const creditReport = (
  { work_orders, time }: Extract<ReportAnswer, { state: "available" }>,
  method: CreditMethod,
): WorkCredit =>
  creditWork(
    method === "logged" || method === "hours" ? time.work_orders : work_orders,
    time.labour,
    method,
  );
