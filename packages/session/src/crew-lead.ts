import type { SiteCrew, SitePerson } from "./schedule.ts";

/** The members a crew's editors designated to lead it. It grants no permission. */
export interface CrewLeads {
  crew_id: string;
  person_ids: readonly string[];
}

type Crew = Pick<SiteCrew, "id" | "member_ids" | "archived_at">;
type Candidate = Pick<SitePerson, "id" | "active" | "roles">;

const mayLead = (crew: Crew, person: Candidate): boolean =>
  crew.archived_at === null &&
  crew.member_ids.includes(person.id) &&
  person.active &&
  person.roles.includes("Team lead");

/** Needs the designation and, still, everything that made them eligible. */
export function crewsLedBy<C extends Crew>(
  crews: readonly C[],
  leads: readonly CrewLeads[],
  person: Candidate,
): C[] {
  const designated = new Set(
    leads
      .filter((each) => each.person_ids.includes(person.id))
      .map((each) => each.crew_id),
  );
  return crews.filter(
    (crew) => designated.has(crew.id) && mayLead(crew, person),
  );
}

/** Who an editor may designate, in the order the people are given. */
export const crewLeadChoices = <P extends Candidate>(
  crew: Crew,
  people: readonly P[],
): P[] => people.filter((person) => mayLead(crew, person));

export type CrewLeadsProblem = "duplicate" | "not_eligible";

/** What stops a crew's whole list of leads from being saved. None clears it. */
export function crewLeadsProblem(
  crew: Crew,
  people: readonly Candidate[],
  person_ids: readonly string[],
): CrewLeadsProblem | null {
  if (new Set(person_ids).size !== person_ids.length) return "duplicate";
  const eligible = new Set(crewLeadChoices(crew, people).map(({ id }) => id));
  return person_ids.every((id) => eligible.has(id)) ? null : "not_eligible";
}
