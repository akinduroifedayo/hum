import { t } from "@hum/i18n/mobile";
import { type DocumentFile, documentViewOf } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { Asset } from "expo-asset";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { newDeviceId } from "../auth/device-id.ts";
import { HumText, useShell } from "../shell/ui";
import type { DocumentsApi } from "./api.ts";
import { documentCopy as copy } from "./model.ts";
import {
  DocumentAction,
  DocumentMeta,
  DocumentProblem,
  documentStyles,
} from "./ui";

const pdfAsset: number = require("./pdf-viewer.html");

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
}: {
  api: DocumentsApi;
  file: DocumentFile;
  online: boolean;
  /** This version's whole copy on the phone, opened with no signal. */
  local?: string | null;
}) {
  const { colors, platform } = useShell();
  const view = documentViewOf(file.mime_type);
  const web = useRef<WebView<object>>(null);
  const [preview, setPreview] = useState<{ uri: string; root: string } | null>(
    null,
  );
  const [pages, setPages] = useState<{ page: number; pages: number } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const [reset, setReset] = useState(0);
  const [error, setError] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const reachable = online || local !== null;

  useEffect(() => {
    if (!reachable || view === "download") return;
    const abort = new AbortController();
    const directory = folder();
    const source = local === null ? api.content(file.id) : null;
    setPreview(null);
    setPages(null);
    setError(false);
    setLoaded(false);

    async function open() {
      if (!source && local === null) throw new Error("Connection needed");
      directory.create();
      const suffix = file.mime_type.split("/")[1];
      const filename = view === "image" ? `source.${suffix}` : "source.pdf";
      const data = new File(directory, filename);
      if (local !== null) new File(local).copy(data);
      else if (source)
        await fetchFile(source, data, file.byte_size, abort.signal);
      let uri = data.uri;
      if (view === "pdf") {
        const asset = await Asset.fromModule(pdfAsset).downloadAsync();
        if (!asset.localUri) throw new Error("PDF renderer unavailable");
        const html = new File(directory, "preview.html");
        new File(asset.localUri).copy(html);
        uri = html.uri;
      } else if (view === "image") {
        const html = new File(directory, "preview.html");
        html.create();
        html.write(`<!doctype html><html lang="en">
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src file:">
          <style>body{margin:0;background:${colors.surfaceSubtle}}img{display:block;width:100%;height:auto}</style>
          <img alt="${t("mobile.documents.DocumentViewer.imageAlt").replace(/"/g, "&quot;")}">
          <script>
            const image = document.querySelector('img');
            const report = (state) => window.ReactNativeWebView.postMessage(JSON.stringify(state));
            image.onload = () => report({ image: true });
            image.onerror = () => report({ error: true });
            image.src = "./${filename}";
          </script>
          </html>`);
        uri = html.uri;
      }
      if (!abort.signal.aborted) setPreview({ uri, root: directory.uri });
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
    attempt,
    colors.surfaceSubtle,
    file.byte_size,
    file.id,
    file.mime_type,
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
      if (local !== null) new File(local).copy(output);
      else if (source) await fetchFile(source, output, file.byte_size);
      await Sharing.shareAsync(output.uri, {
        mimeType: file.mime_type,
        dialogTitle: copy.download,
      });
    } catch {
      setDownloadError(true);
    } finally {
      clear(directory);
      setSharing(false);
    }
  }

  function zoom(amount: number) {
    if (view === "pdf") {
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
    <DocumentAction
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
            <DocumentAction
              label={t("mobile.documents.DocumentViewer.DocumentViewer.label")}
              onPress={() => zoom(-0.5)}
              disabled={!loaded || error}
            />
            <DocumentAction
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.2",
              )}
              onPress={() => zoom(0.5)}
              disabled={!loaded || error}
            />
            <DocumentAction
              label={t(
                "mobile.documents.DocumentViewer.DocumentViewer.label.3",
              )}
              onPress={() => zoom(0)}
              disabled={!loaded || error}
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
          style={[
            styles.preview,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          {preview ? (
            <WebView<object>
              key={reset}
              ref={web}
              accessibilityLabel={
                view === "image"
                  ? t(
                      "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel",
                    )
                  : t(
                      "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.2",
                    )
              }
              source={{ uri: preview.uri }}
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={(request) =>
                request.url === preview.uri
              }
              allowFileAccess={platform === "android"}
              allowFileAccessFromFileURLs={view === "pdf"}
              allowUniversalAccessFromFileURLs={false}
              allowingReadAccessToURL={preview.root}
              setBuiltInZoomControls
              setDisplayZoomControls={false}
              nestedScrollEnabled
              onError={() => setError(true)}
              onMessage={({ nativeEvent }) => {
                try {
                  const state = JSON.parse(nativeEvent.data);
                  if (state.error) setError(true);
                  if (state.image === true) setLoaded(true);
                  if (
                    Number.isInteger(state.page) &&
                    Number.isInteger(state.pages)
                  ) {
                    setPages({ page: state.page, pages: state.pages });
                    setLoaded(true);
                  }
                } catch {
                  setError(true);
                }
              }}
              style={{ backgroundColor: colors.surfaceSubtle }}
            />
          ) : null}
          {!loaded ? (
            <View pointerEvents="none" style={styles.loading}>
              <ActivityIndicator
                accessibilityLabel={t(
                  "mobile.documents.DocumentViewer.DocumentViewer.accessibilityLabel.3",
                )}
                color={colors.textSecondary}
              />
            </View>
          ) : null}
        </View>
      )}
      {pages ? (
        <View style={documentStyles.stack}>
          <DocumentMeta type="meta" color={colors.textSecondary}>
            {t("mobile.documents.DocumentViewer.DocumentViewer.2", {
              page: pages.page,
              pages: pages.pages,
            })}
          </DocumentMeta>
          {pages.pages > 1 ? (
            <View style={documentStyles.actions}>
              <DocumentAction
                label={t(
                  "mobile.documents.DocumentViewer.DocumentViewer.label.4",
                )}
                disabled={pages.page <= 1}
                onPress={() =>
                  web.current?.injectJavaScript("window.humPage(-1);true;")
                }
              />
              <DocumentAction
                label={t(
                  "mobile.documents.DocumentViewer.DocumentViewer.label.5",
                )}
                disabled={pages.page >= pages.pages}
                onPress={() =>
                  web.current?.injectJavaScript("window.humPage(1);true;")
                }
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: {
    height: 340,
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
});
