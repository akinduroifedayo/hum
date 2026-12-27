import { t } from "@hum/i18n/session";
import { assetPicture as assetPictureSizes } from "@hum/tokens";
import { assetTypeDrawings } from "./asset-type-drawings.ts";
import { type AssetTypeIconShape, assetTypeIcons } from "./asset-type-icons.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";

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
export interface AssetPhotoChoice extends TitleBy {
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
        ...titleByOf(row),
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

const plates: ReadonlyMap<string, { d: string }> = new Map([
  [
    "01",
    {
      d: "M6 15H32Q36 15 36 19V31Q36 35 32 35H6Q3 35 3 30V20Q3 15 6 15ZM9 15V35M31 15V35M13 20H27M13 25H27M13 30H27M14 15V10H25V15M12 10H27M36 22H45V28H36M11 35V39M28 35V39M7 39H32",
    },
  ],
  [
    "02",
    {
      d: "M29 13H37V6H19A15 15 0 1 0 34 21Q34 16 29 13ZM37 4V15M26 21A7 7 0 1 0 12 21A7 7 0 1 0 26 21ZM19 19V23M17 21H21M10 33L7 41H33L29 33M34 18H42V25H34M42 16V27",
    },
  ],
  [
    "03",
    {
      d: "M6 12Q6 9 9 9H23L37 16Q40 17 40 21V34Q40 37 37 37H9Q6 37 6 34ZM6 19H2V27H6M40 24H46V30H40M11 37V41H35V37M24 21A7 7 0 1 1 10 21A7 7 0 1 1 24 21ZM35 28A5 5 0 1 1 25 28A5 5 0 1 1 35 28ZM17 19V23M30 27V29M10 32H16M33 19H35",
    },
  ],
  [
    "04",
    {
      d: "M10 18H38A6 6 0 0 1 38 30H10A6 6 0 0 1 10 18ZM10 23V25M38 23V25M16 24H32M9 30V40M39 30V40M9 37H39M13 18V7H27V18M20 7V11M34 8L39 12L34 16",
    },
  ],
  [
    "05",
    {
      d: "M11 23H37A8 8 0 0 1 37 39H11A8 8 0 1 1 11 23ZM11 39V42M37 39V42M11 23V18H31V23M14 18L9 10L15 7L21 18M23 18L28 7L34 10L29 18M42 24V17M45 14A3 3 0 1 0 39 14A3 3 0 1 0 45 14ZM12 31H28",
    },
  ],
  [
    "06",
    {
      d: "M4 8Q4 4 8 4H40Q44 4 44 8V40Q44 44 40 44H8Q4 44 4 40ZM40 24A16 16 0 1 1 8 24A16 16 0 1 1 40 24ZM28 24A4 4 0 1 1 20 24A4 4 0 1 1 28 24ZM21 21Q13 11 24 11Q28 11 25 20M28 23Q41 20 36 30Q34 34 27 27M23 28Q19 40 13 31Q11 27 20 25",
    },
  ],
  [
    "07",
    {
      d: "M6 17L42 37V17L6 37ZM3 15V39M45 15V39M24 25V10M14 10H34M18 15H30M24 6V10",
    },
  ],
  [
    "14",
    {
      d: "M10 12C10 1 38 1 38 12V33C38 43 10 43 10 33ZM10 13H38M10 32H38M16 39V44M32 39V44M19 19H29V26H19ZM38 20H44V14M11 44H20M28 44H37",
    },
  ],
  [
    "18",
    {
      d: "M8 5H40V43H8ZM13 10H35V19H13ZM17 14V15M22 14V15M27 14V15M32 14V15M15 26V31M26 23L21 30H28L23 37M12 39H15M33 39H36",
    },
  ],
  [
    "23",
    {
      d: "M38 18A14 14 0 1 0 10 18A14 14 0 1 0 38 18ZM24 8V11M14 18H17M31 18H34M24 21L30 13M21 31V37H27V31M18 37H30V42H18ZM24 42V45",
    },
  ],
]);
export function equipmentPlate(drawing: string | null, size: number) {
  return drawing && size >= 56 ? plates.get(drawing)?.d : undefined;
}
