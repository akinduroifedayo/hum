import { mock } from "node:test";
import type { Role } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { NativePlatform } from "@hum/tokens";
import * as inboxModel from "../src/inbox/model.ts";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import {
  closeOutShown,
  workOrderRemoved,
  workOrdersOf,
} from "../src/work-orders/store.ts";
import { jobs, page } from "./form-cases-1363-work.ts";
import { openForm } from "./form-exits-1363.ts";
import { h } from "./render-bar.ts";

// The shipped shell, Inbox and work order page over one phone's own store, as
// SignedIn hands it to them (#1725). The tabs behind them are not drawn.

// The samples stop the clock as they load, and a real Hum answers this phone.
mock.timers.reset();

const nothing = () => null;
const within = ({ children }: { children?: unknown }) => children ?? null;

export async function shellOn(
  phone: { store: DeviceStore },
  who: {
    site: { id: string; code: string; name: string };
    person: { id: string; name: string };
    roles: Role[];
  },
  platform: NativePlatform,
) {
  const site = { time_zone: "UTC", ...who.site };
  const props = () => {
    const { store } = phone;
    const inbox = inboxModel.inboxOf(store, site.id, who.roles);
    const work = workOrdersOf(
      store,
      site.id,
      { ...who.person, role: who.roles[0] ?? null },
      [],
    );
    return {
      session: {
        sites: [site],
        currentSiteCode: site.code,
        rolesAt: { [site.code]: who.roles },
        person: who.person,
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
        personName: who.person.name,
        timeZone: "UTC",
      },
      workOrders: {
        ...jobs,
        orders: work.orders,
        holds: work.holds,
        personId: who.person.id,
        personName: who.person.name,
        roles: who.roles,
        removed: (id: string) => workOrderRemoved(store, id),
        review: (table: string, id: string) =>
          inboxModel.reviewOf(store, inbox, table, id),
        closeOut: {
          ...(jobs.closeOut as object),
          shown: (id: string) => closeOutShown(store, id),
        },
      },
      onAssetsVisible: nothing,
      onSignOut: nothing,
      onRetrySync: nothing,
      onSiteChange: nothing,
      accessibilityHidden: false,
      firstWeek: null,
      inbox: {
        data: inbox,
        deviceId: "",
        nameOf: () => undefined,
        actions: {
          settle: (
            item: Parameters<typeof inboxModel.settleFields>[0],
            keep: "device" | "server",
          ) =>
            store.command(
              "sync_conflict",
              item.id,
              inboxModel.settleFields(item, keep),
            ),
        },
      },
    };
  };
  const { screen } = await openForm(
    {
      file: "shell/PhoneShell.tsx",
      name: "Frame",
      change: async () => {},
      body: "",
      props,
      names: {
        ...page(undefined).names,
        // Another page has a `shownAt` too, and here a name is one for all.
        ...inboxModel,
        CloseOutBlock: nothing,
        ...Object.fromEntries(
          [
            "RoleTodayScreen",
            "TodayScreen",
            "HomePanels",
            "SiteSheet",
            "HeaderBar",
            "WorkOrderRow",
            "AskHumPanel",
            "SvgXml",
          ].map((name) => [name, nothing]),
        ),
        AssetsTab: () =>
          h("View", { accessible: true, accessibilityLabel: "Assets list" }),
        __DEV__: false,
        PurchaseHarness: { current: null },
        onJobLayer,
        sameLayer,
        useJobLeft: () => false,
        PurchaseOrderLinkContext: { Provider: within },
        RecordCovered: { current: false, Provider: within },
        PushIn: within,
        BarInPlaceOfTabs: { current: nothing, Provider: within },
        RevealField: { current: nothing, Provider: within },
        useFirstWeekState: nothing,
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
        useShellStatus: () => ({
          sync: { kind: "synced", ago: "just-now" },
          connection: "online",
          syncError: null,
        }),
      },
    },
    { platform },
  );
  return {
    says: () => screen.says(),
    /** Presses the button whose words start with `words`. */
    press: async (words: string) => {
      const line = screen.says().find((said) => said.startsWith(`[${words}`));
      if (!line) throw new Error(`no ${words} in ${screen.says().join(" | ")}`);
      await screen.tap(line.replace(/^\[|\].*$/g, ""));
      await screen.with(props());
    },
    /** What the phone's store holds now, drawn. */
    synced: () => screen.with(props()),
  };
}
