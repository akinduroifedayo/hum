import type { Role } from "./roles.ts";

export interface Person {
  name: string;
  initials: string;
}

export interface Site {
  id: string;
  code: string;
  name: string;
  time_zone: string;
  currency: string;
}

export interface Session {
  person: Person;
  sites: readonly Site[];
  /** The person's role at each site, by site code. */
  roleAt: Readonly<Record<string, Role>>;
  currentSiteCode: string;
  /** The person's company-level role (Sites rule 11), if they hold one. */
  companyRole: Role | null;
}

export const sampleSession: Session = {
  person: { name: "Dana Reyes", initials: "DR" },
  sites: [
    {
      id: "00000000-0000-4000-8000-000000000d02",
      code: "D02",
      name: "Dallas Plant 02",
      time_zone: "America/Chicago",
      currency: "USD",
    },
    {
      id: "00000000-0000-4000-8000-000000000701",
      code: "T01",
      name: "Tulsa Plant 01",
      time_zone: "America/Chicago",
      currency: "USD",
    },
  ],
  roleAt: { D02: "Supervisor", T01: "Supervisor" },
  currentSiteCode: "D02",
  companyRole: null,
};

export function currentSite(session: Session): Site {
  const site = session.sites.find((s) => s.code === session.currentSiteCode);
  if (!site) throw new Error(`No site ${session.currentSiteCode} in session`);
  return site;
}

export function currentRole(session: Session): Role {
  const role = session.roleAt[session.currentSiteCode];
  if (!role) throw new Error(`No role at ${session.currentSiteCode}`);
  return role;
}

/** A copy of the session with a different role at the current site. */
export function withRole(session: Session, role: Role): Session {
  return {
    ...session,
    roleAt: { ...session.roleAt, [session.currentSiteCode]: role },
  };
}
