// Cloud trial destination. Set a full https:// address once
// sign-up is open. Empty (or not https) shows the invitation page at #trial.
const SIGNUP_URL = "";
const signupUrl = /^https:\/\//.test(SIGNUP_URL) ? SIGNUP_URL : null;

const $ = (s, b = document) => b.querySelector(s),
  all = (s, b = document) => [...b.querySelectorAll(s)],
  icon = (i) => $("#icons").content.children[i].innerHTML.trim();
const small = matchMedia("(max-width:720px)"),
  reduced = matchMedia("(prefers-reduced-motion: reduce)");

let keys = false;
document.addEventListener(
  "keydown",
  () => {
    keys = true;
    document.documentElement.classList.add("keys");
  },
  true,
);
document.addEventListener(
  "pointerdown",
  () => {
    keys = false;
    document.documentElement.classList.remove("keys");
  },
  true,
);
function pulse(el) {
  el.getAnimations().forEach((a) => a.cancel());
  if (keys || reduced.matches) return;
  el.animate(
    [
      { opacity: 0.6, transform: "translateY(3px)" },
      { opacity: 1, transform: "translateY(0)" },
    ],
    { duration: 200, easing: "cubic-bezier(.22,1,.36,1)" },
  );
}
function select(group, i) {
  all("button", $(group)).forEach((b, j) =>
    b.setAttribute("aria-pressed", j === i),
  );
}
function tabs(group, items, fn) {
  const g = $(group);
  if (items)
    g.innerHTML = items.map((it, i) => "<button>" + it + "</button>").join("");
  all("button", g).forEach((el, i) => (el.onclick = () => fn(i)));
}
function showModal(d) {
  d.showModal();
  syncFilms();
}
function displayImage(id) {
  const d = $("#inspect"),
    im = $("img", d);
  $(".viewport").classList.remove("big");
  $(".zoom").textContent = "Zoom in";
  $(".dialogbar b", d).textContent = im.alt = screens[id][0];
  im.src = art[id];
  showModal(d);
}
$(".zoom").onclick = $(".viewport img").onclick = (e) => {
  const view = $(".viewport"),
    img = $("img", view),
    old = img.getBoundingClientRect();
  const hit = e.target === img && e.detail;
  const x = hit ? (e.clientX - old.left) / old.width : 0.5,
    y = hit ? (e.clientY - old.top) / old.height : 0.5;
  const big = view.classList.toggle("big");
  $(".zoom").textContent = big ? "Fit screen" : "Zoom in";
  const rect = img.getBoundingClientRect(),
    frame = view.getBoundingClientRect();
  view.scrollTo({
    left: big
      ? view.scrollLeft +
        ((rect.left - frame.left + x * rect.width) * view.offsetWidth) /
          frame.width -
        view.clientWidth / 2
      : 0,
    top: big
      ? view.scrollTop +
        ((rect.top - frame.top + y * rect.height) * view.offsetHeight) /
          frame.height -
        view.clientHeight / 2
      : 0,
    behavior: "instant",
  });
};
$(".x").onclick = closeImage;
all("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    const r = d.getBoundingClientRect();
    if (
      e.target === d &&
      (e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom)
    )
      closeImage();
  }),
);
all("[data-open]").forEach(
  (b) => (b.onclick = () => openImage(b.dataset.open)),
);
function crop(id, shape) {
  let d = screens[id],
    [w, x, y, a, h] = shape || (small.matches && d[2]) || d[1];
  return (
    '<span class="view" style="aspect-ratio:' +
    a +
    "/" +
    h +
    '"><img alt="' +
    d[0] +
    '" src="' +
    art[id] +
    '" style="width:' +
    (w / a) * 100 +
    "%;left:" +
    (-x / a) * 100 +
    "%;top:" +
    (-y / h) * 100 +
    '%"></span>'
  );
}
function shot(sel, id, shape, handler) {
  let root = $(sel);
  let content = shape === "ai" ? aiCrop(id) : crop(id, shape);
  if (id === "machine" && small.matches)
    content =
      crop(id, [810, 44, 54, 177, 39]) + crop(id, [810, 52, 126, 287, 113]);
  if (!shape && id === "meter" && small.matches)
    content =
      '<div class="meterFact">' +
      content +
      "</div>" +
      crop(id, [800, 59, 208, 557, 183]);
  if (id === "priority") {
    const totals = crop(id, [760, 55, 110, 178, 88]);
    content =
      '<div class="report">' + totals + "<div>" + content + "</div></div>";
  }
  root.innerHTML =
    '<button class="image" aria-label="View ' +
    screens[id][0] +
    '">' +
    content +
    "</button>";
  $("button", root).onclick = handler || (() => openImage(id));
  pulse(root);
}
function aiCrop(id) {
  if (!small.matches) return crop(id, [820, 67, 168, 733, 332]);
  return (
    crop(id, [820, 523, 228, 267, 82]) +
    "<i>↓</i>" +
    crop(id, [
      820,
      177,
      { interval: 323, lead: 394, hours: 455 }[id],
      184,
      id === "hours" ? 44 : id === "lead" ? 59 : 69,
    ])
  );
}
let work = 1,
  step = 0,
  spot = 0,
  field = 0,
  proof = 0,
  chapter = 0;
