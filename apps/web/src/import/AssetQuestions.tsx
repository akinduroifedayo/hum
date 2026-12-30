import { t } from "@hum/i18n/web";
import type { ImportParents, ImportTypeRule, ImportTypes } from "@hum/session";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import {
  assetMatch,
  assetsOf,
  childCount,
  coveredBy,
  type NamedAsset,
  parentGroups,
  parentsByHand,
  parentsHold,
  ruleProblem,
  type TypeChoice,
  typesLeft,
} from "../import-assets-model.ts";
import { importCopy as words } from "../import-copy.ts";
import type { Draft } from "../import-model.ts";
import { proposalCopy as copy } from "../import-proposals-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { ValueQuestion } from "./ImportParts.tsx";
import { AiReason } from "./ProposalNotes.tsx";
import {
  Answers,
  type AskPlace,
  askHeader,
  pressed,
} from "./ProposalQuestion.tsx";

const SHOWN = 5;
/** As many rows with a `Select` each as one question draws at once. */
const LISTED = 50;

/** The site's types, or why there are none to choose from. */
export type TypeList = readonly TypeChoice[] | "loading" | "failed";
const choicesOf = (list: TypeList) => (typeof list === "string" ? [] : list);

/** Under a proposal's heading, or under a plain one when the Admin opened it. */
type Place = AskPlace & { proposed: boolean };

function QuestionForm({
  title,
  place,
  ready,
  confirm,
  onConfirm,
  onEdit,
  onReject,
  children,
}: {
  title: string;
  place: Place;
  ready: boolean;
  confirm: string;
  onConfirm: () => void;
  onEdit?: (() => void) | undefined;
  onReject?: (() => void) | undefined;
  children: ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const narrow = heading.current?.closest(".import-narrow");
    if (narrow) narrow.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className="import-question import-ai"
      aria-labelledby={id}
      onKeyDown={(event: KeyboardEvent) => {
        const key = pressed(event);
        if (key === "escape") place.onClose();
        else if (!place.proposed) return;
        else if (key === "c") {
          if (ready) onConfirm();
        } else if (key === "e" && onEdit) onEdit();
        else if (key === "r" && onReject) onReject();
        else return;
        event.preventDefault();
      }}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (ready) onConfirm();
      }}
    >
      {place.proposed ? (
        askHeader({
          id,
          title: heading,
          group: "needs_a_look",
          ...place,
          children: title,
        })
      ) : (
        <header>
          <h2 id={id} ref={heading} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="site-form-close"
            aria-label={t("web.import.close")}
            onClick={place.onClose}
          >
            <Icon id="close" size={16} />
          </button>
        </header>
      )}
      <div className="import-question-body">{children}</div>
      <Answers
        confirm={confirm}
        ready={ready}
        onEdit={
          onEdit &&
          (() => {
            // Edit goes away once pressed, so the focus moves off it first.
            heading.current?.focus({ preventScroll: true });
            onEdit();
          })
        }
        onReject={onReject}
      />
    </form>
  );
}

function TypeSelect({
  label,
  value,
  types,
  own,
  onChange,
}: {
  label: string;
  value: string;
  types: TypeList;
  /** The type chosen now, which the list may not hold. */
  own?: TypeChoice | undefined;
  onChange: (type: string) => void;
}) {
  const choices = choicesOf(types);
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="" disabled>
        {t("web.import.assets.chooseType")}
      </option>
      {own && !choices.some(({ id }) => id === own.id) ? (
        <option value={own.id}>{own.name}</option>
      ) : null}
      {choices.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </Select>
  );
}

const TypesNote = ({ types }: { types: TypeList }) =>
  types === "failed" ? <p>{t("web.import.assets.typesFailed")}</p> : null;

