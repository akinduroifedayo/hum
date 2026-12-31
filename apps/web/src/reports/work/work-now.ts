import { t } from "@hum/i18n/session";
import {
  type BacklogChoice,
  type BacklogFilters,
  backlogReportCopy,
  type WorkOrderStatus,
} from "@hum/session";
import { unfinishedStatuses } from "@hum/session/work-movement";
import type { WorkNowKind } from "@hum/session/work-report-words";
import type { CarriedRecord } from "../../work-orders-model.ts";

/** Work orders opened on exactly the ones a figure counted. */
export interface WorkNowQueue {
  statuses: readonly WorkOrderStatus[];
  late: boolean;
  priorities: readonly number[];
  /** The report's own asset, location and person, as the list names them. */
  carried: readonly CarriedRecord[];
}

const STATUSES: Record<
  Exclude<WorkNowKind, "backlog">,
  readonly WorkOrderStatus[]
> = {
  unfinished: unfinishedStatuses,
  // Late work is unfinished work past its finish time, as Hum counts it.
  overdue: unfinishedStatuses,
  on_hold: ["on_hold"],
  awaiting_sign_off: ["complete"],
};

const CARRIED = ["asset", "location", "assignee"] as const;

/** A record's name, with its code or where it is when another reads the same. */
function nameOf(choices: readonly BacklogChoice[], id: string): string | null {
  const choice = choices.find((each) => each.id === id);
  if (!choice) return null;
  const ways = [
    ({ name }: BacklogChoice) => name,
    ({ code, name }: BacklogChoice) => (code ? `${code} ${name}` : name),
    ({ detail, name }: BacklogChoice) => detail ?? name,
  ];
  const alone = ways.find((say) =>
    choices.every((each) => each.id === id || say(each) !== say(choice)),
  );
  return (alone ?? ways[1])?.(choice) ?? choice.name;
}

/** What `Right now` opens in Work orders, under the report's own filters. */
export function workNowQueue(
  what: Exclude<WorkNowKind, "backlog">,
  filters: BacklogFilters,
  choices: Record<CarriedRecord["field"], readonly BacklogChoice[]>,
): WorkNowQueue {
  const { priority } = filters;
  return {
    statuses: STATUSES[what],
    late: what === "overdue",
    priorities: priority === null ? [] : [Number(priority)],
    carried: CARRIED.flatMap((field) => {
      const id = filters[field];
      if (id === null) return [];
      // One Hum can't name still shows as something to take out.
      const value =
        nameOf(choices[field], id) ?? t("session.work-report.notKnown");
      const label = backlogReportCopy.fields[field];
      return [
        {
          field,
          id,
          // A box holds one line with single spaces.
          text: t("session.report.filter.is", { field: label, values: value })
            .replace(/\s+/g, " ")
            .trim(),
        },
      ];
    }),
  };
}
