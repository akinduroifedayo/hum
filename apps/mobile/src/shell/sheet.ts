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

export type LinkId = keyof typeof sheetLinks;

export type ManageOverlay = "sites" | "people";
export type ScreenId = ManageOverlay | "locations";

export type SheetRow =
  | { kind: "site"; site: Site; role: Role; current: boolean }
  | { kind: "screen"; id: ScreenId; label: string }
  | {
      kind: "link";
      id: LinkId;
      label: string;
      message: string;
    }
  | { kind: "sign-out"; label: string };

export interface SheetGroup {
  id: "site" | "manage" | "account";
  title: string | null;
  rows: SheetRow[];
}

function link(id: LinkId): SheetRow {
  return { kind: "link", id, ...sheetLinks[id] };
}

const manageRows: Record<ManageItem, SheetRow> = {
  "Sites & locations": { kind: "screen", id: "sites", label: sheet.sites },
  Locations: { kind: "screen", id: "locations", label: sheet.locations },
  "People & roles": { kind: "screen", id: "people", label: sheet.people },
  "Audit trail": link("audit"),
};

export function accountLine(session: Session): string {
  return session.companyRole
    ? `${session.companyRole} · ${sheet.allSites}`
    : `${currentRole(session)} · ${currentSite(session).name}`;
}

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
