import { defaultLabelOptions, type LabelRecord } from "@hum/session";
import { labelsCopy as words } from "../labels-copy.ts";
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
      <h3 className="hum-type-title-section">{words.qrCard}</h3>
      <PagePreview
        labels={[record]}
        options={defaultLabelOptions("us")}
        server={window.location.origin}
        title={words.preview}
      />
      <p className="lbl-muted">{words.permanentLink}</p>
      {onPrint ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onPrint}
        >
          {words.printOne}
        </button>
      ) : null}
      {admin ? (
        <div className="lbl-pause">
          <p>
            {words.pauseCode}{" "}
            <span className="lbl-muted">{words.comingLater}</span>
          </p>
          <p className="lbl-muted">{words.pauseNote}</p>
        </div>
      ) : null}
    </section>
  );
}
