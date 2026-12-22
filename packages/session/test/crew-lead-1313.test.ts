import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type CrewLeads,
  crewLeadChoices,
  crewLeadsProblem,
  crewsLedBy,
  type Role,
  type SiteCrew,
  type SitePerson,
} from "../src/index.ts";

const crew = (id: string, over: Partial<SiteCrew> = {}): SiteCrew => ({
  id,
  site_id: "site-1",
  name: `Crew ${id}`,
  shift_id: null,
  member_ids: ["lee", "tess"],
  archived_at: null,
  version: 1,
  ...over,
});
const person = (
  id: string,
  roles: Role[],
  over: Partial<SitePerson> = {},
): SitePerson => ({ id, name: id, roles, active: true, ...over });

const lee = person("lee", ["Team lead"]);
const tess = person("tess", ["Technician"]);
const leads = (...person_ids: string[]): CrewLeads[] => [
  { crew_id: "a", person_ids },
];
const led = (
  crews: SiteCrew[],
  given: CrewLeads[],
  who: SitePerson = lee,
): string[] => crewsLedBy(crews, given, who).map((c) => c.id);

it("gives a Team lead in two crews only the one they are designated to lead", () => {
  assert.deepEqual(led([crew("a"), crew("b")], leads("lee")), ["a"]);
});

it("never takes membership or the role alone as leading a crew", () => {
  assert.deepEqual(led([crew("a"), crew("b")], []), []);
  assert.deepEqual(led([crew("a")], leads("tess")), []);
});

it("stops counting a designation once any condition behind it ends", () => {
  const cases: [what: string, crew: SiteCrew, who: SitePerson][] = [
    ["archived crew", crew("a", { archived_at: "2026-12-22T08:00:00Z" }), lee],
    ["left the crew", crew("a", { member_ids: ["tess"] }), lee],
    ["access ended", crew("a"), { ...lee, active: false }],
    ["role withdrawn", crew("a"), { ...lee, roles: ["Technician"] }],
    ["Supervisor only", crew("a"), { ...lee, roles: ["Supervisor"] }],
  ];
  for (const [what, at, who] of cases)
    assert.deepEqual(led([at], leads("lee"), who), [], what);
});

it("offers an editor only the members who may lead", () => {
  const outsider = person("omar", ["Team lead"]);
  const people = [tess, outsider, lee];
  assert.deepEqual(crewLeadChoices(crew("a"), people), [lee]);
  assert.deepEqual(
    crewLeadChoices(crew("a", { archived_at: "2026-12-22T08:00:00Z" }), people),
    [],
  );
});

it("accepts several leads or none, and refuses a repeat or someone who may not lead", () => {
  const second = person("mia", ["Team lead"]);
  const at = crew("a", { member_ids: ["lee", "mia", "tess"] });
  const people = [lee, second, tess];
  assert.equal(crewLeadsProblem(at, people, ["lee", "mia"]), null);
  assert.equal(crewLeadsProblem(at, people, []), null);
  assert.equal(crewLeadsProblem(at, people, ["lee", "lee"]), "duplicate");
  assert.equal(crewLeadsProblem(at, people, ["tess"]), "not_eligible");
  assert.equal(crewLeadsProblem(at, people, ["gone"]), "not_eligible");
});
