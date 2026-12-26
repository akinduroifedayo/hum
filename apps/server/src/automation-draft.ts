import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type AiFeature,
  type AutomationRuleInput,
  type AutomationRulesError,
  type RulePreviewView,
  readNewAutomationRule,
} from "@hum/session";
import type { AiGateway } from "./ai.ts";
import {
  openInRule,
  type RuleDraftFields,
  type RuleDraftRefusal,
  type RuleDraftUnsettled,
  readRuleDraftAnswer,
  readRuleRequest,
  ruleDraftPayload,
  settleRuleDraft,
} from "./automation-draft-answer.ts";
import type { createAutomationRulesService } from "./automation-rules.ts";

/**
 * Not in `aiFeatures` yet. Until it is, the gateway reads it as switched off,
 * so every request answers `ai_off` and nothing is sent.
 */
const FEATURE = "rule_drafts" as AiFeature;

const MAX_PROOF_CHARS = 100_000;

export type RuleDraftReply =
  | {
      kind: "draft";
      /** Goes back with the person's decision. It proves what was drafted, and for whom and where. */
      proof: string;
      /** Every value in it is Hum's draft, to be marked AI. */
      draft: RuleDraftFields;
      unsettled: RuleDraftUnsettled[];
      /** Null while the event, a condition or any of the words is unsettled: it would count too much. */
      preview: RulePreviewView | null;
    }
  | { kind: "declined"; reason: RuleDraftRefusal }
  | { kind: "none"; reason: "ai_off" | "unavailable" };

export type RuleDraftError =
  | AutomationRulesError
  | { error: "invalid"; field: "request" }
  /** Not a draft Hum made for this person at this site. */
  | { error: "draft_not_found" }
  /** The rule doesn't supply these yet; leftover words need another draft. */
  | { error: "draft_unsettled"; open: RuleDraftUnsettled[] };

/** What the person did with a draft, for the audit trail (AI rule 6). */
export type RuleDraftDecision = {
  /** One draft has one decision: the write that keeps it must refuse a second. */
  draft_id: string;
  drafted: RuleDraftFields;
  /** What the draft had left to the person, whatever they did about it. */
  unsettled: RuleDraftUnsettled[];
} & (
  | { decision: "rejected" }
  | {
      decision: "accepted" | "edited";
      /** What the person set or changed. Empty when accepted. */
      edited: (keyof AutomationRuleInput)[];
      /** For the rules service's `add`, which checks it again and saves it off. */
      rule: AutomationRuleInput & { id: string };
    }
);

interface Proof {
  id: string;
  person: string;
  site: string;
  draft: RuleDraftFields;
  unsettled: RuleDraftUnsettled[];
}

export function createRuleDraftProofs(key: Buffer = randomBytes(32)) {
  const sign = (body: string) =>
    createHmac("sha256", key)
      .update("hum-rule-draft:v1:")
      .update(body)
      .digest();
  return {
    seal(
      person: string,
      site: string,
      draft: RuleDraftFields,
      unsettled: RuleDraftUnsettled[],
    ): string {
      const proof: Proof = { id: randomUUID(), person, site, draft, unsettled };
      const body = Buffer.from(JSON.stringify(proof)).toString("base64url");
      return `${body}.${sign(body).toString("base64url")}`;
    },
    open(token: unknown, person: string, site: string): Proof | null {
      if (typeof token !== "string" || token.length > MAX_PROOF_CHARS)
        return null;
      const [, body, mac] =
        /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(token) ?? [];
      if (!body || !mac) return null;
      if (!timingSafeEqual(sign(body), Buffer.from(mac, "base64url")))
        return null;
      const proof: Proof = JSON.parse(
        Buffer.from(body, "base64url").toString("utf8"),
      );
      return proof.person === person && proof.site === site ? proof : null;
    },
  };
}

/**
 * Drafts an automation rule from a person's words (#1505, Automation rule 11).
 * It only proposes: it saves nothing and switches nothing on. Who may build
 * rules, what they can name and the site's AI switches are read before anything
 * is sent and again before the person sees a draft.
 */