function activate(i) {
  work = i;
  select(".choices", i);
  const hint = $(".work .hint");
  hint.hidden = i !== 1;
  hint.dataset.story = 0;
  const label = [...hint.childNodes].find(
    (n) => n.nodeType === Node.TEXT_NODE && n.data.trim(),
  );
  label.data =
    " " +
    [
      "Review a request with Hum AI",
      "See how Hum AI drafts the week",
      "Spot a possible duplicate",
      "Fit an inspection into the week",
      "Draft a report with Hum AI",
    ][i] +
    " ";
  const [id, title, heading, copy] = chapters[i];
  if (hint.nextElementSibling?.classList.contains("inlineAI")) collapse(hint);
  $(".context").textContent = copy;
  $(".work .caption span").textContent = heading;
  shot(".mainshot", id);
  $(".full").onclick = () => openImage(id);
}
function changeStep(i) {
  step = i;
  select(".steps", i);
  const button = $(".partproof .hint");
  if (button.getAttribute("aria-expanded") === "true") collapse(button);
  button.hidden = i !== 3;
  const [id, title, headline, copy] = steps[i];
  $(".partproof h3").textContent = headline;
  $(".partproof p").textContent = copy;
  shot(".partshot", id);
  $(".partfull").onclick = () => openImage(id);
  $(".physical").classList.toggle("stores", i > 0);
  if (i === 0) explode(motorSeen || reduced.matches || manual);
}
function asset(i) {
  spot = i;
  select(".pinset", i);
  $(".peek").setAttribute("aria-live", "polite");
  const [name, num] = pins[i];
  $(".plant").setAttribute("aria-label", "Plant equipment. " + name);
  $(".peekTitle").innerHTML = name + icon(1);
  const header = $(".peek");
  header.setAttribute("aria-label", "Open " + name + " in the tour");
  const line = $(".leader path");
  const [x, y] = [
    [16, 49],
    [50, 43],
    [76, 43],
  ][i];
  const dest = i === 0 ? (small.matches ? 63 : 64) : 60;
  line.setAttribute("d", "M" + x + " " + y + "V" + dest);
  line.getAnimations().forEach((a) => a.cancel());
  if (!keys && !reduced.matches)
    line.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: 220,
      easing: "ease-out",
    });
  header.onclick = () => tour(num, i);
  const [main, sub] = [
    ["Forecast · Dec 30", "Oil change · 17.7 h per day"],
    ["Tighten sealer belts", "Waiting for a parts kit"],
    ["Check the drive chain", "Monday · Crew A · 3 hours"],
  ][i];
  $(".pinshot").innerHTML =
    '<span class="motion-note"><b>' +
    main +
    "</b><span>" +
    sub +
    "</span></span>";
  header.setAttribute(
    "aria-label",
    name + ". " + main + ". " + sub + ". Open in the tour",
  );
  pulse($(".pinshot"));
  $(".plant").dataset.active = i;
  $(".index span").textContent = "0" + (i + 1) + "  /  03";
}
$(".pinset").addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  asset((spot + (e.key === "ArrowRight" ? 1 : 2)) % 3);
  $(".pinset [aria-pressed=true]").focus();
});
$(".back").onclick = () => asset((spot + 2) % 3);
$(".forward").onclick = () => asset((spot + 1) % 3);
function mark(selector, area, narrow) {
  const [x, y, w, h] = small.matches && narrow ? narrow : area;
  const box = document.createElement("span");
  box.className = "mark";
  box.style.cssText =
    "left:" +
    x * 100 +
    "%;top:" +
    y * 100 +
    "%;width:" +
    w * 100 +
    "%;height:" +
    h * 100 +
    "%";
  $(selector + " .view").append(box);
}
function showField(i) {
  field = i;
  select(".switches", i);
  $(".desk h3").textContent = i
    ? "Check before starting."
    : "“Fan guard rattles at full speed.”";
  $(".desk p").textContent = i
    ? "The same report is on WO-0004. A permit or lockout is still outstanding."
    : "The operator can see the request was approved. The planner gets the original description.";
  shot(".hand", i ? "crew" : "request");
  mark(
    ".hand",
    i ? [0.038, 0.517, 0.924, 0.077] : [0.044, 0.575, 0.911, 0.121],
  );
  shot(
    ".snippet",
    i ? "permit" : "request",
    i ? [760, 251, 78, 337, 111] : [320, 15, 402, 290, 84],
  );
  $(".flip").innerHTML =
    (i ? "Back to the request" : "Follow the work order") + icon(0);
  $(".flip").onclick = () => showField(1 - i);
}
function explain(i) {
  proof = i;
  select(".aitabs", i);
  const id = ["interval", "lead", "hours"][i];
  shot(".source", id, "ai");

  $(".raw").onclick = () => openImage(id);
}
function renderTour(i, focus = -1) {
  chapter = i;
  const d = $("#tour");
  const [id, label, title, copy] = chapters[i];
  select(".chapters", i);
  $(".tourbody h3").textContent =
    focus === 1
      ? "What’s holding up the case sealer?"
      : focus === 2
        ? "When is the palletizer inspection?"
        : title;
  $(".tourbody p").textContent =
    focus === 1
      ? "The crew needs a parts kit to tighten the belts on CS-1. Hum flags that job alongside the other work that isn’t ready to start."
      : focus === 2
        ? "Crew A has three hours on Monday to check the drive chain on PZ-1. The planner can see the time left on that shift."
        : copy;
  shot(".tourshot", id, id === "interval" ? "ai" : null);
  $(".previous").disabled = i === 0;
  $(".next").innerHTML =
    (i === 8 ? (signupUrl ? "Start 30-day Cloud trial" : "Free trial info") : chapters[i + 1][1]) + icon(0);
  $(".next").onclick = () => (i === 8 ? trial() : tour(i + 1));
  $(".previous").onclick = () => tour(i - 1);
  if (focus === 1 || focus === 2)
    mark(
      ".tourshot",
      focus === 1 ? [0.112, 0.808, 0.548, 0.147] : [0.402, 0.698, 0.08, 0.11],
      focus === 1 ? [0.007, 0.752, 0.976, 0.237] : [0.418, 0.754, 0.266, 0.233],
    );
  if (innerWidth <= 960) {
    const b = $(".chapters [aria-pressed=true]");
    $(".chapters").scrollLeft = b.offsetLeft - 12;
  }
  $(".count").dataset.number = i + 1 + " / " + chapters.length;
  $(".count").textContent =
    "Product tour · " + (i + 1) + " / " + chapters.length;
  $(".progress i").style.width = ((i + 1) * 100) / chapters.length + "%";
}
$(".faq").innerHTML = faq
  .map(
    ([q, a], i) =>
      "<details " +
      (!i ? "open" : "") +
      "><summary>" +
      q +
      icon(4) +
      "</summary><p>" +
      a +
      "</p></details>",
  )
  .join("");
