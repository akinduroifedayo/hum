# Turn off compares the signals too (#1735)

Two Admins of an invented plant, a local Hum, Chromium. "before" is d6f6acfeb, "after" is 2a6307ae8. Each run: Ada opens the question, Mei makes exactly one change to the signals, Ada presses and goes on pressing the same place or key. 250 ms are added to every request. The rows are read from the database.

## Correction to the last round
`late-press-and-status.md` in f3fa9f323 showed Turn off as safe after a changed unit. In those runs Mei also turned the feed off and on, which raised its version (v2 to v4). They did not cover a change to the signals alone. On d6f6acfeb that change let the turn off through, as below.

## Red, on d6f6acfeb
Server test, real database (after Mei's edit the version is the same and the mapping has risen, both asserted first):
```
  AssertionError [ERR_ASSERTION]: the unit
  + actual - expected
  
    [
  +   200,
  +   undefined,
  +   'off'
  -   409,
  -   'changed',
  -   'on'
    ]
  
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: [ 200, undefined, 'off' ],
    expected: [ 409, 'changed', 'on' ],
    operator: 'deepStrictEqual',
    diff: 'simple'
```
Web test, with a fixture whose mapping edit leaves the version (Turn on and Turn on changes still pass):
```
  ✔ only closes, and sends nothing more: Turn on (68.997815ms)
  ✔ only closes, and sends nothing more: Turn on changes (63.800661ms)
  ✖ only closes, and sends nothing more: Turn off (6.253003ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected
  
    [
  +   'Keep on',
  +   'Turn off'
  -   'Close'
    ]
  
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: [ 'Keep on', 'Turn off' ],
    expected: [ 'Close' ],
    operator: 'deepStrictEqual',
    diff: 'simple'
```
Live:
```
unit 390px turn-off tap 600 ms:
   opened on feed on v2: m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 6
   after Mei  feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7
   press 1 on button "Turn off" -> "Turn off Late turn-off tap 600 vkgr at Dallas Plant 02?" [Keep on / Turn off], focus button "Turn off" | feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
unit 1440px turn-off click 600 ms:
   opened on feed on v2: m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 6
   after Mei  feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7
   press 1 on button "Turn off" -> "Turn off Late turn-off click 600 vkm4 at Dallas Plant 02?" [Keep on / Turn off], focus button "Turn off" | feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
unit 1440px turn-off held 600 ms:
   opened on feed on v2: m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 6
   after Mei  feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7
   press 1 on button "Turn off" -> "Turn on Late turn-off held 600 vks5 at Dallas Plant 02?" [Keep off / Turn on], focus button "Close" | feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
add 390px turn-off tap 600 ms:
   opened on feed on v2: m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 6
   after Mei  feed on v2: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 7
   press 1 on button "Turn off" -> no dialog, focus button "Turn on…" | feed off v3: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
remove 390px turn-off tap 600 ms:
   opened on feed on v2: m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 6
   after Mei  feed on v2: m304.temp °C setup 1 approved 1; audit entries 7
   press 1 on button "Turn off" -> "Turn off Late turn-off tap 600 w336 at Dallas Plant 02?" [Keep on / Turn off], focus button "Turn off" | feed off v3: m304.temp °C setup 1 approved 1; audit entries 8
```
## Close only, after
```
ok  add 1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.new bar setup 1 approved none, m304.temp °F setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes click 600 1w91 has changed
ok  add 1440px changes click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes click 600 1w91 at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.new bar setup 1 approved 1, m304.temp °F setup 2 approved 2, m304.wind °C setup 1 approved 1; audit entries 10
ok  add 1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off click 600 026l has changed
ok  add 1440px turn-off click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off click 600 026l at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  add 1440px turn-on click 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved none, m304.wind °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on click 600 0z8d has changed
ok  add 1440px turn-on click 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on click 600 0z8d at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.new bar setup 1 approved 1, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  add 390px changes tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.new bar setup 1 approved none, m304.temp °F setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes tap 600 1sgy has changed
ok  add 390px changes tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes tap 600 1sgy at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.new bar setup 1 approved 1, m304.temp °F setup 2 approved 2, m304.wind °C setup 1 approved 1; audit entries 10
ok  add 390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off tap 600 zxjt has changed
ok  add 390px turn-off tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off tap 600 zxjt at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  add 390px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.new bar setup 1 approved none, m304.temp °C setup 1 approved none, m304.wind °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on tap 600 0v91 has changed
ok  add 390px turn-on tap 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on tap 600 0v91 at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.new bar setup 1 approved 1, m304.temp °C setup 1 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  remove 1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp °F setup 2 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes click 600 291s has changed
ok  remove 1440px changes click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes click 600 291s at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.temp °F setup 2 approved 2; audit entries 9
ok  remove 1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off click 600 0fkz has changed
ok  remove 1440px turn-off click 600 ms: closed on purpose (focus then on button "Turn off…"), opened again as "Turn off Late turn-off click 600 0fkz at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp °C setup 1 approved 1; audit entries 8
ok  remove 1440px turn-on click 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.temp °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on click 600 1c3q has changed
ok  remove 1440px turn-on click 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on click 600 1c3q at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.temp °C setup 1 approved 1; audit entries 6
ok  remove 390px changes tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp °F setup 2 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes tap 600 25hs has changed
ok  remove 390px changes tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes tap 600 25hs at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.temp °F setup 2 approved 2; audit entries 9
ok  remove 390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off tap 600 0dgo has changed
ok  remove 390px turn-off tap 600 ms: closed on purpose (focus then on button "Turn off…"), opened again as "Turn off Late turn-off tap 600 0dgo at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp °C setup 1 approved 1; audit entries 8
ok  remove 390px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.temp °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on tap 600 19d7 has changed
ok  remove 390px turn-on tap 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on tap 600 19d7 at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.temp °C setup 1 approved 1; audit entries 6
ok  unit 1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 3 approved 1, m304.wind °C setup 1 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes click 600 1pqa has changed
ok  unit 1440px changes click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes click 600 1pqa at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.temp in/s setup 3 approved 3, m304.wind °C setup 1 approved 1; audit entries 9
ok  unit 1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off click 600 zx0n has changed
ok  unit 1440px turn-off click 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off click 600 zx0n at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  unit 1440px turn-off held 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off held 600 zhdi has changed
ok  unit 1440px turn-off held 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off held 600 zhdi at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  unit 1440px turn-on click 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.temp in/s setup 2 approved none, m304.wind °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on click 600 0ta5 has changed
ok  unit 1440px turn-on click 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on click 600 0ta5 at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.temp in/s setup 2 approved 2, m304.wind °C setup 1 approved 1; audit entries 7
ok  unit 390px changes tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 3 approved 1, m304.wind °C setup 1 approved 1; audit entries 8; 1 sent; the dialog was never closed; now Late changes tap 600 1fhd has changed
ok  unit 390px changes tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn on the changes to Late changes tap 600 1fhd at Dallas Plant 02?" [Not now / Turn on], confirmed -> feed on v2: m304.temp in/s setup 3 approved 3, m304.wind °C setup 1 approved 1; audit entries 9
ok  unit 390px turn-off held 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off held 600 zh34 has changed
ok  unit 390px turn-off held 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off held 600 zh34 at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  unit 390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v2: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 7; 1 sent; the dialog was never closed; now Late turn-off tap 600 zhmp has changed
ok  unit 390px turn-off tap 600 ms: closed on purpose (focus then on button "Turn on changes…"), opened again as "Turn off Late turn-off tap 600 zhmp at Dallas Plant 02?" [Keep on / Turn off], confirmed -> feed off v3: m304.temp in/s setup 2 approved 1, m304.wind °C setup 1 approved 1; audit entries 8
ok  unit 390px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1: m304.temp in/s setup 2 approved none, m304.wind °C setup 1 approved none; audit entries 4; 1 sent; the dialog was never closed; now Late turn-on tap 600 0ixz has changed
ok  unit 390px turn-on tap 600 ms: closed on purpose (focus then on button "Turn on…"), opened again as "Turn on Late turn-on tap 600 0ixz at Dallas Plant 02?" [Keep testing / Turn on], confirmed -> feed on v2: m304.temp in/s setup 2 approved 2, m304.wind °C setup 1 approved 1; audit entries 7
```
What each dialog said (read as text):
```
add_1440_changes_click_600:    dialog: Late changes click 600 1w91 has changed On since Wed 30 Dec, 20:55, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F Changed, no
add_1440_turn-off_click_600:    dialog: Late turn-off click 600 026l has changed On since Wed 30 Dec, 20:54, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C m304.wind:
add_1440_turn-on_click_600:    dialog: Late turn-on click 600 0z8d has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, 
add_390_changes_tap_600:    dialog: Late changes tap 600 1sgy has changed On since Wed 30 Dec, 20:55, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F Changed, not 
add_390_turn-off_tap_600:    dialog: Late turn-off tap 600 zxjt has changed On since Wed 30 Dec, 20:54, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C m304.wind: D
add_390_turn-on_tap_600:    dialog: Late turn-on tap 600 0v91 has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Co
remove_1440_changes_click_600:    dialog: Late changes click 600 291s has changed On since Wed 30 Dec, 20:56, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F Changed, no
remove_1440_turn-off_click_600:    dialog: Late turn-off click 600 0fkz has changed On since Wed 30 Dec, 20:54, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
remove_1440_turn-on_click_600:    dialog: Late turn-on click 600 1c3q has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, 
remove_390_changes_tap_600:    dialog: Late changes tap 600 25hs has changed On since Wed 30 Dec, 20:55, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F Changed, not 
remove_390_turn-off_tap_600:    dialog: Late turn-off tap 600 0dgo has changed On since Wed 30 Dec, 20:54, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
remove_390_turn-on_tap_600:    dialog: Late turn-on tap 600 19d7 has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Co
unit_1440_changes_click_600:    dialog: Late changes click 600 1pqa has changed On since Wed 30 Dec, 20:55, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed, 
unit_1440_turn-off_click_600:    dialog: Late turn-off click 600 zx0n has changed On since Wed 30 Dec, 20:54, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed,
unit_1440_turn-off_held_600:    dialog: Late turn-off held 600 zhdi has changed On since Wed 30 Dec, 20:53, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed, 
unit_1440_turn-on_click_600:    dialog: Late turn-on click 600 0ta5 has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, 
unit_390_changes_tap_600:    dialog: Late changes tap 600 1fhd has changed On since Wed 30 Dec, 20:55, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed, no
unit_390_turn-off_held_600:    dialog: Late turn-off held 600 zh34 has changed On since Wed 30 Dec, 20:53, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed, 
unit_390_turn-off_tap_600_video:    dialog: Late turn-off tap 600 zhmp has changed On since Wed 30 Dec, 20:53, turned on by Ada Admin This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s Changed, n
unit_390_turn-on_tap_600:    dialog: Late turn-on tap 600 0ixz has changed Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. m304.temp: Drive Motor M-304 AST-0001, Co
```
## The reply to a turn off is lost, and Ada presses again
```
-- plain
open: on v2, audit entries 4
reply lost: off v3, audit entries 5 | Lost 4zs7 is already off Off since Wed 30 Dec, 20:58, turned off by Ada Admin · nothing it sends is saved Off since Wed 30 Dec, 20:58, turned off by Ada Admin, nothing it sends is saved There’s nothing left to turn off. Close
pressed again: off v3, audit entries 5 | server answered 200 | Lost 4zs7 is already off Off since Wed 30 Dec, 20:58, turned off by Ada Admin · nothing it sends is saved Off since Wed 30 Dec, 20:58, turned off by Ada Admin, nothing it sends is saved There’s nothing left to turn off. Close | 
-- edit
open: on v2, audit entries 4
reply lost: off v3, audit entries 5 | Lost 5cu3 is already off Off since Wed 30 Dec, 20:58, turned off by Ada Admin · nothing it sends is saved Off since Wed 30 Dec, 20:58, turned off by Ada Admin, nothing it sends is saved There’s nothing left to turn off. Close
Mei edits: off v3, audit entries 6
pressed again: off v3, audit entries 6 | server answered 200 | Lost 5cu3 is already off Off since Wed 30 Dec, 20:58, turned off by Ada Admin · nothing it sends is saved Off since Wed 30 Dec, 20:58, turned off by Ada Admin, nothing it sends is saved There’s nothing left to turn off. Close | 
```
## An ordinary turn off, before and after
Compared at 390 and 1440 px, light and dark: picture, words, markup, Tab order with focus rings, where focus goes after Escape and after the turn off, the message and the result. No difference.
## Remove feed and Rename, with an older look after only a unit changed (not changed here)
```
Remove feed, Ada's older look: 200 {"removed":true} | state off, removed true
Rename, Ada's older look: 200 | Renamed 5mph on signal in/s setup 2 approved false
```
