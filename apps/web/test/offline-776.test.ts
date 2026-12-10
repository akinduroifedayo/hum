import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/web";
import { nextListState, pendingRead } from "../src/documents-model.ts";

// #776: the work order's "Instructions and documents" is an in-record
// section, so it follows the Offline rule (DESIGN.md Empty, Loading, Error and
// Offline; Ink on #761). Never loaded and offline: the inset note
// `Connect to Hum to load documents.`, no Try again, reload on reconnect.
// Online: Error + Try again. A failed refresh keeps its list and its line.
// Tests can't import .tsx, so the render checks read the source.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const page = readFileSync(
  join(src, "documents/WorkOrderDocuments.tsx"),
  "utf8",
);

describe("#776 work order documents offline", () => {
  it("never loaded: SectionLoadFailed with the live offline flag", () => {
    assert.match(
      page,
      /state\.kind === "failed" && list === null \? \(\s*<SectionLoadFailed\s+title=\{words\.loadFailedTitle\}\s+body=\{statesCopy\.serverBody\}\s+offlineBody=\{words\.loadOfflineBody\}\s+offline=\{!online\}\s+onRetry=\{\(\) => void refresh\(\)\}/,
    );
    assert.equal(
      t("web.documents-copy.words.loadOfflineBody"),
      "Connect to Hum to load documents.",
    );
    assert.equal(
      t("web.documents-copy.words.loadFailedTitle"),
      "Couldn’t load documents",
    );
  });

  it("a failed refresh keeps the list and the refresh line", () => {
    assert.match(
      page,
      /state\.kind === "failed" && list !== null \? \(\s*<ListError kept onRetry=\{\(\) => void refresh\(\)\} \/>/,
    );
    assert.doesNotMatch(page, /<ListError kept=\{/);
  });

  it("the reconnect retry shows the skeleton again, not the old failure", () => {
    const failed = nextListState<number>(
      { kind: "loading" },
      { kind: "failed" },
    );
    assert.deepEqual(failed, { kind: "failed", last: null });
    assert.deepEqual(nextListState(failed, { kind: "refresh" }), {
      kind: "loading",
    });
  });

  // Verifier round 1: the reconnect came while the first read was pending,
  // so SectionLoadFailed mounted already online and never retried.
  it("a read that fails after a reconnect during it is read again", () => {
    const read = pendingRead(false);
    read.start();
    read.online(true);
    assert.equal(read.failedReadAgain(), true);
  });

  it("an online drop and return during a retry also reads again", () => {
    const read = pendingRead(true);
    read.start();
    read.online(false);
    read.online(true);
    assert.equal(read.failedReadAgain(), true);
  });

  it("no reconnect, or offline again when it fails: no extra read", () => {
    const steady = pendingRead(true);
    steady.start();
    steady.online(true);
    assert.equal(steady.failedReadAgain(), false);
    const dropped = pendingRead(false);
    dropped.start();
    dropped.online(true);
    dropped.online(false);
    assert.equal(dropped.failedReadAgain(), false);
    const next = pendingRead(false);
    next.start();
    next.online(true);
    next.start();
    assert.equal(next.failedReadAgain(), false);
  });

  it("the component reads again on such a failure", () => {
    assert.match(
      page,
      /while \(!result\.ok && read\.current\.failedReadAgain\(\)\)/,
    );
    assert.match(
      page,
      /useEffect\(\(\) => read\.current\.online\(online\), \[online\]\)/,
    );
  });
});
