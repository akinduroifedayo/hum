import { t } from "@hum/i18n/session";
import {
  COST_COLUMNS,
  COST_ROWS,
  type CostCharges,
  type CostOpen,
  type CostPageView,
  type CostRow,
  type CostScale,
  type CostStep,
  costAt,
  costOpenKey,
  costStack,
  isCostOpen,
} from "@hum/session/cost-page";
import { type CSSProperties, Fragment, type ReactNode, useState } from "react";
import { Icon } from "../../shell/Icon.tsx";
import {
  ChargeTableRows,
  type NextFocus,
  type OpenRecord,
  ShowAll,
} from "./CostCharges.tsx";
import { COST_EDGE, changeBars } from "./cost-layout.ts";

// The Cost page where its table fits (#1730). Every width comes from
// `cost-layout.ts`, so a bar and the figures under it end on one line.

const TALL = 200;
/** One number every 2px keeps the blocks apart. */
const GAP = 2;

export interface CostDraw {
  view: CostPageView;
  open: CostOpen | null;
  /** The opened row's charges, in the table's own columns. */
  charges: CostCharges | null;
  /** Or under a band that names them. */
  panel: ReactNode;
  /** What takes focus from a `Show all` among the charges. */
  next: NextFocus;
  onToggle: (open: CostOpen) => void;
  onOpen: OpenRecord | undefined;
}

const px = (columns: readonly number[]) =>
  columns.map((each) => `${each}px`).join(" ");

const at = (from: number, to: number): CSSProperties => ({
  bottom: from * TALL,
  height: Math.max(1, (to - from) * TALL),
});

function Gridlines({ scale }: { scale: CostScale }) {
  return (
    <>
      {scale.lines.map(({ value, text }) => (
        <span
          key={value}
          className="crp-gridline"
          style={{ bottom: costAt(value, scale) * TALL }}
        >
          <span>{text}</span>
        </span>
      ))}
      {scale.bottom < 0 ? (
        <span
          className="crp-gridline is-zero"
          style={{ bottom: costAt(0, scale) * TALL }}
        />
      ) : null}
    </>
  );
}

