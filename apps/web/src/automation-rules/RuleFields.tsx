import { t } from "@hum/i18n/web";
import {
  type AutomationRuleChoices,
  criticalityLevels,
  priorities,
  type RuleChoice,
  type RuleCondition,
  type RuleRefKind,
  readinessCheckLabels,
  readinessChecks,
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
  type ActionRow,
  actionLabels,
  type ConditionDraft,
  chooseLabels,
  conditionLabels,
  type FillKind,
  fillRefs,
  goneText,
  isGone,
  type Named,
  type RuleDraft,
  subTypesOffered,
  thingKind,
} from "../automation-rules-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";

type Notify = NonNullable<RuleDraft["notify"]>;

/** Something gone stays in its list while it is still chosen. */
const goneChoice = ({ id, name }: Named): RuleChoice => ({
  id,
  code: null,
  name,
  work_type: null,
  parent_id: null,
});

export function Warning({ id, text }: { id?: string; text: string }) {
  return (
    <p id={id} className="automation-warning">
      <Icon id="alert" size={14} />
      {text}
    </p>
  );
}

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
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
  onRemove: () => void;
}) {
  const { kind, value } = row;
  const thing = thingKind(kind);
  const warning = misfit
    ? t("web.automationRules.misfit")
    : thing && isGone(choices, thing, value)
      ? goneText(thing, row.name)
      : null;
  return (
    <div className="automation-condition">
      <div className="automation-condition-parts">
        <Row
          id={id}
          label={t("web.automationRules.condition")}
          hideLabel
          error={kind ? null : problem}
        >
          {(control) => (
            <Select
              {...control}
              aria-describedby={
                [control["aria-describedby"], warning && `${id}-warning`]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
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
            choices={choices}
            problem={problem}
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
      {warning ? <Warning id={`${id}-warning`} text={warning} /> : null}
    </div>
  );
}

function ConditionValue({
  row,
  choices,
  problem,
  disabled,
  onChange,
  onTyping,
}: {
  row: ConditionDraft & { kind: RuleCondition["kind"] };
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { kind, value, name } = row;
  const label = conditionLabels[kind];
  const thing = thingKind(kind);
  const offered = thing
    ? isGone(choices, thing, value)
      ? [goneChoice({ id: value, name }), ...choices[thing]]
      : choices[thing]
    : [];
  const nameOf = (id: string) => offered.find((o) => o.id === id)?.name ?? "";
  if (kind === "asset" || kind === "location" || kind === "raised_by")
    return (
      <RecordPicker
        label={label}
        placeholder={chooseLabels[kind]}
        hint={
          kind === "location" ? t("web.automationRules.placeHelp") : undefined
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

/** An action under `Then`: its name, what it sets, and the line under it. */
function ActionBox({
  id,
  row,
  help,
  misfit = false,
  disabled,
  onRemove,
  children,
}: {
  id: string;
  row: ActionRow;
  help: string;
  misfit?: boolean;
  disabled: boolean;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div className="automation-action">
      <div className="automation-action-head">
        <h3 id={id} tabIndex={-1}>
          {actionLabels[row]}
        </h3>
        <RemoveButton
          label={t("web.automationRules.removeAction", {
            action: actionLabels[row],
          })}
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      {misfit ? <Warning text={t("web.automationRules.misfit")} /> : null}
      {children}
      <p className="at-help">{help}</p>
    </div>
  );
}

const picked = (offered: readonly RuleChoice[], id: string | null): Named => ({
  id: id ?? "",
  name: offered.find((o) => o.id === id)?.name ?? "",
});

type ActionProps = {
  id: string;
  choices: AutomationRuleChoices;
  misfit: boolean;
  disabled: boolean;
  onRemove: () => void;
};

export function FillBlanks({
  draft,
  fill,
  problems,
  onChange,
  ...box
}: ActionProps & {
  draft: RuleDraft;
  fill: NonNullable<RuleDraft["fill"]>;
  problems: Record<string, string>;
  onChange: (fill: NonNullable<RuleDraft["fill"]>) => void;
}) {
  const { choices, disabled } = box;
  const lead = fill.fill_lead;
  const offered = (kind: FillKind, list: RuleChoice[]) =>
    fill[kind].id && !list.some((o) => o.id === fill[kind].id)
      ? [goneChoice(fill[kind]), ...list]
      : list;
  const leads = offered("fill_lead", choices.lead);
  const warnings = (Object.keys(fillRefs) as FillKind[]).filter((kind) =>
    isGone(choices, fillRefs[kind], fill[kind].id),
  );
  const select = (kind: FillKind, label: string, list: RuleChoice[]) => {
    const options = offered(kind, list);
    return (
      <Row label={label} error={problems[kind]}>
        {(control) => (
          <Select
            {...control}
            value={fill[kind].id}
            disabled={disabled}
            onChange={({ target }) =>
              onChange({ ...fill, [kind]: picked(options, target.value) })
            }
          >
            <option value="">{t("web.automationRules.fill.none")}</option>
            {kind === "fill_sub_type"
              ? optionsOf("sub_type", options)
              : optionsOf("crew", options)}
          </Select>
        )}
      </Row>
    );
  };
  return (
    <ActionBox {...box} row="fill" help={t("web.automationRules.fillHelp")}>
      <div className="automation-fill">
        <RecordPicker
          label={t("web.automationRules.fill.lead")}
          placeholder={t("web.automationRules.fill.none")}
          error={problems.fill}
          options={leads}
          value={lead.id || null}
          disabled={disabled}
          onChange={(id) => onChange({ ...fill, fill_lead: picked(leads, id) })}
        />
        {select("fill_crew", t("web.automationRules.fill.crew"), choices.crew)}
        {select(
          "fill_sub_type",
          t("web.automationRules.fill.subType"),
          subTypesOffered(draft, choices),
        )}
      </div>
      {warnings.map((kind) => (
        <Warning key={kind} text={goneText(fillRefs[kind], fill[kind].name)} />
      ))}
    </ActionBox>
  );
}

export function ChooseChecks({
  checks,
  problem,
  onChange,
  ...box
}: Omit<ActionProps, "choices"> & {
  checks: NonNullable<RuleDraft["readiness"]>;
  problem: string | undefined;
  onChange: (checks: NonNullable<RuleDraft["readiness"]>) => void;
}) {
  return (
    <ActionBox
      {...box}
      row="readiness"
      help={t("web.automationRules.readinessHelp")}
    >
      <div className="automation-tell">
        <CheckboxGroup
          label={t("web.automationRules.checks")}
          value={checks}
          isDisabled={box.disabled}
          isInvalid={problem !== undefined}
          errorMessage={problem}
          validationBehavior="aria"
          onChange={(chosen) =>
            onChange(readinessChecks.filter((c) => chosen.includes(c)))
          }
        >
          {readinessChecks.map((check) => (
            <Checkbox key={check} value={check}>
              {readinessCheckLabels[check]}
            </Checkbox>
          ))}
        </CheckboxGroup>
      </div>
    </ActionBox>
  );
}

export function UseChecklist({
  checklist,
  problem,
  onChange,
  ...box
}: ActionProps & {
  checklist: Named;
  problem: string | undefined;
  onChange: (checklist: Named) => void;
}) {
  const gone = isGone(box.choices, "checklist_template", checklist.id);
  const offered = [
    ...(gone ? [goneChoice(checklist)] : []),
    ...box.choices.checklist_template,
  ];
  return (
    <ActionBox
      {...box}
      row="checklist"
      help={t("web.automationRules.checklistHelp")}
    >
      <RecordPicker
        label={t("web.automationRules.checklist.template")}
        placeholder={t("web.automationRules.checklist.hint")}
        error={problem}
        options={offered}
        value={checklist.id || null}
        disabled={box.disabled}
        onChange={(id) => onChange(picked(offered, id))}
      />
      {gone ? (
        <Warning text={goneText("checklist_template", checklist.name)} />
      ) : null}
    </ActionBox>
  );
}

export function TellPeople({
  id,
  notify,
  choices,
  problem,
  disabled,
  onChange,
  onRemove,
}: {
  id: string;
  notify: Notify;
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (notify: Notify) => void;
  onRemove: () => void;
}) {
  const { people, roles, crews } = notify;
  const goneCrews = crews.filter((c) => isGone(choices, "crew", c.id));
  const gonePeople = people.filter((p) => isGone(choices, "person", p.id));
  const crewsOffered: Named[] = [...goneCrews, ...choices.crew];
  return (
    <ActionBox
      id={id}
      row="notify"
      help={t("web.automationRules.tellHelp")}
      disabled={disabled}
      onRemove={onRemove}
    >
      <div className="automation-tell">
        <CheckboxGroup
          label={t("web.automationRules.roles")}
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
            label={t("web.automationRules.crews")}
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
      <RecordPicker
        label={t("web.automationRules.people")}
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
      {people.length ? (
        <ul className="automation-people">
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
    </ActionBox>
  );
}
