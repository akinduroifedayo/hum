# Stale dialog follow-up, #1735

Invented data. Ada in the browser by keyboard, Mei through the API. The database lines read `machine_signal`.

## Live, before (8913e459c), 390 px
```
390px · 1 changed unit, then a second press
   dialog: Turn on Unit before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on
   focus: button "Turn on"
   FAIL names °F
   FAIL focus is off Turn on
   database after a second Enter and Space: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL °F is not approved
390px · 1b Enter held down
   focus: button "Close" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL nothing approved
390px · 1c double click (mouse)
   FAIL locator.waitFor: Timeout 6000ms exceeded.
390px · 2 Mei changed the unit and turned it on
   dialog: Turn on the changes to Turned on before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for these signals as they are set up now. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Not now Turn on Held key before 390 xh9q is on. Dismiss
   buttons: Not now / Turn on | focus: button "Turn on" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
390px · 2b the only signal removed
   dialog: Turn on Emptied before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for 0 signals on 0 machines. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on Turned on before 390 xh9q is on. Dismiss
   buttons: Keep testing / Turn on | focus: button "Turn on" | database: no signals, feed testing
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn on Emptied before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for 0 signals on 0 machines. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Add a signal first. Keep testing Turn on Turned on before 390 xh9q is on. Dismiss | focus: button "Turn on"
   FAIL Close closes, focus stays in the page
390px · 2c turned on already, nothing changed
   dialog: (closed)
   buttons:  | focus: button "Turn off…" | database: m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn off On already before 390 xh9q at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Recorded with your name in the audit trail. Keep on Turn off On already before 390 xh9q is on. Dismiss | focus: button "Close"
   FAIL Close closes, focus stays in the page
390px · 2d turned off already
   dialog: (closed)
   buttons:  | focus: button "Turn on…" | database: m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn on Off already before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep off Turn on Off already before 390 xh9q is off. Dismiss | focus: button "Close"
   FAIL Close closes, focus stays in the page
390px · the feed can't be read after the refusal
   dialog: Turn on Unread before 390 xh9q at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on Off already before 390 xh9q is off. Dismiss
   buttons: Keep testing / Turn on | focus: button "Turn on"
   FAIL offers no approval
   ok   nothing approved
390px · 4 the feed was removed
   notice: (none) | dialog: (closed) | focus: h1 "Machine feeds"
   FAIL back in the list, and says why
bad: 1
exit 0
```

## Live, before (8913e459c), 1440 px
```
1440px · 1 changed unit, then a second press
   dialog: Turn on Unit before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on
   focus: button "Turn on"
   FAIL names °F
   FAIL focus is off Turn on
   database after a second Enter and Space: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL °F is not approved
1440px · 1b Enter held down
   focus: button "Turn off…" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL nothing approved
1440px · 1c double click (mouse)
   database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL nothing approved
1440px · 2 Mei changed the unit and turned it on
   dialog: Turn on the changes to Turned on before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for these signals as they are set up now. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Not now Turn on Double before 1440 xgki is on. Dismiss
   buttons: Not now / Turn on | focus: button "Turn on" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
1440px · 2b the only signal removed
   dialog: Turn on Emptied before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for 0 signals on 0 machines. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on Turned on before 1440 xgki is on. Dismiss
   buttons: Keep testing / Turn on | focus: button "Turn on" | database: no signals, feed testing
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn on Emptied before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for 0 signals on 0 machines. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Add a signal first. Keep testing Turn on Turned on before 1440 xgki is on. Dismiss | focus: button "Turn on"
   FAIL Close closes, focus stays in the page
1440px · 2c turned on already, nothing changed
   dialog: (closed)
   buttons:  | focus: button "Turn off…" | database: m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn off On already before 1440 xgki at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Recorded with your name in the audit trail. Keep on Turn off On already before 1440 xgki is on. Dismiss | focus: button "Close"
   FAIL Close closes, focus stays in the page
1440px · 2d turned off already
   dialog: (closed)
   buttons:  | focus: button "Turn on…" | database: m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   FAIL says so and offers only Close
   FAIL focus on Close
   after Enter: Turn on Off already before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep off Turn on Off already before 1440 xgki is off. Dismiss | focus: button "Close"
   FAIL Close closes, focus stays in the page
1440px · the feed can't be read after the refusal
   dialog: Turn on Unread before 1440 xgki at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep testing Turn on Off already before 1440 xgki is off. Dismiss
   buttons: Keep testing / Turn on | focus: button "Turn on"
   FAIL offers no approval
   ok   nothing approved
1440px · 4 the feed was removed
   notice: (none) | dialog: (closed) | focus: h1 "Machine feeds"
   FAIL back in the list, and says why
bad: 0
exit 0
```

