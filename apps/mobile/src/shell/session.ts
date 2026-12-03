import { type Role, type Session, sampleSession } from "@hum/session";

export const samplePeopleCount = 12;

export function shortName(name: string): string {
  const [first = "", ...rest] = name.split(" ");
  const last = rest.at(-1);
  return last ? `${first[0]}. ${last}` : first;
}

export function previewAs(role: Role): Session {
  return {
    ...sampleSession,
    roleAt: Object.fromEntries(sampleSession.sites.map((s) => [s.code, role])),
  };
}
