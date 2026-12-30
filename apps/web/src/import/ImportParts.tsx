import { t } from "@hum/i18n/web";
import {
  countImport,
  IMPORT_HEADER_ROWS,
  type ImportBatchOutcome,
  type ImportBinChoice,
  type ImportChoiceField,
  type ImportCounts,
  type ImportKept,
  type ImportKind,
  type ImportMapping,
  type ImportMeterKind,
  type ImportMissing,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPartChoices,
  type ImportPreview,
  type ImportRefreshesUndone,
  type ImportSource,
  type ImportSplit,
  type ImportTable,
  importChoices,
  importKinds,
  importResults,
  importTable,
  importTotal,
  type KindChoice,
  MAX_STOCK_UNIT_LENGTH,
  type PlacementTarget,
  type ValueMatch,
} from "@hum/session";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import {
  importChoiceName,
  importFieldName,
  importReason,
  importReasonParts,
  importWhy,
  keptWhy,
  type NumberedKind,
  personSays,
  importCopy as words,
} from "../import-copy.ts";
import {
  type blankChoices,
  type Filter,
  identifierChoices,
  kindValues,
  locationOptions,
  omittedGroups,
  originLabel,
  recordCount,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";

/** Later edits stay visible, separate from records hidden by undo. */
export function RefreshUndo({
  refreshes,
  done = false,
}: {
  refreshes: ImportRefreshesUndone;
  done?: boolean;
}) {
  const { restored, edited } = refreshes;
  return (
    <>
      {restored > 0 ? (
        <p>
          {t(done ? "web.import.undo.restored" : "web.import.undo.restore", {
            count: restored,
            n: words.number(restored),
          })}
        </p>
      ) : null}
      {edited.length > 0 ? (
        <>
          <p>
            {t(
              done
                ? "web.import.undo.leftEdited"
                : "web.import.undo.leaveEdited",
              {
                count: edited.length,
                n: words.number(edited.length),
              },
            )}
          </p>
          <ul className="import-kept">
            {edited.map(({ id, code, name }) => (
              <li key={id}>
                <span className="import-file">{code}</span>
                <span className="import-list-name">{name}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

/** Records an undone import kept, each with why. */
export function KeptList({ kept }: { kept: readonly ImportKept[] }) {
  const [selected, open] = useState<(typeof kept)[number] | null>(null);
  const close = () => open(null);
  const why = (item: ImportKept) => t(keptWhy(item, kept));
  return (
    <>
      <ul className="import-kept">
        {kept.map((item) => {
          const { id, code, name } = item;
          return (
            <li key={id}>
              <span className="import-file">{code}</span>
              {item.location ? (
                <button
                  type="button"
                  className="ai-text-button"
                  onClick={() => open(item)}
                >
                  {name}
                </button>
              ) : (
                <span className="import-list-name">{name}</span>
              )}
              <span className="import-by">{why(item)}</span>
            </li>
          );
        })}
      </ul>
      {selected ? (
        <Modal
          width={520}
          title={selected.name}
          intro={selected.code ?? ""}
          busy={false}
          onClose={close}
          onSubmit={close}
          body={
            <div className="import-dialog">
              <dl className="import-facts">
                <dt>{importFieldName("location", "asset")}</dt>
                <dd>{selected.location}</dd>
              </dl>
              <p>{why(selected)}</p>
            </div>
          }
          note=""
          actions={
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={close}
            >
              {t("web.import.undo.close")}
            </button>
          }
        />
      ) : null}
    </>
  );
}

export const importFilters = ["all", ...importResults, "missing"] as const;

/** A note above the sheet that needs the Admin's eyes, with what they can do about it. */
export function ImportNote({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="import-note" role="alert">
      <Icon id="alert" size={16} />
      <div>
        <p className="import-note-title">{title}</p>
        <p>{children}</p>
      </div>
      {actions}
    </div>
  );
}

/** What a record does on import: its result, and in a list of its own the reason. */
export function OnImport({
  outcome,
  kind,
  why,
}: {
  outcome: ImportOutcome | ImportBatchOutcome;
  kind: ImportKind;
  why: boolean;
}) {
  const error = outcome.result === "error";
  const reason =
    why && outcome.reason ? importReasonParts(outcome.reason, kind) : null;
  return (
    <span className={`import-result${error ? " is-error" : ""}`}>
      {error ? <Icon id="alert" size={14} /> : null}
      <span>
        {reason ? (
          <>
            {reason.before}
            {reason.value ? <b>{reason.value}</b> : null}
            {reason.after}
          </>
        ) : why && kind === "person" ? (
          personSays(outcome)
        ) : why ? (
          importWhy(outcome, kind)
        ) : (
          words.result(outcome.result)
        )}
      </span>
    </span>
  );
}

/** Which records show. One `Select` where the row of filters has no room. */
export function ImportFilters({
  counts,
  missing,
  filter,
  onFilter,
  narrow,
}: {
  counts: ImportCounts;
  /** Records only in Hum, which stand apart and are not in `All`. */
  missing: number;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  narrow: boolean;
}) {
  const count = (f: Filter) =>
    f === "all" ? importTotal(counts) : f === "missing" ? missing : counts[f];
  const shown = importFilters.filter(
    (f) => f === "all" || f === "error" || count(f) > 0,
  );
  const name = (f: Filter) => `${words.filter(f)} ${words.number(count(f))}`;
  if (narrow)
    return (
      <Select
        aria-label={t("web.import.filters")}
        value={filter}
        onChange={(event) => {
          const next = shown.find((f) => f === event.target.value);
          if (next) onFilter(next);
        }}
      >
        {shown.map((f) => (
          <option key={f} value={f}>
            {name(f)}
          </option>
        ))}
      </Select>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of toggles, not form fields
    <div
      role="group"
      className="import-filters"
      aria-label={t("web.import.filters")}
    >
      {shown.map((f) => (
        <Fragment key={f}>
          {f === "missing" ? (
            <span className="import-filter-line" aria-hidden="true" />
          ) : null}
          <button
            type="button"
            aria-pressed={f === filter}
            onClick={() => onFilter(f)}
          >
            {words.filter(f)} <span>{words.number(count(f))}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/** The counts of one import, before it runs and as its report. Each opens its list. */
export function ImportCountsTable({
  groups,
  narrow,
  outcomes,
  missing = [],
  total,
  onOpen,
}: {
  narrow: boolean;
  outcomes?: ImportOutcome[];
  /** What is only in Hum. It has a column of its own, outside the sum. */
  missing?: readonly ImportMissing[];
  groups: {
    kind: ImportKind;
    file: ReactNode;
    counts: ImportCounts | null;
    left?: number;
  }[];
  total: ImportCounts | null;
  onOpen: (filter: Filter, kind?: ImportKind) => void;
}) {
  const omitted = omittedGroups(outcomes ?? []);
  const [opened, setOpened] = useState<string | true | null>(null);
  const records =
    opened === true
      ? outcomes?.filter((o) => o.result === "left_out")
      : omitted.find((g) => g.label === opened)?.records;
  const deciding = groups.some((g) => g.left !== undefined);
  function row(
    kind: ImportKind | undefined,
    file: ReactNode,
    counts: ImportCounts | null,
    left?: number,
    label?: string,
  ) {
    const cell = (filter: Filter, value: number | undefined) => {
      if (value === undefined)
        return <span title={t("web.import.unknownYet")}>–</span>;
      const n = words.number(value);
      const detail =
        label ?? (!kind && filter === "left_out" ? true : undefined);
      if (!value || (!kind && detail === undefined)) return n;
      return (
        <button
          type="button"
          className="ai-text-button"
          aria-label={t("web.import.openList", {
            name: words.filter(filter),
            n,
          })}
          onClick={() =>
            detail === undefined
              ? onOpen(filter, kind)
              : setOpened(opened === detail ? null : detail)
          }
        >
          {n}
        </button>
      );
    };
    const onlyInHum = counts
      ? label === undefined
        ? missing.filter((m) => !kind || m.kind === kind).length
        : 0
      : undefined;
    const key = label === undefined ? (kind ?? "total") : `omitted:${label}`;
    const title =
      label !== undefined
        ? label || t("web.import.blank")
        : kind
          ? t(`web.import.kind.${kind}`)
          : t("web.import.total");
    if (narrow)
      return (
        <section className="form-panel" key={key}>
          <h2>{title}</h2>
          {file ? <div className="import-file">{file}</div> : null}
          <dl className="import-facts">
            <div>
              <dt>{t("web.import.records")}</dt>
              <dd>{cell("all", counts ? importTotal(counts) : undefined)}</dd>
            </div>
            {deciding ? (
              <div>
                <dt>{t("web.import.leftForYou")}</dt>
                <dd>{words.number(left ?? 0)}</dd>
              </div>
            ) : null}
            {importResults.map((result) => (
              <div key={result}>
                <dt>{words.filter(result)}</dt>
                <dd>{cell(result, counts?.[result])}</dd>
              </div>
            ))}
            <div>
              <dt>{words.filter("missing")}</dt>
              <dd>{cell("missing", onlyInHum)}</dd>
            </div>
          </dl>
        </section>
      );
    return (
      <tr key={key}>
        <th scope="row">{title}</th>
        <td className="import-file">{file}</td>
        <td className="is-count">
          {cell("all", counts ? importTotal(counts) : undefined)}
        </td>
        {deciding ? (
          <td className="is-count">{words.number(left ?? 0)}</td>
        ) : null}
        {importResults.map((result) => (
          <td key={result} className="is-count">
            {cell(result, counts?.[result])}
          </td>
        ))}
        <td className="is-count is-apart">{cell("missing", onlyInHum)}</td>
      </tr>
    );
  }
  const rows = (
    <>
      {groups.map((g) => row(g.kind, g.file, g.counts, g.left))}
      {omitted.map(({ label, records }) =>
        row(
          undefined,
          [...new Set(records.map((o) => o.origins?.[0]?.source))].join(", "),
          countImport(records),
          0,
          label,
        ),
      )}
      {row(
        undefined,
        null,
        total,
        groups.reduce((n, g) => n + (g.left ?? 0), 0),
      )}
    </>
  );
  if (narrow)
    return (
      <>
        {rows}
        {records ? (
          <ul className="import-list">
            {records.map((o) => (
              <li key={JSON.stringify(o.origins)}>
                <strong>{o.name || t("web.import.blank")}</strong>
                <span className="import-file">
                  {o.origins?.map((r) => originLabel("", r)).join(", ")}
                </span>
                <span>
                  {o.reason && importReason(o.reason, o.kind ?? "location")}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </>
    );
  return (
    <div className="import-table-box">
      <table className="import-table">
        <thead>
          <tr>
            <th scope="col">{t("web.import.whatItIs")}</th>
            <th scope="col">{t("web.import.whereItIs")}</th>
            <th scope="col" className="is-count">
              {t("web.import.records")}
            </th>
            {deciding ? (
              <th scope="col" className="is-count">
                {t("web.import.leftForYou")}
              </th>
            ) : null}
            {importResults.map((r) => (
              <th key={r} scope="col" className="is-count">
                {words.filter(r)}
              </th>
            ))}
            <th scope="col" className="is-count is-apart">
              {words.filter("missing")}
            </th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {records ? (
        <table className="import-table">
          <thead>
            <tr>
              <th>{t("web.import.filter.left_out")}</th>
              <th>{t("web.import.source")}</th>
              <th>{t("web.import.onImport")}</th>
            </tr>
          </thead>
          <tbody>
            {records.map((o) => (
              <tr key={JSON.stringify(o.origins)}>
                <th scope="row">{o.name || t("web.import.blank")}</th>
                <td>{o.origins?.map((r) => originLabel("", r)).join(", ")}</td>
                <td>
                  {o.reason && importReason(o.reason, o.kind ?? "location")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

export function HeaderQuestion({
  source,
  onChoose,
}: {
  source: ImportSource;
  onChoose: (header: number) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const title = t("web.import.headerAsk", { file: source.name });
  return (
    <form
      className="form-panel import-kind"
      onSubmit={(e) => {
        e.preventDefault();
        if (selected) onChoose(Number(selected));
      }}
    >
      <h2>{title}</h2>
      <RadioGroup aria-label={title} value={selected} onChange={setSelected}>
        {Array.from(
          {
            length: Math.min(IMPORT_HEADER_ROWS, source.rows.at(-1)?.row ?? 0),
          },
          (_, i) => i + 1,
        ).map((row) => {
          const cells = source.rows.find((r) => r.row === row)?.cells;
          return (
            <Radio
              key={row}
              value={String(row)}
              isDisabled={!cells || "problem" in importTable(source.rows, row)}
            >
              {t("web.import.ref.row", { row: String(row) })} ·{" "}
              {cells?.filter(Boolean).slice(0, 4).join(" · ").slice(0, 140) ??
                t("web.import.blank")}
            </Radio>
          );
        })}
      </RadioGroup>
      <button
        type="submit"
        className="hum-btn hum-btn--primary"
        disabled={!selected}
      >
        {selected
          ? t("web.import.confirmRow", { row: selected })
          : t("web.import.confirmKind")}
      </button>
    </form>
  );
}

/** What the file holds. Nothing is chosen for the Admin. */
export function KindQuestion({
  file,
  table,
  onKind,
}: {
  file: string;
  table: ImportTable;
  onKind: (kind: ImportKind) => void;
}) {
  const [kind, setKind] = useState<ImportKind | null>(null);
  return (
    <form
      className="form-panel import-kind"
      onSubmit={(event) => {
        event.preventDefault();
        if (kind) onKind(kind);
      }}
    >
      <h2>{t("web.import.kindTitle", { file })}</h2>
      <p className="ai-row-detail">
        {t("web.import.fileChoice")} {words.rowsRead(table.rows.length)}.
      </p>
      <RadioGroup
        aria-label={t("web.import.kindTitle", { file })}
        value={kind}
        onChange={(value) =>
          setKind(importKinds.find((k) => k === value) ?? null)
        }
      >
        {importKinds.map((k) => (
          <Radio key={k} value={k}>
            {t(`web.import.kind.${k}`)}
          </Radio>
        ))}
      </RadioGroup>
      <button
        type="submit"
        className="hum-btn hum-btn--primary"
        disabled={!kind}
      >
        {t("web.import.confirmKind")}
      </button>
    </form>
  );
}

/** `Which column identifies each asset?`, with what Hum counted in each column. */
export function IdentifyQuestion({
  kind,
  table,
  chosen,
  excluded,
  onConfirm,
  onClose,
}: {
  kind: NumberedKind;
  table: ImportTable;
  chosen: number | null | undefined;
  excluded?: number;
  onConfirm: (column: number | null) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [value, setValue] = useState(
    chosen === undefined ? null : chosen === null ? "none" : String(chosen),
  );
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const choices = identifierChoices(table).filter((c) => c.column !== excluded);
  const picked = choices.find(({ column }) => String(column) === value);
  const unclear = picked ? picked.empty + picked.repeated : 0;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onClose();
  };
  return (
    <form
      className="import-question"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== null) onConfirm(value === "none" ? null : Number(value));
      }}
    >
      <header>
        <h2 id={titleId} ref={title} tabIndex={-1}>
          {t(`web.import.identify.${kind}`)}
        </h2>
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.import.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="import-question-body">
        <p>{t("web.import.identifyBody")}</p>
        <RadioGroup aria-labelledby={titleId} value={value} onChange={setValue}>
          {choices.map(({ column, samples, empty, repeated }) => (
            <Radio key={column} value={String(column)}>
              <span className="import-choice">
                <span className="import-file">
                  {words.columnName(table.headers, column)}
                </span>
                <span className="import-samples">{samples.join(", ")}</span>
                <span>
                  {t("web.import.identifyFacts", {
                    empty: words.number(empty),
                    repeated: words.number(repeated),
                  })}
                </span>
              </span>
            </Radio>
          ))}
          <Radio value="none">
            <span className="import-choice">
              <span>{t("web.import.identifyNone")}</span>
              <span>{t("web.import.identifyNoneBody")}</span>
            </span>
          </Radio>
        </RadioGroup>
      </div>
      <footer>
        {unclear > 0 ? (
          <p className="import-unclear">{words.identifyErrors(unclear)}</p>
        ) : null}
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={value === null}
        >
          {words.confirmIdentify(
            kind,
            recordCount(table, picked?.column ?? null),
          )}
        </button>
      </footer>
    </form>
  );
}

interface ValueRow {
  key: string;
  label: string;
  count: number;
  options: { label: string; value: string }[];
  /** A last option that takes a typed answer. */
  typed?: { option: string; label: string; limit: number };
  chosen?: string;
}

/** Marks a typed answer, so its text is never taken for an option. */
const TYPED = "typed:";
const answered = (value: string | undefined) =>
  !!value && (!value.startsWith(TYPED) || !!value.slice(TYPED.length).trim());

export function ValueQuestion({
  title,
  body,
  target,
  rows,
  affectedRecords,
  optional,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  /** The heading over the choices. */
  target: string;
  rows: ValueRow[];
  affectedRecords?: number;
  optional?: boolean;
  onClose: () => void;
  onConfirm: (values: string[]) => void;
}) {
  const [values, setValues] = useState(() => rows.map((r) => r.chosen ?? ""));
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => heading.current?.focus(), []);
  const count = rows.reduce(
    (n, r, i) => n + (answered(values[i]) ? r.count : 0),
    0,
  );
  const total = rows.reduce((n, r) => n + r.count, 0);
  const confirmCount = affectedRecords ?? (optional && count ? count : total);
  const enabled = optional ? count > 0 : count === total;
  return (
    <form
      className="import-question"
      aria-labelledby={id}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (enabled) onConfirm(values);
      }}
    >
      <header>
        <h2 id={id} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.import.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="import-question-body">
        <p>{body}</p>
        <table className="import-table import-values">
          <thead>
            <tr>
              <th scope="col">{t("web.import.inFile")}</th>
              <th scope="col">{t("web.import.records")}</th>
              <th scope="col">{target}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="is-count">{words.number(r.count)}</td>
                <td className="import-value-target">
                  <Select
                    aria-label={r.label}
                    value={
                      values[i]?.startsWith(TYPED) ? TYPED : (values[i] ?? "")
                    }
                    onChange={(e) => setValues(values.with(i, e.target.value))}
                  >
                    <option value="" disabled={!optional}>
                      {t("web.import.choose")}
                    </option>
                    {r.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                    {r.typed ? (
                      <option value={TYPED}>{r.typed.option}</option>
                    ) : null}
                    <option value="left_out">
                      {t("web.import.skipRecords")}
                    </option>
                  </Select>
                  {r.typed && values[i]?.startsWith(TYPED) ? (
                    <input
                      className="hum-input"
                      aria-label={r.typed.label}
                      placeholder={r.typed.label}
                      maxLength={r.typed.limit}
                      value={values[i].slice(TYPED.length)}
                      onChange={(e) =>
                        setValues(values.with(i, TYPED + e.target.value))
                      }
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer>
        <button
          className="hum-btn hum-btn--primary"
          type="submit"
          disabled={!enabled}
        >
          {t("web.import.confirmRecords", {
            count: confirmCount,
            n: words.number(confirmCount),
          })}
        </button>
      </footer>
    </form>
  );
}

export function KindValuesQuestion({
  table,
  column,
  previous,
  onConfirm,
  onClose,
}: {
  table: ImportTable;
  column: number;
  previous?: ImportSplit;
  onConfirm: (split: ImportSplit) => void;
  onClose: () => void;
}) {
  const values = kindValues(table, column);
  const options = importKinds.map((kind) => ({
    label: t(`web.import.kind.${kind}`),
    value: kind,
  }));
  const earlier = new Map(previous?.choices.map((c) => [c.value, c.kind]));
  return (
    <ValueQuestion
      title={t("web.import.kindQuestion", {
        column: words.columnName(table.headers, column),
      })}
      body={t("web.import.kindExplanation")}
      target={t("web.import.whatItIs")}
      rows={values.map(({ value, count }) => ({
        key: value,
        label: value || t("web.import.blank"),
        count,
        chosen: earlier.get(value),
        options,
      }))}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm({
          column,
          choices: values.map(({ value }, i) => ({
            value,
            kind: answers[i] as KindChoice,
          })),
        })
      }
    />
  );
}

export function PlaceQuestion({
  preview,
  onConfirm,
  onClose,
}: {
  preview: ImportPreview;
  onClose: () => void;
  onConfirm: (
    answers: { origin: ImportOrigin; target: PlacementTarget }[],
  ) => void;
}) {
  const places = locationOptions(preview);
  const options = places.map(({ label }, i) => ({ label, value: String(i) }));
  const records = preview.outcomes.flatMap((o) => {
    const origin = o.origins?.[0];
    return o.reason?.code === "location_missing" && origin
      ? [
          {
            origin,
            key: JSON.stringify(origin),
            label: originLabel(o.name, origin),
            count: 1,
            options,
          },
        ]
      : [];
  });
  return (
    <ValueQuestion
      optional
      title={t("web.import.placeQuestion")}
      body={t("web.import.placeBody")}
      target={t("web.import.field.location")}
      rows={records}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm(
          records.flatMap(({ origin }, i) => {
            const answer = answers[i];
            const target =
              answer === "left_out"
                ? "left_out"
                : answer
                  ? places[Number(answer)]?.target
                  : null;
            return target ? [{ origin, target }] : [];
          }),
        )
      }
    />
  );
}

/** Where opening stock goes when the file's words don't name one bin. Nothing is chosen for the Admin. */
export function BinQuestion({
  parts,
  siteName,
  onConfirm,
  onClose,
}: {
  parts: ImportPartChoices;
  siteName: string;
  onClose: () => void;
  onConfirm: (answers: (ImportBinChoice & { source: string })[]) => void;
}) {
  const options = parts.bins.map(({ id, name, storeroom }) => ({
    label: words.binWords({ storeroom, bin: name }),
    value: id,
  }));
  return (
    <ValueQuestion
      title={t("web.import.binQuestion")}
      body={t(options.length ? "web.import.binBody" : "web.import.binNone", {
        site: siteName,
      })}
      target={t("web.import.target")}
      rows={parts.places.map(({ storeroom, bin, records, target }) => ({
        key: JSON.stringify([storeroom, bin]),
        label: words.binWords({ storeroom, bin }),
        count: records,
        options,
        chosen: target && target !== "left_out" ? target.id : (target ?? ""),
      }))}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm(
          parts.places.map(({ source, storeroom, bin }, i) => {
            const id = answers[i] ?? "left_out";
            return {
              source,
              storeroom,
              bin,
              target: id === "left_out" ? id : { id },
            };
          }),
        )
      }
    />
  );
}

/** One stock unit for every part whose row gives none. */
export function UnitQuestion({
  count,
  chosen,
  onConfirm,
  onClose,
}: {
  count: number;
  chosen: string | null | undefined;
  onClose: () => void;
  onConfirm: (unit: string | null) => void;
}) {
  return (
    <ValueQuestion
      title={t("web.import.unitQuestion")}
      body={t("web.import.unitBody")}
      target={t("web.import.target")}
      rows={[
        {
          key: "unit",
          label: t("web.import.unitNone"),
          count,
          options: [],
          typed: {
            option: t("web.import.unitAll"),
            label: t("web.import.field.stock_unit"),
            limit: MAX_STOCK_UNIT_LENGTH,
          },
          chosen:
            chosen === null
              ? "left_out"
              : chosen === undefined
                ? ""
                : TYPED + chosen,
        },
      ]}
      onClose={onClose}
      onConfirm={([answer = "left_out"]) =>
        onConfirm(
          answer === "left_out" ? null : answer.slice(TYPED.length).trim(),
        )
      }
    />
  );
}

/** What every meter whose row doesn't say counts. */
export function MeterKindQuestion({
  count,
  chosen,
  onConfirm,
  onClose,
}: {
  count: number;
  chosen: ImportMeterKind | null | undefined;
  onClose: () => void;
  onConfirm: (kind: ImportMeterKind | null) => void;
}) {
  return (
    <ValueQuestion
      title={t("web.import.meterKindQuestion")}
      body={t("web.import.meterKindBody")}
      target={t("web.import.target")}
      rows={[
        {
          key: "meter_kind",
          label: t("web.import.meterKindNone"),
          count,
          options: importChoices.meter_kind.map((value) => ({
            value,
            label: importChoiceName("meter_kind", value),
          })),
          chosen: chosen === null ? "left_out" : chosen,
        },
      ]}
      onClose={onClose}
      onConfirm={([answer]) =>
        onConfirm(importChoices.meter_kind.find((k) => k === answer) ?? null)
      }
    />
  );
}

/** PMs that come in make no work orders yet, and what that asks of a person. */
export function PmsOff({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <section className="form-panel">
      <h2>{t("web.import.pmsOff")}</h2>
      <p>{words.pmsOff(count)}</p>
    </section>
  );
}

/** One status, priority or work type for every work order whose rows give none. */
export function BlanksQuestion({
  blanks: { fields: blanks, records },
  chosen,
  onConfirm,
  onClose,
}: {
  blanks: ReturnType<typeof blankChoices>;
  chosen: ImportMapping["blanks"];
  onClose: () => void;
  onConfirm: (blanks: NonNullable<ImportMapping["blanks"]>) => void;
}) {
  return (
    <ValueQuestion
      title={t("web.import.blanksQuestion")}
      body={t("web.import.blanksBody")}
      target={t("web.import.target")}
      affectedRecords={records}
      rows={blanks.map(({ field, count }) => {
        const to = chosen?.[field];
        return {
          key: field,
          label: t("web.import.noValue", {
            field: importFieldName(field, "work_order"),
          }),
          count,
          options: choiceOptions(field),
          chosen: to === null ? "left_out" : to,
        };
      })}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm(
          Object.fromEntries(
            blanks.map(({ field }, i) => [
              field,
              answers[i] === "left_out" ? null : (answers[i] ?? null),
            ]),
          ),
        )
      }
    />
  );
}

const choiceOptions = (field: ImportChoiceField) =>
  importChoices[field].map((value) => ({
    label: importChoiceName(field, value),
    value,
  }));

/** What each of the old system's own words for a status, priority or work type becomes. */
export function ChoiceQuestion({
  title,
  field,
  values,
  chosen,
  onConfirm,
  onClose,
}: {
  title: string;
  field: ImportChoiceField;
  values: readonly { value: string; count: number }[];
  chosen: ReadonlyMap<string, string | null>;
  onClose: () => void;
  onConfirm: (matches: ValueMatch[]) => void;
}) {
  return (
    <ValueQuestion
      title={title}
      body={t("web.import.choiceBody")}
      target={t("web.import.target")}
      rows={values.map(({ value, count }) => {
        const to = chosen.get(value);
        return {
          key: value,
          label: value,
          count,
          options: choiceOptions(field),
          chosen: to === null ? "left_out" : to,
        };
      })}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm(
          values.map(({ value }, i) => ({
            from: value,
            to: answers[i] === "left_out" ? null : (answers[i] ?? null),
          })),
        )
      }
    />
  );
}
