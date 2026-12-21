import { t } from "@hum/i18n/mobile";
import type { Meter } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  FormSheet,
  InfoRow,
  OfflineFormNote,
  Section,
  Segments,
} from "../asset-types/ui";
import { newDeviceId } from "../auth/device-id.ts";
import { formLook } from "../auth/look.ts";
import { BusyForm, Field, FieldGroup, Note } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import {
  type MeterAnswer,
  type MeterDecision,
  meterWriter,
  type Recovery,
  recoverDecision,
  recoverMeter,
} from "./api.ts";
import type { MeterAsset, MetersContext } from "./context.ts";
import {
  kindText,
  meterDate,
  meterIcon,
  numberText,
  readingText,
  sourceText,
  storedFlagText,
} from "./copy.ts";
import type { MeterView, PhoneMeterActions, PhoneReading } from "./data.ts";
import {
  changedAt,
  type MeterAction,
  meterDraft,
  noneConfirmed,
  problemText,
  type ResetTyped,
  resetDraft,
  typedWhen,
} from "./view.ts";

export function useMeterWrite(context: MetersContext, onDone: () => void) {
  const [writer] = useState(meterWriter);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Hum may already hold what was sent, so it can't change until Hum answers.
  const [unsure, setUnsure] = useState(false);
  const run = async (
    action: MeterAction,
    write: () => Promise<MeterAnswer<null>>,
    check: () => Promise<Recovery>,
  ) => {
    setBusy(true);
    setError(null);
    const result = await writer.run(write, check);
    setBusy(false);
    setUnsure(writer.checksFirst());
    if (result.kind === "done") {
      context.synced();
      onDone();
    } else setError(problemText(result.problem, action));
  };
  return { busy, error, unsure, held: busy || unsure, run };
}

/** A segmented choice that holds still, dimmed, with the rest of its form. */
function Choice({ held, children }: { held: boolean; children: ReactNode }) {
  return (
    <View
      pointerEvents={held ? "none" : "auto"}
      style={[styles.stack, { opacity: formLook(held).opacity }]}
    >
      {children}
    </View>
  );
}

function decide(
  context: MetersContext,
  write: ReturnType<typeof useMeterWrite>,
  meterId: string,
  action: MeterAction,
  decision: MeterDecision,
) {
  void write.run(
    action,
    () => context.api.decide(meterId, decision),
    recoverDecision(context.api, meterId, decision),
  );
}

function FormProblem({ error }: { error: string | null }) {
  return error ? <Note tone="redline" icon="alert" body={error} /> : null;
}

function Readout({
  label,
  value,
  meta,
  tone = "plain",
  mono = true,
}: {
  label: string;
  value: string;
  meta?: string;
  tone?: "plain" | "flag";
  mono?: boolean;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.readout}>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
      <HumText
        type="title-section"
        style={{ fontVariant: ["tabular-nums"] }}
        mono={mono}
        color={tone === "flag" ? colors.amberText : colors.textPrimary}
      >
        {value}
      </HumText>
      {meta ? (
        <HumText type="meta" color={colors.textSecondary}>
          {meta}
        </HumText>
      ) : null}
    </View>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  const { colors, scheme } = useShell();
  return (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: colors.surface,
          borderColor: scheme === "dark" ? colors.hairline : "transparent",
        },
      ]}
    >
      {children}
    </View>
  );
}

function FlagLine({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <View style={styles.line}>
      <Icon name="warning" size={16} color={colors.amberText} />
      <HumText type="body" color={colors.amberText} style={styles.fill}>
        {text}
      </HumText>
    </View>
  );
}

const readingMeta = (reading: PhoneReading, timeZone: string) =>
  t("mobile.meters.readingMeta", {
    when: meterDate(reading.recorded_at, timeZone),
    name: reading.actor_name,
    source: sourceText(reading.source),
  });

