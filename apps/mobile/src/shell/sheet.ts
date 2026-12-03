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

const manageLinks: Record<ManageItem, LinkId> = {
  "Sites & locations": "sites",
  Locations: "locations",
  "People & roles": "people",
  "Audit trail": "audit",
};

function link(id: LinkId) {
  const count = id === "people" ? samplePeopleCount : null;
  return { kind: "link", id, count, ...sheetLinks[id] } as const;
}

export function accountLine(session: Session): string {
  return `${currentRole(session)} · ${currentSite(session).name}`;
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
      rows: manage.map((item) => link(manageLinks[item])),
    });
  }
  groups.push({
    id: "account",
    title: null,
    rows: [link("settings"), { kind: "sign-out", label: sheet.signOut }],
  });
  return groups;
}
