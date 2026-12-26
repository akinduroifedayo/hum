import { t } from "@hum/i18n/web";
import {
  columnExamples,
  type ImportKind,
  type ImportProposedSheet,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  importKinds,
  type KindChoice,
} from "@hum/session";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import {
  type ColumnChoice,
  type Draft,
  fieldChoices,
  kindValues,
  recordCount,
} from "../import-model.ts";
import { proposalCopy as copy } from "../import-proposals-copy.ts";
import {
  type ColumnAsk,
  type FilledField,
  groupOf,
  type HoldsAsk,
  placeBeside,
  splitWith,
} from "../import-proposals-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { KindValuesQuestion } from "./ImportParts.tsx";
import { AiReason, SystemHint } from "./ProposalNotes.tsx";

const VALUES_SHOWN = 5;

/** `C`, `E` and `R` press the three buttons, but not from a field a person types in. */
export function pressed(event: KeyboardEvent): string | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  const on = event.target as Element;
  if (on.closest("[role=listbox]")) return null;
  if (event.key === "Escape") return "escape";
  return on.closest("input:not([type=radio]), select, textarea, [data-field]")
    ? null
    : event.key.toLowerCase();
}

/** One column nobody has decided: what Hum has to say, and the person's answer. */
export function ColumnQuestion({
  draft,
  table,
  kind,
  index,
  ask,
  position,
  online,
  narrow,
  onMove,
  onClose,
  onConfirm,
  onReject,
}: {
  draft: Draft;
  /** The rows of this kind. */
  table: ImportTable;
  kind: ImportKind;
  index: number;
  ask: ColumnAsk;
  position: { at: number; total: number };
  online: boolean;
  narrow: boolean;
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  onConfirm: (fields: readonly FilledField[]) => void;
  onReject: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState("");
  const [corner, setCorner] = useState<{
    insetInlineStart: number;
  } | null>(null);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const toField = useRef(false);

  const matches = draft.split
    ? draft.matches.filter((m) => m.kind === kind)
    : draft.matches;
  const several = matches.length > 1;
  const column = words.columnName(table.headers, index);
  const proposal = "fields" in ask ? ask : null;
  const looking = ask.state === "proposed" && !editing;
  const group = groupOf(ask);

  const [pickedKind, pickedField] = picked.split(".") as [
    ImportKind,
    ColumnChoice | undefined,
  ];
  const answer: readonly FilledField[] | null =
    looking && proposal
      ? proposal.fields
      : picked === "left_out"
        ? []
        : pickedField
          ? [{ kind: pickedKind, field: pickedField }]
          : null;
  const held = new Set((answer ?? proposal?.fields)?.map((f) => f.kind));
  const one =
    matches.find((m) => held.size === 1 && held.has(m.kind)) ??
    (several ? undefined : matches[0]);
  const count = recordCount(table, one?.identify ?? null);
  const ready = online && answer !== null;
  const confirm = () => {
    if (ready && answer) onConfirm(answer);
  };
  const edit = () => {
    toField.current = true;
    setEditing(true);
  };
  const reject = () => {
    toField.current = true;
    onReject();
  };

  useLayoutEffect(() => {
    const own = form.current;
    const sheet = own?.parentElement;
    const head = sheet?.querySelector(`[data-column="${index}"]`);
    if (!narrow && own && sheet && head) {
      // The sheet brings a column clear of the pinned ones when it takes focus.
      head.querySelector("button")?.focus();
      const place = () => {
        const { left, width } = sheet.getBoundingClientRect();
        const at = (head.closest("th") ?? head).getBoundingClientRect();
        const start = placeBeside(
          { left: at.left - left, right: at.right - left },
          width,
          own.offsetWidth,
          6,
        );
        setCorner(start === null ? null : { insetInlineStart: start });
      };
      place();
      const watch = new ResizeObserver(place);
      watch.observe(sheet);
      title.current?.focus({ preventScroll: true });
      return () => watch.disconnect();
    }
    title.current?.focus();
  }, [index, narrow]);
  useEffect(() => {
    if (looking || !toField.current) return;
    toField.current = false;
    field.current?.querySelector<HTMLElement>("button, select")?.focus();
  }, [looking]);

  const examples =
    columnExamples(table, index, one?.identify, { multiple: false }) ?? [];
  const more = examples.length - VALUES_SHOWN;
  return (
    <form
      ref={form}
      className={`import-question import-ai${corner || narrow ? "" : " is-corner"}`}
      style={corner ?? undefined}
      aria-labelledby={id}
      onKeyDown={(event) => {
        const key = pressed(event);
        if (key === "escape") onClose();
        else if (key === "c") confirm();
        else if (key === "e" && looking) edit();
        else if (key === "r" && proposal) reject();
        else return;
        event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
      }}
    >
      <header>
        <p id={`${id}-at`} className="import-ai-at">
          {t("web.import.ai.position", {
            n: words.number(position.at + 1),
            total: words.number(position.total),
          })}{" "}
          <span className={group === "by_hand" ? undefined : "import-left"}>
            {t(`web.import.ai.${group}`)}
          </span>
        </p>
        <button
          type="button"
          className="site-form-close is-back"
          aria-label={t("web.import.ai.previous")}
          disabled={position.at <= 0}
          onClick={() => onMove(-1)}
        >
          <Icon id="chevron-right" size={16} />
        </button>
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.import.ai.next")}
          disabled={position.at + 1 >= position.total}
          onClick={() => onMove(1)}
        >
          <Icon id="chevron-right" size={16} />
        </button>
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.import.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
        <h2 id={id} ref={title} tabIndex={-1} aria-describedby={`${id}-at`}>
          {proposal
            ? copy.useAs(column, proposal.fields, several)
            : t("web.import.ai.chooseFor", { column })}
        </h2>
      </header>
      <div className="import-question-body">
        {proposal ? <AiReason>{proposal.reason}</AiReason> : null}
        {ask.state === "proposed" ? null : (
          <p>
            {ask.state === "taken"
              ? t("web.import.ai.why.taken", {
                  field: ask.fields
                    .map((f) => importFieldName(f.field as "name", f.kind))
                    .join(", "),
                  column: words.columnName(table.headers, ask.by),
                })
              : t(
                  `web.import.ai.why.${ask.state === "procedure" ? "steps" : ask.state}`,
                )}
          </p>
        )}
        {looking ? null : (
          <div ref={field} data-field>
            <Select
              aria-label={t("web.import.ai.fieldFor", { column })}
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
            >
              <option value="" disabled>
                {t("web.import.chooseField")}
              </option>
              {matches.map((m) => (
                <optgroup key={m.kind} label={copy.kindName(m.kind)}>
                  <option
                    value={`${m.kind}.source_id`}
                    disabled={typeof m.identify === "number"}
                  >
                    {importFieldName("source_id", m.kind)}
                  </option>
                  {fieldChoices(m, index).map(({ field: name, taken }) => {
                    const label = importFieldName(name, m.kind);
                    return (
                      <option
                        key={name}
                        value={`${m.kind}.${name}`}
                        disabled={taken}
                      >
                        {taken
                          ? t("web.import.taken", { field: label })
                          : label}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
              <option value="left_out">{t("web.import.leaveOut")}</option>
            </Select>
          </div>
        )}
        {examples.length ? (
          <table className="import-table import-ai-values">
            <thead>
              <tr>
                <th scope="col">{t("web.import.inFile")}</th>
                <th scope="col" className="is-count">
                  {t("web.import.records")}
                </th>
              </tr>
            </thead>
            <tbody>
              {examples.slice(0, VALUES_SHOWN).map((e) => (
                <tr key={e.value}>
                  <td className="import-file">
                    <bdi>{e.value}</bdi>
                  </td>
                  <td className="is-count">{words.number(e.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>{t("web.import.ai.emptyColumn")}</p>
        )}
        {more > 0 ? (
          <p>
            {t("web.import.ai.moreValues", {
              count: more,
              n: words.number(more),
            })}
          </p>
        ) : null}
      </div>
      <Answers
        confirm={copy.confirm(one?.kind ?? null, count)}
        ready={ready}
        onEdit={looking ? edit : undefined}
        onReject={proposal ? reject : undefined}
      />
    </form>
  );
}

export function Answers({
  confirm,
  ready,
  onEdit,
  onReject,
}: {
  confirm: string;
  ready: boolean;
  onEdit?: (() => void) | undefined;
  onReject?: (() => void) | undefined;
}) {
  return (
    <footer className="import-ai-answers">
      <button
        type="submit"
        className="hum-btn hum-btn--primary"
        disabled={!ready}
      >
        {confirm}
      </button>
      {onEdit ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onEdit}
        >
          {t("web.import.ai.edit")}
        </button>
      ) : null}
      {onReject ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onReject}
        >
          {t("web.import.ai.reject")}
        </button>
      ) : null}
    </footer>
  );
}

/**
 * What one sheet holds. It starts as the question by hand and takes the
 * proposal when it comes, unless the person has begun to answer.
 */
export function HoldsQuestion({
  file,
  table,
  ask,
  sheet,
  hint,
  online,
  byHand,
  onRead,
  onSplit,
  onReject,
}: {
  file: string;
  table: ImportTable;
  ask: HoldsAsk | null;
  sheet: ImportProposedSheet | null;
  hint: ImportSystemHint | null;
  online: boolean;
  byHand: ReactNode;
  onRead: (kinds: readonly ImportKind[]) => void;
  onSplit: (split: ImportSplit) => void;
  onReject: () => void;
}) {
  const [begun, setBegun] = useState(false);
  const [editing, setEditing] = useState(false);
  const [rest, setRest] = useState<KindChoice | "">("");
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const toHand = useRef(false);
  const seen = useRef(false);
  const proposal = ask && ask.about !== "cant_place" && !begun ? ask : null;
  const looking = proposal !== null && !editing;
  useEffect(() => {
    if (looking) {
      seen.current = true;
      const at = document.activeElement;
      if (!at || at === document.body || at.tagName === "H1")
        title.current?.focus();
    } else if (toHand.current) {
      toHand.current = false;
      hand.current?.querySelector<HTMLElement>("input")?.focus();
    }
  }, [looking]);

  const split = proposal?.about === "split" ? proposal.split : null;
  if (!looking || !proposal)
    return editing && split ? (
      <KindValuesQuestion
        table={table}
        column={split.column}
        previous={{ column: split.column, choices: split.choices }}
        onClose={() => setEditing(false)}
        onConfirm={onSplit}
      />
    ) : (
      <div
        ref={hand}
        className="import-ai-hand"
        onChange={() => setBegun(!seen.current)}
      >
        {ask?.about === "cant_place" ? (
          <p>
            <span className="import-left">{t("web.import.ai.cant_place")}</span>{" "}
            {t("web.import.ai.cantHold")}
          </p>
        ) : null}
        {byHand}
      </div>
    );

  const answer = split && splitWith(split, rest || null);
  const ready = online && (!split || answer !== null);
  const confirm = () => {
    if (!ready) return;
    if (proposal.about === "kinds") onRead(proposal.values);
    else if (answer) onSplit(answer);
  };
  const leave = (then: () => void) => {
    toHand.current = true;
    then();
  };
  const counts = new Map(
    (split ? kindValues(table, split.column) : []).map((v) => [
      v.value,
      v.count,
    ]),
  );
  const kinds =
    proposal.about === "kinds" && proposal.values.length > 1
      ? proposal.values
      : [];
  return (
    <form
      className="form-panel import-kind import-ai"
      aria-labelledby={id}
      onKeyDown={(event) => {
        const key = pressed(event);
        if (key === "c") confirm();
        else if (key === "e") leave(() => setEditing(true));
        else if (key === "r") leave(onReject);
        else return;
        event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
      }}
    >
      <p id={`${id}-at`} className="import-left">
        {t("web.import.ai.needs_a_look")}
      </p>
      <h2 id={id} ref={title} tabIndex={-1} aria-describedby={`${id}-at`}>
        {proposal.about === "kinds"
          ? copy.readAs(file, proposal.values)
          : copy.holds(
              file,
              new Set(proposal.split.choices.map((c) => c.kind)).size,
            )}
      </h2>
      <div className="import-question-body">
        {proposal.about === "kinds" ? (
          <AiReason>{proposal.reason}</AiReason>
        ) : (
          <p>
            {t("web.import.ai.splitWhy", {
              column: words.columnName(table.headers, proposal.split.column),
            })}{" "}
            {proposal.split.blank ? t("web.import.ai.splitBlank") : null}
          </p>
        )}
        <SystemHint hint={hint} />
        {kinds.length ? (
          <table className="import-table import-values">
            <thead>
              <tr>
                <th scope="col">{t("web.import.whatItIs")}</th>
                <th scope="col">{t("web.import.columns")}</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((kind) => (
                <tr key={kind}>
                  <th scope="row">{copy.kindName(kind)}</th>
                  <td>
                    {sheet?.columns
                      .filter(
                        ({ proposal: p }) =>
                          p?.group === "needs_a_look" &&
                          p.values.some((v) => v.startsWith(`${kind}.`)),
                      )
                      .map((c) => words.columnName(table.headers, c.index))
                      .join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {split ? (
          <table className="import-table import-values">
            <thead>
              <tr>
                <th scope="col">{t("web.import.inFile")}</th>
                <th scope="col">{t("web.import.records")}</th>
                <th scope="col">{t("web.import.ai.proposed")}</th>
              </tr>
            </thead>
            <tbody>
              {split.choices.map(({ value, kind }) => (
                <tr key={value}>
                  <th scope="row">{value}</th>
                  <td className="is-count">
                    {words.number(counts.get(value) ?? 0)}
                  </td>
                  <td>
                    {kind === "left_out"
                      ? t("web.import.skipRecords")
                      : copy.kindName(kind)}
                  </td>
                </tr>
              ))}
              {split.blank ? (
                <tr>
                  <th scope="row">{t("web.import.blank")}</th>
                  <td className="is-count">{words.number(split.blank)}</td>
                  <td data-field>
                    <Select
                      aria-label={t("web.import.blank")}
                      value={rest}
                      onChange={(event) =>
                        setRest(event.target.value as KindChoice)
                      }
                    >
                      <option value="" disabled>
                        {t("web.import.choose")}
                      </option>
                      {importKinds.map((kind) => (
                        <option key={kind} value={kind}>
                          {copy.kindName(kind)}
                        </option>
                      ))}
                      <option value="left_out">
                        {t("web.import.skipRecords")}
                      </option>
                    </Select>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        ) : null}
      </div>
      <Answers
        confirm={copy.confirm(null, table.rows.length)}
        ready={ready}
        onEdit={() => leave(() => setEditing(true))}
        onReject={() => leave(onReject)}
      />
    </form>
  );
}
