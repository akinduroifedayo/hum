import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import {
  groupReportChart,
  newReportChart,
  parseReportDefinition,
  parseReportDeletion,
  parseTrashReport,
  type ReportDefinition,
  ReportProblem,
  redirectReportLinks,
  reportLinksFit,
  startReportPages,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OLD, NEW, OTHER] = [id(1), id(2), id(3)];

const dated = newReportChart(id(10), "pm_compliance");
const byStatus = groupReportChart(
  newReportChart(id(11), "backlog_count"),
  "status",
);
const linking: ReportDefinition = {
  charts: [dated, byStatus],
  pages: {
    ...startReportPages([dated, byStatus], randomUUID),
    links: [
      { from: dated.id, report: OLD, pass: { dates: true, filters: [] } },
      {
        from: byStatus.id,
        report: OTHER,
        pass: { dates: false, filters: [] },
      },
    ],
  },
};
const linksOf = ({ pages }: ReportDefinition) =>
  pages?.links.map(({ from, report }) => [from, report]);

it("redirects or drops only the links that open the deleted report", () => {
  const moved = redirectReportLinks(linking, OLD, NEW);
  assert.deepEqual(linksOf(moved), [
    [dated.id, NEW],
    [byStatus.id, OTHER],
  ]);
  const dropped = redirectReportLinks(linking, OLD, null);
  assert.deepEqual(linksOf(dropped), [[byStatus.id, OTHER]]);
  for (const each of [moved, dropped])
    assert.deepEqual(parseReportDefinition(each), each);
  assert.deepEqual(redirectReportLinks({ charts: [dated] }, OLD, null), {
    charts: [dated],
  });
});

it("fits a replacement only when it takes all that the link passes", () => {
  const backlog = { charts: [newReportChart(id(20), "backlog_count")] };
  const compliance = { charts: [newReportChart(id(21), "pm_compliance")] };
  assert.equal(reportLinksFit(linking, OLD, compliance), true);
  assert.equal(reportLinksFit(linking, OLD, backlog), false);
  assert.equal(reportLinksFit(linking, OTHER, backlog), true);
  assert.equal(reportLinksFit(linking, OTHER, compliance), false);
});

it("reads one whole choice for each dependent, or refuses", () => {
  const choices = [
    { kind: "link", id: OLD, action: "replace", report: NEW },
    { kind: "link", id: NEW, action: "copy", name: "My copy" },
    { kind: "pin", id: NEW, action: "remove" },
    { kind: "schedule", id: NEW, action: "leave" },
    { kind: "pin", id: OLD, action: "copy", revision: 2, name: "Mine" },
    {
      kind: "pin",
      id: OTHER,
      action: "replace",
      revision: 1,
      report: NEW,
      chart: id(10),
    },
  ];
  const asked = { revision: 3, choices };
  assert.deepEqual(parseTrashReport(asked), asked);
  for (const broken of [
    [choices[0], choices[0]],
    [{ kind: "link", id: OLD, action: "replace" }],
    [{ kind: "link", id: OLD, action: "remove", report: NEW }],
    [{ kind: "link", id: OLD, action: "copy", name: " " }],
    [{ kind: "pin", id: OLD, action: "copy", name: "Mine" }],
    [{ kind: "pin", id: OLD, action: "replace", revision: 1, report: NEW }],
    [{ kind: "pin", id: OLD, action: "replace", report: NEW, chart: id(10) }],
    [{ kind: "link", id: OLD, action: "copy", revision: 1, name: "Mine" }],
    [{ kind: "email", id: OLD, action: "leave" }],
    [{ kind: "link", id: "x", action: "leave" }],
  ])
    assert.throws(
      () => parseTrashReport({ revision: 3, choices: broken }),
      ReportProblem,
    );
});

it("reads what a deletion affects", () => {
  const deletion = {
    revision: 2,
    dependents: [
      { kind: "link", id: OLD, name: "Line repairs", actions: ["leave"] },
      { kind: "pin", id: OLD, name: "Mine", revision: 4, actions: ["copy"] },
    ],
  };
  assert.deepEqual(parseReportDeletion(deletion), deletion);
  assert.throws(
    () =>
      parseReportDeletion({
        revision: 2,
        dependents: [{ kind: "pin", id: OLD, name: "Mine", actions: ["copy"] }],
      }),
    ReportProblem,
  );
  assert.throws(() =>
    parseReportDeletion({
      revision: 2,
      dependents: [{ kind: "link", id: OLD, name: "x", actions: ["erase"] }],
    }),
  );
});
