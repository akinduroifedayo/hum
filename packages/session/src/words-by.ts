import { t } from "@hum/i18n/session";
import type { AgentKind } from "./agents.ts";
import { auditSourceName } from "./code-words.ts";
import { isObject } from "./parse.ts";

/**
 * The agent or integration whose words a text still is, sent beside that
 * text and absent for a person's (DESIGN.md, *Never a person's words*).
 * Never who confirmed them, so anyone who may read the text may read this.
 */
export interface WordsBy {
  agent_name: string;
  kind: AgentKind;
}

/** Beside any title a program may have worded. Older servers send none. */
export interface TitleBy {
  title_by?: WordsBy;
}

/** Beside a record's name, when that is a title or a request's words. */
export interface NameBy {
  name_by?: WordsBy;
}

/** Whose words these are, or undefined when absent or off-shape. */
export function wordsByOf(value: unknown): WordsBy | undefined {
  return isObject(value) &&
    typeof value.agent_name === "string" &&
    (value.kind === "agent" || value.kind === "integration")
    ? { agent_name: value.agent_name, kind: value.kind }
    : undefined;
}

/** The mark beside a parsed row's title; nothing for a person's words. */
export function titleByOf(row: Record<string, unknown>): TitleBy {
  const by = wordsByOf(row.title_by);
  return by ? { title_by: by } : {};
}

/** The mark beside a parsed record's name; nothing for a person's words. */
export function nameByOf(row: Record<string, unknown>): NameBy {
  const by = wordsByOf(row.name_by);
  return by ? { name_by: by } : {};
}

const kindName = ({ kind }: WordsBy): string =>
  auditSourceName(kind === "integration" ? "Integration" : "Agent"); // i18n-ignore: audit source codes

/** `by Integration`: read out before the name where only a glyph shows the kind. */
export const wordsByKind = (by: WordsBy): string =>
  t("session.wordsBy.kind", { kind: kindName(by) });

/** `by Integration Line Watch`, for plain text. */
export const wordsByText = (by: WordsBy): string =>
  t("session.wordsBy.line", {
    kind: kindName(by),
    name: by.agent_name,
  });

/**
 * The words with their program named after them, for plain text: a push, an
 * email, a CSV cell, a label. A person's words come back unchanged. `max`
 * cuts the words, never the name.
 */
export function creditedWords(
  words: string,
  by: WordsBy | undefined,
  max = Number.POSITIVE_INFINITY,
): string {
  const tail = by ? ` · ${wordsByText(by)}` : "";
  const room = Math.max(max - tail.length, 1);
  return words.length <= room
    ? words + tail
    : `${words.slice(0, room - 1)}…${tail}`;
}
