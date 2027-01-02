import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { createRecord, type RecordFields } from "@hum/db";
import {
  type AiFeature,
  type AutomationRuleInput,
  type RuleDraftDecided,
  type RuleDraftError,
  type RuleDraftFields,
  type RuleDraftReply,
  type RuleDraftUnsettled,
  readNewAutomationRule,
} from "@hum/session";
import { type AiGateway, isAiOff, stillUsable } from "./ai.ts";
import {
  openInRule,
  readRuleDraftAnswer,
  readRuleRequest,
  ruleDraftPayload,
  settleRuleDraft,
} from "./automation-draft-answer.ts";
import type { createAutomationRulesService } from "./automation-rules.ts";

const FEATURE: AiFeature = "rule_drafts";

const MAX_PROOF_CHARS = 100_000;
const PROOF_LIFE_MS = 24 * 60 * 60 * 1000;

interface Proof {
  id: string;
  /** When it stops counting, in milliseconds. */
  until: number;
  person: string;
  site: string;
  draft: RuleDraftFields;
  unsettled: RuleDraftUnsettled[];
}

/**
 * The key that signs drafts: made from the install's secret for nothing else,
 * so a draft outlives a restart, or one for this process without a secret.
 */
export const ruleDraftProofKey = (secret: Buffer | null): Buffer =>
  secret
    ? createHmac("sha256", secret).update("hum-rule-draft-proof:v1").digest()
    : randomBytes(32);

export function createRuleDraftProofs(
  key: Buffer = ruleDraftProofKey(null),
  now: () => number = Date.now,
) {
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
      const proof: Proof = {
        id: randomUUID(),
        until: now() + PROOF_LIFE_MS,
        person,
        site,
        draft,
        unsettled,
      };
      const body = Buffer.from(JSON.stringify(proof)).toString("base64url");
      return `${body}.${sign(body).toString("base64url")}`;
    },
    open(token: unknown, person: string, site: string) {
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
      if (proof.person !== person || proof.site !== site) return null;
      // An expired proof can identify a prior decision, never authorize a write.
      return { ...proof, expired: !(proof.until > now()) };
    },
  };
}

/**
 * What confirming `rule`, or rejecting the draft with null, decides about it.
 * It can't be confirmed while something the draft left open is still open.
 */
export function reviewRuleDraft(
  { draft, unsettled }: Pick<Proof, "draft" | "unsettled">,
  rule: AutomationRuleInput | null,
):
  | Pick<RuleDraftDecided, "decision" | "edited">
  | Extract<RuleDraftError, { error: "draft_unsettled" }> {
  if (!rule) return { decision: "rejected", edited: [] };
  const open = openInRule(draft, unsettled, rule);
  if (open.length > 0) return { error: "draft_unsettled", open };
  const edited = (["name", "event", "conditions", "actions"] as const).filter(
    (field) => JSON.stringify(rule[field]) !== JSON.stringify(draft[field]),
  );
  return { decision: edited.length === 0 ? "accepted" : "edited", edited };
}

/**
 * Drafts an automation rule from a person's words (#1505, Automation rule 11).
 * Only a person's decision saves one, always off. Who may build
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
    "list" | "preview" | "decide"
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
        ? await rules.preview(person, site, { event, conditions, actions })
        : null;
      if (preview && "error" in preview) return preview;
      // AI may have gone off while Hum worked out the preview.
      const still = await stillUsable(sent);
      if (!still.sent)
        return {
          kind: "none",
          reason: isAiOff(still) ? "ai_off" : "unavailable",
        };
      return {
        kind: "draft",
        proof,
        draft,
        unsettled,
        preview,
      };
    },

    /** Whether this site's AI can draft rules now, sending nothing. */
    ready: (site: string) => gateway.ready(site, FEATURE),

    /**
     * Keeps what the person decided about a draft, with the rule when they
     * confirm it, in one transaction. It sends nothing, so it works with AI off
     * since. The same decision sent again answers as the first did.
     */
    async decide(
      person: string,
      site: string,
      body: unknown,
    ): Promise<RuleDraftDecided | RuleDraftError> {
      const sent = (body ?? {}) as {
        proof?: unknown;
        rule?: unknown;
        preview_key?: unknown;
      };
      if (typeof sent.rule !== "object") return { error: "bad_request" };
      type Kept = Omit<RuleDraftDecided, "rules">;
      let kept: Kept | undefined;
      const view = await rules.decide<RuleDraftError>(
        person,
        site,
        async (tx, steps) => {
          const proof = proofs.open(sent.proof, person, site);
          if (!proof) return { error: "draft_not_found" };
          const read =
            sent.rule === null ? null : readNewAutomationRule(sent.rule);

          const { rows } = await tx.client.query<Kept>(
            `SELECT decision, edited, rule_id FROM automation_rule_draft_decision
             WHERE draft_id = $1`,
            [proof.id],
          );
          const [first] = rows;
          if (proof.expired)
            return first
              ? { error: "draft_decided", rule_id: first.rule_id }
              : { error: "draft_expired" };
          if (first) {
            kept = first;
            const again =
              read === null
                ? first.rule_id === null
                : "id" in read &&
                  read.id === first.rule_id &&
                  (await steps.added(read.id, read.rule));
            return again
              ? undefined
              : { error: "draft_decided", rule_id: first.rule_id };
          }

          if (read && "field" in read)
            return { error: "invalid", field: read.field };
          const decided = reviewRuleDraft(proof, read && read.rule);
          if ("error" in decided) return decided;
          if (read) {
            if (!steps.previewed(read.rule, sent.preview_key))
              return { error: "preview_needed" };
            const refused = await steps.add(read.id, read.rule);
            if (refused) return refused;
          }
          kept = { ...decided, rule_id: read?.id ?? null };
          const { name, event, conditions, actions } = proof.draft;
          const some = (parts: readonly unknown[]) =>
            parts.length > 0 ? JSON.stringify(parts) : null;
          await createRecord<RecordFields>(
            tx,
            "automation_rule_draft_decision",
            {
              ...kept,
              draft_id: proof.id,
              site_id: site,
              person_id: person,
              drafted_name: name,
              drafted_event: event,
              drafted_conditions: some(conditions),
              drafted_actions: some(actions),
              unsettled: JSON.stringify(
                proof.unsettled.map(({ field, kind, reason }) => ({
                  field,
                  kind,
                  reason,
                })),
              ),
            },
          );
          return undefined;
        },
      );
      if ("error" in view) return view;
      if (!kept) throw new Error("a draft was decided without a decision");
      const { rules: list, unavailable } = view;
      return { ...kept, rules: list, ...(unavailable && { unavailable }) };
    },
  };
}
