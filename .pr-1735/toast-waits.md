# Machine feeds: forms Hum refuses, and toasts by an open dialog

Live output from a running Hum with invented data. "Before" is 54db41c0d. Each toast is a real save, each step a real press.

## Before: the reply and the read after it are both lost
```
390px · Edit signal: °C to °F, both lost, then mm/s
   °F saved, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 3 390 wg1f v1; m304.temp °F setup 2
   mm/s, Save: "" toast "" form open | database: Line 3 390 wg1f v1; m304.temp °F setup 2
   form holds: °F
   BAD  draft kept
   BAD  says what is there now
   Save again: "" toast "m304.temp saved." form closed | database: Line 3 390 wg1f v1; m304.temp °F setup 2
   BAD  still not saved over, nothing false
   versions sent: 1, 1, 2
   opened again it holds °F
   ok   shows the current setup
   mm/s after opening again: "" toast "m304.temp saved." form closed | database: Line 3 390 wg1f v1; m304.temp mm/s setup 3
   ok   saved
390px · Rename
   Line 4, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 wg1f v2; m304.temp mm/s setup 3
   Line 5, Save: "Someone changed this feed. It now shows as it is. Check it, then try again." toast "" form open | database: Line 4 wg1f v2; m304.temp mm/s setup 3
   BAD  blames nobody
   BAD  says its name now
   ok   keeps what was typed
   Save again: "" toast "Line 5 wg1f saved." form closed | database: Line 5 wg1f v3; m304.temp mm/s setup 3
   BAD  still not saved over
390px · Add signal: °C, both lost, then °F
   both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 5 wg1f v3; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   form kept
   °F, Save: "" toast "Hum already had m304.gear. What you just entered wasn’t saved." form closed | database: Line 5 wg1f v3; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   says what Hum had
390px · Add feed: a name, both lost, then another
   both lost: Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice.
   ok   form kept
   other name, Save: Hum already had Press 390 wg1f. What you just entered wasn’t saved. | database: Press 390 wg1f
   ok   says what Hum had
== before 390: bad 6
1440px · Edit signal: °C to °F, both lost, then mm/s
   °F saved, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 3 1440 wg7f v1; m304.temp °F setup 2
   mm/s, Save: "" toast "" form open | database: Line 3 1440 wg7f v1; m304.temp °F setup 2
   form holds: °F
   BAD  draft kept
   BAD  says what is there now
   Save again: "" toast "m304.temp saved." form closed | database: Line 3 1440 wg7f v1; m304.temp °F setup 2
   BAD  still not saved over, nothing false
   versions sent: 1, 1, 2
   opened again it holds °F
   ok   shows the current setup
   mm/s after opening again: "" toast "m304.temp saved." form closed | database: Line 3 1440 wg7f v1; m304.temp mm/s setup 3
   ok   saved
1440px · Rename
   Line 4, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 wg7f v2; m304.temp mm/s setup 3
   Line 5, Save: "Someone changed this feed. It now shows as it is. Check it, then try again." toast "" form open | database: Line 4 wg7f v2; m304.temp mm/s setup 3
   BAD  blames nobody
   BAD  says its name now
   ok   keeps what was typed
   Save again: "" toast "Line 5 wg7f saved." form closed | database: Line 5 wg7f v3; m304.temp mm/s setup 3
   BAD  still not saved over
1440px · Add signal: °C, both lost, then °F
   both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 5 wg7f v3; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   form kept
   °F, Save: "" toast "Hum already had m304.gear. What you just entered wasn’t saved." form closed | database: Line 5 wg7f v3; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   says what Hum had
1440px · Add feed: a name, both lost, then another
   both lost: Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice.
   ok   form kept
   other name, Save: Hum already had Press 1440 wg7f. What you just entered wasn’t saved. | database: Press 1440 wg7f
   ok   says what Hum had
== before 1440: bad 6
```

## After
```
390px · Edit signal: °C to °F, both lost, then mm/s
   °F saved, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 3 390 693m v1; m304.temp °F setup 2
   mm/s, Save: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." toast "" form open | database: Line 3 390 693m v1; m304.temp °F setup 2
   form holds: mm/s
   ok   draft kept
   ok   says what is there now
   Save again: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." toast "" form open | database: Line 3 390 693m v1; m304.temp °F setup 2
   ok   still not saved over, nothing false
   versions sent: 1, 1, 1
   ok   closing asks: Discard your changes?
   opened again it holds °F
   ok   shows the current setup
   mm/s after opening again: "" toast "m304.temp saved." form closed | database: Line 3 390 693m v1; m304.temp mm/s setup 3
   ok   saved
390px · Rename
   Line 4, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 693m v2; m304.temp mm/s setup 3
   Line 5, Save: "This feed has changed since you opened this. Its name now is Line 4 693m. The new name wasn’t saved. To rename it, close this and open it again." toast "" form open | database: Line 4 693m v2; m304.temp mm/s setup 3
   ok   blames nobody
   ok   says its name now
   ok   keeps what was typed
   Save again: "This feed has changed since you opened this. Its name now is Line 4 693m. The new name wasn’t saved. To rename it, close this and open it again." toast "" form open | database: Line 4 693m v2; m304.temp mm/s setup 3
   ok   still not saved over
390px · Add signal: °C, both lost, then °F
   both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 693m v2; m304.gear °C setup 1, m304.temp mm/s setup 3
   ok   form kept
   °F, Save: "" toast "Hum already had m304.gear. What you just entered wasn’t saved." form closed | database: Line 4 693m v2; m304.gear °C setup 1, m304.temp mm/s setup 3
   ok   says what Hum had
390px · Add feed: a name, both lost, then another
   both lost: Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice.
   ok   form kept
   other name, Save: Hum already had Press 390 693m. What you just entered wasn’t saved. | database: Press 390 693m
   ok   says what Hum had
== after 390: bad 0
1440px · Edit signal: °C to °F, both lost, then mm/s
   °F saved, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 3 1440 699g v1; m304.temp °F setup 2
   mm/s, Save: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." toast "" form open | database: Line 3 1440 699g v1; m304.temp °F setup 2
   form holds: mm/s
   ok   draft kept
   ok   says what is there now
   Save again: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, °F. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." toast "" form open | database: Line 3 1440 699g v1; m304.temp °F setup 2
   ok   still not saved over, nothing false
   versions sent: 1, 1, 1
   ok   closing asks: Discard your changes?
   opened again it holds °F
   ok   shows the current setup
   mm/s after opening again: "" toast "m304.temp saved." form closed | database: Line 3 1440 699g v1; m304.temp mm/s setup 3
   ok   saved
1440px · Rename
   Line 4, both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 699g v2; m304.temp mm/s setup 3
   Line 5, Save: "This feed has changed since you opened this. Its name now is Line 4 699g. The new name wasn’t saved. To rename it, close this and open it again." toast "" form open | database: Line 4 699g v2; m304.temp mm/s setup 3
   ok   blames nobody
   ok   says its name now
   ok   keeps what was typed
   Save again: "This feed has changed since you opened this. Its name now is Line 4 699g. The new name wasn’t saved. To rename it, close this and open it again." toast "" form open | database: Line 4 699g v2; m304.temp mm/s setup 3
   ok   still not saved over
1440px · Add signal: °C, both lost, then °F
   both lost: "Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice." toast "" form open | database: Line 4 699g v2; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   form kept
   °F, Save: "" toast "Hum already had m304.gear. What you just entered wasn’t saved." form closed | database: Line 4 699g v2; m304.temp mm/s setup 3, m304.gear °C setup 1
   ok   says what Hum had
1440px · Add feed: a name, both lost, then another
   both lost: Hum couldn’t confirm whether this was saved. Try again. Nothing is saved twice.
   ok   form kept
   other name, Save: Hum already had Press 1440 699g. What you just entered wasn’t saved. | database: Press 1440 699g
   ok   says what Hum had
== after 1440: bad 0
```

