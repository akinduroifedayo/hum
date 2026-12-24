import { t } from "@hum/i18n/web";
import {
  type IntervalEvidenceRow,
  type IntervalNextDue,
  type IntervalProposalView,
  intervalDecisionButtons,
  intervalEvidenceHead,
  intervalEvidenceRows,
  intervalHeading,
  intervalLine,
  intervalLoadFailed,
  intervalNarrowFoot,
  intervalNextDueLines,
  intervalOffline,
  intervalProposalFoot,
  intervalProposalHead,
  intervalReadingDetails,
  intervalShortRows,
  intervalSides,
  intervalSpoken,
  intervalWhy,
  pmAfterSave,
  pmControlText,
  pmDraftReviewCopy,
  pmNamed,
} from "@hum/session";
import { type ReactNode, useCallback, useId, useState } from "react";
import { Badge } from "@/badge.tsx";
import {
  type IntervalDecision,
  type IntervalNotice,
  type IntervalReads,
  intervalCard,
  intervalNextDueAt,
  intervalNotice,
} from "../pm-interval-model.ts";
import type { PmDetail } from "../pms-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailedPill, TryAgain } from "../shell/States.tsx";
import {
  IntervalReadingLinks,
  type OpenReading,
  type ReadingFocus,
} from "./IntervalReadingLinks.tsx";
import { type IntervalLeft, PmIntervalDialog } from "./PmIntervalDialogs.tsx";
import { AiMark } from "./pm-drafts/AiMark.tsx";
import { useWidth } from "./pm-drafts/use-width.ts";
import { type Pms, usePmRead } from "./usePms.ts";

type EvidenceRecord = IntervalEvidenceRow["records"][number];

function Chips({
  records,
  focusFrom,
  onOpen,
}: {
  records: readonly EvidenceRecord[];
  /** The first chip a press on `+3 more` revealed; it takes the focus. */
  focusFrom?: number;
  onOpen: (id: string) => void;
}) {
  return records.map((record, i) => (
    <button
      key={record.id}
      type="button"
      className="hum-tag-id pm-interval-chip"
      aria-label={pmControlText.openOrder(record.code)}
      // biome-ignore lint/a11y/noAutofocus: the pressed button is gone
      autoFocus={i === focusFrom}
      onClick={() => onOpen(record.id)}
    >
      {record.code ?? t("web.pms.openOrder")}
    </button>
  ));
}

function OpenRecords({
  label,
  name,
  shown,
  controls,
  onToggle,
}: {
  label: string;
  name: string;
  shown: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="pm-interval-open"
      aria-label={`${label}, ${name}`}
      aria-expanded={shown}
      aria-controls={shown ? controls : undefined}
      onClick={onToggle}
    >
      {label}
    </button>
  );
}

function WideRow({
  row,
  onOpen,
  readings,
  focusReading,
  onReadingRestored,
  onOpenReading,
}: {
  row: IntervalEvidenceRow;
  onOpen: (id: string) => void;
  readings: ReturnType<typeof intervalReadingDetails>;
  focusReading?: ReadingFocus;
  onReadingRestored: () => void;
  onOpenReading: OpenReading;
}) {
  const [shown, setShown] = useState(focusReading !== undefined);
  const id = useId();
  return (
    <li className="pm-interval-row">
      <span className="pm-interval-label">{row.label}</span>
      <span className="pm-interval-line">{row.line}</span>
      {row.open ? (
        <span className="pm-interval-records">
          <OpenRecords
            label={row.open}
            name={row.label}
            shown={shown}
            controls={id}
            onToggle={() => setShown(!shown)}
          />
        </span>
      ) : row.chips.length > 0 ? (
        <span id={id} className="pm-interval-records">
          <Chips
            records={shown ? row.records : row.chips}
            focusFrom={shown ? row.chips.length : undefined}
            onOpen={onOpen}
          />
          {row.more && !shown ? (
            <OpenRecords
              label={row.more}
              name={row.label}
              shown={false}
              controls={id}
              onToggle={() => setShown(true)}
            />
          ) : null}
        </span>
      ) : null}
      {row.open && shown ? (
        <span id={id} className="pm-interval-records is-revealed">
          {readings ? (
            <IntervalReadingLinks
              readings={readings}
              onOpen={onOpenReading}
              focus={focusReading}
              onRestored={onReadingRestored}
            />
          ) : (
            <Chips records={row.records} onOpen={onOpen} />
          )}
        </span>
      ) : null}
    </li>
  );
}

