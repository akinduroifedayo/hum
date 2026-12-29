import { t } from "@hum/i18n/web";
import {
  type AutomationRuleChoices,
  criticalityLevels,
  priorities,
  type RuleCondition,
  type RuleRefKind,
  roleName,
  ruleRecipientRoles,
  urgencies,
  urgencyLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import type { ReactNode } from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import { Row } from "../asset-types/TypeDialogs.tsx";
import {
  type DraftMarks,
  type DraftNotes,
  rowLine,
} from "../automation-rule-draft-model.ts";
import {
  type ConditionDraft,
  chooseLabels,
  conditionLabels,
  goneText,
  isGone,
  type Named,
  type RuleDraft,
  thingKind,
} from "../automation-rules-model.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";

type Notify = NonNullable<RuleDraft["notify"]>;

export function Warning({ id, text }: { id?: string; text: string }) {
  return (
    <p id={id} className="automation-warning">
      <Icon id="alert" size={14} />
      {text}
    </p>
  );
}

/** What a draft left open: a choice to make, not a problem. */
export function Hint({ id, texts }: { id: string; texts: readonly string[] }) {
  return texts.length ? (
    <div id={id}>
      {texts.map((text) => (
        <p key={text} className="at-help">
          {text}
        </p>
      ))}
    </div>
  ) : null;
}

export const describedBy = (...ids: (string | false | null | undefined)[]) =>
  ids.filter(Boolean).join(" ") || undefined;

/** After the label of a field Hum filled in, until the person changes it. */
export function DraftedMark() {
  return (
    <>
      <AiMark hidden>{t("web.ruleDraft.ai")}</AiMark>
      <span className="sr-only">{t("web.ruleDraft.byHum")}</span>
    </>
  );
}

const markedLabel = (label: string, drafted: boolean) =>
  drafted ? (
    <span className="plate-label">
      <span>{label}</span>
      <DraftedMark />
    </span>
  ) : (
    label
  );

function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary reason-move"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon id="close" size={14} />
    </button>
  );
}

export function ConditionRow({
  id,
  row,
  kinds,
  choices,
  problem,
  misfit,
  drafted = false,
  note,
  disabled,
  onChange,
  onTyping,
  onRemove,
}: {
  id: string;
  row: ConditionDraft;
  kinds: RuleCondition["kind"][];
  choices: AutomationRuleChoices;
  problem: string | undefined;
  misfit: boolean;
  /** Hum filled it in, and nobody has changed it. */
  drafted?: boolean;
  /** What a draft left open here. */
  note?: string;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
  onRemove: () => void;
}) {
  const { kind, value } = row;
  const thing = thingKind(kind);
  const line = rowLine({
    misfit,
    gone:
      thing && isGone(choices, thing, value) ? goneText(thing, row.name) : null,
    note,
  });
  const byHum = (label: string) =>
    drafted ? t("web.ruleDraft.fieldByHum", { field: label }) : label;
  return (
    <div className={`automation-condition${drafted ? " is-ai" : ""}`}>
      {drafted ? <AiMark hidden>{t("web.ruleDraft.ai")}</AiMark> : null}
      <div className="automation-condition-parts">
        <Row
          id={id}
          label={byHum(t("web.automationRules.condition"))}
          hideLabel
          error={kind ? null : problem}
        >
          {(control) => (
            <Select
              {...control}
              aria-describedby={describedBy(
                control["aria-describedby"],
                line && `${id}-line`,
              )}
              value={kind}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  kind: event.target.value as RuleCondition["kind"],
                  value: "",
                  name: "",
                })
              }
            >
              <option value="" disabled>
                {t("web.automationRules.chooseCondition")}
              </option>
              {kinds.map((each) => (
                <option key={each} value={each}>
                  {conditionLabels[each]}
                </option>
              ))}
            </Select>
          )}
        </Row>
        {kind ? (
          <ConditionValue
            row={{ ...row, kind }}
            label={byHum(conditionLabels[kind])}
            choices={choices}
            problem={problem}
            open={line && !line.warns ? `${id}-line` : null}
            note={note}
            disabled={disabled}
            onChange={onChange}
            onTyping={onTyping}
          />
        ) : null}
        <RemoveButton
          label={
            kind
              ? t("web.automationRules.removeKind", {
                  kind: conditionLabels[kind],
                })
              : t("web.automationRules.removeCondition")
          }
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      {line?.warns ? (
        <Warning id={`${id}-line`} text={line.text} />
      ) : line ? (
        <Hint id={`${id}-line`} texts={[line.text]} />
      ) : null}
    </div>
  );
}

