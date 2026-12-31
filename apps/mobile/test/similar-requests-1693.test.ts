import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { type SiteRequest, similarRequestsCopy as words } from "@hum/session";
import type { SimilarAccess } from "../src/requests/SimilarRequests.tsx";
import * as statesModel from "../src/shell/states-model.ts";
import { bar, noConnection } from "../src/sites/copy.ts";
import { asShipped, type Drawn, h } from "./render-bar.ts";
import {
  context,
  fieldLabel,
  type Phone,
  partsOf,
  place,
  reportScene,
  type Scene,
} from "./report-problem-scene.ts";

// Requests like a staff report (#1693), drawn from the shipped report sheet
// on both platforms: the link in the help line's place, what it opens over
// the sheet, and the draft beneath it.

const settle = () => new Promise<void>((done) => setImmediate(done));
const DELIVERY = "Saved on this phone · Sends when online";
const match = {
  id: "00000000-0000-4000-8000-000000000001",
  description: "Water leaking from the seal",
  sent_at: "2026-12-30T14:00:00.000Z",
};
const sentAt = words.sent(
  session.siteDayTime(match.sent_at, "America/Chicago"),
);
const full: SiteRequest = {
  id: match.id,
  site_id: null,
  asset_id: place.id,
  location_id: place.id,
  description: "Water leaking from the seal, a full bucket each shift",
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: match.sent_at,
  created_by: null,
  photos: [],
};
const refused = { kind: "refused", error: { error: "not_found" } } as const;

interface Window {
  path: string;
  /** On its way in or out: an iPhone takes no other change meanwhile. */
  moving: "in" | "out" | null;
  props: Record<string, unknown>;
}

/**
 * An iPhone's windows, one over the other, as UIKit and React Native's
 * `RCTModalHostViewComponentView` keep them. One that is drawn no longer is
 * told to go too, and has nobody left to say so to. Told while another stands
 * over it, or while any is moving, an iPhone closes other windows than the one
 * meant, or none: `trouble` names each time Hum asked for that.
 */
function phoneWindows() {
  const stack: Window[] = [];
  const trouble: string[] = [];
  const seen = new Set<string>();
  const top = () => stack[stack.length - 1];
  const steady = (what: string) => {
    if (stack.some((w) => w.moving)) trouble.push(`${what} while one moves`);
  };
  const go = (window: Window) => {
    steady(`window ${stack.indexOf(window)} told to go`);
    if (window !== top())
      trouble.push(`window ${stack.indexOf(window)} told to go under another`);
    const last = top();
    if (last) last.moving = "out";
  };
  return {
    trouble,
    up: () => stack.length,
    moving: () => top()?.moving ?? null,
    commit(drawn: Drawn) {
      const now = drawn.parts.filter(
        ({ type }) => typeof type === "function" && type.name === "PhoneWindow",
      );
      // As Fabric mounts: what changed, then what went, then what came.
      for (const window of [...stack]) {
        const props = now.find((p) => p.path === window.path)?.props;
        if (!props) continue;
        const told = window.props.visible !== false && props.visible === false;
        if (window.moving === "out" && props.visible !== false)
          trouble.push(`window ${stack.indexOf(window)} opened as it goes`);
        window.props = props;
        if (told) go(window);
      }
      for (const window of [...stack].reverse())
        if (
          !now.some((p) => p.path === window.path) &&
          window.props.visible !== false
        ) {
          window.props = { visible: false };
          go(window);
        }
      for (const { path, props } of now) {
        if (props.visible === false || stack.some((w) => w.path === path)) {
          continue;
        }
        steady(`window ${stack.length} opened`);
        stack.push({ path, moving: "in", props });
        // The sheet itself is up before a test starts.
        if (seen.size === 0) stack[0]!.moving = null;
        seen.add(path);
      }
    },
    /** The window on its way is there, or gone, and says so. */
    settle() {
      const window = top();
      const was = window?.moving;
      if (!window || !was) return false;
      window.moving = null;
      if (was === "out") stack.pop();
      const say = was === "in" ? window.props.onShow : window.props.onDismiss;
      (say as (() => void) | undefined)?.();
      return true;
    },
  };
}

/** What a person or a screen reader can find: not lines that only hold room. */
const reachable = (drawn: Drawn) => {
  const held = drawn.parts
    .filter((p) => p.props.accessibilityElementsHidden === true)
    .map((p) => p.path);
  return drawn.parts.filter((p) => !held.some((at) => p.path.startsWith(at)));
};

/** Every word on screen, in order. */
const said = (drawn: Drawn) =>
  reachable(drawn)
    .filter((p) => p.type === "HumText")
    .map((p) => p.props.children)
    .filter((c): c is string => typeof c === "string");

