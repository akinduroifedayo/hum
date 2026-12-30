import {
  currentRole,
  currentSite,
  type ManageItem,
  manageGroup,
  mayHere,
  type Role,
  roleName,
  roleShownAt,
  ruleBuilderRoles,
  type Session,
  type Site,
} from "@hum/session";
import { editsTypes } from "../asset-types/list.ts";
import { hasInbox } from "../inbox/model.ts";
import { guestAccount, sheet, sheetLinks } from "./copy.ts";

export type LinkId = keyof typeof sheetLinks;

export type ManageOverlay =
  | "sites"
  | "people"
  | "agents"
  | "asset-types"
  | "audit"
  | "ai"
  | "labour"
  | "automation"
  | "settings"
  | "notifications"
  | "purchase-approval-settings";
export type ScreenId =
  | Exclude<ManageOverlay, "notifications" | "purchase-approval-settings">
  | "locations";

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
  "Labour and cost": { kind: "screen", id: "labour", label: sheet.labour },
  "AI settings": { kind: "screen", id: "ai", label: sheet.ai },
};

export function mayManageAutomation(session: Session) {
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  return !session.guest && held.some((role) => ruleBuilderRoles.includes(role));
}

export function accountLine(session: Session): string {
  if (session.companyRole)
    return `${roleName(session.companyRole)} · ${sheet.allSites}`;
  // A guest holds no role at their one site (#176, #867).
  const who = session.guest
    ? guestAccount.badge
    : roleName(currentRole(session));
  return `${who} · ${currentSite(session).name}`;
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
  if (mayHere(session, "connectAgents")) {
    // Under People and roles, opening People filtered to agents (#552).
    const at = manage.findIndex(
      (r) => r.kind === "screen" && r.id === "people",
    );
    if (at !== -1)
      manage.splice(at + 1, 0, {
        kind: "screen",
        id: "agents",
        label: sheet.agents,
      });
  }
  if (editor) {
    // After Sites or Locations, before People & roles and Audit trail (54-19).
    const at = manage.findIndex(
      (r) => r.kind === "screen" && (r.id === "people" || r.id === "audit"),
    );
    manage.splice(at === -1 ? manage.length : at, 0, types);
  }
  // Last in the group for everyone who gets it (#412).
  if (mayManageAutomation(session))
    manage.push({ kind: "screen", id: "automation", label: sheet.automation });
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

/**
 * Whether an open screen closes because the refreshed roles no longer offer it
 * at this site (#67). `shown` is the session under the development preview.
 * `noticeSite` is the site of the rule a pause notice opened: Automation rules
 * closes with it, and doesn't become another site's list (#1760).
 */
export function screenLost(
  screen: ManageOverlay,
  session: Session | null,
  shown: Session | null = session,
  noticeSite?: string,
): boolean {
  if (!session || !shown) return true;
  if (
    screen === "automation" &&
    noticeSite !== undefined &&
    noticeSite !== currentSite(session).id
  )
    return true;
  if (screen === "purchase-approval-settings")
    return !mayHere(session, "configurePurchaseAuthority");
  if (screen === "automation" && !mayManageAutomation(session)) return true;
  const row = screen === "notifications" ? "settings" : screen;
  return !sheetGroups(shown).some((group) =>
    group.rows.some((r) => r.kind === "screen" && r.id === row),
  );
}
