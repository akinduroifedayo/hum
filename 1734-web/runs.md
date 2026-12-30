# Live runs on the final web code (030bd0ee5)

```
== Save hold, restart, correct, unlink, link
offline: {"save":"off","tryAgain":0,"note":"No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.","start":"Stopped 12 / 30 / 2026 Wed"}
  after Enter in a field: posts 0
  reconnected: {"save":"ON","tryAgain":0,"note":"Dock Leveller DL-1 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"} posts 0
  pressed: posts 1 dialog 0
restart opened, server 14:50|open|1 {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:50"}
  correction by another person: 200 server now 11:50|open|2
  reconnected: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 11:50"}
  saved: 11:50|15:50|3 dialog 0
read pending: {"save":"off","tryAgain":0,"note":"Loading downtime","start":"Wed 30 Dec, 14:50"}
  read failed: {"save":"absent","tryAgain":1,"note":"Downtime didn’t load.","start":"Wed 30 Dec, 14:50"}
  tried again: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 11:50"}
  saved: 11:50|15:50|3 dialog 0
closed by another person 200 {"save":"off","tryAgain":0,"note":"Someone else has already recorded the restart. Reopen the asset to see it.","start":"Wed 30 Dec, 13:49"}
  posts 0 server 13:49|15:20|2
another stop runs now {"save":"off","tryAgain":0,"note":"Someone else has already recorded the restart. Reopen the asset to see it.","start":"Wed 30 Dec, 13:50"}
  posts 0 first 13:50|15:20|2 second 15:40|open|1
  Cancel: dialog 0
unlink on a changed stop: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Why it doesn’t belong to this work order"}
  posts 0 still linked t
link after another person linked it to WO-0001 (200): {"save":"off","tryAgain":0,"note":"This stop is already on a work order.","start":"Work order WO-0002 · Check cooling fan F-304 vibration WO-00"}
  posts 0
correct on a changed stop: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Stopped 12 / 30 / 2026 Wed"} reason kept Read the wrong clock
  posts 0 server 11:51|open|2
start moved after the typed end 15:51 : {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 17:51"}
  pressed: posts 0 {"save":"ON","tryAgain":0,"note":"Enter a valid stop and a later restart in the site’s time zone.","start":"Wed 30 Dec, 17:51"}

== Work order page panel
work order page, restart: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:51"}
  start corrected meanwhile: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 11:52"}
  saved 11:52|15:52|3 dialog 0
work order page, correct, offline: {"save":"off","tryAgain":0,"note":"No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.","start":"Stopped 12 / 30 / 2026 Wed"}
  changed meanwhile: {"save":"off","tryAgain":0,"note":"This record changed. Reopen it to see the latest times.","start":"Stopped 12 / 30 / 2026 Wed"} reason Read the wrong clock
  posts 0
  after Cancel the page shows Stopped 30 Dec 11:51 · Restarted –
  reopened: {"save":"ON","tryAgain":0,"note":"Drive Motor M-304 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"}
  saved: dialog 0 11:51|open|3

== Refusals
role removed | form kept true | Save pressed | said [ 'Your role doesn’t allow this downtime change.' ] | sent order [ null ] | rows added 0 
someone else's stop (200) | form kept true | Save pressed | said [
  'Another stop is already open on this asset. Open it and record the restart there.'
] | sent order [ null ] | rows added 0 
   after Cancel: Downtime
Stopped
Record restart
site access removed, still online | form kept true | Save pressed | said [ 'That isn’t here for you to change. Close this and look again.' ] | sent order [ null ] | rows added 0 
server back after failed reads | form kept true | Save pressed | said [] | sent order [ null ] | rows added 1 
only the work reads fail (Try again x1, box true) | form kept true | Save pressed | said [] | sent order [ null ] | rows added 1 
   still shown: WO-0004 · Secure fan guard on F-304
WO-0004, Secure fan guard on F-304
chosen order gone | form kept true | Save pressed | said [ 'That isn’t here for you to change. Close this and look again.' ] | sent order [ '0270a4d0-5017-44dc-ac37-f36d93adf485' ] | rows added 0 
assignment removed (Dana, own work) | form kept true | Save pressed | said [
  'Only a technician assigned to the linked work order can record downtime.'
] | sent order [ '6c82cef1-9945-409b-a6e9-1674ead3bf9b' ] | rows added 0 
   work order picker shown 0
Dana gains the permission mid-draft (begun on WO-0003 6c82cef1) | form kept true | Save pressed | said [] | sent order [ '6c82cef1-9945-409b-a6e9-1674ead3bf9b' ] | rows added 1 
machine retired | form kept true | Save pressed | said [ 'This asset is retired, so its downtime can’t change.' ] | sent order [ null ] | rows added 0 
permission removed | form kept true | Save pressed | said [ 'Your role doesn’t allow this downtime change.' ] | sent order [ null ] | rows added 0 

== Double press, offline Cancel
Enter x4 | posts 1 rows added 1
offline Cancel | dialog 0 | buttons to open a form 0
   stop dialog offline buttons [ '', 'Close' ]

== Lost reply and edited retry
lost reply, unedited | first [ 'Reconnect before saving downtime here.' ] | rows added 1 | same id true posts 2 | dialog 0 said []
   section: Wed 30 Dec, 15:52 Planned 0 min so far
lost reply, edited | first [ 'Reconnect before saving downtime here.' ] | rows added 1 | same id true posts 2 | dialog 1 said [ 'This record changed. Reopen it to see the latest times.' ]
   section: Wed 30 Dec, 15:52 Planned 0 min so far
restart, reply lost: {"save":"ON","tryAgain":0,"note":"Reconnect before saving downtime here.","start":"Wed 30 Dec, 14:54"} 14:54|15:54|2
  reconnected: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:54"}
  tried again: dialog 0 14:54|15:54|2

== Every read fails or is slow on reconnect
every read 500 on reconnect (7 reads, Try again x1, box still ticked true) | form kept true | Save off | said [
  'No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.'
] | sent order [] | rows added 0 
every read abort on reconnect (7 reads, Try again x1, box still ticked true) | form kept true | Save off | said [
  'No connection. Nothing is saved until Hum answers; the web keeps nothing on this computer.'
] | sent order [] | rows added 0 
every read slow on reconnect (22 reads, Try again x0, box still ticked true) | form kept true | Save pressed | said [] | sent order [ null ] | rows added 1 
```

