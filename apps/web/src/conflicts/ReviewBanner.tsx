import type { FieldReview } from "@hum/session";
import { createContext, useContext } from "react";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import type { LateCard, LateOnRecord } from "../review-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LateChip, NeedsReviewPill } from "./SheetParts.tsx";

export interface ReviewContextValue {
  review: (
    table: string,
    id: string,
  ) => { title: string; itemId: string | null } | null;
  onSettle: (itemId: string) => void;
  late: (table: string, id: string) => LateOnRecord | null;
  /** The record's open clashes, for field marks and pinned Activity rows (#235). */
  fields: (table: string, id: string) => FieldReview[];
  /** The clash a mark was pressed for: its Activity row takes focus once. */
  target: string | null;
  openReview: (conflictId: string) => void;
  landed: () => void;
  timeZone: string;
}

/** Each record's Needs review banner reads the shell's one copy of the site's conflicts. */
export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function ReviewBadge({ table, id }: { table: string; id: string }) {
  const context = useContext(ReviewContext);
  const late = context?.late(table, id);
  return (
    <>
      {context?.review(table, id) ? (
        <NeedsReviewPill className="review-chip" />
      ) : null}
      {late && late.open > 0 ? (
        <LateChip
          className="review-chip"
          label={
            late.held === late.open ? copy.awaitingApproval : copy.lateEntry
          }
        />
      ) : null}
    </>
  );
}

/**
 * A record's crimson `<Field> needs review` banner (DESIGN.md, On a record).
 * `Settle in Conflict Inbox` shows only to a person who may settle it.
 */
export function ReviewBanner({ table, id }: { table: string; id: string }) {
  const context = useContext(ReviewContext);
  const review = context?.review(table, id);
  if (!context) return null;
  return (
    <>
      {review ? (
        <ClashBanner review={review} onSettle={context.onSettle} />
      ) : null}
      <LateBanner
        late={context.late(table, id)}
        onOpen={context.onSettle}
        timeZone={context.timeZone}
      />
    </>
  );
}

function clock(iso: string, timeZone: string): string {
  const time = new Date(iso);
  if (!Number.isFinite(time.getTime())) return copy.timeUnavailable;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
}

function shownValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return copy.none;
  if (typeof value === "object" && "text" in value)
    return String((value as { text: unknown }).text);
  return typeof value === "object" ? copy.none : String(value);
}

/**
 * A late entry under the work order's status (#153): the amber chip, what
 * was entered, why it is late, and the device's time apart from Hum's.
 */
function LateEntryCard({
  card,
  timeZone,
}: {
  card: LateCard;
  timeZone: string;
}) {
  return (
    <li className="late-card">
      <div className="late-card-head">
        <LateChip
          label={card.approvalHold ? copy.awaitingApproval : copy.lateEntry}
        />
        <span className="late-card-why">{card.why}</span>
      </div>
      <dl className="late-card-rows">
        {card.rows.map((row) => (
          <div key={row.field} className="late-card-row">
            <dt>{row.field}</dt>
            <dd>{shownValue(row.now)}</dd>
          </div>
        ))}
      </dl>
      <p className="late-card-times">
        {copy.madeOnDevice(clock(card.made, timeZone))}
        {card.madeAhead ? ` · ${copy.clockAhead}` : ""}
        {" · "}
        {copy.reachedHum(clock(card.received, timeZone))}
      </p>
    </li>
  );
}

function LateBanner({
  late,
  onOpen,
  timeZone,
}: {
  late: LateOnRecord | null;
  onOpen: (itemId: string) => void;
  timeZone: string;
}) {
  if (!late) return null;
  const { itemId, rejected } = late;
  const lateOpen = late.open - late.held;
  return (
    <>
      {late.open > 0 ? (
        <section
          className="late-entries"
          aria-label={lateOpen === 0 ? copy.awaitingApproval : copy.lateEntry}
        >
          <div className="late-banner" role="status">
            <Icon id="warning" size={16} />
            <span className="late-banner-title">
              {[
                lateOpen === 0
                  ? null
                  : lateOpen === 1
                    ? copy.lateWaiting
                    : copy.lateWaitingMany(lateOpen),
                late.held > 0 ? copy.awaitingApproval : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {itemId !== null ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => onOpen(itemId)}
              >
                {copy.openInReviewQueue}
              </button>
            ) : null}
          </div>
          {late.cards.length > 0 ? (
            <ul className="late-cards">
              {late.cards.map((card) => (
                <LateEntryCard key={card.id} card={card} timeZone={timeZone} />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {rejected ? (
        <div className="late-banner" role="status">
          <Icon id="alert" size={16} />
          <span className="late-banner-title">
            {copy.yourLateRejected(rejected.by, rejected.reason)}
          </span>
        </div>
      ) : null}
    </>
  );
}

function ClashBanner({
  review,
  onSettle,
}: {
  review: { title: string; itemId: string | null };
  onSettle: (itemId: string) => void;
}) {
  const { itemId } = review;
  return (
    <div className="review-banner" role="status">
      <Icon id="alert" size={16} />
      <span className="review-banner-title">{review.title}</span>
      {itemId !== null ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onSettle(itemId)}
        >
          {copy.settleInInbox}
        </button>
      ) : null}
    </div>
  );
}