function sheet(
  platform: "ios" | "android",
  access: Partial<SimilarAccess> = {},
  fontScale = 1,
  phone?: Phone,
) {
  const similar: SimilarAccess = {
    matches: async () => ({ kind: "ok", value: [match] }),
    request: async () => ({ kind: "ok", value: full }),
    content: () => null,
    timeZone: "America/Chicago",
    online: true,
    ...access,
  };
  let take: (uri: string) => void = () => assert.fail("no camera is open");
  const announced: string[] = [];
  /** What a screen reader was sent to, by its name. */
  const focused: string[] = [];
  const sent: unknown[] = [];
  const props: Record<string, unknown> = {
    origin: "asset",
    siteName: "Dallas Plant 02",
    place,
    photoLimit: 5,
    paused: false,
    similar,
    onClose: () => {},
    onSend: async (...report: unknown[]) => {
      sent.push(report);
      return null;
    },
  };
  let last: Drawn | null = null;
  const windows = phoneWindows();
  const windowsOver = new Map<object, object>();
  const scene = reportScene({
    platform,
    fontScale,
    ...(phone ? { phone } : {}),
    files: [
      "requests/SimilarRequests.tsx",
      "requests/MyRequests.tsx",
      "requests/RequestPhotos.tsx",
      "work-orders/step-blocks.tsx",
      "locations/LocationRow.tsx",
      "shell/states.tsx",
      "shell/window.tsx",
      "shell/window-leave.ts",
    ],
    more: {
      NativeModal: function PhoneWindow(props: Record<string, unknown>) {
        if (props.visible === false && platform === "android") return null;
        return h("View", {
          style: {
            width: phone?.width ?? 402,
            height: phone?.height ?? 874,
          },
          children: props.children,
        });
      },
      SafeAreaView: (props: Record<string, unknown>) => h("View", props),
      usePinchGesture: () => null,
      useSimultaneousGestures: () => null,
      Animated: {
        Image: (props: Record<string, unknown>) => h("View", props),
      },
      ...session,
      ...statesModel,
      windowsOver,
      Modal: asShipped,
      createContext: context,
      noConnection,
      PhotoCamera: ({ onTaken }: { onTaken: typeof take }) => {
        take = onTaken;
        return null;
      },
      // One name for two files' words: the page's own, and the state's.
      words: { ...words, state: { sent: t("mobile.requests.mine.sent") } },
      AccessibilityInfo: {
        announceForAccessibility: (text: string) => announced.push(text),
        sendAccessibilityEvent: (to: { host: string }, event: string) => {
          assert.equal(event, "focus");
          const { props } = last?.parts.find((p) => p.path === to.host) ?? {};
          focused.push(String(props?.label ?? props?.accessibilityLabel));
        },
      },
    },
    props,
  });
  const { show } = scene;
  scene.show = () => {
    last = show();
    if (platform === "ios") windows.commit(last);
    return last;
  };
  phones.set(scene, windows);
  return {
    scene,
    windows,
    windowsOver,
    similar,
    announced,
    focused,
    sent,
    /** The person is staff at the site, or no longer is, on the same open sheet. */
    staff: (is: boolean) => {
      props.similar = is ? similar : undefined;
    },
    photo: (uri: string) => take(uri),
  };
}

const phones = new WeakMap<Scene, ReturnType<typeof phoneWindows>>();
const drawn = async (scene: Scene) => {
  scene.show();
  await settle();
  const windows = phones.get(scene);
  scene.show();
  if (windows?.moving() === "in") windows.settle();
  return scene.show();
};

/** The iPhone 18 Pro and Pixel 7 the overlap was looked for on. */
const held = {
  ios: {
    width: 402,
    height: 874,
    topInset: 62,
    bottomInset: 34,
    keyboard: 334,
  },
  android: {
    width: 412,
    height: 914,
    topInset: 24,
    bottomInset: 24,
    keyboard: 300,
  },
} satisfies Record<"ios" | "android", Phone>;

/** Every iPhone window on its way out goes, one after the other. */
const windowsGone = (scene: Scene) => {
  scene.show();
  const windows = phones.get(scene);
  while (windows?.moving() === "out" && windows.settle()) scene.show();
  return scene.show();
};
/** Back to the report: an iPhone's window slides away before it is gone. */
const backToReport = (scene: Scene) => {
  scene.press(bar.backTo(words.report));
  return windowsGone(scene);
};

const type = (scene: Scene, text: string) => {
  scene.show();
  scene.focus(fieldLabel);
  scene.type(text);
  return drawn(scene);
};

