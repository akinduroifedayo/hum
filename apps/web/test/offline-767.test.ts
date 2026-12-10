import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/web";

// #767: sections inside an open record follow the Offline rule (DESIGN.md
// Empty, Loading, Error and Offline; Ink on #761). Offline, an in-record
// section shows the inset note `Connect to Hum to load <thing>.` with no
// Try again and reloads on reconnect: SectionLoadFailed. A list that is all
// there is under its page title uses the whole-view LoadFailed. Tests can't
// import .tsx, so these read the source.

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");

/** The text from `start` up to the next top-level function. */
function fn(source: string, start: string): string {
  const at = source.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const stops = ["\nfunction ", "\nexport function "]
    .map((stop) => source.indexOf(stop, at + start.length))
    .filter((n) => n > 0);
  return source.slice(at, stops.length ? Math.min(...stops) : undefined);
}

/** A hand-made `Try again` button, not the shared block. */
const retryButton =
  /<button[^>]*>\s*(?:<Icon[^>]*\/>\s*)?\{[^}]*\.(?:tryAgain|retry)\}\s*<\/button>/;

describe("#767 in-record sections offline", () => {
  it("Asset Open work: SectionLoadFailed with the live offline flag, no own Try again", () => {
    const page = read("work-orders/AssetWork.tsx");
    assert.match(
      page,
      /<SectionLoadFailed\s+title=\{words\.workLoadFailedTitle\}\s+body=\{statesCopy\.serverBody\}\s+offlineBody=\{t\("web\.work-orders\.AssetWork\.offlineBody"\)\}\s+offline=\{!online\}\s+onRetry=\{/,
    );
    assert.doesNotMatch(page, /loc-failed/);
    assert.doesNotMatch(page, retryButton);
    assert.equal(
      t("web.work-orders-copy.workOrdersCopy.workLoadFailedTitle"),
      "Couldn’t load work",
    );
    assert.equal(
      t("web.work-orders.AssetWork.offlineBody"),
      "Connect to Hum to load work.",
    );
  });

  it("Time entries: SectionLoadFailed with the live offline flag, off .cost-failed", () => {
    const entries = fn(
      read("work-orders/TimeCategoryCorrection.tsx"),
      "export function TimeEntries",
    );
    assert.match(
      entries,
      /<SectionLoadFailed\s+title=\{words\.timeEntriesLoadFailedTitle\}\s+body=\{statesCopy\.serverBody\}\s+offlineBody=\{words\.timeEntriesOfflineBody\}\s+offline=\{!online\}\s+onRetry=\{refresh\}/,
    );
    assert.doesNotMatch(entries, /cost-failed/);
    assert.doesNotMatch(entries, retryButton);
    assert.equal(
      t("web.cost.timeEntriesLoadFailedTitle"),
      "Couldn’t load time entries",
    );
    assert.equal(
      t("web.cost.timeEntriesOfflineBody"),
      "Connect to Hum to load time entries.",
    );
  });

  it("drops the unused .cost-failed style", () => {
    assert.doesNotMatch(read("cost.css"), /\.cost-failed\b/);
  });

  it("WO Cost: still loading when the connection drops shows the offline note, not skeleton bars", () => {
    const cost = read("cost/CostSection.tsx");
    assert.match(
      cost,
      /if \(state\.kind === "loading" && \(!online \|\| detailStuck\)\)\s*setState\(\{ kind: "failed", previous: null \}\);/,
    );
  });

  it("WO Cost: a failed work order read gives Cost a Try again that reads the detail, not a skeleton forever", () => {
    const cost = read("cost/CostSection.tsx");
    // No refresh key comes while the detail is failed. Cost fails to its
    // note until it has asked for this failure's retry, and asks again
    // when that retry fails too.
    assert.match(
      cost,
      /const detailStuck =\s*key === null &&\s*detailFailed !== null &&\s*online &&\s*asked !== detailFailed\.tried;/,
    );
    assert.match(
      cost,
      /onRetry=\{\(\) => \{\s*if \(key === null && detailFailed\) \{\s*setAsked\(detailFailed\.tried\);\s*detailFailed\.retry\(\);\s*\} else refresh\(\);\s*setState\(\{ kind: "loading" \}\);/,
    );
  });

  it("a work order shown from its row reads its detail once on reconnect, through Cost", () => {
    const page = read("work-orders/WorkOrdersPage.tsx");
    assert.match(
      page,
      /<CostSection[\s\S]*?detailFailed=\{\s*state\?\.kind === "failed"\s*\? \{\s*tried: state\.tried,\s*retry: \(\) => loadDetail\(order\.id\),?\s*\}\s*: null\s*\}/,
    );
    // A second reader on the page would race OpenFailed's and Cost's.
    assert.doesNotMatch(page, /detailFailed && selected !== null\) loadDetail/);
  });

  it("QR codes: the whole-view block, since the codes are all there is under the page title", () => {
    const page = read("requests/RequestLinksPage.tsx");
    assert.doesNotMatch(page, /<SectionLoadFailed\b/);
    assert.match(
      page,
      /<LoadFailed\s+title=\{words\.codesFailedTitle\}\s+body=\{online \? statesCopy\.serverBody : words\.codesOfflineBody\}\s+offline=\{!online\}\s+onRetry=\{onRetry\}/,
    );
    assert.equal(
      t("web.request-links-copy.requestLinksCopy.codesOfflineBody"),
      "Connect to Hum to load QR codes.",
    );
  });
});
