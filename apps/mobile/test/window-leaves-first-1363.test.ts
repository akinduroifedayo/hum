import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  commentMentionQuery,
  commentProblem,
  purchaseCopy,
  purchaseExceptionCopy,
  receivingCopy,
  trimCommentDraft,
} from "@hum/session";
import ts from "typescript";
import { typePage } from "../src/asset-types/copy.ts";
import { labelCopy } from "../src/labels/copy.ts";
import { sheetDrafts } from "../src/shell/detent-sheet.ts";
import type { WindowHandle } from "../src/shell/window-leave.ts";
import { type Look, platforms, stage } from "./draw-part.ts";
import { at } from "./phone-parts-1356-draw.ts";
import {
  as,
  audit,
  filter,
  never,
  type Show,
  SITE,
  service,
} from "./phone-parts-1356-samples.ts";
import {
  onNotice,
  shipment,
  transferClient,
} from "./phone-parts-1356-samples-moves.ts";
import { at as purchaseAt } from "./phone-purchases-1357-draw.ts";
import {
  catalogue,
  line,
  list,
  notice,
  press,
  ready,
  receiving,
  settle,
  splitOrder,
  type as write,
} from "./phone-purchases-1357-samples.ts";
import { heard, tap } from "./phone-requests-1358-draw.ts";
import { asShipped, h } from "./render-bar.ts";

// #1363, point 14: a window opened from the app's root never came up on an
// iPhone while another window was over the root: a printed label from a part,
// a purchase from a work order, a pressed notification from a purchase or a
// transfer. The window that is up now leaves first, or holds the next one.

type Props = Record<string, unknown>;
/** React Native's window: an iPhone says when one that was put away is gone. */
function windows() {
  let last: Props = {};
  return {
    Modal: (props: Props) => {
      last = props;
      return h("View", props.visible === false ? {} : props);
    },
    isUp: () => last.visible !== false,
    /** A swipe down on an iPhone, or Android's own Back. */
    back: () => (last.onRequestClose as () => void)(),
    gone() {
      assert.equal(last.visible, false, "the window is still up");
      (last.onDismiss as () => void)();
    },
  };
}

/** The app's own window, over a stand-in for React Native's. */
const realWindow = (systemWindows = new Set<symbol>()) => ({
  Modal: asShipped,
  NativeModal: ({ visible = true, children }: Props) =>
    visible ? children : null,
  windowsOver: new Map(),
  systemWindows,
  initialWindowMetrics: null,
  SafeAreaProvider: ({ children }: Props) => children,
});

/** A part, opened from an asset's spare parts. */
function partOn(platform: (typeof platforms)[number], prints = true) {
  const did: string[] = [];
  const { gone, isUp, Modal } = windows();
  const screen = at(
    "PartRecordView",
    "PartRecordModal",
    {
      visible: true,
      siteId: SITE,
      siteName: "Riverside plant",
      session: as("Storekeeper"),
      api: service(),
      online: true,
      initialPart: filter,
      auditAccess: audit,
      backLabel: "Asset",
      onClose: () => did.push("closed"),
      onPrintLabel: prints
        ? ([label]: { name: string }[]) =>
            did.push(`the label of ${label?.name}`)
        : undefined,
      onSignedOut: () => {},
    },
    { platform, extra: { Modal } },
  );
  return { did, gone, isUp, screen };
}
async function labelOn(platform: (typeof platforms)[number]) {
  const part = partOn(platform);
  tap(await part.screen.show(), "QR label");
  part.screen.now();
  return part;
}

describe("a label printed from a part", () => {
  it("opens on an iPhone once the part's window has gone", async () => {
    const { did, gone, isUp, screen } = await labelOn("ios");
    assert.equal(isUp(), false);
    assert.deepEqual(did, []);
    gone();
    assert.deepEqual(did, ["closed", "the label of Oil filter"]);
    // The asset's parts keep it, to open the next part in.
    screen.now();
    assert.equal(isUp(), true);
  });

  it("opens over the part on Android", async () => {
    const { did, isUp } = await labelOn("android");
    assert.equal(isUp(), true);
    assert.deepEqual(did, ["the label of Oil filter"]);
  });
});

