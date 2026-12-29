import { t } from "@hum/i18n/server";
import type { RuleAction } from "@hum/session";
import { notAvailable } from "./audit-columns.ts";

type Kind = RuleAction["kind"];
interface Did {
  kind: string;
  /** Of raising a work order. */
  did?: unknown;
  why?: unknown;
}

/**
 * What each action of an automation rule did, in words, for the rule's own
 * list of runs. `did` is what the action answered (`TakeAction`).
 */
const DID: Record<Kind, (did: Did) => string> = {
  notify: () => t("server.automationRules.did.notify"),
  fill_lead: () => t("server.automationRules.did.lead"),
  fill_crew: () => t("server.automationRules.did.crew"),
  fill_sub_type: () => t("server.automationRules.did.subType"),
  apply_readiness: () => t("server.automationRules.did.readiness"),
  apply_checklist: () => t("server.automationRules.did.checklist"),
  raise_work_order: ({ did }) =>
    did === "matched_again"
      ? t("server.automationRules.did.matchedAgain")
      : t("server.automationRules.did.raised"),
  suggest_purchase: () => t("server.automationRules.did.suggestPurchase"),
};

const isDid = (value: unknown): value is Did =>
  typeof (value as { kind?: unknown } | null)?.kind === "string";

/** A run's `did`, each thing said once, in the order the actions ran, without what came to nothing. */
export function didText(did: unknown): string {
  const done = (Array.isArray(did) ? did : [])
    .filter(isDid)
    .filter((one) => one.did !== "nothing")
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
const SAID_BY_RUN: readonly string[] = [
  "notify",
  "suggest_purchase",
] satisfies Kind[];

/** Whether the run in audit entry `e` did one of them, or had no asset to raise work on. */
export const RUN_SAYS_SQL = `EXISTS (
  SELECT 1 FROM jsonb_array_elements(e.after_value -> 'did') AS did
  WHERE did ->> 'kind' IN (${SAID_BY_RUN.map((kind) => `'${kind}'`).join(", ")})
     OR did ->> 'why' = 'no_asset')`;

/** What the record's own entries don't say of a run of `rule`. */
export function runText(did: unknown, rule: string): string {
  const all = (Array.isArray(did) ? did : []).filter(isDid);
  const done = didText(all.filter((one) => SAID_BY_RUN.includes(one.kind)));
  return [
    done && t("server.audit.byRule", { did: done, rule }),
    all.some(({ why }) => why === "no_asset") &&
      t("server.audit.ruleAction.noAsset"),
  ]
    .filter(Boolean)
    .join(". ");
}
