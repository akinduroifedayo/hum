import {
  type AssetActivity,
  type AssetRow,
  assetEventLine,
  dayText,
  eventActor,
  movedOutOf,
  movedOutUntil,
  type PlaceRef,
  placeName,
  recentArrival,
  retiredChildrenLine,
  retirement,
  whenParts,
} from "@hum/session";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { whenText } from "../asset-lifecycle-model.ts";
import type { AssetsResult } from "../assets-api.ts";
import { lifecycleCopy as words } from "../assets-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Assets } from "./useAssets.ts";

/** State changes and moves on a record, newest first, kept for good (Assets rule 2). */
export function ActivityList({
  activity,
  place,
  timeZone,
  onRetry,
}: {
  activity: AssetsResult<AssetActivity> | null;
  place: PlaceRef;
  timeZone: string;
  onRetry: () => void;
}) {
  if (activity === null)
    return (
      <div
        className="loc-rail-skeleton"
        role="status"
        aria-busy="true"
        aria-label={words.activityLoading}
      >
        {[180, 140, 200].map((w) => (
          <span key={w} className="hum-skeleton" style={{ width: w }} />
        ))}
      </div>
    );
  if (!activity.ok)
    return (
      <div className="at-rail-failed" role="alert">
        <p>{words.activityFailed}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onRetry}
        >
          {words.retry}
        </button>
      </div>
    );
  const { events, names } = activity.value;
  if (events.length === 0)
    return <p className="at-rail-sub">{words.noActivity}</p>;
  const nameOf = (id: string) => names[id]?.name ?? "—";
  const now = new Date();
  return (
    <ol className="at-activity">
      {events.map((event) => {
        const line = assetEventLine(event, place, nameOf);
        return (
          <li key={event.id}>
            <p className="at-activity-title">{line.title}</p>
            <p className="at-activity-detail">
              {eventActor(event)} · {whenText(event.created_at, now, timeZone)}
            </p>
            {line.detail ? (
              <p className="at-activity-detail">{line.detail}</p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Details | Activity · N, the rail's two tabs. */
export function RailTabs({
  assets,
  count,
}: {
  assets: Assets;
  count: number | null;
}) {
  return (
    <SegmentedControl
      className="rail-tabs"
      aria-label={words.railTabs}
      selectedKeys={[assets.railTab]}
      onSelectionChange={onChoice<typeof assets.railTab>(assets.setRailTab)}
    >
      {(["details", "activity"] as const).map((tab) => (
        <SegmentedControlItem key={tab} id={tab}>
          {tab === "details"
            ? words.details
            : count === null
              ? words.activity
              : words.activityCount(count)}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** The read-only page's banner: who retired it, when, why and where its child assets went. */
export function RetiredBanner({
  asset,
  assets,
}: {
  asset: AssetRow;
  assets: Assets;
}) {
  const activity = assets.activity?.ok ? assets.activity.value : null;
  const event = activity ? retirement(activity.events, asset.id) : null;
  const nameOf = (id: string) => activity?.names[id]?.name ?? "—";
  const children = event ? retiredChildrenLine(event, nameOf) : null;
  return (
    <div className="asset-banner" role="note">
      <Icon id="lock" size={16} />
      <div>
        <p className="asset-banner-title">
          {event
            ? words.retiredOn(
                dayText(new Date(event.created_at), assets.timeZone),
                eventActor(event),
              )
            : words.retiredBefore}
        </p>
        {event?.reason ? <p>“{event.reason}”</p> : null}
        {children ? <p>{children}</p> : null}
      </div>
    </div>
  );
}

/** At the new place: `Moved here from Line 3 today at 10:42 by Dana Reyes.`, for 7 days. */
export function ArrivalNote({
  asset,
  assets,
}: {
  asset: AssetRow;
  assets: Assets;
}) {
  const now = new Date();
  const event = recentArrival(assets.recentMoves, asset.id, now);
  if (!event) return null;
  const from = placeName(assets.tree, {
    location_id: event.from_location_id,
    parent_id: event.from_parent_id,
  });
  return (
    <div className="asset-note" role="note">
      <Icon id="move" size={16} />
      <p>
        {words.arrived(
          from,
          whenParts(event.created_at, now, assets.timeZone),
          event.actor_name,
        )}
      </p>
      <button
        type="button"
        className="loc-crumb"
        onClick={() => assets.setRailTab("activity")}
      >
        {words.seeActivity}
      </button>
    </div>
  );
}

/** The old place's `Moved out N` group: each move for exactly 7 days (Foundation rule 11). */
export function MovedOut({
  place,
  assets,
}: {
  place: PlaceRef;
  assets: Assets;
}) {
  const now = new Date();
  const rows = movedOutOf(assets.recentMoves, place, now, (event) => {
    const asset = assets.tree.get(event.asset_id);
    return place.kind === "location"
      ? asset?.location_id === place.id &&
          (event.from_location_id !== event.to_location_id ||
            asset.parent_id === null)
      : asset?.parent_id === place.id;
  });
  if (rows.length === 0) return null;
  return (
    <section
      className={`asset-section asset-moved-out${place.kind === "location" ? " is-location" : ""}`}
    >
      <div className="asset-section-title">
        <h2 className="hum-type-title-section">{words.movedOut}</h2>
        <p>{rows.length.toLocaleString("en-US")}</p>
      </div>
      <ul>
        {rows.map((event) => {
          const asset = assets.tree.get(event.asset_id);
          const to = placeName(assets.tree, {
            location_id: event.to_location_id,
            parent_id: event.to_parent_id,
          });
          return (
            <li key={event.id}>
              <span className="loc-code">{asset?.code}</span>
              {asset ? (
                <button
                  type="button"
                  className="loc-crumb"
                  onClick={() => assets.openAsset(asset)}
                >
                  {asset.name}
                </button>
              ) : null}
              <span>→ {to}</span>
              <span className="asset-moved-meta">
                {whenText(event.created_at, now, assets.timeZone)} ·{" "}
                {event.actor_name} ·{" "}
                {words.showsUntil(
                  dayText(movedOutUntil(event), assets.timeZone),
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="at-help">{words.movedOutNote}</p>
    </section>
  );
}
