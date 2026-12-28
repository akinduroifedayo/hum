import assert from "node:assert/strict";
import {
  parseAgentProposalAnswer,
  parseAgentWrittenAnswer,
  parseWorkOrderDetail,
} from "@hum/session";

/** An answer as it came, and the call it answers. */
export interface Answer {
  from: string;
  status: number;
  body: unknown;
}
type Body = Pick<Answer, "body"> & { from?: string };

export function objectOf(
  value: unknown,
  from = "an answer",
): Record<string, unknown> {
  assert.ok(
    typeof value === "object" && value !== null,
    `${from}: no object in ${JSON.stringify(value)}`,
  );
  return { ...value };
}

export const errorOf = ({ from, body }: Body) => objectOf(body, from).error;

/** Reads an answer with its route's own parser; one it can't read fails by name. */
export function read<T>(
  { from, body }: Answer,
  parse: (body: unknown) => T | null,
): T {
  const unread = (why: string) => `${from}: ${why} in ${JSON.stringify(body)}`;
  let parsed: T | null;
  try {
    parsed = parse(body);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(unread(why), { cause });
  }
  assert.ok(parsed !== null, unread("not what the route answers"));
  return parsed;
}

export const proposalIn = (answer: Answer): string =>
  read(answer, parseAgentProposalAnswer).proposal.id;

export const commentIn = (answer: Answer): string =>
  read(
    answer,
    (body) => parseAgentWrittenAnswer(body).written.comment?.id ?? null,
  );

export const workOrderIn = (answer: Answer): string =>
  read(answer, parseWorkOrderDetail).work_order.id;

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The error a refused call named. Fails the test when the body isn't a refusal. */
export function refusalOf(body: unknown): string {
  assert.ok(
    isObject(body) && typeof body.error === "string",
    `not a refusal: ${JSON.stringify(body)}`,
  );
  return body.error;
}