## Live, after, 390 px
```
390px · 1 changed unit, then a second press
   dialog: Turn on Unit after 390 0rgw at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. Someone changed this feed, so nothing was saved. This is how it’s set up now. Check it, then try again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep testing Turn on
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how"
   ok   names °F
   ok   focus is off Turn on
   database after a second Enter and Space: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   °F is not approved
   database after a deliberate confirm: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   then it turns on as shown
390px · 1b Enter held down
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how" | database: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   nothing approved
390px · 1c double click (mouse)
   database: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   nothing approved
390px · 2 Mei changed the unit and turned it on
   dialog: Turned on after 390 0rgw is already on On since Wed 30 Dec, 15:19, turned on by Mei Tanaka No signal is waiting to be turned on. There’s nothing left to do. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
390px · 2b the only signal removed
   dialog: Emptied after 390 0rgw has no signals Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine There’s nothing to turn on. Add a signal first. Close
   buttons: Close | focus: button "Close" | database: no signals, feed testing
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: h2 "Signals 0"
   ok   Close closes, focus stays in the page
390px · 2c turned on already, nothing changed
   dialog: On already after 390 0rgw is already on On since Wed 30 Dec, 15:19, turned on by Mei Tanaka No signal is waiting to be turned on. There’s nothing left to do. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
390px · 2d turned off already
   dialog: Off already after 390 0rgw is already off Off since Wed 30 Dec, 15:19, turned off by Mei Tanaka · nothing it sends is saved Off since Wed 30 Dec, 15:19, turned off by Mei Tanaka, nothing it sends is saved There’s nothing left to turn off. Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn on…"
   ok   Close closes, focus stays in the page
390px · the feed can't be read after the refusal
   dialog: Unread after 390 0rgw has changed Someone changed this feed, so nothing was saved. Hum couldn’t load how it’s set up now. Close this, then open it again. Close
   buttons: Close | focus: button "Close"
   ok   offers no approval
   ok   nothing approved
390px · 4 the feed was removed
   notice: Someone removed Gone after 390 0rgw.
Dismiss | dialog: (closed) | focus: h1 "Machine feeds"
   ok   back in the list, and says why
390px · ordinary turn on, turn off, turn on changes
   first opening: Turn on Ordinary after 390 0rgw at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep testing Turn on Someone removed Gone after 390 0rgw. Dismiss
   ok   480px or full width
    m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on | focus: button "Turn off…"
   ok   on
   first opening: Turn off Ordinary after 390 0rgw at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Recorded with your name in the audit trail. Keep on Turn off Ordinary after 390 0rgw is on. Dismiss
    m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   ok   off
   first opening: Turn on the changes to Ordinary after 390 0rgw at Dallas Plant 02? From now on Hum saves what it sends for these signals as they are set up now. m304.temp: Drive Motor M-304, Condition, Bearing temperature, °F It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Not now Turn on Ordinary after 390 0rgw is on. Dismiss
    m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   the change is on
bad: 0
exit 0
```

