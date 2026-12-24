import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { nativeType, phoneSizes } from "@hum/tokens";
import * as model from "../src/documents/model.ts";
import { workOrderDocumentsCopy } from "../src/documents/work-order-documents.ts";
import { recordTextMaxScale, screenMargin } from "../src/shell/layout.ts";
import { emptyDocumentCache } from "./document-cache-fixture.ts";
import { type Drawn, mount, type World } from "./render-bar.ts";
import { advance, frame } from "./yoga-style.ts";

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

describe("a work order's documents row keeps its words whole", () => {
  for (const [platform, width, fontScale] of [
    ["ios", 402, 3.12],
    ["ios", 375, 3.12],
    ["android", 412, 2],
    ["android", 360, 2],
  ] as const)
    it(`${platform}, ${width} wide at ${fontScale}×`, () => {
      const drawn = mount(
        { ...world(platform), width, fontScale },
        "documents/WorkOrderDocuments.tsx",
        "WorkOrderDocumentsEntry",
        {
          ...extra,
          copy: workOrderDocumentsCopy,
          documentCopy: model.documentCopy,
          useDocumentsAccess: () => ({ api: {}, online: false }),
          useSavedDocuments: () => null,
          listToRead: () => ({ count: 12 }),
        },
      )
        .show(() => ({
          workOrderId: "wo-2",
          code: "WO-0002",
          status: "in_progress",
        }))
        .at(-1) as Drawn;
      const said = drawn.parts.filter((p) => p.type === "HumText");
      assert.deepEqual(
        said.map((p) => String(p.props.children)),
        ["Instructions and documents", "12 documents"],
      );
      const room =
        width - (screenMargin + 1 + phoneSizes.panel.padding) * 2 - 72;
      for (const { props } of said) {
        const scale = Math.min(fontScale, Number(props.maxScale ?? fontScale));
        assert.ok(scale >= recordTextMaxScale, "still large");
        const { size } = nativeType[platform][props.type as "body"];
        for (const word of String(props.children).split(" ")) {
          const wide = [...word].reduce((sum, c) => sum + advance(c), 0);
          assert.ok(wide * size * scale <= room, `${word} is split`);
        }
      }
    });
});
