import { t } from "@hum/i18n/web";
import {
  criticalityLevel,
  mainPhotoPath,
  type SiteRequest,
  siteDayTime,
  type WorkOrder,
} from "@hum/session";
import type { ReactNode } from "react";
import { Tab, TabList, TabPanel, Tabs } from "@/tabs.tsx";
import {
  RecordActivity,
  type RecordActivityState,
} from "../audit/RecordActivity.tsx";
import { RequestMark } from "../conflicts/AgentMark.tsx";
import { raisedText } from "../imported-work-model.ts";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { requestViewCopy as words } from "../request-view-copy.ts";
import {
  decidedBy,
  photoCaption,
  type requestCard,
} from "../request-view-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { triageCopy } from "../triage-copy.ts";
import { ago, historyOn, openWorkOn, waitingOn } from "../triage-model.ts";
import { StoppedSignal } from "../work-orders/AssetDowntime.tsx";
import { OrderStatePill } from "../work-orders/OrderApproval.tsx";
import type { WorkAsset } from "../work-orders/WorkOrderDialogs.tsx";
import { mediaContentPath } from "../work-orders-api.ts";
import { codeOf } from "../work-orders-model.ts";
import { RaisedByLine, RaisedByRow } from "./RaisedBy.tsx";
import { RequestStatePill } from "./StatePill.tsx";

/**
 * One request, read the same way in Request Triage and on its own page
 * (DESIGN.md "Asset, PM, part, purchase and request records", Request): what
 * the person wrote, their photos, what it is about, then who sent it.
 */
export function RequestRecord({
  request,
  asset,
  assetType,
  place,
  source,
  since,
  narrow,
  textId,
  now,
  timeZone,
  children,
}: {
  request: SiteRequest;
  asset: WorkAsset | undefined;
  assetType: { drawing: string | null } | null;
  place: string;
  source: string;
  /** What follows the state (`stateLine`); null leaves the state out too. */
  since: string | null;
  narrow: boolean;
  textId?: string;
  now: Date;
  timeZone: string;
  /** What this reader is told about emails to the person who asked. */
  children?: ReactNode;
}) {
  const caption = photoCaption(request.photos, narrow);
  return (
    <section className="rq-panel rq-record">
      <h1 className="rq-words" id={textId}>
        {request.description}
      </h1>
      {request.photos.length > 0 ? (
        <div className="rq-photos">
          <RequestPhotoLinks photos={request.photos} />
          {caption ? <p>{caption}</p> : null}
        </div>
      ) : null}
      <div className="rq-about">
        {asset ? (
          <AssetPicture
            src={
              asset.main_photo
                ? mainPhotoPath(asset.id, asset.main_photo)
                : null
            }
            name={asset.name}
            type={assetType}
            slot="work"
          />
        ) : null}
        <div>
          <p className="rq-about-name">{asset?.name ?? place}</p>
          {asset ? (
            <p className="rq-about-meta">
              <AssetFacts asset={asset} />
              <span>{place}</span>
            </p>
          ) : null}
        </div>
      </div>
      <div className="rq-from">
        {request.raised_by ? (
          <p>
            <RaisedByLine
              by={request.raised_by}
              at={request.created_at}
              timeZone={timeZone}
            />
          </p>
        ) : (
          <p>{source}</p>
        )}
        {since ? (
          <p className="rq-state">
            <RequestStatePill
              state={request.state}
              label={triageCopy.states[request.state]}
            />
            <span>{since}</span>
          </p>
        ) : null}
        <RequestMark request={request} now={now} timeZone={timeZone} />
        {children}
      </div>
    </section>
  );
}

