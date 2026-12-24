import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, describe, it } from "node:test";
import type { DocumentDetail, DocumentFile } from "@hum/session";
import { cssRules, spelledOut } from "./css-rules.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

// The command menu, print labels and documents in the new look (#1363),
// DESIGN.md "Command menu, labels, scanning, documents and the audit trail".
const { DocumentDialog } = await import("../src/documents/DocumentDialog.tsx");
const { AddDocument } = await import("../src/documents/AddDocument.tsx");
const { filledAction } = await import("../src/documents-model.ts");
const { words } = await import("../src/documents-copy.ts");

const src = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const noop = () => {};

const page = globalThis as { window?: unknown; document?: unknown };
const real = { window: page.window, document: page.document };
before(() => {
  page.window = {
    matchMedia: () => ({ matches: false }),
    addEventListener: noop,
    removeEventListener: noop,
  };
  page.document = {
    activeElement: null,
    body: null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    removeEventListener: noop,
  };
});
afterEach(unmountAll);
after(() => Object.assign(page, real));

const versionOf = (number: number, mime_type: string): DocumentFile => ({
  id: `v${number}`,
  number,
  file_name: `pump-manual-${number}.pdf`,
  mime_type,
  byte_size: 1200,
  verified_at: "2026-03-02T10:00:00.000Z",
  created_by_name: "Priya Nair",
  digest: "abc",
  part_size: 1200,
});
const detailOf = (over: Partial<DocumentDetail>): DocumentDetail => ({
  id: "d1",
  title: "Pump manual",
  owner: { kind: "asset", id: "a1", name: "Feed pump" } as never,
  archived_at: null,
  versions: [versionOf(2, "application/pdf"), versionOf(1, "application/pdf")],
  notes: [],
  powers: {
    open: true,
    edit: true,
    note: true,
    approve: true,
    use_version: true,
    keep_on_phones: true,
  },
  max_file_bytes: 10_000_000,
  ...over,
});

const node = {
  open: true,
  contains: () => false,
  focus: noop,
  scrollIntoView: noop,
  addEventListener: noop,
  removeEventListener: noop,
  showModal: noop,
};
/** An open document, with its detail loaded. */
async function open(detail: DocumentDetail, props: Props = {}) {
  const dialog = mount(
    DocumentDialog as Drawn["type"],
    {
      api: { detail: async () => ({ ok: true, value: detail }) },
      documentId: "d1",
      online: true,
      notify: noop,
      onClose: noop,
      ...props,
    },
    () => node,
  );
  dialog.tree();
  await new Promise((done) => setImmediate(done));
  return dialog;
}

const DRAWN = ["Viewer", "ApproveVersion", "NoteForm", "ArchiveConfirm"];
/** The words on every filled button in the document, its own parts opened. */
function filled(tree: unknown): string[] {
  return elements(tree).flatMap((element) => {
    if (typeof element.type !== "string")
      return DRAWN.includes(nameOf(element))
        ? // Drawn a second time to be read: it reports nothing to the dialog.
          filled(
            mount(
              element.type,
              { ...element.props, report: noop },
              () => node,
            ).tree(),
          )
        : [];
    const names = String(element.props.className ?? "").split(" ");
    if (!names.includes("hum-btn") || names.includes("hum-btn--secondary"))
      return [];
    const text = [element.props.children].flat().filter(isText).join("");
    return [text];
  });
}
const isText = (value: unknown) => typeof value === "string";
const press = (tree: unknown, text: string) => {
  const found = elements(tree).find(
    (element) =>
      element.type === "button" &&
      [element.props.children].flat().includes(text),
  );
  assert.ok(found, `no ${text} button`);
  found.props.onClick();
};
const approve = { versionId: "v2", number: 2, current: true };
const drawnOnScreen = { kind: "rendered", versionId: "v2", digest: "abc" };