export function CheckSheet({
  context,
  view,
  reading,
  onReset,
  onClose,
}: {
  context: MetersContext;
  view: MeterView;
  reading: PhoneReading;
  onReset: () => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const write = useMeterWrite(context, onClose);
  const { meter } = view;
  const last = view.history.last_confirmed;
  return (
    <FormSheet
      title={t("mobile.meters.checkReading")}
      confirm={{
        label: t(
          write.unsure
            ? "mobile.meters.tryAgain"
            : "mobile.meters.confirmShort",
        ),
        disabled: !context.online,
        busy: write.busy,
        onPress: () =>
          decide(context, write, meter.id, "confirm", {
            kind: "confirm",
            reading_id: reading.id,
          }),
      }}
      onClose={onClose}
    >
      {context.online ? null : <OfflineFormNote />}
      <FormProblem error={write.error} />
      <Panel>
        <View style={styles.readouts}>
          <Readout
            label={t("mobile.meters.thisReading")}
            value={readingText(reading.value, meter.unit)}
            meta={readingMeta(reading, context.timeZone)}
            tone="flag"
          />
          <Readout
            label={t("mobile.meters.lastConfirmed")}
            value={
              last
                ? readingText(last.value, meter.unit)
                : noneConfirmed(view.history.readings)
            }
            mono={last !== null}
            meta={last ? meterDate(last.at, context.timeZone) : undefined}
          />
        </View>
        {reading.flag ? (
          <FlagLine text={storedFlagText(reading, meter)} />
        ) : null}
      </Panel>
      <Section title={t("mobile.meters.whatHappened")}>
        <InfoRow
          label={t("mobile.meters.reallyReads", {
            value: numberText(reading.value),
          })}
          detail={t("mobile.meters.reallyReadsHelp")}
          trailing={<Icon name="check" size={18} color={colors.textPrimary} />}
          plain
        />
        <InfoRow
          label={t("mobile.meters.rolledOver")}
          detail={t("mobile.meters.rolledOverHelp")}
          onPress={onReset}
        />
      </Section>
      <HumText type="meta" color={colors.textSecondary}>
        {t("mobile.meters.activityNote")}
      </HumText>
    </FormSheet>
  );
}

export function ResetSheet({
  context,
  view,
  reading,
  onClose,
}: {
  context: MetersContext;
  view: MeterView;
  reading: PhoneReading | undefined;
  onClose: () => void;
}) {
  const { colors, platform } = useShell();
  const write = useMeterWrite(context, onClose);
  const { meter, history } = view;
  const tz = context.timeZone;
  const [initial] = useState(() =>
    changedAt(reading, view.history.last_confirmed),
  );
  const [typed, setTyped] = useState({
    kind: "rollover" as ResetTyped["kind"],
    oldFinal: "",
    newStart: "",
    when: typedWhen(initial, tz),
  });
  const [tried, setTried] = useState(false);
  const draft = resetDraft(history, reading, typed, initial, tz);
  const errors: Partial<typeof draft.errors> = tried ? draft.errors : {};
  const last = history.last_confirmed;
  const set = (key: keyof typeof typed) => (value: string) =>
    setTyped((now) => ({ ...now, [key]: value }));
  const unitText = (value: number) => readingText(value, meter.unit);
  const kindIcon = (
    <Icon name={meterIcon(meter.kind)} size={14} color={colors.textSecondary} />
  );
  return (
    <FormSheet
      title={
        platform === "ios"
          ? t(
              typed.kind === "rollover"
                ? "mobile.meters.rollover"
                : "mobile.meters.replacement",
            )
          : t("mobile.meters.resetTitle")
      }
      confirm={{
        label: t(
          write.unsure ? "mobile.meters.tryAgain" : "mobile.meters.record",
        ),
        disabled: !context.online,
        busy: write.busy,
        onPress: () => {
          setTried(true);
          if (draft.decision)
            decide(context, write, meter.id, typed.kind, draft.decision);
        },
      }}
      onClose={onClose}
    >
      {context.online ? null : <OfflineFormNote />}
      <FormProblem error={write.error} />
      <BusyForm value={write.held}>
        <Choice held={write.held}>
          <Segments
            label={t("mobile.meters.resetTitle")}
            choices={[
              { value: "rollover", label: t("mobile.meters.rollover") },
              { value: "replacement", label: t("mobile.meters.replacement") },
            ]}
            value={typed.kind}
            onChange={(kind) => setTyped((now) => ({ ...now, kind }))}
          />
          <HumText type="body" color={colors.textSecondary}>
            {t(
              typed.kind === "rollover"
                ? "mobile.meters.rolloverHelp"
                : "mobile.meters.replacementHelp",
            )}
          </HumText>
        </Choice>
        <FieldGroup>
          <Field
            label={t("mobile.meters.oldFinal")}
            split
            labelIcon={kindIcon}
            mono
            keyboardType="decimal-pad"
            value={typed.oldFinal}
            onChangeText={set("oldFinal")}
            trailing={<Unit unit={meter.unit} />}
            help={
              last
                ? t("mobile.meters.oldFinalHelp", {
                    value: numberText(last.value),
                  })
                : undefined
            }
            error={errors.oldFinal}
          />
          <Field
            label={t("mobile.meters.newStart")}
            split
            labelIcon={kindIcon}
            mono
            keyboardType="decimal-pad"
            value={typed.newStart}
            onChangeText={set("newStart")}
            trailing={<Unit unit={meter.unit} />}
            help={t("mobile.meters.newStartHelp")}
            error={errors.newStart}
          />
          <Field
            label={t("mobile.meters.changedWhen")}
            split
            mono
            value={typed.when}
            onChangeText={set("when")}
            placeholder={t("mobile.meters.changedWhenHelp")}
            help={t("mobile.meters.changedWhenHelp")}
            error={errors.when}
          />
        </FieldGroup>
        <Section
          title={t("mobile.meters.whatChanges")}
          foot={t("mobile.meters.dueShift")}
        >
          <InfoRow
            label={t("mobile.meters.useAcross")}
            trailing={
              <MonoValue
                text={
                  draft.preview
                    ? unitText(draft.preview.use)
                    : t("mobile.meters.dash")
                }
              />
            }
            plain
          />
          {reading ? (
            <InfoRow
              label={t("mobile.meters.theReading", {
                value: numberText(reading.value),
              })}
              detail={t(
                draft.preview?.counts
                  ? "mobile.meters.countsNew"
                  : "mobile.meters.stillWaiting",
              )}
              plain
            />
          ) : null}
          {draft.duePoints.length ? (
            draft.duePoints.map((point) => (
              <InfoRow
                key={point.id}
                label={point.name}
                detail={point.change}
                plain
              />
            ))
          ) : (
            <InfoRow
              label={t("mobile.meters.duePoints")}
              detail={t("mobile.meters.noPM")}
              plain
            />
          )}
        </Section>
      </BusyForm>
    </FormSheet>
  );
}

function MonoValue({ text }: { text: string }) {
  const { colors } = useShell();
  return (
    <HumText type="body-large" mono color={colors.textPrimary}>
      {text}
    </HumText>
  );
}

export function Unit({ unit }: { unit: string }) {
  const { colors, platform } = useShell();
  return (
    <HumText
      type="body"
      mono
      color={colors.textMuted}
      style={platform === "android" ? styles.androidUnit : undefined}
    >
      {unit}
    </HumText>
  );
}

export function VoidSheet({
  context,
  view,
  reading,
  onClose,
}: {
  context: MetersContext;
  view: MeterView;
  reading: PhoneReading;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const write = useMeterWrite(context, onClose);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const { meter } = view;
  const before = view.history.confirmed.findLast(
    (p) =>
      p.id !== reading.id &&
      !p.reset &&
      Date.parse(p.at) <= Date.parse(reading.recorded_at),
  );
  return (
    <FormSheet
      title={t("mobile.meters.voidTitle")}
      confirm={{
        label: t(
          write.unsure ? "mobile.meters.tryAgain" : "mobile.meters.voidShort",
        ),
        disabled: !context.online,
        busy: write.busy,
        onPress: () => {
          setTried(true);
          if (reason.trim())
            decide(context, write, meter.id, "void", {
              kind: "void",
              reading_id: reading.id,
              reason: reason.trim(),
            });
        },
      }}
      onClose={onClose}
    >
      {context.online ? null : <OfflineFormNote />}
      <FormProblem error={write.error} />
      <BusyForm value={write.held}>
        <Panel>
          <View style={styles.readouts}>
            <Readout
              label={t("mobile.meters.thisReading")}
              value={readingText(reading.value, meter.unit)}
              meta={readingMeta(reading, context.timeZone)}
            />
            <Readout
              label={t("mobile.meters.beforeIt")}
              value={
                before
                  ? readingText(before.value, meter.unit)
                  : t("mobile.meters.dash")
              }
              meta={before ? meterDate(before.at, context.timeZone) : undefined}
            />
          </View>
        </Panel>
        <FieldGroup>
          <Field
            label={t("mobile.meters.reason")}
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            stacked
            wraps
            help={t("mobile.meters.reasonHelp")}
            error={
              tried && !reason.trim()
                ? t("mobile.meters.reasonHelp")
                : undefined
            }
          />
        </FieldGroup>
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.meters.voidBody")}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.meters.activityNote")}
        </HumText>
      </BusyForm>
    </FormSheet>
  );
}