const windowOf = () => ({ current: null as WindowHandle | null });
/** The parts screen that `show` draws, kept there. */
const kept = async (show: Show, look: Look) => {
  let screen: ReturnType<typeof at> | undefined;
  await show((...how) => {
    screen = at(...how);
    return screen;
  }, look);
  assert.ok(screen);
  return screen;
};
/** Asks a window to leave for what a notification opens. */
const leaveFor = (over: { current: WindowHandle | null }, did: string[]) => {
  assert.ok(over.current);
  return over.current.dismiss(() => did.push("the notification opens"));
};

it("a part offers no label where none can be printed", async () => {
  for (const platform of platforms) {
    const drawn = heard(await partOn(platform, false).screen.show());
    assert.ok(drawn.includes("# Oil filter"), drawn.join(" | "));
    assert.ok(!drawn.includes("[QR label]"), platform);
  }
});

describe("a window that a pressed notification finds open", () => {
  for (const platform of platforms) {
    const leaves = (
      did: string[],
      { isUp, gone }: ReturnType<typeof windows>,
    ) => {
      if (platform === "ios") {
        assert.equal(isUp(), false);
        assert.deepEqual(did, []);
        gone();
      }
      assert.deepEqual(did, ["closed", "the notification opens"]);
    };

    it(`${platform}: a purchase leaves first`, async () => {
      const did: string[] = [];
      const over = windowOf();
      const native = windows();
      const shown = notice(
        list(),
        null,
        { ref: over, onClose: () => did.push("closed") },
        { Modal: native.Modal },
      )(platform);
      await settle(shown);
      assert.equal(leaveFor(over, did), true);
      shown.show();
      leaves(did, native);
    });

    it(`${platform}: a purchase stays while nobody knows if its delivery was saved`, async () => {
      const did: string[] = [];
      const over = windowOf();
      const native = windows();
      const order = splitOrder(
        { status: "dispatched" },
        { lines: [line({ receiving: receiving({ history: [], due: 12 }) })] },
      );
      let sent = false;
      const shown = notice(
        {
          allocatedOrder: () =>
            ready(
              sent ? { kind: "unreachable" } : { kind: "ok", value: order },
            ),
          receiveAllocated: () => {
            sent = true;
            return ready({ kind: "unreachable" });
          },
        },
        { kind: "allocation", id: "split-1" },
        { ref: over, onClose: () => did.push("closed") },
        { Modal: native.Modal },
      )(platform);
      await settle(shown);
      for (const step of [
        press(receivingCopy.open),
        write(receivingCopy.packs, "2"),
        press(receivingCopy.review),
        press(receivingCopy.record),
      ]) {
        step(shown);
        await settle(shown);
      }
      assert.ok(heard(shown.drawn).includes(receivingCopy.unconfirmed));
      assert.equal(leaveFor(over, did), false);
      shown.show();
      assert.equal(native.isUp(), true);
      native.back();
      assert.deepEqual(did, []);
    });

    it(`${platform}: a purchase closes by hand too`, async () => {
      const did: string[] = [];
      const native = windows();
      const shown = notice(
        list(),
        null,
        { onClose: () => did.push("closed") },
        { Modal: native.Modal },
      )(platform);
      await settle(shown);
      native.back();
      assert.deepEqual(did, ["closed"]);
    });

    it(`${platform}: a transfer leaves first`, async () => {
      const did: string[] = [];
      const over = windowOf();
      const native = windows();
      const screen = await kept(
        onNotice({}, { ref: over, onClose: () => did.push("closed") }),
        { platform, extra: { Modal: native.Modal } },
      );
      assert.equal(leaveFor(over, did), true);
      screen.now();
      leaves(did, native);
    });

    it(`${platform}: a transfer closes by hand too`, async () => {
      const did: string[] = [];
      const native = windows();
      await kept(onNotice({}, { onClose: () => did.push("closed") }), {
        platform,
        extra: { Modal: native.Modal },
      });
      native.back();
      assert.deepEqual(did, ["closed"]);
    });

    it(`${platform}: a transfer stays while it is sent`, async () => {
      const did: string[] = [];
      const over = windowOf();
      const native = windows();
      const cost = {
        original_currency: "CAD",
        receiving_currency: "USD",
        original_value: "36.00",
        rate: null,
        converted_value: null,
      };
      const screen = await kept(
        onNotice(
          {
            lookup: async () => shipment({ needs_rate: true, cost }),
            transfers: transferClient({
              rate: () => ({ id: "rate" }),
              send: never,
            }),
          },
          {
            ref: over,
            onClose: () => did.push("closed"),
            session: as("Manager"),
          },
          ["USD per CAD", "0.74"],
          "Record shipment rate",
        ),
        { platform, extra: { Modal: native.Modal } },
      );
      assert.equal(leaveFor(over, did), false);
      screen.now();
      assert.equal(native.isUp(), true);
      assert.deepEqual(did, []);
    });
  }
});

