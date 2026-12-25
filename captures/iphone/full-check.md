# Full iPhone check of the redesign (issue 1363)

iPhone 17 simulator, app built from `e7e8dc992f442a8f0ddff6a6d89213755d322882` (PR 1572), 25 December 2026. Invented sample data only. Pictures are in [full-check/](full-check/): `-l` light, `-d` dark, `-x` largest text, `off-` no connection, `role-` by role.

## Faults, worst first

| # | What is wrong | How often | Picture |
| --- | --- | --- | --- |
| 1 | On a work order in progress, Change status then Complete does nothing. The sheet closes and Close out never opens. The page's own Close out and Continue close out buttons work. Older than this work: the main build (`8e175806`) does the same. | Every try, on two work orders; 3 of 3 on main | [sheet](full-check/complete-1-status-sheet.png), [after](full-check/complete-1572-nothing-opens.png), [main](full-check/complete-main-nothing-opens.png) |
| 2 | Largest text, Inbox: the Notifications heading breaks into one cut-off letter per line and fills more than a screen, because Mark all read takes the width. | Both visits | [picture](full-check/inbox-x-4.png) |
| 3 | Largest text, Close out: the fixed bar at the bottom covers over half the screen, so the form scrolls in a small strip above it. Everything can still be reached. | Every visit | [picture](full-check/closeout-x-2.png) |
| 4 | Dark: the count on the More tab is white on pale pink, about 1.9 to 1 contrast, so it is hard to read. | Always | [picture](full-check/inbox-d.png) |
| 5 | No connection, Today: three separate "couldn't load" messages, each with its own Try again. With records to review, the top pill still says "3 need review" and never says offline. | One visit | [picture](full-check/off-1.png) |
| 6 | Largest text: names are cut short in Inbox rows ("Sample…") and in the asset's location ("Packag…"). | Every visit | [Inbox](full-check/inbox-x-5.png), [asset](full-check/asset-x-1.png) |
| 7 | Largest text: page titles are smaller than the text under them. | Most pages | [Home](full-check/today-x-1.png), [work order](full-check/wo-x-1.png) |
| 8 | Close out: the three lines in the Hold to talk box touch its top and bottom edges. | Always | [picture](full-check/closeout-l-1.png) |

To compare with the boards, may be intended: asset and request rows keep an empty space on the left when there is no photo ([assets](full-check/assets-l.png), [requests](full-check/requests-l.png)); the Work header says "Needs review" where other pages say "3 need review".

Seen once and not again: Work search showed "bg" after I typed "bearing". Five more tries were right.

## What was checked

| Part | Result |
| --- | --- |
| A. Light | Every screen asked for was opened, except the two below. Fault 8. |
| B. Dark | Home, Work, work order, week, asset, part, Inbox, Close out, sign-in. Fault 4. |
| C. Largest text | Home, Work, work order, Close out, New work order, asset, Inbox, sign-in. Faults 2, 3, 6, 7. New work order was checked down to Urgency, not to the end. |
| D. No connection | Pass. Connection cut in the sample proxy, app restarted: Work and a work order opened, one checklist step was passed, it was still there as Queued after another restart, and it sent when the connection came back (server answered 200, label cleared). Pictures `off-1` to `off-6`. Fault 5. |
| E. Reduced motion | Pass. Tabs, Ask Hum and the Add sheet appear and go without sliding. [Film frames](full-check/reduced-motion-on-top-off-below.png): setting on in the top row, off below. |
| F. Roles | Pass. Technician: Today with own jobs. Storekeeper: Home with low stock, then work. Requester: own requests, and only Home, Scan, Requests and More. |

## Not reached

- **Crews and shifts:** I found no such page in the phone app; the words are only in the web app.
- **Profile:** pressing your name on More only says "Your account is coming in a later version." ([picture](full-check/profile-l.png))
- **Real iPhone:** this was a simulator, so real camera, haptics and voice recording were not tested.
