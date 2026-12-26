import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** What `about.json` says, as `docs/full-export.md` describes it. */
export interface About {
  format: string;
  format_version: number;
  hum: { version: string; migrations: string[] };
  made_at: string;
  made_by: { id: string; name: string };
  organisation: { id: string; name: string };
  records: Record<
    string,
    { path: string; count: number; withheld?: Record<string, string> }
  >;
  copies: { path: string; record: string; rows: number }[];
  left_out: Record<string, string>;
  files: {
    path: string;
    bytes: number;
    sha256: string;
    record?: { type: string; id: string; part_index?: number };
  }[];
}

/**
 * A package unpacked with Info-ZIP's `unzip`, which shares no code with the
 * library that wrote it and checks every file's CRC.
 */
export function unpack(zip: Uint8Array) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-full-export-"));
  const file = path.join(dir, "package.zip");
  const out = path.join(dir, "out");
  fs.writeFileSync(file, zip);
  execFileSync("unzip", ["-q", file, "-d", out]);
  const read = (name: string) => fs.readFileSync(path.join(out, name));
  const about = JSON.parse(read("about.json").toString("utf8")) as About;
  return {
    about,
    read,
    /** Every file in it, by path. */
    paths: (fs.readdirSync(out, { recursive: true }) as string[])
      .filter((name) => fs.statSync(path.join(out, name)).isFile())
      .sort(),
    lines: (record: string): string[] =>
      read(`records/${record}.jsonl`)
        .toString("utf8")
        .split("\n")
        .filter(Boolean),
    // biome-ignore lint/suspicious/noExplicitAny: a record's shape is its table's
    records: (record: string): any[] =>
      read(`records/${record}.jsonl`)
        .toString("utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

export const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
