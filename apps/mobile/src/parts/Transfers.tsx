import {
  spokenText,
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet, SectionTitle } from "../asset-types/ui";
import {
  ChoiceField,
  Field,
  Note,
  PlainField,
  PrimaryButton,
} from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { ListRow, Panel } from "../work-orders/blocks";
import { Fact, Quiet } from "./facts";
import { ScanSheet } from "./scan-sheet";

function TransferChoice({
  title,
  options,
  value,
  locked,
  loading,
  choose,
}: {
  title: string;
  options: readonly { id: string; label: string }[];
  value: string;
  locked: boolean;
  loading: boolean;
  choose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value);
  if (!options.length)
    return loading ? null : <PlainField label={title} value={w.none} />;
  if (locked || (options.length === 1 && current))
    return <PlainField label={title} value={current?.label ?? w.unavailable} />;
  return (
    <>
      <ChoiceField
        label={title}
        value={current?.label ?? w.select}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <OptionSheet
          title={title}
          options={options}
          selected={value}
          onPick={(id) => {
            setOpen(false);
            choose(id);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** What stands in the way, or what is saved here and not sent yet. */
export function TransferNote({
  children,
  pending = false,
  action,
}: {
  children: string;
  pending?: boolean;
  action?: ReactNode;
}) {
  const offline = children === w.offline;
  return (
    <Note
      tone={pending || offline ? "neutral" : "redline"}
      icon={pending ? "clock" : offline ? "no-connection" : "alert"}
      body={children}
      action={action}
    />
  );
}

/** One part by its number, ticked when it goes along. */
function SerialRow({
  serial,
  checked,
  locked,
  onPress,
}: {
  serial: string;
  checked: boolean;
  locked: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <Press
      label={spokenText(serial)}
      role="checkbox"
      state={{ checked, disabled: locked }}
      onPress={locked ? undefined : onPress}
      style={[styles.serial, { minHeight: phoneSizes.fact.tappable[platform] }]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={[styles.tick, { borderColor: colors.controlLine }]}>
        {checked ? (
          <Icon
            name="check"
            size={iconSize.compact}
            color={colors.textPrimary}
          />
        ) : null}
      </View>
      <HumText
        type="body-large"
        text={type.fact}
        mono
        color={locked ? colors.textMuted : colors.textPrimary}
        style={styles.fill}
      >
        {serial}
      </HumText>
    </Press>
  );
}

export function Transfers(
  props: TransferProps & {
    history: boolean;
    revision?: number | undefined;
    onClose?: () => void;
  },
) {
  const { colors, type } = useShell();
  const [model] = useState(() => transferView(props));
  useSyncExternalStore(model.subscribe, model.version);
  const [scanning, setScanning] = useState(false);
  const [typeSerial, setTypeSerial] = useState(false);
  const revision = props.revision;
  useEffect(() => {
    model.connect(props.online);
    return () => model.dispose();
  }, [model, props.online]);
  useEffect(() => {
    if (revision && props.online) void model.load();
  }, [model, revision, props.online]);
  const s = model.snapshot();
  const locked = s.saving || s.retry || s.pending;
  const close = props.onClose ?? (() => model.choose(null));
  const scanner =
    scanning && s.serialPicker && !locked ? (
      <ScanScreen
        siteName={
          props.session.sites.find((site) => site.id === props.site)?.name ?? ""
        }
        resolve={async (value) => ({
          outcome: model.scanSerial(value) ? "selected" : "unknown",
        })}
        matches={() => []}
        decide={() => ({ outcome: "unknown" })}
        nameOfSite={() => ""}
        opening={null}
        onClearOpening={() => {}}
        onOpen={() => {}}
        onSwitch={() => {}}
        onTypeInstead={() => {
          setTypeSerial(true);
          setScanning(false);
        }}
        onClose={() => setScanning(false)}
      />
    ) : null;
  const picker = s.serialPicker;
  const button = s.primary || s.retry;
  const note = s.note ? (
    <TransferNote pending={s.pending}>{s.note}</TransferNote>
  ) : null;
  const form = (
    <ScanSheet
      title={w.heading}
      dismiss={{ label: w.cancel }}
      onClose={() => {
        if (!s.saving) close();
      }}
      footer={
        button ? (
          <>
            {note}
            <PrimaryButton
              label={s.retry ? w.retry : s.primary}
              loadingLabel={w.saving}
              loading={s.saving}
              disabled={s.retry ? s.saving : !s.valid}
              onPress={() => void model.submit()}
            />
          </>
        ) : undefined
      }
      camera={scanner}
    >
      <HumText
        type="body-large"
        text={type.rowTitle}
        color={colors.textPrimary}
      >
        {props.part.name} · {props.part.code}
      </HumText>
      {s.fields.map((f) =>
        f.options ? (
          <TransferChoice
            key={f.key}
            title={f.label}
            options={f.options}
            value={f.value}
            locked={locked}
            loading={s.loading}
            choose={(id) => model.edit(f.key, id)}
          />
        ) : (
          <Field
            key={f.key}
            label={f.label}
            unit={f.key === "quantity" ? props.part.stock_unit : undefined}
            keyboardType="decimal-pad"
            editable={!locked}
            value={f.value}
            onChangeText={(text) => model.edit(f.key, text)}
          />
        ),
      )}
      {picker ? (
        <View style={styles.group}>
          <SectionTitle title={w.serial} />
          {picker.reading ? <Quiet live>{w.load}</Quiet> : null}
          {!picker.reading && picker.options === null ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={w.retry}
              disabled={s.saving || s.retry || !s.online}
              onPress={() => void model.readSerials()}
            />
          ) : null}
          {picker.options?.length === 0 ? <Quiet>{w.noSerials}</Quiet> : null}
          {picker.options?.length ? (
            <>
              <ActionButton
                tone="secondary"
                size="list"
                icon="scan"
                label={w.scan}
                disabled={locked}
                onPress={() => {
                  setTypeSerial(false);
                  setScanning(true);
                }}
              />
              <Field
                // Typing in place of scanning puts the cursor here.
                key={String(typeSerial)}
                label={w.scanSerial}
                autoFocus={typeSerial}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!locked}
                maxLength={120}
                value={picker.scanDraft}
                onChangeText={model.editScan}
                onSubmitEditing={() => model.scanSerial()}
              />
              <ActionButton
                tone="secondary"
                size="list"
                label={w.addSerial}
                disabled={locked || !picker.scanDraft.trim()}
                onPress={() => model.scanSerial()}
              />
              <Panel>
                {picker.options.map((serial) => {
                  const checked = picker.selected.includes(serial);
                  return (
                    <SerialRow
                      key={serial}
                      serial={serial}
                      checked={checked}
                      locked={locked}
                      onPress={() =>
                        model.selectSerials(
                          checked
                            ? picker.selected.filter((one) => one !== serial)
                            : [...picker.selected, serial],
                        )
                      }
                    />
                  );
                })}
              </Panel>
            </>
          ) : null}
        </View>
      ) : null}
      {s.details.length > 0 ? (
        <Panel>
          {s.details.map((d) => (
            <Fact
              key={d.label + d.value}
              label={d.label}
              value={d.serials?.join(", ") ?? d.value}
            />
          ))}
        </Panel>
      ) : null}
      {s.loading ? <Quiet live>{w.load}</Quiet> : null}
      {button ? null : note}
      {props.onClose && props.online && !s.loaded && !s.loading && !s.retry ? (
        <ActionButton
          tone="secondary"
          size="list"
          label={w.retry}
          onPress={() => void model.load()}
        />
      ) : null}
    </ScanSheet>
  );
  if (props.onClose) return form;
  const again =
    !s.active && (s.retry || (!s.loaded && !s.loading && props.online)) ? (
      <ActionButton
        tone="secondary"
        size="list"
        label={w.retry}
        style={styles.again}
        disabled={s.saving || !props.online}
        onPress={() => (s.retry ? void model.submit() : void model.load())}
      />
    ) : null;
  return (
    <View style={styles.group}>
      {s.canStart && !props.history ? (
        <ActionButton
          tone="secondary"
          size="list"
          label={w.heading}
          onPress={() => model.choose("new")}
        />
      ) : null}
      {!s.active && s.note ? (
        <TransferNote pending={s.pending} action={again}>
          {s.note}
        </TransferNote>
      ) : (
        again
      )}
      {s.loading && !s.active ? <Quiet live>{w.load}</Quiet> : null}
      {props.history && s.loaded ? (
        <>
          <SectionTitle title={w.history} />
          {s.rows.length === 0 ? (
            <Quiet>{w.empty}</Quiet>
          ) : (
            <Panel>
              {s.rows.map((r) => (
                <ListRow
                  key={r.id}
                  title={r.state}
                  titleLines="wrap"
                  figure={r.amount}
                  under={<Quiet>{r.path}</Quiet>}
                  label={spokenText(r.label)}
                  onPress={s.retry ? undefined : () => model.choose(r.id)}
                >
                  <Quiet>{r.date}</Quiet>
                </ListRow>
              ))}
            </Panel>
          )}
        </>
      ) : null}
      {s.active ? form : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  group: { gap: spacing.sm },
  again: { alignSelf: "flex-start", marginTop: spacing.sm },
  serial: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  tick: {
    width: spacing.xl,
    height: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.sm,
  },
});
