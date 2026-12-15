import MiniSearch from "minisearch";
import * as OpenCC from "opencc-js/t2cn";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Border, Dataset, Entity, GeoState, NameRecord } from "./types";
import type { Period } from "./periods";
import { KIND_LABEL, PRECISION_LABEL, TOWN_LEVELS } from "./config";
// 数据文件由 scripts/build-data.mjs 生成。用 ?url 引入，构建时 Vite 把它输出成带内容指纹的 assets/entities-<指纹>.json，
// 数据一改地址就变（2026-12-13 线上固定地址的 data/entities.json 被 GitHub Pages 发成 0 字节，重新部署也换不掉）
import DATA_URL from "./generated/entities.json?url";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 读数据。拿到空文件、坏文件或网络出错时，绕过浏览器缓存再试两次；还不行就给读者一句中文提示 */
export async function loadDataset(): Promise<Dataset> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(1500 * attempt);
    try {
      const res = await fetch(DATA_URL, attempt ? { cache: "reload" } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return JSON.parse(await res.text()) as Dataset;
    } catch (e) {
      console.error(`加载数据失败（第 ${attempt + 1} 次）`, e);
    }
  }
  throw new Error("数据没有加载完整，可能是网站刚更新。请过几分钟再刷新。");
}

const within = (o: { begin: number; end: number }, year: number) => o.begin <= year && year <= o.end;

/**
 * 一个年代看得到的数据：本站生成的几何（各级政区的约略范围、界线）只用这个年代配置里列出的文件（periods.ts 的 generated），
 * 别的年代的文件不画，哪怕年份对得上。列出的文件都在时，原样返回。
 */
export function periodData(data: Dataset, p: Period): Dataset {
  const ok = (file?: string) => !file || p.generated.includes(file);
  return {
    ...data,
    entities: data.entities.map((e) => (e.states.every((s) => ok(s.generatedFile)) ? e : { ...e, states: e.states.filter((s) => ok(s.generatedFile)) })),
    borders: data.borders.filter((b) => ok(b.generatedFile)),
  };
}

export const stateAt = (e: Entity, year: number): GeoState | undefined => e.states.find((s) => within(s, year));

const mainNames = (e: Entity) => e.names.filter((n) => !n.alias && !n.seat);

/** 这一年还没有、以后才有的地方：主名都从这一年以后开始 */
export const notYet = (e: Entity, year: number) => {
  const main = mainNames(e);
  return main.length > 0 && main.every((n) => n.begin > year);
};

/** 这一年已经没有的地方：主名到这一年以前都结束了 */
export const gone = (e: Entity, year: number) => {
  const main = mainNames(e);
  return main.length > 0 && main.every((n) => n.end < year);
};

/** 这一年在不在（按主名的年份） */
export const existsAt = (e: Entity, year: number) => mainNames(e).some((n) => within(n, year));

/** 飞过去、画圈、显示坐标用的位置：当年的位置；以后才有的地方，取它最早的位置；已经没有的，取它最后的位置 */
export const placeAt = (e: Entity, year: number): GeoState | undefined =>
  stateAt(e, year) ??
  (notYet(e, year) ? [...e.states].sort((a, b) => a.begin - b.begin)[0] : gone(e, year) ? [...e.states].sort((a, b) => b.end - a.end)[0] : undefined);

export const nameAt = (e: Entity, year: number): NameRecord =>
  mainNames(e).find((n) => within(n, year)) ??
  (notYet(e, year)
    ? mainNames(e)[0]
    : gone(e, year)
      ? [...mainNames(e)].sort((a, b) => b.end - a.end)[0]
      : e.names.find((n) => !n.seat && !n.nearby && within(n, year))) ??
  e.names[0];

export const formatYear = (y: number) => (y < 0 ? `前${-y}` : `${y}`);
export const formatRange = (b: number, e: number) => (b === e ? formatYear(b) : `${formatYear(b)}–${formatYear(e)}`);

/** 地图标签：主名称，加上要括注的别名，如「沛（小沛）」 */
const mapLabel = (e: Entity, year: number) => {
  const extra = e.names.find((x) => x.showOnMap && within(x, year));
  const n = nameAt(e, year);
  return extra ? `${n.name}（${extra.name}）` : n.name;
};

/**
 * 行政辖区的层级：一级或二级政区，按名称记录里的类别（level）和年代配置判断（196 年是州、郡国）。
 * 两级的名字 zhou、jun 沿用 196 年的叫法，地图图层的名字也是。
 */
export const adminTier = (e: Entity, p: Period): "zhou" | "jun" | null => {
  if (e.kind !== "admin") return null;
  const level = nameAt(e, p.year).level ?? "";
  return p.admin.top.test(level) ? "zhou" : "jun";
};

