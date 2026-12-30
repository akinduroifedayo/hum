import { t } from "@hum/i18n/mobile";
import {
  type DocumentFile,
  fileViewOf,
  importedTextOf,
  spokenText,
} from "@hum/session";
import { nativeTextStyle, phoneSizes, radius, spacing } from "@hum/tokens";
import { Asset } from "expo-asset";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { newDeviceId } from "../auth/device-id.ts";
import { ActionButton } from "../shell/action-button";
import { inSystemWindow } from "../shell/system-window.ts";
import { HumText, useShell } from "../shell/ui";
import { fileDigest } from "../work-orders/media.ts";
import { readPart } from "../work-orders/media-files.ts";
import type { DocumentsApi } from "./api.ts";
import {
  importedTextDocument,
  importedTextURL,
} from "./imported-text-document.ts";
import { documentCopy as copy, documentPreviewHeight } from "./model.ts";
import { DocumentMeta, DocumentProblem, documentStyles } from "./ui";
import { type RenderedCopy, shownCopy } from "./work-order-documents.ts";

const pdfAsset: number = require("./pdf-viewer.html");

/**
 * Says a picture's or PDF's page is on screen. A frame that has loaded can
 * still be blank: on a cold start iOS paints it seconds later. The first
 * animation frame comes before its paint and the second after it.
 */
const reportShown =
  "requestAnimationFrame(()=>requestAnimationFrame(()=>window.ReactNativeWebView.postMessage(JSON.stringify({shown:true}))));";

/**
 * Says imported text is on screen, from a page whose scripts are off. WebKit
 * runs this script there but not its timers or events, nor, from WebKit 2.54,
 * its animation frames. Observers still report, so it waits for WebKit's own
 * record of painting the words, then for the two frames that put them on the
 * glass. Words made only of spaces leave no such record.
 *
 * A frame counts only with some of the words in the page's view. Until then
 * the observer keeps watching, and both frames count afresh. The second
 * threshold makes it speak again when words go from touching the view's edge
 * to being in it.
 */
const reportWordsShown = `(() => {
  const words = document.querySelector('main');
  if (!words) return;
  const afterFrames = (left) => {
    if (!left) return window.ReactNativeWebView.postMessage(JSON.stringify({ shown: true }));
    const frame = new IntersectionObserver((entries) => {
      const { isIntersecting, intersectionRect: seen } = entries[entries.length - 1];
      if (!isIntersecting || !(seen.width > 0 && seen.height > 0)) {
        left = 2;
        return;
      }
      frame.disconnect();
      afterFrames(left - 1);
    }, { threshold: [0, Number.EPSILON] });
    frame.observe(words);
  };
  if (!/\\S/.test(words.textContent)) return afterFrames(2);
  new PerformanceObserver((entries, painting) => {
    if (!entries.getEntriesByName('first-contentful-paint').length) return;
    painting.disconnect();
    afterFrames(2);
  }).observe({ type: 'paint', buffered: true });
})();true;`;

function folder() {
  return new Directory(Paths.cache, `hum-document-${newDeviceId()}`);
}

function clear(directory: Directory) {
  if (directory.exists) directory.delete();
}

async function fetchFile(
  source: NonNullable<ReturnType<DocumentsApi["content"]>>,
  destination: File,
  byteSize: number,
  signal?: AbortSignal,
) {
  await File.downloadFileAsync(source.uri, destination, {
    headers: source.headers,
    signal,
  });
  if (destination.size !== byteSize) throw new Error("Incomplete document");
}

