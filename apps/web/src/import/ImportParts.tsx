import { t } from "@hum/i18n/web";
import {
  type ImportCounts,
  type ImportKept,
  type ImportKind,
  type ImportOutcome,
  type ImportTable,
  importResults,
  importTotal,
} from "@hum/session";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { importReasonParts, importCopy as words } from "../import-copy.ts";
import {
  type Filter,
  identifierChoices,
  recordCount,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";

/** Records an undone import kept, each with why. */
export function KeptList({
  kept,
}: {
  kept: readonly (Omit<ImportKept, "code"> & { code: string | null })[];
}) {
  return (
    <ul className="import-kept">
      {kept.map(({ id, code, name, reason }) => (
        <li key={id}>
          <span className="import-file">{code}</span>
          <span className="import-list-name">{name}</span>
          <span className="import-by">
            {t(`web.import.undo.why.${reason}`)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export const importFilters = ["all", ...importResults] as const;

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
  outcome: Pick<ImportOutcome, "result" | "reason">;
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
  filter,
  onFilter,
  narrow,
}: {
  counts: ImportCounts;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  narrow: boolean;
}) {
  const count = (f: Filter) => (f === "all" ? importTotal(counts) : counts[f]);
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
        <button
          key={f}
          type="button"
          aria-pressed={f === filter}
          onClick={() => onFilter(f)}
        >
          {words.filter(f)} <span>{words.number(count(f))}</span>
        </button>
      ))}
    </div>
  );
}

/** The counts of one import, before it runs and as its report. Each opens its list. */
export function ImportCountsTable({
  kind,
  file,
  counts,
  records,
  left,
  narrow,
  onOpen,
  onChangeKind,
}: {
  kind: ImportKind;
  file: string;
  /** Null until Hum has checked the file. */
  counts: ImportCounts | null;
  records: string;
  /** Decisions left; undefined in a report. */
  left?: number;
  narrow: boolean;
  onOpen: (filter: Filter) => void;
  onChangeKind?: () => void;
}) {
  const change = onChangeKind ? (
    <button
      type="button"
      className="ai-text-button"
      aria-label={t("web.import.changeKind")}
      onClick={onChangeKind}
    >
      {t("web.import.change")}
    </button>
  ) : null;
  const cell = (filter: Filter, count: number | null) => {
    if (count === null)
      return <span title={t("web.import.unknownYet")}>–</span>;
    const n = words.number(count);
    if (count === 0) return n;
    return (
      <button
        type="button"
        className="ai-text-button"
        aria-label={t("web.import.openList", { name: words.filter(filter), n })}
        onClick={() => onOpen(filter)}
      >
        {n}
      </button>
    );
  };
  const facts: [string, string, ReactNode][] = [
    [
      "records",
      t("web.import.records"),
      counts ? cell("all", importTotal(counts)) : records,
    ],
    ...(left === undefined
      ? []
      : [
          ["left", t("web.import.leftForYou"), words.number(left)] as [
            string,
            string,
            ReactNode,
          ],
        ]),
    ...importResults.map((result): [string, string, ReactNode] => [
      result,
      words.filter(result),
      cell(result, counts?.[result] ?? null),
    ]),
  ];
  if (narrow)
    return (
      <section className="form-panel">
        <h2>
          {t(`web.import.kind.${kind}`)} {change}
        </h2>
        <p className="import-file">{file}</p>
        <dl className="import-facts">
          {facts.map(([key, name, value]) => (
            <div key={key}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  return (
    <div className="import-table-box">
      <table className="import-table">
        <thead>
          <tr>
            <th scope="col">{t("web.import.whatItIs")}</th>
            <th scope="col">{t("web.import.whereItIs")}</th>
            {facts.map(([key, name]) => (
              <th key={key} scope="col" className="is-count">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              {t(`web.import.kind.${kind}`)} {change}
            </th>
            <td className="import-file">{file}</td>
            {facts.map(([key, , value]) => (
              <td key={key} className="is-count">
                {value}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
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
        {t("web.import.kindBody")} {words.rowsRead(table.rows.length)}.
      </p>
      <RadioGroup
        aria-label={t("web.import.kindTitle", { file })}
        value={kind}
        onChange={(value) => setKind(value === "asset" ? "asset" : "location")}
      >
        <Radio value="location">{t("web.import.kind.location")}</Radio>
        <Radio value="asset">{t("web.import.kind.asset")}</Radio>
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
  onConfirm,
  onClose,
}: {
  kind: ImportKind;
  table: ImportTable;
  chosen: number | null | undefined;
  onConfirm: (column: number | null) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [value, setValue] = useState(
    chosen === undefined ? null : chosen === null ? "none" : String(chosen),
  );
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const choices = identifierChoices(table);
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