/**
 * An iPhone told to close a window with a sheet open over it closes only the
 * sheet, and the window stays up empty. Android closes both.
 */
describe("a window with a sheet open over it", () => {
  const parts = [1, 2, 3, 4, 5].map((n) => ({
    id: `part-${n}`,
    code: `P-000${n}`,
    name: `Bearing ${n}`,
    stock_unit: "each",
    storerooms: [],
  }));
  const held = splitOrder(
    { status: "dispatched" },
    { lines: [line({ receiving: receiving({ can_resolve: true }) })] },
  );
  const sheets = [
    {
      what: "a purchase's list of parts",
      api: list(),
      target: null,
      props: {
        prepare: catalogue({
          listParts: () => ready({ kind: "ok", value: { parts } }),
        }),
      },
      open: [purchaseCopy.newRequest, purchaseCopy.part],
      close: typePage.cancel,
    },
    {
      what: "a supplier return's review",
      api: { allocatedOrder: () => ready({ kind: "ok", value: held }) },
      target: { kind: "allocation", id: "split-1" },
      props: {},
      open: [`${purchaseExceptionCopy.returnUnits} (2)`],
      close: "Back to PO-0007",
    },
  ];
  for (const platform of platforms)
    for (const { what, api, target, props, open, close } of sheets)
      it(`${platform}: ${what}`, async () => {
        const did: string[] = [];
        const over = windowOf();
        const shown = notice(
          api,
          target,
          { ...props, ref: over, onClose: () => did.push("closed") },
          realWindow(),
        )(platform);
        await settle(shown);
        for (const label of open) {
          press(label)(shown);
          await settle(shown);
        }
        if (platform === "android") {
          assert.equal(leaveFor(over, did), true);
          assert.deepEqual(did, ["closed", "the notification opens"]);
          return;
        }
        assert.equal(leaveFor(over, did), false);
        press(close)(shown);
        await settle(shown);
        assert.deepEqual(did, []);
        assert.equal(leaveFor(over, did), true);
      });

  it("leaves when it is the one on top, over a work order", () => {
    const over = windowOf();
    stage("../test/window-leaves-first-probe.tsx", "NoticeInOrder", {
      more: ["shell/window.tsx"],
      extra: realWindow(),
    })({ ref: over });
    assert.equal(leaveFor(over, []), true);
  });

  it("a transfer's camera", () => {
    for (const platform of platforms) {
      const over = windowOf();
      const did: string[] = [];
      const show = stage("../test/window-leaves-first-probe.tsx", "ScanOver", {
        platform,
        more: ["labels/ScanScreen.tsx", "shell/window.tsx"],
        extra: {
          useCameraPermissions: () => [{ granted: false, canAskAgain: false }],
          useBack: () => {},
          ...realWindow(),
          ScrollView: "View",
          StatusBar: () => null,
          ScannerBar: () => null,
          PrimaryButton: () => null,
          TextButton: () => null,
          useBottomInset: () => 34,
          words: labelCopy,
        },
      });
      show({ ref: over, open: true });
      assert.equal(leaveFor(over, did), platform === "android", platform);
      show({ ref: over, open: false });
      assert.equal(leaveFor(over, did), true);
    }
  });

  it("a comment on a purchase order", () => {
    for (const platform of platforms) {
      const over = windowOf();
      const did: string[] = [];
      const show = stage(
        "../test/window-leaves-first-probe.tsx",
        "CommentOver",
        {
          platform,
          more: [
            "comments/Thread.tsx",
            "shell/window.tsx",
            "../test/window-leaves-first-probe.tsx",
          ],
          extra: {
            t,
            PrimaryButton: () => null,
            ...realWindow(),
            SheetScrollView: "View",
            Field: () => null,
            StepButton: () => null,
            TextButton: () => null,
            commentDrafts: sheetDrafts(),
            commentMentionQuery,
            commentProblem,
            trimCommentDraft,
          },
        },
      );
      const thread = {
        ref: { table: "purchase_order", id: "order-5" },
        people: [],
        mayWrite: true,
        mayMessage: false,
      };
      show({ ref: over, thread, open: true });
      assert.equal(leaveFor(over, did), platform === "android", platform);
      show({ ref: over, thread, open: false });
      assert.equal(leaveFor(over, did), true);
    }
  });
});

