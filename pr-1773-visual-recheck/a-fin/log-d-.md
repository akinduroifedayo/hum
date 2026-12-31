## add-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 4chf has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 4chf has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 4chf at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5957,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 4chf is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway gga3 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway gga3 has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway gga3 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6030,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway gga3 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- conflict {"title":"Line 3 gateway dbtr has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway dbtr has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway dbtr at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6113,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway dbtr is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway mslx has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway mslx has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway mslx at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5390,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway mslx is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway lmbn has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway lmbn has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway lmbn at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5348,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway lmbn is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- conflict {"title":"Line 3 gateway nt0z has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway nt0z has changed / On since Wed 30 Dec, 23:41, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway nt0z at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5485,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway nt0z is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway up9v has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway up9v has changed / On since Wed 30 Dec, 23:40, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway up9v at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5853,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway up9v is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway j48f has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway j48f has changed / On since Wed 30 Dec, 23:40, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway j48f at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5927,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway j48f is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"title":"Line 3 gateway ervt has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway ervt has changed / On since Wed 30 Dec, 23:40, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway ervt at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 23:41, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6269,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway ervt is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]