describe("the one filled button in a document (#1363)", () => {
  it("goes to the note, then the approval, then the download", () => {
    const every = { note: true, approve: true, download: true };
    assert.equal(filledAction(every), "note");
    assert.equal(filledAction({ ...every, note: false }), "approve");
    assert.equal(
      filledAction({ note: false, approve: false, download: true }),
      "download",
    );
    assert.equal(
      filledAction({ note: false, approve: false, download: false }),
      null,
    );
  });

  it("is none while a file Hum shows is only being read", async () => {
    const dialog = await open(detailOf({}));
    assert.deepEqual(filled(dialog.tree()), []);
  });

  it("is Download where Hum can't show the file, and Send note once the form is open", async () => {
    const sheet = versionOf(1, "application/vnd.ms-excel");
    const dialog = await open(detailOf({ versions: [sheet] }));
    assert.deepEqual(filled(dialog.tree()), [words.download]);
    press(dialog.tree(), words.markNeedsUpdate);
    assert.deepEqual(filled(dialog.tree()), [words.sendNote]);
  });

  it("is Approve while the version waits, and Send note over it", async () => {
    const dialog = await open(detailOf({}), {
      approve: { ...approve, onApprove: async () => null },
    });
    const { report } = one(dialog.tree(), "Viewer").props;
    report({ kind: "opening", versionId: "v2" });
    report(drawnOnScreen);
    assert.deepEqual(filled(dialog.tree()), [words.approve(2)]);
    press(dialog.tree(), words.markNeedsUpdate);
    assert.deepEqual(filled(dialog.tree()), [words.sendNote]);
    assert.ok(one(dialog.tree(), "ApproveVersion"), "Approve stays, outlined");
  });

  it("goes back to Download when the connection drops with the form open", async () => {
    const sheet = versionOf(1, "application/vnd.ms-excel");
    const dialog = await open(detailOf({ versions: [sheet] }), {
      online: false,
    });
    press(dialog.tree(), words.markNeedsUpdate);
    assert.deepEqual(filled(dialog.tree()), [words.download]);
  });

  it("leaves Archive red in its own confirmation", async () => {
    const dialog = await open(detailOf({}));
    press(dialog.tree(), words.archive);
    const [archive] = filled(dialog.tree());
    assert.equal(archive, words.archive);
    const confirm = one(dialog.tree(), "ArchiveConfirm");
    const red = elements(mount(confirm.type, confirm.props, () => node).tree());
    assert.ok(
      red.some((e) => e.props.className === "hum-btn is-destructive"),
      "red",
    );
  });
});

/** What a sheet's rules set on this selector, in one at-rule or outside any. */
const styleOf = (file: string, selector: string, within = "") =>
  Object.fromEntries(
    cssRules(src(file))
      .filter(
        (rule) =>
          rule.within.join(" ") === within &&
          rule.selectors.flatMap(spelledOut).includes(selector),
      )
      .flatMap((rule) => rule.declarations),
  );

describe("a document's parts (#1363)", () => {
  it("sit on white with the file on the ground, in light and dark alike", async () => {
    const css = "documents.css";
    assert.equal(styleOf(css, ".doc-dialog").background, "var(--bg-sheet)");
    assert.equal(styleOf(css, ".doc-page-head").background, undefined);
    assert.equal(
      styleOf(css, ".doc-viewer-lane").background,
      "var(--bg-ground)",
    );
    assert.doesNotMatch(src(css), /--(?:bg|text)-inverse/);
    const dialog = await open(detailOf({}));
    for (const element of elements(dialog.tree()))
      assert.equal(element.props["data-theme"], undefined);
  });

  it("say the version on screen, the issued one and an archived document in words", async () => {
    const dialog = await open(
      detailOf({ archived_at: "2026-04-01T00:00:00.000Z" }),
      { version: "v1", issuedVersionId: "v1" },
    );
    const [line] = elements(dialog.tree()).filter(
      (element) => nameOf(element) === "VersionWords",
    );
    assert.deepEqual(line?.props.list.filter(isText), [
      words.issuedWithWorkOrder,
      words.archived,
    ]);
    assert.doesNotMatch(src("documents/DocumentDialog.tsx"), /badge\.tsx/);
  });

  it("start under the file in one column, never over its foot", () => {
    const css = "documents.css";
    const narrow = "@media (max-width: 960px)";
    assert.equal(
      styleOf(css, ".doc-page-body", narrow)["grid-template-rows"],
      "minmax(280px, 1fr) auto",
    );
    assert.equal(
      styleOf(css, ".doc-page-body .doc-pdf", narrow)["min-height"],
      "0",
    );
  });

  it("fill the row of the version on screen, at a finger's height", async () => {
    const row = styleOf("documents.css", ".doc-version-row");
    assert.equal(row["min-height"], "44px");
    assert.equal(
      styleOf("documents.css", '.doc-version-row[aria-current="true"]')
        .background,
      "var(--signal-focus-bg)",
    );
    const dialog = await open(detailOf({}), { version: "v1" });
    press(dialog.tree(), words.versionHistory);
    const history = one(dialog.tree(), "History");
    const rows = elements(mount(history.type, history.props).tree()).filter(
      (element) => element.props.className === "doc-version-row",
    );
    assert.deepEqual(
      rows.map((element) => element.props["aria-current"]),
      [undefined, "true"],
    );
  });

  it("join Fit, minus, the percentage and plus in one group", async () => {
    const picture = versionOf(1, "image/png");
    const dialog = await open(detailOf({ versions: [picture] }));
    const viewer = one(dialog.tree(), "Viewer");
    const group = one(
      mount(viewer.type, viewer.props, () => node).tree(),
      "ButtonGroup",
    );
    assert.deepEqual(
      [group.props.children].flat().map((part) => part.props.children),
      [words.fit, "−", words.zoomLevel(100), "+"],
    );
  });
});

