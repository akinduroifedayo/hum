# Hum brand and landing page: brief

**Status:** Approved to start by Ife on 2026-12-05. Brand system locked on 2026-12-06. Written by the product lead. Owner: the design lead. Images: the media lead. Benchmark: the researcher. Build: the builder, once the design is approved.

## Problem

Hum's product is deliberately quiet: black, white and four signal colours (`DESIGN.md`, Quiet Flow). Ife's view: "the product is too bland". Hum has no brand yet: no logo, no colour of its own, no voice, and no public page. The CMMS category's landing pages look alike: stock photos of workers in hard hats, generic dashboards and long feature grids. Ife wants Hum's brand and landing page to be "100x better than any landing page ever for CMMS", provably and not by taste, and nothing that looks like AI slop.

## Who it's for

- **The page:** people who choose and pay for a CMMS: maintenance managers, reliability leads, plant and operations managers. Technicians and IT are the second audience: they judge whether it really works on the floor and whether it can be self-hosted.
- **The brand:** everyone who touches Hum: the page, the apps, the repo, docs and app store listings.

## Decisions

| Decision | By | Date |
|---|---|---|
| Commit to the name Hum. The brand builds on it despite the Dec 2 name check's high-risk rating. | Ife | 2026-12-05 |
| The page is a classic CMMS landing page that sells Hum as a paid platform (Cloud) and leads with features. Open source and self-hosting are one strong feature, not the headline. | Ife | 2026-12-05 |
| ~~Brand now, product later. The product stays as it is until the build or pilot is done.~~ Superseded: the brand goes into the apps now (below). | Ife | 2026-12-05 |
| Generated images of people and of the product in use are allowed. Product shots can be placeholders until the screens ship, then swapped for real ones. | Ife | 2026-12-05 |
| Direction: an A+B mix. A's catalogue is the page structure: each feature is an entry with a product screen beside a numbered table, plus side tabs. B supplies the mark, the colour, the numbered callouts and the notes block. The drawing language is a light accent, not the whole page. | Ife | 2026-12-05 |
| ~~Colour: petrol leads, but the palette isn't flat. It has supporting accents (for example a purple) used here and there, and none of them clash with the app's status colours.~~ Superseded by Violet Enamel (below). | Ife | 2026-12-05 |
| Hero: a large branded web app screen (the planner's week) with the phone in front. Product shots and generated images must look real and well made, never blatantly fake. ~~The pump drawing as a faint line layer behind~~ is dropped (below). | Ife | 2026-12-05, amended 2026-12-06 |
| **Brand palette: Violet Enamel.** Violet `#3D2594` carries the message, Lilac `#D7BEFF` the drawings and the reverse mark, Marigold `#F5BD54` the action, Porcelain `#F7F3EC` the daylight ground. Brand colours stay separate from the status colours, which keep their meanings. | Ife | 2026-12-05 |
| **Logo: the Asset tag** with the Barlow wordmark is signed off as final, with its lockups, clear space, minimum sizes (including the 16 px cut), colour versions and misuse rules. | Ife | 2026-12-06 |
| **App icon:** Violet ground with a Porcelain tag, so Marigold stays the action colour. | Ife | 2026-12-06 |
| **Illustration: crew at the machine, in the Plate style.** Flat enamel shapes with ground-colour seams, real roles in correct safety gear, a mixed crew, and machines that rotate (pump, motor, conveyor, panel). No mascot. | Ife | 2026-12-06 |
| **The pump line drawing and the steady trace are not part of the brand.** They were early explorations and are not to be used as a motif, a hero layer or the default machine. A wave appears only where the app charts a real sensor reading. | Ife | 2026-12-06 |
| **App design system: Enamel plate** (R9 B): white plates on Porcelain with exactly one violet plate per view, tinted status pills, 44–52 px rows, 56 pt phone controls, a labelled side rail on web, and "plates have mass" motion (springs, lift then drop, shared-element open). | Ife | 2026-12-06 |
| **Apply it now, in one pass.** `DESIGN.md` and the tokens change to Enamel plate, the builder restyles every existing screen in one dedicated pass, and new screens are built in Enamel plate from then on. | Ife | 2026-12-06 |
| Type, icons, callouts and photos, motion and voice are locked on the design lead's recommendation, as shown in the final brand set ([Paper, R8 page](https://app.paper.design/file/01M948RD737MN62V8KMDMM05RJ/p-7-0)): Barlow Semi Condensed for display from 20 px, Geist for text and UI, JetBrains Mono for codes and readings; outline icons on a 24 grid with filled status icons kept separate; numbered callouts; one Marigold accent per view; status never animates. | Design lead (shown to Ife with the set, no change asked) | 2026-12-06 |
| People photos: one strong "at the machine" moment partway down the page, not in the hero. | Product lead | 2026-12-05 |
| Primary call to action: "Get started" (Cloud). Secondary: "Book a demo". The self-host link goes to the repo. Final wording comes with pricing. | Product lead | 2026-12-05 |
| Plans are shown as Standard and Enterprise with what each includes, and no prices until pricing is decided (`hum-v1.md`, "Free and paid"). | Product lead | 2026-12-05 |

## Scope

**1. Brand system** (the design lead; `BRAND.md` in the repo, plus the source design files)

- Strategy: positioning in one line, brand promise, personality, and what Hum is not. Start from "the hum of a healthy plant" and the spec's five reasons Hum is better.
- Voice: tone, words we use and avoid, and headline examples. Plain and confident, no hype.
- Logo: wordmark, a mark that works at app-icon and favicon size, lockups, clear space, and misuse.
- Colour: a brand palette that gives Hum its own colour, plus rules for how it will later join the product without clashing with the signal colours (Cobalt, Emerald, Amber, Crimson keep their meanings).
- Type: a display face for the brand, working with Geist and JetBrains Mono from `DESIGN.md`.
- Motif and imagery: a signature graphic idea (for example the sound and waveform of a running plant, CAD line drawings, telemetry). Art direction for generated or made images. Iconography, and motion principles.
- Product application: the app design system the brand becomes (Enamel plate), applied to the apps now in one pass.

**2. Landing page** (the design lead designs it, the builder builds it)

- Desktop and mobile, a complete page:
  - hero;
  - the four moments (closing work at the machine, planning the week, PMs worth doing, parts);
  - never loses a record (offline and sync);
  - AI with a human sign-off;
  - every role, on web and phone;
  - integrations;
  - open source and self-host;
  - security and data ownership;
  - plans;
  - FAQ;
  - closing call to action.
- Product visuals are Hum's screens, with invented sample data and the brand applied. Until the product is finished, the page can use designed or generated product shots as placeholders that frame what the product will look like, and they get swapped for real screenshots as screens ship. At launch, every screenshot must match the shipped product.
- Images: generated imagery is encouraged wherever it helps, including people at work (technicians at the machine, planners, storerooms) and the product in use (phones and screens in a real plant). It must be art-directed, specific to maintenance work, and signed off by the design lead (Ife, 2026-12-05).
- Built in the Hum repo. Previews stay private. Nothing goes on a public domain until Ife approves it.

## Out of scope

- Publishing, a domain, ads, social posts, launch plans or outreach. Those need Ife's approval.
- Pricing numbers.

## Acceptance criteria

1. **Benchmark first.** The researcher scores at least 8 CMMS landing pages (including MaintainX, UpKeep, Limble, Fiix, eMaint and Atlas) on a written rubric covering:
   - the 5-second test: what it is, who it's for, why it's better;
   - clarity of the call to action;
   - product proof;
   - credibility;
   - visual craft;
   - distinctiveness;
   - mobile;
   - speed.

   The researcher also names the top 3. The rubric is fixed before any Hum design is scored.
2. **Hum wins blind.** A blind panel of at least 5 independent reviewers (different models or people, none who worked on it) scores the Hum page against the top 3 on that rubric. Hum's median beats each of the three on every criterion. A loss on any criterion means another round.
3. **5-second test.** At least 4 of 5 fresh reviewers can say what Hum is, who it's for and one reason it's better after 5 seconds on the hero.
4. **No slop.** The page has none of the following:
   - stock photos;
   - generated people who look generic or are passed off as real customers (no names, quotes or company attached);
   - generic gradient blobs;
   - fake logos, testimonials, ratings or metrics;
   - floating AI sparkles;
   - an image that wasn't art-directed.

   impeccable's anti-pattern audit passes clean, and the design lead signs off every generated image.
5. **Honest claims.** Every claim on the page maps to a spec rule or a shipped feature. Nothing the spec lists as "not established" is claimed.
6. **Quality bar.** Mobile Lighthouse scores at least 95 in every category. Largest Contentful Paint (how fast the main content shows) is under 2.0 s on mobile. The page meets WCAG 2.2 AA (the accessibility standard) and works at 200% zoom. It respects reduced motion.
7. **Brand works small and large.** The mark is legible at 16 px and as an app icon, works in one colour and in dark mode, and the palette passes AA contrast for text.
8. **Ife approves** the brand direction (from 2 to 3 real options) before the full system, and the final page before it is built.

## Where it stands (2026-12-06)

- **Brand system: locked** (decisions above). `BRAND.md` and the brand assets are in their own PR.
- **App design system: Enamel plate, picked.** The design lead updates `DESIGN.md`; the builder changes the tokens and restyles every screen in one pass (its own ticket).
- **Parked:** the "Needs you" planner layout (an exceptions-first week view) is a separate product idea. It isn't part of this brief.
- **Still open, not blocking the system:** trademark search on the mark, print proofs of the label and sticker, a QR scan from a physical print, and a read by plant-floor workers of safety gear and crew diversity before any illustrated scene ships.
- **Landing page: in design.** Round 1 comps done; round 2 adds the motion moments and swaps in Enamel plate screens.

## Order

1. Benchmark (researcher) and brand strategy (design lead) start in parallel.
2. Two to three brand directions, each shown on the hero and one product screen. Ife picks one.
3. The full brand system, the landing page design and generated imagery are built out.
4. Blind panel and 5-second test. Iterate until the criteria pass.
5. Ife approves. The builder builds the page; the builder's normal gates apply.
6. Now: the Enamel plate pass on the product (its own ticket).
