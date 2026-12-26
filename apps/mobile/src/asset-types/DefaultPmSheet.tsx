import {
  type AssetType,
  type AssetTypeCommand,
  addDefaultPmStep,
  type DefaultPm,
  type DefaultPmForm,
  type DefaultPmFormField,
  defaultPmChanges,
  defaultPmFieldLabels,
  defaultPmFieldOf,
  defaultPmFormDirty,
  defaultPmFormOf,
  defaultPmFormProblems,
  defaultPmFormText,
  defaultPmInputOf,
  defaultPmProblemSummary,
  defaultPmShortLine,
  defaultPmStepsLine,
  defaultPmText,
  editDefaultPmStep,
  moveDefaultPmStep,
  newDefaultPmForm,
  removeDefaultPmStep,
  undoDefaultPmStepRemoval,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { ChoiceField, Field, FieldGroup, FieldPair, Note } from "../auth/ui";
import { pmCopy } from "../pms/copy.ts";
import { useProblemFocus } from "../pms/problem-focus";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { useLeaveAsking } from "../sites/leave-form.ts";
import { defaultPmsCopy, saveError } from "./copy.ts";
import type { DefaultPmBlock } from "./default-pms.ts";
import { useFailedSave } from "./failed-save.ts";
import { showMenu } from "./menu";
import { ChangesBox, RemoveDefaultPmSheet } from "./RemoveDefaultPmSheet";
import type { Outcome } from "./TypeScreen";
import {
  FormSheet,
  InfoRow,
  OptionSheet,
  SecondaryAction,
  Section,
  TextAction,
} from "./ui";

export function DefaultPmSheet({
  type,
  pm,
  read = false,
  block = null,
  organisation,
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  pm?: DefaultPm;
  read?: boolean;
  block?: DefaultPmBlock;
  organisation: string;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  if (read && pm)
    return (
      <ReadSheet pm={pm} removed={block === "removed"} onClose={onClose} />
    );
  return (
    <EditSheet
      type={type}
      pm={pm}
      block={block}
      organisation={organisation}
      run={run}
      online={online}
      onDone={onDone}
      onClose={onClose}
    />
  );
}

function ReadSheet({
  pm,
  removed,
  onClose,
}: {
  pm: DefaultPm;
  removed: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet
      title={pm.title}
      dismiss={{ label: defaultPmFormText.close() }}
      onClose={onClose}
    >
      {removed ? (
        <Note tone="amber" icon="alert" body={defaultPmsCopy.goneTitle} />
      ) : null}
      <Section>
        <InfoRow
          plain
          label={defaultPmFieldLabels.interval}
          value={`${pm.interval_days} ${defaultPmFormText.days()}`}
        />
        <InfoRow
          plain
          label={defaultPmFieldLabels.lead}
          value={`${pm.lead_days} ${defaultPmFormText.daysBefore()}`}
        />
      </Section>
      <Section title={defaultPmFieldLabels.steps} count={pm.steps.length}>
        {pm.steps.length === 0 ? (
          <InfoRow plain label={defaultPmStepsLine(0)} />
        ) : (
          pm.steps
            .map((step, i) => ({ step, place: i + 1 }))
            .map(({ step, place }) => (
              <InfoRow
                key={place}
                plain
                label={step}
                detail={defaultPmFormText.stepPlace(place)}
                spoken={`${defaultPmFormText.stepPlace(place)}, ${step}`}
              />
            ))
        )}
      </Section>
    </FormSheet>
  );
}

function EditSheet({
  type,
  pm,
  block,
  organisation,
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  pm?: DefaultPm;
  block: DefaultPmBlock;
  organisation: string;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [form, setForm] = useState<DefaultPmForm>(() =>
    pm ? defaultPmFormOf(pm) : newDefaultPmForm(),
  );
  const [tried, setTried] = useState(false);
  const [served, setServed] = useState<{
    field: DefaultPmFormField;
    text: string;
  } | null>(null);
  const [failed, setFailed] = useFailedSave<{ text: string; retry: boolean }>(
    online,
  );
  const [conflict, setConflict] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [steps, setSteps] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [stepMenu, setStepMenu] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const problem = useProblemFocus<DefaultPmFormField>();

  const change = (next: DefaultPmForm) => {
    setForm(next);
    setServed(null);
  };
  const problems = tried
    ? defaultPmFormProblems(form, {
        typeName: type.name,
        others: type.defaultPms,
        currentId: pm?.id,
      })
    : [];
  const errorFor = (field: DefaultPmFormField) =>
    problems.find((p) => p.field === field)?.message ??
    (served?.field === field ? served.text : undefined);
  const shown = [
    ...problems,
    ...(served && !problems.some((p) => p.field === served.field)
      ? [{ field: served.field, message: served.text }]
      : []),
  ];

  const canSave = online && block === null;
  const save = () => {
    if (!canSave) return;
    setTried(true);
    const found = defaultPmFormProblems(form, {
      typeName: type.name,
      others: type.defaultPms,
      currentId: pm?.id,
    });
    if (found.length > 0) {
      setSteps(false);
      AccessibilityInfo.announceForAccessibility(
        defaultPmProblemSummary(found),
      );
      problem.focus(found[0]?.field);
      return;
    }
    setSaving(true);
    setFailed(null);
    setConflict(null);
    const input = defaultPmInputOf(form);
    run(
      pm
        ? { kind: "edit-default-pm", defaultPmId: pm.id, pm: input }
        : { kind: "add-default-pm", pm: input },
    ).then((outcome) => {
      setSaving(false);
      if (outcome.kind === "ok") return onDone();
      if (outcome.kind === "unreachable")
        return setFailed({ text: saveError.noConnection, retry: false });
      const r = outcome.refusal;
      if (r.kind === "lost") return;
      if (r.kind === "conflict") return setConflict(r.text);
      if (r.kind === "field") {
        const at = defaultPmFieldOf(r.field);
        if (at) {
          setServed({ field: at, text: r.text });
          return problem.focus(at);
        }
      }
      setFailed({ text: r.text, retry: r.kind === "form" });
    });
  };

  const leaveForm = useLeaveAsking(
    !saving && defaultPmFormDirty(form, pm ?? null)
      ? pm
        ? pmCopy.discardBody
        : pmCopy.discardNew
      : null,
  );
  const close = () => {
    if (steps) return setSteps(false);
    leaveForm(onClose);
  };

  const formTitle = pm
    ? defaultPmFormText.editTitle()
    : defaultPmFormText.addTitle();
  const saveLabel = pm
    ? defaultPmFormText.saveEdit()
    : defaultPmFormText.saveAdd();

  const stepActions = (key: string) => {
    const at = form.steps.findIndex((s) => s.key === key);
    return [
      ...(at > 0 ? [{ id: "up", label: defaultPmFormText.moveUp() }] : []),
      ...(at < form.steps.length - 1
        ? [{ id: "down", label: defaultPmFormText.moveDown() }]
        : []),
      { id: "remove", label: defaultPmFormText.removeStep() },
    ];
  };
  const pickStep = (key: string, choice: string) => {
    setStepMenu(null);
    if (choice === "up" || choice === "down")
      change(moveDefaultPmStep(form, key, choice));
    else if (choice === "remove") change(removeDefaultPmStep(form, key));
  };
  const openStepMenu = (key: string, place: number) => {
    if (
      !showMenu(
        defaultPmFormText.stepPlace(place),
        stepActions(key),
        defaultPmFormText.cancel(),
        (choice) => pickStep(key, choice),
      )
    )
      setStepMenu(key);
  };

  const notes = (
    <>
      {!online ? (
        <Note
          tone="neutral"
          icon="no-connection"
          title={defaultPmFormText.offlineTitle()}
          body={defaultPmFormText.offlineBody()}
        />
      ) : failed ? (
        <Note
          tone="redline"
          icon="alert"
          body={failed.text}
          action={
            failed.retry ? (
              <TextAction label={saveError.tryAgain} onPress={save} />
            ) : undefined
          }
        />
      ) : null}
      {block === "removed" ? (
        <Note
          tone="amber"
          icon="alert"
          title={defaultPmsCopy.goneTitle}
          body={defaultPmsCopy.goneBody}
        />
      ) : block === "access" ? (
        <Note tone="amber" icon="alert" body={pmCopy.accessLost} />
      ) : conflict ? (
        <ConflictNote text={conflict} type={type} pm={pm} />
      ) : null}
      {shown.length > 0 ? (
        <Note
          tone="redline"
          icon="alert"
          title={defaultPmProblemSummary(shown)}
          body={shown.map((p) => p.message).join(" ")}
        />
      ) : null}
    </>
  );

  const stepsPage = (
    <>
      {form.steps.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {defaultPmStepsLine(0)}
        </HumText>
      ) : (
        <FieldGroup>
          {form.steps.map((step, i) => (
            <Field
              key={step.key}
              label={defaultPmFormText.stepPlace(i + 1)}
              value={step.text}
              onChangeText={(text) =>
                change(editDefaultPmStep(form, step.key, text))
              }
              autoFocus={step.key === focusKey}
              autoCapitalize="sentences"
              trailing={
                <Press
                  label={defaultPmFormText.rowActions(
                    defaultPmFormText.stepPlace(i + 1),
                  )}
                  onPress={() => openStepMenu(step.key, i + 1)}
                  style={[
                    styles.stepMenu,
                    {
                      minWidth: touchTarget[platform].size,
                      minHeight: touchTarget[platform].size,
                    },
                  ]}
                >
                  <Icon
                    name={ios ? "more-horizontal" : "more-vertical"}
                    size={20}
                    color={colors.textSecondary}
                  />
                </Press>
              }
            />
          ))}
        </FieldGroup>
      )}
      <View style={styles.stepActions}>
        <TextAction
          label={pmCopy.addStep}
          icon="plus"
          onPress={() => {
            const next = addDefaultPmStep(form);
            setFocusKey(next.steps.at(-1)?.key ?? null);
            change(next);
          }}
        />
        {form.removed.length > 0 ? (
          <TextAction
            label={defaultPmFormText.undo()}
            onPress={() => change(undoDefaultPmStepRemoval(form))}
          />
        ) : null}
      </View>
    </>
  );

  const fields = (
    <>
      <HumText type="body" color={colors.textSecondary} style={styles.strong}>
        {defaultPmFormText.forType(type.name, organisation)}
      </HumText>
      {notes}
      <FieldGroup>
        <Field
          ref={problem.input("title")}
          label={defaultPmFieldLabels.title}
          value={form.title}
          onChangeText={(title) => change({ ...form, title })}
          error={errorFor("title")}
          placeholder={defaultPmFormText.titlePlaceholder()}
          autoFocus={!pm}
          autoCapitalize="sentences"
          returnKeyType="done"
        />
      </FieldGroup>
      <FieldPair>
        <Field
          ref={problem.input("interval")}
          label={defaultPmFieldLabels.interval}
          value={form.interval}
          onChangeText={(interval) => change({ ...form, interval })}
          error={errorFor("interval")}
          keyboardType="number-pad"
          unit={defaultPmFormText.days()}
        />
        <Field
          ref={problem.input("lead")}
          label={defaultPmFieldLabels.lead}
          value={form.lead}
          onChangeText={(lead) => change({ ...form, lead })}
          error={errorFor("lead")}
          keyboardType="number-pad"
          unit={defaultPmFormText.leadUnit()}
        />
      </FieldPair>
      <FieldGroup>
        <ChoiceField
          ref={problem.choice("steps")}
          label={defaultPmFieldLabels.steps}
          value={String(form.steps.length)}
          error={errorFor("steps")}
          onPress={() => setSteps(true)}
        />
      </FieldGroup>
      <ChangesBox
        lines={defaultPmChanges(pm ? "edit" : "add", {
          type: type.name,
          organisation,
          assets: type.totalCount,
        })}
      />
    </>
  );

  const footer = steps ? undefined : ios ? (
    <ActionButton
      label={online ? saveLabel : defaultPmFormText.connectToSave()}
      disabled={!canSave}
      busy={saving}
      onPress={save}
    />
  ) : pm && block === null ? (
    <SecondaryAction
      label={defaultPmText.remove()}
      align="stretch"
      onPress={() => setRemoving(true)}
    />
  ) : undefined;

  const confirm = steps
    ? undefined
    : ios
      ? pm
        ? {
            label: defaultPmsCopy.remove,
            disabled: !canSave || saving,
            busy: false,
            onPress: () => setRemoving(true),
          }
        : undefined
      : {
          label: defaultPmsCopy.save,
          disabled: !canSave,
          busy: saving,
          onPress: save,
        };

  return (
    <FormSheet
      title={steps ? defaultPmFieldLabels.steps : formTitle}
      dismiss={
        steps
          ? { label: formTitle, back: true }
          : { label: defaultPmFormText.cancel() }
      }
      confirm={confirm}
      confirmLook="text"
      onClose={close}
      footer={footer}
      scroll={problem.scroll}
    >
      {steps ? stepsPage : fields}
      {stepMenu ? (
        <OptionSheet
          title={defaultPmFormText.stepPlace(
            form.steps.findIndex((s) => s.key === stepMenu) + 1,
          )}
          options={stepActions(stepMenu)}
          onPick={(choice) => pickStep(stepMenu, choice)}
          onClose={() => setStepMenu(null)}
        />
      ) : null}
      {removing && pm && block === null ? (
        <RemoveDefaultPmSheet
          type={type}
          pm={pm}
          organisation={organisation}
          run={run}
          online={online}
          onDone={onDone}
          onClose={() => setRemoving(false)}
        />
      ) : null}
    </FormSheet>
  );
}

function ConflictNote({
  text,
  type,
  pm,
}: {
  text: string;
  type: AssetType;
  pm?: DefaultPm;
}) {
  const current = pm ? type.defaultPms.find((p) => p.id === pm.id) : undefined;
  const saved = current
    ? [
        current.title,
        defaultPmShortLine(current),
        ...current.steps.map(
          (step, i) => `${defaultPmFormText.stepPlace(i + 1)} · ${step}`,
        ),
      ]
    : type.defaultPms.map((p) => p.title);
  return saved.length > 0 ? (
    <Note tone="amber" icon="alert" title={text} body={saved.join("\n")} />
  ) : (
    <Note tone="amber" icon="alert" body={text} />
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  stepActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  stepMenu: {
    alignItems: "center",
    justifyContent: "center",
  },
});
