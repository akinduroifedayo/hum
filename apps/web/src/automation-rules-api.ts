import {
  type AutomationRule,
  type AutomationRuleInput,
  type AutomationRuleRuns,
  type AutomationRulesError,
  type AutomationRulesView,
  parseAutomationRuleRuns,
  parseAutomationRules,
  parseRuleDraftDecided,
  parseRuleDraftError,
  parseRuleDraftReply,
  parseRulePreview,
  type RuleDraftDecided,
  type RuleDraftDecisionRequest,
  type RuleDraftError,
  type RuleDraftReply,
  type RulePreviewView,
} from "@hum/session";
import {
  createCaller,
  type Failure,
  type Fetch,
  humFetch,
  type Request,
  type Result,
} from "./api-call.ts";
import {
  parseAutomationRulesError,
  type RuleTrigger,
} from "./automation-rules-model.ts";

export type RulesRefused = Failure<AutomationRulesError>;
type Answer<T> = Promise<Result<T, AutomationRulesError>>;
export type DraftRefused = Failure<RuleDraftError>;
type Saved = Pick<AutomationRule, "id" | "version">;

/** A site's automation rules (#1494). Every change answers with the whole list. */
export interface AutomationRulesApi {
  list: (site: string) => Answer<AutomationRulesView>;
  preview: (
    site: string,
    trigger: RuleTrigger,
    signal?: AbortSignal,
  ) => Answer<RulePreviewView>;
  add: (
    site: string,
    id: string,
    input: AutomationRuleInput,
  ) => Answer<AutomationRulesView>;
  edit: (
    site: string,
    rule: Saved,
    input: AutomationRuleInput,
  ) => Answer<AutomationRulesView>;
  pause: (site: string, rule: Saved) => Answer<AutomationRulesView>;
  /** Switches on, or resumes. `previewKey` is of the preview the person saw. */
  switchOn: (
    site: string,
    rule: Saved,
    previewKey: string | null,
  ) => Answer<AutomationRulesView>;
  reorder: (
    site: string,
    order: { from: string[]; to: string[] },
  ) => Answer<AutomationRulesView>;
  remove: (site: string, rule: Saved) => Answer<AutomationRulesView>;
  /** What a rule did, newest first. `before` is the `next` of the page before. */
  runs: (
    site: string,
    id: string,
    before: string | null,
  ) => Answer<AutomationRuleRuns>;
  /** Sends the words to the site's AI provider, once. It saves nothing. */
  draft: (
    site: string,
    request: string,
    signal?: AbortSignal,
  ) => Promise<Result<RuleDraftReply, RuleDraftError>>;
  /** Confirms or rejects a draft. The same decision may be sent again. */
  decide: (
    site: string,
    decision: RuleDraftDecisionRequest,
  ) => Promise<Result<RuleDraftDecided, RuleDraftError>>;
}

export function createAutomationRulesApi(
  fetchImpl: Fetch = humFetch,
): AutomationRulesApi {
  const call = createCaller(fetchImpl, parseAutomationRulesError);
  const callDraft = createCaller<RuleDraftError>(
    fetchImpl,
    (body) => parseRuleDraftError(body) ?? parseAutomationRulesError(body),
  );
  const at = (site: string, ...rest: string[]) =>
    ["/api/sites", encodeURIComponent(site), "automation-rules", ...rest].join(
      "/",
    );
  const rules = (path: string, init: Request) =>
    call(path, init, parseAutomationRules);
  return {
    list: (site) => rules(at(site), { method: "GET" }),
    preview: (site, trigger, signal) =>
      call(
        at(site, "preview"),
        { method: "POST", body: trigger, signal },
        parseRulePreview,
      ),
    add: (site, id, input) =>
      rules(at(site), { method: "POST", body: { ...input, id } }),
    edit: (site, { id, version }, input) =>
      rules(at(site, id), { method: "PUT", body: { ...input, version } }),
    pause: (site, { id, version }) =>
      rules(at(site, id, "pause"), { method: "POST", body: { version } }),
    switchOn: (site, { id, version }, previewKey) =>
      rules(at(site, id, "switch-on"), {
        method: "POST",
        body: {
          version,
          ...(previewKey === null ? {} : { preview_key: previewKey }),
        },
      }),
    reorder: (site, order) =>
      rules(at(site, "order"), { method: "PUT", body: order }),
    remove: (site, { id, version }) =>
      rules(`${at(site, id)}?version=${version}`, { method: "DELETE" }),
    runs: (site, id, before) =>
      call(
        `${at(site, id, "runs")}${before ? `?before=${encodeURIComponent(before)}` : ""}`,
        { method: "GET" },
        parseAutomationRuleRuns,
      ),
    draft: (site, request, signal) =>
      callDraft(
        at(site, "draft"),
        { method: "POST", body: { request }, signal },
        parseRuleDraftReply,
      ),
    decide: (site, decision) =>
      callDraft(
        at(site, "draft", "decision"),
        { method: "POST", body: decision },
        parseRuleDraftDecided,
      ),
  };
}
