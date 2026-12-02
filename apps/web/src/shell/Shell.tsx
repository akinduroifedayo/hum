import { can, currentRole, currentSite, type Session } from "@hum/session";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  copy,
  isFilterShortcut,
  type Layout,
  layoutFor,
  type SyncState,
} from "../shell-model.ts";
import { Dock } from "./Dock.tsx";
import { Rail } from "./Rail.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { Toast, type ToastMessage } from "./Toast.tsx";
import { Tray } from "./Tray.tsx";
import { WorkSheet } from "./WorkSheet.tsx";

const wideQuery = "(min-width: 1280px)";

function subscribeLayout(onChange: () => void) {
  const media = window.matchMedia(wideQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function useLayout(): Layout {
  return useSyncExternalStore(subscribeLayout, () =>
    layoutFor(window.innerWidth),
  );
}

const focusable =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** The web frame: dock, tray, work sheet, rail and status bar, with no records yet. */
export function Shell({
  session,
  sync,
}: {
  session: Session;
  sync: SyncState;
}) {
  const layout = useLayout();
  const site = currentSite(session);
  const role = currentRole(session);
  const canAddAssets = can(role, "editAssetsAndLocations");
  const assetCount = 0;

  const [query, setQuery] = useState("");
  const [trayOpen, setTrayOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const filterRef = useRef<HTMLInputElement>(null);
  const commandRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerId = useId();

  const notify = useCallback((text: string) => {
    setToast((last) => ({ id: (last?.id ?? 0) + 1, text }));
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  const compact = layout === "compact";
  const drawerOpen = compact && trayOpen;

  const closeTray = useCallback(() => {
    setTrayOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (drawerOpen) filterRef.current?.focus();
  }, [drawerOpen]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        commandRef.current?.focus();
        return;
      }
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!e.metaKey && !e.ctrlKey && isFilterShortcut(e.key, target)) {
        e.preventDefault();
        if (layoutFor(window.innerWidth) === "compact") setTrayOpen(true);
        filterRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const onDrawerKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeTray();
      return;
    }
    if (e.key !== "Tab" || !drawerRef.current) return;
    const items = [
      ...drawerRef.current.querySelectorAll<HTMLElement>(focusable),
    ];
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const tray = (
    <Tray
      query={query}
      onQuery={setQuery}
      filterRef={filterRef}
      siteName={site.name}
      assetCount={assetCount}
      onClose={compact ? closeTray : undefined}
    />
  );
  const rail = <Rail activityCount={0} />;

  return (
    <div className={`shell is-${layout}`}>
      <Dock person={session.person} site={site} role={role} notify={notify} />
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeTray}
          />
          <aside
            ref={drawerRef}
            id={drawerId}
            className={`shell-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={copy.assets}
            inert={!drawerOpen}
            onKeyDown={onDrawerKey}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside className="shell-tray" aria-label={copy.assets}>
          {tray}
        </aside>
      )}
      <WorkSheet
        siteName={site.name}
        canAddAssets={canAddAssets}
        assetCount={assetCount}
        notify={notify}
        drawer={
          compact
            ? {
                open: drawerOpen,
                controls: drawerId,
                triggerRef,
                onOpen: () => setTrayOpen(true),
              }
            : undefined
        }
      >
        {compact ? rail : null}
      </WorkSheet>
      {compact ? null : rail}
      <StatusBar
        sync={sync}
        siteName={site.name}
        layout={layout}
        commandRef={commandRef}
        notify={notify}
      />
      <Toast message={toast} onDone={clearToast} />
    </div>
  );
}
