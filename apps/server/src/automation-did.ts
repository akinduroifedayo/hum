import { t } from "@hum/i18n/server";
import type { RuleAction } from "@hum/session";
import { notAvailable } from "./audit-columns.ts";

type Kind = RuleAction["kind"];

/**
 * What each action of an automation rule did, in words, for the rule's own
 * list of runs. `did` is what the action answered (`TakeAction`).
 */
const DID: Record<Kind, (did: { kind: string }) => string> = {
  notify: () => t("server.automationRules.did.notify"),
  fill_lead: () => t("server.automationRules.did.lead"),
  fill_crew: () => t("server.automationRules.did.crew"),
  fill_sub_type: () => t("server.automationRules.did.subType"),
  apply_readiness: () => t("server.automationRules.did.readiness"),
  apply_checklist: () => t("server.automationRules.did.checklist"),
};

const isDid = (value: unknown): value is { kind: string } =>
  typeof (value as { kind?: unknown } | null)?.kind === "string";

/** A run's `did`, each thing said once, in the order the actions ran. */
export function didText(did: unknown): string {
  const done = (Array.isArray(did) ? did : [])
    .filter(isDid)
    .map((one) =>
      Object.hasOwn(DID, one.kind)
        ? DID[one.kind as Kind](one)
        : notAvailable(),
    );
  return [...new Set(done)].join(", ");
}

/**
 * The actions that change nothing on the record they ran for, so the run is
 * their only entry in its Activity and the audit trail, read before
 * `by rule “…”`. What any other action changed is an entry of its own there.
 */
const SAID_BY_RUN: readonly string[] = ["notify"] satisfies Kind[];

/** Whether the run in audit entry `e` did one of them. */
export const RUN_SAYS_SQL = `EXISTS (
  SELECT 1 FROM jsonb_array_elements(e.after_value -> 'did') AS did
  WHERE did ->> 'kind' IN (${SAID_BY_RUN.map((kind) => `'${kind}'`).join(", ")}))`;

/** `didText`, of only what the record's own entries don't say. */
export const runText = (did: unknown): string =>
  didText(
    (Array.isArray(did) ? did : [])
      .filter(isDid)
      .filter((one) => SAID_BY_RUN.includes(one.kind)),
  );
