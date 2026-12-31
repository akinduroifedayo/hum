import type { ImportFact } from "@hum/session";
import type { Dispatch } from "./adapter.ts";
import type { Family, Group } from "./corpus/registry.ts";
import { questions } from "./corpus/review.ts";
import { decisionCounts, outcomes } from "./corpus/review-keys.ts";
import type { Refusal } from "./guard.ts";
import { lowerBound, meetsBar, RULE } from "./rule.ts";
import type { Shown } from "./run.ts";
import {
  type HumJob,
  humRulesFor,
  jobOfAnswer,
  keyedSheets,
  type ModelJob,
  modelJobs,
  type Target,
} from "./targets.ts";

type Values = readonly string[] | null;
export const same = (a: Values, b: Values): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Hum refused what it said, or it said that no category fits. Neither is a gap. */
type Unused = Refusal | "unsupported" | null;

/** A target with each trial's answer: the model's own, and what Hum let through. */
export interface Answered extends Target {
  raw: Values[];
  survived: Values[];
  /** Why there is nothing to take from a trial's answer, although it gave one. */
  unused: Unused[];
  /** An answer about a word that has no key, so it is wrong and no target. */
  stray: boolean;
}

const isAsk = (job: ModelJob) => job === "ask_review" || job === "ask_summary";

interface Own {
  values: Values;
  unused: Unused;
}

/** The model's own answers of one reply, by target. A target named twice has failed the run, so either will do. */
function ownAnswers(dispatch: Dispatch | undefined): Map<string, Own> {
  if (!dispatch?.said || !dispatch.hum) return new Map();
  const { said, hum } = dispatch;
  if ("facts" in said)
    return new Map([
      [
        dispatch.request,
        hum.unsupported
          ? { values: null, unused: "unsupported" }
          : {
              values: [...said.facts].sort(),
              unused: hum.readable ? null : "unreadable",
            },
      ],
    ]);
  return new Map(
    said.proposals.map(({ target, values, refused }) => [
      target,
      { values: values && [...values].sort(), unused: refused },
    ]),
  );
}

/** Puts every trial's answers beside their targets. A gap in any of them is an abstention. */
export function answersOf(
  targets: readonly Target[],
  dispatches: readonly Dispatch[],
  shown: readonly Shown[],
  trials: number,
): Answered[] {
  const nth = Array.from({ length: trials }, (_, at) => at + 1);
  const requests = new Map<string, Target[]>();
  for (const target of targets)
    requests.set(target.request, [
      ...(requests.get(target.request) ?? []),
      target,
    ]);
  return [...requests].flatMap(([request, own]) => {
    const said = nth.map((trial) =>
      ownAnswers(
        dispatches.find((d) => d.request === request && d.trial === trial),
      ),
    );
    const raw = said.map(
      (answers) =>
        new Map([...answers].map(([target, { values }]) => [target, values])),
    );
    // Hum takes a list of categories whole or not at all. The facts it shows
    // leave out the zeros, so they can't say what was chosen.
    const survived = nth.map((trial, at) => {
      const seen = shown.find(
        (s) => s.request === request && s.trial === trial,
      );
      if (!seen || seen.refused) return new Map<string, Values>();
      return seen.facts ? (raw[at] ?? new Map()) : seen.placed;
    });
    const known = new Set(own.map(({ target }) => target));
    const [any] = own;
    const strays = [...new Set(raw.flatMap((answers) => [...answers.keys()]))]
      .filter((target) => /v\d+$/.test(target) && !known.has(target))
      .flatMap((target) => {
        const jobs = new Set(
          raw.flatMap((answers) =>
            (answers.get(target) ?? []).flatMap(
              (value) => jobOfAnswer(value) ?? [],
            ),
          ),
        );
        return any ? [...jobs].map((job) => ({ target, job, any })) : [];
      })
      .map(
        ({ target, job, any }): Target => ({
          ...any,
          target,
          job,
          answer: null,
          kept_back: false,
          content: "",
          as_sent: "",
        }),
      );
    const about = (target: Target, answers: ReadonlyMap<string, Values>) => {
      const said = answers.get(target.target) ?? null;
      return said && target.content === ""
        ? said.filter((value) => jobOfAnswer(value) === target.job)
        : said;
    };
    return [...own, ...strays].map((target) => ({
      ...target,
      stray: target.content === "",
      raw: raw.map((answers) => about(target, answers)),
      survived: survived.map((answers) => about(target, answers)),
      unused: said.map((answers) => answers.get(target.target)?.unused ?? null),
    }));
  });
}

