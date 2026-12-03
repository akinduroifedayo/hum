import type { ReactNode, RefObject } from "react";
import { copy, laterVersionMessage } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export function WorkSheet({
  siteName,
  canAddAssets,
  assetCount,
  drawer,
  notify,
  children,
}: {
  siteName: string;
  canAddAssets: boolean;
  assetCount: number;
  /** The compact tray trigger; absent at wide widths. */
  drawer?: {
    open: boolean;
    controls: string;
    triggerRef: RefObject<HTMLButtonElement | null>;
    onOpen: () => void;
  };
  notify: (message: string) => void;
  /** The rail, stacked under the sheet body in compact layout. */
  children?: ReactNode;
}) {
  return (
    <main className="shell-sheet">
      <header className="sheet-head">
        {drawer ? (
          <button
            ref={drawer.triggerRef}
            type="button"
            className="hum-btn hum-btn--secondary sheet-tray-button"
            aria-expanded={drawer.open}
            aria-controls={drawer.controls}
            onClick={drawer.onOpen}
          >
            <Icon id="menu" size={14} />
            {copy.openTray(assetCount)}
          </button>
        ) : null}
        <nav aria-label={copy.breadcrumb}>
          <ol className="sheet-crumbs">
            <li>{siteName}</li>
            <li aria-current="page">{copy.assets}</li>
          </ol>
        </nav>
      </header>
      <div className="sheet-body">
        <div className="sheet-empty">
          <div className="sheet-cad">
            <Icon id="cad-motor" size={32} />
          </div>
          <h1 className="hum-type-title-page">
            {canAddAssets ? copy.emptyTitle : copy.emptyTitleReadOnly}
          </h1>
          <p className="hum-type-body sheet-empty-body">
            {canAddAssets
              ? copy.emptyBody(siteName)
              : copy.emptyBodyReadOnly(siteName)}
          </p>
          {canAddAssets ? (
            <div className="sheet-actions">
              <button
                type="button"
                className="hum-btn hum-btn--primary"
                onClick={() => notify(laterVersionMessage("newAsset"))}
              >
                {copy.newAsset}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => notify(laterVersionMessage("addLocation"))}
              >
                {copy.addLocation}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {children}
    </main>
  );
}
