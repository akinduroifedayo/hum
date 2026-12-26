import { t } from "@hum/i18n/web";
import {
  labelToken,
  type MyRequest,
  type RequestCode,
  type RequestFilter,
  type RequestReadMarks,
  siteDayTime,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { automaticFetch } from "../api-call.ts";
import { createMyRequestsApi } from "../my-requests-api.ts";
import {
  createMyRequests,
  type MyRequestsState,
} from "../my-requests-controller.ts";
import { ReportForm } from "../requests/RequestForm.tsx";
import { STATE_ICON } from "../requests/StatePill.tsx";
import type { AppLabel, RequestsApi } from "../requests-api.ts";
import { requestsCopy } from "../requests-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";
import {
  HomeCard,
  type HomeContext,
  HomeDetails,
  Quiet,
  Tag,
  useDetails,
  WidgetFailed,
} from "./HomeParts.tsx";
import { buttonClass, HomeRow, StateNote } from "./HomeRow.tsx";
import type { FilledButton } from "./home-model.ts";
import { type HomeVisit, useController, useStore } from "./useHome.ts";

const REFRESH_MS = 60_000;

const inCard = (wide: boolean, children: ReactNode) => (
  <div className={`req-page req-in-sheet${wide ? " is-wide" : ""}`}>
    <div className="req-main">{children}</div>
  </div>
);

type Read<T> =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ok"; value: T };

/** The form for one place, sent as the signed-in person. */
function PlaceReport({
  token,
  api,
  online,
}: {
  token: string;
  api: RequestsApi;
  online: boolean;
}) {
  const [label, setLabel] = useState<Read<AppLabel>>({ kind: "loading" });
  const read = useCallback(() => {
    setLabel({ kind: "loading" });
    void api
      .appLabel(token)
      .then((res) =>
        setLabel(
          res.ok ? { kind: "ok", value: res.value } : { kind: "failed" },
        ),
      );
  }, [api, token]);
  useEffect(read, [read]);
  if (label.kind === "loading")
    return <SkeletonLines label={t("web.home.requests.formLoading")} />;
  if (label.kind === "failed")
    return <WidgetFailed online={online} busy={false} onRetry={read} />;
  const { value } = label;
  if (value.outcome === "requester_form")
    return (
      <ReportForm
        api={api}
        token={token}
        form={value.form}
        via="app"
        frame={inCard}
      />
    );
  return (
    <Quiet>
      {value.outcome === "requester_paused"
        ? requestsCopy.pausedBody(value.form.site, value.form.place.name)
        : t("web.home.requests.noPlace")}
    </Quiet>
  );
}

const MOST_PLACES = 20;

function Report({
  start,
  api,
  context,
  onDone,
}: {
  /** The label to report at, or null to choose one. */
  start: string | null;
  api: RequestsApi;
  context: HomeContext;
  onDone: () => void;
}) {
  const [token, setToken] = useState(start);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Read<RequestCode[]>>({
    kind: "loading",
  });
  const { siteId, online } = context;
  // The button that stays put, so a keyboard keeps its place as the parts of
  // the report swap under it.
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  const read = useCallback(() => {
    setPlaces({ kind: "loading" });
    void createMyRequestsApi(siteId)
      .labels()
      .then((res) =>
        setPlaces(
          res.ok ? { kind: "ok", value: res.value } : { kind: "failed" },
        ),
      );
  }, [siteId]);
  useEffect(() => {
    if (start === null) read();
  }, [start, read]);
  const wanted = query.trim().toLowerCase();
  const matches =
    places.kind === "ok"
      ? places.value.filter(({ name, code }) =>
          `${code} ${name}`.toLowerCase().includes(wanted),
        )
      : [];
  return (
    <HomeCard
      title={t("web.home.requests.report")}
      span="full"
      actions={
        <button
          ref={back}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onDone}
        >
          {t("web.home.requests.back")}
        </button>
      }
    >
      {token !== null ? (
        <PlaceReport key={token} token={token} api={api} online={online} />
      ) : places.kind === "loading" ? (
        <SkeletonLines label={t("web.home.requests.placesLoading")} />
      ) : places.kind === "failed" ? (
        <WidgetFailed online={online} busy={false} onRetry={read} />
      ) : (
        <>
          <label className="home-field">
            <span className="hum-label">{t("web.home.requests.find")}</span>
            <input
              className="hum-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {matches.length === 0 ? (
            <Quiet>{t("web.home.requests.noMatch")}</Quiet>
          ) : (
            <ul className="home-rows">
              {matches.slice(0, MOST_PLACES).map((place) => (
                <HomeRow
                  key={`${place.kind}:${place.id}`}
                  title={place.name}
                  onOpen={() => {
                    setToken(labelToken(place));
                    back.current?.focus();
                  }}
                >
                  <Tag>{place.code}</Tag>
                </HomeRow>
              ))}
            </ul>
          )}
          {matches.length > MOST_PLACES ? (
            <p className="home-sub">
              {t("web.home.requests.morePlaces", {
                count: matches.length - MOST_PLACES,
              })}
            </p>
          ) : null}
        </>
      )}
    </HomeCard>
  );
}