for (const platform of ["ios", "android"] as const)
  describe(`requests like a staff report on ${platform} (#1693)`, () => {
    it("puts the link in the help line's place, and nothing else moves", async () => {
      const { scene, announced } = sheet(platform);
      try {
        scene.show();
        scene.focus(fieldLabel);
        const before = scene.type("Seal is");
        assert.ok(said(before).includes(DELIVERY));
        const send = scene.at(partsOf(before).button);
        const after = await type(scene, "Seal leaking");
        assert.ok(said(after).includes(words.view));
        assert.ok(!said(after).includes(DELIVERY));
        assert.deepEqual(scene.at(partsOf(after).button), send);
        assert.equal(partsOf(after).button.props.disabled ?? false, false);
        const link = reachable(after).find(
          (p) => p.type === "Press" && p.props.label === words.view,
        );
        assert.ok(link);
        assert.ok(scene.at(link).height >= (platform === "ios" ? 44 : 48));
        assert.deepEqual(announced, platform === "ios" ? [words.view] : []);
      } finally {
        scene.unmount();
      }
    });

    it("opens a match over the sheet and comes back to the same draft", async () => {
      const { scene, sent, photo } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        scene.press("Add photo");
        photo("file:///photo.jpg");
        scene.press(words.view);
        const list = said(await drawn(scene));
        assert.ok(list.includes(words.title));
        assert.ok(list.includes(match.description));
        const row = scene
          .show()
          .parts.find((p) =>
            String(p.props.label ?? "").startsWith(match.description),
          );
        scene.press(String(row?.props.label));
        const request = said(await drawn(scene));
        assert.ok(request.includes(full.description));
        scene.press(bar.backTo(words.title));
        assert.ok(said(await drawn(scene)).includes(words.title));
        backToReport(scene);
        const back = await drawn(scene);
        assert.ok(!said(back).includes(words.title));
        assert.ok(said(back).includes(words.view));
        // What goes to Hum is the draft as it was, its photo with it.
        const send = partsOf(back).button.props.onPress as () => void;
        send();
        await settle();
        assert.deepEqual(sent, [["Seal leaking", ["file:///photo.jpg"]]]);
      } finally {
        scene.unmount();
      }
    });

    it("shows no row and no hint once access is lost", async () => {
      const { scene, similar } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        similar.matches = async () => refused;
        scene.press(words.view);
        const list = said(await drawn(scene));
        assert.ok(list.includes(words.none));
        assert.ok(!list.includes(match.description));
        backToReport(scene);
        const back = said(await drawn(scene));
        assert.ok(back.includes(DELIVERY));
        assert.ok(!back.includes(words.view));
      } finally {
        scene.unmount();
      }
    });

    it("reads the line that shows as the field's hint, and keeps its name and place", async () => {
      const { scene, similar, announced } = sheet(platform);
      const field = (on: Drawn) => {
        const input = on.parts.find(
          (p) =>
            p.props.accessibilityLabel === fieldLabel && p.props.onChangeText,
        );
        assert.ok(input, "the field keeps its name");
        return input;
      };
      const hint = (on: Drawn) => field(on).props.accessibilityHint;
      const live = (on: Drawn) => {
        const regions = on.parts.filter(
          (p) => p.props.accessibilityLiveRegion === "polite",
        );
        assert.equal(regions.length, 1);
        const at = regions[0]?.path ?? "";
        return said({
          ...on,
          parts: on.parts.filter(
            (p) => p.path.startsWith(at) || p.props.accessibilityElementsHidden,
          ),
        });
      };
      try {
        const empty = scene.show();
        assert.equal(hint(empty), session.spokenText(DELIVERY));
        assert.deepEqual(live(empty), []);
        const matched = await type(scene, "Seal leaking");
        assert.equal(hint(matched), words.view);
        // The link is still a control of its own, and the only thing announced.
        assert.deepEqual(live(matched), [words.view]);
        assert.ok(
          reachable(matched).some(
            (p) => p.type === "Press" && p.props.label === words.view,
          ),
        );
        // The same input, so focus and the keyboard stay in it.
        assert.equal(field(matched).path, field(empty).path);
        await drawn(scene);
        assert.equal(announced.length, platform === "ios" ? 1 : 0);
        // Other words, before their answer: no stale hint, nothing announced.
        similar.matches = () => new Promise(() => {});
        const other = scene.type("Guard rattles");
        assert.equal(hint(scene.show()), session.spokenText(DELIVERY));
        assert.equal(field(other).path, field(empty).path);
        assert.deepEqual(live(scene.show()), []);
        assert.equal(announced.length, platform === "ios" ? 1 : 0);
      } finally {
        scene.unmount();
      }
    });

    for (const fresh of ["positive", "empty", "late"] as const)
      it(`forgets a match with the access it was found under: ${fresh} answer once access is back`, async () => {
        const { scene, similar, staff, announced, photo, sent } =
          sheet(platform);
        const iphone = platform === "ios" ? 1 : 0;
        const input = (on: Drawn) => {
          const field = on.parts.find(
            (p) =>
              p.props.accessibilityLabel === fieldLabel && p.props.onChangeText,
          );
          assert.ok(field);
          return field;
        };
        const shows = async (link: boolean, hint: string | undefined) => {
          // As drawn at once, and at rest.
          for (const on of [scene.show(), await drawn(scene)]) {
            assert.equal(said(on).includes(words.view), link);
            assert.equal(input(on).props.accessibilityHint, hint);
            assert.equal(input(on).props.value, "Seal leaking");
            assert.equal(input(on).path, path);
          }
        };
        type Matches = Awaited<ReturnType<SimilarAccess["matches"]>>;
        const asked: ((answer: Matches) => void)[] = [];
        const hit: Matches = { kind: "ok", value: [match] };
        const help = session.spokenText(DELIVERY);
        let path = "";
        try {
          path = input(await type(scene, "Seal leaking")).path;
          scene.press("Add photo");
          photo("file:///photo.jpg");
          await shows(true, words.view);
          assert.equal(announced.length, iphone);
          // One more look is on its way as access goes.
          similar.matches = () => new Promise((answer) => asked.push(answer));
          scene.press(words.view);
          await drawn(scene);
          backToReport(scene);
          await shows(true, words.view);
          const old = asked.length;
          staff(false);
          await shows(false, undefined);
          staff(true);
          await shows(false, help);
          assert.ok(old > 0);
          assert.equal(asked.length, old + 1, "access back asks afresh");
          // Replies from before access went say nothing now.
          for (const answer of asked.slice(0, old)) answer(hit);
          await shows(false, help);
          assert.equal(announced.length, iphone);
          if (fresh !== "late")
            asked[old]?.(fresh === "empty" ? { kind: "ok", value: [] } : hit);
          await settle();
          const found = fresh === "positive";
          await shows(found, found ? words.view : help);
          assert.equal(announced.length, found ? 2 * iphone : iphone);
          const send = partsOf(scene.show()).button.props.onPress as () => void;
          send();
          await settle();
          assert.deepEqual(sent, [["Seal leaking", ["file:///photo.jpg"]]]);
        } finally {
          scene.unmount();
        }
      });

    it("forgets a match found just before access goes, with no look on its way", async () => {
      const { scene, similar, staff, announced } = sheet(platform);
      try {
        assert.ok(said(await type(scene, "Seal leaking")).includes(words.view));
        staff(false);
        await drawn(scene);
        similar.matches = () => new Promise(() => {});
        staff(true);
        for (const on of [scene.show(), await drawn(scene)])
          assert.ok(!said(on).includes(words.view));
        assert.equal(announced.length, platform === "ios" ? 1 : 0);
      } finally {
        scene.unmount();
      }
    });

    it("takes a screen reader back to the link, once, as the page goes", async () => {
      const { scene, similar, focused } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        for (const visit of [1, 2]) {
          scene.press(words.view);
          await drawn(scene);
          scene.press(`${match.description}, ${sentAt}`);
          await drawn(scene);
          scene.press(bar.backTo(words.title));
          await drawn(scene);
          assert.equal(focused.length, visit - 1);
          let late: (answer: typeof refused) => void = () => {};
          if (visit === 2)
            similar.matches = () => new Promise((done) => (late = done));
          scene.press(bar.backTo(words.report));
          // An iPhone drops focus moved before its window has gone.
          if (platform === "ios") {
            assert.equal(focused.length, visit - 1);
            windowsGone(scene);
          }
          const back = await drawn(scene);
          assert.ok(!said(back).includes(words.title));
          assert.deepEqual(focused, Array(visit).fill(words.view));
          // Later answers and typing move nothing.
          late(refused);
          await settle();
          await drawn(scene);
          assert.equal(focused.length, visit);
        }
        scene.focus(fieldLabel);
        scene.type("Guard rattles");
        await drawn(scene);
        assert.equal(focused.length, 2);
      } finally {
        scene.unmount();
      }
    });

    it("takes a screen reader back to the field when the link has gone", async () => {
      const { scene, similar, focused } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        scene.press(words.view);
        await drawn(scene);
        similar.online = false;
        await drawn(scene);
        backToReport(scene);
        await drawn(scene);
        assert.deepEqual(focused, [fieldLabel]);
      } finally {
        scene.unmount();
      }
    });

    for (const [when, at] of [
      ["after Back to the report", "leaving"],
      ["with the list open", "list"],
      ["with a request open", "request"],
      ["with a request loading", "loading"],
    ] as const)
      for (const back of [false, true])
        it(`takes a screen reader back once as access goes ${when}${back ? " and comes back" : ""}`, async () => {
          const { scene, similar, staff, focused, photo, sent } =
            sheet(platform);
          try {
            await type(scene, "Seal leaking");
            scene.press("Add photo");
            photo("file:///photo.jpg");
            await drawn(scene);
            scene.press(words.view);
            await drawn(scene);
            if (at === "request") {
              scene.press(`${match.description}, ${sentAt}`);
              await drawn(scene);
            }
            // One more read is on its way as access goes.
            let late = () => {};
            if (at === "loading") {
              similar.request = () =>
                new Promise((done) => {
                  late = () => done({ kind: "ok", value: full });
                });
              scene.press(`${match.description}, ${sentAt}`);
              await drawn(scene);
            }
            if (at === "leaving") {
              similar.matches = () =>
                new Promise((done) => {
                  late = () => done(refused);
                });
              scene.press(bar.backTo(words.report));
              similar.matches = async () => ({ kind: "ok", value: [match] });
            }
            staff(false);
            // Nothing of theirs is drawn from here on, sliding away or not.
            const rows = [match.description, full.description, words.title];
            for (const on of [scene.show(), await drawn(scene)])
              assert.ok(!said(on).some((text) => rows.includes(text)));
            if (back) {
              staff(true);
              for (const on of [scene.show(), await drawn(scene)])
                assert.ok(!said(on).some((text) => rows.includes(text)));
            }
            if (platform === "ios") {
              assert.deepEqual(focused, [], "lost with the window");
              windowsGone(scene);
            }
            await drawn(scene);
            // Android's window goes at once: Back is over before access goes,
            // and a page access takes is gone before access can come back.
            const link = platform === "ios" ? back : at === "leaving";
            const to = link ? words.view : fieldLabel;
            assert.deepEqual(focused, [to]);
            late();
            await settle();
            assert.ok(
              !said(await drawn(scene)).some((text) => rows.includes(text)),
            );
            windowsGone(scene);
            staff(!back);
            await drawn(scene);
            await drawn(scene);
            assert.deepEqual(focused, [to]);
            const send = partsOf(scene.show()).button.props
              .onPress as () => void;
            send();
            await settle();
            assert.deepEqual(sent, [["Seal leaking", ["file:///photo.jpg"]]]);
          } finally {
            scene.unmount();
          }
        });

    // A request's photo stands over the page that is over the sheet.
    const seal = "00000000-0000-4000-8000-0000000000f1";
    const mine = "file:///photo.jpg";
    const photoLabel = t("mobile.requests.evidence.title");
    const openPhoto = `${photoLabel}. ${t("mobile.requests.evidence.open")}`;
    const theirs = (on: Drawn) =>
      on.parts.filter(
        ({ props }) =>
          (props.source as { uri?: string } | undefined)?.uri?.includes(seal) ||
          props.label === openPhoto ||
          [
            match.description,
            full.description,
            words.title,
            photoLabel,
          ].includes(props.children as string),
      ).length;
    /** The sheet with a draft and a photo, and a request open in its page. */
    const opened = async () => {
      const on = sheet(platform, {
        request: async () => ({
          kind: "ok",
          value: {
            ...full,
            photos: [{ id: seal, verified_at: match.sent_at }],
          } as unknown as SiteRequest,
        }),
        content: (id) => ({ uri: `https://photos.example/${id}` }),
      });
      await type(on.scene, "Seal leaking");
      on.scene.press("Add photo");
      on.photo(mine);
      await drawn(on.scene);
      // The camera has its own page, which goes with its photo.
      windowsGone(on.scene);
      on.windows.trouble.length = 0;
      on.scene.press(words.view);
      await drawn(on.scene);
      on.scene.press(`${match.description}, ${sentAt}`);
      await drawn(on.scene);
      return on;
    };
    /** The report is all there is, whole, and works. */
    const works = async ({
      scene,
      windows,
      focused,
      sent,
      to,
    }: Awaited<ReturnType<typeof opened>> & { to: string }) => {
      windowsGone(scene);
      await drawn(scene);
      assert.deepEqual(windows.trouble, []);
      if (platform === "ios") assert.equal(windows.up(), 1, "only the sheet");
      assert.deepEqual(focused, [to]);
      assert.equal(theirs(scene.show()), 0);
      await type(scene, "Seal leaking badly");
      const send = partsOf(scene.show()).button.props.onPress as () => void;
      send();
      await settle();
      assert.deepEqual(sent, [["Seal leaking badly", [mine]]]);
    };

    /** Access is back: the same request opens again, its photo closed. */
    const reopens = async ({
      scene,
      staff,
      windows,
      focused,
    }: Awaited<ReturnType<typeof opened>>) => {
      const ios = platform === "ios";
      // A new stretch of access looks at once, with no pause for typing.
      staff(false);
      await drawn(scene);
      staff(true);
      await drawn(scene);
      assert.ok(
        reachable(await drawn(scene)).some((p) => p.props.label === words.view),
      );
      scene.press(words.view);
      await drawn(scene);
      scene.press(`${match.description}, ${sentAt}`);
      await drawn(scene);
      if (ios) assert.equal(windows.up(), 2);
      assert.ok(!photoUp(scene.show()));
      scene.press(openPhoto);
      assert.ok(photoUp(await drawn(scene)));
      if (ios) assert.equal(windows.up(), 3);
      scene.press(closePhoto);
      windowsGone(scene);
      focused.length = 0;
      scene.press(bar.backTo(words.title));
      await drawn(scene);
      backToReport(scene);
      await drawn(scene);
      assert.deepEqual(focused, [words.view]);
      assert.deepEqual(windows.trouble, []);
      if (ios) assert.equal(windows.up(), 1);
    };
    const closePhoto = t("mobile.work-orders.copy.workOrderCopy.close");
    const photoUp = (on: Drawn) =>
      on.parts.some(({ props }) => props.label === closePhoto);
    /** Presses `label` in the same moment as `change`, before Hum draws again. */
    const pressAs = (scene: Scene, label: string, change: () => void) => {
      const part = scene
        .show()
        .parts.find(
          ({ props }) =>
            props.label === label && typeof props.onPress === "function",
        );
      assert.ok(part, label);
      change();
      (part.props.onPress as () => void)();
    };

    for (const visits of ["the same", "another"])
      it(`opens ${visits} request with no photo over it, after one that the connection closed`, async () => {
        const other = { ...match, id: `${match.id.slice(0, -1)}2` };
        const on = await opened();
        const { scene, similar, windows } = on;
        const label = `${match.description}, ${sentAt}`;
        try {
          scene.press(openPhoto);
          await drawn(scene);
          similar.online = false;
          await drawn(scene);
          windowsGone(scene);
          assert.ok(!photoUp(scene.show()));
          if (visits === "another")
            similar.matches = async () => ({ kind: "ok", value: [other] });
          scene.press(bar.backTo(words.title));
          await drawn(scene);
          similar.online = true;
          assert.ok(!photoUp(await drawn(scene)));
          scene.press(label);
          await drawn(scene);
          assert.ok(said(await drawn(scene)).includes(full.description));
          assert.ok(!photoUp(scene.show()));
          if (platform === "ios") assert.equal(windows.up(), 2);
          scene.press(openPhoto);
          assert.ok(photoUp(await drawn(scene)));
          assert.deepEqual(windows.trouble, []);
        } finally {
          scene.unmount();
        }
      });

    for (const press of ["the link", "the photo"])
      it(`opens nothing, and again once access is back, for ${press} pressed as access goes`, async () => {
        const on = await opened();
        const { scene, staff, windows, focused } = on;
        const ios = platform === "ios";
        try {
          if (press === "the link") {
            scene.press(bar.backTo(words.title));
            await drawn(scene);
            backToReport(scene);
            await drawn(scene);
            focused.length = 0;
            pressAs(scene, words.view, () => staff(false));
            await drawn(scene);
            await drawn(scene);
            if (ios) assert.equal(windows.up(), 1, "no window came up");
            // No page came or went, so focus stays where it is.
            assert.deepEqual(focused, []);
          } else {
            pressAs(scene, openPhoto, () => staff(false));
            await drawn(scene);
            await works({ ...on, to: fieldLabel });
          }
          assert.equal(theirs(scene.show()), 0);
          await reopens(on);
        } finally {
          scene.unmount();
        }
      });

    it("holds the sheet under a page until the page has gone", async () => {
      const { scene, windowsOver, focused } = await opened();
      try {
        scene.press(bar.backTo(words.title));
        await drawn(scene);
        const ios = platform === "ios";
        assert.equal(windowsOver.size, ios ? 1 : 0);
        scene.press(bar.backTo(words.report));
        // A pressed notification closes no sheet while this says so.
        assert.equal(windowsOver.size, ios ? 1 : 0);
        windowsGone(scene);
        assert.equal(windowsOver.size, 0);
        assert.deepEqual(focused, [words.view]);
      } finally {
        scene.unmount();
      }
    });

    for (const [when, restored] of [
      ["", "never"],
      [", back as the photo leaves", "photo"],
      [", back as the page leaves", "page"],
      [", gone, back and gone at once", "flips"],
    ] as const)
      it(`leaves the report whole as access goes with a request's photo open${when}`, async () => {
        const on = await opened();
        const { scene, staff, windows, focused } = on;
        try {
          scene.press(openPhoto);
          await drawn(scene);
          if (platform === "ios") assert.equal(windows.up(), 3);
          assert.ok(theirs(scene.show()) > 0);
          staff(false);
          assert.equal(theirs(scene.show()), 0);
          if (restored === "photo") staff(true);
          if (restored === "flips")
            for (const is of [true, false, true, false]) {
              staff(is);
              assert.equal(theirs(await drawn(scene)), 0);
            }
          assert.equal(theirs(await drawn(scene)), 0);
          if (platform === "ios") {
            assert.deepEqual(focused, []);
            assert.equal(windows.settle(), true, "the photo goes");
            assert.equal(theirs(await drawn(scene)), 0);
            assert.equal(windows.up(), 2);
            assert.equal(windows.moving(), "out", "then the page");
            if (restored === "page") staff(true);
            assert.equal(theirs(await drawn(scene)), 0);
          }
          const link =
            platform === "ios" && ["photo", "page"].includes(restored);
          await works({ ...on, to: link ? words.view : fieldLabel });
          await reopens(on);
        } finally {
          scene.unmount();
        }
      });

    for (const [when, at] of [
      ["the page still coming up", "page"],
      ["the photo still coming up", "photo"],
      ["the photo on its way out", "closed"],
    ] as const)
      it(`leaves the report whole as access goes with ${when}`, async () => {
        const on = await opened();
        const { scene, staff, windows } = on;
        try {
          if (at === "page") {
            scene.press(bar.backTo(words.title));
            backToReport(scene);
            await drawn(scene);
            on.focused.length = 0;
            scene.press(words.view);
          } else {
            scene.press(openPhoto);
            if (at === "closed") {
              await drawn(scene);
              scene.press(t("mobile.work-orders.copy.workOrderCopy.close"));
            }
          }
          scene.show();
          staff(false);
          assert.equal(theirs(scene.show()), 0);
          assert.deepEqual(windows.trouble, []);
          await drawn(scene);
          await works({ ...on, to: fieldLabel });
          await reopens(on);
        } finally {
          scene.unmount();
        }
      });

    it("opens a photo again only once its window has gone, as the connection flickers", async () => {
      const { scene, similar, windows } = await opened();
      try {
        scene.press(openPhoto);
        await drawn(scene);
        similar.online = false;
        scene.show();
        similar.online = true;
        await drawn(scene);
        windowsGone(scene);
        await drawn(scene);
        assert.deepEqual(windows.trouble, []);
        if (platform === "ios") assert.equal(windows.up(), 3);
        scene.press(t("mobile.work-orders.copy.workOrderCopy.close"));
        windowsGone(scene);
        await drawn(scene);
        assert.deepEqual(windows.trouble, []);
        if (platform === "ios") assert.equal(windows.up(), 2);
        assert.ok(said(scene.show()).includes(full.description));
      } finally {
        scene.unmount();
      }
    });

    it("sends a screen reader nowhere once the form has closed", async () => {
      const { scene, windows, focused } = sheet(platform);
      await type(scene, "Seal leaking");
      scene.press(words.view);
      await drawn(scene);
      if (platform === "ios") scene.press(bar.backTo(words.report));
      scene.show();
      if (platform === "ios") assert.equal(windows.moving(), "out");
      scene.unmount();
      windows.settle();
      await settle();
      assert.deepEqual(focused, []);
    });

    it("keeps the bar of the list and of a request just under the status bar", async () => {
      const { scene } = sheet(platform, {}, 1, held[platform]);
      const top = held[platform].topInset;
      const starts = (label: string) => {
        const drawn = scene.show();
        const back = drawn.parts.find(
          (p) =>
            typeof p.type === "function" &&
            p.type.name === "ScreenBar" &&
            (p.props.back as { label: string } | undefined)?.label === label,
        );
        assert.ok(back, label);
        // The stand-in draws one window after another: from its own top.
        const own = drawn.parts
          .filter(
            (p) =>
              typeof p.type === "function" &&
              p.type.name === "Modal" &&
              back.path.startsWith(p.path),
          )
          .sort((a, b) => b.path.length - a.path.length)[0];
        assert.ok(own);
        return scene.at(back).y - scene.at(own).y;
      };
      try {
        await type(scene, "Seal leaking");
        scene.press(words.view);
        await drawn(scene);
        assert.equal(starts(words.report), top);
        scene.press(`${match.description}, ${sentAt}`);
        await drawn(scene);
        assert.equal(starts(words.title), top);
      } finally {
        scene.unmount();
      }
    });

    it("keeps the photos in place at every text size", async () => {
      for (const fontScale of [1, 2, 3.1]) {
        const { scene } = sheet(platform, {}, fontScale);
        try {
          scene.show();
          scene.focus(fieldLabel);
          const photo = (drawn: Drawn) => {
            const add = drawn.parts.find((p) => p.props.label === "Add photo");
            const line = drawn.parts.find(
              (p) => p.props.accessibilityLiveRegion === "polite",
            );
            assert.ok(add && line);
            // From the help line, as the body may have scrolled.
            return Math.round(scene.at(add).y - scene.at(line).y);
          };
          // Focused both times, so the body rests where the field shows.
          await type(scene, "Seal");
          const before = photo(await type(scene, "Seal is"));
          const after = await type(scene, "Seal leaking");
          assert.ok(said(after).includes(words.view));
          assert.equal(photo(after), before, `at ${fontScale}×`);
        } finally {
          scene.unmount();
        }
      }
    });

    it("takes the link away with the connection and with other words", async () => {
      const { scene, similar } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        similar.online = false;
        scene.show();
        const gone = said(await drawn(scene));
        assert.ok(gone.includes(DELIVERY));
        assert.ok(!gone.includes(words.view));
        similar.online = true;
        scene.show();
        assert.ok(said(await drawn(scene)).includes(words.view));
        similar.matches = () => new Promise(() => {});
        const other = said(await type(scene, "Guard rattles"));
        assert.ok(other.includes(DELIVERY));
        assert.ok(!other.includes(words.view));
      } finally {
        scene.unmount();
      }
    });

    it("offline: the list says so, loads again by itself, and the report stays", async () => {
      const { scene, similar } = sheet(platform);
      try {
        await type(scene, "Seal leaking");
        const { matches } = similar;
        similar.online = false;
        similar.matches = async () => ({ kind: "unreachable" });
        scene.press(words.view);
        assert.ok(
          said(await drawn(scene))
            .join(" ")
            .includes(words.connect),
        );
        similar.online = true;
        similar.matches = matches;
        scene.show();
        assert.ok(said(await drawn(scene)).includes(match.description));
      } finally {
        scene.unmount();
      }
    });
  });

