# Follow-up checks, #1735

Invented data. Commits after the live runs change only tests and `DESIGN.md`.

## Stale turn on and turn off, two Admins
```
Mei made a site Admin: 200 
Ada turns on: 200 on, version 2, by Ada Admin
Mei turns off: 200 off, version 3, by Mei Tanaka
Ada's first turn on arrives again: 409 changed
feed now: off, version 3, by Mei Tanaka
live event with a valid key: 403 feed_off | events saved: 0
Mei, while Ada's dialog is open: off, version 5, by Mei Tanaka
Ada's dialog says: Turn on Line 3 gateway at Dallas Plant 02? From now on Hum saves what it sends for 5 signals on 3 machines. Earlier tests stay out. It can’t record a stop, change a meter or PM, or raise work. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep off Turn on
feed now: off, version 5, by Mei Tanaka
live event: 403 feed_off | events saved: 0
Ada checks it and tries again: on, version 6, by Ada Admin | dialogs open: 0
Mei turns it off and on while Ada's Turn off is open: on, version 8, by Mei Tanaka
Ada's dialog says: Turn off Line 3 gateway at Dallas Plant 02? Hum stops saving what it sends. Readings already saved stay. Recorded with your name in the audit trail. Someone changed this feed. It now shows as it is. Check it, then try again. Keep on Turn off Line 3 gateway is on. Dismiss
feed now: on, version 8, by Mei Tanaka
live event: 200 accepted
```

## Regression tests on the code before the fix (764c328db)
```
        not ok 1 - leaves a feed off that another Admin turned off, when the first turn on arrives again
          ---
          location: '/home/user/hum/apps/server/test/machine-feeds-1735.test.ts:523:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly deep-equal:
            + actual - expected
            
              {
                again: [
            +     200,
            +     undefined
            -     409,
            -     'changed'
                ],
                live: [
            +     200,
            +     undefined
            -     403,
            -     'feed_off'
                ],
            +   saved: 1,
            -   saved: 0,
                state: [
            +     'on',
            +     'Ada Admin'
            -     'off',
            -     'Ben Second'
                ]
              }
            
--
        not ok 2 - leaves a feed on that was turned off and on again, when the first turn off arrives again
          ---
          location: '/home/user/hum/apps/server/test/machine-feeds-1735.test.ts:552:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly deep-equal:
            + actual - expected
            
              [
            +   200,
            +   undefined
            -   409,
            -   'changed'
              ]
            
          code: 'ERR_ASSERTION'
          name: 'AssertionError'
          expected:
            0: 409
            1: 'changed'
          actual:
            0: 200
          operator: 'deepStrictEqual'
          stack: |-
            TestContext.<anonymous> (file:///home/user/hum/apps/server/test/machine-feeds-1735.test.ts:558:14)
          ...
        # Subtest: approves no changed signal from an older look
        not ok 3 - approves no changed signal from an older look
          ---
          location: '/home/user/hum/apps/server/test/machine-feeds-1735.test.ts:566:5'
          failureType: 'testCodeFailure'
          error: |-
            Expected values to be strictly deep-equal:
            + actual - expected
            
              [
            +   200,
            +   undefined
            -   409,
            -   'changed'
              ]
            
          code: 'ERR_ASSERTION'
          name: 'AssertionError'
          expected:
            0: 409
            1: 'changed'
          actual:
            0: 200
          operator: 'deepStrictEqual'
          stack: |-
            TestContext.<anonymous> (file:///home/user/hum/apps/server/test/machine-feeds-1735.test.ts:578:14)
          ...
        # Subtest: answers a repeat as the first, and writes nothing, while the feed is still as it asked
        ok 4 - answers a repeat as the first, and writes nothing, while the feed is still as it asked
--
        not ok 5 - lets one of a turn on and a turn off sent at once change the feed
          ---
          location: '/home/user/hum/apps/server/test/machine-feeds-1735.test.ts:594:5'
          failureType: 'testCodeFailure'
          error: |-
            one change, and the feed is as it left it
            + actual - expected
            
              [
            +   'off',
            +   5
            -   'on',
            -   4
              ]
            
          code: 'ERR_ASSERTION'
          name: 'AssertionError'
          expected:
            0: 'on'
            1: 4
          actual:
            0: 'off'
            1: 5
          operator: 'deepStrictEqual'
          stack: |-
            TestContext.<anonymous> (file:///home/user/hum/apps/server/test/machine-feeds-1735.test.ts:617:18)
          ...
        1..5
    not ok 5 - a turn on or off made on an older look
      ---
      location: '/home/user/hum/apps/server/test/machine-feeds-1735.test.ts:495:3'
      failureType: 'subtestsFailed'
      error: '4 subtests failed'
      code: 'ERR_TEST_FAILURE'
      ...
    # Subtest: stops a changed signal until it is approved again, and keeps the mapping each event had
    ok 6 - stops a changed signal until it is approved again, and keeps the mapping each event had
      ---
      ...
    # Subtest: saves an event once however often it is sent, and answers as it first did
    ok 7 - saves an event once however often it is sent, and answers as it first did
      ---
      ...
    # Subtest: keeps its answer across a server restart
    ok 8 - keeps its answer across a server restart
      ---
      ...
    # Subtest: checks access before it looks for an earlier answer
    ok 9 - checks access before it looks for an earlier answer
      ---
      ...
```

