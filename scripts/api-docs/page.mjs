// Lays the reference out as one HTML page. No script, picture, font or link
// leaves the install that serves it.

/** @param {unknown} value */
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** @param {string} text */
const inline = (text) =>
  text
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.startsWith("`") && part.length > 1
        ? `<code>${esc(part.slice(1, -1))}</code>`
        : esc(part)
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.+?)\*/g, "<em>$1</em>")
            .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
    )
    .join("");

/** @param {string} text */
function markdown(text) {
  return text
    .split(/(```[\s\S]*?```)/)
    .flatMap((part) => {
      if (part.startsWith("```"))
        return [
          `<pre tabindex="0"><code>${esc(part.replace(/^```\w*\n|\n?```$/g, ""))}</code></pre>`,
        ];
      return part.split(/\n{2,}/).map((block) => {
        const lines = block.trim();
        if (lines === "") return "";
        const heading = /^## (.+)$/.exec(lines);
        if (heading)
          return `<h2 id="${slug(heading[1])}">${inline(heading[1])}</h2>`;
        if (lines.startsWith("- "))
          return `<ul>${lines
            .slice(2)
            .split(/\n- /)
            .map((item) => `<li>${inline(item)}</li>`)
            .join("")}</ul>`;
        return `<p>${inline(lines)}</p>`;
      });
    })
    .filter(Boolean)
    .join("\n");
}

/** @param {string} text */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-|-$/g, "");

const REF = "#/components/schemas/";
/** @param {string} name */
const typeId = (name) => `type-${slug(name)}`;

/** A schema in a few words, with a link to each shared type. @param {any} schema @returns {string} */
function typeOf(schema) {
  if (schema.$ref) {
    const name = schema.$ref.slice(REF.length);
    return `<a href="#${typeId(name)}">${esc(name)}</a>`;
  }
  if (schema.allOf) return typeOf(schema.allOf[0]);
  const options = schema.oneOf ?? schema.anyOf;
  if (options) return options.map(typeOf).join(" or ");
  if (schema.enum && schema.enum.length > 0)
    return schema.enum
      .map((v) => `<code>${esc(v === null ? "null" : v)}</code>`)
      .join(" or ");
  if (schema.type === "array") return `list of ${typeOf(schema.items ?? {})}`;
  const types = [schema.type ?? "any value"].flat();
  return types
    .map((t) =>
      t === "string" && schema.format === "binary"
        ? "file"
        : t === "string" && schema.format
          ? `string (${esc(schema.format)})`
          : esc(t),
    )
    .join(" or ");
}

