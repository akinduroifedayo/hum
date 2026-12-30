import { t } from "@hum/i18n/web";
import {
  type MachineEventView,
  type MachineResult,
  machineResults,
} from "@hum/session";
import { useCallback, useId, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Secondary } from "../asset-types/TypeDialogs.tsx";
import type { MachineFailure, MachineFeedsApi } from "../machine-feeds-api.ts";
import {
  readAs,
  reasonText,
  resultText,
  rowTime,
  sentText,
} from "../machine-feeds-model.ts";
import { onChoice } from "../segments.ts";
import { SkeletonLines } from "../shell/States.tsx";
import { EventSheet } from "./EventSheet.tsx";
import { Result } from "./parts.tsx";
import { useWhileOpen } from "./useWhileOpen.ts";

type Filter = "all" | MachineResult;
interface Shown {
  filter: Filter;
  events: readonly MachineEventView[];
  next: string | null;
  /** Older ones were asked for, so the list stays as it is until it is read again. */
  older: boolean;
}

/** What a feed's gateway sent, newest first, with what Hum made of each. */
export function EventsPanel({
  feedId,
  timeZone,
  now,
  api,
  quiet,
  online,
  onFailure,
  onMachine,
}: {
  feedId: string;
  timeZone: string;
  now: Date;
  api: MachineFeedsApi;
  quiet: MachineFeedsApi;
  online: boolean;
  onFailure: (failure: MachineFailure) => void;
  onMachine: (assetId: string) => void;
}) {
  const id = useId();
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState<Shown | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<MachineEventView | null>(null);
  const showing = useRef(filter);
  showing.current = filter;
  const page = shown?.filter === filter ? shown : null;

  const read = useCallback(
    async (signal: AbortSignal) => {
      const result = filter === "all" ? null : filter;
      const answer = await quiet.events(
        feedId,
        { result, before: null },
        signal,
      );
      if (signal.aborted) return;
      setFailed(!answer.ok);
      if (!answer.ok) return onFailure(answer.error);
      setShown({ filter, ...answer.value, older: false });
    },
    [quiet, feedId, filter, onFailure],
  );
  const again = useWhileOpen(read, online && !more && !page?.older);

  async function older() {
    if (!page?.next) return;
    setMore(true);
    const answer = await api.events(feedId, {
      result: filter === "all" ? null : filter,
      before: page.next,
    });
    setMore(false);
    if (showing.current !== filter) return;
    setFailed(!answer.ok);
    if (!answer.ok) return onFailure(answer.error);
    setShown({
      filter,
      events: [...page.events, ...answer.value.events],
      next: answer.value.next,
      older: true,
    });
  }

  const time = (at: string) => (
    <time dateTime={at}>{rowTime(at, timeZone, now)}</time>
  );
  return (
    <section className="form-panel mf-events" aria-labelledby={`${id}-title`}>
      <div className="form-panel-head mf-head">
        <h2 id={`${id}-title`}>{t("web.machineFeeds.events")}</h2>
        <SegmentedControl
          aria-label={t("web.machineFeeds.events.filter")}
          selectedKeys={[filter]}
          onSelectionChange={onChoice<Filter>(setFilter)}
        >
          {(["all", ...machineResults] as const).map((key) => (
            <SegmentedControlItem key={key} id={key}>
              {key === "all"
                ? t("web.machineFeeds.events.all")
                : resultText(key)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      {failed ? (
        <div role="alert" className="mf-again">
          <p>{t("web.machineFeeds.events.loadFailed")}</p>
          <Secondary
            busy={!online}
            label={t("web.machineFeeds.events.tryAgain")}
            onClick={again}
          />
        </div>
      ) : null}
      {page === null ? (
        failed ? null : online ? (
          <SkeletonLines
            rows={4}
            label={t("web.machineFeeds.events.loading")}
          />
        ) : (
          <p className="mf-quiet">{t("web.machineFeeds.loadOffline")}</p>
        )
      ) : page.events.length === 0 ? (
        <p className="mf-quiet">
          {filter === "all"
            ? t("web.machineFeeds.events.none")
            : t("web.machineFeeds.events.noneOf")}
        </p>
      ) : (
        <>
          <table className="loc-table mf-table mf-event-table">
            <thead>
              <tr>
                <th scope="col">{t("web.machineFeeds.events.happened")}</th>
                <th scope="col">{t("web.machineFeeds.events.reached")}</th>
                <th scope="col">{t("web.machineFeeds.events.signal")}</th>
                <th scope="col">{t("web.machineFeeds.events.received")}</th>
                <th scope="col">{t("web.machineFeeds.events.readAs")}</th>
                <th scope="col">{t("web.machineFeeds.events.result")}</th>
              </tr>
            </thead>
            <tbody>
              {page.events.map((event) => (
                <tr key={event.id}>
                  <td data-label={t("web.machineFeeds.events.happened")}>
                    {event.observed_at
                      ? time(event.observed_at)
                      : t("web.machineFeeds.nothing")}
                  </td>
                  <td data-label={t("web.machineFeeds.events.reached")}>
                    {time(event.received_at)}
                  </td>
                  <td className="mf-lead">
                    <button
                      type="button"
                      className="mf-open webhook-mono"
                      aria-label={t("web.machineFeeds.events.open", {
                        signal: event.sent.signal,
                        received: sentText(event.sent),
                        result: resultText(event.result),
                        time: rowTime(event.received_at, timeZone, now),
                      })}
                      onClick={() => setOpen(event)}
                    >
                      {event.sent.signal}
                    </button>
                  </td>
                  <td
                    className="webhook-mono"
                    data-label={t("web.machineFeeds.events.received")}
                  >
                    {sentText(event.sent)}
                  </td>
                  <td data-label={t("web.machineFeeds.events.readAs")}>
                    {readAs(event)}
                  </td>
                  <td data-label={t("web.machineFeeds.events.result")}>
                    <Result
                      result={event.result}
                      word={resultText(event.result)}
                      reason={reasonText(event)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {page.next ? (
            <div className="mf-older">
              <Secondary
                busy={more || !online}
                label={t("web.machineFeeds.events.older")}
                onClick={() => void older()}
              />
            </div>
          ) : null}
        </>
      )}
      {open ? (
        <EventSheet
          feedId={feedId}
          listed={open}
          timeZone={timeZone}
          api={api}
          onFailure={onFailure}
          onMachine={onMachine}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}
