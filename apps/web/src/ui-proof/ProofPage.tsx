import { t } from "@hum/i18n/web-ui";
import { useEffect, useState } from "react";
import { OpenChoices } from "./choices.tsx";
import { gallery } from "./gallery.ts";
import { MotionClips } from "./motion-clips.tsx";
import { FORCED } from "./parts.ts";
import { StockPairs } from "./picks.tsx";
import { DialogChecks, ProofSection, SideBySide } from "./sections.tsx";

type Theme = "light" | "dark";

/**
 * The parts proof page (#881). Every copied part in each state it has, in
 * Hum's skin, with switches for light and dark and for reduced motion.
 * Both switches set an attribute on `<html>`, so parts React Aria portals to
 * the end of `<body>` (menus, dialogs, toasts) follow them too.
 */
export function ProofPage() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  const [reduce, setReduce] = useState(
    () => document.documentElement.dataset.motion === "reduce",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (reduce) document.documentElement.dataset.motion = "reduce";
    else delete document.documentElement.dataset.motion;
  }, [reduce]);

  return (
    <main className="proof">
      <div className="proof-bar">
        <h1 className="hum-type-title-page">{t("web-ui.ProofPage.title")}</h1>
        <fieldset className="hum-segmented">
          <legend className="proof-sr">{t("web-ui.ProofPage.theme")}</legend>
          {(["light", "dark"] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="proof-theme"
                value={value}
                checked={theme === value}
                onChange={() => setTheme(value)}
              />
              {value === "light"
                ? t("web-ui.ProofPage.light")
                : t("web-ui.ProofPage.dark")}
            </label>
          ))}
        </fieldset>
        <label className="proof-toggle">
          <input
            type="checkbox"
            checked={reduce}
            onChange={(e) => setReduce(e.currentTarget.checked)}
          />
          {t("web-ui.ProofPage.reduceMotion")}
        </label>
      </div>

      <section className="proof-section" aria-labelledby="proof-gallery">
        <h2 id="proof-gallery" className="hum-type-title-section">
          {t("web-ui.ProofPage.gallery")}
        </h2>
        <p className="proof-note">{t("web-ui.ProofPage.galleryNote")}</p>
        {gallery.map((entry) => (
          <article
            key={entry.part}
            className="proof-part"
            id={`part-${entry.part}`}
            data-part={entry.part}
          >
            <h3 className="hum-type-row-title">{entry.part}</h3>
            <div className="proof-states">
              {entry.states.map((state) => (
                <div
                  key={state}
                  className="proof-state"
                  data-state={state}
                  data-force={FORCED.has(state) ? state : undefined}
                >
                  <span>{state}</span>
                  {entry.render(state)}
                </div>
              ))}
            </div>
          </article>
        ))}
      </section>

      <SideBySide />
      <DialogChecks />
      <StockPairs />
      <OpenChoices />
      <ProofSection
        id="proof-motion"
        title={t("web-ui.ProofPage.motionProposals")}
        note={t("web-ui.ProofPage.motionProposalsNote")}
      >
        <MotionClips />
      </ProofSection>
    </main>
  );
}
