import {
  type AssetType,
  formatAssetValue,
  type NameplateBox,
  type NameplateInput,
  type NameplateKey,
  type NameplateReading,
  type NameplateResult,
  type NameplateTextKey,
  type NotReadReason,
  nameplateFieldId,
  type UnreadableReason,
} from "@hum/session";
import type { AssetDraft } from "./assets-model.ts";

/**
 * The create form with a nameplate photo (#178, DESIGN.md #154). One
 * reducer holds the draft and the photo panel, so Hum's answer is merged
 * into the draft as it is when the answer lands: Hum fills only fields that
 * are still empty, never what the person typed, even during the read.
 *
 * A field is marked AI while its value is still what Hum filled. An edit
 * takes the mark away, and typing Hum's value back counts as confirmed, the
 * same rule Hum uses to work out each field's decision on create.
 */

export interface PlatePhoto {
  /** An object URL for the `<img>`. */
  url: string;
  /** The JPEG Hum reads, base64. */
  base64: string;
  width: number;
  height: number;
}

type ReadResult = Extract<NameplateResult, { outcome: "read" }>;

export type PlateRead =
  /** Not read: AI is off, there's no connection, or the person stopped it. */
  | { kind: "idle" }
  | { kind: "reading"; seq: number }
  | {
      kind: "read";
      readingId: string;
      result: ReadResult;
      /** The draft text Hum put in each field it filled. */
      filled: Partial<Record<NameplateKey, string>>;
      cleared: boolean;
    }
  | { kind: "unreadable"; reason: UnreadableReason }
  | { kind: "failed" };

export type PlatePanel =
  | { kind: "empty"; undecodable: boolean }
  | { kind: "photo"; photo: PlatePhoto; read: PlateRead };

export interface NameplateForm {
  draft: AssetDraft;
  panel: PlatePanel;
}

export type NameplateAction =
  | { kind: "edit"; update: (draft: AssetDraft) => AssetDraft }
  | { kind: "undecodable" }
  | { kind: "photo"; photo: PlatePhoto }
  | { kind: "read_started"; seq: number }
  | {
      kind: "read_answered";
      seq: number;
      reading: NameplateReading;
      typeOf: (id: string) => AssetType | undefined;
    }
  /** `offline`: the read never reached Hum, so the photo waits for a connection. */
  | { kind: "read_failed"; seq: number; offline: boolean }
  | { kind: "stop" }
  | { kind: "clear" }
  | { kind: "remove" };

export function openNameplateForm(draft: AssetDraft): NameplateForm {
  return { draft, panel: { kind: "empty", undecodable: false } };
}

export function draftValue(draft: AssetDraft, key: NameplateKey): string {
  const id = nameplateFieldId(key);
  if (id !== null) return draft.fields[id] ?? "";
  if (key === "asset_type") return draft.typeId;
  return draft.nameplate[key as NameplateTextKey];
}

function withValue(
  draft: AssetDraft,
  key: NameplateKey,
  value: string,
): AssetDraft {
  const id = nameplateFieldId(key);
  if (id !== null)
    return { ...draft, fields: { ...draft.fields, [id]: value } };
  if (key === "asset_type") return { ...draft, typeId: value };
  return { ...draft, nameplate: { ...draft.nameplate, [key]: value } };
}

/** Fills each field Hum read that is still empty, in the reading's order (the type first). */
export function fillEmpty(
  draft: AssetDraft,
  result: ReadResult,
  typeOf: (id: string) => AssetType | undefined,
): { draft: AssetDraft; filled: Partial<Record<NameplateKey, string>> } {
  let next = draft;
  const filled: Partial<Record<NameplateKey, string>> = {};
  for (const field of [...result.fields].sort((a, b) => a.n - b.n)) {
    if (draftValue(next, field.key).trim() !== "") continue;
    const text = String(field.value);
    const id = nameplateFieldId(field.key);
    if (field.key === "asset_type" && !typeOf(text)) continue;
    if (id !== null && !typeOf(next.typeId)?.fields.some((f) => f.id === id))
      continue;
    next = withValue(next, field.key, text);
    filled[field.key] = text;
  }
  return { draft: next, filled };
}

