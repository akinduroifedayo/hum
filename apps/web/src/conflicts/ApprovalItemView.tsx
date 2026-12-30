import { t } from "@hum/i18n/web";
import {
  type ApprovalItem,
  labourEstimateText,
  siteDayTime,
  workTypeLabels,
} from "@hum/session";
import type { ReactNode, Ref } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import {
  askedApproverText,
  askedByText,
  changeLine,
  costText,
  type Foot,
  matchedLines,
  readinessHeading,
  reservedText,
  type SeenChange,
} from "../approvals-model.ts";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { checkIcon, checkRows } from "../readiness-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { codeOf } from "../work-orders-model.ts";

/** One approval's facts, in the order DESIGN.md "The item" gives them. */
export function ApprovalItemView({
  item,
  timeZone,
  pushed,
  titleRef,
  head,
  aside,
  brief,
  similar,
  onOpenOrder,
}: {
  item: ApprovalItem;
  timeZone: string;
  pushed: boolean;
  titleRef: Ref<HTMLHeadingElement>;
  head: ReactNode;
  /** The side column, where the page has no room for one. */
  aside: ReactNode;
  /** With AI on, once it is written (#1492). */
  brief?: ReactNode;
  similar?: ReactNode;
  onOpenOrder: () => void;
}) {
  const { work_order, facts, asset, location } = item;
  const Title = pushed ? "h1" : "h2";
  const Section = pushed ? "h2" : "h3";
  const titleId = `apv-title-${item.approval_id}`;
  const place = [asset?.name, location?.name].filter(Boolean).join(" · ");
  return (
    <article className="inbox-sheet-body apv-item" aria-labelledby={titleId}>
      {head}
      <div className="inbox-record">
        <span className="inbox-record-tile" aria-hidden="true">
          <Icon id="asset" size={22} />
        </span>
        <span className="inbox-record-text">
          <Title
            id={titleId}
            ref={titleRef}
            tabIndex={-1}
            className="inbox-sheet-title apv-title"
            title={work_order.title}
          >
            {work_order.title}
          </Title>
          <WordsBy by={work_order.title_by} />
          <span className="inbox-meta apv-where">
            <span className="hum-tag-id">{codeOf(work_order)}</span>
            {place ? <span>{place}</span> : null}
          </span>
          <button type="button" className="wo-link" onClick={onOpenOrder}>
            {t("web.approvals.openOrder")}
          </button>
        </span>
      </div>
      {brief}
      <dl className="apv-facts" aria-label={t("web.approvals.facts")}>
        <div className="is-cost">
          <dt>{t("web.estimatedCost.label")}</dt>
          <dd>{costText(item)}</dd>
        </div>
        <div>
          <dt>{t("web.approvals.reservedParts")}</dt>
          <dd>{reservedText(facts.reserved_parts, item.currency)}</dd>
        </div>
        <div>
          <dt>{t("web.approvals.labourHours")}</dt>
          <dd>{labourEstimateText(facts.labour_hours)}</dd>
        </div>
        <div>
          <dt>{t("web.approvals.finishBy")}</dt>
          <dd>{siteDayTime(facts.finish_by, timeZone)}</dd>
        </div>
      </dl>
      <section
        className="apv-panel"
        aria-labelledby={`apv-why-${item.approval_id}`}
      >
        <Section
          id={`apv-why-${item.approval_id}`}
          className="hum-type-title-section"
        >
          {t("web.approvals.why")}
        </Section>
        <p className={facts.description ? "apv-words" : "apv-quiet"}>
          {facts.description ?? t("web.approvals.noDescription")}{" "}
          <WordsBy by={facts.description_by} />
        </p>
        <p className="apv-quiet">
          {[
            askedByText(item),
            workTypeLabels[facts.work_type],
            t("web.approvals.priority", { p: facts.priority }),
          ].join(" · ")}
        </p>
      </section>
      {aside ? <div className="apv-panel">{aside}</div> : null}
      {similar}
    </article>
  );
}

