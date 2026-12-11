import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  approvalAssetsProblem,
  DECODER_FILES,
  decodersFolder,
} from "./src/approval-pdf-assets.ts";

const serverPort = process.env.HUM_SERVER_PORT ?? "4000";
const webPort = Number(process.env.PORT ?? process.env.HUM_WEB_PORT ?? 5173);

/**
 * Ships pdf.js's JBIG2 and JPEG 2000 decoders in Hum's own assets, where
 * the approver's viewer loads them from (`wasmUrl`), serves them at the
 * same paths in development, and fails a build whose files wouldn't open a
 * PDF for approval from a plain static host.
 */
function approvalPdfAssets(): Plugin {
  const pdfjs = dirname(
    createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
  );
  const { version } = JSON.parse(
    readFileSync(join(pdfjs, "package.json"), "utf8"),
  );
  const folder = decodersFolder(version);
  const decoder = (name: string) => readFileSync(join(pdfjs, "wasm", name));
  return {
    name: "hum-approval-pdf-assets",
    configureServer(server) {
      server.middlewares.use(`/${folder}`, (request, response, next) => {
        const name = DECODER_FILES.find((file) => request.url === `/${file}`);
        if (!name) return next();
        response.setHeader(
          "Content-Type",
          name.endsWith(".js") ? "text/javascript" : "application/wasm",
        );
        response.end(decoder(name));
      });
    },
    generateBundle() {
      for (const name of DECODER_FILES)
        this.emitFile({
          type: "asset",
          fileName: `${folder}${name}`,
          source: decoder(name),
        });
      const notices = ["JBIG2", "OPENJPEG", "QCMS"].flatMap((codec) =>
        [`LICENSE_${codec}`, `LICENSE_PDFJS_${codec}`].map((name) =>
          decoder(name).toString("utf8"),
        ),
      );
      this.emitFile({
        type: "asset",
        fileName: `${folder}LICENSES.txt`,
        source: notices.join("\n"),
      });
    },
    writeBundle({ dir }) {
      if (!dir) return;
      const files = readdirSync(dir, { recursive: true, encoding: "utf8" });
      const problem = approvalAssetsProblem(
        files.map((file) => file.replaceAll("\\", "/")),
        version,
      );
      if (problem) this.error(problem);
    },
  };
}

// The copied-parts proof page (#881) is a development-only entry: the dev
// server serves `ui-proof.html` itself, and a production build takes it as an
// input only with HUM_UI_PROOF=1, so shipped builds keep `index.html` alone.
const page = (name: string) =>
  fileURLToPath(new URL(`./${name}.html`, import.meta.url));

export default defineConfig({
  // Hum's JSX runtime gives every ·-joined line its screen-reader text (#547).
  plugins: [
    react({ jsxImportSource: "@hum/web-jsx" }),
    tailwindcss(),
    approvalPdfAssets(),
  ],
  resolve: {
    alias: {
      "@hum/web-jsx": fileURLToPath(new URL("./src/jsx", import.meta.url)),
      "@/": fileURLToPath(new URL("./src/ui/", import.meta.url)),
    },
  },
  build:
    process.env.HUM_UI_PROOF === "1"
      ? {
          rolldownOptions: {
            input: { index: page("index"), "ui-proof": page("ui-proof") },
          },
        }
      : {},
  worker: { format: "es" },
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      "/api": `http://127.0.0.1:${serverPort}`,
    },
  },
});