export function DocumentViewer({
  api,
  file,
  online,
  local = null,
  approving = false,
  onShown,
}: {
  api: DocumentsApi;
  file: DocumentFile;
  online: boolean;
  /** This version's whole copy on the phone, opened with no signal. */
  local?: string | null;
  /**
   * Opened by the person who may approve it: a PDF opens only when pdf.js
   * reads every page whole, and the copy on screen is hashed for Hum to
   * check.
   */
  approving?: boolean;
  /** The approver’s rendered copy and digest, or null while it is unavailable. */
  onShown?: (copy: RenderedCopy | null) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const window = useWindowDimensions();
  const [frameWidth, setFrameWidth] = useState(0);
  const [pageRatio, setPageRatio] = useState<number | null>(null);
  const view = fileViewOf(file);
  const web = useRef<WebView<object>>(null);
  const [preview, setPreview] = useState<{
    versionId: string;
    uri: string;
    root: string;
    digest: string | null;
    text?: string;
  } | null>(null);
  const [textZoom, setTextZoom] = useState(1);
  const [pages, setPages] = useState<{ page: number; pages: number } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const [reset, setReset] = useState(0);
  const [error, setError] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  // One WebView: Fit gives a picture a new one, which starts blank again.
  const frame = preview ? `${preview.uri}:${reset}` : null;
  const [shownFrame, setShownFrame] = useState<string | null>(null);
  const loaded =
    frame !== null && shownFrame === frame && preview?.versionId === file.id;
  // A frame that was replaced can still report. Only the one on screen counts.
  const currentFrame = useRef(frame);
  currentFrame.current = frame;
  const text = preview?.text;
  const textSize =
    nativeTextStyle(platform, "body").fontSize * fontScale * textZoom;
  const textSource = useMemo(
    () =>
      text === undefined ? null : importedTextDocument(text, colors, textSize),
    [text, colors, textSize],
  );

  const reachable = online || local !== null;

  useEffect(() => {
    const copy = preview?.digest
      ? {
          versionId: preview.versionId,
          uri: preview.uri,
          digest: preview.digest,
        }
      : null;
    onShown?.(shownCopy({ reachable, loaded, error, copy }));
  }, [preview, error, loaded, onShown, reachable]);

  useEffect(() => {
    // Before the check below: a connection that returns finds nothing shown.
    setPreview(null);
    setPages(null);
    setPageRatio(null);
    setError(false);
    setShownFrame(null);
    if (!reachable || view === "download") return;
    const abort = new AbortController();
    const directory = folder();
    const source = local === null ? api.content(file.id) : null;

    async function open() {
      if (!source && local === null) throw new Error("Connection needed");
      directory.create();
      const suffix = file.mime_type.split("/")[1];
      const filename = view === "pdf" ? "source.pdf" : `source.${suffix}`;
      const data = new File(directory, filename);
      if (local !== null) await new File(local).copy(data);
      else if (source)
        await fetchFile(source, data, file.byte_size, abort.signal);
      if (view === "text") {
        const bytes = await data.bytes();
        if (bytes.length !== file.byte_size)
          throw new Error("Incomplete document");
        const digest = await fileDigest(
          data.uri,
          file.byte_size,
          file.part_size,
          async (_, at, length) => bytes.subarray(at, at + length),
        );
        if (digest !== file.digest) throw new Error("Not Hum's copy");
        const text = importedTextOf(bytes);
        if (!abort.signal.aborted)
          setPreview({
            versionId: file.id,
            uri: data.uri,
            root: directory.uri,
            // Only an approver's words wait for their paint before they count.
            digest: approving ? digest : null,
            text,
          });
        return;
      }
      const hashed = approving
        ? await fileDigest(data.uri, file.byte_size, file.part_size, readPart)
        : null;
      let uri = data.uri;
      if (view === "pdf") {
        const asset = await Asset.fromModule(pdfAsset).downloadAsync();
        if (!asset.localUri) throw new Error("PDF renderer unavailable");
        const html = new File(
          directory,
          approving ? "approve.html" : "preview.html",
        );
        await new File(asset.localUri).copy(html);
        uri = html.uri;
      } else if (view === "image") {
        const html = new File(directory, "preview.html");
        html.create();
        html.write(`<!doctype html><html lang="en">
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src file:">
          <style>body{margin:0;background:${colors.canvas}}img{display:block;width:100%;height:auto}</style>
          <img decoding="sync" alt="${t("mobile.documents.DocumentViewer.imageAlt").replace(/"/g, "&quot;")}">
          <script>
            const image = document.querySelector('img');
            const report = (state) => window.ReactNativeWebView.postMessage(JSON.stringify(state));
            image.onload = () => {
              report({ ratio: image.naturalHeight / image.naturalWidth });
              ${reportShown}
            };
            image.onerror = () => report({ error: true });
            image.src = "./${filename}";
          </script>
          </html>`);
        uri = html.uri;
      }
      if (abort.signal.aborted) return;
      setPreview({
        versionId: file.id,
        uri,
        root: directory.uri,
        digest: hashed,
      });
    }

    void open()
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      })
      .finally(() => {
        if (abort.signal.aborted) clear(directory);
      });
    return () => {
      abort.abort();
      clear(directory);
    };
  }, [
    api,
    approving,
    attempt,
    colors.canvas,
    file.byte_size,
    file.digest,
    file.id,
    file.mime_type,
    file.part_size,
    local,
    reachable,
    view,
  ]);

  useEffect(() => {
    if (!reachable || view === "download" || loaded || error) return;
    const timer = setTimeout(() => setError(true), 45_000);
    return () => clearTimeout(timer);
  }, [attempt, error, loaded, reachable, view]);

  async function download() {
    if (sharing || !reachable) return;
    setSharing(true);
    setDownloadError(false);
    const directory = folder();
    try {
      const source = local === null ? api.content(file.id) : null;
      if ((!source && local === null) || !(await Sharing.isAvailableAsync()))
        throw new Error("Download unavailable");
      const name = file.file_name
        .replace(/[\\/:*?"<>|]/g, "_")
        .split("")
        .map((char) => (char.charCodeAt(0) < 32 ? "_" : char))
        .join("")
        .replace(/^\.+$/, "document");
      directory.create();
      const output = new File(directory, name);
      if (local !== null) await new File(local).copy(output);
      else if (source) await fetchFile(source, output, file.byte_size);
      await inSystemWindow(() =>
        Sharing.shareAsync(output.uri, {
          mimeType: file.mime_type,
          dialogTitle: copy.download,
        }),
      );
    } catch {
      setDownloadError(true);
    } finally {
      clear(directory);
      setSharing(false);
    }
  }

  function frameShown() {
    if (currentFrame.current === frame) setShownFrame(frame);
  }

  function frameFailed() {
    if (currentFrame.current === frame) setError(true);
  }

  function frameSaid(data: string) {
    if (currentFrame.current !== frame) return;
    try {
      const state = JSON.parse(data);
      if (state.error) setError(true);
      if (Number.isFinite(state.ratio) && state.ratio > 0)
        setPageRatio(state.ratio);
      if (Number.isInteger(state.page) && Number.isInteger(state.pages)) {
        setPages({ page: state.page, pages: state.pages });
        // pdf.js has drawn the page, which the phone has yet to paint.
        web.current?.injectJavaScript(
          `var pageCanvas=document.querySelector('canvas');if(pageCanvas?.width){window.ReactNativeWebView.postMessage(JSON.stringify({ratio:pageCanvas.height/pageCanvas.width}));}${reportShown}true;`,
        );
      }
      if (state.shown === true) setShownFrame(frame);
    } catch {
      setError(true);
    }
  }

  function zoom(amount: number) {
    if (view === "text") {
      setTextZoom((now) =>
        amount === 0 ? 1 : Math.max(1, Math.min(4, now + amount)),
      );
    } else if (view === "pdf") {
      web.current?.injectJavaScript(`window.humZoom(${amount});true;`);
    } else if (amount === 0) {
      setReset((value) => value + 1);
    } else {
      web.current?.injectJavaScript(
        `var image=document.querySelector('img');if(image){image.style.width=Math.max(100,Math.min(400,(parseFloat(image.style.width)||100)+${amount * 100}))+'%';}true;`,
      );
    }
  }

  const downloadAction = (
    <ActionButton
      tone="secondary"
      size="list"
      label={
        sharing
          ? t(
              "mobile.documents.DocumentViewer.DocumentViewer.downloadAction.label",
            )
          : copy.download
      }
      onPress={download}
      disabled={!reachable || sharing}
    />
  );
  if (!reachable) return <DocumentProblem text={copy.connection} offline />;
  return (
    <View style={documentStyles.stack}>
      <View style={documentStyles.actions}>
        {view !== "download" ? (
          <>
            <ActionButton
              tone="secondary"
              size="list"
              label={t("mobile.documents.DocumentViewer.DocumentViewer.label")}
              onPress={() => zoom(-0.5)}
              disabled={!loaded || error}
            />
            <ActionButton
              tone="secondary"
              size="list"
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.2",
              )}
              onPress={() => zoom(0.5)}
              disabled={!loaded || error}
            />
            <ActionButton
              tone="secondary"
              size="list"
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.3",
              )}
              onPress={() => zoom(0)}
              disabled={!loaded || error}
              style={styles.fit}
            />
          </>
        ) : null}
        {downloadAction}
      </View>
      {downloadError ? (
        <DocumentProblem
          text={t("mobile.documents.DocumentViewer.DocumentViewer.text")}
          retry={download}
        />
      ) : null}
      {view === "download" ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.documents.DocumentViewer.DocumentViewer")}
        </HumText>
      ) : error ? (
        <DocumentProblem
          text={t("mobile.documents.DocumentViewer.DocumentViewer.text.2")}
          retry={() => setAttempt((value) => value + 1)}
        />
      ) : (
        <View
          onLayout={({ nativeEvent }) => {
            const width = nativeEvent.layout.width;
            if (frameWidth === width) return;
            setFrameWidth(width);
            if (frameWidth && loaded && view === "pdf")
              web.current?.injectJavaScript("window.humPage(0);true;");
          }}
          style={[
            styles.preview,
            {
              backgroundColor: view === "text" ? colors.surface : colors.canvas,
              borderColor: colors.hairline,
              height: documentPreviewHeight(
                frameWidth || window.width,
                window.height,
                fontScale,
                pageRatio,
              ),
            },
          ]}
        >
          {preview && textSource ? (
            <WebView<object>
              key={preview.uri}
              source={textSource}
              // The library hands non-whitelisted origins to the OS. Route
              // every request through our decision instead.
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={({ url }) =>
                url === importedTextURL
              }
              javaScriptEnabled={false}
              javaScriptCanOpenWindowsAutomatically={false}
              setSupportMultipleWindows={false}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              domStorageEnabled={false}
              // Android expects an array at the native boundary and its setter is a no-op.
              dataDetectorTypes={platform === "android" ? undefined : "none"}
              suppressMenuItems={["translate", "lookup", "share"]}
              setBuiltInZoomControls={false}
              // The static document already applies the shell's text scale.
              textZoom={100}
              nestedScrollEnabled
              automaticallyAdjustContentInsets={false}
              // The page's own scripts stay off. iOS still runs this one, which
              // is Hum's, for the approver. Android runs none, so its load is
              // all it can report. A reader's text never waits on a script.
              {...(platform === "ios" && approving
                ? {
                    injectedJavaScript: reportWordsShown,
                    onMessage: ({ nativeEvent }) => frameSaid(nativeEvent.data),
                  }
                : { onLoad: frameShown })}
              onError={frameFailed}
              onRenderProcessGone={frameFailed}
              onContentProcessDidTerminate={frameFailed}
              style={{ backgroundColor: colors.surface }}
            />
          ) : preview ? (
            <WebView<object>
              key={frame}
              ref={web}
              accessibilityLabel={spokenText(
                view === "image"
                  ? t(
                      "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel",
                    )
                  : t(
                      "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.2",
                    ),
              )}
              source={{ uri: preview.uri }}
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={(request) =>
                request.url === preview.uri
              }
              allowFileAccess={platform === "android"}
              allowFileAccessFromFileURLs={view === "pdf"}
              allowUniversalAccessFromFileURLs={false}
              allowingReadAccessToURL={preview.root}
              injectedJavaScript={
                view === "pdf"
                  ? `document.querySelector('canvas')?.setAttribute('aria-label', ${JSON.stringify(t("mobile.documents.DocumentViewer.pdfPage"))}); true;`
                  : undefined
              }
              setBuiltInZoomControls
              setDisplayZoomControls={false}
              nestedScrollEnabled
              onError={frameFailed}
              onRenderProcessGone={frameFailed}
              onContentProcessDidTerminate={frameFailed}
              onMessage={({ nativeEvent }) => frameSaid(nativeEvent.data)}
              style={{ backgroundColor: colors.canvas }}
            />
          ) : null}
          {!loaded ? (
            <View pointerEvents="none" style={styles.loading}>
              <ActivityIndicator
                accessibilityLabel={spokenText(
                  t(
                    "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.3",
                  ),
                )}
                color={colors.textSecondary}
              />
            </View>
          ) : null}
        </View>
      )}
      {pages && !error ? (
        <View style={styles.pager}>
          {pages.pages > 1 ? (
            <ActionButton
              tone="secondary"
              size="list"
              iconOnly
              icon="chevron-left"
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.4",
              )}
              disabled={pages.page <= 1}
              onPress={() =>
                web.current?.injectJavaScript("window.humPage(-1);true;")
              }
            />
          ) : null}
          <View style={styles.pageNumber}>
            <DocumentMeta accessibilityLiveRegion="polite">
              {t("mobile.documents.DocumentViewer.DocumentViewer.2", {
                page: pages.page,
                pages: pages.pages,
              })}
            </DocumentMeta>
          </View>
          {pages.pages > 1 ? (
            <ActionButton
              tone="secondary"
              size="list"
              iconOnly
              icon="chevron-right"
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.5",
              )}
              disabled={pages.page >= pages.pages}
              onPress={() =>
                web.current?.injectJavaScript("window.humPage(1);true;")
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pager: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pageNumber: { flex: 1, alignItems: "center" },
  // One short word, as wide as it is high so it can be tapped.
  fit: { minWidth: phoneSizes.check.buttonHeight },
  preview: {
    borderRadius: radius.action,
    overflow: "hidden",
    borderWidth: 1,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
});
