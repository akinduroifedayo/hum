import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type PmDraftEvidence, parsePmDraftAnswer } from "@hum/session";
import { createDevNameplateAi } from "../dev/fake-nameplate.ts";
import {
  SAMPLE_DESCRIPTION,
  SAMPLE_FIRST_PAGE,
  SAMPLE_MANUAL_PAGES,
} from "../dev/sample-manual.ts";

async function draftFrom(evidence: PmDraftEvidence) {
  const dev = createDevNameplateAi({ HUM_DEV_FAKE_AI_DELAY_MS: "0" });
  const data =
    evidence.kind === "pages"
      ? {
          manual_pages: evidence.pages.map((p) => `p. ${p.page}\n${p.text}`),
        }
      : { description: evidence.text };
  const answer = await dev.fetch("https://fake-ai.invalid/run", {
    method: "POST",
    body: JSON.stringify({ feature: "pm_drafts", data }),
  });
  const proposal = parsePmDraftAnswer(await answer.json(), evidence);
  assert.ok(proposal, "the fake answers in the provider's shape");
  return proposal;
}

const drafted = (
  proposal: Awaited<ReturnType<typeof draftFrom>>,
  key: string,
) => proposal.fields.find((f) => f.key === key)?.value ?? null;

describe("the development PM draft fake (#525)", () => {
  it("drafts the sample manual with real quotes and pages, and leaves the rest unsupported", async () => {
    const proposal = await draftFrom({
      kind: "pages",
      pages: SAMPLE_MANUAL_PAGES.map((text, at) => ({
        page: SAMPLE_FIRST_PAGE + at,
        text,
      })),
    });
    assert.equal(drafted(proposal, "title"), "Inlet filter service");
    assert.equal(drafted(proposal, "interval_days"), 90);
    assert.equal(drafted(proposal, "lead_days"), 14);
    assert.equal(drafted(proposal, "estimated_hours"), 1.5);
    assert.equal(drafted(proposal, "mode"), null);
    assert.equal(drafted(proposal, "urgency"), null);
    const interval = proposal.fields.find((f) => f.key === "interval_days");
    assert.deepEqual(interval?.source, {
      kind: "page",
      page: 42,
      heading: "Inlet filter service",
      quote: "every 3 months",
    });
    assert.deepEqual(
      proposal.fields
        .filter((f) => f.key.startsWith("checklist."))
        .map((f) => f.value),
      [
        {
          section: "",
          kind: "pass_fail",
          title: "Check drive belt tension",
          required: true,
          reading_min: null,
          reading_max: null,
          reading_unit: null,
        },
        {
          section: "",
          kind: "reading",
          title: "Read the filter pressure drop",
          required: true,
          reading_min: null,
          reading_max: 0.5,
          reading_unit: "bar",
        },
        {
          section: "",
          kind: "pass_fail",
          title: "Wipe the filter housing",
          required: true,
          reading_min: null,
          reading_max: null,
          reading_unit: null,
        },
      ],
    );
    assert.deepEqual(
      proposal.fields
        .filter((f) => f.key.startsWith("parts."))
        .map((f) => [f.value, f.source?.kind === "page" && f.source.page]),
      [
        [{ name: "filter element AF-220", quantity: 1 }, 44],
        [{ name: "hose clamp HC-40", quantity: 2 }, 44],
      ],
    );
    assert.deepEqual(proposal.safety_left_out, [41]);
  });

  it("drafts typed words, citing the description", async () => {
    const proposal = await draftFrom({
      kind: "description",
      text: SAMPLE_DESCRIPTION,
    });
    assert.equal(drafted(proposal, "interval_days"), 30);
    assert.equal(drafted(proposal, "lead_days"), null);
    assert.equal(
      proposal.fields.filter((f) => f.key.startsWith("checklist.")).length,
      2,
    );
    assert.deepEqual(proposal.fields.find((f) => f.key === "parts.1")?.source, {
      kind: "description",
      quote: "filter element AF-220 (1 off)",
    });
  });
});
