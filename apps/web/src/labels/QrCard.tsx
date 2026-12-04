import { PRINT_INK } from "@hum/labels";
import { defaultLabelOptions, type LabelRecord } from "@hum/session";
import { labelsCopy as words } from "../labels-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { PagePreview } from "./LabelPreview.tsx";

export function QrCard({
  record,
  admin,
  onPrint,
}: {
  record: LabelRecord;
  admin: boolean;
  onPrint?: () => void;
}) {
  return (
    <section className="lbl-card" aria-label={words.qrCard}>
      <header className="lbl-card-head">
        <h3>{words.qrCard}</h3>
        <span className="lbl-mono">{record.code}</span>
      </header>
      <div className="lbl-card-preview" style={{ borderColor: PRINT_INK }}>
        <PagePreview
          labels={[record]}
          options={{ ...defaultLabelOptions("us"), size: "small" }}
          server={window.location.origin}
          title={words.preview}
        />
      </div>
      <p className="lbl-muted lbl-card-note">
        <Icon id="link" size={14} />
        {words.permanentLink}
      </p>
      {onPrint ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onPrint}
        >
          <Icon id="printer" size={15} />
          {words.printOne}
        </button>
      ) : null}
      {admin ? (
        <div className="lbl-pause">
          <p className="lbl-pause-head">
            <Icon id="pause" size={14} />
            <span>{words.pauseCode}</span>
            <span className="lbl-muted">{words.comingLater}</span>
          </p>
          <p className="lbl-muted">{words.pauseNote}</p>
        </div>
      ) : null}
    </section>
  );
}