## Two Admins, each in their own browser
```
   Mei saves °F: m304.temp saved. | Shared 390 rd1: °F setup 2
   Ada, nothing typed, saves: "This signal’s setup has changed since you opened this form, so nothing was saved. The form now shows the current setup." | form °F | Shared 390 rd1: °F setup 2
ok  390px a clean form shows Mei's setup and says so
ok  390px    Ada changes what it now shows, and saves: m304.temp saved. | Shared 390 rd1: mm/s setup 3
   Ada types °C. Mei saves: Shared 390 rd1: in/s setup 4
   Ada saves: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." | form °C | Shared 390 rd1: in/s setup 4
ok  390px Ada's draft is kept, Mei's setup stands
ok  390px saving twice more still doesn't replace it
ok  390px Ada closes, opens it again (in/s), picks °C, saves: Shared 390 rd1: °C setup 5
   Mei removes the signal: Shared 390 rd1: no signal
ok  390px Ada's sheet: "This signal is no longer here. What’s in this form wasn’t saved." | form °F
== admins 390: 6 checks, 0 bad
Mei made an Admin here: 200 
   Mei saves °F: m304.temp saved. | Shared 1440 qyz: °F setup 2
   Ada, nothing typed, saves: "This signal’s setup has changed since you opened this form, so nothing was saved. The form now shows the current setup." | form °F | Shared 1440 qyz: °F setup 2
ok  1440px a clean form shows Mei's setup and says so
ok  1440px    Ada changes what it now shows, and saves: m304.temp saved. | Shared 1440 qyz: mm/s setup 3
   Ada types °C. Mei saves: Shared 1440 qyz: in/s setup 4
   Ada saves: "This signal’s setup has changed since you opened this form. It’s now Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s. What’s in this form wasn’t saved. To go on from the current setup, close this form and open it again." | form °C | Shared 1440 qyz: in/s setup 4
ok  1440px Ada's draft is kept, Mei's setup stands
ok  1440px saving twice more still doesn't replace it
ok  1440px Ada closes, opens it again (in/s), picks °C, saves: Shared 1440 qyz: °C setup 5
   Mei removes the signal: Shared 1440 qyz: no signal
ok  1440px Ada's sheet: "This signal is no longer here. What’s in this form wasn’t saved." | form °F
== admins 1440: 6 checks, 0 bad
```

