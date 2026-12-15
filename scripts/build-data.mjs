// 把 data/curated/ 里的手工数据校验后，生成前端用的 src/generated/entities.json。
// 前端用 ?url 引入它（src/data.ts），构建时 Vite 输出成带内容指纹的 assets/entities-<指纹>.json：
// 数据一改地址就变，浏览器和 CDN 不会拿旧的缓存。
// 另外带上本站生成的界线（data/curated/generated/ 里 properties.border 有值的要素，如州界）。
// 规则（见 CLAUDE.md）：每条历史数据必须有来源；精度必须标注；年份是整数，不能是 0。
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CUR = join(ROOT, "data/curated");
const OUT = join(ROOT, "src/generated");

const KINDS = new Set(["site", "admin", "region", "regime", "pass", "river", "lake", "road", "canal", "wall", "battle"]);
const PRECISIONS = new Set(["exact", "approx", "area", "disputed"]);
const LINE_COLORS = new Set(["yellow"]);
const REGIME_COLORS = new Set(["red"]);
const BORDER_LEVELS = new Set(["zhou", "regime"]);
// 治所 / 隶属 / 被某政权控制 / 做过某政权的都城
const RELATION_TYPES = new Set(["seat_of", "part_of", "controlled_by", "capital_of"]);
const CONFIDENCES = new Set(["documented", "approximate", "contested"]);

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);

const sources = JSON.parse(readFileSync(join(CUR, "sources.json"), "utf8"));
const sourceIds = new Set(sources.map((s) => s.id));

// 按编号摘出的 CHGIS 几何（data/curated/extracts/，现在没有，见该目录的 README）
const extracts = {};
// 以及本站生成的几何（data/curated/generated/，如各州约略范围）。记下文件名：前端只在把这个文件列进配置的年代画它（src/periods.ts）
const generatedFileOf = {};
for (const d of ["extracts", "generated"]) {
  const dir = join(CUR, d);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".geojson"))) {
    const fc = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const name = f.replace(/\.geojson$/, "");
    for (const feat of fc.features) {
      extracts[`${name}#${feat.id}`] = feat;
      if (d === "generated") generatedFileOf[`${name}#${feat.id}`] = name;
    }
  }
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
// 每个几何引用被哪条记录的哪一段用到：界线要跟着它两边的范围走
const refUsers = new Map();
for (const e of entities) {
  const w = e.id ?? "(无 id)";
  if (!e.id) fail(w, "缺少 id");
  if (ids.has(e.id)) fail(w, "id 重复");
  ids.add(e.id);
  if (!KINDS.has(e.kind)) fail(w, `kind 不合法：${e.kind}`);
  if (!e.names?.length) fail(w, "没有名称");
  if (e.lineColor !== undefined && !LINE_COLORS.has(e.lineColor)) fail(w, `lineColor 不合法：${e.lineColor}`);
  if (e.color !== undefined && (!REGIME_COLORS.has(e.color) || e.kind !== "regime")) fail(w, `color 不合法：${e.color}（只用于政权）`);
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
      refUsers.set(s.geometry.ref, [...(refUsers.get(s.geometry.ref) ?? []), { id: e.id, begin: s.begin, end: s.end, sourceIds: s.sourceIds ?? [] }]);
      const feat = extracts[s.geometry.ref];
      if (!feat) fail(w, `找不到几何引用 ${s.geometry.ref}`);
      else {
        s.geometryChanges = feat.properties.changes;
        // 记录里手写的 labelPoint 优先（比如自动算的位置被别的符号挡住）
        if (feat.properties.labelPoint && !s.labelPoint) s.labelPoint = feat.properties.labelPoint;
        if (generatedFileOf[s.geometry.ref]) s.generatedFile = generatedFileOf[s.geometry.ref];
        s.geometry = feat.geometry;
      }
    }
  }
  for (const r of e.relations ?? []) {
    const label = `relation→${r.target}`;
    checkYears(r, label);
    if (!RELATION_TYPES.has(r.type)) fail(w, `${label} 的 type 不合法：${r.type}`);
    if (!r.sourceIds?.length) fail(w, `${label} 没有来源`);
    for (const id of r.sourceIds ?? []) if (!sourceIds.has(id)) fail(w, `${label} 未知来源 ${id}`);
    if (r.type === "capital_of" && e.kind !== "site") fail(w, "capital_of（做过都城）只能写在城址记录上");
  }
}
const entityById = new Map(entities.map((e) => [e.id, e]));
for (const e of entities)
  for (const r of e.relations ?? []) {
    const t = entityById.get(r.target);
    if (!t) fail(e.id, `关系指向不存在的 ${r.target}`);
    else if (r.type === "capital_of") {
      // 做过都城：target 是政权，年份要落在这个政权存在的年份里
      if (t.kind !== "regime") fail(e.id, `capital_of 要指向政权，${r.target} 不是`);
      else if (!t.names.some((n) => !n.alias && n.begin <= r.begin && r.end <= n.end))
        fail(e.id, `做都城的年份 ${r.begin}–${r.end} 超出了 ${r.target} 存在的年份`);
    }
  }

// 界线：本站从约略范围算出来的（州与州之间、政权与外面之间），refs 写明它是哪几块范围的边。
// 哪几年画，取两边记录年代的交集；来源取两边的来源
const borders = [];
for (const [key, feat] of Object.entries(extracts)) {
  const level = feat.properties?.border;
  if (level === undefined) continue;
  if (!BORDER_LEVELS.has(level)) fail(key, `border 不合法：${level}`);
  const conf = feat.properties.confidence;
  if (conf !== undefined && !CONFIDENCES.has(conf)) fail(key, `confidence 不合法：${conf}`);
  const refs = feat.properties.refs ?? [];
  if (!refs.length) fail(key, "界线没有写 refs（它是哪几块范围的边）");
  const sides = refs.map((r) => {
    const users = refUsers.get(r) ?? [];
    if (users.length !== 1) fail(key, `界线引用的 ${r} 应该恰好有一条记录用到，现在有 ${users.length} 条`);
    return users[0];
  });
  if (!sides.length || sides.some((x) => !x)) continue;
  const begin = Math.max(...sides.map((x) => x.begin));
  const end = Math.min(...sides.map((x) => x.end));
  if (begin > end) fail(key, "界线两边的范围年代不重叠");
  borders.push({
    id: key,
    level,
    confidence: conf,
    between: sides.map((x) => x.id),
    begin,
    end,
    sourceIds: [...new Set(sides.flatMap((x) => x.sourceIds))],
    changes: feat.properties.changes,
    generatedFile: generatedFileOf[key],
    geometry: feat.geometry,
  });
}

if (errors.length) {
  console.error("数据校验失败：\n  " + errors.join("\n  "));
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "entities.json"), JSON.stringify({ entities, sources, borders }));
console.log(`build-data：${entities.length} 条记录，${sources.length} 个来源，${borders.length} 条界线 → src/generated/entities.json`);
