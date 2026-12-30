# A read is never taken for an earlier one

`before` is `030bd0ee5`, `after` is `b6b59b4fdb74a13038b13758e3b1511e57fd5f96`. Each `/downtime` GET was answered at once and delivered by hand on the real screens.

Each read has a number in the same state object as the stops. It moves up while rendering, whenever the inputs change, and on `Try again`. It never repeats, so going back to earlier inputs still waits. An answer counts only if its number is the current one.

`AssetWork`'s `asked` ref doesn't matter here: it only picks whether a read is sent as automatic. An unmounted or replaced read is dropped, and nothing in it marks a stop fresh or turns Save on. The asset list and detail reads don't either. None were changed.

## Live, both dialogs: before

```
[before machine late] opened: 15:03 Save ON |  | typed end 16:04
[before machine late] offline: 15:03 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[before machine late] corrected by the Supervisor (200), back online: 15:03 Save off | Loading downtime | every state since: [ '15:03 Save off', '15:03 Save ON' ] | GETs 3
[before machine late] late offline answer: 15:03 Save off | Loading downtime
[before machine late] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[before machine late] offline/online x4: 12:04 Save ON |  | states on last return [ '12:04 Save off', '12:04 Save ON' ]
[before machine late]   answered: 12:04 Save ON | 
[before machine late] saved: dialog 0 posts 1 12:04 to 16:04
[before page late] opened: 15:03 Save ON |  | typed end 16:04
[before page late] offline: 15:03 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[before page late] corrected by the Supervisor (200), back online: 15:03 Save off | Loading downtime | every state since: [ '15:03 Save off', '15:03 Save ON' ] | GETs 3
[before page late] late offline answer: 15:03 Save off | Loading downtime
[before page late] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[before page late] offline/online x4: 12:04 Save ON |  | states on last return [ '12:04 Save off', '12:04 Save ON' ]
[before page late]   answered: 12:04 Save ON | 
[before page late] saved: dialog 0 posts 1 12:04 to 16:04
```

## Live, both dialogs: after

```
[after machine late] opened: 15:04 Save ON |  | typed end 16:04
[after machine late] offline: 15:04 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[after machine late] corrected by the Supervisor (200), back online: 15:04 Save off | Loading downtime | every state since: [ '15:04 Save off' ] | GETs 3
[after machine late] late offline answer: 15:04 Save off | Loading downtime
[after machine late] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[after machine late] offline/online x4: 12:04 Save off | Loading downtime | states on last return [ '12:04 Save off' ]
[after machine late]   answered: 12:04 Save ON | 
[after machine late] saved: dialog 0 posts 1 12:04 to 16:04
[after page late] opened: 15:04 Save ON |  | typed end 16:04
[after page late] offline: 15:04 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[after page late] corrected by the Supervisor (200), back online: 15:04 Save off | Loading downtime | every state since: [ '15:04 Save off' ] | GETs 3
[after page late] late offline answer: 15:04 Save off | Loading downtime
[after page late] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[after page late] offline/online x4: 12:04 Save off | Loading downtime | states on last return [ '12:04 Save off' ]
[after page late]   answered: 12:04 Save ON | 
[after page late] saved: dialog 0 posts 1 12:04 to 16:04
[after machine retry] opened: 15:04 Save ON |  | typed end 16:04
[after machine retry] offline: 15:04 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[after machine retry] corrected by the Supervisor (200), back online: 15:04 Save off | Loading downtime | every state since: [ '15:04 Save off' ] | GETs 3
[after machine retry] late offline answer: 15:04 Save off | Loading downtime
[after machine retry] fresh read fails: 15:04 Save absent | Downtime didn’t load.
[after machine retry]   retry pending: 15:04 Save off | Loading downtime
[after machine retry] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[after machine retry] offline/online x4: 12:04 Save off | Loading downtime | states on last return [ '12:04 Save off' ]
[after machine retry]   answered: 12:04 Save ON | 
[after machine retry] saved: dialog 0 posts 1 12:04 to 16:04
[after page retry] opened: 15:04 Save ON |  | typed end 16:04
[after page retry] offline: 15:04 Save off | No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer. | its GET pending 1
[after page retry] corrected by the Supervisor (200), back online: 15:04 Save off | Loading downtime | every state since: [ '15:04 Save off' ] | GETs 3
[after page retry] late offline answer: 15:04 Save off | Loading downtime
[after page retry] fresh read fails: 15:04 Save absent | Downtime didn’t load.
[after page retry]   retry pending: 15:04 Save off | Loading downtime
[after page retry] fresh answer: 12:04 Save ON |  | typed end kept true | posts 0
[after page retry] offline/online x4: 12:04 Save off | Loading downtime | states on last return [ '12:04 Save off' ]
[after page retry]   answered: 12:04 Save ON | 
[after page retry] saved: dialog 0 posts 1 12:04 to 16:04
```

## Regression on the real hook in StrictMode, before the fix

