import { t } from "@hum/i18n/web";
import {
  type ImportBatch,
  type ImportSourceOption,
  type ImportTable,
  importColumnFacts,
} from "@hum/session";
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import { headingText, importCopy as words } from "../import-copy.ts";
import {
  type SourceAnswer,
  type SourceChoices,
  sameOption,
} from "../import-model.ts";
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
  useLayoutEffect(() => {
    const target = heading.current;
    if (!target) return;
    // On narrow screens the question replaces the list. Focus alone can
    // leave the first lines of a long file name above the scrollport.
    const narrow = target.closest(".import-narrow");
    if (narrow) narrow.scrollTop = 0;
    target.focus({ preventScroll: narrow !== null });
  }, []);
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
const optionValue = (at: number) => `option-${at}`;
const systemValue = (key: string) => `system-${key}`;

/** The choice that stands for what the Admin said before. */
function chosen(
  { options, systems, lead }: SourceChoices,
  from: SourceAnswer | undefined,
): string | null {
  // Never asked, the files here came in as one.
  if (!from) return lead.length ? systemValue(systems[0]?.key ?? "") : null;
  const { continues } = from;
  if (continues) {
    const at = options.findIndex((o) => sameOption(o, continues));
    return at < 0 ? null : optionValue(at);
  }
  return systems.some(({ key }) => key === from.system)
    ? systemValue(from.system)
    : NEW;
}

/**
 * `Which system is it from?` Only a suggestion, or what the Admin said before,
 * is chosen for them. With nothing in Hum yet it asks if two files are together.
 */
export function SourceQuestion({
  choices,
  needed,
  past,
  when,
  onConfirm,
  onClose,
}: {
  choices: SourceChoices;
  /** Hum can't go on without it, so an earlier answer doesn't count. */
  needed: boolean;
  past: readonly ImportBatch[];
  when: (iso: string) => string;
  onConfirm: (from: SourceAnswer) => void;
  onClose: () => void;
}) {
  const { draft, options, systems, suggested, fresh } = choices;
  const file = draft.source.name;
  const before = needed ? null : chosen(choices, draft.from);
  const [value, setValue] = useState(
    needed && suggested ? optionValue(options.indexOf(suggested)) : before,
  );
  const [system] = systems;
  const pair = !options.length && systems.length === 1 ? system : undefined;
  const title = pair
    ? t("web.import.from.pair", { file, files: words.files(pair.files) })
    : t("web.import.from.systemOf", { file });
  const confirm = () => {
    if (value === before) return onClose();
    const at = options.findIndex((_, i) => optionValue(i) === value);
    const continues = options[at];
    const joined = systems.find(({ key }) => systemValue(key) === value);
    onConfirm(
      continues
        ? { continues }
        : { continues: null, system: joined?.key ?? fresh },
    );
  };
  return (
    <Question
      title={title}
      ready={value !== null}
      confirm={t("web.import.confirmKind")}
      onConfirm={confirm}
      onClose={onClose}
    >
      <p>
        {suggested
          ? t("web.import.from.suggested", {
              name: words.origin(suggested, suggested.files),
            })
          : t("web.import.from.systemBody")}
      </p>
      <RadioGroup aria-label={title} value={value} onChange={setValue}>
        {options.map((option, at) => (
          <Radio key={optionValue(at)} value={optionValue(at)}>
            <Option option={option} past={past} when={when} />
          </Radio>
        ))}
        {systems.map(({ key, files }) => (
          <Radio key={key} value={systemValue(key)}>
            <span className="import-choice">
              <span>
                {pair
                  ? t("web.import.from.same.yes")
                  : t("web.import.from.sameAs", { files: words.files(files) })}
              </span>
              {pair ? <span>{t("web.import.from.same.yesBody")}</span> : null}
            </span>
          </Radio>
        ))}
        <Radio value={NEW}>
          <span className="import-choice">
            <span>
              {pair
                ? t("web.import.from.same.no")
                : t("web.import.from.another")}
            </span>
            <span>
              {pair
                ? t("web.import.from.same.noBody")
                : t("web.import.from.anotherBody")}
            </span>
          </span>
        </Radio>
      </RadioGroup>
    </Question>
  );
}

/** A system Hum has: one of its files with that file's import, then the rest. */
function Option({
  option,
  past,
  when,
}: {
  option: ImportSourceOption;
  past: readonly ImportBatch[];
  when: (iso: string) => string;
}) {
  const { import: batch, file, files, fits } = option;
  const its = past.find((b) => b.id === batch.id);
  const all = file === null && files.length > 1;
  const others = file === null ? [] : files.filter((name) => name !== file);
  return (
    <span className="import-choice">
      <span>
        {all
          ? t("web.import.from.allFiles", { name: words.batch(batch.number) })
          : words.origin(option, files)}
      </span>
      {all ? (
        <>
          <span className="import-file">{words.files(files)}</span>
          <span>{t("web.import.from.allFilesBody")}</span>
        </>
      ) : others.length ? (
        <span>
          {t("web.import.from.alsoFrom", { files: words.files(others) })}
        </span>
      ) : null}
      {its ? (
        <span>
          {t("web.import.by", {
            who: its.created_by,
            when: when(its.created_at),
          })}
        </span>
      ) : null}
      {fits ? <span>{t("web.import.from.fits")}</span> : null}
    </span>
  );
}

/** `Does it hold the same IDs?` The Admin ticks it: Hum never does. */
export function SameIdsQuestion({
  file,
  table,
  column,
  continues,
  previous,
  heading,
  value,
  onConfirm,
  onClose,
}: {
  file: string;
  table: ImportTable;
  column: number;
  continues: ImportSourceOption;
  previous?: Pick<ImportSourceOption, "import" | "file">;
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
  const facts = [
    [t("web.import.from.file"), words.origin(continues, continues.files)],
    [
      t("web.import.from.wasColumn"),
      previous && !sameOption(previous, continues)
        ? [names.was, words.origin(previous, [])].join(" · ")
        : names.was,
    ],
    [t("web.import.from.now", { file }), names.now],
    [
      t("web.import.from.samples"),
      importColumnFacts(table, column).samples.join(", "),
    ],
    [t("web.import.from.newId"), value],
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
