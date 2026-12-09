import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeDetail,
  assetTypeDrawings,
  drawingName,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { ChoiceField, Field, FieldGroup, Note } from "../auth/ui";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import type { AssetTypesApi } from "./api.ts";
import { newType, saveError } from "./copy.ts";
import { refusal, typeNameError } from "./form.ts";
import { copyableTypes } from "./list.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OptionSheet, TypeTile } from "./ui";

const BLANK = "";
const NONE = "none";

const drawingLabel = (id: string | null) =>
  id === null ? newType.noDrawing : (drawingName(id) ?? newType.noDrawing);

type Props =
  | {
      /** Create a type, then open its page. */
      api: AssetTypesApi;
      types: readonly AssetType[];
      organisation: string;
      startName: string;
      /** The list's connection: the primary waits for it (#702). */
      online: boolean;
      onUnreachable: () => void;
      onLost: (error: "signed_out" | "session_ended") => void;
      onDone: (detail: AssetTypeDetail) => void;
      onClose: () => void;
      editing?: undefined;
    }
  | {
      /** Rename a type or change its drawing. */
      editing: AssetType;
      types: readonly AssetType[];
      organisation: string;
      /** The type page's connection: the primary waits for it (#702). */
      online: boolean;
      run: (command: AssetTypeCommand) => Promise<Outcome>;
      onDone: () => void;
      onClose: () => void;
    };

