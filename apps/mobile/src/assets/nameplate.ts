import {
  type AssetType,
  draftValue,
  fillEmpty,
  type NameplateDraft,
  type NameplateKey,
  type NameplateReading,
  type NameplateResult,
  withNameplateDraftValue,
} from "@hum/session";

export interface PlatePhoto {
  uri: string;
  base64?: string;
  width: number;
  height: number;
}

type Read =
  | { kind: "idle" | "off" | "failed" | "too_large" }
  | { kind: "reading"; request: number }
  | {
      kind: "unreadable";
      reason: Extract<NameplateResult, { outcome: "unreadable" }>["reason"];
    }
  | {
      kind: "review";
      readingId: string;
      result: Extract<NameplateResult, { outcome: "read" }>;
      filled: Partial<Record<NameplateKey, string>>;
      cleared: boolean;
    };

export interface PlateForm {
  draft: NameplateDraft;
  photo: PlatePhoto | null;
  read: Read;
}

export type PlateAction =
  | {
      kind: "edit";
      key?: NameplateKey;
      update: (draft: NameplateDraft) => NameplateDraft;
    }
  | { kind: "photo"; photo: PlatePhoto }
  | { kind: "size"; width: number; height: number }
  | { kind: "start"; request: number }
  | {
      kind: "answer";
      request: number;
      reading: NameplateReading;
      types: readonly AssetType[];
    }
  | {
      kind: "finish";
      request: number;
      status: "idle" | "off" | "failed" | "too_large";
    }
  | { kind: "stop" | "clear" | "remove" };

const idle = { kind: "idle" } as const;

function withoutSuggestions({ draft, read }: PlateForm): NameplateDraft {
  if (read.kind !== "review") return draft;
  let next = draft;
  for (const key of Object.keys(read.filled) as NameplateKey[])
    if (key !== "asset_type") next = withNameplateDraftValue(next, key, "");
  // A typed rating still needs its type after the photo goes away.
  if (
    read.filled.asset_type &&
    !Object.values(next.fields).some((v) => v.trim())
  )
    next = withNameplateDraftValue(next, "asset_type", "");
  return next;
}

export function plateReducer(form: PlateForm, action: PlateAction): PlateForm {
  const { read } = form;
  switch (action.kind) {
    case "edit": {
      const draft = action.update(form.draft);
      if (read.kind !== "review") return { ...form, draft };
      const filled = { ...read.filled };
      if (
        action.key &&
        draftValue(form.draft, action.key) !== draftValue(draft, action.key)
      ) {
        delete filled[action.key];
        if (action.key === "asset_type")
          for (const key of Object.keys(filled) as NameplateKey[])
            if (key.startsWith("field:")) delete filled[key];
      }
      return { ...form, draft, read: { ...read, filled } };
    }
    case "photo":
      return {
        draft: withoutSuggestions(form),
        photo: action.photo,
        read: idle,
      };
    case "size":
      return form.photo
        ? {
            ...form,
            photo: {
              ...form.photo,
              width: action.width,
              height: action.height,
            },
          }
        : form;
    case "remove":
      return { draft: withoutSuggestions(form), photo: null, read: idle };
    case "clear":
      return read.kind === "review"
        ? {
            ...form,
            draft: withoutSuggestions(form),
            read: { ...read, filled: {}, cleared: true },
          }
        : form;
    case "start":
      return form.photo && read.kind !== "review"
        ? { ...form, read: { kind: "reading", request: action.request } }
        : form;
    case "stop":
      return read.kind === "reading" ? { ...form, read: idle } : form;
    case "finish":
      return read.kind === "reading" && read.request === action.request
        ? { ...form, read: { kind: action.status } }
        : form;
    case "answer": {
      if (read.kind !== "reading" || read.request !== action.request)
        return form;
      const { result } = action.reading;
      if (result.outcome === "unreadable")
        return { ...form, read: { kind: "unreadable", reason: result.reason } };
      const { draft, filled } = fillEmpty(form.draft, result, (id) =>
        action.types.find((type) => type.id === id && type.archivedAt === null),
      );
      return {
        ...form,
        draft,
        read: {
          kind: "review",
          readingId: action.reading.id,
          result,
          filled,
          cleared: false,
        },
      };
    }
  }
}
