import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const readModule = async (name) =>
  (
    await readFile(
      require.resolve(`pdfjs-dist/legacy/build/${name}.min.mjs`),
      "utf8",
    )
  ).replaceAll(/<\/script/gi, "<\\/script");

const worker = await readModule("pdf.worker");
const library = await readModule("pdf");
const page = await readFile(
  new URL("./document-viewer.html", import.meta.url),
  "utf8",
);
await writeFile(
  new URL("../src/documents/pdf-viewer.html", import.meta.url),
  page.replace(
    "<!-- PDF.JS -->",
    () =>
      `<script type="module">${worker}</script>\n<script type="module">${library}</script>`,
  ),
);
