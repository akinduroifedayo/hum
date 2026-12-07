import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  assetPicture,
  assetTypeIconFile,
  assetTypeIconShapes,
  GENERIC_ASSET_ICON_FILE,
  isMainPhoto,
  mainPhotoOf,
  mainPhotoPath,
  parseAssetPhotos,
  pictureEdges,
  pictureRenditionPath,
  publicAssetPictureOf,
} from "../src/asset-picture.ts";
import { assetTypeDrawings } from "../src/asset-type-drawings.ts";
import { assetTypeIcons } from "../src/asset-type-icons.ts";

// The asset picture (#298): main photo, else the type's icon, else none.

const ICONS = new URL("../../../brand/icons/asset-types/", import.meta.url);
const manifest = JSON.parse(
  fs.readFileSync(new URL("manifest.json", ICONS), "utf8"),
) as Array<{ starterKey: string | null; name: string; file: string }>;

const PHOTO = { kind: "media", id: "f0700000-0000-4000-8000-000000000001" };

describe("asset type icons (#298)", () => {
  it("gives each of the 34 starter rows its own approved icon, and every other type the generic one", () => {
    const starters = manifest.filter((entry) => entry.starterKey !== null);
    assert.equal(starters.length, 34);
    assert.equal(new Set(starters.map((entry) => entry.file)).size, 34);
    assert.deepEqual(
      starters.map((entry) => entry.starterKey),
      assetTypeDrawings.map((drawing) => drawing.id),
    );
    for (const entry of starters) {
      const drawing = assetTypeDrawings.find((d) => d.id === entry.starterKey);
      assert.equal(drawing?.name, entry.name);
      assert.equal(assetTypeIconFile(entry.starterKey), entry.file);
    }
    assert.deepEqual(
      manifest.filter((entry) => entry.starterKey === null),
      [
        {
          starterKey: null,
          name: "Generic asset",
          file: GENERIC_ASSET_ICON_FILE,
        },
      ],
    );
    assert.equal(assetTypeIconFile(null), GENERIC_ASSET_ICON_FILE);
    assert.equal(assetTypeIconFile("35"), GENERIC_ASSET_ICON_FILE);
    for (const entry of manifest)
      assert.ok(fs.existsSync(new URL(entry.file, ICONS)), entry.file);
  });
});

describe("the icon shapes web and phone draw (#298)", () => {
  it("match each approved file's shapes, in order", () => {
    assert.deepEqual(
      Object.keys(assetTypeIcons).sort(),
      manifest.map((entry) => entry.file).sort(),
    );
    for (const entry of manifest) {
      const svg = fs.readFileSync(new URL(entry.file, ICONS), "utf8");
      const drawn = assetTypeIcons[entry.file]?.map((shape) =>
        Object.entries(shape)
          .filter(
            ([key, value]) => key !== "kind" && !(key === "rx" && value === 0),
          )
          .map(([key, value]) => `${key}="${value}"`)
          .join(" "),
      );
      const inFile = [
        ...svg.matchAll(/<(?:path|rect|circle) ([^>]*?)\/>/g),
      ].map(([, attrs]) => attrs);
      assert.deepEqual(
        drawn,
        inFile,
        `${entry.file}: node scripts/asset-type-icons.mjs`,
      );
    }
  });

  it("draws the generic icon for a custom type or one with no key", () => {
    const generic = assetTypeIcons[GENERIC_ASSET_ICON_FILE];
    assert.ok(generic?.length);
    assert.equal(assetTypeIconShapes(null), generic);
    assert.equal(assetTypeIconShapes("35"), generic);
    assert.equal(assetTypeIconShapes("02"), assetTypeIcons["pump.svg"]);
  });
});

