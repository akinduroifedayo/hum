import type { CloseOutDraft, DraftEdits } from "@hum/session";
import { useState } from "react";

import { createProposalGuard } from "./proposal-press.ts";

type OpenRow = {
  guard: ReturnType<typeof createProposalGuard>;
  current: (() => boolean) | null;
};

function empty(key: string, visit: string, guard = createProposalGuard()) {
  const openRow: OpenRow = { current: null, guard };
  const edits: DraftEdits = {};
  return { key, visit, openRow, edits };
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
  const visit = JSON.stringify([viewerId, siteId, orderId]);
  const key = JSON.stringify([visit, draft]);
  const [held, setHeld] = useState(() => empty(key, visit));
  // A new proposal resets its edits, but the manual form is still on screen.
  const current =
    held.key === key
      ? held
      : empty(
          key,
          visit,
          held.visit === visit ? held.openRow.guard : undefined,
        );
  if (current !== held) setHeld(current);

  // Each visit owns a fresh row handle, even on A → B → A. A late answer
  // from the first visit must not clear the second visit's edits.
  const setEdits = (edits: DraftEdits) =>
    setHeld((was) =>
      was.openRow === current.openRow ? { ...was, edits } : was,
    );
  return { key, openRow: current.openRow, edits: current.edits, setEdits };
}

export type ProposalEdits = ReturnType<typeof useProposalEdits>;
