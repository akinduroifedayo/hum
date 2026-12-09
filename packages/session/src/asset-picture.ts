import { t } from "@hum/i18n/session";
import { assetPicture as assetPictureSizes } from "@hum/tokens";
import { assetTypeDrawings } from "./asset-type-drawings.ts";
import { type AssetTypeIconShape, assetTypeIcons } from "./asset-type-icons.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";

/**
 * An asset's picture (#298, Asset types rule 4): its main photo, else its
 * asset type's icon, else none. A type's icon is its `drawing`: a starter
 * row's key ("01" to "34"), or null for the generic asset icon.
 */

export const mainPhotoKinds = ["media", "document_version"] as const;
export const mainPhotoMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;
export type MainPhotoKind = (typeof mainPhotoKinds)[number];

/**
 * The photo a person picked: a verified work photo on one of the asset's
 * work orders (`media`), or a verified image version of one of the asset's
 * live documents (`document_version`), such as its kept nameplate photo.
 */
export type MainPhoto = {
  kind: MainPhotoKind;
  id: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMainPhoto(value: unknown): value is MainPhoto {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const { kind, id, ...rest } = value as Record<string, unknown>;
  return (
    Object.keys(rest).length === 0 &&
    (mainPhotoKinds as readonly unknown[]).includes(kind) &&
    typeof id === "string" &&
    UUID.test(id)
  );
}

/** A stored or pulled value: the main photo, or null for none or anything else. */
export function mainPhotoOf(value: unknown): MainPhoto | null {
  return isMainPhoto(value)
    ? { kind: value.kind, id: value.id.toLowerCase() }
    : null;
}

/** What the public request page may show: never which file the photo is. */
export type PublicAssetPicture =
  | { kind: "photo"; fallback?: { drawing: string | null } }
  | { kind: "icon"; drawing: string | null }
  | { kind: "none" };

/** A public form's picture as sent; anything else reads as none. */
export function publicAssetPictureOf(value: unknown): PublicAssetPicture {
  if (typeof value !== "object" || value === null) return { kind: "none" };
  const { kind, drawing, fallback } = value as Record<string, unknown>;
  if (kind === "photo")
    return isObject(fallback) &&
      (typeof fallback.drawing === "string" || fallback.drawing === null)
      ? { kind: "photo", fallback: { drawing: fallback.drawing } }
      : { kind: "photo" };
  if (kind === "icon" && (drawing === null || typeof drawing === "string"))
    return { kind: "icon", drawing };
  return { kind: "none" };
}

export type AssetPicture =
  | { kind: "photo"; photo: MainPhoto }
  | Exclude<PublicAssetPicture, { kind: "photo" }>;

/** The order every surface follows. `type` is null for an asset with no type. */
export function assetPicture(
  mainPhoto: MainPhoto | null,
  type: { drawing: string | null } | null,
): AssetPicture {
  if (mainPhoto) return { kind: "photo", photo: mainPhoto };
  if (type) return { kind: "icon", drawing: type.drawing };
  return { kind: "none" };
}

export const GENERIC_ASSET_ICON_FILE = "generic-asset.svg";

/**
 * The type icon's file in `brand/icons/asset-types/`: the starter row's name
 * in kebab case (`manifest.json` maps each key to it), else the generic icon.
 */
export function assetTypeIconFile(drawing: string | null): string {
  const name = assetTypeDrawings.find((d) => d.id === drawing)?.name;
  if (!name) return GENERIC_ASSET_ICON_FILE;
  return `${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.svg`;
}

export function assetTypeIconShapes(
  drawing: string | null,
): readonly AssetTypeIconShape[] {
  return (
    assetTypeIcons[assetTypeIconFile(drawing)] ??
    assetTypeIcons[GENERIC_ASSET_ICON_FILE] ??
    []
  );
}

/** A photo the asset's editors may pick, as `GET /api/assets/:id/photos` lists it. */
export interface AssetPhotoChoice {
  photo: MainPhoto;
  /** The document's title, or the work order's title. */
  title: string;
  /** The work order's code; null for a document. */
  code: string | null;
  /** The document version's number, or a work photo's number on its work order (#298). */
  number: number | null;
  /** When Hum verified the file (ISO 8601). */
  added_at: string;
}

/** `GET /api/assets/:id/photos`: newest first. */
export interface AssetPhotos {
  main_photo: MainPhoto | null;
  photos: AssetPhotoChoice[];
  /** Whether this person may set, change or clear the main photo now. */
  may_edit: boolean;
}

/** Reads `GET /api/assets/:id/photos`, or throws SessionViewError. */
export function parseAssetPhotos(body: unknown): AssetPhotos {
  if (!isObject(body) || !Array.isArray(body.photos))
    throw new SessionViewError("photos is not a list");
  return {
    main_photo: mainPhotoOf(body.main_photo),
    may_edit: bool(body.may_edit, "may_edit"),
    photos: body.photos.map((row, i) => {
      const path = `photos[${i}]`;
      const photo = isObject(row) ? mainPhotoOf(row.photo) : null;
      if (!isObject(row) || !photo)
        throw new SessionViewError(`${path} is not a photo`);
      const number = row.number;
      if (number !== null && !Number.isSafeInteger(number))
        throw new SessionViewError(`${path}.number is not a number`);
      return {
        photo,
        title: str(row.title, `${path}.title`),
        code: row.code === null ? null : str(row.code, `${path}.code`),
        number: number as number | null,
        added_at: str(row.added_at, `${path}.added_at`),
      };
    }),
  };
}

/** The route that serves an asset's current main photo to its readers. */
export function mainPhotoPath(assetId: string, photo: MainPhoto): string {
  return `/api/assets/${encodeURIComponent(assetId)}/main-photo/${encodeURIComponent(photo.id)}`;
}

export type PicturePlatform = "web" | "native";
export type PictureSlotOf<P extends PicturePlatform> =
  keyof (typeof assetPictureSizes)[P];

/** A rendition's edge in pixels: twice the slot's size (#349). */
export function pictureEdge<P extends PicturePlatform>(
  platform: P,
  slot: PictureSlotOf<P>,
): number {
  const slots = assetPictureSizes[platform] as Record<
    PictureSlotOf<P>,
    { size: number }
  >;
  return slots[slot].size * 2;
}

/** Every edge the picture routes render: twice each slot size in `assetPicture`. */
export const pictureEdges: readonly number[] = [
  ...new Set(
    (["web", "native"] as const).flatMap((platform) =>
      Object.values(assetPictureSizes[platform]).map((s) => s.size * 2),
    ),
  ),
].sort((a, b) => a - b);

/**
 * The centre-cropped square for a slot from a picture route (#349):
 * `original` is the route that serves the photo itself, signed-in or QR.
 */
export function pictureRenditionPath<P extends PicturePlatform>(
  original: string,
  platform: P,
  slot: PictureSlotOf<P>,
): string {
  const join = original.includes("?") ? "&" : "?";
  return t("session.asset-picture.pictureRenditionPath", {
    original,
    join,
    pictureEdge: pictureEdge(platform, slot),
  });
}
