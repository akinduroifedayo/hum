## add-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway tdkq has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway tdkq has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway tdkq at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6037,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway tdkq is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway wzgn has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway wzgn has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway wzgn at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5980,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway wzgn is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- conflict {"title":"Line 3 gateway ha9f has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway ha9f has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway ha9f at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6346,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway ha9f is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 9xhu has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 9xhu has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway 9xhu at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5454,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 9xhu is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 5j1r has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 5j1r has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway 5j1r at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5468,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 5j1r is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- conflict {"title":"Line 3 gateway 0sd8 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 0sd8 has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway 0sd8 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":6167,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 0sd8 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway uwde has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway uwde has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway uwde at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5913,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway uwde is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway 2s2o has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway 2s2o has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway 2s2o at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5820,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway 2s2o is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-1440-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"title":"Line 3 gateway l2gh has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway l2gh has changed / On since Wed 30 Dec, 22:54, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway l2gh at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Wed 30 Dec, 22:54, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5876,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway l2gh is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]