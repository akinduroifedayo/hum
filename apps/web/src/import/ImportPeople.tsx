import { t } from "@hum/i18n/web";
import type { ImportOutcome } from "@hum/session";
import { useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { importFieldName, importCopy as words } from "../import-copy.ts";
import type { Filter } from "../import-model.ts";
import { apart, keyOf, mayTick } from "../import-people.ts";
import { firstColumns } from "./ImportSheet.tsx";
import { type GridColumn, RecordGrid } from "./RecordGrid.tsx";

const filesOf = ({ origins }: ImportOutcome) =>
  origins?.map((o) => `${o.source} · ${words.number(o.row)}`).join(", ") ?? "";
const nameOf = ({ name, rows }: ImportOutcome) =>
  name || t("web.import.ref.row", { row: words.number(rows[0] ?? 0) });

/** The box that chooses someone to merge. A row that can't come in has none. */
export function Tick({
  person,
  ticked,
  onTick,
  inGrid = false,
}: {
  person: ImportOutcome;
  ticked: ReadonlySet<string>;
  onTick: (person: ImportOutcome) => void;
  /** The grid's own cell is in the Tab order, and passes on what is pressed. */
  inGrid?: boolean;
}) {
  if (!mayTick(person)) return null;
  return (
    <Checkbox
      aria-label={t("web.import.people.tick", { name: nameOf(person) })}
      isSelected={ticked.has(keyOf(person))}
      onChange={() => onTick(person)}
      excludeFromTabOrder={inGrid}
    />
  );
}

/** Everyone the files name, whichever file they are in. */
export function PeopleGrid({
  people,
  filter,
  compact,
  ticked,
  onTick,
}: {
  people: readonly ImportOutcome[];
  filter: Filter;
  compact: boolean;
  ticked: ReadonlySet<string>;
  onTick: (person: ImportOutcome) => void;
}) {
  const text = (
    key: string,
    width: number,
    head: string,
    value: (person: ImportOutcome) => string,
    className?: string,
  ): GridColumn => {
    const of = (at: number) => {
      const person = people[at];
      return person ? value(person) : "";
    };
    return { key, width, head, className, cell: of, title: of };
  };
  const onImport = firstColumns("person", filter, compact, (at) => ({
    row: "",
    outcome: people[at] ?? null,
  })).slice(1);
  const columns: GridColumn[] = [
    {
      key: "tick",
      width: 44,
      pinned: "always",
      className: "is-tick",
      head: <span className="sr-only">{t("web.import.people.ticks")}</span>,
      cell: (at) => {
        const person = people[at];
        return person ? (
          <Tick person={person} ticked={ticked} onTick={onTick} inGrid />
        ) : null;
      },
    },
    ...onImport,
    {
      ...text("name", 220, importFieldName("name", "person"), nameOf),
      pinned: "wide",
    },
    text(
      "email",
      260,
      importFieldName("email", "person"),
      (p) => p.source_id ?? "",
    ),
    text(
      "rate",
      120,
      importFieldName("rate", "person"),
      (p) => p.rate ?? "",
      "is-count",
    ),
    text("files", 280, t("web.import.source"), filesOf, "is-file"),
  ];
  return (
    <RecordGrid
      label={t("web.import.kind.person")}
      columns={columns}
      lines={people.length}
      empty={t(`web.import.none.${filter}`)}
    />
  );
}

/** A notice that holds nothing up. */
export function PairsNotice({
  count,
  shown,
  onShow,
}: {
  count: number;
  /** Whether only the pairs show. */
  shown: boolean;
  onShow: (pairs: boolean) => void;
}) {
  if (count === 0) return null;
  return (
    <p className="import-pairs">
      {words.pairs(count)}{" "}
      <button
        type="button"
        className="ai-text-button"
        onClick={() => onShow(!shown)}
      >
        {t(shown ? "web.import.people.showAll" : "web.import.people.showPairs")}
      </button>
    </p>
  );
}

/** `Merge` for two ticked people, or why they stay two. */
export function MergeAction({
  chosen,
  onMerge,
}: {
  chosen: readonly ImportOutcome[];
  onMerge: () => void;
}) {
  const [a, b] = chosen;
  if (!a || !b || chosen.length !== 2) return null;
  const why = apart(a, b);
  return why ? (
    <p role="status">{t(`web.import.people.apart.${why}`)}</p>
  ) : (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={onMerge}
    >
      {t("web.import.people.merge")}
    </button>
  );
}

export function MergeDialog({
  two,
  onClose,
  onApart,
  onMerge,
}: {
  two: readonly [ImportOutcome, ImportOutcome];
  onClose: () => void;
  onApart: () => void;
  onMerge: (keep: ImportOutcome, other: ImportOutcome) => void;
}) {
  const [kept, setKept] = useState<string | null>(null);
  const [a, b] = two;
  const ask = t("web.import.people.keepName");
  return (
    <Modal
      width={480}
      title={t("web.import.people.mergeTitle")}
      intro=""
      busy={false}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (kept === "0") onMerge(a, b);
        if (kept === "1") onMerge(b, a);
      }}
      body={
        <div className="import-dialog">
          <p>{ask}</p>
          <RadioGroup aria-label={ask} value={kept} onChange={setKept}>
            {two.map((person, at) => (
              <Radio key={keyOf(person)} value={String(at)}>
                <span className="import-choice">
                  <span>{nameOf(person)}</span>
                  <span>
                    {[
                      person.source_id ?? t("web.import.people.noEmail"),
                      ...(person.rate
                        ? [t("web.import.people.rate", { rate: person.rate })]
                        : []),
                    ].join(" · ")}
                  </span>
                  <span className="import-file">{filesOf(person)}</span>
                </span>
              </Radio>
            ))}
          </RadioGroup>
        </div>
      }
      note=""
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onApart}
          >
            {t("web.import.people.keepApart")}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={kept === null}
          >
            {t("web.import.people.merge")}
          </button>
        </>
      }
    />
  );
}

/** What was last said about the people, until something else is, with `Undo`. */
export function PeopleDone({
  said,
  onUndo,
}: {
  said: string | null;
  onUndo: () => void;
}) {
  return (
    <>
      <p role="status">{said}</p>
      {said ? (
        <button type="button" className="ai-text-button" onClick={onUndo}>
          {t("web.import.people.undo")}
        </button>
      ) : null}
    </>
  );
}