## Toasts, before
a/b is how many of b points over the whole part can be pressed or read. "seen" is each stretch a toast was on screen, by frame. "given to a screen reader" is each time its words went into a live region; `live=off` is not read.
```
BAD 320x300 light short Remove, toast shows: {"title":"231/231","own":"page","at":"40-300","text0":"84/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
BAD 320x300 light short    time: shown 3973 ms in all (4000 expected), read 2 time, LAY ON A DIALOG
      seen     86 ms for 216 ms: Pump p7l29 is on. | no dialog
      seen    425 ms for 3757 ms: Pump p7l29 is on. | above/beside dialog ON DIALOG
      given to a screen reader 82 ms: "Pump p7l29 is on." live=polite (region), page's region
      given to a screen reader 416 ms: "Pump p7l29 is on." live=polite (region), dialog's region
ok  320x300 light short Add signal, its field focused, toast shows: {"title":"231/231","own":"page","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  320x300 light short the form's own discard question, toast shows by the dialog: {"title":"231/231","own":"page","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x300 light short    Keep editing goes back to the form: toast shows
BAD 320x300 light short    time: shown 3754 ms in all (4000 expected), read 6 time, LAY ON A DIALOG
      seen     45 ms for 48 ms: Pump p7l29 is off. | no dialog
      seen    349 ms for 237 ms: Pump p7l29 is off. | above/beside dialog ON DIALOG
      seen    715 ms for 411 ms: Pump p7l29 is off. | above/beside dialog
      seen   1262 ms for 1767 ms: Pump p7l29 is off. | above/beside dialog ON DIALOG
      seen   3164 ms for 146 ms: Pump p7l29 is off. | above/beside dialog
      seen   3465 ms for 1145 ms: Pump p7l29 is off. | no dialog
      given to a screen reader 40 ms: "Pump p7l29 is off." live=polite (region), page's region
      given to a screen reader 335 ms: "Pump p7l29 is off." live=polite (region), dialog's region
      given to a screen reader 707 ms: "Pump p7l29 is off." live=polite (region), dialog's region
      given to a screen reader 1256 ms: "Pump p7l29 is off." live=polite (region), dialog's region
      given to a screen reader 3157 ms: "Pump p7l29 is off." live=polite (region), dialog's region
      given to a screen reader 3446 ms: "Pump p7l29 is off." live=polite (region), page's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== before 320x300 light short remove,nested: 7 checks, 3 bad
BAD 320x300 light short the shell's Discard question, toast shows: {"title":"231/231","own":"shell","at":"60-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"24/231"}
BAD 320x300 light short    time, after leaving for Home: shown 3899 ms in all (4000 expected), read 2 time, LAY ON A DIALOG
      seen     79 ms for 16 ms: Pump plb29 is on. | no dialog
      seen    411 ms for 3883 ms: Pump plb29 is on. | above/beside dialog ON DIALOG
      given to a screen reader 67 ms: "Pump plb29 is on." live=polite (region), page's region
      given to a screen reader 401 ms: "Pump plb29 is on." live=polite (region), dialog's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== before 320x300 light short shell: 3 checks, 2 bad
ok  390x844 light short Remove, toast shows by the dialog: {"title":"231/231","own":"page","at":"604-844","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
BAD 390x844 light short    time: shown 3952 ms in all (4000 expected), read 2 time, never on a dialog
      seen     62 ms for 174 ms: Pump pdr2 is on. | no dialog
      seen    366 ms for 3778 ms: Pump pdr2 is on. | above/beside dialog
      given to a screen reader 48 ms: "Pump pdr2 is on." live=polite (region), page's region
      given to a screen reader 356 ms: "Pump pdr2 is on." live=polite (region), dialog's region
ok  390x844 light short Rename, its field focused, toast shows: {"title":"231/231","own":"page","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x844 light short    2nd message takes the 1st one's place, as today
      seen     72 ms for 111 ms: Pump pdr2 is off. | no dialog
      seen    307 ms for 644 ms: Pump pdr2 is off. | above/beside dialog ON DIALOG
      seen   1088 ms for 3982 ms: Pump pdr2 B saved. | no dialog
      given to a screen reader 60 ms: "Pump pdr2 is off." live=polite (region), page's region
      given to a screen reader 290 ms: "Pump pdr2 is off." live=polite (region), dialog's region
      given to a screen reader 1076 ms: "Pump pdr2 B saved." live=polite (region), page's region
ok  390x844 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== before 390x844 light short remove,rename: 5 checks, 1 bad
```