export function createRuleDrafts({
  gateway,
  rules,
  proofs = createRuleDraftProofs(),
}: {
  gateway: AiGateway;
  rules: Pick<
    ReturnType<typeof createAutomationRulesService>,
    "list" | "preview"
  >;
  proofs?: ReturnType<typeof createRuleDraftProofs>;
}) {
  /** What the rule can name now, for someone who may build one here. */
  async function choicesFor(person: string, site: string) {
    const view = await rules.list(person, site);
    if ("error" in view) return view;
    return view.choices
      ? { choices: view.choices }
      : { error: "role_refused" as const };
  }

  return {
    async draft(
      person: string,
      site: string,
      words: unknown,
      signal?: AbortSignal,
    ): Promise<RuleDraftReply | RuleDraftError> {
      const before = await choicesFor(person, site);
      if ("error" in before) return before;
      if (!(await gateway.ready(site, FEATURE)))
        return { kind: "none", reason: "ai_off" };
      const read = readRuleRequest(words);
      if (!read) return { error: "invalid", field: "request" };
      if ("refused" in read) return { kind: "declined", reason: read.refused };
      const { request } = read;

      const sent = await gateway.send(
        site,
        FEATURE,
        ruleDraftPayload(request, before.choices),
        signal,
      );
      const now = await choicesFor(person, site);
      if ("error" in now) return now;
      if (!(await gateway.ready(site, FEATURE)))
        return { kind: "none", reason: "ai_off" };
      const answer =
        sent.sent && sent.status >= 200 && sent.status < 300
          ? readRuleDraftAnswer(sent.body)
          : null;
      if (answer?.outcome === "declined")
        return { kind: "declined", reason: answer.reason };
      const settled = answer && settleRuleDraft(request, answer, now.choices);
      if (!settled) return { kind: "none", reason: "unavailable" };

      const { draft, unsettled } = settled;
      const proof = proofs.seal(person, site, draft, unsettled);
      if (proof.length > MAX_PROOF_CHARS)
        return { kind: "none", reason: "unavailable" };
      const { event, conditions, actions } = draft;
      if (
        !event &&
        conditions.length === 0 &&
        actions.length === 0 &&
        !unsettled.some((u) => u.kind)
      )
        return { kind: "declined", reason: "not_a_rule" };
      const counts =
        event &&
        !unsettled.some((u) => /^(?:event|conditions|request)$/.test(u.field));
      const preview = counts
        ? await rules.preview(person, site, { event, conditions })
        : null;
      if (preview && "error" in preview) return preview;
      return {
        kind: "draft",
        proof,
        draft,
        unsettled,
        preview,
      };
    },

    /**
     * What the person decided about a draft. It writes nothing: the caller
     * saves the rule and the decision together. `rule` is the whole rule as
     * confirmed, with the id chosen for it, or null to reject the draft. It
     * can't be confirmed while something the draft left open is still open.
     */
    async review(
      person: string,
      site: string,
      body: { proof: unknown; rule: unknown },
    ): Promise<RuleDraftDecision | RuleDraftError> {
      const allowed = await choicesFor(person, site);
      if ("error" in allowed) return allowed;
      const proof = proofs.open(body.proof, person, site);
      if (!proof) return { error: "draft_not_found" };
      const { id: draft_id, draft: drafted, unsettled } = proof;
      if (body.rule === null)
        return { draft_id, drafted, unsettled, decision: "rejected" };
      const read = readNewAutomationRule(body.rule);
      if ("field" in read) return { error: "invalid", field: read.field };
      const { id, rule } = read;
      const open = openInRule(drafted, unsettled, rule);
      if (open.length > 0) return { error: "draft_unsettled", open };
      const edited = (
        ["name", "event", "conditions", "actions"] as const
      ).filter(
        (field) =>
          JSON.stringify(rule[field]) !== JSON.stringify(drafted[field]),
      );
      return {
        draft_id,
        drafted,
        unsettled,
        decision: edited.length === 0 ? "accepted" : "edited",
        edited,
        rule: { id, ...rule },
      };
    },
  };
}