describe("the asset picture's order (#298)", () => {
  it("shows the main photo, else the type's icon, else nothing", () => {
    const photo = mainPhotoOf(PHOTO);
    assert.ok(photo);
    assert.deepEqual(assetPicture(photo, { drawing: "02" }), {
      kind: "photo",
      photo: PHOTO,
    });
    assert.deepEqual(assetPicture(null, { drawing: "02" }), {
      kind: "icon",
      drawing: "02",
    });
    assert.deepEqual(assetPicture(null, { drawing: null }), {
      kind: "icon",
      drawing: null,
    });
    assert.deepEqual(assetPicture(null, null), { kind: "none" });
  });

  it("reads a main photo only in its one shape", () => {
    assert.deepEqual(
      mainPhotoOf({ kind: "document_version", id: PHOTO.id.toUpperCase() }),
      { kind: "document_version", id: PHOTO.id },
    );
    for (const bad of [
      null,
      "f0700000-0000-4000-8000-000000000001",
      { kind: "photo", id: PHOTO.id },
      { kind: "media", id: "not-an-id" },
      { ...PHOTO, url: "https://elsewhere.example.test/p.jpg" },
    ]) {
      assert.equal(isMainPhoto(bad), false, JSON.stringify(bad));
      assert.equal(mainPhotoOf(bad), null);
    }
  });

  it("reads a public picture that never names a file", () => {
    assert.deepEqual(publicAssetPictureOf({ kind: "photo", id: PHOTO.id }), {
      kind: "photo",
    });
    assert.deepEqual(
      publicAssetPictureOf({
        kind: "photo",
        fallback: { drawing: "02", id: PHOTO.id },
      }),
      { kind: "photo", fallback: { drawing: "02" } },
    );
    assert.deepEqual(publicAssetPictureOf({ kind: "icon", drawing: "07" }), {
      kind: "icon",
      drawing: "07",
    });
    assert.deepEqual(publicAssetPictureOf({ kind: "icon", drawing: 7 }), {
      kind: "none",
    });
    assert.deepEqual(publicAssetPictureOf(undefined), { kind: "none" });
  });
});

describe("the main photo picker's list (#298)", () => {
  it("reads the photos newest first with their source and current choice", () => {
    const answer = parseAssetPhotos({
      main_photo: PHOTO,
      may_edit: true,
      photos: [
        {
          photo: PHOTO,
          title: "Grinding noise at start-up",
          code: "WO-0004",
          number: null,
          added_at: "2026-12-05T10:00:00.000Z",
        },
        {
          photo: { kind: "document_version", id: PHOTO.id.replace(/1$/, "2") },
          title: "Nameplate photo",
          code: null,
          number: 2,
          added_at: "2026-12-01T10:00:00.000Z",
        },
      ],
    });
    assert.deepEqual(answer.main_photo, PHOTO);
    assert.equal(answer.may_edit, true);
    assert.deepEqual(
      answer.photos.map((p) => [p.photo.kind, p.code, p.number]),
      [
        ["media", "WO-0004", null],
        ["document_version", null, 2],
      ],
    );
  });

  it("refuses an answer that isn't the list", () => {
    for (const bad of [
      null,
      { main_photo: null, may_edit: true },
      { main_photo: null, may_edit: "yes", photos: [] },
      { main_photo: null, may_edit: true, photos: [{ photo: null }] },
    ])
      assert.throws(() => parseAssetPhotos(bad), JSON.stringify(bad));
  });
});

describe("a slot's 2× square (#349)", () => {
  const photo = { kind: "media" as const, id: PHOTO.id };
  const path = mainPhotoPath("a5500000-0000-4000-8000-000000000001", photo);

  it("asks the photo's own route for twice the slot's size", () => {
    assert.equal(
      pictureRenditionPath(path, "web", "header"),
      `${path}?size=176`,
    );
    assert.equal(pictureRenditionPath(path, "web", "row"), `${path}?size=80`);
    assert.equal(
      pictureRenditionPath(path, "native", "card"),
      `${path}?size=144`,
    );
    assert.equal(
      pictureRenditionPath("/api/public/labels/abc/photo", "web", "plate"),
      "/api/public/labels/abc/photo?size=128",
    );
  });

  it("serves only edges some slot uses", () => {
    assert.deepEqual(pictureEdges, [80, 96, 112, 128, 144, 176]);
  });
});