## Toasts, after
```
ok  1440x900 dark short a toast with Open arrives over Rename: shows by the dialog: {"title":"231/231","own":"shell","at":"336-564","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1440x900 dark short    time, with an action: shown 9973 ms in all (10000 expected), read 1 time, never on a dialog
      seen    969 ms for 3608 ms: The full export is ready | above/beside dialog
      seen   4712 ms for 6365 ms: The full export is ready | no dialog
      given to a screen reader 959 ms: "The full export is ready" live=polite (region), dialog's region
      given to a screen reader 4705 ms: "The full export is ready" live=off, page's region
ok  1440x900 dark short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 1440x900 dark short action: 3 checks, 0 bad
BAD 320x300 dark long Remove, toast waits: {"title":"231/231","own":"shell","at":"32-300","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"147/231","Remove":"231/231"}
ok  320x300 dark long    still waits after 4.7 s
ok  320x300 dark long    time: shown 3976 ms in all (4000 expected), read 1 time, never on a dialog
      seen     93 ms for 144 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is on. | no dialog
      seen   5223 ms for 3832 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is on. | no dialog
      given to a screen reader 88 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is on." live=polite (region), page's region
      given to a screen reader 5211 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is on." live=off, page's region
ok  320x300 dark long Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  320x300 dark long the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x300 dark long    Keep editing goes back to the form: toast waits
ok  320x300 dark long    time: shown 4008 ms in all (4000 expected), read 1 time, never on a dialog
      seen     62 ms for 31 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is off. | no dialog
      seen   3364 ms for 3977 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is off. | no dialog
      given to a screen reader 59 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is off." live=polite (region), page's region
      given to a screen reader 3358 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift f6v29 is off." live=off, page's region
ok  320x300 dark long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 dark long remove,nested: 8 checks, 1 bad
ok  320x300 dark long the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"60-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x300 dark long    time, after leaving for Home: shown 3866 ms in all (4000 expected), read 1 time, never on a dialog
      seen     66 ms for 30 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift q6f29 is on. | no dialog
      seen   4860 ms for 3836 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift q6f29 is on. | no dialog
      given to a screen reader 61 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift q6f29 is on." live=polite (region), page's region
      given to a screen reader 4853 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift q6f29 is on." live=off, page's region
ok  320x300 dark long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 dark long shell: 3 checks, 0 bad
ok  320x300 light short a toast with Open arrives over Rename: waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  320x300 light short    time, with an action: shown 10010 ms in all (10000 expected), read 1 time, never on a dialog
      seen   4695 ms for 10010 ms: The full export is ready | no dialog
      given to a screen reader 4690 ms: "The full export is ready" live=polite (region), page's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 light short action: 3 checks, 0 bad
ok  320x300 light short Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  320x300 light short the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x300 light short    Keep editing goes back to the form: toast waits
ok  320x300 light short    time: shown 3956 ms in all (4000 expected), read 1 time, never on a dialog
      seen     47 ms for 77 ms: Pump q0a29 is on. | no dialog
      seen   3510 ms for 3879 ms: Pump q0a29 is on. | no dialog
      given to a screen reader 42 ms: "Pump q0a29 is on." live=polite (region), page's region
      given to a screen reader 3506 ms: "Pump q0a29 is on." live=off, page's region
ok  320x300 light short Remove, then Rename: toast waits, then waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  320x300 light short    time: shown 3988 ms in all (4000 expected), read 1 time, never on a dialog
      seen     64 ms for 109 ms: Pump q0a29 is off. | no dialog
      seen   2866 ms for 3879 ms: Pump q0a29 is off. | no dialog
      given to a screen reader 60 ms: "Pump q0a29 is off." live=polite (region), page's region
      given to a screen reader 2854 ms: "Pump q0a29 is off." live=off, page's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 light short nested,swap: 7 checks, 0 bad
ok  320x300 light short Remove, toast waits: {"title":"231/231","own":"shell","at":"40-300","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  320x300 light short    still waits after 4.7 s
ok  320x300 light short    time: shown 3968 ms in all (4000 expected), read 1 time, never on a dialog
      seen     55 ms for 169 ms: Pump ptt29 is on. | no dialog
      seen   5255 ms for 3799 ms: Pump ptt29 is on. | no dialog
      given to a screen reader 50 ms: "Pump ptt29 is on." live=polite (region), page's region
      given to a screen reader 5245 ms: "Pump ptt29 is on." live=off, page's region
ok  320x300 light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  320x300 light short    1st message: shown 3993 ms in all (4000 expected), read 1 time, never on a dialog
      seen    101 ms for 161 ms: Pump ptt29 is off. | no dialog
      seen   1165 ms for 3832 ms: Pump ptt29 is off. | no dialog
      given to a screen reader 97 ms: "Pump ptt29 is off." live=polite (region), page's region
      given to a screen reader 1161 ms: "Pump ptt29 is off." live=off, page's region
ok  320x300 light short    2nd message, which came while the 1st waited: shown 4000 ms in all (4000 expected), read 1 time, never on a dialog
      seen   5014 ms for 4000 ms: Pump ptt29 B saved. | no dialog
      given to a screen reader 5010 ms: "Pump ptt29 B saved." live=polite (region), page's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 light short remove,rename: 7 checks, 0 bad
ok  320x300 light short the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"60-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x300 light short    time, after leaving for Home: shown 3885 ms in all (4000 expected), read 1 time, never on a dialog
      seen     68 ms for 32 ms: Pump cxx29 is on. | no dialog
      seen   4797 ms for 3853 ms: Pump cxx29 is on. | no dialog
      given to a screen reader 60 ms: "Pump cxx29 is on." live=polite (region), page's region
      given to a screen reader 4793 ms: "Pump cxx29 is on." live=off, page's region
ok  320x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 320x300 light short shell: 3 checks, 0 bad
ok  390x300 dark long the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  390x300 dark long    time, after leaving for Home: shown 3885 ms in all (4000 expected), read 1 time, never on a dialog
      seen     61 ms for 31 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 20b2 is on. | no dialog
      seen   4753 ms for 3854 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 20b2 is on. | no dialog
      given to a screen reader 57 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 20b2 is on." live=polite (region), page's region
      given to a screen reader 4749 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 20b2 is on." live=off, page's region
ok  390x300 dark long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x300 dark long shell: 3 checks, 0 bad
ok  390x300 light long Remove, toast waits: {"title":"231/231","own":"shell","at":"32-300","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  390x300 light long    still waits after 4.7 s
ok  390x300 light long    time: shown 3979 ms in all (4000 expected), read 1 time, never on a dialog
      seen     70 ms for 97 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is on. | no dialog
      seen   5119 ms for 3882 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is on. | no dialog
      given to a screen reader 59 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is on." live=polite (region), page's region
      given to a screen reader 5107 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is on." live=off, page's region
ok  390x300 light long Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  390x300 light long the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  390x300 light long    Keep editing goes back to the form: toast waits
ok  390x300 light long    time: shown 3978 ms in all (4000 expected), read 1 time, never on a dialog
      seen     99 ms for 113 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is off. | no dialog
      seen   3446 ms for 3865 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is off. | no dialog
      given to a screen reader 95 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is off." live=polite (region), page's region
      given to a screen reader 3441 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift 0yl2 is off." live=off, page's region
ok  390x300 light long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x300 light long remove,nested: 8 checks, 0 bad
ok  390x300 light short Remove, toast waits: {"title":"231/231","own":"shell","at":"60-300","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  390x300 light short    still waits after 4.7 s
ok  390x300 light short    time: shown 3990 ms in all (4000 expected), read 1 time, never on a dialog
      seen     58 ms for 124 ms: Pump ff32 is on. | no dialog
      seen   5157 ms for 3866 ms: Pump ff32 is on. | no dialog
      given to a screen reader 52 ms: "Pump ff32 is on." live=polite (region), page's region
      given to a screen reader 5145 ms: "Pump ff32 is on." live=off, page's region
ok  390x300 light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x300 light short    1st message: shown 3985 ms in all (4000 expected), read 1 time, never on a dialog
      seen     75 ms for 103 ms: Pump ff32 is off. | no dialog
      seen   1042 ms for 3882 ms: Pump ff32 is off. | no dialog
      given to a screen reader 61 ms: "Pump ff32 is off." live=polite (region), page's region
      given to a screen reader 1036 ms: "Pump ff32 is off." live=off, page's region
ok  390x300 light short    2nd message, which came while the 1st waited: shown 4001 ms in all (4000 expected), read 1 time, never on a dialog
      seen   4940 ms for 4001 ms: Pump ff32 B saved. | no dialog
      given to a screen reader 4935 ms: "Pump ff32 B saved." live=polite (region), page's region
ok  390x300 light short Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-300","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  390x300 light short the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"80-300","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  390x300 light short    Keep editing goes back to the form: toast waits
ok  390x300 light short    time: shown 3959 ms in all (4000 expected), read 1 time, never on a dialog
      seen     67 ms for 27 ms: Pump ff32 B is on. | no dialog
      seen   3496 ms for 3932 ms: Pump ff32 B is on. | no dialog
      given to a screen reader 62 ms: "Pump ff32 B is on." live=polite (region), page's region
      given to a screen reader 3486 ms: "Pump ff32 B is on." live=off, page's region
ok  390x300 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x300 light short remove,rename,nested: 11 checks, 0 bad
ok  390x844 dark short the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"624-844","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  390x844 dark short    time, after leaving for Home: shown 3866 ms in all (4000 expected), read 1 time, never on a dialog
      seen     65 ms for 26 ms: Pump oy52 is on. | no dialog
      seen   4834 ms for 3840 ms: Pump oy52 is on. | no dialog
      given to a screen reader 60 ms: "Pump oy52 is on." live=polite (region), page's region
      given to a screen reader 4829 ms: "Pump oy52 is on." live=off, page's region
ok  390x844 dark short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x844 dark short shell: 3 checks, 0 bad
ok  390x844 light long Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"567-844","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  390x844 light long    time: shown 3983 ms in all (4000 expected), read 1 time, never on a dialog
      seen     72 ms for 103 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is on. | no dialog
      seen    290 ms for 3880 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is on. | above/beside dialog
      given to a screen reader 60 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is on." live=polite (region), page's region
      given to a screen reader 285 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is on." live=off, dialog's region
ok  390x844 light long Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  390x844 light long the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"624-844","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  390x844 light long    Keep editing goes back to the form: toast waits
ok  390x844 light long    time: shown 3979 ms in all (4000 expected), read 1 time, never on a dialog
      seen     78 ms for 16 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is off. | no dialog
      seen   3330 ms for 3963 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is off. | no dialog
      given to a screen reader 72 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is off." live=polite (region), page's region
      given to a screen reader 3325 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift muk2 is off." live=off, page's region
ok  390x844 light long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x844 light long remove,nested: 7 checks, 0 bad
ok  390x844 light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"604-844","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  390x844 light short    time: shown 3998 ms in all (4000 expected), read 1 time, never on a dialog
      seen     64 ms for 99 ms: Pump aov2 is on. | no dialog
      seen    276 ms for 3899 ms: Pump aov2 is on. | above/beside dialog
      given to a screen reader 60 ms: "Pump aov2 is on." live=polite (region), page's region
      given to a screen reader 268 ms: "Pump aov2 is on." live=off, dialog's region
ok  390x844 light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-844","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  390x844 light short    1st message: shown 3961 ms in all (4000 expected), read 1 time, never on a dialog
      seen    101 ms for 162 ms: Pump aov2 is off. | no dialog
      seen   1217 ms for 3799 ms: Pump aov2 is off. | no dialog
      given to a screen reader 86 ms: "Pump aov2 is off." live=polite (region), page's region
      given to a screen reader 1203 ms: "Pump aov2 is off." live=off, page's region
ok  390x844 light short    2nd message, which came while the 1st waited: shown 4010 ms in all (4000 expected), read 1 time, never on a dialog
      seen   5056 ms for 4010 ms: Pump aov2 B saved. | no dialog
      given to a screen reader 5051 ms: "Pump aov2 B saved." live=polite (region), page's region
ok  390x844 light short    no dialog, time: shown 4009 ms in all (4000 expected), read 1 time, never on a dialog
      seen     78 ms for 4009 ms: Pump aov2 B is on. | no dialog
      given to a screen reader 74 ms: "Pump aov2 B is on." live=polite (region), page's region
ok  390x844 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after 390x844 light short remove,rename,plain: 7 checks, 0 bad
ok  1280x900 at 200% dark short the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"250-450","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  1280x900 at 200% dark short    time, after leaving for Home: shown 3869 ms in all (4000 expected), read 1 time, never on a dialog
      seen     68 ms for 33 ms: Pump jqi19 is on. | no dialog
      seen   4831 ms for 3836 ms: Pump jqi19 is on. | no dialog
      given to a screen reader 58 ms: "Pump jqi19 is on." live=polite (region), page's region
      given to a screen reader 4827 ms: "Pump jqi19 is on." live=off, page's region
ok  1280x900 at 200% dark short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1280x900 at 200% dark short shell: 3 checks, 0 bad
ok  1280x900 at 200% light long Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-450","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  1280x900 at 200% light long the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"250-450","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  1280x900 at 200% light long    Keep editing goes back to the form: toast waits
ok  1280x900 at 200% light long    time: shown 3995 ms in all (4000 expected), read 1 time, never on a dialog
      seen     62 ms for 30 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift ggy19 is on. | no dialog
      seen   3360 ms for 3965 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift ggy19 is on. | no dialog
      given to a screen reader 58 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift ggy19 is on." live=polite (region), page's region
      given to a screen reader 3347 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift ggy19 is on." live=off, page's region
ok  1280x900 at 200% light long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1280x900 at 200% light long nested: 5 checks, 0 bad
ok  1280x900 at 200% light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"230-450","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  1280x900 at 200% light short    time: shown 3975 ms in all (4000 expected), read 1 time, never on a dialog
      seen     75 ms for 109 ms: Pump fb519 is on. | no dialog
      seen    303 ms for 3866 ms: Pump fb519 is on. | above/beside dialog
      given to a screen reader 64 ms: "Pump fb519 is on." live=polite (region), page's region
      given to a screen reader 291 ms: "Pump fb519 is on." live=off, dialog's region
ok  1280x900 at 200% light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-450","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1280x900 at 200% light short    1st message: shown 3983 ms in all (4000 expected), read 1 time, never on a dialog
      seen     79 ms for 67 ms: Pump fb519 is off. | no dialog
      seen   1046 ms for 3916 ms: Pump fb519 is off. | no dialog
      given to a screen reader 70 ms: "Pump fb519 is off." live=polite (region), page's region
      given to a screen reader 1040 ms: "Pump fb519 is off." live=off, page's region
ok  1280x900 at 200% light short    2nd message, which came while the 1st waited: shown 4006 ms in all (4000 expected), read 1 time, never on a dialog
      seen   4989 ms for 4006 ms: Pump fb519 B saved. | no dialog
      given to a screen reader 4984 ms: "Pump fb519 B saved." live=polite (region), page's region
ok  1280x900 at 200% light short    no dialog, time: shown 4011 ms in all (4000 expected), read 1 time, never on a dialog
      seen     62 ms for 4011 ms: Pump fb519 B is on. | no dialog
      given to a screen reader 59 ms: "Pump fb519 B is on." live=polite (region), page's region
ok  1280x900 at 200% light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1280x900 at 200% light short remove,rename,plain: 7 checks, 0 bad
ok  1440x900 dark short the shell's Discard question, toast shows by the dialog: {"title":"231/231","own":"shell","at":"369-530","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  1440x900 dark short    time, after leaving for Home: shown 3811 ms in all (4000 expected), read 1 time, never on a dialog
      seen     59 ms for 33 ms: Pump 1nb82 is on. | no dialog
      seen    392 ms for 499 ms: Pump 1nb82 is on. | above/beside dialog
      seen   1328 ms for 3279 ms: Pump 1nb82 is on. | no dialog
      given to a screen reader 51 ms: "Pump 1nb82 is on." live=polite (region), page's region
      given to a screen reader 381 ms: "Pump 1nb82 is on." live=off, dialog's region
      given to a screen reader 1319 ms: "Pump 1nb82 is on." live=off, page's region
ok  1440x900 dark short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1440x900 dark short shell: 3 checks, 0 bad
ok  1440x900 light long Add signal, its field focused, toast shows by the dialog: {"title":"231/231","own":"shell","at":"0-900","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  1440x900 light long the form's own discard question, toast shows by the dialog: {"title":"231/231","own":"page","at":"379-520","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  1440x900 light long    Keep editing goes back to the form: toast shows by the dialog
ok  1440x900 light long    time: shown 3769 ms in all (4000 expected), read 1 time, never on a dialog
      seen     61 ms for 32 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | no dialog
      seen    311 ms for 233 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | above/beside dialog
      seen    668 ms for 426 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | above/beside dialog
      seen   1228 ms for 1766 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | above/beside dialog
      seen   3131 ms for 146 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | above/beside dialog
      seen   3445 ms for 1166 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on. | no dialog
      given to a screen reader 52 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=polite (region), page's region
      given to a screen reader 297 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=off, dialog's region
      given to a screen reader 661 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=off, dialog's region
      given to a screen reader 1220 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=off, dialog's region
      given to a screen reader 3124 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=off, dialog's region
      given to a screen reader 3430 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is on." live=off, page's region
ok  1440x900 light long Remove, then Rename: toast shows by the dialog, then shows by the dialog: {"title":"231/231","own":"shell","at":"332-568","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1440x900 light long    time: shown 3944 ms in all (4000 expected), read 1 time, never on a dialog
      seen     66 ms for 117 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off. | no dialog
      seen    300 ms for 366 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off. | above/beside dialog
      seen    899 ms for 1832 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off. | above/beside dialog
      seen   2853 ms for 1629 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off. | no dialog
      given to a screen reader 61 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off." live=polite (region), page's region
      given to a screen reader 287 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off." live=off, dialog's region
      given to a screen reader 884 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off." live=off, dialog's region
      given to a screen reader 2847 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift zl582 is off." live=off, page's region
ok  1440x900 light long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1440x900 light long nested,swap: 7 checks, 0 bad
ok  1440x900 light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"369-530","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  1440x900 light short    time: shown 3987 ms in all (4000 expected), read 1 time, never on a dialog
      seen     61 ms for 171 ms: Pump w6r82 is on. | no dialog
      seen    357 ms for 3816 ms: Pump w6r82 is on. | above/beside dialog
      given to a screen reader 55 ms: "Pump w6r82 is on." live=polite (region), page's region
      given to a screen reader 349 ms: "Pump w6r82 is on." live=off, dialog's region
ok  1440x900 light short Rename, its field focused, toast shows by the dialog: {"title":"231/231","own":"shell","at":"336-564","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  1440x900 light short    2nd message takes the 1st one's place, as today
      seen     57 ms for 101 ms: Pump w6r82 is off. | no dialog
      seen    287 ms for 635 ms: Pump w6r82 is off. | above/beside dialog
      seen   1104 ms for 3999 ms: Pump w6r82 B saved. | no dialog
      given to a screen reader 52 ms: "Pump w6r82 is off." live=polite (region), page's region
      given to a screen reader 274 ms: "Pump w6r82 is off." live=off, dialog's region
      given to a screen reader 1097 ms: "Pump w6r82 B saved." live=polite (region), page's region
ok  1440x900 light short    no dialog, time: shown 3999 ms in all (4000 expected), read 1 time, never on a dialog
      seen     72 ms for 3999 ms: Pump w6r82 B is on. | no dialog
      given to a screen reader 60 ms: "Pump w6r82 B is on." live=polite (region), page's region
ok  1440x900 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 1440x900 light short remove,rename,plain: 6 checks, 0 bad
ok  320x568 dark short the shell's Discard question, toast waits: {"title":"231/231","own":"shell","at":"328-568","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x568 dark short    time, after leaving for Home: shown 3920 ms in all (4000 expected), read 1 time, never on a dialog
      seen     80 ms for 16 ms: Pump c5t29 is on. | no dialog
      seen   4838 ms for 3904 ms: Pump c5t29 is on. | no dialog
      given to a screen reader 65 ms: "Pump c5t29 is on." live=polite (region), page's region
      given to a screen reader 4834 ms: "Pump c5t29 is on." live=off, page's region
ok  320x568 dark short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 320x568 dark short shell: 3 checks, 0 bad
ok  320x568 light long Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"253-568","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  320x568 light long    time: shown 4002 ms in all (4000 expected), read 1 time, never on a dialog
      seen     56 ms for 108 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is on. | no dialog
      seen    274 ms for 3894 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is on. | above/beside dialog
      given to a screen reader 53 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is on." live=polite (region), page's region
      given to a screen reader 269 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is on." live=off, dialog's region
ok  320x568 light long Add signal, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-568","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save signal":"231/231"}
ok  320x568 light long the form's own discard question, toast waits: {"title":"231/231","own":"page","at":"348-568","text0":"231/231","focused Keep editing":"231/231","Close":"231/231","Keep editing":"231/231","Discard":"231/231"}
ok  320x568 light long    Keep editing goes back to the form: toast waits
ok  320x568 light long    time: shown 3964 ms in all (4000 expected), read 1 time, never on a dialog
      seen     70 ms for 32 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is off. | no dialog
      seen   3353 ms for 3932 ms: Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is off. | no dialog
      given to a screen reader 54 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is off." live=polite (region), page's region
      given to a screen reader 3349 ms: "Packaging Hall north-east corner wrapper and conveyor gateway for the night shift cc429 is off." live=off, page's region
ok  320x568 light long nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 320x568 light long remove,nested: 7 checks, 0 bad
ok  320x568 light short Remove, toast shows by the dialog: {"title":"231/231","own":"shell","at":"308-568","text0":"231/231","focused Close":"231/231","Close":"231/231","Keep it":"231/231","Remove":"231/231"}
ok  320x568 light short    time: shown 3980 ms in all (4000 expected), read 1 time, never on a dialog
      seen     64 ms for 98 ms: Pump cj929 is on. | no dialog
      seen    279 ms for 3882 ms: Pump cj929 is on. | above/beside dialog
      given to a screen reader 60 ms: "Pump cj929 is on." live=polite (region), page's region
      given to a screen reader 266 ms: "Pump cj929 is on." live=off, dialog's region
ok  320x568 light short Rename, its field focused, toast waits: {"title":"231/231","own":"shell","at":"0-568","focused INPUT":"231/231","Close":"231/231","Cancel":"231/231","Save":"231/231"}
ok  320x568 light short    1st message: shown 4004 ms in all (4000 expected), read 1 time, never on a dialog
      seen     67 ms for 119 ms: Pump cj929 is off. | no dialog
      seen   1070 ms for 3885 ms: Pump cj929 is off. | no dialog
      given to a screen reader 59 ms: "Pump cj929 is off." live=polite (region), page's region
      given to a screen reader 1065 ms: "Pump cj929 is off." live=off, page's region
ok  320x568 light short    2nd message, which came while the 1st waited: shown 3996 ms in all (4000 expected), read 1 time, never on a dialog
      seen   4971 ms for 3996 ms: Pump cj929 B saved. | no dialog
      given to a screen reader 4966 ms: "Pump cj929 B saved." live=polite (region), page's region
ok  320x568 light short    no dialog, time: shown 4012 ms in all (4000 expected), read 1 time, never on a dialog
      seen     49 ms for 4012 ms: Pump cj929 B is on. | no dialog
      given to a screen reader 46 ms: "Pump cj929 B is on." live=polite (region), page's region
ok  320x568 light short nothing left: {"styled":0,"sizes":0,"dialogs":0}
== after2 320x568 light short remove,rename,plain: 7 checks, 0 bad
```

