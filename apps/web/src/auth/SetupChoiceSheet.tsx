import { t } from "@hum/i18n/web";
import { useEffect, useId, useRef } from "react";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { authCopy } from "../auth-copy.ts";
import type { AuthEvent, SetupChoiceScreen } from "../auth-model.ts";
import { restoreNote } from "../restore-model.ts";
import { Primary, SheetNote } from "./Field.tsx";

/** First run on the web opens here: an empty Hum, or one from an export (#1487). */
export function SetupChoiceSheet({
  screen,
  online,
  dispatch,
}: {
  screen: SetupChoiceScreen;
  online: boolean;
  dispatch: (event: AuthEvent) => void;
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const note =
    screen.choice === "restore"
      ? restoreNote(null, online, t("web.restore.offline"))
      : null;
  const card = (
    value: SetupChoiceScreen["choice"],
    name: string,
    help: string,
  ) => (
    <RadioChoice value={value} className="restore-card">
      {({ isSelected, isFocusVisible }) => (
        <>
          <RadioDot selected={isSelected} focusVisible={isFocusVisible} />
          <span className="hum-choice-text">
            <span className="restore-name">{name}</span>
            <span className="hum-field-help">{help}</span>
          </span>
        </>
      )}
    </RadioChoice>
  );
  return (
    <section className="auth-sheet is-wide" aria-labelledby={titleId}>
      <header className="auth-head">
        <h1
          ref={title}
          id={titleId}
          className="hum-type-title-page restore-title"
          tabIndex={-1}
        >
          {t("web.restore.choice.title")}
        </h1>
        <p className="hum-type-body auth-help">
          {t("web.restore.choice.intro")}
        </p>
      </header>
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note) dispatch({ type: "setup_choice_made" });
        }}
      >
        {note ? <SheetNote tone="neutral" {...note} /> : null}
        <RadioGroup
          aria-labelledby={titleId}
          value={screen.choice}
          onChange={(choice) =>
            dispatch({
              type: "setup_choice_picked",
              choice: choice === "restore" ? "restore" : "fresh",
            })
          }
          optionsClassName="restore-cards"
        >
          {card(
            "fresh",
            t("web.restore.choice.fresh"),
            t("web.restore.choice.freshHelp"),
          )}
          {card(
            "restore",
            t("web.restore.choice.restore"),
            t("web.restore.choice.restoreHelp"),
          )}
        </RadioGroup>
        <Primary
          busy={false}
          disabled={note !== null}
          label={authCopy.continue}
          busyLabel={authCopy.continue}
        />
      </form>
    </section>
  );
}
