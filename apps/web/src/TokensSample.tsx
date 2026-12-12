import { t } from "@hum/i18n/web";
import type { ButtonState, ButtonVariant, InputState } from "@hum/tokens";
import { useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { onChoice } from "./segments.ts";
import { buildSample, buttonLabels } from "./tokens-sample.ts";

const sample = buildSample();

const sheet = {
  background: "var(--bg-sheet)",
  borderRadius: "var(--radius-sheet)",
  boxShadow: "var(--shadow-sheet)",
  padding: "var(--space-lg)",
  display: "grid",
  gap: "var(--space-md)",
} as const;

const grid = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
  gap: "var(--space-sm)",
} as const;

function Swatch({ cssVar, label }: { cssVar: string; label: string }) {
  return (
    <div
      style={{ display: "flex", gap: "var(--space-sm)", alignItems: "center" }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 28,
          height: 28,
          flexShrink: 0,
          borderRadius: "var(--radius-sm)",
          background: `var(${cssVar})`,
          border: "1px solid var(--border-hairline)",
        }}
      />
      <span style={{ display: "grid" }}>
        <span className="hum-type-telemetry" style={{ fontSize: 12 }}>
          {cssVar}
        </span>
        <span className="hum-type-meta">{label}</span>
      </span>
    </div>
  );
}

function SampleButton({
  variant,
  state,
}: {
  variant: ButtonVariant;
  state: ButtonState;
}) {
  const forced =
    state === "hover" || state === "focus-visible" || state === "active"
      ? ` is-${state}`
      : "";
  return (
    <div
      style={{
        display: "grid",
        gap: "var(--space-unit)",
        justifyItems: "start",
      }}
    >
      <button
        type="button"
        className={`hum-btn hum-btn--${variant}${forced}`}
        disabled={state === "disabled"}
        aria-busy={state === "loading" ? true : undefined}
      >
        {state === "loading" ? (
          <span className="hum-spinner" aria-hidden="true" />
        ) : null}
        {state === "loading"
          ? t("web.TokensSample.SampleButton")
          : buttonLabels[variant]}
      </button>
      <span className="hum-type-meta">{state}</span>
    </div>
  );
}

function SampleInput({ state }: { state: InputState }) {
  const id = `sample-input-${state}`;
  return (
    <div className="hum-field">
      <label className="hum-type-meta" htmlFor={id}>
        {t("web.TokensSample.SampleInput", { state })}
      </label>
      <input
        id={id}
        className={`hum-input${state === "focus-visible" ? " is-focus-visible" : ""}`}
        defaultValue={
          state === "error" ? "-14" : state === "default" ? "" : "14,280"
        }
        placeholder={t("web.TokensSample.SampleInput.placeholder")}
        disabled={state === "disabled"}
        aria-invalid={state === "error" ? true : undefined}
        aria-describedby={state === "error" ? `${id}-error` : undefined}
      />
      {state === "error" ? (
        <span id={`${id}-error`} className="hum-type-meta hum-field-error">
          {t("web.TokensSample.SampleInput.2")}
        </span>
      ) : null}
    </div>
  );
}

/** Every token and core primitive state, for checking web against the phone. */
export function TokensSample() {
  const [tab, setTab] = useState<"details" | "activity">("details");
  const tabs = [
    { id: "details", label: t("web.TokensSample.TokensSample.10") },
    { id: "activity", label: t("web.TokensSample.TokensSample.11") },
  ] as const;

  return (
    <main
      style={{
        maxWidth: 1080,
        margin: "0 auto",
        padding: "var(--space-3xl) var(--space-lg)",
        display: "grid",
        gap: "var(--space-2xl)",
      }}
    >
      <header style={{ display: "grid", gap: "var(--space-unit)" }}>
        <h1 className="hum-type-title-page">
          {t("web.TokensSample.TokensSample")}
        </h1>
        <p className="hum-type-body" style={{ color: "var(--text-secondary)" }}>
          {t("web.TokensSample.TokensSample.2")}
        </p>
      </header>

      <section style={sheet} aria-labelledby="semantic">
        <h2 id="semantic" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.3")}
        </h2>
        <div style={grid}>
          {sample.colors.map((c) => (
            <Swatch key={c.name} cssVar={c.cssVar} label={c.name} />
          ))}
        </div>
      </section>

      <section style={sheet} aria-labelledby="primitives">
        <h2 id="primitives" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.4")}
        </h2>
        <div style={grid}>
          {sample.primitives.map((c) => (
            <Swatch key={c.name} cssVar={c.cssVar} label={c.value} />
          ))}
        </div>
      </section>

      <section style={sheet} aria-labelledby="type">
        <h2 id="type" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.5")}
        </h2>
        {sample.type.map((t) => (
          <div key={t.role} style={{ display: "grid", gap: 2 }}>
            <span className="hum-type-meta">{t.role}</span>
            <p className={`hum-type-${t.role}`}>{t.text}</p>
          </div>
        ))}
      </section>

      <section style={sheet} aria-labelledby="shape">
        <h2 id="shape" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.6")}
        </h2>
        <div
          style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-lg)" }}
        >
          {sample.radii.map((r) => (
            <div
              key={r.name}
              style={{
                display: "grid",
                gap: "var(--space-unit)",
                justifyItems: "center",
              }}
            >
              <span
                style={{
                  width: 48,
                  height: 48,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: `var(${r.cssVar})`,
                }}
              />
              <span className="hum-type-meta">
                {t("web.TokensSample.TokensSample.7", {
                  name: r.name,
                  px: r.px,
                })}
              </span>
            </div>
          ))}
        </div>
        <div style={{ display: "grid", gap: "var(--space-sm)" }}>
          {sample.spacing.map((s) => (
            <div
              key={s.name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-md)",
              }}
            >
              <span className="hum-type-meta" style={{ width: 72 }}>
                {t("web.TokensSample.TokensSample.7", {
                  name: s.name,
                  px: s.px,
                })}
              </span>
              <span
                style={{
                  width: `var(${s.cssVar})`,
                  height: 12,
                  background: "var(--signal-focus)",
                }}
              />
            </div>
          ))}
        </div>
      </section>

      <section style={sheet} aria-labelledby="buttons">
        <h2 id="buttons" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.8")}
        </h2>
        {sample.buttons.map((b) => (
          <div
            key={b.variant}
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "var(--space-lg)",
            }}
          >
            {b.states.map((s) => (
              <SampleButton key={s} variant={b.variant} state={s} />
            ))}
          </div>
        ))}
      </section>

      <section style={sheet} aria-labelledby="inputs">
        <h2 id="inputs" className="hum-type-title-section">
          {t("web.TokensSample.TokensSample.9")}
        </h2>
        <div style={grid}>
          {sample.inputs.map((s) => (
            <SampleInput key={s} state={s} />
          ))}
        </div>
        <SegmentedControl
          aria-label={t("web.TokensSample.TokensSample.aria-label")}
          selectedKeys={[tab]}
          onSelectionChange={onChoice<typeof tab>(setTab)}
        >
          {tabs.map(({ id, label }) => (
            <SegmentedControlItem key={id} id={id}>
              {label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </section>
    </main>
  );
}
