import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  assetStateLabels,
  type RouteLocation,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { routePathText, stopLabel, stopLeavingText } from "../routes-copy.ts";
import { type RouteDraftStop, routeAssetChoices } from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
import type { Pms } from "./usePms.ts";

/** The assets of the route's location, picked into the end of the walk. */
export function AddAssetsDialog({
  location,
  stops,
  lookups,
  onRetry,
  onClose,
  onAdd,
}: {
  location: RouteLocation;
  stops: readonly RouteDraftStop[];
  lookups: Pms["lookups"];
  onRetry: () => void;
  onClose: () => void;
  onAdd: (assets: AssetRow[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const choicesFor = (typed: string) =>
    lookups
      ? routeAssetChoices(
          {
            assets: lookups.assets,
            locations: lookups.locations,
            location_id: location.id,
            stops,
          },
          typed,
        )
      : [];
  const every = choicesFor("");
  const shown = choicesFor(query);
  const failed = lookups?.assetsFailed || lookups?.locationsFailed;

  const pick = (id: string, on: boolean) =>
    setPicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (picked.size === 0) return;
    onAdd(every.flatMap(({ asset }) => (picked.has(asset.id) ? asset : [])));
  }

  return (
    <Modal
      width={560}
      className="route-add"
      title={t("web.routes.addTitle")}
      intro={t("web.routes.addIntro", { location: routePathText(location) })}
      busy={false}
      onClose={onClose}
      onSubmit={submit}
      body={
        <>
          <InputGroup>
            <InputGroupAddon>
              <Icon id="search" size={14} />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={t("web.routes.addSearch", {
                location: location.name,
              })}
              placeholder={t("web.routes.addSearch", {
                location: location.name,
              })}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </InputGroup>
          {failed ? (
            <div className="pm-form-note is-alert" role="alert">
              <Icon id="alert" size={16} />
              <p>{t("web.routes.assetsFailed")}</p>
              <TryAgain onClick={onRetry} />
            </div>
          ) : !lookups ? (
            <SkeletonLines
              rows={4}
              widths={["80%", "64%", "72%", "56%"]}
              label={t("web.routes.assetsLoading")}
            />
          ) : shown.length === 0 ? (
            <p className="route-none route-second" role="status">
              {every.length === 0
                ? t("web.routes.addNone", { location: location.name })
                : t("web.routes.addNoMatch", { query: query.trim() })}
            </p>
          ) : (
            <ul className="route-picks">
              {shown.map(({ asset, onRoute, paused }) => {
                const said = (
                  <span className="route-pick">
                    <span className="route-stop-name">
                      <span className="route-strong">{asset.name}</span>
                      <span className="hum-tag-id">{asset.code}</span>
                    </span>
                    {onRoute ? (
                      <span className="route-second">
                        {t("web.routes.onThisRoute")}
                      </span>
                    ) : paused ? (
                      <span className="route-left-out">
                        <Icon id="pause-bars" size={16} />
                        {assetStateLabels[asset.state]}
                      </span>
                    ) : null}
                  </span>
                );
                return (
                  <li key={asset.id} className={onRoute ? "is-on" : undefined}>
                    {onRoute ? (
                      said
                    ) : (
                      <Checkbox
                        isSelected={picked.has(asset.id)}
                        onChange={(on) => pick(asset.id, on)}
                      >
                        {said}
                      </Checkbox>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      }
      note={t("web.routes.addNote")}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {t("web.pms.cancel")}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={picked.size === 0}
          >
            {picked.size === 0
              ? t("web.routes.addAssets")
              : t("web.routes.addCount", { count: picked.size })}
          </button>
        </>
      }
    />
  );
}

function ConfirmDialog({
  title,
  intro,
  keep,
  go,
  onKeep,
  onGo,
}: {
  title: string;
  intro: string;
  keep: string;
  go: string;
  onKeep: () => void;
  onGo: () => void;
}) {
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={title}
      intro={intro}
      busy={false}
      onClose={onKeep}
      onSubmit={(event) => {
        event.preventDefault();
        onGo();
      }}
      body={null}
      note=""
      actions={
        <>
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the safe answer comes first (#768).
            autoFocus
            className="hum-btn hum-btn--secondary"
            onClick={onKeep}
          >
            {keep}
          </button>
          <button type="submit" className="hum-btn is-destructive">
            {go}
          </button>
        </>
      }
    />
  );
}

export function RemoveStopDialog({
  stop,
  onKeep,
  onRemove,
}: {
  stop: RouteDraftStop;
  onKeep: () => void;
  onRemove: () => void;
}) {
  return (
    <ConfirmDialog
      title={t("web.routes.removeTitle")}
      intro={t("web.routes.removeIntro", {
        asset: stopLabel(stop),
        work: stopLeavingText(stop),
      })}
      keep={t("web.routes.keepCheckpoint")}
      go={t("web.routes.removeFromRoute")}
      onKeep={onKeep}
      onGo={onRemove}
    />
  );
}

export function ChangeLocationDialog({
  from,
  count,
  onKeep,
  onChange,
}: {
  from: RouteLocation | null;
  count: number;
  onKeep: () => void;
  onChange: () => void;
}) {
  return (
    <ConfirmDialog
      title={t("web.routes.moveTitle")}
      intro={t("web.routes.moveIntro", {
        count,
        location: routePathText(from),
      })}
      keep={t("web.routes.keepLocation")}
      go={t("web.routes.changeLocation")}
      onKeep={onKeep}
      onGo={onChange}
    />
  );
}
