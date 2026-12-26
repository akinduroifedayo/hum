import { createHash } from "node:crypto";
import { mediaDigest, sha256 } from "@hum/sync";
import sharp from "sharp";
import { pdfOf } from "../pdfs.ts";

// The files of an invented plant (#1507): each a real JPEG, PDF, CSV or M4A,
// made here, so none is a person's photo or voice.

const PART = 64 * 1024;

export const hex = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export interface MadeFile {
  bytes: Uint8Array;
  parts: Uint8Array[];
  /** How an upload describes it. */
  meta: {
    byte_size: number;
    part_size: number;
    part_count: number;
    digest: string;
  };
}

function inParts(bytes: Uint8Array): MadeFile {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return {
    bytes,
    parts,
    meta: {
      byte_size: bytes.length,
      part_size: PART,
      part_count: parts.length,
      digest: mediaDigest(parts.map((part) => sha256(part))),
    },
  };
}

/** A grainy photo: `small` fits one part, the other takes three. */
export async function photo(size: "small" | "large" = "small") {
  const [width, height] = size === "small" ? [48, 36] : [520, 390];
  return inParts(
    await sharp({
      create: {
        width,
        height,
        channels: 3,
        background: "#7a7f85",
        noise: { type: "gaussian", mean: 128, sigma: 30 },
      },
    })
      .jpeg({ quality: 95 })
      .toBuffer(),
  );
}

/** A PDF of one page per text; `extra` attached bytes make it span parts. */
export const pdf = async (pages: readonly string[], extra = 0) =>
  inParts(await pdfOf(pages, extra));

export const csv = (rows: readonly string[]) =>
  inParts(Buffer.from(`${rows.join("\r\n")}\r\n`));

const RATE = 16_000;
const FRAME = 1024;
// One AAC-LC mono frame that decodes to silence.
const SILENCE = Buffer.from([0x00, 0xc8, 0x00, 0x80, 0x23, 0x80]);

const u16 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 2);
  for (const [at, value] of values.entries()) out.writeUInt16BE(value, at * 2);
  return out;
};
const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  for (const [at, value] of values.entries()) out.writeUInt32BE(value, at * 4);
  return out;
};
const box = (type: string, ...content: Uint8Array[]) => {
  const body = Buffer.concat(content);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]);
};
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

/** Silence of about `ms`, as an M4A like the phone's recorder makes. */
export function recording(ms: number) {
  const frames = Math.ceil((ms * RATE) / 1000 / FRAME);
  const length = frames * FRAME;
  const ftyp = box(
    "ftyp",
    Buffer.from("M4A "),
    u32(0),
    Buffer.from("M4A isom"),
  );
  // MPEG-4 descriptors: AAC-LC, 16 kHz, mono.
  const esds = Buffer.from(
    `031900010004114015${"00".repeat(11)}05021408060102`,
    "hex",
  );
  const mp4a = box(
    "mp4a",
    u16(0, 0, 0, 1, 0, 0, 0, 0, 1, 16, 0, 0, RATE, 0),
    box("esds", u32(0), esds),
  );
  const moov = (offset: number) =>
    box(
      "moov",
      box(
        "mvhd",
        u32(0, 0, 0, RATE, length, 0x10000),
        u16(0x0100, 0, 0, 0, 0, 0),
        MATRIX,
        Buffer.alloc(24),
        u32(2),
      ),
      box(
        "trak",
        box(
          "tkhd",
          u32(7, 0, 0, 1, 0, length, 0, 0),
          u16(0, 0, 0x0100, 0),
          MATRIX,
          u32(0, 0),
        ),
        box(
          "mdia",
          box("mdhd", u32(0, 0, 0, RATE, length), u16(0x55c4, 0)),
          box(
            "hdlr",
            u32(0, 0),
            Buffer.from("soun"),
            Buffer.alloc(12),
            Buffer.from("\0"),
          ),
          box(
            "minf",
            box("smhd", u32(0, 0)),
            box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
            box(
              "stbl",
              box("stsd", u32(0, 1), mp4a),
              box("stts", u32(0, 1, frames, FRAME)),
              box("stsc", u32(0, 1, 1, frames, 1)),
              box("stsz", u32(0, SILENCE.length, frames)),
              box("stco", u32(0, 1, offset)),
            ),
          ),
        ),
      ),
    );
  const start = ftyp.length + moov(0).length + 8;
  return inParts(
    Buffer.concat([
      ftyp,
      moov(start),
      box("mdat", ...Array.from({ length: frames }, () => SILENCE)),
    ]),
  );
}
