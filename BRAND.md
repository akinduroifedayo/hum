# Hum Blue

Direction A, working brand system. The launch materials from December 6 are the historical baseline. This update covers product identity, application icons, navigation, typography and colour. The safety and photography guidance below still applies.

## 1. The idea

- **Idea:** a healthy plant hums, and Hum keeps it that way.
- **Promise:** steady work, nothing lost, yours to keep.
- **Personality:** steady, exact, on the floor, open.
- **Two registers:**
  - *Persuade* on touchpoints: the page, listings, print and social. The brand leads here.
  - *Operate* in the app. Brand shows only in precise details: the logo, empty states and first run.

## 2. The machine tag

A cut shoulder, a punched hole and a rounded lowercase h identify Hum. The clipped corner tells the tag apart from a document or a padlock. The lowercase wordmark repeats the shoulder of the h in the u and m. Leave one quarter of the tag height clear around the lockup.

- Use [horizontal blue](brand/logo/hum-lockup-horizontal-blue.svg) on a light surface and [ice](brand/logo/hum-lockup-horizontal-ice.svg) on a dark surface. Use the stacked versions where width is limited.
- Use the 24 × 32 master above 16 px. At exactly 16 px use the pixel-aligned cut with the square hole. The 16 px mark fits a 16 × 16 viewport.
- Use the [app icon](brand/app-icon/app-icon.svg) with no extra rounding. The platform supplies its own mask. Android uses separate foreground, background and monochrome layers.
- The original violet, lilac and porcelain filenames remain for compatibility. New placements should use blue, ice, white or black.

## 3. Colour

| Use | Day | Night |
|---|---|---|
| Primary button | #304FD3 | #304FD3 |
| Button label | #FFFFFF | #FFFFFF |
| Selected ink | #304FD3 | #9CB6FF |
| Selected ground | #E9EEFF | #24365F |
| Canvas | #F4F6FA | #10151F |
| Record | #FFFFFF | #161D2A |
| Heading | #192239 | #EFF4FF |
| Secondary | #606D83 | #ADBBD2 |
| Divider | #E3E7ED | #2D3749 |

Use the semantic roles in [tokens.ts](packages/tokens/src/tokens.ts). The contrast table in [DESIGN.md](DESIGN.md) records foreground and ground for both modes. Existing violet identifiers are compatibility names. Keep green for successful checks, amber for attention and red for stoppages or failures. Pair status with a label and a symbol.

## 4. Type

Geist carries titles, controls and reading text. Use tabular numerals for quantities, costs and time. Preserve the monospace treatment of short identifiers. The outlined lowercase logo is a separate drawing. Avoid resetting product names in all caps.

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

## 6. Legacy illustration reference (original print palette): crew at the machine, in Plate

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
| `brand/logo/` | `hum-mark-*`, `hum-mark-16-*` (16 px cut), `hum-lockup-horizontal-*`, `hum-lockup-stacked-*` and `hum-wordmark-*`, in blue, ice, black and white. The seam studies are archival. All are vector, with the wordmark outlined. Bounds are tight, so add clear space around them. |
| `brand/app-icon/` | `app-icon.svg` (full-bleed square: iOS and Expo apply the mask), `app-icon-rounded.svg` (for docs, listings and slides), `app-icon-dark.svg`, `app-icon-tinted.svg`, `app-icon-small.svg` (16 px cut), `android-adaptive-{foreground,background,monochrome}.svg` (108 dp canvas), `maskable.svg`, `favicon.svg` (16 px cut, Lilac in dark mode). |
| `brand/app-icon/png/` | `app-icon-1024.png`, `app-icon-dark-1024.png`, `app-icon-tinted-1024.png`, `android-adaptive-foreground-1024.png`, `android-adaptive-monochrome-1024.png`, `play-store-512.png`, `apple-touch-icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `favicon-32.png`, `favicon-16.png`. Expo builds every other iOS and Android size from the 1024 sources. |
| `brand/icons/` | The 24 starter icons, outline, `currentColor`, 1.75 stroke. |
| `brand/plate/machines/` | Pump, motor, conveyor and panel, each `-on-white`, `-on-porcelain` and `-on-violet`. |
| `brand/plate/scenes/` | `empty` (motor, technician), `onboard` (locked-out panel, electrician and mechanic) and `landing` (conveyor, planner, technician and shift lead), each on the three grounds. |
| `brand/plate/crew/` | The five roster figures on a Lilac 100 disc, `-on-white` and `-on-porcelain`. |

- **Source of truth:** the Paper brand file (R8 page, sheets 57–72). Change a drawing there first, then re-export.
- **App wiring:** hooking these into the app (Expo `icon`, `adaptiveIcon`, the web favicon and manifest) is the builder's call. This PR adds files only.
