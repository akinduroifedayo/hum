import type { Installation } from "./installation.ts";
import type { Failures, Result, WorkloadResult } from "./simulate.ts";
import {
  type Tier,
  tierNames,
  type WorkloadKey,
  workloadKeys,
  workloads,
} from "./workloads.ts";

export interface Shown {
  label: string;
  installation: Installation;
  result: Result;
}

const NONE = "not available";

const count = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Two decimals, and never a 0 for something that isn't. */
function decimal(value: number) {
  if (value > 0 && value < 0.005) return "under 0.01";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
const cost = (value: number | null) => (value === null ? NONE : decimal(value));

function time(seconds: number | null) {
  if (seconds === null) return NONE;
  return seconds < 120
    ? `${decimal(seconds)} s`
    : `${decimal(seconds / 60)} min`;
}

/** Each block carries the word itself, so a copied table still says what it is. */
const block = (title: string, lines: string[]) =>
  [`SIMULATED · ${title}`, ...lines].join("\n");

function table(title: string, head: string[], rows: string[][]) {
  const all = [head, ...rows];
  const widths = head.map((_, column) =>
    Math.max(...all.map((row) => (row[column] ?? "").length)),
  );
  return block(
    title,
    all.map((row) =>
      row
        .map((cell, column) =>
          column === 0
            ? cell.padEnd(widths[0] ?? 0)
            : cell.padStart(widths[column] ?? 0),
        )
        .join("  ")
        .trimEnd(),
    ),
  );
}

/** Whether a time is under its provisional target. */
const against = (seconds: number | null, target: number | null) =>
  seconds === null || target === null
    ? null
    : seconds < target
      ? "within"
      : "over";

const failures = (failed: Failures) =>
  Object.values(failed).reduce((total, each) => total + each, 0);

const list = (words: string[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(words);

/** Why work was held back, for an admin. Empty when nothing was. */
export function explain({ installation, result }: Shown): string[] {
  const byHand = `Work by hand carried on: ${count(result.manual.done)} tasks, the same as with no limit.`;
  if (!result.aiEnabled)
    return [
      "AI is off, so nothing used it and nothing was spent.",
      `Work by hand carried on: ${count(result.manual.done)} tasks, the same as with AI on.`,
    ];
  const { limit } = result;
  if (limit === null) return [];
  const reached = limit.alerts.map((each) => `${each}%`);
  const lines = [
    `The monthly limit is ${decimal(limit.amount)} cost units, and ${(limit.usedShare * 100).toFixed(1)}% was used.`,
    reached.length > 0
      ? `Alerts reached: ${list(reached)}.`
      : "No alert was reached.",
  ];
  if (!limit.stopped) return [...lines, "Nothing was held back."];
  const order = installation.priority.map((tier: Tier) => tierNames[tier]);
  lines.push(
    "The next task might not have fitted, so new work that costs anything stopped.",
    `Work is paid for in this order: ${order.join("; ")}.`,
  );
  for (const key of workloadKeys) {
    const { planned, notStarted } = result.workloads[key];
    const first = workloads[key].tier === installation.priority[0];
    const why = first
      ? "the limit was reached"
      : "more important work came first";
    if (notStarted > 0)
      lines.push(
        `${workloads[key].purpose}: ${count(notStarted)} of ${count(planned)} held back, because ${why}.`,
      );
  }
  return [...lines, byHand];
}

const NOTES = [
  "Every number comes from invented fixtures. Nothing was measured, and no AI was called.",
  "Cost units are made up. They are not money, and this sets no price.",
];

export function printComparison(shown: Shown[]) {
  const names = shown.map(({ label }) => label);
  const rows = (cell: (each: WorkloadResult, key: WorkloadKey) => string) =>
    workloadKeys.map((key) => [
      workloads[key].purpose,
      ...shown.map(({ result }) => cell(result.workloads[key], key)),
    ]);
  const row = (name: string, cell: (result: Result) => string) => [
    name,
    ...shown.map(({ result }) => cell(result)),
  ];
  const all =
    (pick: (each: WorkloadResult) => number) =>
    ({ workloads: each }: Result) =>
      count(workloadKeys.reduce((total, key) => total + pick(each[key]), 0));
  const share = (part: number, { cost: { total } }: Result) =>
    total === 0
      ? decimal(part)
      : `${decimal(part)} (${((part / total) * 100).toFixed(1)}%)`;

  return [
    block("Costs and waiting times for one invented month", [
      ...NOTES,
      ...shown.map(
        ({ label, installation }) => `${label}: ${installation.about}`,
      ),
    ]),
    table(
      "The month as a whole",
      ["", ...names],
      [
        row(
          "Tasks asked for",
          all((each) => each.planned),
        ),
        row(
          "Held back or AI off",
          all((each) => each.notStarted),
        ),
        row(
          "Succeeded",
          all((each) => each.succeeded),
        ),
        row(
          "Failed",
          all((each) => failures(each.failed)),
        ),
        row(
          "Extra tries",
          all((each) => each.retries),
        ),
        row(
          "Sent to a fallback",
          all((each) => each.fallbacks),
        ),
        row(
          "Minutes of recordings heard",
          all((each) => each.speechMinutes),
        ),
        row(
          "Pages read",
          all((each) => each.pages),
        ),
        row("Gigabytes kept", ({ workloads: each }) =>
          decimal(
            workloadKeys.reduce((sum, key) => sum + each[key].storedGb, 0),
          ),
        ),
        row("Cost, all of it", (result) => cost(result.cost.total)),
        row("Cost per successful task", (result) =>
          cost(result.costPerSuccess),
        ),
        row("Tasks done by hand, no AI", (result) => count(result.manual.done)),
        row("By hand, median time", (result) =>
          time(result.manual.medianSeconds),
        ),
        row("By hand, 95th percentile time", (result) =>
          time(result.manual.p95Seconds),
        ),
      ],
    ),
    table(
      "Median time, from asking to an answer or a failure",
      ["", ...names],
      rows((each) => time(each.medianSeconds)),
    ),
    table(
      "95th percentile time, from asking to an answer or a failure",
      ["", ...names],
      rows((each) => time(each.p95Seconds)),
    ),
    table(
      "Times against provisional targets (median, 95th percentile)",
      ["", "Target", ...names],
      workloadKeys.map((key) => {
        const { purpose, targetSeconds: target } = workloads[key];
        return [
          purpose,
          target === null ? "none set" : `under ${target} s`,
          ...shown.map(({ result }) => {
            const { medianSeconds, p95Seconds } = result.workloads[key];
            const median = against(medianSeconds, target);
            return median === null
              ? "-"
              : `${median}, ${against(p95Seconds, target)}`;
          }),
        ];
      }),
    ),
    table(
      "Cost per successful task, failed tasks and storage included",
      ["", ...names],
      rows((each) => cost(each.costPerSuccess)),
    ),
    table(
      "Cost by purpose",
      ["", ...names],
      [
        ...workloadKeys.map((key) =>
          row(workloads[key].purpose, (result) => {
            const { total, storage } = result.workloads[key].cost;
            return share(total - storage, result);
          }),
        ),
        row("Keeping recordings, documents and answers", (result) =>
          share(result.cost.storage, result),
        ),
        row("Fixed running costs", (result) =>
          share(result.cost.fixed, result),
        ),
        row("All of it", (result) => share(result.cost.total, result)),
      ],
    ),
    table(
      "Tasks that failed, and what they cost",
      ["", ...names],
      rows(
        (each) =>
          `${count(failures(each.failed))} (${decimal(each.cost.onFailedTasks)})`,
      ),
    ),
    ...shown.flatMap((each) => {
      const lines = explain(each);
      return lines.length > 0
        ? [block(`Limits and reductions, ${each.label}`, lines)]
        : [];
    }),
  ].join("\n\n");
}

const REASONS: Record<keyof Failures, string> = {
  triesUsedUp: "every try was turned away and no fallback is set up",
  noQualifiedFallback:
    "every try was turned away and there is no qualified alternative, so none was used",
  fallbackBusy: "every try was turned away, and so was the fallback",
  lost: "the connection was cut, so it was not sent again",
  unusable: "the answer failed Hum's checks",
};

/** What the cases change is asking simple questions, so that is what they show. */
export function printCases(shown: (Shown & { what: string })[]) {
  return [
    block("Failure cases on the small invented installation", NOTES),
    ...shown.map((each) => {
      const { succeeded, started, failed } = each.result.workloads.chat;
      return block(`Case ${each.label}`, [
        `What changes: ${each.what}.`,
        `Simple questions: ${count(succeeded)} of ${count(started)} started were answered.`,
        ...Object.entries(REASONS).flatMap(([reason, words]) => {
          const number = failed[reason as keyof Failures];
          return number > 0 ? [`${count(number)} failed: ${words}.`] : [];
        }),
        ...explain(each),
      ]);
    }),
    table(
      "Simple questions in each case",
      [
        "",
        "Started",
        "Answered",
        "Extra tries",
        "Fallbacks",
        "Median",
        "95th percentile",
        "Cost",
        "Cost per success",
      ],
      shown.map(({ label, result }) => {
        const { chat } = result.workloads;
        return [
          label,
          count(chat.started),
          count(chat.succeeded),
          count(chat.retries),
          count(chat.fallbacks),
          time(chat.medianSeconds),
          time(chat.p95Seconds),
          cost(chat.cost.total),
          cost(chat.costPerSuccess),
        ];
      }),
    ),
    table(
      "The whole month in each case",
      ["", "Cost", "Cost per success", "Done by hand", "By hand, median"],
      shown.map(({ label, result }) => [
        label,
        cost(result.cost.total),
        cost(result.costPerSuccess),
        count(result.manual.done),
        time(result.manual.medianSeconds),
      ]),
    ),
  ].join("\n\n");
}

/** The same results for a program, with every part marked. */
export function toJson(shown: (Shown & { case?: string; what?: string })[]) {
  const installations = shown.map((each) => ({
    label: each.label,
    ...(each.case ? { case: each.case, what: each.what } : {}),
    explanation: explain(each),
    ...each.result,
    workloads: Object.fromEntries(
      workloadKeys.map((key) => {
        const result = each.result.workloads[key];
        const { purpose, targetSeconds, operations } = workloads[key];
        return [
          key,
          {
            ...result,
            purpose,
            operations: Object.keys(operations),
            provisionalTarget:
              targetSeconds === null
                ? null
                : {
                    underSeconds: targetSeconds,
                    median: against(result.medianSeconds, targetSeconds),
                    p95: against(result.p95Seconds, targetSeconds),
                  },
          },
        ];
      }),
    ),
  }));
  return JSON.stringify(
    { simulated: true, notes: NOTES, installations },
    // Adding many small costs leaves noise far past the last digit that means anything.
    (_, value) =>
      typeof value === "number" ? Number(value.toFixed(6)) : value,
    2,
  );
}
