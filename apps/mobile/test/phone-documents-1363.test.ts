import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import ts from "typescript";
import { documentCopy, documentPreviewHeight } from "../src/documents/model.ts";
import { shownCopy } from "../src/documents/work-order-documents.ts";
import { type Look, stage, styleOf } from "./draw-part.ts";
import {
  around,
  button,
  device,
  filled,
  has,
  inside,
  isTarget,
  looks,
  named,
  press,
  pressable,
  readable,
  screen,
  tap,
  typeName,
  words,
} from "./phone-screen.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame, stylesOf } from "./yoga-style.ts";

// A document of #1363, drawn from its shipped source: DESIGN.md "Command menu,
// labels, scanning, documents and the audit trail", Phones.

mock.timers.enable({ apis: ["setTimeout"] });

/** Files kept in this test and nowhere else. */
let fetches: () => boolean = () => true;
class PhoneFile {
  uri: string;
  size = 0;
  constructor(folder: { uri: string } | string, name?: string) {
    this.uri = typeof folder === "string" ? folder : `${folder.uri}/${name}`;
  }
  static async downloadFileAsync(_: string, to: PhoneFile) {
    if (!fetches()) throw new Error("no answer");
    to.size = 1200;
  }
  copy = press;
  create = press;
  write = (text: string) => written.push(text);
}
/** What was written for the frame to open. */
const written: string[] = [];
// Node has a File of its own, which the drawn source would find first.
Object.assign(globalThis, { File: PhoneFile });
class Directory {
  uri = "file:///copy";
  exists = false;
  create = press;
  delete = press;
}

type Shown = {
  mime?: string;
  online?: boolean;
  local?: string | null;
  approving?: boolean;
};
const viewer = (
  { mime = "application/pdf", ...shown }: Shown = {},
  look: Look = {},
) => {
  const sent: string[] = [];
  const shared: string[] = [];
  const copies: unknown[] = [];
  const draw = stage("documents/DocumentViewer.tsx", "DocumentViewer", {
    ...look,
    more: ["documents/ui.tsx", "auth/ui.tsx", "asset-types/ui.tsx"],
    extra: {
      ...session,
      ...device,
      Directory,
      Paths: { cache: "file:///cache" },
      t,
      copy: documentCopy,
      documentPreviewHeight,
      shownCopy,
      documentStyles: stylesOf("documents/ui.tsx", "documentStyles"),
      pdfAsset: 1,
      Asset: {
        fromModule: () => ({
          downloadAsync: async () => ({ localUri: "file:///viewer.html" }),
        }),
      },
      Sharing: {
        isAvailableAsync: async () => true,
        shareAsync: async (uri: string) => shared.push(uri),
      },
      newDeviceId: () => "d1",
      fileDigest: async () => "digest",
      readPart: press,
      useWindowDimensions: () => ({ width: 390, height: 844 }),
      ActivityIndicator: function ActivityIndicator() {
        return h("View", { style: { width: 20, height: 20 } });
      },
      WebView: function WebView(p: Record<string, unknown>) {
        const page = {
          injectJavaScript: (code: string) => sent.push(code),
        };
        const ref = p.ref as { current: unknown } | undefined;
        if (ref) ref.current = page;
        return h("View", { style: [{ flex: 1 }, p.style] });
      },
      // The mono face loads on the phone; its words are what count here.
      DocumentMeta: (p: Record<string, unknown>) =>
        h("HumText", { ...p, mono: true }),
      ...look.extra,
    },
  });
  const props = {
    api: { content: () => ({ uri: "https://hum.example/f", headers: {} }) },
    file: {
      id: "v1",
      mime_type: mime,
      file_name: "Compressor manual.pdf",
      byte_size: 1200,
      part_size: 1200,
    },
    online: shown.online ?? true,
    local: shown.local ?? null,
    approving: shown.approving ?? false,
    onShown: (copy: unknown) => copies.push(copy),
  };
  const show = () => draw(props);
  /** What the page inside the frame tells the screen. */
  const tell = (state: Record<string, unknown>) => {
    (
      named(show(), "WebView").props.onMessage as (event: {
        nativeEvent: { data: string };
      }) => void
    )({ nativeEvent: { data: JSON.stringify(state) } });
    return show();
  };
  return { show, tell, sent, shared, copies };
};
const fetched = async (at: { show: () => Drawn }) => {
  at.show();
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
  at.show();
};
/** The file has been fetched and is in its frame. */
const opened = async (shown?: Shown, look?: Look) => {
  const at = viewer(shown, look);
  await fetched(at);
  return at;
};

