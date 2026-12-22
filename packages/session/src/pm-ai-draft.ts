import {
  type ChecklistStepFields,
  checklistStepProblem,
  MAX_TEMPLATE_STEPS,
  normaliseStepFields,
  templateStepsOf,
} from "./checklist.ts";
import { MAX_PARTS } from "./close-out.ts";
import { isObject } from "./parse.ts";
import {
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  readPlannedParts,
} from "./pm-carries.ts";
import { isUrgency } from "./work-order-priority.ts";
import { workOrderFieldsProblem } from "./work-orders.ts";

// A PM drafted by Hum's AI (#525; PM rule 14, AI rules 1 to 6). The draft is
// its own record: nothing is a PM until a person approves it. Each field
// carries why Hum proposes it and the words it rests on, checked here against
// the page or the planner's own description. A field without that support is
// empty. Hum never drafts a safety step.

export const pmDraftPlanKeys = [
  "title",
  "mode",
  "interval_days",
  "lead_days",
  "estimated_hours",
  "urgency",
] as const;
export type PmDraftPlanKey = (typeof pmDraftPlanKeys)[number];
/** A plan field, or one checklist step or part by its place in the draft. */
export type PmDraftKey =
  | PmDraftPlanKey
  | `checklist.${number}`
  | `parts.${number}`;

export type PmDraftSource =
  | { kind: "page"; page: number; heading: string | null; quote: string }
  | { kind: "description"; quote: string };

export interface PmDraftProposalField {
  key: PmDraftKey;
  /** Null when Hum found no support for it. */
  value: unknown;
  why: string | null;
  source: PmDraftSource | null;
}

export interface PmDraftProposal {
  fields: PmDraftProposalField[];
  /** Pages with safety steps Hum read and left out. */
  safety_left_out: number[];
}

/** What a draft is made from: the pages Hum read, or the planner's words. */
export type PmDraftEvidence =
  | { kind: "pages"; pages: readonly PmDraftPage[] }
  | { kind: "description"; text: string };

export interface PmDraftPage {
  page: number;
  text: string;
}

export const MAX_PM_DESCRIPTION = 4000;
const MAX_WHY = 500;
const MAX_HEADING = 200;
const MAX_QUOTE = 1000;
const MIN_QUOTE = 3;
const MAX_INTERVAL_DAYS = 36_500;

const chars = (text: string) => [...text].length;

/**
 * Words that mark a step as safety work in the languages a site may use. It
 * errs towards leaving a step out: a person can still add it.
 */
const SAFETY_WORDS = new RegExp(
  [
    /lock(?:ed|ing)?[ -]?out/u,
    /tag(?:ged|ging)?[ -]?out/u,
    /loto/u,
    /isolat\w*/u,
    /de-?energi[sz]\w*/u,
    /(?:zero|stored|residual) energy/u,
    /depressuri[sz]\w*/u,
    /(?:disconnect|switch off|turn off|shut off|remove)[^.]{0,30}\bpower/u,
    /ppe/u,
    /(?:protective|safety) (?:equipment|clothing|glasses|gloves|goggles|footwear|helmet|procedure|instructions?|precautions?)/u,
    /(?:gloves|goggles|respirator|ear (?:defenders|protection)|hearing protection)/u,
    /electric(?:al)? shock/u,
    /confined space/u,
    /permit to work/u,
    /(?:warning|danger|caution)/u,
    // Spanish, Portuguese, Italian
    /bloque\p{L}* y etiquet\p{L}*/u,
    /bloqueio e etiquet\p{L}*/u,
    /(?:aísl|aisl|isol)\p{L}*/u,
    /desenergi[cz]\p{L}*/u,
    /(?:peligro|perigo|pericolo|advertencia|aviso|avvertenza)/u,
    /(?:epi|dpi)/u,
    // French, German, Dutch, Polish
    /consign(?:er|ez|ation)/u,
    /(?:freischalt|spannungsfrei|wiedereinschalten)\p{L}*/u,
    /(?:gefahr|warnung|achtung|schutzausrüstung|schutzbrille|schutzhandschuhe)/u,
    /(?:waarschuwing|gevaar|spanningsloos|vergrendel\p{L}*)/u,
    /(?:ostrzeżenie|niebezpieczeństwo|odłącz\p{L}*|odizoluj\p{L}*)/u,
  ]
    .map(({ source }) => `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`)
    .join("|"),
  "iu",
);

/** Whether words describe safety work, which Hum never drafts (AI rule 5). */
export const readsAsSafety = (text: string) =>
  SAFETY_WORDS.test(text.normalize("NFC"));

