import { type HumColors, spacing } from "@hum/tokens";

export const importedTextURL = "about:blank";

/** A self-contained document. Only the text node contains file data. */
export function importedTextDocument(
  text: string,
  colors: Pick<HumColors, "surface" | "textPrimary">,
  textSize: number,
) {
  const escaped = text
    .replace(/\r\n?/g, "\n")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return {
    baseUrl: importedTextURL,
    html: `<!doctype html>
<html translate="no">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google" content="notranslate">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<style>
:root { -webkit-text-size-adjust: none; text-size-adjust: none; }
body {
  margin: 0;
  padding: ${spacing.md}px;
  color: ${colors.textPrimary};
  background: ${colors.surface};
}
main {
  font: ${textSize}px/1.45 monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 8;
  unicode-bidi: plaintext;
  -webkit-user-select: text;
  user-select: text;
}
</style>
</head>
<body><main>${escaped}</main></body>
</html>`,
  };
}
