import type { CloseOut, CloseOutDraft, DraftEdits } from "@hum/session";
import { useRef, useState } from "react";
import type { PhoneCloseOut } from "./CloseOutSheet.tsx";
import { attemptOf } from "./close-out-draft-model.ts";
import type { DraftIdentity } from "./store.ts";

/**
 * What the person has read of a work order's close-out, which is all a
 * confirm speaks for (#1725). Only two things move it on: they open a screen
 * that shows it all (the job, Close out or its review), or they write to it themselves.
 * A sync drawing over the page, a warning, or pressing again never does, and
 * a draft that lands while they are there is as unread as one that changed.
 */
export interface CloseOutRead {
  reviewed: () => CloseOut | null;
  /** Whether the phone still holds what they read. */
  stands: (part: "closeOut" | "draft") => boolean;
  /** Close out, or its review, opened over the job showing them these. */
  opened: (closeOut: CloseOut | null, draft: CloseOutDraft | null) => void;
  /** Their own write: what it leaves is read, if what was there before was. */
  write: <T>(run: () => T) => T;
  /** What they changed in Hum's draft, kept while Close out is opened again. */
  edits: (draft: CloseOutDraft) => DraftEdits;
  edit: (draft: CloseOutDraft, next: DraftEdits) => void;
}

const draftToDecide = (draft: CloseOutDraft | null): DraftIdentity | null =>
  draft?.state === "ready"
    ? { source_digest: draft.source_digest, version: draft.version }
    : null;

const NO_EDITS: DraftEdits = {};

/**
 * Held by what stays open while the job is off the phone, as when a restored
 * Hum sends the site again, so its coming back isn't taken for opening it.
 */
export function useCloseOutRead(
  data: PhoneCloseOut | null | undefined,
  id: string | null,
): CloseOutRead {
  const shown = id === null ? null : (data?.shown(id) ?? null);
  const ready = id === null ? null : draftToDecide(data?.draft(id) ?? null);
  const kept = useRef({ id, closeOut: shown, draft: ready });
  const [typed, setTyped] = useState({ of: "", edits: NO_EDITS });
  if (kept.current.id !== id)
    kept.current = { id, closeOut: shown, draft: ready };
  const holds = () =>
    id !== null && data?.unchanged(id, kept.current.closeOut) === true;
  return {
    reviewed: () => kept.current.closeOut,
    stands: (part) => {
      if (part === "closeOut") return holds();
      const now = id === null ? null : draftToDecide(data?.draft(id) ?? null);
      return (
        now?.source_digest === kept.current.draft?.source_digest &&
        now?.version === kept.current.draft?.version
      );
    },
    opened: (closeOut, draft) => {
      kept.current = { id, closeOut, draft: draftToDecide(draft) };
    },
    write: (run) => {
      const knew = holds();
      const result = run();
      if (knew && id !== null) kept.current.closeOut = data?.shown(id) ?? null;
      return result;
    },
    edits: (draft) => (typed.of === attemptOf(draft) ? typed.edits : NO_EDITS),
    edit: (draft, edits) => setTyped({ of: attemptOf(draft), edits }),
  };
}
