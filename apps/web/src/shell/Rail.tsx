import { assetEventLine, leftPlace } from "@hum/session";
import type { CSSProperties, ReactNode } from "react";
import { whenText } from "../asset-lifecycle-model.ts";
import { assetsCopy, lifecycleCopy } from "../assets-copy.ts";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { FieldMark, OpenClashes } from "../conflicts/FieldReview.tsx";
import { ActivityList, RailTabs } from "../locations/AssetActivity.tsx";
import type { Assets } from "../locations/useAssets.ts";
import { locationsCopy as words } from "../locations-copy.ts";
import type { LocationsState } from "../locations-model.ts";

export function Rail({
  state,
  siteName,
  siteCode,
  assetCount,
  assets,
  qrCard,
  loading = false,
}: {
  state: LocationsState;
  siteName: string;
  siteCode: string;
  /** Null until the assets are read, and when they could not be (#1354). */
  assetCount: number | null;
  /** A location's Activity: assets that moved in and out of it (#71). */
  assets?: Assets;
  qrCard?: ReactNode;
  /** A return is reopening an asset (#768): the rail shows only loading. */
  loading?: boolean;
}) {
  const { load, selected } = state;
  const tabs = assets && selected !== null && !loading;
  const location =
    load.kind === "loaded" && selected !== null
      ? load.rows.find((r) => r.id === selected)
      : undefined;
  // The audit trail's Activity when the shell has it; else the moves in and out.
  const record = useRecordActivity(
    "location",
    selected ?? "",
    location ? `${location.code} ${location.name}` : "",
    Boolean(tabs && location),
  );
  const body = (
    <>
      {tabs && assets.railTab === "activity" ? (
        <OpenClashes table="location" id={selected} />
      ) : null}
      {tabs && assets.railTab === "activity" && record ? (
        <RecordActivity activity={record} />
      ) : tabs && assets.railTab === "activity" ? (
        <ActivityList
          activity={assets.activity}
          place={{ kind: "location", id: selected }}
          timeZone={assets.timeZone}
          onRetry={assets.reloadActivity}
        />
      ) : load.kind === "loaded" && !loading ? (
        <>
          <Details
            state={state}
            siteName={siteName}
            siteCode={siteCode}
            assetCount={assetCount}
            assets={assets}
          />
          {qrCard}
        </>
      ) : load.kind === "loading" || loading ? (
        <div className="loc-rail-skeleton" aria-hidden="true">
          {[60, 200, 180, 190, 170].map((w) => (
            <span key={w} className="hum-skeleton" style={{ width: w }} />
          ))}
        </div>
      ) : null}
    </>
  );
  return (
    <aside className="shell-rail" aria-label={words.detailsLabel}>
      {tabs ? (
        <RailTabs
          assets={assets}
          count={
            record
              ? record.total
              : assets.activity?.ok
                ? assets.activity.value.events.length
                : null
          }
        >
          {body}
        </RailTabs>
      ) : (
        <>
          <div className="rail-head">
            <h2 className="loc-rail-heading">{words.details}</h2>
          </div>
          <div className="rail-body">{body}</div>
        </>
      )}
    </aside>
  );
}

function Details({
  state,
  siteName,
  siteCode,
  assetCount,
  assets,
}: {
  state: LocationsState;
  siteName: string;
  siteCode: string;
  assetCount: number | null;
  assets?: Assets;
}) {
  const { load, selected } = state;
  if (load.kind !== "loaded") return null;
  const { tree, rows } = load;
  const self = selected === null ? undefined : tree.get(selected);
  const path = self ? tree.path(self.id) : [];
  const items: [string, string, string?][] = [
    [words.rows.code, self ? self.code : siteCode],
  ];
  if (self)
    items.push([words.rows.inside, path.at(-1)?.name ?? siteName, "parent_id"]);
  items.push(
    [words.rows.directlyInside, words.number(tree.children(selected).length)],
    [
      words.rows.inAll,
      words.number(self ? tree.countBelow(self.id) : rows.length),
    ],
  );
  if (assetCount !== null)
    items.push([assetsCopy.inAll, words.number(assetCount)]);
  const full = self ? [siteName, ...path.map((p) => p.name), self.name] : [];
  const activity = assets?.activity?.ok ? assets.activity.value : null;
  const place = self ? { kind: "location" as const, id: self.id } : null;
  const lastMove =
    place && activity
      ? activity.events.find((event) => leftPlace(event, place))
      : undefined;

  return (
    <>
      <dl className="rail-rows loc-rail-rows">
        {items.map(([label, value, field]) => (
          <div key={label} className="rail-row">
            <dt>{label}</dt>
            <dd className={label === words.rows.code ? "loc-code" : undefined}>
              {value}
              {self && field && assets ? (
                <FieldMark
                  table="location"
                  id={self.id}
                  field={field}
                  onOpen={() => assets.setRailTab("activity")}
                />
              ) : null}
            </dd>
          </div>
        ))}
        {lastMove && place && activity && assets ? (
          <div className="rail-row">
            <dt>{lifecycleCopy.lastMove}</dt>
            <dd>
              {
                assetEventLine(
                  lastMove,
                  place,
                  (id) => activity.names[id]?.name ?? "—",
                ).title
              }
              <p className="at-rail-sub">
                {whenText(lastMove.created_at, new Date(), assets.timeZone)} ·{" "}
                {lastMove.actor_name}
              </p>
            </dd>
          </div>
        ) : null}
      </dl>
      {full.length > 2 ? (
        <section className="loc-path">
          <h3 className="loc-rail-heading">{words.fullPathHeading}</h3>
          <ol>
            {full.map((name, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: a path's places are positional
                key={i}
                style={{ "--level": i } as CSSProperties}
                aria-current={i === full.length - 1 ? "location" : undefined}
                title={name}
              >
                {name}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