/** `Name contains "pump" means Pump`, with the assets of the file it reaches. */
export function TypeRuleQuestion({
  draft,
  rule,
  types,
  online,
  place,
  onConfirm,
  onReject,
}: {
  draft: Draft;
  rule: { contains: string; type: TypeChoice; reason: string };
  types: TypeList;
  online: boolean;
  place: Place;
  onConfirm: (rule: ImportTypeRule) => void;
  onReject: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [contains, setContains] = useState(rule.contains);
  const [type, setType] = useState(rule.type.id);
  const [all, setAll] = useState(false);
  const covered = coveredBy(assetsOf(draft), contains);
  const problem = ruleProblem([{ contains, type }]);
  const name =
    type === rule.type.id
      ? rule.type.name
      : (choicesOf(types).find(({ id }) => id === type)?.name ?? "");
  return (
    <QuestionForm
      title={copy.rule(contains.trim(), name)}
      place={place}
      ready={online && !problem && covered.length > 0}
      confirm={words.confirmValues("asset", covered.length)}
      onConfirm={() =>
        onConfirm({
          contains: contains.trim(),
          type,
          proposed: rule.contains,
        })
      }
      onEdit={editing ? undefined : () => setEditing(true)}
      onReject={onReject}
    >
      <AiReason>{rule.reason}</AiReason>
      <p>{t("web.import.ai.ruleSource")}</p>
      {editing ? (
        <div className="import-rule">
          <input
            className="hum-input"
            aria-label={t("web.import.assets.words")}
            maxLength={100}
            value={contains}
            onChange={(event) => setContains(event.target.value)}
          />
          <TypeSelect
            label={t("web.import.assets.type")}
            value={type}
            types={types}
            own={rule.type}
            onChange={setType}
          />
        </div>
      ) : null}
      {editing ? <TypesNote types={types} /> : null}
      <NamesTable
        assets={covered}
        all={all}
        head={t("web.import.assets.assets")}
        onAll={() => setAll(true)}
      />
    </QuestionForm>
  );
}

function NamesTable({
  assets,
  all,
  head,
  onAll,
}: {
  assets: readonly NamedAsset[];
  all: boolean;
  head: string;
  onAll: () => void;
}) {
  return (
    <>
      <table className="import-table import-ai-values">
        <thead>
          <tr>
            <th scope="col">{head}</th>
          </tr>
        </thead>
        <tbody>
          {assets.slice(0, all ? undefined : SHOWN).map(({ row, name }) => (
            <tr key={row}>
              <td className="import-file">
                <bdi>{name}</bdi>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!all && assets.length > SHOWN ? (
        <button type="button" className="ai-text-button" onClick={onAll}>
          {t("web.import.assets.showAll", { n: words.number(assets.length) })}
        </button>
      ) : null}
    </>
  );
}

const NO_TYPE = "none";
type RowType = NonNullable<ImportTypes["rows"]>[number];
const rowAnswer = (row: number, answer: string): RowType => ({
  row,
  type: answer === NO_TYPE ? null : answer,
});

/** Assets that two rules fit. Hum chooses for none of them. */
export function TypeClashQuestion({
  draft,
  nameOf,
  onClose,
  onConfirm,
}: {
  draft: Draft;
  nameOf: (type: string) => string;
  onClose: () => void;
  onConfirm: (rows: RowType[]) => void;
}) {
  const { unclear } = typesLeft(assetsOf(draft), assetMatch(draft)?.types);
  return (
    <ValueQuestion
      title={copy.clash(
        unclear.map(({ fits }) => fits),
        nameOf,
      )}
      body={t("web.import.assets.clashBody")}
      target={t("web.import.assets.type")}
      rows={unclear.map(({ row, name, fits }) => ({
        key: String(row),
        label: name,
        count: 1,
        options: [
          ...fits.map((id) => ({ label: nameOf(id), value: id })),
          { label: t("web.import.assets.noType"), value: NO_TYPE },
        ],
      }))}
      onClose={onClose}
      onConfirm={(answers) =>
        onConfirm(
          unclear.map(({ row }, i) => rowAnswer(row, answers[i] ?? NO_TYPE)),
        )
      }
    />
  );
}

/** Every rule of a file and the assets none reaches, which the Admin may place one by one. */
export function TypesQuestion({
  draft,
  types,
  nameOf,
  online,
  place,
  onConfirm,
}: {
  draft: Draft;
  types: TypeList;
  nameOf: (type: string) => string;
  online: boolean;
  place: Place;
  onConfirm: (types: ImportTypes) => void;
}) {
  const kept = assetMatch(draft)?.types;
  const [rules, setRules] = useState<ImportTypeRule[]>(
    () => kept?.rules ?? [{ contains: "", type: "" }],
  );
  const [picked, setPicked] = useState<ReadonlyMap<number, string>>(new Map());
  const assets = assetsOf(draft);
  // A rule still being written covers nothing.
  const whole = rules.filter((r) => r.type && !ruleProblem([r]));
  const { none } = typesLeft(assets, {
    rules: whole,
    ...(kept?.rows && { rows: kept.rows }),
  });
  const blank = ({ contains, type }: ImportTypeRule) => !contains && !type;
  const written = rules.filter((r) => !blank(r));
  const problem = ruleProblem(written);
  const change = (at: number, next: Partial<ImportTypeRule>) =>
    setRules(rules.map((r, i) => (i === at ? { ...r, ...next } : r)));
  return (
    <QuestionForm
      title={t("web.import.assets.types")}
      place={place}
      ready={online && !problem}
      confirm={t("web.import.assets.confirmTypes")}
      onConfirm={() => {
        const rows = [
          ...(kept?.rows ?? []),
          ...none.flatMap(({ row }) => {
            const answer = picked.get(row);
            return answer ? [rowAnswer(row, answer)] : [];
          }),
        ];
        onConfirm({
          rules: written.map((r) => ({ ...r, contains: r.contains.trim() })),
          ...(rows.length && { rows }),
        });
      }}
    >
      <TypesNote types={types} />
      <ul className="import-rules">
        {rules.map((rule, at) => (
          <li key={at} className="import-rule">
            <input
              className="hum-input"
              aria-label={t("web.import.assets.words")}
              placeholder={t("web.import.assets.words")}
              maxLength={100}
              value={rule.contains}
              onChange={(event) => change(at, { contains: event.target.value })}
            />
            <TypeSelect
              label={t("web.import.assets.ruleFor", { words: rule.contains })}
              value={rule.type}
              types={types}
              own={
                rule.type
                  ? { id: rule.type, name: nameOf(rule.type) }
                  : undefined
              }
              onChange={(type) => change(at, { type })}
            />
            <button
              type="button"
              className="site-form-close"
              aria-label={t("web.import.assets.removeRule", {
                words: rule.contains,
              })}
              onClick={() => setRules(rules.filter((_, i) => i !== at))}
            >
              <Icon id="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="ai-text-button"
        onClick={() => setRules([...rules, { contains: "", type: "" }])}
      >
        {t("web.import.assets.addRule")}
      </button>
      {problem ? (
        <p role="status">{t(`web.import.assets.problem.${problem}`)}</p>
      ) : null}
      {none.length ? (
        <table className="import-table import-values import-names">
          <thead>
            <tr>
              <th scope="col">
                {t("web.import.assets.noRule", {
                  count: none.length,
                  n: words.number(none.length),
                })}
              </th>
              <th scope="col">{t("web.import.assets.type")}</th>
            </tr>
          </thead>
          <tbody>
            {none.slice(0, LISTED).map(({ row, name }) => (
              <tr key={row}>
                <th scope="row">
                  <bdi>{name}</bdi>
                </th>
                <td className="import-value-target">
                  <Select
                    aria-label={name}
                    value={picked.get(row) ?? ""}
                    onChange={(event) =>
                      setPicked(new Map(picked).set(row, event.target.value))
                    }
                  >
                    <option value="">{t("web.import.choose")}</option>
                    {choicesOf(types).map(({ id, name: type }) => (
                      <option key={id} value={id}>
                        {type}
                      </option>
                    ))}
                    <option value={NO_TYPE}>
                      {t("web.import.assets.noType")}
                    </option>
                    <option value="left_out">
                      {t("web.import.skipRecords")}
                    </option>
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {none.length > LISTED ? (
        <p>
          {t("web.import.assets.shownOf", {
            shown: words.number(LISTED),
            n: words.number(none.length),
          })}
        </p>
      ) : null}
    </QuestionForm>
  );
}

/** Which assets sit under which, as their own names or numbers show. */
export function ParentsQuestion({
  draft,
  parents,
  reason,
  online,
  place,
  onConfirm,
  onReject,
}: {
  draft: Draft;
  parents: ImportParents;
  /** Null when the Admin opened it without a proposal. */
  reason: string | null;
  online: boolean;
  place: Place;
  onConfirm: (parents: ImportParents, count: number) => void;
  onReject?: (() => void) | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const [all, setAll] = useState(false);
  const [picks, setPicks] = useState<ReadonlyMap<number, number | null>>(
    () => new Map(parents.rows?.map(({ row, parent }) => [row, parent])),
  );
  // What the names alone show, so that an answer never hides its own line.
  const groups = parentGroups(draft, { column: parents.column });
  const total = childCount(groups);
  const placed = groups
    .flatMap(({ children }) => children)
    .filter(({ row }) => picks.get(row) !== null).length;
  const choices = groups.flatMap(({ parent }) =>
    parent.rows.map((row) => ({
      row,
      label:
        parent.rows.length > 1
          ? t("web.import.assets.row", {
              name: parent.value,
              row: words.number(row),
            })
          : parent.value,
    })),
  );
  let room = all ? Number.POSITIVE_INFINITY : LISTED;
  return (
    <QuestionForm
      title={copy.parents(total)}
      place={place}
      ready={online && total > 0}
      confirm={words.confirmValues("asset", placed)}
      onConfirm={() =>
        onConfirm(
          {
            column: parents.column,
            ...(picks.size && {
              rows: Array.from(picks, ([row, parent]) => ({ row, parent })),
            }),
          },
          placed,
        )
      }
      onEdit={editing ? undefined : () => setEditing(true)}
      onReject={onReject}
    >
      {reason ? <AiReason>{reason}</AiReason> : null}
      <table className="import-table import-ai-values import-parents">
        <thead>
          <tr>
            <th scope="col">{t("web.import.assets.asset")}</th>
            {editing ? (
              <th scope="col">{t("web.import.assets.under")}</th>
            ) : null}
          </tr>
        </thead>
        {groups.map(({ parent, children }) => {
          const shown = children.slice(0, Math.max(0, room));
          room -= children.length;
          if (!shown.length) return null;
          return (
            <tbody key={parent.rows.join()}>
              <tr>
                <th
                  scope="rowgroup"
                  className="import-file"
                  colSpan={editing ? 2 : 1}
                >
                  <bdi>{parent.value}</bdi>
                  {parent.rows.length > 1 ? (
                    <p>
                      {t("web.import.assets.severalParents", {
                        count: parent.rows.length,
                        n: words.number(parent.rows.length),
                      })}
                    </p>
                  ) : null}
                </th>
              </tr>
              {shown.map(({ row, value, found }) => {
                const pick = picks.get(row);
                const under =
                  pick === undefined
                    ? found.rows.length === 1
                      ? found.rows[0]
                      : undefined
                    : pick;
                return (
                  <tr key={row}>
                    <td className="import-file is-child">
                      <bdi>{value}</bdi>
                    </td>
                    {editing ? (
                      <td className="import-value-target">
                        <Select
                          aria-label={t("web.import.assets.underFor", {
                            asset: value,
                          })}
                          value={
                            under === null
                              ? NO_TYPE
                              : under === undefined
                                ? ""
                                : String(under)
                          }
                          onChange={(event) => {
                            const { value: to } = event.target;
                            setPicks(
                              new Map(picks).set(
                                row,
                                to === NO_TYPE ? null : Number(to),
                              ),
                            );
                          }}
                        >
                          <option value="" disabled>
                            {t("web.import.choose")}
                          </option>
                          {choices
                            .filter((c) => c.row !== row)
                            .map((c) => (
                              <option key={c.row} value={String(c.row)}>
                                {c.label}
                              </option>
                            ))}
                          <option value={NO_TYPE}>
                            {t("web.import.assets.noParent")}
                          </option>
                        </Select>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
      {!all && total > LISTED ? (
        <button
          type="button"
          className="ai-text-button"
          onClick={() => setAll(true)}
        >
          {t("web.import.assets.showAll", { n: words.number(total) })}
        </button>
      ) : null}
    </QuestionForm>
  );
}

/** What each file's assets have so far, and the way to say it by hand. */
export function AssetsPanel({
  drafts,
  onTypes,
  onParents,
  onClearParents,
}: {
  drafts: readonly Draft[];
  onTypes: (draft: Draft) => void;
  onParents: (draft: Draft) => void;
  onClearParents: (draft: Draft) => void;
}) {
  const files = drafts.flatMap((draft) => {
    const assets = assetsOf(draft);
    return assets.length ? [{ draft, assets, m: assetMatch(draft) }] : [];
  });
  if (!files.length) return null;
  return (
    <section className="form-panel import-assets">
      <h2>{t("web.import.assets.title")}</h2>
      <p>{t("web.import.assets.onlyNew")}</p>
      {files.map(({ draft, assets, m }) => {
        const file = draft.source.name;
        const none = typesLeft(assets, m?.types).none.length;
        const parents = m && parentsHold(m) ? m.parents : null;
        const count = parents ? childCount(parentGroups(draft, parents)) : 0;
        return (
          <div key={file}>
            <p>
              {none
                ? t("web.import.assets.typed", {
                    file,
                    count: none,
                    n: words.number(none),
                  })
                : t("web.import.assets.allTyped", { file })}{" "}
              {parents
                ? t("web.import.assets.placed", {
                    file,
                    count,
                    n: words.number(count),
                  })
                : null}
            </p>
            <button
              type="button"
              className="ai-text-button"
              onClick={() => onTypes(draft)}
            >
              {t("web.import.assets.editTypes")}
            </button>{" "}
            {parents || parentsByHand(draft) ? (
              <button
                type="button"
                className="ai-text-button"
                onClick={() => onParents(draft)}
              >
                {t("web.import.assets.seeParents")}
              </button>
            ) : null}{" "}
            {parents ? (
              <button
                type="button"
                className="ai-text-button"
                onClick={() => onClearParents(draft)}
              >
                {t("web.import.assets.clearParents")}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
