import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const readModule = async (name) =>
  (
    await readFile(
      require.resolve(`pdfjs-dist/legacy/build/${name}.min.mjs`),
      "utf8",
    )
  ).replaceAll(/<\/script/gi, "<\\/script");
const readDecoder = async (name) =>
  (await readFile(require.resolve(`pdfjs-dist/wasm/${name}`))).toString(
    "base64",
  );

const worker = await readModule("pdf.worker");
const library = await readModule("pdf");
const decoders = JSON.stringify({
  "jbig2.wasm": await readDecoder("jbig2.wasm"),
  "openjpeg.wasm": await readDecoder("openjpeg.wasm"),
  licenses: await Promise.all(
    [
      "LICENSE_JBIG2",
      "LICENSE_PDFJS_JBIG2",
      "LICENSE_OPENJPEG",
      "LICENSE_PDFJS_OPENJPEG",
    ].map((name) =>
      readFile(require.resolve(`pdfjs-dist/wasm/${name}`), "utf8"),
    ),
  ),
});
const page = await readFile(
  new URL("./document-viewer.html", import.meta.url),
  "utf8",
);
// Writes the phone's asset, or the file named on the command line (the
// test that checks the asset is current).
await writeFile(
  process.argv[2] ??
    fileURLToPath(new URL("../src/documents/pdf-viewer.html", import.meta.url)),
  page.replace(
    "<!-- PDF.JS -->",
    () =>
      `<script type="application/json" id="decoders">${decoders}</script>\n<script type="module">${worker}</script>\n<script type="module">${library}</script>`,
  ),
);