$(".transform").onclick = () => {
  const on = !$("blockquote").hidden;
  $("blockquote").hidden = on;
  $("dl").hidden = !on;
  $(".transform").innerHTML =
    (on ? "Read the note" : "See the draft") + icon(0);
  pulse($(".words"));
};
$(".motor").append($("#model").content.cloneNode(true));
function assemble(root, on) {
  all("img", root).forEach((img, i) => {
    const a = [
      [-1.44, 0.79],
      [0.959, 0.01],
      [1.103, -0.66],
      [1.634, -1.67],
    ][i][+on];
    img.style.transform = "translate(" + 10.383 * a + "%," + -5.053 * a + "%)";
    img.style.opacity = !on && (i === 1 || i === 2) ? 0 : 1;
  });
}
let apart = reduced.matches,
  manual = false,
  motorSeen = false;
function explode(on) {
  apart = on;
  assemble($(".motor"), on);
  $(".bearing").hidden = !on;
  $(".build span").textContent = on ? "Assemble" : "Explore parts";
}
$(".build").onclick = () => {
  manual = true;
  explode(!apart);
};
$(".bearing").onclick = () => {
  changeStep(1);
  $(".steps button[aria-pressed=true]").focus({ preventScroll: true });
  if (small.matches)
    $(".physical").scrollIntoView({
      behavior: reduced.matches ? "instant" : "smooth",
      block: "start",
    });
};
all("[data-art]").forEach((o) => {
  if (o.dataset.still) o.poster = art[o.dataset.still];
  o.src = art[o.dataset.art];
});
tabs(".pinset", null, asset);
new ResizeObserver(([entry]) => {
  $(".plant").style.setProperty("--card-height", entry.target.offsetHeight + "px");
}).observe($(".peek"));
tabs(
  ".choices",
  chapters.slice(0, 5).map((c) => c[1]),
  activate,
);
tabs(
  ".steps",
  steps.map((c, i) => "<small>0" + (i + 1) + "</small>" + c[1] + icon(0)),
  changeStep,
);
tabs(
  ".chapters",
  chapters.map((c, i) => "<small>0" + (i + 1) + "</small>" + c[1]),
  tour,
);
tabs(".switches", null, showField);
tabs(".aitabs", null, explain);
function refresh() {
  asset(spot);
  activate(work);
  changeStep(step);
  showField(field);
  explain(proof);
  if (!$("#tour").hidden) renderTour(chapter, history.state?.pin ?? -1);
}
refresh();
matchMedia("(min-width:1101px)").addEventListener("change", () => asset(spot));
small.addEventListener("change", refresh);
const films = all("video");

