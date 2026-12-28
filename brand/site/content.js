// Site copy and media tables. site.js reads these; edit words and images here.

// Image and film paths, keyed by the name used in data-art and in the tables below.
const art = {
  answer: "assets/answer.png",
  imports: "assets/imports.png",
  register: "assets/register.png",
  machine: "assets/machine.png",
  reports: "assets/reports.png",
  audit: "assets/audit.png",
  queue: "assets/queue.png",
  waiting: "assets/waiting.png",
  permit: "assets/permit.png",
  planner: "assets/planner.png",
  meter: "assets/meter.png",
  priority: "assets/priority.png",
  order: "assets/order.png",
  pick: "assets/pick.png",
  stock2: "assets/stock2.png",
  spares: "assets/spares.png",
  interval: "assets/interval.png",
  lead: "assets/lead.png",
  hours: "assets/hours.png",
  request: "assets/request.png",
  field: "assets/field.png",
  crew: "assets/crew.png",
  detail: "assets/detail.jpg",
  plant: "assets/plant.webp",
  part0: "assets/part0.webp",
  part2: "assets/part2.webp",
  part3: "assets/part3.webp",
  part4: "assets/part4.webp",
  bin: "assets/bin.webp",
  film0Movie: "assets/film0.mp4",
  film0: "assets/film0.jpg",
  film1Movie: "assets/film1.mp4",
  film1: "assets/film1.jpg",
  poster: "assets/poster.jpg",
  floorMovie: "assets/floor.mp4",
};

// Screenshots: [title, crop, narrow-screen crop]. A crop is [render width, x, y, width, height].
const screens = {
  imports: ["Import from CSV or Excel", [720, 228, 55, 299, 210]],
  answer: ["Ask Hum on a work order", [1440, 1040, 253, 393, 292]],
  detail: ["Motor nameplate"],
  register: [
    "Asset register",
    [810, 41, 27, 766, 413],
    [810, 189, 96, 238, 198],
  ],
  machine: [
    "Drive Motor M-304",
    [810, 45, 48, 752, 276],
    [810, 48, 55, 170, 165],
  ],
  reports: [
    "Reports overview",
    [810, 49, 37, 755, 391],
    [810, 547, 240, 245, 255],
  ],
  audit: ["Audit trail", [810, 266, 32, 544, 460], [810, 266, 64, 544, 274]],
  queue: ["Work orders", [760, 0, 0, 760, 396], [760, 53, 111, 240, 190]],
  waiting: [
    "Readiness checks",
    [760, 43, 29, 717, 226],
    [760, 136, 115, 362, 134],
  ],
  planner: ["Planner’s week", [760, 0, 0, 760, 371], [760, 213, 125, 219, 176]],
  meter: ["Run hours", [800, 0, 0, 800, 401], [800, 249, 117, 179, 79]],
  priority: [
    "Backlog by priority",
    [760, 55, 326, 691, 152],
    [760, 55, 326, 691, 152],
  ],
  request: ["Operator requests on iOS", [320, 0, 0, 320, 696]],
  crew: ["Crew work on iOS", [320, 0, 0, 320, 696]],
  field: ["Work orders on Android", [324, 0, 0, 324, 720]],
  permit: ["Permit readiness", [760, 249, 29, 342, 164]],
  spares: [
    "M-304 spare parts",
    [760, 61, 156, 684, 202],
    [760, 62, 156, 214, 201],
  ],
  stock2: [
    "Ball bearing 6208-2RS",
    [760, 253, 112, 493, 179],
    [760, 253, 112, 493, 179],
  ],
  pick: ["Pick list for WO-0001", [760, 250, 210, 340, 155]],
  order: [
    "Purchase order PO-0001",
    [760, 250, 29, 500, 201],
    [760, 250, 29, 500, 201],
  ],
  interval: ["PM interval"],
  lead: ["PM lead time"],
  hours: ["Estimated hours"],
};