## Live, after, 1440 px
```
1440px · 1 changed unit, then a second press
   dialog: Turn on Unit after 1440 0rfz at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. Someone changed this feed, so nothing was saved. This is how it’s set up now. Check it, then try again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep testing Turn on
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how"
   ok   names °F
   ok   focus is off Turn on
   database after a second Enter and Space: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   °F is not approved
   database after a deliberate confirm: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   then it turns on as shown
1440px · 1b Enter held down
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how" | database: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   nothing approved
1440px · 1c double click (mouse)
   database: m304.temp setup 2 approved none, feed testing | m304.wind setup 1 approved none, feed testing
   ok   nothing approved
1440px · 2 Mei changed the unit and turned it on
   dialog: Turned on after 1440 0rfz is already on On since Wed 30 Dec, 15:19, turned on by Mei Tanaka No signal is waiting to be turned on. There’s nothing left to do. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
1440px · 2b the only signal removed
   dialog: Emptied after 1440 0rfz has no signals Testing · nothing it sends is saved to a machine Testing, nothing it sends is saved to a machine There’s nothing to turn on. Add a signal first. Close
   buttons: Close | focus: button "Close" | database: no signals, feed testing
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: h2 "Signals 0"
   ok   Close closes, focus stays in the page
1440px · 2c turned on already, nothing changed
   dialog: On already after 1440 0rfz is already on On since Wed 30 Dec, 15:19, turned on by Mei Tanaka No signal is waiting to be turned on. There’s nothing left to do. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn off…"
   ok   Close closes, focus stays in the page
1440px · 2d turned off already
   dialog: Off already after 1440 0rfz is already off Off since Wed 30 Dec, 15:19, turned off by Mei Tanaka · nothing it sends is saved Off since Wed 30 Dec, 15:19, turned off by Mei Tanaka, nothing it sends is saved There’s nothing left to turn off. Close
   buttons: Close | focus: button "Close" | database: m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   ok   says so and offers only Close
   ok   focus on Close
   after Enter: (closed) | focus: button "Turn on…"
   ok   Close closes, focus stays in the page
1440px · the feed can't be read after the refusal
   dialog: Unread after 1440 0rfz has changed Someone changed this feed, so nothing was saved. Hum couldn’t load how it’s set up now. Close this, then open it again. Close
   buttons: Close | focus: button "Close"
   ok   offers no approval
   ok   nothing approved
1440px · 4 the feed was removed
   notice: Someone removed Gone after 1440 0rfz.
Dismiss | dialog: (closed) | focus: h1 "Machine feeds"
   ok   back in the list, and says why
1440px · ordinary turn on, turn off, turn on changes
   first opening: Turn on Ordinary after 1440 0rfz at Dallas Plant 02? From now on Hum saves what it sends for 2 signals on 1 machine. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Keep testing Turn on Someone removed Gone after 1440 0rfz. Dismiss
   ok   480px or full width
    m304.temp setup 1 approved 1, feed on | m304.wind setup 1 approved 1, feed on | focus: button "Turn off…"
   ok   on
   first opening: Turn off Ordinary after 1440 0rfz at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Recorded with your name in the audit trail. Keep on Turn off Ordinary after 1440 0rfz is on. Dismiss
    m304.temp setup 1 approved 1, feed off | m304.wind setup 1 approved 1, feed off
   ok   off
   first opening: Turn on the changes to Ordinary after 1440 0rfz at Dallas Plant 02? From now on Hum saves what it sends for these signals as they are set up now. m304.temp: Drive Motor M-304, Condition, Bearing temperature, °F It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Not now Turn on
    m304.temp setup 2 approved 2, feed on | m304.wind setup 1 approved 1, feed on
   ok   the change is on
bad: 0
exit 0
```

## Live, after, stale turn off, 390 px
```
390px · 2e stale turn off, on again since
   dialog: Turn off Still on after 390 2d6h at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Someone changed this feed, so nothing was saved. This is how it’s set up now. Check it, then try again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Recorded with your name in the audit trail. Keep on Turn off
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how"
   ok   shows it as it is
   ok   a second press leaves it on
   database: m304.temp setup 2 approved 2, feed off | m304.wind setup 1 approved 1, feed off
   ok   a deliberate confirm turns it off
bad: 0
exit 0
```

## Live, after, stale turn off, 1440 px
```
1440px · 2e stale turn off, on again since
   dialog: Turn off Still on after 1440 2ct9 at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Someone changed this feed, so nothing was saved. This is how it’s set up now. Check it, then try again. m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C Recorded with your name in the audit trail. Keep on Turn off
   focus: div (notice) "Someone changed this feed, so nothing was saved. This is how"
   ok   shows it as it is
   ok   a second press leaves it on
   database: m304.temp setup 2 approved 2, feed off | m304.wind setup 1 approved 1, feed off
   ok   a deliberate confirm turns it off
bad: 0
exit 0
```

