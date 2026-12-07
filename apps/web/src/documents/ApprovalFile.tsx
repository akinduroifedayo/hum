import type { DocumentFile } from "@hum/session";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { humFetch } from "../api-call.ts";
import { openForApproval } from "../approval-pdf.ts";
import { words } from "../documents-copy.ts";

async function pdfJs() {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

async function wholeFile(
  src: string,
  byteSize: number,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await humFetch(src, { signal });
  if (!response.ok) throw new Error("The file didn't arrive");
  const blob = await response.blob();
  if (blob.size !== byteSize) throw new Error("The file arrived incomplete");
  return blob;
}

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
  onDrawn: () => void;
  onFailed: () => void;
}) {
  const [decoded, setDecoded] = useState<string | null>(null);

  useEffect(() => {
    const request = new AbortController();
    let url: string | null = null;
    const open = async () => {
      const blob = await wholeFile(src, file.byte_size, request.signal);
      (await createImageBitmap(blob)).close();
      if (request.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setDecoded(url);
    };
    open().catch(() => {
      if (!request.signal.aborted) onFailed();
    });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, file.byte_size, onFailed]);

  if (!decoded) return null;
  return (
    <img
      className={zoom === "fit" ? "doc-image doc-image--fit" : "doc-image"}
      style={zoom === "fit" ? undefined : { width: `${zoom}%` }}
      src={decoded}
      alt={file.file_name}
      onLoad={onDrawn}
      onError={onFailed}
    />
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
  onDrawn: () => void;
  onFailed: () => void;
}) {
  const [opened, setOpened] = useState<{
    pdf: PDFDocumentProxy;
    sizes: PageSize[];
  } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    let held: PDFDocumentProxy | null = null;
    const open = async () => {
      const blob = await wholeFile(src, file.byte_size, request.signal);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const pdf = await openForApproval(await pdfJs(), bytes);
      held = pdf;
      if (request.signal.aborted) return void pdf.loadingTask.destroy();
      const sizes: PageSize[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        sizes.push({ width, height });
      }
      if (!request.signal.aborted) setOpened({ pdf, sizes });
    };
    open().catch(() => {
      if (!request.signal.aborted) onFailed();
    });
    return () => {
      request.abort();
      void held?.loadingTask.destroy();
    };
  }, [src, file.byte_size, onFailed]);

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
  onDrawn,
  onFailed,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  size: PageSize;
  label: string;
  onDrawn: (() => void) | null;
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
      if (live) onDrawn?.();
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
  }, [onScreen, pdf, number, size.width, onDrawn, onFailed]);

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
