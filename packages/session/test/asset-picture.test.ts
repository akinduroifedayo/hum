import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  assetPicture,
  assetTypeIconFile,
  GENERIC_ASSET_ICON_FILE,
  isMainPhoto,
  mainPhotoOf,
  publicAssetPictureOf,
} from "../src/asset-picture.ts";
import { assetTypeDrawings } from "../src/asset-type-drawings.ts";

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
