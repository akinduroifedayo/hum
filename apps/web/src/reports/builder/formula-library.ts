import { t } from "@hum/i18n/web";
import {
  copyReportFormula,
  embedReportFormula,
  MAX_REPORT_NAME,
  type ReportCalculation,
  type ReportFormulaChoice,
  type ReportFormulaDefinition,
  type SavedReportFormula,
  type SaveReportFormula,
} from "@hum/session";
import { useEffect, useMemo } from "react";
import { createReportFormulaApi } from "../../report-formula-api.ts";
import {
  changeExpression,
  type FormulaInputs,
  newCalculation,
} from "./formula-edits.ts";

export type FormulaLibraryApi = ReturnType<typeof createReportFormulaApi>;

type MyFormulas =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | {
      readonly state: "ready";
      readonly formulas: readonly SavedReportFormula[];
    };

export interface FormulaLibraryState {
  readonly mine: MyFormulas;
  readonly saving: boolean;
}

export type FormulaSaved =
  | { readonly ok: true; readonly formula: SavedReportFormula }
  | {
      readonly ok: false;
      readonly why: string;
      /** Hum may have saved it without the answer arriving. */
      readonly unanswered: boolean;
    };

const LOADING: MyFormulas = { state: "loading" };

const isUnanswered = (error: string): boolean =>
  error === "no_connection" || error === "server_error";

function saveProblemText(error: string): string {
  switch (error) {
    case "name_taken":
      return t("web.report-builder.library.problem.nameTaken");
    case "changed":
      return t("web.report-builder.library.problem.changed");
    case "no_connection":
      return t("web.report-builder.library.problem.offline");
    case "server_error":
      return t("web.report-builder.library.problem.failed");
    default:
      return t("web.report-builder.library.problem.refused");
  }
}

export const sameFormula = (
  a: ReportFormulaDefinition,
  b: ReportFormulaDefinition,
): boolean =>
  JSON.stringify(embedReportFormula(a)) ===
  JSON.stringify(embedReportFormula(b));

/** A name for a copy that none of the person's formulas has, short enough to save. */
export function formulaCopyName(
  name: string,
  taken: readonly { readonly name: string }[],
): string {
  const used = new Set(taken.map((each) => each.name.toLowerCase()));
  for (let place = 1; ; place += 1) {
    const words = (of: string) =>
      place === 1
        ? t("web.report-builder.library.copyName", { name: of })
        : t("web.report-builder.library.copyNameAgain", { name: of, place });
    const room = MAX_REPORT_NAME - words("").length;
    const cut = name.slice(0, room).replace(/\p{Cs}$/u, "");
    const copy = words(cut.trim());
    if (!used.has(copy.toLowerCase())) return copy;
  }
}

/** The chosen formula as this chart's own calculation, keeping its comparison. */
export function startCalculation(
  choice: ReportFormulaChoice,
  { comparison }: Pick<ReportCalculation, "comparison">,
  inputs: FormulaInputs,
): ReportCalculation {
  if (choice.origin === "personal")
    return { ...embedReportFormula(choice), comparison };
  const fresh = newCalculation(choice.name);
  return {
    ...fresh,
    comparison,
    formula: {
      ...fresh.formula,
      expression: changeExpression(
        fresh.formula.expression,
        choice.kind,
        inputs,
        "total",
      ),
    },
  };
}

/** The signed-in person's own formulas, as one site's report builder uses them. */
export function createFormulaLibrary(
  site: string,
  api: FormulaLibraryApi,
  newId: () => string = () => crypto.randomUUID(),
) {
  let state: FormulaLibraryState = { mine: LOADING, saving: false };
  let turn = 0;
  const listeners = new Set<() => void>();
  const unanswered = new Map<string, string>();
  const set = (next: Partial<FormulaLibraryState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  async function load(): Promise<void> {
    turn += 1;
    const asked = turn;
    if (state.mine.state !== "ready") set({ mine: LOADING });
    const answer = await api.list(site);
    if (asked !== turn) return;
    if (answer.ok) set({ mine: { state: "ready", formulas: answer.value } });
    else if (state.mine.state !== "ready" || !isUnanswered(answer.error.error))
      set({ mine: { state: "failed" } });
  }

  async function save(
    id: string,
    formula: SaveReportFormula,
  ): Promise<FormulaSaved | null> {
    if (state.saving) return null;
    set({ saving: true });
    const answer = await api.save(site, id, formula);
    if (!answer.ok) {
      const { error } = answer.error;
      const lost = isUnanswered(error);
      set({ saving: false });
      if (!lost) void load();
      return { ok: false, why: saveProblemText(error), unanswered: lost };
    }
    const { value } = answer;
    const { mine } = state;
    set({
      saving: false,
      mine:
        mine.state === "ready"
          ? {
              state: "ready",
              formulas: [
                ...mine.formulas.filter((each) => each.id !== value.id),
                value,
              ],
            }
          : mine,
    });
    void load();
    return { ok: true, formula: value };
  }

  async function create(
    from: ReportFormulaDefinition,
    name: string = from.name,
  ): Promise<FormulaSaved | null> {
    const formula = copyReportFormula(from, name);
    const key = JSON.stringify(formula);
    const id = unanswered.get(key) ?? newId();
    unanswered.set(key, id);
    const saved = await save(id, formula);
    if (saved && (saved.ok || !saved.unanswered)) unanswered.delete(key);
    return saved;
  }

  return {
    current: (): FormulaLibraryState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    create,
    copy: (from: SavedReportFormula): Promise<FormulaSaved | null> =>
      create(
        from,
        formulaCopyName(
          from.name,
          state.mine.state === "ready" ? state.mine.formulas : [from],
        ),
      ),
    update: (
      { id, revision }: Pick<SavedReportFormula, "id" | "revision">,
      to: ReportFormulaDefinition,
    ): Promise<FormulaSaved | null> =>
      save(id, { ...embedReportFormula(to), revision }),
  };
}

export type FormulaLibrary = ReturnType<typeof createFormulaLibrary>;

export function useFormulaLibrary(site: string): FormulaLibrary {
  const library = useMemo(
    () => createFormulaLibrary(site, createReportFormulaApi()),
    [site],
  );
  useEffect(() => {
    void library.load();
  }, [library]);
  return library;
}
