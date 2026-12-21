import { t } from "@hum/i18n/web";
import { type ReactNode, useId, useRef, useState } from "react";
import { CloseButton } from "@/close-button.tsx";
import { mediaCopy } from "../media-copy.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { statesCopy } from "../states-copy.ts";
import { mediaContentPath } from "../work-orders-api.ts";

function Photo({ id, alt }: { id: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <button
        className="wo-photo-retry"
        type="button"
        onClick={() => setFailed(false)}
      >
        <Icon id="image-off" size={19} />
        {t("web.workOrders.noPhoto")}
        <span className="wo-link">{statesCopy.tryAgain}</span>
      </button>
    );
  }
  return (
    <img src={mediaContentPath(id)} alt={alt} onError={() => setFailed(true)} />
  );
}

function PhotoDialog({
  label,
  close,
  move,
  children,
}: {
  label: string;
  close: () => void;
  move: (step: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useModalDialog(ref);
  return (
    <dialog
      ref={ref}
      className="at-dialog wo-photo-dialog"
      aria-labelledby={title}
      onCancel={close}
      onKeyDown={(event) => {
        if (
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          (event.key !== "ArrowRight" && event.key !== "ArrowLeft")
        )
          return;
        event.preventDefault();
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
        move((event.key === "ArrowRight") !== rtl ? 1 : -1);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <header className="at-dialog-head">
        <h2
          id={title}
          className="hum-type-title-section at-dialog-title"
          aria-live="polite"
        >
          {label}
        </h2>
        <CloseButton
          aria-label={t("web.workOrders.closePhoto")}
          onPress={close}
        />
      </header>
      <div className="at-dialog-body">{children}</div>
    </dialog>
  );
}

export function ReportPhotos({ ids }: { ids: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState(ids[0]);
  const index = Math.max(0, selected ? ids.indexOf(selected) : 0);
  const id = ids[index];
  if (!id) return null;
  const caption = t("web.workOrders.reportPhoto");
  const label =
    ids.length > 1 ? `${caption} · ${index + 1} / ${ids.length}` : caption;
  return (
    <div className="wo-evidence">
      <div className="wo-evidence-preview">
        <Photo key={id} id={id} alt={label} />
        <button
          type="button"
          aria-haspopup="dialog"
          className="wo-evidence-open"
          onClick={() => setOpen(true)}
        >
          <Icon id="image" size={15} />
          {label}
          <Icon id="eye" size={16} />
        </button>
      </div>
      {open && (
        <PhotoDialog
          label={label}
          close={() => setOpen(false)}
          move={(step) => select(ids[index + step] ?? id)}
        >
          <div className="wo-evidence-full">
            <Photo key={id} id={id} alt={label} />
          </div>
          <div className="wo-evidence-tools">
            {ids.length > 1 &&
              ids.map((photo, i) => (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  key={photo}
                  aria-pressed={photo === id}
                  aria-label={mediaCopy.photo(i + 1)}
                  onClick={() => select(photo)}
                >
                  {i + 1}
                </button>
              ))}
            <a
              className="wo-link"
              href={mediaContentPath(id)}
              target="_blank"
              rel="noopener"
            >
              {mediaCopy.openPhoto(index + 1)}
            </a>
          </div>
        </PhotoDialog>
      )}
    </div>
  );
}