# The same runs before the fix (154b0ce69)

```
offline: {"save":"ON","tryAgain":0,"note":"Dock Leveller DL-1 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"}
  after Enter in a field: posts 0
  reconnected: {"save":"ON","tryAgain":0,"note":"Dock Leveller DL-1 shows Stopped until a restart time is saved.","start":"Stopped 12 / 30 / 2026 Wed"} posts 0
  pressed: posts 1 dialog 0
restart opened, server 14:48|open|1 {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:48"}
  correction by another person: 200 server now 11:48|open|2
  reconnected: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:48"}
  saved: 11:48|15:48|3 dialog 0
read pending: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:48"}
  read failed: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:48"}
  tried again: {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 14:48"}
  saved: 11:48|15:48|3 dialog 0
closed by another person 200 {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 13:47"}
  posts 1 server 13:47|15:17|2
another stop runs now {"save":"ON","tryAgain":0,"note":"","start":"Wed 30 Dec, 13:48"}
  posts 1 first 13:48|15:18|2 second 15:38|open|1
  Cancel: dialog 0
unlink on a changed stop: {"save":"ON","tryAgain":0,"note":"","start":"Why it doesn’t belong to this work order"}
  posts 1 still linked t
link after another person linked it to WO-0001 (200): {"save":"ON","tryAgain":0,"note":"","start":"Work order WO-0002 · Check cooling fan F-304 vibration WO-00"}
  posts 1
```