function RequestDetail({
  request,
  timeZone,
  onAgain,
}: {
  request: MyRequest;
  timeZone: string;
  onAgain: (() => void) | undefined;
}) {
  const { decision } = request;
  return (
    <div className="home-request">
      <p className="home-row-facts">
        <Tag>{request.place.code}</Tag>
        <span>
          {t("web.home.requests.sent", {
            at: siteDayTime(request.sent_at, timeZone),
          })}
        </span>
      </p>
      <p>{request.description}</p>
      {request.photos.length > 0 ? (
        <p className="home-sub">
          {t("web.home.requests.photos", { count: request.photos.length })}
        </p>
      ) : null}
      <h3>{requestsCopy.headline[decision.state]}</h3>
      {decision.state === "rejected" ? <p>{decision.reason}</p> : null}
      {"decided_at" in decision ? (
        <p className="home-sub">
          {t("web.home.requests.decided", {
            at: siteDayTime(decision.decided_at, timeZone),
          })}
        </p>
      ) : null}
      {"work_order_status" in decision && decision.work_order_status ? (
        <p>
          {t("web.home.requests.work", {
            status: workOrderStatusLabels[decision.work_order_status],
          })}
        </p>
      ) : null}
      {request.messages.length > 0 ? (
        <>
          <h3>{t("web.home.requests.messages")}</h3>
          <ul className="home-messages">
            {request.messages.map((message) => (
              <li key={message.id}>
                <p>{message.body}</p>
                <p className="home-sub">
                  {siteDayTime(message.sent_at, timeZone)}
                  {message.edited ? ` · ${t("web.home.requests.edited")}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {onAgain ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onAgain}
        >
          {requestsCopy.reportAgain}
        </button>
      ) : null}
    </div>
  );
}

/** Personal request history beside the selected conversation. */
export function RequestsHome({
  api,
  marks,
  visit,
  filled,
  context,
}: {
  api: RequestsApi;
  marks: RequestReadMarks;
  visit: HomeVisit;
  /** The page's one filled button. */
  filled: FilledButton | null;
  context: HomeContext;
}) {
  const { siteId } = context;
  const store = useController(() =>
    createMyRequests({
      read: createMyRequestsApi(siteId).read,
      marks,
      place: visit.request,
    }),
  );
  const state = useStore(store, () => store?.current() ?? null);
  const [report, setReport] = useState<{ label: string | null } | null>(null);
  const [reported, setReported] = useState(false);
  useEffect(() => {
    if (!store) return;
    void store.refresh();
    const automatic = createMyRequestsApi(siteId, automaticFetch);
    const timer = setInterval(
      () => void store.refresh(automatic.read),
      REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [store, siteId]);
  const place = state?.place;
  useEffect(() => {
    if (place) visit.request = place;
  }, [place, visit]);

  const name = t("web.home.requests.title");
  if (!store || !state)
    return <SkeletonLines label={t("web.home.loading", { name })} />;
  if (state.lost) return <Quiet>{t("web.home.lost")}</Quiet>;
  if (report && state.mayReport)
    return (
      <Report
        start={report.label}
        api={api}
        context={context}
        onDone={() => {
          setReport(null);
          setReported(true);
          void store.refresh();
        }}
      />
    );
  return (
    <RequestsView
      state={state}
      filled={filled}
      focusReport={reported}
      context={context}
      onFilter={(filter) => store.setFilter(filter)}
      onSelect={(id) => void store.select(id)}
      onRefresh={() => void store.refresh()}
      onReport={(label) => setReport({ label })}
    />
  );
}

/** The history with its filter in the header, and the chosen request beside it. */
export function RequestsView({
  state,
  filled,
  focusReport = false,
  context: { timeZone, online },
  onFilter,
  onSelect,
  onRefresh,
  onReport,
}: {
  state: MyRequestsState;
  filled: FilledButton | null;
  /** Whether the person just came back from a report, so its button takes focus. */
  focusReport?: boolean;
  context: Pick<HomeContext, "timeZone" | "online">;
  onFilter: (filter: RequestFilter) => void;
  onSelect: (id: string | null) => void;
  onRefresh: () => void;
  /** Starts a report at a label, or at a place still to choose. */
  onReport: (label: string | null) => void;
}) {
  const name = t("web.home.requests.title");
  const { selected, unread } = state;
  const { panel, press } = useDetails();
  return (
    <>
      <HomeCard
        title={name}
        span={selected ? "half" : "full"}
        actions={
          <div className="home-actions">
            <SegmentedControl
              aria-label={t("web.home.requests.show")}
              selectedKeys={[state.place.filter]}
              onSelectionChange={onChoice(onFilter)}
            >
              <SegmentedControlItem id="all" fitLabel>
                {t("web.home.requests.all")}
              </SegmentedControlItem>
              <SegmentedControlItem id="unread" fitLabel>
                {t("web.home.requests.unread", { count: unread.size })}
              </SegmentedControlItem>
            </SegmentedControl>
            {state.mayReport ? (
              <button
                type="button"
                // biome-ignore lint/a11y/noAutofocus: the report the person closed held focus.
                autoFocus={focusReport}
                className={buttonClass(filled === "report")}
                disabled={!online}
                onClick={() => onReport(null)}
              >
                <Icon id="plus" size={14} />
                {t("web.home.requests.report")}
              </button>
            ) : null}
          </div>
        }
      >
        {!state.loaded ? (
          state.failure ? (
            <WidgetFailed
              online={online}
              busy={state.refreshing}
              onRetry={onRefresh}
            />
          ) : (
            <SkeletonLines label={t("web.home.loading", { name })} />
          )
        ) : state.requests.length === 0 ? (
          <Quiet>
            {state.place.filter === "unread"
              ? t("web.home.requests.noUnread")
              : t("web.home.requests.none")}
          </Quiet>
        ) : (
          <ul className="home-rows">
            {state.requests.map((request) => (
              <HomeRow
                key={request.id}
                title={request.description}
                selected={request.id === selected?.id}
                onOpen={() => {
                  press();
                  onSelect(request.id);
                }}
              >
                <span>{request.place.name}</span>
                <span>{siteDayTime(request.sent_at, timeZone)}</span>
                <StateNote
                  quiet
                  icon={STATE_ICON[request.decision.state]}
                  text={requestsCopy.states[request.decision.state]}
                />
                {unread.has(request.id) ? (
                  <b className="home-new">{t("web.home.requests.new")}</b>
                ) : null}
              </HomeRow>
            ))}
          </ul>
        )}
        {state.loaded && state.failure ? (
          <WidgetFailed
            online={online}
            busy={state.refreshing}
            onRetry={onRefresh}
          />
        ) : null}
      </HomeCard>
      {selected ? (
        <HomeDetails panel={panel}>
          <HomeCard
            title={selected.place.name}
            span="half"
            actions={
              <button
                type="button"
                className="home-icon"
                aria-label={t("web.home.requests.close")}
                onClick={() => onSelect(null)}
              >
                <Icon id="close" size={16} />
              </button>
            }
          >
            <RequestDetail
              request={selected}
              timeZone={timeZone}
              onAgain={
                state.mayReport && online
                  ? () => onReport(selected.label)
                  : undefined
              }
            />
          </HomeCard>
        </HomeDetails>
      ) : null}
    </>
  );
}
