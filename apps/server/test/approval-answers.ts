import assert from "node:assert/strict";
import {
  type ApprovalItem,
  type AuditPage,
  parseApprovalItem,
  parseWorkOrderDetail,
  type WorkOrderDetail,
} from "@hum/session";
import type { Receipt } from "@hum/sync";
// The web client's own reader: its current file needs browser types this package has none of.
import { parseAuditPage } from "./audit-clients-82f440b6b/web.ts";

/** Reads an answer with its real parser; `what` names the answer when it can't be read. */
export function read<T>(
  what: string,
  body: unknown,
  parse: (body: unknown) => T | null,
): T {
  let found: T | null = null;
  let why: unknown = "it reads as nothing";
  try {
    found = parse(body);
  } catch (problem) {
    why = problem;
  }
  if (found === null)
    assert.fail(`${what} can't be read (${why}): ${JSON.stringify(body)}`);
  return found;
}

/** An answer, or a part of one, as named fields still unread. */
export const fieldsIn = (
  what: string,
  body: unknown,
): Record<string, unknown> => {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    assert.fail(`${what} isn't an object: ${JSON.stringify(body)}`);
  return { ...body };
};

export const detailIn = (what: string, body: unknown): WorkOrderDetail =>
  read(what, body, parseWorkOrderDetail);
export const itemIn = (what: string, body: unknown): ApprovalItem =>
  read(what, body, parseApprovalItem);
export const auditIn = (what: string, body: unknown): AuditPage =>
  read(what, body, parseAuditPage);

/** The error an answer carries, or the problem of an `invalid` one; null for none. */
export function errorIn(what: string, body: unknown): string | null {
  const { error, problem } = fieldsIn(what, body);
  const said = problem ?? error ?? null;
  if (said !== null && typeof said !== "string")
    assert.fail(`${what} has no readable error: ${JSON.stringify(body)}`);
  return said;
}

/** One named field of an answer, unread. */
export function fieldIn(what: string, body: unknown, name: string): unknown {
  const fields = fieldsIn(what, body);
  if (!(name in fields))
    assert.fail(`${what} has no ${name}: ${JSON.stringify(body)}`);
  return fields[name];
}

/** The receipts of a push answer, checked as far as these tests read them. */
export function receiptsIn(
  what: string,
  body: unknown,
): { outcome: Receipt["outcome"]; detail: string | null }[] {
  const receipts = fieldIn(what, body, "receipts");
  if (!Array.isArray(receipts)) assert.fail(`${what}: receipts isn't a list`);
  const outcomes: readonly Receipt["outcome"][] = [
    "applied",
    "merged",
    "conflict",
    "late",
    "refused",
  ];
  return receipts.map((receipt: unknown) => {
    const { outcome: said, detail } = fieldsIn(`${what}: a receipt`, receipt);
    const outcome = outcomes.find((known) => known === said);
    if (!outcome || (detail !== undefined && typeof detail !== "string"))
      assert.fail(`${what}: bad receipt ${JSON.stringify(receipt)}`);
    return { outcome, detail: detail ?? null };
  });
}
