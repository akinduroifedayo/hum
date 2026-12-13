# Hum: Starter Asset Types (34 types)

**Status:** Proposed by the design lead; approved by the product lead on 2026-12-02 with two changes: no starter field is required, and units follow the organisation's choice of US or metric.

This document specifies the starter data for the 34 built-in asset types listed in `specs/hum-v1.md` Foundation rule 2, following Foundation rule 12 and Assets rules 4 and 5.

## Rules

- **Standard fields every asset has (not listed below, cannot be removed):** `Name`, `Code`, `Location`, `Parent asset`, `Asset state`, `Criticality`, `Make`, `Model`, `Serial number`, and `Installed` date.
- **Extra fields below** are added on top of those standard fields per starter type. A company-level `Manager` or `Admin` can add, rename, reorder or remove extra fields on any starter type, and can edit its default criticality answers. Starter types can never be archived or deleted.
- **Default criticality answers** are scored `1` to `5` for `Safety`, `Production`, `Quality`, and `Repair cost` (`S / P / Q / R`). The highest single answer sets the level (`5 = A`, `4 = B`, `3 = C`, `1–2 = D`) — never a sum. Per Foundation rule 4, default answers apply only to a new asset that has no parent asset; child assets start from their parent's answers.
- **No starter field is required.** A company-level Manager or Admin can make any field required later. This keeps imports and adding an asset from a flag from failing on missing values.
- **Choice options:** Every starter `Choice` field ships with the short, plant-plain options listed under [Choice field options](#choice-field-options-21-fields) below. A company-level `Manager` or `Admin` can add, rename, reorder or remove options later. Renaming an option updates assets that use it; removing one keeps the value already saved on assets, shown as no longer offered.
- **Units: US or metric.** The organisation picks US or metric units at first run (default `US`; Foundation rule 12). Starter types are created in that system using the pairs below; each field's unit can be changed later. Hum does not convert stored values.

| Metric | US |
|---|---|
| mm | in |
| m | ft |
| m/s | ft/min |
| m² | ft² |
| L | gal |
| L/min | gpm |
| m³/min, m³/h | cfm |
| bar | psi |
| Pa | inH₂O |
| °C | °F |
| kg | lb |
| kg/h | lb/h |
| t | ton (US) |
| kW (motor, drive, mixer power) | hp |
| DN | NPS (in) |

Units with no pair stay as they are (V, A, kVA, RPM, %, µm, min, cal/cm², packs/min); kW for duty, capacity and heat rejection stays kW.
- **Out of scope in M1:** default PMs (milestone 3; the approved list is under [Default PMs](#default-pms) below) and spare parts lists (milestone 4).

## Starter library (34 types)

| # | Asset type | Group | Default criticality (`S / P / Q / R` → Level) | Extra fields (`Field` · `Type` · `Unit`) |
|---|---|---|---|---|
| 01 | `Motor` | Rotating & drive | `3 / 4 / 2 / 3` → `Crit B` | Rated power (`Number`, `kW`); Voltage (`Number`, `V`); Speed (`Number`, `RPM`); Frame size (`Text`) |
| 02 | `Pump` | Rotating & drive | `3 / 4 / 3 / 3` → `Crit B` | Flow rate (`Number`, `L/min`); Head (`Number`, `m`); Seal type (`Choice`); Fluid (`Text`) |
| 03 | `Gearbox` | Rotating & drive | `2 / 4 / 2 / 3` → `Crit B` | Gear ratio (`Text`); Oil grade (`Text`); Oil capacity (`Number`, `L`) |
| 04 | `Conveyor` | Material handling & mobile | `3 / 4 / 2 / 3` → `Crit B` | Belt width (`Number`, `mm`); Length (`Number`, `m`); Belt speed (`Number`, `m/s`); Drive power (`Number`, `kW`) |
| 05 | `Compressor` | Fluid & thermal | `4 / 5 / 3 / 4` → `Crit A` | Discharge pressure (`Number`, `bar`); Capacity (`Number`, `m³/min`); Drive power (`Number`, `kW`); Oil type (`Text`) |
| 06 | `Fan or blower` | Fluid & thermal | `2 / 3 / 2 / 2` → `Crit C` | Airflow (`Number`, `m³/h`); Static pressure (`Number`, `Pa`); Drive type (`Choice`) |
| 07 | `Valve` | Fluid & thermal | `3 / 3 / 3 / 2` → `Crit C` | Valve type (`Choice`); Nominal size (`Number`, `DN`); Pressure rating (`Number`, `bar`) |
| 08 | `Actuator` | Fluid & thermal | `3 / 3 / 3 / 2` → `Crit C` | Actuation (`Choice`); Fail position (`Choice`); Supply pressure (`Number`, `bar`) |
| 09 | `Heat exchanger` | Fluid & thermal | `3 / 4 / 4 / 4` → `Crit B` | Design (`Choice`); Duty (`Number`, `kW`); Max pressure (`Number`, `bar`); Max temperature (`Number`, `°C`) |
| 10 | `Boiler` | Fluid & thermal | `5 / 5 / 3 / 5` → `Crit A` | Fuel (`Choice`); Steam capacity (`Number`, `kg/h`); Working pressure (`Number`, `bar`); Inspection due (`Date`) |
| 11 | `Chiller` | Fluid & thermal | `3 / 5 / 4 / 4` → `Crit A` | Cooling capacity (`Number`, `kW`); Refrigerant (`Text`); Charge weight (`Number`, `kg`); Glycol % (`Number`, `%`) |
| 12 | `Cooling tower` | Fluid & thermal | `4 / 4 / 3 / 4` → `Crit B` | Heat rejection (`Number`, `kW`); Water flow (`Number`, `L/min`); Cells (`Number`) |
| 13 | `Air handling unit` | Fluid & thermal | `3 / 3 / 4 / 3` → `Crit B` | Supply airflow (`Number`, `m³/h`); Filter grade (`Text`); Zone served (`Text`) |
| 14 | `Tank or vessel` | Fluid & thermal | `4 / 4 / 4 / 4` → `Crit B` | Capacity (`Number`, `L`); Material (`Choice`); Contents (`Text`); Design pressure (`Number`, `bar`) |
| 15 | `Piping section` | Fluid & thermal | `3 / 3 / 3 / 3` → `Crit C` | Material (`Choice`); Nominal size (`Number`, `DN`); Service (`Text`); Design pressure (`Number`, `bar`); Insulated (`Yes / No`) |
| 16 | `Filter` | Fluid & thermal | `2 / 3 / 4 / 2` → `Crit B` | Micron rating (`Number`, `µm`); Element code (`Text`); Max differential (`Number`, `bar`) |
| 17 | `Mixer or agitator` | Process & production | `3 / 4 / 4 / 3` → `Crit B` | Power (`Number`, `kW`); Shaft speed (`Number`, `RPM`); Impeller type (`Choice`) |
| 18 | `Electrical panel` | Electrical & controls | `5 / 4 / 2 / 4` → `Crit A` | Voltage (`Number`, `V`); Rated current (`Number`, `A`); Arc flash cal (`Number`, `cal/cm²`) |
| 19 | `Transformer` | Electrical & controls | `5 / 5 / 2 / 5` → `Crit A` | Rating (`Number`, `kVA`); Primary / secondary (`Text`); Cooling type (`Choice`) |
| 20 | `Variable speed drive` | Electrical & controls | `3 / 4 / 2 / 3` → `Crit B` | Rated power (`Number`, `kW`); Input voltage (`Number`, `V`); Firmware (`Text`) |
| 21 | `Generator` | Electrical & controls | `4 / 5 / 2 / 5` → `Crit A` | Standby rating (`Number`, `kVA`); Fuel type (`Choice`); Tank capacity (`Number`, `L`); Transfer switch (`Text`) |
| 22 | `UPS or battery system` | Electrical & controls | `3 / 4 / 3 / 3` → `Crit B` | Rating (`Number`, `kVA`); Runtime at load (`Number`, `min`); Battery replaced (`Date`) |
| 23 | `Sensor or instrument` | Electrical & controls | `3 / 3 / 4 / 2` → `Crit B` | Measured variable (`Choice`); Range (`Text`); Output signal (`Choice`); Calibration due (`Date`) |
| 24 | `Control system (PLC)` | Electrical & controls | `4 / 5 / 4 / 4` → `Crit A` | CPU family (`Text`); Firmware (`Text`); IP address (`Text`) |
| 25 | `Robot` | Process & production | `5 / 5 / 4 / 5` → `Crit A` | Payload (`Number`, `kg`); Reach (`Number`, `mm`); Axes (`Number`); Controller (`Text`) |
| 26 | `Machine tool` | Process & production | `4 / 4 / 4 / 4` → `Crit B` | Spindle speed (`Number`, `RPM`); Axes (`Number`); Coolant type (`Text`) |
| 27 | `Press` | Process & production | `5 / 4 / 3 / 4` → `Crit A` | Capacity (`Number`, `t`); Stroke (`Number`, `mm`); Drive type (`Choice`) |
| 28 | `Packaging machine` | Process & production | `3 / 5 / 4 / 4` → `Crit A` | Line speed (`Number`, `packs/min`); Format range (`Text`); Air supply (`Number`, `bar`); Washdown rated (`Yes / No`) |
| 29 | `Crane or hoist` | Material handling & mobile | `5 / 3 / 2 / 4` → `Crit A` | Safe working load (`Number`, `t`); Span (`Number`, `m`); Lift height (`Number`, `m`); Load test due (`Date`) |
| 30 | `Forklift` | Material handling & mobile | `4 / 3 / 2 / 3` → `Crit B` | Power source (`Choice`); Capacity (`Number`, `kg`); Max lift height (`Number`, `m`); Tyre type (`Choice`) |
| 31 | `Vehicle` | Material handling & mobile | `4 / 2 / 1 / 3` → `Crit B` | Registration (`Text`); VIN (`Text`); Fuel type (`Choice`); Gross weight (`Number`, `kg`); Inspection due (`Date`) |
| 32 | `Dock door or leveller` | Material handling & mobile | `4 / 3 / 2 / 3` → `Crit B` | Bay number (`Text`); Door type (`Choice`); Leveller capacity (`Number`, `t`) |
| 33 | `Fire protection system` | Safety & building | `5 / 3 / 2 / 4` → `Crit A` | System type (`Choice`); Zone covered (`Text`); Next inspection (`Date`) |
| 34 | `Building or roof` | Safety & building | `3 / 3 / 3 / 4` → `Crit B` | Structure type (`Choice`); Floor area (`Number`, `m²`); Roof material (`Text`); Drainage zone (`Text`); Last survey (`Date`) |

## Choice field options (21 fields)

| # | Asset type | Field | Starter options (every list ends with Other) |
|---|---|---|---|
| 02 | `Pump` | `Seal type` | `Mechanical`, `Packing`, `Magnetic drive`, `Diaphragm`, `Other` |
| 06 | `Fan or blower` | `Drive type` | `Direct drive`, `Belt drive`, `Gear drive`, `Other` |
| 07 | `Valve` | `Valve type` | `Ball`, `Butterfly`, `Gate`, `Globe`, `Check`, `Diaphragm`, `Relief`, `Control`, `Other` |
| 08 | `Actuator` | `Actuation` | `Pneumatic`, `Electric`, `Hydraulic`, `Manual`, `Other` |
| 08 | `Actuator` | `Fail position` | `Fail closed`, `Fail open`, `Fail in place`, `Other` |
| 09 | `Heat exchanger` | `Design` | `Plate`, `Shell and tube`, `Air cooled`, `Spiral`, `Coil`, `Other` |
| 10 | `Boiler` | `Fuel` | `Natural gas`, `Fuel oil`, `Dual fuel`, `Electric`, `Propane`, `Biomass`, `Other` |
| 14 | `Tank or vessel` | `Material` | `Stainless steel`, `Carbon steel`, `Plastic`, `Fibreglass`, `Lined steel`, `Other` |
| 15 | `Piping section` | `Material` | `Stainless steel`, `Carbon steel`, `Galvanised steel`, `Copper`, `PVC`, `HDPE`, `Other` |
| 17 | `Mixer or agitator` | `Impeller type` | `Propeller`, `Turbine`, `Paddle`, `Anchor`, `Ribbon`, `High-shear`, `Other` |
| 19 | `Transformer` | `Cooling type` | `Dry type`, `Oil-filled`, `Cast resin`, `Water-cooled`, `Other` |
| 21 | `Generator` | `Fuel type` | `Diesel`, `Natural gas`, `Propane`, `Dual fuel`, `Other` |
| 23 | `Sensor or instrument` | `Measured variable` | `Temperature`, `Pressure`, `Flow`, `Level`, `Vibration`, `Speed`, `pH`, `Weight`, `Other` |
| 23 | `Sensor or instrument` | `Output signal` | `4–20 mA`, `0–10 V`, `Digital on/off`, `RTD / thermocouple`, `HART`, `Fieldbus`, `Other` |
| 27 | `Press` | `Drive type` | `Hydraulic`, `Mechanical`, `Pneumatic`, `Servo`, `Other` |
| 30 | `Forklift` | `Power source` | `Electric`, `Propane (LPG)`, `Diesel`, `Natural gas`, `Other` |
| 30 | `Forklift` | `Tyre type` | `Cushion`, `Solid pneumatic`, `Air pneumatic`, `Non-marking`, `Other` |
| 31 | `Vehicle` | `Fuel type` | `Diesel`, `Gasoline`, `Electric`, `Hybrid`, `Propane (LPG)`, `Other` |
| 32 | `Dock door or leveller` | `Door type` | `Sectional overhead`, `Roll-up`, `High-speed`, `Sliding`, `Pit leveller`, `Edge-of-dock leveller`, `Other` |
| 33 | `Fire protection system` | `System type` | `Wet sprinkler`, `Dry sprinkler`, `Pre-action`, `Deluge`, `Foam`, `Clean agent`, `Fire alarm`, `Other` |
| 34 | `Building or roof` | `Structure type` | `Steel frame`, `Pre-engineered metal`, `Concrete`, `Masonry`, `Wood frame`, `Other` |

## Default PMs

**Status: approved by Ife on 2026-12-13 as starting points** ("Go with your picks", #527, PR #974). Written by the product lead on 2026-12-12.

Rules for the list:

- **Time-based only in V1** (Ife, 2026-12-12). A default PM has a time interval and no meter trigger, because asset types name no meters.
- **58 default PMs across the 34 types**, one or two each. Each has a title, an interval in days and its checklist steps.
- **Everything else starts at Hum's defaults:** fixed (PM rule 3), the site's tolerance share (PM rule 7), urgency Normal, no default crew, no estimated hours and no parts (spare parts lists are milestone 4).
- **Lead time (approved, Ife 2026-12-13):** 3 days on a 30-day PM and 7 days on every longer one, so the work order shows up in time to plan (PM rule 4).
- **Copies start Switched off** on a new asset; a planner reviews each and switches it on (#527). Here Hum sets Switched off, not a person, the same as for imported PMs (Import rule 5). Changing this list later changes no existing asset's PMs.
- **These are starting points, not requirements** (Ife, 2026-12-13: "Starting points (Recommended)"). The intervals and steps are the product lead's, from common maintenance practice. The researcher checked all 58 against published sources on 2026-12-13 (GBrain `research/hum-starter-pm-fact-check`): 7 are fine as starting reminders, 46 cannot be settled without the maker, model and duty of the real asset, and 5, one on each of five types, may need checks more often than the PM runs, which the frequent-check note below covers. No row is a compliance sign-off. The product says plainly that these are starting points, and a planner sets them to the maker's schedule before switching a PM on.
- **† marks a step where the law or an insurer often sets who does the work and how often.** That differs by country and by site. Hum's default is only a yearly reminder to do it, with one exception: `Cooling tower clean` is every 180 days (Ife, 2026-12-13: "Keep 180 days (Recommended)"). The site's own duty decides the interval (approved, Ife 2026-12-13).
- **Frequent-check note, no daily or weekly default PMs** (Ife, 2026-12-13: "Note only (Recommended)"). Five types often need checks more often than a default PM here: daily, each shift or weekly. Hum ships no daily, per-shift or weekly default PM for those types, only the ones in the table, because a calendar PM would flood a new site with work orders and cannot prove a per-shift check. Instead the type's default PMs carry this note, shown wherever the type's default PMs are listed and on the copies on a new asset: `Daily, per-shift or weekly checks may also be required for this type. Set these up for your site.` The five types and the reason:
  - `Compressor`: a receiver with a manual drain may need condensate drained daily.
  - `Boiler`: some controls and the low-water cut-off may need daily or weekly testing.
  - `Press`: mechanical power presses may need safeguard checks each shift and weekly clutch, brake and anti-repeat checks.
  - `Crane or hoist`: daily or per-shift checks and monthly rope, chain and hook inspections may apply.
  - `Forklift`: a pre-use check at least daily, and after each shift where trucks run around the clock.

| # | Asset type | Default PM | Every | Checklist steps |
|---|---|---|---|---|
| 01 | `Motor` | Motor inspection | 90 days | Check for unusual noise, heat and vibration; Check mounting bolts and the coupling or belt; Clean the cooling fins and fan cover |
| 01 | `Motor` | Motor yearly service | 365 days | Grease the bearings where they can be greased, as the maker specifies; Check the terminal box and connections are tight; Test insulation resistance and record it |
| 02 | `Pump` | Pump inspection | 30 days | Check the seal or packing for leaks; Check for unusual noise and vibration; Record suction and discharge pressure |
| 02 | `Pump` | Pump yearly service | 365 days | Check coupling alignment; Lubricate the bearings as the maker specifies; Check baseplate bolts and guards |
| 03 | `Gearbox` | Gearbox inspection | 90 days | Check the oil level and look for leaks; Check for unusual noise and heat; Clean the breather |
| 03 | `Gearbox` | Gearbox oil change | 365 days | Drain and refill with the oil grade on the asset; Look at the drained oil for metal; Check the shaft seals |
| 04 | `Conveyor` | Conveyor inspection | 30 days | Check belt tracking and tension; Check rollers and idlers turn freely; Test emergency stops and pull cords; Check guards are in place |
| 04 | `Conveyor` | Conveyor service | 180 days | Lubricate the bearings; Check the belt and its splice for wear; Check the drive chain or belt |
| 05 | `Compressor` | Compressor inspection | 30 days | Check the oil level; Drain condensate; Check for air and oil leaks; Record discharge pressure and temperature |
| 05 | `Compressor` | Compressor yearly service | 365 days | Change the oil and oil filter; Change the air filter and separator element; Test the safety valve †; Check belts or coupling |
| 06 | `Fan or blower` | Fan inspection | 90 days | Check for unusual noise and vibration; Check belt tension and wear; Clean the impeller and guards |
| 06 | `Fan or blower` | Fan yearly service | 365 days | Lubricate the bearings; Check mounting bolts; Check flexible connections |
| 07 | `Valve` | Valve inspection | 180 days | Check the stem and body for leaks; Operate the valve through its travel where the process allows; Check the tag and position indicator |
| 08 | `Actuator` | Actuator inspection | 180 days | Stroke the actuator through its travel where the process allows; Check it goes to its fail position; Check the supply for leaks; Check mounting and linkage |
| 09 | `Heat exchanger` | Heat exchanger inspection | 90 days | Check for leaks; Record inlet and outlet temperatures; Record pressure drop |
| 09 | `Heat exchanger` | Heat exchanger cleaning | 365 days | Clean the plates or tubes; Check gaskets; Pressure test after reassembly |
| 10 | `Boiler` | Boiler monthly check | 30 days | Test the low-water cut-off; Check the gauge glass; Check the burner flame; Check for leaks |
| 10 | `Boiler` | Boiler yearly inspection | 365 days | Inspection by a competent person †; Test the safety valve †; Service the burner and check combustion; Update Inspection due |
| 11 | `Chiller` | Chiller inspection | 90 days | Record operating pressures and temperatures; Check the oil level; Check for leaks; Clean the condenser |
| 11 | `Chiller` | Chiller yearly service | 365 days | Leak test the refrigerant circuit †; Test controls and safety cut-outs; Check Glycol % |
| 12 | `Cooling tower` | Cooling tower monthly check | 30 days | Check water treatment and basin cleanliness; Check drift eliminators; Check the fan and its drive |
| 12 | `Cooling tower` | Cooling tower clean | 180 days | Clean and disinfect the basin and fill †; Clean the spray nozzles; Check the fan gearbox or belt |
| 13 | `Air handling unit` | Air handling unit inspection | 90 days | Check filters and replace if loaded; Check belts; Check the drain pan and condensate line |
| 13 | `Air handling unit` | Air handling unit yearly service | 365 days | Clean the coils; Check dampers and their actuators; Lubricate the bearings |
| 14 | `Tank or vessel` | Tank yearly inspection | 365 days | Check the outside for corrosion and leaks; Check vents and relief devices †; Check level instruments; Check ladders and guardrails |
| 15 | `Piping section` | Piping yearly inspection | 365 days | Walk the line for leaks and corrosion; Check supports and hangers; Check insulation; Check labels and flow arrows |
| 16 | `Filter` | Filter check | 90 days | Record differential pressure; Replace the element if at or over Max differential; Check housing seals |
| 17 | `Mixer or agitator` | Mixer inspection | 90 days | Check the seal for leaks; Check for unusual noise and vibration; Check the gearbox oil level |
| 17 | `Mixer or agitator` | Mixer yearly service | 365 days | Check the impeller and shaft; Check bolts are tight; Lubricate the bearings |
| 18 | `Electrical panel` | Electrical panel yearly inspection | 365 days | Thermal scan under load, by a qualified person; Clean and check connections are tight, by a qualified person with the panel made safe; Check door seals and labels, including the arc flash label |
| 19 | `Transformer` | Transformer yearly inspection | 365 days | Check for leaks or dirt and clean; Check temperature and cooling; Thermal scan the connections, by a qualified person |
| 20 | `Variable speed drive` | Drive cooling check | 180 days | Clean or replace the cooling filters; Check the cooling fans run |
| 20 | `Variable speed drive` | Drive yearly check | 365 days | Check connections are tight, by a qualified person after stored energy has discharged; Read the fault log; Back up the parameters |
| 21 | `Generator` | Generator monthly test | 30 days | Run under load and record the run; Check fuel, oil and coolant levels; Check the battery and charger |
| 21 | `Generator` | Generator yearly service | 365 days | Change the oil and filters; Check the coolant; Change the fuel filter; Test the transfer switch |
| 22 | `UPS or battery system` | UPS inspection | 90 days | Check alarms and the event log; Check batteries and terminals; Check room temperature |
| 22 | `UPS or battery system` | UPS yearly test | 365 days | Run a battery test as the maker specifies and record Runtime at load; Clean the unit; Check connections |
| 23 | `Sensor or instrument` | Calibration | 365 days | Calibrate against a reference and record as found and as left; Check wiring and mounting; Update Calibration due |
| 24 | `Control system (PLC)` | Control system check | 180 days | Back up the program and confirm the copy is stored; Check the backup battery where fitted and the fault log; Clean the cabinet and check its fans and filters |
| 25 | `Robot` | Robot inspection | 90 days | Check cables and hoses for wear; Test emergency stops, guards and interlocks; Back up the program |
| 25 | `Robot` | Robot yearly service | 365 days | Grease or oil the joints as the maker specifies; Replace the controller batteries when the maker specifies; Check repeatability |
| 26 | `Machine tool` | Machine tool monthly check | 30 days | Check coolant level and concentration; Check the way lube level; Clean chips and filters |
| 26 | `Machine tool` | Machine tool yearly service | 365 days | Check spindle and axis backlash and level; Change hydraulic and lube filters; Test safety interlocks |
| 27 | `Press` | Press monthly safety check | 30 days | Test guards, light curtains, two-hand control and emergency stops; Check the lubrication system; Check for leaks |
| 27 | `Press` | Press yearly inspection | 365 days | Check the clutch, brake and stopping time †; Check the frame and tie rod bolts; Change hydraulic oil and filters where fitted |
| 28 | `Packaging machine` | Packaging machine monthly check | 30 days | Clean and inspect belts, chains and sealing jaws; Test guards and interlocks; Drain the air filter and check the regulator |
| 28 | `Packaging machine` | Packaging machine service | 180 days | Lubricate; Check wear parts and replace as needed; Check sensors |
| 29 | `Crane or hoist` | Crane inspection | 90 days | Check the rope or chain; Check the hook and latch; Test limit switches and brakes; Test the pendant and emergency stop |
| 29 | `Crane or hoist` | Crane yearly examination | 365 days | Thorough examination by a competent person †; Update Load test due |
| 30 | `Forklift` | Forklift monthly check | 30 days | Check brakes, steering, horn and lights; Check forks, chains and mast; Check tyres; Check the battery or fuel system |
| 30 | `Forklift` | Forklift yearly examination | 365 days | Thorough examination by a competent person †; Full service as the maker specifies |
| 31 | `Vehicle` | Vehicle service | 180 days | Change the oil and filter where the vehicle has an engine; Check brakes and tyres; Check lights and fluids |
| 31 | `Vehicle` | Vehicle yearly inspection | 365 days | Roadworthiness inspection †; Update Inspection due |
| 32 | `Dock door or leveller` | Dock door and leveller inspection | 180 days | Check door springs, cables, rollers and tracks; Check the leveller hinge, lip and hydraulics; Test safety edges, photo-eyes and restraints |
| 33 | `Fire protection system` | Fire system monthly check | 30 days | Check gauges; Check valves are open and sealed; Check the control panel shows no faults |
| 33 | `Fire protection system` | Fire system yearly inspection | 365 days | Inspection and test by a licensed contractor †; Update Next inspection |
| 34 | `Building or roof` | Roof walk | 180 days | Check the roof surface and flashing; Clear drains and gutters; Check for standing water and leaks inside |
| 34 | `Building or roof` | Building yearly survey | 365 days | Check structure, walls and doors; Update Last survey |