/** The shell, as far as a pressed notification goes. */
function pressed(over: WindowHandle | null) {
  const stays: string[] = [];
  const drawn = stage("../test/window-leaves-first-probe.tsx", "PressedTap");
  const window = { current: over };
  return {
    stays,
    window,
    opens: (tap: { opens: string } | null) =>
      heard(
        drawn({ tap, over: window, onStays: () => stays.push("dropped") }),
      ).join(),
  };
}

describe("a pressed notification", () => {
  it("opens at once when no window is over the shell", () => {
    const { opens } = pressed(null);
    assert.equal(opens({ opens: "a part" }), "a part");
    assert.equal(opens(null), "nothing");
  });

  it("opens once the window over the shell has gone, and only the last one pressed", () => {
    let then = () => {};
    const { opens, stays, window } = pressed({
      dismiss(next) {
        then = next;
        return true;
      },
    });
    assert.equal(opens({ opens: "a part" }), "nothing");
    const last = { opens: "a job" };
    assert.equal(opens(last), "nothing");
    window.current = null;
    then();
    assert.equal(opens(last), "a job");
    assert.deepEqual(stays, []);
  });

  it("is all that makes a window leave", () => {
    let asked = 0;
    const { opens } = pressed({ dismiss: () => Boolean(++asked) });
    assert.equal(opens(null), "nothing");
    assert.equal(asked, 0);
  });

  it("is dropped when the window has to stay", () => {
    const { opens, stays } = pressed({ dismiss: () => false });
    assert.equal(opens({ opens: "a part" }), "nothing");
    assert.deepEqual(stays, ["dropped"]);
  });
});

const part = { opens: "a part" };

