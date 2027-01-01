import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type FormState, initialForm } from "../src/requests-model.ts";
import {
  draftLeaveIntro,
  holdDraft,
  isReportDirty,
  unsavedDraft,
} from "../src/unsaved-draft.ts";

const read = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

describe("typing that another record would replace", () => {
  it("is held until every form holding it lets go", () => {
    assert.equal(unsavedDraft(), null);
    const first = holdDraft("close-out");
    const second = holdDraft("close-out");
    first();
    first();
    assert.equal(unsavedDraft(), "close-out");
    second();
    assert.equal(unsavedDraft(), null);
    const report = holdDraft("report");
    assert.equal(unsavedDraft(), "report");
    report();
    assert.equal(unsavedDraft(), null);
  });

  it("counts a problem report from its first words or photo until it is sent", () => {
    const { draft } = initialForm("r1");
    const editing = (over: Partial<typeof draft>): FormState => ({
      kind: "editing",
      draft: { ...draft, ...over },
    });
    assert.equal(isReportDirty(editing({})), false);
    assert.equal(isReportDirty(editing({ text: "  " })), false);
    const typed = editing({ text: "Seal leaks" });
    assert.equal(isReportDirty(typed), true);
    assert.equal(isReportDirty(editing({ preparing: 1 })), true);
    assert.equal(
      isReportDirty({
        kind: "failed",
        draft: typed.draft,
        problem: { kind: "no_connection" },
      }),
      true,
    );
    assert.equal(
      isReportDirty({ kind: "sent", draft: typed.draft, token: "t" }),
      false,
    );
  });

  it("names what would be lost", () => {
    assert.match(draftLeaveIntro("close-out"), /close-out isn’t saved/);
    assert.match(draftLeaveIntro("report"), /report hasn’t been sent/);
  });

  it("is reported by the close-out and problem report forms", () => {
    const closeOut = read("work-orders/CloseOutSection.tsx");
    assert.equal(
      closeOut.match(/useUnsavedDraft\(\s*"close-out",/g)?.length,
      2,
    );
    assert.match(
      closeOut,
      /const dirty =\s+isCloseOutDirty\(held, form\.draft\) \|\|/,
    );
    assert.match(closeOut, /useUnsavedDraft\("close-out", dirty \|\|/);
    assert.match(
      read("requests/RequestForm.tsx"),
      /useUnsavedDraft\("report", isReportDirty\(form\)\);/,
    );
  });
});