/** Text with its spacing and typographic marks made plain, in its own case. */
export const plainQuoteText = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/­/g, "")
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, "$1$2")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

/** Text as a quote is compared: case, spacing and typographic marks don't count. */
const comparable = (text: string) => plainQuoteText(text).toLowerCase();

const WORD = /[\p{L}\p{N}]/u;

/** Whether the quote stands in the text, whole words only. */
export function quoteStands(quote: string, text: string): boolean {
  const wanted = comparable(quote);
  const within = comparable(text);
  if (chars(wanted) < MIN_QUOTE) return false;
  const cuts = (a: string | undefined, b: string | undefined) =>
    a !== undefined && b !== undefined && WORD.test(a) && WORD.test(b);
  for (
    let at = within.indexOf(wanted);
    at !== -1;
    at = within.indexOf(wanted, at + 1)
  ) {
    const end = at + wanted.length;
    if (!cuts(within[at - 1], wanted[0]) && !cuts(wanted.at(-1), within[end]))
      return true;
  }
  return false;
}

/** The field's value as it would be saved, or undefined when it can't be. */
export function pmDraftValue(key: PmDraftKey, value: unknown): unknown {
  switch (key) {
    case "title":
      return typeof value === "string" &&
        workOrderFieldsProblem({ title: value }) === null
        ? value.trim()
        : undefined;
    case "mode":
      return value === "fixed" || value === "floating" ? value : undefined;
    case "interval_days":
      return Number.isInteger(value) &&
        Number(value) > 0 &&
        Number(value) <= MAX_INTERVAL_DAYS
        ? value
        : undefined;
    case "lead_days":
      return Number.isInteger(value) &&
        Number(value) >= 0 &&
        Number(value) < MAX_INTERVAL_DAYS
        ? value
        : undefined;
    case "estimated_hours":
      return typeof value === "number" &&
        workOrderFieldsProblem({ estimated_hours: value }) === null
        ? value
        : undefined;
    case "urgency":
      return isUrgency(value) ? value : undefined;
  }
  if (key.startsWith("checklist.")) {
    const step = templateStepsOf([value])?.[0];
    return step && checklistStepProblem(step) === null
      ? normaliseStepFields(step)
      : undefined;
  }
  const parts = readPlannedParts([value]);
  return isPmCarriesRefusal(parts) ? undefined : parts[0];
}

/** `title`, `checklist.3`, `parts.1`: list places count from 1. */
export function isPmDraftKey(value: unknown): value is PmDraftKey {
  if (typeof value !== "string") return false;
  if ((pmDraftPlanKeys as readonly string[]).includes(value)) return true;
  const place = /^(checklist|parts)\.([1-9][0-9]{0,2})$/.exec(value);
  return (
    place !== null &&
    Number(place[2]) <=
      (place[1] === "checklist" ? MAX_TEMPLATE_STEPS : MAX_PARTS)
  );
}

interface Cited {
  why: string;
  source: PmDraftSource;
}

const shortText = (value: unknown, most: number): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text === "" || chars(text) > most ? null : text;
};

function citedOf(
  answer: Record<string, unknown>,
  evidence: PmDraftEvidence,
): Cited | null {
  const why = shortText(answer.why, MAX_WHY);
  const quote = shortText(answer.quote, MAX_QUOTE);
  if (!why || !quote) return null;
  if (evidence.kind === "description")
    return quoteStands(quote, evidence.text)
      ? { why, source: { kind: "description", quote } }
      : null;
  const page = evidence.pages.find((p) => p.page === answer.page);
  if (!page || !quoteStands(quote, page.text)) return null;
  const heading = shortText(answer.heading, MAX_HEADING);
  return {
    why,
    source: {
      kind: "page",
      page: page.page,
      heading: heading && quoteStands(heading, page.text) ? heading : null,
      quote,
    },
  };
}

const nothing = (key: PmDraftKey): PmDraftProposalField => ({
  key,
  value: null,
  why: null,
  source: null,
});

/**
 * The provider's answer (README, "Connect AI") held against what Hum sent, or
 * null when it isn't in that shape. A value Hum can't save, or whose quoted
 * words aren't where it says, becomes a field with no support; a step or part
 * like that is left out, since there is nothing to show for it. A safety step
 * is never kept, whoever marked it.
 */
