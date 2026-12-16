// 整理《明史·地理志》（卷四十至四十六，维基文库点校本）的政区名单：两京十三司 → 府、直隶州、都司等 → 属州 → 县、卫所、土司。
// 给 scripts/build_ming_seeds.py 用：按名字去 CHGIS 找 1582 年的点，推算各省的约略范围（做法同 196 年的 jgz_counties.mjs）。
//
// 用法：node scripts/mingshi_dili.mjs
// 输入：data/raw/wikisource/明史-卷40.json … 卷46.json（维基文库 API 返回的 wikitext；没有就先下载，不进 git）
// 输出：data/local/ming-units.json（不进 git）
//
// 原文的格式（各卷不一样）：
// - 两京、各布政司是二级标题；府、直隶州、辽东都司、山西行都司等多是三级标题，属州有的是四级标题；
//   江西整节、万全都司、陕西行都司、四川行都司没有标题，写在段落里（「南昌府元龍興路……領州一、縣七：」）；
// - 县写成「县名倚」（附郭）或「县名府西南」「县名州東」（在府、州的哪个方向），广西多一个逗号（「興安，府北」）；
// - 属州写成「州名 洪武初……」「州名元……」，后面有「領縣N」的，接着列它的县；
// - 卫所、土司写成「某衛元……」「某長官司府西南」。
// 每个府核对一遍：解析出的属州、县数要等于原文「領州N，縣N」，对不上的打印出来。
// 《明史·地理志》写的是明末的政区；1582 年时的样子由 build_ming_seeds.py 核对（只用 CHGIS 1582 年有效的点，
// 原文写了万历十一年以后改隶属的列出来人工看）。
// 调试：DEBUG=府名,府名 node scripts/mingshi_dili.mjs 打印这几个府解析出的单位。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as OpenCC from "opencc-js/t2cn";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(ROOT, "data/raw/wikisource");
const OUT = join(ROOT, "data/local/ming-units.json");
const JUANS = [40, 41, 42, 43, 44, 45, 46];
const API = "https://zh.wikisource.org/w/api.php";
const title = (j) => `明史 (維基文庫點校本)/卷${j}`;

const t2cn = OpenCC.Converter({ from: "hk", to: "cn" });
const simp = (s) => t2cn(s);

// 二级标题 → 一级政区（本站记录的 id）
const PROVINCES = {
  京師: "bei-zhili",
  南京: "nan-zhili",
  山東等處承宣布政使司: "shandong-buzhengsi",
  山西等處承宣布政使司: "shanxi-buzhengsi",
  河南等處承宣布政使司: "henan-buzhengsi",
  陝西等處承宣布政使司: "shaanxi-buzhengsi",
  四川等處承宣布政使司: "sichuan-buzhengsi",
  江西等處承宣布政使司: "jiangxi-buzhengsi",
  湖廣等處承宣布政使司: "huguang-buzhengsi",
  浙江等處承宣布政使司: "zhejiang-buzhengsi",
  福建等處承宣布政使司: "fujian-buzhengsi",
  廣東等處承宣布政使司: "guangdong-buzhengsi",
  廣西等處承宣布政使司: "guangxi-buzhengsi",
  雲南等處承宣布政使司: "yunnan-buzhengsi",
  貴州等處承宣布政使司: "guizhou-buzhengsi",
};

