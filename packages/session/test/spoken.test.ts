import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { needsSpoken, spokenParts, spokenText } from "../src/spoken.ts";

// DESIGN.md Plan block › Screen-reader text for Day and shift: the same rule
// covers every ·-joined line on phones and web (#547).

describe("spokenText (#547)", () => {
  it("reads · as a comma and keeps text without marks as it is", () => {
    assert.equal(
      spokenText("Tue 8 Dec · Day shift · Crew A · 3 jobs, 4.5 h"),
      "Tue 8 Dec, Day shift, Crew A, 3 jobs, 4.5 h",
    );
    assert.equal(
      spokenText("Withdrawn by Dana Reyes"),
      "Withdrawn by Dana Reyes",
    );
    assert.equal(spokenText(""), "");
  });

  it("reads a line break between stacked parts as a comma", () => {
    assert.equal(spokenText("Tue 8 Dec\nCrew A"), "Tue 8 Dec, Crew A");
    assert.equal(
      spokenParts(["Tue 8 Dec", "Packaging Hall day shift", "Crew A"]),
      "Tue 8 Dec, Packaging Hall day shift, Crew A",
    );
  });

  it("reads a range as to, whatever the spacing", () => {
    assert.equal(spokenText("06:00–14:00"), "06:00 to 14:00");
    assert.equal(
      spokenText("Mon–Fri · 06:00–14:00"),
      "Mon to Fri, 06:00 to 14:00",
    );
    assert.equal(
      spokenText("Mon 7 Dec – Fri 11 Dec"),
      "Mon 7 Dec to Fri 11 Dec",
    );
    assert.equal(spokenText("Limits 1.5–4.0 mm"), "Limits 1.5 to 4.0 mm");
    assert.equal(
      spokenText("Downtime 06:02 → 10:40"),
      "Downtime 06:02 to 10:40",
    );
    assert.equal(
      spokenText("Describe the problem in 1–200 characters."),
      "Describe the problem in 1 to 200 characters.",
    );
  });

  it("reads a dash standing for an empty value as none", () => {
    assert.equal(
      spokenText("Stopped 06:02 · Restarted –"),
      "Stopped 06:02, Restarted none",
    );
    assert.equal(spokenText("–"), "none");
    assert.equal(spokenText("—"), "none");
    assert.equal(spokenText("Readiness · —"), "Readiness, none");
  });

  it("reads a trailing dash as none, drops a trailing arrow, and runs sentences on", () => {
    assert.equal(spokenText("Readiness —"), "Readiness none");
    assert.equal(spokenText("Restarted —"), "Restarted none");
    assert.equal(spokenText("Crew A →"), "Crew A");
    assert.equal(spokenText("Line one.\nLine two."), "Line one. Line two.");
  });

  it("leaves an em dash inside a sentence, a pause", () => {
    const sentence = "All values stay intact — nothing is cleared.";
    assert.equal(needsSpoken(sentence), false);
    assert.equal(spokenText(sentence), sentence);
  });

  it("never leaves a middle dot or en dash, and is stable when applied twice", () => {
    for (const visible of [
      "Wk 50 · Dec 7–13",
      "→ Crew B · Tue 09:12 · Sam Lee · Shows until Fri",
      " · leading and trailing · ",
      "a·b",
    ]) {
      const once = spokenText(visible);
      assert.ok(!/[·–→]/.test(once), once);
      assert.equal(spokenText(once), once);
    }
  });
});
