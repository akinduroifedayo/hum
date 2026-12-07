import { useId, useRef, useState } from "react";
import { nameplateCopy as words } from "../nameplate-copy.ts";
import type { PanelView, PlateBox } from "../nameplate-model.ts";
import { Icon } from "../shell/Icon.tsx";

const accept = "image/jpeg,image/png,image/heic,image/heif,.heic,.heif";

/**
 * The photo panel left of the create form (DESIGN.md #154, variant A). It
 * shows only to people who may add assets; the form works without it.
 */
export function NameplatePanel({
  view,
  boxes,
  active,
  siteName,
  onActive,
  onBox,
  onChoose,
  onRead,
  onStop,
  onRemove,
  keepPhoto,
}: {
  view: PanelView;
  boxes: readonly PlateBox[];
  /** The number whose field and box are paired now. */
  active: number | null;
  siteName: string;
  onActive: (n: number | null) => void;
  /** A box was chosen: focus its field. */
  onBox: (n: number) => void;
  onChoose?: (file: File) => void;
  onRead: () => void;
  onStop: () => void;
  onRemove?: () => void;
  keepPhoto?: {
    checked: boolean;
    disabled: boolean;
    set: (checked: boolean) => void;
  };
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const titleId = useId();
  const choose = () => picker.current?.click();
  const input = (
    <input
      ref={picker}
      type="file"
      accept={accept}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) onChoose?.(file);
      }}
    />
  );

  if (view.kind === "empty")
    return (
      <aside className="plate-panel" aria-labelledby={titleId}>
        <h2 id={titleId} className="sr-only">
          {words.panel}
        </h2>
        {input}
        <section
          className={`plate-drop${dragging ? " is-dragging" : ""}`}
          aria-label={words.startTitle}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) onChoose?.(file);
          }}
        >
          <span className="plate-drop-icon" aria-hidden="true">
            <Icon id="doc" size={20} />
          </span>
          <p className="plate-drop-title">{words.startTitle}</p>
          {view.aiOff ? (
            <AiOff siteName={siteName} />
          ) : (
            <p className="plate-drop-body">{words.startBody}</p>
          )}
          <div className="plate-drop-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={choose}
            >
              {words.choosePhoto}
            </button>
            <span className="plate-muted">{words.orDrop}</span>
          </div>
          <p className="plate-hint">{words.hint}</p>
        </section>
        {view.undecodable ? (
          <p className="plate-note" role="alert">
            {words.undecodable}
          </p>
        ) : null}
        <p className="plate-muted">{words.noPhoto}</p>
      </aside>
    );

  const { photo } = view;
  const blurred = view.kind === "unreadable";
  return (
    <aside className="plate-panel" aria-labelledby={titleId}>
      <h2 id={titleId} className="sr-only">
        {words.panel}
      </h2>
      {onChoose ? input : null}
      <figure
        className={`plate-photo${blurred ? " is-blurred" : ""}`}
        aria-busy={view.kind === "reading"}
      >
        <img
          src={photo.url}
          alt={words.photoAlt}
          width={photo.width}
          height={photo.height}
        />
        {boxes.map(({ n, box, look }) => (
          <button
            key={n}
            type="button"
            className={`plate-box is-${look}${active === n ? " is-active" : ""}`}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.w * 100}%`,
              height: `${box.h * 100}%`,
            }}
            aria-label={`${n}`}
            onMouseEnter={() => onActive(n)}
            onMouseLeave={() => onActive(null)}
            onFocus={() => onActive(n)}
            onBlur={() => onActive(null)}
            onClick={() => onBox(n)}
          >
            <span className="plate-badge">{n}</span>
          </button>
        ))}
        {view.kind === "reading" ? (
          <div className="plate-scrim">
            <span className="plate-scan" aria-hidden="true" />
            <p className="plate-pill" role="status">
              {words.reading}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary plate-stop"
              onClick={onStop}
            >
              {words.stopReading}
            </button>
          </div>
        ) : null}
      </figure>
      {keepPhoto ? (
        <label className="plate-keep">
          <input
            type="checkbox"
            checked={keepPhoto.checked}
            disabled={keepPhoto.disabled}
            onChange={(event) => keepPhoto.set(event.target.checked)}
          />
          {words.keepPhoto}
        </label>
      ) : null}
      {view.kind === "reading" ? (
        <p className="plate-muted">{words.readingNote}</p>
      ) : null}
      {view.kind === "proposal" && !view.cleared ? (
        <p className="plate-muted">{words.pairing}</p>
      ) : null}
      {view.kind === "unreadable" ? (
        <div className="plate-card" role="status">
          <p className="plate-card-title">
            {view.reason === "no_plate"
              ? words.noPlateTitle
              : words.unreadableTitle}
          </p>
          <p>
            {view.reason === "no_plate"
              ? words.noPlateBody
              : words.unreadableBody(view.reason)}
          </p>
          <p className="plate-muted">{words.tip}</p>
          <div className="plate-card-actions">
            {onChoose ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary plate-tonal"
                onClick={choose}
              >
                {words.retakePhoto}
              </button>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onRemove}
              >
                {words.removePhoto}
              </button>
            ) : null}
          </div>
        </div>
      ) : view.kind === "failed" ? (
        <div className="plate-card" role="status">
          <p className="plate-card-title">{words.failedTitle}</p>
          <p>{words.failedBody}</p>
          <div className="plate-card-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary plate-tonal"
              onClick={onRead}
            >
              {words.readAgain}
            </button>
            {onRemove ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onRemove}
              >
                {words.removePhoto}
              </button>
            ) : null}
          </div>
        </div>
      ) : view.kind === "offline" ? (
        <div className="plate-card" role="status">
          <Icon id="wifi-off" size={16} />
          <p className="plate-card-title">{words.offlineTitle}</p>
          <p>{words.offlineBody}</p>
        </div>
      ) : view.kind === "ai_off" ? (
        <div className="plate-card">
          <AiOff siteName={siteName} />
        </div>
      ) : view.kind === "ready" ? (
        <div className="plate-card-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary plate-tonal"
            onClick={onRead}
          >
            {words.readNameplate}
          </button>
        </div>
      ) : null}
      {!onChoose ||
      !onRemove ||
      view.kind === "unreadable" ||
      view.kind === "failed" ? null : (
        <div className="plate-photo-actions">
          <button type="button" className="plate-link" onClick={choose}>
            {words.retake}
          </button>
          <button type="button" className="plate-link" onClick={onRemove}>
            {words.remove}
          </button>
        </div>
      )}
    </aside>
  );
}

function AiOff({ siteName }: { siteName: string }) {
  return (
    <div className="plate-ai-off">
      <p className="plate-card-title">{words.aiOffTitle(siteName)}</p>
      <p>{words.aiOffBody}</p>
    </div>
  );
}
