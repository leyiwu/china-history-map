import MiniSearch from "minisearch";
import * as OpenCC from "opencc-js/t2cn";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Border, Dataset, Entity, GeoState, NameRecord } from "./types";
import type { Period } from "./periods";
import { existsAt, formatYear, gone, mainNames, notYet, periodsNearSpan, stateAt, within } from "./years";
import { KIND_LABEL, MAJOR_MOUNTAINS, PRECISION_LABEL, TOWN_LEVELS } from "./config";
import { SPOT_LEVELS, riverSpots } from "./riverSpots";
export { existsAt, formatYear, gone, notYet, stateAt };

/**
 * 各年代的数据文件由 scripts/build-data.mjs 生成，一个年代一个文件夹。用 ?url 引入，构建时 Vite 把它们输出成带内容指纹的
 * assets/data-<年份>-<指纹>.json，数据一改地址就变（2026-12-13 线上固定地址的 data/entities.json 被 GitHub Pages 发成 0 字节，重新部署也换不掉）
 */
const DATA_URLS = import.meta.glob<string>("./generated/*/data-*.json", { query: "?url", import: "default", eager: true });
// 只在开发时有用：重新生成了数据（npm run build:data），就刷新网页换上新的
if (import.meta.hot) import.meta.hot.accept(() => location.reload());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 出过错的年代：浏览器可能存着那份坏文件，再下载时都绕过缓存 */
const spoiled = new Set<Period>();

/** 下载一个年代的数据。拿到空文件、坏文件或网络出错时，再试两次 */
async function fetchPeriod(p: Period): Promise<Dataset> {
  const url = DATA_URLS[`./generated/${p.year}/data-${p.year}.json`];
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(1500 * attempt);
    try {
      const res = await fetch(url, spoiled.has(p) ? { cache: "reload" } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return JSON.parse(await res.text()) as Dataset;
    } catch (e) {
      spoiled.add(p);
      console.error(`加载 ${p.year} 年的数据失败（第 ${attempt + 1} 次）`, e);
    }
  }
  throw new Error(`${p.year} 年的数据没有下载下来`);
}

const downloads = new Map<Period, Promise<Dataset>>();
/** 一个年代的数据：几处同时要时只下载一次；没下载下来的，下次再要会重新下载 */
export function loadPeriod(p: Period): Promise<Dataset> {
  let d = downloads.get(p);
  if (!d) {
    d = fetchPeriod(p);
    d.catch(() => downloads.delete(p));
    downloads.set(p, d);
  }
  return d;
}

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

/** 飞过去、画圈、显示坐标用的位置：当年的位置；以后才有的地方，取它最早的位置；已经没有的，取它最后的位置 */
export const placeAt = (e: Entity, year: number): GeoState | undefined =>
  stateAt(e, year) ??
  (notYet(e, year) ? [...e.states].sort((a, b) => a.begin - b.begin)[0] : gone(e, year) ? [...e.states].sort((a, b) => b.end - a.end)[0] : undefined);

/** 山、岛、湖在这一年的主次（见 types.ts 的 prominence） */
export const prominenceAt = (e: Entity, year: number) => stateAt(e, year)?.prominence ?? e.prominence;

export const nameAt = (e: Entity, year: number): NameRecord =>
  mainNames(e).find((n) => within(n, year)) ??
  (notYet(e, year)
    ? mainNames(e)[0]
    : gone(e, year)
      ? [...mainNames(e)].sort((a, b) => b.end - a.end)[0]
      : e.names.find((n) => !n.seat && !n.nearby && within(n, year))) ??
  e.names[0];

/** 按离当前年代的远近排（当前年代在最前）；一样近的早的在前 */
export const nearestFirst = (ps: Period[], current: Period) =>
  [...ps].sort((a, b) => Math.abs(a.year - current.year) - Math.abs(b.year - current.year) || a.year - b.year);

/** 离当前年代最近的年代；一样近的取早的 */
export const nearestPeriod = (ps: Period[], current: Period) => nearestFirst(ps, current)[0];

