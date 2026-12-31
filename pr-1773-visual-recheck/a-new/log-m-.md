## add-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 1zej has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 1zej has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 1zej at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5750,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 1zej is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway ti45 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway ti45 has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway ti45 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5705,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway ti45 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- conflict {"title":"Line 3 gateway v19c has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway v19c has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway v19c at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5960,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway v19c is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway a2od has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway a2od has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway a2od at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5117,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway a2od is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 0i7j has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 0i7j has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway 0i7j at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5143,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 0i7j is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- conflict {"title":"Line 3 gateway h9lp has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway h9lp has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway h9lp at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5335,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway h9lp is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway wdl5 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway wdl5 has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway wdl5 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5609,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway wdl5 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 3tvm has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 3tvm has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 3tvm at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5583,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 3tvm is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"title":"Line 3 gateway d5oq has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway d5oq has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway d5oq at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5835,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway d5oq is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]