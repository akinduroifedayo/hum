import { t } from "@hum/i18n/web";
import {
  directPurchaseCopy,
  type PurchaseOrderRecord,
  purchaseDestinationLabel,
  purchaseJobLabel,
  receivingCopy,
  purchaseCopy as w,
} from "@hum/session";
import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import {
  type PurchaseLine,
  type PurchaseQuantities,
  purchaseDay,
  purchaseLead,
  purchaseLine,
} from "./purchase-record.ts";
import type { PurchaseProblem } from "./purchase-stock-alert.ts";
import { Icon } from "./shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "./shell/States.tsx";
import { useMedia } from "./use-media.ts";

export function PurchaseHead({
  back,
  title,
  total,
  currency,
  actions,
  children,
}: {
  back?: ReactNode;
  title: ReactNode;
  total?: string | undefined;
  currency?: string | undefined;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="purchase-head">
      {back && <div className="purchase-head-back">{back}</div>}
      <div className="purchase-head-title">
        {title}
        {children && <div className="purchase-head-line">{children}</div>}
      </div>
      {total && (
        <p className="purchase-head-total">
          <span>{w.total}</span>{" "}
          <strong>
            {total} {currency && <small>{currency}</small>}
          </strong>
        </p>
      )}
      {actions}
    </header>
  );
}

export function PurchasePanel({
  title,
  level: Heading = "h2",
  children,
}: {
  title: ReactNode;
  level?: "h2" | "h3";
  children: ReactNode;
}) {
  return (
    <section className="purchase-panel">
      <div className="purchase-panel-head">
        <Heading>{title}</Heading>
      </div>
      {children}
    </section>
  );
}

type Fact = { label: string; value: ReactNode; note?: ReactNode };