/**
 * 一段年份（一个名字、一条关系）归哪个年代：离这段年份最近的年代，在这段年份里的算零距离。
 * 当前年代也一样近，就归当前年代；不然一样近的几个里取离当前年代近的。
 */
export function periodOfSpan(span: { begin: number; end: number }, current: Period, periods: Period[]): Period {
  const near = periodsNearSpan(span, periods);
  return near.includes(current) ? current : nearestPeriod(near, current);
}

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
 *     二级政区只录了城、没有给辖区另立记录的年代，按城的名称类别认（1582 年的府城、直隶州城，见 periods.ts 的 secondSeatLevels）；
 * 3 = 县城、关隘等，4 = 山、谷、渡口、战场等其余地名，5、6 = 成批补录的属州、县，和几座挨得太近的城、岛（见 otherRank）。
 * 一处有几种身份的，取最高的。这里只算 0–2。
 */
function siteRanks(entities: Entity[], p: Period, byId: Map<string, Entity>): Map<string, number> {
  const year = p.year;
  const rank = new Map<string, number>();
  const raise = (id: string, r: number) => rank.set(id, Math.min(rank.get(id) ?? r, r));
  for (const e of entities) {
    if (isSeatCity(e, p)) raise(e.id, 2);
    for (const r of e.relations ?? []) {
      if (r.type === "capital_of") {
        const regime = byId.get(r.target);
        if (r.begin <= year && regime && existsAt(regime, year)) raise(e.id, 0);
      } else if (r.type === "seat_of" && within(r, year)) raise(r.target, adminTier(e, p) === "zhou" ? 1 : 2);
    }
  }
  return rank;
}

/** 二级政区的治所，但辖区没有另立记录，从城的名称类别认出来的（见 periods.ts 的 secondSeatLevels） */
const isSeatCity = (e: Entity, p: Period) => e.kind === "site" && !!p.admin.secondSeatLevels?.test(nameAt(e, p.year).level ?? "");

/** 成批补录的属州、县，几座挨得太近的城、岛，和内地次要的关（数据里 prominence 写 3、4，见 types.ts）：3、4，别的地点是 undefined */
const lesserTown = (e: Entity, year: number) => (["site", "pass"].includes(e.kind) ? prominenceAt(e, year) : undefined);

/** 不是都城、治所的：关隘和县城一类（名称类别见 config.ts 的 TOWN_LEVELS）是 3，其余地名是 4；数据里 prominence 写 3 的（属州、内地次要的关等）是 5，写 4 的（县）是 6 */
const otherRank = (e: Entity, year: number) => {
  const lesser = lesserTown(e, year);
  if (lesser) return lesser + 2;
  return e.kind === "pass" || (nameAt(e, year).level ?? "").split("/").some((l) => TOWN_LEVELS.includes(l)) ? 3 : 4;
};

/** 写「隶属」时上级的名字：府只录了治所那座城的年代（1582 年），写它的府名（note 以「府名」「州名」开头的别名），如「苏州」写成「苏州府」 */
export const unitAt = (e: Entity, year: number) =>
  e.names.find((n) => n.alias && within(n, year) && /^[府州]名/.test(n.note ?? ""))?.name ?? nameAt(e, year).name;

/** 一个点和一个地方是不是同在一处：相距不到 0.05 度，约 5 公里，缩小看时两个点叠在一起 */
const samePlace = ({ geometry: a }: GeoState, e: Entity, year: number) => {
  const b = placeAt(e, year)?.geometry;
  return a.type === "Point" && b?.type === "Point" && Math.hypot(a.coordinates[0] - b.coordinates[0], a.coordinates[1] - b.coordinates[1]) < 0.05;
};