// Product tour: [screen, label, title, copy]. The URL is #tour/<screen>.
const chapters = [
  [
    "queue",
    "Work orders",
    "What needs attention now?",
    "See active repairs, priorities and assignments. The night crew has already started on a priority-one fan job.",
  ],
  [
    "planner",
    "Scheduling",
    "Who has time this week?",
    "Plan around crew capacity. See scheduled jobs beside the backlog and move work into a shift that has room.",
  ],
  [
    "waiting",
    "Readiness",
    "What’s holding up the work?",
    "Three jobs are waiting. One needs a permit or lockout. Two need parts kits. Open a job to see what has to happen first.",
  ],
  [
    "meter",
    "Preventive maintenance",
    "When is the oil change due?",
    "AC-7 runs 17.7 hours a day on average. The forecast puts service around December 30, ahead of the January 1 booking. The planner can move it up.",
  ],
  [
    "priority",
    "Reports",
    "How much work is waiting?",
    "The backlog has ten jobs and 18 hours of work. Break it down by priority, crew or asset, then open the records behind the totals.",
  ],
  [
    "permit",
    "Field requests",
    "What did the operator see?",
    "A rattling guard becomes a work order. The planner sees the original report and the permit or lockout check before work begins.",
  ],
  [
    "pick",
    "Parts",
    "Where is the reserved bearing?",
    "The pick list for WO-0001 sends the crew to bin A-04-02. One bearing is held for the job.",
  ],
  [
    "order",
    "Purchasing",
    "What’s on the way?",
    "Check the approved purchase order for 12 more bearings. See the vendor, destination and expected arrival in one place.",
  ],
  [
    "answer",
    "Hum AI",
    "Which jobs concern this asset?",
    "Ask Hum right inside a work order. Open a matching job, ask a follow-up question or draft a new work order for review.",
  ],
];

// Hero plant pins: [machine, tour chapter index].
const pins = [
  ["Air compressor AC-7", 3],
  ["Case sealer CS-1", 2],
  ["Palletizer PZ-1", 1],
];

// Parts steps: [screen, label, headline, copy].
const steps = [
  [
    "spares",
    "Find the spare",
    "Drive Motor M-304",
    "Five spares fit this motor. Check the 6208-2RS bearing across all three storerooms.",
  ],
  [
    "stock2",
    "Check the bin",
    "27 in stock. One reserved.",
    "Find all 26 available bearings across three storerooms. Central stores keeps the reserved one in A-04-02.",
  ],
  [
    "pick",
    "Pick for the job",
    "The right part, held for the crew.",
    "The bin and quantity travel with the work order. Check off the pick before marking the kit ready.",
  ],
  [
    "order",
    "Follow the order",
    "12 more on order.",
    "Send shortages for approval. Track the purchase order, vendor and delivery date through to receiving.",
  ],
];

// [question, answer]
const faq = [
  [
    "Can Hum change the schedule on its own?",
    "Hum AI drafts the week and explains which jobs need a planner’s attention. The planner reviews the placements and confirms what goes on the schedule.",
  ],
  [
    "How do I check an answer?",
    "Follow the links to the records behind it. On a maintenance draft, select a field to see the source text. Your team can edit or reject a suggestion.",
  ],
  [
    "Can we choose our AI provider?",
    "Use managed AI on Hum Cloud, bring your own key or connect a local model on a self-hosted installation. Control which features use AI at each site.",
  ],
  [
    "Can we bring our existing records?",
    "Import assets and parts from spreadsheets. Review the proposed changes and save mappings for later. Export records with their files.",
  ],
  [
    "How do integrations and AI agents work?",
    "Connect tools through the API and agents through MCP. Agents propose changes by default. Admins can grant specific write permissions and review changes in the audit trail.",
  ],
];