/**
 * 城邑在地图上的等级，决定放大到哪一级才画（见 config.ts 的 SHOW_FROM_ZOOM 和 periods.ts）。只看数据里的关系和名称类别，不写地名：
 * 0 = 都城：到这一年为止，做过这一年还在的政权的都城（capital_of）；
 * 1、2 = 一级、二级政区的治所（196 年是州治、郡国治所）：这一年是某个辖区的治所（seat_of）；
 * 3 = 县城、关隘等，4 = 山、谷、渡口、战场等其余地名（见 otherRank）。
 * 一处有几种身份的，取最高的。这里只算 0–2。
 */
function siteRanks(entities: Entity[], p: Period, byId: Map<string, Entity>): Map<string, number> {
  const year = p.year;
  const rank = new Map<string, number>();
  const raise = (id: string, r: number) => rank.set(id, Math.min(rank.get(id) ?? r, r));
  for (const e of entities)
    for (const r of e.relations ?? []) {
      if (r.type === "capital_of") {
        const regime = byId.get(r.target);
        if (r.begin <= year && regime && existsAt(regime, year)) raise(e.id, 0);
      } else if (r.type === "seat_of" && within(r, year)) raise(r.target, adminTier(e, p) === "zhou" ? 1 : 2);
    }
  return rank;
}

/** 不是都城、治所的：关隘和县城一类（名称类别见 config.ts 的 TOWN_LEVELS）是 3，其余地名是 4 */
const otherRank = (e: Entity, year: number) =>
  e.kind === "pass" || (nameAt(e, year).level ?? "").split("/").some((l) => TOWN_LEVELS.includes(l)) ? 3 : 4;

/**
 * 当前断面上的历史要素，供地图渲染。
 * 这一年没有的地方（以后才有的、已经没有了的）也放进来，但 kind 写成 later：各图层都不画它，只有选中时的圈会用到。
 * 界线（kind 写成 border）：政权的外缘带上这个政权的颜色（color）。
 */
export function snapshotFeatures(entities: Entity[], p: Period, borders: Border[] = []): FeatureCollection<Geometry> {
  const year = p.year;
  const features: Feature<Geometry>[] = [];
  const byId = new Map(entities.map((e) => [e.id, e]));
  const ranks = siteRanks(entities, p, byId);
  for (const b of borders) {
    if (!within(b, year)) continue;
    const color = b.level === "regime" ? (byId.get(b.between[0])?.color ?? "") : "";
    features.push({ type: "Feature", properties: { id: b.id, kind: "border", level: b.level, color }, geometry: b.geometry });
  }
  for (const e of entities) {
    const s = placeAt(e, year);
    if (!s) continue;
    if (notYet(e, year) || gone(e, year)) {
      features.push({ type: "Feature", id: e.id, properties: { id: e.id, kind: "later", tier: "later" }, geometry: s.geometry });
      continue;
    }
    const tier = adminTier(e, p);
    const name = mapLabel(e, year);
    features.push({
      type: "Feature",
      id: e.id,
      properties: {
        id: e.id,
        kind: e.kind,
        tier: tier ?? e.kind,
        name,
        precision: s.precision,
        inferred: !!s.inferred,
        lineColor: e.lineColor ?? "",
        color: e.color ?? "",
        minor: !!e.minorLabel,
        rank: ranks.get(e.id) ?? otherRank(e, year),
      },
      geometry: s.geometry,
    });
    // 州名、有颜色的政权名单独放一个点，避免多块多边形重复标注
    if ((tier === "zhou" || e.color) && s.labelPoint)
      features.push({
        type: "Feature",
        properties: { id: e.id, kind: "label", tier: tier ?? e.kind, name, color: e.color ?? "" },
        geometry: { type: "Point", coordinates: s.labelPoint },
      });
  }
  return { type: "FeatureCollection", features };
}

export type SearchHit = { entityId: string; label: string; sub: string };

type Doc = { id: string; entityId: string; name: string; trad: string; pinyin: string; label: string; via?: string; note?: string };

const t2cn = OpenCC.Converter({ from: "hk", to: "cn" });

// 今地名匹配：只要包含就算搜到；落在地名开头的（如「河南省」）排前面，
// 落在词中间的（如「黄河南岸」里的「河南」）排后面。
// 「开头」指：字符串开头、标点，或者省名、「省市县区旗」「在」「今」之后。
const PROVINCES = ["北京", "天津", "上海", "重庆", "河北", "山西", "辽宁", "吉林", "黑龙江", "江苏", "浙江", "安徽", "福建", "江西", "山东", "河南", "湖北", "湖南", "广东", "广西", "海南", "四川", "贵州", "云南", "西藏", "陕西", "甘肃", "青海", "宁夏", "新疆", "内蒙古", "台湾", "香港", "澳门"];
/** 0 = 地名开头匹配，1 = 词中间匹配，-1 = 不匹配 */
function modernMatch(text: string, q: string): number {
  let found = -1;
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
    const before = text.slice(0, i);
    if (!before || /[^一-鿿]$/.test(before) || /[省市县区旗在今及与]$/.test(before) || PROVINCES.some((p) => before.endsWith(p))) return 0;
    found = 1;
  }
  return found;
}

