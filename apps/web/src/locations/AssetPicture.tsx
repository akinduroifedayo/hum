import { t } from "@hum/i18n/web";
import { pictureRenditionPath } from "@hum/session";
import { assetPicture } from "@hum/tokens";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { TypeIconSvg } from "../asset-types/Drawing.tsx";

export type PictureSlot = keyof typeof assetPicture.web;

export type PhotoStatus = "loading" | "shown" | "failed";

export function AssetPicture({
  src,
  name,
  type,
  slot,
  lane = false,
  muted = false,
  attempt = 0,
  onStatus,
  openable = true,
}: {
  src: string | null;
  name: string;
  type: { drawing: string | null } | null;
  slot: PictureSlot;
  lane?: boolean;
  muted?: boolean;
  attempt?: number;
  onStatus?: (status: PhotoStatus) => void;
  openable?: boolean;
}) {
  const { size, radius, icon } = assetPicture.web[slot];
  const square = src ? pictureRenditionPath(src, "web", slot) : null;
  const photo = square && attempt > 0 ? `${square}&try=${attempt}` : square;
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const report = useRef(onStatus);
  report.current = onStatus;
  const showPhoto = photo !== null && failed !== photo;

  useEffect(() => {
    if (photo) report.current?.("loading");
  }, [photo]);

  const style = {
    "--asset-picture-size": `${size}px`,
    borderRadius: radius,
  } as CSSProperties;
  const classes = `asset-picture${muted ? " is-muted" : ""}`;
  const link = openable && showPhoto && loaded === photo;
  const label = t("web.locations.AssetPicture.AssetPicture.label", { name });
  if (!showPhoto && !type)
    return lane ? (
      <span className={`${classes} is-lane`} style={style} aria-hidden="true" />
    ) : null;
  return (
    <span
      className={classes}
      style={style}
      {...(!showPhoto
        ? { "aria-hidden": true }
        : link
          ? {}
          : { role: "img", "aria-label": label })}
    >
      {type ? (
        <span className="asset-picture-tile" aria-hidden="true">
          <TypeIconSvg drawing={type.drawing} size={icon} />
        </span>
      ) : null}
      {showPhoto ? (
        <img
          key={photo}
          className={`asset-picture-photo${loaded === photo ? " is-loaded" : ""}`}
          src={photo}
          alt=""
          width={size}
          height={size}
          decoding="async"
          onLoad={() => {
            setLoaded(photo);
            report.current?.("shown");
          }}
          onError={() => {
            setFailed(photo);
            report.current?.("failed");
          }}
        />
      ) : null}
      {link && src ? (
        <a
          className="asset-picture-open"
          href={src}
          target="_blank"
          rel="noopener"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="sr-only">{label}</span>
        </a>
      ) : null}
    </span>
  );
}