// 维基文库本的错字和格式问题（只改影响名字、层级的）：[卷, 原文, 改成]，依据写在后面
const TEXT_FIXES = [
  // 江西：南康府，元南康路（《元史·地理志》江西行省有南康路；同一段下文「壬寅年四月改曰南康府」）
  [43, "南唐府元南唐路", "南康府元南康路"],
  // 山西太原府：岢岚州（下文「嵐縣州南」，CHGIS 作岢岚州）
  [41, "苛嵐州", "岢嵐州"],
  // 南直隶淮安府：海州一段接在沭阳那一段后面，没有换行
  [40, "。海州元曰海寧州", "。\n　　海州元曰海寧州"],
  // 陕西临洮府：河州是临洮府的属州（「領州二」，同蘭州），标题级别错成了府一级
  [42, "===河州===", "====河州===="],
  // 广东：罗定州直隶布政司（「萬曆五年五月升爲羅定州，直隸布政司」），标题级别错成了琼州府的属州
  [45, "====羅定州====", "===羅定州==="],
  // 广西全州的标题左右等号不对称
  [45, "===全州====", "===全州==="],
  // 云南大理府：邓川州（下文「鄧川州北有鐘山」），标题脱「川」字
  [46, "====鄧州====", "====鄧川州===="],
  // 云南：干崖宣抚司（同一段下文「永樂元年正月析置幹崖長官司」），「干」误作「十」
  [46, "十崖宣撫司元鎮西路", "干崖宣撫司元鎮西路"],
  // 北直隶真定府：井陉（CHGIS 作井陉县），「陘」误作「徑」
  [40, "井徑府西南", "井陘府西南"],
  // 北直隶广平府：成安，「安」字重出
  [40, "成安安府南", "成安府南"],
  // 山西太原府：盂县（元盂州，北有滹沱河；CHGIS 作盂县），「盂」误作「孟」（河南怀庆府另有孟县）
  [41, "孟府東北。元孟州。", "盂府東北。元盂州。"],
  // 四川：天全六番招讨司的标题里混进了正文的「元六番招討司」
  [43, "===天全六番招討司元六番招討司===", "===天全六番招討司==="],
];

async function wikitext(j) {
  const file = join(RAW, `明史-卷${j}.json`);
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

function clean(t) {
  for (let prev = ""; prev !== t; ) {
    prev = t;
    t = t.replace(/-\{([^{}|]*)\}-/g, "$1");
  }
  t = t.replace(/\{\{(?:YL|ProperNoun|WavyBookMark|另|僻字|cjkv|CJKV)\|([^{}|]*)(?:\|[^{}]*)?\}\}/g, "$1");
  t = t.replace(/\{\{PUA\|[^{}]*\}\}/g, "□");
  t = t.replace(/\{\{textquality\|[^{}]*\}\}/g, "");
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
  return t;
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
    } else if (c !== "有") cur = DIGITS[c] ?? 0;
  }
  return n + cur;
}

const NUM = "[一二三四五六七八九十百有]+";
const REIGNS = "洪武|建文|永樂|洪熙|宣德|正統|景泰|天順|成化|弘治|正德|嘉靖|隆慶|萬曆|泰昌|天啓|崇禎";
const SUFFIX = "(?:都指揮使司|指揮使司|軍民府|御夷府|御夷州|宣慰使司|宣慰司|宣撫司|安撫司|招討司|長官司|蠻夷官司|千戶所|府|州|衛|所|堡)";
// 「县名倚」「县名，倚」「县名 倚」（附郭）
const FUGUO = /^([^，。、\s　]{1,14}?)[，\s　]?(?:倚|附郭)/;
// 「县名府西南」「县名州東」「某長官司宣慰司北」「某長官司司城西南」「賀府，東南」：在上级治所的哪个方向
const POS = /^，?(?:宣慰使司|宣慰司|宣撫司|安撫司|長官司|司城|所城|衛城|府|州|衛|司|所)，?((?:少)?[東西南北]{1,2}(?:少[東西南北])?)(?![東西南北少有])/;
// 有沿革的政区、卫所、土司：「通州 洪武初」「昌平州元昌平縣」「桂林府，元靜江路」「定遼中衛元遼陽路」
const UNIT = new RegExp(`^([^，。、\\s　屬置年月有曰改省以於]{1,14}?${SUFFIX})(?=[，、。 　東西南北]|元|本|舊|故|即|在|亦|俱|領|治|自|明玉珍|太祖|吳|唐|宋|初|後|大江|大河|${REIGNS})`);
// 不写方位的县：「新寧元屬達州」「壁山成化十九年……置」「歸化東北有交七浦」
const BARE = new RegExp(`^([^，。、\\s　]{1,4}?)(?=元|本|明玉珍|${REIGNS}|[東西南北]{1,2}有)`);
const ENDS = new RegExp(`${SUFFIX}$`);
const kindOf = (name) =>
  /(長官司|官司|安撫司|宣撫司|宣慰使司|宣慰司|招討司)$/.test(name)
    ? "土司"
    : /都指揮使司$/.test(name)
      ? "都司"
      : /(指揮使司|衛)$/.test(name)
        ? "卫"
        : /府$/.test(name)
          ? "府"
          : /州$/.test(name)
            ? "州"
            : /所$/.test(name)
              ? "所"
              : /堡$/.test(name)
                ? "堡"
                : "县";