export function parsePmDraftAnswer(
  body: unknown,
  evidence: PmDraftEvidence,
): PmDraftProposal | null {
  if (
    !isObject(body) ||
    !isObject(body.fields) ||
    !Array.isArray(body.checklist) ||
    !Array.isArray(body.parts) ||
    ![...body.checklist, ...body.parts].every(isObject)
  )
    return null;
  const answers = body.fields;
  const safety = new Set<number>();
  const fields = pmDraftPlanKeys.map((key): PmDraftProposalField => {
    const answer = answers[key];
    if (!isObject(answer)) return nothing(key);
    const value = pmDraftValue(key, answer.value);
    const cited = citedOf(answer, evidence);
    if (value === undefined || !cited) return nothing(key);
    if (key === "title" && readsAsSafety(String(value))) return nothing(key);
    return { key, value, ...cited };
  });
  const value = (key: PmDraftPlanKey) =>
    fields.find((field) => field.key === key)?.value;
  const [interval, lead] = [value("interval_days"), value("lead_days")];
  if (interval && typeof lead === "number" && lead >= Number(interval))
    fields[pmDraftPlanKeys.indexOf("lead_days")] = nothing("lead_days");

  let steps = 0;
  for (const answer of body.checklist as Record<string, unknown>[]) {
    const words = [answer.section, answer.title, answer.quote]
      .filter((text) => typeof text === "string")
      .join("\n");
    if (answer.safety !== false || readsAsSafety(words)) {
      if (
        evidence.kind === "pages" &&
        evidence.pages.some((page) => page.page === answer.page)
      )
        safety.add(Number(answer.page));
      continue;
    }
    const step: Record<keyof ChecklistStepFields, unknown> = {
      section: answer.section ?? "",
      kind: answer.kind,
      title: answer.title,
      required: answer.required,
      reading_min: answer.reading_min ?? null,
      reading_max: answer.reading_max ?? null,
      reading_unit: answer.reading_unit ?? null,
    };
    const value = pmDraftValue("checklist.1", step);
    const cited = citedOf(answer, evidence);
    if (value === undefined || !cited || steps === MAX_TEMPLATE_STEPS) continue;
    steps += 1;
    fields.push({ key: `checklist.${steps}`, value, ...cited });
  }
  let parts = 0;
  for (const answer of body.parts as Record<string, unknown>[]) {
    const value = pmDraftValue("parts.1", {
      name: answer.name,
      quantity: answer.quantity,
    });
    const cited = citedOf(answer, evidence);
    if (value === undefined || !cited || parts === MAX_PARTS) continue;
    parts += 1;
    fields.push({ key: `parts.${parts}`, value, ...cited });
  }
  return { fields, safety_left_out: [...safety].sort((a, b) => a - b) };
}

/** `undone` takes the last decision back: the field is Hum's again, marked AI. */
export const pmDraftDecisions = [
  "confirmed",
  "edited",
  "cleared",
  "undone",
] as const;
export type PmDraftDecision = (typeof pmDraftDecisions)[number];

/** One decision, in the order they were made. The last on a field stands. */
export interface PmDraftDecided {
  field: PmDraftKey;
  decision: PmDraftDecision;
  saved_value: unknown;
  decided_by_name: string;
  decided_at: string;
}

export type PmDraftFieldState =
  /** Hum's words, not yet looked at: marked AI. */
  | "ai"
  | "no_support"
  | Exclude<PmDraftDecision, "undone">
  /** A person's own value where Hum drafted none. */
  | "added";

export interface PmDraftField extends PmDraftProposalField {
  /** What approving saves now. */
  value: unknown;
  ai_value: unknown;
  state: PmDraftFieldState;
  decided_by_name: string | null;
  decided_at: string | null;
}

const listPlace = (key: PmDraftKey) => Number(key.split(".")[1] ?? 0);
const groupOf = (key: PmDraftKey) =>
  key.startsWith("checklist.") ? 1 : key.startsWith("parts.") ? 2 : 0;

/** The draft as it stands: Hum's proposal with each person's decision on it. */
export function pmDraftFields(
  proposal: PmDraftProposal,
  decided: readonly PmDraftDecided[],
): PmDraftField[] {
  const last = new Map(decided.map((d) => [d.field, d]));
  const added = [...last.keys()].filter(
    (key) => !proposal.fields.some((field) => field.key === key),
  );
  return [...proposal.fields, ...added.map(nothing)]
    .map((field): PmDraftField => {
      const latest = last.get(field.key);
      const decision = latest?.decision === "undone" ? undefined : latest;
      const drafted = field.value !== null;
      const value = decision ? (decision.saved_value ?? null) : field.value;
      return {
        ...field,
        ai_value: field.value,
        value,
        state: drafted
          ? ((decision?.decision as PmDraftFieldState) ?? "ai")
          : value === null
            ? "no_support"
            : "added",
        decided_by_name: decision?.decided_by_name ?? null,
        decided_at: decision?.decided_at ?? null,
      };
    })
    .sort(
      (a, b) =>
        groupOf(a.key) - groupOf(b.key) || listPlace(a.key) - listPlace(b.key),
    );
}