/** 一级政区分色：给每个一级政区一个编号（0 到 5），挨着的不一样，用得少的先用。颜色在 theme.ts 的 zhouFill */
function tints(borders: Border[], year: number): Map<string, number> {
  const near = new Map<string, Set<string>>();
  for (const b of borders) {
    if (b.level !== "zhou" || !within(b, year)) continue;
    for (const [x, y] of [b.between, [...b.between].reverse()]) near.set(x, (near.get(x) ?? new Set()).add(y));
  }
  const out = new Map<string, number>(), used = [0, 0, 0, 0, 0, 0];
  for (const id of [...near.keys()].sort((a, b) => near.get(b)!.size - near.get(a)!.size || (a < b ? -1 : 1))) {
    const taken = [...near.get(id)!].map((n) => out.get(n));
    const free = used.map((n, i) => [n, i]).filter(([, i]) => !taken.includes(i)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const i = free[0]?.[1] ?? 0;
    out.set(id, i);
    used[i]++;
  }
  return out;
}

/**
 * 当前断面上的历史要素，供地图渲染。
 * 这一年没有的地方（以后才有的、已经没有了的）也放进来，但 kind 写成 later：各图层都不画它，只有选中时的圈会用到。
 * 界线（kind 写成 border）：政权的外缘带上这个政权的颜色（color）。
 * 只有字、没有点的（州名 label、山脉名的一个字 range、大河的名字 river-name、缩小看时的河名 river-spot、画了湖面的湖名 lake-name）
 * 单独放点，id 仍是那条记录的。
 */
export function snapshotFeatures(entities: Entity[], p: Period, borders: Border[] = []): FeatureCollection<Geometry> {
  const year = p.year;
  const features: Feature<Geometry>[] = [];
  const byId = new Map(entities.map((e) => [e.id, e]));
  const ranks = siteRanks(entities, p, byId);
  // 河名要让开的图标：山和湖
  const icons = entities.flatMap((e) => {
    const g = p.namesAvoidDots && ["mountain", "lake"].includes(e.kind) && !notYet(e, year) && !gone(e, year) && placeAt(e, year)?.geometry;
    return g && g.type === "Point" ? [g.coordinates] : [];
  });
  const tint = tints(borders, year);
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
    const words = (kind: string, at: number[], more: Record<string, unknown>) =>
      features.push({ type: "Feature", properties: { id: e.id, kind, name, ...more }, geometry: { type: "Point", coordinates: at } });
    // 山脉不画线，名字一个字一个点，顺着山摆开
    if (e.kind === "mountain" && s.geometry.type === "LineString") {
      s.geometry.coordinates.forEach((at, i) => words("range", at, { name: [...name][i] }));
      continue;
    }
    const level = prominenceAt(e, year);
    const prominence = level && { prominence: level };
    const rank = ranks.get(e.id) ?? otherRank(e, year);
    // 郡国的治所就是都城、州治，方框和城的圆点叠在一处的，记下是哪座城：两个名字要错开写（见 MapView.tsx 的 jun-label）
    const seat = tier === "jun" && e.relations?.find((r) => r.type === "seat_of" && within(r, year) && (ranks.get(r.target) ?? 9) <= 1 && samePlace(s, byId.get(r.target)!, year))?.target;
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
        minor: !!(s.minorLabel ?? e.minorLabel),
        rank,
        // 画方框的城；都城、一级治所等级更高，照旧画圆点
        ...(rank === 2 && isSeatCity(e, p) ? { square: true } : {}),
        // 名字避开圆点的年代，同一档里关口的名字先摆：不然 5 级时山海关的名字会让给旁边的前屯卫
        ...(p.namesAvoidDots && e.kind === "pass" && !level ? { first: true } : {}),
        // 一打开就画旗子的年代，旗子的名字多备一处地方：旗子上面（见 MapView.tsx 的 flagSpots）
        ...(p.flagsShown && e.kind === "regime" ? { above: true } : {}),
        ...prominence,
        ...(s.haloKm && { haloKm: s.haloKm }),
        ...(e.kind === "mountain" && nameAt(e, year).level === MAJOR_MOUNTAINS && { major: true }),
        ...(e.kind === "river" && p.solidRivers && { solid: true }),
        ...(seat && { seat }),
        ...(tier === "zhou" && { tint: tint.get(e.id) ?? 0 }),
      },
      geometry: s.geometry,
    });
    if (e.kind === "lake" && s.labelPoint) words("lake-name", s.labelPoint, { ...prominence });
    s.nameSpots?.forEach(([lng, lat, angle, side], i) => words("river-name", [lng, lat], { lineColor: e.lineColor ?? "", angle, side, ...(i === 0 && { national: true }) }));
    // 大河有手工挑好的几处，缩得最小的那一级用不着再备
    if (e.kind === "river") for (const { at, ...more } of riverSpots(s.geometry, name, icons)) if (!s.nameSpots || more.level > SPOT_LEVELS[0]) words("river-spot", at, { lineColor: e.lineColor ?? "", ...more });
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