// Product guides at #feature/<key>: [name, question, intro, more].
const library = {
  assets: [
    "Asset tracking",
    "Where is this motor now?",
    "Organize locations by site, area and line. Nest components under machines. Changes of location stay in the activity record, even after retirement.",
    "Score criticality by safety, production, quality and repair cost. Hum uses that score alongside urgency to prioritize repairs.",
  ],
  work: [
    "Work orders",
    "What can the crew start?",
    "Approve a request, assign the job and check for missing parts, permits or lockouts.",
    "Review priorities and open repairs together. Give contractors access to their assigned jobs with an end date.",
  ],
  week: [
    "Crew scheduling",
    "Who has time this week?",
    "Compare planned hours with crew capacity. Check the backlog alongside the shifts that have room.",
    "Include preventive work when you plan the week. Review Hum AI’s suggested assignments before locking the schedule.",
  ],
  rounds: [
    "Inspection routes",
    "Which checks belong together?",
    "Group machines into an inspection route. Give each stop its own checklist and meter readings. Set limits so technicians know what needs attention.",
    "Follow the route on a phone. Record readings and complete downloaded checklists offline. Check late cycles by asset or crew in the PM compliance report.",
  ],
  pm: [
    "Preventive maintenance",
    "What comes due first?",
    "Use calendar intervals, usage thresholds or both. A compressor can come due at its next service date or when it reaches its run-hour limit.",
    "Use confirmed readings to forecast the date. Allow lead time to prepare parts and crew.",
  ],
  inventory: [
    "Inventory and repairs",
    "Which spares can we use?",
    "See stock by storeroom and bin. Reserve parts for a job and review suggested stock levels based on actual use.",
    "Track a serialized spare through removal, repair and inspection. A passed inspection still needs a release before the spare becomes available.",
  ],
  orders: [
    "Purchasing",
    "Where is the replacement?",
    "Turn a parts shortage into a purchase request. Review quantity, supplier, cost and destination before approval.",
    "Receive deliveries against the order and track what is still outstanding.",
  ],
  mobile: [
    "Mobile and offline",
    "What can I do at the machine?",
    "Scan its tag, report a problem and attach a photo. Open technical documents and check what the crew needs.",
    "Keep working through dead zones. Downloaded checklists and meter readings sync when your connection returns.",
  ],
  costs: [
    "Downtime and costs",
    "What did the repair cost?",
    "Record when the machine stopped and restarted. Keep the repair on the work order with time, parts and outside services.",
    "Review the machine and its components together or drill into a single branch. Labour costs follow role permissions.",
  ],
  reports: [
    "Reports and handovers",
    "Which jobs explain the numbers?",
    "Break down the backlog by priority. Check preventive maintenance compliance by asset and crew. Open the jobs behind a total.",
    "Build and share reports, schedule delivery and give the next shift the records behind your handover.",
  ],
  fixes: [
    "Hum AI",
    "What did the last crew learn?",
    "Compare earlier repairs on this asset and others of its type. Hum AI summarizes the common findings and links back to the work orders.",
    "Start an asset record with a nameplate photo. Review the model and serial number. Draft maintenance plans with links to the words that support each value.",
  ],
  access: [
    "Access and integrations",
    "Who changed this record?",
    "Manage roles by site and trace changes in the audit trail. Review proposals from connected agents before they write.",
    "Import spreadsheets, export records and files, and connect tools through the API or MCP. Choose Hum Cloud or self-host.",
  ],
};