describe("a document's file", () => {
  const zoom = ["[Zoom out]", "[Zoom in]", "[Fit]"];
  const zoomOff = ["[Zoom out, off]", "[Zoom in, off]", "[Fit, off]"];
  const spins = (drawn: Drawn) =>
    drawn.parts.some((p) => typeName(p) === "ActivityIndicator");
  const broken = [
    ...zoomOff,
    "[Download]",
    "Couldn’t open file.",
    "[Try again]",
  ];

  it("waits in its frame, and can be downloaded at once", async () => {
    const at = viewer();
    assert.deepEqual(screen(at.show()), [...zoomOff, "[Download]"]);
    assert.ok(spins(at.show()));
    const here = await opened();
    assert.deepEqual(screen(here.show()), [...zoomOff, "[Download]"]);
    assert.ok(spins(here.show()));
    assert.ok(!spins(here.tell({ page: 1, pages: 1 })));
  });

  it("counts its pages under the file, with a button either side", async () => {
    const at = await opened();
    const lines = (page: number, pages: number) =>
      screen(at.tell({ page, pages }));
    assert.deepEqual(lines(1, 1), [...zoom, "[Download]", "Page 1 of 1"]);
    assert.deepEqual(lines(1, 3), [
      ...zoom,
      "[Download]",
      "[Previous page, off]",
      "Page 1 of 3",
      "[Next page]",
    ]);
    assert.deepEqual(lines(3, 3).slice(-3), [
      "[Previous page]",
      "Page 3 of 3",
      "[Next page, off]",
    ]);
    const drawn = at.tell({ page: 2, pages: 3 });
    const asks = (label: string) => {
      tap(button(drawn, label));
      return at.sent.at(-1);
    };
    assert.equal(asks("Next page"), "window.humPage(1);true;");
    assert.equal(asks("Previous page"), "window.humPage(-1);true;");
    assert.equal(asks("Zoom out"), "window.humZoom(-0.5);true;");
    assert.equal(asks("Zoom in"), "window.humZoom(0.5);true;");
    assert.equal(asks("Fit"), "window.humZoom(0);true;");
    const file = frame(named(drawn, "WebView").node);
    const count = frame(words(drawn, "Page 2 of 3").node);
    assert.ok(count.y >= file.y + file.height - 0.01, "the count isn't under");
  });

  it("shows a picture with no pages", async () => {
    const at = await opened({ mime: "image/png" });
    assert.deepEqual(screen(at.tell({ image: true, ratio: 0.5 })), [
      ...zoom,
      "[Download]",
    ]);
  });

  it("says when it can't be opened, and tries again", async () => {
    const at = await opened();
    assert.deepEqual(screen(at.tell({ error: true })), broken);
    tap(button(at.show(), "Try again"));
    await fetched(at);
    assert.ok(named(at.show(), "WebView"));

    fetches = () => false;
    const none = await opened();
    fetches = () => true;
    assert.deepEqual(screen(none.show()), broken);
  });

  it("downloads what it can't show, and says when that fails", async () => {
    const at = await opened({ mime: "text/csv" });
    const lines = ["[Download]", "Download to open this file type."];
    assert.deepEqual(screen(at.show()), lines);
    tap(button(at.show(), "Download"));
    await fetched(at);
    assert.deepEqual(at.shared, ["file:///copy/Compressor manual.pdf"]);
    fetches = () => false;
    tap(button(at.show(), "Download"));
    await fetched(at);
    fetches = () => true;
    assert.deepEqual(screen(at.show()), [
      "[Download]",
      "Couldn’t download file.",
      "[Try again]",
      lines[1],
    ]);
  });

  it("needs a connection, unless the phone keeps a copy", async () => {
    assert.deepEqual(screen(viewer({ online: false }).show()), [
      "Connection needed",
    ]);
    const kept = await opened({ online: false, local: "file:///kept.pdf" });
    assert.deepEqual(screen(kept.tell({ page: 1, pages: 1 })), [
      ...zoom,
      "[Download]",
      "Page 1 of 1",
    ]);
  });

  it("gives the one who approves it the copy on the screen", async () => {
    const at = await opened({ approving: true });
    assert.equal(at.copies.at(-1), null);
    at.tell({ page: 1, pages: 1 });
    assert.deepEqual(at.copies.at(-1), {
      versionId: "v1",
      uri: "file:///copy/approve.html",
      digest: "digest",
    });
  });
});

