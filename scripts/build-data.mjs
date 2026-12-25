// 把 data/curated/ 里的手工数据校验后，生成前端用的数据，一个年代一个文件夹：src/generated/<年份>/data-<年份>.json。
// 网页先下载选中的年代，再在后台下载别的（src/useEraData.ts）。整份的 src/generated/entities.json 只给本机的核对脚本用，不发布。
// 前端用 ?url 引入（src/data.ts），构建时 Vite 输出成带内容指纹的 assets/data-<年份>-<指纹>.json：
// 数据一改地址就变，浏览器和 CDN 不会拿旧的缓存。
// 另外带上本站生成的界线（data/curated/generated/ 里 properties.border 有值的要素，如州界）。
// 规则（见 CLAUDE.md）：每条历史数据必须有来源；精度必须标注；年份是整数，不能是 0。
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CUR = join(ROOT, "data/curated");
const OUT = join(ROOT, "src/generated");

const KINDS = new Set(["site", "admin", "region", "regime", "pass", "river", "lake", "road", "canal", "wall", "battle", "mountain", "sea", "island"]);
const PRECISIONS = new Set(["exact", "approx", "area", "disputed"]);
const LINE_COLORS = new Set(["yellow"]);
const REGIME_COLORS = new Set(["red", "yellow", "blue", "green", "purple"]); // 和 src/types.ts 的 RegimeColor 一致
const BORDER_LEVELS = new Set(["zhou", "regime"]);
// 治所 / 隶属 / 被某政权控制 / 做过某政权的都城
const RELATION_TYPES = new Set(["seat_of", "part_of", "controlled_by", "capital_of"]);
const CONFIDENCES = new Set(["documented", "approximate", "contested"]);

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
/** 有错就全列出来，停下 */
const stopIfWrong = () => {
  if (!errors.length) return;
  console.error("数据校验失败：\n  " + errors.join("\n  "));
  process.exit(1);
};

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
// 按文件名排：搜索里打分相同的结果，先后靠它（src/years.ts 的 mergeData 按同样的先后拼回去）
for (const f of readdirSync(join(CUR, "entities")).filter((f) => f.endsWith(".json")).sort()) {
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
  // 山、岛、湖的主次（见 src/types.ts）：单座的山和岛一定要写，湖可以不写；河只能写 1；城和关口只有晚一点才出现的写 3、4（成批补录的属州、县，挨得太近的城、岛，内地次要的关）；山脉、海和别的都不写
  const isRange = e.kind === "mountain" && e.states?.some((s) => s.geometry?.type === "LineString");
  const levels = e.kind === "river" ? [undefined, 1] : ["site", "pass"].includes(e.kind) ? [undefined, 3, 4] : e.kind === "lake" ? [undefined, 1, 2, 3, 4] : e.kind === "island" || (e.kind === "mountain" && !isRange) ? [1, 2, 3, 4] : [undefined];
  if (!levels.includes(e.prominence)) fail(w, `prominence 不合法：${e.prominence}`);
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
    for (const id of s.sourceIds ?? []) if (!e.sources?.includes(id)) fail(w, `states[${i}] 用了来源 ${id}，记录的 sources 里没有列（详情卡只列 sources）`);
    if (s.geometry?.ref) {
      refUsers.set(s.geometry.ref, [...(refUsers.get(s.geometry.ref) ?? []), { id: e.id, begin: s.begin, end: s.end, sourceIds: s.sourceIds ?? [] }]);
      const feat = extracts[s.geometry.ref];
      if (!feat) fail(w, `找不到几何引用 ${s.geometry.ref}`);
      else {
        s.geometryChanges = feat.properties.changes;
        // 记录里手写的 labelPoint 优先（比如自动算的位置被别的符号挡住）
        if (feat.properties.labelPoint && !s.labelPoint) s.labelPoint = feat.properties.labelPoint;
        if (feat.properties.nameSpots) s.nameSpots = feat.properties.nameSpots;
        if (generatedFileOf[s.geometry.ref]) s.generatedFile = generatedFileOf[s.geometry.ref];
        s.geometry = feat.geometry;
      }
    }
    // 山脉的名字一个字写在一个点上
    if (e.kind === "mountain" && s.geometry?.type === "LineString" && s.geometry.coordinates.length !== [...e.names[0].name].length) fail(w, `states[${i}] 是山脉，点数要和名字的字数一样`);
    if (e.kind === "lake" && s.geometry?.type !== "Point" && !s.labelPoint) fail(w, `states[${i}] 画了湖面，要有 labelPoint（名字写在哪里）`);
    if (s.prominence !== undefined && !levels.includes(s.prominence)) fail(w, `states[${i}].prominence 不合法：${s.prominence}`);
    if (s.minorLabel !== undefined && (s.minorLabel !== true || !["site", "pass"].includes(e.kind))) fail(w, `states[${i}].minorLabel 只能写 true，而且只用于 site、pass`);
    if (s.haloKm !== undefined && !(e.kind === "lake" && s.geometry?.type === "Point" && s.haloKm > 0 && (s.prominence ?? e.prominence))) fail(w, `states[${i}].haloKm 只用于分了主次、没有画湖面的湖`);
  }
  for (const r of e.relations ?? []) {
    const label = `relation→${r.target}`;
    checkYears(r, label);
    if (!RELATION_TYPES.has(r.type)) fail(w, `${label} 的 type 不合法：${r.type}`);
    if (!r.sourceIds?.length) fail(w, `${label} 没有来源`);
    for (const id of r.sourceIds ?? []) if (!sourceIds.has(id)) fail(w, `${label} 未知来源 ${id}`);
    for (const id of r.sourceIds ?? []) if (!e.sources?.includes(id)) fail(w, `${label} 用了来源 ${id}，记录的 sources 里没有列`);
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

stopIfWrong();

// ---- 按年代分文件夹 ----
// 年代的配置、一条记录放进哪几个年代、几个文件夹怎么拼回去，都和网页用同一份代码（TypeScript，由 Vite 转了再读）
const fromSrc = async (f) => (await runnerImport(join(ROOT, "src", f), { root: ROOT, configFile: false, logLevel: "error" })).module;
const { PERIODS } = await fromSrc("periods.ts");
const { erasOf, mergeData, within } = await fromSrc("years.ts");
const erasById = new Map(entities.map((e) => [e.id, erasOf(e, PERIODS)]));

// 年代配置里列的生成文件，数据里都要有；生成的几何也都要列进某个年代，不然哪个年代都不画，也放不进任何文件夹
const listed = new Set(PERIODS.flatMap((p) => p.generated));
const drawn = new Set([...entities.flatMap((e) => e.states), ...borders].flatMap((x) => x.generatedFile ?? []));
for (const f of listed) if (!drawn.has(f)) fail("src/periods.ts", `generated 列了 ${f}，但数据里没有这个文件生成的几何`);
for (const f of drawn) if (!listed.has(f)) fail("src/periods.ts", `生成的几何 ${f} 没有列进任何年代的 generated，地图上不会画`);
// 图上城的等级靠关系算，每个年代只看自己的文件夹：关系在某个年代有效，两头在那个年代都要有
for (const e of entities)
  for (const r of e.relations)
    for (const p of PERIODS.filter((p) => within(r, p.year)))
      for (const id of [e.id, r.target])
        if (!erasById.get(id).includes(p)) fail(e.id, `关系→${r.target} 在 ${p.year} 年有效，但 ${id} 的主名不到这一年`);
stopIfWrong();

// 几个年代共用的地方（如建业和南京）每个文件夹里都有；来源表和界线只放自己用到的
const fileOf = (p) => join(OUT, String(p.year), `data-${p.year}.json`);
const cites = (es, bs) => new Set([...es.flatMap((e) => [e.sources, ...[...e.states, ...e.relations].map((x) => x.sourceIds)]), ...bs.map((b) => b.sourceIds)].flat());
const sizes = PERIODS.map((p) => {
  const es = entities.filter((e) => erasById.get(e.id).includes(p));
  const bs = borders.filter((b) => (b.generatedFile ? p.generated.includes(b.generatedFile) : within(b, p.year)));
  const cited = cites(es, bs);
  const text = JSON.stringify({ entities: es, sources: sources.filter((s) => cited.has(s.id)), borders: bs });
  mkdirSync(dirname(fileOf(p)), { recursive: true });
  writeFileSync(fileOf(p), text);
  return `${p.year} 年 ${es.length} 条、${Math.round(Buffer.byteLength(text) / 1000)} KB`;
});
// 配置里已经没有的年代，文件夹要删掉，不然会一起发布
for (const d of readdirSync(OUT)) if (/^-?\d+$/.test(d) && !PERIODS.some((p) => String(p.year) === d)) rmSync(join(OUT, d), { recursive: true });
writeFileSync(join(OUT, "entities.json"), JSON.stringify({ entities, sources, borders }));

// 读回来拼上，和整份比：少了、变了、记录的先后不一样，都停下来，不发布
const back = mergeData(PERIODS.map((p) => JSON.parse(readFileSync(fileOf(p), "utf8"))));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wrong = "分进各年代的文件夹再拼回去，和原来不一样";
const at = entities.findIndex((e, k) => !same(e, back.entities[k]));
if (at >= 0 || back.entities.length !== entities.length) fail(entities[at]?.id ?? "记录", `${wrong}（原来 ${entities.length} 条，拼回去 ${back.entities.length} 条，从这一条开始对不上）`);
const lost = (all, got) => all.filter((x) => !same(x, got.find((y) => y.id === x.id)));
const cited = cites(entities, borders);
for (const x of [...lost(borders, back.borders), ...lost(sources.filter((s) => cited.has(s.id)), back.sources)]) fail(x.id, wrong);
stopIfWrong();

console.log(`build-data：${entities.length} 条记录，${sources.length} 个来源，${borders.length} 条界线 → src/generated/（${sizes.join("；")}）`);