// Hum AI examples: [source, detail, source, detail, title, copy, action, screen, artwork].
const stories = [
  [
    "Palletizer PZ-1",
    "3 hr inspection",
    "Crew A · Monday",
    "4.5 hr before inspection",
    "The inspection fits on Monday.",
    "With the inspection included, Crew A has 7.5 of 8 hours booked on Monday. Check the draft before locking the week.",
    "Open the planner",
    "planner",
    '<div class="capacity"><i></i><i></i><i></i></div><div class="scaleText"><span>Bearing · 2.5 h</span><span>Sealer · 2 h</span><b>Chain · 3 h</b></div>',
  ],
  [
    "New request",
    "Fan guard rattles",
    "Open job · WO-0004",
    "Secure fan guard",
    "Check the guard request first.",
    "The operator reports vibration at full speed. Hum AI suggests urgency and explains why. Check the possible duplicate before opening a second job.",
    "Read the original report",
    "permit",
    '<div class="note">“Fan guard rattles at full speed.”</div>',
  ],
  [
    "Similar motors",
    "2 past repairs",
    "Work history",
    "2 h 15 min total",
    "Both repairs were at the drive end.",
    "One crew replaced a bearing. The other realigned the coupling. Check the symptoms and parts on each job before choosing a repair.",
    "Compare both repairs",
    "past",
    '<div class="note">Bearing replacement · 1 h 20 min<br>Coupling alignment · 55 min</div>',
  ],
  [
    "Bearing 6208-2RS",
    "27 on hand",
    "Central stores",
    "Bin A-04-02",
    "Check the 12 already on order.",
    "Hum AI drafts purchase requests for shortages. Check what’s reserved and already on order before approving another purchase.",
    "Check the stock record",
    "stock2",
    '<div class="note">1 reserved &nbsp; · &nbsp; 26 available &nbsp; · &nbsp; 12 on order</div>',
  ],
  [
    "Open backlog",
    "10 jobs",
    "Labour estimate",
    "18 hours",
    "Group the waiting jobs by priority.",
    "Hum AI turns “Show me the backlog by priority” into a report. Check the jobs behind each bar before sharing it with the next shift.",
    "Open the backlog report",
    "priority",
    '<div class="lines">' +
      [1, 3, 4, 2]
        .map(
          (n, i) =>
            "<div>P" +
            (i + 1) +
            '<i style="width:' +
            n * 18 +
            '%"></i>' +
            n +
            "</div>",
        )
        .join("") +
      "</div>",
  ],
  [
    "Motor nameplate",
    "Drive motor M-304",
    "Photo",
    "3-phase motor",
    "Start the asset record from a photo.",
    "Hum AI reads the plate and fills in the equipment details. Compare the model and serial number with the photo before saving.",
    "Inspect the nameplate",
    "detail",
    '<div class="plateRead"><img src="' +
      art.detail +
      '" alt="Motor nameplate"><div>Model <b>AM-132M</b>Serial number <b>AD-44827</b></div></div>',
  ],
];

// Product menu: [group, ...guide keys].
const groups = [
  ["Manage", "assets", "work", "inventory", "orders"],
  ["Prevent", "pm", "rounds"],
  ["Operate", "week", "mobile", "access"],
  ["Improve", "costs", "reports", "fixes"],
];

// Homepage hash each guide links back to.
const targets = {
  assets: "assets",
  work: "work",
  inventory: "inventory",
  orders: "purchasing",
  pm: "pm",
  rounds: "rounds",
  week: "schedule",
  mobile: "field",
  access: "control",
  costs: "costs",
  reports: "reliability",
  fixes: "ai",
};

// The two screens each guide shows.
const pairs = {
  assets: ["machine", "spares"],
  work: ["queue", "waiting"],
  inventory: ["stock2", "pick"],
  orders: ["pick", "order"],
  pm: ["meter", "interval"],
  rounds: ["meter", "reports"],
  week: ["waiting", "planner"],
  mobile: ["request", "permit"],
  costs: ["machine", "order"],
  reports: ["priority", "reports"],
  fixes: ["answer", "interval"],
  access: ["audit", "register"],
};

// Tab labels for those screens.
const labels = {
  machine: "Machine record",
  spares: "Compatible spares",
  queue: "Work queue",
  waiting: "Readiness",
  stock2: "Stock by bin",
  pick: "Reserved parts",
  order: "Purchase order",
  meter: "Meter forecast",
  interval: "Draft plan",
  reports: "Site report",
  planner: "Crew capacity",
  request: "Operator’s phone",
  permit: "Permit check",
  priority: "By priority",
  answer: "Ask Hum",
  audit: "Audit trail",
  register: "Asset register",
};
