import { t } from "@hum/i18n/web";
import { type EvidenceSource, pmDraftReviewCopy } from "@hum/session";
import { useId } from "react";
import type { EvidenceView } from "../approval-evidence-model.ts";
import { briefSources, sourceName, writtenText } from "../approvals-model.ts";
import { orderLink } from "../links.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";

/** What opens a request or a PM, or nothing when the reader can't here. */
type OpenSource = (
  kind: "request" | "pm",
) => ((id: string) => void) | undefined;

/** `Brief` (AI rule 13): what the AI picked, said by Hum, and where it was read. */
export function ApprovalBrief({
  brief,
  siteId,
  timeZone,
  onOpenOrder,
  onOpenSource,
}: {
  brief: EvidenceView["brief"];
  siteId: string;
  timeZone: string;
  onOpenOrder: (id: string) => void;
  onOpenSource: OpenSource;
}) {
  const headingId = useId();
  if (!brief) return null;
  if (brief === "awaited")
    return (
      <div className="apv-panel apv-brief" aria-hidden="true">
        <span className="hum-skeleton" />
        <span className="hum-skeleton" />
      </div>
    );
  return (
    <section className="apv-panel apv-brief" aria-labelledby={headingId}>
      <h3 id={headingId} className="hum-type-title-section">
        <AiMark>{pmDraftReviewCopy.aiChip}</AiMark> {t("web.approvals.brief")}
      </h3>
      <ul className="apv-brief-lines">
        {brief.lines.map((line) => (
          <li key={line.fact}>{line.text}</li>
        ))}
      </ul>
      <div className="apv-quiet apv-brief-from">
        <span>{t("web.approvals.briefFrom")}</span>
        <ul>
          {briefSources(brief).map((source) => (
            <li key={`${source.kind}:${source.id}`}>
              <Source
                source={source}
                siteId={siteId}
                onOpenOrder={onOpenOrder}
                onOpenSource={onOpenSource}
              />
            </li>
          ))}
        </ul>
        <time dateTime={brief.written_at}>
          {writtenText(brief.written_at, timeZone, new Date())}
        </time>
      </div>
    </section>
  );
}

function Source({
  source,
  siteId,
  onOpenOrder,
  onOpenSource,
}: {
  source: EvidenceSource;
  siteId: string;
  onOpenOrder: (id: string) => void;
  onOpenSource: OpenSource;
}) {
  const { kind, id } = source;
  const name = sourceName(source);
  if (kind === "work_order")
    return (
      <a className="nq-link" {...orderLink(siteId, id, onOpenOrder)}>
        {name}
      </a>
    );
  const open = kind === "approval" ? undefined : onOpenSource(kind);
  return open ? (
    <button type="button" className="nq-link" onClick={() => open(id)}>
      {name}
    </button>
  ) : (
    name
  );
}
