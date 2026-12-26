import type { DocumentFile } from "@hum/session";
import type { PDFDocumentProxy, PDFWorker, RenderTask } from "pdfjs-dist";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { openForApproval } from "../approval-pdf.ts";
import { decodersFolder } from "../approval-pdf-assets.ts";
import { fetchApprovalFile, fetchImportedText } from "../documents-api.ts";
import { words } from "../documents-copy.ts";

/**
 * A safety procedure's image for the person approving it. A browser shows
 * what it can of an image cut short and still calls it loaded, so the whole
 * file is fetched and decoded first, and those same bytes are what shows.
 */
export function ApprovalImage({
  file,
  src,
  zoom,
  onDrawn,
  onFailed,
}: {
  file: DocumentFile;
  src: string;
  zoom: number | "fit";
  onDrawn: (digest: string) => void;
  onFailed: () => void;
}) {
  const [decoded, setDecoded] = useState<{
    url: string;
    digest: string;
  } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    let url: string | null = null;
    const open = async () => {
      const { blob, digest } = await fetchApprovalFile(
        src,
        file.byte_size,
        file.part_size,
        request.signal,
      );
      (await createImageBitmap(blob)).close();
      if (request.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setDecoded({ url, digest });
    };
    open().catch(() => {
      if (!request.signal.aborted) onFailed();
    });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, file.byte_size, file.part_size, onFailed]);

  if (!decoded) return null;
  return (
    <img
      className={zoom === "fit" ? "doc-image doc-image--fit" : "doc-image"}
      style={zoom === "fit" ? undefined : { width: `${zoom}%` }}
      src={decoded.url}
      alt={file.file_name}
      onLoad={() => onDrawn(decoded.digest)}
      onError={onFailed}
    />
  );
}

/**
 * Text and nothing else. Returned bare, it gets no reworded copy for screen
 * readers from Hum's JSX runtime (`jsx/spoken.ts`). A browser draws no line
 * break for a carriage return on its own, so one is added after it.
 */
export function Verbatim({ text }: { text: string }): ReactNode {
  return text
    .split(/(?<=\r)(?!\n)/)
    .flatMap((line, index) => (index ? [<br key={index} />, line] : [line]));
}

/**
 * A PM's imported safety text, word for word: never read as markup, and not
 * for a browser to translate.
 */
export function ImportedText({
  file,
  src,
  zoom,
  onDrawn,
  onFailed,
}: {
  file: DocumentFile;
  src: string;
  zoom: number | "fit";
  onDrawn: (digest: string) => void;
  onFailed: () => void;
}) {
  const [opened, setOpened] = useState<{
    text: string;
    digest: string;
  } | null>(null);

  const { byte_size, part_size, digest } = file;
  useEffect(() => {
    const request = new AbortController();
    fetchImportedText({ byte_size, part_size, digest }, src, request.signal)
      .then((next) => {
        if (!request.signal.aborted) setOpened(next);
      })
      .catch(() => {
        if (!request.signal.aborted) onFailed();
      });
    return () => request.abort();
  }, [src, byte_size, part_size, digest, onFailed]);

  useEffect(() => {
    if (opened) onDrawn(opened.digest);
  }, [opened, onDrawn]);

  if (!opened) return null;
  return (
    <div
      className="doc-text-page"
      translate="no"
      style={{ fontSize: `${zoom === "fit" ? 100 : zoom}%` }}
    >
      <Verbatim text={opened.text} />
    </div>
  );
}

interface PageSize {
  width: number;
  height: number;
}

const CANVAS_PX_PER_CSS_PX = 2;

/**
 * A safety procedure's PDF for the person approving it, drawn by pdf.js so
 * Hum knows what reached the screen. The whole file is fetched and every
 * page read before anything shows (`openForApproval`); each page then draws
 * when it comes on screen and lets go of its canvas when it leaves.
 * `onDrawn` fires when the first page is drawn, `onFailed` when the file
 * can't be read or any page can't be drawn.
 */
export function ApprovalPdf({
  file,
  src,
  zoom,
  onDrawn,
  onFailed,
}: {
  file: DocumentFile;
  src: string;
  zoom: number | "fit";
  onDrawn: (digest: string) => void;
  onFailed: () => void;
}) {
  const [opened, setOpened] = useState<{
    pdf: PDFDocumentProxy;
    sizes: PageSize[];
    digest: string;
  } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    let held: PDFDocumentProxy | null = null;
    let port: Worker | null = null;
    let worker: PDFWorker | null = null;
    const open = async () => {
      const [{ bytes, digest }, pdfjs] = await Promise.all([
        fetchApprovalFile(src, file.byte_size, file.part_size, request.signal),
        import("pdfjs-dist/legacy/build/pdf.mjs"),
      ]);
      if (request.signal.aborted) return;
      port = new Worker(
        new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url),
        { type: "module" },
      );
      port.onerror = port.onmessageerror = () => {
        if (!request.signal.aborted) onFailed();
      };
      worker = pdfjs.PDFWorker.create({ port });
      const wasmUrl = new URL(
        import.meta.env.BASE_URL + decodersFolder(pdfjs.version),
        document.baseURI,
      ).href;
      const pdf = await openForApproval(pdfjs, bytes, { worker, wasmUrl });
      held = pdf;
      if (request.signal.aborted) return void pdf.loadingTask.destroy();
      const sizes: PageSize[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        sizes.push({ width, height });
      }
      if (!request.signal.aborted) setOpened({ pdf, sizes, digest });
    };
    open().catch(() => {
      if (!request.signal.aborted) onFailed();
    });
    return () => {
      request.abort();
      const stopWorker = () => {
        worker?.destroy();
        port?.terminate();
      };
      if (held) void held.loadingTask.destroy().finally(stopWorker);
      else stopWorker();
    };
  }, [src, file.byte_size, file.part_size, onFailed]);

  if (!opened) return null;
  return (
    <div
      className="doc-pages"
      style={{ width: `${zoom === "fit" ? 100 : zoom}%` }}
    >
      {opened.sizes.map((size, index) => (
        <Page
          key={index}
          pdf={opened.pdf}
          number={index + 1}
          size={size}
          label={words.pageOf(index + 1, opened.sizes.length)}
          onDrawn={index === 0 ? onDrawn : null}
          digest={opened.digest}
          onFailed={onFailed}
        />
      ))}
    </div>
  );
}

function Page({
  pdf,
  number,
  size,
  label,
  digest,
  onDrawn,
  onFailed,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  size: PageSize;
  label: string;
  digest: string;
  onDrawn: ((digest: string) => void) | null;
  onFailed: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [onScreen, setOnScreen] = useState(number === 1);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const watcher = new IntersectionObserver(([entry]) =>
      setOnScreen(entry?.isIntersecting ?? false),
    );
    watcher.observe(canvas);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!onScreen || !canvas) return;
    let live = true;
    let task: RenderTask | null = null;
    const draw = async () => {
      const page = await pdf.getPage(number);
      if (!live) return;
      const viewport = page.getViewport({
        scale: (canvas.clientWidth * CANVAS_PX_PER_CSS_PX) / size.width,
      });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      task = page.render({ canvas, viewport });
      await task.promise;
      if (live) onDrawn?.(digest);
    };
    draw().catch(() => {
      if (live) onFailed();
    });
    return () => {
      live = false;
      task?.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [onScreen, pdf, number, size.width, digest, onDrawn, onFailed]);

  return (
    <canvas
      ref={ref}
      className="doc-pdf-page"
      role="img"
      aria-label={label}
      style={{ aspectRatio: `${size.width} / ${size.height}` }}
    />
  );
}
