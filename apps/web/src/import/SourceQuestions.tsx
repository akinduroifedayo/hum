import { t } from "@hum/i18n/web";
import {
  type ImportBatch,
  type ImportBatchName,
  type ImportTable,
  importColumnFacts,
  importFileNames,
} from "@hum/session";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import { headingText, importCopy as words } from "../import-copy.ts";
import type { SourceAsk } from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";

/** A question about where a file is from. Closing it answers nothing. */
function Question({
  title,
  ready,
  confirm,
  note,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  ready: boolean;
  confirm: string;
  note?: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <form
      className="import-question"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onConfirm();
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
      <div className="import-question-body">{children}</div>
      <footer>
        {note ? <p className="import-question-note">{note}</p> : null}
        <div className="import-actions">
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!ready}
          >
            {confirm}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
          >
            {t("web.import.from.cancel")}
          </button>
        </div>
      </footer>
    </form>
  );
}

const NEW = "new";

/** `Which import does it continue?` Nothing is chosen for the Admin. */
export function SourceQuestion({
  file,
  batches,
  other,
  past,
  when,
  onConfirm,
  onClose,
}: {
  file: string;
  batches: readonly ImportBatchName[];
  other: Extract<SourceAsk, { about: "source" }>["other"];
  past: readonly ImportBatch[];
  when: (iso: string) => string;
  onConfirm: (continues: ImportBatchName | null) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const title = t("web.import.from.which", { file });
  const batch = batches.find(({ id }) => id === value);
  return (
    <Question
      title={title}
      ready={value === NEW || batch !== undefined}
      confirm={t("web.import.confirmKind")}
      onConfirm={() => onConfirm(batch ?? null)}
      onClose={onClose}
    >
      <p>{t("web.import.from.whichBody")}</p>
      {other ? <p>{t("web.import.from.mixed")}</p> : null}
      <RadioGroup aria-label={title} value={value} onChange={setValue}>
        {batches.map(({ id, number }) => {
          const its = past.find((b) => b.id === id);
          return (
            <Radio key={id} value={id} isDisabled={other === "new"}>
              <span className="import-choice">
                <span>{words.batch(number)}</span>
                {its ? (
                  <>
                    <span className="import-file">
                      {importFileNames(its).join(", ")}
                    </span>
                    <span>
                      {t("web.import.by", {
                        who: its.created_by,
                        when: when(its.created_at),
                      })}
                    </span>
                  </>
                ) : null}
              </span>
            </Radio>
          );
        })}
        <Radio value={NEW} isDisabled={other === "continues"}>
          <span className="import-choice">
            <span>{t("web.import.from.none")}</span>
            <span>{t("web.import.from.noneBody")}</span>
          </span>
        </Radio>
      </RadioGroup>
    </Question>
  );
}

/** `Does it hold the same IDs?` The Admin ticks it: Hum never does. */
export function SameIdsQuestion({
  file,
  table,
  column,
  batch,
  heading,
  value,
  onConfirm,
  onClose,
}: {
  file: string;
  table: ImportTable;
  column: number;
  batch: number;
  heading: string;
  value: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [same, setSame] = useState(false);
  const names = {
    now: words.columnName(table.headers, column),
    was: headingText(heading),
  };
  const name = words.batch(batch);
  const facts = [
    [t("web.import.from.was", { name }), names.was],
    [t("web.import.from.now", { file }), names.now],
    [
      t("web.import.from.samples"),
      importColumnFacts(table, column).samples.join(", "),
    ],
    [t("web.import.from.unknown", { name }), value],
  ];
  return (
    <Question
      title={t("web.import.from.same", names)}
      ready={same}
      confirm={t("web.import.from.confirm")}
      note={t("web.import.from.notYet")}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>{t("web.import.from.sameBody")}</p>
      <dl className="import-facts import-same">
        {facts.map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="import-file">{text}</dd>
          </div>
        ))}
      </dl>
      <Checkbox isSelected={same} onChange={setSame}>
        {t("web.import.from.tick", names)}
      </Checkbox>
    </Question>
  );
}