## Long names and stacked labels
```
ok   320x568 long names {"view":223,"all":1331,"scrolls":true,"end":true,"btn":[true,true],"sideways":0,"noticeSeen":true,"inside":true}
ok   320x844 long names {"view":499,"all":1331,"scrolls":true,"end":true,"btn":[true,true],"sideways":0,"noticeSeen":true,"inside":true}
ok   390x844 long names {"view":537,"all":1091,"scrolls":true,"end":true,"btn":[true,true],"sideways":0,"noticeSeen":true,"inside":true}
ok   1440x900 long names {"view":671,"all":931,"scrolls":true,"end":true,"btn":[true,true],"sideways":0,"noticeSeen":true,"inside":true}
ok   the keyboard scrolls it from the notice 
ok   320 events {"stacked":true,"labels":["Happened: ","Reached Hum: ","-","Received: ","Read as: ","Result: "],"over":0}
ok   390 events {"stacked":true,"labels":["Happened: ","Reached Hum: ","-","Received: ","Read as: ","Result: "],"over":0}
ok   768 events {"stacked":false,"labels":["-","-","-","-","-","-"],"over":0}
ok   1440 events {"stacked":false,"labels":["-","-","-","-","-","-"],"over":0}
ok   320 tests {"stacked":true,"labels":["-","Hum reads it as: ","Result: "],"over":0}
ok   390 tests {"stacked":true,"labels":["-","Hum reads it as: ","Result: "],"over":0}
ok   768 tests {"stacked":false,"labels":["-","-","-"],"over":0}
ok   1440 tests {"stacked":false,"labels":["-","-","-"],"over":0}
ok   320 asset {"stacked":true,"labels":["-","Last good reading: ","Happened: ","From: "],"over":0}
ok   390 asset {"stacked":true,"labels":["-","Last good reading: ","Happened: ","From: "],"over":0}
ok   768 asset {"stacked":true,"labels":["-","Last good reading: ","Happened: ","From: "],"over":0}
ok   1440 asset {"stacked":false,"labels":["-","-","-","-"],"over":0}
bad: 0
exit 0
```

