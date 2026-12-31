## add-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 8qoo has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 8qoo has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 8qoo at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5667,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 8qoo is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 94v6 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 94v6 has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 94v6 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5658,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 94v6 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- conflict {"title":"Line 3 gateway horq has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway horq has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway horq at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5879,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway horq is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway r5ip has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway r5ip has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway r5ip at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5313,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway r5ip is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway msww has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway msww has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway msww at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5281,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway msww is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- conflict {"title":"Line 3 gateway 05ro has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 05ro has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway 05ro at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5636,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 05ro is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway uaut has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway uaut has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway uaut at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5683,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway uaut is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 84qb has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 84qb has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 84qb at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5672,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 84qb is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"title":"Line 3 gateway vjwt has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway vjwt has changed / On since Thu 31 Dec, 01:19, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway vjwt at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5792,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway vjwt is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]