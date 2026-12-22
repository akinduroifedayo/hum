import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  backlogViewSettings,
  type HomeAudience,
  type HomeDefaultCard,
  homeStartOf,
  openingBacklogView,
  openingPmComplianceView,
  parseHomeChoice,
  parseHomeDefault,
  parseHomeDefaults,
  parseHomeStart,
  parseSaveHomeDefault,
  SavedViewProblem,
  type SaveHomeDefault,
} from "../src/index.ts";

const id = (n: number) => `30000000-0000-4000-8000-${`${n}`.padStart(12, "0")}`;
const card = (n: number, audience: HomeAudience): HomeDefaultCard => ({
  id: id(n),
  revision: 1,
  name: `Layout ${n}`,
  summary: "Backlog first",
  audience,
});
const team = card(1, { level: "team", crew_id: id(90) });
const otherTeam = card(2, { level: "team", crew_id: id(91) });
const role = card(3, { level: "role", role: "Planner" });
const otherRole = card(4, { level: "role", role: "Supervisor" });
const site = card(5, { level: "site" });
const otherSite = card(6, { level: "site" });

const start = (
  defaults: HomeDefaultCard[],
  more: Partial<Parameters<typeof homeStartOf>[0]> = {},
) => homeStartOf({ preference: null, hasOwn: false, defaults, ...more });

describe("where Home starts", () => {
  it("takes team, then role, then site, then the built-in role layout", () => {
    assert.deepEqual(start([site, role, team]), {
      kind: "default",
      default: team,
    });
    assert.deepEqual(start([site, role]), { kind: "default", default: role });
    assert.deepEqual(start([site]), { kind: "default", default: site });
    assert.deepEqual(start([]), { kind: "role" });
  });

  it("asks about a tie at the highest matching level only", () => {
    assert.deepEqual(start([site, team, role, otherTeam]), {
      kind: "choose",
      options: [team, otherTeam],
    });
    assert.deepEqual(start([team, role, otherRole, site, otherSite]), {
      kind: "default",
      default: team,
    });
  });

  it("puts a person's own Home and choice before anything published", () => {
    const all = [team, otherTeam, role, site];
    assert.deepEqual(start(all, { hasOwn: true }), { kind: "own" });
    assert.deepEqual(start(all, { preference: { kind: "own" } }), {
      kind: "own",
    });
    assert.deepEqual(
      start(all, {
        hasOwn: true,
        preference: { kind: "default", id: site.id },
      }),
      { kind: "default", default: site },
    );
  });

  it("passes over a chosen default the person may no longer open", () => {
    const preference = { kind: "default", id: otherTeam.id } as const;
    assert.deepEqual(start([role, site], { preference }), {
      kind: "default",
      default: role,
    });
    assert.deepEqual(start([role, site], { preference, hasOwn: true }), {
      kind: "own",
    });
  });
});

const save: SaveHomeDefault = {
  revision: 0,
  name: "Weekday start",
  summary: "Backlog beside PM compliance",
  audience: { level: "role", role: "Planner" },
  widgets: [
    {
      kind: "pm_compliance",
      name: "PM compliance",
      size: "large",
      settings: openingPmComplianceView,
    },
    {
      kind: "backlog",
      name: "Backlog",
      size: "small",
      settings: backlogViewSettings(openingBacklogView),
    },
  ],
};
const [compliance, backlog] = save.widgets;

const refused = (body: unknown, field: string) =>
  assert.throws(
    () => parseSaveHomeDefault(body),
    (err) => err instanceof SavedViewProblem && err.field === field,
  );

describe("publishing a default", () => {
  it("keeps the sections in the order given", () => {
    assert.deepEqual(parseSaveHomeDefault(save), save);
    assert.deepEqual(
      parseSaveHomeDefault({ ...save, name: "  Weekday start " }).name,
      "Weekday start",
    );
  });

  it("takes each audience whole, and only roles that can read a site", () => {
    for (const audience of [
      { level: "team", crew_id: id(90) },
      { level: "site" },
    ])
      assert.deepEqual(
        parseSaveHomeDefault({ ...save, audience }).audience,
        audience,
      );
    for (const audience of [
      { level: "team" },
      { level: "team", crew_id: "night" },
      { level: "role", role: "Requester" },
      { level: "role", role: "Owner" },
      { level: "site", role: "Planner" },
      { level: "company" },
      null,
    ])
      refused({ ...save, audience }, "audience");
  });

  it("refuses a pin, a saved view or a result inside a widget", () => {
    for (const extra of [
      { pin_id: id(7) },
      { view_id: id(7) },
      { id: id(7) },
      { count: 24 },
    ])
      refused({ ...save, widgets: [{ ...backlog, ...extra }] }, "widgets");
    refused(
      {
        ...save,
        widgets: [
          { ...backlog, settings: { ...backlog?.settings, orders: [] } },
        ],
      },
      "settings",
    );
  });

  it("names what it can't read", () => {
    refused({ ...save, name: " " }, "name");
    refused({ ...save, summary: "" }, "summary");
    refused({ ...save, summary: "x".repeat(201) }, "summary");
    refused({ ...save, revision: -1 }, "revision");
    refused({ ...save, widgets: [] }, "widgets");
    refused({ ...save, widgets: Array(25).fill(compliance) }, "widgets");
    refused({ ...save, widgets: [{ ...backlog, size: "huge" }] }, "widgets");
  });
});

describe("what a client reads", () => {
  const { widgets, ...head } = save;
  const whole = { ...head, id: id(1), revision: 2, widgets };

  it("reads a default, the published list and a start", () => {
    assert.deepEqual(parseHomeDefault(whole), whole);
    assert.deepEqual(parseHomeDefaults({ defaults: [whole] }), [whole]);
    for (const kind of [
      { kind: "own" },
      { kind: "role" },
      { kind: "default", default: team },
      { kind: "choose", options: [team, otherTeam] },
    ]) {
      const answer = {
        start: kind,
        defaults: [team, otherTeam],
        has_own: true,
      };
      assert.deepEqual(parseHomeStart(answer), answer);
    }
  });

  it("refuses a start it can't show", () => {
    for (const bad of [
      null,
      { start: { kind: "role" }, defaults: [] },
      {
        start: { kind: "choose", options: [team] },
        defaults: [],
        has_own: false,
      },
      { start: { kind: "tour" }, defaults: [], has_own: false },
      {
        start: { kind: "role" },
        defaults: [{ ...team, revision: 0 }],
        has_own: false,
      },
    ])
      assert.throws(() => parseHomeStart(bad));
    assert.throws(() => parseHomeDefault({ ...whole, widgets: null }));
  });

  it("reads a choice of a default at the revision previewed", () => {
    const chosen = { kind: "default", id: id(1), revision: 2 } as const;
    assert.deepEqual(parseHomeChoice(chosen), chosen);
    assert.deepEqual(parseHomeChoice({ kind: "own" }), { kind: "own" });
    for (const bad of [
      null,
      { kind: "role" },
      { kind: "own", id: id(1) },
      { kind: "default", id: id(1) },
      { kind: "default", id: id(1), revision: 0 },
    ])
      assert.throws(() => parseHomeChoice(bad), SavedViewProblem);
  });
});