/** 段落开头的名字和方位：先认附郭，再找最早出现的「上级 + 方位」（名字不超过 14 个字、不含标点） */
function lead(line) {
  let m;
  if ((m = line.match(FUGUO))) return { name: m[1], pos: "倚" };
  for (let i = 1; i <= 14 && i < line.length; i++) {
    if (/[，。、\s　]/.test(line[i - 1])) break;
    if ((m = line.slice(i).match(POS))) return { name: line.slice(0, i), pos: m[0].replace(/，/g, "") };
  }
  return null;
}

const tops = []; // 府、直隶州、都司等：直接隶属两京十三司的
const units = []; // 属州、县、卫所、土司
const unknown = []; // 认不出来的段落
const revids = {};
for (const j of JUANS) {
  const { text, revid } = await wikitext(j);
  revids[j] = revid;
  let t = clean(text);
  for (const [k, a, b] of TEXT_FIXES) {
    if (k !== j) continue;
    if (!t.includes(a)) throw new Error(`卷${j}：找不到要改的「${a}」`);
    t = t.split(a).join(b);
  }
  let prov = null;
  let top = null;
  let zhou = null; // 正在列它的县的属州
  const newTop = (name, how) => {
    top = { prov, name, kind: kindOf(name), juan: j, how, expectZhou: null, expectXian: null, zhou: 0, xian: 0 };
    tops.push(top);
    zhou = null;
  };
  const expectOf = (line) => line.match(new RegExp(`領(?:州(${NUM})[，、])?縣(${NUM})`));
  const add = (u) => {
    units.push(u);
    if (u.kind === "县") {
      top.xian += 1;
      if (u.zhou) zhou.count += 1;
    }
    if (u.kind === "州" && !u.zhou) {
      top.zhou += 1;
      zhou = null;
    }
    return u;
  };
  for (const raw of t.split("\n")) {
    const line = raw.trim().replace(/^　+/, "");
    if (!line) continue;
    let m;
    if ((m = raw.match(/^(=+)\s*([^=]+?)\s*=+\s*$/))) {
      const level = m[1].length;
      const name = m[2].trim();
      if (level === 2) {
        prov = PROVINCES[name] ?? null;
        top = null;
        zhou = null;
      } else if (prov && level === 3) newTop(name, "标题");
      else if (prov && level === 4 && top) {
        const u = add({ prov, top: top.name, zhou: null, name, kind: kindOf(name), juan: j, how: "标题", expect: null, count: 0 });
        zhou = u.kind === "州" ? u : null;
      }
      continue;
    }
    if (!prov || !raw.startsWith("　　")) continue;
    if (/^(以上|○)/.test(line)) continue;
    const ld = lead(line);
    // 这一段是不是正在说的那个政区自己的沿革（标题下的第一段）；「武昌府東」这种是县，不算
    const self = [zhou?.name, top?.name].find((n) => n && line.startsWith(n) && !(ld && ld.name.length < n.length));
    if (self) {
      (zhou && self === zhou.name ? zhou : top).text = line;
      if ((m = expectOf(line))) {
        if (zhou && self === zhou.name) zhou.expect = cnNumber(m[2]);
        else {
          top.expectZhou = m[1] ? cnNumber(m[1]) : 0;
          top.expectXian = cnNumber(m[2]);
        }
      }
      continue;
    }
    // 没有标题的府（江西）、都司（万全、陕西行都司、四川行都司）：名字以府、都司结尾，又写了「領……」
    if (!ld && (m = line.match(UNIT)) && /(府|都指揮使司)$/.test(m[1]) && /領/.test(line)) {
      newTop(m[1], "段落");
      top.text = line;
      if ((m = expectOf(line))) {
        top.expectZhou = m[1] ? cnNumber(m[1]) : 0;
        top.expectXian = cnNumber(m[2]);
      }
      continue;
    }
    if (!top && /《禹貢》/.test(line)) continue; // 两京、各布政司的总述
    if (!top) {
      unknown.push(`卷${j} ${prov}：${line.slice(0, 24)}`);
      continue;
    }
    // 几个写在一句里：「定遼左衛、定遼右衛俱洪武六年十一月置」「鎮道安撫司、楊塘安撫司二司地」
    if ((m = line.match(/^([^，。]+?)(?=俱|亦俱|並|[二三四五六七八九十]司|，|。)/)) && m[1].includes("、") && m[1].split("、").every((x) => ENDS.test(x))) {
      for (const name of m[1].split("、")) add({ prov, top: top.name, zhou: null, name, kind: kindOf(name), juan: j, how: "并列", text: line });
      continue;
    }
    if (ld) {
      // 「吳堡州南」是县（吴堡县）；堡只在万全都司下面，写法是「長安嶺堡永樂九年置」
      const kind = kindOf(ld.name) === "堡" ? "县" : kindOf(ld.name);
      const under = ld.pos.startsWith("州") && zhou && kind === "县" ? zhou : null;
      const u = add({ prov, top: top.name, zhou: under?.name ?? null, name: ld.name, kind, juan: j, pos: ld.pos, how: "方位", text: line });
      // 有县的属州：后面「县名州東」的县归它
      if (kind === "州" && (m = line.match(new RegExp(`領縣(${NUM})`)))) zhou = Object.assign(u, { expect: cnNumber(m[1]), count: 0 });
      continue;
    }
    if ((m = line.match(BARE)) && !ENDS.test(m[1])) {
      // 不写方位的县跟在属州后面的，算这个州的（云南晋宁州的归化）
      add({ prov, top: top.name, zhou: zhou?.name ?? null, name: m[1], kind: "县", juan: j, how: "无方位", text: line });
      continue;
    }
    if ((m = line.match(UNIT))) {
      const kind = kindOf(m[1]);
      const u = add({ prov, top: top.name, zhou: null, name: m[1], kind, juan: j, how: "沿革", text: line });
      if (kind === "州" && (m = line.match(new RegExp(`領縣(${NUM})`)))) zhou = Object.assign(u, { expect: cnNumber(m[1]), count: 0 });
      continue;
    }
    unknown.push(`卷${j} ${prov} ${top.name}：${line.slice(0, 24)}`);
  }
}

