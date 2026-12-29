import { t } from "@hum/i18n/web";
import {
  type AutomationRuleChoices,
  criticalityLevels,
  priorities,
  type RuleChoice,
  type RuleCondition,
  type RuleRefKind,
  type RuleWebhookState,
  readinessCheckLabels,
  readinessChecks,
  roleName,
  ruleRecipientRoles,
  type Urgency,
  urgencies,
  urgencyLabels,
  type WorkType,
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
  type ActionRow,
  actionLabels,
  type ConditionDraft,
  chooseLabels,
  conditionLabels,
  emptyCondition,
  type FillKind,
  fillRefs,
  goneCondition,
  goneText,
  isGone,
  meterOptions,
  type Named,
  type RaiseDraft,
  type ReadingDraft,
  type RuleDraft,
  subTypesOffered,
  thingKind,
  type WebhookDraft,
  webhookOffText,
} from "../automation-rules-model.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";

type Notify = NonNullable<RuleDraft["notify"]>;
type Purchase = NonNullable<RuleDraft["purchase"]>;

/** Something gone stays in its list while it is still chosen. */
const goneChoice = ({ id, name }: Named): RuleChoice => ({
  id,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
});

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
  const { kind, reading } = row;
  const line = rowLine({ misfit, gone: goneCondition(row, choices), note });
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
                  reading: undefined,
                  ...emptyCondition(
                    event.target.value as RuleCondition["kind"],
                  ),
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
        {reading ? (
          <ReadingValue
            row={row}
            reading={reading}
            choices={choices}
            problem={problem}
            disabled={disabled}
            onChange={onChange}
            onTyping={onTyping}
          />
        ) : kind ? (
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

/** The meter or its kind, over or under, and the limit in its unit. */
function ReadingValue({
  row,
  reading,
  choices,
  problem,
  disabled,
  onChange,
  onTyping,
}: {
  row: ConditionDraft;
  reading: ReadingDraft;
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (patch: Partial<ConditionDraft>) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { options, chosen } = meterOptions(choices, row);
  const set = (patch: Partial<ReadingDraft>, name = row.name) =>
    onChange({ name, reading: { ...reading, ...patch } });
  return (
    <div className="automation-reading">
      <div className="automation-reading-parts">
        <RecordPicker
          label={t("web.automationRules.meter")}
          placeholder={t("web.automationRules.choose.meter")}
          error={reading.of ? undefined : problem}
          options={options}
          value={chosen}
          disabled={disabled}
          onChange={(id) => {
            const option = options.find((o) => o.id === id);
            set({ of: option?.of ?? null }, option?.says ?? "");
          }}
        />
        <Row label={t("web.automationRules.is")} hideLabel>
          {(control) => (
            <Select
              {...control}
              value={reading.is}
              disabled={disabled}
              onChange={({ target }) =>
                set({ is: target.value === "under" ? "under" : "over" })
              }
            >
              <option value="over">{t("web.automationRules.over")}</option>
              <option value="under">{t("web.automationRules.under")}</option>
            </Select>
          )}
        </Row>
        <Row
          label={t("web.automationRules.limit")}
          hideLabel
          error={reading.of ? problem : null}
        >
          {(control) => (
            <UnitInput
              {...control}
              unit={reading.of?.unit}
              inputMode="decimal"
              value={reading.limit}
              disabled={disabled}
              onChange={({ target }) => {
                onTyping(true);
                set({ limit: target.value });
              }}
              onBlur={() => onTyping(false)}
            />
          )}
        </Row>
      </div>
      <p className="at-help">{t("web.automationRules.readingHelp")}</p>
    </div>
  );
}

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

export function RaiseWork({
  work,
  problems,
  onChange,
  onTyping,
  ...box
}: Omit<ActionProps, "choices"> & {
  work: RaiseDraft;
  problems: Record<string, string>;
  onChange: (work: RaiseDraft) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { disabled } = box;
  return (
    <ActionBox {...box} row="raise" help={t("web.automationRules.raiseHelp")}>
      <Row
        label={t("web.automationRules.raise.title")}
        error={problems.raise_title}
      >
        {(control) => (
          <input
            {...control}
            className="hum-input"
            value={work.title}
            disabled={disabled}
            onChange={({ target }) => {
              onTyping(true);
              onChange({ ...work, title: target.value });
            }}
            onBlur={() => onTyping(false)}
          />
        )}
      </Row>
      <div className="automation-fill">
        <Row label={conditionLabels.work_type} error={problems.raise_work_type}>
          {(control) => (
            <Select
              {...control}
              value={work.work_type}
              disabled={disabled}
              onChange={({ target }) =>
                onChange({ ...work, work_type: target.value as WorkType })
              }
            >
              <option value="" disabled>
                {chooseLabels.work_type}
              </option>
              {optionsOf("work_type", [])}
            </Select>
          )}
        </Row>
        <Row label={conditionLabels.urgency} error={problems.raise_urgency}>
          {(control) => (
            <Select
              {...control}
              value={work.urgency}
              disabled={disabled}
              onChange={({ target }) =>
                onChange({ ...work, urgency: target.value as Urgency })
              }
            >
              <option value="" disabled>
                {chooseLabels.urgency}
              </option>
              {optionsOf("urgency", [])}
            </Select>
          )}
        </Row>
      </div>
    </ActionBox>
  );
}

export function SuggestPurchase({
  purchase,
  problems,
  onChange,
  onTyping,
  ...box
}: ActionProps & {
  purchase: Purchase;
  problems: Record<string, string>;
  onChange: (purchase: Purchase) => void;
  onTyping: (typing: boolean) => void;
}) {
  const { choices, disabled } = box;
  const { part, quantity } = purchase;
  const gone = isGone(choices, "part", part.id);
  const offered = [...(gone ? [goneChoice(part)] : []), ...choices.part];
  return (
    <ActionBox
      {...box}
      row="purchase"
      help={t("web.automationRules.purchaseHelp")}
    >
      <RecordPicker
        label={t("web.automationRules.part")}
        placeholder={t("web.automationRules.choosePart")}
        error={problems.part}
        options={offered}
        value={part.id || null}
        disabled={disabled}
        onChange={(id) => onChange({ ...purchase, part: picked(offered, id) })}
      />
      {gone ? <Warning text={goneText("part", part.name)} /> : null}
      <Row
        label={t("web.automationRules.quantity")}
        help={t("web.automationRules.quantityHelp")}
        error={problems.quantity}
      >
        {(control) => (
          <input
            {...control}
            className="hum-input"
            inputMode="numeric"
            value={quantity}
            disabled={disabled}
            onChange={({ target }) => {
              onTyping(true);
              onChange({ ...purchase, quantity: target.value });
            }}
            onBlur={() => onTyping(false)}
          />
        )}
      </Row>
    </ActionBox>
  );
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
    <ActionBox
      id={id}
      row="notify"
      help={t("web.automationRules.tellHelp")}
      disabled={disabled}
      onRemove={onRemove}
    >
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
    </ActionBox>
  );
}

const webhookOption = (name: string, state: RuleWebhookState | undefined) => {
  switch (state) {
    case "paused":
      return t("web.automationRules.webhookState.paused", { name });
    case "off":
      return t("web.automationRules.webhookState.off", { name });
    default:
      return t("web.automationRules.webhookState.on", { name });
  }
};

export function CallWebhook({
  id,
  webhook,
  taken,
  choices,
  problem,
  disabled,
  onChange,
  onRemove,
}: {
  id: string;
  webhook: WebhookDraft;
  /** The webhooks the rule's other actions call. */
  taken: readonly string[];
  choices: AutomationRuleChoices;
  problem: string | undefined;
  disabled: boolean;
  onChange: (webhook: Named) => void;
  onRemove: () => void;
}) {
  const { id: value, name } = webhook;
  const gone = isGone(choices, "webhook", value);
  const now = choices.webhook.find((w) => w.id === value);
  const warning = gone
    ? goneText("webhook", name)
    : now && webhookOffText(now.state, now.name);
  const none = !choices.webhook.length;
  return (
    <div className="automation-action">
      <div className="automation-action-head">
        <h3>{t("web.automationRules.webhook")}</h3>
        <RemoveButton
          label={
            value
              ? t("web.automationRules.removeNamedWebhook", { name })
              : t("web.automationRules.removeWebhook")
          }
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      <Row
        id={id}
        label={t("web.automationRules.webhookLabel")}
        error={problem}
        help={
          none
            ? t("web.automationRules.noWebhooks")
            : t("web.automationRules.webhookHelp")
        }
      >
        {(control) => (
          <Select
            {...control}
            aria-describedby={
              [control["aria-describedby"], warning && `${id}-warning`]
                .filter(Boolean)
                .join(" ") || undefined
            }
            value={value}
            disabled={disabled}
            onChange={({ target }) => {
              const picked = choices.webhook.find((w) => w.id === target.value);
              if (picked) onChange({ id: picked.id, name: picked.name });
            }}
          >
            <option value="" disabled>
              {t("web.automationRules.chooseWebhook")}
            </option>
            {gone ? <option value={value}>{name}</option> : null}
            {choices.webhook
              .filter((w) => !taken.includes(w.id))
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {webhookOption(w.name, w.state)}
                </option>
              ))}
          </Select>
        )}
      </Row>
      {warning ? <Warning id={`${id}-warning`} text={warning} /> : null}
    </div>
  );
}
