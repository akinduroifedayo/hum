import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const designMd = readFileSync(
  new URL("../../../DESIGN.md", import.meta.url),
  "utf8",
);

/** Words DESIGN.md and GLOSSARY.md keep out of the product. */
const banned = [
  "Equipment",
  "Job",
  "ticket",
  "task",
  "Blocked",
  "Gated",
  "Supplier",
  "Requisition",
  "BOM",
  "Labor",
  "Tech",
  "Owner",
  "stockroom",
  "warehouse",
];

export function assertNoBannedTerms(texts: readonly string[]): void {
  for (const text of texts) {
    for (const term of banned) {
      assert.doesNotMatch(
        text,
        new RegExp(`\\b${term}s?\\b`, "i"),
        `"${text}" uses "${term}"`,
      );
    }
  }
}