it("a report without staff access keeps the help above the field and looks for nothing (#1693)", async () => {
  let asks = 0;
  const { scene, staff } = sheet("ios", {
    matches: async () => {
      asks++;
      return { kind: "ok", value: [match] };
    },
  });
  staff(false);
  try {
    scene.show();
    scene.focus(fieldLabel);
    scene.type("Seal leaking");
    await settle();
    const drawn = scene.show();
    assert.equal(asks, 0);
    const at = (text: string) =>
      drawn.parts.findIndex((p) => p.props.children === text);
    assert.ok(at(DELIVERY) >= 0 && at(DELIVERY) < at(fieldLabel));
    assert.ok(!said(drawn).includes(words.view));
    const input = drawn.parts.find(
      (p) => p.props.accessibilityLabel === fieldLabel && p.props.onChangeText,
    );
    assert.ok(input);
    assert.equal(input.props.accessibilityHint, undefined);
  } finally {
    scene.unmount();
  }
});

for (const [platform, fontScale] of [
  ["ios", 1],
  // Accessibility Medium.
  ["ios", 1.643],
  ["android", 1],
] as const)
  describe(`the line under What's wrong? over the keyboard on ${platform} at ${fontScale}x (#1693)`, () => {
    /** Where the line shows and where the bar over the keyboard starts. */
    const clear = (scene: Scene, drawn: Drawn, text: string) => {
      const { input, bar: foot, scroll } = partsOf(drawn);
      const shown = reachable(drawn);
      // The link by its whole target, the help by its words.
      const link =
        shown.find((p) => p.type === "Press" && p.props.label === text) ??
        shown.find((p) => p.type === "HumText" && p.props.children === text);
      assert.ok(link, text);
      const line = scene.at(link);
      const box = scene.at(input);
      const bar = scene.at(foot).y;
      const at = `box ${box.y}-${box.y + box.height}, line ${line.y}-${line.y + line.height}, body from ${scene.at(scroll).y}, bar ${bar}`;
      assert.ok(line.y + line.height <= bar + 0.5, `under the bar: ${at}`);
      assert.ok(box.y >= scene.at(scroll).y - 0.5, `under the header: ${at}`);
      return at;
    };
    const draft = "Motor bearing rattles at startup";

    it("shows whole as the keyboard comes, and once a match arrives after it", async () => {
      let answer: (
        value: Awaited<ReturnType<SimilarAccess["matches"]>>,
      ) => void = () => {};
      const { scene } = sheet(
        platform,
        { matches: () => new Promise((done) => (answer = done)) },
        fontScale,
        held[platform],
      );
      try {
        scene.show();
        scene.focus(fieldLabel);
        clear(scene, scene.keyboardUp(), DELIVERY);
        scene.type(draft);
        clear(scene, await drawn(scene), DELIVERY);
        answer({ kind: "ok", value: [match] });
        await settle();
        clear(scene, await drawn(scene), words.view);
      } finally {
        scene.unmount();
      }
    });

    it("shows whole as the keyboard comes back to a found match, and as the draft grows", async () => {
      const { scene, similar } = sheet(platform, {}, fontScale, held[platform]);
      try {
        await type(scene, draft);
        clear(scene, scene.keyboardUp(), words.view);
        scene.keyboardDown();
        clear(scene, scene.keyboardUp(), words.view);
        const { matches } = similar;
        const never = () => new Promise<never>(() => {});
        similar.matches = never;
        scene.type([draft, "Louder", "Hot", "Smells", "Stops"].join("\n"));
        clear(scene, scene.show(), DELIVERY);
        // Asked for again once typing pauses.
        similar.matches = matches;
        let grown = await drawn(scene);
        for (let i = 0; i < 200 && !said(grown).includes(words.view); i++) {
          await new Promise((done) => setTimeout(done, 25));
          grown = await drawn(scene);
        }
        clear(scene, grown, words.view);
        if (fontScale === 1) return;
        // No room for all three: the label gives way, never the line.
        similar.matches = never;
        scene.type(Array(7).fill(draft).join("\n"));
        const tall = await drawn(scene);
        clear(scene, tall, DELIVERY);
        const { label, scroll } = partsOf(tall);
        assert.ok(scene.at(label).y < scene.at(scroll).y);
      } finally {
        scene.unmount();
      }
    });
  });

