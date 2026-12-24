import {
  type PartVendorState,
  spokenText,
  vendorErrorCopy,
  vendorFieldError,
  vendorFields,
  vendorTermFields,
  vendorTermsPreview,
  vendorUnitPrice,
  vendorCopy as words,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";
import { switchLook } from "../primitives.ts";
import { useBottomInset } from "../shell/frame";
import { HumText, useShell } from "../shell/ui";
import {
  VendorButton,
  VendorNote,
  VendorValue,
  vendorStyles,
} from "./vendor-controls.tsx";

export function VendorEditor({
  owner,
  state,
  unit,
  currency,
  online,
  mayEdit,
  mayEditShared,
}: {
  owner: PartVendorState;
  state: ReturnType<PartVendorState["snapshot"]>;
  unit: string;
  currency: string;
  online: boolean;
  mayEdit: boolean;
  mayEditShared: boolean;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const inputs = useRef(new Map<string, TextInputInstance>());
  const [filter, setFilter] = useState("");
  const { editor, busy, error } = state;
  const field = editor && "field" in editor ? editor.field : undefined;

  useEffect(() => {
    if (field) inputs.current.get(field)?.focus();
  }, [field]);

  if (!editor) return null;
  const submit = () => {
    if (!online || busy) return;
    if (editor.kind === "terms" && mayEdit) void owner.saveTerms();
    if (
      editor.kind === "vendor" &&
      (editor.scope === "shared" ? mayEditShared : mayEdit)
    )
      void owner.saveVendor();
  };

  const isLink = editor.kind === "terms" && !("vendor_id" in editor.vendor);
  const title =
    editor.kind === "choose"
      ? words.choose
      : editor.kind === "terms"
        ? isLink
          ? words.link
          : words.editTerms
        : editor.vendorId
          ? words.editVendor
          : editor.scope === "shared"
            ? words.addShared
            : words.addLocal;
  const preview =
    editor.kind === "terms" ? vendorTermsPreview(editor.draft) : null;
  const candidates = editor.kind === "choose" ? editor.candidates : null;
  const matches = candidates?.filter(({ name }) =>
    name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const ios = Platform.OS === "ios";

  function input(
    key: string,
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    maxLength?: number,
    inputMode: "text" | "numeric" | "decimal" = "text",
  ) {
    return (
      <View key={key} style={styles.field}>
        <HumText type="meta" color={colors.textSecondary}>
          {label}
        </HumText>
        <TextInput
          ref={(node) => {
            if (node) inputs.current.set(key, node);
            else inputs.current.delete(key);
          }}
          accessibilityLabel={spokenText(label)}
          editable={!busy}
          value={value}
          onChangeText={onChangeText}
          maxLength={maxLength}
          inputMode={inputMode}
          multiline={key === "notes"}
          style={[
            styles.input,
            { color: colors.textPrimary, borderColor: colors.hairlineStrong },
          ]}
        />
        {field === key ? (
          <VendorNote error>{vendorFieldError(key)}</VendorNote>
        ) : null}
      </View>
    );
  }

  return (
    <Modal
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={owner.closeEditor}
    >
      <KeyboardAvoidingView
        behavior={ios ? "padding" : undefined}
        style={[styles.fill, { backgroundColor: colors.surface }]}
      >
        <View style={[styles.header, { borderBottomColor: colors.hairline }]}>
          <VendorButton disabled={busy} onPress={owner.closeEditor}>
            {words.cancel}
          </VendorButton>
          <HumText
            accessibilityRole="header"
            type="title-section"
            style={styles.title}
            color={colors.textPrimary}
          >
            {title}
          </HumText>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottomInset + spacing.lg },
          ]}
        >
          {editor.kind === "choose" ? (
            <>
              {candidates?.length
                ? input("search", words.search, filter, setFilter)
                : null}
              {matches?.map((vendor) => (
                <VendorButton
                  key={vendor.id}
                  onPress={() => owner.editTerms(vendor)}
                >
                  {`${vendor.name} · ${vendor.scope === "shared" ? words.shared : words.local}`}
                </VendorButton>
              ))}
              {matches?.length === 0 ? (
                <View style={vendorStyles.actions}>
                  <VendorNote>
                    {candidates?.length ? words.noMatches : words.noneEligible}
                  </VendorNote>
                  {filter ? (
                    <VendorButton onPress={() => setFilter("")}>
                      {words.clear}
                    </VendorButton>
                  ) : null}
                </View>
              ) : null}
              {!candidates && !busy ? (
                <VendorButton
                  disabled={!online}
                  onPress={() => void owner.chooseVendor()}
                >
                  {words.retry}
                </VendorButton>
              ) : null}
              {busy ? <VendorNote>{words.loading}</VendorNote> : null}
              <View style={vendorStyles.actions}>
                {mayEdit ? (
                  <VendorButton
                    disabled={busy || !online}
                    onPress={() => owner.addVendor("local")}
                  >
                    {words.addLocal}
                  </VendorButton>
                ) : null}
                {mayEditShared ? (
                  <VendorButton
                    disabled={busy || !online}
                    onPress={() => owner.addVendor("shared")}
                  >
                    {words.addShared}
                  </VendorButton>
                ) : null}
              </View>
            </>
          ) : null}
          {editor.kind === "vendor"
            ? vendorFields.map(({ key, label, maxLength }) =>
                input(
                  key,
                  label,
                  editor.draft[key],
                  (text) =>
                    owner.updateVendor({ ...editor.draft, [key]: text }),
                  maxLength,
                ),
              )
            : null}
          {editor.kind === "terms" ? (
            <>
              <HumText type="row-title" color={colors.textPrimary}>
                {"vendor_id" in editor.vendor
                  ? editor.vendor.vendor_name
                  : editor.vendor.name}
              </HumText>
              {vendorTermFields(currency).map(
                ({ key, label, maxLength, inputMode: mode }) =>
                  input(
                    key,
                    label,
                    editor.draft[key],
                    (text) =>
                      owner.updateTerms({ ...editor.draft, [key]: text }),
                    maxLength,
                    mode,
                  ),
              )}
              <View style={vendorStyles.actions}>
                <HumText type="row-title" color={colors.textPrimary}>
                  {words.wholePack}
                </HumText>
                <Switch
                  accessibilityLabel={spokenText(words.wholePack)}
                  value={editor.draft.whole_pack_only}
                  disabled={busy}
                  onValueChange={(checked) =>
                    owner.updateTerms({
                      ...editor.draft,
                      whole_pack_only: checked,
                    })
                  }
                  {...switchLook(colors)}
                />
              </View>
              <VendorValue
                label={words.perUnit(unit)}
                value={vendorUnitPrice(
                  preview?.unit_price ?? null,
                  preview?.unit_price_exact ?? true,
                  currency,
                  unit,
                )}
              />
            </>
          ) : null}
          {!online ? <VendorNote>{words.onlineOnly}</VendorNote> : null}
          {error ? (
            <VendorNote error>
              {vendorErrorCopy(
                error,
                editor.kind === "choose" ? words.readFailed : words.saveFailed,
              )}
            </VendorNote>
          ) : null}
          {editor.kind !== "choose" ? (
            <VendorButton disabled={busy || !online} onPress={submit}>
              {busy ? words.saving : isLink ? words.link : words.save}
            </VendorButton>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.md,
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flexShrink: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  field: { gap: spacing.unit },
  input: {
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 48,
    padding: spacing.sm,
    fontSize: 16,
  },
});