## New tests on 8913e459c
```
    not ok 2 - shows every signal as it is now set up, whatever the feed's state
    not ok 3 - shows every code of a fault, not only the first
    not ok 4 - offers only a way to close when nothing is left to do
    not ok 5 - moves focus off the confirm button each time the question changes
not ok 3 - the dialog that turns a feed on or off
    not ok 4 - turns on the feed the dialog opened on, whatever a read brings meanwhile
    not ok 5 - stays busy until the feed as it is now can be shown
    not ok 6 - offers no approval when it can't load what changed
    not ok 7 - sends nothing when there is nothing left to turn on or off
    not ok 8 - says which feeds someone else removed, and not the ones removed here
not ok 4 - the machine feeds desk
    not ok 3 - puts its column's name before every value in a stacked row
not ok 6 - machine feeds on a narrow window
# pass 21
# fail 10

      error: |-
        Expected values to be strictly deep-equal:
        + actual - expected
        
        + []
        - [
        -   'm304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F',
        -   'cp04.run: Case Packer CP-04 AST-0002, State, 1 running, 0 stopped'
        - ]
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
        0: 'm304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F'
        1: 'cp04.run: Case Packer CP-04 AST-0002, State, 1 running, 0 stopped'
      actual:
      operator: 'deepStrictEqual'
      stack: |-
        TestContext.<anonymous> (file:///home/user/hum/apps/web/test/zz-old.test.ts:326:16)
--
      error: |-
        The input did not match the regular expression /E12 Jam, E13 Door open$/. Input:
        
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
      actual: ''
      operator: 'match'
      stack: |-
        TestContext.<anonymous> (file:///home/user/hum/apps/web/test/zz-old.test.ts:349:12)
      ...
--
      error: |-
        Expected values to be strictly deep-equal:
        + actual - expected
        
          [
        +   'Turn on the changes to Line 3 gateway at Dallas Plant 02?',
        +   'Turn on',
        +   'Not now'
        -   'Line 3 gateway is already on',
        -   null,
        -   'Close'
          ]
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
        0: 'Line 3 gateway is already on'
        1: ~
        2: 'Close'
--
      error: |-
        The input did not match the regular expression /if \(turns > 0\) \(closer\.current \?\? noticed\.current\)\?\.focus\(\);\s+\}, \[turns\]\);/. Input:
        
--
  error: '4 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
# Subtest: the machine feeds desk
    # Subtest: reads again by itself, and a failed quiet read keeps what it shows
    ok 1 - reads again by itself, and a failed quiet read keeps what it shows
      ---
      duration_ms: 8.544081
      type: 'test'
      ...
    # Subtest: shows the feed a change answered with, not a list read before it
    ok 2 - shows the feed a change answered with, not a list read before it
      ---
      duration_ms: 0.615944
      type: 'test'
      ...
    # Subtest: reads again when someone else changed it, and closes when the role ends
    ok 3 - reads again when someone else changed it, and closes when the role ends
      ---
--
      error: |-
        Expected values to be strictly deep-equal:
        + actual - expected
        
          [
        +   undefined,
        -   'opened',
            {
              id: 'f1',
              name: 'Line 3 gateway',
              sender: {
                id: 'p1',
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
        0: 'no_connection'
        1: 'opened'
--
      error: |-
        a second press does nothing
        
        false !== true
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected: true
      actual: false
      operator: 'strictEqual'
      stack: |-
        TestContext.<anonymous> (file:///home/user/hum/apps/web/test/zz-old.test.ts:528:12)
      ...
    # Subtest: offers no approval when it can't load what changed
    not ok 6 - offers no approval when it can't load what changed
      ---
      duration_ms: 0.864403
--
      error: |-
        Expected values to be strictly equal:
        + actual - expected
        
        + undefined
        - 'unread'
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected: 'unread'
      operator: 'strictEqual'
      stack: |-
        TestContext.<anonymous> (file:///home/user/hum/apps/web/test/zz-old.test.ts:539:12)
      ...
    # Subtest: sends nothing when there is nothing left to turn on or off
    not ok 7 - sends nothing when there is nothing left to turn on or off
      ---
--
      error: |-
        Expected values to be strictly deep-equal:
        + actual - expected
        ... Skipped lines
        
          {
            failure: null,
        -   look: 'changed',
            read: {
              id: 'f1',
              name: 'Line 3 gateway',
              sender: {
                id: 'p1',
        ...
              ],
        +     state: 'off',
        -     state: 'on',
              state_by: null,
              state_since: '2026-12-03T14:00:00.000Z',
--
      error: |-
        Expected values to be strictly deep-equal:
        + actual - expected
        
          [
        -   [
        -     'Line 3 gateway'
        -   ],
            [],
        +   []
          ]
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
        0:
          0: 'Line 3 gateway'
        1:
      actual:
--
  error: '5 subtests failed'
  code: 'ERR_TEST_FAILURE'
  ...
# Subtest: the machine feeds API client
    # Subtest: asks for one page of one result, and refuses an answer it can't read
    ok 1 - asks for one page of one result, and refuses an answer it can't read
      ---
      duration_ms: 13.792777
      type: 'test'
      ...
    # Subtest: sends the version the Admin saw with a turn on and a turn off
    ok 2 - sends the version the Admin saw with a turn on and a turn off
      ---
      duration_ms: 0.566181
      type: 'test'
      ...
    1..2
ok 5 - the machine feeds API client
  ---
--
      error: |-
        AssetMachineSignals.tsx
        + actual - expected
        
          [
        +   '<td>'
          ]
        
      code: 'ERR_ASSERTION'
      name: 'AssertionError'
      expected:
        0: '<td className="mf-lead">'
      actual:
        0: '<td className="mf-lead">'
        1: '<td>'
      operator: 'deepStrictEqual'
      stack: |-
        TestContext.<anonymous> (file:///home/user/hum/apps/web/test/zz-old.test.ts:682:14)
--
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..6
# tests 31
# suites 6
# pass 21
# fail 10
# cancelled 0
# skipped 0
# todo 0
# duration_ms 483.052804
```