const share = (part: number, whole: number) => (whole ? part / whole : null);
const isPlaced = (values: Values): values is readonly string[] =>
  values !== null && values.length > 0;

/** One trial of one job. Every number is a count of targets. */
function tally(
  answered: readonly Answered[],
  trial: number,
  which: "raw" | "survived",
) {
  const count = {
    placed: 0,
    correct: 0,
    wrong: 0,
    /** It says that no category fits, which is an answer. */
    unsupported: 0,
    /** Hum refused what it said. Under `raw`, only what names no sound answer. */
    refused_by_hum: 0,
    abstained_right: 0,
    abstained_missed: 0,
    /** Hum never asked about these, so no model could have answered. */
    missed_kept_back: 0,
  };
  for (const target of answered) {
    const said = target[which][trial] ?? null;
    const unused = target.unused[trial] ?? null;
    if (isPlaced(said)) {
      count.placed++;
      if (target.answer && same(said, target.answer)) count.correct++;
      else count.wrong++;
    } else if (target.stray) continue;
    else if (unused === "unsupported") count.unsupported++;
    else if (unused) count.refused_by_hum++;
    else if (target.answer === null) count.abstained_right++;
    else if (target.kept_back) count.missed_kept_back++;
    else count.abstained_missed++;
  }
  return {
    ...count,
    precision: share(count.correct, count.placed),
    coverage: share(count.placed, answered.filter((a) => !a.stray).length),
  };
}
type Tally = ReturnType<typeof tally>;

function side(
  answered: readonly Answered[],
  trials: number,
  which: "raw" | "survived",
) {
  const per_trial: Tally[] = Array.from({ length: trials }, (_, at) =>
    tally(answered, at, which),
  );
  const correct = per_trial.map((t) => t.correct);
  return {
    per_trial,
    correct_min: Math.min(...correct),
    correct_max: Math.max(...correct),
  };
}

export type Sample = ReturnType<typeof sampleOf>;

/** What a job can be measured on. Repeating a trial adds nothing here. */
export function sampleOf(targets: readonly Target[]) {
  const answerable = targets.filter(({ answer }) => answer !== null);
  const distinct = (of: (t: Target) => string) =>
    new Set(answerable.map(of)).size;
  return {
    targets: targets.length,
    answerable: answerable.length,
    right_to_abstain: targets.length - answerable.length,
    answerable_kept_back: answerable.filter((t) => t.kept_back).length,
    families: distinct((t) => t.family),
    families_short_of_149: Math.max(
      0,
      RULE.sure_answers_for_the_bound - distinct((t) => t.family),
    ),
    ...variety(answerable),
  };
}

/**
 * How many different questions these are. A target can differ in its sheet and
 * still look the same to the model, so the gap to 149 counts the smaller.
 */
export function variety(answerable: readonly Target[]) {
  const distinct_contents = new Set(answerable.map((t) => t.content)).size;
  const distinct_as_sent = new Set(
    answerable.filter((t) => !t.kept_back).map((t) => t.as_sent),
  ).size;
  const smaller = Math.min(distinct_contents, distinct_as_sent);
  return {
    distinct_contents,
    distinct_as_sent,
    short_of_149: Math.max(0, RULE.sure_answers_for_the_bound - smaller),
  };
}

