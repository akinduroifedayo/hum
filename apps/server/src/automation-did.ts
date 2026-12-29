import { t } from "@hum/i18n/server";
import type { RuleAction } from "@hum/session";
import { notAvailable } from "./audit-columns.ts";

/**
 * What each action of an automation rule did, in words: read before
 * `by rule “…”` in Activity and the audit trail, and alone in the rule's own
 * list of runs. `did` is what the action answered (`TakeAction`).
 */
const DID: Record<RuleAction["kind"], (did: { kind: string }) => string> = {
  notify: () => t("server.automationRules.did.notify"),
  suggest_purchase: () => t("server.automationRules.did.suggestPurchase"),
};

const isDid = (value: unknown): value is { kind: string } =>
  typeof (value as { kind?: unknown } | null)?.kind === "string";

/** A run's `did`, each thing said once, in the order the actions ran. */
export function didText(did: unknown): string {
  const done = (Array.isArray(did) ? did : [])
    .filter(isDid)
    .map((one) =>
      Object.hasOwn(DID, one.kind)
        ? DID[one.kind as RuleAction["kind"]](one)
        : notAvailable(),
    );
  return [...new Set(done)].join(", ");
}
