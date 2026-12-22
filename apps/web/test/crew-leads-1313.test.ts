import assert from "node:assert/strict";
import { it } from "node:test";
import type { SiteCrew, SitePerson } from "@hum/session";
import { createScheduleApi } from "../src/schedule-api.ts";
import {
  crewChanges,
  crewInputOf,
  draftOfCrew,
  emptyCrewDraft,
  leadChoices,
  scheduleFailureText,
  toggleLead,
  toggleMember,
} from "../src/schedule-model.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";
const DANA = "00000000-0000-4000-8000-00000000da0a";
const MARCO = "00000000-0000-4000-8000-00000000a1c0";
const LUIS = "00000000-0000-4000-8000-0000000010e5";
const GONE = "00000000-0000-4000-8000-00000000901e";

const dana: SitePerson = {
  id: DANA,
  name: "Dana Reyes",
  roles: ["Team lead"],
  active: true,
};
const marco: SitePerson = { ...dana, id: MARCO, name: "Marco Vélez" };
const luis: SitePerson = {
  ...dana,
  id: LUIS,
  name: "Luis Ortega",
  roles: ["Technician"],
};
const people = [dana, luis, marco];
const crew: SiteCrew = {
  id: "00000000-0000-4000-8000-0000000c0e0a",
  site_id: SITE,
  name: "Crew A",
  shift_id: null,
  member_ids: [DANA, LUIS],
  lead_ids: [DANA],
  archived_at: null,
  version: 2,
};
const names = (choices: { name: string }[]) => choices.map((c) => c.name);

it("offers only the draft's members who are Team leads, as members change", () => {
  const draft = draftOfCrew(crew);
  assert.deepEqual(names(leadChoices(draft, crew, people)), ["Dana Reyes"]);
  assert.deepEqual(
    names(leadChoices(toggleMember(draft, MARCO), crew, people)),
    ["Dana Reyes", "Marco Vélez"],
  );
  assert.deepEqual(leadChoices(emptyCrewDraft(), null, people), []);
});

it("designates a lead on a new crew and sends them with it", () => {
  const draft = toggleLead(toggleMember(emptyCrewDraft(), DANA), DANA);
  assert.deepEqual(names(leadChoices(draft, null, people)), ["Dana Reyes"]);
  assert.deepEqual(crewInputOf({ ...draft, name: "Crew B" }), {
    name: "Crew B",
    shift_id: null,
    member_ids: [DANA],
    lead_ids: [DANA],
  });
});

it("sends an empty list to clear the leads, and nothing when they stay", () => {
  const draft = draftOfCrew(crew);
  assert.deepEqual(crewChanges(toggleLead(draft, DANA), crew), {
    lead_ids: [],
  });
  assert.deepEqual(crewChanges({ ...draft, name: "Crew C" }, crew), {
    name: "Crew C",
  });
  const { lead_ids: _, ...without } = crew;
  assert.deepEqual(crewChanges(draftOfCrew(without), without), {});
});

it("clears a designation with the membership, and adding them back doesn't restore it", () => {
  const off = toggleMember(draftOfCrew(crew), DANA);
  assert.deepEqual(crewChanges(off, crew), {
    member_ids: [LUIS],
    lead_ids: [],
  });
  assert.deepEqual(leadChoices(off, crew, people), []);
  assert.deepEqual(toggleMember(off, DANA).lead_ids, []);
});

it("keeps a saved lead who can't lead now on the list until an editor clears them", () => {
  const cases: [what: string, now: SitePerson[], name: string][] = [
    ["role lost", [{ ...dana, roles: ["Technician"] }, luis], "Dana Reyes"],
    ["access ended", [{ ...dana, active: false }, luis], "Dana Reyes"],
    ["left the site", [luis], "Someone no longer at this site"],
  ];
  const draft = draftOfCrew(crew);
  for (const [what, now, name] of cases) {
    const row = [{ id: DANA, name, eligible: false }];
    assert.deepEqual(leadChoices(draft, crew, now), row, what);
    const cleared = toggleLead(draft, DANA);
    assert.deepEqual(leadChoices(cleared, crew, now), row, what);
    assert.deepEqual(crewChanges(cleared, crew), { lead_ids: [] }, what);
  }
});

it("reads the saved leads back from Hum", async () => {
  const sent: unknown[] = [];
  const api = createScheduleApi(async (path, init) => {
    sent.push([path, init?.method, JSON.parse(String(init?.body))]);
    return Response.json({ ...crew, lead_ids: [], version: 3 });
  });
  const saved = await api.updateCrew(SITE, crew.id, {
    lead_ids: [],
    version: 2,
  });
  assert.deepEqual(sent, [
    [
      `/api/sites/${SITE}/crews/${crew.id}`,
      "PATCH",
      { lead_ids: [], version: 2 },
    ],
  ]);
  assert.ok(saved.ok);
  assert.deepEqual(saved.value.lead_ids, []);

  const setup = await createScheduleApi(async () =>
    Response.json({ time_zone: "UTC", shifts: [], crews: [crew], people }),
  ).setup(SITE);
  assert.ok(setup.ok);
  assert.deepEqual(setup.value.crews[0]?.lead_ids, [DANA]);
});

it("puts a refused lead beside the crew leads", async () => {
  const refused = async (body: unknown) => {
    const result = await createScheduleApi(async () =>
      Response.json(body, { status: 400 }),
    ).updateCrew(SITE, crew.id, { lead_ids: [GONE], version: 2 });
    assert.ok(!result.ok);
    return scheduleFailureText(result.error);
  };
  assert.deepEqual(await refused({ error: "site_crew_lead_invalid" }), {
    field: "lead_ids",
    text: "Someone picked can’t lead this crew. A crew lead is a member with the Team lead role here. Untick them and save again.",
  });
  assert.deepEqual(
    await refused({
      error: "invalid",
      field: "lead_ids",
      problem: "duplicate",
    }),
    { field: "lead_ids", text: "Each person can lead a crew once." },
  );
});
