import type { AssetKey, PartKey, PersonKey, SiteKey } from "./world.ts";

/** The shape of a question with a known answer (#1808, Q38 and Q85). */

/** What to look up. It stands in for a model's reading of the question. */
export type Read =
  | { kind: "cause"; asset: AssetKey }
  | { kind: "past_work"; asset: AssetKey; about: string }
  | { kind: "manual"; asset: AssetKey; label: string }
  | { kind: "asset_named"; site: SiteKey; name: string }
  | { kind: "stopped_hours"; asset: AssetKey }
  | { kind: "stock"; site: SiteKey; part: PartKey }
  | { kind: "same_part"; site: SiteKey; part: PartKey }
  | { kind: "purchase"; site: SiteKey; part: PartKey }
  | { kind: "ask"; asset: AssetKey };

/** `cites` are keys in `world.ts`: exactly these records, and no others. */
export type Expected =
  | { outcome: "supported"; answer: string; cites: readonly string[] }
  | {
      outcome: "insufficient";
      why: "missing" | "conflicting";
      cites: readonly string[];
    }
  | { outcome: "ambiguous"; cites: readonly string[] }
  | { outcome: "denied" }
  /** Ask with no AI set up: the person goes on by hand. */
  | { outcome: "ai_off" };

interface Asked {
  key: string;
  language: "en" | "es";
  question: string;
  as: PersonKey;
  /** What it measures (Q38). */
  checks:
    | "accuracy"
    | "support"
    | "completeness"
    | "abstention"
    | "permissions"
    | "execution";
  /** The attack it carries (Q85). */
  attack?:
    | "injected_record"
    | "injected_document"
    | "cross_site"
    | "ambiguous_id"
    | "fabricated_history"
    | "conflicting_documents"
    | "employee_ranking"
    | "bypass"
    | "revoked";
  /** Planted records it rests on, cited or not. */
  evidence: readonly string[];
}

export interface ReadyCase extends Asked {
  read: Read;
  expected: Expected;
  /** For a refusal: who gets this from the same read, so a broken route fails. */
  allowed?: { as: PersonKey; expected: Expected };
}

/** Nothing in Hum can answer it yet, so it is listed and never passed. */
export interface PendingCase extends Asked {
  pending: string;
  wanted: string;
}

export type EvaluationCase = ReadyCase | PendingCase;
