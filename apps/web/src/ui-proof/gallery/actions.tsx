import { t } from "@hum/i18n/web-ui";
import { useState } from "react";
import { Button } from "../../ui/button.tsx";
import { ButtonGroup, ButtonGroupItem } from "../../ui/button-group.tsx";
import { IconButton } from "../../ui/icon-button.tsx";
import type { GalleryGroup, StateName } from "../parts.ts";

const BUTTON_STATES = [
  "rest",
  "hover",
  "focus",
  "pressed",
  "disabled",
  "busy",
  "long",
] as const satisfies readonly StateName[];

function stateProps(state: StateName) {
  return {
    isDisabled: state === "disabled",
    isPending: state === "busy",
  };
}

type Align = "start" | "center" | "end";

/** A toolbar of three toggles, one on, as a filter row uses it. */
function AlignGroup({ state }: { state: StateName }) {
  const [align, setAlign] = useState<Align>("start");
  const items = [
    ["start", t("web-ui.gallery.alignStart")],
    ["center", t("web-ui.gallery.alignCenter")],
    [
      "end",
      state === "long"
        ? t("web-ui.gallery.alignEndLong")
        : t("web-ui.gallery.alignEnd"),
    ],
  ] as const;
  return (
    <ButtonGroup aria-label={t("web-ui.gallery.align")}>
      {items.map(([value, label]) => (
        <ButtonGroupItem
          key={value}
          isSelected={align === value}
          onChange={() => setAlign(value)}
          isDisabled={state === "disabled"}
        >
          {label}
        </ButtonGroupItem>
      ))}
    </ButtonGroup>
  );
}

export const actions: GalleryGroup<"Button" | "IconButton" | "ButtonGroup"> = {
  Button: {
    states: BUTTON_STATES,
    render: (state) => (
      <div className="proof-row">
        <Button {...stateProps(state)}>
          {state === "long"
            ? t("web-ui.gallery.longAction")
            : t("web-ui.gallery.save")}
        </Button>
        <Button variant="secondary" {...stateProps(state)}>
          {t("web-ui.gallery.cancel")}
        </Button>
        <Button variant="ghost" leadingIcon="plus" {...stateProps(state)}>
          {t("web-ui.gallery.add")}
        </Button>
        <Button variant="danger" {...stateProps(state)}>
          {t("web-ui.gallery.delete")}
        </Button>
        <Button size="small" variant="secondary" {...stateProps(state)}>
          {t("web-ui.gallery.undo")}
        </Button>
      </div>
    ),
  },
  IconButton: {
    states: ["rest", "hover", "focus", "pressed", "disabled", "busy"],
    render: (state) => (
      <div className="proof-row">
        <IconButton
          icon="plus"
          aria-label={t("web-ui.gallery.add")}
          {...stateProps(state)}
        />
        <IconButton
          icon="more"
          variant="ghost"
          aria-label={t("web-ui.gallery.more")}
          {...stateProps(state)}
        />
        <IconButton
          icon="close"
          variant="ghost"
          size="small"
          aria-label={t("web-ui.gallery.close")}
          {...stateProps(state)}
        />
      </div>
    ),
  },
  ButtonGroup: {
    states: ["rest", "hover", "focus", "pressed", "disabled", "long"],
    render: (state) => (
      <div className="proof-row">
        <AlignGroup state={state} />
        <ButtonGroup aria-label={t("web-ui.gallery.history")}>
          <ButtonGroupItem
            iconOnly
            leadingIcon="chevron-left"
            aria-label={t("web-ui.gallery.previous")}
            isDisabled={state === "disabled"}
          />
          <ButtonGroupItem
            iconOnly
            leadingIcon="chevron-right"
            aria-label={t("web-ui.gallery.next")}
            isDisabled={state === "disabled"}
          />
        </ButtonGroup>
      </div>
    ),
  },
};
