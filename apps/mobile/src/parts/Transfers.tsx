import {
  spokenText,
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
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
import { ScanScreen } from "../labels/ScanScreen";
import { HumText, useShell } from "../shell/ui";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles as styles,
  VendorValue as Value,
} from "./vendor-controls.tsx";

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
              <>
                {f.options.length === 0 && !s.loading ? (
                  <Note>{w.none}</Note>
                ) : null}
                {f.options.map((x) => (
                  <Button
                    key={x.id}
                    disabled={locked}
                    onPress={() => model.edit(f.key, x.id)}
                  >
                    {(f.value === x.id ? "✓ " : "") + x.label}
                  </Button>
                ))}
              </>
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
        <Button
          disabled={s.retry ? s.saving : !s.valid}
          onPress={() => void model.submit()}
        >
          {s.saving ? w.saving : s.retry ? w.retry : s.primary}
        </Button>
      ) : null}
      <Button disabled={s.saving} onPress={close}>
        {w.cancel}
      </Button>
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
