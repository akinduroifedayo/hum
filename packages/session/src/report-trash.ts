import { isObject } from "./parse.ts";
import type { ReportDefinition } from "./report-builder.ts";
import {
  exactly,
  listOf,
  nameOf,
  oneOf,
  ReportProblem,
  revisionOf,
  timeOf,
  unique,
  uuidOf,
} from "./report-parse.ts";

export const REPORT_TRASH_DAYS = 30;

/** What can depend on a report. A server lists only the kinds it has a source for. */
const dependentKinds = ["link", "pin", "schedule"] as const;
export type ReportDependentKind = (typeof dependentKinds)[number];

const dependentActions = ["leave", "replace", "copy", "remove"] as const;
export type ReportDependentAction = (typeof dependentActions)[number];

/** Something that stops working without the report. A `link` is a whole linking report. */
export interface ReportDependent {
  readonly kind: ReportDependentKind;
  readonly id: string;
  readonly name: string;
  /** A pin's own revision, to send back when copying or replacing it. */
  readonly revision?: number;
  /** What this person may do about it now. */
  readonly actions: readonly ReportDependentAction[];
}

interface ChoiceOf<K extends ReportDependentKind> {
  readonly kind: K;
  readonly id: string;
}
type Unpinned = Exclude<ReportDependentKind, "pin">;

interface PinChoice extends ChoiceOf<"pin"> {
  readonly revision: number;
}

/**
 * Changes a pin in its place on Home, only if it is still as the preview
 * showed it. A copy is a widget with the name as its title.
 */
export type ReportPinChange =
  | (PinChoice & {
      readonly action: "replace";
      readonly report: string;
      readonly chart: string;
    })
  | (PinChoice & { readonly action: "copy"; readonly name: string });

/** What to do about one dependent. Links whose copies share a name share the copy. */
export type ReportDependentChoice =
  | (ChoiceOf<ReportDependentKind> & { readonly action: "leave" | "remove" })
  | (ChoiceOf<Unpinned> & {
      readonly action: "replace";
      readonly report: string;
    })
  | (ChoiceOf<Unpinned> & { readonly action: "copy"; readonly name: string })
  | ReportPinChange;

/** What deleting this revision affects, of what the person may see. */
export interface ReportDeletion {
  revision: number;
  dependents: ReportDependent[];
}

/** Confirms a deletion as shown, with a choice for every dependent. */
export interface TrashReport {
  revision: number;
  choices: readonly ReportDependentChoice[];
}

export interface TrashedReport {
  id: string;
  name: string;
  deleted_at: string;
  /** When it can no longer be restored. */
  expires_at: string;
}

const dependentKey = ({ kind, id }: Pick<ReportDependent, "kind" | "id">) =>
  `${kind}:${id}`;

/** Whether the choices are for exactly these dependents. */
export function choicesCover(
  dependents: readonly ReportDependent[],
  choices: readonly ReportDependentChoice[],
): boolean {
  const chosen = new Set(choices.map(dependentKey));
  return (
    chosen.size === dependents.length &&
    dependents.every((each) => chosen.has(dependentKey(each)))
  );
}

/** Whether each choice is one its dependent offers. */
export const choicesAllowed = (
  dependents: readonly ReportDependent[],
  choices: readonly ReportDependentChoice[],
): boolean =>
  choices.every((choice) =>
    dependents
      .find((each) => dependentKey(each) === dependentKey(choice))
      ?.actions.includes(choice.action),
  );

/** Points every link to one report at another, or drops them with null. */
export function redirectReportLinks(
  definition: ReportDefinition,
  from: string,
  to: string | null,
): ReportDefinition {
  const { pages } = definition;
  if (!pages) return definition;
  return {
    ...definition,
    pages: {
      ...pages,
      links: pages.links.flatMap((link) => {
        if (link.report !== from) return [link];
        return to === null ? [] : [{ ...link, report: to }];
      }),
    },
  };
}

function choiceOf(value: unknown): ReportDependentChoice {
  if (!isObject(value)) throw new ReportProblem("choices");
  const kind = oneOf(value.kind, dependentKinds, "choices");
  const id = uuidOf(value.id, "choices");
  const action = oneOf(value.action, dependentActions, "choices");
  switch (action) {
    case "replace": {
      if (kind === "pin") {
        const given = exactly(
          value,
          ["kind", "id", "action", "revision", "report", "chart"],
          "choices",
        );
        return {
          kind,
          id,
          action,
          revision: revisionOf(given.revision),
          report: uuidOf(given.report, "choices"),
          chart: uuidOf(given.chart, "choices"),
        };
      }
      const { report } = exactly(
        value,
        ["kind", "id", "action", "report"],
        "choices",
      );
      return { kind, id, action, report: uuidOf(report, "choices") };
    }
    case "copy": {
      if (kind === "pin") {
        const given = exactly(
          value,
          ["kind", "id", "action", "revision", "name"],
          "choices",
        );
        return {
          kind,
          id,
          action,
          revision: revisionOf(given.revision),
          name: nameOf(given.name, "name"),
        };
      }
      const { name } = exactly(
        value,
        ["kind", "id", "action", "name"],
        "choices",
      );
      return { kind, id, action, name: nameOf(name, "name") };
    }
    default:
      exactly(value, ["kind", "id", "action"], "choices");
      return { kind, id, action };
  }
}

export function parseTrashReport(body: unknown): TrashReport {
  const given = exactly(body, ["revision", "choices"], "choices");
  return {
    revision: revisionOf(given.revision),
    choices: unique(
      listOf(given.choices, choiceOf, "choices"),
      dependentKey,
      "choices",
    ),
  };
}

export function parseReportDeletion(body: unknown): ReportDeletion {
  const given = exactly(body, ["revision", "dependents"], "choices");
  return {
    revision: revisionOf(given.revision),
    dependents: unique(
      listOf(
        given.dependents,
        (each): ReportDependent => {
          const pinned = isObject(each) && each.kind === "pin";
          const dependent = exactly(
            each,
            [
              "kind",
              "id",
              "name",
              "actions",
              ...(pinned ? (["revision"] as const) : []),
            ],
            "choices",
          );
          return {
            kind: oneOf(dependent.kind, dependentKinds, "choices"),
            id: uuidOf(dependent.id, "id"),
            name: nameOf(dependent.name, "name"),
            ...(pinned && { revision: revisionOf(dependent.revision) }),
            actions: listOf(
              dependent.actions,
              (action) => oneOf(action, dependentActions, "choices"),
              "choices",
            ),
          };
        },
        "choices",
      ),
      dependentKey,
      "choices",
    ),
  };
}

export function parseTrashedReport(value: unknown): TrashedReport {
  const given = exactly(
    value,
    ["id", "name", "deleted_at", "expires_at"],
    "definition",
  );
  return {
    id: uuidOf(given.id, "id"),
    name: nameOf(given.name, "name"),
    deleted_at: timeOf(given.deleted_at, "trashed.deleted_at"),
    expires_at: timeOf(given.expires_at, "trashed.expires_at"),
  };
}

export const parseTrashedReports = (body: unknown): TrashedReport[] =>
  unique(
    listOf(
      exactly(body, ["trashed"], "definition").trashed,
      parseTrashedReport,
      "definition",
    ),
    ({ id }) => id,
    "definition",
  );
