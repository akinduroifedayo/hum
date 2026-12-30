import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, afterEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { humTheme, nativeTextStyle, phoneType } from "@hum/tokens";
import ts from "typescript";
import {
  importedTextDocument,
  importedTextURL,
} from "../src/documents/imported-text-document.ts";
import {
  documentCopy,
  documentEditActions,
  documentPreviewHeight,
} from "../src/documents/model.ts";
import {
  shownCopy,
  workOrderDocumentsCopy,
} from "../src/documents/work-order-documents.ts";
import { fileDigest } from "../src/work-orders/media.ts";
import { emptyDocumentCache } from "./document-cache-fixture.ts";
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
  never,
  press,
  pressable,
  readable,
  said,
  screen,
  set,
  tap,
  typeName,
  words,
} from "./phone-screen.ts";
import { type Drawn, h } from "./render-bar.ts";
import { frame, stylesOf } from "./yoga-style.ts";

// A document of #1363, drawn from its shipped source: DESIGN.md "Command menu,
// labels, scanning, documents and the audit trail", Phones.

// A part's list asks again every few seconds: no clock runs here.
mock.timers.enable({ apis: ["setTimeout", "setInterval"] });

/** Files kept in this test and nowhere else. */
let fetches: () => boolean = () => true;
/** Settles as the phone's own copy does: at once, unless a test holds it. */
let copying: () => Promise<void> = async () => {};
/** Copies begun and not finished: nothing can be read there yet. */
const unfinished = new Set<string>();
class PhoneFile {
  uri: string;
  size = 0;
  constructor(folder: { uri: string } | string, name?: string) {
    this.uri = typeof folder === "string" ? folder : `${folder.uri}/${name}`;
  }
  static async downloadFileAsync(_: string, to: PhoneFile) {
    if (!fetches()) throw new Error("no answer");
    to.size = arrived.length || 1200;
  }
  copy = async (to: PhoneFile) => {
    unfinished.add(to.uri);
    await copying();
    unfinished.delete(to.uri);
  };
  create = press;
  bytes = async () => {
    if (unfinished.has(this.uri)) throw new Error("no such file");
    return arrived;
  };
  write = (text: string) => written.push(text);
}
let arrived: Uint8Array = new Uint8Array();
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
  file?: Record<string, unknown>;
};
const viewer = (
  { mime = "application/pdf", ...shown }: Shown = {},
  look: Look = {},
) => {
  const sent: string[] = [];
  /** What the page asked to run before the next paint. */
  let frames: (() => void)[] = [];
  /** Who hears that the words were painted, once they are. */
  let paints: (() => void)[] = [];
  /** Where the words are: out of the page's view, touching its edge, or in it. */
  let place: "out" | "edge" | "in" = "in";
  /** Each observer and what it last said: it speaks once, then on a change. */
  const watching = new Map<object, () => void>();
  /**
   * Runs a script the app ships, as the page in the frame `into` would. As in
   * WebKit 2.54, a page with its scripts off gets no animation frame.
   */
  const run = (
    code: string,
    into: Record<string, unknown>,
    document: unknown,
  ) =>
    new Function(
      "window",
      "document",
      "requestAnimationFrame",
      "IntersectionObserver",
      "PerformanceObserver",
      code,
    )(
      {
        ReactNativeWebView: {
          postMessage: (data: string) =>
            (into.onMessage as OnMessage)({ nativeEvent: { data } }),
        },
      },
      document,
      (next: () => void) => {
        if (into.javaScriptEnabled !== false) frames.push(next);
      },
      class {
        hear: (entries: unknown[]) => void;
        thresholds: number[];
        said: number | null = null;
        constructor(
          hear: (entries: unknown[]) => void,
          { threshold = [0] }: { threshold?: number[] } = {},
        ) {
          this.hear = hear;
          this.thresholds = threshold;
        }
        observe = () => {
          watching.set(this, () => {
            const ratio = place === "in" ? 0.5 : 0;
            const passed =
              place === "out"
                ? 0
                : this.thresholds.filter((at) => at <= ratio).length;
            if (passed === this.said) return;
            this.said = passed;
            this.hear([
              {
                isIntersecting: place !== "out",
                intersectionRatio: ratio,
                intersectionRect: {
                  width: place === "out" ? 0 : 300,
                  height: place === "in" ? 200 : 0,
                },
              },
            ]);
          });
        };
        disconnect = () => watching.delete(this);
      },
      class {
        heard: (entries: unknown, observer: unknown) => void;
        constructor(heard: (entries: unknown, observer: unknown) => void) {
          this.heard = heard;
        }
        observe = () =>
          paints.push(() =>
            this.heard(
              {
                getEntriesByName: (name: string) =>
                  name === "first-contentful-paint" ? [{ name }] : [],
              },
              this,
            ),
          );
        disconnect = press;
      },
    );
  const requested: string[] = [];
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
      importedTextDocument,
      importedTextURL,
      nativeTextStyle,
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
          injectJavaScript: (code: string) => {
            sent.push(code);
            if (code.includes("requestAnimationFrame"))
              run(code, p, {
                querySelector: () => ({ width: 100, height: 130 }),
              });
          },
        };
        const ref = p.ref as { current: unknown } | undefined;
        if (ref) ref.current = page;
        return h("View", { style: [{ flex: 1 }, p.style] });
      },
      ...look.extra,
    },
  });
  const props = {
    api: {
      content: (version: string) => {
        requested.push(version);
        return { uri: "https://hum.example/f", headers: {} };
      },
    },
    file: {
      id: "v1",
      mime_type: mime,
      file_name: "Compressor manual.pdf",
      byte_size: 1200,
      part_size: 1200,
      ...shown.file,
    },
    online: shown.online ?? true,
    local: shown.local ?? null,
    approving: shown.approving ?? false,
    onShown: (copy: unknown) => copies.push(copy),
  };
  const show = () => draw(props);
  const view = () => named(show(), "WebView").props;
  /** What the page inside the frame tells the screen, before it paints. */
  const report = (state: Record<string, unknown>) => {
    (view().onMessage as OnMessage)({
      nativeEvent: { data: JSON.stringify(state) },
    });
    return show();
  };
  /** One frame: what the page asked for runs, then it paints. */
  const paint = () => {
    const due = [...frames, ...watching.values()];
    const heard = paints;
    frames = [];
    paints = [];
    for (const next of due) next();
    for (const hear of heard) hear();
    return show();
  };
  const painted = () => {
    paint();
    paint();
    return paint();
  };
  /** The same, once the page is painted. */
  const tell = (state: Record<string, unknown>) => {
    report(state);
    return painted();
  };
  /** The frame has loaded its words or its picture, and not yet painted. */
  const load = () => {
    const props = view();
    const { html } = props.source as { html?: string };
    if (html !== undefined) {
      if (props.injectedJavaScript)
        run(String(props.injectedJavaScript), props, {
          querySelector: (tag: string) => {
            const words = html.split(`<${tag}>`)[1]?.split(`</${tag}>`)[0];
            return words === undefined ? null : { textContent: words };
          },
        });
      (props.onLoad as (() => void) | undefined)?.();
      return show();
    }
    const image = {
      naturalWidth: 200,
      naturalHeight: 100,
      onload: press,
    };
    const script = /<script>([\s\S]*)<\/script>/.exec(
      written.at(-1) ?? "",
    )?.[1];
    assert.ok(script);
    run(script, props, { querySelector: () => image });
    image.onload();
    return show();
  };
  return {
    show,
    view,
    report,
    paint,
    painted,
    place: (where: typeof place) => {
      place = where;
    },
    tell,
    load,
    props,
    sent,
    requested,
    shared,
    copies,
  };
};
type OnMessage = (event: { nativeEvent: { data: string } }) => void;
/** Holds every copy until `finish`, or until `fail` refuses it. */
const holdCopies = () => {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  copying = () => promise;
  return { finish: resolve, fail: () => reject(new Error("disk full")) };
};
const fetched = async (at: { show: () => Drawn }) => {
  at.show();
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
  at.show();
};
const frames = (at: { show: () => Drawn }) =>
  at.show().parts.filter((p) => typeName(p) === "WebView").length;
