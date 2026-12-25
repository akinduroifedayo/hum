import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { fieldForm, typePage } from "../src/asset-types/copy.ts";
import { newDeviceId } from "../src/auth/device-id.ts";
import * as fieldLook from "../src/auth/look.ts";
import * as purchaseLook from "../src/parts/purchase-look.ts";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import { filterOptions } from "../src/shell/filter-options.ts";
import { rowMark, screenMargin, touchTarget } from "../src/shell/layout.ts";
import * as states from "../src/shell/states-model.ts";
import * as siteCopy from "../src/sites/copy.ts";
import { unbroken } from "../src/work-orders/model.ts";
import { type Look, stage } from "./draw-part.ts";
import { type Drawn, h } from "./render-bar.ts";

// Draws the purchase screens from their shipped source, with the shared parts
// drawn too. `heard` in phone-requests-1358-draw.ts reads what comes out.

const more = [
  "shell/window.tsx",
  "parts/PurchaseOrderNotice.tsx",
  "parts/PhoneAllocatedOrder.tsx",
  "parts/PhoneDeliveryResolution.tsx",
  "parts/PhoneServiceVendorDate.tsx",
  "parts/PhoneOrderActivity.tsx",
  "parts/PhoneDispatchEntry.tsx",
  "parts/PhonePurchaseReceiving.tsx",
  "parts/PhoneAllocatedReceiving.tsx",
  "parts/PhonePurchaseAllocations.tsx",
  "parts/PurchaseDraftScreen.tsx",
  "parts/PurchaseParts.tsx",
  "parts/PurchasePage.tsx",
  "parts/PurchaseList.tsx",
  "parts/PurchaseRecord.tsx",
  "parts/PurchaseReceiptPicker.tsx",
  "work-orders/blocks.tsx",
  "shell/action-button.tsx",
  "parts/purchase-code.tsx",
  "asset-types/ui.tsx",
  "auth/ui.tsx",
  "shell/pinned-bar.tsx",
  "shell/states.tsx",
  "sites/ui.tsx",
  "shell/SiteSheet.tsx",
  "locations/LocationRow.tsx",
];

/** What a person types in: its lines, or its placeholder. */
function TextInput(props: Record<string, unknown>) {
  const value = String(props.value ?? "");
  return h("View", {
    accessible: true,
    accessibilityLabel: `${props.accessibilityLabel} = ${
      value || `(${props.placeholder ?? ""})`
    }${props.editable === false ? " dimmed" : ""}`,
    style: props.style,
    children: h("View", { style: { height: 22 } }),
  });
}

function ScrollView({
  contentContainerStyle: style,
  children,
  ...props
}: Record<string, unknown>) {
  return h("View", { ...props, children: h("View", { style, children }) });
}

type El = { type: unknown; props: { children?: unknown } };
/** What stands inside a control: its lines, parted by " · ". */
const wordsIn = (el: unknown): string => {
  if (Array.isArray(el)) return el.map(wordsIn).join("");
  if (typeof el === "string" || typeof el === "number") return String(el);
  if (!el || typeof el !== "object" || !("props" in el)) return "";
  const { type, props } = el as El;
  return type === "View"
    ? [props.children].flat(9).map(wordsIn).filter(Boolean).join(" · ")
    : wordsIn(props.children);
};
/** A control with no label of its own is called by the words in it. */
const Pressable = (props: Record<string, unknown>) =>
  h("Pressable", {
    ...props,
    accessibilityLabel:
      props.accessibilityLabel ??
      wordsIn({ type: "View", props: { children: props.children } }),
    state: props.accessibilityState,
  });

/** A day a person picks: what it is, and a way to take it off. */
const DateField = (props: Record<string, unknown>) => [
  h(TextInput, {
    accessibilityLabel: props.label,
    value: props.value,
    placeholder: props.empty,
    editable: !props.disabled,
  }),
];

/** The parts of a page it was moved to, newest last. */
export const wentTo: string[] = [];
export const pageScroll = { current: null };
const useProblemFocus = () => ({
  scroll: pageScroll,
  choice: (part: string) => `at ${part}`,
  focus: (part: string) => void wentTo.push(part),
});

type Choice = { text: string; onPress?: () => void };
/** What a page asked before it closed, newest last. */
export const asked: { title: string; choices: Choice[] }[] = [];

const passes = ({ children }: { children?: unknown }) => children ?? null;

/** `BusyForm`: what it holds is locked, and only that. */
let locked = false;
const setLock = (value: boolean) =>
  function Lock() {
    locked = value;
    return null;
  };
const lock = setLock(true);
const unlock = setLock(false);
const BusyForm = ({ value, children }: { value: boolean; children: unknown }) =>
  h("Fragment", { children: [h(value ? lock : unlock), children, h(unlock)] });

const base = {
  ...session,
  ...fieldLook,
  ...purchaseLook,
  ...states,
  ...siteCopy,
  t,
  w: session.purchaseCopy,
  words: { ...session.directPurchaseCopy, ...session.purchaseExceptionCopy },
  direct: session.directPurchaseCopy,
  unbroken,
  rowMark,
  screenMargin,
  touchTarget,
  newDeviceId,
  AbortController,
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  usePhoneComments: (thread: unknown) => (thread ? { views: [] } : null),
  usePhoneCommentControls: () => ({}),
  PhoneCommentRow: () => h("HumText", { type: "body", children: "(comment)" }),
  PhoneCommentComposer: () =>
    h("HumText", { type: "body", children: "(write a comment)" }),
  BusyForm,
  useFormLook: () => fieldLook.formLook(locked),
  RevealField: "reveal",
  TextScaleOverride: "scale",
  useContext: (context: string | { current: unknown } | undefined) =>
    context === "reveal"
      ? () => {}
      : context === "scale"
        ? undefined
        : (typeof context === "object" && context.current) || {},
  BarScope: { Provider: passes },
  Alert: {
    alert: (title: string, _: string, choices: Choice[]) =>
      asked.push({ title, choices }),
  },
  Keyboard: {
    dismiss: () => {},
    isVisible: () => false,
    addListener: () => ({ remove: () => {} }),
  },
  useBottomInset: () => 34,
  useBack: () => {},
  useProblemFocus,
  useKeyboardShown: () => false,
  sheetDrafts,
  filterOptions,
  fieldForm,
  typePage,
  TextInput,
  DateField,
  Pressable,
  ScrollView,
  Modal: ({ visible = true, children }: Record<string, unknown>) =>
    visible ? children : null,
  ShellProvider: passes,
  KeyboardRoom: passes,
  KeyboardAvoidingView: "View",
  SafeAreaProvider: passes,
  SafeAreaView: "View",
  DetentSheet: passes,
  SheetInsets: passes,
  SheetScrollView: ScrollView,
  AndroidModalFrame: passes,
  useMotion: () => ({ reduced: true }),
};

export const at = (
  file: string,
  name: string,
  look: Look = {},
): ((props: Record<string, unknown>) => Drawn) =>
  stage(`parts/${file}`, name, {
    ...look,
    more: more.filter((other) => other !== `parts/${file}`),
    extra: { ...base, ...look.extra },
  });
