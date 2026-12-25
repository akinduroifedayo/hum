import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// #969: saving Put on hold saved the hold, then the browser submitted the
// dialog's form itself (a GET to the page's own address), so it reloaded at
// `/?hold-reason=parts` and showed Assets. The hold dialog's handler never
// called preventDefault, and the shared Modal passed the submit event straight
// through. Since #337 (4819b0a4), the first revision with the hold dialog.
// The shared Modal now keeps every submit in the page, mouse or Enter alike.

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

function fakeSubmit() {
  return {
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

describe("dialog submits stay in the page (#969)", () => {
  it("submitInPlace stops the browser's own submit, then runs the handler once", async () => {
    const { submitInPlace } = await import("../src/submit-in-place.ts");
    const seen: boolean[] = [];
    const event = fakeSubmit();
    submitInPlace((e) => {
      seen.push((e as unknown as typeof event).defaultPrevented);
    })(event as never);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual(seen, [true], "the handler runs once, after the stop");
  });

  it("the shared Modal's form submits through submitInPlace", () => {
    const src = read("asset-types/TypeDialogs.tsx");
    const modal = /export function Modal\(([\s\S]*?)\n}\n/.exec(src)?.[1] ?? "";
    assert.match(
      modal,
      /<form\s+onSubmit=\{submitInPlace\(\(event\) => \{\s*if \(busy\) return;\s*flushSync\(\(\) => onSubmit\(event\)\);/,
    );
    assert.doesNotMatch(modal, /<form onSubmit=\{onSubmit\}/);
  });

  it("Put on hold saves through the shared Modal, with its primary as the submit", () => {
    const src = read("work-orders/HoldPanel.tsx");
    const dialog =
      /export function PutOnHoldDialog\(([\s\S]*?)\n}\n/.exec(src)?.[1] ?? "";
    assert.match(dialog, /<Modal\b[\s\S]*?onSubmit=\{submit\}/);
    assert.match(
      dialog,
      /type="submit"\s+className="hum-btn hum-btn--primary"/,
    );
    assert.match(
      src,
      /import \{ Modal \} from "\.\.\/asset-types\/TypeDialogs\.tsx";/,
    );
  });
});