/** Empties each field still holding what Hum filled. */
function withoutMarked(form: NameplateForm): AssetDraft {
  const read = readOf(form);
  if (!read) return form.draft;
  let next = form.draft;
  for (const [key, text] of Object.entries(read.filled) as Array<
    [NameplateKey, string]
  >)
    if (key !== "asset_type" && draftValue(next, key) === text)
      next = withValue(next, key, "");
  if (
    next.typeId === read.filled.asset_type &&
    !Object.values(next.fields).some((value) => value.trim() !== "")
  )
    return withValue(next, "asset_type", "");
  return next;
}

function readOf(form: NameplateForm) {
  return form.panel.kind === "photo" && form.panel.read.kind === "read"
    ? form.panel.read
    : null;
}

function withRead(form: NameplateForm, read: PlateRead): NameplateForm {
  return form.panel.kind === "photo"
    ? { ...form, panel: { ...form.panel, read } }
    : form;
}

function reading(form: NameplateForm, seq: number): boolean {
  return (
    form.panel.kind === "photo" &&
    form.panel.read.kind === "reading" &&
    form.panel.read.seq === seq
  );
}

export function nameplateReducer(
  form: NameplateForm,
  action: NameplateAction,
): NameplateForm {
  switch (action.kind) {
    case "edit":
      return { ...form, draft: action.update(form.draft) };
    case "undecodable":
      return {
        draft: withoutMarked(form),
        panel: { kind: "empty", undecodable: true },
      };
    case "photo":
      return {
        draft: withoutMarked(form),
        panel: { kind: "photo", photo: action.photo, read: { kind: "idle" } },
      };
    case "read_started":
      return withRead(form, { kind: "reading", seq: action.seq });
    case "read_answered": {
      if (!reading(form, action.seq)) return form;
      const { result } = action.reading;
      if (result.outcome === "unreadable")
        return withRead(form, { kind: "unreadable", reason: result.reason });
      const merged = fillEmpty(form.draft, result, action.typeOf);
      return withRead(
        { ...form, draft: merged.draft },
        {
          kind: "read",
          readingId: action.reading.id,
          result,
          filled: merged.filled,
          cleared: false,
        },
      );
    }
    case "read_failed":
      if (!reading(form, action.seq)) return form;
      return withRead(form, { kind: action.offline ? "idle" : "failed" });
    case "stop":
      return form.panel.kind === "photo" && form.panel.read.kind === "reading"
        ? withRead(form, { kind: "idle" })
        : form;
    case "clear": {
      const read = readOf(form);
      if (!read) return form;
      return withRead(
        { ...form, draft: withoutMarked(form) },
        { ...read, filled: {}, cleared: true },
      );
    }
    case "remove":
      return {
        draft: withoutMarked(form),
        panel: { kind: "empty", undecodable: false },
      };
  }
}

/** Each field still marked AI, with the number its photo box shares. */
export function marksOf(form: NameplateForm): Map<NameplateKey, number> {
  const marks = new Map<NameplateKey, number>();
  const read = readOf(form);
  if (!read) return marks;
  for (const field of read.result.fields) {
    const text = read.filled[field.key];
    if (text !== undefined && draftValue(form.draft, field.key) === text)
      marks.set(field.key, field.n);
  }
  return marks;
}

export type FieldMark =
  | { kind: "ai"; n: number }
  /** Hum filled it and the person changed it; `read` is Hum's value as stored. */
  | { kind: "edited"; n: number; read: string }
  | { kind: "not_read"; n: number; reason: NotReadReason };

/** What a field shows: its AI chip, Hum's value after an edit, or why Hum couldn't read it. */
export function fieldMarkOf(
  form: NameplateForm,
  key: NameplateKey,
): FieldMark | null {
  const read = readOf(form);
  if (!read || read.cleared) return null;
  const value = draftValue(form.draft, key);
  const readField = read.result.fields.find((f) => f.key === key);
  const text = read.filled[key];
  if (readField && text !== undefined)
    return value === text
      ? { kind: "ai", n: readField.n }
      : { kind: "edited", n: readField.n, read: text };
  const missed = read.result.not_read.find((f) => f.key === key);
  if (missed && value.trim() === "")
    return { kind: "not_read", n: missed.n, reason: missed.reason };
  return null;
}