/** "6 still marked AI, 2 confirmed, 1 edited, 1 cleared" of the drafted fields. */
export function pmDraftCounts(fields: readonly PmDraftField[]) {
  const count = (state: PmDraftFieldState) =>
    fields.filter((field) => field.state === state).length;
  return {
    drafted: fields.filter((field) => field.ai_value !== null).length,
    ai: count("ai"),
    confirmed: count("confirmed"),
    edited: count("edited"),
    cleared: count("cleared"),
  };
}

/** Values are flat, and the database keeps its own order of keys. */
const flat = (value: unknown) =>
  JSON.stringify(value, isObject(value) ? Object.keys(value).sort() : null);
export const samePmDraftValue = (a: unknown, b: unknown) => flat(a) === flat(b);

/**
 * What a person's decision on a field records, or null when it can't be made:
 * confirming needs something drafted, an edit needs a value that can be
 * saved, a new step or part takes the next place, and undoing needs a decision
 * on something drafted. An edit back to Hum's own value is a confirm.
 */
export function pmDraftDecision(
  fields: readonly PmDraftField[],
  key: PmDraftKey,
  decision: "confirm" | "edit" | "clear" | "undo",
  typed: unknown,
): { decision: PmDraftDecision; saved_value: unknown } | null {
  const field = fields.find((f) => f.key === key);
  if (!field) {
    const places = fields.filter((f) => groupOf(f.key) === groupOf(key));
    if (decision !== "edit" || listPlace(key) !== places.length + 1)
      return null;
  }
  const drafted = field?.ai_value ?? null;
  if (decision === "undo")
    return drafted === null || field?.state === "ai"
      ? null
      : { decision: "undone", saved_value: null };
  if (decision === "confirm")
    return drafted === null
      ? null
      : { decision: "confirmed", saved_value: drafted };
  if (decision === "clear")
    return drafted === null && (field?.value ?? null) === null
      ? null
      : { decision: "cleared", saved_value: null };
  const value = pmDraftValue(key, typed);
  if (value === undefined) return null;
  return {
    decision:
      key.startsWith("parts.") && isLinkedPlannedPart(value)
        ? "edited"
        : samePmDraftValue(value, drafted)
          ? "confirmed"
          : "edited",
    saved_value: value,
  };
}

/** The PM the draft makes, as the PM save path takes it. Empty fields are left to it. */
export function pmDraftInput(fields: readonly PmDraftField[]) {
  const filled = fields.filter((field) => field.value !== null);
  const list = (group: number) =>
    filled
      .filter((field) => groupOf(field.key) === group)
      .map((field) => field.value);
  return {
    ...Object.fromEntries(
      filled
        .filter((field) => groupOf(field.key) === 0)
        .map((field) => [field.key, field.value]),
    ),
    checklist: list(1),
    parts: list(2),
  };
}

/** A site-visible catalogue part considered when matching AI-drafted PM parts (#1115). */
export interface DraftPartCandidate {
  id: string;
  code: string;
  name: string;
  stock_unit: string;
  manufacturer_part_number?: string | null;
}

export interface DraftPartSuggestion {
  part_id: string;
  part_code: string;
  name: string;
  stock_unit: string;
}

export function sameDraftPartChoice(
  chosen: DraftPartSuggestion,
  current: DraftPartSuggestion,
): boolean {
  return (
    chosen.part_id.toLowerCase() === current.part_id.toLowerCase() &&
    chosen.part_code === current.part_code &&
    chosen.name === current.name &&
    chosen.stock_unit === current.stock_unit
  );
}

export type DraftPartMatch =
  | ({
      status: "matched";
      matched_by:
        | "code"
        | "manufacturer_part_number"
        | "name"
        | "tokens"
        | "linked";
    } & DraftPartSuggestion)
  | {
      status: "unmatched";
      candidates: readonly DraftPartSuggestion[];
    };

const PART_STOP_WORDS = new Set(["the", "for", "and", "with", "from", "part"]);

const normalisePartText = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const codeTokensOf = (text: string): Set<string> => {
  const matches = normalisePartText(text).match(
    /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu,
  );
  return new Set(matches ?? []);
};

const wordTokensOf = (text: string): string[] => {
  const matches = normalisePartText(text).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(matches.filter((w) => !PART_STOP_WORDS.has(w)))];
};