export function PurchaseFacts({
  facts,
  label,
  figures = false,
}: {
  facts: Fact[];
  label?: string;
  figures?: boolean;
}) {
  return (
    <dl
      className={`purchase-facts${figures ? " is-figures" : ""}`}
      aria-label={label}
    >
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>
            {fact.value}
            {fact.note && <small>{fact.note}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const damagedFact = (units: number): Fact => ({
  label: receivingCopy.damaged,
  value:
    units > 0 ? (
      <span className="purchase-damaged">
        <Icon id="alert" size={16} /> {units}
      </span>
    ) : (
      units
    ),
});

export function PurchaseQuantityFacts({
  quantities,
}: {
  quantities: PurchaseQuantities;
}) {
  return (
    <PurchaseFacts
      figures
      label={receivingCopy.receiptTotals}
      facts={[
        { label: t("web.purchases.ordered"), value: quantities.ordered },
        { label: receivingCopy.accepted, value: quantities.accepted },
        { label: receivingCopy.due, value: quantities.due },
        { label: receivingCopy.held, value: quantities.held },
        ...(quantities.damaged > 0 ? [damagedFact(quantities.damaged)] : []),
      ]}
    />
  );
}

export function PurchaseWorkLink({
  destination,
  onOpenJob,
}: {
  destination: NonNullable<PurchaseOrderRecord["destination"]>;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const label = purchaseDestinationLabel(destination);
  return onOpenJob ? (
    <button
      type="button"
      className="purchase-link"
      onClick={() => onOpenJob(destination.work_order_id)}
    >
      {label}
    </button>
  ) : (
    label
  );
}

export function PurchaseTerms({
  quote,
  bin,
  showTotal = false,
  onOpenJob,
}: {
  quote: PurchaseOrderRecord;
  bin?: string | null | undefined;
  showTotal?: boolean;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const { destination, currency, terms } = quote;
  return (
    <>
      <PurchaseFacts
        facts={[
          {
            label: w.vendor,
            value: quote.vendor,
            note: `${t("web.purchases.leadEstimate")} · ${purchaseLead(quote.lead_days)}`,
          },
          ...(destination
            ? [
                {
                  label: directPurchaseCopy.label(destination.line_kind),
                  value: (
                    <PurchaseWorkLink
                      destination={destination}
                      onOpenJob={onOpenJob}
                    />
                  ),
                },
              ]
            : bin !== undefined
              ? [{ label: w.bin, value: bin ?? w.unknown }]
              : []),
          { label: w.expected, value: purchaseDay(terms.expected_date) },
        ]}
      />
      <PurchaseLines
        lines={[
          purchaseLine({
            id: quote.id,
            part: quote.part,
            unit: quote.part_unit,
            currency,
            terms,
          }),
        ]}
        unitsLabel={destination ? w.units : w.stockUnits}
        total={showTotal ? `${terms.total_cost} ${currency}` : undefined}
      />
    </>
  );
}

type PurchaseJobLine = Parameters<typeof purchaseJobLabel>[0] & {
  work_order_id: string;
  units: number;
};

export function PurchaseJobs({
  jobs,
  onOpenJob,
}: {
  jobs: readonly PurchaseJobLine[];
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  return (
    <ul className="purchase-jobs">
      {jobs.map((job) => (
        <li key={job.work_order_id}>
          {onOpenJob && (job.code || job.title) ? (
            <button
              type="button"
              className="purchase-link"
              onClick={() => onOpenJob(job.work_order_id)}
            >
              {purchaseJobLabel(job)}
            </button>
          ) : (
            <span>{purchaseJobLabel(job)}</span>
          )}
          <small>
            {w.jobUnits} {job.units}
          </small>
        </li>
      ))}
    </ul>
  );
}

export function PurchaseLines({
  lines,
  unitsLabel,
  total,
}: {
  lines: PurchaseLine[];
  unitsLabel: string;
  total?: string | undefined;
}) {
  const stacked = useMedia("(width < 640px)");
  const figures = (line: PurchaseLine) => (
    <>
      <TableCell>
        {line.units} {line.unit && <small>{line.unit}</small>}
      </TableCell>
      <TableCell>{line.each}</TableCell>
      <TableCell className="purchase-amount">{line.amount}</TableCell>
    </>
  );
  const name = (line: PurchaseLine) => (
    <TableCell colSpan={stacked ? 3 : undefined} className="purchase-line-part">
      <strong>{line.part}</strong>
      <small>{line.basis}</small>
      {line.notes?.map((note) => (
        <small key={note}>{note}</small>
      ))}
    </TableCell>
  );
  return (
    <Table className={`purchase-lines${stacked ? " is-stacked" : ""}`}>
      <TableHeader>
        <TableRow>
          {!stacked && <TableHead>{w.part}</TableHead>}
          <TableHead>{unitsLabel}</TableHead>
          <TableHead>{w.unitPrice}</TableHead>
          <TableHead>{t("web.purchases.amount")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.flatMap((line) =>
          stacked
            ? [
                <TableRow key={`${line.id}-part`}>{name(line)}</TableRow>,
                <TableRow key={line.id}>{figures(line)}</TableRow>,
              ]
            : [
                <TableRow key={line.id}>
                  {name(line)}
                  {figures(line)}
                </TableRow>,
              ],
        )}
        {total && (
          <TableRow className="purchase-lines-total">
            <TableCell colSpan={stacked ? 2 : 3}>{w.orderTotal}</TableCell>
            <TableCell className="purchase-amount">{total}</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

export function PurchaseReadNote({
  online,
  read,
}: {
  online: boolean;
  read: {
    problem?: PurchaseProblem | undefined;
    loading: boolean;
    hold: string | undefined;
    reload: () => void;
  };
}) {
  if (read.loading)
    return (
      <div className="purchase-panel purchase-loading">
        <SkeletonLines rows={6} label={t("web.purchases.loadingOrder")} />
      </div>
    );
  if (!online)
    return (
      <p className="purchase-problem" role="status">
        {w.live}
      </p>
    );
  if (!read.problem) return null;
  return (
    <div className="purchase-problem" role="alert">
      <p>
        {read.problem === "refused"
          ? t("web.report-combined.problem.gone")
          : t("web.purchases.recordFailed")}
      </p>
      {read.problem === "failed" && (
        <TryAgain busy={read.hold === "checking"} onClick={read.reload} />
      )}
    </div>
  );
}

export function PurchaseWarning({ children }: { children: ReactNode }) {
  return (
    <p className="purchase-warning">
      <Icon id="alert" size={16} />
      <span>{children}</span>
    </p>
  );
}

export function PurchaseFoot({
  note,
  inline = false,
  children,
}: {
  note?: ReactNode;
  inline?: boolean;
  children?: ReactNode;
}) {
  return (
    <footer className={inline ? "purchase-panel-foot" : "purchase-foot"}>
      <div className="purchase-foot-note">{note}</div>
      {children && <div className="purchase-foot-actions">{children}</div>}
    </footer>
  );
}
