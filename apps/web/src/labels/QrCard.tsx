import { PRINT_INK } from "@hum/labels";
import {
  defaultLabelOptions,
  type LabelKind,
  type LabelRecord,
} from "@hum/session";
import { useEffect, useState } from "react";
import { labelsCopy as words } from "../labels-copy.ts";
import type { QrRequests } from "../labels-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { PagePreview } from "./LabelPreview.tsx";

export interface QrRequestLinks {
  load: (
    kind: LabelKind,
    id: string,
  ) => Promise<Extract<QrRequests, { kind: "loaded" }> | null>;
  onOpen: () => void;
}

export function QrCard({
  record,
  requests,
  onPrint,
}: {
  record: LabelRecord;
  requests?: QrRequestLinks;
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
      {requests ? <RequestsRow record={record} requests={requests} /> : null}
    </section>
  );
}

function RequestsRow({
  record,
  requests: { load, onOpen },
}: {
  record: LabelRecord;
  requests: QrRequestLinks;
}) {
  const { kind, id } = record;
  const [state, setState] = useState<QrRequests>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    setState({ kind: "loading" });
    load(kind, id).then((found) => {
      if (live) setState(found ?? { kind: "failed" });
    });
    return () => {
      live = false;
    };
  }, [load, kind, id]);
  return (
    <div className="lbl-requests">
      <Icon id="link" size={16} />
      <p>
        <span className="lbl-requests-title">{words.publicRequests}</span>
        <span className="lbl-muted" role="status">
          {words.requestsLine(state)}
        </span>
      </p>
      <button
        type="button"
        className="asset-inline-action lbl-requests-open"
        aria-label={words.openRequestLinksLabel}
        onClick={onOpen}
      >
        {words.openRequestLinks}
      </button>
    </div>
  );
}
