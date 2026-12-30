import type { CloseOut, CloseOutDraft } from "@hum/session";
import { useEffect, useState } from "react";
import type { PhoneCloseOut } from "./CloseOutSheet.tsx";
import type { DraftIdentity } from "./store.ts";

/**
 * What the person has read of a work order's close-out, which is all a
 * confirm speaks for (#1725). A sync draws over the page by itself, so being
 * on screen isn't being read: this moves on only when the page or the sheet
 * opens, when they save or confirm, and when they are told to read it again.
 */
export interface CloseOutRead {
  closeOut: CloseOut | null;
  /** Hum's ready draft, null until there is one to decide. */
  draft: DraftIdentity | null;
  /** Whether what was read is still on screen and still what the phone holds. */
  stands: (part: "closeOut" | "draft") => boolean;
  /** They read this part as the phone holds it now. */
  again: (part: "closeOut" | "draft") => void;
  /** They decided Hum's draft, so the next one is new to them. */
  decided: () => void;
}

const draftToDecide = (draft: CloseOutDraft | null): DraftIdentity | null =>
  draft?.state === "ready"
    ? { source_digest: draft.source_digest, version: draft.version }
    : null;

const isDraftRead = (a: DraftIdentity | null, b: DraftIdentity | null) =>
  a?.source_digest === b?.source_digest && a?.version === b?.version;

export function useCloseOutRead(
  data: PhoneCloseOut | null | undefined,
  id: string,
): CloseOutRead {
  const shown = data?.shown(id) ?? null;
  const ready = draftToDecide(data?.draft(id) ?? null);
  const [kept, setKept] = useState({ id, closeOut: shown, draft: ready });
  const read =
    kept.id !== id
      ? { id, closeOut: shown, draft: ready }
      : kept.draft === null && ready !== null
        ? { ...kept, draft: ready }
        : kept;
  useEffect(() => {
    if (read !== kept) setKept(read);
  });
  const now = (part: "closeOut" | "draft") =>
    part === "closeOut"
      ? { closeOut: data?.shown(id) ?? null }
      : { draft: draftToDecide(data?.draft(id) ?? null) };
  return {
    closeOut: read.closeOut,
    draft: read.draft,
    stands: (part) =>
      part === "draft"
        ? isDraftRead(read.draft, ready) &&
          isDraftRead(read.draft, draftToDecide(data?.draft(id) ?? null))
        : data?.unchanged(id, read.closeOut) === true &&
          data.unchanged(id, shown),
    again: (part) =>
      setKept((was) => ({ ...(was.id === id ? was : read), ...now(part) })),
    decided: () =>
      setKept((was) => ({ ...(was.id === id ? was : read), draft: null })),
  };
}