function NarrowRow({
  row,
  onOpen,
  readings,
  focusReading,
  onReadingRestored,
  onOpenReading,
}: {
  row: ReturnType<typeof intervalShortRows>[number];
  onOpen: (id: string) => void;
  readings: ReturnType<typeof intervalReadingDetails>;
  focusReading?: ReadingFocus;
  onReadingRestored: () => void;
  onOpenReading: OpenReading;
}) {
  const [shown, setShown] = useState(focusReading !== undefined);
  const id = useId();
  return (
    <li className="pm-interval-row">
      <span className="pm-interval-line">{row.narrow}</span>
      {row.open ? (
        <OpenRecords
          label={row.open}
          name={row.label}
          shown={shown}
          controls={id}
          onToggle={() => setShown(!shown)}
        />
      ) : null}
      {shown ? (
        <span id={id} className="pm-interval-records is-revealed">
          {readings ? (
            <IntervalReadingLinks
              readings={readings}
              onOpen={onOpenReading}
              focus={focusReading}
              onRestored={onReadingRestored}
            />
          ) : (
            <Chips records={row.records} onOpen={onOpen} />
          )}
        </span>
      ) : null}
    </li>
  );
}

function Sides({ proposal }: { proposal: IntervalProposalView }) {
  const { from, to } = intervalSides(proposal, proposal.evidence.meter, {
    inside: false,
  });
  return (
    <span className="pm-interval-sides" aria-hidden="true">
      <span className="pm-interval-from">{from}</span>
      <span>→</span>
      <span>{to}</span>
    </span>
  );
}

function ProposalCard({
  proposal,
  nextDue,
  mayDecide,
  onDecide,
  onOpenWorkOrder,
  onOpenReading,
  focusReading,
  onReadingRestored,
}: {
  proposal: IntervalProposalView;
  nextDue: IntervalNextDue | null;
  mayDecide: boolean;
  onDecide: (decision: IntervalDecision) => void;
  onOpenWorkOrder: (id: string) => void;
  onOpenReading: OpenReading;
  focusReading?: ReadingFocus;
  onReadingRestored: () => void;
}) {
  const narrow = useWidth() === "narrow";
  const titleId = useId();
  const { evidence } = proposal;
  const readings = intervalReadingDetails(evidence.reading);
  const words = intervalDecisionButtons();
  const sides = intervalHeading(proposal);
  const evidenceHead = intervalEvidenceHead(proposal.evidence_count);
  const buttons = mayDecide ? (
    <div className="pm-interval-actions">
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() => onDecide("dismiss")}
      >
        {words.dismiss}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() => onDecide("approve")}
      >
        <Icon id="check" size={16} />
        {words.approve}
      </button>
    </div>
  ) : null;

  return (
    <section className="pm-interval lift" aria-labelledby={titleId}>
      <div className="pm-interval-head">
        <div className="pm-interval-words">
          <p className="pm-interval-from-hum">
            <AiMark>{pmDraftReviewCopy.aiChip}</AiMark>
            {intervalProposalHead(proposal.proposed_at, proposal.time_zone)}
          </p>
          <h2 id={titleId} className="pm-interval-title">
            <span className="sr-only">
              {intervalSpoken(proposal, evidence.meter)}
            </span>
            {narrow ? (
              <span className="pm-interval-stack" aria-hidden="true">
                <span className="pm-interval-from">{sides.now}</span>
                <span>{sides.proposed}</span>
              </span>
            ) : (
              <Sides proposal={proposal} />
            )}
          </h2>
          {nextDue
            ? intervalNextDueLines(nextDue, evidence.meter).map((line) => (
                <p key={line}>{line}</p>
              ))
            : null}
          <p>{intervalWhy(proposal)}</p>
        </div>
        {narrow ? null : buttons}
      </div>
      {narrow ? null : <h3 className="pm-interval-evidence">{evidenceHead}</h3>}
      <ul className="pm-interval-rows" aria-label={evidenceHead}>
        {narrow
          ? intervalShortRows(evidence).map((row) => (
              <NarrowRow
                key={row.kind}
                row={row}
                onOpen={onOpenWorkOrder}
                readings={row.kind === "reading" ? readings : null}
                onOpenReading={onOpenReading}
                onReadingRestored={onReadingRestored}
                focusReading={row.kind === "reading" ? focusReading : undefined}
              />
            ))
          : intervalEvidenceRows(evidence).map((row) => (
              <WideRow
                key={row.kind}
                row={row}
                onOpen={onOpenWorkOrder}
                readings={row.kind === "reading" ? readings : null}
                onOpenReading={onOpenReading}
                onReadingRestored={onReadingRestored}
                focusReading={row.kind === "reading" ? focusReading : undefined}
              />
            ))}
      </ul>
      {narrow ? buttons : null}
      {mayDecide ? (
        <p className="pm-interval-foot">
          {narrow ? intervalNarrowFoot(proposal) : intervalProposalFoot()}
        </p>
      ) : null}
    </section>
  );
}

