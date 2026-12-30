import { t } from "@hum/i18n/web";
import type { AssetMachineSignal } from "@hum/session";
import { useCallback, useState } from "react";
import { automaticFetch } from "../api-call.ts";
import { readAssetSignals } from "../machine-feeds-api.ts";
import {
  minuteTime,
  readingValue,
  signalTitle,
} from "../machine-feeds-model.ts";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { SectionLoadFailed } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { useWhileOpen } from "./useWhileOpen.ts";

/**
 * The last reading each signal of a machine was accepted with, for everyone
 * who can read the machine. Absent on a machine nothing sends from.
 */
export function AssetMachineSignals({
  siteId,
  assetId,
  timeZone,
  online,
}: {
  siteId: string;
  assetId: string;
  timeZone: string;
  online: boolean;
}) {
  const [signals, setSignals] = useState<readonly AssetMachineSignal[] | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const read = useCallback(
    async (signal: AbortSignal) => {
      const answer = await readAssetSignals(
        siteId,
        assetId,
        signal,
        automaticFetch,
      );
      if (signal.aborted) return;
      setFailed(!answer.ok);
      if (answer.ok) setSignals(answer.value.signals);
      // Access that ended takes what it showed with it.
      else if (answer.error.error !== "no_connection") setSignals(null);
    },
    [siteId, assetId],
  );
  const again = useWhileOpen(read, online);
  if (signals === null ? !failed : signals.length === 0) return null;
  return (
    <section className="asset-section meter-section">
      <div className="asset-section-title meter-section-head">
        <h2 className="hum-type-title-section">
          {t("web.machineFeeds.asset.title")}
        </h2>
      </div>
      {signals === null ? (
        <SectionLoadFailed
          title={t("web.machineFeeds.asset.loadFailed")}
          body={statesCopy.serverBody}
          offlineBody={t("web.machineFeeds.asset.offline")}
          offline={!online}
          onRetry={again}
        />
      ) : (
        <div className="mf-asset">
          <table className="loc-table mf-table mf-asset-table">
            <thead>
              <tr>
                <th scope="col">{t("web.machineFeeds.events.signal")}</th>
                <th scope="col">{t("web.machineFeeds.signal.lastGood")}</th>
                <th scope="col">{t("web.machineFeeds.events.happened")}</th>
                <th scope="col">{t("web.machineFeeds.asset.from")}</th>
              </tr>
            </thead>
            <tbody>
              {signals.map((signal) => (
                <tr key={signal.signal_id}>
                  <td className="mf-lead">{signalTitle(signal)}</td>
                  <td data-label={t("web.machineFeeds.signal.lastGood")}>
                    {readingValue(signal.reading)}
                  </td>
                  <td data-label={t("web.machineFeeds.events.happened")}>
                    <time dateTime={signal.observed_at}>
                      {minuteTime(signal.observed_at, timeZone)}
                    </time>
                  </td>
                  <td data-label={t("web.machineFeeds.asset.from")}>
                    <ProgramName kind="integration" name={signal.sender_name} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
