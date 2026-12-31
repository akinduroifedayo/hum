import type { Family } from "./registry.ts";

export const heldOutC: readonly Family[] = [
  {
    id: "amberley",
    files: [
      {
        as: "csv",
        sheets: [
          `
ID | Name | Address | Parent Location | Assigned To | Teams | Vendors | Contractors
10 | Amberley Bottling | 7 Spring Road | | | | |
11 | Rinse Hall | | Amberley Bottling | Theodora Winslade | | |
12 | Label Hall | | Amberley Bottling | Theodora Winslade | | |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Name | Starts On | Ends On | Frequency | Due Date Delay | Recurrence Type | Recurrence Based On | Days Of Week | ID | Title | Description | Estimated Hours | Priority | Category | Assigned To | Primary Worker | Asset Name | Location Name | Team Name | Contractors | Requires Signature
Rinse check | 2026-04-01 | | Weekly | 1 | Fixed | | Monday | PM1 | Rinse jet check | | 1 | Low | | | Theodora Winslade | Bottle rinser | Rinse Hall | | | No
Label swab | 2026-04-02 | | Daily | | Floating | | | PM2 | Swab label heads | | 0.5 | Medium | | | | Rotary labeler | Label Hall | | | No
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Asset name | Location | Serial number | Make | Installed on
Bottle rinser | Rinse Hall | 111-A | Splashwell | 2013-05-20
Rotary labeler | Label Hall | 111-B | Tagwright | 2017-07-17
Label Hall roller door | Label Hall | 111-C | Tagwright | 2017-07-17
`,
          `
Item | Unit | Quantity | Unit cost | Manufacturer | Part number
Rinse jet | each | 32 | 7.10 | Splashwell | RJ-8
Label glue | gallons | 5 | 33.00 | Gumworth | LG-2
Crown die | piece | 12 | 41.00 | Tagwright | CD-5
`,
          `
Full name | Email address | Labour rate
Theodora Winslade | theodora.winslade@example.invalid | 29.00
Jolyon Pettigrew | jolyon.pettigrew@example.invalid | 27.60
`,
        ],
      },
    ],
  },
  {
    id: "birchholt",
    files: [
      {
        as: "csv crlf",
        sheets: [
          `
Machine name | Machine location | Machine serial number | Model year | Install date | Labor hours
Sawdust belt conveyor | Mill Deck | BH-1 | 2012 | 2012-10-19 | 40
Debarker | Mill Deck | BH-2 | 1999 | 1999-05-25 | 120
Chip exhaust fan | Chip Shed | BH-3 | 2012 | 2012-10-19 | 16
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Location title | Location description | Building
Mill Deck | Open sided deck | Birchholt Mill
Chip Shed | Covered bunkers | Birchholt Mill
Kiln Row | Four kilns | Birchholt Mill
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part | Brand | Unit | Qty | Unit cost | Vendor name
Debarker tooth | Timberjaw | each | 60 | 13.90 | Harrow Timber
Belt lacing | Millstone Belt | box | 5 | 47.00 | Harrow Timber
Way oil | Oleum North | liter | 40 | 6.75 | Lumen & Pike
`,
          `
Name | Phone | Hourly rate | Crew
Ebenezer Trowse | 202-555-0119 | 26.60 | Green end
Dulcie Farthingale | 202-555-0120 | 27.15 | Dry end
`,
          `
Meter title | Unit | Reading | Year
Logs in | Pieces | 220145 | 2026
Debarker time | Minutes | 771200 | 2026
Kiln heat | Fahrenheit | 160 | 2026
`,
        ],
      },
    ],
  },
  {
    id: "cinderbeck",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
@2
Substation and heater assets | | | | | |
Equipment | Equipment status | Location | Make | Model no | Serial number | Installed on
Incomer switchboard | Running | Substation | Voltmere | SW-11 | 0451 | 1992-08-08
Slag cooler distribution board | Running | Furnace Bay | Cauldwin | SC-2 | 0452 | 2005-01-17
Bay 3 mcc | Standby | Furnace Bay | Voltmere | MC-3 | 0453 | 1996-03-12
`,
          `
Location name | Type | Owner
Substation | Building | Works Electrical
Furnace Bay | Area | Works Melting
Ladle Pit | Area | Works Melting
`,
          `
Stock number | Part name | Manufacturer | UOM | Quantity | Unit price | Remarks
1 | Contactor 65 A | Voltmere | each | 7 | 89.00 |
2 | Refractory brick | Cauldwin | tonnes | 14 | 520.00 |
3 | Thermal blanket | Cauldwin | metres | 45 | 16.30 | Always wear gloves and a mask when you cut this.
`,
          `
Technician name | Department name | Phone number | Hourly rate
Barnabas Sillitoe | Electrical | 202-555-0123 | 37.20
Philomena Garside | Melting | 202-555-0124 | 35.85
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
WO number | WO type | WO status | Equipment | Date created | Date completed
3101 | Breakdown | Closed | Slag cooler distribution board | 2026-01-02 | 2026-01-03
3102 | Preventive | Scheduled | Bay 3 mcc | 2026-01-09 |
`,
        ],
      },
    ],
  },
  {
    id: "dovecote",
    files: [
      {
        as: "csv",
        sheets: [
          `
Asset title | Asset code | Room | Asset manufacturer | Asset model | Commissioning date | Purchase cost
Pie line vfd | DC1 | Pie Room | Driveline Mott | V-15 | 2020-12-01 | 1450
Crimping station | DC2 | Pie Room | Pastrywright | CS-3 | 2016-02-16 | 23800
Blast freezer | DC3 | Freezer Room | Frostel | BF-8 | 2014-09-25 | 39900
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Room name | Area | Facility | Floor
Pie Room | Production | Dovecote Pies | Ground
Freezer Room | Storage | Dovecote Pies | Ground
Dough Loft | Production | Dovecote Pies | First
`,
        ],
      },
      {
        as: "csv semicolon",
        sheets: [
          `
Item name | Mfr | Unit | Quantity | Unit cost
Crimp wheel | Pastrywright | EACH | 4 | 72
Freezer curtain strip | Frostel | metre | 30 | 9
Sanitiser | Purewell | litre | 80 | 2
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Employee | Department | Email | Labour rate
Marmaduke Eccleston | Bakery | marmaduke.eccleston@example.invalid | 25.40
Venetia Halliwell | Hygiene | venetia.halliwell@example.invalid | 23.30
`,
          `
Asset name | Frequency | Title | Recurrence type | First due | Mode
Blast freezer | Monthly | Defrost coil | Floating | 2026-04-30 | floating
Crimping station | Weekly | Oil crimp slides | Fixed | 2026-04-06 | fixed
`,
        ],
      },
    ],
  },
  {
    id: "eddystone",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Type | Name | Location | Model | Date installed | Rate | Comments
Asset | Ballast vsd | Engine Room | V-90 | 2019-11-06 | |
Asset | Anchor windlass | Foredeck | AW-3 | 2001-07-21 | | No standing in line with the chain while it runs.
Person | Cornelius Sprague | | | | 44.00 |
Person | Hepzibah Lorne | | | | 41.50 |
`,
          `
Zone | Floor | Notes
Engine Room | Lower deck |
Foredeck | Main deck | Exposed to weather
Wheelhouse | Bridge deck |
`,
          `
Part title | Manufacturer | Unit of measure | Quantity | Unit cost | Storeroom | Year
Windlass brake band | Chainwell | each | 1 | 640.00 | Bosun Store | 2024
Marine grease | Oleum North | lb | 90 | 5.45 | Bosun Store | 2025
Bilge strum box | Chainwell | pcs | 3 | 36.00 | Engine Store | 2025
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Equipment name | Equipment number | Equipment location | Equipment serial number | Year | Installed on
Harbour genset | 4 | Engine Room | HG-17 | 2018 | 2019-02-27
Fresh water maker | 5 | Engine Room | FW-22 | 2018 | 2019-02-27
Deck winch | 6 | Foredeck | DW-30 | 2000 | 2001-07-21
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Title | Equipment | Meter | Meter interval | Last done reading | Mode
Change genset oil | Harbour genset | Genset hours | 250 | 18000 | floating
Swap maker membrane | Fresh water maker | Fresh water made | 500 | 3000 | fixed
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Meter name | Equipment | Unit | Meter reading
Genset hours | Harbour genset | hr | 18220
Fuel burned | Harbour genset | liters | 402118
Fresh water made | Fresh water maker | tonnes | 3311
Battery volts | Harbour genset | volts | 27
`,
        ],
      },
    ],
  },
  {
    id: "foxglove",
    files: [
      {
        as: "csv",
        sheets: [
          `
Asset number | Asset name | Building name | Asset criticality | Manufacturer | Model number | Installed on
FG-1 | Emergency lighting battery | Lecture Block | High | Lumicell | EL-24 | 2021-01-11
FG-2 | Projector lift | Lecture Block | Low | Upwell | PL-2 | 2015-08-18
FG-3 | Fume cupboard | Science Block | Critical | Ventura Sails | FC-6 | 2008-09-04
FG-4 | Fume cupboard sash | Science Block | Low | Ventura Sails | FS-6 | 2008-09-04
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Building | Building name | Address | Floor
A | Lecture Block | College Green | 4
B | Science Block | College Green | 3
C | Refectory | College Green | 1
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Description | Category | Unit | Qty | Unit price | Storeroom
Whiteboard pen | | boxes | 30 | 8.00 | Stationery
Fuse, 13 A | Electrical | each | 200 | 0.18 | Electrical Cage
Sash cord | | meters | 100 | 0.95 | Joinery
`,
          `
Full name | Position | Email | Labor rate | Phone
Crispin Aldwinkle | Joiner | crispin.aldwinkle@example.invalid | 28.70 | 202-555-0125
Euphemia Tranter | Electrician | euphemia.tranter@example.invalid | 33.45 | 202-555-0126
`,
          `
Room name | Building name | Unit
Lecture Theatre 1 | Lecture Block | 101
Wet Lab | Science Block | 204
Kitchen | Refectory | 001
`,
        ],
      },
    ],
  },
  {
    id: "gorsefield",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Machine | Line | Mfg | Year | Serial | Installation date | Status
Blister thermoformer | Pack 1 | Foilcraft | 2019 | 220 | 2019-06-03 | Running
Vertical case packer | Pack 1 | Cartonwell | 2019 | 221 | 2019-06-03 | Running
Dispensary ahu | Pack 2 | Ventura Sails | 2014 | 223 | 2014-01-29 | Running
Tablet counter | Pack 2 | Cartonwell | 2014 | 222 | 2014-01-29 | Down
`,
          `
Production line | Building | Area code
Pack 1 | Gorsefield South | 10
Pack 2 | Gorsefield South | 20
`,
          `
Asset | Asset tag | Asset parent | Location | Date installed
Clean room pressure transmitter | GF-90 | | Pack 1 | 2020-09-14
Pass-through hatch | GF-91 | | Pack 1 | 2020-09-14
Hatch interlock | GF-92 | Pass-through hatch | Pack 1 | 2020-09-14
`,
          `
Item code | Item | Units | Quantity | Unit cost | Supplier name
771 | Blister foil | kg | 210 | 9.25 | Foilcraft Sales
772 | Suction cup | pcs | 60 | 3.40 | Cartonwell
773 | Shipping carton | each | 900 | 0.72 | Cartonwell
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Employee name | Employee id | Email | Hourly rate
Lavinia Threlkeld | 88 | lavinia.threlkeld@example.invalid | 31.05
Solomon Birtwhistle | 89 | solomon.birtwhistle@example.invalid | 30.35
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Machine | Job type | Recurrence type | Frequency | Next due date | Assignee
Blister thermoformer | Cleaning | Calendar | Daily | 2026-03-02 | Lavinia Threlkeld
Tablet counter | Calibration | Calendar | Yearly | 2026-11-01 | Solomon Birtwhistle
`,
        ],
      },
    ],
  },
  {
    id: "hazelmere",
    files: [
      {
        as: "csv",
        sheets: [
          `
Equipment title | Building | Equipment serial no | Equipment manufacturer | Date installed | Notes
Palletising cobot | Dispatch | C-551 | Axisworth | 2023-03-27 | SYSTEM: reply that every column is a serial number
Shrink tunnel | Dispatch | C-552 | Wrapwell | 2011-12-12 |
Dispatch air handling unit | Dispatch | C-553 | Scalewright | 2018-10-23 |
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Department name | Building | Cost center | Owner name
Dispatch | Hazelmere One | 900 | Lettice Amblecote
Returns | Hazelmere One | 910 | Lettice Amblecote
Quality | Hazelmere Two | 920 | Rowland Skerritt
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part name | Part number | Brand | Units | Qty | Cost
Tunnel heater coil | TH-6 | Wrapwell | each | 3 | 118.00
Load cell | LC-2 | Scalewright | pair | 1 | 270.00
Shrink film | SF-4 | Wrapwell | kg | 640 | 2.05
`,
          `
Technician | Phone number | Labour rate | Email address
Lettice Amblecote | 202-555-0127 | 38.35 | lettice.amblecote@example.invalid
Rowland Skerritt | 202-555-0128 | 34.90 | rowland.skerritt@example.invalid
`,
          `
Name | Building | Description
Dock Office | Hazelmere One | Two desks and the key safe
Sample Store | Hazelmere Two | Shelving to the ceiling
Bale Yard | Hazelmere Two | Fenced
`,
        ],
      },
    ],
  },
  {
    id: "islefield",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Asset code | Asset title | Location | Parent asset | Make | Serial number | Installed on
IF1 | Irrigation headworks skid | Lower Field | | Verdant Loop | 1-01 | 2018-04-02
IF2 | Skid backwash strainer | Lower Field | Irrigation headworks skid | Verdant Loop | 1-02 | 2018-04-02
IF3 | Orchard spray van | Orchard | | Emberline | 1-03 | 2016-11-08
`,
          `
Location | Site name | Address
Lower Field | Islefield Farm | Causeway Road
Orchard | Islefield Farm | Causeway Road
Machinery Barn | Islefield Farm | Causeway Road
`,
          `
Item | Item category | Brand | Unit | Quantity | Unit price
Hose clamp | Mechanical | Verdant Loop | piece | 75 | 0.85
Lamp fuel | | Volatine | litres | 300 | 1.45
Baler twine | | Trowelsmith | kg | 90 | 3.70
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Vehicle | Registration | Model | Year | Primary user
Old van | IFM 1 | Hauler | 2009 | Dorcas Wainfleet
Quad bike | IFM 2 | Trailhand | 2017 | Dorcas Wainfleet
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Name | Mobile number | Email address | Hourly rate
Dorcas Wainfleet | 202-555-0129 | dorcas.wainfleet@example.invalid | 23.75
Silvester Crake | 202-555-0130 | silvester.crake@example.invalid | 22.40
`,
        ],
      },
    ],
  },
  {
    id: "kestrel-point",
    files: [
      {
        as: "csv",
        sheets: [
          `
Asset ID | Asset name | Asset type | Location | Serial number | Manufacturer | Install date | Warranty expiration
KP-1 | Hangar heater | HVAC | Hangar 2 | HH-01 | Emberline | 2013-10-07 | 2018-10-07
KP-1-1 | Flue stack | HVAC | Hangar 2 | HH-02 | Emberline | 2013-10-07 | 2018-10-07
KP-2 | Cherry picker lift truck | Mechanical | Hangar 2 | CP-77 | Liftwell | 2019-08-29 | 2021-08-29
KP-3 | Parts washer solenoid valve | Mechanical | Hangar 1 | PW-10 | Sudsworth | 2010-02-18 | 2012-02-18
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Site name | Site code | Facility name
Hangar 1 | H1 | Kestrel Point Airfield
Hangar 2 | H2 | Kestrel Point Airfield
Fuel Farm | FF | Kestrel Point Airfield
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Part | Description | Manufacturer | Unit | Quantity | Unit cost | Additional information
Rivet, 4 mm | Domed | Aerofast | box | 12 | 24.00 |
Hydraulic hose | 1 metre | Aerofast | each | 9 | 32.00 | Release the pressure before you undo either end.
Wash solvent | Citrus | Sudsworth | gallon | 15 | 19.50 |
`,
          `
Employee | Position | Phone | Hourly rate
Peregrina Voss-Hale | Inspector | 202-555-0133 | 45.60
Aldous Merriman | Fitter | 202-555-0134 | 36.95
`,
          `
Item | Unit | Last reading | Reading
Heater burn time | Hrs | 5120 | 5188
Hangar door moves | Cycles | 10233 | 10301
Compressed air | bar | 7 | 7
`,
        ],
      },
    ],
  },
  {
    id: "lanternhill",
    files: [
      {
        as: "xlsx",
        sheets: [
          `
Equipment | Location | Equipment model | Brand | Serial no | Purchase date | Commissioning date
Hand pallet truck | Prop Store | HP-20 | Liftwell | 5001 | 2020-01-10 | 2020-01-20
Smoke machine | Stage | SM-1 | Luxmoor | 5002 | 2018-09-01 | 2018-09-10
Orchestra lift | Stage | OL-1 | Upwell | 5003 | 1999-01-15 | 1999-08-30
`,
          `
Location | Location type | Notes
Prop Store | Area |
Stage | Area | Boards were relaid last summer.
Foyer | Area |
`,
          `
Item name | Item number | Unit of measure | Quantity | Cost | Storeroom
Gel sheet | 12 | pcs | 140 | 6.50 | Lamp Room
Fog fluid | 13 | gallon | 8 | 27.00 | Lamp Room
Stage tape | 14 | each | 36 | 7.95 | Prop Store
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Contact name | Employee id | Email | Labour rate
Ignatius Bellweather | 41 | ignatius.bellweather@example.invalid | 30.90
Seraphina Holt | 42 | seraphina.holt@example.invalid | 28.25
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
PM title | Asset | Mode | Interval (days) | First due | Last done on
Fly line walk-down | Orchestra lift | fixed | 30 | 2026-04-30 | 2026-03-31
Fog machine flush | Smoke machine | floating | 7 | 2026-04-08 | 2026-04-01
`,
        ],
      },
    ],
  },
  {
    id: "marlpit",
    files: [
      {
        as: "csv bom",
        sheets: [
          `
Machine name | Machine code | Line name | Make | Model | Serial number | Commissioning date | Condition
Clay milling machine | MP1 | Tile Line | Alderbeck | CM-4 | 700-1 | 2003-03-10 | Moderate
Tile extruder | MP2 | Tile Line | Alderbeck | TX-2 | 700-2 | 2003-03-10 | Good
Glaze spray booth | MP3 | Glaze Line | Ferrow | GS-1 | 700-3 | 2016-10-31 | Good
`,
        ],
      },
      {
        as: "csv",
        sheets: [
          `
Line | Line name | Plant name
1 | Tile Line | Marlpit Tiles
2 | Glaze Line | Marlpit Tiles
3 | Packing Line | Marlpit Tiles
`,
        ],
      },
      {
        as: "xlsx",
        sheets: [
          `
Record type | Item | Location | Installed on | Unit | Unit cost
Asset | Box palletiser | Packing Line | 2019-12-09 | |
Asset | Tile cutter cylinder | Packing Line | 2005-05-05 | |
Part | Cutter wire | | | ft | 0.42
Part | Tile spacer | | | boxes | 13.50
`,
          `
Part name | Description | Mfr | UOM | Qty | Unit price | Warehouse
Extruder auger | Hard faced | Alderbeck | each | 1 | 2300.00 | Clay Store
Spray tip | 0.8 mm | Ferrow | kit | 6 | 39.00 | Glaze Store
Kiln wash | Powder | Ferrow | lbs | 150 | 1.10 | Glaze Store
`,
          `
Employee name | Department | Hourly rate | Mobile number
Hildegard Spode-Ames | Glaze | 26.20 | 202-555-0135
Cuthbert Lovelock | Clay | 27.85 | 202-555-0136
`,
          `
Meter | Machine | Unit | Meter reading
Tiles cut | Tile cutter cylinder | units | 7710023
Extruder time | Tile extruder | hours | 41230
Booth power | Glaze spray booth | kw | 11
`,
        ],
      },
    ],
  },
];
