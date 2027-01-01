import { t } from "@hum/i18n/session";
import {
  type CostOpen,
  type CostPageView,
  type CostRow,
  costAt,
  costOpenKey,
  costStack,
  isCostOpen,
} from "@hum/session/cost-page";
import { Fragment, type ReactNode } from "react";
import { Icon } from "../../shell/Icon.tsx";
import { ShowAll } from "./CostCharges.tsx";
import { ChangeKey, openKeyOf, RowButton, useRows } from "./CostWide.tsx";

// The Cost page where its table doesn't fit: the phone's lists (#1730).

const share = (part: number) => `${part * 100}%`;

interface Lists {
  view: CostPageView;
  open: CostOpen | null;
  panel: ReactNode;
  onToggle: (open: CostOpen) => void;
}

export function SpendLists({ view, open, panel, onToggle }: Lists) {
  const { chart } = view;
  return (
    <>
      <ul className="cost-bars">
        {chart.columns.map(({ kind, name, parts }) => (
          <li key={kind}>
            <span className="cost-bar-words">
              <span>{name}</span>
              <b>
                {parts ? (
                  view.all.cells[kind].text
                ) : (
                  <span className="cost-withheld">
                    <Icon id="eye-off" size={14} />
                    {view.all.cells[kind].text}
                  </span>
                )}
              </b>
            </span>
            {parts ? (
              <span className="cost-bar" aria-hidden="true">
                {costStack(parts, chart.scale).map(({ who, from, to, on }) => (
                  <span
                    key={who}
                    className={`cost-block is-${who}${on ? " is-after" : ""}`}
                    style={{ left: share(from), width: share(to - from) }}
                  />
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <ul className="cost-key is-row">
        {chart.lead ? (
          <li>
            <i className="cost-swatch is-lead" />
            {chart.lead.name}
          </li>
        ) : null}
        {chart.rest ? (
          <li>
            <i className="cost-swatch is-rest" />
            {chart.rest}
          </li>
        ) : null}
      </ul>
      <SpendList
        by="asset"
        title={t("session.cost-page.byAsset")}
        rows={view.assets}
        {...{ open, panel, onToggle }}
      />
      <SpendList
        by="work_type"
        title={t("session.cost-page.byWorkType")}
        rows={view.workTypes}
        {...{ open, panel, onToggle }}
      />
    </>
  );
}

function SpendList({
  by,
  title,
  rows: every,
  open,
  panel,
  onToggle,
}: Omit<Lists, "view"> & {
  by: "asset" | "work_type";
  title: string;
  rows: readonly CostRow[];
}) {
  const { rows, more } = useRows(every, openKeyOf(open, by));
  return (
    <section className="cost-list">
      <h3>{title}</h3>
      <ul>
        {rows.map((row) => {
          const opened = isCostOpen(open, row.open);
          const left = row.share
            ? t("session.cost-page.shareOfSpend", { share: row.share })
            : row.gap;
          return (
            <Fragment key={row.key}>
              <li
                className="cost-list-row"
                data-open={opened || undefined}
                data-record={row.open ? costOpenKey(row.open) : undefined}
              >
                <span className="cost-list-name">
                  <RowButton
                    open={row.open}
                    opened={opened}
                    onToggle={onToggle}
                  >
                    {row.name}
                  </RowButton>
                  {left ? <span>{left}</span> : null}
                </span>
                <span className="cost-list-figures">
                  <b>{row.total.text}</b>
                  {row.earlier ? (
                    <span>
                      {t("session.cost-page.amountBefore", {
                        amount: row.earlier,
                      })}
                    </span>
                  ) : null}
                </span>
                <Icon id="chevron-down" size={18} />
              </li>
              {opened && panel ? (
                <li className="cost-list-panel">{panel}</li>
              ) : null}
            </Fragment>
          );
        })}
      </ul>
      {more ? <ShowAll count={more.count} onClick={more.show} /> : null}
    </section>
  );
}

export function ChangeLists({
  moves,
  open,
  panel,
  onToggle,
}: Omit<Lists, "view"> & { moves: NonNullable<CostPageView["moves"]> }) {
  const { rows, more } = useRows(moves.assets, openKeyOf(open, "asset"));
  return (
    <>
      <ol className="cost-step-list">
        {moves.steps.map((step) => {
          const opened = isCostOpen(open, step.open);
          const [low, high] =
            step.from < step.to ? [step.from, step.to] : [step.to, step.from];
          const from = costAt(low, moves.scale);
          return (
            <Fragment key={step.key}>
              <li
                className="cost-step-row"
                data-open={opened || undefined}
                data-record={step.open ? costOpenKey(step.open) : undefined}
              >
                <span className="cost-bar-words">
                  <span>
                    <RowButton
                      open={step.open}
                      opened={opened}
                      onToggle={onToggle}
                      spoken={step.spoken}
                    >
                      {step.name}
                    </RowButton>
                    {step.between ? <small>{step.between}</small> : null}
                  </span>
                  <b>{step.amount}</b>
                  {step.open ? <Icon id="chevron-down" size={18} /> : null}
                </span>
                <span className="cost-bar" aria-hidden="true">
                  <span
                    className={`cost-block is-${step.key === "before" ? "rest" : step.kind === "less" ? "less" : "lead"}`}
                    style={{
                      left: share(from),
                      width: share(costAt(high, moves.scale) - from),
                    }}
                  />
                </span>
              </li>
              {opened && panel ? (
                <li className="cost-list-panel">{panel}</li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
      <ChangeKey more={moves.more} less={moves.less} />
      <section className="cost-list">
        <h3>{t("session.cost-page.byAsset")}</h3>
        <ul>
          {rows.map((row) => {
            const opened = isCostOpen(open, row.open);
            return (
              <Fragment key={row.key}>
                <li
                  className="cost-list-row"
                  data-open={opened || undefined}
                  data-record={costOpenKey(row.open)}
                >
                  <span className="cost-list-name">
                    <RowButton
                      open={row.open}
                      opened={opened}
                      onToggle={onToggle}
                      spoken={row.spoken}
                    >
                      {row.name}
                    </RowButton>
                  </span>
                  <span className="cost-list-figures">
                    <b>{row.change}</b>
                    <span>{row.between}</span>
                  </span>
                  <Icon id="chevron-down" size={18} />
                </li>
                {opened && panel ? (
                  <li className="cost-list-panel">{panel}</li>
                ) : null}
              </Fragment>
            );
          })}
        </ul>
        {more ? <ShowAll count={more.count} onClick={more.show} /> : null}
      </section>
    </>
  );
}
