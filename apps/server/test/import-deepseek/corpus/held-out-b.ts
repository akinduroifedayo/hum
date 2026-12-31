import type { Family } from "./registry.ts";

export const heldOutB: readonly Family[] = [
  {
    id: "nettlecombe",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Equipment name | Equipment code | Building | Room | Manufacturer | Serial number | Installed on | Remarks
Packaged air compressor | NC-01 | Annex | A-3 | Pneumel | 30011 | 2017-03-03 | Bleed the receiver before you touch the belt.
Moulding robot | NC-02 | Main | M-1 | Axisworth | 30012 | 2021-08-24 |
Moulding robot gripper | NC-03 | Main | M-1 | Axisworth | 30013 | 2021-08-24 |
`,
          `
Room | Building | Description
A-3 | Annex | Plant room
M-1 | Main | Moulding hall
M-2 | Main | Trim benches
`,
          `
Item number | Description | Manufacturer | Unit | Quantity | Unit cost
81-1 | Ejector pin, 6 mm | Axisworth | pcs | 120 | 1.90
81-2 | Hot runner tip | Axisworth | each | 8 | 74.00
81-3 | Mould release | Volatine | box | 2 | 48.60
`,
          `
Full name | Department name | Labour rate | Email address
Benedick Falloway | Moulding | 29.80 | benedick.falloway@example.invalid
Ismay Turnpenny | Moulding | 30.55 | ismay.turnpenny@example.invalid
`,
          `
Reading | Meter | Meter unit | Last reading
45210 | Shot counter | pieces | 45007
18 | Mould water | bar | 18
6612 | Robot hours | hrs | 6590
`,
        ],
      },
    ],
  },
  {
    id: "oakhampton",
    files: [
      {
        as: "csv",
        sheets: [
          `
Machine code | Machine title | Line name | Machine make | Machine model | Year | Installation date
OH/1 | Panel line | Panel Line | Sawyer Bright | PL | 2010 | 2010-06-14
OH/1/1 | Infeed hoist | Panel Line | Sawyer Bright | IH-2 | 2010 | 2010-06-14
OH/1/2 | Beam saw | Panel Line | Sawyer Bright | BS-9 | 2013 | 2013-09-30
OH/2 | Edge bander | Finishing | Trimwell | EB-5 | 2018 | 2018-02-12
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Location | Location category | Parent location
Panel Line | Area | Oakhampton Mill
Finishing | Area | Oakhampton Mill
Oakhampton Mill | Building |
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
@2
Stock count, week 9 | | | | |
Part name | Bin | Units | Qty | Cost | Reorder
Saw blade 400 | 1A | each | 5 | 96.00 | 2
Edge tape 22 mm | 1B | meters | 1500 | 0.12 | 500
Hot melt glue | 1C | lb | 60 | 4.35 | 20
Total | | | 1565 | |
`,
          `
Name | Email | Phone | Hourly rate
Quintin Sallowfield | quintin.sallowfield@example.invalid | 202-555-0101 | 27.35
Averil Stonebridge | averil.stonebridge@example.invalid | 202-555-0102 | 28.45
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Purchase order | Supplier | Item | Quantity | Unit price | Date due
PO-88 | Trimwell | Edge tape 22 mm | 3000 | 0.11 | 2026-03-20
PO-89 | Sawyer Bright | Saw blade 400 | 4 | 92.50 | 2026-03-27
`,
        ],
      },
    ],
  },
  {
    id: "pebblewick",
    files: [
      {
        as: "csv bom",
        sheets: [
          `
Asset | Asset location | Asset model | Asset serial | Install date | Total cost
Standby generator | Pump Court | SG-150 | 71-009 | 2009-10-28 | 48000
Changing block building | Pool Hall | PH-2 | 71-010 | 2016-04-04 | 7600
Emergency lighting battery system | Pool Hall | DB-1 | 71-011 | 2011-05-19 | 2100
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Facility name | Site code | Address | Phone
Pebblewick Leisure Centre | PLC1 | 80 Shingle Road | 202-555-0103
Pebblewick Boathouse | PB01 | 2 Slipway | 202-555-0104
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Room name | Facility | Floor
Pool Hall | Pebblewick Leisure Centre | Ground
Pump Court | Pebblewick Leisure Centre | Basement
Racing Bay | Pebblewick Boathouse | Ground
`,
          `
Item | Brand | Unit | Quantity | Unit price | Storeroom
Chlorine | Purewell | tonnes | 2 | 640.00 | Chemical Store
Lane rope float | Swimwell | units | 200 | 1.05 | Pool Cupboard
Heater igniter | Emberline | each | 2 | 88.00 | Pool Cupboard
`,
          `
Employee name | Mobile number | Labor rate
Tobiah Wrenfield | 202-555-0105 | 22.95
Sabine Hollowell | 202-555-0106 | 23.60
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Title | Asset | Frequency | Recurrence type | First due date | Last done date
Run generator on load | Standby generator | Week | Fixed | 2026-05-08 | 2026-05-01
Skim pool | Changing block building | Day | Fixed | 2026-05-02 | 2026-05-01
`,
        ],
      },
    ],
  },
  {
    id: "quenchford",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Record type | Name | Location | Serial | Install date | Unit cost
Asset | Quench line UPS | Heat Treat | QF-1 | 2019-01-15 |
Asset | Tempering oven | Heat Treat | QF-2 | 2008-11-11 |
Meter | Oven hours | Heat Treat | | |
PM | Oven survey | Heat Treat | | |
Part | Oven element | | | | 57.80
`,
          `
Building name | Area | Company
Heat Treat | North yard | Quenchford Metals
Shot Blast | South yard | Quenchford Metals
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Equipment title | Equipment number | Equipment location | Equipment manufacturer | Commissioning date
Friction screw press | 501 | Forge Floor | Anvil & Rook | 1979-06-01
Trim shear | 502 | Forge Floor | Anvil & Rook | 1984-02-20
Slug heater fire pump | 503 | Forge Floor | Emberline | 2015-12-07
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Part | Manufacturer | Units | Qty | Unit cost | Description
Die spray | Volatine | liters | 100 | 3.15 | Water based
Shear blade | Anvil & Rook | pair | 2 | 410.00 | Reversible
Thermal glove | Glovecraft | pairs | 15 | 26.00 | Long cuff
`,
        ],
      },
      {
        as: "csv crlf",
        sheets: [
          `
Technician | Department | Hourly rate | Phone number
Marius Goldthorpe | Forge | 34.20 | 202-555-0107
Elspeth Kirkbride | Forge | 33.10 | 202-555-0108
`,
        ],
      },
    ],
  },
  {
    id: "rookswood",
    files: [
      {
        as: "csv",
        sheets: [
          `
Equipment | Building | Make | Model number | Serial no | Date installed | Year | Vendor
Yard tow vehicle | Transport Shed | Hallmarrow | TV-2 | 9001 | 2018-05-30 | 2018 | Hallmarrow Hire
Leaf spring machine tool | Transport Shed | Benchley | LT-1 | 9002 | 2006-07-07 | 2006 | Benchley Tools
Diesel bowser | Fuel Point | Hallmarrow | DB-9 | 9003 | 2014-10-15 | 2013 | Hallmarrow Hire
Diesel bowser hose reel | Fuel Point | Hallmarrow | HR-2 | 9004 | 2014-10-15 | 2013 | Hallmarrow Hire
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Site name | Address | Cost centre | Contact name
Transport Shed | 5 Rook Lane | 77-A | Lysander Pomfret
Fuel Point | 5 Rook Lane | 77-B | Lysander Pomfret
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part title | Part category | Mfr | Unit | Qty | Unit price
Brake shoe | Mechanical | Hallmarrow | pairs | 8 | 39.50
Bulb 24 V | Electrical | Luxmoor | piece | 50 | 1.25
Coolant | | Oleum North | gallons | 12 | 11.80
`,
          `
Name | First name | Last name | Email address | Labour rate
Lysander Pomfret | Lysander | Pomfret | lysander.pomfret@example.invalid | 36.00
Jessamy Coldstream | Jessamy | Coldstream | jessamy.coldstream@example.invalid | 28.15
`,
          `
Vehicle | Meter | Unit | Reading | Date
Tow vehicle | Odometer | mi | 40112 | 2026-02-01
Bowser | Fuel dispensed | litres | 88100 | 2026-02-01
Bowser | Tyre pressure | PSI | 95 | 2026-02-01
`,
        ],
      },
    ],
  },
  {
    id: "sandlewick",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
@3
SANDLEWICK WAREHOUSE - doors and docks
|
Asset name | Asset number | Location | Supplier | Manufacturer | Installed on | Notes
Dock door 7 | 7 | Goods In | Gatehouse Doors | Portcullis | 2015-08-01 | If the spring snaps, stand clear and call the desk.
Dock door 8 | 8 | Goods In | Gatehouse Doors | Portcullis | 2015-08-01 |
Hydraulic leveller | 12 | Goods Out | Gatehouse Doors | Rampwright | 2017-02-09 |
Stretch wrapper | 20 | Goods Out | Wrapwell | Wrapwell | 2020-01-20 |
`,
          `
Location name | Area | Floor
Goods In | East | Ground
Goods Out | West | Ground
Mezzanine | West | Upper
`,
          `
Part number | Part name | UOM | Quantity | Cost | Warehouse
D-11 | Door spring | each | 4 | 66.00 | Goods In
D-12 | Dock bumper | pcs | 12 | 31.00 | Goods In
D-13 | Leveller hose | m | 9 | 14.00 | Goods Out
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Employee | Team | Hourly rate | Email
Rufina Marchbanks | Doors | 26.05 | rufina.marchbanks@example.invalid
Caspian Orde-Lyle | Doors | 25.95 | caspian.ordelyle@example.invalid
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Work order title | Status | Location | Asset | Assignee | Date due | Labor hours
Door 7 sticks | Assigned | Goods In | Dock door 7 | Rufina Marchbanks | 2026-03-03 | 2
Bumper loose | New | Goods In | Dock door 8 | Caspian Orde-Lyle | 2026-03-04 | 1
`,
        ],
      },
    ],
  },
  {
    id: "thistledown",
    files: [
      {
        as: "csv semicolon",
        sheets: [
          `
Machine | Machine number | Line | Manufacturer | Serial number | Installation date
Carding unit | 31 | Fibre Line | Hackelworth | 5-311 | 22.03.2007
Quilting frame variable speed drive | 32 | Quilt Line | Hackelworth | 5-312 | 14.11.2013
Bagging sensor | 33 | Quilt Line | Optiwell | 5-313 | 05.06.2021
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Line name | Facility | Supervisor
Fibre Line | Thistledown Bedding | Hortensia Quayle
Quilt Line | Thistledown Bedding | Hortensia Quayle
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Item name | Description | Supplier | Unit of measure | Quantity | Unit cost | Year
Quilt needle | Size 22 | Pinwright | boxes | 9 | 17.00 | 2025
Card wire | Fine count | Hackelworth | metre | 300 | 2.20 | 2025
Feather bag | | Pinwright | piece | 700 | 0.31 | 2024
`,
          `
Full name | Employee id | Phone | Labor rate
Hortensia Quayle | T-01 | 202-555-0109 | 37.70
Bertram Ollerenshaw | T-02 | 202-555-0110 | 26.90
`,
          `
Asset | Asset tag | Location | Purchase date | Warranty
Flatbed truck | TD-90 | Quilt Line | 2022-05-05 | 2 years
Humidifier | TD-91 | Fibre Line | 2023-10-10 | 2 years
`,
        ],
      },
    ],
  },
  {
    id: "umberfell",
    files: [
      {
        as: "csv",
        sheets: [
          `
Name | Serial number | Location | Parent | Model | Installed on | Cost
Balance instrument | UM-LAB-1 | Assay Lab | | BI-4 | 2019-04-10 | 5300
Fusion furnace | UM-LAB-2 | Assay Lab | | FF-1 | 2010-10-01 | 21000
Furnace hood | UM-LAB-3 | Assay Lab | Fusion furnace | FH-1 | 2010-10-01 | 3400
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Location | Comments | Parent location
Assay Lab | Badge access | Umberfell Mine
Winder House | Two storeys | Umberfell Mine
Umberfell Mine | |
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Type | Item name | Serial no | Location | Quantity | Unit
Equipment | Shaft bell | SB-1 | Winder House | |
Equipment | Headframe roof | SL-4 | Winder House | |
Part | Rope clip | | | 48 | each
Part | Rope dressing | | | 30 | litres
`,
          `
Name | Department | Email | Hourly rate
Godfrey Lanyon | Winding | godfrey.lanyon@example.invalid | 39.90
Tryphena Boscawel | Assay | tryphena.boscawel@example.invalid | 35.75
`,
          `
Part name | Part no | Units | Quantity | Unit price | Manufacturer
Crucible | C-30 | box | 11 | 72.00 | Assaymate
Cupel | C-31 | boxes | 20 | 38.00 | Assaymate
Flux | C-32 | kg | 75 | 4.10 | Assaymate
`,
        ],
      },
    ],
  },
  {
    id: "vantageleaf",
    files: [
      {
        as: "csv",
        sheets: [
          `
Equipment name | Equipment type | Room name | Equipment status | Brand | Installation date
Climate control system | Electrical | Glasshouse 2 | Active | Verdant Loop | 2022-02-22
Potting bench mist pipe | Mechanical | Potting Shed | Active | Trowelsmith | 2019-05-16
Seed drum | Mechanical | Potting Shed | Retired | Trowelsmith | 2001-03-08
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Area name | Area code | Site | Notes
Glasshouse 2 | G2 | Vantageleaf | Glass was reglazed in spring
Potting Shed | PS | Vantageleaf |
Reservoir | RS | Vantageleaf |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Item | Description | Unit | Qty | Cost | Supplier name
Drip emitter | 2 litre per hour | pcs | 800 | 0.22 | Verdant Loop
Shade cloth | Green, 50 percent | metres | 120 | 3.05 | Trowelsmith
Peat plug | | units | 5000 | 0.04 | Mossbank
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Contractor | Trade | Phone number | Email address
Halberd Irrigation | Plumbing | 202-555-0113 | desk@example.invalid
Lucent Electric | Electrical | 202-555-0114 | office@example.invalid
`,
          `
Employee name | Position | Hourly rate
Clemency Fairbrother | Grower | 21.85
Ptolemy Sedgewick | Fitter | 29.20
`,
          `
PM | Frequency | Recurrence type | Priority
Flush drip lines | Weekly | Fixed | Normal
Clean vents | Quarterly | Fixed | Low
Test alarms | Daily | Floating | Critical
`,
        ],
      },
    ],
  },
  {
    id: "wharfstone",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Asset ID | Asset title | Asset location | Asset category | Serial number | Asset make | Date installed
WS.A | Straddle carrier | Quay 1 | Vehicle | 6601 | Quayside Lift | 2016-01-05
WS.A.1 | Carrier PLC | Quay 1 | Electrical | 6602 | Graviton Ink | 2016-01-05
WS.A.2 | Carrier spreader | Quay 1 | Hydraulic | 6603 | Quayside Lift | 2020-06-26
WS.B | Reefer rack | Quay 2 | Electrical | 6700 | Frostel | 2012-08-31
`,
          `
Location code | Location name | Parent name
Q1 | Quay 1 | Wharfstone Terminal
Q2 | Quay 2 | Wharfstone Terminal
WH | Wash Hall | Wharfstone Terminal
`,
          `
Part number | Part name | Manufacturer | Unit | Quantity | Unit cost | Storeroom
20-A | Spreader twistlock | Quayside Lift | each | 8 | 210.00 | Quay Store
20-B | Tyre 18.00-25 | Roundwell | each | 6 | 1900.00 | Tyre Rack
20-C | Hydraulic oil | Oleum North | tonne | 3 | 2150.00 | Tank Row
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Technician | Team name | Mobile number | Email | Labour rate
Zebedee Marlinspike | Cranes | 202-555-0115 | zebedee.marlinspike@example.invalid | 42.10
Ottavia Crewdson | Reefers | 202-555-0116 | ottavia.crewdson@example.invalid | 38.60
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Date | Equipment | Hours | Downtime | Cause
2026-01-11 | Straddle carrier | 14 | 2 | Twistlock jam
2026-01-12 | Straddle carrier | 16 | 0 |
`,
        ],
      },
    ],
  },
  {
    id: "yarrowdene",
    files: [
      {
        as: "csv",
        sheets: [
          `
Asset title | Asset number | Facility name | Model name | Serial number | Installed on | Acquisition date
Foil packaging machine | 210 | Pack House | FoilStar | Y-210 | 2018-10-08 | 2018-08-01
Tea sifter | 211 | Blend Room | SiftStar | Y-211 | 2002-02-02 | 2001-12-01
Tea sifter dust hood | 213 | Blend Room | HoodStar | Y-213 | 2002-02-02 | 2001-12-01
Aroma cabinet | 212 | Blend Room | ScentBox | Y-212 | 2015-03-19 | 2015-03-01
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Room name | Room | Plant | Description
Pack House | 1 | Yarrowdene Tea | Foil and carton lines
Blend Room | 2 | Yarrowdene Tea | Sifting and blending
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Parts | Manufacturer | Unit | Qty | Unit price | Minimum quantity
Foil knife | Foilcraft | each | 6 | 44.00 | 2
Sifter mesh | Granfeld | piece | 4 | 58.00 | 1
Machine oil, tasteless | Oleum North | litre | 10 | 12.60 | 4
`,
          `
Kind | Item | Location | Make | Details
Machine | Bobbin store | Pack House | Foilcraft | 1. Stop the belt.⏎2. Open the gate.
Machine | Tin seamer | Pack House | Tinsmithy |
Location | Tasting Room | | |
Location | Loading Bay | | |
`,
          `
Person | Email address | Labor rate | Department
Araminta Goodspeed | araminta.goodspeed@example.invalid | 24.35 | Packing
Inigo Fernsby | inigo.fernsby@example.invalid | 27.05 | Blending
`,
          `
Meter name | Meter type | Unit | Reading | Machine
Packs made | Count | each | 9120034 | Foil packaging machine
Sifter hours | Time | hours | 30122 | Tea sifter
Room damp | Gauge | percent | 41 | Aroma cabinet
`,
        ],
      },
    ],
  },
  {
    id: "zinnia-court",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Asset | Building | Asset status | Manufacturer | Installation date | Warranty expiry date
Fire protection system | Tower A | In service | Quellwell | 2011-09-01 | 2016-09-01
Trash compactor | Tower A | In service | Crushwell | 2018-06-06 | 2020-06-06
Intercom | Tower B | Out of service | Bellhaven | 2009-04-14 | 2011-04-14
`,
          `
Building name | Address | Year | Units
Tower A | 100 Zinnia Court | 1998 | 84
Tower B | 102 Zinnia Court | 1999 | 80
`,
          `
Part name | Part category | Units | Quantity | Unit cost | Supplier
Sprinkler head | Plumbing | EACH | 40 | 9.70 | Quellwell Direct
Hallway bulb | Electrical | box | 6 | 21.00 | Lucent Electric
Compactor ram seal | Hydraulic | kit | 1 | 185.00 | Crushwell
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
First name | Last name | Full name | Phone number | Hourly rate
Leocadia | Thornbury | Leocadia Thornbury | 202-555-0117 | 30.70
Mungo | Sallis | Mungo Sallis | 202-555-0118 | 24.10
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Title | Requester name | Room | Priority | Creation date | Status | Description
Hall light out | Winifred Dace | 12B | Low | 2026-02-20 | Open | Third floor by the lift
No hot water | Osbert Lynd | 4A | Urgent | 2026-02-21 | In progress |
`,
        ],
      },
    ],
  },
];