/** Hum's stored value as the form shows it: a Choice's label, a number with its unit. */
export function readValueText(
  key: NameplateKey,
  text: string,
  type: AssetType | undefined,
  typeName: (id: string) => string | undefined,
): string {
  if (key === "asset_type") return typeName(text) ?? text;
  const id = nameplateFieldId(key);
  const field = id === null ? undefined : type?.fields.find((f) => f.id === id);
  if (!field) return text;
  const value =
    field.kind === "number"
      ? Number(text)
      : field.kind === "boolean"
        ? text === "true"
        : text;
  return formatAssetValue(field, value);
}

export interface PlateBox {
  n: number;
  box: NameplateBox;
  look: "ai" | "edited" | "not_read";
}

/** The numbered boxes on the photo: cobalt while marked, grey once edited, dashed where Hum couldn't read. */
export function boxesOf(form: NameplateForm): PlateBox[] {
  const read = readOf(form);
  if (!read || read.cleared) return [];
  const marks = marksOf(form);
  const boxes: PlateBox[] = [];
  for (const field of read.result.fields)
    if (field.box)
      boxes.push({
        n: field.n,
        box: field.box,
        look: marks.has(field.key) ? "ai" : "edited",
      });
  for (const field of read.result.not_read)
    if (field.box) boxes.push({ n: field.n, box: field.box, look: "not_read" });
  return boxes.sort((a, b) => a.n - b.n);
}

/** The banner's counts: what Hum read, and what is still marked AI. */
export function bannerOf(
  form: NameplateForm,
): { read: number; marked: number; changed: boolean } | null {
  const read = readOf(form);
  if (!read || read.cleared) return null;
  const marked = marksOf(form).size;
  const count = read.result.fields.length;
  return {
    read: count,
    marked,
    changed: marked < count || read.result.not_read.length > 0,
  };
}

/** Hum is reading a field it may fill, still empty: it shows a skeleton. */
export function awaitsReading(form: NameplateForm, key: NameplateKey): boolean {
  return (
    form.panel.kind === "photo" &&
    form.panel.read.kind === "reading" &&
    draftValue(form.draft, key).trim() === ""
  );
}

/** What the create sends with the asset: the reading its values were checked against. */
export function nameplateInputOf(
  form: NameplateForm,
): NameplateInput | undefined {
  const read = readOf(form);
  return read
    ? { reading_id: read.readingId, cleared: read.cleared }
    : undefined;
}

/** What the photo panel shows, given the site's AI and the connection. */
export type PanelView =
  | { kind: "empty"; undecodable: boolean; aiOff: boolean }
  | { kind: "ai_off"; photo: PlatePhoto }
  | { kind: "offline"; photo: PlatePhoto }
  /** A photo not read yet, with Read the nameplate. */
  | { kind: "ready"; photo: PlatePhoto }
  | { kind: "reading"; photo: PlatePhoto }
  | { kind: "proposal"; photo: PlatePhoto; cleared: boolean }
  | { kind: "unreadable"; photo: PlatePhoto; reason: UnreadableReason }
  | { kind: "failed"; photo: PlatePhoto };

export function panelViewOf(
  form: NameplateForm,
  { reads, online }: { reads: boolean; online: boolean },
): PanelView {
  const { panel } = form;
  if (panel.kind === "empty")
    return { kind: "empty", undecodable: panel.undecodable, aiOff: !reads };
  const { photo, read } = panel;
  switch (read.kind) {
    case "reading":
      return { kind: "reading", photo };
    case "read":
      return { kind: "proposal", photo, cleared: read.cleared };
    case "unreadable":
      return { kind: "unreadable", photo, reason: read.reason };
    case "failed":
      return online ? { kind: "failed", photo } : { kind: "offline", photo };
    case "idle":
      if (!reads) return { kind: "ai_off", photo };
      return online ? { kind: "ready", photo } : { kind: "offline", photo };
  }
}
