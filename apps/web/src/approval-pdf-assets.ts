/**
 * What the web build ships so an approver's PDF opens from a plain static
 * host (#173): pdf.js's worker as a `.js` file, and its JBIG2 and JPEG 2000
 * decoders in one folder that `wasmUrl` names. A host that doesn't know
 * `.mjs` won't serve it as JavaScript, so nothing ships under that name.
 */

export const DECODER_FILES = [
  "jbig2.wasm",
  "jbig2_nowasm_fallback.js",
  "openjpeg.wasm",
  "openjpeg_nowasm_fallback.js",
  "qcms_bg.wasm",
] as const;

/** The decoders' folder in the build, named for the pdf.js version they belong to. */
// i18n-ignore: build asset path
export const decodersFolder = (version: string) => `assets/pdfjs-${version}/`;

/** What a build's files lack for approving a PDF, said so the fix is clear, or null. */
export function approvalAssetsProblem(
  files: readonly string[],
  version: string,
): string | null {
  const missing = DECODER_FILES.map(
    (name) => `${decodersFolder(version)}${name}`,
  ).filter((file) => !files.includes(file));
  if (missing.length > 0)
    // i18n-ignore: Vite build diagnostic
    return `The build lacks pdf.js decoders (${missing.join(", ")}). The approvalPdfAssets plugin in vite.config.ts copies them from pdfjs-dist/wasm.`;
  const mjs = files.filter(
    (file) =>
      file.endsWith(".mjs") &&
      (file.startsWith(decodersFolder(version)) ||
        /(^|\/)pdf\.worker[^/]*$/.test(file)),
  );
  if (mjs.length > 0)
    // i18n-ignore: Vite build diagnostic
    return `The approval viewer shipped module assets with the wrong extension: ${mjs.join(", ")}.`;
  if (!files.some((file) => /(^|\/)pdf\.worker[^/]*\.js$/.test(file)))
    // i18n-ignore: Vite build diagnostic
    return "The build lacks the approval viewer's bundled pdf.js worker (.js).";
  return null;
}