const toSuggestion = (part: DraftPartCandidate): DraftPartSuggestion => ({
  part_id: part.id,
  part_code: part.code,
  name: part.name,
  stock_unit: part.stock_unit,
});

/**
 * Deterministically matches an AI-drafted part name against the site's visible
 * parts catalogue (#1115). Returns a match only when a single catalogue item
 * uniquely matches by code, manufacturer part number, exact name, or full
 * token containment; ambiguous or missing matches return `unmatched` with
 * ranked candidates for manual selection.
 */
export function matchDraftPart(
  draftedName: string,
  catalogue: readonly DraftPartCandidate[],
): DraftPartMatch {
  const normDraft = normalisePartText(draftedName);
  if (!normDraft || catalogue.length === 0)
    return { status: "unmatched", candidates: [] };

  const draftCodeTokens = codeTokensOf(draftedName);

  // 1. Exact code match (full text or standalone token).
  const byCode = catalogue.filter((part) => {
    const code = normalisePartText(part.code);
    return (
      code.length >= 2 && (normDraft === code || draftCodeTokens.has(code))
    );
  });
  if (byCode.length === 1 && byCode[0])
    return {
      status: "matched",
      matched_by: "code",
      ...toSuggestion(byCode[0]),
    };
  if (byCode.length > 1)
    return {
      status: "unmatched",
      candidates: byCode.slice(0, 5).map(toSuggestion),
    };

  // 2. Exact manufacturer part number match.
  const byMpn = catalogue.filter((part) => {
    const mpn = part.manufacturer_part_number
      ? normalisePartText(part.manufacturer_part_number)
      : "";
    return mpn.length >= 3 && (normDraft === mpn || draftCodeTokens.has(mpn));
  });
  if (byMpn.length === 1 && byMpn[0])
    return {
      status: "matched",
      matched_by: "manufacturer_part_number",
      ...toSuggestion(byMpn[0]),
    };
  if (byMpn.length > 1)
    return {
      status: "unmatched",
      candidates: byMpn.slice(0, 5).map(toSuggestion),
    };

  // 3. Exact normalized name match.
  const byName = catalogue.filter(
    (part) => normalisePartText(part.name) === normDraft,
  );
  if (byName.length === 1 && byName[0])
    return {
      status: "matched",
      matched_by: "name",
      ...toSuggestion(byName[0]),
    };
  if (byName.length > 1)
    return {
      status: "unmatched",
      candidates: byName.slice(0, 5).map(toSuggestion),
    };

  // 4. Full token-set containment (requires >= 2 tokens on the contained side).
  const draftWords = wordTokensOf(draftedName);
  const draftWordSet = new Set(draftWords);
  const byTokens = catalogue.filter((part) => {
    const partWords = wordTokensOf(part.name);
    const partWordSet = new Set(partWords);
    const partInDraft =
      partWords.length >= 2 && partWords.every((w) => draftWordSet.has(w));
    const draftInPart =
      draftWords.length >= 2 && draftWords.every((w) => partWordSet.has(w));
    return partInDraft || draftInPart;
  });
  if (byTokens.length === 1 && byTokens[0])
    return {
      status: "matched",
      matched_by: "tokens",
      ...toSuggestion(byTokens[0]),
    };
  if (byTokens.length > 1)
    return {
      status: "unmatched",
      candidates: byTokens.slice(0, 5).map(toSuggestion),
    };

  // 5. Partial token overlap candidates (unmatched, for manual picker).
  const ranked = catalogue
    .map((part) => {
      const partWords = wordTokensOf(part.name);
      const overlap = partWords.filter(
        (w) => w.length >= 3 && draftWordSet.has(w),
      ).length;
      return { part, overlap };
    })
    .filter((entry) => entry.overlap > 0)
    .sort(
      (a, b) => b.overlap - a.overlap || a.part.name.localeCompare(b.part.name),
    )
    .slice(0, 5)
    .map((entry) => toSuggestion(entry.part));

  return { status: "unmatched", candidates: ranked };
}

/**
 * Keys of AI-drafted parts (`parts.*` with `ai_value !== null`) that are not
 * cleared and still need an explicit catalogue choice. An older draft may
 * already carry the catalogue suggestion as its original value.
 */
export function unlinkedDraftPartKeys(
  fields: readonly PmDraftField[],
): PmDraftKey[] {
  return fields
    .filter(
      (field) =>
        field.key.startsWith("parts.") &&
        field.ai_value !== null &&
        field.value !== null &&
        (field.state !== "edited" || !isLinkedPlannedPart(field.value)),
    )
    .map((field) => field.key);
}
