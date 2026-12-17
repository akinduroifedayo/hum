import type { NativeWash } from "@hum/tokens";
import type { TabId } from "./tabs.ts";

/** What the shell is showing, as far as the page wash cares. */
export interface WashScreen {
  tab: TabId;
  /** An asset or location is open on the Assets tab. */
  assetDetailOpen: boolean;
  /** The Inbox shows a pushed list, an item or a record it is fetching. */
  inboxPushed: boolean;
  /** One of My requests is open on the Requests tab. */
  requestPushed: boolean;
  /** A part full record is pushed on the Stock tab (#1102). */
  stockDetailOpen?: boolean;
}

/**
 * Whether the screen is a main tab's root, which wears the page wash
 * (DESIGN.md "Pass 2 look › Wash"). A record you open, a pushed list, a sheet
 * and the Scan camera keep the plain ground.
 */
export function tabRootWashed(screen: WashScreen): boolean {
  if (screen.tab === "assets") return !screen.assetDetailOpen;
  if (screen.tab === "stock") return !screen.stockDetailOpen;
  if (screen.tab === "inbox") return !screen.inboxPushed;
  if (screen.tab === "requests") return !screen.requestPushed;
  // The camera is never a washed root.
  return screen.tab !== "scan";
}

/** The wash's stops as `react-native-svg` gradient offsets (0 to 1) and opacities. */
export function washSvgStops(
  wash: NativeWash,
): { offset: number; opacity: number }[] {
  return wash.stops.map((s) => ({
    offset: wash.height > 0 ? s.at / wash.height : 0,
    opacity: s.alpha,
  }));
}
