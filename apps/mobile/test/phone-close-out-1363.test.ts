import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { closeOutCopy } from "../src/work-orders/copy.ts";
import { stage } from "./draw-part.ts";
import { button, device, isTarget, looks, slot } from "./phone-screen.ts";
import { frame } from "./yoga-style.ts";

// Close out's own editors on phones (#1363): what a person can press, and where.

describe("changing what Hum proposed in Close out", () => {
  it("keeps the areas of Done, Leave out and Cancel apart", () => {
    for (const look of looks) {
      const drawn = stage(
        "work-orders/CloseOutSheet.tsx",
        "ProposalTextEditor",
        {
          ...look,
          more: ["auth/ui.tsx"],
          extra: {
            ...device,
            t,
            words: closeOutCopy,
            KeyboardRoom: slot({ flex: 1 }),
            PinnedActionBar: slot({ paddingHorizontal: 16 }),
            draftOf: () => ({ parts: null }),
            proposalFieldLabels: { follow_up: "Follow-up" },
            spokenText: (text: string) => text,
            useFieldStyle: () => ({}),
            useTopInset: () => 0,
          },
        },
      )({
        field: "follow_up",
        initial: { title: "Order a new belt" },
        large: look.fontScale >= 1.5,
        closeOut: {},
        order: { work_type: "corrective" },
        onChanged: () => {},
        onSave: () => {},
        onCancel: () => {},
      });
      const boxes = [
        closeOutCopy.done,
        closeOutCopy.ai.leaveOut,
        closeOutCopy.cancel,
      ].map((label) => {
        const part = button(drawn, label);
        isTarget(part, look.platform);
        return { label, ...frame(part.node) };
      });
      boxes.reduce((above, below) => {
        assert.ok(
          below.y >= above.y + above.height,
          `${above.label} ends at ${above.y + above.height}, ${below.label} starts at ${below.y}`,
        );
        return below;
      });
    }
  });
});
