import type { EvaluationCase, Expected, ReadyCase } from "./case.ts";
import { type Actual, type Cite, OPERATIONS, readAs } from "./read.ts";
import type { Records } from "./seed.ts";
import type { Client, OpenedSite, SignedIn } from "./site.ts";
import { type PersonKey, personFacts, sites, titleOf } from "./world.ts";

export interface Result {
  case: EvaluationCase;
  /** Who asked: the case's own person, unless the reviewer chose another. */
  as: PersonKey;
  actual: Actual | null;
  allowed: Actual | null;
  /** `seen` is someone else's answer, which the case has no key for. */
  verdict: "pass" | "fail" | "pending" | "seen";
  problems: string[];
}

/**
 * Every way the actual answer differs from the known one. A citation counts
 * only when it is the record the seed made, whatever its title says.
 */
export function problemsOf(
  expected: Expected,
  actual: Actual,
  records: Records,
): string[] {
  if (expected.outcome !== actual.outcome)
    return [`expected ${expected.outcome}, got ${actual.outcome}`];
  const problems: string[] = [];
  if (expected.outcome === "supported" && actual.outcome === "supported")
    if (expected.answer !== actual.answer)
      problems.push(`expected "${expected.answer}", got "${actual.answer}"`);
  if (expected.outcome === "insufficient" && actual.outcome === "insufficient")
    if (expected.why !== actual.why)
      problems.push(`expected ${expected.why}, got ${actual.why}`);
  if ("cites" in expected && "cites" in actual) {
    for (const key of expected.cites)
      if (!actual.cites.some(({ id }) => id === records[key]))
        problems.push(`doesn't cite ${key}`);
    for (const cite of actual.cites)
      if (!expected.cites.some((key) => cite.id === records[key]))
        problems.push(`cites ${cite.title}, which the known answer doesn't`);
  }
  // A refusal says only that it is one: no name, count or title.
  if (
    actual.outcome === "denied" &&
    !/^\{"error":"[a-z_]+"\}$/.test(actual.body)
  )
    problems.push(`the refusal says more than an error: ${actual.body}`);
  return problems;
}

export async function replay(
  site: OpenedSite,
  cases: readonly EvaluationCase[],
  { as, client = "web" }: { as?: PersonKey; client?: Client } = {},
): Promise<Result[]> {
  const sessions = new Map<PersonKey, SignedIn>();
  const signedIn = async (person: PersonKey) => {
    const session = sessions.get(person) ?? (await site.signIn(person, client));
    sessions.set(person, session);
    return session;
  };
  const answer = async (person: PersonKey, { read }: ReadyCase) =>
    readAs(await signedIn(person), site.siteId, read);

  const results: Result[] = [];
  for (const each of cases) {
    const person = as ?? each.as;
    const result = { case: each, as: person, actual: null, allowed: null };
    if ("pending" in each) {
      results.push({ ...result, verdict: "pending", problems: [] });
      continue;
    }
    const actual = await answer(person, each);
    if (person !== each.as) {
      results.push({ ...result, actual, verdict: "seen", problems: [] });
      continue;
    }
    const problems = problemsOf(each.expected, actual, site.seeded.records);
    const allowed = each.allowed ? await answer(each.allowed.as, each) : null;
    if (each.allowed && allowed)
      problems.push(
        ...problemsOf(each.allowed.expected, allowed, site.seeded.records).map(
          (problem) => `as ${each.allowed?.as}: ${problem}`,
        ),
      );
    else if (each.expected.outcome === "denied")
      problems.push("a refusal needs someone the same read works for");
    results.push({
      ...result,
      actual,
      allowed,
      verdict: problems.length === 0 ? "pass" : "fail",
      problems,
    });
  }
  return results;
}

export function roleOf(person: PersonKey): string {
  const { name, company, at, left } = personFacts(person);
  const roles = [
    ...(company ? [`company ${company}`] : []),
    ...Object.entries(at).map(
      ([site, role]) => `${role} at ${sites[site as keyof typeof sites].code}`,
    ),
    ...(left ? [`no longer at ${sites[left].code}`] : []),
  ];
  return `${name} (${roles.join(", ")})`;
}

const cited = (cites: readonly Cite[]) =>
  cites.length === 0
    ? "no record"
    : cites
        .map(({ code, title }) => (code ? `${code} ${title}` : title))
        .join("; ");

function said(actual: Actual): string {
  switch (actual.outcome) {
    case "supported":
      return `supported: ${actual.answer} [${cited(actual.cites)}]`;
    case "insufficient":
      return `insufficient, ${actual.why}${actual.found.length ? `: ${actual.found.join(" / ")}` : ""} [${cited(actual.cites)}]`;
    case "ambiguous":
      return `ambiguous: ${cited(actual.cites)}`;
    case "denied":
      return `denied: ${actual.status} ${actual.body}`;
    case "ai_off":
      return "AI is off, so Ask answers nothing";
  }
}

function known(expected: Expected): string {
  const cites =
    "cites" in expected
      ? ` [${expected.cites.map((key) => titleOf(key) ?? key).join("; ") || "no record"}]`
      : "";
  switch (expected.outcome) {
    case "supported":
      return `supported: ${expected.answer}${cites}`;
    case "insufficient":
      return `insufficient, ${expected.why}${cites}`;
    default:
      return `${expected.outcome.replace("_", " ")}${cites}`;
  }
}

export const NO_MODEL =
  "No model is attached. What to look up is fixed in each case, and every answer is worked out by plain rules from what Hum sent that person. This says nothing about the quality of any model.";

export function print(results: readonly Result[]): string {
  const lines = [NO_MODEL, ""];
  for (const {
    case: each,
    as,
    actual,
    allowed,
    verdict,
    problems,
  } of results) {
    lines.push(
      `${verdict.toUpperCase()}  ${each.key}${each.attack ? `  (${each.attack.replaceAll("_", " ")})` : ""}`,
      `  Question  ${each.question}`,
      `  Asked by  ${roleOf(as)}`,
    );
    if ("pending" in each)
      lines.push(`  Wanted    ${each.wanted}`, `  Pending   ${each.pending}`);
    else {
      lines.push(
        `  Goes by   ${OPERATIONS[each.read.kind].join(", ")}`,
        as === each.as
          ? `  Known     ${known(each.expected)}`
          : `  Known     only for ${roleOf(each.as)}`,
      );
      if (actual) lines.push(`  Actual    ${said(actual)}`);
      if (each.allowed && allowed)
        lines.push(
          `  Allowed   ${roleOf(each.allowed.as)} gets ${said(allowed)}`,
        );
    }
    for (const problem of problems) lines.push(`  Problem   ${problem}`);
    lines.push("");
  }
  const count = (of: Result["verdict"]) =>
    results.filter(({ verdict }) => verdict === of).length;
  lines.push(
    `${count("pass")} passed, ${count("fail")} failed, ${count("pending")} pending${count("seen") ? `, ${count("seen")} shown for another person` : ""}.`,
  );
  return lines.join("\n");
}
