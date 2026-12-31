# A notice stays with the visit it began in (#1735)

Invented Dallas and Reno plants, each with a feed of the same name; the one at Reno is in Testing. A local Hum, Chromium. "before" is d6f6acfeb, "after" is 09b64e3fe. Each run logs every change of the site on screen, the feed's state, the toast and the live regions, frame by frame. `late` and `return` hold the answer to a turn on until after the switch, or after going back. `role` gives Ada another role at Dallas while the answer is held; a 403 on one poll of the events makes the page read the session again. `leave` goes to Webhooks and back within Dallas, and has no expected result: it shows what happens.

## Tests on d6f6acfeb, with the page's messages wired as its shell did
```
  ✖ goes at the switch, and doesn't come back: Packing line is on. (33.837454ms)
  ✔ says nothing when its answer comes after the switch, or after going back: Packing line is on. (65.482335ms)
  ✖ says nothing when the Admin's roles changed before its answer, and speaks again after: Packing line is on. (27.566919ms)
  ✖ goes at the switch, and doesn't come back: Packing line is off. (19.533278ms)
  ✔ says nothing when its answer comes after the switch, or after going back: Packing line is off. (59.613647ms)
  ✖ says nothing when the Admin's roles changed before its answer, and speaks again after: Packing line is off. (29.005805ms)
  ✖ goes at the switch, and doesn't come back: Packing line removed. (18.024502ms)
  ✔ says nothing when its answer comes after the switch, or after going back: Packing line removed. (61.897417ms)
  ✖ says nothing when the Admin's roles changed before its answer, and speaks again after: Packing line removed. (26.467761ms)
  ✖ goes at the switch, and doesn't come back: m304.temp removed. (18.936225ms)
  ✔ says nothing when its answer comes after the switch, or after going back: m304.temp removed. (61.099004ms)
  ✖ says nothing when the Admin's roles changed before its answer, and speaks again after: m304.temp removed. (27.482717ms)
  ✖ goes from the line too, waiting or behind another, and leaves what isn't the site's (29.962601ms)
  ✖ is for the visit it was taken in, not for a return with the same key (0.540959ms)
  ✖ drops an answer that comes once the page is left, and says a lost feed as the read that found it began (6.022909ms)
ℹ pass 4
ℹ fail 11
```
## Live, before
```
ok  1440px late: nothing from the old visit after it
--  1440px leave: nothing from the old visit after it
ok  1440px return: nothing from the old visit after it
BAD 1440px role: shown or announced after: 11662 ms at Dallas Plant 02 (no such feed): "-"; 11683 ms at Dallas Plant 02 (no such feed): "Packing line jhb9 is on."; 11707 ms at Dallas Plant 02 (On since): "Packing line jhb9 is on."
BAD 1440px saved: shown or announced after: 2102 ms at Reno Plant 01 (no such feed): "Packing line hy0r saved."; 2153 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hy0r saved."
BAD 1440px turn-off: shown or announced after: 1789 ms at Reno Plant 01 (no such feed): "Packing line gg1e is off."; 1862 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line gg1e is off."
BAD 1440px turn-on: shown or announced after: 1862 ms at Reno Plant 01 (no such feed): "Packing line g8nj is on."; 1950 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line g8nj is on."
BAD 1440px two: shown or announced after: 2750 ms at Reno Plant 01 (no such feed): "Packing line jgzn b saved."; 2871 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line jgzn b saved."
--  390px leave: nothing from the old visit after it
BAD 390px removed: shown or announced after: 1898 ms at Reno Plant 01 (no such feed): "Packing line hycr removed."; 1948 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hycr removed."
ok  390px return: nothing from the old visit after it
BAD 390px role: shown or announced after: 28200 ms at Dallas Plant 02 (On since): "-"; 28230 ms at Dallas Plant 02 (On since): "Packing line if4z is on."
BAD 390px turn-off: shown or announced after: 1639 ms at Reno Plant 01 (no such feed): "Packing line fcrs is off."; 1740 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line fcrs is off."
BAD 390px turn-on: shown or announced after: 1675 ms at Reno Plant 01 (no such feed): "Packing line fcx5 is on."; 1719 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line fcx5 is on."
BAD 390px two: shown or announced after: 2602 ms at Reno Plant 01 (no such feed): "Packing line jh53 is on."; 2718 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line jh53 is on."; 5824 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "-"; 5828 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line jh53 b saved."; 8185 ms at Dallas Plan
BAD 390px wait: shown or announced after: 3271 ms at Reno Plant 01 (no such feed): "Packing line hy5v is on."; 3330 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hy5v is on."
```
## Live, after
```
ok  1440px late: nothing from the old visit after it
--  1440px leave: nothing from the old visit after it
ok  1440px removed: nothing from the old visit after it
ok  1440px return: nothing from the old visit after it
ok  1440px role: nothing from the old visit after it
ok  1440px saved: nothing from the old visit after it
ok  1440px turn-off: nothing from the old visit after it
ok  1440px turn-on: nothing from the old visit after it
ok  1440px two: nothing from the old visit after it
ok  1440px wait: nothing from the old visit after it
ok  390px late: nothing from the old visit after it
--  390px leave: nothing from the old visit after it
ok  390px removed: nothing from the old visit after it
ok  390px return: nothing from the old visit after it
ok  390px role: nothing from the old visit after it
ok  390px saved: nothing from the old visit after it
ok  390px turn-off: nothing from the old visit after it
ok  390px turn-on: nothing from the old visit after it
ok  390px two: nothing from the old visit after it
ok  390px wait: nothing from the old visit after it
```
## Frame by frame, before
```
ok  1440px late: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 33146 · 1  | toast: - | live: -
   88 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1661 ms  -- answer held
   1853 ms  -- pressed Reno Plant 01
   1984 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2200 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2497 ms  -- answer sent
--  1440px leave: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 70284 · 1  | toast: - | live: -
   92 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1067 ms  Dallas Plant 02 | On since | toast: - | live: -
   1178 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jzt7 is on.Dismiss
   1190 ms  Dallas Plant 02 | On since | toast: Packing line jzt7 is on. | live: Packing line jzt7 is on.Dismiss
   1576 ms  - | other page | toast: Packing line jzt7 is on. | live: Packing line jzt7 is on.Dismiss
   1588 ms  -- left
   2566 ms  Dallas Plant 02 | no such feed | toast: Packing line jzt7 is on. | live: Packing line jzt7 is on.Dismiss
   2591 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 70284 · 1 signa | toast: Packing line jzt7 is on. | live: Packing line jzt7 is on.Dismiss
   2594 ms  -- back
   5204 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 70284 · 1 signa | toast: - | live: -
node:internal/modules/run_main:123
    triggerUncaughtException(
    ^

locator.click: Timeout 6000ms exceeded.
Call log:
[2m  - waiting for locator('main button[aria-haspopup=menu]').first()[22m

    at more (/tmp/claude-0/s/378828090860/scratchpad/visit.mjs:13:85)
    at /tmp/claude-0/s/378828090860/scratchpad/visit.mjs:17:34 {
  log: [
    "  - waiting for locator('main button[aria-haspopup=menu]').first()"
  ],
  name: 'TimeoutError'
}

Node.js v22.24.0
ok  1440px return: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 41970 · 1  | toast: - | live: -
   88 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1573 ms  -- answer held
   1754 ms  -- pressed Reno Plant 01
   1886 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2035 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2475 ms  -- pressed Dallas Plant 02
   2558 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   2727 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 41970 · 1 signa | toast: - | live: -
   3074 ms  -- answer sent
BAD 1440px role: shown or announced after: 11662 ms at Dallas Plant 02 (no such feed): "-"; 11683 ms at Dallas Plant 02 (no such feed): "Packing line jhb9 is on."; 11707 ms at Dallas Plant 02 (On since): "Packing line jhb9 is on."
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 46315 · 1  | toast: - | live: -
   85 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1569 ms  -- roles 200
   11605 ms  -- session read true
   11662 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line jhb9 is on.Dismiss
   11683 ms  Dallas Plant 02 | no such feed | toast: Packing line jhb9 is on. | live: Packing line jhb9 is on.Dismiss
   11707 ms  Dallas Plant 02 | On since | toast: Packing line jhb9 is on. | live: Packing line jhb9 is on.Dismiss
BAD 1440px saved: shown or announced after: 2102 ms at Reno Plant 01 (no such feed): "Packing line hy0r saved."; 2153 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hy0r saved."
   1 ms  Dallas Plant 02 | row: old Testing Sends as Meter Bridge 74675  | toast: - | live: -
   84 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1539 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line hy0r saved.Dismiss
   1551 ms  Dallas Plant 02 | no such feed | toast: Packing line hy0r saved. | live: Packing line hy0r saved.Dismiss
   1986 ms  -- pressed Reno Plant 01
   2102 ms  Reno Plant 01 | no such feed | toast: Packing line hy0r saved. | live: Packing line hy0r saved.Dismiss
   2153 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line hy0r saved. | live: Packing line hy0r saved.Dismiss
   5564 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7548 ms  -- pressed Dallas Plant 02
   7672 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7823 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 74675 · 1  | toast: - | live: -
BAD 1440px turn-off: shown or announced after: 1789 ms at Reno Plant 01 (no such feed): "Packing line gg1e is off."; 1862 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line gg1e is off."
   0 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 4715 · 1 signal | toast: - | live: -
   88 ms  Dallas Plant 02 | On since | toast: - | live: -
   1084 ms  Dallas Plant 02 | Off since | toast: - | live: -
   1201 ms  Dallas Plant 02 | Off since | toast: - | live: Packing line gg1e is off.Dismiss
   1213 ms  Dallas Plant 02 | Off since | toast: Packing line gg1e is off. | live: Packing line gg1e is off.Dismiss
   1651 ms  -- pressed Reno Plant 01
   1789 ms  Reno Plant 01 | no such feed | toast: Packing line gg1e is off. | live: Packing line gg1e is off.Dismiss
   1862 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line gg1e is off. | live: Packing line gg1e is off.Dismiss
   5217 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7296 ms  -- pressed Dallas Plant 02
   7421 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7555 ms  Dallas Plant 02 | row: Off Sends as Meter Bridge 4715 · 1 signa | toast: - | live: -
BAD 1440px turn-on: shown or announced after: 1862 ms at Reno Plant 01 (no such feed): "Packing line g8nj is on."; 1950 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line g8nj is on."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 95119 · 1  | toast: - | live: -
   89 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1124 ms  Dallas Plant 02 | On since | toast: - | live: -
   1246 ms  Dallas Plant 02 | On since | toast: - | live: Packing line g8nj is on.Dismiss
   1254 ms  Dallas Plant 02 | On since | toast: Packing line g8nj is on. | live: Packing line g8nj is on.Dismiss
   1704 ms  -- pressed Reno Plant 01
   1862 ms  Reno Plant 01 | no such feed | toast: Packing line g8nj is on. | live: Packing line g8nj is on.Dismiss
   1950 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line g8nj is on. | live: Packing line g8nj is on.Dismiss
   5258 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7340 ms  -- pressed Dallas Plant 02
   7464 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7567 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 95119 · 1 signa | toast: - | live: -
BAD 1440px two: shown or announced after: 2750 ms at Reno Plant 01 (no such feed): "Packing line jgzn b saved."; 2871 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line jgzn b saved."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 45914 · 1  | toast: - | live: -
   80 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1054 ms  Dallas Plant 02 | On since | toast: - | live: -
   1168 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jgzn is on.Dismiss
   1180 ms  Dallas Plant 02 | On since | toast: Packing line jgzn is on. | live: Packing line jgzn is on.Dismiss
   1587 ms  Dallas Plant 02 | On since | toast: - | live: -
   1703 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jgzn is on.Dismiss / Packing line jgzn is on.Dismiss
   1719 ms  Dallas Plant 02 | On since | toast: Packing line jgzn is on. | live: Packing line jgzn is on.Dismiss / Packing line jgzn is on.Dismiss
   2175 ms  Dallas Plant 02 | On since | toast: - | live: -
   2275 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jgzn b saved.Dismiss
   2280 ms  Dallas Plant 02 | On since | toast: Packing line jgzn b saved. | live: Packing line jgzn b saved.Dismiss
   2618 ms  -- pressed Reno Plant 01
   2750 ms  Reno Plant 01 | no such feed | toast: Packing line jgzn b saved. | live: Packing line jgzn b saved.Dismiss
   2871 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line jgzn b saved. | live: Packing line jgzn b saved.Dismiss
   6280 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   8266 ms  -- pressed Dallas Plant 02
   8386 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   8545 ms  Dallas Plant 02 | row: b On Sends as Meter Bridge 45914 · 1 sig | toast: - | live: -
node:internal/modules/run_main:123
    triggerUncaughtException(
    ^

locator.click: Timeout 6000ms exceeded.
Call log:
[2m  - waiting for locator('main button[aria-haspopup=menu]').first()[22m

    at more (/tmp/claude-0/s/378828090860/scratchpad/visit.mjs:13:85)
    at /tmp/claude-0/s/378828090860/scratchpad/visit.mjs:23:268 {
  log: [
    "  - waiting for locator('main button[aria-haspopup=menu]').first()"
  ],
  name: 'TimeoutError'
}

Node.js v22.24.0
--  390px leave: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 69253 · 1  | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   987 ms  Dallas Plant 02 | On since | toast: - | live: -
   1103 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jyzu is on.Dismiss
   1116 ms  Dallas Plant 02 | On since | toast: Packing line jyzu is on. | live: Packing line jyzu is on.Dismiss
   7531 ms  - | other page | toast: Packing line jyzu is on. | live: Packing line jyzu is on.Dismiss
   7540 ms  -- left
   8541 ms  Dallas Plant 02 | no such feed | toast: Packing line jyzu is on. | live: Packing line jyzu is on.Dismiss
   8561 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 69253 · 1 signa | toast: Packing line jyzu is on. | live: Packing line jyzu is on.Dismiss
   8562 ms  -- back
   11473 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 69253 · 1 signa | toast: - | live: -
BAD 390px removed: shown or announced after: 1898 ms at Reno Plant 01 (no such feed): "Packing line hycr removed."; 1948 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hycr removed."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 75077 · 1  | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1366 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line hycr removed.Dismiss
   1379 ms  Dallas Plant 02 | no such feed | toast: Packing line hycr removed. | live: Packing line hycr removed.Dismiss
   1806 ms  -- pressed Reno Plant 01
   1898 ms  Reno Plant 01 | no such feed | toast: Packing line hycr removed. | live: Packing line hycr removed.Dismiss
   1948 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line hycr removed. | live: Packing line hycr removed.Dismiss
   5684 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7366 ms  -- pressed Dallas Plant 02
   7463 ms  Dallas Plant 02 | no such feed | toast: - | live: -
ok  390px return: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 87487 · 1  | toast: - | live: -
   66 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1510 ms  -- answer held
   1684 ms  -- pressed Reno Plant 01
   1784 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1957 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2364 ms  -- pressed Dallas Plant 02
   2457 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   2560 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 87487 · 1 signa | toast: - | live: -
   2967 ms  -- answer sent
BAD 390px role: shown or announced after: 28200 ms at Dallas Plant 02 (On since): "-"; 28230 ms at Dallas Plant 02 (On since): "Packing line if4z is on."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 96867 · 1  | toast: - | live: -
   73 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1517 ms  -- roles 200
   28022 ms  -- session read false
   28085 ms  Dallas Plant 02 | On since | toast: - | live: -
   28200 ms  Dallas Plant 02 | On since | toast: - | live: Packing line if4z is on.Dismiss
   28230 ms  Dallas Plant 02 | On since | toast: Packing line if4z is on. | live: Packing line if4z is on.Dismiss
node:internal/modules/run_main:123
    triggerUncaughtException(
    ^

locator.click: Timeout 6000ms exceeded.
Call log:
[2m  - waiting for locator('main button[aria-haspopup=menu]').first()[22m

    at more (/tmp/claude-0/s/378828090860/scratchpad/visit.mjs:13:85)
    at /tmp/claude-0/s/378828090860/scratchpad/visit.mjs:16:32 {
  log: [
    "  - waiting for locator('main button[aria-haspopup=menu]').first()"
  ],
  name: 'TimeoutError'
}

Node.js v22.24.0
BAD 390px turn-off: shown or announced after: 1639 ms at Reno Plant 01 (no such feed): "Packing line fcrs is off."; 1740 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line fcrs is off."
   0 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 53798 · 1 signa | toast: - | live: -
   71 ms  Dallas Plant 02 | On since | toast: - | live: -
   984 ms  Dallas Plant 02 | Off since | toast: - | live: -
   1106 ms  Dallas Plant 02 | Off since | toast: - | live: Packing line fcrs is off.Dismiss
   1116 ms  Dallas Plant 02 | Off since | toast: Packing line fcrs is off. | live: Packing line fcrs is off.Dismiss
   1543 ms  -- pressed Reno Plant 01
   1639 ms  Reno Plant 01 | no such feed | toast: Packing line fcrs is off. | live: Packing line fcrs is off.Dismiss
   1740 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line fcrs is off. | live: Packing line fcrs is off.Dismiss
   5409 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7069 ms  -- pressed Dallas Plant 02
   7184 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7297 ms  Dallas Plant 02 | row: Off Sends as Meter Bridge 53798 · 1 sign | toast: - | live: -
BAD 390px turn-on: shown or announced after: 1675 ms at Reno Plant 01 (no such feed): "Packing line fcx5 is on."; 1719 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line fcx5 is on."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 53996 · 1  | toast: - | live: -
   67 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   988 ms  Dallas Plant 02 | On since | toast: - | live: -
   1099 ms  Dallas Plant 02 | On since | toast: - | live: Packing line fcx5 is on.Dismiss
   1129 ms  Dallas Plant 02 | On since | toast: Packing line fcx5 is on. | live: Packing line fcx5 is on.Dismiss
   1562 ms  -- pressed Reno Plant 01
   1675 ms  Reno Plant 01 | no such feed | toast: Packing line fcx5 is on. | live: Packing line fcx5 is on.Dismiss
   1719 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line fcx5 is on. | live: Packing line fcx5 is on.Dismiss
   5431 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7175 ms  -- pressed Dallas Plant 02
   7252 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7352 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 53996 · 1 signa | toast: - | live: -
BAD 390px two: shown or announced after: 2602 ms at Reno Plant 01 (no such feed): "Packing line jh53 is on."; 2718 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line jh53 is on."; 5824 ms at Reno Plant 01 (row: Testing Sends as
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 46096 · 1  | toast: - | live: -
   69 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1026 ms  Dallas Plant 02 | On since | toast: - | live: -
   1115 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jh53 is on.Dismiss
   1162 ms  Dallas Plant 02 | On since | toast: Packing line jh53 is on. | live: Packing line jh53 is on.Dismiss
   1592 ms  Dallas Plant 02 | On since | toast: - | live: -
   2182 ms  Dallas Plant 02 | On since | toast: - | live: Packing line jh53 is on.Dismiss / Packing line jh53 is on.Dismiss
   2195 ms  Dallas Plant 02 | On since | toast: Packing line jh53 is on. | live: Packing line jh53 is on.Dismiss / Packing line jh53 is on.Dismiss
   2506 ms  -- pressed Reno Plant 01
   2602 ms  Reno Plant 01 | no such feed | toast: Packing line jh53 is on. | live: Packing line jh53 is on.Dismiss / Packing line jh53 is on.Dismiss
   2718 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line jh53 is on. | live: Packing line jh53 is on.Dismiss / Packing line jh53 is on.Dismiss
   5824 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: Packing line jh53 b saved.Dismiss
   5828 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line jh53 b saved. | live: Packing line jh53 b saved.Dismiss
   8084 ms  -- pressed Dallas Plant 02
   8185 ms  Dallas Plant 02 | no such feed | toast: Packing line jh53 b saved. | live: Packing line jh53 b saved.Dismiss
   8238 ms  Dallas Plant 02 | row: b On Sends as Meter Bridge 46096 · 1 sig | toast: Packing line jh53 b saved. | live: Packing line jh53 b saved.Dismiss
   9848 ms  Dallas Plant 02 | row: b On Sends as Meter Bridge 46096 · 1 sig | toast: - | live: -
BAD 390px wait: shown or announced after: 3271 ms at Reno Plant 01 (no such feed): "Packing line hy5v is on."; 3330 ms at Reno Plant 01 (row: Testing Sends as Reno Bridge · no signal): "Packing line hy5v is on."
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 74848 · 1  | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   976 ms  Dallas Plant 02 | On since | toast: - | live: -
   1085 ms  Dallas Plant 02 | On since | toast: - | live: Packing line hy5v is on.Dismiss
   1115 ms  Dallas Plant 02 | On since | toast: Packing line hy5v is on. | live: Packing line hy5v is on.Dismiss
   1480 ms  Dallas Plant 02 | On since | toast: - | live: -
   1585 ms  Dallas Plant 02 | On since | toast: - | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   1598 ms  Dallas Plant 02 | On since | toast: Packing line hy5v is on. | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   3004 ms  Dallas Plant 02 | On since | toast: - | live: -
   3118 ms  Dallas Plant 02 | On since | toast: - | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   3131 ms  Dallas Plant 02 | On since | toast: Packing line hy5v is on. | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   3175 ms  -- pressed Reno Plant 01
   3271 ms  Reno Plant 01 | no such feed | toast: Packing line hy5v is on. | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   3330 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: Packing line hy5v is on. | live: Packing line hy5v is on.Dismiss / Packing line hy5v is on.Dismiss
   5375 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   8752 ms  -- pressed Dallas Plant 02
   8848 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   8888 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 74848 · 1 signa | toast: - | live: -
```
## Frame by frame, after
```
ok  1440px late: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 25366 · 1  | toast: - | live: -
   83 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1572 ms  -- answer held
   1788 ms  -- pressed Reno Plant 01
   1921 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2121 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2441 ms  -- answer sent
--  1440px leave: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 18912 · 1  | toast: - | live: -
   82 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1057 ms  Dallas Plant 02 | On since | toast: - | live: -
   1167 ms  Dallas Plant 02 | On since | toast: - | live: Packing line n6gw is on.Dismiss
   1179 ms  Dallas Plant 02 | On since | toast: Packing line n6gw is on. | live: Packing line n6gw is on.Dismiss
   1565 ms  - | other page | toast: Packing line n6gw is on. | live: Packing line n6gw is on.Dismiss
   1575 ms  -- left
   2556 ms  Dallas Plant 02 | no such feed | toast: Packing line n6gw is on. | live: Packing line n6gw is on.Dismiss
   2567 ms  -- back
   2600 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 18912 · 1 signa | toast: Packing line n6gw is on. | live: Packing line n6gw is on.Dismiss
   5207 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 18912 · 1 signa | toast: - | live: -
ok  1440px removed: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 82367 · 1  | toast: - | live: -
   102 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1543 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line mea7 removed.Dismiss
   1545 ms  Dallas Plant 02 | no such feed | toast: Packing line mea7 removed. | live: Packing line mea7 removed.Dismiss
   1983 ms  -- pressed Reno Plant 01
   2109 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2165 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7664 ms  -- pressed Dallas Plant 02
   7788 ms  Dallas Plant 02 | no such feed | toast: - | live: -
ok  1440px return: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 3887 · 1 s | toast: - | live: -
   95 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1585 ms  -- answer held
   1772 ms  -- pressed Reno Plant 01
   1915 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2093 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2512 ms  -- pressed Dallas Plant 02
   2610 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   2786 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 3887 · 1 signal | toast: - | live: -
   3132 ms  -- answer sent
ok  1440px role: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 37082 · 1  | toast: - | live: -
   88 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1566 ms  -- roles 200
   11608 ms  -- session read true
   11693 ms  Dallas Plant 02 | On since | toast: - | live: -
ok  1440px saved: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: old Testing Sends as Meter Bridge 81213  | toast: - | live: -
   90 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1593 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line mddw saved.Dismiss
   1604 ms  Dallas Plant 02 | no such feed | toast: Packing line mddw saved. | live: Packing line mddw saved.Dismiss
   2053 ms  -- pressed Reno Plant 01
   2165 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2326 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7606 ms  -- pressed Dallas Plant 02
   7725 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7891 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 81213 · 1  | toast: - | live: -
ok  1440px turn-off: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 74683 · 1 signa | toast: - | live: -
   114 ms  Dallas Plant 02 | On since | toast: - | live: -
   1106 ms  Dallas Plant 02 | Off since | toast: - | live: -
   1217 ms  Dallas Plant 02 | Off since | toast: - | live: Packing line m8cl is off.Dismiss
   1229 ms  Dallas Plant 02 | Off since | toast: Packing line m8cl is off. | live: Packing line m8cl is off.Dismiss
   1667 ms  -- pressed Reno Plant 01
   1809 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1941 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7397 ms  -- pressed Dallas Plant 02
   7519 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7696 ms  Dallas Plant 02 | row: Off Sends as Meter Bridge 74683 · 1 sign | toast: - | live: -
ok  1440px turn-on: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 59767 · 1  | toast: - | live: -
   113 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1125 ms  Dallas Plant 02 | On since | toast: - | live: -
   1232 ms  Dallas Plant 02 | On since | toast: - | live: Packing line lwun is on.Dismiss
   1243 ms  Dallas Plant 02 | On since | toast: Packing line lwun is on. | live: Packing line lwun is on.Dismiss
   1681 ms  -- pressed Reno Plant 01
   1816 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1929 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7314 ms  -- pressed Dallas Plant 02
   7451 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7576 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 59767 · 1 signa | toast: - | live: -
ok  1440px two: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 2983 · 1 s | toast: - | live: -
   88 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1057 ms  Dallas Plant 02 | On since | toast: - | live: -
   1172 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mu6i is on.Dismiss
   1184 ms  Dallas Plant 02 | On since | toast: Packing line mu6i is on. | live: Packing line mu6i is on.Dismiss
   1587 ms  Dallas Plant 02 | On since | toast: - | live: -
   1692 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mu6i is on.Dismiss / Packing line mu6i is on.Dismiss
   1701 ms  Dallas Plant 02 | On since | toast: Packing line mu6i is on. | live: Packing line mu6i is on.Dismiss / Packing line mu6i is on.Dismiss
   2210 ms  Dallas Plant 02 | On since | toast: - | live: -
   2289 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mu6i b saved.Dismiss
   2301 ms  Dallas Plant 02 | On since | toast: Packing line mu6i b saved. | live: Packing line mu6i b saved.Dismiss
   2670 ms  -- pressed Reno Plant 01
   2805 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2959 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   8320 ms  -- pressed Dallas Plant 02
   8446 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   8610 ms  Dallas Plant 02 | row: b On Sends as Meter Bridge 2983 · 1 sign | toast: - | live: -
ok  1440px wait: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 96057 · 1  | toast: - | live: -
   163 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1185 ms  Dallas Plant 02 | On since | toast: - | live: -
   1290 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mou1 is on.Dismiss
   1302 ms  Dallas Plant 02 | On since | toast: Packing line mou1 is on. | live: Packing line mou1 is on.Dismiss
   1704 ms  Dallas Plant 02 | On since | toast: - | live: -
   1808 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mou1 is on.Dismiss / Packing line mou1 is on.Dismiss
   1819 ms  Dallas Plant 02 | On since | toast: Packing line mou1 is on. | live: Packing line mou1 is on.Dismiss / Packing line mou1 is on.Dismiss
   3239 ms  Dallas Plant 02 | On since | toast: - | live: -
   3357 ms  Dallas Plant 02 | On since | toast: - | live: Packing line mou1 is on.Dismiss / Packing line mou1 is on.Dismiss
   3386 ms  Dallas Plant 02 | On since | toast: Packing line mou1 is on. | live: Packing line mou1 is on.Dismiss / Packing line mou1 is on.Dismiss
   3441 ms  -- pressed Reno Plant 01
   3597 ms  Reno Plant 01 | no such feed | toast: - | live: -
   3710 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   9105 ms  -- pressed Dallas Plant 02
   9257 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   9355 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 96057 · 1 signa | toast: - | live: -
ok  390px late: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 20694 · 1  | toast: - | live: -
   90 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1544 ms  -- answer held
   1715 ms  -- pressed Reno Plant 01
   1811 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1980 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2323 ms  -- answer sent
--  390px leave: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 59106 · 1  | toast: - | live: -
   101 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1048 ms  Dallas Plant 02 | On since | toast: - | live: -
   1161 ms  Dallas Plant 02 | On since | toast: - | live: Packing line lwbt is on.Dismiss
   1174 ms  Dallas Plant 02 | On since | toast: Packing line lwbt is on. | live: Packing line lwbt is on.Dismiss
   7619 ms  - | other page | toast: Packing line lwbt is on. | live: Packing line lwbt is on.Dismiss
   7626 ms  -- left
   8635 ms  Dallas Plant 02 | no such feed | toast: Packing line lwbt is on. | live: Packing line lwbt is on.Dismiss
   8639 ms  -- back
   8662 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 59106 · 1 signa | toast: Packing line lwbt is on. | live: Packing line lwbt is on.Dismiss
   11542 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 59106 · 1 signa | toast: - | live: -
ok  390px removed: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 34728 · 1  | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1368 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line ldik removed.Dismiss
   1380 ms  Dallas Plant 02 | no such feed | toast: Packing line ldik removed. | live: Packing line ldik removed.Dismiss
   1810 ms  -- pressed Reno Plant 01
   1929 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2036 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7356 ms  -- pressed Dallas Plant 02
   7458 ms  Dallas Plant 02 | no such feed | toast: - | live: -
ok  390px return: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 57439 · 1  | toast: - | live: -
   84 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1536 ms  -- answer held
   1715 ms  -- pressed Reno Plant 01
   1826 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1975 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   2406 ms  -- pressed Dallas Plant 02
   2514 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   2614 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 57439 · 1 signa | toast: - | live: -
   3030 ms  -- answer sent
ok  390px role: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 34791 · 1  | toast: - | live: -
   90 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1541 ms  -- roles 200
   11596 ms  -- session read true
   11648 ms  Dallas Plant 02 | On since | toast: - | live: -
ok  390px saved: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: old Testing Sends as Meter Bridge 9863 · | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1452 ms  Dallas Plant 02 | no such feed | toast: - | live: Packing line kuc8 saved.Dismiss
   1465 ms  Dallas Plant 02 | no such feed | toast: Packing line kuc8 saved. | live: Packing line kuc8 saved.Dismiss
   1893 ms  -- pressed Reno Plant 01
   1990 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2123 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7422 ms  -- pressed Dallas Plant 02
   7518 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7677 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 9863 · 1 s | toast: - | live: -
ok  390px turn-off: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 10041 · 1 signa | toast: - | live: -
   76 ms  Dallas Plant 02 | On since | toast: - | live: -
   1034 ms  Dallas Plant 02 | Off since | toast: - | live: -
   1144 ms  Dallas Plant 02 | Off since | toast: - | live: Packing line kuh9 is off.Dismiss
   1157 ms  Dallas Plant 02 | Off since | toast: Packing line kuh9 is off. | live: Packing line kuh9 is off.Dismiss
   1587 ms  -- pressed Reno Plant 01
   1711 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1841 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7215 ms  -- pressed Dallas Plant 02
   7324 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7459 ms  Dallas Plant 02 | row: Off Sends as Meter Bridge 10041 · 1 sign | toast: - | live: -
ok  390px turn-on: nothing from the old visit after it
   0 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 10237 · 1  | toast: - | live: -
   73 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1069 ms  Dallas Plant 02 | On since | toast: - | live: -
   1184 ms  Dallas Plant 02 | On since | toast: - | live: Packing line kun2 is on.Dismiss
   1198 ms  Dallas Plant 02 | On since | toast: Packing line kun2 is on. | live: Packing line kun2 is on.Dismiss
   1627 ms  -- pressed Reno Plant 01
   1735 ms  Reno Plant 01 | no such feed | toast: - | live: -
   1876 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   7176 ms  -- pressed Dallas Plant 02
   7282 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   7411 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 10237 · 1 signa | toast: - | live: -
ok  390px two: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 35294 · 1  | toast: - | live: -
   71 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   1002 ms  Dallas Plant 02 | On since | toast: - | live: -
   1105 ms  Dallas Plant 02 | On since | toast: - | live: Packing line ldzr is on.Dismiss
   1117 ms  Dallas Plant 02 | On since | toast: Packing line ldzr is on. | live: Packing line ldzr is on.Dismiss
   1522 ms  Dallas Plant 02 | On since | toast: - | live: -
   2086 ms  Dallas Plant 02 | On since | toast: - | live: Packing line ldzr is on.Dismiss / Packing line ldzr is on.Dismiss
   2099 ms  Dallas Plant 02 | On since | toast: Packing line ldzr is on. | live: Packing line ldzr is on.Dismiss / Packing line ldzr is on.Dismiss
   2428 ms  -- pressed Reno Plant 01
   2543 ms  Reno Plant 01 | no such feed | toast: - | live: -
   2635 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   8057 ms  -- pressed Dallas Plant 02
   8150 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   8272 ms  Dallas Plant 02 | row: b On Sends as Meter Bridge 35294 · 1 sig | toast: - | live: -
ok  390px wait: nothing from the old visit after it
   1 ms  Dallas Plant 02 | row: Testing Sends as Meter Bridge 35081 · 1  | toast: - | live: -
   74 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   993 ms  Dallas Plant 02 | On since | toast: - | live: -
   1106 ms  Dallas Plant 02 | On since | toast: - | live: Packing line ldta is on.Dismiss
   1136 ms  Dallas Plant 02 | On since | toast: Packing line ldta is on. | live: Packing line ldta is on.Dismiss
   1538 ms  Dallas Plant 02 | On since | toast: - | live: -
   1656 ms  Dallas Plant 02 | On since | toast: - | live: Packing line ldta is on.Dismiss / Packing line ldta is on.Dismiss
   1672 ms  Dallas Plant 02 | On since | toast: Packing line ldta is on. | live: Packing line ldta is on.Dismiss / Packing line ldta is on.Dismiss
   3065 ms  Dallas Plant 02 | On since | toast: - | live: -
   3170 ms  Dallas Plant 02 | On since | toast: - | live: Packing line ldta is on.Dismiss / Packing line ldta is on.Dismiss
   3200 ms  Dallas Plant 02 | On since | toast: Packing line ldta is on. | live: Packing line ldta is on.Dismiss / Packing line ldta is on.Dismiss
   3247 ms  -- pressed Reno Plant 01
   3366 ms  Reno Plant 01 | no such feed | toast: - | live: -
   3489 ms  Reno Plant 01 | row: Testing Sends as Reno Bridge · no signal | toast: - | live: -
   8891 ms  -- pressed Dallas Plant 02
   8987 ms  Dallas Plant 02 | no such feed | toast: - | live: -
   9095 ms  Dallas Plant 02 | row: On Sends as Meter Bridge 35081 · 1 signa | toast: - | live: -
```
## The status cases, the waiting toasts and the export toast, after
```
ok  1440x420 case A page and toast disagreed for 0 ms
ok  1440x420 case A "is off." showed for 4017 ms
== state 1440x420 case A: 0 bad
ok  1440x420 case B page and toast disagreed for 0 ms
ok  1440x420 case B nothing was said about what the other Admin did
== state 1440x420 case B: 0 bad
ok  1440x900 case A page and toast disagreed for 0 ms
ok  1440x900 case A "is off." showed for 4027 ms
== state 1440x900 case A: 0 bad
ok  1440x900 case B page and toast disagreed for 0 ms
ok  1440x900 case B nothing was said about what the other Admin did
== state 1440x900 case B: 0 bad
ok  390x844 case A page and toast disagreed for 0 ms
ok  390x844 case A "is off." showed for 4017 ms
== state 390x844 case A: 0 bad
ok  390x844 case B page and toast disagreed for 0 ms
ok  390x844 case B nothing was said about what the other Admin did
== state 390x844 case B: 0 bad
ok  1440x420 light short a toast with Open arrives over Rename: shows by the dialog: {"title":"231/231","own":"shell","at":"96-324","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1440x420 light short    time, with an action: shown 9964 ms in all (10000 expected), read 1 time, never on a dialog
ok  1440x420 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v4 1440x420 light short action: 3 checks, 0 bad
ok  1440x420 light short Turn off refused, focus on the notice, toast shows by the dialog: {"title":"231/231","own":"shell","at":"51-369","text0":"231/231","text1":"231/231","text2":"231/231","focused This feed has ":"23
ok  1440x420 light short    focus after Close: Turn off…
ok  1440x420 light short    time: shown 3976 ms in all (4000 expected), read 1 time, never on a dialog
ok  1440x420 light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"129-290","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  1440x420 light short    time: shown 3965 ms in all (4000 expected), read 1 time, never on a dialog
ok  1440x420 light short Rename, its field focused, toast shows by the dialog: {"title":"231/231","own":"shell","at":"96-324","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1440x420 light short    2nd message takes the 1st one's place, as today
ok  1440x420 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v5 1440x420 light short conflict,remove,rename: 8 checks, 0 bad
ok  1440x420 light short Add signal, its field focused, toast shows by the dialog: {"title":"231/231","own":"shell","at":"0-420","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  1440x420 light short the form's own discard question, toast shows by the dialog: {"title":"231/231","own":"page","at":"139-280","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231
ok  1440x420 light short    Keep editing goes back to the form: toast shows by the dialog
BAD 1440x420 light short    time: shown 3553 ms in all (4000 expected), read 1 time, never on a dialog
ok  1440x420 light short Remove, then Rename: toast shows by the dialog, then shows by the dialog: {"title":"231/231","own":"shell","at":"96-324","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231
ok  1440x420 light short    time: shown 3906 ms in all (4000 expected), read 1 time, never on a dialog
ok  1440x420 light short    no dialog, time: shown 3997 ms in all (4000 expected), read 1 time, never on a dialog
ok  1440x420 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v4 1440x420 light short nested,swap,plain: 8 checks, 1 bad
ok  390x844 light short a toast with Open arrives over Rename: waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x844 light short    time, with an action: shown 9991 ms in all (10000 expected), read 1 time, never on a dialog
ok  390x844 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v4 390x844 light short action: 3 checks, 0 bad
ok  390x844 light short Turn off refused, focus on the notice, toast shows by the dialog: {"title":"231/231","own":"shell","at":"479-844","text0":"231/231","text1":"231/231","text2":"231/231","focused This feed has ":"23
ok  390x844 light short    focus after Close: Turn off…
ok  390x844 light short    time: shown 3981 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"604-844","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  390x844 light short    time: shown 3983 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x844 light short    1st message: shown 3977 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short    2nd message, which came while the 1st waited: shown 3996 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v5 390x844 light short conflict,remove,rename: 9 checks, 0 bad
ok  390x844 light short Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  390x844 light short the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"624-844","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard"
ok  390x844 light short    Keep editing goes back to the form: toast waits
ok  390x844 light short    time: shown 3978 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short Remove, then Rename: toast shows by the dialog, then waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x844 light short    time: shown 3972 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short    no dialog, time: shown 3999 ms in all (4000 expected), read 1 time, never on a dialog
ok  390x844 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== v4 390x844 light short nested,swap,plain: 8 checks, 0 bad
```
The one BAD is a toast counted 447 ms short of 4 s as it moves between dialogs. The last round measured the same on the code before it: it is how the script samples.
## Close only again, on the final code
```
ok  add 1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late tu
ok  add 1440px turn-off click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off click 600 z6gd at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.new bar setup 1 approved none,
ok  remove 390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off tap 600 zk75 has changed
ok  remove 390px turn-off tap 600 ms: closed on purpose (focus then on button "Turn off…"), opened again as "Turn off Late turn-off tap 600 zk75 at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp °C setup 1 approved 1; audit entr
ok  unit 1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 3 approved 1, m304.wind °C setup 1 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes click 600 znvz has changed
ok  unit 1440px changes click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes click 600 znvz at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.temp in/s setup 3 a
ok  unit 1440px turn-off held 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off held 600 z6lx has changed
ok  unit 1440px turn-off held 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off held 600 z6lx at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m
ok  unit 390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off tap 600 z6rq has changed
ok  unit 390px turn-off tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off tap 600 z6rq at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m304
ok  unit 390px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.temp in/s setup 2 approved none, m304.wind °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on tap 600 zmuy has chan
ok  unit 390px turn-on tap 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on tap 600 zmuy at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.temp in/s setup 2 approved 2, m304.wind °
```
