import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type PmDraftView, pmDraftReviewCopy } from "@hum/session";
import { nativeType } from "@hum/tokens";
import { platforms } from "./draw-part.ts";
import { at, saidBy } from "./phone-pms-1355-draw.ts";
import { draftReview } from "./phone-pms-1355-samples.ts";
import { ASSET, PM_ID, PROCEDURE, view } from "./pm-draft-samples.ts";
import type { Drawn } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

// The line over a drafted value, and over the safety procedure: what it is,
// then its badge (#1798). Drawn from the shipped source and laid out by Yoga,
// with estimated letter widths. So this proves which box gets what room, not
// the pixels a phone's own font and text engine make of it.

const TITLE = "Lockout: Sample Pump P-1 and its discharge valve";
const sample: Partial<PmDraftView> = {
  fields: view.fields.map((f) =>
    f.key === "interval_days"
      ? {
          ...f,
          state: "no_support",
          value: null,
          ai_value: null,
          source: null,
          decided_by_name: null,
          decided_at: null,
        }
      : f,
  ),
  procedure_id: PROCEDURE,
  procedures: [
    {
      document_id: PROCEDURE,
      title: TITLE,
      asset_id: ASSET,
      asset_name: "Sample Pump P-1",
      pm_id: PM_ID,
      pm_title: "Seal check",
      version_id: PROCEDURE,
      number: 3,
      file_name: "lockout.pdf",
      approved_at: "2026-11-04T09:00:00.000Z",
      approved_by_name: "Sample Approver",
    },
  ],
};
const heads = [
  ["a field with no support", "Interval", pmDraftReviewCopy.noSupportChip],
  ["a field marked AI", "Title", pmDraftReviewCopy.aiChip],
  ["the safety card", TITLE, pmDraftReviewCopy.notDrafted],
] as const;

/** A head's words and the badge after them, as the page draws them. */
function headOf(drawn: Drawn, label: string, badge: string) {
  const words = drawn.parts.filter((p) => p.type === "HumText");
  const from = words.findIndex((p) => saidBy(p) === label);
  const [name, mark] = [words[from], words[from + 1]];
  assert.ok(name && mark, `no ${label}`);
  assert.equal(saidBy(mark), badge, `the badge is read after ${label}`);
  return { name, mark };
}
const box = (part: Drawn["parts"][number]) => {
  const { x, y, width, height } = frame(part.node);
  return [x, y, width, height].map((n) => Math.round(n * 10) / 10);
};
const longestWord = (text: string, size: number) =>
  Math.max(
    ...text
      .split(" ")
      .map((w) => [...w].reduce((sum, glyph) => sum + advance(glyph), 0)),
  ) * size;

describe("a drafted field's head at the largest text", () => {
  for (const [what, label, badge] of heads)
    it(`${what}: the name and its badge each have room`, () => {
      for (const platform of platforms)
        for (const width of [360, 390])
          for (const fontScale of [1.5, 2, 3.1]) {
            const look = { platform, width, fontScale };
            const drawn = draftReview(sample)(at, look);
            const { name, mark } = headOf(drawn, label, badge);
            const on = JSON.stringify({
              ...look,
              name: box(name),
              mark: box(mark),
            });
            const size = nativeType[platform].body.size * fontScale;
            const [n, m] = [frame(name.node), frame(mark.node)];
            assert.ok(n.width >= longestWord(label, size) - 0.5, `name ${on}`);
            assert.ok(n.height > 0 && m.height > 0, `height ${on}`);
            assert.ok(n.y + n.height <= m.y + 0.5, `badge below ${on}`);
            assert.ok(m.x + m.width <= width, `badge inside ${on}`);
            for (const { props } of [name, mark])
              for (const cap of ["lines", "numberOfLines", "maxScale"])
                assert.equal(props[cap], undefined, `${cap} ${on}`);
          }
    });

  it("keeps the lock beside the procedure's title", () => {
    for (const platform of platforms) {
      const drawn = draftReview(sample)(at, { platform, fontScale: 3.1 });
      const { name } = headOf(drawn, TITLE, pmDraftReviewCopy.notDrafted);
      const lock = drawn.parts.find(
        (p) => p.type === "Icon" && p.props.name === "lock",
      );
      assert.ok(lock);
      const [l, n] = [frame(lock.node), frame(name.node)];
      assert.ok(l.x + l.width <= n.x);
      assert.ok(l.y >= n.y && l.y + l.height <= n.y + n.height);
    }
  });
});

describe("a drafted field's head below the large text sizes", () => {
  // Measured before #1798's fix: [x, width, height] of each, then how far the
  // badge's top is under the name's.
  const was = {
    1: [
      [[17, 243, 18], [268, 105, 17], 0.3],
      [[17, 315.3, 18], [360.3, 13, 17], 0],
      [[43, 202.3, 36], [253, 120, 17], 9.3],
    ],
    1.4: [
      [[17, 201, 25.7], [226, 147, 23.7], 0.7],
      [[17, 310.3, 25.5], [355, 18, 23.8], 0],
      [[43, 154.3, 101.3], [205, 168, 24], 38.4],
    ],
  } as const;
  for (const fontScale of [1, 1.4] as const)
    it(`keeps the name and badge on one line, where they were, at ${fontScale}`, () => {
      for (const platform of platforms) {
        const drawn = draftReview(sample)(at, { platform, fontScale });
        for (const [place, [, label, badge]] of heads.entries()) {
          const { name, mark } = headOf(drawn, label, badge);
          const [n, m] = [box(name), box(mark)];
          const now = [
            n[0],
            n[2],
            n[3],
            m[0],
            m[2],
            m[3],
            (m[1] ?? 0) - (n[1] ?? 0),
          ];
          const then = was[fontScale][place]?.flat() ?? [];
          for (const [i, value] of now.entries())
            assert.ok(
              Math.abs((value ?? 0) - (then[i] ?? Number.NaN)) <= 0.5,
              `${label} on ${platform}: ${now} was ${then}`,
            );
        }
        const lock = drawn.parts.find(
          (p) => p.type === "Icon" && p.props.name === "lock",
        );
        assert.ok(lock);
        assert.equal(frame(lock.node).x, 17);
      }
    });
});
