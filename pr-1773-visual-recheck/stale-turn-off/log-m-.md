## add-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway mhdq has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway mhdq has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway mhdq at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5512,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway mhdq is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway k7fj has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway k7fj has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway k7fj at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5520,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway k7fj is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## add-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- conflict {"title":"Line 3 gateway xx4o has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway xx4o has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / m304.new: Drive Motor M-304 AST-0001, Condition, Bearing temperature, bar / New, not turned on / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway xx4o at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true, m304.wind °C setup 1 approved true, m304.new bar setup 1 approved false sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5709,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway xx4o is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway vqea has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway vqea has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway vqea at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5194,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway vqea is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway dua1 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway dua1 has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway dua1 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5171,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway dua1 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## remove-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp °C setup 1 approved true
- conflict {"title":"Line 3 gateway zm9t has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway zm9t has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp °C setup 1 approved true
- closed true focus button "Turn off…"
- reopened ["Turn off Line 3 gateway zm9t at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:19, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5502,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway zm9t is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-Enter: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway cv27 has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway cv27 has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tab button "Close"
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway cv27 at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5527,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway cv27 is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-Space: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- tabbed to button "Turn off"
- conflict {"title":"Line 3 gateway wkuw has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway wkuw has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- menu focus div "Turn off…"
- reopened ["Turn off Line 3 gateway wkuw at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5508,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway wkuw is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]

## unit-390-pointer: as expected
- open focus button "Close"
- after Mei on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- conflict {"title":"Line 3 gateway w96s has changed","btn":["","Close"],"focus":"div \"This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up\"","text":"Line 3 gateway w96s has changed / On since Thu 31 Dec, 01:18, turned on by Ada Admin / This feed has changed since you opened this, so this wasn’t saved. This is how it’s set up now. To go on, close this, check the setup, and open it again. / m304.temp: Drive Motor M-304 AST-0001, Condition, Bearing temperature, in/s / Changed, not turned on / m304.wind: Drive Motor M-304 AST-0001, Condition, Bearing temperature, °C / Close"}
- after 8 presses: dialog open 1, sent [409], on v2: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true
- closed true focus button "Turn on changes…"
- reopened ["Turn off Line 3 gateway w96s at Dallas Plant 02? /  / Hum stops saving what it sends. Readings already saved stay. /  / Recorded with your name in the audit trail. /  / Keep on / Turn off","button \"Close\""]
- end off v3: m304.temp in/s setup 2 approved false, m304.wind °C setup 1 approved true sent [409,200] focus button "Turn on…"; page: Off since Thu 31 Dec, 01:18, turned off by Ada Admin · nothing it sends is saved
- announced [{"ms":5745,"site":"Site D02, Dallas Plant 02","text":"Line 3 gateway w96s is off."}]
- over dialog false
- errors ["Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 401 (Unauthorized)","Failed to load resource: the server responded with a status of 409 (Conflict)"]