/** What was paid for, each column over its own in the table. */
export function SpendChart({
  view: { chart },
  open,
  columns,
}: {
  view: CostPageView;
  open: CostOpen | null;
  columns: readonly number[];
}) {
  const { lead, rest, scale } = chart;
  const [, ...amounts] = columns;
  const wide = amounts.slice(0, 4);
  return (
    <div
      className="crp-chart"
      role="img"
      aria-label={t("session.cost-page.chart", {
        lead: lead?.name ?? t("session.cost-page.allSpend"),
      })}
    >
      <div
        className="crp-plot"
        style={{ width: wide.reduce((all, each) => all + each, 0) }}
      >
        <Gridlines scale={scale} />
        <div
          className="crp-plot-columns"
          style={{ gridTemplateColumns: px(wide) }}
        >
          {chart.columns.map(({ kind, parts }) => (
            <span key={kind} className="crp-plot-column">
              {parts
                ? costStack(parts, scale).map(({ who, from, to, on }) => {
                    const { bottom, height } = at(from, to) as {
                      bottom: number;
                      height: number;
                    };
                    const gap = on ? Math.min(GAP, height - 1) : 0;
                    const up = from >= costAt(0, scale);
                    return (
                      <span
                        key={who}
                        className={`crp-block is-${who}`}
                        style={{
                          bottom: up ? bottom + gap : bottom,
                          height: height - gap,
                        }}
                      />
                    );
                  })
                : null}
            </span>
          ))}
        </div>
      </div>
      <ul className="crp-key">
        {lead ? (
          <li
            data-open={
              isCostOpen(open, { by: "asset", key: lead.key }) || undefined
            }
          >
            <i className="crp-swatch is-lead" />
            {lead.name}
          </li>
        ) : null}
        {rest ? (
          <li>
            <i className="crp-swatch is-rest" />
            {rest}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

const Columns = ({ of }: { of: readonly number[] }) => (
  <colgroup>
    {of.map((each, n) => (
      <col
        key={n}
        style={{
          width: each + (n === 0 || n === of.length - 1 ? COST_EDGE : 0),
        }}
      />
    ))}
  </colgroup>
);

/** The first rows of a long list; an opened one is always among them. */
export function useRows<T extends { key: string }>(
  rows: readonly T[],
  open: string | null,
) {
  const [all, setAll] = useState(false);
  const whole =
    all ||
    rows.length <= COST_ROWS ||
    rows.slice(COST_ROWS).some(({ key }) => key === open);
  return {
    rows: whole ? rows : rows.slice(0, COST_ROWS),
    more: whole ? null : { count: rows.length, show: () => setAll(true) },
  };
}

export const openKeyOf = (
  open: CostOpen | null,
  by: "asset" | "work_type",
): string | null => (open?.by === by ? (open.key ?? "none") : null);

export function SpendTable({
  columns,
  ...draw
}: CostDraw & { columns: readonly number[] }) {
  const { view } = draw;
  const { all } = view;
  const after =
    1 +
    (view.columns.gap ? 1 : 0) +
    (view.columns.share ? 1 : 0) +
    (view.columns.earlier ? 1 : 0);
  return (
    <table className="crp-table">
      <caption>{view.titleIn}</caption>
      <Columns of={columns} />
      <thead>
        <tr>
          <th scope="col">{t("session.cost-page.paidFor")}</th>
          {view.chart.columns.map(({ kind, name, parts }) => (
            <th
              key={kind}
              scope="col"
              className={parts ? "crp-kind" : undefined}
            >
              {name}
            </th>
          ))}
          <th scope="col" className="crp-kind">
            {view.columns.total}
          </th>
          {view.columns.gap ? <th scope="col">{view.columns.gap}</th> : null}
          {view.columns.share ? (
            <th scope="col">{t("session.cost-page.share")}</th>
          ) : null}
          {view.columns.earlier ? (
            <th scope="col">{view.columns.earlier}</th>
          ) : null}
          <td />
        </tr>
        <tr className="crp-all">
          <th scope="row">{all.name}</th>
          {COST_COLUMNS.map((kind) => (
            <td key={kind}>
              {view.excludesLabour && kind === "labour" ? (
                <span className="crp-withheld">
                  <Icon id="eye-off" size={14} />
                  {all.cells[kind].text}
                </span>
              ) : (
                all.cells[kind].text
              )}
            </td>
          ))}
          <td>{all.total.text}</td>
          <Aside view={view} row={all} />
          <td />
        </tr>
      </thead>
      <SpendRows
        {...draw}
        by="asset"
        title={t("session.cost-page.byAsset")}
        rows={view.assets}
        after={after}
      />
      <SpendRows
        {...draw}
        by="work_type"
        title={t("session.cost-page.byWorkType")}
        rows={view.workTypes}
        after={after}
      />
    </table>
  );
}

/** What follows the total: the gap, or the share and the earlier amount. */
function Aside({ view, row }: { view: CostPageView; row: CostRow }) {
  return (
    <>
      {view.columns.gap ? <td className="crp-quiet">{row.gap}</td> : null}
      {view.columns.share ? (
        <td className="crp-quiet">
          {row.share ?? (
            <span aria-hidden="true" title={t("session.cost-page.noShare")} />
          )}
        </td>
      ) : null}
      {view.columns.earlier ? (
        <td className="crp-quiet">{row.earlier}</td>
      ) : null}
    </>
  );
}

function SpendRows({
  view,
  open,
  charges,
  panel,
  next,
  onToggle,
  onOpen,
  by,
  title,
  rows: every,
  after,
}: CostDraw & {
  by: "asset" | "work_type";
  title: string;
  rows: readonly CostRow[];
  after: number;
}) {
  const { rows, more } = useRows(every, openKeyOf(open, by));
  return (
    <tbody>
      <tr className="crp-section">
        <th scope="rowgroup" colSpan={6 + after}>
          {title}
        </th>
      </tr>
      {rows.map((row) => {
        const opened = isCostOpen(open, row.open);
        return (
          <Fragment key={row.key}>
            <tr
              className="crp-row"
              data-open={opened || undefined}
              data-record={row.open ? costOpenKey(row.open) : undefined}
            >
              <th scope="row">
                <RowButton open={row.open} opened={opened} onToggle={onToggle}>
                  {row.name}
                </RowButton>
                {row.detail ? (
                  <span className="crp-detail" title={row.detail}>
                    {row.detail}
                  </span>
                ) : null}
              </th>
              {COST_COLUMNS.map((kind) => {
                const { text, value } = row.cells[kind];
                return (
                  <td
                    key={kind}
                    className={value === 0 ? "crp-none" : undefined}
                  >
                    {text ||
                      (view.excludesLabour && kind === "labour" ? (
                        <span className="crp-sr">
                          {t("session.cost-page.notShown")}
                        </span>
                      ) : null)}
                  </td>
                );
              })}
              <td className="crp-strong">{row.total.text}</td>
              <Aside view={view} row={row} />
              <td className="crp-go">
                <Icon id="chevron-down" size={16} />
              </td>
            </tr>
            {opened && charges ? (
              <ChargeTableRows
                charges={charges}
                after={after}
                next={next}
                onOpen={onOpen}
              />
            ) : null}
            {opened && panel ? (
              <tr className="crp-panel-row">
                <td colSpan={6 + after}>{panel}</td>
              </tr>
            ) : null}
          </Fragment>
        );
      })}
      {more ? (
        <tr className="crp-more">
          <td colSpan={6 + after}>
            <ShowAll count={more.count} onClick={more.show} />
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

export function RowButton({
  open,
  opened,
  onToggle,
  children,
  spoken,
}: {
  open: CostOpen | null;
  opened: boolean;
  onToggle: (open: CostOpen) => void;
  children: ReactNode;
  /** The row in words, where its sign is only drawn. */
  spoken?: string;
}) {
  return open ? (
    <button
      type="button"
      className="crp-row-button"
      aria-expanded={opened}
      aria-label={spoken}
      data-opens={costOpenKey(open)}
      onClick={() => onToggle(open)}
    >
      {children}
    </button>
  ) : (
    <span>{children}</span>
  );
}

/** From the earlier total to this one, a work type at a time. */
export function Waterfall({
  head,
  moves,
  columns,
  open,
  onToggle,
}: {
  /** Draws the bars beside the headline, over their own words. */
  head: (chart: ReactNode) => ReactNode;
  moves: NonNullable<CostPageView["moves"]>;
  columns: readonly number[];
  open: CostOpen | null;
  onToggle: (open: CostOpen) => void;
}) {
  const { steps, scale } = moves;
  const [name = 0, ...bars] = columns;
  const wide = bars.reduce((all, one) => all + one, 0);
  const style = { gridTemplateColumns: px(bars), width: wide };
  return (
    <>
      {head(
        <div className="crp-plot" style={{ width: wide }} aria-hidden="true">
          <Gridlines scale={scale} />
          <div className="crp-plot-columns" style={style}>
            {steps.map((step, n) => (
              <span key={step.key} className="crp-plot-column">
                <StepBar step={step} scale={scale} />
                {n < steps.length - 1 ? (
                  <span
                    className="crp-connector"
                    style={{
                      bottom: costAt(step.to, scale) * TALL,
                      width: (bars[n + 1] ?? 0) - 38,
                    }}
                  />
                ) : null}
              </span>
            ))}
          </div>
        </div>,
      )}
      <div
        className="crp-steps"
        style={{ gridTemplateColumns: `${name}px auto` }}
      >
        <div className="crp-steps-name">
          <span>{t("session.cost-page.byWorkType")}</span>
          <b>{t("session.cost-page.allSpend")}</b>
        </div>
        <ol style={style}>
          {steps.map((step) => (
            <li key={step.key}>
              {step.open ? (
                <button
                  type="button"
                  className="crp-step-name"
                  aria-expanded={isCostOpen(open, step.open)}
                  aria-label={step.spoken}
                  data-opens={costOpenKey(step.open)}
                  data-record={costOpenKey(step.open)}
                  onClick={() => step.open && onToggle(step.open)}
                >
                  <Icon id="chevron-down" size={14} />
                  {step.name}
                </button>
              ) : (
                <span className="crp-step-name">{step.name}</span>
              )}
              <b>{step.amount}</b>
              {step.between ? <span>{step.between}</span> : null}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

const StepBar = ({ step, scale }: { step: CostStep; scale: CostScale }) => {
  const [low, high] =
    step.from < step.to ? [step.from, step.to] : [step.to, step.from];
  return (
    <span
      className={`crp-block is-${step.kind === "total" && step.key === "before" ? "rest" : step.kind === "less" ? "less" : "lead"}`}
      style={at(costAt(low, scale), costAt(high, scale))}
    />
  );
};

const ZERO = 120;

/** Each asset's change, from one line, on one scale. */
export function ChangeTable({
  columns,
  moves,
  compared,
  dates,
  panel,
  open,
  onToggle,
}: {
  columns: readonly number[];
  moves: NonNullable<CostPageView["moves"]>;
  compared: string;
  dates: string;
  panel: ReactNode;
  open: CostOpen | null;
  onToggle: (open: CostOpen) => void;
}) {
  const { rows, more } = useRows(moves.assets, openKeyOf(open, "asset"));
  const width = columns[2] ?? 0;
  const zero = Math.round((width * ZERO) / 332);
  const bars = changeBars(
    moves.assets.map(({ value }) => value),
    { zero, width },
  );
  return (
    <table className="crp-table is-change">
      <caption>{t("session.cost-page.byAsset")}</caption>
      <Columns of={columns} />
      <thead>
        <tr className="crp-section">
          <th scope="col">{t("session.cost-page.byAsset")}</th>
          <th scope="col">{compared}</th>
          <td />
          <th scope="col">{t("session.cost-page.fileChange")}</th>
          <th scope="col">{dates}</th>
          <td />
        </tr>
      </thead>
      <tbody>
        {rows.map((row, n) => {
          const opened = isCostOpen(open, row.open);
          const bar = bars[n];
          return (
            <Fragment key={row.key}>
              <tr
                className="crp-row"
                data-open={opened || undefined}
                data-record={costOpenKey(row.open)}
              >
                <th scope="row">
                  <RowButton
                    open={row.open}
                    opened={opened}
                    onToggle={onToggle}
                    spoken={row.spoken}
                  >
                    {row.name}
                  </RowButton>
                </th>
                <td className="crp-quiet">{row.earlier}</td>
                <td className="crp-change-cell" aria-hidden="true">
                  <span className="crp-zero" style={{ left: zero }} />
                  {bar && bar.width > 0 ? (
                    <span
                      className={`crp-change-bar${row.value < 0 ? " is-less" : ""}`}
                      style={bar}
                    />
                  ) : null}
                </td>
                <td className="crp-strong">{row.change}</td>
                <td>{row.now}</td>
                <td className="crp-go">
                  <Icon id="chevron-down" size={16} />
                </td>
              </tr>
              {opened && panel ? (
                <tr className="crp-panel-row">
                  <td colSpan={6}>{panel}</td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
        {more ? (
          <tr className="crp-more">
            <td colSpan={6}>
              <ShowAll count={more.count} onClick={more.show} />
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}

/** What solid and outlined mean, in words. */
export const ChangeKey = ({
  more,
  less,
}: Pick<NonNullable<CostPageView["moves"]>, "more" | "less">) => (
  <ul className="crp-key is-row">
    <li>
      <i className="crp-swatch is-lead" />
      {more}
    </li>
    <li>
      <i className="crp-swatch is-less" />
      {less}
    </li>
  </ul>
);
