import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { type SiteRequest, similarRequestsCopy as words } from "@hum/session";
import type { SimilarAccess } from "../src/requests/SimilarRequests.tsx";
import * as statesModel from "../src/shell/states-model.ts";
import { bar, noConnection } from "../src/sites/copy.ts";
import type { Drawn } from "./render-bar.ts";
import {
  fieldLabel,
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
  const scene = reportScene({
    platform,
    fontScale,
    files: [
      "requests/SimilarRequests.tsx",
      "requests/MyRequests.tsx",
      "requests/RequestPhotos.tsx",
      "locations/LocationRow.tsx",
      "shell/states.tsx",
    ],
    more: {
      ...session,
      ...statesModel,
      noConnection,
      PhotoCamera: ({ onTaken }: { onTaken: typeof take }) => {
        take = onTaken;
        return null;
      },
      // One name for two files' words: the page's own, and the state's.
      words: { ...words, state: { sent: t("mobile.requests.mine.sent") } },
      AccessibilityInfo: {
        announceForAccessibility: (text: string) => announced.push(text),
      },
    },
    props,
  });
  return {
    scene,
    similar,
    announced,
    sent,
    /** The person is staff at the site, or no longer is, on the same open sheet. */
    staff: (is: boolean) => {
      props.similar = is ? similar : undefined;
    },
    photo: (uri: string) => take(uri),
  };
}

const drawn = async (scene: Scene) => {
  scene.show();
  await settle();
  return scene.show();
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
        scene.press(bar.backTo(words.report));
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
        scene.press(bar.backTo(words.report));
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
          scene.press(bar.backTo(words.report));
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
          const before = photo(scene.type("Seal is"));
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