export function MeterForm({
  context,
  asset,
  actions,
  view,
  onClose,
}: {
  context: MetersContext;
  asset: MeterAsset;
  actions: PhoneMeterActions;
  view: MeterView | null;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const write = useMeterWrite(context, onClose);
  const meter = view?.meter ?? null;
  const [typed, setTyped] = useState({
    name: meter?.name ?? "",
    kind: meter?.kind ?? ("hours" as Meter["kind"]),
    unit: meter?.kind === "counter" ? meter.unit : "",
    multiple: String(meter?.flag_multiple ?? 3),
    start: "",
  });
  const [startId] = useState(newDeviceId);
  const [tried, setTried] = useState(false);
  const locked =
    !!view &&
    (view.history.readings.length > 0 || view.history.decisions.length > 0);
  const adding = meter === null;
  const draft = meterDraft(
    typed,
    {
      adding,
      locked,
      flagAt: actions.flagAt,
      start: actions.startingReading,
    },
    (value) => ({
      id: startId,
      value,
      source: "typed",
      recorded_at: new Date().toISOString(),
    }),
  );
  const errors: Partial<typeof draft.errors> = tried ? draft.errors : {};
  const set =
    (key: "name" | "unit" | "multiple" | "start") => (value: string) =>
      setTyped((now) => ({ ...now, [key]: value }));
  return (
    <FormSheet
      title={t(adding ? "mobile.meters.add" : "mobile.meters.edit")}
      confirm={{
        label: t(
          write.unsure ? "mobile.meters.tryAgain" : "mobile.meters.save",
        ),
        disabled: !context.online,
        busy: write.busy,
        onPress: () => {
          setTried(true);
          const fields = draft.fields;
          if (!fields) return;
          const id = meter?.id ?? null;
          void write.run(
            "meter",
            () => context.api.save(asset.id, id, fields),
            recoverMeter(context.api, asset.id, id, fields),
          );
        },
      }}
      onClose={onClose}
    >
      {context.online ? null : <OfflineFormNote />}
      <FormProblem error={write.error} />
      <BusyForm value={write.held}>
        <FieldGroup>
          <Field
            label={t("mobile.meters.name")}
            value={typed.name}
            onChangeText={set("name")}
            placeholder={t("mobile.meters.nameExample")}
            maxLength={200}
            error={errors.name}
          />
        </FieldGroup>
        {locked && meter ? (
          <View style={styles.stack}>
            <Section>
              <InfoRow
                label={t("mobile.meters.kind")}
                value={t("mobile.meters.kindUnit", {
                  kind: kindText(meter.kind),
                  unit: meter.unit,
                })}
                plain
              />
            </Section>
            <View style={styles.line}>
              <Icon name="lock" size={16} color={colors.textSecondary} />
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.fill}
              >
                {t("mobile.meters.kindLocked")}
              </HumText>
            </View>
          </View>
        ) : (
          <>
            <Choice held={write.held}>
              <HumText type="meta" color={colors.textSecondary}>
                {t("mobile.meters.kind")}
              </HumText>
              <Segments
                label={t("mobile.meters.kind")}
                choices={[
                  { value: "hours", label: kindText("hours") },
                  { value: "counter", label: kindText("counter") },
                ]}
                value={typed.kind}
                onChange={(kind) => setTyped((now) => ({ ...now, kind }))}
              />
            </Choice>
            <FieldGroup>
              <Field
                label={t("mobile.meters.unit")}
                value={
                  typed.kind === "hours"
                    ? t("mobile.meters.hourUnit")
                    : typed.unit
                }
                editable={typed.kind === "counter"}
                onChangeText={set("unit")}
                maxLength={40}
                help={
                  typed.kind === "hours"
                    ? t("mobile.meters.hourUnitHelp")
                    : undefined
                }
                error={errors.unit}
              />
              {adding && actions.startingReading ? (
                <Field
                  label={t("mobile.meters.startingReading")}
                  split
                  mono
                  keyboardType="decimal-pad"
                  value={typed.start}
                  onChangeText={set("start")}
                  error={errors.start}
                />
              ) : null}
            </FieldGroup>
          </>
        )}
        {actions.flagAt ? (
          <FieldGroup>
            <Field
              label={t("mobile.meters.flagAt")}
              mono
              keyboardType="decimal-pad"
              value={typed.multiple}
              onChangeText={set("multiple")}
              trailing={<Unit unit="×" />}
              help={t("mobile.meters.flagAtSettingHelp")}
              error={errors.multiple}
            />
          </FieldGroup>
        ) : (
          <Section>
            <InfoRow
              label={t("mobile.meters.flagAt")}
              detail={t("mobile.meters.adminSets")}
              value={t("mobile.meters.multiple", {
                multiple: numberText(meter?.flag_multiple ?? 3),
              })}
              plain
            />
          </Section>
        )}
      </BusyForm>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  panel: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  readouts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  readout: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 124,
    minWidth: 0,
    gap: spacing.unit / 2,
  },
  androidUnit: { paddingRight: spacing.lg },
});
