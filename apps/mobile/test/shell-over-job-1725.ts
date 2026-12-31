import type { Role } from "@hum/session";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import type { Drawn } from "./render-bar.ts";
import { h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The shipped phone shell around one job (#1725), and what a person can see of
// it: a window covers everything drawn in the window it opened from, wherever
// that is in the tree.

const nothing = () => null;
const within = ({ children }: { children?: unknown }) => children ?? null;

export const shellCase = (of: {
  site: { id: string; code: string; name: string };
  person: { id: string; name: string };
  roles: Role[];
  job: string;
  workOrders: () => object;
}) => {
  const site = { ...of.site, time_zone: "UTC" };
  return {
    file: "shell/PhoneShell.tsx",
    name: "Frame",
    change: async () => {},
    body: "",
    props: () => ({
      session: {
        sites: [site],
        currentSiteCode: site.code,
        rolesAt: { [site.code]: of.roles },
        person: of.person,
        guest: null,
      },
      locations: {
        nodes: [],
        assets: [],
        types: [],
        events: [],
        loading: false,
        edit: null,
        editAsset: null,
        commandAsset: null,
        nameOf: () => "",
        review: nothing,
        clashes: () => [],
        audit: null,
        mayMove: false,
        mayRetire: false,
        mayScore: false,
        personName: of.person.name,
        timeZone: "UTC",
        labels: null,
      },
      onAssetsVisible: nothing,
      onSignOut: nothing,
      onRetrySync: nothing,
      onSiteChange: nothing,
      onOpenScreen: nothing,
      accessibilityHidden: false,
      inbox: {
        data: {
          documentNotes: [],
          items: [],
          review: [],
          sent: [],
          needsReview: 0,
          discardOnly: false,
        },
        deviceId: "d-1",
        nameOf: nothing,
        actions: {},
      },
      workOrders: of.workOrders(),
    }),
  };
};

/** What stands in for the shell's other screens; the list of work opens the job. */
export const shellNames = (job: string) => {
  const opener = ({ onOpen }: { onOpen?: (id: string) => void }) =>
    onOpen
      ? h("Press", { label: "Open the job", onPress: () => onOpen(job) })
      : null;
  return {
    ...Object.fromEntries(
      [
        "RoleTodayScreen",
        "HomePanels",
        "SiteSheet",
        "AssetsTab",
        "HeaderBar",
        "AskHumPanel",
        "SvgXml",
      ].map((name) => [name, nothing]),
    ),
    WorkOrderList: opener,
    __DEV__: false,
    useFirstWeekState: () => null,
    useShellStatus: () => ({
      sync: { kind: "synced", ago: "just-now" },
      connection: "online",
      syncError: null,
    }),
    PurchaseHarness: { current: null },
    onJobLayer,
    sameLayer,
    useJobLeft: () => false,
    PurchaseOrderLinkContext: { Provider: within },
    RecordCovered: { current: false, Provider: within },
    PushIn: within,
    BarInPlaceOfTabs: { current: nothing, Provider: within },
    RevealField: { current: nothing, Provider: within },
    AppState: {
      currentState: "active",
      addEventListener: () => ({ remove: nothing }),
    },
    useContext: (context: unknown) => {
      if (context === "reveal") return nothing;
      if (context === "scale") return undefined;
      return typeof context === "object" && context && "current" in context
        ? context.current
        : {};
    },
  };
};

type Part = Drawn["parts"][number];
const nameOf = ({ type }: Part) =>
  typeof type === "function" ? type.name : String(type);
const holds = (outer: Part, inner: Part) =>
  inner !== outer && inner.path.startsWith(outer.path);
const styleOf = ({ props }: Part) =>
  Object.assign({}, ...[props.style].flat(9).filter(Boolean)) as Record<
    string,
    unknown
  >;

/**
 * Why a person can't see or reach this part, or null when they can: another
 * window is up over the one it is drawn in, something painted later in its
 * own window fills the screen, or a screen reader is kept out of it.
 */
export function hiddenBecause({ parts }: Drawn, part: Part): string | null {
  const windows = parts.filter(
    (p) =>
      (/Modal$/.test(nameOf(p)) && p.props.visible !== false) ||
      p.props.testID === "window",
  );
  const over = windows.find((window) => !holds(window, part));
  if (over) return `${nameOf(over)} is a window over it`;
  // Parts are listed as they are painted, each after what is inside it.
  const cover = parts
    .slice(parts.indexOf(part) + 1)
    .find(
      (p) =>
        !holds(p, part) &&
        styleOf(p).position === "absolute" &&
        styleOf(p).top === 0 &&
        styleOf(p).left === 0 &&
        styleOf(p).right === 0 &&
        styleOf(p).backgroundColor !== undefined,
    );
  if (cover) return `${nameOf(cover)} is painted over it`;
  const kept = parts.find(
    (p) =>
      holds(p, part) &&
      (p.props.accessibilityElementsHidden === true ||
        p.props.importantForAccessibility === "no-hide-descendants"),
  );
  return kept ? `${nameOf(kept)} keeps a screen reader out` : null;
}

/** The shell's message cards on screen. */
export const messageCards = ({ parts }: Drawn) =>
  parts.filter((part) => nameOf(part) === "MessageCard");

/**
 * How far above the bottom bar of the page on top the one message ends, in
 * points: less than 0 is over the bar. Needs windows drawn a phone tall.
 */
export function messageAboveBar(drawn: Drawn): number {
  const [card] = messageCards(drawn);
  // The page on top is painted last, so its bar is too.
  const bar = drawn.parts.findLast(
    (part) => nameOf(part) === "PinnedActionBar",
  );
  if (!card || !bar) throw new Error(`no ${card ? "bar" : "message"}`);
  const { y, height } = frame(card.node);
  return frame(bar.node).y - (y + height);
}