function PlainCard({ children }: { children: ReactNode }) {
  return <section className="pm-interval is-plain">{children}</section>;
}

function OfflineCard({
  proposal,
  mayDecide,
}: {
  proposal: IntervalProposalView;
  mayDecide: boolean;
}) {
  const words = intervalOffline();
  return (
    <PlainCard>
      <Badge color="neutral" icon="wifi-off">
        {words.title}
      </Badge>
      <h2 className="pm-interval-title">
        <span className="sr-only">
          {intervalSpoken(proposal, proposal.evidence.meter)}
        </span>
        <span aria-hidden="true">
          {intervalLine(proposal, proposal.evidence.meter)}
        </span>
      </h2>
      {mayDecide ? <p className="pm-muted">{words.body}</p> : null}
    </PlainCard>
  );
}

export function PmIntervalProposal({
  pms,
  detail,
  timeZone,
  notify,
  onOpenWorkOrder,
}: {
  pms: Pms;
  detail: PmDetail;
  timeZone: string;
  notify: (message: string) => void;
  onOpenWorkOrder: (id: string) => void;
}) {
  const { api, siteId, online } = pms;
  const { id, version } = detail.pm;
  const load = useCallback(
    () => api.intervalProposal(siteId, id),
    [api, siteId, id],
  );
  const key = `${siteId}/${id}/${version}`;
  const read = usePmRead(key, true, online, load, pms.onSignedOut);
  const [retried, setRetried] = useState<string | null>(null);
  const [deniedId, setDeniedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<IntervalNotice | null>(null);
  const [deciding, setDeciding] = useState<{
    decision: IntervalDecision;
    proposal: IntervalProposalView;
  } | null>(null);
  const card = intervalCard({
    saved: read.saved?.value,
    failed: read.failed,
    retrying: retried === key,
    online,
    mayBuild: pms.may.build,
    deniedId,
  });
  const evidenceReturn =
    pms.intervalEvidenceReturn?.siteId === siteId &&
    card.kind === "card" &&
    pms.intervalEvidenceReturn.proposalId === card.proposal.id
      ? pms.intervalEvidenceReturn
      : null;
  const activeDecision =
    deciding ??
    (evidenceReturn?.from === "approval" &&
    card.kind === "card" &&
    card.mayDecide
      ? { decision: "approve" as const, proposal: card.proposal }
      : null);
  const visitEvidence = (
    orderId: string,
    proposalId: string,
    from: "approval" | "readings",
    scrollTop: number,
  ) => {
    pms.setIntervalEvidenceReturn({
      siteId,
      proposalId,
      orderId,
      from,
      scrollTop,
    });
    onOpenWorkOrder(orderId);
  };
  const nextDueOf = (proposal: IntervalProposalView) =>
    intervalNextDueAt(proposal, detail, {
      now: new Date(),
      timeZone,
      siteShare: pms.siteShare,
    });
  const reads: IntervalReads = {
    detail: async () => {
      const result = await api.detail(siteId, id);
      if (result.ok) pms.detail.put(result.value);
      return result;
    },
    proposal: load,
  };

  function left(decision: IntervalDecision, answer: IntervalLeft) {
    setDeciding(null);
    pms.setIntervalEvidenceReturn(null);
    if (answer.kind === "signed_out") return pms.onSignedOut();
    if (answer.kind === "refused" && answer.refusal.kind === "not_allowed") {
      setDeniedId(activeDecision?.proposal.id ?? null);
      pms.deny("build");
      notify(t("web.pms.intervalNotAllowed"));
      return;
    }
    read.put(null);
    read.reload();
    pms.list.reload();
    if (answer.kind === "refused") {
      if (answer.refusal.kind !== "not_allowed")
        setNotice(intervalNotice(answer.refusal, timeZone));
      pms.detail.reload();
      return;
    }
    if (answer.detail) pms.detail.put(answer.detail);
    else pms.detail.reload();
    if (decision === "dismiss") return notify(t("web.pms.intervalDismissed"));
    notify(t("web.pms.saved"));
    if (!answer.detail) return;
    const outcome = pmAfterSave(answer.detail, { apply: pms.may.apply });
    pms.setAfterSave(outcome.kind === "none" ? null : { pmId: id, outcome });
  }

  const failed = intervalLoadFailed();
  return (
    <>
      {notice ? (
        <div className="pm-form-note is-alert pm-interval-notice" role="alert">
          <Icon id="alert" size={16} />
          <div>
            <p className="pm-form-note-title">{notice.title}</p>
            {notice.body ? <p>{notice.body}</p> : null}
          </div>
        </div>
      ) : null}
      {card.kind === "failed" ? (
        <PlainCard>
          <LoadFailedPill />
          <h2 className="pm-interval-title">{failed.title}</h2>
          <TryAgain
            label={failed.retry}
            busy={read.busy}
            onClick={() => {
              setRetried(key);
              read.reload();
            }}
          />
        </PlainCard>
      ) : card.kind === "offline" ? (
        <OfflineCard proposal={card.proposal} mayDecide={card.mayDecide} />
      ) : card.kind === "card" ? (
        <ProposalCard
          proposal={card.proposal}
          nextDue={nextDueOf(card.proposal)}
          mayDecide={card.mayDecide}
          onDecide={(decision) => {
            setNotice(null);
            pms.setIntervalEvidenceReturn(null);
            setDeciding({ decision, proposal: card.proposal });
          }}
          onOpenWorkOrder={onOpenWorkOrder}
          onOpenReading={(orderId, scrollTop) =>
            visitEvidence(orderId, card.proposal.id, "readings", scrollTop)
          }
          focusReading={
            evidenceReturn?.from === "readings" ? evidenceReturn : undefined
          }
          onReadingRestored={() => pms.setIntervalEvidenceReturn(null)}
        />
      ) : null}
      {activeDecision ? (
        <PmIntervalDialog
          decision={activeDecision.decision}
          proposal={activeDecision.proposal}
          nextDue={nextDueOf(activeDecision.proposal)}
          online={online}
          send={(reason) =>
            activeDecision.decision === "approve"
              ? api.approveInterval(siteId, id, activeDecision.proposal.id)
              : api.dismissInterval(
                  siteId,
                  id,
                  activeDecision.proposal.id,
                  reason,
                )
          }
          reads={reads}
          onLeft={(answer) => left(activeDecision.decision, answer)}
          pmName={pmNamed(detail.pm)}
          onOpenReading={(orderId, scrollTop) =>
            visitEvidence(
              orderId,
              activeDecision.proposal.id,
              "approval",
              scrollTop,
            )
          }
          focusReading={
            evidenceReturn?.from === "approval" ? evidenceReturn : undefined
          }
          onClose={() => {
            setDeciding(null);
            pms.setIntervalEvidenceReturn(null);
          }}
        />
      ) : null}
    </>
  );
}
