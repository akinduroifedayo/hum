import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type Action,
  can,
  level,
  type Role,
  roles,
  stopGrantCounts,
} from "./roles.ts";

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
  /**
   * Every role the person holds at each site, by site code: their roles
   * there plus their company-level role. Roles combine (Foundation rule 10).
   */
  rolesAt: Readonly<Record<string, readonly Role[]>>;
  /** Codes of the sites where they may record a stop without a work order (#1734). */
  recordsStopsAt?: readonly string[];
  currentSiteCode: string;
  companyRole: Role | null;
  /**
   * A contractor guest (#176): no role anywhere, one site, only the work
   * orders assigned to them, until `ends_on` (the site's day). Absent for
   * staff.
   */
  guest?: { ends_on: string };
}

export const sampleSession: Session = perLanguage(() => ({
  person: {
    name: t("session.sample-session.sampleSession.person.name"),
    initials: "DR",
  },
  sites: [
    {
      id: "00000000-0000-4000-8000-000000000d02",
      code: "D02",
      name: t("session.sample-session.sampleSession.sites.name"),
      time_zone: "America/Chicago",
      currency: "USD",
    },
    {
      id: "00000000-0000-4000-8000-000000000701",
      code: "T01",
      name: t("session.sample-session.sampleSession.sites.name.2"),
      time_zone: "America/Chicago",
      currency: "USD",
    },
  ],
  rolesAt: { D02: ["Supervisor"], T01: ["Supervisor"] },
  currentSiteCode: "D02",
  companyRole: null,
}));

export function currentSite(session: Session): Site {
  const site = session.sites.find((s) => s.code === session.currentSiteCode);
  if (!site) throw new Error(`No site ${session.currentSiteCode} in session`);
  return site;
}

/** The one role shown for a site: the last role held there in the spec's order. */
export function roleShownAt(session: Session, code: string): Role | null {
  const held = session.rolesAt[code] ?? [];
  return [...roles].reverse().find((r) => held.includes(r)) ?? null;
}

/** The role shown for the current site. Never decides what the person may do. */
export function currentRole(session: Session): Role {
  const role = roleShownAt(session, session.currentSiteCode);
  if (!role) throw new Error(`No role at ${session.currentSiteCode}`);
  return role;
}

/**
 * Whether any role the person holds at the current site allows `action`. A
 * company-level-only row counts the company role alone (Foundation rule 12).
 */
export function mayHere(session: Session, action: Action): boolean {
  if (action === "recordStopWithoutWorkOrder")
    return stopGrantCounts(
      session.rolesAt[session.currentSiteCode] ?? [],
      session.recordsStopsAt?.includes(session.currentSiteCode),
    );
  if (level(action) === "company")
    return session.companyRole !== null && can(session.companyRole, action);
  return (session.rolesAt[session.currentSiteCode] ?? []).some((r) =>
    can(r, action),
  );
}

/** A copy of the session holding only `role` at the current site. */
export function withRole(session: Session, role: Role): Session {
  return {
    ...session,
    rolesAt: { ...session.rolesAt, [session.currentSiteCode]: [role] },
  };
}
