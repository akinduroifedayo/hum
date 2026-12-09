import type { AssetRow, Session } from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import { createMetersApi, type MeterResult } from "../meters-api.ts";
import {
  type MeterSummary,
  meterActions,
  type Reading,
} from "../meters-model.ts";

const api = createMetersApi();

export type MeterTask =
  | { kind: "add" | "edit" | "record" }
  | { kind: "check" | "void"; reading: Reading }
  | { kind: "reset"; reading?: Reading };
export type MeterTab = "overview" | "details" | "activity";

interface Saved<T> {
  value: T;
  at: string;
}

function useMeterRead<T>(
  key: string,
  enabled: boolean,
  online: boolean,
  load: () => Promise<MeterResult<T>>,
  onSignedOut: () => void,
) {
  const [saved, setSaved] = useState(new Map<string, Saved<T>>());
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setFailed(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    void attempt;
    if (!enabled || !online) return;
    let live = true;
    void load().then((result) => {
      if (!live) return;
      if (result.ok) {
        setFailed(null);
        setSaved((was) =>
          new Map(was).set(key, {
            value: result.value,
            at: new Date().toISOString(),
          }),
        );
      } else {
        if (
          ["signed_out", "session_ended", "access_ended"].includes(
            result.error.error,
          )
        )
          onSignedOut();
        if (["role_refused", "not_found"].includes(result.error.error))
          setSaved((was) => {
            const next = new Map(was);
            next.delete(key);
            return next;
          });
        setFailed(key);
      }
    });
    return () => {
      live = false;
    };
  }, [attempt, enabled, key, load, online, onSignedOut]);

  return {
    saved: enabled ? saved.get(key) : undefined,
    failed: failed === key,
    reload,
  };
}

export function useMeters({
  session,
  scope,
  site,
  asset,
  active,
  online,
  onSignedOut,
  onSaved,
  available,
}: {
  session: Session;
  scope: string;
  site: string;
  asset: AssetRow | null;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
  onSaved: () => void;
  available: boolean;
}) {
  const [picked, setPicked] = useState<{
    key: string;
    meter: MeterSummary;
  } | null>(null);
  const [task, setTask] = useState<MeterTask | null>(null);
  const [tab, pickTab] = useState<MeterTab>("overview");
  const [activityReading, showReadingActivity] = useState<string | null>(null);
  const assetId = asset?.id ?? "";
  const assetKey = `${scope}/${site}/${assetId}`;
  const actions = meterActions(session, online, asset?.state === "retired");
  actions.read = available && actions.read;
  const enabled = active && !!assetId && actions.read;
  const selected = enabled && picked?.key === assetKey ? picked.meter : null;
  const meterId = selected?.id ?? "";
  const loadList = useCallback(() => api.list(site, assetId), [site, assetId]);
  const loadDetail = useCallback(
    () => api.detail(site, meterId),
    [site, meterId],
  );
  const list = useMeterRead(assetKey, enabled, online, loadList, onSignedOut);
  const detail = useMeterRead(
    `${assetKey}/${meterId}`,
    !!selected,
    online,
    loadDetail,
    onSignedOut,
  );
  // A sheet is tied to its opening asset and meter. Connection changes keep it mounted.
  const [taskKey, setTaskKey] = useState("");
  const key = `${assetKey}/${meterId}`;

  function showTask(next: MeterTask | null) {
    setTaskKey(key);
    setTask(next);
  }

  function closeMeter() {
    setPicked(null);
    setTask(null);
  }

  function openMeter(meter: MeterSummary) {
    setTask(null);
    pickTab("overview");
    showReadingActivity(null);
    setPicked({ key: assetKey, meter });
  }

  function saved() {
    setTask(null);
    list.reload();
    if (meterId) detail.reload();
    onSaved();
  }

  return {
    api,
    assetId,
    detail,
    list,
    site,
    online,
    actions,
    selected,
    closeMeter,
    openMeter,
    tab,
    setTab: (tab: MeterTab) => pickTab(tab),
    activityReading,
    showReadingActivity,
    reloadAfterSave: saved,
    task: enabled && taskKey === key ? task : null,
    showTask,
    onSignedOut,
  };
}

export type Meters = ReturnType<typeof useMeters>;
