import {
  spokenText,
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { OptionSheet } from "../asset-types/ui";
import { TextButton } from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as styles,
  VendorValue as Value,
} from "./vendor-controls.tsx";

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
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value);
  if (!options.length) return loading ? null : <Note>{w.none}</Note>;
  if (locked || (options.length === 1 && current)) {
    return (
      <HumText type="row-title" color={colors.textPrimary}>
        {current?.label ?? w.unavailable}
      </HumText>
    );
  }
  return (
    <>
      <Press
        label={`${title}, ${current?.label ?? w.select}`}
        onPress={() => setOpen(true)}
        style={[
          styles.button,
          {
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
            borderColor: colors.hairlineStrong,
            borderRadius: radius.md,
          },
        ]}
      >
        <HumText
          type="row-title"
          color={current ? colors.textPrimary : colors.textSecondary}
          style={{ flex: 1 }}
        >
          {current?.label ?? w.select}
        </HumText>
        <Icon name="chevron-down" size={18} color={colors.textSecondary} />
      </Press>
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

export function Transfers(
  props: TransferProps & {
    history: boolean;
    revision?: number | undefined;
    onClose?: () => void;
  },
) {
  const { colors } = useShell();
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
  const form = (
    <KeyboardAvoidingView
      style={{ flex: 1, padding: spacing.md, gap: spacing.md }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <HumText type="title-section" color={colors.textPrimary}>
        {w.heading}
      </HumText>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          gap: spacing.md,
          paddingBottom: spacing.lg,
        }}
      >
        <HumText type="row-title" color={colors.textPrimary}>
          {props.part.name} · {props.part.code}
        </HumText>
        {s.fields.map((f) => (
          <View key={f.key} style={styles.body}>
            <Note>{f.label}</Note>
            {f.options ? (
              <TransferChoice
                title={f.label}
                options={f.options}
                value={f.value}
                locked={locked}
                loading={s.loading}
                choose={(id) => model.edit(f.key, id)}
              />
            ) : (
              <TextInput
                accessibilityLabel={spokenText(f.label)}
                keyboardType="decimal-pad"
                editable={!locked}
                value={f.value}
                onChangeText={(text) => model.edit(f.key, text)}
                style={[
                  styles.button,
                  {
                    color: colors.textPrimary,
                    borderColor: colors.hairlineStrong,
                  },
                ]}
              />
            )}
          </View>
        ))}
        {s.serialPicker ? (
          <View style={styles.body}>
            <Note>{w.serial}</Note>
            {s.serialPicker.reading ? <Note>{w.load}</Note> : null}
            {!s.serialPicker.reading && s.serialPicker.options === null ? (
              <Button
                disabled={s.saving || s.retry || !s.online}
                onPress={() => void model.readSerials()}
              >
                {w.retry}
              </Button>
            ) : null}
            {s.serialPicker.options?.length === 0 ? (
              <Note>{w.noSerials}</Note>
            ) : null}
            {!!s.serialPicker.options?.length && (
              <>
                <Button
                  disabled={locked}
                  onPress={() => {
                    setTypeSerial(false);
                    setScanning(true);
                  }}
                >
                  {w.scan}
                </Button>
                <Note>{w.scanSerial}</Note>
                <TextInput
                  accessibilityLabel={spokenText(w.scanSerial)}
                  autoFocus={typeSerial}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!locked}
                  maxLength={120}
                  value={s.serialPicker.scanDraft}
                  onChangeText={model.editScan}
                  onSubmitEditing={() => model.scanSerial()}
                  style={[
                    styles.button,
                    {
                      color: colors.textPrimary,
                      borderColor: colors.hairlineStrong,
                    },
                  ]}
                />
                <Button
                  disabled={locked || !s.serialPicker.scanDraft.trim()}
                  onPress={() => model.scanSerial()}
                >
                  {w.addSerial}
                </Button>
              </>
            )}
            {s.serialPicker.options?.map((serial) => {
              const selected = s.serialPicker?.selected ?? [];
              const checked = selected.includes(serial);
              const disabled = locked;
              return (
                <Pressable
                  key={serial}
                  accessibilityRole="checkbox"
                  accessibilityLabel={spokenText(serial)}
                  accessibilityState={{ checked, disabled }}
                  disabled={disabled}
                  onPress={() =>
                    model.selectSerials(
                      checked
                        ? selected.filter((value) => value !== serial)
                        : [...selected, serial],
                    )
                  }
                  style={[
                    styles.button,
                    { borderColor: colors.hairlineStrong },
                  ]}
                >
                  <HumText type="row-title" color={colors.textPrimary}>
                    {checked ? "✓ " : ""}
                    {serial}
                  </HumText>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {s.details.map((d) =>
          d.serials ? (
            <View key={d.label} style={styles.body}>
              <Note>{d.label}</Note>
              {d.serials.map((serial) => (
                <HumText
                  key={serial}
                  type="row-title"
                  color={colors.textPrimary}
                >
                  {serial}
                </HumText>
              ))}
            </View>
          ) : (
            <Value key={d.label + d.value} label={d.label} value={d.value} />
          ),
        )}
        {s.loading ? <Note>{w.load}</Note> : null}
        {s.note ? <Note>{s.note}</Note> : null}
      </ScrollView>
      {props.onClose && props.online && !s.loaded && !s.loading && !s.retry ? (
        <Button onPress={() => void model.load()}>{w.retry}</Button>
      ) : null}
      {s.primary || s.retry ? (
        <ActionButton
          label={s.saving ? w.saving : s.retry ? w.retry : s.primary}
          busy={s.saving}
          disabled={s.retry ? s.saving : !s.valid}
          onPress={() => void model.submit()}
        />
      ) : null}
      <TextButton
        align="stretch"
        disabled={s.saving}
        onPress={close}
        label={w.cancel}
      />
    </KeyboardAvoidingView>
  );
  if (props.onClose) return scanner ?? form;
  return (
    <View style={styles.body}>
      {s.canStart && !props.history ? (
        <Button onPress={() => model.choose("new")}>{w.heading}</Button>
      ) : null}
      {!s.active && s.note ? <Note>{s.note}</Note> : null}
      {!s.active && (s.retry || (!s.loaded && !s.loading && props.online)) ? (
        <Button
          disabled={s.saving || !props.online}
          onPress={() => (s.retry ? void model.submit() : void model.load())}
        >
          {w.retry}
        </Button>
      ) : null}
      {s.loading && !s.active ? <Note>{w.load}</Note> : null}
      {props.history && s.loaded ? (
        <>
          <HumText type="title-section" color={colors.textPrimary}>
            {w.history}
          </HumText>
          {s.rows.length === 0 ? <Note>{w.empty}</Note> : null}
          {s.rows.map((r) => (
            <Button
              key={r.id}
              disabled={s.retry}
              onPress={() => model.choose(r.id)}
            >
              {r.label}
            </Button>
          ))}
        </>
      ) : null}
      {s.active ? (
        <Modal
          presentationStyle="pageSheet"
          visible
          onRequestClose={s.saving ? undefined : close}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
            {scanner ?? form}
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}
