import { isDeepStrictEqual } from "node:util";
import { t } from "@hum/i18n/server";
import {
  type RuleAction,
  type RuleCallSkip,
  ruleCallSkips,
} from "@hum/session";
import { notAvailable } from "./audit-columns.ts";

/** A site's webhooks by id, or null for a reader who may not know them. */
export type DidNames = Record<string, string> | null;
type Did = { kind: string; webhook?: unknown; skipped?: unknown };

/**
 * What each action of an automation rule did, in words: read before
 * `by rule “…”` in Activity and the audit trail, and alone in the rule's own
 * list of runs. `did` is what the action answered (`TakeAction`).
 */
const DID: Record<RuleAction["kind"], (did: Did, names: DidNames) => string> = {
  notify: () => t("server.automationRules.did.notify"),
  webhook: (did, names) => {
    const name = names?.[String(did.webhook)];
    return name
      ? t("server.automationRules.did.call", { name })
      : t("server.automationRules.did.callUnnamed");
  },
};

/** A call that wasn't made, or that a restore ended, as a sentence of its own. */
const NOT_CALLED = {
  paused: "server.automationRules.notCalled.paused",
  off: "server.automationRules.notCalled.off",
  removed: "server.automationRules.notCalled.removed",
  no_access: "server.automationRules.notCalled.noAccess",
  workspace: "server.automationRules.notCalled.workspace",
  no_secret: "server.automationRules.notCalled.noSecret",
  secret_unavailable: "server.automationRules.notCalled.secretUnavailable",
  changed: "server.automationRules.notCalled.changed",
  restore: "server.automationRules.callUnconfirmed",
} as const satisfies Record<RuleCallSkip, string>;

const isDid = (value: unknown): value is Did =>
  typeof (value as { kind?: unknown } | null)?.kind === "string";
const listOf = (did: unknown) => (Array.isArray(did) ? did : []).filter(isDid);
const wasSkipped = ({ kind, skipped }: Did) =>
  kind === "webhook" && typeof skipped === "string";

function notCalledText({ webhook, skipped }: Did, names: DidNames): string {
  const name = names?.[String(webhook)];
  const why = ruleCallSkips.find((reason) => reason === skipped);
  if (name && why) return t(NOT_CALLED[why], { name });
  return why === "restore"
    ? t("server.automationRules.callUnconfirmed.unnamed")
    : t("server.automationRules.notCalled.unnamed");
}

/** What `after` says that `before` didn't: all of a run's `did`, or only what a correction changed. */
export function newlyDid(before: unknown, after: unknown): Did[] {
  const said = listOf(before);
  return listOf(after).filter(
    (one) => !said.some((was) => isDeepStrictEqual(was, one)),
  );
}

/** A run's `did`, each thing said once, in the order the actions ran: what was done, and a sentence for each call that wasn't made or that a restore ended. */
export function didParts(
  did: unknown,
  names: DidNames,
): { done: string; notCalled: string[] } {
  const all = listOf(did);
  const done = all
    .filter((one) => !wasSkipped(one))
    .map((one) =>
      Object.hasOwn(DID, one.kind)
        ? DID[one.kind as RuleAction["kind"]](one, names)
        : notAvailable(),
    );
  const notCalled = all
    .filter(wasSkipped)
    .map((one) => notCalledText(one, names));
  return {
    done: [...new Set(done)].join(", "),
    notCalled: [...new Set(notCalled)],
  };
}

/** What was done, then the sentences that say what wasn't. */
export const oneLine = (done: string, notCalled: readonly string[]): string =>
  notCalled.length > 0
    ? [...(done ? [`${done}.`] : []), ...notCalled].join(" ")
    : done;

/** A run's `did` on one line. */
export function didText(did: unknown, names: DidNames): string {
  const { done, notCalled } = didParts(did, names);
  return oneLine(done, notCalled);
}
