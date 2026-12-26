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
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Switch, type TextInputInstance, View } from "react-native";
import { FormSheet, SecondaryAction } from "../asset-types/ui";
import { Field, Note, SearchField } from "../auth/ui";
import { switchLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import { Fact, Quiet } from "./facts";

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
  const { colors, type } = useShell();
  const inputs = useRef(new Map<string, TextInputInstance>());
  const [filter, setFilter] = useState("");
  const { editor, busy, error } = state;
  const field = editor && "field" in editor ? editor.field : undefined;

  useEffect(() => {
    if (field) inputs.current.get(field)?.focus();
  }, [field]);

  const changed =
    editor !== null &&
    editor.kind !== "choose" &&
    [editor.openedAt, editor.sent].every(
      (known) => JSON.stringify(known) !== JSON.stringify(editor.draft),
    );
  const named = () => {
    switch (editor?.kind) {
      case "terms":
        if ("vendor_id" in editor.vendor) return editor.vendor.vendor_name;
        return editor.sent ? editor.vendor.name : null;
      case "vendor":
        if (editor.vendorId) return editor.openedAt.name;
        return editor.sent?.name ?? null;
      default:
        return null;
    }
  };
  const leaveForm = useLeaveForm(!busy && changed, named());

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
  const choosing = editor.kind === "choose";
  function input(
    key: string,
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    maxLength: number,
    inputMode: "text" | "numeric" | "decimal" = "text",
  ) {
    return (
      <Field
        key={key}
        ref={(node) => {
          if (node) inputs.current.set(key, node);
          else inputs.current.delete(key);
        }}
        label={label}
        editable={!busy}
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        inputMode={inputMode}
        multiline={key === "notes"}
        error={field === key ? vendorFieldError(key) : undefined}
      />
    );
  }

  return (
    <FormSheet
      title={title}
      androidSystemInsets
      dismiss={{ label: words.cancel }}
      onClose={() => leaveForm(owner.closeEditor)}
      confirm={
        choosing
          ? undefined
          : {
              label: isLink ? words.link : words.save,
              disabled: !online,
              busy,
              onPress: submit,
            }
      }
    >
      {online ? null : <Quiet live>{words.onlineOnly}</Quiet>}
      {error ? (
        <Note
          tone="redline"
          icon="alert"
          body={vendorErrorCopy(
            error,
            choosing ? words.readFailed : words.saveFailed,
          )}
        />
      ) : null}
      {editor.kind === "choose" ? (
        <>
          {candidates?.length ? (
            <SearchField
              label={words.search}
              value={filter}
              onChangeText={setFilter}
            />
          ) : null}
          {matches?.length ? (
            <Panel>
              {matches.map((vendor) => {
                const scope =
                  vendor.scope === "shared" ? words.shared : words.local;
                return (
                  <ListRow
                    key={vendor.id}
                    title={vendor.name}
                    titleLines="wrap"
                    under={scope}
                    label={`${vendor.name}, ${scope}`}
                    onPress={() => owner.editTerms(vendor)}
                  />
                );
              })}
            </Panel>
          ) : null}
          {matches?.length === 0 ? (
            <View>
              <Quiet live>
                {candidates?.length ? words.noMatches : words.noneEligible}
              </Quiet>
              {filter ? (
                <SecondaryAction
                  label={words.clear}
                  onPress={() => setFilter("")}
                />
              ) : null}
            </View>
          ) : null}
          {!candidates && !busy ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={words.retry}
              disabled={!online}
              onPress={() => void owner.chooseVendor()}
              style={styles.start}
            />
          ) : null}
          {busy ? <Quiet live>{words.loading}</Quiet> : null}
          <View style={styles.actions}>
            {mayEdit ? (
              <ActionButton
                tone="secondary"
                size="list"
                label={words.addLocal}
                disabled={busy || !online}
                onPress={() => owner.addVendor("local")}
              />
            ) : null}
            {mayEditShared ? (
              <ActionButton
                tone="secondary"
                size="list"
                label={words.addShared}
                disabled={busy || !online}
                onPress={() => owner.addVendor("shared")}
              />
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
              (text) => owner.updateVendor({ ...editor.draft, [key]: text }),
              maxLength,
            ),
          )
        : null}
      {editor.kind === "terms" ? (
        <>
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
          >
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
                (text) => owner.updateTerms({ ...editor.draft, [key]: text }),
                maxLength,
                mode,
              ),
          )}
          <Panel>
            <PanelRow>
              <HumText
                type="body-large"
                text={type.fact}
                color={colors.textPrimary}
                style={styles.fill}
              >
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
            </PanelRow>
            <Fact
              label={words.perUnit(unit)}
              value={vendorUnitPrice(
                preview?.unit_price ?? null,
                preview?.unit_price_exact ?? true,
                currency,
                unit,
              )}
            />
          </Panel>
        </>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  start: { alignSelf: "flex-start" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
