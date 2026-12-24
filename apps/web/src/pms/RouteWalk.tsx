import { t } from "@hum/i18n/web";
import { type RouteLocation, routeStopPaused } from "@hum/session";
import { type ReactNode, useState } from "react";
import { builderStopText, routePathText, stopLabel } from "../routes-copy.ts";
import type { RouteDraftStop } from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RoutePlate } from "./RoutePage.tsx";

/** Rows a page under 1280px shows before `more checkpoints`. */
const ROWS_FIRST = 3;

export const ADD_ASSET_ID = "route-checkpoints";
export const walkRowId = (asset: string) => `route-stop-${asset}`;
const arrowId = (asset: string, way: "up" | "down") => `route-${way}-${asset}`;

/**
 * The builder's checkpoints in walking order (#522). The arrows are the full
 * way to reorder; on a wide page the handle drags as well. The selected
 * checkpoint opens beside the list when the page is wide, under its row when
 * it is not.
 */
export function RouteWalk({
  stops,
  selected,
  wide,
  location,
  errorAt,
  error,
  disabled,
  unfolded,
  onUnfold,
  onSelect,
  onMove,
  onAdd,
  children,
}: {
  stops: readonly RouteDraftStop[];
  selected: string | null;
  wide: boolean;
  location: RouteLocation | null;
  /** The stop the last save stopped on, and what to say at it. */
  errorAt: { asset: string; text: string } | null;
  /** What to say at the list as a whole. */
  error: string | null;
  disabled: boolean;
  unfolded: boolean;
  onUnfold: () => void;
  onSelect: (asset: string | null) => void;
  onMove: (from: number, to: number) => void;
  onAdd: () => void;
  /** The selected checkpoint's editor, for a page that opens it in place. */
  children: ReactNode;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  const shows = (stop: RouteDraftStop, at: number) =>
    wide ||
    unfolded ||
    at < ROWS_FIRST ||
    stop.asset_id === selected ||
    stop.asset_id === errorAt?.asset;
  const hidden = stops.filter((stop, at) => !shows(stop, at)).length;

  const move = (from: number, to: number) => {
    const stop = stops[from];
    if (!stop || from === to || to < 0 || to >= stops.length) return null;
    if (to >= ROWS_FIRST) onUnfold();
    onMove(from, to);
    setSaid(
      t("web.routes.moved", {
        asset: stopLabel(stop),
        number: to + 1,
        total: stops.length,
      }),
    );
    return stop.asset_id;
  };
  const press = (from: number, way: "up" | "down") => {
    const to = way === "up" ? from - 1 : from + 1;
    const asset = move(from, to);
    if (!asset) return;
    const stays = way === "up" ? to > 0 : to < stops.length - 1;
    const other = way === "up" ? "down" : "up";
    requestAnimationFrame(() =>
      document.getElementById(arrowId(asset, stays ? way : other))?.focus(),
    );
  };

  return (
    <RoutePlate
      id="route-walk"
      title={t("web.routes.checkpoints")}
      count={stops.length}
      note={t("web.routes.walkOrder")}
    >
      {stops.length > 0 ? (
        <ol className="route-walk">
          {stops.map((stop, at) =>
            shows(stop, at) ? (
              <li
                key={stop.asset_id}
                className={[
                  "route-walk-item",
                  stop.asset_id === selected && "is-selected",
                  over === at && dragged !== null && dragged !== at
                    ? dragged < at
                      ? "is-drop-after"
                      : "is-drop-before"
                    : false,
                ]
                  .filter(Boolean)
                  .join(" ")}
                onDragOver={(e) => {
                  if (dragged === null) return;
                  e.preventDefault();
                  setOver(at);
                }}
                onDrop={(e) => {
                  if (dragged === null) return;
                  e.preventDefault();
                  move(dragged, at);
                  setDragged(null);
                  setOver(null);
                }}
              >
                <div className="route-walk-row">
                  {wide ? (
                    <span
                      className="route-grip"
                      aria-hidden="true"
                      draggable={!disabled}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", stop.asset_id);
                        const row = e.currentTarget.closest("li");
                        if (row) e.dataTransfer.setDragImage(row, 12, 12);
                        setDragged(at);
                      }}
                      onDragEnd={() => {
                        setDragged(null);
                        setOver(null);
                      }}
                    >
                      <Icon id="grip" size={16} />
                    </span>
                  ) : null}
                  <span className="route-stop-number">{at + 1}</span>
                  <button
                    id={walkRowId(stop.asset_id)}
                    type="button"
                    className="route-walk-pick"
                    {...(wide
                      ? { "aria-pressed": stop.asset_id === selected }
                      : { "aria-expanded": stop.asset_id === selected })}
                    onClick={() =>
                      onSelect(
                        !wide && stop.asset_id === selected
                          ? null
                          : stop.asset_id,
                      )
                    }
                  >
                    <span className="route-stop-name">
                      <span className="route-strong">
                        {stop.asset_name ?? t("web.routes.unnamedAsset")}
                      </span>
                      {stop.asset_code ? (
                        <span className="hum-tag-id">{stop.asset_code}</span>
                      ) : null}
                    </span>
                    <span className="route-second route-walk-work">
                      {routeStopPaused(stop) ? (
                        <Icon id="pause-bars" size={14} />
                      ) : null}
                      {builderStopText(stop)}
                    </span>
                  </button>
                  <span className="route-arrows">
                    <button
                      id={arrowId(stop.asset_id, "up")}
                      type="button"
                      className="co-icon-button"
                      aria-label={t("web.routes.moveUp", {
                        asset: stopLabel(stop),
                      })}
                      disabled={disabled || at === 0}
                      onClick={() => press(at, "up")}
                    >
                      <Icon id="arrow-up" size={16} />
                    </button>
                    <button
                      id={arrowId(stop.asset_id, "down")}
                      type="button"
                      className="co-icon-button"
                      aria-label={t("web.routes.moveDown", {
                        asset: stopLabel(stop),
                      })}
                      disabled={disabled || at === stops.length - 1}
                      onClick={() => press(at, "down")}
                    >
                      <Icon id="arrow-down" size={16} />
                    </button>
                  </span>
                </div>
                {errorAt?.asset === stop.asset_id ? (
                  <p className="hum-field-error route-walk-error" role="alert">
                    {errorAt.text}
                  </p>
                ) : null}
                {!wide && stop.asset_id === selected ? children : null}
              </li>
            ) : null,
          )}
        </ol>
      ) : null}
      {hidden > 0 ? (
        <button type="button" className="route-show-all" onClick={onUnfold}>
          {t("web.routes.moreCheckpoints", { count: hidden })}
        </button>
      ) : null}
      {error ? (
        <p
          id={`${ADD_ASSET_ID}-error`}
          className="hum-field-error route-walk-error"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <div className="route-add-row">
        <button
          id={ADD_ASSET_ID}
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-describedby={error ? `${ADD_ASSET_ID}-error` : undefined}
          disabled={disabled || !location}
          onClick={onAdd}
        >
          <Icon id="plus" size={14} />
          {t("web.routes.addAsset")}
        </button>
        <p className="route-second">
          {location
            ? t("web.routes.from", { location: routePathText(location) })
            : t("web.routes.locationFirst")}
        </p>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {said}
      </p>
    </RoutePlate>
  );
}
