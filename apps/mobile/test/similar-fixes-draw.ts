import { t } from "@hum/i18n/mobile";
import { requestsCopy } from "../src/requests/copy.ts";
import { codeOf } from "../src/work-orders/model.ts";
import * as fixesModel from "../src/work-orders/similar-fixes.ts";
import * as model from "../src/work-orders/similar-summary.ts";

/** What `mount` needs to draw the shipped row and list of similar past fixes. */
export const similarStandIns = {
  ...fixesModel,
  ...model,
  codeOf,
  t,
  requestsCopy,
  FactBox: "Press",
  Lane: "Icon",
  Layer: "View",
  useBack: () => {},
  useArrivalFocus: () => ({ title: null }),
  Screen: "View",
  SheetScrollView: "View",
  SheetHeader: "View",
  StepButton: "Press",
  StepBones: "View",
  useBottomInset: () => 0,
};

export const similarSources = [
  "../test/similar-fixes-probe.tsx",
  "work-orders/SimilarFixes.tsx",
  "requests/AiMark.tsx",
  "pms/drafts/ui.tsx",
];
