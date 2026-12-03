import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  assetTypeDrawingPath,
  assetTypeDrawings,
  fallbackAssetTypeDrawing,
} from "../src/asset-type-drawings.ts";

test("the approved library has one distinct drawing for every starter type", () => {
  const spec = readFileSync(
    new URL("../../../specs/starter-asset-types.md", import.meta.url),
    "utf8",
  );
  const library = spec.split("## Choice field options")[0] ?? "";
  const types = [...library.matchAll(/^\| (\d{2}) \| `([^`]+)` \|/gm)].map(
    ([, id, name]) => ({ id, name }),
  );
  assert.equal(types.length, 34);
  assert.deepEqual(
    assetTypeDrawings.map(({ id, name }) => ({ id, name })),
    types,
  );
  const paths = types.map(({ id }) => assetTypeDrawingPath(id ?? null));
  assert.equal(new Set([...paths, fallbackAssetTypeDrawing]).size, 35);
  assert.equal(assetTypeDrawingPath(null), fallbackAssetTypeDrawing);
});