/** A phone in display size Largest: a Pixel 7's 320dp. */
const narrow = {
  width: 320,
  height: 711,
  topInset: 24,
  bottomInset: 24,
  keyboard: 280,
};
/** The same width on a shorter phone. */
const short = { ...narrow, height: 640, keyboard: 260 };

// The device review's sizes, where the three-line box and the link are taller
// than what the keyboard leaves of the sheet.
for (const [platform, fontScale, phone, name] of [
  ["ios", 2.75, held.ios, "402pt"],
  ["ios", 3.1, held.ios, "402pt"],
  ["android", 2, narrow, "320dp"],
  ["android", 2, short, "320dp, short"],
] as const)
  describe(`the link and the line being typed, on ${platform} ${name} at ${fontScale}x (#1693)`, () => {
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `Seal leaking ${i}`).join("\n");
    /** The link whole, and the caret's line, between the header and the bar. */
    const clear = (scene: Scene, text: string = words.view) => {
      const drawn = scene.show();
      const { input, bar: foot, scroll } = partsOf(drawn);
      const shown = reachable(drawn);
      const line =
        shown.find((p) => p.type === "Press" && p.props.label === text) ??
        shown.find((p) => p.type === "HumText" && p.props.children === text);
      assert.ok(line, text);
      const [link, box, caret] = [
        scene.at(line),
        scene.at(input),
        scene.caret(),
      ];
      const [top, bottom] = [scene.at(scroll).y, scene.at(foot).y];
      const at = `header ${top}, box ${box.y}-${box.y + box.height}, caret ${caret.y}-${caret.y + caret.height}, link ${link.y}-${link.y + link.height}, bar ${bottom}`;
      // At the largest size the help is three lines, a little more than one
      // typed line leaves. The link is two, and always whole.
      const under = text === DELIVERY && fontScale > 3 ? 12 : 0.5;
      assert.ok(link.y + link.height <= bottom + under, `link: ${at}`);
      assert.ok(link.y >= top - 0.5, `link: ${at}`);
      assert.ok(caret.y >= Math.max(box.y, top) - 0.5, `caret: ${at}`);
      assert.ok(
        caret.y + caret.height <= Math.min(box.y + box.height, bottom) + 0.5,
        `caret: ${at}`,
      );
      return box.height;
    };

    for (const count of [1, 3, 8, 20])
      it(`shows both as the keyboard comes, with the caret at the start, middle and end of ${count} lines`, async () => {
        const { scene } = sheet(platform, {}, fontScale, phone);
        try {
          await type(scene, lines(count));
          const places = new Set([0, count >> 1, count - 1]);
          for (const line of places) {
            scene.caretOn(line);
            scene.keyboardUp();
            clear(scene);
            for (const to of places) {
              scene.caretOn(to);
              clear(scene);
            }
            scene.keyboardDown();
          }
        } finally {
          scene.unmount();
        }
      });

    it("shows both as the link comes to a field in use, and as the draft grows", async () => {
      let answer: (
        value: Awaited<ReturnType<SimilarAccess["matches"]>>,
      ) => void = () => {};
      const { scene } = sheet(
        platform,
        { matches: () => new Promise((done) => (answer = done)) },
        fontScale,
        phone,
      );
      try {
        scene.show();
        scene.focus(fieldLabel);
        scene.keyboardUp();
        clear(scene, DELIVERY);
        scene.type(lines(6));
        await drawn(scene);
        clear(scene, DELIVERY);
        scene.caretOn(2);
        answer({ kind: "ok", value: [match] });
        await settle();
        await drawn(scene);
        clear(scene);
      } finally {
        scene.unmount();
      }
    });

    it("shows both as the keyboard and the text size change, and the whole box again after", async () => {
      const { scene } = sheet(platform, {}, fontScale, phone);
      try {
        await type(scene, lines(3));
        const whole = scene.at(partsOf(scene.show()).input).height;
        scene.caretOn(1);
        scene.keyboardUp();
        clear(scene);
        scene.keyboardTall(phone.keyboard - 30);
        clear(scene);
        scene.keyboardTall(phone.keyboard);
        clear(scene);
        scene.textSize(1);
        assert.ok(clear(scene) >= 3 * 22);
        scene.textSize(fontScale);
        clear(scene);
        const { input } = partsOf(scene.keyboardDown());
        assert.ok(Math.abs(scene.at(input).height - whole) < 1);
      } finally {
        scene.unmount();
      }
    });

    it("leaves a guest's box whole, with its label, as before", async () => {
      const { scene, staff } = sheet(platform, {}, fontScale, phone);
      try {
        staff(false);
        await type(scene, lines(1));
        const whole = scene.at(partsOf(scene.show()).input).height;
        const { input, bar: foot } = partsOf(scene.keyboardUp());
        const box = scene.at(input);
        assert.ok(Math.abs(box.height - whole) < 1);
        assert.ok(box.y + box.height <= scene.at(foot).y + 0.5);
      } finally {
        scene.unmount();
      }
    });

    it("lets go of the box as access goes, and holds it again once it is back", async () => {
      const { scene, staff } = sheet(platform, {}, fontScale, phone);
      try {
        await type(scene, lines(3));
        const whole = scene.at(partsOf(scene.show()).input).height;
        scene.keyboardUp();
        clear(scene);
        staff(false);
        await drawn(scene);
        const free = scene.at(partsOf(scene.show()).input).height;
        assert.ok(Math.abs(free - whole) < 1);
        staff(true);
        await drawn(scene);
        clear(scene);
      } finally {
        scene.unmount();
      }
    });
  });

for (const [platform, fontScale, phone] of [
  ["ios", 2.2, held.ios],
  ["android", 2, { ...narrow, keyboard: 260 }],
] as const)
  it(`keeps the whole box and the link where both fit, and the label gives way, on ${platform} at ${fontScale}x (#1693)`, async () => {
    const { scene } = sheet(platform, {}, fontScale, phone);
    try {
      await type(scene, "Seal leaking\nLouder\nHot");
      const whole = scene.at(partsOf(scene.show()).input).height;
      const drawn = scene.keyboardUp();
      const { input, label, scroll, bar: foot } = partsOf(drawn);
      const box = scene.at(input);
      const link = reachable(drawn).find((p) => p.props.label === words.view);
      assert.ok(link);
      assert.equal(box.height, whole);
      assert.ok(box.y >= scene.at(scroll).y - 0.5);
      const ends = scene.at(link).y + scene.at(link).height;
      assert.ok(ends <= scene.at(foot).y + 0.5);
      assert.ok(scene.at(label).y < box.y);
    } finally {
      scene.unmount();
    }
  });
