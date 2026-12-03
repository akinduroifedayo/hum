import {
  currentRole,
  currentSite,
  type ManageItem,
  manageGroup,
  type Role,
  type Session,
  type Site,
} from "@hum/session";
import { sheet, sheetLinks } from "./copy.ts";
import { samplePeopleCount } from "./session.ts";

export type LinkId = keyof typeof sheetLinks;

export type SheetRow =
  | { kind: "site"; site: Site; role: Role; current: boolean }
  /** Opens a screen of its own rather than saying it is coming later. */
  | { kind: "screen"; id: "sites"; label: string }
  | {
      kind: "link";
      id: LinkId;
      label: string;
      count: number | null;
      message: string;
    }
  | { kind: "sign-out"; label: string };

export interface SheetGroup {
  id: "site" | "manage" | "account";
  title: string | null;
  rows: SheetRow[];
}

function link(id: LinkId): SheetRow {
  const count = id === "people" ? samplePeopleCount : null;
  return { kind: "link", id, count, ...sheetLinks[id] };
}

const manageRows: Record<ManageItem, SheetRow> = {
  "Sites & locations": { kind: "screen", id: "sites", label: sheet.sites },
  Locations: link("locations"),
  "People & roles": link("people"),
  "Audit trail": link("audit"),
};

/** `Technician · Dallas Plant 02`, or `Admin · all sites` for a company-level role. */
export function accountLine(session: Session): string {
  return session.companyRole
    ? `${session.companyRole} · ${sheet.allSites}`
    : `${currentRole(session)} · ${currentSite(session).name}`;
}

/**
 * A site row's second line. At large text the check mark sits far from the
 * name, so the current site also says so in words (50-11).
 */
export function siteDetail(
  row: { role: Role; current: boolean },
  largeText: boolean,
): string {
  return row.current && largeText
    ? `${row.role} · ${sheet.currentSite}`
    : row.role;
}

export function sheetGroups(session: Session): SheetGroup[] {
  const groups: SheetGroup[] = [
    {
      id: "site",
      title: sheet.siteGroup,
      rows: session.sites.flatMap((site) => {
        const role = session.roleAt[site.code];
        if (!role) return [];
        const current = site.code === session.currentSiteCode;
        return [{ kind: "site", site, role, current } as const];
      }),
    },
  ];
  const manage = manageGroup(currentRole(session));
  if (manage.length > 0) {
    groups.push({
      id: "manage",
      title: sheet.manageGroup,
      rows: manage.map((item) => manageRows[item]),
    });
  }
  groups.push({
    id: "account",
    title: null,
    rows: [link("settings"), { kind: "sign-out", label: sheet.signOut }],
  });
  return groups;
}
