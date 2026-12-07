import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { pictureSizeOf, squareRendition } from "../src/picture-rendition.ts";

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 4, background } });

describe("a slot's square of a photo (#349)", () => {
  it("keeps transparency as PNG and makes everything else JPEG", async () => {
    const clear = await solid(300, 200, "#ff000080").png().toBuffer();
    const glass = await squareRendition(clear, 96);
    assert.equal(glass?.mime_type, "image/png");
    const meta = await sharp(glass?.bytes).metadata();
    assert.deepEqual([meta.width, meta.height, meta.hasAlpha], [96, 96, true]);

    const webp = await solid(400, 300, "#3366cc").flatten().webp().toBuffer();
    const flat = await squareRendition(webp, 112);
    assert.equal(flat?.mime_type, "image/jpeg");
    assert.equal((await sharp(flat?.bytes).metadata()).format, "jpeg");
  });

  it("keeps an animation's first frame", async () => {
    const frame = (colour: string) =>
      solid(120, 60, colour).flatten().png().toBuffer();
    const gif = await sharp([await frame("#ff0000"), await frame("#0000ff")], {
      join: { animated: true },
    })
      .gif()
      .toBuffer();
    assert.equal((await sharp(gif).metadata()).pages, 2);
    const square = await squareRendition(gif, 96);
    const { data, info } = await sharp(square?.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [60, 60]);
    assert.ok((data[0] ?? 0) > 200 && (data[2] ?? 255) < 60, "first frame");
  });

  it("answers null for bytes that aren't a photo Hum takes", async () => {
    assert.equal(await squareRendition(new Uint8Array([1, 2, 3]), 96), null);
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
    );
    assert.equal(await squareRendition(svg, 96), null);
  });

  it("reads only the edges a slot uses", () => {
    assert.deepEqual(pictureSizeOf(undefined), { kind: "original" });
    assert.deepEqual(pictureSizeOf("144"), { kind: "square", edge: 144 });
    for (const size of ["", "72", "145", "1e2", " 144"])
      assert.equal(pictureSizeOf(size), null, size);
  });
});
