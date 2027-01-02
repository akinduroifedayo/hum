import { t } from "@hum/i18n/session";
import {
  COST_CHARGES,
  COST_COLUMNS,
  type CostCharge,
  type CostChargeGroup,
  type CostCharges,
  type CostOpen,
  type CostTarget,
  costFirstCharges,
  costGroupText,
  costShowAllText,
} from "@hum/session/cost-page";
import { Fragment, type MouseEvent, type RefObject, useState } from "react";
import { Icon } from "../../shell/Icon.tsx";

export type OpenRecord = (to: CostTarget, from: string) => void;

/** What takes focus from a control that is about to go. */
export type NextFocus = () => HTMLElement | null | undefined;
type Press = MouseEvent<HTMLButtonElement>;

export function useFirstCharges(
  { groups, count }: CostCharges,
  next: NextFocus,
) {
  const [all, setAll] = useState(false);
  const show = ({ currentTarget }: Press) => {
    // The button goes once pressed. What was being read stays where it is.
    if (document.activeElement === currentTarget)
      next()?.focus({ preventScroll: true });
    setAll(true);
  };
  return {
    groups: all ? groups : costFirstCharges(groups),
    more: !all && count > COST_CHARGES ? { count, show } : null,
  };
}

export function ShowAll({
  count,
  onClick,
}: {
  count: number;
  onClick: (press: Press) => void;
}) {
  return (
    <button type="button" className="crp-link" onClick={onClick}>
      {costShowAllText(count)}
    </button>
  );
}

/** A charge's words; the whole row opens the record it is on. */
function ChargeText({
  charge,
  onOpen,
}: {
  charge: CostCharge;
  onOpen: OpenRecord | undefined;
}) {
  const { to } = charge;
  return to && onOpen ? (
    <button
      type="button"
      className="crp-row-button crp-charge-text"
      onClick={() => onOpen(to, charge.id)}
    >
      {charge.text}
    </button>
  ) : (
    <span className="crp-charge-text">{charge.text}</span>
  );
}

const canOpen = (charge: CostCharge, onOpen: OpenRecord | undefined) =>
  charge.to && onOpen ? <Icon id="chevron-right" size={16} /> : null;

function GroupTitle({
  group,
  onOpen,
  by,
}: {
  group: CostChargeGroup;
  onOpen: OpenRecord | undefined;
  /** What was opened, which the group needn't name again. */
  by: CostOpen["by"];
}) {
  const { job } = group;
  return (
    <span className="crp-group-name">
      <b>{costGroupText(group, by)}</b>
      {job?.title ? <span>{job.title}</span> : null}
      {job ? (
        onOpen ? (
          <button
            type="button"
            className="crp-code"
            onClick={() =>
              onOpen({ record: "work_order", id: job.id }, group.key)
            }
          >
            {job.code}
          </button>
        ) : (
          <span className="crp-code">{job.code}</span>
        )
      ) : null}
    </span>
  );
}

/** An opened row's charges, in the table's own columns. */
export function ChargeTableRows({
  charges,
  after,
  next,
  onOpen,
}: {
  charges: CostCharges;
  /** How many columns follow the total. */
  after: number;
  next: NextFocus;
  onOpen: OpenRecord | undefined;
}) {
  const { groups, more } = useFirstCharges(charges, next);
  return (
    <>
      {groups.map((group) => (
        <Fragment key={group.key}>
          <tr className="crp-group" data-record={group.key}>
            <th scope="row" colSpan={5}>
              <GroupTitle group={group} onOpen={onOpen} by="asset" />
            </th>
            <td className="crp-strong">{group.subtotal}</td>
            <td colSpan={after} />
          </tr>
          {group.charges.map((charge) => (
            <tr
              key={charge.id}
              className="crp-charge"
              data-record={charge.id}
              data-excluded={charge.excluded || undefined}
            >
              <th scope="row">
                <span className="crp-charge-name">
                  <span className="crp-charge-date">{charge.date}</span>
                  <ChargeText charge={charge} onOpen={onOpen} />
                </span>
              </th>
              {COST_COLUMNS.map((kind) => (
                <td key={kind}>{kind === charge.kind ? charge.amount : ""}</td>
              ))}
              <td>{charge.note}</td>
              <td colSpan={after} className="crp-go">
                {canOpen(charge, onOpen)}
              </td>
            </tr>
          ))}
        </Fragment>
      ))}
      {more ? (
        <tr className="crp-more">
          <td colSpan={6 + after}>
            <ShowAll count={more.count} onClick={more.show} />
          </td>
        </tr>
      ) : null}
      {charges.none ? (
        <tr className="crp-more">
          <td colSpan={6 + after}>{charges.none}</td>
        </tr>
      ) : null}
    </>
  );
}

/** Charges under a band that names them, for everything but a table's row. */
export function ChargePanel({
  charges,
  id,
  onOpen,
  onDates,
  onClose,
  heading,
  by,
}: {
  charges: CostCharges;
  id: string;
  onOpen: OpenRecord | undefined;
  onDates: (earlier: boolean) => void;
  onClose?: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
  by: CostOpen["by"];
}) {
  const { other } = charges;
  return (
    <section className="crp-panel" id={id} aria-label={charges.title}>
      <div className="crp-band">
        <h3 tabIndex={-1} ref={heading}>
          {charges.title}
        </h3>
        {other ? (
          <button
            type="button"
            className="crp-link"
            onClick={() => onDates(other.earlier)}
          >
            {other.label}
          </button>
        ) : null}
        <span className="crp-band-total">{charges.total}</span>
        {onClose ? (
          <button
            type="button"
            className="crp-close"
            aria-label={t("session.cost-page.close")}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        ) : null}
      </div>
      {/* A new list starts at its first charges. */}
      <PanelCharges
        key={charges.title}
        charges={charges}
        by={by}
        next={() => heading.current}
        onOpen={onOpen}
      />
    </section>
  );
}

function PanelCharges({
  charges,
  by,
  next,
  onOpen,
}: {
  charges: CostCharges;
  by: CostOpen["by"];
  next: NextFocus;
  onOpen: OpenRecord | undefined;
}) {
  const { groups, more } = useFirstCharges(charges, next);
  return (
    <>
      {groups.map((group) => (
        <div key={group.key} className="crp-panel-group">
          <div className="crp-panel-head" data-record={group.key}>
            <GroupTitle group={group} onOpen={onOpen} by={by} />
            <span className="crp-strong">{group.subtotal}</span>
          </div>
          <ul>
            {group.charges.map((charge) => (
              <li
                key={charge.id}
                data-record={charge.id}
                data-excluded={charge.excluded || undefined}
              >
                <span className="crp-charge-date">{charge.date}</span>
                <ChargeText charge={charge} onOpen={onOpen} />
                <span className="crp-charge-kind">{charge.kindName}</span>
                <span className="crp-charge-meta">{charge.meta}</span>
                <span className="crp-charge-note">{charge.note}</span>
                <span className="crp-charge-amount">{charge.amount}</span>
                <span className="crp-go">{canOpen(charge, onOpen)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {more ? (
        <p className="crp-panel-more">
          <ShowAll count={more.count} onClick={more.show} />
        </p>
      ) : null}
      {charges.none ? <p className="crp-panel-more">{charges.none}</p> : null}
    </>
  );
}
