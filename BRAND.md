# BRAND.md: the Hum brand

**Status:** locked by Ife on 2026-12-06. Written by the design lead from the final brand set: sheets 57–72 on the [R8 page of the Paper brand file](https://app.paper.design/file/01M948RD737MN62V8KMDMM05RJ/p-7-0). The decisions behind it are in `specs/hum-brand-and-landing.md`.

This file covers how Hum looks and sounds on its touchpoints: the landing page, app store listings, docs, slides, print, labels and stickers. Source assets are in [`brand/`](brand/).

**The product UI is not covered here.** Product screens still follow `DESIGN.md` and `@hum/tokens`. That stays true until the colour-splash pass after the build or pilot, which gets its own spec. Nothing in this file is a token, so never copy a hex from it into app code.

## 1. The idea

- **Idea:** a healthy plant hums, and Hum keeps it that way.
- **Promise:** steady work, nothing lost, yours to keep.
- **Personality:** steady, exact, on the floor, open.
- **Two registers:**
  - *Persuade* on touchpoints: the page, listings, print and social. The brand leads here.
  - *Operate* in the app. Brand shows only in precise details: the logo, empty states and first run.

## 2. Logo: the Asset tag

The logo is the tag that Hum prints for every machine, with an h built from nine modules and a Barlow wordmark beside it. It is signed off as final (sheets 57–58).

### Construction (32-unit grid, 1 module = 4 units)

| Part | Rule |
|---|---|
| Body | 24 × 32 units with 4-unit corners. It hangs straight and never rotates at rest. The one swing in the logo reveal is the only exception (section 9). |
| Eyelet | A 4-unit circle centred 5 units from the top. It is always open, so the ground shows through. |
| The h | Nine 4-unit modules on a 4-unit pitch, 6 units off the foot. It is a cut-out, never filled. Seams between the modules (0.5 unit) show only at 96 px and up (`hum-mark-seams-*.svg`). Below that the h is solid. |
| Wordmark | "Hum" in Barlow Semi Condensed 700, +1% tracking, sentence case. Use the outlined SVGs and never retype it. |
| Horizontal lockup | Tag, then word. The gap between them is 0.16 × the tag box height, and the word's baseline sits just above the tag's foot. This is the primary lockup. |
| Stacked lockup | The word is centred under the tag, with a gap of 0.14 × the tag height. Use it where the space is square or tall. |

### Clear space and minimum sizes

- **Clear space:** x = 8 units (a third of the tag's width) on every side of the mark and of every lockup. Nothing enters it: no text, edges, rules or other logos.

| Use | Minimum |
|---|---|
| Mark | 16 px / 6 mm. At exactly 16 px, use the pixel cut (`hum-mark-16-*.svg`): a 12 × 16 body, 2 px corners, a square 2 px eyelet and 2 px strokes, with no anti-aliased edges. |
| Horizontal lockup | Tag 20 px / 8 mm tall, about 66 px wide. |
| Stacked lockup | Tag 32 px / 12 mm tall, so the word is at least 20 px. |
| Seamed h | 96 px and up only: large print and signage. |

### Colour versions

The tag and the word are always one colour. Six versions are allowed:

| Version | Logo on ground | Use |
|---|---|---|
| Primary | Violet 700 on Porcelain | Default on light grounds. |
| On violet | Porcelain on Violet 700 | Violet bands and the app icon. |
| Reversed | Lilac 200 on Violet 950 | The brand's night: marketing, social, print. |
| On marigold | Violet 950 on Marigold 300 | Rare. Only where Marigold is already the ground. |
| One colour, dark | Black | Fax, stamp, etch. |
| One colour, light | White | Vinyl, and on top of a solid Violet plate over a photo. |

### Misuse

Never do any of these to the logo:

- Rotate the tag. It hangs straight.
- Stretch it, squash it, or change the word's tracking.
- Use a status colour on it.
- Outline the tag or close the eyelet.
- Add shadows, gradients or bevels.
- Retype the word, or set it in capitals.
- Put the word first, or stack the parts sideways.
- Place it on a busy photo without a solid plate behind it.

### App icon

- **Design:** a Violet 700 ground with a Porcelain tag at 62% of the icon height. This keeps Marigold for actions.
- **No extras:** no frame, gradient or added detail.
- **Dark variant:** a Lilac 200 tag on Violet 950.
- **Tinted variant (iOS):** a greyscale source, white tag on black.
- **Android adaptive icon:** a Porcelain tag on a Violet background. The tag is 50% of the 72 dp safe zone.
- **20 px and below:** the icon switches to the 16 px cut.

## 3. Colour: Violet Enamel

### Roles

| Role | Colour | Hex | Use | Never |
|---|---|---|---|---|
| The message | Violet 700 | `#3D2594` | Wordmark, headlines, label header, brand fields. | Status. |
| Drawings and reverse | Lilac 200 | `#D7BEFF` | Illustration, the reverse mark on dark. | Text on a light ground (about 1.5:1). |
| The action | Marigold 300 | `#F5BD54` | One call to action per view, the label's scan strip. Text on it is Violet 950. | Any state. It sits only 4.7 ΔE00 from dark Amber, so it never marks one. |
| Daylight ground | Porcelain 50 | `#F7F3EC` | Page ground, label stock. | — |

- **Brand night:** Violet 950 `#1A1033`, for marketing, social and print.
- **Neutral night:** Porcelain 950 `#15121C`, for long reading. The product's dark theme will start from it.
- **The action on the neutral night** turns Porcelain, so Marigold never has to glow.

### Area mix on brand surfaces

These shares exclude photos and type:

```chart
type: pie
title: Area mix on brand surfaces
unit: %
colour,share
Porcelain,52
Violet,24
Lilac,10
Violet 950,8
Marigold,6
```

### Ramps

These are OKLab steps between the locked anchors. They are primitives for brand work, not app tokens.

| Step | Violet | Marigold | Porcelain |
|---|---|---|---|
| 50 | `#F8F4FF` | `#FFF9EC` | `#F7F3EC` ground |
| 100 | `#EEE4FF` | `#FDEDD0` | `#EFE9DF` |
| 200 | `#D7BEFF` Lilac | `#FAD697` | `#D2CCC5` |
| 300 | `#BB9CFF` | `#F5BD54` action | `#B5B0AC` |
| 400 | `#9B78F2` | `#D3A246` | `#9A9594` |
| 500 | `#7B55DE` | `#B28737` | `#7F7A7C` |
| 600 | `#5C38BE` | `#926E2A` | `#656165` |
| 700 | `#3D2594` Violet | `#74551D` | `#4C494F` |
| 800 | `#2F1D71` | `#573D10` | `#35323A` |
| 900 | `#22154F` | `#3B2705` | `#1F1C26` |
| 950 | `#1A1033` night | `#2E1D02` | `#15121C` ink |

- **Locked anchors:** Violet 100, 200, 700, 900 and 950, Marigold 300 and Porcelain 50.
- **Print and illustration only:** Marigold 600–800.

### Approved text pairs (WCAG AA needs 4.5:1)

| Text on ground | Ratio |
|---|---|
| Porcelain 950 on Porcelain | 16.7:1 |
| White on Violet 700 | 11.1:1 |
| Lilac 200 on Violet 950 | 10.9:1 |
| Violet 950 on Marigold 300 | 10.5:1 |
| Violet 700 on Porcelain | 10.0:1 |
| Lilac 100 on Violet 700 | 9.1:1 |

Lilac and Marigold are never text on a light ground.

### Brand vs status

- **Status colours stay separate.** The status colours (Cobalt, Emerald, Amber, Crimson in `DESIGN.md`) are not part of the brand palette and keep their meanings.
- **Brand colour never signals state.** It never says ready, late, blocked or selected.
- **Status never decorates.** Keep status colours out of illustrations, photo treatments and the logo.
- **Status needs more than colour.** Red and Amber look alike to people with red-green colour blindness (deutan), so wherever status appears, an icon and a word carry it too.

## 4. Type

| Face | Weights | Use |
|---|---|---|
| Barlow Semi Condensed | 600, 700 | Display only, from 20 px up: headlines, the wordmark, asset IDs on labels and stickers. It is condensed like plant signage, so a long asset name stays on one line. Never body text, buttons or UI. |
| Geist | 400, 500, 600 | Body, buttons, forms, captions. |
| JetBrains Mono | 500 | IDs, times, readings and counts, and nothing else, so every number in a column lines up. |

- **Scale:** ratio 1.25 from a 16 px base: 13 · 16 · 20 · 25 · 31 · 39 · 49.
- **Tracking:** Barlow −0.5% at 49 px and up. Geist 0. Mono +2%.
- **Example:** "Keep the record with the machine." in Barlow 700, then "Scan the asset tag to see the machine's work history and what's due next." in Geist 400, with `WO-1068 · 06:00–18:00 · 14,280 hr` in Mono.

All three faces are free under the SIL Open Font License from Google Fonts or their own repositories. The wordmark SVGs are outlined, so they need no font.

## 5. Icons

- **Grid:** 24 × 24 with 2 px padding and a 20 px live area. Keylines: circle 20, square 18, portrait 16 × 20, landscape 20 × 16.
- **Stroke:** 1.75 px at 20 and 24, 1.5 px at 16, 2 px at 32. Round caps and joins, with one weight per icon.
- **Shape:** 2 px outer radius on boxes, 1 px on small parts. Use 0°, 45° and 90° angles first, and curves only where the object is round.
- **Outline only:**
  - A selected tab is the same outline on a Lilac 100 pill, never a filled glyph.
  - Filled shapes belong to the status icon set, which keeps its own colours and silhouettes.
- **Colour:**
  - Violet 700 or Ink on light; Lilac 200 or Porcelain on dark.
  - Never a status colour.
  - Meaningful icons hold at least 3:1 against their ground.
- **Size tokens:** 16, 20, 24 and 32. Touch targets stay 44 pt (iOS) and 48 dp (Android) whatever the glyph size. Icon-only buttons get an accessible name.
- **Starter set:** 24 icons in [`brand/icons/`](brand/icons/), drawn with `currentColor`.

## 6. Illustration: crew at the machine, in Plate

Plate draws real crews at real machines in flat enamel shapes. There is no mascot.

### Style

- **Shapes:** circles, rounded rectangles, polygons and round-capped limbs. No outlines, gradients or shadows.
- **Seams:** a 2 px gap in the ground colour between touching shapes (3 px on landing art). The seam separates parts without drawing a line.
- **Colour:**
  - Clothes and machines come from the Violet ramp (400–900).
  - Marigold is for hi-vis and for one accent at the point of action, such as the tag, the coupling or the isolator.
  - Skin and hair come from an illustration-only set:
    - Skin: `#F3D5BF` `#E2AE87` `#C58A5F` `#8C5A3C` `#5A3826`.
    - Hair: `#231914` `#5E4029` `#9E968E` `#B88E63`.
  - Never a status colour.
- **Ground:**
  - On light grounds: a Lilac 100 disc on a thin Lilac 200 floor line.
  - On Violet: the disc drops out, the seams turn Violet, clothes move up the ramp (Violet 200–400) and trousers go to Violet 950, so every figure still separates from the ground.
- **Size:** a scene reads down to 96 px wide. Below that, use an icon, not a scene.
- **Seams must match the ground.** `brand/plate/` has each drawing for white, Porcelain and Violet grounds. Use the file that matches the ground it sits on.

### Safety gear (every scene)

| Gear | Rule |
|---|---|
| Hard hat | Always, for everyone on the floor. White or Marigold. White hats sit on a tinted ground (the disc, Porcelain or Violet), never on white. |
| Safety glasses | Always. Light lenses with a thin frame. Never a dark band: on darker skin it reads as a mask. |
| Hi-vis | Always. A Marigold vest with two light reflective bands. |
| Gloves | Whenever hands are on a machine or a tool. |
| Ear defenders | When the machine in the scene is running (motor, conveyor). Not at a locked-out panel. |
| Lockout | A padlock and tag on the isolator whenever someone works on a panel. The tag is Marigold, never status red. |

No pose may break a safety rule.

### Crew mix

- **The roster:** five example people, all invented.

  | Role | Person |
  |---|---|
  | Technician | Woman, 30s, mid build |
  | Electrician | Man, 60s, broad build |
  | Planner | Woman, 20s, slim build |
  | Mechanic | Man, 40s, large build |
  | Shift lead | Woman, 50s, mid build |

- **Mix within each scene:** gender, age, build and skin tone, so no figure is a clone of the default.
- **Faces stay plain.** No features and no caricature, so anyone can be on the crew.
- **No implied identity.** Drawn people are never presented as real customers, with no names, quotes or companies attached.

### Machines rotate

- **Kit machines:** the pump, motor, conveyor and panel. No single machine is the brand.
- **Defaults:**
  - Empty states: the motor, running, with ear defenders on.
  - Onboarding: the locked-out panel.
  - Marketing: the conveyor.
- **Asset tags** hang where real ones do.

### Before a scene ships

Plant-floor workers still need to check that the safety gear and the crew mix read right. That check is open in the spec.

## 7. Callouts and photos

### Numbered callouts

- **Purpose:** callouts point at the thing, and the caption explains it.
- **Circles:**
  - 1.5 px stroke with Mono numerals.
  - Filled with the ground colour, so leader lines don't run through them.
  - At least 24 px on screen and 5 mm in print.
- **Numbering:** count left to right, then top to bottom. Never more than 6 in one drawing.
- **Catalogue framing:** the catalogue number top left, the asset ID top right and the Barlow name below, the way a parts manual labels a drawing.

### Photos

- **Do:**
  - Real plants and real crews, shot on site with permission.
  - Working light: daylight, high bays, task lamps. Leave the shadows in.
  - The machine in sharp focus, with people doing the job and not looking at the lens.
  - Correct PPE for the task and the site, every time.
  - The logo on a solid Violet plate in a top or bottom corner. Text on a solid Violet 950 band.
- **Don't:**
  - Stock smiles, handshakes in hard hats, or people pointing at screens.
  - CGI factories, glowing HUD overlays or robots.
  - Colour washes or duotones in Violet. Grade for neutral, slightly warm.
  - Gradient scrims behind text, or the logo straight on a busy photo.
  - Status colours anywhere in a photo treatment.
- **Crops:** 16:9 bands, 4:5 social, 1:1 tiles. Keep the hands and the machine in frame, and crop heads before tools.
- **One hero per page:** a photo or a Plate scene, not both. Drawings explain; photos prove.
- **Until there is a real shoot:** generated photos are allowed per the spec, but they must be art-directed and specific to maintenance work, and the design lead signs off every one.

## 8. Labels and stickers

- **Asset label:**
  - Polyester or anodised aluminium, UV-stable for a plant floor.
  - The QR sits on white with a 4-module quiet zone. It holds `HUM:D02:P-218` as a placeholder until the real scheme is set.
  - No illustration on the label: it has to scan and survive grease.
- **Hard-hat sticker:**
  - A Porcelain keyline so it reads on any shell colour.
  - Check the helmet maker's guidance on adhesive labels before printing, and keep clear of the maker's and rating labels.
- **Before print:** proofs on real stock and a scan from a physical print are still open in the spec.

## 9. Motion

Hum moves like a machine that's running well: it starts cleanly, settles once, then holds still. Nothing loops for attention.

### Tempo and easing

| Duration | Use |
|---|---|
| 0 ms | Status changes, counts, readings. Facts don't animate. |
| 120 ms | Press feedback, toggles, icon swaps. |
| 200 ms | Menus, tooltips, small reveals. The reduced-motion fade. |
| 280 ms | Default entrance. |
| 500 ms | Marketing sections, first-run screens. |
| 900 ms | The logo reveal only. Nothing else is this long. |

- **Easing:**
  - `hum-out` `cubic-bezier(0.23, 1, 0.32, 1)` for anything entering or responding.
  - `hum-in-out` `cubic-bezier(0.65, 0, 0.35, 1)` for things already on screen moving to a new place.
- **Exits** run at 75% of the entrance, all at once.
- **Springs** (bounce 0.15) only for the tag settle and for drags that let go.
- **Nothing is linear.** No line draws on at constant speed.

### Signature moments

1. **Logo reveal (900 ms).** For marketing, the splash and video end cards, once per visit.
   - The tag swings on its eyelet from −9° to 0° with a 6 px drop.
   - The word fades in with an 8 px slide from the tag.
   - The tagline fades in.
   - In the app it never plays on launch after first run: the OS splash shows the static mark.
2. **Plate scene build (560 ms).** For empty states, onboarding and marketing sections, once per view.
   - The disc fades in (200 ms).
   - The machine rises 8 px and fades in (280 ms, `hum-out`). It leads.
   - Figures fade in and rise 6 px, 60 ms apart, at most 3.
   - The Marigold accent fades in last (120 ms).
   - Then it holds still: figures never wave, and machines never spin or vibrate.
3. **Long-wait loader.** Only for waits over 2 s, such as first sync or a big export.
   - One kit machine at a time crossfades to the next every 1.2 s, under the still tag.
   - Short waits use a plain progress bar.

### Reduced motion and app lists

- **Reduced motion:** every moment collapses to a 200 ms fade. The loader shows one machine, still. A scene already seen this session appears with no motion.
- **App lists:** no stagger in app lists. Status never animates.

## 10. Voice

**Steady. Exact. On the floor.** Say what the machine needs, in the words the crew uses.

- **Plain and confident, no hype.**
  - Say: "Keep the record with the machine."
  - Not: "Revolutionise your maintenance."
- **Name the thing.** Say "pump P-218", not "your asset".
- **No jokes about safety.** The floor runs on lockouts and permits.
- **No exclamation marks.**
- **Honest claims only.** Every claim maps to a spec rule or a shipped feature.
- **Examples:**
  - "Scan the tag, see what's due, start the work. It keeps working when the plant Wi-Fi doesn't."
  - "Every machine keeps its own record."

## 11. Not part of the brand

These were explored and dropped. Don't use them as a motif, a hero layer or a default:

- **The steady trace** (the "running steady" wave). A wave appears only where the app charts a real sensor reading.
- **The pump line drawing.** It is not the default machine and not a hero layer, including behind the hero.
- **The mascot** (the tag with eyes and arms).
- **The Stencil and Field sketch illustration styles.**
- **Petrol and plum** (the earlier palette), the Wave H and Tuning fork marks, and the "tag-as-h + um" wordmark.
- **Raster character explorations.** They are labelled not for use. All final art is vector from the Plate kit.
- **Generic SaaS dressing:** gradient blobs, floating AI sparkles, glassmorphism, coloured edge borders on cards, gradient scrims behind text.

## 12. Assets in `brand/`

| Folder | Files |
|---|---|
| `brand/logo/` | `hum-mark-*`, `hum-mark-16-*` (16 px cut), `hum-lockup-horizontal-*`, `hum-lockup-stacked-*` and `hum-wordmark-*`, each in `violet`, `porcelain`, `lilac`, `violet-950`, `black` and `white` (see section 2 for each one's ground). `hum-mark-seams-*` for 96 px and up. All are vector, with the wordmark outlined. Bounds are tight, so add clear space around them. |
| `brand/app-icon/` | `app-icon.svg` (full-bleed square: iOS and Expo apply the mask), `app-icon-rounded.svg` (for docs, listings and slides), `app-icon-dark.svg`, `app-icon-tinted.svg`, `app-icon-small.svg` (16 px cut), `android-adaptive-{foreground,background,monochrome}.svg` (108 dp canvas), `maskable.svg`, `favicon.svg` (16 px cut, Lilac in dark mode). |
| `brand/app-icon/png/` | `app-icon-1024.png`, `app-icon-dark-1024.png`, `app-icon-tinted-1024.png`, `android-adaptive-foreground-1024.png`, `android-adaptive-monochrome-1024.png`, `play-store-512.png`, `apple-touch-icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `favicon-32.png`, `favicon-16.png`. Expo builds every other iOS and Android size from the 1024 sources. |
| `brand/icons/` | The 24 starter icons, outline, `currentColor`, 1.75 stroke. |
| `brand/plate/machines/` | Pump, motor, conveyor and panel, each `-on-white`, `-on-porcelain` and `-on-violet`. |
| `brand/plate/scenes/` | `empty` (motor, technician), `onboard` (locked-out panel, electrician and mechanic) and `landing` (conveyor, planner, technician and shift lead), each on the three grounds. |
| `brand/plate/crew/` | The five roster figures on a Lilac 100 disc, `-on-white` and `-on-porcelain`. |

- **Source of truth:** the Paper brand file (R8 page, sheets 57–72). Change a drawing there first, then re-export.
- **App wiring:** hooking these into the app (Expo `icon`, `adaptiveIcon`, the web favicon and manifest) is the builder's call. This PR adds files only.
