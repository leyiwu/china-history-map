import type { SearchHit } from "./data";
import type { Period } from "./periods";
import type { Entity } from "./types";

type Search = { build: () => unknown; find: (query: string, current: Period) => SearchHit[] };

const HAN = /[一-鿿]/;
/** 拼音的一个音节 */
const SYLLABLE = "((?:[zcs]h|[bpmfdtnlgkhjqxrzcsyw])(?:iang|iong|uang|ang|eng|ing|ong|ian|iao|uai|uan|ai|an|ao|ei|en|er|ia|ie|in|iu|ou|ua|ue|üe|ui|un|uo|[aeiouü])|ang|eng|ai|an|ao|ei|en|er|ou|[aeo])";
/** 把一个地名的拼音拆成 n 个音节。strict：照拼音的规矩，后面的音节以 a、e、o 开头，前面要有隔音号（Wu'an）或者空格 */
const split = (pinyin: string, n: number, strict: boolean) =>
  new RegExp(`^${SYLLABLE}${`(?:[\\s'’]+|${strict ? "(?![aeo])" : ""})${SYLLABLE}`.repeat(n - 1)}$`).exec(pinyin)?.slice(1);

/** 每个字读什么：从地名和它的拼音里一个字一个字对出来 */
function readings(entities: Entity[]): Map<string, Set<string>> {
  const sounds = new Map<string, Set<string>>();
  const learn = (han: string[], each: string[]) =>
    each.forEach((s, i) => {
      if (!sounds.has(han[i])) sounds.set(han[i], new Set());
      // ü 在键盘上打 v，也有人打 u
      for (const t of [s.replace("ü", "v"), s.replace("ü", "u")]) sounds.get(han[i])!.add(t);
    });
  const unsure: { han: string[]; one: string[]; two: string[] }[] = [];
  for (const { name, pinyin } of entities.flatMap((e) => e.names)) {
    if (!pinyin) continue;
    const p = pinyin.toLowerCase();
    // 有的郡、国，拼音里不写最后这个字（雁门郡 Yanmen）
    const han = Array.from(/[郡国]$/.test(name) && !/(jun|guo)$/.test(p) ? name.slice(0, -1) : name);
    const one = split(p, han.length, true), two = split(p, han.length, false);
    if (one && two && String(one) !== String(two)) unsure.push({ han, one, two });
    else if (two) learn(han, two);
  }
  // 两种拆法都通的（剑阁 Jiange；长安 Changan 没写隔音号）：看哪一种和这些字在别的地名里的读音对得上
  for (const { han, one, two } of unsure) {
    const known = (each: string[]) => each.filter((s, i) => sounds.get(han[i])?.has(s)).length;
    learn(han, known(one) > known(two) ? one : two);
  }
  return sounds;
}

/**
 * 汉字和拼音混着打也能搜（太hua、太h、juyong关）：先看它对得上哪些地名里的字（太华；太湖、太和……），再照平常的搜这些字。
 * 输入法里拼到一半的字也是这样进搜索框的。全是汉字、全是拼音的，搜法不变。
 */
export function withMixed(search: Search, entities: Entity[]): Search {
  let sounds: Map<string, Set<string>> | undefined;

  /** q 从地名的第 i 个字起对不对得上：对得上，返回到第几个字为止；对不上是 -1。最后一个音节可以没打完 */
  const fit = (q: string, name: string[], trad: string[], i: number): number => {
    if (!q) return i;
    if (i >= name.length) return -1;
    if (HAN.test(q[0])) return q[0] === name[i] || q[0] === trad[i] ? fit(q.slice(1), name, trad, i + 1) : -1;
    for (const s of sounds!.get(name[i]) ?? []) {
      if (s.startsWith(q)) return i + 1;
      const end = q.startsWith(s) ? fit(q.slice(s.length), name, trad, i + 1) : -1;
      if (end >= 0) return end;
    }
    return -1;
  };

  const find = (query: string, current: Period): SearchHit[] => {
    const q = query.toLowerCase().replace(/[\s'’]/g, "").replace(/ü/g, "v");
    if (!HAN.test(q) || !/[a-z]/.test(q)) return search.find(query, current);
    sounds ??= readings(entities);
    const words = new Set<string>();
    for (const n of entities.flatMap((e) => e.names)) {
      const name = Array.from(n.name), trad = Array.from(n.trad ?? "");
      for (let i = 0; i < name.length; i++) {
        const end = fit(q, name, trad, i);
        if (end >= 0) words.add(name.slice(i, end).join(""));
      }
    }
    // 对得上几个词的（太h），正好有地方叫这个名字的词在前，每个词的第一条先列，再列第二条；按今地名搜到的放在后面
    const lists = [...words].map((w) => search.find(w, current).map((hit, i) => ({ hit, same: hit.label === w, turn: i + (hit.label.includes(w) ? 0 : 100) })));
    const seen = new Set<string>();
    return lists
      .sort((a, b) => Number(!!b[0]?.same) - Number(!!a[0]?.same))
      .flat()
      .sort((a, b) => Number(a.hit.period !== current) - Number(b.hit.period !== current) || a.turn - b.turn)
      .map(({ hit }) => hit)
      .filter((h) => !seen.has(`${h.entityId}|${h.period.year}`) && !!seen.add(`${h.entityId}|${h.period.year}`))
      .slice(0, 30);
  };
  return { build: search.build, find };
}