In `320x300 dark long remove` the Remove dialog is taller than the window with that long name, so its last button is reached by scrolling. No toast shows.

## Both discard questions, each button really pressed, and what is left after
```
ok  1440x900 dark wrapped shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 dark after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark wrapped shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 dark after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark wrapped shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Home
ok  1440x900 dark left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark wrapped nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 dark after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark wrapped nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 dark after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 dark wrapped nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"790-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Packaging Hall north-east corner wrapper and conveyor gateway for the night shift us6x82
ok  1440x900 dark after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 1440x900 dark: 13 checks, 0 bad
ok  1440x900 light short shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 light after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light short shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 light after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light short shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"369-530","close":231,"keep":231,"discard":231} -> Home
ok  1440x900 light left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light short nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 light after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light short nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Add signal
ok  1440x900 light after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  1440x900 light short nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":true,"at":"802-846","whole":true,"dismiss":true,"dialog":"379-520","close":231,"keep":231,"discard":231} -> Pump uqyo82
ok  1440x900 light after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 1440x900 light: 13 checks, 0 bad
ok  320x260 dark wrapped shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 dark after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark wrapped shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 dark after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark wrapped shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Home
ok  320x260 dark left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark wrapped nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 dark after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark wrapped nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 dark after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 dark wrapped nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Packaging Hall north-east corner wrapper and conveyor gateway for the night shift tidg29
ok  320x260 dark after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 320x260 dark: 13 checks, 0 bad
ok  320x260 light short shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 light after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light short shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 light after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light short shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Home
ok  320x260 light left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light short nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 light after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light short nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Add signal
ok  320x260 light after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x260 light short nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"40-260","close":231,"keep":231,"discard":231} -> Pump sapr29
ok  320x260 light after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 320x260 light: 13 checks, 0 bad
ok  320x300 dark wrapped shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 dark after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark wrapped shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 dark after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark wrapped shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Home
ok  320x300 dark left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark wrapped nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 dark after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark wrapped nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 dark after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 dark wrapped nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Packaging Hall north-east corner wrapper and conveyor gateway for the night shift saba29
ok  320x300 dark after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 320x300 dark: 13 checks, 0 bad
ok  320x300 light short shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 light after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light short shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 light after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light short shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Home
ok  320x300 light left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light short nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 light after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light short nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Add signal
ok  320x300 light after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x300 light short nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"80-300","close":231,"keep":231,"discard":231} -> Pump sahs29
ok  320x300 light after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 320x300 light: 13 checks, 0 bad
ok  320x568 light wrapped shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Add signal
ok  320x568 light after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light wrapped shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Add signal
ok  320x568 light after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light wrapped shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Home
ok  320x568 light left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light wrapped nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Add signal
ok  320x568 light after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light wrapped nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Add signal
ok  320x568 light after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  320x568 light wrapped nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"348-568","close":231,"keep":231,"discard":231} -> Packaging Hall north-east corner wrapper and conveyor gateway for the night shift tij229
ok  320x568 light after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 320x568 light: 13 checks, 0 bad
ok  390x844 dark wrapped shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 dark after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark wrapped shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 dark after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark wrapped shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Home
ok  390x844 dark left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark wrapped nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 dark after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark wrapped nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 dark after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 dark wrapped nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Packaging Hall north-east corner wrapper and conveyor gateway for the night shift uppu2
ok  390x844 dark after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 390x844 dark: 13 checks, 0 bad
ok  390x844 light short shell press Close: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 light after shell Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light short shell press Keep editing: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 light after shell Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light short shell press Discard: {"n":2,"title":"Discard your changes?","sibling":true,"toast":false,"whole":false,"dismiss":false,"dialog":"624-844","close":231,"keep":231,"discard":231} -> Home
ok  390x844 light left the page: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light after shell Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light short nested press Close: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 light after nested Close, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light short nested press Keep editing: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Add signal
ok  390x844 light after nested Keep editing, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
ok  390x844 light short nested press Discard: {"n":2,"title":"Discard your changes?","sibling":false,"toast":false,"whole":false,"dismiss":false,"dialog":"644-844","close":231,"keep":231,"discard":231} -> Pump tk0q2
ok  390x844 light after nested Discard, nothing left: {"observersOnDialogsOrGone":0,"windowListeners":1,"place":0,"styled":0,"marked":0}
== 390x844 light: 13 checks, 0 bad
```