/** The file has been fetched and is in its frame. */
const opened = async (shown?: Shown, look?: Look) => {
  const at = viewer(shown, look);
  await fetched(at);
  return at;
};

describe("a document's file", () => {
  afterEach(() => {
    copying = async () => {};
    unfinished.clear();
  });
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
    at.load();
    assert.deepEqual(screen(at.painted()), [...zoom, "[Download]"]);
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

  describe("a PM's imported safety text", () => {
    const cell =
      "\ufeffTag\tA\r\nLonger\tB\r\n\t\tZone\t\r" +
      "</main><img src=content://sample onerror=alert(1)> &lt; " +
      "https://example.invalid/ 06:00–14:00 العربية cafe\u0301 锁定\n" +
      "Long".repeat(100);
    /** The same words as the page holds them. */
    const rendered =
      "\ufeffTag\tA\nLonger\tB\n\t\tZone\t\n" +
      "&lt;/main&gt;&lt;img src=content://sample onerror=alert(1)&gt; &amp;lt; " +
      "https://example.invalid/ 06:00–14:00 العربية cafe\u0301 锁定\n" +
      "Long".repeat(100);
    const held = new TextEncoder().encode(cell);
    const digest = mediaDigest([sha256(held)]);
    /** Open the actual viewer with the given synthetic file bytes. */
    const read = (
      bytes: Uint8Array,
      imported = true,
      options: Shown = {},
      look: Look = {},
    ) => {
      arrived = bytes;
      return opened(
        {
          mime: "text/plain",
          approving: true,
          ...options,
          file: {
            byte_size: held.length,
            file_name: "Issued instructions.txt",
            digest,
            ...(imported && { imported_text: true }),
            ...options.file,
          },
        },
        { ...look, extra: { fileDigest } },
      );
    };
    after(() => {
      arrived = new Uint8Array();
    });

    it("exposes a static text document only after verifying the bytes, and reports the digest once its words are painted", async () => {
      const at = await read(held);
      const view = () => named(at.show(), "WebView").props;
      const props = view();
      const source = props.source as ReturnType<typeof importedTextDocument>;
      assert.equal(source.baseUrl, "about:blank");
      assert.ok(source.html.includes(`<main>${rendered}</main>`));
      assert.match(source.html, /default-src 'none'/);
      assert.match(source.html, /translate="no"/);
      assert.match(source.html, /white-space: pre-wrap/);
      assert.match(source.html, /overflow-wrap: anywhere/);
      assert.match(source.html, /tab-size: 8/);
      assert.doesNotMatch(source.html, /<(img|script|a)\b/i);
      assert.equal(props.accessibilityLabel, undefined);
      assert.equal(props.javaScriptEnabled, false);
      assert.equal(props.allowFileAccess, false);
      assert.equal(props.allowFileAccessFromFileURLs, false);
      assert.equal(props.allowUniversalAccessFromFileURLs, false);
      assert.equal(props.dataDetectorTypes, "none");
      assert.deepEqual(props.suppressMenuItems, [
        "translate",
        "lookup",
        "share",
      ]);
      assert.deepEqual(props.originWhitelist, ["*"]);
      const navigate = props.onShouldStartLoadWithRequest as (request: {
        url: string;
      }) => boolean;
      for (const url of [
        "https://example.invalid/",
        "file:///source",
        "content://sample",
        "about:blank#other",
      ]) {
        assert.equal(navigate({ url }), false);
      }
      assert.equal(navigate({ url: source.baseUrl }), true);
      assert.equal(at.copies.at(-1), null);
      assert.ok(spins(at.show()));
      at.load();
      assert.deepEqual(screen(at.painted()), [...zoom, "[Download]"]);
      assert.deepEqual(at.copies.at(-1), {
        versionId: "v1",
        uri: "file:///copy/source.plain",
        digest,
      });
      (props.onError as () => void)();
      assert.deepEqual(screen(at.show()), broken);
      assert.equal(at.copies.at(-1), null);
    });

    const kept = { online: false, local: "file:///kept.txt" };
    it("opens the phone's copy with no signal, once it is copied whole", async () => {
      const copy = holdCopies();
      const at = await read(held, true, kept);
      assert.deepEqual(screen(at.show()), [...zoomOff, "[Download]"]);
      assert.equal(frames(at), 0);
      copy.finish();
      await fetched(at);
      const { html } = at.view().source as ReturnType<
        typeof importedTextDocument
      >;
      assert.ok(html.includes(`<main>${rendered}</main>`));
      assert.equal(at.copies.at(-1), null);
      at.load();
      assert.deepEqual(screen(at.painted()), [...zoom, "[Download]"]);
      assert.deepEqual(at.copies.at(-1), {
        versionId: "v1",
        uri: "file:///copy/source.plain",
        digest,
      });
    });

    it("says when the phone's copy can't be copied, and tries again", async () => {
      const copy = holdCopies();
      const at = await read(held, true, kept);
      copy.fail();
      await fetched(at);
      assert.deepEqual(screen(at.show()), broken);
      assert.equal(frames(at), 0);
      assert.equal(at.copies.at(-1), null);
      holdCopies().finish();
      tap(button(at.show(), "Try again"));
      await fetched(at);
      assert.equal(frames(at), 1);
    });

    for (const [platform, scheme, fontScale] of [
      ["ios", "light", 1],
      ["android", "dark", 1.6],
    ] as const) {
      it(`reads and zooms the saved issued copy offline on ${platform}`, async () => {
        const at = await read(
          held,
          true,
          {
            online: false,
            local: "file:///issued.txt",
            approving: false,
          },
          { platform, scheme, fontScale },
        );
        const props = () => named(at.show(), "WebView").props;
        assert.equal(
          props().dataDetectorTypes,
          platform === "android" ? undefined : "none",
        );
        const html = () =>
          (props().source as ReturnType<typeof importedTextDocument>).html;
        const size = nativeTextStyle(platform, "body").fontSize * fontScale;
        const expectZoom = (zoom: number) =>
          assert.ok(html().includes(`font: ${size * zoom}px/1.45`));
        assert.ok(html().includes(humTheme[scheme].surface));
        assert.ok(html().includes(humTheme[scheme].textPrimary));
        at.load();
        at.painted();
        expectZoom(1);
        tap(button(at.show(), "Zoom in"));
        expectZoom(1.5);
        for (let i = 0; i < 7; i++) tap(button(at.show(), "Zoom in"));
        expectZoom(4);
        tap(button(at.show(), "Fit"));
        expectZoom(1);
        assert.deepEqual(at.sent, []);
        tap(button(at.show(), "Download"));
        await new Promise((done) => setImmediate(done));
        assert.deepEqual(at.shared, ["file:///copy/Issued instructions.txt"]);
        assert.deepEqual(at.requested, []);
      });
    }

    it("refuses a mismatched, truncated, oversized or invalid UTF-8 copy", async () => {
      const other = held.slice();
      other[5] = 0x32;
      for (const bytes of [
        other,
        held.subarray(0, 9),
        new Uint8Array(),
        new Uint8Array([...held, 65]),
      ]) {
        const at = await read(bytes, true, {
          online: false,
          local: "file:///issued.txt",
        });
        assert.deepEqual(screen(at.show()), broken);
        assert.equal(at.copies.at(-1), null);
        assert.ok(!at.show().parts.some((p) => typeName(p) === "WebView"));
      }
      const invalid = new Uint8Array([0xc0, 0xaf]);
      const at = await read(invalid, true, {
        file: {
          byte_size: invalid.length,
          digest: mediaDigest([sha256(invalid)]),
        },
      });
      assert.deepEqual(screen(at.show()), broken);
      assert.equal(at.copies.at(-1), null);
    });

    it("is what the import brought in: any other text file is a download", async () => {
      const at = await read(new TextEncoder().encode(cell), false);
      assert.deepEqual(screen(at.show()), [
        "[Download]",
        "Download to open this file type.",
      ]);
      assert.equal(at.copies.at(-1), null);
    });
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

  it("opens a PDF's page only once the page is copied whole", async () => {
    const copy = holdCopies();
    const at = await opened();
    assert.equal(frames(at), 0);
    copy.finish();
    await fetched(at);
    assert.equal(frames(at), 1);
  });

  it("shares the phone's copy only once it is copied whole", async () => {
    const lines = { mime: "text/csv", online: false, local: "file:///kept" };
    const copy = holdCopies();
    const at = await opened(lines);
    tap(button(at.show(), "Download"));
    await fetched(at);
    assert.deepEqual(at.shared, []);
    copy.finish();
    await fetched(at);
    assert.deepEqual(at.shared, ["file:///copy/Compressor manual.pdf"]);

    const refused = holdCopies();
    const none = await opened(lines);
    tap(button(none.show(), "Download"));
    refused.fail();
    await fetched(none);
    assert.deepEqual(none.shared, []);
    assert.ok(screen(none.show()).includes("Couldn’t download file."));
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

describe("the copy an approver may approve", () => {
  afterEach(() => {
    arrived = new Uint8Array();
  });
  const words = new TextEncoder().encode("Lock the breaker.\n");
  const safetyText: Shown = {
    mime: "text/plain",
    approving: true,
    file: {
      imported_text: true,
      byte_size: words.length,
      part_size: words.length,
      digest: "digest",
    },
  };
  let opening = 0;
  /** As on the phone, every opening has a folder of its own. */
  class Opening extends Directory {
    uri = `file:///opening-${++opening}`;
  }
  const own: Look = { extra: { Directory: Opening } };
  const spins = (drawn: Drawn) =>
    drawn.parts.some((p) => typeName(p) === "ActivityIndicator");
  const kinds = {
    "imported text": safetyText,
    picture: { mime: "image/png", approving: true },
    PDF: { approving: true },
  } satisfies Record<string, Shown>;
  const ready = async (kind: keyof typeof kinds, look: Look = own) => {
    if (kind === "imported text") arrived = words;
    const at = await opened(kinds[kind], look);
    const load = () =>
      kind === "PDF" ? at.report({ page: 1, pages: 1 }) : at.load();
    return { ...at, load };
  };

  for (const kind of ["imported text", "picture", "PDF"] as const) {
    it(`is a ${kind} once it is painted, not when its blank frame has loaded`, async () => {
      const at = await ready(kind);
      at.load();
      assert.equal(at.copies.at(-1), null);
      assert.ok(spins(at.show()));
      // The words' own paint, then the two frames that put it on the glass.
      for (let left = kind === "imported text" ? 2 : 1; left; left--) {
        at.paint();
        assert.equal(at.copies.at(-1), null, `${left} frames early`);
      }
      at.paint();
      assert.equal((at.copies.at(-1) as { versionId: string }).versionId, "v1");
      assert.ok(!spins(at.show()));
    });

    it(`never waits a set time for a ${kind} to be painted`, async () => {
      const at = await ready(kind);
      at.load();
      mock.timers.tick(44_000);
      assert.equal(at.copies.at(-1), null);
      at.show();
      mock.timers.tick(1_000);
      assert.ok(screen(at.show()).includes("Couldn’t open file."));
      assert.equal(at.copies.at(-1), null);
    });

    it(`stops being a ${kind} when its frame's process ends`, async () => {
      for (const ended of [
        "onContentProcessDidTerminate",
        "onRenderProcessGone",
      ]) {
        const at = await ready(kind);
        at.load();
        at.painted();
        assert.ok(at.copies.at(-1));
        (at.view()[ended] as () => void)();
        assert.ok(screen(at.show()).includes("Couldn’t open file."));
        assert.equal(at.copies.at(-1), null);
      }
    });

    it(`ignores what a replaced frame says of a ${kind}`, async () => {
      const at = await ready(kind);
      const old = at.view();
      const says = (state: Record<string, unknown>) =>
        (old.onMessage as OnMessage)({
          nativeEvent: { data: JSON.stringify(state) },
        });
      (old.onError as () => void)();
      tap(button(at.show(), "Try again"));
      await fetched(at);
      says({ shown: true });
      at.show();
      assert.equal(at.copies.at(-1), null);
      at.load();
      at.painted();
      const shown = at.copies.at(-1);
      assert.ok(shown);
      says({ shown: true });
      says({ error: true });
      (old.onError as () => void)();
      at.show();
      assert.equal(at.copies.at(-1), shown);
    });

    it(`starts a ${kind} again when the connection returns`, async () => {
      const at = await ready(kind);
      at.load();
      at.painted();
      assert.ok(at.copies.at(-1));
      at.props.online = false;
      at.show();
      assert.equal(at.copies.at(-1), null);
      const before = at.copies.length;
      at.props.online = true;
      await fetched(at);
      at.load();
      assert.deepEqual(new Set(at.copies.slice(before)), new Set([null]));
      at.painted();
      assert.ok(at.copies.at(-1));
    });

    it(`never gives a ${kind} as another version`, async () => {
      const at = await ready(kind);
      at.load();
      at.painted();
      const before = at.copies.length;
      at.props.file = { ...at.props.file, id: "v2" };
      await fetched(at);
      assert.deepEqual(new Set(at.copies.slice(before)), new Set([null]));
      at.load();
      at.painted();
      assert.equal((at.copies.at(-1) as { versionId: string }).versionId, "v2");
    });
  }

  it("waits again for the new frame Fit gives a picture", async () => {
    const at = await ready("picture");
    at.load();
    at.painted();
    tap(button(at.show(), "Fit"));
    at.show();
    assert.equal(at.copies.at(-1), null);
    at.load();
    at.painted();
    assert.ok(at.copies.at(-1));
  });

  it("keeps the words' own scripts off on both, and reads Android's load", async () => {
    const at = await ready("imported text", { ...own, platform: "android" });
    const props = at.view();
    assert.equal(props.javaScriptEnabled, false);
    assert.equal(props.injectedJavaScript, undefined);
    assert.equal(props.onMessage, undefined);
    at.load();
    assert.ok(at.copies.at(-1));
    const ios = (await ready("imported text")).view();
    assert.equal(ios.javaScriptEnabled, false);
    assert.equal(ios.onLoad, undefined);
  });

  it("shows a reader's words on iPhone with no script to wait for", async () => {
    arrived = words;
    const at = await opened({ ...safetyText, approving: false }, own);
    assert.equal(at.view().injectedJavaScript, undefined);
    at.load();
    assert.ok(!spins(at.show()));
    // A load comes before the paint, so it gives nobody a copy to approve.
    assert.ok(at.copies.every((copy) => copy === null));
    mock.timers.tick(45_000);
    assert.ok(at.view());
    assert.ok(!screen(at.show()).includes("Couldn’t open file."));
  });

  for (const from of ["out", "edge"] as const) {
    it(`is not words ${from === "out" ? "out of view" : "with only an edge in view"}, until they come into it`, async () => {
      const at = await ready("imported text");
      at.place(from);
      at.load();
      for (let frame = 0; frame < 10; frame++) at.paint();
      assert.equal(at.copies.at(-1), null);
      at.place("in");
      at.paint();
      assert.equal(at.copies.at(-1), null, "the first frame has yet to paint");
      at.paint();
      assert.ok(at.copies.at(-1));
    });
  }

  it("counts two frames again when the words leave view between them", async () => {
    const at = await ready("imported text");
    at.load();
    at.paint();
    at.paint();
    at.place("out");
    at.paint();
    at.paint();
    assert.equal(at.copies.at(-1), null);
    at.place("in");
    at.paint();
    assert.equal(at.copies.at(-1), null);
    at.paint();
    assert.ok(at.copies.at(-1));
  });

  it("offers Try again for words that never come into view, and ignores them after", async () => {
    const at = await ready("imported text");
    at.place("out");
    at.load();
    at.painted();
    at.painted();
    mock.timers.tick(45_000);
    tap(button(at.show(), "Try again"));
    await fetched(at);
    // The replaced page's words come into view before the new page has loaded.
    at.place("in");
    at.painted();
    assert.equal(at.copies.at(-1), null);
    at.load();
    at.painted();
    assert.ok(at.copies.at(-1));
  });

  it("is words made only of spaces, which leave no record of a paint", async () => {
    const blank = new TextEncoder().encode(" \t\n");
    arrived = blank;
    const at = await opened(
      {
        ...safetyText,
        file: {
          ...safetyText.file,
          byte_size: blank.length,
          part_size: blank.length,
        },
      },
      own,
    );
    at.load();
    at.paint();
    assert.equal(at.copies.at(-1), null);
    at.paint();
    assert.ok(at.copies.at(-1));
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

describe("the words about a file", () => {
  const folder = new URL("../src/documents/", import.meta.url);

  it("keep a size and its unit on one line, wherever a file's line is drawn", () => {
    for (const name of readdirSync(folder)) {
      const source = readFileSync(new URL(name, folder), "utf8");
      assert.doesNotMatch(
        source,
        /(?<!sizeOnOneLine\()documentFileLine\(/,
        name,
      );
    }
  });

  it("are in plain letters: none of them is a code", () => {
    // The code face is asked for with `mono`, or by the telemetry role.
    for (const name of readdirSync(folder).filter((n) => n.endsWith(".tsx")))
      assert.doesNotMatch(
        readFileSync(new URL(name, folder), "utf8"),
        /\bmono\b|"telemetry"/,
        name,
      );
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const part = (name: string) =>
        stage("documents/ui.tsx", name, {
          ...look,
          more: ["asset-types/ui.tsx"],
        });
      const count = "0 documents";
      const line = "Asset · Drive Motor M-304 · PDF · v1 · 9 KB";
      const saving = "Saving · 40%";
      const row = part("DocumentRow")({
        icon: "file",
        title: "Documents",
        detail: count,
        onPress: press,
      });
      const drawn = [
        words(row, count),
        words(part("DocumentMeta")({ children: line }), line),
        words(part("Availability")({ text: saving, quiet: true }), saving),
      ];
      const { fontSize, lineHeight } = phoneType[look.platform].rowMeta;
      for (const text of drawn) {
        assert.equal(text.props.mono, undefined, said(text));
        assert.notEqual(text.props.type, "telemetry", said(text));
        set(text, `${fontSize}/${lineHeight}`);
        readable(text.props.color, [colors.canvas, colors.surface]);
      }
    }
  });
});

describe("a file's row for a screen reader", () => {
  it("is read in the order it is shown", () => {
    for (const look of looks) {
      const row = (over: Record<string, unknown>) => {
        const drawn = stage("documents/ui.tsx", "DocumentRow", {
          ...look,
          more: ["asset-types/ui.tsx"],
        })({ icon: "file", title: "Pump manual", onPress: press, ...over });
        const lines = drawn.parts.filter((p) => typeName(p) === "HumText");
        // As the eye meets them: down the row, then along each line.
        const shown = lines
          .map((p) => ({ text: said(p), at: frame(p.node) }))
          .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)
          .map((p) => p.text);
        assert.equal(pressable(drawn)[0]?.props.label, shown.join(", "));
        return shown;
      };
      const all = {
        detail: "PDF · v4",
        status: [{ text: "Waiting for review", icon: "approval" }],
        chip: "Safety procedure",
        badge: "Needs update",
        availability: "On this phone",
        trailing: "Download",
      };
      assert.deepEqual(row(all), [
        "Pump manual",
        "PDF · v4",
        "Waiting for review",
        "Safety procedure",
        "Needs update",
        "On this phone",
        "Download",
      ]);
      row({ ...all, status: [], badge: undefined });
      row({ detail: "2 documents" });
    }
  });
});

describe("a list of documents on its way", () => {
  /** Both lists: a record's own, and the one a work order opens. */
  const lists = {
    record: {
      file: "documents/DocumentsEntry.tsx",
      name: "RecordDocuments",
      props: {
        owner: { kind: "part", id: "p1", name: "Oil seal 6204" },
        access: {
          online: true,
          session: { currentSiteCode: "NRP", person: { name: "Avery" } },
          api: { owner: never, asset: never },
        },
      },
      label: t(
        "mobile.documents.DocumentsEntry.RecordDocuments.content.accessibilityLabel",
      ),
    },
    "work order": {
      file: "documents/WorkOrderDocuments.tsx",
      name: "ReadingListScreen",
      props: {
        list: null,
        online: true,
        failed: false,
        code: "WO-2418",
        canAdd: false,
        onOpen: press,
        onAdd: press,
        onRetry: press,
      },
      label: t(
        "mobile.documents.WorkOrderDocuments.ReadingListScreen.accessibilityLabel",
      ),
    },
  };
  /** The blocks that stand for rows: their places inside the loading part. */
  const blocks = (drawn: Drawn, colour: string) => {
    const [loading, ...more] = drawn.parts.filter(
      (p) => p.props.accessibilityRole === "progressbar",
    );
    assert.ok(loading && !more.length, "one loading part");
    const from = frame(loading.node);
    const places = drawn.parts
      .filter((p) => styleOf(p).backgroundColor === colour)
      .map((p) => {
        assert.ok(has(loading, p), "a block outside the loading part");
        const box = frame(p.node);
        return [box.x - from.x, box.y - from.y, box.width, box.height].map(
          (n) => Math.round(n),
        );
      });
    return { loading, places };
  };

  for (const [name, list] of Object.entries(lists))
    it(`is the shared loading rows, and says it is loading: ${name}`, () => {
      for (const look of looks) {
        const colour = humTheme[look.scheme].skeleton;
        const drawn = stage(list.file, list.name, {
          ...look,
          more: ["documents/ui.tsx", "asset-types/ui.tsx"],
          extra: {
            ...session,
            ...device,
            ...emptyDocumentCache,
            t,
            copy: name === "record" ? documentCopy : workOrderDocumentsCopy,
            documentCopy,
            documentEditActions,
            documentPowersIn: () => ({ open: true, edit: false, note: false }),
            useArrivalFocus: () => ({ title: null, pending: false }),
          },
        })(list.props);
        const { loading, places } = blocks(drawn, colour);
        assert.equal(loading.props.accessible, true);
        assert.equal(loading.props.accessibilityLabel, list.label);
        assert.deepEqual(loading.props.accessibilityState, { busy: true });
        const shared = stage(
          "asset-types/ui.tsx",
          "SkeletonRows",
          look,
        )({ flush: true, rows: 3, label: list.label });
        assert.ok(places.length >= 9, "three rows of a mark and two lines");
        assert.deepEqual(places, blocks(shared, colour).places);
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
