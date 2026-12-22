// 年份和年代的算法：这一年有没有、归哪个年代，一条记录放进哪几个年代的文件夹、几个文件夹怎么拼回去。
// 网页和生成数据的脚本（scripts/build-data.mjs）用同一份，所以这里只引用类型，不引用别的代码。
import type { Dataset, Entity, GeoState } from "./types";
import type { Period } from "./periods";

export const formatYear = (y: number) => (y < 0 ? `前${-y}` : `${y}`);

export const within = (o: { begin: number; end: number }, year: number) => o.begin <= year && year <= o.end;

export const stateAt = (e: Entity, year: number): GeoState | undefined => e.states.find((s) => within(s, year));

export const mainNames = (e: Entity) => e.names.filter((n) => !n.alias && !n.seat);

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

/** 离一段年份最近的年代，在这段年份里的算零距离；一样近的都算 */
export function periodsNearSpan(span: { begin: number; end: number }, periods: Period[]): Period[] {
  const dist = (p: Period) => (p.year < span.begin ? span.begin - p.year : p.year > span.end ? p.year - span.end : 0);
  const best = Math.min(...periods.map(dist));
  return periods.filter((p) => dist(p) === best);
}

/**
 * 一条记录放进哪几个年代的文件夹：这一年有它的，或者这一年的图上会画它的（主名没写到这一年，但有这一年的位置）。
 * 哪个年代都没有的，放进离它最近的年代，和搜索把它归在哪个年代一样（见 data.ts 的 buildSearch）。
 */
export function erasOf(e: Entity, periods: Period[]): Period[] {
  const here = periods.filter((p) => existsAt(e, p.year) || (!notYet(e, p.year) && !gone(e, p.year) && !!stateAt(e, p.year)));
  if (here.length) return here;
  const main = mainNames(e);
  return periodsNearSpan({ begin: Math.min(...main.map((n) => n.begin)), end: Math.max(...main.map((n) => n.end)) }, periods);
}

/**
 * 把几个年代的数据拼成一份。几个年代共用的只留一份，留先来的那份：别的年代到了，已经在用的记录不换。
 * 记录按文件名排，和没分开时的先后一样：搜索里打分相同的结果，先后靠它。
 */
export function mergeData(parts: Dataset[]): Dataset {
  const once = <T extends { id: string }>(xs: T[]) => {
    const seen = new Set<string>();
    return xs.filter((x) => !seen.has(x.id) && !!seen.add(x.id));
  };
  const file = (e: Entity) => `${e.id}.json`;
  return {
    entities: once(parts.flatMap((d) => d.entities)).sort((a, b) => (file(a) < file(b) ? -1 : 1)),
    sources: once(parts.flatMap((d) => d.sources)),
    borders: once(parts.flatMap((d) => d.borders)),
  };
}
