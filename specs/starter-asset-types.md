# Hum: Starter Asset Types (34 types)

**Status:** Proposed by the design lead; approved by the product lead on merge.

This document specifies the starter data for the 34 built-in asset types listed in `specs/hum-v1.md` Foundation rule 2, following Foundation rule 12 and Assets rules 4 and 5.

## Rules

- **Standard fields every asset has (not listed below, cannot be removed):** `Name`, `Code`, `Location`, `Parent asset`, `Asset state`, `Criticality`, `Make`, `Model`, `Serial number`, and `Installed` date.
- **Extra fields below** are added on top of those standard fields per starter type. A company-level `Manager` or `Admin` can add, rename, reorder or remove extra fields on any starter type, and can edit its default criticality answers. Starter types can never be archived or deleted.
- **Default criticality answers** are scored `1` to `5` for `Safety`, `Production`, `Quality`, and `Repair cost` (`S / P / Q / R`). The highest single answer sets the level (`5 = A`, `4 = B`, `3 = C`, `1–2 = D`) — never a sum. Per Foundation rule 4, default answers apply only to a new asset that has no parent asset; child assets start from their parent's answers.
- **Out of scope in M1:** default PMs (milestone 3) and spare parts lists (milestone 4).

## Starter library (34 types)

| # | Asset type | Group | Default criticality (`S / P / Q / R` → Level) | Extra fields (`Field` · `Type` · `Unit` · `Required`) |
|---|---|---|---|---|
| 01 | `Motor` | Rotating & drive | `3 / 4 / 2 / 3` → `Crit B` | Rated power (`Number`, `kW`, req); Voltage (`Number`, `V`); Speed (`Number`, `RPM`); Frame size (`Text`) |
| 02 | `Pump` | Rotating & drive | `3 / 4 / 3 / 3` → `Crit B` | Flow rate (`Number`, `L/min`, req); Head (`Number`, `m`); Seal type (`Choice`); Fluid (`Text`) |
| 03 | `Gearbox` | Rotating & drive | `2 / 4 / 2 / 3` → `Crit B` | Gear ratio (`Text`, req); Oil grade (`Text`); Oil capacity (`Number`, `L`) |
| 04 | `Conveyor` | Material handling & mobile | `3 / 4 / 2 / 3` → `Crit B` | Belt width (`Number`, `mm`, req); Length (`Number`, `m`); Belt speed (`Number`, `m/s`); Drive power (`Number`, `kW`) |
| 05 | `Compressor` | Fluid & thermal | `4 / 5 / 3 / 4` → `Crit A` | Discharge pressure (`Number`, `bar`, req); Capacity (`Number`, `m³/min`); Drive power (`Number`, `kW`); Oil type (`Text`) |
| 06 | `Fan or blower` | Fluid & thermal | `2 / 3 / 2 / 2` → `Crit C` | Airflow (`Number`, `m³/h`); Static pressure (`Number`, `Pa`); Drive type (`Choice`) |
| 07 | `Valve` | Fluid & thermal | `3 / 3 / 3 / 2` → `Crit C` | Valve type (`Choice`, req); Nominal size (`Number`, `DN`); Pressure rating (`Number`, `bar`) |
| 08 | `Actuator` | Fluid & thermal | `3 / 3 / 3 / 2` → `Crit C` | Actuation (`Choice`, req); Fail position (`Choice`); Supply pressure (`Number`, `bar`) |
| 09 | `Heat exchanger` | Fluid & thermal | `3 / 4 / 4 / 4` → `Crit B` | Design (`Choice`, req); Duty (`Number`, `kW`); Max pressure (`Number`, `bar`); Max temperature (`Number`, `°C`) |
| 10 | `Boiler` | Fluid & thermal | `5 / 5 / 3 / 5` → `Crit A` | Fuel (`Choice`, req); Steam capacity (`Number`, `kg/h`, req); Working pressure (`Number`, `bar`, req); Inspection due (`Date`) |
| 11 | `Chiller` | Fluid & thermal | `3 / 5 / 4 / 4` → `Crit A` | Cooling capacity (`Number`, `kW`, req); Refrigerant (`Text`, req); Charge weight (`Number`, `kg`); Glycol % (`Number`, `%`) |
| 12 | `Cooling tower` | Fluid & thermal | `4 / 4 / 3 / 4` → `Crit B` | Heat rejection (`Number`, `kW`); Water flow (`Number`, `L/min`); Cells (`Number`) |
| 13 | `Air handling unit` | Fluid & thermal | `3 / 3 / 4 / 3` → `Crit B` | Supply airflow (`Number`, `m³/h`); Filter grade (`Text`); Zone served (`Text`, req) |
| 14 | `Tank or vessel` | Fluid & thermal | `4 / 4 / 4 / 4` → `Crit B` | Capacity (`Number`, `L`, req); Material (`Choice`); Contents (`Text`, req); Design pressure (`Number`, `bar`) |
| 15 | `Piping section` | Fluid & thermal | `3 / 3 / 3 / 3` → `Crit C` | Material (`Choice`, req); Nominal size (`Number`, `DN`, req); Service (`Text`, req); Design pressure (`Number`, `bar`); Insulated (`Yes / No`) |
| 16 | `Filter` | Fluid & thermal | `2 / 3 / 4 / 2` → `Crit B` | Micron rating (`Number`, `µm`, req); Element code (`Text`); Max differential (`Number`, `bar`) |
| 17 | `Mixer or agitator` | Process & production | `3 / 4 / 4 / 3` → `Crit B` | Power (`Number`, `kW`); Shaft speed (`Number`, `RPM`); Impeller type (`Choice`) |
| 18 | `Electrical panel` | Electrical & controls | `5 / 4 / 2 / 4` → `Crit A` | Voltage (`Number`, `V`, req); Rated current (`Number`, `A`, req); Arc flash cal (`Number`, `cal/cm²`) |
| 19 | `Transformer` | Electrical & controls | `5 / 5 / 2 / 5` → `Crit A` | Rating (`Number`, `kVA`, req); Primary / secondary (`Text`, req); Cooling type (`Choice`) |
| 20 | `Variable speed drive` | Electrical & controls | `3 / 4 / 2 / 3` → `Crit B` | Rated power (`Number`, `kW`, req); Input voltage (`Number`, `V`); Firmware (`Text`) |
| 21 | `Generator` | Electrical & controls | `4 / 5 / 2 / 5` → `Crit A` | Standby rating (`Number`, `kVA`, req); Fuel type (`Choice`, req); Tank capacity (`Number`, `L`); Transfer switch (`Text`) |
| 22 | `UPS or battery system` | Electrical & controls | `3 / 4 / 3 / 3` → `Crit B` | Rating (`Number`, `kVA`, req); Runtime at load (`Number`, `min`); Battery replaced (`Date`) |
| 23 | `Sensor or instrument` | Electrical & controls | `3 / 3 / 4 / 2` → `Crit B` | Measured variable (`Choice`, req); Range (`Text`); Output signal (`Choice`); Calibration due (`Date`) |
| 24 | `Control system (PLC)` | Electrical & controls | `4 / 5 / 4 / 4` → `Crit A` | CPU family (`Text`, req); Firmware (`Text`); IP address (`Text`) |
| 25 | `Robot` | Process & production | `5 / 5 / 4 / 5` → `Crit A` | Payload (`Number`, `kg`, req); Reach (`Number`, `mm`); Axes (`Number`); Controller (`Text`) |
| 26 | `Machine tool` | Process & production | `4 / 4 / 4 / 4` → `Crit B` | Spindle speed (`Number`, `RPM`); Axes (`Number`); Coolant type (`Text`) |
| 27 | `Press` | Process & production | `5 / 4 / 3 / 4` → `Crit A` | Capacity (`Number`, `t`, req); Stroke (`Number`, `mm`); Drive type (`Choice`) |
| 28 | `Packaging machine` | Process & production | `3 / 5 / 4 / 4` → `Crit A` | Line speed (`Number`, `packs/min`); Format range (`Text`); Air supply (`Number`, `bar`); Washdown rated (`Yes / No`) |
| 29 | `Crane or hoist` | Material handling & mobile | `5 / 3 / 2 / 4` → `Crit A` | Safe working load (`Number`, `t`, req); Span (`Number`, `m`); Lift height (`Number`, `m`); Load test due (`Date`, req) |
| 30 | `Forklift` | Material handling & mobile | `4 / 3 / 2 / 3` → `Crit B` | Power source (`Choice`, req); Capacity (`Number`, `kg`, req); Max lift height (`Number`, `m`); Tyre type (`Choice`) |
| 31 | `Vehicle` | Material handling & mobile | `4 / 2 / 1 / 3` → `Crit B` | Registration (`Text`, req); VIN (`Text`); Fuel type (`Choice`, req); Gross weight (`Number`, `kg`); Inspection due (`Date`) |
| 32 | `Dock door or leveller` | Material handling & mobile | `4 / 3 / 2 / 3` → `Crit B` | Bay number (`Text`, req); Door type (`Choice`); Leveller capacity (`Number`, `t`) |
| 33 | `Fire protection system` | Safety & building | `5 / 3 / 2 / 4` → `Crit A` | System type (`Choice`, req); Zone covered (`Text`, req); Next inspection (`Date`, req) |
| 34 | `Building or roof` | Safety & building | `3 / 3 / 3 / 4` → `Crit B` | Structure type (`Choice`, req); Floor area (`Number`, `m²`); Roof material (`Text`); Drainage zone (`Text`); Last survey (`Date`) |
