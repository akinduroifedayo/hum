import assert from "node:assert/strict";
import { test } from "node:test";
import { moveSelects, selectRules } from "./move-selects.mjs";

const squeeze = (code) => code.replace(/\s+/g, " ").trim();

test("a select keeps its value, options and handler and takes the part (#1360)", () => {
  const { code, moved, notes } = moveSelects(`import { t } from "@hum/i18n/web";
export const Unit = ({ unit, setUnit }) => (
  <select className="hum-input" value={unit} onChange={(e) => setUnit(e.target.value)}>
    <option value="">{t("web.none")}</option>
    <optgroup label="Time"><option value="h">hours</option></optgroup>
  </select>
);`);
  assert.equal(moved, 1);
  assert.deepEqual(notes, []);
  assert.equal(
    code,
    `import { Select } from "@/select.tsx";
import { t } from "@hum/i18n/web";
export const Unit = ({ unit, setUnit }) => (
  <Select className="hum-input" value={unit} onChange={(e) => setUnit(e.target.value)}>
    <option value="">{t("web.none")}</option>
    <optgroup label="Time"><option value="h">hours</option></optgroup>
  </Select>
);`,
  );
});

test("the chevron drawn around it goes, with a wrapper that only held it", () => {
  const plain = moveSelects(
    '<Chevron>\n  <select className="hum-input has-trailing" {...control} />\n</Chevron>',
  );
  assert.equal(
    squeeze(plain.code),
    'import { Select } from "@/select.tsx"; <Select className="hum-input" {...control} />',
  );
  const box = moveSelects(
    '<div className="auth-input-wrap auth-chevron"><select className="has-trailing">{list}</select><Icon id="chevron-down" size={14} /></div>',
  );
  assert.equal(
    squeeze(box.code),
    'import { Select } from "@/select.tsx"; <Select>{list}</Select>',
  );
});

test("a wrapper with a tile or a class of its own stays", () => {
  const { code } = moveSelects(
    '<div className="auth-input-wrap auth-chevron add-site-picker"><Tile /><select>{list}</select><Icon id="chevron-down" size={14} /></div>',
  );
  assert.equal(
    squeeze(code),
    'import { Select } from "@/select.tsx"; <div className="auth-input-wrap add-site-picker"><Tile /><Select>{list}</Select></div>',
  );
});

test("a ref points at the button, and what needs a hand is named with its line", () => {
  const { code, notes } = moveSelects(
    `const box = useRef<HTMLSelectElement>(null);
const pick = (e: ChangeEvent<HTMLSelectElement>) => e.target.selectedIndex;
const a = <select ref={box} onChange={pick}><SiteOptions /></select>;
const b = <select>{sites.map((site) => <Site key={site.id} {...site} />)}</select>;
const c = <select>{any && <><option>Any</option></>}{list.map((x) => <React.Fragment key={x}><option>{x}</option></React.Fragment>)}</select>;
function Select() {}`,
    "a.tsx",
  );
  assert.match(code, /useRef<HTMLButtonElement>\(null\)/);
  assert.deepEqual(notes, [
    "a.tsx:2 reads HTMLSelectElement",
    "a.tsx:2 reads selectedIndex",
    "a.tsx:3 a component draws options: pass them instead",
    "a.tsx:4 a component draws options: pass them instead",
    "a.tsx has a Select of its own",
  ]);
});

test("a file without one is left alone, and a moved one is not moved twice", () => {
  const none = 'import { Select } from "@/select.tsx";\n<Select value="" />';
  assert.deepEqual(moveSelects(none), { code: none, moved: 0, notes: [] });
});

test("the rules that reach a select by tag are listed for the screen's classes", () => {
  const css = `/* select { } */
.pm-row :is(input, select) { height: 32px; }
@media (max-width: 700px) {
  .other select { width: 100%; }
  select { font-size: 16px; }
}
.pm-row .is-selected { color: red; }`;
  assert.deepEqual(selectRules(css, new Set(["pm-row"])), [
    "2 .pm-row :is(input, select)",
    "5 select",
  ]);
});
