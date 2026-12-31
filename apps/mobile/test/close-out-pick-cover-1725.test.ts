import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { closeOutSheet } from "./phone-fields-1360-draw.ts";
import { has, screen } from "./phone-screen.ts";

// A pick list is drawn over the close-out form. On Android the form stays
// mounted under it in the same window, so TalkBack must be kept from every
// action there; on an iPhone the list is a window of its own (#1725).

const site = "00000000-0000-4000-8000-000000000001";
const components = {
  assetId: `${site.slice(0, -1)}7`,
  assets: [
    { id: `${site.slice(0, -1)}7`, site_id: site, name: "Press P-17" },
    {
      id: `${site.slice(0, -1)}8`,
      site_id: site,
      name: "Seal",
      parent_id: `${site.slice(0, -1)}7`,
    },
  ],
};

for (const platform of platforms)
  for (const [row, choice] of [
    ["Problem", "Leaking"],
    ["Failed component", "Seal"],
  ] as const)
    test(`the ${row} list keeps a screen reader off the form under it, and gives it back, ${platform}`, () => {
      const sheet = closeOutSheet({ components }, { platform });
      const starts = (words: string) =>
        screen(sheet.now()).filter((said) => said.startsWith(`[${words}`));
      const rowNow = () => {
        const [found] = starts(row);
        assert.ok(found, screen(sheet.now()).join(" | "));
        return found.slice(1, found.lastIndexOf("]"));
      };
      assert.equal(starts("Complete").length, 1);

      const open = () => {
        const drawn = sheet.tap(rowNow());
        const window = drawn.parts.find(
          (p) => p.props.presentationStyle === "formSheet",
        );
        if (platform === "ios") {
          const option = drawn.parts.find(
            (p) =>
              p.type === "Press" && String(p.props.label).startsWith(choice),
          );
          assert.ok(
            window && option && has(window, option),
            screen(drawn).join(" | "),
          );
        } else {
          assert.equal(window, undefined);
          assert.deepEqual(starts("Complete"), []);
          assert.deepEqual(starts(`${row},`), []);
          assert.deepEqual(starts(`${row}:`), []);
        }
        assert.equal(starts(choice).length, 1, "the list itself is read");
        assert.ok(starts("Back").length > 0, "and can be left");
      };
      open();
      sheet.tap("Back");
      assert.equal(starts("Complete").length, 1);
      open();
      sheet.tap(choice);
      assert.equal(starts("Complete").length, 1);
      assert.match(rowNow(), new RegExp(choice));
    });