/** An iPhone closes only the one on top, and then ignores every tap. */
describe("a notification pressed with windows open over the shell", () => {
  const press = (
    platform: (typeof platforms)[number],
    windows: boolean[],
    over: WindowHandle | null = null,
  ) => {
    const stays: string[] = [];
    const show = stage("../test/window-leaves-first-probe.tsx", "PressedOver", {
      platform,
      more: ["shell/window.tsx"],
      extra: realWindow(),
    });
    const props = {
      over: { current: over },
      onStays: () => stays.push("dropped"),
    };
    show({ ...props, windows, tap: null });
    const opens = (windows: boolean[], tap: { opens: string } | null) =>
      heard(show({ ...props, windows, tap })).join();
    return { opens, stays };
  };
  it("opens over one window, whatever it is", () => {
    for (const platform of platforms) {
      const { opens, stays } = press(platform, [true]);
      assert.equal(opens([true], part), "a part", platform);
      assert.deepEqual(stays, []);
    }
  });

  it("is dropped on an iPhone while one stands over another", () => {
    for (const windows of [
      [true, true],
      [true, true, true],
    ]) {
      const { opens, stays } = press("ios", windows);
      assert.equal(opens(windows, part), "nothing");
      assert.deepEqual(stays, ["dropped"]);
    }
  });

  it("opens again once the one on top has gone, or is put away", () => {
    for (const left of [[true], [true, false]]) {
      const { opens, stays } = press("ios", [true, true]);
      assert.equal(opens(left, null), "nothing");
      assert.equal(opens(left, part), "a part");
      assert.deepEqual(stays, []);
    }
  });

  it("opens on Android all the same", () => {
    const { opens, stays } = press("android", [true, true]);
    assert.equal(opens([true, true], part), "a part");
    assert.deepEqual(stays, []);
  });
});

describe("a notification pressed with a form open", () => {
  const underPress = (
    over: WindowHandle | null = null,
    currentState = "active",
  ) => {
    let changed = (_: string) => {};
    const AppState = {
      currentState,
      addEventListener: (_: string, listener: typeof changed) => {
        changed = listener;
        return { remove: () => {} };
      },
    };
    const asked: { lost: string; discard: () => void; keep: () => void }[] = [];
    const stays: string[] = [];
    const window = { current: over };
    const show = stage(
      "../test/window-leaves-first-probe.tsx",
      "PressedOverForm",
      {
        extra: {
          AppState,
          showDiscardSheet: (
            lost: string,
            discard: () => void,
            keep: () => void,
          ) => asked.push({ lost, discard, keep }),
        },
      },
    );
    const opens = (form: Props | null, tap: { opens: string } | null) =>
      heard(
        show({ form, tap, over: window, onStays: () => stays.push("dropped") }),
      ).join();
    const front = () => {
      AppState.currentState = "active";
      changed("active");
    };
    return { asked, front, opens, stays, window };
  };
  const typed = { changed: true, editing: null };

  it("opens at once when nothing was typed", () => {
    const { asked, opens } = underPress();
    const form = { changed: false, editing: null };
    opens(form, null);
    assert.equal(opens(form, part), "a part");
    assert.deepEqual(asked, []);
  });

  it("asks first, and opens the last one pressed on Discard", () => {
    const { asked, opens, stays } = underPress();
    opens(typed, null);
    assert.equal(opens(typed, part), "nothing");
    const last = { opens: "a job" };
    assert.equal(opens(typed, last), "nothing");
    assert.deepEqual(
      asked.map(({ lost }) => lost),
      ["Nothing has been saved yet."],
    );
    asked[0]?.discard();
    assert.equal(opens(typed, last), "a job");
    assert.equal(asked.length, 1);
    assert.deepEqual(stays, []);
  });

  it("is dropped on Keep editing, and the next press asks again", () => {
    const { asked, opens, stays } = underPress();
    const edit = { changed: true, editing: "Pump 4" };
    opens(edit, null);
    opens(edit, part);
    assert.equal(asked[0]?.lost, "Your edits to Pump 4 aren’t saved.");
    asked[0]?.keep();
    assert.deepEqual(stays, ["dropped"]);
    assert.equal(opens(edit, null), "nothing");
    assert.equal(opens(edit, { opens: "a job" }), "nothing");
    assert.equal(asked.length, 2);
  });

  it("asks once, though the form outlives the window that leaves", () => {
    let then = () => {};
    const { asked, opens, window } = underPress({
      dismiss(next) {
        then = next;
        return true;
      },
    });
    opens(typed, null);
    opens(typed, part);
    asked[0]?.discard();
    window.current = null;
    then();
    assert.equal(opens(typed, part), "a part");
    assert.equal(asked.length, 1);
    // The next press asks for itself.
    opens(typed, null);
    assert.equal(opens(typed, { opens: "a job" }), "nothing");
    assert.equal(asked.length, 2);
  });

  it("waits to ask until Hum is at the front", () => {
    const { asked, opens, front } = underPress(null, "background");
    opens(typed, null);
    opens(typed, part);
    assert.deepEqual(asked, []);
    front();
    opens(typed, part);
    assert.equal(asked.length, 1);
  });

  it("opens again after a question the phone lost, once the form has closed", () => {
    const { asked, opens } = underPress();
    opens(typed, null);
    opens(typed, part);
    assert.equal(asked.length, 1);
    opens(null, part);
    assert.equal(opens(null, { opens: "a job" }), "a job");
  });

  it("asks for the next press after one cleared while the question was up", () => {
    const { asked, opens } = underPress();
    opens(typed, null);
    opens(typed, part);
    opens(typed, null);
    asked[0]?.discard();
    assert.equal(opens(typed, { opens: "a job" }), "nothing");
    assert.equal(asked.length, 2);
  });

  it("asks before the window the form is in leaves", () => {
    let left = 0;
    const { asked, opens } = underPress({
      dismiss: () => Boolean(++left),
    });
    opens(typed, null);
    opens(typed, part);
    assert.equal(left, 0);
    asked[0]?.discard();
    assert.equal(left, 1);
  });

  it("no longer asks for a form that has closed", () => {
    const { asked, opens } = underPress();
    opens(typed, null);
    opens(null, null);
    assert.equal(opens(null, part), "a part");
    assert.deepEqual(asked, []);
  });

  it("saves what the form keeps however it closes", () => {
    let kept = 0;
    const { opens } = underPress();
    const form = { changed: false, editing: null, keep: () => ++kept };
    opens(form, null);
    assert.equal(opens(form, part), "a part");
    assert.equal(kept, 1);
  });
});