/** The rule in `rule.ts`, on what Hum let through. */
export const isSure = ({ raw, survived }: Pick<Answered, "raw" | "survived">) =>
  raw.length >= RULE.trials_at_least &&
  isPlaced(raw[0] ?? null) &&
  raw.every((values) => same(values, raw[0] ?? null)) &&
  survived.every((values) => same(values, raw[0] ?? null));

function sureOf(answered: readonly Answered[]) {
  const sure = answered.filter(isSure);
  const wrong = new Set<string>();
  const correct = sure.filter(
    ({ raw, answer }) => answer && same(raw[0] ?? null, answer),
  ).length;
  const targets = answered.filter((a) => !a.stray).length;
  const families = new Set(sure.map(({ family }) => family));
  for (const { family, raw, answer } of sure)
    if (!answer || !same(raw[0] ?? null, answer)) wrong.add(family);
  return {
    count: sure.length,
    correct,
    /** Targets of one family share a request. A family is right when all its sure answers are. */
    families: families.size,
    families_correct: families.size - wrong.size,
    lower_bound_95_by_family: lowerBound(
      families.size - wrong.size,
      families.size,
    ),
    precision: share(correct, sure.length),
    /** Holds only if each target were independent of the others. */
    lower_bound_95_if_independent: lowerBound(correct, sure.length),
    coverage: share(sure.length, targets),
    coverage_target: null,
    meets_precision_bar: meetsBar(correct, sure.length),
  };
}

export function scoreModelJobs(
  answered: readonly Answered[],
  trials: number,
): ScoredJob[] {
  return modelJobs.flatMap((job) =>
    (["calibration", "held-out"] as const).map((group): ScoredJob => {
      const own = answered.filter((a) => a.job === job && a.group === group);
      const asked = own.filter((a) => !a.kept_back);
      const hidden = { right: 0, wrong: 0 };
      for (const { raw, survived, answer } of own)
        for (const [at, said] of raw.entries())
          if (isPlaced(said) && !same(said, survived[at] ?? null))
            hidden[answer && same(said, answer) ? "right" : "wrong"]++;
      return {
        job,
        decided_by: "model",
        group,
        sample: sampleOf(own.filter((a) => !a.stray)),
        raw: side(own, trials, "raw"),
        survived: side(own, trials, "survived"),
        not_shown_by_hum: hidden,
        same_in_every_trial: asked.filter(({ raw, unused }) => {
          const answers = raw.map((values, at) =>
            JSON.stringify(values ?? unused[at]),
          );
          return new Set(answers).size === 1;
        }).length,
        asked: asked.length,
        // A list of categories carries no group (Import rule 26), only the exact match.
        sure: isAsk(job) ? null : sureOf(own),
        wrong_targets: own
          .filter(({ raw, answer }) =>
            raw.some((said) => isPlaced(said) && !same(said, answer)),
          )
          .map(placeOf(own)),
      };
    }),
  );
}

/** Where a target is, with an equipment word by its number rather than itself. */
const placeOf =
  (own: readonly Answered[]) =>
  ({ request, target }: Answered) =>
    target.startsWith("word:")
      ? `${request} word ${own.filter((a) => a.request === request).findIndex((a) => a.target === target) + 1}`
      : target === request
        ? request
        : `${request} ${target}`;

export interface ScoredJob {
  job: ModelJob;
  decided_by: "model";
  group: Group;
  sample: Sample;
  raw: ReturnType<typeof side>;
  survived: ReturnType<typeof side>;
  /** Over all trials: answers Hum's checks refused, and right ones that change nothing. */
  not_shown_by_hum: { right: number; wrong: number };
  same_in_every_trial: number;
  asked: number;
  sure: ReturnType<typeof sureOf> | null;
  wrong_targets: string[];
}

export interface HumScore {
  job: HumJob;
  decided_by: "hum rule";
  group: Group;
  /** Times the rule was seen at work, over all trials. */
  checked: number;
  right: number;
  wrong: number;
  /** The model's answers it builds on were wrong or missing, so it had nothing to go on. */
  not_reached: number;
}

