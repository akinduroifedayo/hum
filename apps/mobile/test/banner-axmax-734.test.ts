import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { formLook } from "../src/auth/look.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// #734.1: the inset error note under Time worked, laid out by Yoga with the
// shipped stylesheets. At the largest iPhone text size (AX5, about 3.1×)
// `Try again` sat beside the text and squeezed the message to a letter or two
// per line. DESIGN.md (200% text / AX sizes): side-by-side buttons stack.

const noop = () => {};
const at = (fontScale: number, width = 375): World => ({
  platform: "ios",
  fontScale,
  width,
  sync: { kind: "synced" } as World["sync"],
});

const note = (w: World) =>
  mount(w, "sites/ui.tsx", "Banner", { useFormLook: () => formLook(false) }, [
    "auth/ui.tsx",
  ])
    .show(() => ({
      icon: "alert",
      lead: t("mobile.cost.time.loadFailedTitle"),
      body: "",
      inset: true,
      action: { label: t("mobile.cost.CostReadout.retry"), onPress: noop },
    }))
    .at(-1) as Drawn;

const typeName = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const texts = (d: Drawn) =>
  d.parts.filter((p) => typeName(p.type) === "HumText");
const said = (p: Drawn["parts"][number]) => [p.props.children].flat().join("");

function measure(d: Drawn) {
  const rootFrame = frame(d.root);
  const lead = texts(d).find(
    (p) => said(p) === t("mobile.cost.time.loadFailedTitle"),
  );
  const action = d.parts.find(
    (p) =>
      typeName(p.type) === "Press" &&
      p.props.label === t("mobile.cost.CostReadout.retry"),
  );
  assert.ok(lead, "the message is drawn");
  assert.ok(action, "Try again is drawn");
  return {
    width: rootFrame.width,
    lead: frame(lead.node),
    action: frame(action.node),
  };
}

describe("the inset load-failed note at every text size (#734.1)", () => {
  for (const scale of [1, 1.5, 2, 2.4, 3.12])
    it(`keeps the message readable and Try again on screen at ${scale}×`, () => {
      const m = measure(note(at(scale)));
      // The message gets most of the card's width, not a sliver.
      assert.ok(
        m.lead.width >= m.width * 0.6,
        `message is ${m.lead.width}pt wide in a ${m.width}pt note`,
      );
      for (const [name, f] of [
        ["message", m.lead],
        ["Try again", m.action],
      ] as const)
        assert.ok(
          f.x >= 0 && f.x + f.width <= m.width + 0.5,
          `${name} at x=${f.x}..${f.x + f.width} in ${m.width}pt`,
        );
    });

  it("puts Try again under the message from the large-text threshold", () => {
    const m = measure(note(at(1.5)));
    // Yoga rounds each box to a third of a point.
    assert.ok(m.action.y >= m.lead.y + m.lead.height - 0.5, "stacked below");
  });

  it("keeps Try again beside a short message at standard size", () => {
    const m = measure(note(at(1)));
    assert.ok(m.action.x > m.lead.x, "trailing, on the same row");
    assert.ok(m.action.y < m.lead.y + m.lead.height, "same row");
  });
});
