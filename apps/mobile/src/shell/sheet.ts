import {
  currentRole,
  currentSite,
  type ManageItem,
  manageGroup,
  mayHere,
  type Role,
  roleName,
  roleShownAt,
  type Session,
  type Site,
} from "@hum/session";
import { editsTypes } from "../asset-types/list.ts";
import { hasInbox } from "../inbox/model.ts";
import { sheet, sheetLinks } from "./copy.ts";

export type LinkId = keyof typeof sheetLinks;

export type ManageOverlay =
  | "sites"
  | "people"
  | "asset-types"
  | "audit"
  | "ai"
  | "labour"
  | "settings"
  | "notifications";
export type ScreenId = Exclude<ManageOverlay, "notifications"> | "locations";

export type SheetRow =
  | { kind: "site"; site: Site; role: Role; current: boolean }
  | { kind: "screen"; id: Exclude<ScreenId, "asset-types">; label: string }
  | {
      kind: "screen";
      id: "asset-types";
      label: string;
      /** Live types the phone last saw, when it has seen them. */
      count: number | null;
    }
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
  /** A note under the group. */
  foot?: string;
}

function link(id: LinkId): SheetRow {
  return { kind: "link", id, ...sheetLinks[id] };
}

const manageRows: Record<ManageItem, SheetRow> = {
  "Sites & locations": { kind: "screen", id: "sites", label: sheet.sites },
  Locations: { kind: "screen", id: "locations", label: sheet.locations },
  "People & roles": { kind: "screen", id: "people", label: sheet.people },
  "Audit trail": { kind: "screen", id: "audit", label: sheet.audit },
  "AI settings": { kind: "screen", id: "ai", label: sheet.ai },
};

export function accountLine(session: Session): string {
  return session.companyRole
    ? `${roleName(session.companyRole)} · ${sheet.allSites}`
    : `${roleName(currentRole(session))} · ${currentSite(session).name}`;
}

export function siteDetail(
  row: { role: Role; current: boolean },
  largeText: boolean,
): string {
  return row.current && largeText
    ? `${roleName(row.role)} · ${sheet.currentSite}`
    : roleName(row.role);
}

/**
 * Asset types (Foundation rule 12): a company-level Manager or Admin finds
 * them under Manage, where they change them; anyone else who reads the site
 * browses them, read-only, from the account group.
 */
export function sheetGroups(
  session: Session,
  typesCount: number | null = null,
): SheetGroup[] {
  const types: SheetRow = {
    kind: "screen",
    id: "asset-types",
    label: sheet.assetTypes,
    count: typesCount,
  };
  const editor = editsTypes(session.companyRole);
  const groups: SheetGroup[] = [
    {
      id: "site",
      title: sheet.siteGroup,
      rows: session.sites.flatMap((site) => {
        const role = roleShownAt(session, site.code);
        if (!role) return [];
        const current = site.code === session.currentSiteCode;
        return [{ kind: "site", site, role, current } as const];
      }),
    },
  ];
  const manage = manageGroup(
    session.rolesAt[session.currentSiteCode] ?? [],
  ).map((item) => manageRows[item]);
  // Labour and cost (#416): a Manager or Admin, as on the web (#583).
  if (mayHere(session, "seeLabourCost")) {
    const ai = manage.findIndex(
      (row) => row.kind === "screen" && row.id === "ai",
    );
    manage.splice(ai === -1 ? manage.length : ai, 0, {
      kind: "screen",
      id: "labour",
      label: sheet.labour,
    });
  }
  if (editor) {
    // After Sites or Locations, before People & roles and Audit trail (54-19).
    const at = manage.findIndex(
      (r) => r.kind === "screen" && (r.id === "people" || r.id === "audit"),
    );
    manage.splice(at === -1 ? manage.length : at, 0, types);
  }
  if (manage.length > 0) {
    groups.push({
      id: "manage",
      title: sheet.manageGroup,
      rows: manage,
      ...(editor ? { foot: sheet.assetTypesNote } : {}),
    });
  }
  const reads = mayHere(session, "readSiteRecords");
  const notificationSettings: SheetRow =
    !session.guest && hasInbox(session.rolesAt[session.currentSiteCode] ?? [])
      ? { kind: "screen", id: "settings", label: sheetLinks.settings.label }
      : link("settings");
  groups.push({
    id: "account",
    title: null,
    rows: [
      ...(!editor && reads ? [types] : []),
      notificationSettings,
      { kind: "sign-out", label: sheet.signOut },
    ],
  });
  return groups;
}