/** An iPhone's photo library, share sheet and menus are windows of its own. */
describe("a notification pressed with a window of the iPhone's own up", () => {
  it("is dropped, and opens once that window has gone", () => {
    for (const windows of [[], [true]]) {
      const systemWindows = new Set([Symbol("the photo library")]);
      const stays: string[] = [];
      const show = stage(
        "../test/window-leaves-first-probe.tsx",
        "PressedOver",
        { more: ["shell/window.tsx"], extra: realWindow(systemWindows) },
      );
      const opens = (tap: { opens: string } | null) =>
        heard(
          show({
            over: { current: null },
            onStays: () => stays.push("dropped"),
            windows,
            tap,
          }),
        ).join();
      opens(null);
      assert.equal(opens(part), "nothing");
      assert.deepEqual(stays, ["dropped"]);
      systemWindows.clear();
      opens(null);
      assert.equal(opens(part), "a part");
    }
  });

  it("leaves a purchase or transfer window up", () => {
    const systemWindows = new Set([Symbol("a share sheet")]);
    const over = windowOf();
    const did: string[] = [];
    stage("../test/window-leaves-first-probe.tsx", "NoticeInOrder", {
      more: ["shell/window.tsx"],
      extra: realWindow(systemWindows),
    })({ ref: over });
    assert.equal(leaveFor(over, did), false);
    systemWindows.clear();
    assert.equal(leaveFor(over, did), true);
  });
});

