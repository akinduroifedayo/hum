import { isDeepStrictEqual } from "node:util";
import { emailProblem, type ImportOrigin, normaliseEmail } from "@hum/session";

/** One occurrence after mapping and splitting a multi-person cell. */
export interface PersonMention extends Omit<ImportOrigin, "field"> {
  source_id: string | null;
  field: "person" | "assigned_to" | "completed_by";
  name: string;
  email: string | null;
}

export interface SitePerson {
  id: string;
  name: string;
  email: string | null;
}

export interface PersonPreview {
  name: string;
  email: string | null;
  mentions: PersonMention[];
  action: "new" | "no_change" | "ambiguous" | "invalid" | "unavailable";
  existing: string | null;
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function bySource(a: PersonMention, b: PersonMention) {
  return (
    Number(b.field === "person") - Number(a.field === "person") ||
    compare(a.source, b.source) ||
    a.row - b.row ||
    compare(a.field, b.field) ||
    (a.index ?? 0) - (b.index ?? 0) ||
    compare(a.source_id ?? "", b.source_id ?? "") ||
    compare(a.name, b.name) ||
    compare(a.email ?? "", b.email ?? "")
  );
}

function ordered(groups: PersonPreview[]) {
  return groups.sort(({ mentions: [a] }, { mentions: [b] }) =>
    a && b ? bySource(a, b) : 0,
  );
}

/** Only site-visible people supply names. Other reserved emails cannot supply an identity. */
export function previewPeople(
  input: readonly PersonMention[],
  site: readonly SitePerson[],
  reservedEmails: readonly string[] = [],
): PersonPreview[] {
  // A null entry means two identities share this spelling.
  const names = new Map<string, PersonPreview | null>();
  const emails = new Map<string, PersonPreview>();
  const output = new Set<PersonPreview>();
  function index(name: string, group: PersonPreview) {
    if (!name) return;
    const prior = names.get(name);
    names.set(name, prior === undefined || prior === group ? group : null);
  }
  function group(
    action: PersonPreview["action"],
    existing: string | null = null,
  ): PersonPreview {
    return { action, existing, name: "", email: null, mentions: [] };
  }
  for (const p of site) {
    const match = group("no_change", p.id);
    index(p.name.trim(), match);
    if (p.email) {
      const email = normaliseEmail(p.email);
      emails.set(email, emails.has(email) ? group("unavailable") : match);
    }
  }
  for (const email of reservedEmails)
    emails.set(normaliseEmail(email), group("unavailable"));

  function attach(match: PersonPreview, row: PersonMention) {
    match.mentions.push(row);
    match.email ||= row.email;
    output.add(match);
  }

  // Resolve every address before considering a spelling, including aliases from later files.
  const withoutEmail: PersonMention[] = [];
  for (const {
    source,
    row,
    source_id,
    field,
    index: at,
    name,
    email,
  } of input) {
    const mention = {
      source,
      row,
      source_id,
      field,
      ...(at !== undefined && { index: at }),
      name: name.trim(),
      email: normaliseEmail(email ?? "") || null,
    };
    if (!mention.email) {
      if (mention.name) withoutEmail.push(mention);
      else attach(group("invalid"), mention);
      continue;
    }
    if (emailProblem(mention.email)) {
      attach(group("invalid"), mention);
      continue;
    }
    const match = emails.get(mention.email) ?? group("new");
    emails.set(mention.email, match);
    index(mention.name, match);
    attach(match, mention);
  }
  for (const mention of withoutEmail) {
    const candidate = names.get(mention.name);
    const match = candidate ?? group(candidate === null ? "ambiguous" : "new");
    names.set(mention.name, match);
    attach(match, mention);
  }
  for (const match of output) {
    match.mentions.sort(bySource);
    match.name = match.mentions.find((m) => m.name)?.name || match.email || "";
  }
  return ordered([...output]);
}

/** Replay the Admin's chosen pair against a fresh preview, never by list position. */
export function mergePeople(
  current: readonly PersonPreview[],
  keep: PersonPreview,
  other: PersonPreview,
) {
  const a = current.find((p) => isDeepStrictEqual(p, keep));
  const b = current.find((p) => isDeepStrictEqual(p, other));
  if (!a || !b || a === b) return "stale";
  if ([a, b].some((p) => p.action !== "new" && p.action !== "ambiguous"))
    return "unavailable";
  if (a.email && b.email && a.email !== b.email) return "different_emails";
  const merged: PersonPreview = {
    action: "new",
    existing: null,
    name: a.name,
    email: a.email ?? b.email,
    mentions: [...a.mentions, ...b.mentions].sort(bySource),
  };
  return ordered([...current.filter((p) => p !== a && p !== b), merged]);
}
