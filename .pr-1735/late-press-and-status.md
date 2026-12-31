# Close only after a refusal, and a toast that outlived its state (#1735)

Two Admins of an invented plant, a local Hum, Chromium. "before" is the web of af3299cb3. Each late press run: Ada opens the question, Mei changes the feed, Ada presses, and goes on pressing the same place or key. 250 ms are added to every request. `press at N` counts from 1. The state is read from the database.

## Late presses, before
```
ok  1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes double 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes enter 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes held 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 2 sent (MORE THAN ONE); the dialog was never closed
ok  1440px changes space 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off double 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off enter 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off held 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 2 sent (MORE THAN ONE); the dialog was never closed
ok  1440px turn-off space 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-on click 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on double 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on enter 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on held 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 2 sent (MORE THAN ONE); the dialog was never closed
ok  1440px turn-on space 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
BAD 390px changes tap 1000 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit in/s setup 3, approved 3; 2 sent (MORE THAN ONE); a press at 3 closed the dialog; after that opened nothing
BAD 390px changes tap 300 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit in/s setup 3, approved 3; 2 sent (MORE THAN ONE); a press at 7 closed the dialog; after that opened nothing
BAD 390px changes tap 600 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit in/s setup 3, approved 3; 2 sent (MORE THAN ONE); a press at 4 closed the dialog; after that opened nothing
BAD 390px turn-off tap 1000 ms: THE UNSEEN SETUP WAS APPLIED: feed off v5, unit in/s setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 3 closed the dialog; after that opened nothing
BAD 390px turn-off tap 300 ms: THE UNSEEN SETUP WAS APPLIED: feed off v5, unit in/s setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 7 closed the dialog; after that opened nothing
BAD 390px turn-off tap 600 ms: THE UNSEEN SETUP WAS APPLIED: feed off v5, unit in/s setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 4 closed the dialog; after that opened nothing
BAD 390px turn-on tap 1000 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit °F setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 3 closed the dialog; after that opened nothing
BAD 390px turn-on tap 300 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit °F setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 7 closed the dialog; after that opened nothing
BAD 390px turn-on tap 600 ms: THE UNSEEN SETUP WAS APPLIED: feed on v2, unit °F setup 2, approved 2; 2 sent (MORE THAN ONE); a press at 4 closed the dialog; after that opened nothing
```
## Late presses, after
```
ok  390px changes tap 1000 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  390px changes tap 300 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  390px changes tap 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  390px turn-off tap 1000 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  390px turn-off tap 300 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  390px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  390px turn-on tap 1000 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  390px turn-on tap 300 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  390px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes double 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes enter 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes held 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px changes space 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; the dialog was never closed
ok  1440px turn-off click 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off double 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off enter 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off held 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-off space 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  1440px turn-on click 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on double 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on enter 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on held 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
ok  1440px turn-on space 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; the dialog was never closed
```
## Where a late press can land on Close, after
Pressed at 85% of the confirm button's height (768 and 1440 px), and at 50% and 90% (320x300).
```
ok  320px changes tap 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; a press at 3 closed the dialog; after that opened nothing
ok  320px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; the dialog was never closed
ok  320px turn-on tap 600 ms: nothing approved, the feed is as it was: feed testing v1, unit °F setup 2, approved none; 1 sent; a press at 3 closed the dialog; after that opened nothing
ok  320px turn-off tap 600 ms: nothing approved, the feed is as it was: feed on v4, unit in/s setup 2, approved 2; 1 sent; a press at 3 closed the dialog; after that opened nothing
ok  1440px changes click 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; a press at 3 closed the dialog; after that opened nothing
ok  1440px changes double 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; a press at 3 closed the dialog; after that opened nothing
ok  768px changes click 600 ms: nothing approved, the feed is as it was: feed on v2, unit in/s setup 3, approved 1; 1 sent; a press at 3 closed the dialog; after that opened nothing
```
Position of each button, by size:
```
320x300 changes: confirm 16,242 288x44 | keep 16,294 288x44 | Close 16,245 288x44 covers 92% of it, X 0% | under the confirm place: dialog, no control 14%, "Close" 86% | after Close, the page there: page, no control 20%, "Home" 15%, "More for Line 3 gateway changesl0kw" 2%, "Work orders" 15%, "PMs" 18%, "Assets" 15%, "More" 15% | focus Turn on changes… | notice webhook-lost in view
320x300 turn-off: confirm 16,203 288x44 | keep 16,255 288x44 | Close 16,245 288x44 covers 5% of it, X 0% | under the confirm place: dialog, no control 87%, "Close" 13% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
320x300 turn-on: confirm 16,223 288x44 | keep 16,275 288x44 | Close 16,245 288x44 covers 51% of it, X 0% | under the confirm place: dialog, no control 44%, "Close" 56% | after Close, the page there: page, no control 61%, "Home" 7%, "Work orders" 8%, "PMs" 8%, "Assets" 8%, "More" 7% | focus Turn on… | notice webhook-lost in view
320x568 changes long: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 88%, "More for Packaging hall north line three gat" 12% | focus Turn on changes… | notice webhook-lost in view
320x568 changes: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
320x568 turn-off long: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
320x568 turn-off: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 84%, "Copy address" 16% | focus Turn off… | notice webhook-lost in view
320x568 turn-on long: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
320x568 turn-on: confirm 16,460 288x44 | keep 16,512 288x44 | Close 16,512 288x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 84%, "Copy address" 16% | focus Turn on… | notice webhook-lost in view
360x640 changes: confirm 16,532 328x44 | keep 16,584 328x44 | Close 16,584 328x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 77%, "Add signal" 23% | focus Turn on changes… | notice webhook-lost in view
360x640 turn-off: confirm 16,532 328x44 | keep 16,584 328x44 | Close 16,584 328x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 80%, "m304.temp" 7%, "Add signal" 10%, "More for m304.temp" 4% | focus Turn off… | notice webhook-lost in view
360x640 turn-on: confirm 16,532 328x44 | keep 16,584 328x44 | Close 16,584 328x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 77%, "m304.temp" 14%, "More for m304.temp" 10% | focus Turn on… | notice webhook-lost in view
390x664 changes: confirm 16,556 358x44 | keep 16,608 358x44 | Close 16,608 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 76%, "m304.temp" 14%, "More for m304.temp" 10% | focus Turn on changes… | notice webhook-lost in view
390x664 turn-off: confirm 16,556 358x44 | keep 16,608 358x44 | Close 16,608 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 86%, "m304.temp" 10%, "More for m304.temp" 4% | focus Turn off… | notice webhook-lost in view
390x664 turn-on: confirm 16,556 358x44 | keep 16,608 358x44 | Close 16,608 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 86%, "m304.temp" 10%, "More for m304.temp" 4% | focus Turn on… | notice webhook-lost in view
390x844 changes: confirm 16,736 358x44 | keep 16,788 358x44 | Close 16,788 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
390x844 turn-off: confirm 16,736 358x44 | keep 16,788 358x44 | Close 16,788 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 80%, "All" 3%, "Accepted" 7%, "Held" 4%, "Rejected" 6% | focus Turn off… | notice webhook-lost in view
390x844 turn-on: confirm 16,736 358x44 | keep 16,788 358x44 | Close 16,788 358x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 80%, "All" 3%, "Accepted" 7%, "Held" 4%, "Rejected" 6% | focus Turn on… | notice webhook-lost in view
430x932 changes: confirm 16,824 398x44 | keep 16,876 398x44 | Close 16,876 398x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 90%, "All" 1%, "Accepted" 3%, "Held" 2%, "Rejected" 3% | focus Turn on changes… | notice webhook-lost in view
430x932 turn-off: confirm 16,824 398x44 | keep 16,876 398x44 | Close 16,876 398x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
430x932 turn-on: confirm 16,824 398x44 | keep 16,876 398x44 | Close 16,876 398x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
600x900 changes: confirm 16,792 568x44 | keep 16,844 568x44 | Close 16,844 568x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
600x900 turn-off: confirm 16,792 568x44 | keep 16,844 568x44 | Close 16,844 568x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
600x900 turn-on: confirm 16,792 568x44 | keep 16,844 568x44 | Close 16,844 568x44 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
768x1024 changes: confirm 533,612 70x32 | keep 449,612 76x32 | Close 543,632 60x32 covers 32% of it, X 0% | under the confirm place: dialog, no control 64%, "Close" 36% | after Close, the page there: "Accepted" 29%, page, no control 59%, "Held" 12% | focus Turn on changes… | notice webhook-lost in view
768x1024 turn-off: confirm 531,575 72x32 | keep 449,575 74x32 | Close 543,624 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
768x1024 turn-on: confirm 533,589 70x32 | keep 424,589 101x32 | Close 543,624 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
844x390 changes: confirm 571,295 70x32 | keep 487,295 76x32 | Close 581,315 60x32 covers 32% of it, X 0% | under the confirm place: dialog, no control 64%, "Close" 36% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
844x390 turn-off: confirm 569,258 72x32 | keep 487,258 74x32 | Close 581,307 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
844x390 turn-on: confirm 571,272 70x32 | keep 462,272 101x32 | Close 581,307 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
1024x768 changes: confirm 661,484 70x32 | keep 577,484 76x32 | Close 671,504 60x32 covers 32% of it, X 0% | under the confirm place: dialog, no control 64%, "Close" 36% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
1024x768 turn-off: confirm 659,447 72x32 | keep 577,447 74x32 | Close 671,496 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
1024x768 turn-on: confirm 661,461 70x32 | keep 552,461 101x32 | Close 671,496 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
1440x900 changes: confirm 869,550 70x32 | keep 785,550 76x32 | Close 879,570 60x32 covers 32% of it, X 0% | under the confirm place: dialog, no control 64%, "Close" 36% | after Close, the page there: page, no control 100% | focus Turn on changes… | notice webhook-lost in view
1440x900 turn-off: confirm 867,513 72x32 | keep 785,513 74x32 | Close 879,562 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn off… | notice webhook-lost in view
1440x900 turn-on: confirm 869,527 70x32 | keep 760,527 101x32 | Close 879,562 60x32 covers 0% of it, X 0% | under the confirm place: dialog, no control 100% | after Close, the page there: page, no control 100% | focus Turn on… | notice webhook-lost in view
```
## What the page and the toast say, before
```
          10 ms, for   136 ms | page: Testing · | toast: -                  | live region: -
         146 ms, for   636 ms | page: Testing · | toast: -                  | live region: - | dialog open
         782 ms, for   133 ms | page: On since  | toast: -                  | live region: - | dialog open
         916 ms, for   141 ms | page: On since  | toast: -                  | live region: -
        1057 ms, for   482 ms | page: On since  | toast: Pump Aj71z is on.  | live region: Pump Aj71z is on.
        1539 ms, for   195 ms | page: On since  | toast: -                  | live region: - | dialog open
        1734 ms, for   316 ms | page: On since  | toast: Pump Aj71z is on.  | live region: Pump Aj71z is on. | dialog open
        2050 ms, for   150 ms | page: On since  | toast: -                  | live region: -
        2200 ms, for   126 ms | page: On since  | toast: -                  | live region: - | dialog open
        2326 ms, for   300 ms | page: On since  | toast: Pump Aj71z is on.  | live region: Pump Aj71z is on. | dialog open
        2626 ms, for    97 ms | page: Off since | toast: Pump Aj71z is on.  | live region: Pump Aj71z is on. | dialog open
        2722 ms, for    93 ms | page: Off since | toast: -                  | live region: -
        2815 ms, for  4024 ms | page: Off since | toast: Pump Aj71z is off. | live region: Pump Aj71z is off.
        6838 ms, for  5131 ms | page: Off since | toast: -                  | live region: -
BAD 1440x420 case A page and toast disagreed for 97 ms
ok  1440x420 case A "is off." showed for 4024 ms
== before 1440x420 case A: 1 bad
           6 ms, for   163 ms | page: Testing · | toast: -                  | live region: -
         169 ms, for   677 ms | page: Testing · | toast: -                  | live region: - | dialog open
         846 ms, for   170 ms | page: On since  | toast: -                  | live region: - | dialog open
        1016 ms, for   108 ms | page: On since  | toast: -                  | live region: -
        1124 ms, for   327 ms | page: On since  | toast: Pump Bj7bw is on.  | live region: Pump Bj7bw is on.
        1451 ms, for   117 ms | page: On since  | toast: -                  | live region: - | dialog open
        1569 ms, for   391 ms | page: On since  | toast: Pump Bj7bw is on.  | live region: Pump Bj7bw is on. | dialog open
        1960 ms, for    55 ms | page: On since  | toast: -                  | live region: -
        2014 ms, for    50 ms | page: Off since | toast: -                  | live region: -
        2064 ms, for  3346 ms | page: Off since | toast: Pump Bj7bw is on.  | live region: Pump Bj7bw is on.
        5410 ms, for  6010 ms | page: Off since | toast: -                  | live region: -
BAD 1440x420 case B page and toast disagreed for 3346 ms
ok  1440x420 case B nothing was said about what the other Admin did
== before 1440x420 case B: 1 bad
          17 ms, for   237 ms | page: Testing · | toast: -                  | live region: -
         254 ms, for   733 ms | page: Testing · | toast: -                  | live region: - | dialog open
         988 ms, for   200 ms | page: On since  | toast: -                  | live region: - | dialog open
        1187 ms, for   144 ms | page: On since  | toast: -                  | live region: -
        1331 ms, for   440 ms | page: On since  | toast: Pump Aimay is on.  | live region: Pump Aimay is on.
        1771 ms, for   133 ms | page: On since  | toast: -                  | live region: - | dialog open
        1904 ms, for   405 ms | page: On since  | toast: Pump Aimay is on.  | live region: Pump Aimay is on. | dialog open
        2309 ms, for   117 ms | page: On since  | toast: -                  | live region: -
        2426 ms, for   101 ms | page: On since  | toast: Pump Aimay is on.  | live region: Pump Aimay is on.
        2527 ms, for   111 ms | page: On since  | toast: -                  | live region: - | dialog open
        2638 ms, for   373 ms | page: On since  | toast: Pump Aimay is on.  | live region: Pump Aimay is on. | dialog open
        3011 ms, for   118 ms | page: Off since | toast: Pump Aimay is on.  | live region: Pump Aimay is on. | dialog open
        3129 ms, for   124 ms | page: Off since | toast: -                  | live region: -
        3253 ms, for  4015 ms | page: Off since | toast: Pump Aimay is off. | live region: Pump Aimay is off.
        7268 ms, for  5091 ms | page: Off since | toast: -                  | live region: -
BAD 1440x900 case A page and toast disagreed for 118 ms
ok  1440x900 case A "is off." showed for 4015 ms
== before 1440x900 case A: 1 bad
          14 ms, for   127 ms | page: Testing · | toast: -                  | live region: -
         141 ms, for   809 ms | page: Testing · | toast: -                  | live region: - | dialog open
         950 ms, for   201 ms | page: On since  | toast: -                  | live region: - | dialog open
        1151 ms, for   176 ms | page: On since  | toast: -                  | live region: -
        1327 ms, for   336 ms | page: On since  | toast: Pump Bimxb is on.  | live region: Pump Bimxb is on.
        1663 ms, for   119 ms | page: On since  | toast: -                  | live region: - | dialog open
        1782 ms, for   470 ms | page: On since  | toast: Pump Bimxb is on.  | live region: Pump Bimxb is on. | dialog open
        2252 ms, for    58 ms | page: On since  | toast: -                  | live region: -
        2310 ms, for    51 ms | page: Off since | toast: -                  | live region: -
        2361 ms, for  3169 ms | page: Off since | toast: Pump Bimxb is on.  | live region: Pump Bimxb is on.
        5529 ms, for  6221 ms | page: Off since | toast: -                  | live region: -
BAD 1440x900 case B page and toast disagreed for 3169 ms
ok  1440x900 case B nothing was said about what the other Admin did
== before 1440x900 case B: 1 bad
           1 ms, for   142 ms | page: Testing · | toast: -                  | live region: -
         142 ms, for   837 ms | page: Testing · | toast: -                  | live region: - | dialog open
         979 ms, for   183 ms | page: On since  | toast: -                  | live region: - | dialog open
        1162 ms, for   120 ms | page: On since  | toast: -                  | live region: -
        1282 ms, for   470 ms | page: On since  | toast: Pump Ahz79 is on.  | live region: Pump Ahz79 is on.
        1752 ms, for   508 ms | page: On since  | toast: -                  | live region: - | dialog open
        2260 ms, for    79 ms | page: On since  | toast: -                  | live region: -
        2340 ms, for   118 ms | page: On since  | toast: -                  | live region: - | dialog open
        2458 ms, for   428 ms | page: On since  | toast: Pump Ahz79 is on.  | live region: Pump Ahz79 is on. | dialog open
        2886 ms, for    44 ms | page: Off since | toast: Pump Ahz79 is on.  | live region: Pump Ahz79 is on. | dialog open
        2930 ms, for   107 ms | page: Off since | toast: -                  | live region: -
        3037 ms, for  3157 ms | page: Off since | toast: Pump Ahz79 is on.  | live region: Pump Ahz79 is on.
        6195 ms, for  4013 ms | page: Off since | toast: Pump Ahz79 is off. | live region: Pump Ahz79 is off.
       10208 ms, for  1923 ms | page: Off since | toast: -                  | live region: -
BAD 390x844 case A page and toast disagreed for 3202 ms
ok  390x844 case A "is off." showed for 4013 ms
== before 390x844 case A: 1 bad
           7 ms, for   141 ms | page: Testing · | toast: -                  | live region: -
         149 ms, for   749 ms | page: Testing · | toast: -                  | live region: - | dialog open
         897 ms, for   266 ms | page: On since  | toast: -                  | live region: - | dialog open
        1163 ms, for   189 ms | page: On since  | toast: -                  | live region: -
        1352 ms, for   522 ms | page: On since  | toast: Pump Bhz0y is on.  | live region: Pump Bhz0y is on.
        1874 ms, for   551 ms | page: On since  | toast: -                  | live region: - | dialog open
        2425 ms, for    52 ms | page: On since  | toast: -                  | live region: -
        2477 ms, for    56 ms | page: Off since | toast: -                  | live region: -
        2533 ms, for  3599 ms | page: Off since | toast: Pump Bhz0y is on.  | live region: Pump Bhz0y is on.
        6132 ms, for  5735 ms | page: Off since | toast: -                  | live region: -
BAD 390x844 case B page and toast disagreed for 3599 ms
ok  390x844 case B nothing was said about what the other Admin did
== before 390x844 case B: 1 bad
```
## What the page and the toast say, after
```
          18 ms, for   151 ms | page: Testing · | toast: -                  | live region: -
         168 ms, for   970 ms | page: Testing · | toast: -                  | live region: - | dialog open
        1138 ms, for   202 ms | page: On since  | toast: -                  | live region: -
        1340 ms, for   429 ms | page: On since  | toast: Pump Abu8e is on.  | live region: Pump Abu8e is on.
        1770 ms, for   153 ms | page: On since  | toast: -                  | live region: - | dialog open
        1923 ms, for   436 ms | page: On since  | toast: Pump Abu8e is on.  | live region: Pump Abu8e is on. | dialog open
        2359 ms, for   127 ms | page: On since  | toast: -                  | live region: -
        2486 ms, for   139 ms | page: On since  | toast: Pump Abu8e is on.  | live region: Pump Abu8e is on.
        2625 ms, for   115 ms | page: On since  | toast: -                  | live region: - | dialog open
        2740 ms, for   624 ms | page: On since  | toast: Pump Abu8e is on.  | live region: Pump Abu8e is on. | dialog open
        3363 ms, for   115 ms | page: Off since | toast: -                  | live region: -
        3479 ms, for  4022 ms | page: Off since | toast: Pump Abu8e is off. | live region: Pump Abu8e is off.
        7501 ms, for  5051 ms | page: Off since | toast: -                  | live region: -
ok  1440x420 case A page and toast disagreed for 0 ms
ok  1440x420 case A "is off." showed for 4022 ms
== state-final 1440x420 case A: 0 bad
          19 ms, for   145 ms | page: Testing · | toast: -                  | live region: -
         164 ms, for   883 ms | page: Testing · | toast: -                  | live region: - | dialog open
        1047 ms, for   121 ms | page: On since  | toast: -                  | live region: -
        1168 ms, for   349 ms | page: On since  | toast: Pump Bbudy is on.  | live region: Pump Bbudy is on.
        1517 ms, for   154 ms | page: On since  | toast: -                  | live region: - | dialog open
        1671 ms, for   331 ms | page: On since  | toast: Pump Bbudy is on.  | live region: Pump Bbudy is on. | dialog open
        2002 ms, for    74 ms | page: On since  | toast: -                  | live region: -
        2075 ms, for  9351 ms | page: Off since | toast: -                  | live region: -
ok  1440x420 case B page and toast disagreed for 0 ms
ok  1440x420 case B nothing was said about what the other Admin did
== state-final 1440x420 case B: 0 bad
           4 ms, for   156 ms | page: Testing · | toast: -                  | live region: -
         160 ms, for   795 ms | page: Testing · | toast: -                  | live region: - | dialog open
         955 ms, for   197 ms | page: On since  | toast: -                  | live region: -
        1153 ms, for   367 ms | page: On since  | toast: Pump Aba32 is on.  | live region: Pump Aba32 is on.
        1520 ms, for   112 ms | page: On since  | toast: -                  | live region: - | dialog open
        1631 ms, for   367 ms | page: On since  | toast: Pump Aba32 is on.  | live region: Pump Aba32 is on. | dialog open
        1998 ms, for   112 ms | page: On since  | toast: -                  | live region: -
        2110 ms, for   127 ms | page: On since  | toast: -                  | live region: - | dialog open
        2237 ms, for   344 ms | page: On since  | toast: Pump Aba32 is on.  | live region: Pump Aba32 is on. | dialog open
        2580 ms, for   233 ms | page: Off since | toast: -                  | live region: -
        2814 ms, for  4035 ms | page: Off since | toast: Pump Aba32 is off. | live region: Pump Aba32 is off.
        6848 ms, for  4903 ms | page: Off since | toast: -                  | live region: -
ok  1440x900 case A page and toast disagreed for 0 ms
ok  1440x900 case A "is off." showed for 4035 ms
== state-final 1440x900 case A: 0 bad
           1 ms, for   156 ms | page: Testing · | toast: -                  | live region: -
         157 ms, for   932 ms | page: Testing · | toast: -                  | live region: - | dialog open
        1090 ms, for   192 ms | page: On since  | toast: -                  | live region: -
        1281 ms, for   277 ms | page: On since  | toast: Pump Bbadl is on.  | live region: Pump Bbadl is on.
        1558 ms, for   106 ms | page: On since  | toast: -                  | live region: - | dialog open
        1664 ms, for   465 ms | page: On since  | toast: Pump Bbadl is on.  | live region: Pump Bbadl is on. | dialog open
        2129 ms, for    85 ms | page: On since  | toast: -                  | live region: -
        2214 ms, for  9439 ms | page: Off since | toast: -                  | live region: -
ok  1440x900 case B page and toast disagreed for 0 ms
ok  1440x900 case B nothing was said about what the other Admin did
== state-final 1440x900 case B: 0 bad
           4 ms, for   179 ms | page: Testing · | toast: -                  | live region: -
         182 ms, for  1592 ms | page: Testing · | toast: -                  | live region: - | dialog open
        1774 ms, for   307 ms | page: On since  | toast: -                  | live region: -
        2081 ms, for   461 ms | page: On since  | toast: Pump Aanv0 is on.  | live region: Pump Aanv0 is on.
        2542 ms, for   492 ms | page: On since  | toast: -                  | live region: - | dialog open
        3034 ms, for   138 ms | page: On since  | toast: -                  | live region: -
        3172 ms, for   212 ms | page: On since  | toast: Pump Aanv0 is on.  | live region: Pump Aanv0 is on.
        3384 ms, for   165 ms | page: On since  | toast: -                  | live region: - | dialog open
        3550 ms, for   414 ms | page: On since  | toast: Pump Aanv0 is on.  | live region: Pump Aanv0 is on. | dialog open
        3964 ms, for   107 ms | page: Off since | toast: -                  | live region: -
        4071 ms, for  4022 ms | page: Off since | toast: Pump Aanv0 is off. | live region: Pump Aanv0 is off.
        8092 ms, for  5077 ms | page: Off since | toast: -                  | live region: -
ok  390x844 case A page and toast disagreed for 0 ms
ok  390x844 case A "is off." showed for 4022 ms
== state-final 390x844 case A: 0 bad
           4 ms, for   156 ms | page: Testing · | toast: -                  | live region: -
         160 ms, for  1188 ms | page: Testing · | toast: -                  | live region: - | dialog open
        1348 ms, for   227 ms | page: On since  | toast: -                  | live region: -
        1575 ms, for   617 ms | page: On since  | toast: Pump Bao35 is on.  | live region: Pump Bao35 is on.
        2192 ms, for   548 ms | page: On since  | toast: -                  | live region: - | dialog open
        2741 ms, for   168 ms | page: On since  | toast: -                  | live region: -
        2908 ms, for  9330 ms | page: Off since | toast: -                  | live region: -
ok  390x844 case B page and toast disagreed for 0 ms
ok  390x844 case B nothing was said about what the other Admin did
== state-final 390x844 case B: 0 bad
```
