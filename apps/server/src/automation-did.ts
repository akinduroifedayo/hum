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
type Kind = RuleAction["kind"];
interface Did {
  kind: string;
  /** Of raising a work order. */
  did?: unknown;
  why?: unknown;
  /** Of calling a webhook. */
  webhook?: unknown;
  skipped?: unknown;
}

/**
 * What each action of an automation rule did, in words, for the rule's own
 * list of runs. `did` is what the action answered (`TakeAction`).
 */
const DID: Record<Kind, (did: Did, names: DidNames) => string> = {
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
  webhook: (did, names) => {
    const name = names?.[String(did.webhook)];
    return name
      ? t("server.automationRules.did.call", { name })
      : t("server.automationRules.did.callUnnamed");
  },
};

/** A call that wasn't made, or whose outcome is unknown, as a sentence of its own. */
const NOT_CALLED = {
  paused: "server.automationRules.notCalled.paused",
  off: "server.automationRules.notCalled.off",
  removed: "server.automationRules.notCalled.removed",
  no_access: "server.automationRules.notCalled.noAccess",
  workspace: "server.automationRules.notCalled.workspace",
  no_secret: "server.automationRules.notCalled.noSecret",
  secret_unavailable: "server.automationRules.notCalled.secretUnavailable",
  changed: "server.automationRules.notCalled.changed",
  unconfirmed: "server.automationRules.callUnconfirmedAtStop",
  restore: "server.automationRules.callNotRetried",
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
  if (why === "unconfirmed")
    return t("server.automationRules.callUnconfirmedAtStop.unnamed");
  return why === "restore"
    ? t("server.automationRules.callNotRetried.unnamed")
    : t("server.automationRules.notCalled.unnamed");
}

/** What `after` says that `before` didn't: all of a run's `did`, or only what a correction changed. */
export function newlyDid(before: unknown, after: unknown): Did[] {
  const said = listOf(before);
  return listOf(after).filter(
    (one) => !said.some((was) => isDeepStrictEqual(was, one)),
  );
}

/** A run's `did`, each thing said once, in the order the actions ran: what was done, and a sentence for each call that wasn't made or whose outcome is unknown. It leaves out what came to nothing. */
export function didParts(
  did: unknown,
  names: DidNames,
): { done: string; notCalled: string[] } {
  const all = listOf(did);
  const done = all
    .filter((one) => !wasSkipped(one) && one.did !== "nothing")
    .map((one) =>
      Object.hasOwn(DID, one.kind)
        ? DID[one.kind as Kind](one, names)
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

/**
 * The actions that change nothing on the record they ran for, so the run is
 * their only entry in its Activity and the audit trail, read before
 * `by rule “…”`. What any other action changed is an entry of its own there.
 */
const SAID_BY_RUN: readonly string[] = [
  "notify",
  "suggest_purchase",
  "webhook",
] satisfies Kind[];

/** Whether the run in audit entry `e` did one of them, or had no asset to raise work on. */
export const RUN_SAYS_SQL = `EXISTS (
  SELECT 1 FROM jsonb_array_elements(e.after_value -> 'did') AS did
  WHERE did ->> 'kind' IN (${SAID_BY_RUN.map((kind) => `'${kind}'`).join(", ")})
     OR did ->> 'why' = 'no_asset')`;

/** What the record's own entries don't say of a run of `rule`, or of what a correction to it changed. */
export function runText(
  before: unknown,
  after: unknown,
  rule: string,
  names: DidNames,
): string {
  const all = newlyDid(before, after);
  const { done, notCalled } = didParts(
    all.filter((one) => SAID_BY_RUN.includes(one.kind)),
    names,
  );
  return oneLine(done && t("server.audit.byRule", { did: done, rule }), [
    ...(all.some(({ why }) => why === "no_asset")
      ? [t("server.audit.ruleAction.noAsset")]
      : []),
    ...notCalled,
  ]);
}