/** Inside a sheet or a page the status bar is already cleared: its inset is 0. */
describe("a window over the whole display", () => {
  const cleared = (platform: (typeof platforms)[number], style?: string) => {
    let measured = 0;
    stage("shell/window.tsx", "Modal", {
      platform,
      extra: {
        ...realWindow(),
        SafeAreaProvider: ({ children }: Props) => {
          measured++;
          return children;
        },
      },
    })({ presentationStyle: style, children: h("View") });
    return measured > 0;
  };

  it("measures its own status bar on an iPhone, so its bar can be tapped", () => {
    assert.equal(cleared("ios", "fullScreen"), true);
    assert.equal(cleared("ios", "overFullScreen"), true);
  });

  it("leaves sheets, and Android's windows, as they are", () => {
    for (const style of ["pageSheet", "formSheet", undefined])
      assert.equal(cleared("ios", style), false, style);
    assert.equal(cleared("android", "fullScreen"), false);
  });
});

/** What the app hands the shell for a pressed notification, as it ships. */
function handedOver(name: string, names: Record<string, unknown>) {
  const tree = ts.createSourceFile(
    "SignedIn.tsx",
    readFileSync(new URL("../src/SignedIn.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const find = (node: ts.Node): string | undefined =>
    ts.isJsxAttribute(node) &&
    node.name.getText() === name &&
    node.initializer &&
    ts.isJsxExpression(node.initializer)
      ? node.initializer.expression?.getText()
      : ts.forEachChild(node, find);
  return new Function(...Object.keys(names), `return ${find(tree)}`)(
    ...Object.values(names),
  );
}

describe("a page being filled in, with its camera or a list open", () => {
  for (const at of ["screen", "labelScreen"])
    it(`keeps what was typed when a press is dropped: ${at}`, () => {
      let cleared = 0;
      const show = stage(
        "../test/window-leaves-first-probe.tsx",
        "PagesUnderPress",
        { more: ["shell/window.tsx"], extra: realWindow() },
      );
      const props = {
        at,
        open: true,
        wired: (sets: Record<string, unknown>) => ({
          onPushTapDropped: handedOver("onPushTapDropped", {
            ...sets,
            clearPushTap: () => cleared++,
          }),
        }),
      };
      tap(show({ ...props, tap: null }), "Type");
      show({ ...props, tap: null });
      for (const pressed of [part, null]) {
        const words = heard(show({ ...props, tap: pressed }));
        assert.ok(words.includes("the belt slips"), words.join());
      }
      assert.equal(cleared, 1);
    });
});

it("every window in the app is the shell's own", () => {
  const src = new URL("../src/", import.meta.url);
  const native = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) =>
      /import \{[^}]*\bModal\b[^}]*\} from "react-native"/.test(
        readFileSync(new URL(file, src), "utf8"),
      ),
    );
  assert.deepEqual(native, ["shell/window.tsx"]);
});

it("a purchase window that makes way for nothing is simply up", () => {
  const { isUp, Modal } = windows();
  purchaseAt("PurchasePage.tsx", "PurchaseWindow", { extra: { Modal } })({
    onBack: () => {},
    children: h("View"),
  });
  assert.equal(isUp(), true);
});

it("gives the shell's windows their place", () => {
  const source = (file: string) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const shell = source("shell/PhoneShell.tsx");
  // A purchase stands in an open work order's own window, or in the shell.
  assert.match(shell, /\{openOrderId === null \? purchaseWindow : null\}/);
  assert.match(shell, /<WorkOrderScreens\s[^>]*?over=\{purchaseWindow\}/);
  const orders = source("work-orders/WorkOrdersScreen.tsx");
  assert.match(orders, /<WorkOrderPage\s[^>]*?over=\{over\}/);
  assert.match(orders, /\{over\}\s*\{ask\?\.panel\}\s*<\/RecordWindow>/);
  // Both windows can be asked to leave, and a pressed notification asks.
  for (const name of ["PurchaseOrderNotice", "TransferNotice"])
    assert.match(shell, new RegExp(`<${name}\\s+ref=\\{notice\\}`));
  assert.match(
    shell,
    /const pushTap = useTapInTheClear\(pressedTap, notice, \(\) =>\s*onPushTapDropped\?\.\(\),?\s*\)/,
  );
});
