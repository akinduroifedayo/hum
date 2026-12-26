import type {
  HomeLayout,
  MonitorState,
  Session,
  ShortageAccess,
} from "@hum/session";
import type { SiteHomeState } from "@hum/session/site-home";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { automaticReads, humFetch } from "../auth/server.ts";
import { backlogApi } from "../backlog/api.ts";
import type { InsightChoice } from "../backlog/insight-choice.ts";
import { complianceApi } from "../pm-compliance/api.ts";
import type { ArrangeLoss, HomeEditing } from "./arrange.ts";
import { homeDefaultsApi } from "./defaults-api.ts";
import { homeLayoutApi } from "./layout-api.ts";
import { monitorApi, shortagesRead } from "./monitor-api.ts";
import { siteHomeReads } from "./performance-api.ts";
import {
  backlogBefore,
  openPhoneHome,
  type PhoneHome,
  phoneHomeKey,
  type SiteRank,
  siteRank,
} from "./phone-home.ts";

/** The shell's own screens for a Storekeeper's rows. One left out isn't offered. */
export type HomeOpeners = Pick<ShortageAccess, "openPickList" | "openReceipt">;

export interface PhoneHomeOptions {
  /** Kept current by the shell and read at each press. */
  openers: { readonly current: HomeOpeners };
  server: string;
  token: string;
  personId: string;
  siteId: string | null;
  session: Session | null;
  online: boolean;
  onLost: (error: ArrangeLoss) => void;
  /** A choice about Insights that Hum saved from Home. */
  onInsightSaved: (choice: InsightChoice) => void;
  /** Announces a change made on this phone. It must keep its identity. */
  dataChanged?: (listener: () => void) => () => void;
}

const nothing = {
  subscribe: () => () => {},
  before: () => null,
  state: () => null,
};

/** What Home's monitor holds now, for the crew's jobs. */
export function useHomeMonitor(home: PhoneHome | null): MonitorState | null {
  const monitor = home?.monitor;
  return useSyncExternalStore<MonitorState | null>(
    monitor?.subscribe ?? nothing.subscribe,
    monitor?.current ?? nothing.state,
  );
}

/** Home's layout as saved, with the titles the person gave its widgets. */
export function useHomeLayout(home: PhoneHome | null): HomeLayout | null {
  const arrange = home?.arrange;
  return useSyncExternalStore<HomeLayout | null>(
    arrange?.subscribe ?? nothing.subscribe,
    arrange ? () => arrange.state().saved : nothing.state,
  );
}

/** The edit under way on Home; null while nobody arranges it. */
export function useHomeEditing(home: PhoneHome | null): HomeEditing | null {
  const arrange = home?.arrange;
  return useSyncExternalStore<HomeEditing | null>(
    arrange?.subscribe ?? nothing.subscribe,
    arrange ? () => arrange.state().editing : nothing.state,
  );
}

/** `siteRank`, kept current; undefined where this person has none. */
export function useSiteRank(home: PhoneHome | null): SiteRank | undefined {
  const site = home?.site;
  const state = useSyncExternalStore<SiteHomeState | null>(
    site?.subscribe ?? nothing.subscribe,
    site?.state ?? nothing.state,
  );
  return state ? siteRank(state) : undefined;
}

/** The Backlog count Hum recorded for the date it compares with, once read. */
export function useBacklogBefore(home: PhoneHome | null): number | null {
  const monitor = home?.monitor;
  return useSyncExternalStore(
    monitor?.subscribe ?? nothing.subscribe,
    monitor ? () => backlogBefore(monitor.current()) : nothing.before,
  );
}

/** Null for a guest, or anyone who may not read the site's records. */
export function usePhoneHome(options: PhoneHomeOptions): PhoneHome | null {
  const { server, token, personId, siteId, session, online, dataChanged } =
    options;
  const [opened, setOpened] = useState<{
    key: string;
    home: PhoneHome;
  } | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const signedInAs = useRef(session);
  if (session) signedInAs.current = session;
  const key = phoneHomeKey(session, personId);
  // Nothing read for another site or role shows, not even for one render.
  const home = opened?.key === key ? opened.home : null;
  useEffect(() => {
    const person = signedInAs.current;
    if (key === null || siteId === null || person === null) return;
    const timer = { fetch: automaticReads(humFetch) };
    const made = openPhoneHome({
      reads: {
        monitor: monitorApi(server, token, siteId),
        insight: backlogApi(server, token, siteId),
        layout: homeLayoutApi(server, token, siteId),
        defaults: homeDefaultsApi(server, token, siteId),
        summary: complianceApi(server, token, siteId).summary,
        site: siteHomeReads(server, token, siteId),
        shortages: shortagesRead(server, token, siteId),
        again: {
          monitor: monitorApi(server, token, siteId, timer),
          shortages: shortagesRead(server, token, siteId, timer),
        },
      },
      access: () => ({
        person_id: latest.current.personId,
        session: signedInAs.current ?? person,
        ...latest.current.openers.current,
      }),
      onLost: (error) => latest.current.onLost(error),
      onInsightSaved: (choice) => latest.current.onInsightSaved(choice),
      ...(dataChanged ? { dataChanged } : {}),
    });
    setOpened({ key, home: made });
    return () => {
      made.close();
      setOpened(null);
    };
  }, [server, token, personId, siteId, key, dataChanged]);
  const wasOnline = useRef(online);
  useEffect(() => {
    const back = online && !wasOnline.current;
    wasOnline.current = online;
    if (!home) return;
    if (back) void home.refresh(true);
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") void home.refresh();
    });
    return () => foreground.remove();
  }, [home, online]);
  return home;
}
