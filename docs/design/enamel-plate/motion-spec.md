# Hum motion spec · B Enamel plate ("plates have mass; facts don't move")

For the builder (#296). Source of truth for numbers: DESIGN.md › Motion (branch `design/296-enamel-plate`, PR #299). This file and `motion-spec.json` (same folder) carry the same numbers. This file adds the choreography of the five key moments, the FLIP rules and how the springs were sampled. If the two files ever disagree, DESIGN.md wins and the design lead fixes the files.

- Playable reference: the R9 motion prototype (B, sample data, not the product build) lives with the design lead's working files, not in this repo. The numbers here are the source; the prototype only illustrates them.
- Sheets: Paper app file, page "R9 · App design system on the locked brand", sheets 99–104 (B). Exports: [`boards/99-r9-B-motion-system.jpg`](boards/99-r9-B-motion-system.jpg) … [`boards/104-r9-B-motion-loading-empty-plate.jpg`](boards/104-r9-B-motion-loading-empty-plate.jpg).
- Rules from Ife's brief that apply everywhere: motion is part of the design, not a finish; anything that shows the product must match what Hum does; Reduce Motion gives a calm fallback; **status never animates**.

## 1 · Principles

1. **Facts swap, actions travel.** Status, readiness and sync pills, the lifecycle stepper, counts, hours, totals, capacity bars, clocks and readings change at `0 ms`: no crossfade, no width morph, no pulse. Only plates move.
2. **One authored move per screen, and it belongs to the violet plate** (or the plate in the hand). Everything else is support (≤ 200 ms) or a swap.
3. **Cause, then effect.** The press or the haptic lands first and the move follows on the same frame or within 40 ms.
4. **Exits run at 75 % of the entrance, all at once.** No stagger on app lists. Nothing loops for attention.
5. **Every move is interruptible** and retargets from its live value (position, scale, velocity). Nothing queues or restarts.
6. `transform` and `opacity` only. Never `linear` easing on a tween, never `ease-in`, never `scale(0)`, never `transition: all`.

## 2 · Tokens

| Token | Value | Use |
|---|---|---|
| `instant` | `0 ms` | Facts (status, counts, hours, totals, bars, labels that are states) |
| `press` | `120 ms` | Press scale, toggles, icon swaps, quick exits |
| `label` | `150 ms` | Label/icon crossfade (`Start work` → `Pause`, slide → receipt). Never a status |
| `quick` | `200 ms` | Menus, toasts, small reveals, placeholder collapse, **the Reduce Motion fade** |
| `base` | `280 ms` | Default entrance (Plate scene machine) |
| `open` | `320 ms` | Shared-element open (app only). Back = `240 ms` |
| `slow` | `500 ms` | First-run screens |
| `reveal` | `900 ms` | Logo reveal only |
| `hum-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Anything entering or responding |
| `hum-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | Things already on screen moving to a new place (shared element) |
| `drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | Web drawers where no spring runs |

### Springs

Expo/Reanimated `withSpring({ duration, dampingRatio })`. Physics equivalents for mass 1: `stiffness = (2π / T)²`, `damping = 2ζ√stiffness`, with `T` in seconds.

| Spring | duration | dampingRatio ζ | stiffness | damping | mass | Notes |
|---|---|---|---|---|---|---|
| `settle` | 400 | 1.0 | 246.7 | 31.4 | 1 | Default for any plate that changes place or size; press release; toggle thumb; rows shifting |
| `sheet` | 300 | 0.8 | 438.6 | 33.5 | 1 | `overshootClamping: true`; dismiss past 45 % or > 500 px/s; velocity handed off |
| `drop` | 280 | 0.9 | 503.5 | 40.4 | 1 | FLIP drop into a slot; **velocity handed off** from the pointer |
| `snapBack` | 300 | 0.85 | 438.6 | 35.6 | 1 | Slide to complete released under 82 % |

**Web without a spring library:** sample the damped spring into a CSS `linear()` easing (the prototype does this, 41 points). For ζ < 1, with ω = 2π/T, ω_d = ω√(1−ζ²) and normalised start velocity v₀ (px/s ÷ distance): `x(t) = 1 + e^(−ζωt)·(−cos ω_d t + ((v₀ − ζω)/ω_d)·sin ω_d t)`. For ζ = 1: `x(t) = 1 + (−1 + (v₀ − ω)t)·e^(−ωt)`. Duration = T; the last point is pinned to 1. See `spring()` in `r9/prototype/proto.js`.

### Shadows (light / dark)

| Shadow | Light | Dark |
|---|---|---|
| `plate` | `0 1px 2px rgba(26,16,51,.06), 0 8px 24px rgba(26,16,51,.07)` | `0 0 0 1px rgba(238,228,255,.06)` |
| `raised` | `0 2px 4px rgba(26,16,51,.10), 0 16px 40px rgba(26,16,51,.16)` | `0 0 0 1px rgba(238,228,255,.14), 0 16px 40px rgba(0,0,0,.5)` |
| `drag` | `0 18px 40px rgba(26,16,51,.35)` | same as `raised` |

## 3 · Moments (library)

| Moment | Spec |
|---|---|
| **Press** | `scale(0.97)`, 120 ms, hum-out; release with `settle`. Hover effects only behind `(hover: hover) and (pointer: fine)` |
| **Lift** | 150 ms hum-out: `scale(1.03)`, `rotate(-2deg)`, shadow plate → drag, and the plate **turns violet** (the one violet plate while held). Then follows the pointer 1:1 on the UI thread |
| **Drop (FLIP)** | see §4. `drop` spring from the release position with the pointer's velocity; back to its own colour in 200 ms; placeholder collapses 200 ms hum-out (`opacity 1→0`, `scale 1→0.94`); totals, bars and pills swap at 0 ms |
| **Open a record (shared element)** | the tapped plate grows into the record's violet plate, 320 ms hum-in-out; a white plate turns violet in its first 160 ms; content carried inside it; new content inside it fades in 160 ms as it lands; the plates below fade in 160 ms after an 80 ms delay; the rest of the old screen leaves in 120 ms. Back reverses in 240 ms. Swipe-back tracks 1:1 and completes past 40 % or on a fast flick. Deep link, or a source row that has scrolled away: 0 ms |
| **New activity row** | 200 ms fade + 8 px rise, hum-out; rows below shift with `settle` |
| **Offline note** | recess note slides 8 px and fades in under the header, 240 ms hum-out; leaves in 180 ms. The plates below make room / close the gap with `settle`. Its pill and count swap at 0 ms |
| **Slide to complete** | thumb tracks the finger 1:1; commit at ≥ 82 % with `Haptics.impactAsync(Medium)` on the same frame; released short, `snapBack`. The track then crossfades into its receipt (150 ms) |
| **Toggle / segment thumb** | `settle` |
| **Popover / menu** | 200 ms in (fade + `scale(0.96)` from the trigger), 150 ms out (fade) |
| **Toast** | 200 ms in (fade + 8 px rise), 150 ms out; stays 4 s; announced politely. A new toast replaces the old one (old out 150 ms, new in after 80 ms) |
| **Label / icon swap** | 150 ms opacity crossfade, no movement. Never a status |
| **Plate scene build** | 560 ms, once per view per session: disc fades 200 ms; machine rises 8 px + fades 280 ms hum-out from 80 ms (it leads); up to 3 figures rise 6 px + fade 280 ms from 200 ms, 60 ms apart; Marigold accent fades 120 ms from 440 ms; then still. Seen this session: 0 ms |
| **Long-wait loader** | only for waits over 2 s (first sync, big export). Fades in 200 ms over a still skeleton. Tag still; one Plate machine at a time, crossfade 200 ms every 1.2 s; bar steps with real progress; leaves in 150 ms |
| **Uploading** | count + fill bar that steps per item (`0 of 2` → `1 of 2`). No pulse, no spinner, no byte tween that runs ahead |

## 4 · FLIP rules

1. **First:** read the source box (release position for a drop; the pressed plate's box for an open, i.e. after its 0.97 press).
2. **Last:** lay out the destination at its final place and size.
3. **Invert:** `translate(Sx − Fx, Sy − Fy) scale(Sw/Fw, Sh/Fh)`, `transform-origin: 0 0`. Scale the **plate background** non-uniformly; carry the **content** with a uniform scale (`Sw/Fw`) so text never stretches.
4. **Play:** drop → `drop` spring with the pointer velocity (normalised by the remaining distance); open → 320 ms hum-in-out; back → 240 ms hum-in-out from the live transform.
5. Content that exists only in the destination (e.g. the lifecycle row) fades in over the last 160 ms. Content that exists only in the source fades out in the first 120 ms.
6. Never animate `width`, `height`, `top` or `left`. Measure once per gesture; if layout changes mid-flight, retarget from the live transform.
7. If the source is off screen or the move crosses navigation stacks, skip FLIP and cut at 0 ms (web) or use the native fade (phones).

## 5 · Reduce Motion

`prefers-reduced-motion: reduce` / `useReducedMotion()`:

- Springs, lifts, rotation, scale, rises and shared elements become **one 200 ms opacity fade**.
- Press scale is dropped.
- Drag still tracks 1:1; the drop lands at once; the placeholder disappears at once.
- Offline note, toasts, new rows and the slide receipt: 200 ms fade, no rise. Plates jump to their new place.
- Plate scene: one 200 ms fade the first time, 0 ms after.
- Loader: one still machine; the bar still steps.
- Native stacks: `animation: 'fade'`.
- Unchanged: every 0 ms fact swap, every haptic, 1:1 tracking.

## 6 · The five key moments (R9 motion pass on B)

Times in ms from the trigger. Roles: **lead** = the authored move, support, decoration, swap (0 ms fact), data (driven by input or bytes).

### 1 · Scan a tag (phone) · total 600

| At | Dur | What | Ease | Role |
|---|---|---|---|---|
| 0 | 200 | Brackets lock onto the label (after decode; before that they track detection 1:1) | hum-out | support |
| 200 | 0 | `Haptics.notificationAsync(Success)`; hint swaps to `P-218 Transfer pump` | — | swap |
| 240 | 200 | Camera gives way to the Porcelain ground | hum-out | decoration |
| 240 | 320 | **Label becomes the violet plate** (FLIP label box → plate box) | hum-in-out | lead |
| 240 | 160 | White label turns violet | hum-out | support |
| 320 | 160 | Plates below fade in | hum-out | decoration |
| 440 | 120 | Violet plate content fades in as it lands | hum-out | support |

Interrupts: code lost before the lock → brackets return wide in 150 ms, nothing else runs. Back during the open → reverse from the live transform in 240 ms. Reduce Motion: brackets jump, haptic, record fades in 200 ms.

### 2 · Complete offline, then sync (phone) · total 3400

| At | Dur | What | Ease | Role |
|---|---|---|---|---|
| 0 | 240 | Signal drops: offline note slides 8 px + fades in | hum-out | support |
| 0 | 400 | Plates below make room (52 px) | `settle` | spring |
| 450 | ~450 | Thumb follows the finger 1:1 | input | data |
| 900 | 0 | Past 82 %: commit, `Haptics.impactAsync(Medium)`; status `In progress` → `Complete`, header `Saved on device`, entry count | — | swap |
| 900 | 150 | Slide crossfades into the receipt `Marked Complete 09:42 · A supervisor reviews and closes it.` | hum-out | decoration |
| 900 | 200 | **New activity row** fades + rises 8 px | hum-out | lead |
| 900 | 400 | Rows below shift one row | `settle` | spring |
| 1700 | 180 | Signal returns: note leaves; plates close the gap (`settle`) | hum-out | support |
| 1700 | 0 | `Uploading · 0 of 2`, bar appears empty | — | swap |
| 2000 | 0 | Fields sent: `Uploading · 1 of 2`, bar steps to 50 % | — | swap |
| 2900 | 0 | Photo uploaded **and verified**: `Synced · 09:44`, photo `Uploaded and verified`, bar removed | — | swap |
| 2900 | 200 + 400 | Upload row enters; rows below shift (`settle`) | hum-out | lead |

Interrupts: released under 82 % → `snapBack` from the release point, nothing saved. Signal drops while sending → note slides back in, plates make room, the pill stays `Uploading · 1 of 2` (never steps back), the bar holds, the photo says it resumes by itself. Work order rule 20: the record shows Uploading until files are verified. Work order rule 10: the technician marks Complete; a supervisor closes.

### 3 · Lock the week, then move a job (web) · total 2500

| At | Dur | What | Ease | Role |
|---|---|---|---|---|
| 0 | 120 | Press `Lock week 50` | hum-out | decoration |
| 120 | 0 | Button → `Locked 09:14 · Unlock` | — | swap |
| 120 | 400 | Toggle thumb Unlocked → Locked | `settle` | spring |
| 200 | 200 | Toast: what the lock means; changes are still allowed and recorded | hum-out | support |
| 1300 | 150 | **Lift** WO-1071: scale 1.03, −2°, drag shadow, turns violet | hum-out | lead |
| 1300 | 0 | Placeholder appears in Thu | — | swap |
| 1450 | ~450 | Pointer travel 1:1 | input | data |
| 1900 | 280 | **Drop (FLIP)** into Fri, pointer velocity kept | `drop` | spring |
| 1900 | 200 | Back to recess; placeholder collapses | hum-out | support |
| 1900 | 0 | Thu/Fri hours and capacity bars, `+2 h` over-capacity pill, `Moved after lock` pill | — | swap |
| 1980 | 200 | Toast replaced: change recorded, with Undo | hum-out | support |

Interrupts: unlock mid-settle → thumb heads back with `settle` from its live position, label swaps back. Drop outside a slot or Escape → `drop` spring home from the live position, nothing recorded. Work order rule 17: locking is optional; it sets the compliance baseline; later changes are allowed and recorded.

### 4 · Open a record (phone) · total 480

| At | Dur | What | Ease | Role |
|---|---|---|---|---|
| 0 | 120 | Press: plate scales to 0.97 | hum-out | decoration |
| 120 | 320 | **Plate grows into the work order's violet plate** (FLIP background) | hum-in-out | lead |
| 120 | 320 | Content carried (uniform scale + translate) | hum-in-out | support |
| 120 | 120 | Rest of Today leaves | hum-out | decoration |
| 200 | 160 | Plates below fade in | hum-out | decoration |
| 280 | 160 | Lifecycle row (new content) fades in | hum-out | decoration |

Back: reverse in 240 ms from the live transform, then the Today plate springs out of its press with `settle`. Reduce Motion: 200 ms crossfade both ways.

### 5 · Loading and empty, with Plate (phone) · total 4800

| At | Dur | What | Ease | Role |
|---|---|---|---|---|
| 0 | — | Under 2 s: still skeleton in the list plate (recess bars, no shimmer) | — | — |
| 2000 | 200 | Long-wait loader plate fades in over the skeleton | hum-out | support |
| 2000 | 2000 | Bar steps with records received | steps | data |
| 3200 | 200 | Machine crossfade (every 1.2 s) | hum-out | decoration |
| 4000 | 150 | Loader leaves | hum-out | support |
| 4000 | 0 | Empty plate, text and button | — | swap |
| 4000 | 560 | Plate scene build (disc 0/200, machine 80/280 lead, crew 200/280, accent 440/120) | hum-out | lead |

Interrupts: data arrives mid-build → list replaces the empty plate at 0 ms, scene leaves at once (150 ms). Open the tab again → scene at 0 ms.

## 7 · JSON (same numbers as `motion-spec.json`, plus the moment timelines)

```json
{
  "source": "DESIGN.md › Motion (#296, PR #299) · R9 motion pass on B Enamel plate · durations in ms",
  "easing": { "humOut": "cubic-bezier(0.23, 1, 0.32, 1)", "humInOut": "cubic-bezier(0.65, 0, 0.35, 1)", "drawer": "cubic-bezier(0.32, 0.72, 0, 1)" },
  "tempo": { "instant": 0, "press": 120, "label": 150, "quick": 200, "base": 280, "open": 320, "back": 240, "slow": 500, "reveal": 900, "exitRatio": 0.75 },
  "springs": {
    "settle":   { "duration": 400, "dampingRatio": 1.0,  "stiffness": 246.7, "damping": 31.4, "mass": 1 },
    "sheet":    { "duration": 300, "dampingRatio": 0.8,  "stiffness": 438.6, "damping": 33.5, "mass": 1, "overshootClamping": true, "dismissOffset": 0.45, "dismissVelocityPxPerS": 500 },
    "drop":     { "duration": 280, "dampingRatio": 0.9,  "stiffness": 503.5, "damping": 40.4, "mass": 1, "velocityHandoff": true },
    "snapBack": { "duration": 300, "dampingRatio": 0.85, "stiffness": 438.6, "damping": 35.6, "mass": 1, "commitAt": 0.82 }
  },
  "moments": {
    "press": { "scale": 0.97, "duration": 120, "easing": "humOut", "release": "settle" },
    "lift": { "duration": 150, "easing": "humOut", "scale": 1.03, "rotateDeg": -2, "shadow": "drag", "becomesVioletPlate": true, "tracking": "1:1" },
    "drop": { "spring": "drop", "colourBack": 200, "placeholderCollapse": { "duration": 200, "easing": "humOut", "toScale": 0.94 }, "totalsBarsPills": 0 },
    "openRecord": { "sharedElement": 320, "easing": "humInOut", "whiteToViolet": 160, "newContentFade": 160, "contentDelay": 80, "contentFade": 160, "oldScreenOut": 120, "back": 240, "swipeBackCommit": 0.4 },
    "activityRowEnter": { "duration": 200, "riseY": 8, "easing": "humOut", "siblings": "settle" },
    "offlineNote": { "in": 240, "out": 180, "slideY": 8, "easing": "humOut", "platesMakeRoom": "settle", "pillAndCount": 0 },
    "slideToComplete": { "tracking": "1:1", "commitAt": 0.82, "haptic": "impactAsync(Medium)", "release": "snapBack", "receiptCrossfade": 150 },
    "segmentThumb": { "spring": "settle" },
    "popover": { "in": 200, "out": 150, "fromScale": 0.96, "origin": "trigger" },
    "toast": { "in": 200, "out": 150, "riseY": 8, "holdMs": 4000, "replaceDelay": 80, "announce": "polite" },
    "labelSwap": { "crossfade": 150 },
    "plateSceneBuild": { "total": 560, "disc": { "at": 0, "duration": 200 }, "machine": { "at": 80, "duration": 280, "riseY": 8 }, "figures": { "at": 200, "duration": 280, "riseY": 6, "staggerMs": 60, "max": 3 }, "accent": { "at": 440, "duration": 120 }, "oncePerViewPerSession": true },
    "longWaitLoader": { "showAfterMs": 2000, "in": 200, "out": 150, "crossfadeEvery": 1200, "crossfade": 200, "progress": "steps" }
  },
  "keyMoments": {
    "scanTag":         { "total": 600,  "lock": [0, 200], "haptic": 200, "labelToVioletPlate": [240, 320], "platesBelow": [320, 160], "plateContent": [440, 120] },
    "completeOffline": { "total": 3400, "offlineNoteIn": [0, 240], "commit": 900, "receipt": [900, 150], "activityRow": [900, 200], "siblings": [900, 400], "offlineNoteOut": [1700, 180], "uploading0of2": 1700, "uploading1of2": 2000, "syncedAfterVerify": 2900 },
    "lockAndMove":     { "total": 2500, "lockSwap": 120, "thumb": [120, 400], "toast": [200, 200], "lift": [1300, 150], "drop": [1900, 280], "placeholder": [1900, 200], "factSwaps": 1900 },
    "openRecord":      { "total": 480,  "press": [0, 120], "sharedElement": [120, 320], "oldOut": [120, 120], "platesBelow": [200, 160], "newContent": [280, 160] },
    "loadingEmpty":    { "total": 4800, "skeletonUntil": 2000, "loaderIn": [2000, 200], "machineSwap": 3200, "loaderOut": [4000, 150], "sceneBuild": [4000, 560] }
  },
  "neverAnimate": ["status pills", "readiness", "sync state", "lifecycle stepper", "counts", "hours", "totals", "capacity bars", "clocks", "readings", "list order on J/K", "⌘K", "1/2 hotkeys", "tab switches"],
  "uploading": "count + fill bar that steps per item; no pulse",
  "reducedMotion": { "fade": 200, "pressScale": 1, "dragTracks1to1": true, "dropInstant": true, "plateScene": "one 200ms fade first time, none after", "loader": "one still machine", "nativeStack": "fade", "factSwapsAndHaptics": "unchanged" }
}
```