let assetIndex = 1,
  metric = 0;
function record(i) {
  assetIndex = i;
  select(".pathway", i);
  $(".atlas").dataset.tab = i;
  shot(".record", ["register", "machine", "spares"][i]);
  $(".under p").textContent = [
    "Browse by location or search the register. Expand a line to see the equipment inside it.",
    "Scan M-304 to see work on the motor and its components. Check open jobs, manuals and upcoming service.",
    "See which parts fit M-304 and how many are available before you leave the storeroom.",
  ][i];
}
tabs(".pathway", ["Register", "Asset record", "Spares"], record);
$(".tag").onclick = () => openImage("machine");
$(".ticks").innerHTML = "<i></i>".repeat(60);
all(".ticks i").forEach((b, i) =>
  b.style.setProperty("--delay", i * 11 + "ms"),
);
function chart(i) {
  metric = i;
  select(".lens", i);
  const rows = [
    [
      "Backlog by priority",
      "Ten jobs are waiting. One is urgent. Open the report to see the work behind each priority.",
      ["P1", "P2", "P3", "P4"],
      [1, 3, 4, 2],
      " jobs",
      "priority",
    ],
    [
      "52 minutes stopped",
      "The drive stopped at 08:12. The crew restarted it at 09:04. Record both times against the work order.",
      ["Diagnose", "Replace bearing", "Test"],
      [12, 32, 8],
      " min",
    ],
    [
      " $248 for the repair",
      "Trace the total to time, parts and outside services. Roll component costs up to the machine.",
      ["Labour", "Parts", "Services"],
      [132, 76, 40],
      " USD",
    ],
  ];
  const [title, desc, labels, values, unit, id] = rows[i];
  $(".analysis").innerHTML =
    "<div><small>" +
    (i ? "Drive motor · M-304" : "Dallas Plant 02 · Hum report") +
    "</small><h3>" +
    title +
    "</h3><p>" +
    desc +
    '</p><button class="link">' +
    (id ? "View report screenshot" : "Explore downtime and costs") +
    icon(1) +
    '</button></div><div class="bars">' +
    labels
      .map(
        (l, j) =>
          "<div><span>" +
          l +
          "</span><b>" +
          values[j] +
          (unit === " jobs" && values[j] === 1 ? " job" : unit) +
          '</b><i style="--size:' +
          (values[j] * 100) / Math.max(...values) +
          '%"></i></div>',
      )
      .join("") +
    "</div>";
  $(".analysis button").onclick = () =>
    id ? openImage(id) : go("feature/costs");
}
tabs(".lens", ["Backlog", "Downtime", "Repair costs"], chart);