describe("how a document looks", () => {
  it("stands its file on the ground colour, in a line with round corners", async () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const at = await opened({}, look);
      const drawn = at.tell({ page: 2, pages: 3 });
      const file = named(drawn, "WebView");
      const s = styleOf(around(drawn, file, (p) => !!styleOf(p).borderWidth));
      assert.deepEqual(
        [s.backgroundColor, s.borderWidth, s.borderColor, s.borderRadius],
        [colors.canvas, 1, colors.hairline, 12],
      );
      assert.equal(styleOf(file).backgroundColor, colors.canvas);
      // The page inside the frame is the same ground, round a picture too.
      written.length = 0;
      await opened({ mime: "image/png" }, look);
      assert.match(
        written.join(""),
        new RegExp(`body\\{margin:0;background:${colors.canvas}\\}`),
      );
      readable(words(drawn, "Page 2 of 3").props.color, [
        colors.canvas,
        colors.surface,
      ]);
    }
  });

  it("outlines what works on the file, 48 high, and wraps it", async () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = (await opened({}, look)).tell({ page: 2, pages: 3 });
      const all = pressable(drawn);
      assert.equal(all.length, 6);
      for (const part of all) {
        isTarget(part, look.platform);
        assert.ok(frame(part.node).height >= 47.99, String(part.props.label));
        const s = styleOf(part);
        assert.deepEqual(
          [s.borderWidth, s.borderRadius, s.backgroundColor],
          [1, 12, colors.surface],
        );
      }
      inside(drawn);
    }
  });

  it("says a problem in words with no fill", async () => {
    for (const look of looks) {
      const at = await opened({}, look);
      const drawn = at.tell({ error: true });
      const again = button(drawn, "Try again");
      isTarget(again, look.platform);
      const line = words(drawn, "Couldn’t open file.");
      const colors = humTheme[look.scheme];
      const fills = drawn.parts
        .filter((p) => has(p, line) && filled(p))
        .map((p) => styleOf(p).backgroundColor);
      assert.ok(
        fills.every((fill) => fill === colors.surface),
        fills.join(),
      );
      inside(drawn);
    }
  });
});

describe("the buttons in documents", () => {
  const folder = new URL("../src/documents/", import.meta.url);
  /** Every `ActionButton` in the folder: its label and what it is drawn as. */
  const buttons = readdirSync(folder)
    .filter((name) => name.endsWith(".tsx"))
    .flatMap((name) => {
      const path = fileURLToPath(new URL(name, folder));
      const source = ts.createSourceFile(
        path,
        readFileSync(path, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const found: { at: string; tone: string; size: string }[] = [];
      const visit = (node: ts.Node) => {
        if (
          ts.isJsxSelfClosingElement(node) &&
          node.tagName.getText() === "ActionButton"
        ) {
          const has = (prop: string) =>
            node.attributes.properties
              .find((a) => a.name?.getText() === prop)
              ?.getText()
              .slice(prop.length + 1)
              .replace(/\s+/g, " ") ?? "";
          found.push({
            at: `${name} ${has("label")}`,
            tone: has("tone"),
            size: has("size"),
          });
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      return found;
    });

  it("are filled for what was filled, and outlined for the rest", () => {
    const strong = buttons.filter((b) => b.tone === "");
    assert.deepEqual(
      strong.map((b) => b.at),
      [
        "DocumentForms.tsx {copy.upload}",
        // Save or Send, on a note.
        'DocumentForms.tsx { busy ? t("mobile.documents.DocumentForms.DocumentNoteForm.label.3") : !online && canQueueOffline ? offlineNoteCopy.saveAction : t("mobile.documents.DocumentForms.DocumentNoteForm.label.4") }',
        "DocumentsEntry.tsx {copy.add}",
        "WorkOrderDocuments.tsx {copy.approve(actions.approve.number)}",
      ],
    );
    assert.equal(buttons.length, 23);
    // A filled one is the 56 bar button; an outlined one stands at 48.
    for (const b of strong) assert.equal(b.size, "", b.at);
    for (const b of buttons.filter((b) => b.tone !== "")) {
      assert.match(b.tone, /^"(secondary|danger)"$/, b.at);
      assert.equal(b.size, '"list"', b.at);
    }
  });
});
