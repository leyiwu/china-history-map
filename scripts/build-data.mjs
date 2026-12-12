// 把 data/curated/ 里的手工数据校验后，生成前端用的 public/data/entities.json。
// 规则（见 CLAUDE.md）：每条历史数据必须有来源；精度必须标注；年份是整数，不能是 0。
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CUR = join(ROOT, "data/curated");
const OUT = join(ROOT, "public/data");

const KINDS = new Set(["site", "admin", "region", "regime", "pass", "river", "lake", "road", "canal", "wall", "battle"]);
const PRECISIONS = new Set(["exact", "approx", "area", "disputed"]);
const LINE_COLORS = new Set(["yellow"]);
const FILL_COLORS = new Set(["red"]);

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);

const sources = JSON.parse(readFileSync(join(CUR, "sources.json"), "utf8"));
const sourceIds = new Set(sources.map((s) => s.id));

// 已摘取的 CHGIS 几何（只含指定记录，见 scripts/extract_chgis.py）
const extracts = {};
// 以及本站生成的几何（data/curated/generated/，如十三州约略范围）
for (const dir of ["extracts", "generated"].map((d) => join(CUR, d))) for (const f of readdirSync(dir).filter((f) => f.endsWith(".geojson"))) {
  const fc = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const name = f.replace(/\.geojson$/, "");
  for (const feat of fc.features) extracts[`${name}#${feat.id}`] = feat;
}

const entities = [];
for (const f of readdirSync(join(CUR, "entities")).filter((f) => f.endsWith(".json"))) {
  const v = JSON.parse(readFileSync(join(CUR, "entities", f), "utf8"));
  for (const e of Array.isArray(v) ? v : [v]) {
    if (e.id && f !== `${e.id}.json`) errors.push(`${f}: 文件名应为 ${e.id}.json`);
    entities.push(e);
  }
}
const ids = new Set();
for (const e of entities) {
  const w = e.id ?? "(无 id)";
  if (!e.id) fail(w, "缺少 id");
  if (ids.has(e.id)) fail(w, "id 重复");
  ids.add(e.id);
  if (!KINDS.has(e.kind)) fail(w, `kind 不合法：${e.kind}`);
  if (!e.names?.length) fail(w, "没有名称");
  if (e.lineColor !== undefined && !LINE_COLORS.has(e.lineColor)) fail(w, `lineColor 不合法：${e.lineColor}`);
  if (e.fillColor !== undefined && (!FILL_COLORS.has(e.fillColor) || e.kind !== "regime")) fail(w, `fillColor 不合法：${e.fillColor}（只用于政权）`);
  if (e.minorLabel !== undefined && (e.minorLabel !== true || !["site", "pass"].includes(e.kind))) fail(w, "minorLabel 只能写 true，而且只用于 site、pass");
  e.states ??= []; // 位置待考的记录可以没有 states
  e.relations ??= [];
  if (!e.sources?.length) fail(w, "没有来源");
  for (const s of e.sources ?? []) if (!sourceIds.has(s)) fail(w, `未知来源 ${s}`);
  const checkYears = (o, label) => {
    for (const k of ["begin", "end"]) {
      if (!Number.isInteger(o[k])) fail(w, `${label}.${k} 不是整数`);
      if (o[k] === 0) fail(w, `${label}.${k} 为 0（公元 0 年不存在）`);
    }
    if (o.begin > o.end) fail(w, `${label} 开始年份晚于结束年份`);
  };
  e.names.forEach((n, i) => checkYears(n, `names[${i}]`));
  for (const [i, n] of e.names.entries()) {
    if (n.nearby && !n.alias) fail(w, `names[${i}] 是附近的小地点，要同时标 alias`);
    if (!n.seat) continue;
    if (e.kind !== "admin") fail(w, `names[${i}] 是治所县名，但记录不是行政辖区`);
    if (i === 0) fail(w, "主名不能是治所县名");
    if (n.alias) fail(w, `names[${i}] 不能同时是别名和治所县名`);
  }
  for (const [i, s] of (e.states ?? []).entries()) {
    checkYears(s, `states[${i}]`);
    if (!PRECISIONS.has(s.precision)) fail(w, `states[${i}].precision 不合法`);
    if (!s.sourceIds?.length) fail(w, `states[${i}] 没有来源`);
    for (const id of s.sourceIds ?? []) if (!sourceIds.has(id)) fail(w, `states[${i}] 未知来源 ${id}`);
    if (s.geometry?.ref) {
      const feat = extracts[s.geometry.ref];
      if (!feat) fail(w, `找不到几何引用 ${s.geometry.ref}`);
      else {
        s.geometryChanges = feat.properties.changes;
        // 记录里手写的 labelPoint 优先（比如自动算的位置被别的符号挡住）
        if (feat.properties.labelPoint && !s.labelPoint) s.labelPoint = feat.properties.labelPoint;
        s.geometry = feat.geometry;
      }
    }
  }
  for (const r of e.relations ?? []) checkYears(r, `relation→${r.target}`);
}
for (const e of entities)
  for (const r of e.relations ?? []) if (!ids.has(r.target)) fail(e.id, `关系指向不存在的 ${r.target}`);

if (errors.length) {
  console.error("数据校验失败：\n  " + errors.join("\n  "));
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "entities.json"), JSON.stringify({ entities, sources }));
console.log(`build-data：${entities.length} 条记录，${sources.length} 个来源 → public/data/entities.json`);
