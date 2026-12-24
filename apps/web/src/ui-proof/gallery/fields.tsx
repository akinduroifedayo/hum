import { t } from "@hum/i18n/web-ui";
import { useState } from "react";
import { Calendar, ListBox } from "react-aria-components";
import { Field } from "../../auth/Field.tsx";
import {
  ComboBox,
  ComboBoxItem,
  comboBoxListClassName,
  comboBoxPanelClassName,
} from "../../ui/combobox.tsx";
import {
  calendarPanelClassName,
  DateField,
  Foot,
  Month,
} from "../../ui/date-field.tsx";
import { dayWords, readDay } from "../../ui/date-value.ts";
import { Input } from "../../ui/input.tsx";
import { NumberField } from "../../ui/number-field.tsx";
import {
  Select,
  SelectItem,
  selectListClassName,
  selectPanelClassName,
} from "../../ui/select.tsx";
import { Textarea } from "../../ui/textarea.tsx";
import { DateTimeField, TimeField } from "../../ui/time-field.tsx";
import type { GalleryGroup, StateName } from "../parts.ts";

function stateProps(state: StateName) {
  return {
    isDisabled: state === "disabled",
    isInvalid: state === "error",
  };
}

/** Invented hold reasons (Hum's reason picker). */
const reasons = (isLong = false) => [
  ["parts", t("web-ui.gallery.fields.waitingForParts")],
  ["access", t("web-ui.gallery.fields.waitingForAccess")],
  [
    "shutdown",
    isLong
      ? t("web-ui.gallery.fields.waitingForThePlannedShutdown")
      : t("web-ui.gallery.fields.waitingForShutdown"),
  ],
  ["vendor", t("web-ui.gallery.fields.waitingForVendor")],
];

function HoldReason({ state }: { state: StateName }) {
  const isLong = state === "long";
  const [value, setValue] = useState(
    state === "error" ? "" : isLong ? "shutdown" : "parts",
  );
  return (
    <div className="proof-state">
      <Field
        label={
          isLong
            ? t("web-ui.gallery.fields.reasonTheWorkIsOn")
            : t("web-ui.gallery.fields.holdReason")
        }
        help={t("web-ui.gallery.fields.theRequesterSeesThis")}
        error={
          state === "error" && !value
            ? t("web-ui.gallery.fields.chooseAReason")
            : null
        }
      >
        {(control) => (
          <Select
            {...control}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={state === "disabled"}
          >
            <option value="" disabled>
              {t("web-ui.gallery.fields.chooseAReason2")}
            </option>
            {reasons(isLong).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {state === "open" ? (
        // The open list drawn in place: the real one portals to <body>.
        <div className={selectPanelClassName}>
          <ListBox
            aria-label={t("web-ui.gallery.fields.holdReason")}
            selectionMode="single"
            defaultSelectedKeys={["parts"]}
            className={selectListClassName}
          >
            {reasons().map(([id, name]) => (
              <SelectItem key={id} id={id}>
                {name}
              </SelectItem>
            ))}
          </ListBox>
        </div>
      ) : null}
    </div>
  );
}

/* Invented days, on fixed dates so a picture of them never changes. */
const TODAY = "2026-08-12";
const [EARLIEST, DUE, NEXT_YEAR] = ["2026-08-10", "2026-08-19", "2027-01-31"];

function DueDate({ state }: { state: StateName }) {
  const [day, setDay] = useState(
    state === "rest" ? "" : state === "error" ? "2026-08-03" : DUE,
  );
  const isLong = state === "long";
  return (
    <div className="proof-state">
      <Field
        label={t("web-ui.gallery.fields.dueDate")}
        help={isLong ? t("web-ui.gallery.fields.dallasTime") : undefined}
        error={
          state === "error" && day && day < EARLIEST
            ? t("web-ui.date.tooEarly", { day: dayWords(EARLIEST, TODAY) })
            : null
        }
      >
        {(control) =>
          isLong ? (
            <DateTimeField
              {...control}
              value={`${NEXT_YEAR}T18:30`}
              onChange={() => {}}
              today={TODAY}
            />
          ) : (
            <DateField
              {...control}
              value={day}
              onChange={(event) => setDay(event.target.value)}
              min={EARLIEST}
              today={TODAY}
              disabled={state === "disabled"}
            />
          )
        }
      </Field>
      {state === "open" ? (
        // The open calendar drawn in place: the real one portals to <body>.
        <div className={calendarPanelClassName}>
          <Calendar
            aria-label={t("web-ui.gallery.fields.dueDate")}
            defaultValue={readDay(DUE)}
            minValue={readDay(EARLIEST)}
            firstDayOfWeek="mon"
          >
            <Month today={TODAY} from={EARLIEST} to={DUE} />
          </Calendar>
          <Foot onToday={() => {}} onClear={() => {}} />
        </div>
      ) : null}
    </div>
  );
}

function ShiftEnd({ state }: { state: StateName }) {
  const [time, setTime] = useState(state === "error" ? "" : "02:00");
  return (
    <Field
      label={t("web-ui.gallery.fields.shiftEnds")}
      error={
        state === "error" && !time
          ? t("web-ui.gallery.fields.enterATime")
          : null
      }
    >
      {(control) => (
        <TimeField
          {...control}
          value={time}
          onChange={(event) => setTime(event.target.value)}
          isNextDay={state === "long"}
          disabled={state === "disabled"}
        />
      )}
    </Field>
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
  | "Input"
  | "Textarea"
  | "NumberField"
  | "Select"
  | "DateField"
  | "TimeField"
  | "Combobox"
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
    states: ["rest", "hover", "focus", "pressed", "disabled", "error", "long"],
    render: (state) =>
      state === "long" ? (
        <NumberField
          label={t("web-ui.gallery.fields.repeatsEvery")}
          unit={t("web-ui.gallery.fields.days")}
          defaultValue={90}
        />
      ) : (
        <NumberField
          label={t("web-ui.gallery.fields.quantity")}
          hint={t("web-ui.gallery.fields.drawnFromStores")}
          errorMessage={t("web-ui.gallery.fields.enterANumberFrom1")}
          defaultValue={state === "error" ? 80 : 2}
          minValue={1}
          maxValue={50}
          hasSteppers
          {...stateProps(state)}
        />
      ),
  },
  Select: {
    states: ["rest", "hover", "focus", "open", "disabled", "error", "long"],
    render: (state) => <HoldReason state={state} />,
  },
  DateField: {
    states: ["rest", "selected", "open", "disabled", "error", "long"],
    render: (state) => <DueDate state={state} />,
  },
  TimeField: {
    states: ["rest", "disabled", "error", "long"],
    render: (state) => <ShiftEnd state={state} />,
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
