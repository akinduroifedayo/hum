import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/web";
import {
  type ListEvent,
  type ListState,
  latestRead,
  nextListState,
} from "../src/documents-model.ts";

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
  it("a read that fails after a reconnect during it is read again", async () => {
    const h = harness(false);
    void h.refresh();
    h.read.online(true);
    await h.answer(0, fail);
    assert.equal(h.loads.length, 2);
    assert.deepEqual(h.state, { kind: "loading" });
    await h.answer(1, { ok: true, value: 1 });
    assert.deepEqual(h.state, { kind: "ready", value: 1, refreshing: false });
  });

  it("an online drop and return during a retry also reads again", async () => {
    const h = harness(true);
    void h.refresh();
    h.read.online(false);
    h.read.online(true);
    await h.answer(0, fail);
    assert.equal(h.loads.length, 2);
  });

  it("the read again fails too: Error, no loop", async () => {
    const h = harness(false);
    void h.refresh();
    h.read.online(true);
    await h.answer(0, fail);
    await h.answer(1, fail);
    assert.equal(h.loads.length, 2);
    assert.deepEqual(h.state, { kind: "failed", last: null });
  });

  it("no reconnect, or offline again when it fails: no extra read", async () => {
    const steady = harness(true);
    void steady.refresh();
    steady.read.online(true);
    await steady.answer(0, fail);
    assert.equal(steady.loads.length, 1);
    assert.deepEqual(steady.state, { kind: "failed", last: null });
    const offline = harness(false);
    void offline.refresh();
    await offline.answer(0, fail);
    assert.equal(offline.loads.length, 1);
    assert.deepEqual(offline.state, { kind: "failed", last: null });
    const dropped = harness(false);
    void dropped.refresh();
    dropped.read.online(true);
    dropped.read.online(false);
    await dropped.answer(0, fail);
    assert.equal(dropped.loads.length, 1);
  });

  it("a failed refresh keeps its list", async () => {
    const h = harness(true, { kind: "ready", value: 1, refreshing: false });
    void h.refresh();
    assert.deepEqual(h.state, { kind: "ready", value: 1, refreshing: true });
    await h.answer(0, fail);
    assert.deepEqual(h.state, { kind: "failed", last: 1 });
  });

  // Verifier round 2: StrictMode runs the mount effect twice, so two reads
  // are pending. The older one failing after a reconnect must not start a
  // third read whose later failure turns the loaded section into an error.
  it("two reads pending: the older failure after a reconnect is dropped", async () => {
    const h = harness(false);
    void h.refresh();
    void h.refresh();
    h.read.online(true);
    await h.answer(0, fail);
    assert.equal(h.loads.length, 2);
    await h.answer(1, { ok: true, value: 2 });
    assert.deepEqual(h.state, { kind: "ready", value: 2, refreshing: false });
    assert.equal(h.loads.length, 2);
  });

  it("two reads pending: the latest one reads again once after a reconnect", async () => {
    const h = harness(false);
    void h.refresh();
    void h.refresh();
    h.read.online(true);
    await h.answer(1, fail);
    assert.equal(h.loads.length, 3);
    await h.answer(0, fail);
    assert.equal(h.loads.length, 3);
    assert.deepEqual(h.state, { kind: "loading" });
    await h.answer(2, { ok: true, value: 3 });
    assert.deepEqual(h.state, { kind: "ready", value: 3, refreshing: false });
  });

  it("an older read answering last never replaces the latest", async () => {
    const h = harness(true);
    void h.refresh();
    void h.refresh();
    await h.answer(1, { ok: true, value: 2 });
    await h.answer(0, { ok: true, value: 1 });
    assert.deepEqual(h.state, { kind: "ready", value: 2, refreshing: false });
    const failing = harness(true);
    void failing.refresh();
    void failing.refresh();
    await failing.answer(1, { ok: true, value: 2 });
    await failing.answer(0, fail);
    assert.deepEqual(failing.state, {
      kind: "ready",
      value: 2,
      refreshing: false,
    });
  });

  it("an answer from Use or Approve drops the read under way", async () => {
    const h = harness(false, { kind: "ready", value: 1, refreshing: false });
    void h.refresh();
    h.read.online(true);
    h.read.supersede();
    h.dispatch({ kind: "loaded", value: 2 });
    await h.answer(0, fail);
    assert.equal(h.loads.length, 1);
    assert.deepEqual(h.state, { kind: "ready", value: 2, refreshing: false });
    const older = harness(true, { kind: "ready", value: 1, refreshing: false });
    void older.refresh();
    older.read.supersede();
    older.dispatch({ kind: "loaded", value: 2 });
    await older.answer(0, { ok: true, value: 1 });
    assert.deepEqual(older.state, {
      kind: "ready",
      value: 2,
      refreshing: false,
    });
  });

  it("the component reads through latestRead", () => {
    assert.match(page, /const read = useRef\(latestRead\(online\)\);/);
    assert.match(
      page,
      /useEffect\(\(\) => read\.current\.online\(online\), \[online\]\)/,
    );
    assert.match(
      page,
      /read\.current\.refresh\(\(\) => api\.forWorkOrder\(workOrderId\), dispatch\)/,
    );
    assert.doesNotMatch(page, /api\.forWorkOrder\(workOrderId\);/);
  });

  it("Use and Approve drop the read under way before showing their answer", () => {
    const shown = page.match(
      /dispatch\(\{ kind: "loaded", value: result\.value \}\)/g,
    );
    assert.equal(shown?.length, 2);
    const superseded = page.match(
      /read\.current\.supersede\(\);\s+dispatch\(\{ kind: "loaded", value: result\.value \}\)/g,
    );
    assert.equal(superseded?.length, 2);
  });
});

type Answer = { ok: true; value: number } | { ok: false };
const fail: Answer = { ok: false };

/** A section's reads with answers the test gives, in the order it gives them. */
function harness(
  online: boolean,
  initial: ListState<number> = { kind: "loading" },
) {
  const read = latestRead(online);
  const loads: Array<(answer: Answer) => void> = [];
  let state = initial;
  const dispatch = (event: ListEvent<number>) => {
    state = nextListState(state, event);
  };
  return {
    read,
    loads,
    dispatch,
    get state() {
      return state;
    },
    refresh: () =>
      read.refresh(
        () => new Promise<Answer>((resolve) => loads.push(resolve)),
        dispatch,
      ),
    async answer(index: number, answer: Answer) {
      const resolve = loads[index];
      assert.ok(resolve, `read ${index} started`);
      resolve(answer);
      await new Promise((done) => setImmediate(done));
    },
  };
}