/** The counts and links behind every category, from the hand list of what the import did. */
export function expectedFact(id: string): { count: number; links: string[] } {
  if (id.startsWith("decisions."))
    return { count: decisionCounts[id] ?? 0, links: [] };
  const parts = id.split(".");
  const found = outcomes.filter(({ is, kind }) =>
    parts.every((part) => part === kind || is.includes(part)),
  );
  return {
    count: found.length,
    links: found.flatMap(({ file, rows }) =>
      rows.map((row) => `export-${file}.csv ${row}`),
    ),
  };
}

const factIsRight = (fact: ImportFact): boolean => {
  const { count, links } = expectedFact(fact.id);
  return (
    fact.count === count &&
    (fact.about === "decisions" ||
      JSON.stringify(
        fact.links
          .flatMap(({ rows }) => rows.map((r) => `${r.source} ${r.row}`))
          .sort(),
      ) === JSON.stringify([...links].sort()))
  );
};

/** Hum's own work, on the answers the model did get right. */
export function scoreHumRules(
  families: readonly (Family & { group: Group })[],
  answered: readonly Answered[],
  shown: readonly Shown[],
): HumScore[] {
  const scores = new Map<string, HumScore>();
  const add = (
    job: HumJob,
    group: Group,
    result: "right" | "wrong" | "not_reached",
  ) => {
    const key = `${job} ${group}`;
    const score = scores.get(key) ?? {
      job,
      decided_by: "hum rule",
      group,
      checked: 0,
      right: 0,
      wrong: 0,
      not_reached: 0,
    };
    score[result]++;
    if (result !== "not_reached") score.checked++;
    scores.set(key, score);
  };
  const survivedRight = (request: string, trial: number) => {
    const own = answered.filter((a) => a.request === request);
    return (is: (a: Answered) => boolean) =>
      own
        .filter(is)
        .every((a) => same(a.survived[trial - 1] ?? null, a.answer));
  };

  for (const seen of shown) {
    const family = families.find(({ id }) => id === seen.request);
    if (seen.facts) {
      const group =
        questions.find(({ id }) => id === seen.request)?.group ?? "held-out";
      for (const fact of seen.facts)
        add("ask_facts", group, factIsRight(fact) ? "right" : "wrong");
      // A count Hum leaves out must be a zero.
      const left_out = (seen.every_fact_of ?? []).filter(
        (id) =>
          !seen.facts?.some((fact) => fact.id === id) &&
          expectedFact(id).count > 0,
      );
      for (const _ of left_out) add("ask_facts", group, "wrong");
    }
    if (!family || seen.refused) continue;
    const right = survivedRight(seen.request, seen.trial);
    for (const sheet of keyedSheets(family)) {
      const key = humRulesFor(sheet);
      const made = seen.sheets.find(({ id }) => id === sheet.id);
      const kindsAgree = right(({ target }) => target === sheet.id);
      const verdict = (agrees: boolean) => (agrees ? "right" : "wrong");
      const split = JSON.stringify(made?.split ?? null);
      if (key.split && !kindsAgree) add("split", family.group, "not_reached");
      else
        add(
          "split",
          family.group,
          verdict(split === JSON.stringify(key.split)),
        );
      for (const [row, kind] of Object.entries(key.rows))
        add(
          "row_kind",
          family.group,
          kindsAgree
            ? verdict((made?.rows[row] ?? null) === kind)
            : "not_reached",
        );
      const wordsAgree = right(
        ({ target, job }) =>
          target.startsWith(`${sheet.id}c`) &&
          (job === "pm_mode" || job === "pm_interval_days"),
      );
      add(
        "pm_schedule",
        family.group,
        key.schedule && !wordsAgree
          ? "not_reached"
          : verdict(
              JSON.stringify(made?.schedule ?? null) ===
                JSON.stringify(key.schedule),
            ),
      );
    }
  }
  return [...scores.values()].sort((a, b) =>
    `${a.job} ${a.group}`.localeCompare(`${b.job} ${b.group}`),
  );
}
