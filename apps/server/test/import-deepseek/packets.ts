import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { importAiFields } from "@hum/session";
import { projectPayload } from "../../src/ai.ts";
import { importAiInput } from "../../src/import-ai-input.ts";
import { openImportSources } from "../../src/import-ai-sources.ts";
import {
  importAskPacket,
  readImportQuestion,
} from "../../src/import-ask-facts.ts";
import { opened } from "../import-ai-harness.ts";
import {
  type Family,
  families,
  readSheet,
  uploadOf,
} from "./corpus/registry.ts";
import { questions } from "./corpus/review.ts";
import type { Feature } from "./envelope.ts";

/** What a request holds, worked out by Hum's own code without a database or a network. */
export interface Packet {
  id: string;
  feature: Feature;
  /** The exact bytes Hum's gateway posts. */
  bytes: string;
}

export const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/** The summary's one request. It is the same after every import. */
export const SUMMARY_REQUEST = "ask-summary/every-kind";

function wireOf(feature: Feature, input: Record<string, unknown>): string {
  const payload = projectPayload(feature, input);
  assert.ok(payload.ok, "Hum's gateway would refuse this");
  return JSON.stringify({ feature, data: payload.data });
}

export async function matchingPacket({ id, files }: Family): Promise<Packet> {
  const uploads = await Promise.all(
    files.map((source, at) =>
      opened(
        uploadOf(source, at),
        ...source.sheets.map((text) => ({
          header_row: readSheet(text).header_row,
        })),
      ),
    ),
  );
  const read = openImportSources(uploads);
  const input = read && importAiInput(read.files, importAiFields);
  assert.ok(input, `${id} can't be read`);
  return {
    id,
    feature: "import_matching",
    bytes: wireOf("import_matching", input.data),
  };
}

export async function everyPacket(): Promise<Packet[]> {
  const asked = questions.map(({ id, text }): Packet => {
    const read = readImportQuestion(text);
    assert.ok(read && read.ask !== "row" && read.ask !== "several", text);
    const kind = read.ask === "decisions" ? null : read.kind;
    return {
      id,
      feature: "ask_hum",
      bytes: wireOf(
        "ask_hum",
        importAskPacket(`import_review.${read.ask}`, kind),
      ),
    };
  });
  return [
    ...(await Promise.all(families.map(matchingPacket))),
    ...asked,
    {
      id: SUMMARY_REQUEST,
      feature: "ask_hum",
      bytes: wireOf("ask_hum", importAskPacket("import_summary", null)),
    },
  ];
}
