import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  type AssetTypeCommand,
  type AssetTypeDetail,
  assetTypeDrawings,
  drawingName,
} from "@hum/session";
import { assetPicture, iconSize, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { TypeIconSvg } from "../assets/picture";
import { ChoiceField, Field, FieldGroup, Note } from "../auth/ui";
import { useProblemFocus } from "../pms/problem-focus";
import { choiceLook } from "../primitives.ts";
import { useBottomInset, useTopInset } from "../shell/frame";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { SheetHeader } from "../sites/ui";
import type { AssetTypesApi } from "./api.ts";
import { newType, saveError, typePage } from "./copy.ts";
import { refusal, typeNameError } from "./form.ts";
import { copyableTypes } from "./list.ts";
import type { Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote, OptionSheet } from "./ui";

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
      run: (command: AssetTypeCommand) => Promise<Outcome>;
      online: boolean;
      onDone: () => void;
      onClose: () => void;
    };

/** New asset type (name, extra fields to copy, line drawing), or Edit type. */
export function NewTypeSheet(props: Props) {
  const { colors } = useShell();
  const editing = props.editing;
  const online = props.online;
  const startName = props.editing ? props.editing.name : props.startName;
  const startDrawing = editing?.drawing ?? null;
  const [name, setName] = useState(startName);
  const [drawing, setDrawing] = useState<string | null>(startDrawing);
  const [copyFrom, setCopyFrom] = useState<string>(BLANK);
  const [nameError, setNameError] = useState<string | undefined>();
  const [failed, setFailed] = useState<string | null>(null);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<"copy" | "drawing" | null>(null);
  const wrong = useProblemFocus<"name">();
  const copyable = copyableTypes(props.types);
  const copyName = copyable.find((t) => t.id === copyFrom)?.name;

  const draft = { name, drawing, copyFrom };
  const { changed, sent, setSent } = useSentDraft(draft);
  const leaveForm = useLeaveForm(
    !saving && changed,
    editing?.name ?? sent?.name ?? null,
  );
  const close = () => leaveForm(props.onClose);

  const refuseName = (text: string) => {
    setNameError(text);
    wrong.focus("name");
  };

  const save = () => {
    const problem = typeNameError(name);
    setNameError(problem);
    if (problem) return refuseName(problem);
    if (!props.editing && !online) return props.onUnreachable();
    setSaving(true);
    setFailed(null);
    if (props.editing) {
      props
        .run({ kind: "edit-type", name: name.trim(), drawing })
        .then((outcome) => {
          setSaving(false);
          if (outcome.kind === "ok") return props.onDone();
          if (outcome.kind === "unreachable") {
            setSent(draft);
            return setFailed(saveError.noConnection);
          }
          const r = outcome.refusal;
          if (r.kind === "field" && r.field === "name") refuseName(r.text);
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
        if (answer.kind === "unreachable") {
          setSent(draft);
          return create.onUnreachable();
        }
        const r = refusal(answer.error);
        if (r.kind === "lost") create.onLost(r.error);
        else if (r.kind === "field" && r.field === "name") refuseName(r.text);
        else setFailed(r.text);
      });
  };

  return (
    <FormSheet
      title={editing ? newType.editTitle : newType.title}
      confirm={{
        label: editing ? newType.save : newType.create,
        disabled: name.trim() === "" || !online,
        busy: saving,
        onPress: save,
      }}
      onClose={close}
      scroll={wrong.scroll}
    >
      {!online ? (
        <OfflineFormNote />
      ) : failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : null}
      <FieldGroup>
        <Field
          ref={wrong.input("name")}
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
        <TypeIconSvg
          drawing={drawing}
          size={assetPicture.native.header.icon}
          color={colors.focus}
        />
        <HumText type="body" color={colors.textSecondary} style={styles.fill}>
          {drawingLabel(drawing)}
        </HumText>
      </View>
      {editing ? null : (
        <Note tone="neutral" icon="info" body={newType.criticalityNote} />
      )}
      <HumText type="body" color={colors.textSecondary}>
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
              leading: (
                <TypeIconSvg
                  drawing={type.drawing}
                  size={iconSize.prominent}
                  color={colors.focus}
                />
              ),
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
  const { colors, platform, scheme, fontScale, reduceMotion } = useShell();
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
      animationType={reduceMotion ? "fade" : "slide"}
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
        {/* The shared sheet header (#655): title and Cancel on iOS, the
            full-screen dialog's leading × on Android. */}
        <SheetHeader
          title={newType.drawing}
          cancel={typePage.cancel}
          close={newType.close}
          fullScreen
          style={styles.bar}
          onClose={onClose}
        />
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
                  { width: `${100 / columns - 3}%` },
                  choiceLook(colors, chosen, { x: spacing.sm, y: spacing.md }),
                ]}
              >
                <TypeIconSvg
                  drawing={id}
                  size={assetPicture.native.header.icon}
                  color={colors.focus}
                />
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
  bar: { paddingHorizontal: spacing.lg },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  cell: {
    alignItems: "center",
    gap: spacing.sm,
  },
});
