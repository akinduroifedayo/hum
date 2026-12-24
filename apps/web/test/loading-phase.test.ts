import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { LONG_WAIT_MS, loadingPhase } from "../src/loading-phase-model.ts";
import { SKELETON_DELAY_MS } from "../src/notifications-model.ts";

// DESIGN.md "Empty, Loading, Error and Offline › Loading" and Request Triage
// (#147) › States › Loading: the frame at once, skeleton bars from 300ms, the
// long-wait loader over the still skeleton from 2s (#813). The screens' wiring
// is checked on their source, since tests can't import .tsx.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

describe("loadingPhase", () => {
  it("is the frame alone before the skeleton delay", () => {
    assert.equal(loadingPhase(0), "frame");
    assert.equal(loadingPhase(299), "frame");
  });

  it("draws the skeleton from 300ms until the long wait", () => {
    assert.equal(loadingPhase(300), "skeleton");
    assert.equal(loadingPhase(1999), "skeleton");
  });

  it("hands over to the long-wait loader at 2s", () => {
    assert.equal(loadingPhase(2000), "long-wait");
    assert.equal(loadingPhase(60_000), "long-wait");
  });

  it("takes its times from the shared constants", () => {
    assert.equal(SKELETON_DELAY_MS, 300);
    assert.equal(LONG_WAIT_MS, 2000);
  });
});

describe("useLoadingPhase", () => {
  const hook = read("shell/useLoadingPhase.ts");

  it("schedules both steps from mount and clears them", () => {
    assert.match(
      hook,
      /setPhase\(loadingPhase\(SKELETON_DELAY_MS\)\),\s*SKELETON_DELAY_MS,/,
    );
    assert.match(
      hook,
      /setPhase\(loadingPhase\(LONG_WAIT_MS\)\),\s*LONG_WAIT_MS,/,
    );
    assert.equal(hook.match(/clearTimeout/g)?.length, 2);
  });
});

/** The text from `start` up to the next top-level function. */
function fn(source: string, start: string): string {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const rest = source.slice(at);
  const end = rest.search(/\n(?:export )?function /);
  return end > 0 ? rest.slice(0, end) : rest;
}

describe("Request Triage loading (#813)", () => {
  const page = read("requests/TriagePage.tsx");
  const loading = fn(page, "function TriageLoading(");

  it("speaks Loading requests and is busy from the first frame", () => {
    assert.match(page, /<TriageLoading \/>/);
    assert.match(loading, /const phase = useLoadingPhase\(\);/);
    assert.match(loading, /role="status" aria-busy="true"/);
    assert.match(
      loading,
      /<span className="sr-only">\{words\.loading\}<\/span>/,
    );
    assert.ok(
      loading.indexOf("words.loading") < loading.indexOf('phase !== "frame"'),
      "the spoken text waits for the delay",
    );
  });

  it("draws no skeleton bar in the frame phase", () => {
    assert.match(
      loading,
      /\{phase !== "frame" \? <RequestSkeleton \/> : null\}/,
    );
    assert.equal(page.match(/<RequestSkeleton/g)?.length, 1);
    assert.doesNotMatch(page, /hum-skeleton/, "a bar outside RequestRecord");
    // The list and the panel beside the request wait for the same delay.
    assert.match(
      fn(page, "function AfterFrame(") ?? "",
      /return useLoadingPhase\(\) !== "frame" \? children : null;/,
    );
    for (const part of ["RequestRowsSkeleton", "RequestSideSkeleton"])
      assert.match(
        page,
        new RegExp(
          `list\\.kind === "loading" \\? \\(\\s*<AfterFrame>\\s*<${part} />\\s*</AfterFrame>`,
        ),
      );
    const bars = fn(
      read("requests/RequestRecord.tsx"),
      "function RequestSkeleton(",
    ).match(/className="hum-skeleton/g);
    assert.equal(bars?.length, 4);
  });

  it("puts the long-wait loader over the still skeleton only in long-wait", () => {
    assert.match(loading, /className="state-loading wo-page"/);
    assert.match(
      loading,
      /\{phase === "long-wait" \? <LongWaitLoader \/> : null\}/,
    );
    assert.equal(page.match(/<LongWaitLoader/g)?.length, 1);
  });

  it("shows a silent – for the tray count until the list loads", () => {
    assert.match(
      page,
      /<span className="tray-count" aria-hidden="true">\s*–\s*<\/span>/,
    );
  });

  it("shows a silent – on the narrow-width queue button until the list loads", () => {
    assert.match(
      page,
      /\{requests === null \? \(\s*<>\s*\{words\.requests\} <span aria-hidden="true">–<\/span>\s*<\/>\s*\) : \(\s*words\.queueButton\(queue\.waiting\.length\)\s*\)\}/,
    );
  });

  it("keeps the waiting count in the queue and hides the footer count until loaded", () => {
    assert.match(
      page,
      /<span className="tray-count">\{queue\.waiting\.length\}<\/span>/,
    );
    assert.match(
      page,
      /\{requests === null \? null : \(\s*<p className="wo-queue-foot">/,
    );
  });
});

describe("Read-only request view S1 loading (#813)", () => {
  const page = read("requests/RequestViewPage.tsx");

  it("takes its timing from useLoadingPhase alone", () => {
    assert.doesNotMatch(page, /useSkeletonDue|SKELETON_DELAY_MS/);
  });

  it("puts the long-wait loader over the still sheet skeleton only in long-wait", () => {
    const sheet = fn(page, "function SheetSkeleton(");
    assert.match(sheet, /const phase = useLoadingPhase\(\);/);
    assert.match(sheet, /className="state-loading wo-page"/);
    assert.match(
      sheet,
      /\{phase === "long-wait" \? <LongWaitLoader \/> : null\}/,
    );
    assert.equal(page.match(/<LongWaitLoader/g)?.length, 1);
  });
});