/** @param {any} schema */
function limitsOf(schema) {
  return [
    schema.minimum !== undefined && `At least ${schema.minimum}.`,
    schema.maximum !== undefined && `At most ${schema.maximum}.`,
    schema.minLength > 1 && `At least ${schema.minLength} characters.`,
    schema.maxLength !== undefined && `At most ${schema.maxLength} characters.`,
    schema.default !== undefined && `Default: ${schema.default}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The object whose fields sit inside this schema, when it is written in place. @param {any} schema */
const nested = (schema) => {
  const at = schema.type === "array" ? (schema.items ?? {}) : schema;
  if (at.properties || typeof at.additionalProperties === "object") return [at];
  return (at.oneOf ?? at.anyOf ?? []).filter((s) => s.properties);
};

/** @param {{ name: string, type: string, note: string, required: boolean }[]} rows */
const table = (rows) =>
  `<div class="scroll" tabindex="0"><table><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">What it is</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><th scope="row"><code>${esc(r.name)}</code>${r.required ? "" : " <small>optional</small>"}</th><td>${r.type}</td><td>${r.note}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;

/** Every field of a schema, those of objects inside it as `a.b`. @param {any} schema @param {string} [under] @returns {any[]} */
function fieldsOf(schema, under = "") {
  const required = new Set(schema.required ?? []);
  const own = Object.entries(schema.properties ?? {}).flatMap(
    ([name, held]) => {
      const at = under + name;
      return [
        {
          name: at,
          type: typeOf(held),
          required: required.has(name),
          note: inline(
            [held.description, limitsOf(held)].filter(Boolean).join(" "),
          ),
        },
        ...nested(held).flatMap((inside) =>
          fieldsOf(inside, `${at}${held.type === "array" ? "[]" : ""}.`),
        ),
      ];
    },
  );
  if (typeof schema.additionalProperties === "object")
    own.push({
      name: `${under}<name>`,
      type: typeOf(schema.additionalProperties),
      required: true,
      note: "One for each name.",
    });
  return own;
}

/** A body: a link to its type, or its fields. @param {any} schema @returns {string} */
function bodyOf(schema) {
  if (schema.allOf) {
    const [held, page] = schema.allOf;
    return `${bodyOf(held)}<p>Also has <code>next_cursor</code>: ${inline(page.properties.next_cursor.description)}</p>`;
  }
  const options = schema.oneOf ?? schema.anyOf;
  if (options)
    return options
      .map(
        (option, i) =>
          `<p>${esc(option.title ?? (i === 0 ? "Either" : "Or"))}:</p>${bodyOf(option)}`,
      )
      .join("");
  const fields = schema.$ref ? [] : fieldsOf(schema);
  const note = schema.description ? ` ${inline(schema.description)}` : "";
  return fields.length > 0
    ? `${note && `<p>${note}</p>`}${table(fields)}`
    : `<p>${typeOf(schema)}.${note}</p>`;
}

const REASONS = {
  200: "OK",
  202: "Accepted",
  206: "Partial Content",
  304: "Not Modified",
  503: "Service Unavailable",
};
/** @param {any} reference @param {string} path @param {string} verb @param {any} call */
function callSection(reference, path, verb, call) {
  const messages = new Map(
    reference["x-hum-errors"].map((e) => [e.code, e.message]),
  );
  const id = call.operationId;
  const access = call["x-hum-access"];
  const responses = Object.entries(call.responses).filter(([, r]) => !r.$ref);
  const good = responses.filter(
    ([, r]) => !r["x-hum-errors"] && !r["x-hum-rpc-error"],
  );
  const rpcErrors = responses.filter(([, r]) => r["x-hum-rpc-error"]);
  const errors = responses.flatMap(([status, r]) =>
    (r["x-hum-errors"] ?? []).map((e) => ({ status, ...e })),
  );
  const content = call.requestBody?.content["application/json"].schema;
  const places = { path: "Path", query: "Query", header: "Header" };
  return `<section class="call" id="${id}">
<h3><a href="#${id}"><span class="verb">${verb.toUpperCase()}</span> <code>${esc(path).replaceAll("/", "/<wbr>")}</code></a></h3>
<p>${inline(call.summary)}${call.description ? ` ${inline(call.description)}` : ""}</p>
<dl><dt>Role</dt><dd>${inline(access.words)}</dd>${access.write ? `<dt>Proposal or grant</dt><dd>${inline(access.write)}</dd>` : ""}${
    call["x-hum-mcp-tools"]
      ? `<dt>MCP tool</dt><dd>${call["x-hum-mcp-tools"].map((n) => `<a href="#tool-${n}"><code>${n}</code></a>`).join(", ")}</dd>`
      : ""
  }</dl>
${call.parameters ? `<h4>Takes</h4>${table(call.parameters.map((p) => ({ name: p.name, type: typeOf(p.schema), required: p.required, note: `${places[p.in]}. ${inline(p.description)} ${esc(limitsOf(p.schema))}` })))}` : ""}
${content ? `<h4>JSON body${call.requestBody.required ? "" : " <small>optional</small>"}</h4>${bodyOf(content)}` : ""}
<h4>Returns</h4>
${
  good.length === 0
    ? "<p>Only errors.</p>"
    : good
        .map(([status, r]) => {
          const kinds = Object.entries(r.content ?? {});
          const files = kinds
            .filter(([type]) => type !== "application/json")
            .map(([type]) => `<code>${type}</code>`);
          const json = r.content?.["application/json"];
          const example = json?.example
            ? `<details><summary>Example response</summary><pre tabindex="0"><code>${esc(JSON.stringify(json.example, null, 2))}</code></pre></details>`
            : "";
          return `<p><strong>${status} ${REASONS[status] ?? ""}</strong> ${inline(r.description)}${files.length > 0 ? ` A file: ${files.join(" or ")}.` : ""}</p>${json ? bodyOf(json.schema) : ""}${example}`;
        })
        .join("\n")
}
<h4>Errors</h4>
${rpcErrors.map(([status, r]) => `<p><strong>${status}</strong> ${esc(r.description)}</p>${bodyOf(r.content["application/json"].schema)}`).join("\n")}
${
  call.security?.length === 0
    ? "<p>None of its own.</p>"
    : `<ul>${errors
        .map(
          (e) =>
            `<li><strong>${e.status}</strong> <code>${e.code}</code>: ${esc(messages.get(e.code))}${e.fields ? ` Also has ${e.fields.map((f) => `<code>${esc(f)}</code>`).join(", ")}.` : ""}</li>`,
        )
        .join(
          "",
        )}<li>And <a href="#errors-any-call">those any call can give</a>.</li></ul>`
}
</section>`;
}

const STYLE = `
:root{color-scheme:light dark;font:16px/1.5 system-ui,sans-serif}
*{box-sizing:border-box}
body{margin:0;display:grid;grid-template-columns:19rem minmax(0,1fr)}
nav{position:sticky;top:0;height:100vh;overflow:auto;padding:1rem;border-right:1px solid color-mix(in srgb,CanvasText 20%,Canvas);font-size:.875rem}
nav ul{list-style:none;margin:0;padding:0 0 .5rem .75rem}
nav a{display:block}nav a,nav summary{padding:.25rem 0;overflow-wrap:anywhere}
main{padding:1.5rem 2rem 4rem;max-width:62rem;min-width:0;overflow-wrap:anywhere}
h1{margin:0 0 .5rem}h2{margin:3rem 0 .5rem}h3{margin:0 0 .5rem;font-size:1.0625rem;overflow-wrap:anywhere}h4{margin:1rem 0 .25rem;font-size:.9375rem}
p,ul{margin:.5rem 0}
h3 a{color:inherit;text-decoration:none}h3 a:hover{text-decoration:underline}
section{padding:1.25rem 0;border-top:1px solid color-mix(in srgb,CanvasText 20%,Canvas);scroll-margin-top:0}
section:target,tr:target{background:color-mix(in srgb,Highlight 18%,Canvas)}
code,pre{font-family:ui-monospace,monospace;font-size:.875em;overflow-wrap:anywhere}
pre{overflow:auto;padding:.75rem;background:color-mix(in srgb,CanvasText 7%,Canvas);overflow-wrap:normal}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.875rem}
th,td{text-align:left;vertical-align:top;padding:.375rem .75rem .375rem 0;border-bottom:1px solid color-mix(in srgb,CanvasText 14%,Canvas);font-weight:inherit;min-width:7rem}
thead th{font-weight:600}
dl{margin:.5rem 0;display:grid;grid-template-columns:max-content minmax(0,1fr);gap:.25rem 1rem}dt{font-weight:600}dd{margin:0}
.verb{font-weight:700}
@media(pointer:coarse){nav a,summary{min-height:44px}main summary{padding:.625rem 0}}
@media(max-width:800px){body{display:block}nav{position:static;height:auto;max-height:min(32vh,16rem);border-right:0;border-bottom:1px solid color-mix(in srgb,CanvasText 20%,Canvas)}nav a,nav summary{padding:.625rem 0}main{padding:1rem}h2{margin-top:2rem}
dl{display:block}dd{margin:0 0 .5rem}
table,tbody,tr,td,tbody th{display:block}thead{display:none}tr{padding:.5rem 0;border-bottom:1px solid color-mix(in srgb,CanvasText 14%,Canvas)}th,td{border:0;padding:.125rem 0;min-width:0}}
`;

/** @param {any} reference */
export function renderPage(reference) {
  const calls = Object.entries(reference.paths).flatMap(([path, verbs]) =>
    Object.entries(verbs).map(([verb, call]) => ({ path, verb, call })),
  );
  const areas = reference.tags.map(({ name }) => ({
    name,
    id: `area-${slug(name)}`,
    calls: calls.filter(({ call }) => call.tags[0] === name),
  }));
  const guide = [...reference.info.description.matchAll(/^## (.+)$/gm)].map(
    ([, title]) => title,
  );
  const anyCall = Object.values(reference.components.responses).flatMap((r) =>
    r["x-hum-errors"].map((e) => ({ status: r["x-hum-status"], ...e })),
  );
  const messages = new Map(
    reference["x-hum-errors"].map((e) => [e.code, e.message]),
  );
  const callOf = (key) => {
    const [verb, route] = key.split(" ");
    const path = route.replace(/:(\w+)/g, "{$1}");
    return `<a href="#${reference.paths[path][verb.toLowerCase()].operationId}"><code>${verb} ${esc(path)}</code></a>`;
  };
  const link = (id, title) => `<li><a href="#${id}">${title}</a></li>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hum API, version ${esc(reference.info.version)}</title>
<style>${STYLE}</style>
</head>
<body>
<nav aria-label="Contents" tabindex="0">
<strong>Contents</strong>
<ul>${guide.map((title) => link(slug(title), esc(title))).join("")}</ul>
<strong>Calls</strong>
${areas
  .map(
    (area) =>
      `<details><summary>${esc(area.name)}</summary><ul>${area.calls
        .map(({ path, verb, call }) =>
          link(
            call.operationId,
            `${verb.toUpperCase()} ${esc(path.replace("/api/sites/{siteId}/", "…/"))}`,
          ),
        )
        .join("")}</ul></details>`,
  )
  .join("\n")}
<ul>${link("mcp-tools", "MCP tools")}${link("events", "Event names")}${link("error-codes", "Error codes")}${link("types", "Types")}${link("changelog", "Changelog")}</ul>
</nav>
<main>
<h1>Hum API, version ${esc(reference.info.version)}</h1>
<p>What an outside program can do with this Hum, built from the code of the version it runs. Also as <a href="/api/openapi.json">OpenAPI</a>, for tools that read it.</p>
${markdown(reference.info.description)}
<h2 id="calls">Calls</h2>
<p>Every call a key can make. Send JSON as <code>Content-Type: application/json</code>.</p>
<h3 id="errors-any-call">Errors any call can give</h3>
<ul>${anyCall.map((e) => `<li><strong>${e.status}</strong> <code>${e.code}</code>: ${esc(messages.get(e.code))}</li>`).join("")}</ul>
${areas.map((area) => `<h2 id="${area.id}">${esc(area.name)}</h2>\n${area.calls.map(({ path, verb, call }) => callSection(reference, path, verb, call)).join("\n")}`).join("\n")}
<h2 id="mcp-tools">MCP tools</h2>
${reference["x-hum-mcp-tools"]
  .map(
    (
      tool,
    ) => `<section id="tool-${tool.name}"><h3><a href="#tool-${tool.name}"><code>${tool.name}</code></a></h3>
<p>${inline(tool.description)}</p><p>${tool.calls ? `The move selects one of these calls, with its role, grant and errors: ${tool.calls.map(callOf).join(", ")}.` : `Makes the call ${callOf(tool.call)}, with its role, grant and errors.`}</p>${table(fieldsOf(tool.input))}</section>`,
  )
  .join("\n")}
<h2 id="events">Event names</h2>
<p>Every event a webhook can pick. It is sent the ones its Admin picks, as far as its account’s role may see them.</p>
<div class="scroll" tabindex="0"><table><thead><tr><th scope="col">Name</th><th scope="col">What happened</th><th scope="col">Record</th></tr></thead><tbody>${reference[
    "x-hum-events"
  ]
    .map(
      (e) =>
        `<tr id="event-${e.name}"><th scope="row"><a href="#event-${e.name}"><code>${e.name}</code></a></th><td>${esc(e.description)}${e.webhook_only ? " For webhooks only: no call with a key names it." : ""}</td><td>${e.record.map((r) => `<code>${r}</code>`).join(" or ")}</td></tr>`,
    )
    .join("")}</tbody></table></div>
<h2 id="error-codes">Error codes</h2>
<div class="scroll" tabindex="0"><table><thead><tr><th scope="col">Code</th><th scope="col">Message</th></tr></thead><tbody>${reference[
    "x-hum-errors"
  ]
    .map(
      (e) =>
        `<tr id="error-${e.code}"><th scope="row"><code>${e.code}</code></th><td>${esc(e.message)}</td></tr>`,
    )
    .join("")}</tbody></table></div>
<h2 id="types">Types</h2>
${Object.entries(reference.components.schemas)
  .map(
    ([name, schema]) =>
      `<section id="${typeId(name)}"><h3><a href="#${typeId(name)}">${esc(name)}</a></h3>${bodyOf(schema)}</section>`,
  )
  .join("\n")}
<h2 id="changelog">Changelog</h2>
<p>Newest first. A removal or a change is listed here at least 90 days before it happens.</p>
${reference["x-hum-changelog"].map(({ title, text }) => `<h3>${esc(title)}</h3>${markdown(text)}`).join("\n")}
</main>
</body>
</html>
`;
}
