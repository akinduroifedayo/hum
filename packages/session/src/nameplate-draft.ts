import type { AssetType } from "./asset-types.ts";
import type { NameplateField } from "./assets.ts";
import {
  type NameplateKey,
  type NameplateResult,
  type NameplateTextKey,
  nameplateFieldId,
} from "./nameplate.ts";

export interface NameplateDraft {
  typeId: string;
  nameplate: Record<NameplateField, string>;
  fields: Record<string, string>;
}

type ReadResult = Extract<NameplateResult, { outcome: "read" }>;

export function draftValue<Draft extends NameplateDraft>(
  draft: Draft,
  key: NameplateKey,
): string {
  const id = nameplateFieldId(key);
  if (id !== null) return draft.fields[id] ?? "";
  if (key === "asset_type") return draft.typeId;
  return draft.nameplate[key as NameplateTextKey];
}

export function withNameplateDraftValue<Draft extends NameplateDraft>(
  draft: Draft,
  key: NameplateKey,
  value: string,
): Draft {
  const id = nameplateFieldId(key);
  if (id !== null)
    return { ...draft, fields: { ...draft.fields, [id]: value } };
  if (key === "asset_type") return { ...draft, typeId: value };
  return { ...draft, nameplate: { ...draft.nameplate, [key]: value } };
}

/** Fills each field Hum read that is still empty, in the reading's order (the type first). */
export function fillEmpty<Draft extends NameplateDraft>(
  draft: Draft,
  result: ReadResult,
  typeOf: (id: string) => AssetType | undefined,
): { draft: Draft; filled: Partial<Record<NameplateKey, string>> } {
  let next = draft;
  const filled: Partial<Record<NameplateKey, string>> = {};
  for (const field of [...result.fields].sort((a, b) => a.n - b.n)) {
    if (draftValue(next, field.key).trim() !== "") continue;
    const text = String(field.value);
    const id = nameplateFieldId(field.key);
    if (field.key === "asset_type" && !typeOf(text)) continue;
    if (id !== null && !typeOf(next.typeId)?.fields.some((f) => f.id === id))
      continue;
    next = withNameplateDraftValue(next, field.key, text);
    filled[field.key] = text;
  }
  return { draft: next, filled };
}