## Observers and listeners
```
ok  1440x900 another page, before {"by":{"shell/ToastRegion.tsx":1},"documentObservers":1,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  1440x900 Machine feeds, before {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  1440x900 the shell's question open {"by":{"shell/ToastRegion.tsx":2,"react-dom_client.js":1,"shell/toast-clear.ts":1},"documentObservers":2,"onDialogsOrGone":2,"look":1,"styled":0,"measuring":1}
ok  1440x900 Keep editing, then closed {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  1440x900 Discard left for Home {"by":{"shell/ToastRegion.tsx":1},"documentObservers":1,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  1440x900 back on Machine feeds {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
== leaks 1440x900: 0 bad
ok  320x300 another page, before {"by":{"shell/ToastRegion.tsx":1},"documentObservers":1,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  320x300 Machine feeds, before {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  320x300 the shell's question open {"by":{"shell/ToastRegion.tsx":2,"react-dom_client.js":1},"documentObservers":2,"onDialogsOrGone":1,"look":0,"styled":0,"measuring":0}
ok  320x300 Keep editing, then closed {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  320x300 Discard left for Home {"by":{"shell/ToastRegion.tsx":1},"documentObservers":1,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
ok  320x300 back on Machine feeds {"by":{"shell/ToastRegion.tsx":2},"documentObservers":2,"onDialogsOrGone":0,"look":0,"styled":0,"measuring":0}
== leaks 320x300: 0 bad
```

