import { t } from "@hum/i18n/web";
import {
  type PmCoverageAnswer,
  type PmDueFacts,
  pmBarText,
  pmCoverageBars,
  pmDoughnut,
  pmLevelText,
  pmPageText,
  pmSplitText,
} from "@hum/session";
import { type CSSProperties, type ReactNode, useId } from "react";
import {
  pmComplianceNothingDueText,
  pmComplianceRateText,
  pmComplianceStateText,
} from "../pm-compliance-copy.ts";
import { pmComplianceLook } from "../pm-compliance-model.ts";
import { Icon } from "../shell/Icon.tsx";

const RING = { size: 160, ring: 18 };

/** A card's head: what it is about, and what it covers under it. */
export function CardHead({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string | null;
  children?: ReactNode;
}) {
  return (
    <header className="pmp-card-head">
      <div>
        <h2>{title}</h2>
        {sub === null ? null : <p>{sub}</p>}
      </div>
      {children}
    </header>
  );
}

function ShowLink({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="pmp-link" onClick={onClick}>
      <Icon id="eye" size={14} stroke={2} />
      {children}
    </button>
  );
}

function Key({ hatched }: { hatched: boolean }) {
  return (
    <svg
      className={`pmp-key${hatched ? " is-missed" : ""}`}
      viewBox="0 0 10 10"
      width={10}
      height={10}
      aria-hidden="true"
    >
      <path d="M0 0H10V10H0Z" />
      {hatched ? (
        <path className="pmp-hatch" d="M0 5L5 0M0 10L10 0M5 10L10 5" />
      ) : null}
    </svg>
  );
}

/** DESIGN.md's one doughnut, for this card alone. The rows beside it say the same. */
function Doughnut({ facts }: { facts: PmDueFacts }) {
  const hatch = useId();
  const { due, counts } = facts.totals;
  const drawn = pmDoughnut({ on_time: counts.on_time, due, ...RING });
  if (!drawn) return null;
  return (
    <div className="pmp-doughnut" aria-hidden="true">
      <svg viewBox={`0 0 ${RING.size} ${RING.size}`} aria-hidden="true">
        <defs>
          <pattern
            id={hatch}
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="5" height="5" className="pmp-missed" />
            <path d="M2.5 0V5" className="pmp-hatch" />
          </pattern>
        </defs>
        {drawn.on_time ? <path d={drawn.on_time} className="pmp-met" /> : null}
        {drawn.missed ? (
          <path d={drawn.missed} fill={`url(#${hatch})`} />
        ) : null}
        {drawn.gaps ? <path d={drawn.gaps} className="pmp-gap" /> : null}
      </svg>
      <strong>{due}</strong>
      <span>{pmPageText.cyclesUnder(due)}</span>
    </div>
  );
}

