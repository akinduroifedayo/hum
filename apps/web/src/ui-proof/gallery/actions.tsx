import { t } from "@hum/i18n/web-ui";
import { Button } from "../../ui/button.tsx";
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

export const actions: GalleryGroup<"Button" | "IconButton"> = {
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
};
