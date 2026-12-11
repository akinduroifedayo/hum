import { t } from "@hum/i18n/web-ui";
import { ListBox } from "react-aria-components";
import {
  ComboBox,
  ComboBoxItem,
  comboBoxListClassName,
  comboBoxPanelClassName,
} from "../../ui/combobox.tsx";
import { Input } from "../../ui/input.tsx";
import { NumberField } from "../../ui/number-field.tsx";
import {
  Select,
  SelectItem,
  selectListClassName,
  selectPanelClassName,
} from "../../ui/select.tsx";
import { Textarea } from "../../ui/textarea.tsx";
import type { GalleryGroup, StateName } from "../parts.ts";

function stateProps(state: StateName) {
  return {
    isDisabled: state === "disabled",
    isInvalid: state === "error",
  };
}

/** Invented hold reasons (Hum's reason picker). */
function ReasonItems({ long = false }: { long?: boolean }) {
  return (
    <>
      <SelectItem id="parts">
        {t("web-ui.gallery.fields.waitingForParts")}
      </SelectItem>
      <SelectItem id="access">
        {t("web-ui.gallery.fields.waitingForAccess")}
      </SelectItem>
      <SelectItem id="shutdown">
        {long
          ? t("web-ui.gallery.fields.waitingForThePlannedShutdown")
          : t("web-ui.gallery.fields.waitingForShutdown")}
      </SelectItem>
      <SelectItem id="vendor">
        {t("web-ui.gallery.fields.waitingForVendor")}
      </SelectItem>
    </>
  );
}

/** People from DESIGN.md's Sample Cast (Hum's people picker). */
function PeopleItems() {
  return (
    <>
      <ComboBoxItem id="dana">
        {t("web-ui.gallery.status.danaReyes")}
      </ComboBoxItem>
      <ComboBoxItem id="marco">
        {t("web-ui.gallery.status.marcoVLez")}
      </ComboBoxItem>
      <ComboBoxItem id="ahmed">
        {t("web-ui.gallery.status.ahmedSiddiqui")}
      </ComboBoxItem>
      <ComboBoxItem id="oluwaseun">
        {t("web-ui.gallery.status.oluwaseunAdeyemiWhitaker")}
      </ComboBoxItem>
    </>
  );
}

export const fields: GalleryGroup<
  "Input" | "Textarea" | "NumberField" | "Select" | "Combobox"
> = {
  Input: {
    states: ["rest", "hover", "focus", "disabled", "error", "long"],
    render: (state) =>
      state === "long" ? (
        <Input
          label={t("web-ui.gallery.fields.assetShownOnTheWork")}
          hint={t("web-ui.gallery.fields.useTheNameOnThe")}
          defaultValue={t("web-ui.gallery.fields.longAssetValue")}
        />
      ) : (
        <Input
          label={t("web-ui.gallery.fields.asset")}
          hint={t("web-ui.gallery.fields.useTheNameOnThe")}
          errorMessage={t("web-ui.gallery.fields.enterTheAssetsName")}
          defaultValue={
            state === "error" ? "" : t("web-ui.gallery.choice.driveMotorM304")
          }
          placeholder={t("web-ui.gallery.choice.driveMotorM304")}
          {...stateProps(state)}
        />
      ),
  },
  Textarea: {
    states: ["rest", "focus", "disabled", "error", "long"],
    render: (state) => (
      <Textarea
        label={
          state === "long"
            ? t("web-ui.gallery.fields.noteForTheNextShift")
            : t("web-ui.gallery.fields.note")
        }
        isOptional
        hint={t("web-ui.gallery.fields.theCrewOnThisWork")}
        errorMessage={t("web-ui.gallery.fields.addANoteBeforeYou")}
        showCount
        maxLength={280}
        defaultValue={
          state === "error"
            ? ""
            : state === "long"
              ? t("web-ui.gallery.fields.replacedTheDriveBeltOn")
              : t("web-ui.gallery.fields.replacedTheDriveBelt")
        }
        {...stateProps(state)}
      />
    ),
  },
  NumberField: {
    states: ["rest", "hover", "focus", "pressed", "disabled", "error"],
    render: (state) => (
      <NumberField
        label={t("web-ui.gallery.fields.quantity")}
        hint={t("web-ui.gallery.fields.drawnFromStores")}
        errorMessage={t("web-ui.gallery.fields.enterANumberFrom1")}
        defaultValue={state === "error" ? 80 : 2}
        minValue={1}
        maxValue={50}
        {...stateProps(state)}
      />
    ),
  },
  Select: {
    states: ["rest", "hover", "focus", "open", "disabled", "error", "long"],
    render: (state) => (
      <div className="proof-state">
        <Select
          label={
            state === "long"
              ? t("web-ui.gallery.fields.reasonTheWorkIsOn")
              : t("web-ui.gallery.fields.holdReason")
          }
          hint={t("web-ui.gallery.fields.theRequesterSeesThis")}
          errorMessage={t("web-ui.gallery.fields.chooseAReason")}
          placeholder={t("web-ui.gallery.fields.chooseAReason2")}
          defaultValue={
            state === "error"
              ? undefined
              : state === "long"
                ? "shutdown"
                : "parts"
          }
          {...stateProps(state)}
        >
          <ReasonItems long={state === "long"} />
        </Select>
        {state === "open" ? (
          // The open list drawn in place: the real one portals to <body>.
          <div className={selectPanelClassName}>
            <ListBox
              aria-label={t("web-ui.gallery.fields.holdReason")}
              selectionMode="single"
              defaultSelectedKeys={["parts"]}
              className={selectListClassName}
            >
              <ReasonItems />
            </ListBox>
          </div>
        ) : null}
      </div>
    ),
  },
  Combobox: {
    states: ["rest", "focus", "open", "disabled", "error", "long"],
    render: (state) => (
      <div className="proof-state">
        <ComboBox
          label={
            state === "long"
              ? t("web-ui.gallery.fields.leadTechnicianForThisWork")
              : t("web-ui.gallery.fields.assignee")
          }
          hint={t("web-ui.gallery.fields.onlyPeopleAtDallasPlant")}
          errorMessage={t("web-ui.gallery.fields.chooseSomeoneFromTheList")}
          placeholder={t("web-ui.gallery.fields.searchPeople")}
          defaultValue={
            state === "error"
              ? undefined
              : state === "long"
                ? "oluwaseun"
                : "dana"
          }
          {...stateProps(state)}
        >
          <PeopleItems />
        </ComboBox>
        {state === "open" ? (
          // The open list drawn in place: the real one portals to <body>.
          <div className={comboBoxPanelClassName}>
            <ListBox
              aria-label={t("web-ui.gallery.fields.assignee")}
              selectionMode="single"
              defaultSelectedKeys={["dana"]}
              className={comboBoxListClassName}
            >
              <PeopleItems />
            </ListBox>
          </div>
        ) : null}
      </div>
    ),
  },
};
