import { createContext, useContext, useEffect } from "react";

/** What Home's cards tell the page about this person's access. */
export interface HomeAccessSignals {
  /** A card is being read again, so the person's roles are too. */
  refreshed: () => void;
  /** The server refused a card this person's roles should allow. */
  lost: () => void;
}

/**
 * Checks roles alongside Home's own refreshes. After a refusal, `refuse(true)`
 * stands until a check asked for since then confirms the roles.
 */
export function createHomeAccess({
  confirm,
  refuse,
}: {
  confirm: () => Promise<boolean>;
  refuse: (refused: boolean) => void;
}): HomeAccessSignals {
  let losses = 0;
  const check = async () => {
    const known = losses;
    if ((await confirm()) && known === losses) refuse(false);
  };
  return {
    refreshed: () => void check(),
    lost() {
      losses += 1;
      refuse(true);
      void check();
    },
  };
}

export const HomeAccessContext = createContext<HomeAccessSignals>({
  refreshed() {},
  lost() {},
});

export function useLostAccess(lost: boolean) {
  const access = useContext(HomeAccessContext);
  useEffect(() => {
    if (lost) access.lost();
  }, [access, lost]);
}
