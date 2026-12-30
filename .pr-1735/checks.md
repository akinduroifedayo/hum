# Live run, #1735

Fresh Hum started with `hum-verify.mjs start` (fixture `meter-pms`) at 270c7415b. Later commits on the branch change tests only.
Invented data. The gateway is a script sending HTTPS-shaped JSON to 127.0.0.1 with an integration's key; no key is shown.

```
# preview
tests by gateway 200 [["g1","accepted",null],["g2","accepted",null],["g3","accepted",null],["g4","accepted",null],["g5","rejected","unit_wrong"],["g6","held","quality_missing"]]
live while testing {"status":403,"json":{"error":"feed_off","message":"This machine feed isn’t turned on. An Admin at the site turns it on in Settings, Machine feeds. Until then, send to its test address."}}
# live
before turning on: 403 {"error":"feed_off","message":"This machine feed isn’t turned on. An Admin at the site turns it on in Settings, Machine feeds. Until then, send to its test address."}
focus after turn on: Turn off…
one observation: 200 [{"event_id":"gw3-000184","result":"accepted","reason":null,"repeated":false,"mapping":1}]
same again, as after a lost answer: 200 [{"event_id":"gw3-000184","result":"accepted","reason":null,"repeated":true,"mapping":1}]
same ID, other value: 200 [{"event_id":"gw3-000184","result":"refused","reason":"event_id_reused","repeated":false,"mapping":null}]
held, wrong unit, unknown: 200 [{"event_id":"gw3-000185","result":"held","reason":"quality_uncertain","repeated":false,"mapping":1},{"event_id":"gw3-000186","result":"rejected","reason":"unit_wrong","repeated":false,"mapping":1},{"event_id":"gw3-000187","result":"rejected","reason":"unknown_signal","repeated":false,"mapping":null}]
all five meanings: 200 [{"event_id":"gw3-000188","result":"accepted","reason":null,"repeated":false,"mapping":1},{"event_id":"gw3-000189","result":"accepted","reason":null,"repeated":false,"mapping":1},{"event_id":"gw3-000190","result":"accepted","reason":null,"repeated":false,"mapping":1},{"event_id":"gw3-000191","result":"accepted","reason":null,"repeated":false,"mapping":1}]
another integration's key: 404 {"error":"not_found","message":"There is nothing here that this key can see."}
another site in the address: 404 {"error":"not_found","message":"There is nothing here that this key can see."}
other tables changed by 8 deliveries: [] of 191
# mapping change
(run last, below)
# restart
server restarted 18326 -> 21715
retry after a server restart: 200 [{"event_id":"gw3-000184","result":"accepted","reason":null,"repeated":true}]
# access
priya.nair lists feeds: 403 {"error":"role_refused"}
priya.nair asset signals 200 {"signals":[{"signal_id":"5cce7f7e-4a26-4e66-95a7-f6c002792573","meaning":"condition","measures":"Bearing temperature","reading":{"kind":"number","value":71.5,"unit":"°C"},"observed_at":"2026-12-30T19:02:51.543Z","sender_name":"Meter Bridge"}]}
dana.reyes lists feeds: 403 {"error":"role_refused"}
dana.reyes asset signals 200 {"signals":[{"signal_id":"5cce7f7e-4a26-4e66-95a7-f6c002792573","meaning":"condition","measures":"Bearing temperature","reading":{"kind":"number","value":71.5,"unit":"°C"},"observed_at":"2026-12-30T19:02:51.543Z","sender_name":"Meter Bridge"}]}
a person sends an event: 403 {"error":"role_refused"}
key reads feeds: 403 {"error":"person_only","reason":"A person always does this.","message":"A person always does this."}
key turns a feed on: 403 {"error":"person_only","reason":"A person always does this.","message":"A person always does this."}
revoke: 200 {"agent":{"id":"38a1c0b2-5368-4f12-9516-90c16aa3b2c1","name":"Meter Bridge","kind":"integration","acts_for":null,"added_by":"Ada Admin","added_at":"2026-12-30T19:14:19.061Z","company_role":null,"sites":[{"id":"649f2bb3-f4e2-4c9f-a15a-97d0aa4652e3","code":"D02","name":"Dallas Plant 02","roles":["Technician"],"may_edit":true}],"keys":[],"revoked":{"at":"2026-12-30T19:15:31.354Z","by_name":"Ada Admin
exact retry with the revoked key: 401 {"error":"key_refused","reason":"This key isn’t valid: it was revoked or never issued.","message":"This key isn’t valid: it was revoked or never issued."}
exact retry with a new key: 200 [{"event_id":"gw3-000184","result":"accepted","reason":null,"repeated":true}]
# partial mapping, sync, export
partial mapping, in preview [["p-1","accepted",null],["p-0","rejected","value_not_set_up"]]
sync pull 200 mentions machine_feed/signal/event: false {"install_id":"1b81e9df-673b-4c2f-ab8c-053e214369ec","sites":["649f2bb3-f4e2-4c9f-a15a-97d0aa4652e3"],"pages":[{"site_id
start export 202 {"organisation":"Northfield Foods","emails":false,"latest":{"id":"65ce7b25-e5e1-4064-a22f-653cad08de1a","state":"building","started_at":"2026-12-30T19:15:31.828Z","started_by":{"id":"7789f114-eb90-459f-a967-b98ed4151378","name":"Ada Admin"},"snapshot
export ready
records/machine_event.jsonl records/machine_event_repeat.jsonl records/machine_feed.jsonl records/machine_mapping.jsonl records/machine_signal.jsonl
export holds the live key: false revoked key: false tests p-1/g5: false event gw3-000184: true
# keyboard, turning off
tab order: Test an event > Turn off… > More for Line 3 gateway > Copy address > Add signal > cp04.run > More for cp04.run > cp04.alarm > More for cp04.alarm
escape returns to: m304.temp
dirty escape: Edit signalName it sendsThe name can’t change. Remove this signal and add another.MachineWhat it meansStateRunning or stoppedFaultA code fro || Discard your changes?What you entered isn’t saved. Leaving discards it.Keep editingDiscard
after turning off 403 feed_off
# mapping change
last good, before 71.5 °CWed 30 Dec, 13:02
fresh reading: 200 [{"event_id":"gw3-000200","result":"accepted","reason":null,"repeated":false,"mapping":1,"message":null}]
last good, 11 s later, same page 68.9 °CWed 30 Dec, 13:16
after the change, not approved: 200 [{"event_id":"gw3-000201","result":"refused","reason":"signal_not_approved","repeated":false,"mapping":null,"message":"Not saved. This signal changed, and an Admin hasn’t turned the change on yet."}]
retry of an event accepted before the change: 200 [{"event_id":"gw3-000184","result":"accepted","reason":null,"repeated":true,"mapping":1,"message":null}]
after approval, same event again: 200 [{"event_id":"gw3-000201","result":"accepted","reason":null,"repeated":false,"mapping":2,"message":null}]
gw3-000184 {"observed_at":"2026-12-30T19:02:51.543Z","received_at":"2026-12-30T19:15:06.361Z","read_with":{"mapping":1,"unit":"°C"},"reading":{"kind":"number","value":71.5,"unit":"°C"},"conflicts":1}
gw3-000201 {"observed_at":"2026-12-30T19:17:07.049Z","received_at":"2026-12-30T19:17:29.816Z","read_with":{"mapping":2,"unit":"°F"},"reading":{"kind":"number","value":155,"unit":"°F"},"conflicts":0}
```

`other tables changed by 8 deliveries: [] of 191` compares a checksum of every table before and after, leaving out `machine_*`, `agent_key`, `auth_session`, `audit_entry`, `sync_transaction` and `sync_epoch`.

# Timing

One client, one request at a time, 5 warm-ups, then 20 timed. ms. Runs alternated between `main` (93ab97a) and this branch on the same machine.

| | p95 of each run | pooled p50 | pooled p95 |
|---|---|---|---|
| `main`, meter reading by key | 31.62 35.27 32.13 32.51 41.27 30.73 34.29 | 29.69 | 34.47 (n 140) |
| Branch, meter reading by key | 36.33 38.20 44.93 33.69 36.26 31.41 32.38 | 30.75 | 39.33 (n 140), 1.14x |
| Branch, one machine event by key | 8.92 9.64 8.13 | 7.35 | 9.46 (n 60) |

One of the seven pairs, the third, was over 1.20x (1.40x). The meter path's code is unchanged.

# Failing first

Before the server code: 0 pass, 18 fail. Now 19 pass in `machine-feeds-1735.test.ts` and 9 in `machine-mapping-1735.test.ts`.

