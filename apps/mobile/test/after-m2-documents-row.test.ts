import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as model from "../src/documents/model.ts";
import { screenMargin } from "../src/shell/layout.ts";
import { emptyDocumentCache } from "./document-cache-fixture.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// After-M2 design review, A3: on a location the `Technical documents` row ran
// to the screen's edges while the rest of the page keeps its 16pt margin. The
// same row on an asset's page and an asset type's sits in a Section, whose
// other rows bring the margin themselves.

const width = 412;
const extra = {
  t,
  copy: model.documentCopy,
  documentEditActions: () => ({ add: false, edit: false }),
  documentPowersIn: () => ({ open: true, edit: false, note: false }),
  ...emptyDocumentCache,
  documentList: (answer: unknown) => answer,
  useArrivalFocus: () => ({ title: null, pending: false, skip: () => {} }),
  DocumentMeta: "HumText",
};
const files = [
  "documents/DocumentsEntry.tsx",
  "documents/ui.tsx",
  "asset-types/ui.tsx",
];
const row = (kind: string) => ({
  owner: { kind, id: "line-3", name: "Line 3" },
  access: { api: {}, online: false, session: {} },
});
const world = (platform: World["platform"]): World => ({
  platform,
  fontScale: 1,
  width,
  sync: { kind: "synced" } as never,
});

/** Where the row's icon lane starts and its chevron ends. */
const ends = (drawn: Drawn) => {
  const press = drawn.parts.find(
    (p) => p.type === "Press" && /documents/i.test(String(p.props.label)),
  );
  assert.ok(press, "no documents row");
  const inside = press.kids.map(frame);
  const last = inside.at(-1);
  assert.ok(inside[0] && last);
  return [inside[0].x, last.x + last.width];
};

describe("the documents row keeps the page's margin (A3)", () => {
  for (const platform of ["ios", "android"] as const) {
    it(`on a location: ${platform}`, () => {
      const drawn = mount(
        world(platform),
        "documents/DocumentsEntry.tsx",
        "RecordDocuments",
        extra,
        files,
      )
        .show(() => row("location"))
        .at(-1) as Drawn;
      assert.deepEqual(ends(drawn), [screenMargin, width - screenMargin]);
    });

    for (const kind of ["asset", "asset_type"])
      it(`on an ${kind} page, in line with the section's other rows: ${platform}`, () => {
        const drawn = mount(
          world(platform),
          "documents/DocumentsEntry.tsx",
          "RecordDocuments",
          extra,
          files,
        )
          .show(() => row(kind))
          .at(-1) as Drawn;
        const beside = mount(
          world(platform),
          "asset-types/ui.tsx",
          "InfoRow",
          extra,
          files,
        )
          .show(() => ({ label: "State", value: "In service" }))
          .at(-1) as Drawn;
        const state = beside.parts.find(
          (p) => p.type === "HumText" && p.props.children === "State",
        );
        assert.ok(state, "no State row");
        assert.equal(ends(drawn)[0], frame(state.node).x);
      });
  }
});
