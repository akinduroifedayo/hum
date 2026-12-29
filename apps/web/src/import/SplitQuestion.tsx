import { t } from "@hum/i18n/web";
import {
  attachmentNames,
  type ColumnRule,
  type ImportTable,
  importTokens,
  type Separator,
  separators,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { importCopy as words } from "../import-copy.ts";
import {
  coveredRecords,
  type Matching,
  splitExamples,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";

const names = {
  ";": () => t("web.import.split.semicolon"),
  ",": () => t("web.import.split.comma"),
  "/": () => t("web.import.split.slash"),
  "\n": () => t("web.import.split.line"),
  none: () => t("web.import.split.none"),
} satisfies Record<Separator, () => string>;

/** How a cell that names several files or people is split, over three real cells. */
export function SplitQuestion({
  table,
  matching,
  column,
  onClose,
  onConfirm,
}: {
  table: ImportTable;
  matching: Matching;
  column: number;
  onClose: () => void;
  onConfirm: (rule: ColumnRule) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => title.current?.focus(), []);
  const rule = matching.rules?.find((r) => r.column === column);
  const field = matching.columns[column] ?? "";
  const namesIn = (cell: string, separator: Separator) =>
    field === "attachments"
      ? attachmentNames(cell, separator)
      : (importTokens(cell, { multiple: true, separator }) ?? []);
  const [separator, setSeparator] = useState<Separator | null>(
    rule && "separator" in rule ? rule.separator : null,
  );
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
        if (separator) onConfirm({ column, separator });
      }}
    >
      <header>
        <h2 id={id} ref={title} tabIndex={-1}>
          {words.columnName(table.headers, column)} · {t("web.import.splitAt")}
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
        <RadioGroup
          aria-label={t("web.import.splitAt")}
          value={separator}
          onChange={(value) =>
            setSeparator(separators.find((s) => s === value) ?? null)
          }
        >
          {separators.map((value) => (
            <Radio key={value} value={value}>
              {names[value]()}
            </Radio>
          ))}
        </RadioGroup>
        <ul className="import-split">
          {splitExamples(table, column, field).map((cell) => (
            <li key={cell}>
              <span className="import-file">{cell}</span>
              {separator ? (
                <ul>
                  {namesIn(cell, separator).map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <footer>
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!separator}
        >
          {words.confirmValues(
            matching.kind,
            coveredRecords(table, column, matching.identify),
          )}
        </button>
      </footer>
    </form>
  );
}