let storyIndex = 0;
function playStory(i) {
  $(".result .comparison")?.remove();
  storyIndex = i;
  select(".scenes", [1, 2, 4].indexOf(i));
  const [a, b, c, d, title, copy, action, key, artwork] = stories[i];
  $(".fed").innerHTML =
    "<div>" +
    a +
    "<strong>" +
    b +
    "</strong></div><div>" +
    c +
    "<strong>" +
    d +
    "</strong></div>";
  $(".result h3").textContent = title;
  $(".visual").innerHTML = artwork;
  $(".result p").textContent = copy;
  $(".prooflink").innerHTML =
    (key === "past"
      ? action
      : "View " + screens[key][0].toLowerCase() + " screenshot") + icon(1);
  $(".prooflink").onclick = () => {
    if (key !== "past") return openImage(key);
    const detail = $(".result .comparison");
    if (detail) {
      detail.remove();
      $(".prooflink").textContent = "Compare both repairs";
      return;
    }
    $(".result").insertAdjacentHTML(
      "beforeend",
      '<div class="comparison"><b>Motor A · Bearing</b><p>Pitting on the bearing race. The crew fitted a new 6208-2RS and checked vibration.</p><b>Motor B · Coupling</b><p>Misaligned shafts. The crew realigned them and replaced the coupling insert.</p></div>',
    );
    $(".prooflink").textContent = "Hide repair details";
  };
  if (!keys && !reduced.matches) {
    for (const [index, el] of all(".fed>div,.result,.visual").entries()) {
      el.getAnimations().forEach((x) => x.cancel());
      el.animate(
        [
          { opacity: 0.2, transform: "translateY(4px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 200,
          delay: index * 32,
          fill: "backwards",
          easing: "cubic-bezier(.2,.75,.25,1)",
        },
      );
    }
    $(".threads path").animate(
      [{ strokeDashoffset: 180 }, { strokeDashoffset: 0 }],
      { duration: 250, easing: "ease-out" },
    );
  }
}
tabs(".scenes", null, (i) => playStory([1, 2, 4][i]));
playStory(2);
shot(".askShot", "answer");
shot(".importShot", "imports");

record(1);
chart(0);
small.addEventListener("change", () => {
  record(assetIndex);
  if (!$("#productPage").hidden) renderPage(current());
});
const reveal = new IntersectionObserver((entries) =>
  entries.forEach((e) => {
    if (e.isIntersecting) {
      e.target.classList.add("arrived");
      reveal.unobserve(e.target);
    }
  }),
);
for (const el of all(".instrument,.macro,.insight")) reveal.observe(el);

const ratios = new Map(),
  paused = new Set(),
  requested = new Set(),
  failed = new Set();
const limited = () => reduced.matches || navigator.connection?.saveData;
function syncFilms() {
  const available = films.filter(
    (v) =>
      ratios.get(v) > 0 &&
      !paused.has(v) &&
      !failed.has(v) &&
      (!limited() || requested.has(v)),
  );
  const active =
    document.hidden || $("dialog[open]")
      ? null
      : available.sort(
          (a, b) =>
            Number(requested.has(b)) - Number(requested.has(a)) ||
            ratios.get(b) - ratios.get(a),
        )[0];
  for (const v of films) {
    if (v !== active) {
      if (!v.paused) v.pause();
      continue;
    }
    if (v.paused)
      v.play().catch((e) => {
        if (e.name !== "AbortError") failed.add(v);
      });
  }
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const ratio = e.intersectionRatio;
      ratios.set(e.target, ratio);
      if (!ratio) requested.delete(e.target);
    }
    syncFilms();
  },
  { threshold: [0, 0.01, 0.1, 0.25, 0.4, 0.6, 0.8, 1] },
);
for (const v of films) {
  const play = v.nextElementSibling,
    label = play.ariaLabel.slice(5);
  const state = () => {
    play.innerHTML = icon(v.paused ? 3 : 2);
    play.ariaLabel = (v.paused ? "Play " : "Pause ") + label;
  };
  v.onplay = v.onpause = state;
  play.onclick = () => {
    if (v.paused) {
      paused.delete(v);
      failed.delete(v);
      requested.clear();
      requested.add(v);
      ratios.set(v, Math.max(0.01, ratios.get(v) || 0));
    } else {
      paused.add(v);
      requested.delete(v);
    }
    syncFilms();
  };
  observer.observe(v);
}
for (const d of all("dialog")) d.addEventListener("close", syncFilms);
document.addEventListener("visibilitychange", syncFilms);
reduced.onchange = () => {
  requested.clear();
  syncFilms();
};
navigator.connection?.addEventListener("change", syncFilms);

