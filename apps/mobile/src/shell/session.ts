import { type Role, type Session, sampleSession } from "@hum/session";

export const samplePeopleCount = 12;

export function shortName(name: string): string {
  const [first = "", ...rest] = name.split(" ");
  const last = rest.at(-1);
  return last ? `${first[0]}. ${last}` : first;
}

/** The session with `role` at every site, for the development role preview. */
export function previewAs(
  role: Role,
  session: Session = sampleSession,
): Session {
  return {
    ...session,
    roleAt: Object.fromEntries(session.sites.map((s) => [s.code, role])),
  };
}
