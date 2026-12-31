# Audit entry: keyboard scrolling (Refs #1701)

Base `ddcb9a6b326f0c0a3c914e52b8751a1a7de40be3`, head `37bb3c6a29134fe84b727315fe611b090d42dfe6`. Invented fixture data.
720 x 450 CSS px, the size 200% zoom gives at 1440. "Zoom" is real 200% zoom in Chromium.
WebKitGTK 2.52.6 came from Ubuntu packages, Firefox 162 from conda-forge. WebKitGTK is not Safari.

- `results.txt`: every run, one line per entry. `*.json`: the same in full.
- `shots/webkit-{base,head}-keys.webm`: Enter, Tab, arrows, Home, End, Shift+Tab, Escape.
- `drive.cjs`: the driver. It is not part of the repository.

Reading Firefox: its driver's window goes inactive once Tab leaves the page for the browser's own toolbar. After that it draws no focus ring and sends no blur, on base and head alike, so later entries were opened with a click. A run that never left the page shows the ring (2px, offset -2px) and drops the stop on blur.
