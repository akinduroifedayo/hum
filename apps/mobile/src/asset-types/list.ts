import {
  type AssetType,
  type AssetTypesView,
  assetTypeMatch,
  bySiteUsage,
  type CriticalityLevel,
  can,
  criticalityLevel,
  type Role,
  type SessionView,
} from "@hum/session";
import { typesScreen } from "./copy.ts";

export type TypeFilter = "all" | "starter" | "custom";

export interface TypeRow {
  id: string;
  name: string;
  drawing: string | null;
  starter: boolean;
  archived: boolean;
  line: string;
  field?: string;
  /** null: not scored. */
  crit: CriticalityLevel | null;
}

export interface TypesList {
  rows: TypeRow[];
  counts: Record<TypeFilter, number>;
  archived: number;
  /** `Northfield Foods · 34 starter, 1 custom` */
  summary: string;
}

/** A company-level role that may create and change asset types (Foundation rule 12). */
export function editsTypes(companyRole: Role | null): boolean {
  return companyRole !== null && can(companyRole, "editAssetTypes");
}

/**
 * Whether this person may change types: the server's answer for the signed-in
 * person when it has one, else their saved company role. Never the development
 * role preview, which only changes what the shell shows.
 */
export function mayEditTypes(
  view: SessionView,
  server: { mayEdit: boolean } | null,
): boolean {
  return server ? server.mayEdit : editsTypes(view.company_role);
}

const byName = (a: AssetType, b: AssetType) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function typeRow(type: AssetType): TypeRow {
  return {
    id: type.id,
    name: type.name,
    drawing: type.drawing,
    starter: type.starter,
    archived: type.archivedAt !== null,
    line: typesScreen.rowLine(
      type.fields.length,
      type.siteCount,
      !type.starter,
    ),
    crit: criticalityLevel(type.defaults),
  };
}

/**
 * The everyday list: live types A–Z under a filter and search. Archived types
 * never show here; they have their own browse (`archivedList`).
 */
export function typesList(
  view: AssetTypesView,
  organisation: string,
  filter: TypeFilter,
  query: string,
  mostUsed = false,
): TypesList {
  const live = view.types.filter((t) => t.archivedAt === null).sort(byName);
  if (mostUsed) live.sort(bySiteUsage);
  const starter = live.filter((t) => t.starter).length;
  const counts = {
    all: live.length,
    starter,
    custom: live.length - starter,
  };
  return {
    rows: live
      .filter(
        (t) =>
          filter === "all" || (filter === "starter" ? t.starter : !t.starter),
      )
      .flatMap((type) => {
        const hit = assetTypeMatch(type, query);
        if (hit === null) return [];
        const row = typeRow(type);
        if (hit !== type.name) row.field = hit;
        return [row];
      }),
    counts,
    archived: view.types.length - live.length,
    summary: typesScreen.summary(organisation, counts.starter, counts.custom),
  };
}

/** What New asset type may copy extra fields from: live starter types A–Z (54-10). */
export function copyableTypes(types: readonly AssetType[]): AssetType[] {
  return types.filter((t) => t.starter && t.archivedAt === null).sort(byName);
}

export function archivedList(view: AssetTypesView): TypeRow[] {
  return view.types
    .filter((t) => t.archivedAt !== null)
    .sort(byName)
    .map(typeRow);
}

/** The list with one type as the server last answered it, after a write. */
export function withType(
  view: AssetTypesView,
  type: AssetType,
  mayEdit: boolean,
): AssetTypesView {
  const others = view.types.filter((t) => t.id !== type.id);
  return { types: [...others, type].sort(byName), mayEdit };
}