```
  ✖ holds Save from the first render after a reconnect until the new answer (47.488823ms)
  ✖ ignores the offline read's late answer before the fresh one (6.50066ms)
  ✔ ignores the offline read's late answer after the fresh one (4.691578ms)
  ✖ ignores the offline read's late failure before the fresh one (3.158392ms)
  ✔ ignores the offline read's late failure after the fresh one (4.405955ms)
  ✔ stays held when the fresh read fails, until a retry answers (3.641386ms)
  ✖ waits for the last of several quick reconnects (3.047302ms)
  ✖ reads again when what changed goes A, B, A (2.660889ms)
  ✔ checks the typed end against a start that moved past it (3.046343ms)
ℹ pass 4
ℹ fail 5
```

## The same tests after the fix

```
  ✔ holds Save from the first render after a reconnect until the new answer (38.6202ms)
  ✔ ignores the offline read's late answer before the fresh one (4.633115ms)
  ✔ ignores the offline read's late answer after the fresh one (3.833123ms)
  ✔ ignores the offline read's late failure before the fresh one (3.496675ms)
  ✔ ignores the offline read's late failure after the fresh one (3.022972ms)
  ✔ stays held when the fresh read fails, until a retry answers (3.05031ms)
  ✔ waits for the last of several quick reconnects (4.276935ms)
  ✔ reads again when what changed goes A, B, A (8.618733ms)
  ✔ checks the typed end against a start that moved past it (2.990358ms)
ℹ pass 9
ℹ fail 0
```

Moving the number in an effect instead fails the A, B, A test.

## Earlier behavior, run again on the final code

```
[final] offline: {"save":"off","tryAgain":0,"note":"No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.","start":"Stopped 12 / 30 / 2026 Wed"}
[final]   after Enter in a field: posts 0
[final]   reconnected: {"save":"ON","tryAgain":0,"note":"Dock Leveller DL-1 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"} posts 0
[final]   pressed: posts 1 dialog 0
[final] closed by another person 200 {"save":"off","tryAgain":0,"note":"Someone else has already recorded the restart. Reopen the asset to see it.","start":"Wed 30 Dec, 14:05"}
[final]   posts 0 server 14:05|15:35|2
[final] correct on a changed stop: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Stopped 12 / 30 / 2026 Wed"} reason kept Read the wrong clock
[final]   posts 0 server 12:05|open|2
[final] another stop runs now {"save":"off","tryAgain":0,"note":"Someone else has already recorded the restart. Reopen the asset to see it.","start":"Wed 30 Dec, 14:05"}
[final]   posts 0 first 14:05|15:35|2 second 15:55|open|1
[final]   Cancel: dialog 0
[final] link after another person linked it to WO-0001 (200): {"save":"off","tryAgain":0,"note":"This stop is already on a work order.","start":"Work order WO-0002 · Check cooling fan F-304 vibration WO-00"}
[final]   posts 0
[final] unlink on a changed stop: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Why it doesn’t belong to this work order"}
[final]   posts 0 still linked t
[final] read pending: {"save":"off","tryAgain":0,"note":"Loading downtime","start":"Wed 30 Dec, 15:05"}
[final]   read failed: {"save":"absent","tryAgain":1,"note":"Downtime didn’t load.","start":"Wed 30 Dec, 15:05"}
[final]   tried again: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 12:05"}
[final]   saved: 12:05|16:05|3 dialog 0
[final] restart opened, server 15:05|open|1 {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 15:05"}
[final]   correction by another person: 200 server now 12:06|open|2
[final]   reconnected: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 12:06"}
[final]   saved: 12:06|16:06|3 dialog 0
[final] restart, reply lost: {"save":"ON","tryAgain":0,"note":"Reconnect before saving downtime here.","start":"Wed 30 Dec, 15:05"} 15:05|16:05|2
[final]   reconnected: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 15:05"}
[final]   tried again: dialog 0 15:05|16:05|2
[final] work order page, correct, offline: {"save":"off","tryAgain":0,"note":"No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.","start":"Stopped 12 / 30 / 2026 Wed"}
[final]   changed meanwhile: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Stopped 12 / 30 / 2026 Wed"} reason Read the wrong clock
[final]   posts 0
[final]   after Cancel the page shows Stopped 30 Dec 12:06 · Restarted –
[final]   reopened: {"save":"ON","tryAgain":0,"note":"Drive Motor M-304 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"}
[final]   saved: dialog 0 12:06|open|3
lost reply, unedited | first [ 'Reconnect before saving downtime here.' ] | rows added 1 | same id true posts 2 | dialog 0 said []
   section: Wed 30 Dec, 16:08 Planned 0 min so far
lost reply, edited | first [ 'Reconnect before saving downtime here.' ] | rows added 1 | same id true posts 2 | dialog 1 said [ 'This record changed. Reopen it to see the latest times.' ]
   section: Wed 30 Dec, 16:08 Planned 0 min so far
Enter x4 | posts 1 rows added 1
permission removed | form kept true | Save pressed | said [ 'Your role doesn’t allow this downtime change.' ] | sent order [ null ] | rows added 0 
machine retired | form kept true | Save pressed | said [ 'This asset is retired, so its downtime can’t change.' ] | sent order [ null ] | rows added 0 
```

## Tests

844 of 844 in 24 focused web files. Lint and typecheck clean.

## Stops table at normal size

`table-normal-size/`: 768 and 1440 px, `154b0ce69` beside the current code, same data and clock. All four pairs are byte-identical.