if (process.env.DEBUG) {
  for (const name of process.env.DEBUG.split(",")) {
    console.log(`== ${name}`);
    for (const u of units.filter((u) => u.top === name)) console.log(`  ${u.kind} ${u.name}${u.zhou ? `（属 ${u.zhou}）` : ""} ${u.pos ?? ""} ${u.how}`);
  }
}
const offTop = tops.filter((t) => t.expectXian !== null && (t.expectXian !== t.xian || (t.expectZhou ?? 0) !== t.zhou));
const offZhou = units.filter((u) => u.expect !== undefined && u.expect !== null && u.expect !== u.count);
const byKind = {};
for (const u of units) byKind[u.kind] = (byKind[u.kind] ?? 0) + 1;
console.log(`《明史·地理志》：一级政区 ${new Set(tops.map((t) => t.prov)).size} 个，府、直隶州、都司等 ${tops.length} 个，其下 ${units.length} 个（${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join("，")}）`);
console.log(`属州、县数和原文「領州N，縣N」对不上的 ${offTop.length} 个：`);
for (const t of offTop) console.log(`  ${t.prov} ${t.name}：原文 州 ${t.expectZhou} 县 ${t.expectXian}，解析出 州 ${t.zhou} 县 ${t.xian}`);
console.log(`县数和原文「領縣N」对不上的属州 ${offZhou.length} 个：`);
for (const z of offZhou) console.log(`  ${z.prov} ${z.top} ${z.name}：原文 ${z.expect}，解析出 ${z.count}`);
console.log(`认不出的段落 ${unknown.length} 个${unknown.length ? "：" : ""}`);
for (const u of unknown) console.log(`  ${u}`);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(
  OUT,
  JSON.stringify(
    {
      source: {
        title: "《明史·地理志》（卷四十至四十六），维基文库点校本",
        pages: JUANS.map((j) => ({ juan: j, title: title(j), revid: revids[j] })),
      },
      tops: tops.map(({ prov, name, kind, juan, how, expectZhou, expectXian, zhou, xian, text }) => ({
        prov, name: simp(name), orig: name, kind, juan, how, expectZhou, expectXian, zhou, xian, text: text ?? null,
      })),
      units: units.map(({ prov, top, zhou, name, kind, juan, how, pos, text }) => ({
        prov, top: simp(top), zhou: zhou ? simp(zhou) : null, name: simp(name), orig: name, kind, juan, how, pos: pos ?? null, text: text ?? null,
      })),
    },
    null,
    1,
  ),
);
console.log(`→ ${OUT}`);
