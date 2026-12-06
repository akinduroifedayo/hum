# Hum #296 · Enamel plate shell and navigation

## Exact-head round (83cca57 web + 439f897 Pixel 7)

Web head [`83cca57`](https://github.com/akinduroifedayo/hum/commit/83cca5751ee8105b700bb0c4852a78b6856c0ed7) (merged with `main` `d8e022f` and with the `WorkOrdersPage.tsx` `lends-create` empty-state fix). Pixel 7 captures are from [`439f897`](https://github.com/akinduroifedayo/hum/commit/439f897a1bd7089c53feb065e69ae6b102be3a9d); `git diff 439f897..83cca57 -- apps/mobile` is empty.

### Web shell across widths (83cca57)

| Surface | Light | Dark |
| --- | --- | --- |
| Desktop 1440 × 900 (Assets) | ![Desktop 1440 light, 83cca57](after-83cca57/web-1440x900-light-assets-83cca57.png) | ![Desktop 1440 dark, 83cca57](after-83cca57/web-1440x900-dark-assets-83cca57.png) |
| Compact 800 × 900 (Assets, all items fit without More) | ![Compact 800 light, 83cca57](after-83cca57/web-800x900-light-assets-83cca57.png) | ![Compact 800 dark, 83cca57](after-83cca57/web-800x900-dark-assets-83cca57.png) |
| Narrow 390 × 844 (Assets + 36 px ground fade) | ![Narrow 390 light, 83cca57](after-83cca57/web-390x844-light-assets-83cca57.png) | ![Narrow 390 dark, 83cca57](after-83cca57/web-390x844-dark-assets-83cca57.png) |
| Narrow 390 × 844 (More open, current module inside) | ![More open 390 light, 83cca57](after-83cca57/web-390x844-light-more-open-83cca57.png) | ![More open 390 dark, 83cca57](after-83cca57/web-390x844-dark-more-open-83cca57.png) |
| Narrow 390 × 844 (Empty Work orders, `+` plate only) | ![Empty Work orders 390 light, 83cca57](after-83cca57/web-390x844-light-work-orders-empty-83cca57.png) | ![Empty Work orders 390 dark, 83cca57](after-83cca57/web-390x844-dark-work-orders-empty-83cca57.png) |

### Additional Web frames (83cca57)

| Frame | Capture |
| --- | --- |
| Narrow 390 × 844 empty Assets Plate scene | ![Empty Assets 390 light, 83cca57](after-83cca57/web-390x844-light-empty-assets-83cca57.png) |
| Desktop 1440 × 900 empty Work orders | ![Empty Work orders 1440 light, 83cca57](after-83cca57/web-1440x900-light-work-orders-empty-83cca57.png) |
| Sign-in 1440 × 900 | ![Sign-in 1440 light, 83cca57](after-83cca57/web-1440x900-light-signin-83cca57.png) |
| Sign-in 390 × 844 | ![Sign-in 390 light, 83cca57](after-83cca57/web-390x844-light-signin-83cca57.png) |

### Pixel 7 Emulator (439f897; `apps/mobile/` unchanged at 83cca57)

| Frame | Light | Dark |
| --- | --- | --- |
| Assets shell (round raised scan button plate) | ![Pixel 7 light, 439f897](after-83cca57/pixel-light-assets-439f897.png) | ![Pixel 7 dark, 439f897](after-83cca57/pixel-dark-assets-439f897.png) |
| Packaging Hall · Android Back · Site/Account sheet | ![Packaging Hall, 439f897](after-83cca57/pixel-light-assets-packaging-hall-439f897.png) | ![Site & Account sheet, 439f897](after-83cca57/pixel-light-site-account-439f897.png) |


## Web narrow per DESIGN.md › Layout › Web narrow (after 37cc6f1)

Head [37cc6f1](https://github.com/akinduroifedayo/hum/commit/37cc6f13b86910ea9b1d0db65bd491b02a6cf014), stacked on #299 at [9a33863](https://github.com/akinduroifedayo/hum/commit/9a338630895fa498050910ec8b67897619dd1423), which carries Ink's spec commit [6c91e98](https://github.com/akinduroifedayo/hum/commit/6c91e9871c57c5cc6022e821a97a02e4e81c523d). Priya Nair at Dallas Plant 02 (not a site Admin here, so the gear row reads Manage). Reference: [R9 board 97 · Responsive shell](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/97-r9-states-longtext-responsive-200pct.jpg).

| Frame | Light 390 × 844 | Dark 390 × 844 |
| --- | --- | --- |
| Assets list at Line 3: + plate (New asset), page button steps aside | ![Assets list at Line 3: + plate (New asset), page button steps aside, light](after-37cc6f1/web-390-light-assets-list-37cc6f1.png) | ![Assets list at Line 3: + plate (New asset), page button steps aside, dark](after-37cc6f1/web-390-dark-assets-list-37cc6f1.png) |
| Same list scrolled to the end: 96 px inset under the 36 px ground fade | ![Same list scrolled to the end: 96 px inset under the 36 px ground fade, light](after-37cc6f1/web-390-light-assets-end-37cc6f1.png) | ![Same list scrolled to the end: 96 px inset under the 36 px ground fade, dark](after-37cc6f1/web-390-dark-assets-end-37cc6f1.png) |
| Pushed record: Back to Line 3 replaces the site button; no + plate | ![Pushed record: Back to Line 3 replaces the site button; no + plate, light](after-37cc6f1/web-390-light-record-back-37cc6f1.png) | ![Pushed record: Back to Line 3 replaces the site button; no + plate, dark](after-37cc6f1/web-390-dark-record-back-37cc6f1.png) |
| Manage open: it lives in More, so More carries the current pill | ![Manage open: it lives in More, so More carries the current pill, light](after-37cc6f1/web-390-light-manage-more-pill-37cc6f1.png) | ![Manage open: it lives in More, so More carries the current pill, dark](after-37cc6f1/web-390-dark-manage-more-pill-37cc6f1.png) |
| More sheet open with the current destination inside it, last row | ![More sheet open with the current destination inside it, last row, light](after-37cc6f1/web-390-light-more-sheet-37cc6f1.png) | ![More sheet open with the current destination inside it, last row, dark](after-37cc6f1/web-390-dark-more-sheet-37cc6f1.png) |
| Work orders list: + plate (New work order) | ![Work orders list: + plate (New work order), light](after-37cc6f1/web-390-light-work-orders-37cc6f1.png) | ![Work orders list: + plate (New work order), dark](after-37cc6f1/web-390-dark-work-orders-37cc6f1.png) |

### Compact 800 × 1000 and desktop 1440 × 900

At 800 px all seven destinations fit as 64 px cells, so there is no More (it folds only when they don't fit).

| Width | Light | Dark |
| --- | --- | --- |
| 800 × 1000 | ![Compact, light](after-37cc6f1/web-800-light-compact-37cc6f1.png) | ![Compact, dark](after-37cc6f1/web-800-dark-compact-37cc6f1.png) |
| 1440 × 900 | ![Desktop, light](after-37cc6f1/web-1440-light-37cc6f1.png) | ![Desktop, dark](after-37cc6f1/web-1440-dark-37cc6f1.png) |

## Earlier round (5c42099)

After: [5c42099](https://github.com/akinduroifedayo/hum/commit/5c4209970967848fd9b054690a6251191f386ee3). Before: [d22aa75](https://github.com/akinduroifedayo/hum/commit/d22aa75242acfe69e6a801511593fcae45574e9e). The stack base is [6c91e98](https://github.com/akinduroifedayo/hum/commit/6c91e9871c57c5cc6022e821a97a02e4e81c523d). The before and stack base have identical app, package and dependency sources. The native before captures and installed-build receipts came from the exact-head run for #299.

These comparisons cover the shell. The boards use example screens and module labels. The app captures use seeded records and the existing destinations. Web capture uses the same Drive Motor record and viewport on each side. Native capture uses the same Assets entry screen, account and device on each side.

## Desktop web, 1440 × 900

Drive Motor M-304, AST-0001.

| Theme | R9 B reference | Before | After |
| --- | --- | --- | --- |
| light | ![R9 B, light](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/85-r9-B-enamel-asset-light.jpg?raw=true) | ![Before, Desktop web, 1440 × 900, light](before/web-1440x900-light.png) | ![After, Desktop web, 1440 × 900, light](after/web-1440x900-light.png) |
| dark | ![R9 B, dark](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/90-r9-B-enamel-asset-dark.jpg?raw=true) | ![Before, Desktop web, 1440 × 900, dark](before/web-1440x900-dark.png) | ![After, Desktop web, 1440 × 900, dark](after/web-1440x900-dark.png) |

## Narrow web, 390 × 844

Drive Motor M-304, AST-0001.

[R9 board 97 · Responsive shell](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/97-r9-states-longtext-responsive-200pct.jpg)

| Theme | R9 B reference | Before | After |
| --- | --- | --- | --- |
| light | ![R9 B, light](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/85-r9-B-enamel-asset-light.jpg?raw=true) | ![Before, Narrow web, 390 × 844, light](before/web-390x844-light.png) | ![After, Narrow web, 390 × 844, light](after/web-390x844-light.png) |
| dark | ![R9 B, dark](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/90-r9-B-enamel-asset-dark.jpg?raw=true) | ![Before, Narrow web, 390 × 844, dark](before/web-390x844-dark.png) | ![After, Narrow web, 390 × 844, dark](after/web-390x844-dark.png) |

## iPhone 17 Simulator

Assets tab, Priya Nair at Dallas Plant 02.

| Theme | R9 B reference | Before | After |
| --- | --- | --- | --- |
| light | ![R9 B, light](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/86-r9-B-enamel-today-light.jpg?raw=true) | ![Before, iPhone 17 Simulator, light](before/ios-light.png) | ![After, iPhone 17 Simulator, light](after/ios-light.png) |
| dark | ![R9 B, dark](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/91-r9-B-enamel-today-dark.jpg?raw=true) | ![Before, iPhone 17 Simulator, dark](before/ios-dark.png) | ![After, iPhone 17 Simulator, dark](after/ios-dark.png) |

## Pixel 7 Emulator

Assets tab, Priya Nair at Dallas Plant 02.

| Theme | R9 B reference | Before | After |
| --- | --- | --- | --- |
| light | ![R9 B, light](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/86-r9-B-enamel-today-light.jpg?raw=true) | ![Before, Pixel 7 Emulator, light](before/android-light.png) | ![After, Pixel 7 Emulator, light](after/android-light.png) |
| dark | ![R9 B, dark](https://github.com/akinduroifedayo/hum/blob/9a338630895fa498050910ec8b67897619dd1423/docs/design/enamel-plate/boards/91-r9-B-enamel-today-dark.jpg?raw=true) | ![Before, Pixel 7 Emulator, dark](before/android-dark.png) | ![After, Pixel 7 Emulator, dark](after/android-dark.png) |