/** `Why you’re asked`, or `About this approval` for an Admin who isn't. */
export function ApprovalAside({
  item,
  timeZone,
  pushed,
}: {
  item: ApprovalItem;
  timeZone: string;
  /** Under a pushed item's title, which is the page's own. */
  pushed: boolean;
}) {
  const Section = pushed ? "h2" : "h3";
  const { you } = item;
  const asked = you.as !== null || you.barred_own_request;
  const matched = matchedLines(item);
  const readiness = readinessHeading(item);
  const rows: [label: string, value: ReactNode][] = [
    [t("web.approvals.rule"), item.rule.name],
    ...(matched.length > 0
      ? [
          [
            t("web.approvals.matched"),
            matched.map((line) => (
              <span key={line} className="apv-matched">
                {line}
              </span>
            )),
          ] as [string, ReactNode],
        ]
      : []),
    [
      t("web.approvals.asked"),
      `${item.asked_by.kind === "person" ? item.asked_by.name : askedByText(item)}, ${siteDayTime(item.asked_at, timeZone)}`,
    ],
    // Who was asked, by the record. The foot says who can answer now.
    [t("web.approvals.approver"), askedApproverText(item)],
    [t("web.approvals.backup"), item.asked.backup.name],
  ];
  return (
    <>
      <Section className="hum-type-title-section">
        {asked ? t("web.approvals.whyAsked") : t("web.approvals.about")}
      </Section>
      <dl className="inbox-kv is-rail apv-asked">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {readiness ? (
        <section className="apv-checks">
          <Section className="hum-type-title-section">{readiness}</Section>
          <ul>
            {checkRows(item.readiness, timeZone).map((row) => (
              <li key={row.check} data-met={row.met}>
                <Icon id={checkIcon(row.check)} size={16} />
                <div>
                  <strong>{row.label}</strong>
                  <span className="nq-check-state">
                    {row.met ? <Icon id="check-circle" size={14} /> : null}
                    {row.state}
                  </span>
                  {row.marked && row.by && !row.met ? (
                    <span>{row.by}</span>
                  ) : null}
                  {row.note ? <span>{row.note}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** What was typed and never sent, whole, with a way to take it along. */
export function UnsentReason({ reason }: { reason: string }) {
  return (
    <div className="apv-unsent">
      <p>{t("web.approvals.unsent")}</p>
      <blockquote>{t("web.approvals.quoted", { reason })}</blockquote>
      <CopyButton
        label={t("web.approvals.copyReason")}
        onCopy={() => copyText(Promise.resolve(reason))}
      />
    </div>
  );
}

/**
 * The foot stays in view and is the only place that answers. It has buttons
 * only while this person can decide the item above it. The page reads its
 * changes out, so nothing here is a live region of its own.
 */
export function ApprovalFoot({
  item,
  foot,
  changes,
  unsent,
  timeZone,
  online,
  sending,
  unknown,
  notRecorded,
  checking,
  settling,
  mayReassign,
  onApprove,
  onReject,
  onReassign,
  onCheck,
  onNext,
}: {
  item: ApprovalItem;
  foot: Foot;
  changes: readonly SeenChange[];
  /** A typed reason that can't be sent any more. */
  unsent: string;
  timeZone: string;
  online: boolean;
  sending: boolean;
  /** The last answer's own answer never came. */
  unknown: boolean;
  /** Hum refused the last answer, and these are still the facts it was for. */
  notRecorded: boolean;
  checking: boolean;
  /** The facts moved a moment ago, so a press meant for the old ones does nothing. */
  settling: boolean;
  mayReassign: boolean;
  onApprove: () => void;
  onReject: () => void;
  onReassign: () => void;
  onCheck: () => void;
  onNext: (() => void) | null;
}) {
  const now = new Date();
  if (foot.kind === "over")
    return (
      <footer ref={liftToast} className="apv-foot">
        <div className="apv-foot-text">
          <p className="apv-foot-title">{foot.title}</p>
          {foot.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {foot.reason ? (
            <blockquote>
              {t("web.approvals.quoted", { reason: foot.reason })}
            </blockquote>
          ) : null}
          {unsent ? <UnsentReason reason={unsent} /> : null}
        </div>
        {onNext ? (
          <div className="apv-foot-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onNext}
            >
              {t("web.approvals.next")}
            </button>
          </div>
        ) : null}
      </footer>
    );
  if (unknown || notRecorded)
    return (
      <footer ref={liftToast} className="apv-foot">
        <p className="apv-foot-text is-amber">
          {unknown
            ? t("web.approvals.unknown")
            : t("web.approvals.notRecorded")}
        </p>
        <div className="apv-foot-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            aria-busy={checking || undefined}
            onClick={onCheck}
          >
            {checking
              ? t("web.approvals.checking")
              : t("web.approvals.checkAgain")}
          </button>
        </div>
      </footer>
    );
  const decides = foot.kind === "decide";
  return (
    <footer ref={liftToast} className="apv-foot">
      <div className="apv-foot-text">
        {changes.map((change) => (
          <p key={change.field} className="apv-changed">
            {changeLine(change, item, timeZone, now)}
          </p>
        ))}
        {decides && foot.own ? <p>{t("web.approvals.own")}</p> : null}
        <p
          className={
            foot.kind === "waits" && foot.nobody ? "is-amber" : undefined
          }
        >
          {foot.text}
        </p>
        {!decides && unsent ? <UnsentReason reason={unsent} /> : null}
      </div>
      {decides ? (
        <div className="apv-foot-actions">
          {mayReassign ? (
            <MenuTrigger>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || sending}
              >
                {t("web.approvals.more")}
              </button>
              <Menu placement="top end" aria-label={t("web.approvals.more")}>
                <MenuItem id="reassign" onAction={onReassign}>
                  {t("web.approvals.reassignOpen")}
                </MenuItem>
              </Menu>
            </MenuTrigger>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online || sending}
            aria-disabled={settling || undefined}
            onClick={settling ? undefined : onReject}
          >
            {t("web.approvals.rejectOpen")}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            disabled={!online}
            aria-disabled={sending || settling || undefined}
            aria-busy={sending || undefined}
            onClick={sending || settling ? undefined : onApprove}
          >
            {sending ? (
              <>
                <span className="hum-spinner" aria-hidden="true" />
                {t("web.approvals.approving")}
              </>
            ) : (
              t("web.approvals.approve")
            )}
          </button>
        </div>
      ) : mayReassign ? (
        <div className="apv-foot-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            onClick={onReassign}
          >
            {t("web.approvals.reassignOpen")}
          </button>
        </div>
      ) : null}
    </footer>
  );
}
