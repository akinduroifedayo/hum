import { t as report } from "@hum/i18n/session";
import { t } from "@hum/i18n/web-ui";
import { useState } from "react";
import { type ChartEndSide, ChartEnds } from "../../ui/chart-ends.tsx";
import { Checkbox, CheckboxGroup } from "../../ui/checkbox.tsx";
import { MenuItem } from "../../ui/menu.tsx";
import { Radio, RadioGroup } from "../../ui/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "../../ui/segmented-control.tsx";
import { Switch } from "../../ui/switch.tsx";
import { Tab, TabList, TabPanel, Tabs } from "../../ui/tabs.tsx";
import type { GalleryGroup, StateName } from "../parts.ts";

/** A record header's view switch and a units switch, Details selected. */
function SegmentedDemo({ state }: { state: StateName }) {
  const isDisabled = state === "disabled";
  return (
    <div className="proof-row">
      <SegmentedControl
        aria-label={t("web-ui.gallery.choice.view")}
        defaultSelectedKeys={["details"]}
        isDisabled={isDisabled}
      >
        <SegmentedControlItem id="details">
          {t("web-ui.gallery.choice.details")}
        </SegmentedControlItem>
        <SegmentedControlItem id="activity">
          {state === "long"
            ? t("web-ui.gallery.choice.activityFromEveryShiftThis")
            : t("web-ui.gallery.choice.activity")}
        </SegmentedControlItem>
      </SegmentedControl>
      <SegmentedControl
        aria-label={t("web-ui.gallery.choice.units")}
        defaultSelectedKeys={["metric"]}
        isDisabled={isDisabled}
      >
        <SegmentedControlItem id="us">
          {t("web-ui.gallery.choice.us")}
        </SegmentedControlItem>
        <SegmentedControlItem id="metric">
          {t("web-ui.gallery.choice.metric")}
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}

/** Two ends over a strip of 30 steps, 16px each. */
function ChartEndsDemo({ state }: { state: StateName }) {
  const [at, setAt] = useState({ start: 8, end: 24 });
  const [was, setWas] = useState(at);
  const limits = { start: [0, at.end - 1], end: [at.start + 1, 30] } as const;
  const move = (side: ChartEndSide, to: number) => {
    const [min, max] = limits[side];
    return { ...at, [side]: Math.min(max, Math.max(min, to)) };
  };
  const end = (side: ChartEndSide, name: string) => ({
    name,
    x: 60 + at[side] * 16,
    value: at[side],
    min: limits[side][0],
    max: limits[side][1],
    valueText: String(at[side]),
    tip: String(at[side]),
    menuTitle: name,
    menu: (
      <MenuItem
        id="earlier"
        trailing={{ keys: "←" }}
        onAction={() => {
          const next = move(side, at[side] - 1);
          setAt(next);
          setWas(next);
        }}
      >
        {report("session.work-report.step.day_earlier")}
      </MenuItem>
    ),
  });
  return (
    <div style={{ position: "relative", width: 600, height: 120 }}>
      <ChartEnds
        width={600}
        height={120}
        start={end("start", report("session.work-report.start"))}
        end={end("end", report("session.work-report.end"))}
        isDisabled={state === "disabled"}
        onDrag={(side, x) => setAt(move(side, Math.round((x - 60) / 16)))}
        onDrop={() => setWas(at)}
        onCancel={() => setAt(was)}
        onKey={(side, { key }) => {
          const by = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
          if (by === 0) return false;
          const next = move(side, at[side] + by);
          setAt(next);
          setWas(next);
          return true;
        }}
      />
    </div>
  );
}

function TabsDemo({ state }: { state: StateName }) {
  return (
    <Tabs
      defaultSelectedKey={state === "selected" ? "activity" : "details"}
      isDisabled={state === "disabled"}
    >
      <TabList aria-label={t("web-ui.gallery.choice.driveMotorM304")}>
        <Tab id="details">{t("web-ui.gallery.choice.details")}</Tab>
        <Tab id="activity" count={12}>
          {state === "long"
            ? t("web-ui.gallery.choice.activityAndCommentsFromCrew")
            : t("web-ui.gallery.choice.activity")}
        </Tab>
      </TabList>
      <TabPanel id="details">
        {t("web-ui.gallery.choice.driveMotorM304Line")}
      </TabPanel>
      <TabPanel id="activity">
        {t("web-ui.gallery.choice.12UpdatesSinceMonday")}
      </TabPanel>
    </Tabs>
  );
}

function CheckboxDemo({ state }: { state: StateName }) {
  const isDisabled = state === "disabled";
  const isInvalid = state === "error";
  if (state === "selected") {
    return (
      <div className="proof-row">
        <Checkbox defaultSelected>
          {t("web-ui.gallery.choice.notifyTheRequester")}
        </Checkbox>
        <Checkbox isIndeterminate>
          {t("web-ui.gallery.choice.allShifts")}
        </Checkbox>
      </div>
    );
  }
  return (
    <div className="proof-row">
      <Checkbox
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        errorMessage={t("web-ui.gallery.choice.chooseWhetherTheRequesterHears")}
        hint={
          state === "long"
            ? t("web-ui.gallery.choice.theyGetOneMessageWhen")
            : undefined
        }
      >
        {state === "long"
          ? t("web-ui.gallery.choice.notifyTheRequesterWhenThe")
          : t("web-ui.gallery.choice.notifyTheRequester")}
      </Checkbox>
      <CheckboxGroup
        label={t("web-ui.gallery.choice.shifts")}
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        errorMessage={t("web-ui.gallery.choice.chooseAtLeastOneShift")}
      >
        <Checkbox value="day">{t("web-ui.gallery.choice.dayShift")}</Checkbox>
        <Checkbox value="night">
          {state === "long"
            ? t("web-ui.gallery.choice.nightShiftIncludingTheWeekend")
            : t("web-ui.gallery.status.nightShift")}
        </Checkbox>
      </CheckboxGroup>
    </div>
  );
}

function RadioDemo({ state }: { state: StateName }) {
  return (
    <RadioGroup
      label={t("web-ui.gallery.choice.shift")}
      defaultValue={state === "selected" ? "night" : undefined}
      isDisabled={state === "disabled"}
      isInvalid={state === "error"}
      errorMessage={t("web-ui.gallery.choice.chooseAShift")}
      hint={
        state === "long"
          ? t("web-ui.gallery.choice.humPlansTheWeekAround")
          : undefined
      }
    >
      <Radio value="day">{t("web-ui.gallery.choice.dayShift")}</Radio>
      <Radio value="night">
        {state === "long"
          ? t("web-ui.gallery.choice.nightShiftIncludingTheWeekend")
          : t("web-ui.gallery.status.nightShift")}
      </Radio>
    </RadioGroup>
  );
}

export const choice: GalleryGroup<
  "SegmentedControl" | "Tabs" | "Checkbox" | "Radio" | "Switch" | "ChartEnds"
> = {
  ChartEnds: {
    states: ["rest", "disabled"],
    render: (state) => <ChartEndsDemo state={state} />,
  },
  SegmentedControl: {
    states: ["rest", "hover", "focus", "pressed", "disabled", "long"],
    render: (state) => <SegmentedDemo state={state} />,
  },
  Tabs: {
    states: ["rest", "hover", "focus", "selected", "disabled", "long"],
    render: (state) => <TabsDemo state={state} />,
  },
  Checkbox: {
    states: [
      "rest",
      "hover",
      "focus",
      "pressed",
      "selected",
      "disabled",
      "error",
      "long",
    ],
    render: (state) => <CheckboxDemo state={state} />,
  },
  Radio: {
    states: [
      "rest",
      "hover",
      "focus",
      "pressed",
      "selected",
      "disabled",
      "error",
      "long",
    ],
    render: (state) => <RadioDemo state={state} />,
  },
  Switch: {
    states: [
      "rest",
      "hover",
      "focus",
      "pressed",
      "selected",
      "disabled",
      "long",
    ],
    render: (state) => (
      <div className="proof-row">
        <Switch
          defaultSelected={state === "selected"}
          isDisabled={state === "disabled"}
        >
          {state === "long"
            ? t("web-ui.gallery.choice.notifyTheRequesterWhenThe2")
            : t("web-ui.gallery.choice.notifyTheRequester")}
        </Switch>
        <Switch
          aria-label={t("web-ui.gallery.status.nightShift")}
          defaultSelected
          isDisabled={state === "disabled"}
        />
      </div>
    ),
  },
};
