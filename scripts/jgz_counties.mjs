// 整理《续汉书·郡国志》（收入《后汉书》卷一百九至一百一十三，维基文库点校本）的县名表：州 → 郡国 → 县。
// 给 scripts/build_county_seeds.py 用，按县名去 CHGIS 里找县治点，推算州界。
//
// 用法：node scripts/jgz_counties.mjs
// 输入：data/raw/wikisource/後漢書-卷109.json … 卷113.json（维基文库 API 返回的 wikitext；没有就先下载，不进 git）
// 输出：data/local/jgz-counties.json（不进 git）
//
// 原文的格式：州是二级标题；郡国在卷一百九至一百一十二是三级标题，在卷一百一十三是「◎」开头的一行；
// 县在卷一百九、一百一十一、一百一十三写成〖县名〗，在卷一百一十、一百一十二是「县名，……」开头的一行。
// 每个郡国核对一遍：解析出的县数要等于原文「N 城」，对不上的打印出来。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as OpenCC from "opencc-js/t2cn";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data/raw/wikisource");
const OUT = join(ROOT, "data/local/jgz-counties.json");
const JUANS = [109, 110, 111, 112, 113];
const API = "https://zh.wikisource.org/w/api.php";
const title = (j) => `後漢書 (維基文庫點校本)/卷${j}`;

// OpenCC 不转的几个异体字，先换成通行的繁体再转简体
const VARIANTS = { 呉: "吳", 靑: "青", 襃: "褒", 昬: "昏", 毘: "毗", 戸: "戶" };
const t2cn = OpenCC.Converter({ from: "hk", to: "cn" });
const simp = (s) => t2cn([...s].map((c) => VARIANTS[c] ?? c).join(""));

// 原文的笔误：卷一百一十三益州第二个郡国写作「巴陵」。同卷开头的郡国表写「汉中　巴郡　广汉……—益州」，
// 「雒阳西三千七百里，十四城」也是巴郡，这里按巴郡
const JUN_FIXES = { 巴陵: "巴郡" };
// 原文断句的错误（安平国「十三城」，照原文断句只有十二个县）：
// - 「南深，澤故屬涿」：校勘记说续志有南深澤（「國」当作「澤」），县名是南深澤；
// - 「觀津，經西有漳水」：觀津之后的經是另一个县（CHGIS 有经县，前 144–316 年，在安平国境内），
//   照这样断句，安平国正好十三个县
// - 梁国「碭山，出文石」：县名是碭（「山出文石」是注文；CHGIS 这一时期也只有砀县）；
// - 鲁国「魯國，古奄國」：县名是魯（CHGIS 有鲁县，在今曲阜）
const TEXT_FIXES = [
  ["南深，澤故屬涿", "南深澤，故屬涿"],
  ["觀津，經西有漳水", "觀津，\n\u3000\u3000經，西有漳水"],
  ["碭山，出文石", "碭，山出文石"],
  ["魯國，古奄國", "魯，古奄國"],
];
// 维基文库本的错字：敦煌郡六城里的「拼泉」，《汉书·地理志》敦煌郡作「淵泉」，CHGIS 也有渊泉县（前 88–220 年，在敦煌郡境内）
const NAME_FIXES = { 拼泉: "渊泉" };

async function wikitext(j) {
  const file = join(RAW, `後漢書-卷${j}.json`);
  if (!existsSync(file)) {
    const q = new URLSearchParams({ action: "parse", page: title(j), prop: "wikitext|revid", format: "json", formatversion: "2" });
    const res = await fetch(`${API}?${q}`, { headers: { "User-Agent": "yutu-china-history-map data script" } });
    if (!res.ok) throw new Error(`下载 ${title(j)} 失败：HTTP ${res.status}`);
    mkdirSync(RAW, { recursive: true });
    writeFileSync(file, await res.text());
    console.log(`下载了 ${title(j)} → ${file}`);
  }
  const p = JSON.parse(readFileSync(file, "utf8")).parse;
  return { text: p.wikitext, revid: p.revid };
}

// 去掉 {{*|……}} 注文：可能跨行、套着别的模板，里面还可能有描述生僻字的单层花括号，按「{{」「}}」配对
function dropNotes(t) {
  let out = "";
  let i = 0;
  for (let k; (k = t.indexOf("{{*|", i)) >= 0; ) {
    out += t.slice(i, k);
    let depth = 0;
    let j = k;
    while (j < t.length) {
      if (t.startsWith("{{", j)) {
        depth += 1;
        j += 2;
      } else if (t.startsWith("}}", j)) {
        depth -= 1;
        j += 2;
        if (depth === 0) break;
      } else j += 1;
    }
    i = j;
  }
  return out + t.slice(i);
}