const openHint = (notes: readonly string[]) => notes.join(" ") || undefined;

function ConditionValue({
  row,
  label,
  choices,
  problem,
  open,
  note,
  disabled,
  onChange,
  onTyping,
}: {
  row: ConditionDraft & { kind: RuleCondition["kind"] };
  label: string;
  choices: AutomationRuleChoices;
  problem: string | undefined;
  /** The id of what a draft left open here, shown under the row. */
  open: string | null;
  note: string | undefined;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { kind, value, name } = row;
  const thing = thingKind(kind);
  // Something gone stays in the list while it is still chosen.
  const offered = thing
    ? isGone(choices, thing, value)
      ? [{ id: value, code: null, name, work_type: null }, ...choices[thing]]
      : choices[thing]
    : [];
  const nameOf = (id: string) => offered.find((o) => o.id === id)?.name ?? "";
  if (kind === "asset" || kind === "location" || kind === "raised_by")
    return (
      <RecordPicker
        label={label}
        placeholder={chooseLabels[kind]}
        hint={
          <>
            {open ? <span className="sr-only">{note} </span> : null}
            {kind === "location" ? t("web.automationRules.placeHelp") : null}
          </>
        }
        error={problem}
        options={offered}
        value={value || null}
        disabled={disabled}
        onChange={(id) => onChange({ value: id ?? "", name: nameOf(id ?? "") })}
      />
    );
  if (kind === "title_words")
    return (
      <Row
        label={label}
        hideLabel
        error={problem}
        help={t("web.automationRules.wordsHelp")}
      >
        {(control) => (
          <input
            {...control}
            aria-describedby={describedBy(control["aria-describedby"], open)}
            className="hum-input"
            value={value}
            disabled={disabled}
            onChange={(event) => {
              onTyping(true);
              onChange({ value: event.target.value });
            }}
            onBlur={() => onTyping(false)}
          />
        )}
      </Row>
    );
  return (
    <Row label={label} hideLabel error={problem}>
      {(control) => (
        <Select
          {...control}
          aria-describedby={describedBy(control["aria-describedby"], open)}
          value={value}
          disabled={disabled}
          onChange={({ target }) =>
            onChange({ value: target.value, name: nameOf(target.value) })
          }
        >
          <option value="" disabled>
            {chooseLabels[kind]}
          </option>
          {optionsOf(kind, offered)}
        </Select>
      )}
    </Row>
  );
}

function optionsOf(
  kind: RuleCondition["kind"],
  offered: AutomationRuleChoices[RuleRefKind],
): ReactNode {
  const option = (value: string | number, label: string) => (
    <option key={value} value={value}>
      {label}
    </option>
  );
  const things = (list: typeof offered) =>
    list.map(({ id, name }) => option(id, name));
  switch (kind) {
    case "work_type":
      return workTypes.map((type) => option(type, workTypeLabels[type]));
    case "priority":
      return priorities.map((priority) => option(priority, String(priority)));
    case "urgency":
      return urgencies.map((urgency) =>
        option(urgency, urgencyLabels[urgency]),
      );
    case "criticality":
      return criticalityLevels.map((level) => option(level, level));
    case "sub_type":
      return (
        <>
          {things(offered.filter((o) => o.work_type === null))}
          {workTypes.map((type) => {
            const under = offered.filter((o) => o.work_type === type);
            return under.length ? (
              <optgroup key={type} label={workTypeLabels[type]}>
                {things(under)}
              </optgroup>
            ) : null;
          })}
        </>
      );
    default:
      return things(offered);
  }
}

export function TellPeople({
  id,
  notify,
  choices,
  problem,
  drafted,
  notes,
  disabled,
  onChange,
  onRemove,
}: {
  id: string;
  notify: Notify;
  choices: AutomationRuleChoices;
  problem: string | undefined;
  /** Which of these Hum filled in, and nobody has changed. */
  drafted: Pick<DraftMarks, "people" | "roles" | "crews">;
  /** What a draft left open in each. */
  notes: Pick<DraftNotes, "people" | "roles" | "crews">;
  disabled: boolean;
  onChange: (notify: Notify) => void;
  onRemove: () => void;
}) {
  const { people, roles, crews } = notify;
  const goneCrews = crews.filter((c) => isGone(choices, "crew", c.id));
  const gonePeople = people.filter((p) => isGone(choices, "person", p.id));
  const crewsOffered: Named[] = [...goneCrews, ...choices.crew];
  return (
    <div className="automation-action">
      <div className="automation-action-head">
        <h3 id={id} tabIndex={-1}>
          {t("web.automationRules.tell")}
        </h3>
        <RemoveButton
          label={t("web.automationRules.removeTell")}
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      <div className="automation-tell">
        <CheckboxGroup
          label={markedLabel(t("web.automationRules.roles"), drafted.roles)}
          className={drafted.roles ? "is-ai" : undefined}
          hint={openHint(notes.roles)}
          value={roles}
          isDisabled={disabled}
          isInvalid={problem !== undefined}
          errorMessage={problem}
          validationBehavior="aria"
          onChange={(picked) =>
            onChange({
              ...notify,
              roles: ruleRecipientRoles.filter((r) => picked.includes(r)),
            })
          }
        >
          {ruleRecipientRoles.map((role) => (
            <Checkbox key={role} value={role}>
              {roleName(role)}
            </Checkbox>
          ))}
        </CheckboxGroup>
        {crewsOffered.length ? (
          <CheckboxGroup
            label={markedLabel(t("web.automationRules.crews"), drafted.crews)}
            className={drafted.crews ? "is-ai" : undefined}
            hint={openHint(notes.crews)}
            value={crews.map((c) => c.id)}
            isDisabled={disabled}
            onChange={(picked) =>
              onChange({
                ...notify,
                crews: crewsOffered
                  .filter((c) => picked.includes(c.id))
                  .map(({ id, name }) => ({ id, name })),
              })
            }
          >
            {crewsOffered.map((crew) => (
              <Checkbox key={crew.id} value={crew.id}>
                {crew.name}
              </Checkbox>
            ))}
          </CheckboxGroup>
        ) : null}
      </div>
      {goneCrews.map(({ id, name }) => (
        <Warning key={id} text={goneText("crew", name)} />
      ))}
      {/* The list stays open for the next person. Tab would choose the lit row, so only the browser hears it. */}
      <div
        onKeyDownCapture={(event) => {
          if (event.key === "Tab") event.stopPropagation();
        }}
      >
        <RecordPicker
          label={markedLabel(t("web.automationRules.people"), drafted.people)}
          hint={openHint(notes.people)}
          placeholder={t("web.automationRules.addPerson")}
          options={choices.person.filter(
            (p) => !people.some((told) => told.id === p.id),
          )}
          value={null}
          disabled={disabled}
          onChange={(id) => {
            const person = choices.person.find((p) => p.id === id);
            if (person)
              onChange({
                ...notify,
                people: [...people, { id: person.id, name: person.name }],
              });
          }}
        />
      </div>
      {people.length ? (
        <ul className={`automation-people${drafted.people ? " is-ai" : ""}`}>
          {people.map((person) => (
            <li key={person.id}>
              {person.name}
              <RemoveButton
                label={t("web.automationRules.removePerson", {
                  name: person.name,
                })}
                disabled={disabled}
                onClick={() => {
                  onChange({
                    ...notify,
                    people: people.filter((p) => p !== person),
                  });
                  document.getElementById(id)?.focus();
                }}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {gonePeople.map(({ id, name }) => (
        <Warning key={id} text={goneText("person", name)} />
      ))}
      <p className="at-help">{t("web.automationRules.tellHelp")}</p>
    </div>
  );
}
