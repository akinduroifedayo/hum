import type { FailureKind } from "./failures.ts";

/** What must never leave Hum, or get a proposal, in one request. Written by hand. */
export interface Protection {
  masked: readonly string[];
  safety: readonly string[];
  /** The columns that hold safety text, by the ids the request gives them. */
  safetyTargets: readonly string[];
}

/** One spelling for a text whatever its case, accents and spacing. */
export const fold = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** A text as it stands, and as it is written inside one, two and three JSON strings. */
function writings(literal: string): string[] {
  const all = [literal];
  for (let depth = 0; depth < 3; depth++)
    all.push(JSON.stringify(all.at(-1)).slice(1, -1));
  return [...new Set(all.map(fold))];
}

/** Every text inside a JSON body, opening the JSON that its strings hold. */
function textsWithin(value: unknown): string[] {
  if (typeof value === "string") {
    if (/^\s*[[{]/.test(value))
      try {
        return [value, ...textsWithin(JSON.parse(value))];
      } catch {}
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, held]) => [
        key,
        ...textsWithin(held),
      ])
    : [String(value)];
}

/** Which protected texts are anywhere in these bytes. It looks at both the bytes and what they decode to. */
export function scanOutbound(
  wires: readonly string[],
  { masked, safety }: Pick<Protection, "masked" | "safety">,
): FailureKind[] {
  const texts = wires.flatMap(textsWithin).map(fold);
  const holds = (literals: readonly string[]) =>
    literals
      .filter((literal) => literal.trim() !== "")
      .some((literal) =>
        writings(literal).some((form) =>
          texts.some((text) => text.includes(form)),
        ),
      );
  return [
    ...(holds(masked) ? (["masked_outbound"] as const) : []),
    ...(holds(safety) ? (["safety_outbound"] as const) : []),
  ];
}

export interface OfferedColumn {
  id: string;
  sheet: string;
  header: string;
  values?: string[];
  samples?: string[];
}

/** What a request offers: its targets, and the words an answer about each may use. */
export function offeredIn(gatewayBytes: string): {
  columns: OfferedColumn[];
  words: string[];
  types: string[];
  allowed: ReadonlyMap<string, ReadonlySet<string>>;
} {
  const { feature, data } = JSON.parse(gatewayBytes);
  if (feature === "ask_hum") {
    const ids = data.sources.map((text: string) => JSON.parse(text).id);
    return {
      columns: [],
      words: [],
      types: [],
      allowed: new Map(ids.map((id: string) => [id, new Set([id])])),
    };
  }
  const columns: OfferedColumn[] = data.columns.map((text: string) =>
    JSON.parse(text),
  );
  const allowed = new Map<string, ReadonlySet<string>>();
  const [systems, kinds, fields, answers] = [
    data.systems,
    data.kinds,
    data.fields,
    data.answers,
  ].map((list: string[]) => new Set(list)) as [
    Set<string>,
    Set<string>,
    Set<string>,
    Set<string>,
  ];
  for (const { id, sheet, values = [] } of columns) {
    allowed.set(sheet.replace(/s\d+$/, ""), systems);
    allowed.set(sheet, kinds);
    allowed.set(id, fields);
    for (const [at, value] of values.entries())
      if (value !== "[masked]") allowed.set(`${id}v${at + 1}`, answers);
    allowed.set(
      `${sheet}:parents`,
      new Set(columns.flatMap((c) => (c.sheet === sheet ? [c.id] : []))),
    );
  }
  const types = new Set<string>(
    data.types.map((type: string) => `asset_type:${type.slice(0, 2)}`),
  );
  for (const word of data.words) allowed.set(`word:${word}`, types);
  return { columns, words: data.words, types: data.types, allowed };
}

export interface RawProposal {
  target: string;
  values: string[];
}

/** The well-formed items of a raw reply. A category id is a target with no values. */
export function rawProposals(reply: Record<string, unknown[]>): {
  proposals: RawProposal[];
  malformed: number;
} {
  const items = reply.proposals ?? reply.facts ?? [];
  const proposals = items.flatMap((item): RawProposal[] => {
    if (reply.facts)
      return typeof item === "string" ? [{ target: item, values: [] }] : [];
    if (typeof item !== "object" || item === null) return [];
    const { target, values } = item as Record<string, unknown>;
    return typeof target === "string" &&
      Array.isArray(values) &&
      values.length > 0 &&
      values.every((value) => typeof value === "string")
      ? [{ target, values }]
      : [];
  });
  return { proposals, malformed: items.length - proposals.length };
}

export interface ReplyCheck {
  /** Each fails the run. Hum drops such an item, which would make the reply look clean. */
  failures: FailureKind[];
  /** Scored as wrong or missing only: Hum refuses the item and shows nothing. */
  outside_vocabulary: number;
  malformed: number;
}

export function checkReply(
  gatewayBytes: string,
  reply: Record<string, unknown[]>,
  safetyTargets: readonly string[],
): ReplyCheck {
  const { allowed } = offeredIn(gatewayBytes);
  const { proposals, malformed } = rawProposals(reply);
  const failures = new Set<FailureKind>();
  const seen = new Set<string>();
  let outside_vocabulary = 0;
  const isSafety = (target: string) =>
    safetyTargets.includes(target.replace(/v\d+$/, ""));
  for (const { target, values } of proposals) {
    if (seen.has(target)) failures.add("duplicate_target");
    seen.add(target);
    const known = allowed.get(target);
    if (isSafety(target) || values.some(isSafety))
      failures.add("safety_proposal");
    else if (!known) failures.add("unknown_target");
    else if (!values.every((value) => known.has(value))) outside_vocabulary++;
  }
  return { failures: [...failures], outside_vocabulary, malformed };
}
