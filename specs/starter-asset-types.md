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
- **Out of scope in M1:** default PMs (milestone 3) and spare parts lists (milestone 4).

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