## Other pages, 54db41c0d and now: place, time and what is read
```
--- old
approvals 320 568 {"title":"Reject this work order?","dialog":"0 140.81 320 427.19","region":"16 81 288 56","regionStyle":null,"toast":"16 81 288 56","words":"The approval moved to Ada Admin. Dismiss","dismiss":"221.36 89 72.64 28","css":"auto none flow-start 431px 133px 288px"}
shown 3932 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
approvals 390 844 {"title":"Reject this work order?","dialog":"0 436.81 390 407.19","region":"16 389 358 44","regionStyle":null,"toast":"16 389 358 44","words":"The approval moved to Ada Admin. Dismiss","dismiss":"291.36 397 72.64 28","css":"auto none flow-start 411px 429px 358px"}
shown 3940 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
approvals 1440 900 {"title":"Reject this work order?","dialog":"440 285.91 560 328.19","region":"92 802 360 44","regionStyle":null,"toast":"92 802 360 44","words":"The approval moved to Ada Admin. Dismiss","dismiss":"369.36 810 72.64 28","css":"visible none center 54px none 360px"}
shown 3890 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
priority 320 300 {"title":"Discard your changes?","dialog":"0 59.81 320 240.19","region":"16 175 288 56","regionStyle":null,"toast":"16 175 288 56","words":"Priority settings saved for Dallas Plant 02. Dismiss","dismiss":"221.36 183 72.64 28","css":"visible none flow-start 69px none 288px"}
shown 5154 ms in all; read: ["Priority settings saved for Dallas Plant 02. | polite (region) | page's region","Priority settings saved for Dallas Plant 02. | polite (region) | dialog's region"]
priority 1440 900 {"title":"Discard your changes?","dialog":"480 369.41 480 161.19","region":"92 802 400.23 44","regionStyle":null,"toast":"92 802 400.23 44","words":"Priority settings saved for Dallas Plant 02. Dismiss","dismiss":"409.59 810 72.64 28","css":"visible none center 54px none 400.234px"}
shown 3867 ms in all; read: ["Priority settings saved for Dallas Plant 02. | polite (region) | page's region","Priority settings saved for Dallas Plant 02. | polite (region) | dialog's region"]
--- new
approvals 320 568 {"title":"Reject this work order?","dialog":"0 140.81 320 427.19","region":"16 81 288 56","regionStyle":null,"toast":"16 81 288 56","words":"The approval moved to Ada Admin. Dismiss","dismiss":"221.36 89 72.64 28","css":"auto none flow-start 431px 133px 288px"}
shown 3931 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
approvals 390 844 {"title":"Reject this work order?","dialog":"0 436.81 390 407.19","region":"16 389 358 44","regionStyle":null,"toast":"16 389 358 44","words":"The approval moved to Ada Admin. Dismiss","dismiss":"291.36 397 72.64 28","css":"auto none flow-start 411px 429px 358px"}
shown 3929 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
approvals 1440 900 {"title":"Reject this work order?","dialog":"440 285.91 560 328.19","region":"92 802 360 44","regionStyle":null,"toast":"92 802 360 44","words":"The approval moved to Ada Admin. Dismiss","dismiss":"369.36 810 72.64 28","css":"visible none center 54px none 360px"}
shown 3931 ms in all; read: ["The approval moved to Ada Admin. | polite (region) | page's region","The approval moved to Ada Admin. | polite (region) | dialog's region"]
priority 320 300 {"title":"Discard your changes?","dialog":"0 59.81 320 240.19","region":"16 175 288 56","regionStyle":null,"toast":"16 175 288 56","words":"Priority settings saved for Dallas Plant 02. Dismiss","dismiss":"221.36 183 72.64 28","css":"visible none flow-start 69px none 288px"}
shown 5150 ms in all; read: ["Priority settings saved for Dallas Plant 02. | polite (region) | page's region","Priority settings saved for Dallas Plant 02. | polite (region) | dialog's region"]
priority 1440 900 {"title":"Discard your changes?","dialog":"480 369.41 480 161.19","region":"92 802 400.23 44","regionStyle":null,"toast":"92 802 400.23 44","words":"Priority settings saved for Dallas Plant 02. Dismiss","dismiss":"409.59 810 72.64 28","css":"visible none center 54px none 400.234px"}
shown 3853 ms in all; read: ["Priority settings saved for Dallas Plant 02. | polite (region) | page's region","Priority settings saved for Dallas Plant 02. | polite (region) | dialog's region"]
```

Priority at 390x844 timed out in the script on both versions in this run. A second run on the new code gave the same place as 54db41c0d had given before.

## Suites, on the fix commit

lint 0, typecheck 0. The tests that reach a changed file: web 6319 pass, 0 fail; packages and scripts 247 pass, 0 fail; mobile 1559 pass, 0 fail; server 6682 pass, 0 fail, 1 skipped.

Recordings: `waiting-320x300.webm` (it waits for the shell's question, then shows) and `ordinary-390x844.webm` (it shows at once above the dialog).
