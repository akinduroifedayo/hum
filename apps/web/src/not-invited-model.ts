import type {
  Emailing,
  ImportedInviteResult,
  IssuedLink,
  NotInvitedPerson,
} from "@hum/session";
import { linkUrl } from "./links.ts";

/** Why someone picked for an invite has none, shown on their row. */
export type InviteReason = Exclude<
  ImportedInviteResult["status"],
  "invited" | "already_invited"
>;

/** Who is ticked, each with why their last invite didn't go through. */
export type Ticked = ReadonlyMap<string, InviteReason | null>;

export type Reachable = NotInvitedPerson & { email: string };

export function splitByEmail(people: readonly NotInvitedPerson[]): {
  ready: Reachable[];
  missing: NotInvitedPerson[];
} {
  const ready: Reachable[] = [];
  const missing: NotInvitedPerson[] = [];
  for (const person of people) {
    if (person.email === null) missing.push(person);
    else ready.push({ ...person, email: person.email });
  }
  return { ready, missing };
}

export interface InviteOutcome {
  invited: {
    person: NotInvitedPerson;
    link: IssuedLink;
    emailing: Emailing | null;
  }[];
  /** An earlier try reached them, so there is no link to show again. */
  already: NotInvitedPerson[];
  failed: { person: NotInvitedPerson; reason: InviteReason }[];
}

/** Every person sent is in one of the three; a result left out has failed. */
export function inviteOutcome(
  sent: readonly NotInvitedPerson[],
  results: readonly ImportedInviteResult[],
): InviteOutcome {
  const byId = new Map(results.map((r) => [r.id, r]));
  const outcome: InviteOutcome = { invited: [], already: [], failed: [] };
  for (const person of sent) {
    const result = byId.get(person.id);
    if (result?.status === "invited")
      outcome.invited.push({
        person,
        link: result.link,
        emailing: result.emailing,
      });
    else if (result?.status === "already_invited") outcome.already.push(person);
    else outcome.failed.push({ person, reason: result?.status ?? "failed" });
  }
  return outcome;
}

/** Who stays ticked after an answer: those it failed, and those with no email, whose row says so. */
export function stillTicked(
  outcome: InviteOutcome,
  missing: readonly NotInvitedPerson[],
): Ticked {
  return new Map<string, InviteReason | null>([
    ...missing.map((p) => [p.id, null] as const),
    ...outcome.failed.map((f) => [f.person.id, f.reason] as const),
  ]);
}

/** What `Copy all` copies: a line for each person, named so each gets their own. */
export function allLinks(
  origin: string,
  invited: InviteOutcome["invited"],
): string {
  return invited
    .map(({ person, link }) => `${person.name}: ${linkUrl(origin, link)}`)
    .join("\n");
}
