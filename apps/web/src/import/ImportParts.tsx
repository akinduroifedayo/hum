import { t } from "@hum/i18n/web";
import {
  countImport,
  IMPORT_HEADER_ROWS,
  type ImportCounts,
  type ImportKept,
  type ImportKind,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPreview,
  type ImportSource,
  type ImportSplit,
  type ImportTable,
  importKinds,
  importResults,
  importTable,
  importTotal,
  type KindChoice,
  type PlacementTarget,
  unsupportedKind,
} from "@hum/session";
import {
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import {
  importFieldName,
  importReasonParts,
  importCopy as words,
} from "../import-copy.ts";
import {
  confirmsByKey,
  type Filter,
  identifierChoices,
  kindValues,
  locationOptions,
  omittedGroups,
  originLabel,
  recordCount,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { LeftOutFile } from "./import-lines.ts";

/** Records an undone import kept, each with why. */
export function KeptList({
  kept,
}: {
  kept: readonly (Omit<ImportKept, "code"> & { code: string | null })[];
}) {
  const [selected, open] = useState<(typeof kept)[number] | null>(null);
  const close = () => open(null);
  return (
    <>
      <ul className="import-kept">
        {kept.map((item) => {
          const { id, code, name, reason } = item;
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
              <span className="import-by">
                {t(`web.import.undo.why.${reason}`)}
              </span>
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
              <p>{t(`web.import.undo.why.${selected.reason}`)}</p>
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

export const importFilters = ["all", ...importResults] as const;

/** A note above the sheet that needs the Admin's eyes, with what they can do about it. */
export function ImportNote({
  title,
  children,
  actions,
  quiet,
}: {
  /** Heard from somewhere else, so it doesn't interrupt. */
  quiet?: boolean;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="import-note" role={quiet ? undefined : "alert"}>
      <Icon id="alert" size={16} />
      <div>
        <p className="import-note-title">{title}</p>
        <p>{children}</p>
      </div>
      {actions}
    </div>
  );
}

/** The names of the columns that stay out, under the file they are in. */
export function LeftOutColumns({ files }: { files: readonly LeftOutFile[] }) {
  return (
    <section className="form-panel">
      <h2>{t("web.import.leftOut")}</h2>
      <p>{t("web.import.leftOutIntro")}</p>
      <dl className="import-left-out">
        {files.map(({ file, columns }) => (
          <div key={file}>
            <dt className="import-file">{file}</dt>
            <dd>{columns.join(", ")}</dd>
          </div>
        ))}
      </dl>
    </section>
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
  groups,
  narrow,
  outcomes,
  last,
  waiting = [],
  total,
  onOpen,
}: {
  /** One block under another, with what is zero folded away. */
  narrow: boolean;
  outcomes?: ImportOutcome[];
  /** What the last check found. While Hum checks, it says only what stays folded. */
  last?: ImportOutcome[];
  /** The kinds left out by value. They keep their rows, uncounted, until the outcomes are in. */
  waiting?: { label: string; sources: string[] }[];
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
  const uncounted = outcomes ? [] : waiting;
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
    const key = label === undefined ? (kind ?? "total") : `omitted:${label}`;
    const title =
      label !== undefined
        ? label || t("web.import.blank")
        : kind
          ? t(`web.import.kind.${kind}`)
          : t("web.import.total");
    if (narrow) {
      const folds =
        counts ??
        (last &&
          countImport(
            label !== undefined
              ? (omittedGroups(last).find((g) => g.label === label)?.records ??
                  [])
              : last.filter((o) => !kind || o.kind === kind),
          ));
      const zeros = folds ? importResults.filter((r) => folds[r] === 0) : [];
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
            {importResults
              .filter((result) => !zeros.includes(result))
              .map((result) => (
                <div key={result}>
                  <dt>{words.filter(result)}</dt>
                  <dd>{cell(result, counts?.[result])}</dd>
                </div>
              ))}
          </dl>
          {zeros.length > 0 ? (
            <details
              className="import-zeros"
              style={counts ? undefined : { visibility: "hidden" }}
            >
              <summary>{words.noRecords(zeros.length)}</summary>
              <ul>
                {zeros.map((result) => (
                  <li key={result}>{words.filter(result)}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      );
    }
    return (
      <tr key={key}>
        <th scope="row">{title}</th>
        <td
          className="import-file"
          title={typeof file === "string" ? file : undefined}
        >
          {file}
        </td>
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
      {uncounted.map(({ label, sources }) =>
        row(undefined, sources.join(", "), null, 0, label),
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
                <span>{t("web.import.reason.left_out")}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </>
    );
  return (
    <div className="import-table-box">
      <table className="import-table is-counts">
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
                <td>{t("web.import.reason.left_out")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

const FIELDS = "input, textarea, select, [role='combobox'], [role='listbox']";

/**
 * What every question shares. `Confirm`, Enter and `C` all wait for an answer
 * and a connection (DESIGN.md, Import: No connection). `Escape` does what the
 * close button does.
 */
function useQuestion({
  title,
  answered,
  online,
  onConfirm,
  onClose,
}: {
  title: RefObject<HTMLHeadingElement | null>;
  answered: boolean;
  online: boolean;
  onConfirm: () => void;
  onClose?: () => void;
}) {
  const ready = answered && online;
  // `Confirm` can't keep focus once it can't be pressed.
  useLayoutEffect(() => {
    if (!online && document.activeElement?.matches(":disabled"))
      title.current?.focus();
  }, [online, title]);
  return {
    ready,
    form: {
      onSubmit: (event: FormEvent) => {
        event.preventDefault();
        if (ready) onConfirm();
      },
      onKeyDown: (event: KeyboardEvent<HTMLFormElement>) => {
        if (event.key === "Escape" && onClose) {
          event.preventDefault();
          onClose();
          return;
        }
        const inField = (event.target as Element).closest(FIELDS) !== null;
        if (!ready || !confirmsByKey(event, inField)) return;
        event.preventDefault();
        event.currentTarget.requestSubmit();
      },
    },
  };
}

/** The title of a question about a whole file, which takes focus when it opens. */
function FileQuestionHead({
  title,
  heading,
  onClose,
}: {
  title: string;
  heading: RefObject<HTMLHeadingElement | null>;
  onClose?: () => void;
}) {
  useEffect(() => heading.current?.focus(), [heading]);
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <h2 ref={heading} tabIndex={-1} style={{ outline: "none" }}>
        {title}
      </h2>
      {onClose ? (
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.import.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      ) : null}
    </header>
  );
}

export function HeaderQuestion({
  source,
  chosen,
  online,
  onChoose,
  onClose,
}: {
  source: ImportSource;
  /** The row chosen before, when it is asked again. */
  chosen?: number;
  online: boolean;
  onChoose: (header: number) => void;
  onClose?: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(
    chosen === undefined ? null : String(chosen),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const { ready, form } = useQuestion({
    title: heading,
    answered: selected !== null,
    online,
    onConfirm: () => onChoose(Number(selected)),
    onClose,
  });
  const title = t("web.import.headerAsk", { file: source.name });
  return (
    <form className="form-panel import-kind" {...form}>
      <FileQuestionHead title={title} heading={heading} onClose={onClose} />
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
        disabled={!ready}
      >
        {selected
          ? t("web.import.confirmRow", { row: selected })
          : t("web.import.confirmKind")}
      </button>
    </form>
  );
}

/** A question opens at its title. On a narrow page it takes the place of a list that may be scrolled. */
function startAtTitle(title: HTMLHeadingElement | null) {
  title?.focus({ preventScroll: true });
  title?.closest(".import-narrow")?.scrollTo(0, 0);
}

/** What the file holds. Nothing is chosen for the Admin. */
export function KindQuestion({
  file,
  table,
  chosen = null,
  online,
  onKind,
  onClose,
}: {
  file: string;
  table: ImportTable;
  /** The kind confirmed before, when it is asked again. */
  chosen?: ImportKind | null;
  online: boolean;
  onKind: (kind: ImportKind) => void;
  onClose?: () => void;
}) {
  const [kind, setKind] = useState<ImportKind | null>(chosen);
  const heading = useRef<HTMLHeadingElement>(null);
  const { ready, form } = useQuestion({
    title: heading,
    answered: kind !== null,
    online,
    onConfirm: () => {
      if (kind) onKind(kind);
    },
    onClose,
  });
  return (
    <form className="form-panel import-kind" {...form}>
      <FileQuestionHead
        title={t("web.import.kindTitle", { file })}
        heading={heading}
        onClose={onClose}
      />
      <p className="ai-row-detail">
        {t("web.import.fileChoice")} {words.rowsRead(table.rows.length)}.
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
        disabled={!ready}
      >
        {t("web.import.confirmKind")}
      </button>
    </form>
  );
}

/** Only the open question owns these unconfirmed answers. */
export interface QuestionDraft {
  id: string;
  identifier?: string;
  values?: string[];
  focus?: number;
}

function useQuestionFocus(
  title: RefObject<HTMLHeadingElement | null>,
  answer: QuestionDraft,
) {
  const controls = (form: Element) =>
    Array.from(
      form.querySelectorAll<HTMLElement>(
        'header button, input[type="radio"], [role="combobox"], footer button',
      ),
    );
  useEffect(() => {
    const form = title.current?.closest("form");
    const target =
      form && answer.focus !== undefined ? controls(form)[answer.focus] : null;
    if (!target || target.matches(":disabled")) startAtTitle(title.current);
    else target.focus({ preventScroll: true });

    // The viewport can shrink without switching layouts. Check the whole
    // label, but scroll the radio itself to respect the list's scroll padding.
    const viewport =
      form?.closest(".import-narrow") ??
      form?.querySelector(".import-question-body");
    if (!viewport || !form) return;
    const watch = new ResizeObserver(() => {
      const active = document.activeElement;
      if (
        !(active instanceof HTMLElement) ||
        !viewport.contains(active) ||
        !form.contains(active)
      )
        return;
      const box = (active.closest("label") ?? active).getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const foot = form.querySelector("footer");
      const bottom =
        foot && !foot.contains(active)
          ? Math.min(view.bottom, foot.getBoundingClientRect().top)
          : view.bottom;
      if (box.top < view.top || box.bottom > bottom)
        active.scrollIntoView({ block: "center" });
    });
    watch.observe(viewport);
    return () => watch.disconnect();
  }, [answer, title]);
  return (event: FocusEvent<HTMLFormElement>) => {
    answer.focus = controls(event.currentTarget).indexOf(
      event.target as HTMLElement,
    );
  };
}

/** `Which column identifies each asset?`, with what Hum counted in each column. */
export function IdentifyQuestion({
  answer,
  kind,
  table,
  chosen,
  excluded,
  online,
  file,
  noneRefused,
  onConfirm,
  onClose,
}: {
  answer: QuestionDraft;
  kind: ImportKind;
  table: ImportTable;
  chosen: number | null | undefined;
  excluded?: number;
  online: boolean;
  file: string;
  /** Why `None of these` can't be chosen here, or null while it can. */
  noneRefused: string | null;
  onConfirm: (column: number | null) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [picking, setValue] = useState(
    answer.identifier ??
      (chosen === undefined ? null : chosen === null ? "none" : String(chosen)),
  );
  const value = noneRefused && picking === "none" ? null : picking;
  const onFocusCapture = useQuestionFocus(title, answer);
  const choices = identifierChoices(table).filter((c) => c.column !== excluded);
  const picked = choices.find(({ column }) => String(column) === value);
  const unclear = picked ? picked.empty + picked.repeated : 0;
  const { ready, form } = useQuestion({
    title,
    answered: value !== null,
    online,
    onConfirm: () => onConfirm(value === "none" ? null : Number(value)),
    onClose,
  });
  return (
    <form
      onFocusCapture={onFocusCapture}
      className="import-question"
      aria-labelledby={titleId}
      {...form}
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
        <RadioGroup
          aria-labelledby={titleId}
          value={value}
          onChange={(next) => {
            answer.identifier = next;
            setValue(next);
          }}
        >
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
          {noneRefused ? null : (
            <Radio value="none">
              <span className="import-choice">
                <span>{t("web.import.identifyNone")}</span>
                <span>{t("web.import.identifyNoneBody")}</span>
              </span>
            </Radio>
          )}
        </RadioGroup>
        {noneRefused ? (
          <div className="import-note">
            <Icon id="alert" size={16} />
            <div>
              <p className="import-note-title">
                {t("web.import.missingIdentifier", { file })}
              </p>
              <p>{noneRefused}</p>
            </div>
          </div>
        ) : null}
      </div>
      <footer>
        {unclear > 0 ? (
          <p className="import-unclear">{words.identifyErrors(unclear)}</p>
        ) : null}
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!ready}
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
  /** The whole name of the choice, and what shows for it where that is shorter. */
  label: string;
  name?: string;
  where?: string;
  count: number;
  options: { label: string; value: string }[];
  note?: string;
  chosen?: string;
}

function ValueQuestion({
  answer,
  title,
  body,
  rows,
  optional,
  online,
  narrow,
  onConfirm,
  onClose,
}: {
  answer: QuestionDraft;
  title: string;
  body: string;
  rows: ValueRow[];
  optional?: boolean;
  online: boolean;
  /** Each value is a block of its own, not a row of a table. */
  narrow: boolean;
  onClose: () => void;
  onConfirm: (values: string[]) => void;
}) {
  const [values, setValues] = useState(
    () => answer.values ?? rows.map((r) => r.chosen ?? ""),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const onFocusCapture = useQuestionFocus(heading, answer);
  const count = rows.reduce((n, r, i) => n + (values[i] ? r.count : 0), 0);
  const total = rows.reduce((n, r) => n + r.count, 0);
  const { ready, form } = useQuestion({
    title: heading,
    answered: optional ? count > 0 : count === total,
    online,
    onConfirm: () => onConfirm(values),
    onClose,
  });
  const answerName = optional
    ? t("web.import.field.location")
    : t("web.import.whatItIs");
  const select = (r: ValueRow, i: number) => (
    <Select
      aria-label={r.label}
      value={values[i] ?? ""}
      onChange={(e) => {
        answer.values = values.with(i, e.target.value);
        setValues(answer.values);
      }}
    >
      <option value="" disabled={!optional}>
        {t("web.import.choose")}
      </option>
      {r.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      <option value="left_out">{t("web.import.skipRecords")}</option>
    </Select>
  );
  return (
    <form
      onFocusCapture={onFocusCapture}
      className="import-question"
      aria-labelledby={id}
      {...form}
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
        {narrow ? (
          <ul className="import-value-blocks">
            {rows.map((r, i) => (
              <li key={r.key}>
                <dl>
                  <div>
                    <dt>{t("web.import.inFile")}</dt>
                    <dd>
                      <strong>{r.name ?? r.label}</strong>
                      {r.where ? <p>{r.where}</p> : null}
                      {r.note ? <p>{r.note}</p> : null}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("web.import.records")}</dt>
                    <dd>{words.number(r.count)}</dd>
                  </div>
                </dl>
                <span aria-hidden="true">{answerName}</span>
                {select(r, i)}
              </li>
            ))}
          </ul>
        ) : (
          <table className="import-table import-values">
            <thead>
              <tr>
                <th scope="col">{t("web.import.inFile")}</th>
                <th scope="col">{t("web.import.records")}</th>
                <th scope="col">{answerName}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <th scope="row">
                    {r.name ?? r.label}
                    {r.where ? (
                      <p className="import-value-where" title={r.where}>
                        {r.where}
                      </p>
                    ) : null}
                    {r.note ? <p>{r.note}</p> : null}
                  </th>
                  <td className="is-count">{words.number(r.count)}</td>
                  <td>{select(r, i)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <footer>
        <button
          className="hum-btn hum-btn--primary"
          type="submit"
          disabled={!ready}
        >
          {t("web.import.confirmRecords", {
            count: optional && count ? count : total,
            n: words.number(optional && count ? count : total),
          })}
        </button>
      </footer>
    </form>
  );
}

export function KindValuesQuestion({
  answer,
  table,
  column,
  previous,
  online,
  narrow,
  onConfirm,
  onClose,
}: {
  answer: QuestionDraft;
  table: ImportTable;
  column: number;
  previous?: ImportSplit;
  online: boolean;
  narrow: boolean;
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
      answer={answer}
      online={online}
      narrow={narrow}
      title={t("web.import.kindQuestion", {
        column: words.columnName(table.headers, column),
      })}
      body={t("web.import.kindExplanation")}
      rows={values.map(({ value, count }) => ({
        key: value,
        label: value || t("web.import.blank"),
        count,
        chosen: earlier.get(value),
        options: unsupportedKind(value) ? [] : options,
        note: unsupportedKind(value)
          ? t("web.import.unsupported", { value })
          : undefined,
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
  answer,
  preview,
  online,
  narrow,
  onConfirm,
  onClose,
}: {
  answer: QuestionDraft;
  preview: ImportPreview;
  online: boolean;
  narrow: boolean;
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
            name: o.name || t("web.import.blank"),
            where: [
              t("web.import.ref.row", { row: String(origin.row) }),
              origin.source,
            ].join(" · "),
            count: 1,
            options,
          },
        ]
      : [];
  });
  return (
    <ValueQuestion
      answer={answer}
      online={online}
      narrow={narrow}
      optional
      title={t("web.import.placeQuestion")}
      body={t("web.import.placeBody")}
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