function clean(t) {
  // 繁简转换标记 -{……}-，可能套好几层
  for (let prev = ""; prev !== t; ) {
    prev = t;
    t = t.replace(/-\{([^{}|]*)\}-/g, "$1");
  }
  t = t.replace(/\{\{ProperNoun\|([^{}|]*)\}\}/g, "$1");
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
  t = t.replace(/\{\{(?:WavyBookMark|YL|另|僻字|cjkv|CJKV)\|([^{}|]*)(?:\|[^{}]*)?\}\}/g, "$1");
  return dropNotes(t);
}

const DIGITS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnNumber(s) {
  let n = 0;
  let cur = 0;
  for (const c of s) {
    if (c === "十") {
      n += (cur || 1) * 10;
      cur = 0;
    } else if (c === "百") {
      n += (cur || 1) * 100;
      cur = 0;
    } else cur = DIGITS[c] ?? 0;
  }
  return n + cur;
}

const counties = [];
const juns = [];
const revids = {};
for (const j of JUANS) {
  const { text, revid } = await wikitext(j);
  revids[j] = revid;
  let t = clean(text);
  for (const [a, b] of TEXT_FIXES) t = t.replace(a, b);
  const end = t.search(/\n=+\s*(校勘記|史論)\s*=+/);
  if (end >= 0) t = t.slice(0, end);
  const bracketed = t.includes("〖");
  let zhou = null;
  let jun = null;
  for (const raw of t.split("\n")) {
    const line = raw.trim();
    let m;
    if ((m = line.match(/^==([^=]+)==$/))) {
      zhou = simp(m[1].trim());
      jun = null;
      continue;
    }
    if ((m = line.match(/^===([^=]+)===$/))) {
      jun = { zhou, name: simp(m[1].trim()), juan: j, expect: null, count: 0 };
      juns.push(jun);
      continue;
    }
    if ((m = line.match(/^◎[　 ]*(.*)$/))) {
      const head = m[1];
      const fix = Object.keys(JUN_FIXES).find((k) => head.startsWith(k));
      const n = fix ? JUN_FIXES[fix] : head.match(/^([^。，\s]{1,4}?屬國|[^。，\s]{1,4}?属国|[^。，\s]{1,5}?(?:郡|國|国|尹))/)?.[1];
      if (!n) throw new Error(`卷${j}：认不出郡国名：${head.slice(0, 20)}`);
      jun = { zhou, name: simp(n), juan: j, expect: null, count: 0 };
      juns.push(jun);
    }
    if (!jun) continue;
    // 郡国的第一行：「……N城，户……」（属国是「别领N城」）
    if (jun.count === 0 && jun.expect === null && (m = line.match(/([一二三四五六七八九十百]+)城[，。]/))) {
      jun.expect = cnNumber(m[1]);
      continue;
    }
    const names = [];
    if (bracketed) {
      for (const b of line.matchAll(/〖([^〗]+)〗/g)) names.push(b[1]);
    } else if (raw.startsWith("　　") && !line.startsWith("右") && (m = line.match(/^([^，。\s]{1,6})(?:[，。]|$)/))) {
      names.push(m[1]);
    }
    for (const orig of names) {
      jun.count += 1;
      const name = simp(orig);
      counties.push({ zhou: jun.zhou, jun: jun.name, name: NAME_FIXES[name] ?? name, orig, juan: j });
    }
  }
}

const off = juns.filter((x) => x.expect !== x.count);
console.log(`《郡国志》：${juns.length} 个郡国，${counties.length} 个县；县数和原文「N 城」对不上的 ${off.length} 个：`);
for (const x of off) console.log(`  ${x.zhou} ${x.name}：原文 ${x.expect ?? "？"} 城，解析出 ${x.count} 个`);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify(
    {
      source: {
        title: "《续汉书·郡国志》（《后汉书》卷一百九至一百一十三），维基文库点校本",
        pages: JUANS.map((j) => ({ juan: j, title: title(j), revid: revids[j] })),
      },
      juns: juns.map(({ zhou, name, juan, expect, count }) => ({ zhou, name, juan, expect, count })),
      counties,
    },
    null,
    1,
  ),
);
console.log(`→ ${OUT}`);