export function DueCard({
  facts,
  part,
  fresh,
  dates,
  saved,
  controls,
  onShow,
}: {
  facts: PmDueFacts;
  /** Filters keep only part of the site, which has no target. */
  part: boolean;
  fresh: boolean;
  dates: string;
  /** When the numbers were saved, for a page with no connection. */
  saved: string | null;
  controls: ReactNode;
  onShow: () => void;
}) {
  const { totals, missed, target, state } = facts;
  const look = pmComplianceLook(state, fresh);
  const word = pmComplianceStateText(state);
  const targetText = part
    ? t("web.pm-compliance.part.target")
    : target === null
      ? null
      : pmPageText.target(target);
  const judged = (
    <p className="pmp-state">
      {part || word === null ? null : (
        <span className={look.tone ? `is-${look.tone}` : undefined}>
          {look.tone ? (
            <Icon
              id={look.tone === "amber" ? "warning" : "check"}
              size={14}
              stroke={2.2}
            />
          ) : null}
          {word}
        </span>
      )}
      {!part && word !== null && targetText !== null ? (
        <span className="pmp-dot" aria-hidden="true">
          ·
        </span>
      ) : null}
      {targetText}
    </p>
  );
  return (
    <section className="pmp-card">
      <CardHead title={pmPageText.dueTitle()} sub={pmPageText.dueDates(dates)}>
        <div className="pmp-controls">{controls}</div>
      </CardHead>
      {saved ? (
        <p className="pmp-saved" role="status">
          <Icon id="wifi-off" size={14} />
          {saved}
        </p>
      ) : null}
      {totals.rate === null ? (
        <div className="pmp-card-body is-nothing">
          <h3>{t("web.pm-compliance.nothingDueTitle")}</h3>
          <p>
            {pmComplianceNothingDueText(
              totals.counts.paused,
              totals.counts.switched_off,
            )}
          </p>
          {judged}
        </div>
      ) : (
        <>
          <div className="pmp-card-body">
            <Doughnut facts={facts} />
            <div className="pmp-result">
              <p className="sr-only">{pmPageText.summary(facts)}</p>
              <p className="pmp-figure" aria-hidden="true">
                <strong>{pmComplianceRateText(totals.rate)}</strong>
                {pmPageText.onTimeBeside()}
              </p>
              {judged}
              <dl className="pmp-slices">
                <div>
                  <Key hatched={false} />
                  <dt>{pmPageText.onTime()}</dt>
                  <dd>{totals.counts.on_time}</dd>
                </div>
                <div>
                  <Key hatched />
                  <dt>{pmPageText.notOnTime()}</dt>
                  <dd>{missed}</dd>
                </div>
              </dl>
            </div>
          </div>
          <footer className="pmp-card-foot">
            <p>{missed > 0 ? pmSplitText(facts) : pmPageText.noneMissed()}</p>
            {missed > 0 ? (
              <ShowLink onClick={onShow}>
                {pmPageText.showMissed(missed)}
              </ShowLink>
            ) : null}
          </footer>
        </>
      )}
    </section>
  );
}

export function CoverCard({
  shown,
  site,
  onShow,
}: {
  /** Coverage inside Assets and Locations. */
  shown: PmCoverageAnswer;
  site: PmCoverageAnswer;
  onShow: () => void;
}) {
  const { counts } = shown;
  const bars = pmCoverageBars(shown, site);
  const critical = bars.find((bar) => bar.level === "A")?.gaps ?? 0;
  // Every bar leaves the longest count its room, so they keep one scale.
  const digits = Math.max(...bars.map((bar) => String(bar.gaps).length), 1);
  return (
    <section className="pmp-card">
      <CardHead
        title={pmPageText.coverTitle()}
        sub={pmPageText.coverNow(shown)}
      >
        <p className="pmp-quiet">{pmPageText.coverLive()}</p>
      </CardHead>
      <div className="pmp-card-body">
        <div className="pmp-gaps">
          <p className="pmp-figure">
            <strong>{counts.gaps}</strong>
            {pmPageText.ofInService(counts.in_service)}
          </p>
          {critical > 0 ? (
            <p className="pmp-state">
              <span className="is-amber">
                <Icon id="warning" size={14} stroke={2.1} />
                {pmPageText.atA(critical)}
              </span>
            </p>
          ) : counts.gaps === 0 ? (
            <p className="pmp-state is-sentence">
              {counts.in_service > 0 ? (
                <Icon id="check" size={14} stroke={2.2} />
              ) : null}
              {counts.in_service > 0
                ? pmPageText.allCovered()
                : pmPageText.noMachines()}
            </p>
          ) : null}
        </div>
        {counts.gaps > 0 ? (
          <ul
            className="pmp-bars"
            style={{ "--pmp-digits": digits } as CSSProperties}
          >
            {bars.map((bar) => (
              <li key={bar.level ?? "none"}>
                <span className="sr-only">
                  {pmBarText(bar.level, bar.gaps)}
                </span>
                <span
                  className={`pmp-bar-name${bar.level === "A" ? " is-a" : bar.level === null ? " is-none" : ""}`}
                  aria-hidden="true"
                >
                  {pmLevelText(bar.level)}
                </span>
                <span className="pmp-bar" aria-hidden="true">
                  <span style={{ flexBasis: `${bar.share * 100}%` }} />
                  <strong>{bar.gaps}</strong>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <footer className="pmp-card-foot">
        <p>{pmPageText.coverFoot(shown)}</p>
        {counts.gaps > 0 ? (
          <ShowLink onClick={onShow}>
            {pmPageText.showGaps(counts.gaps)}
          </ShowLink>
        ) : null}
      </footer>
    </section>
  );
}