/** New asset type (name, extra fields to copy, line drawing), or Edit type. */
export function NewTypeSheet(props: Props) {
  const { colors } = useShell();
  const editing = props.editing;
  const online = props.online;
  const [name, setName] = useState(
    editing?.name ?? (props.editing ? "" : props.startName),
  );
  const [drawing, setDrawing] = useState<string | null>(
    editing?.drawing ?? null,
  );
  const [copyFrom, setCopyFrom] = useState<string>(BLANK);
  const [nameError, setNameError] = useState<string | undefined>();
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<"copy" | "drawing" | null>(null);
  const copyable = copyableTypes(props.types);
  const copyName = copyable.find((t) => t.id === copyFrom)?.name;

  const save = () => {
    const problem = typeNameError(name);
    setNameError(problem);
    if (problem) return;
    if (!online) return;
    setSaving(true);
    setFailed(null);
    if (props.editing) {
      props
        .run({ kind: "edit-type", name: name.trim(), drawing })
        .then((outcome) => {
          setSaving(false);
          if (outcome.kind === "ok") return props.onDone();
          if (outcome.kind === "unreachable")
            return setFailed(saveError.noConnection);
          const r = outcome.refusal;
          if (r.kind === "field" && r.field === "name") setNameError(r.text);
          else if (r.kind !== "lost") setFailed(r.text);
        });
      return;
    }
    const create = props;
    create.api
      .create({
        name: name.trim(),
        drawing,
        ...(copyFrom === BLANK ? {} : { copyFromId: copyFrom }),
      })
      .then((answer) => {
        setSaving(false);
        if (answer.kind === "ok") return create.onDone(answer.value);
        if (answer.kind === "unreachable") return create.onUnreachable();
        const r = refusal(answer.error);
        if (r.kind === "lost") create.onLost(r.error);
        else if (r.kind === "field" && r.field === "name") setNameError(r.text);
        else setFailed(r.text);
      });
  };

  return (
    <FormSheet
      title={editing ? newType.editTitle : newType.title}
      confirm={{
        label: editing ? newType.save : newType.create,
        disabled: !online || name.trim() === "",
        busy: saving,
        onPress: save,
      }}
      onClose={props.onClose}
    >
      {failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : !online ? (
        <Note
          tone="neutral"
          icon="no-connection"
          body={saveError.noConnection}
        />
      ) : null}
      <FieldGroup>
        <Field
          label={newType.name}
          value={name}
          placeholder={newType.namePlaceholder}
          onChangeText={(text) => {
            setName(text);
            setNameError(undefined);
          }}
          error={nameError}
          help={newType.nameHelp(props.organisation)}
          autoFocus={!editing}
          autoCapitalize="sentences"
          returnKeyType="done"
          stacked
        />
      </FieldGroup>
      {editing ? null : (
        <FieldGroup>
          <ChoiceField
            label={newType.fields}
            value={copyName ? newType.copyFrom(copyName) : newType.startBlank}
            onPress={() => setPicking("copy")}
          />
        </FieldGroup>
      )}
      <FieldGroup>
        <ChoiceField
          label={newType.drawing}
          value={drawingLabel(drawing)}
          onPress={() => setPicking("drawing")}
        />
      </FieldGroup>
      <View style={styles.preview}>
        <TypeTile drawing={drawing} size={48} />
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {drawingLabel(drawing)}
        </HumText>
      </View>
      {editing ? null : (
        <Note tone="neutral" icon="info" body={newType.criticalityNote} />
      )}
      <HumText type="body" color={colors.textMuted}>
        {newType.audit}
      </HumText>
      {picking === "copy" ? (
        <OptionSheet
          title={newType.pickCopy}
          selected={copyFrom}
          options={[
            { id: BLANK, label: newType.startBlank },
            ...copyable.map((type) => ({
              id: type.id,
              label: type.name,
              detail: t("mobile.asset-types.NewTypeSheet.fieldCount", {
                count: type.fields.length,
              }),
              leading: <TypeTile drawing={type.drawing} size={28} />,
            })),
          ]}
          onPick={(id) => {
            setCopyFrom(id);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
      {picking === "drawing" ? (
        <DrawingPicker
          selected={drawing}
          onPick={(id) => {
            setDrawing(id);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </FormSheet>
  );
}

/** SIG-02 drawings in a grid, `No drawing (uses fallback)` first. */
function DrawingPicker({
  selected,
  onPick,
  onClose,
}: {
  selected: string | null;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme, fontScale } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const columns = fontScale >= largeTextScale ? 2 : 3;
  const items = [
    { id: NONE, name: newType.noDrawing },
    ...assetTypeDrawings.map((d) => ({
      id: d.id as string,
      name: drawingName(d.id) ?? d.name,
    })),
  ];
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle={ios ? "pageSheet" : "fullScreen"}
      onRequestClose={onClose}
    >
      <View
        accessibilityViewIsModal
        style={[
          styles.fill,
          {
            backgroundColor: scheme === "dark" ? colors.surface : colors.canvas,
            paddingTop: ios ? spacing.md : topInset,
          },
        ]}
      >
        <View style={styles.bar}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.fill}
          >
            {newType.drawing}
          </HumText>
          <Press label={newType.close} onPress={onClose} style={styles.close}>
            <Icon name="close" color={colors.textPrimary} />
          </Press>
        </View>
        <ScrollView
          contentContainerStyle={[
            styles.grid,
            { paddingBottom: bottomInset + spacing["2xl"] },
          ]}
        >
          {items.map((item) => {
            const id = item.id === NONE ? null : item.id;
            const chosen = id === selected;
            return (
              <Press
                key={item.id}
                label={item.name}
                role="radio"
                state={{ checked: chosen }}
                onPress={() => onPick(id)}
                style={[
                  styles.cell,
                  {
                    width: `${100 / columns - 3}%`,
                    borderColor: chosen ? colors.textPrimary : colors.hairline,
                    borderWidth: chosen ? 2 : StyleSheet.hairlineWidth,
                    backgroundColor:
                      scheme === "dark"
                        ? colors.surfaceElevated
                        : colors.surface,
                  },
                ]}
              >
                <TypeTile drawing={id} size={40} />
                <HumText
                  type="meta"
                  color={colors.textPrimary}
                  style={styles.centre}
                >
                  {item.name}
                </HumText>
              </Press>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  preview: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingBottom: spacing.sm,
  },
  close: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  cell: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
});