/** 一条搜索结果。period 是它归的年代：当前年代以外的，点了要先换到那个年代 */
export type SearchHit = { entityId: string; label: string; sub: string; period: Period };

/** seat：「某地治所」这类结果对应的治所关系的年份 */
type Doc = {
  id: string;
  entityId: string;
  name: string;
  trad: string;
  pinyin: string;
  label: string;
  via?: string;
  note?: string;
  /** 这个名字自己的年份（地方本身的名字） */
  span?: { begin: number; end: number };
  /** 治所关系的年份（「某地治所」） */
  seat?: { begin: number; end: number };
};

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

/** 比较拼音用：去掉空格和隔音的撇号（打 linan 要对上 Lin'an）；ü 在键盘上打 v，也有人打 u，都当成 u（打 lushun 要对上 Lüshun） */
const flat = (t: string) => t.replace(/[\s'’]+/g, "").replace(/[üv]/g, "u");
/** 连着打、还没打完的拼音（nanzhil）是不是这个名字的开头。这里 ü 和 u 要分开：打 lvs 是要旅顺，不是庐山；j、q、x、y 后面打的 v 就是 u */
const halfOf = (pinyin: string, typed: string) => {
  const half = typed.replace(/ü/g, "v").replace(/([jqxy])v/g, "$1u");
  return ["v", "u"].some((u) => pinyin.replace(/[\s'’]+/g, "").replace(/ü/g, u).startsWith(half));
};

/** 搜索结果里的年代提示：这一年还没有的、已经没有的 */
const timeHint = (e: Entity, year: number) => (notYet(e, year) ? `${formatYear(year)} 年时还没有` : gone(e, year) ? `${formatYear(year)} 年时已经没有` : "");

/**
 * 搜索：名称、繁体、拼音、别名；另外让「某地治所」也能被搜到（比如搜「徐州」出现下邳）。
 * 所有年代的名字都能搜到（设计原则 8）。每条结果归到一个年代：当前年代有这个地方，就归当前年代；
 * 没有的，归最近的、有这个地方的年代；哪个年代都没有的，归离它的年份最近的年代（如巴丘 200–280 归 196，算「以后才有」）。
 * 结果的名字、精度和年代提示都按它归的那个年代算。别的年代的结果排在当前年代的后面；
 * 只有打拼音、完全对上的，提到当前年代「只是相近」的前面（196 年打 hangzhou，先出明代的杭州，再出江州、扬州）。
 * loaded 是数据已经到了的年代：还没到的，手上只有和别的年代共用的几处，不全，先不列。
 */
export function buildSearch(data: Dataset, periods: Period[], loaded: Period[] = periods) {
  const entities = data.entities;
  const byId = new Map(entities.map((e) => [e.id, e]));
  // 每个年代看得到的记录（本站生成的几何只用这个年代自己的，见 periodData）
  const views = new Map(periods.map((p) => [p, new Map(periodData(data, p).entities.map((e) => [e.id, e]))]));
  const inPeriod = (id: string, p: Period) => views.get(p)!.get(id)!;
  const docs: Doc[] = [];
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
        span: { begin: n.begin, end: n.end },
      }),
    );
    (e.relations ?? []).forEach((r, ri) => {
      // 哪个年代都不在这段年份里的治所关系，搜不出来，不进索引
      if (r.type !== "seat_of" || !periods.some((p) => within(r, p.year))) return;
      const target = byId.get(r.target);
      if (!target) return;
      e.names.forEach((n, i) =>
        !n.seat &&
        docs.push({
          id: `${e.id}:seat:${r.target}:${ri}:${i}`,
          entityId: target.id,
          name: n.name,
          trad: n.trad ?? "",
          pinyin: (n.pinyin ?? "").toLowerCase(),
          label: "",
          via: e.id,
          seat: { begin: r.begin, end: r.end },
        }),
      );
    });
  }
  const docById = new Map(docs.map((d) => [d.id, d]));
  // 拼音里有空格的名字（南直隶 Nan Zhili），下面的索引里是分开的几个词，连着打（nanzhili）对不上：连着写的另外记一份
  const joined = new Map<string, string[]>();
  for (const d of docs) if (/\s/.test(d.pinyin)) joined.set(flat(d.pinyin), [...(joined.get(flat(d.pinyin)) ?? []), d.id]);
  // 每个年代一个索引，只放年份离这个年代最近的名字和治所关系（一样近的几个年代都放）。
  // 同一档结果的先后按索引的打分排，打分要用到整个索引的词频；分开放，加一个年代就不会打乱别的年代原有结果的先后
  const indexes = new Map(
    periods.map((p) => [
      p,
      new MiniSearch<Doc>({
        fields: ["name", "trad", "pinyin"],
        storeFields: ["entityId", "label", "via"],
        // 中文没有空格分词：把每个字和整个词都作为词元
        tokenize: (s) => {
          const t = s.trim();
          return /[一-鿿]/.test(t) ? [t, ...Array.from(t)] : t.split(/\s+/);
        },
        searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "OR" },
      }),
    ]),
  );
  for (const d of docs) for (const p of periodsNearSpan((d.seat ?? d.span)!, periods)) indexes.get(p)!.add(d);
  /** 城分了大小的年代（录了县城的，如 1582 年） */
  const tiered = new Set(periods.filter((p) => entities.some((e) => existsAt(e, p.year) && lesserTown(e, p.year))));

  return (query: string, current: Period): SearchHit[] => {
    const raw = query.trim();
    // 「乾」「於」在繁体里多半是「干」「于」，简体的地名里却照样用（乾县、於潜县），换掉就对不上了：
    // 打了两个字以上，又在哪个地名里原样有，就不换。只打一个字的分不清是哪一种，照旧换
    const kept = raw.length > 1 && /[乾於]/.test(raw) && (docs.some((d) => d.name.includes(raw)) || entities.some((e) => e.modern?.name.includes(raw)));
    const q = kept ? raw : t2cn(raw);
    if (!q) return [];
    /** 这个地方归哪个年代 */
    const home = (e: Entity): Period => {
      if (existsAt(e, current.year)) return current;
      const present = periods.filter((p) => existsAt(e, p.year));
      if (present.length) return nearestPeriod(present, current);
      const main = mainNames(e);
      if (!main.length) return current;
      return periodOfSpan({ begin: Math.min(...main.map((n) => n.begin)), end: Math.max(...main.map((n) => n.end)) }, current, periods);
    };

    const isCjk = /[一-鿿]/.test(q);
    const typed = q.toLowerCase();
    // 先查当前年代的索引，再按远近查别的年代的；一个名字放在几个索引里的，只算第一次
    const found = nearestFirst(periods, current)
      .flatMap((p) => indexes.get(p)!.search(isCjk ? q : typed, isCjk ? { prefix: true, fuzzy: false, combineWith: "OR" } : undefined))
      .map((r) => String(r.id));
    if (!isCjk && !/[\s'’]/.test(typed)) {
      // 连着打的拼音，名字打全了的（nanzhili）补进来；什么都没搜到，再看是不是打到一半（nanzhil）。别的词搜到什么都不变
      found.push(...(joined.get(flat(typed)) ?? []));
      if (!found.length) found.push(...docs.filter((d) => halfOf(d.pinyin, typed)).map((d) => d.id));
    }
    // 同一个地方（同一条治所关系、同一个年代）只出一条。一个地方有几个名字都搜中时，留排序最靠前的那个名字，
    // 不是最先搜中的：搜「沛」时，小沛这个地方的别名「沛县」先搜中，但显示和排序要用和搜索词完全一样的主名「沛」
    const slot = new Map<string, number>();
    const hits: (SearchHit & { rank: number })[] = [];
    for (const id of new Set(found)) {
      const doc = docById.get(id)!;
      // 中文：要求整个查询串出现在名称里，避免「沛」把所有含一个字的都带出来又排序混乱
      if (isCjk && !(doc.name.includes(q) || doc.trad.includes(raw))) continue;
      // 「某地治所」归治所关系的年份所在的年代（进索引的关系至少落在一个年代里）。
      // 只在别的年代用的名字也归那个年代（如蓟这条记录上明代的「北京」：196 年搜「北京」，这一条算 1582 年的），
      // 排在当前年代的结果后面，显示那个年代的名字和年份；这个地方在那个年代不在的，仍归它自己所在的年代
      const e0 = byId.get(doc.entityId)!;
      const own = doc.span && periodOfSpan(doc.span, current, periods);
      const p = doc.seat ? periodOfSpan(doc.seat, current, periods) : own && own !== current && existsAt(e0, own.year) ? own : home(e0);
      const key = `${doc.entityId}|${doc.via ?? ""}|${p.year}`;
      const year = p.year;
      const e = inPeriod(doc.entityId, p);
      // 排序：名字与搜索词完全一致的在前，其中主名在别名前；同名的，当年已有的在前；别的年代的排在最后（拼音完全一致的除外）。
      // 完全一致：中文名、繁体，或者拼音（不分大小写、不管空格，如搜 changbanpo 对上「长坂坡」）
      const exact = doc.name === q || doc.trad === raw || (!isCjk && !!doc.pinyin && flat(doc.pinyin) === flat(typed));
      // 同一个名字在一条记录里可以写两次（沛县：东汉是别名，明代是正名；江陵反过来）。到这一年已经做过正名的，认这一年用的那一次；
      // 以后才做正名的（196 年的沛县、华山），认先写的那一次
      const same = doc.via ? [] : e.names.filter((x) => x.name === doc.name);
      const rec = (same.some((x) => !x.alias && x.begin <= year) && same.find((x) => within(x, year))) || same[0];
      // 治所县名（如辽东郡记录上的「襄平」）：显示成「襄平（辽东郡治所）」，年代取这个治所的年代
      const seat = rec?.seat ? rec : undefined;
      const isAlias = rec?.alias || !!seat || !!doc.via;
      // 一样好的几个，成批补录的属州、县排在别的后面（搜「太平」，先出两个太平府，再出几个太平县）
      // 别的年代的，拼音完全一致的排在当前年代完全一致的后面、只是相近的前面。汉字不这样排：
      // 打汉字时，当前年代不完全一致的多半是今地名对上的（196 年搜「安庆」先出皖），本来就该在前
      const away = p === current ? 0 : exact && !isCjk ? 2 : 100;
      const rank = (exact ? 0 : 4) + (isAlias ? 1 : 0) + (notYet(e, year) || gone(e, year) ? 0.5 : 0) + (lesserTown(e, year) ? 0.25 : 0) + away;
      // 这个地方已经有一样好或更好的名字了
      const at = slot.get(key);
      if (at !== undefined && hits[at].rank <= rank) continue;
      const s = placeAt(e, year);
      const n = nameAt(e, year);
      const precision = s ? s.precision : "";
      // 归哪个府、直隶州（上级是一座城的年代）：同名的县靠它分开
      const over = e.relations?.find((r) => r.type === "part_of" && within(r, year) && byId.get(r.target)?.kind === "site");
      const hit = {
        rank,
        entityId: e.id,
        label: doc.via ? `${n.name}（${nameAt(inPeriod(doc.via, p), year).name}治所）` : seat ? `${doc.name}（${n.name}治所）` : n.name === doc.name ? n.name : `${n.name}（${doc.name}）`,
        sub: [doc.note && `「${doc.name}」：${doc.note}`, doc.via ? "治所 · 城址" : KIND_LABEL[e.kind], n.level, over && `属${unitAt(byId.get(over.target)!, year)}`, formatRange((seat ?? n).begin, (seat ?? n).end), timeHint(e, year), precision && PRECISION_LABEL[precision].short]
          .filter(Boolean)
          .join(" · "),
        period: p,
      };
      // 换名字时，在列表里的位置不变（按这个地方最早搜中的那次）
      if (at === undefined) {
        slot.set(key, hits.length);
        hits.push(hit);
      } else hits[at] = hit;
    }
    // 用今地名搜古地名：比如搜「南京」找到建业 / 秣陵。排在名字匹配之后。属州、县照旧排在别的后面（搜「西安市」，先出西安，再出高陵）。
    // 今天的市、县和古城同名的，不让城外的卫所、市镇抢先：打「余姚市」「浙江省余姚市」，先出余姚，再出余姚市里的临山卫。省也一样：打「福建省」，先出福建
    const bare = q.match(/([^省市县区旗]+)[市县区旗]$/)?.[1];
    // 城没分大小的年代（196 年）：今天的地名写到这个词为止的排前面。打「定州」，先出中山国（治所在河北定州市），再出安憙（河北省定州市东南）
    const stem = (s: string) => s.replace(/[市县区旗]$/, "");
    if (isCjk && q.length >= 2) {
      for (const e0 of entities) {
        const m = e0.modern?.name;
        if (!m) continue;
        // 也搜旧写法（如 CHGIS 原注的旧县名），但不显示
        const scores = [m, ...(e0.modern?.formerly ?? [])].map((t) => modernMatch(t, q)).filter((x) => x >= 0);
        if (!scores.length) continue;
        const p = home(e0);
        const key = `${e0.id}||${p.year}`;
        if (slot.has(key)) continue;
        slot.set(key, hits.length);
        const e = inPeriod(e0.id, p);
        const n = nameAt(e, p.year);
        const s = placeAt(e, p.year);
        const itself = tiered.has(p) ? (e.kind === "admin" ? m === q : e.names.some((x) => within(x, p.year) && x.name === bare)) : !scores[0] && stem(m).endsWith(stem(q));
        hits.push({
          rank: 6 + Math.min(...scores) + (itself ? -0.1 : lesserTown(e, p.year) ? 0.25 : 0) + (p === current ? 0 : 100),
          entityId: e.id,
          label: n.name,
          sub: [`今：${m}`, KIND_LABEL[e.kind], n.level, timeHint(e, p.year), s && PRECISION_LABEL[s.precision].short].filter(Boolean).join(" · "),
          period: p,
        });
      }
    }
    return hits
      .filter((h) => loaded.includes(h.period))
      .map((h, i) => ({ h, i }))
      .sort((a, b) => a.h.rank - b.h.rank || a.i - b.i)
      .slice(0, 30)
      .map(({ h: { rank: _rank, ...hit } }) => hit);
  };
}

/**
 * 建搜索的目录要一会儿（几千个名字，慢的手机要零点几秒），先不建，好让图先画出来：
 * 图画好以后再建（build，见 App.tsx）；还没建好读者就打了字，当场建。
 */
export function lazySearch(...args: Parameters<typeof buildSearch>) {
  let made: ReturnType<typeof buildSearch> | undefined;
  const build = () => (made ??= buildSearch(...args));
  return { build, find: (query: string, current: Period) => build()(query, current) };
}
