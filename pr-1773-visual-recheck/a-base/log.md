## add-1440-Enter: NOT AS EXPECTED
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"closed":true,"focus":"button \"Turn on…\""}
- after 8 presses: dialog open 0, sent [200], off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- announced [{"ms":1237,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway w4uc is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)"]

## remove-390-Space: NOT AS EXPECTED
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Turn on Line 3 gateway 5j3z at Dallas Plant 02?","btn":["","Keep off","Turn on","Dismiss"],"focus":"button \"Close\"","text":"Turn on Line 3 gateway 5j3z at Dallas Plant 02? / From now on Hum saves what it sends for 1 signal on 1 machine. Earlier tests stay out. / It can’t record a stop, change a meter or PM, or raise work. / Recorded with your name in the audit trail. / Keep off / Turn on / Line 3 gateway 5j3z is off. / Dismiss"}
- after 8 presses: dialog open 0, sent [200], off v3: m304.temp °C setup 1 approved true
- announced [{"ms":1186,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 5j3z is off."}]
- over dialog true
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)"]

## unit-390-pointer: NOT AS EXPECTED
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"closed":true,"focus":"body \"ManageAsk HumD02HomeWork ordersPMsAssetsMoreDallas Plant 02Machine feedsLine 3 gateway 2rb\""}
- after 8 presses: dialog open 0, sent [200], off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- announced [{"ms":1167,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 2rb6 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)"]
