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
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
  const revision = props.revision;
  useEffect(() => {
    model.connect(props.online);
    return () => model.dispose();
  }, [model, props.online]);
  useEffect(() => {
    if (revision && props.online) void model.load();
  }, [model, revision, props.online]);
  const s = model.snapshot();
  const close = props.onClose ?? (() => model.choose(null));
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
                    disabled={s.saving || s.retry}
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
                editable={!s.saving && !s.retry}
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
        {s.details.map((d) => (
          <Value key={d.label + d.value} label={d.label} value={d.value} />
        ))}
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
  if (props.onClose) return form;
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
            {form}
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}
