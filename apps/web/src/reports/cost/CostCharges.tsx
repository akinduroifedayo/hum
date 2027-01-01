import { t } from "@hum/i18n/session";
import {
  COST_CHARGES,
  COST_COLUMNS,
  type CostCharge,
  type CostChargeGroup,
  type CostCharges,
  type CostTarget,
} from "@hum/session/cost-page";
import { Fragment, type ReactNode, type Ref, useState } from "react";
import { Icon } from "../../shell/Icon.tsx";

export type OpenRecord = (to: CostTarget, from: string) => void;

/** The first charges of a long list, by group, and how many there are. */
export function firstCharges(
  groups: readonly CostChargeGroup[],
  most: number,
): CostChargeGroup[] {
  let left = most;
  return groups.flatMap((group) => {
    if (left <= 0) return [];
    const charges = group.charges.slice(0, left);
    left -= charges.length;
    return [{ ...group, charges }];
  });
}

export function useFirstCharges({ groups, count }: CostCharges) {
  const [all, setAll] = useState(false);
  return {
    groups: all ? groups : firstCharges(groups, COST_CHARGES),
    more:
      !all && count > COST_CHARGES ? { count, show: () => setAll(true) } : null,
  };
}

export function ShowAll({
  count,
  onClick,
}: {
  count: number;
  onClick: () => void;
}) {
  return (
    <button type="button" className="cost-link" onClick={onClick}>
      {t("session.cost-page.showAll", { count })}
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
      className="cost-row-button cost-charge-text"
      onClick={() => onOpen(to, charge.id)}
    >
      {charge.text}
    </button>
  ) : (
    <span className="cost-charge-text">{charge.text}</span>
  );
}

const canOpen = (charge: CostCharge, onOpen: OpenRecord | undefined) =>
  charge.to && onOpen ? <Icon id="chevron-right" size={16} /> : null;

function GroupTitle({
  group,
  onOpen,
  withAsset,
}: {
  group: CostChargeGroup;
  onOpen: OpenRecord | undefined;
  withAsset: boolean;
}) {
  const { job } = group;
  return (
    <span className="cost-group-name">
      <b>
        {withAsset && group.asset
          ? `${group.asset}, ${group.workType}`
          : group.workType}
      </b>
      {job?.title ? <span>{job.title}</span> : null}
      {job ? (
        onOpen ? (
          <button
            type="button"
            className="cost-code"
            onClick={() =>
              onOpen({ record: "work_order", id: job.id }, group.key)
            }
          >
            {job.code}
          </button>
        ) : (
          <span className="cost-code">{job.code}</span>
        )
      ) : null}
    </span>
  );
}

/** An opened row's charges, in the table's own columns. */
export function ChargeTableRows({
  charges,
  after,
  onOpen,
}: {
  charges: CostCharges;
  /** How many columns follow the total. */
  after: number;
  onOpen: OpenRecord | undefined;
}) {
  const { groups, more } = useFirstCharges(charges);
  return (
    <>
      {groups.map((group) => (
        <Fragment key={group.key}>
          <tr className="cost-group" data-record={group.key}>
            <th scope="row" colSpan={5}>
              <GroupTitle group={group} onOpen={onOpen} withAsset={false} />
            </th>
            <td className="cost-strong">{group.subtotal}</td>
            <td colSpan={after} />
          </tr>
          {group.charges.map((charge) => (
            <tr
              key={charge.id}
              className="cost-charge"
              data-record={charge.id}
              data-excluded={charge.excluded || undefined}
            >
              <th scope="row">
                <span className="cost-charge-name">
                  <span className="cost-charge-date">{charge.date}</span>
                  <ChargeText charge={charge} onOpen={onOpen} />
                </span>
              </th>
              {COST_COLUMNS.map((kind) => (
                <td key={kind}>{kind === charge.kind ? charge.amount : ""}</td>
              ))}
              <td>{charge.note}</td>
              <td colSpan={after} className="cost-go">
                {canOpen(charge, onOpen)}
              </td>
            </tr>
          ))}
        </Fragment>
      ))}
      {more ? (
        <tr className="cost-more">
          <td colSpan={6 + after}>
            <ShowAll count={more.count} onClick={more.show} />
          </td>
        </tr>
      ) : null}
      {charges.none ? (
        <tr className="cost-more">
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
  withAsset = true,
  note,
}: {
  charges: CostCharges;
  id: string;
  onOpen: OpenRecord | undefined;
  onDates: (earlier: boolean) => void;
  onClose?: () => void;
  heading?: Ref<HTMLHeadingElement>;
  withAsset?: boolean;
  note?: ReactNode;
}) {
  const { groups, more } = useFirstCharges(charges);
  const { other } = charges;
  return (
    <section className="cost-panel" id={id} aria-label={charges.title}>
      <div className="cost-band">
        <h3 tabIndex={-1} ref={heading}>
          {charges.title}
        </h3>
        {other ? (
          <button
            type="button"
            className="cost-link"
            onClick={() => onDates(other.earlier)}
          >
            {other.label}
          </button>
        ) : null}
        <span className="cost-band-total">{charges.total}</span>
        {onClose ? (
          <button
            type="button"
            className="cost-close"
            aria-label={t("session.cost-page.close")}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        ) : null}
      </div>
      {note}
      {groups.map((group) => (
        <div key={group.key} className="cost-panel-group">
          <div className="cost-panel-head" data-record={group.key}>
            <GroupTitle group={group} onOpen={onOpen} withAsset={withAsset} />
            <span className="cost-strong">{group.subtotal}</span>
          </div>
          <ul>
            {group.charges.map((charge) => (
              <li
                key={charge.id}
                data-record={charge.id}
                data-excluded={charge.excluded || undefined}
              >
                <span className="cost-charge-date">{charge.date}</span>
                <ChargeText charge={charge} onOpen={onOpen} />
                <span className="cost-charge-kind">{charge.kindName}</span>
                <span className="cost-charge-meta">{charge.meta}</span>
                <span className="cost-charge-note">{charge.note}</span>
                <span className="cost-charge-amount">{charge.amount}</span>
                <span className="cost-go">{canOpen(charge, onOpen)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {more ? (
        <p className="cost-panel-more">
          <ShowAll count={more.count} onClick={more.show} />
        </p>
      ) : null}
      {charges.none ? <p className="cost-panel-more">{charges.none}</p> : null}
    </section>
  );
}
