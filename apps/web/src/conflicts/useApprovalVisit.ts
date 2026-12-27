import { useCallback, useEffect, useRef, useState } from "react";

/** Which approval the Inbox opens, and which one Back and Forward show again. */
export interface ApprovalVisit {
  /** What the Inbox still has to open; a null id is the queue alone. */
  opening: { id: string | null } | null;
  /** The Inbox took `opening` in. */
  onOpened: () => void;
  open: (id: string | null) => void;
  /** The reader left the Inbox from this approval. */
  leftFrom: (id: string) => void;
  /** The Inbox opens some other way, so no approval is behind it any more. */
  clear: () => void;
  /** The approval Back and Forward show in the Inbox, if one is behind it. */
  seen: () => string | null;
}

export function useApprovalVisit(siteId: string): ApprovalVisit {
  const [opening, setOpening] = useState<ApprovalVisit["opening"]>(null);
  const seen = useRef<string | null>(null);
  const clear = useCallback(() => {
    seen.current = null;
    setOpening(null);
  }, []);
  // Another site's approval never opens under this one's name.
  useEffect(() => {
    void siteId;
    return clear;
  }, [siteId, clear]);
  return {
    opening,
    onOpened: useCallback(() => setOpening(null), []),
    open: useCallback((id) => {
      seen.current = id;
      setOpening({ id });
    }, []),
    leftFrom: useCallback((id) => {
      seen.current = id;
    }, []),
    clear,
    seen: useCallback(() => seen.current, []),
  };
}
