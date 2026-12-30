import { t } from "@hum/i18n/web";
import type { MachineEventView } from "@hum/session";
import { type ReactNode, useEffect, useId, useState } from "react";
import { dateText } from "../audit-model.ts";
import type { MachineFailure, MachineFeedsApi } from "../machine-feeds-api.ts";
import {
  eventTitle,
  fullTime,
  reasonText,
  resultText,
  sentInFull,
} from "../machine-feeds-model.ts";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { Result } from "./parts.tsx";

/** One event: both its times, what came, and how often. */
export function EventSheet({
  feedId,
  listed,
  timeZone,
  api,
  onFailure,
  onMachine,
  onClose,
}: {
  feedId: string;
  listed: MachineEventView;
  timeZone: string;
  api: MachineFeedsApi;
  onFailure: (failure: MachineFailure) => void;
  onMachine: (assetId: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  // The list's copy shows at once; how often it came can have moved on since.
  const [event, setEvent] = useState(listed);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    void api.event(feedId, listed.id, request.signal).then((answer) => {
      if (request.signal.aborted) return;
      if (answer.ok) return setEvent(answer.value);
      setGone(answer.error.error === "not_found");
      onFailure(answer.error);
    });
    return () => request.abort();
  }, [api, feedId, listed.id, onFailure]);

  const { asset, read_with, observed_at, times_sent, conflicts } = event;
  const line = (label: string, value: ReactNode, mono = false) => (
    <div>
      <dt>{label}</dt>
      <dd className={mono ? "webhook-mono" : undefined}>{value}</dd>
    </div>
  );
  return (
    <WeekSheet
      labelledBy={`${id}-title`}
      title={eventTitle(event)}
      onClose={onClose}
    >
      {gone ? (
        <p role="alert">{t("web.machineFeeds.event.gone")}</p>
      ) : (
        <dl className="mf-facts">
          {line(
            t("web.machineFeeds.events.result"),
            <Result
              result={event.result}
              word={resultText(event.result)}
              reason={reasonText(event)}
            />,
          )}
          {line(
            t("web.machineFeeds.events.happened"),
            observed_at ? (
              <time dateTime={observed_at}>
                {fullTime(observed_at, timeZone)}
              </time>
            ) : (
              t("web.machineFeeds.noTime")
            ),
          )}
          {line(
            t("web.machineFeeds.events.reached"),
            <time dateTime={event.received_at}>
              {fullTime(event.received_at, timeZone)}
            </time>,
          )}
          {asset
            ? line(
                t("web.machineFeeds.event.machine"),
                <button
                  type="button"
                  className="at-link"
                  onClick={() => onMachine(asset.id)}
                >
                  {asset.name} {asset.code}
                </button>,
              )
            : null}
          {line(t("web.machineFeeds.events.signal"), event.sent.signal, true)}
          {line(
            t("web.machineFeeds.events.received"),
            sentInFull(event.sent),
            true,
          )}
          {read_with
            ? line(
                t("web.machineFeeds.event.setup"),
                t("web.machineFeeds.event.version", {
                  number: read_with.number,
                  date: dateText(read_with.created_at, timeZone),
                }),
              )
            : null}
          {line(t("web.machineFeeds.event.id"), event.event_id, true)}
          {line(
            t("web.machineFeeds.event.sent"),
            <>
              {times_sent === 1
                ? t("web.machineFeeds.event.once")
                : t("web.machineFeeds.event.times", { count: times_sent })}
              {conflicts > 0 ? (
                <small className="mf-quiet">
                  {t("web.machineFeeds.event.conflicts", { count: conflicts })}
                </small>
              ) : null}
            </>,
          )}
        </dl>
      )}
    </WeekSheet>
  );
}