/** The sender's photos: each opens full size once it has finished uploading. */
export function RequestPhotoLinks({
  photos,
}: {
  photos: SiteRequest["photos"];
}) {
  return (
    <ul>
      {photos.map((photo, i) => (
        <li key={photo.id}>
          {photo.verified_at ? (
            <a
              href={mediaContentPath(photo.id)}
              target="_blank"
              rel="noopener"
              aria-label={triageCopy.openPhoto(i + 1)}
            >
              <img
                src={mediaContentPath(photo.id)}
                alt={triageCopy.photo(i + 1)}
                loading="lazy"
              />
            </a>
          ) : (
            <span className="rq-photo-waiting">
              <Icon id="clock" size={16} />
              <span className="sr-only">{triageCopy.photoWaiting}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The record's still shape while it loads: words, a photo, what it is about. */
export function RequestSkeleton() {
  return (
    <div className="rq-panel rq-skeleton" aria-hidden="true">
      <span className="hum-skeleton" />
      <span className="hum-skeleton" />
      <span className="hum-skeleton rq-skeleton-photo" />
      <span className="hum-skeleton" />
    </div>
  );
}

/** The panel beside it, while the request is on its way. */
export function RequestSideSkeleton() {
  return (
    <div className="rq-side" aria-hidden="true">
      <div className="rq-panel rq-skeleton">
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
      </div>
    </div>
  );
}

/** Rows of the list, at the height of a request with one line of words. */
export function RequestRowsSkeleton() {
  return (
    <li className="rq-rows-skeleton" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <span key={row}>
          <span className="hum-skeleton" />
          <span className="hum-skeleton" />
          <span className="hum-skeleton" />
        </span>
      ))}
    </li>
  );
}

function AssetFacts({ asset }: { asset: WorkAsset }) {
  const level = criticalityLevel(asset.criticality);
  return (
    <>
      {asset.code ? <span className="nq-code">{asset.code}</span> : null}
      <span>
        {level
          ? t("web.requests.TriagePage.RequestAssetMeta", { level })
          : t("web.requests.TriagePage.RequestAssetMeta.2")}
      </span>
      {asset.latest_stop?.restarted_at === null ? <StoppedSignal /> : null}
    </>
  );
}

/** A work order named by its code and title, with its own state beside it. */
function OrderRow({
  order,
  timeZone,
  onOpenOrder,
}: {
  order: WorkOrder;
  /** Given when the row says when the work order was made. */
  timeZone?: string;
  onOpenOrder: (id: string) => void;
}) {
  return (
    <div className="rq-order">
      <button
        type="button"
        className="wo-link"
        onClick={() => onOpenOrder(order.id)}
      >
        <span className="nq-code">{codeOf(order)}</span> {order.title}{" "}
        <WordsBy by={order.title_by} />
      </button>
      <span className="rq-order-state">
        <OrderStatePill order={order} />
        {timeZone ? (
          <span>{raisedText(order, timeZone, siteDayTime)}</span>
        ) : null}
      </span>
    </div>
  );
}

function OrderRows({
  orders,
  none,
  ...row
}: {
  orders: readonly WorkOrder[];
  none: string;
  timeZone?: string;
  onOpenOrder: (id: string) => void;
}) {
  if (orders.length === 0) return <span className="rq-none">{none}</span>;
  return (
    <ul className="rq-orders">
      {orders.map((order) => (
        <li key={order.id}>
          <OrderRow order={order} {...row} />
        </li>
      ))}
    </ul>
  );
}

/**
 * What became of the request. The decision is one fact, and the state of the
 * work order it became is another.
 */
export function RequestOutcome({
  request,
  card,
  carried,
  planners,
  timeZone,
  onOpenOrder,
}: {
  request: SiteRequest;
  card: ReturnType<typeof requestCard>;
  carried: string | null;
  /** Null until the site's people are known. */
  planners: string[] | null;
  timeZone: string;
  onOpenOrder: (id: string) => void;
}) {
  const orders = (rows: readonly WorkOrder[]) => (
    <OrderRows
      orders={rows}
      none={words.noOtherOpenWork}
      onOpenOrder={onOpenOrder}
    />
  );
  return (
    <section className="rq-panel rq-outcome" aria-labelledby="rq-outcome-title">
      <h2 id="rq-outcome-title">
        {card.kind === "went" ? words.whereItWent : words.whereItStands}
      </h2>
      <dl>
        {card.kind === "stands" ? (
          <>
            <div>
              <dt>{words.nextStep}</dt>
              <dd>
                {words.nextStepBody}
                {planners && planners.length > 0
                  ? ` ${words.plannersHere(planners.join(", "))}`
                  : null}
              </dd>
            </div>
            <div>
              <dt>{words.openWorkOn(card.place)}</dt>
              <dd>{orders(card.open)}</dd>
            </div>
          </>
        ) : (
          <div>
            <dt>{words.decision}</dt>
            <dd className="rq-state">
              <RequestStatePill
                state={request.state}
                label={triageCopy.states[request.state]}
              />
              <span>{decidedBy(request, timeZone)}</span>
            </dd>
          </div>
        )}
        {card.kind === "rejected" ? (
          <div>
            <dt>{triageCopy.reasonLabel}</dt>
            <dd className="rq-reason">{card.reason}</dd>
          </div>
        ) : null}
        {card.kind === "went" ? (
          <>
            <div>
              <dt>{words.workOrder}</dt>
              <dd>
                {card.order ? (
                  <OrderRow order={card.order} onOpenOrder={onOpenOrder} />
                ) : (
                  card.code
                )}
                {carried ? <p className="rq-carried">{carried}</p> : null}
              </dd>
            </div>
            <div>
              <dt>{words.alsoOpenOn(card.place)}</dt>
              <dd>{orders(card.also)}</dd>
            </div>
          </>
        ) : null}
      </dl>
    </section>
  );
}

/** `Details` and `Activity`, beside a request. */
export function RequestSide({
  activity,
  tab,
  onTab,
  activityBody,
  children,
}: {
  activity: RecordActivityState | null;
  tab: RequestSideTab;
  onTab: (tab: RequestSideTab) => void;
  /** The thread, when the page adds to it. */
  activityBody?: ReactNode;
  /** The details. */
  children: ReactNode;
}) {
  if (!activity) return <div className="rq-side">{children}</div>;
  return (
    <Tabs
      className="rq-side"
      selectedKey={tab}
      onSelectionChange={(key) =>
        onTab(key === "activity" ? "activity" : "detail")
      }
    >
      <TabList aria-label={triageCopy.railLabel}>
        <Tab id="detail">{t("web.comments.details")}</Tab>
        <Tab id="activity" count={activity.total ?? undefined}>
          {t("web.comments.activity")}
        </Tab>
      </TabList>
      <TabPanel id="detail">{children}</TabPanel>
      <TabPanel id="activity">
        <div className="rq-panel">
          {activityBody ?? <RecordActivity activity={activity} />}
        </div>
      </TabPanel>
    </Tabs>
  );
}

export type RequestSideTab = "detail" | "activity";

/** What else is known where the request came from: one panel, a heading each. */
export function RequestDetails({
  request,
  orders,
  waiting,
  asset,
  place,
  now,
  timeZone,
  onOpenOrder,
  onOpenRequest,
}: {
  request: SiteRequest;
  orders: readonly WorkOrder[];
  asset: WorkAsset | undefined;
  place: string;
  now: Date;
  timeZone: string;
  onOpenOrder: (id: string) => void;
} & (
  | { waiting: readonly SiteRequest[]; onOpenRequest: (id: string) => void }
  | { waiting?: undefined; onOpenRequest?: undefined }
)) {
  const others = waiting ? waitingOn(waiting, request) : null;
  const list = (rows: readonly WorkOrder[]) => (
    <OrderRows
      orders={rows}
      none={triageCopy.railNone}
      timeZone={timeZone}
      onOpenOrder={onOpenOrder}
    />
  );
  return (
    <dl className="rq-panel rq-details">
      {asset ? (
        <div>
          <dt>{triageCopy.railAsset}</dt>
          <dd>
            {asset.name}
            <p className="rq-about-meta">
              <AssetFacts asset={asset} />
            </p>
          </dd>
        </div>
      ) : null}
      <div>
        <dt>{triageCopy.railPlace}</dt>
        <dd>{place}</dd>
      </div>
      {asset ? (
        <>
          <div>
            <dt>{triageCopy.railOpenWork}</dt>
            <dd>{list(openWorkOn(orders, request.asset_id))}</dd>
          </div>
          {others ? (
            <div>
              <dt>{triageCopy.railWaiting}</dt>
              <dd>
                {others.length === 0 ? (
                  <span className="rq-none">{triageCopy.railNone}</span>
                ) : (
                  <ul className="rq-orders">
                    {others.map((r) => (
                      <li key={r.id} className="rq-order">
                        <button
                          type="button"
                          className="wo-link"
                          onClick={() => onOpenRequest?.(r.id)}
                        >
                          {r.description}
                        </button>
                        {r.raised_by ? <RaisedByRow by={r.raised_by} /> : null}
                        <span className="rq-order-state">
                          {ago(r.created_at, now)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{triageCopy.railHistory}</dt>
            <dd>{list(historyOn(orders, request.asset_id, now))}</dd>
          </div>
        </>
      ) : null}
    </dl>
  );
}
