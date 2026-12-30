import type { FirstWeekStep } from "@hum/session";
import type { TabId } from "../shell/tabs.ts";

/** Home as it was when one of its links opened another tab. */
export interface HomeLeft {
  siteId: string;
  tab: TabId;
  offset: { x: number; y: number };
  /** The first week step whose button it was. */
  step?: FirstWeekStep;
}

/** Where Home opens again, at the site it was left at. */
export const homeOffset = (left: HomeLeft | null, siteId: string) =>
  left?.siteId === siteId ? left.offset : undefined;

/** Whether Back from `tab` goes Home. */
export const backToHome = (
  left: HomeLeft | null,
  siteId: string,
  tab: TabId,
): boolean => left?.siteId === siteId && left.tab === tab;
