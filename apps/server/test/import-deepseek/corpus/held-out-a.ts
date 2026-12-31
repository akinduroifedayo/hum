import type { Family } from "./registry.ts";

export const heldOutA: readonly Family[] = [
  {
    id: "brinecroft",
    files: [
      {
        as: "csv",
        sheets: [
          `
ID | Name | Address | Parent Location | Assigned To | Teams | Vendors | Contractors
L1 | Brinecroft Dairy | 11 Churn Street | | Ottoline Sparrick | | |
L2 | Raw Milk Intake | | Brinecroft Dairy | | | |
L3 | Butter Room | | Brinecroft Dairy | | | |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
ID | Name | Description | Status | Archived | Location Name | Parent Asset | Area | Barcode | Category | Primary User | Warranty Expiration Date | Additional Information | Serial Number | Assigned To | Teams | Parts | Vendors | Contractors | Acquisition cost
A1 | Intake transfer pump | Sanitary, 3 inch | Operational | No | Raw Milk Intake | | | 70021 | | Ottoline Sparrick | 2027-05-01 | | TP-5501 | | | | | | 4200
A2 | Butter churn | Double drum | Down | No | Butter Room | | | 70022 | | | 2026-01-31 | | BC-0310 | | | | | | 61000
A3 | Churn drive gearbox | | Operational | No | Butter Room | Butter churn | | 70023 | | | | | GB-0311 | | | | | |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
ID | Title | Status | Priority | Description | Due Date | Estimated Hours | Requires Signature | Category | Location Name | Team Name | Primary User | Assigned To | Asset Name | Completed By | Completed On | Archived | Feedback | Contractors
W1 | Churn seal weeping | Open | High | | 2026-03-12 | 2 | | Corrective | Butter Room | | | Ottoline Sparrick | Butter churn | | | | |
W2 | Intake gauge reads high | Complete | Low | | 2026-02-27 | 1 | | Inspection | Raw Milk Intake | | | | Intake transfer pump | Ottoline Sparrick | 26/02/2026 | | |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Part name | Stock code | Unit | Qty | Unit cost | Manufacturer
Churn paddle | CP-1 | each | 2 | 145.00 | Whey & Daughters
Hygienic grease | HG-4 | kg | 6 | 19.80 | Oleum North
Gasket sheet | GS-2 | metres | 12 | 7.65 | Oleum North
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Employee | Email address | Mobile number | Hourly rate
Ottoline Sparrick | ottoline.sparrick@example.invalid | 202-555-0141 | 30.15
Jory Wetherfell | jory.wetherfell@example.invalid | 202-555-0142 | 28.90
`,
        ],
      },
    ],
  },
  {
    id: "coppergill",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
@3
Coppergill Distillery - fixed plant
|
Asset no | Equipment | Location | Make | Serial no | Install date | Condition
CD-1 | Wash still | Still House | Hammerley | 1201 | 2003-04-14 | Good
CD-1-1 | Wash still blower | Still House | Airdale Fans | 1202 | 2015-09-02 | Good
CD-1-2 | Spirit safe | Still House | Hammerley | 1203 | 2003-04-14 | Moderate
CD-2 | Mash tun conveyor | Mash House | Gristwell | 1310 | 2011-11-21 | Good
`,
          `
Building | Description | Floor
Still House | Copper stills and safe | Ground
Mash House | Milling and mashing | First
Cask Store | Racked warehouse | Ground
`,
          `
Part number | Item | Units | Quantity | Unit price | Warehouse
40-1 | Still door gasket | pcs | 4 | 27.50 | Cage A
40-2 | Conveyor flight | piece | 30 | 4.80 | Cage A
40-3 | Food grade oil | litre | 20 | 9.10 | Oil Shed
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
PM title | Equipment | Recurrence type | Frequency | Next due date
Rouse the yeast tanks | Mash tun conveyor | Fixed | Day | 2026-04-01
Polish spirit safe glass | Spirit safe | Fixed | Monthly | 2026-04-15
Blow down the fan housing | Wash still blower | Floating | Week | 2026-04-03
`,
        ],
      },
      {
        as: "csv crlf",
        sheets: [
          `
Technician name | Email | Labour rate | Team name
Eithne Marlobrook | eithne.marlobrook@example.invalid | 32.20 | Stills
Tavish Underleigh | tavish.underleigh@example.invalid | 30.00 | Mash
`,
        ],
      },
    ],
  },
  {
    id: "drumlinpark",
    files: [
      {
        as: "csv",
        sheets: [
          `
Machine | Machine location | Machine make | Machine model | Serial number | Date installed | Purchase price
Gang mower | Mower Bay | Greensward | GM-7 | 88401 | 2019-03-11 | 18500
Workshop compressor | Tool Room | Pneumel | PC-3 | 88407 | 2016-06-25 | 3900
Leaf vacuum | Mower Bay | Greensward | LV-1 | 88415 | 2021-10-04 | 2750
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Location title | Type | Parent location
Drumlin Park Depot | Building |
Mower Bay | Area | Drumlin Park Depot
Tool Room | Area | Drumlin Park Depot
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Item | Mfr | UOM | Qty | Cost
Mower blade set | Greensward | set | 6 | 54.00
Two-stroke oil | Oleum North | liters | 18 | 8.40
Trimmer line | Greensward | ft | 900 | 0.05
`,
          `
Meter name | Machine name | Unit | Last reading | Reading
Mower engine | Gang mower | HR | 1430 | 1452
Compressor run | Workshop compressor | hour | 9120 | 9177
Mower ground speed | Gang mower | km | 8800 | 8931
`,
        ],
      },
      {
        as: "csv semicolon",
        sheets: [
          `
Full name | Phone number | Labor rate | Department name
Calla Brightwater | 202-555-0151 | 25,50 | Grounds
Emeric Stoddle | 202-555-0152 | 24,75 | Grounds
`,
        ],
      },
    ],
  },
  {
    id: "elverhythe",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Type | Name | Parent | Serial number | Manufacturer | Quantity | Details
Location | Smoke House | Elverhythe Quay | | | |
Location | Ice Room | Elverhythe Quay | | | |
Equipment | Smoke oven actuator | | SA-771 | Fumewright | | Do not open the door until the fire is out.
Equipment | Ice flaker | | IF-102 | Frostel | |
Part | Oven door seal | | | Fumewright | 5 |
Part | Flaker auger | | | Frostel | 1 |
`,
          `
Item name | Unit | Quantity | Unit cost | Supplier name
Beech chips | tons | 3 | 180.00 | Harrow Timber
Ice scoop | EACH | 8 | 11.25 | Frostel Parts
Brine salt | kg | 400 | 0.38 | Tidewell Trading
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Asset | Location | Serial no | Commissioning date | Model year | Owner
Plate heat exchanger | Ice Room | PH-31 | 2017-05-09 | 2016 | Quayside Leasing
Fillet skinner | Smoke House | FS-08 | 2020-02-20 | 2019 | Elverhythe
Crate washer | Ice Room | CW-02 | 2018-08-13 | 2018 | Elverhythe
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Person | Email | Hourly rate | Employee id
Linnet Harkaway | linnet.harkaway@example.invalid | 26.40 | 301
Osric Tullivane | osric.tullivane@example.invalid | 27.95 | 302
`,
        ],
      },
    ],
  },
  {
    id: "fernleigh",
    files: [
      {
        as: "csv bom",
        sheets: [
          `
Room name | Floor | Building | Facility | Department
Boardroom | 3 | East Wing | Fernleigh Clinic | Admin
Imaging Suite | 1 | West Wing | Fernleigh Clinic | Radiology
Server Closet | 2 | East Wing | Fernleigh Clinic | IT
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Asset title | Location | Asset category | Asset status | Manufacturer | Model | Installed on | Warranty end date
Roof chiller | East Wing | HVAC | In service | Coldmark | CX-200 | 2014-07-01 | 2019-07-01
Autoclave | Imaging Suite | Mechanical | Out of service | Sterling Vane | AC-12 | 2018-01-22 | 2023-01-22
Nurse call panel | West Wing | Electrical | In service | Bellhaven | NC-4 | 2012-10-10 | 2015-10-10
Basement chiller | East Wing | HVAC | In service | Coldmark | CX-120 | 2014-07-01 | 2019-07-01
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Part | Part category | Unit | Minimum quantity | Quantity | Price | Vendor
Door closer | Mechanical | unit | 2 | 5 | 38.00 | Pellam Hardware
Ceiling tile | | box | 1 | 3 | 52.00 | Pellam Hardware
Autoclave gasket | Mechanical | piece | 1 | 1 | 61.50 | Sterling Vane
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Contact name | Company | Email address | Phone number
Dorrit Fallowmere | Coldmark Service | dorrit@example.invalid | 202-555-0161
Barnaby Creel | Bellhaven | barnaby@example.invalid | 202-555-0162
`,
          `
Employee name | Position | Email address | Labor rate
Hespera Winmarleigh | Electrician | hespera.winmarleigh@example.invalid | 35.10
Lorcan Ashdyke | Plumber | lorcan.ashdyke@example.invalid | 34.00
`,
        ],
      },
    ],
  },
  {
    id: "granaryrow",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
@2
Equipment list as of last audit | | | | |
Equipment code | Equipment title | Building name | Equipment status | Equipment make | Installation date
G.1 | Grain leg silo | Head House | Running | Bushelcraft | 2001-08-15
G.1.1 | Boot section | Head House | Running | Bushelcraft | 2001-08-15
G.1.1.1 | Tail pulley | Head House | Idle | Bushelcraft | 2009-05-27
G.2 | Evaporative cooling tower | Yard | Running | Mistral & Coe | 2010-03-03
`,
          `
Location | Location number | Area
Head House | 10 | North
Yard | 20 | South
Scale House | 30 | South
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Parts | Make | Units | Qty | Unit cost | Comments
Leg bucket | Bushelcraft | pcs | 150 | 6.40 |
Bucket bolt | Bushelcraft | boxes | 4 | 18.00 | Hold for spring shutdown
Leg belting | Millstone Belt | feet | 80 | 12.75 |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Work order number | Job type | Severity | Equipment | Technician | Actual hours | Date completed
701 | Breakdown | Major | Grain leg silo | Peregrine Holt-Asher | 6 | 2026-01-14
702 | Lubrication | Minor | Tail pulley | Peregrine Holt-Asher | 1 | 2026-01-16
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Technician | Hourly rate | Email
Peregrine Holt-Asher | 28.00 | peregrine@example.invalid
Mirabel Oxenhope | 27.25 | mirabel@example.invalid
`,
        ],
      },
    ],
  },
  {
    id: "harbourlight",
    files: [
      {
        as: "csv",
        sheets: [
          `
Asset number | Asset description | Asset type | Location | Asset manufacturer | Asset serial number | Installed on
HL-100 | Lobby air handling unit | HVAC | Atrium | Ventura Sails | AHU-33 | 2013-02-12
HL-110 | Passenger lift | Mechanical | Atrium | Upwell | PL-09 | 2005-12-05
HL-115 | Passenger lift door gear | Mechanical | Atrium | Upwell | PL-10 | 2005-12-05
HL-120 | Kitchen dishwasher | Plumbing | Galley Kitchen | Sudsworth | KD-71 | 2019-09-19
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Area name | Parent area | Room
Atrium | Harbourlight Hotel |
Galley Kitchen | Harbourlight Hotel | K1
Spa Deck | Harbourlight Hotel | S1
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Item | Item code | Brand | Unit | Quantity | Purchase cost
Lift door shoe | 5510 | Upwell | pair | 6 | 23.00
Rinse aid | 5522 | Sudsworth | gallons | 9 | 14.90
Air filter pad | 5530 | Ventura Sails | each | 24 | 5.35
`,
          `
Meter title | Meter type | Units | Meter reading | Asset
Lift trips | Counter | cycles | 402118 | Passenger lift
Pool water used | Counter | gallons | 99120 |
Kitchen power | Counter | kWh | 77310 |
Pool level | Gauge | inches | 48 |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Employee name | Department | Phone | Labour rate
Isaura Pinnock | Engineering | 202-555-0171 | 31.65
Thackeray Lumm | Engineering | 202-555-0172 | 29.40
`,
        ],
      },
    ],
  },
  {
    id: "inkberry",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Machine number | Machine name | Line | Parent equipment | Machine manufacturer | Year | Install date
1 | Pigment kneader | Line A | | Mortarfield | 1995 | 1995-10-02
2 | Kneader ram vessel | Line A | Pigment kneader | Mortarfield | 1995 | 1995-10-02
3 | Three-roll mill | Line B | | Colourhurst | 2007 | 2007-04-17
4 | Drum tumbler gear reducer | Line B | | Colourhurst | 2012 | 2012-06-29
`,
          `
Production line | Plant name | Supervisor
Line A | Inkberry Works | Gwendolyn Tarn
Line B | Inkberry Works | Gwendolyn Tarn
`,
          `
Full name | First name | Email | Hourly rate
Gwendolyn Tarn | Gwendolyn | gwendolyn.tarn@example.invalid | 40.00
Fitzroy Applegarth | Fitzroy | fitzroy.applegarth@example.invalid | 29.10
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Description | Manufacturer | Unit of measure | Qty | Unit cost | Storeroom
Mill scraper blade | Colourhurst | EACH | 10 | 33.20 | Ink Cage
Solvent | Volatine | litres | 60 | 2.95 | Flammables
Cotton rag bale | | kg | 25 | 1.80 | Ink Cage
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Name | Frequency | Priority | Primary worker | Start date
Wipe rolls | Daily | Low | Fitzroy Applegarth | 2026-01-05
Check guards | Weekly | High | Fitzroy Applegarth | 2026-01-05
Change gear oil | Annually | Medium | | 2026-06-01
`,
        ],
      },
    ],
  },
  {
    id: "juniperhall",
    files: [
      {
        as: "csv",
        sheets: [
          `
Equipment | Equipment tag | Functional location | Brand | Model no | Serial no. | Date installed | Replacement cost
Buried piping section 4 | JH-P4 | Boiler House | Flangeway | S40 | N/A | 1988-01-01 | 9000
Linen folder | JH-L1 | Laundry | Pressley | LF-22 | 65001 | 2016-11-30 | 24000
Tumble dryer | JH-L2 | Laundry | Pressley | TD-75 | 65002 | 2016-11-30 | 11500
`,
        ],
      },
      {
        as: "csv semicolon",
        sheets: [
          `
Building name | Address | Owner name
Boiler House | 1 Juniper Walk | Juniper Trust
Laundry | 1 Juniper Walk | Juniper Trust
Gatehouse | 3 Juniper Walk | Juniper Trust
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part no | Part title | Units | Quantity | Min | Unit cost
J-1 | Dryer belt | each | 7 | 2 | 16.45
J-2 | Lint screen | each | 3 | 1 | 22.10
J-3 | Pipe lagging | metre | 45 | 10 | 6.05
`,
          `
Kind | Title | Location | Installed on | Email
Asset | Garment steamer | Laundry | 2022-03-08 |
Asset | Laundry roller door | Laundry | 2020-07-16 |
Person | Philippa Goswick | | | philippa.goswick@example.invalid
Person | Ambrose Kettlewell | | | ambrose.kettlewell@example.invalid
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Title | Work type | Urgency | Requester name | Date created | Status
Dryer trips breaker | Electrical | Urgent | Philippa Goswick | 2026-02-02 | In progress
Steam leak at folder | Mechanical | High | Philippa Goswick | 2026-02-04 | Waiting for parts
`,
        ],
      },
    ],
  },
  {
    id: "knollgate",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
@4
|
KNOLLGATE CONCRETE
|
Asset tag | Asset name | Area name | Year | Serial | Make | Commissioning date
KC 10 | Batch plant | Batching | 2006 | 4001 | Aggrecon | 2006-05-12
KC 10 01 | Twin mixer | Batching | 2006 | 4002 | Aggrecon | 2006-05-12
KC 10 02 | Weigh bin | Batching | 2006 | 4003 | Aggrecon | 2006-05-12
KC 20 | Block splitter | Block Yard | 2015 | 4110 | Cleavewell | 2015-02-24
`,
          `
Area | Site name | Description
Batching | Knollgate | Mixing tower and sand heaps
Block Yard | Knollgate | Curing and splitting
Truck Wash | Knollgate | Settling pit
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Item name | Manufacturer | UOM | Quantity | Unit price | Warranty
Paddle tip | Aggrecon | each | 16 | 48.00 | 6 months
Release agent | Volatine | gallon | 55 | 6.20 |
Wear plate bolt | Cleavewell | box | 3 | 29.99 |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Meter | Unit | Last reading | Notes
Mixer hours | hours | 15220 |
Batches poured | units | 60418 |
Tower wind | km | 12 | Speed over the hour, so it goes up and down
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Employee | Crew name | Labor rate | Phone number
Rosalind Thackwray | Batching | 27.70 | 202-555-0181
Declan Umberfield | Block Yard | 26.15 | 202-555-0182
`,
        ],
      },
    ],
  },
  {
    id: "larchmount",
    files: [
      {
        as: "csv",
        sheets: [
          `
Name | Asset code | Location | Serial number | Vendor name | Installation date | Useful life
Reactor agitator | LM-R1 | Reaction Bay | RA-6001 | Chemtrellis | 2012-01-31 | 20
Drum heater | LM-H1 | Reaction Bay | DH-6002 | Chemtrellis | 2018-05-15 | 12
Fume scrubber | LM-S1 | Tank Farm | FS-6003 | Chemtrellis | 2012-01-31 | 25
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Location name | Location code | Type | Comments
Reaction Bay | RB | Area | Respirator area. No entry without a permit.
Tank Farm | TF | Area |
Control Room | CR | Area |
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part | Unit | Quantity | Unit cost | Total cost | Supplier
Mechanical seal kit | kit | 2 | 410.00 | 820.00 | Chemtrellis
Scrubber media | tonne | 1 | 1350.00 | 1350.00 | Lumen & Pike
Drum bung | pcs | 90 | 0.65 | 58.50 | Lumen & Pike
`,
          `
Technician name | Technician | Email address | Hourly rate
Severin Oakhanger | Senior | severin.oakhanger@example.invalid | 41.25
Petra Quillfeather | Junior | petra.quillfeather@example.invalid | 28.80
`,
          `
PM name | Asset | Frequency | Recurrence type | Estimated hours
Inspect agitator coupling | Reactor agitator | Weekly | Floating | 1
Test drum heater cut-out | Drum heater | Biweekly | Calendar | 0.5
`,
        ],
      },
    ],
  },
  {
    id: "mossbank",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Record kind | Name | Location | Make | Unit | Quantity | Instructions
Asset | Peat bagger | Bagging Line | Turfwright | | | Lock out the bagger, then tag it.
Asset | Bale wrapper | Bagging Line | Turfwright | | |
Part | Wrapper film | | Polystrand | rolls | 11 |
Part | Knife insert | | Turfwright | each | 40 |
`,
          `
Zone | Building | Site
Bagging Line | Shed 1 | Mossbank
Drying Floor | Shed 2 | Mossbank
Weighbridge | | Mossbank
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Asset name | Parent asset | Location | Model number | Serial no | Installed on
Main electrical panel | | Drying Floor | EP-400 | 90110 | 2004-09-09
Peat dryer | | Drying Floor | PD-3 | 90120 | 2011-04-06
Dryer burner train | Peat dryer | Drying Floor | BT-1 | 90121 | 2011-04-06
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Person | Phone number | Email | Labour rate | Position
Cosima Dunthorne | 202-555-0191 | cosima.dunthorne@example.invalid | 25.05 | Operator
Alaric Pennyfold | 202-555-0192 | alaric.pennyfold@example.invalid | 33.60 | Electrician
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Vendor name | Contact name | Email | Address
Turfwright Service | Leopold Stannick | leopold@example.invalid | 40 Fen Road
Polystrand | Verity Arncliffe | verity@example.invalid | 7 Mill Bank
`,
        ],
      },
    ],
  },
];
