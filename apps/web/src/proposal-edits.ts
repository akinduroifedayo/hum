import type { CloseOutDraft, DraftEdits } from "@hum/session";
import { useState } from "react";

import { createProposalGuard } from "./proposal-press.ts";

type OpenRow = {
  guard: ReturnType<typeof createProposalGuard>;
  current: (() => boolean) | null;
};

function empty(key: string) {
  const openRow: OpenRow = { current: null, guard: createProposalGuard() };
  const edits: DraftEdits = {};
  return { key, openRow, edits };
}

/**
 * One set of edits for the page's editor and summary. The draft id is the
 * order id. A retry can keep both it and the recording, so compare the whole
 * draft (including attempts, version and the actual proposal). A change of
 * status on the order itself, including Complete, leaves this key alone.
 */
export function useProposalEdits(
  viewerId: string,
  siteId: string,
  orderId: string | null,
  draft: CloseOutDraft | null | undefined,
) {
  const key = JSON.stringify([viewerId, siteId, orderId, draft]);
  const [held, setHeld] = useState(() => empty(key));
  const current = held.key === key ? held : empty(key);
  if (current !== held) setHeld(current);

  // Each visit owns a fresh row handle, even on A → B → A. A late answer
  // from the first visit must not clear the second visit's edits.
  const setEdits = (edits: DraftEdits) =>
    setHeld((was) =>
      was.openRow === current.openRow ? { ...was, edits } : was,
    );
  return { ...current, setEdits };
}

export type ProposalEdits = ReturnType<typeof useProposalEdits>;