describe("Add a document (#1363)", () => {
  const add = (props: Props = {}) =>
    mount(AddDocument as Drawn["type"], {
      ports: noop,
      maxBytes: 10_000_000,
      online: true,
      onClose: noop,
      ...props,
    });

  it("opens on the file to choose, in the shared dialog", () => {
    const dialog = one(add().tree(), "Modal");
    const [first] = elements(dialog.props.body).filter(
      (element) => element.props.autoFocus,
    );
    assert.equal(first?.props.children, words.chooseFile);
  });

  it("keeps Upload out while there is no connection, and says so", () => {
    const { actions, note } = one(add({ online: false }).tree(), "Modal").props;
    assert.deepEqual(filled(actions), []);
    assert.ok([note.props.children].flat().includes(words.noConnection));
    assert.deepEqual(filled(one(add().tree(), "Modal").props.actions), [
      words.upload,
    ]);
  });

  it("gives its buttons and its close button a finger's size in a narrow window", () => {
    for (const version of [undefined, { id: "d1", title: "Pump manual" }]) {
      const { className } = one(add({ version }).tree(), "Modal").props;
      for (const button of [".hum-btn", ".site-form-close"]) {
        const size = styleOf(
          "documents.css",
          `.${className} ${button}`,
          "@media (max-width: 767px)",
        );
        assert.equal(size["min-height"], "44px", button);
        assert.equal(size["min-width"], "44px", button);
      }
    }
  });

  it("draws the upload as a thin blue bar with its words beside it", () => {
    const css = "documents.css";
    assert.equal(styleOf(css, ".doc-progress").display, "flex");
    assert.equal(styleOf(css, ".doc-progress progress").height, "4px");
    assert.equal(
      styleOf(css, ".doc-progress progress::-webkit-progress-value").background,
      "var(--link-fg)",
    );
  });
});

describe("print labels and the command menu (#1363)", () => {
  const css = "labels/labels-studio.css";

  it("fills a ticked label's row, with no box or gap around it", () => {
    assert.equal(
      styleOf(css, ".lst-row.is-chosen").background,
      "var(--signal-focus-bg)",
    );
    const row = styleOf(css, ".lst-row");
    assert.equal(row["border-radius"], undefined);
    assert.equal(row["border-bottom"], "1px solid var(--border-hairline)");
    assert.equal(styleOf(css, ".lst-rows").gap, undefined);
  });

  it("puts the paper on the ground with a line, square and without a shadow", () => {
    assert.equal(styleOf(css, ".lst-bed").background, "var(--bg-ground)");
    const paper = styleOf("labels.css", ".lbl-page");
    assert.equal(paper["box-shadow"], "0 0 0 1px var(--border-hairline)");
    assert.equal(paper["border-radius"], undefined);
  });

  it("gives the studio's bar a second line where one has no room, never a cut one", () => {
    const narrow = "@media (max-width: 1023px)";
    assert.equal(styleOf(css, ".lst-head", narrow)["flex-wrap"], "wrap");
    assert.equal(styleOf(css, ".lst-head-meta", narrow)["flex-basis"], "100%");
    const phone = "@media (max-width: 640px)";
    assert.equal(styleOf(css, ".lst-head", phone)["min-height"], "auto");
    assert.equal(styleOf(css, ".lst-head-meta", phone)["flex-basis"], "auto");
  });

  it("writes captions and section names in ordinary letters", () => {
    assert.doesNotMatch(src(css), /text-transform|letter-spacing: 0\.06em/);
  });

  it("fills the command menu's active row with the focus tint on a white panel", () => {
    const menu = src("ui/command-palette.tsx");
    assert.match(
      menu,
      /data-focused:bg-signal-focus-bg data-focused:ui-focus-ring-inset/,
    );
    assert.match(menu, /border-hairline bg-sheet shadow-float/);
  });
});