## Fit, before
```
FAIL 320 light name 30 {"lines":2,"textTop":-3.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":114,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 320 light name 120 {"lines":2,"textTop":-53.5,"textBottom":-52.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":122,"hit":"0/231","miss":["0,0:LI(corner)","0,1:LI","0,2:LI"],"over":0,"sheetOpens":false,"backToList":true}
FAIL 320 dark name 30 {"lines":2,"textTop":-3.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":114,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 320 dark name 120 {"lines":2,"textTop":-53.5,"textBottom":-52.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":122,"hit":"0/231","miss":["0,0:LI(corner)","0,1:LI","0,2:LI"],"over":0,"sheetOpens":false,"backToList":true}
FAIL 390 light name 30 {"lines":2,"textTop":6.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":159,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 390 light name 120 {"lines":2,"textTop":-23.5,"textBottom":-22.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":192,"hit":"124/231","miss":["0,0:LI(corner)","0,1:LI","0,2:LI"],"over":0,"sheetOpens":false,"backToList":true}
FAIL 390 dark name 30 {"lines":2,"textTop":6.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":159,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 390 dark name 120 {"lines":2,"textTop":-23.5,"textBottom":-22.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":192,"hit":"124/231","miss":["0,0:LI(corner)","0,1:LI","0,2:LI"],"over":0,"sheetOpens":false,"backToList":true}
FAIL 768 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 768 light name 120 {"lines":2,"textTop":6.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":475,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 768 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"228/231","miss":["0,10:DIV(corner)","20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 768 dark name 120 {"lines":2,"textTop":6.5,"textBottom":-3.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":475,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1024 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1024 light name 120 {"lines":2,"textTop":6.5,"textBottom":6.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":679,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1024 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1024 dark name 120 {"lines":2,"textTop":6.5,"textBottom":6.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":679,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1440 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1440 light name 120 {"lines":2,"textTop":6.5,"textBottom":6.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":741,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1440 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":233,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 1440 dark name 120 {"lines":2,"textTop":6.5,"textBottom":6.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":741,"hit":"229/231","miss":["20,0:DIV(corner)","20,10:DIV(corner)"],"over":0,"sheetOpens":true,"backToList":true}
FAIL 320 light Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":254}
FAIL 320 dark Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":254}
FAIL 390 light Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":324}
FAIL 390 dark Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":324}
FAIL 768 light Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":610}
FAIL 768 dark Machine signals {"stacked":true,"pad":16,"left":0,"rightRoom":0,"panel":610}
wide 1024 light Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":866}
wide 1024 dark Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":866}
wide 1440 light Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":992}
wide 1440 dark Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":992}
```
Before, 2 or 3 of the missed points are the rounded corners: those sample points were later moved 1.5px inward.

## Fit, after
```
ok   320 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":107,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   320 light name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":107,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   320 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":107,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   320 dark name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":107,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   390 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":177,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   390 light name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":177,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   390 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":177,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   390 dark name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":2,"inHead":true,"nameW":177,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   768 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   768 light name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":356,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   768 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   768 dark name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":356,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1024 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1024 light name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":612,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1024 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1024 dark name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":612,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1440 light name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1440 light name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":696,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1440 dark name 30 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":false,"crumbs":3,"inHead":true,"nameW":208,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   1440 dark name 120 {"lines":1,"textTop":15.5,"textBottom":16.5,"shortened":true,"crumbs":3,"inHead":true,"nameW":696,"hit":"231/231","miss":[],"over":0,"sheetOpens":true,"backToList":true}
ok   320 light Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":254}
ok   320 dark Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":254}
ok   390 light Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":324}
ok   390 dark Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":324}
ok   768 light Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":610}
ok   768 dark Machine signals {"stacked":true,"pad":16,"left":16,"rightRoom":16,"panel":610}
wide 1024 light Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":866}
wide 1024 dark Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":866}
wide 1440 light Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":992}
wide 1440 dark Machine signals {"stacked":false,"pad":16,"left":16,"rightRoom":16,"panel":992}
bad: 0
```