new IntersectionObserver(
  ([e], o) => {
    if (e.intersectionRatio >= 0.33) {
      motorSeen = true;
      o.disconnect();
      if (!manual && step === 0 && !reduced.matches)
        setTimeout(() => {
          if (step === 0 && !manual) explode(true);
        }, 620);
    }
  },
  { threshold: 0.34 },
).observe($(".physical"));

function groupLinks(deep) {
  return groups
    .map(
      ([title, ...keys]) =>
        "<div><strong>" +
        title +
        "</strong>" +
        keys
          .map(
            (k) =>
              '<a href="#' +
              (deep ? "feature/" + k : targets[k]) +
              '">' +
              library[k][0] +
              "</a>",
          )
          .join("") +
        "</div>",
    )
    .join("");
}
const menu = $(".menu"),
  product = $("nav .directory"),
  mega = $("#mega"),
  viewer = $("#inspect");
mega.innerHTML =
  '<div class="groups">' +
  groupLinks(true) +
  '</div><a href="#features">All product guides ' +
  icon(0) +
  "</a>";
function fold() {
  mega.hidden = true;
  product.setAttribute("aria-expanded", "false");
}
function shut() {
  fold();
  $("nav").classList.remove("on");
  menu.setAttribute("aria-expanded", "false");
}
menu.onclick = () => {
  if ($("nav.on")) shut();
  else {
    $("nav").classList.add("on");
    menu.setAttribute("aria-expanded", "true");
  }
};
product.onclick = () => {
  if (!mega.hidden) fold();
  else {
    mega.hidden = false;
    product.setAttribute("aria-expanded", "true");
  }
};
document.addEventListener("click", (e) => {
  if (!e.target.closest("nav,.menu")) shut();
  const a = e.target.closest('a[href^="#"]');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    go(a.hash.slice(1));
  }
});
$("header").addEventListener("focusout", (e) => {
  if (e.relatedTarget && !$("header").contains(e.relatedTarget)) shut();
});
function collapse(btn) {
  btn.nextElementSibling?.classList.contains("inlineAI") &&
    btn.nextElementSibling.remove();
  btn.setAttribute("aria-expanded", "false");
}
all("[data-story]").forEach((btn) => {
  btn.setAttribute("aria-expanded", "false");
  btn.onclick = () => {
    if (btn.getAttribute("aria-expanded") === "true") {
      collapse(btn);
      return;
    }
    const [a, b, c, d, title, copy, action, key, visual] =
      stories[+btn.dataset.story];
    const box = document.createElement("div");
    box.className = "inlineAI";
    box.innerHTML =
      "<b>Hum AI</b><h4>" + title + "</h4>" + visual + "<p>" + copy + "</p>";
    const before = btn.getBoundingClientRect().top;
    if (btn.dataset.story === "5") box.querySelector("img")?.remove();
    btn.after(box);
    btn.setAttribute("aria-expanded", "true");
    const diff = btn.getBoundingClientRect().top - before;
    if (diff) scrollBy({ top: diff, behavior: "instant" });
    pulse(box);
  };
});
function current() {
  return location.hash.slice(1) || "top";
}
const originTitle = document.title;
history.scrollRestoration = "manual";
const cache = new Map();
let renderedKey;
let seq = 0;
const newId = () => Date.now() + "-" + ++seq;
function save() {
  const id = history.state?.key || newId();
  history.replaceState(
    {
      ...history.state,
      key: id,
      y: scrollY,
      view: {
        work,
        step,
        assetIndex,
        metric,
        proof,
        spot,
        field,
        storyIndex,
        rounds: $(".rounds").open,
      },
    },
    "",
  );
  cache.set(id, {
    focus: document.activeElement,
    work,
    step,
    assetIndex,
    metric,
    proof,
    spot,
    field,
    storyIndex,
    rounds: $(".rounds").open,
  });
}
function setView(mode) {
  $("main").hidden = mode !== "home";
  $("footer").hidden = mode === "tour" || mode === "trial";
  $("header").hidden = mode === "tour" || mode === "trial";
  $("#tour").hidden = mode !== "tour";
  $("#signup").hidden = mode !== "trial";
  $("#productPage").hidden = mode !== "product";
  document.title = originTitle;
}
function renderPage(hash) {
  const body = $("#productPage"),
    k = hash.split("/")[1],
    item = Object.hasOwn(library, k) && library[k];
  setView("product");
  if (!item) {
    document.title = "Product guides · Hum";
    body.innerHTML =
      '<div class="wrap catalogue"><button class="return link">← Back</button><h1>Explore Hum</h1><div class="groups">' +
      groupLinks(true) +
      "</div></div>";
    return;
  }
  const [name, question, intro, more] = item;
  document.title = name + " · Hum";
  const [img1, img2] = pairs[k];
  body.innerHTML =
    '<article class="wrap deep"><div class="trail"><button class="return link">← Back</button><a href="#features">All product guides</a></div><div class="flag">' +
    name +
    "</div><h1>" +
    question +
    "</h1><p>" +
    intro +
    '</p><div class="proofStage"><div class="pairTabs"></div><div class="detailShot"></div></div><div class="pair deepEnd"><h3>' +
    name +
    " in practice</h3><div><p>" +
    more +
    '</p><a class="link" href="#' +
    targets[k] +
    '">See ' +
    name.toLowerCase() +
    " on the homepage " +
    icon(0) +
    "</a></div></div></article>";
  tabs(".pairTabs", [labels[img1], labels[img2]], (i) => {
    select(".pairTabs", i);
    const id = pairs[k][i];
    shot(".detailShot", id, id === "interval" ? "ai" : null);
    history.replaceState({ ...history.state, detail: i }, "");
  });
  all(".pairTabs button")[history.state?.detail === 1 ? 1 : 0].click();
  if (k === "fixes") {
    const items = [
      [
        "Ask Hum",
        "Ask about the record you have open and follow the links to the answer.",
      ],
      [
        "Request triage",
        "Review suggested urgency and check for duplicate reports.",
      ],
      [
        "Similar repairs",
        "See what earlier jobs had in common, with links to the original fixes.",
      ],
      ["Draft schedules", "Fit work around crew hours and service windows."],
      [
        "Preventive plans",
        "Turn a manual or notes into a plan you can check field by field.",
      ],
      [
        "Service intervals",
        "Review proposed changes to maintenance frequency against past work.",
      ],
      [
        "Purchase requests",
        "Review suggested purchases for shortages before you order.",
      ],
      [
        "Nameplate reading",
        "Check the model and serial number Hum reads from a photo.",
      ],
      [
        "Report drafts",
        "Describe the breakdown you want and review the resulting chart.",
      ],
      [
        "Voice close-out",
        "Turn a spoken repair note into fields in the site’s language.",
      ],
    ];
    $(".deepEnd").insertAdjacentHTML(
      "beforebegin",
      '<div class="usecases">' +
        items
          .map(([a, b]) => "<div><h4>" + a + "</h4><p>" + b + "</p></div>")
          .join("") +
        "</div>",
    );
  }
}
function draw(hash, restore = false) {
  shut();
  const state = history.state || {},
    saved = restore && (cache.get(state.key) || state.view);
  renderedKey = state.key;
  let anchor;
  if (hash.startsWith("tour/")) {
    setView("tour");
    const i = Math.max(
      0,
      chapters.findIndex((c) => c[0] === hash.split("/")[1]),
    );
    renderTour(i, state.pin ?? -1);
    document.title = chapters[i][1] + " · Hum tour";
  } else if (hash === "features" || hash.startsWith("feature/"))
    renderPage(hash);
  else if (hash === "trial") {
    if (signupUrl) {
      location.replace(signupUrl);
      return;
    }
    setView("trial");
    document.title = "Cloud trial · Hum";
  } else {
    setView("home");
    if (saved) {
      if (work !== saved.work) activate(saved.work);
      if (step !== saved.step) changeStep(saved.step);
      if (assetIndex !== saved.assetIndex) record(saved.assetIndex);
      if (metric !== saved.metric) chart(saved.metric);
      if (spot !== saved.spot) asset(saved.spot);
      if (field !== saved.field) showField(saved.field);
      if (proof !== saved.proof) explain(saved.proof);
      if (storyIndex !== saved.storyIndex) playStory(saved.storyIndex);
      $(".rounds").open = saved.rounds;
    } else {
      if (hash === "work") activate(0);
      if (hash === "schedule") activate(1);
      if (hash === "purchasing") changeStep(3);
      if (hash === "inventory" || hash === "parts") changeStep(1);
      if (hash === "rounds") $(".rounds").open = true;
      if (hash === "costs") chart(2);
      if (hash === "reliability") chart(0);
    }
    anchor =
      {
        schedule: $("#work"),
        inventory: $(".partsgrid"),
        purchasing: $(".partsgrid"),
        rounds: $(".rounds"),
        costs: $(".lens"),
        repairs: $(".studio"),
      }[hash] || document.getElementById(hash);
  }
  const y =
    restore && state.y != null
      ? state.y
      : anchor
        ? anchor.getBoundingClientRect().top +
          scrollY -
          $("header").offsetHeight -
          12
        : 0;
  window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
  const focus =
    saved?.focus?.isConnected && saved.focus.getClientRects().length
      ? saved.focus
      : anchor ||
        document.querySelector(
          "#tour:not([hidden]) h3,#productPage:not([hidden]) h1,#signup:not([hidden]) h2,main:not([hidden])",
        );
  if (focus) {
    if (!focus.matches("a,button,summary")) focus.tabIndex = -1;
    focus.focus({ preventScroll: true });
  }
  syncFilms();
}
function go(hash, replace = false, extra = {}) {
  if (
    hash === "features" &&
    current().startsWith("feature/") &&
    history.state?.via === "features"
  ) {
    leave();
    return;
  }
  if (hash === current() && !replace && !hash.startsWith("tour/")) {
    draw(hash);
    return;
  }
  if (!replace) save();
  const state = {
    via: current(),
    key: newId(),
    back: replace ? !!history.state?.back : true,
    ...extra,
  };
  history[replace ? "replaceState" : "pushState"](state, "", "#" + hash);
  draw(hash);
}
function leave() {
  if (history.state?.back) history.back();
  else go("top", true);
}
function tour(i, pin = -1) {
  go("tour/" + chapters[i][0], current().startsWith("tour/"), { pin });
}
function trial() {
  if (signupUrl) location.assign(signupUrl);
  else if (current() !== "trial") go("trial");
}
all(".tour").forEach((b) => (b.onclick = () => tour(0)));
all(".trial").forEach((button) => {
  if (signupUrl) button.firstChild.textContent = "Start free trial ";
  button.onclick = trial;
});
document.addEventListener("click", (e) => {
  if (e.target.closest(".return")) leave();
});
function openImage(id) {
  save();
  history.pushState({ ...history.state, image: id }, "");
  displayImage(id);
}
function closeImage() {
  if (viewer.open) history.back();
}
viewer.oncancel = (e) => {
  e.preventDefault();
  closeImage();
};
window.onpopstate = () => {
  const state = history.state;
  if (viewer.open) viewer.close();
  if (!state?.key || state.key !== renderedKey) draw(current(), true);
  if (state?.image) displayImage(state.image);
  else syncFilms();
};
document.addEventListener("keydown", (e) => {
  if (viewer.open) return;
  if (e.key === "Escape") {
    if (!mega.hidden) {
      fold();
      product.focus();
    } else if ($("nav.on")) {
      shut();
      menu.focus();
    } else if (!$("#tour").hidden || !$("#signup").hidden) leave();
  }
  if (!$("#tour").hidden) {
    if (e.key === "ArrowRight" && chapter < 8) tour(chapter + 1);
    if (e.key === "ArrowLeft" && chapter > 0) tour(chapter - 1);
  }
});
if (!history.state || history.state.image)
  history.replaceState({ key: newId() }, "");
addEventListener("pagehide", () => {
  if (!viewer.open) save();
});
const resume = performance.getEntriesByType("navigation")[0]?.type === "reload";
draw(current(), resume);
document.fonts.ready.then(() => {
  if (!viewer.open && (location.hash || resume)) draw(current(), resume);
});
