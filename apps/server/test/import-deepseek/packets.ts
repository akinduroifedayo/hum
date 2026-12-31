import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { type ImportKind, importAiFields } from "@hum/session";
import { projectPayload } from "../../src/ai.ts";
import {
  importAiInput,
  type RefusedImportAiProposal,
  readImportAiReply,
} from "../../src/import-ai-input.ts";
import { openImportSources } from "../../src/import-ai-sources.ts";
import {
  type ImportAskJob,
  importAskCatalogue,
  importAskPacket,
  readImportAskReply,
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

/** What Hum's own reader makes of a reply, before it looks at the person's site. */
export interface HumReading {
  /** False when Hum can use none of it, as a list without a total it can't leave out. */
  readable: boolean;
  /** An empty list of categories, which says that none fits the question. */
  unsupported: boolean;
  /** By its place in the reply. */
  refused: readonly RefusedImportAiProposal[];
}

/** What a request holds, worked out by Hum's own code without a database or a network. */
export interface Packet {
  id: string;
  feature: Feature;
  /** The exact bytes Hum's gateway posts. */
  bytes: string;
  /** Hum's code, so nothing here guesses what Hum refuses. */
  hum(reply: Record<string, unknown[]>): HumReading;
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
    hum(reply) {
      const read = readImportAiReply(input, reply);
      return {
        readable: read !== null,
        unsupported: false,
        refused: read?.refused ?? [],
      };
    },
  };
}

const askPacket = (
  id: string,
  job: ImportAskJob,
  kind: ImportKind | null,
): Packet => ({
  id,
  feature: "ask_hum",
  bytes: wireOf("ask_hum", importAskPacket(job, kind)),
  hum(reply) {
    const chosen = readImportAskReply(importAskCatalogue(job, kind), reply);
    return {
      readable: chosen !== null,
      unsupported: chosen?.length === 0,
      refused: [],
    };
  },
});

export async function everyPacket(): Promise<Packet[]> {
  const asked = questions.map(({ id, text }): Packet => {
    const read = readImportQuestion(text);
    assert.ok(read && read.ask !== "row" && read.ask !== "several", text);
    return askPacket(
      id,
      `import_review.${read.ask}`,
      read.ask === "decisions" ? null : read.kind,
    );
  });
  return [
    ...(await Promise.all(families.map(matchingPacket))),
    ...asked,
    askPacket(SUMMARY_REQUEST, "import_summary", null),
  ];
}
