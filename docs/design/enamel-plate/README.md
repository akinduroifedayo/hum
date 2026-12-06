# Enamel plate: design reference (#296, #298)

The files [`DESIGN.md`](../../../DESIGN.md) points to. **DESIGN.md wins** if anything here disagrees.

Design source: Paper file, page "R9 · App design system on the locked brand", B Enamel plate (https://app.paper.design/file/01M94D77R5C1MAYGNJZAHBYC56/p-5-0). Values come from Paper and DESIGN.md, never from measuring these images. The boards are 1600 px wide JPEG copies of the 2× exports, for reference only.

Board labels such as "Requests" or "Plan" are sample data: keep today's modules, tabs and words.

| File | Use |
|---|---|
| [`token-table.md`](token-table.md) | Old token → Enamel value, light and dark; new tokens; type, shape and motion changes |
| [`contrast-pairs.json`](contrast-pairs.json) | The 41 contrast ratios DESIGN.md states |
| [`motion-spec.json`](motion-spec.json) | Durations, curves, springs, moments, timelines, shadows, reduced motion |
| [`motion-spec.md`](motion-spec.md) | Motion principles, FLIP rules, web spring sampling, five key-moment timelines |
| [`boards/`](boards/) | The B boards (below) |
| [`../../../brand/plate/app/`](../../../brand/plate/app/) | Plate SVGs for app grounds: plate, recess and violet hero, light and dark |
| [`../../../brand/icons/asset-types/`](../../../brand/icons/asset-types/) | #298 asset-type icons, 34 starter types + `generic-asset` |

## Boards → DESIGN.md

| Board | Screen | DESIGN.md sections |
|---|---|---|
| `83` / `88` planner (light / dark) | Planner week, mid-drag | Layout · SIG-04 · Motion › Lift, Drop · One violet plate |
| `84` / `89` work order | Work order page | Violet plate, Row in a plate, Status pill · SIG-01 · Work order page (#144) |
| `85` / `90` asset | Asset page | Nameplate · Tile · Asset page (#53) · Documents (#149) |
| `86` / `91` Today | Technician's day (phone) | Layout (phones, tab bar) · Primary button (phone) · Technician's day (#145) |
| `87` / `92` QR | Request by QR (phone) | Input, Photo drop · Request by QR (#146) |
| `95` system sheet | Colour roles, surfaces, type, density, states, nav | Colors · Elevation · Typography · Shapes · Core primitives |
| `96` motion storyboard | Status, sync, placing, opening, Start work, Plate scene | Motion. Status pills, the stepper and capacity bars swap at `0ms`, not as drawn |
| `97` states, long text, responsive, 200% | Use the **B** half | Empty, Loading, Error and Offline · Layout (responsive) |
| `99`–`104` motion sheets (B) | Key-moment timelines | Motion · `motion-spec.md` |
| `105` asset-type icons | 34 + generic at 16/20/24 px, light, dark, violet | Asset picture (#298) |
| `106` asset picture states | Photo / icon / none, loading, broken; four surfaces, light and dark | Asset picture (#298) |

## Plate SVGs

- `scene-empty-on-plate-{light,dark}.svg`: whole-view empty states. `scene-onboard-on-plate-*`: first run.
- `machine-{pump,motor,conveyor,panel}-on-{plate,recess,hero}-{light,dark}.svg`: only where a Plate machine is called for (first run, long-wait loader). Never as an asset's picture (#298).
- Seams match the ground they sit on. They live in [`brand/plate/app/`](../../../brand/plate/app/); the brand-kit variants (on Porcelain, white, violet) are beside them in [`brand/plate/`](../../../brand/plate/).