/** 搜索：名称、繁体、拼音、别名；另外让「某地治所」也能被搜到（比如搜「徐州」出现郯）。 */
export function buildSearch(entities: Entity[], year: number) {
  const docs: Doc[] = [];
  const byId = new Map(entities.map((e) => [e.id, e]));
  const laterHint = (e: Entity) => notYet(e, year) && `${formatYear(year)} 年时还没有`;
  for (const e of entities) {
    e.names.forEach((n, i) =>
      docs.push({
        id: `${e.id}:${i}`,
        entityId: e.id,
        name: n.name,
        trad: n.trad ?? "",
        pinyin: (n.pinyin ?? "").toLowerCase(),
        label: n.name,
        note: n.note,
      }),
    );
    for (const r of e.relations ?? []) {
      if (r.type !== "seat_of" || year < r.begin || year > r.end) continue;
      const target = byId.get(r.target);
      if (!target) continue;
      e.names.forEach((n, i) =>
        !n.seat &&
        docs.push({
          id: `${e.id}:seat:${r.target}:${i}`,
          entityId: target.id,
          name: n.name,
          trad: n.trad ?? "",
          pinyin: (n.pinyin ?? "").toLowerCase(),
          label: `${nameAt(target, year).name}（${nameAt(e, year).name}治所）`,
          via: e.id,
        }),
      );
    }
  }
  const ms = new MiniSearch<Doc>({
    fields: ["name", "trad", "pinyin"],
    storeFields: ["entityId", "label", "via"],
    // 中文没有空格分词：把每个字和整个词都作为词元
    tokenize: (s) => {
      const t = s.trim();
      return /[一-鿿]/.test(t) ? [t, ...Array.from(t)] : t.split(/\s+/);
    },
    searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "OR" },
  });
  ms.addAll(docs);

  return (query: string): SearchHit[] => {
    const q = t2cn(query.trim());
    if (!q) return [];
    const isCjk = /[一-鿿]/.test(q);
    const raw = ms.search(isCjk ? q : q.toLowerCase(), isCjk ? { prefix: true, fuzzy: false, combineWith: "OR" } : undefined);
    const seen = new Set<string>();
    const hits: (SearchHit & { rank: number })[] = [];
    for (const r of raw) {
      const doc = docs.find((d) => d.id === r.id)!;
      // 中文：要求整个查询串出现在名称里，避免「沛」把所有含一个字的都带出来又排序混乱
      if (isCjk && !(doc.name.includes(q) || doc.trad.includes(query.trim()))) continue;
      const key = `${doc.entityId}|${doc.via ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const e = byId.get(doc.entityId)!;
      const s = placeAt(e, year);
      const n = nameAt(e, year);
      const precision = s ? s.precision : "";
      // 排序：名字与搜索词完全一致的在前，其中主名在别名前；同名的，当年已有的在前
      const exact = doc.name === q || doc.trad === query.trim();
      const rec = doc.via ? undefined : e.names.find((x) => x.name === doc.name);
      // 治所县名（如辽东郡记录上的「襄平」）：显示成「襄平（辽东郡治所）」，年代取这个治所的年代
      const seat = rec?.seat ? rec : undefined;
      const isAlias = rec?.alias || !!seat || !!doc.via;
      hits.push({
        rank: (exact ? 0 : 2) + (isAlias ? 1 : 0) + (notYet(e, year) ? 0.5 : 0),
        entityId: e.id,
        label: doc.via ? doc.label : seat ? `${doc.name}（${n.name}治所）` : n.name === doc.name ? n.name : `${n.name}（${doc.name}）`,
        sub: [doc.note && `「${doc.name}」：${doc.note}`, doc.via ? "治所 · 城址" : KIND_LABEL[e.kind], n.level, formatRange((seat ?? n).begin, (seat ?? n).end), laterHint(e), precision && PRECISION_LABEL[precision].short]
          .filter(Boolean)
          .join(" · "),
      });
    }
    // 用今地名搜古地名：比如搜「南京」找到建业 / 秣陵。排在名字匹配之后。
    if (isCjk && q.length >= 2) {
      for (const e of entities) {
        const m = e.modern?.name;
        if (!m || seen.has(`${e.id}|`)) continue;
        // 也搜旧写法（如 CHGIS 原注的旧县名），但不显示
        const scores = [m, ...(e.modern?.formerly ?? [])].map((t) => modernMatch(t, q)).filter((x) => x >= 0);
        if (!scores.length) continue;
        seen.add(`${e.id}|`);
        const n = nameAt(e, year);
        const s = placeAt(e, year);
        hits.push({
          rank: 4 + Math.min(...scores),
          entityId: e.id,
          label: n.name,
          sub: [`今：${m}`, KIND_LABEL[e.kind], n.level, laterHint(e), s && PRECISION_LABEL[s.precision].short].filter(Boolean).join(" · "),
        });
      }
    }
    return hits
      .map((h, i) => ({ h, i }))
      .sort((a, b) => a.h.rank - b.h.rank || a.i - b.i)
      .slice(0, 30)
      .map(({ h: { rank: _rank, ...hit } }) => hit);
  };
}
