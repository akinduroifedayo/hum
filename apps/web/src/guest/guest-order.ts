import { useEffect, useRef, useState } from "react";
import { screenStamp } from "../activity-return.ts";
import { createTraversal } from "../activity-traversal.ts";
import { emailLink, workOrderAddress, workOrderLink } from "../links.ts";
import { clearAddress, followAddress, setAddress } from "../order-address.ts";
import { tabNavigation } from "../shell/activity-history.ts";
import { type UnsavedDraft, unsavedDraft } from "../unsaved-draft.ts";
import type { GuestSaves } from "./close-out-saves.ts";

const linkedOrder = () =>
  emailLink(window.location.search)
    ? null
    : (workOrderLink(window.location.search)?.id ?? null);

interface Leaving {
  owner: GuestSaves;
  draft: UnsavedDraft;
  scope: ReturnType<GuestSaves["prepareDiscard"]>;
  go: () => void;
  stay: () => void;
}

/**
 * A guest's open work order and its address (#1470). A link, Back and Forward
 * ask before they drop an unsaved close-out, by Going back's rules (#768).
 */
export function useGuestOrder(
  siteId: string,
  covered: boolean,
  onLand: () => void,
  currentVisit: () => GuestSaves,
) {
  const [open, setOpen] = useState(linkedOrder);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const latest = useRef({ siteId, open, onLand, currentVisit });
  latest.current = { siteId, open, onLand, currentVisit };

  const [tab] = useState(() => {
    // Without the Navigation API each landing only has to differ from the last.
    let landings = 0;
    const here = () =>
      screenStamp(
        tabNavigation()?.currentEntry?.index ?? ++landings,
        "",
        latest.current.siteId,
        "",
      );
    let active: Leaving | null = null;
    const ask = (go: () => void, stay: () => void) => {
      const owner = latest.current.currentVisit();
      const draft = unsavedDraft() ?? "close-out";
      const scope = owner.prepareDiscard(draft === "close-out");
      const close = () => {
        if (active !== held) return;
        active = null;
        setLeaving(null);
      };
      const answer = (then: () => void) => () => {
        if (active !== held || !scope.current()) return;
        close();
        then();
      };
      const held: Leaving = {
        owner,
        draft,
        scope,
        go: answer(() => {
          scope.discard();
          go();
        }),
        stay: answer(stay),
      };
      active = held;
      setLeaving(held);
      return close;
    };
    const nav = createTraversal({
      traverse(to, missed) {
        const navigation = tabNavigation();
        const entry = navigation?.entries()[to.idx];
        if (!navigation || !entry) {
          // No way back to that entry, so this one takes the page's address.
          const { siteId, open } = latest.current;
          setAddress(open ? workOrderAddress(siteId, open) : "/");
          return nav.moved(here());
        }
        const { committed, finished } = navigation.traverseTo(entry.key);
        finished.catch(() => {});
        committed.catch(missed);
      },
      guarded: () =>
        unsavedDraft() !== null && linkedOrder() !== latest.current.open,
      ask,
      show() {
        const id = linkedOrder();
        setOpen(id);
        if (id) latest.current.onLand();
      },
    });
    nav.moved(here());
    return {
      popped: () => nav.popped(here()),
      follow(source: string, id: string) {
        const go = () => {
          const { siteId } = latest.current;
          followAddress(
            workOrderAddress(siteId, source),
            workOrderAddress(siteId, id),
          );
          nav.moved(here());
          setOpen(id);
        };
        if (unsavedDraft()) ask(go, () => {});
        else go();
      },
    };
  });

  useEffect(() => {
    window.addEventListener("popstate", tab.popped);
    return () => window.removeEventListener("popstate", tab.popped);
  }, [tab]);
  useEffect(() => {
    clearAddress(open && !covered ? workOrderAddress(siteId, open) : null);
  }, [siteId, open, covered]);
  return { open, setOpen, follow: tab.follow, leaving };
}
