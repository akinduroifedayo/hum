import type { RequestPlace } from "@hum/session";
import type { ReactNode } from "react";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { requestsCopy as words } from "../requests-copy.ts";
import { shownPath } from "../requests-model.ts";
import { HumMark } from "../shell/HumMark.tsx";
import { Icon } from "../shell/Icon.tsx";
import { ToastRegion } from "../shell/ToastRegion.tsx";

export function Frame({
  site,
  wide = false,
  showNoAccount = true,
  children,
}: {
  site?: string;
  wide?: boolean;
  showNoAccount?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`req-page${wide ? " is-wide" : ""}`}>
      <header className="req-head">
        <span className="req-brand" role="img" aria-label={words.hum}>
          <span className="dock-brand" aria-hidden="true">
            <HumMark height={18} />
          </span>
        </span>
        {site ? (
          <>
            <span className="req-site">{site}</span>
            {showNoAccount ? (
              <span className="req-muted">{words.noAccount}</span>
            ) : null}
          </>
        ) : null}
      </header>
      <main className="req-main">{children}</main>
      <ToastRegion />
    </div>
  );
}

export function Guard({
  icon,
  title,
  body,
  action,
  after,
}: {
  icon: "lock" | "pause" | "ban" | "clock" | "wifi-off" | "alert";
  title: string;
  body: string[];
  action?: { label: string; onClick: () => void };
  after?: string;
}) {
  return (
    <section className="req-guard" aria-labelledby="req-guard-title">
      <span className="req-guard-icon" aria-hidden="true">
        <Icon id={icon} size={20} />
      </span>
      <h1 id="req-guard-title" className="req-guard-title">
        {title}
      </h1>
      {body.map((line) => (
        <p key={line} className="hum-type-body">
          {line}
        </p>
      ))}
      {action ? (
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={action.onClick}
        >
          {action.label}
        </button>
      ) : null}
      {after ? <p className="req-muted">{after}</p> : null}
    </section>
  );
}

export function PlaceCard({
  place,
  photoSrc = null,
}: {
  place: RequestPlace;
  photoSrc?: string | null;
}) {
  const picture = place.picture ?? { kind: "none" };
  return (
    <div className="req-place">
      {place.kind === "location" ? (
        <span className="req-place-picture" aria-hidden="true">
          <Icon id="pin" size={24} />
        </span>
      ) : (
        <span className="req-place-picture">
          <AssetPicture
            src={picture.kind === "photo" ? photoSrc : null}
            name={place.name}
            type={
              picture.kind === "icon"
                ? { drawing: picture.drawing }
                : picture.kind === "photo"
                  ? (picture.fallback ?? null)
                  : null
            }
            slot="work"
          />
        </span>
      )}
      <div className="req-place-text">
        <span className="req-place-name">{place.name}</span>
        <span className="hum-tag-id req-place-code">{place.code}</span>
        {place.path.length > 0 ? (
          <span className="req-place-path" title={place.path.join(" › ")}>
            {shownPath(place.path)}
          </span>
        ) : null}
      </div>
    </div>
  );
}
