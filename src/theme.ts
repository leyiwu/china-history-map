// 地图和界面的配色、字体，三套：墨线舆图、青绿山水、现代地图集。加一套，就在 THEMES 里加一个同样结构的对象。
// 三套的图层、字号、线的虚实都一样，只有颜色、线宽和字体不同：换风格时地图不用重建（见 MapView.tsx 的 restyle），写得出来的名字也不变。

import type { RegimeColor } from "./types";

/** 缩放 3、6、9 级时的值 */
type Zooms = [number, number, number];

/**
 * 外缘界线（缩放 3 级和 8 级时的线宽）和它内侧的一条淡色边带；
 * 底色（缩放 3、6、9 级时的不透明度，全是 0 就不铺）；写在范围中间的大字（不透明度为 0 就不写）
 */
type Regime = {
  line: string;
  lineWidth: [number, number];
  lineOpacity: number;
  band: string;
  bandWidth: [number, number];
  bandOpacity: number;
  fill: string;
  fillOpacity: Zooms;
  label: string;
  labelOpacity: number;
};

export type MapTheme = {
  name: string;
  /** 按钮上的两三个字 */
  short: string;
  /** 「关于」里介绍这一套的一句 */
  intro: string;
  /** 图例和「关于」里说明底色的一句；ramp：底色按海拔上的，图例画一条色带 */
  ground?: { text: string; ramp?: boolean };
  /** 地图上的汉字用本机字体画（MapLibre 的 localIdeographFontFamily） */
  labelFont: string;
  /** 字体栈名里的 Bold / Regular 决定本机字体的粗细 */
  siteFont: string[];
  boldFont: string[];
  base: { background: string; water: string; waterLine: string; road: string; roadMajor: string; building: string; boundary: string; text: string; textHalo: string };
  hillshade: { shadow: string; highlight: string; accent: string; exaggeration: number; method: string };
  /** 按海拔上色：[海拔（米）, 颜色] */
  relief: [number, string][];
  /** 海面花纹：传统舆图画海用的鱼鳞波。不要花纹的写透明 */
  seaWaves: string;
  coast: { color: string; width: number; opacity: number };
  /** 海岸往海里的一道边带；不要的，不透明度写 0 */
  shoal: { color: string; width: number; opacity: number };
  ink: string; // 城址点
  siteLabel: string;
  paper: string; // 点的描边、文字光晕
  pass: string;
  disputed: string;
  frontier: string;
  frontierFlag: string;
  /** 旗帜外面一圈浅边 */
  bannerEdge: string;
  lake: string;
  lakeLabel: string;
  /** 湖泽的符号：底、水波和外框、水色、芦苇；legend 是图例里那个小图的底色 */
  marsh: { paper: string; ink: string; water: string; reed: string; legend: string };
  river: string;
  riverLabel: string;
  riverWidth: number;
  riverDash: number[];
  riverYellow: string;
  riverYellowEdge: string;
  riverYellowLabel: string;
  /** 运河：和天然河道分开；借黄河行船的一段两条线重合，运河画在上面 */
  canal: string;
  canalLabel: string;
  canalWidth: number;
  canalDash: number[];
  /** 今天还在的长城遗迹：断断续续的细线 */
  wall: { color: string; width: Zooms; dash: number[] };
  /** 照今天河道画的河用实线（见 periods.ts 的 solidRivers）：缩放 3、6、9 级时的线宽，大河粗一点 */
  riverSolid: { width: Zooms; big: Zooms; yellow: Zooms; yellowEdge: Zooms };
  /** 画出湖面的湖：水色和岸线 */
  lakeSurface: string;
  lakeShore: string;
  /** 山的图标（五岳的大一点、深一点）和山名 */
  mountain: { fill: string; fillMajor: string; ink: string; label: string };
  /** 山脉的名字（一个字一个字顺着山摆）、海名、岛名 */
  range: string;
  sea: string;
  island: string;
  zhouLabel: string;
  zhouLabelOpacity: number;
  zhouLabelSpacing: number;
  /** 缩放 3 级和 6 级时的州名字号 */
  zhouLabelSize: [number, number];
  jun: string;
  junLine: string;
  junLabel: string;
  /** 州界：推算的约略界线，海岸不画。缩放 3 级和 8 级时的线宽；dash 以线宽为单位 */
  zhouBorder: { color: string; width: [number, number]; opacity: number; dash: number[] };
  /** 一级政区分色：六种淡色，挨着的不同色（data.ts 的 tints）；缩放 3、6、9 级时的不透明度，全是 0 就看不见 */
  zhouFill: { colors: string[]; opacity: Zooms };
  /** 政权的颜色（数据里的 color 决定用哪一种，如汉的火德红）。五种都要分得清，几个政权并列时用 */
  regime: Record<RegimeColor, Regime>;
  /** 测距的线和点 */
  measure: string;
  selected: string;
  /** 界面（顶栏、面板、卡片）的颜色和框，写成 CSS 变量，见 styles.css */
  ui: Record<string, string>;
};

const SONG = "'Songti SC', 'STSong', 'Noto Serif SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'SimSun', serif";
const SANS = "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'Microsoft YaHei', sans-serif";

/** 政权的外缘：一条线，里边一道淡色边带。不铺底色、不写大字（2026-12-12 试过整片淡红和大字「汉」，不好看） */
const edge = (line: string, band: string, fill: string, label: string, bandOpacity = 0.2): Regime => ({
  line,
  lineWidth: [1.4, 2.8],
  lineOpacity: 1,
  band,
  bandWidth: [5, 12],
  bandOpacity,
  fill,
  fillOpacity: [0, 0, 0],
  label,
  labelOpacity: 0,
});

/** 墨线舆图：宣纸底、淡墨山影、墨色海岸、海面鱼鳞波、朱色郡国治所、赭石色点划线的州界、朱红的汉的外缘 */
const INK: MapTheme = {
  name: "墨线舆图",
  short: "墨线",
  intro: "宣纸、淡墨的山、朱色的治所，照传统舆图的样子。",
  labelFont: SONG,
  siteFont: ["Noto Sans Regular"],
  boldFont: ["Noto Sans Bold"],
  base: { background: "#eee6d1", water: "#d3d9cf", waterLine: "#8d9b95", road: "#d8cbb0", roadMajor: "#cdb98f", building: "#e2d6bc", boundary: "#9a8a72", text: "#3a2f24", textHalo: "#f3ecdc" },
  hillshade: { shadow: "#4f4434", highlight: "#fbf7ec", accent: "#3e352a", exaggeration: 0.42, method: "igor" },
  relief: [
    [-1, "rgba(0,0,0,0)"],
    [0, "rgba(238,230,209,0)"],
    [400, "rgba(110,92,64,0.05)"],
    [1500, "rgba(90,75,55,0.13)"],
    [3000, "rgba(70,60,45,0.2)"],
    [5000, "rgba(60,52,40,0.26)"],
  ],
  seaWaves: "rgba(70, 92, 88, 0.32)",
  coast: { color: "#4d5a55", width: 0.9, opacity: 0.8 },
  shoal: { color: "#4d5a55", width: 6, opacity: 0 },
  ink: "#2e241b",
  siteLabel: "#2e241b",
  paper: "#f3ecdc",
  pass: "#46593a",
  disputed: "#6e3a62",
  frontier: "#2b1d3a",
  frontierFlag: "#4a3366",
  bannerEdge: "rgba(246,239,223,0.95)",
  lake: "#5b7f86",
  lakeLabel: "#2c4f57",
  marsh: { paper: "rgba(246,239,223,0.92)", ink: "#2f6f82", water: "rgba(79,143,163,0.35)", reed: "#4a6b3a", legend: "#c9dde2" },
  river: "#40606e",
  riverLabel: "#2c4a56",
  riverWidth: 2.2,
  riverDash: [2, 1.5],
  riverYellow: "#c99a2e",
  riverYellowEdge: "#7d5a12",
  riverYellowLabel: "#6b4c0c",
  canal: "#1f5a68",
  canalLabel: "#17434e",
  canalWidth: 2.2,
  canalDash: [5, 1.5],
  wall: { color: "#5b4a3a", width: [1.2, 2.2, 3.4], dash: [1.6, 0.9] },
  riverSolid: { width: [1, 1.7, 2.6], big: [1.7, 2.6, 3.5], yellow: [1.7, 2.8, 3.6], yellowEdge: [2.9, 4.4, 5.6] },
  lakeSurface: "#c3d1cc",
  lakeShore: "#4d5a55",
  mountain: { fill: "#cfc7a6", fillMajor: "#b9b48f", ink: "#4c3b28", label: "#5a4630" },
  range: "#6d573c",
  sea: "#5d7d80",
  island: "#3b2a1c",
  zhouLabel: "#3b2a1c",
  zhouLabelOpacity: 0.72,
  zhouLabelSpacing: 0.6,
  zhouLabelSize: [15, 25],
  jun: "#a8382a",
  junLine: "#9c5b2e",
  junLabel: "#7a3420",
  // 2026-12-13 先加深：原来州界 #4a3828、透明度 0.85、线宽 1.2–2.4，汉的外缘 #a8382a、透明度 0.85，看着太浅；
  // 州界改成墨色 #2e2219（透明度 0.95）后又和墨色的城点分不清，同一天改成赭石色。不用朱色，朱色已经是郡国治所、汉的外缘和选中
  zhouBorder: { color: "#8c5a2b", width: [1.4, 2.6], opacity: 0.9, dash: [6, 2, 1.2, 2] },
  zhouFill: { colors: ["#000", "#000", "#000", "#000", "#000", "#000"], opacity: [0, 0, 0] },
  regime: {
    red: edge("#8a2a1c", "#a3372a", "#c0503a", "#a8382a"),
    yellow: edge("#8a6410", "#b5851a", "#c99a2e", "#8a6410", 0.28),
    blue: edge("#2b4a72", "#3d6a9c", "#5a7fa8", "#2b4a72", 0.22),
    green: edge("#3f5a26", "#5c7d3a", "#7d9a58", "#3f5a26", 0.26),
    purple: edge("#5b3567", "#7d4f8c", "#93689f", "#5b3567", 0.22),
  },
  measure: "#1d4ed8",
  selected: "#c0392b",
  ui: {
    "--paper": "#f3ecdc",
    "--paper-2": "#e9dfc8",
    "--card": "rgba(243, 236, 220, 0.97)",
    "--ink": "#2e241b",
    "--ink-soft": "#6b5a44",
    "--rule": "#3b2f22",
    "--accent": "#a8382a",
    "--line": "#c9b792",
    "--hair": "rgba(59, 47, 34, 0.35)",
    "--note": "#ece2c8",
    "--scale-ink": "#3b2f22",
    "--sheet-radius": "2px",
    // 空的：搜索框里的提示字用浏览器自己的颜色
    "--bar-hint": "",
    "--scale": "rgba(243, 236, 220, 0.85)",
    "--radius": "2px",
    "--btn-radius": "0px",
    "--frame": "inset 0 0 0 3px rgba(243, 236, 220, 0.97), inset 0 0 0 4px rgba(59, 47, 34, 0.4), 0 4px 14px rgba(40, 28, 12, 0.12)",
    "--frame-about": "inset 0 0 0 4px #f3ecdc, inset 0 0 0 5px rgba(59, 47, 34, 0.4), 0 8px 30px rgba(0, 0, 0, 0.25)",
    "--bar": "#f1e9d6",
    "--bar-ink": "#2e241b",
    "--bar-soft": "#6b5a44",
    "--bar-rule": "#3b2f22",
    "--bar-accent": "#a8382a",
    "--bar-hover": "#e9dfc8",
    "--bar-frame": "0 2px 0 0 #f1e9d6, 0 3px 0 0 #3b2f22, 0 6px 14px rgba(40, 28, 12, 0.1)",
    "--seal": "#a8382a",
    "--seal-ink": "#f7eddb",
    "--seal-line": "rgba(247, 237, 219, 0.9)",
    "--font": SONG,
  },
};

/** 青绿山水：绢色的平地，赭石的山脚，石绿的山，石青的高原；海面淡青，浅色水纹 */
const QINGLU: MapTheme = {
  ...INK,
  name: "青绿山水",
  short: "青绿",
  intro: "绢色的平地、石绿的山、石青的高原，用青绿山水画的颜色。",
  ground: { text: "底色照今天的地势高低上，不是当时的草木。", ramp: true },
  base: { background: "#ecdfc0", water: "#a3c3bf", waterLine: "#5f8f96", road: "#d6c6a2", roadMajor: "#c9b383", building: "#dfd0b0", boundary: "#8a7a62", text: "#2f271d", textHalo: "#f1e7cf" },
  hillshade: { shadow: "#27504a", highlight: "#fff6dc", accent: "#2f5a50", exaggeration: 0.42, method: "standard" },
  relief: [
    [-1, "rgba(0,0,0,0)"],
    [0, "#ecdfc0"],
    [120, "#e7d9b3"],
    [350, "#d8d2a8"],
    [800, "#b7cda8"],
    [1400, "#92bda4"],
    [2200, "#75aa9e"],
    [3200, "#689ba8"],
    [4200, "#7ba4b8"],
    [5200, "#a6c1ce"],
    [6200, "#e3eae4"],
  ],
  seaWaves: "rgba(247, 243, 226, 0.42)",
  coast: { color: "#3d6a6c", width: 1, opacity: 0.85 },
  shoal: { color: "#e6eedf", width: 6, opacity: 0.55 },
  ink: "#2a1d12",
  siteLabel: "#2a1d12",
  paper: "#f6edd6",
  pass: "#12694c",
  disputed: "#74317a",
  frontier: "#3a1a4a",
  frontierFlag: "#6b3a86",
  bannerEdge: "rgba(246,237,214,0.95)",
  lake: "#3f86a0",
  lakeLabel: "#164a5e",
  marsh: { paper: "rgba(240,244,228,0.94)", ink: "#1f6a80", water: "rgba(79,152,170,0.35)", reed: "#2f6b45", legend: "#bfdcdc" },
  river: "#1f6388",
  riverLabel: "#174b66",
  riverYellow: "#e0a925",
  riverYellowEdge: "#7d560a",
  riverYellowLabel: "#634405",
  canal: "#0f5570",
  canalLabel: "#0d4358",
  wall: { ...INK.wall, color: "#4a3320" },
  lakeSurface: "#a3c3bf",
  lakeShore: "#3d6a6c",
  mountain: { fill: "#9cc39a", fillMajor: "#5b95ab", ink: "#23413a", label: "#2c4030" },
  range: "#4a4a2c",
  sea: "#3c6f74",
  island: "#2a1d12",
  zhouLabel: "#2a1d12",
  zhouLabelOpacity: 0.8,
  jun: "#b03020",
  junLabel: "#7e2716",
  zhouBorder: { ...INK.zhouBorder, color: "#7a4315" },
  regime: {
    red: edge("#8f1f14", "#b5382a", "#c0503a", "#8f1f14", 0.26),
    yellow: edge("#8a5a00", "#d49a10", "#d9a83a", "#8a5a00", 0.36),
    blue: edge("#17437a", "#2f6fb0", "#5a8fc4", "#17437a", 0.3),
    green: edge("#124f38", "#1f7a55", "#4f9a78", "#124f38", 0.32),
    purple: edge("#5a2468", "#8a4a9c", "#a673b4", "#5a2468", 0.3),
  },
  measure: "#1d4ed8",
  selected: "#d0301c",
  ui: {
    ...INK.ui,
    "--paper": "#f7efdb",
    "--paper-2": "#ece4c8",
    "--card": "rgba(247, 239, 219, 0.97)",
    "--ink": "#2a2418",
    "--ink-soft": "#62593f",
    "--rule": "#a98a45",
    "--accent": "#a2341f",
    "--line": "#d4c396",
    "--hair": "rgba(140, 112, 50, 0.5)",
    "--note": "#e9ecd2",
    "--scale-ink": "#2a2418",
    "--sheet-radius": "4px 4px 0 0",
    "--bar-hint": "#b9c4ae",
    "--scale": "rgba(247, 239, 219, 0.85)",
    "--radius": "4px",
    "--btn-radius": "3px",
    "--frame": "inset 0 3px 0 0 #2b5f57, 0 4px 16px rgba(20, 48, 42, 0.22)",
    "--frame-about": "inset 0 4px 0 0 #2b5f57, 0 8px 30px rgba(0, 0, 0, 0.3)",
    "--bar": "#234b46",
    "--bar-ink": "#f5ecd4",
    "--bar-soft": "#c3cdb6",
    "--bar-rule": "#c9a95c",
    "--bar-accent": "#f0cb74",
    "--bar-hover": "rgba(255, 255, 255, 0.1)",
    "--bar-frame": "0 2px 0 0 #c9a95c, 0 6px 14px rgba(20, 48, 42, 0.22)",
  },
};

/** 现代地图集：白纸、灰影、淡蓝的海，一级政区分色，黑体字 */
const ATLAS: MapTheme = {
  ...INK,
  name: "现代地图集",
  short: "地图集",
  intro: "浅色的底，各个政区铺一层淡色，像今天的历史地图集。",
  ground: { text: "各个政区的底色只为分得清，颜色没有别的意思。" },
  labelFont: SANS,
  base: { background: "#f7f5ef", water: "#cfe3ee", waterLine: "#9ec0d0", road: "#e3ded3", roadMajor: "#d6cfc0", building: "#e6e2da", boundary: "#a7a39b", text: "#3d4047", textHalo: "#ffffff" },
  hillshade: { shadow: "#4b5563", highlight: "#ffffff", accent: "#5b6472", exaggeration: 0.36, method: "igor" },
  relief: [
    [-1, "rgba(0,0,0,0)"],
    [0, "#f7f5ef"],
    [500, "#f4f1e9"],
    [1500, "#efebe0"],
    [3000, "#e9e4d7"],
    [5000, "#e3ddce"],
  ],
  seaWaves: "rgba(0, 0, 0, 0)",
  coast: { color: "#6fa0ba", width: 1, opacity: 0.95 },
  shoal: { color: "#a9cde0", width: 6, opacity: 0.6 },
  ink: "#23272e",
  siteLabel: "#23272e",
  paper: "#ffffff",
  pass: "#1f7a55",
  disputed: "#8a3fb0",
  frontier: "#3b2170",
  frontierFlag: "#6a4bb0",
  bannerEdge: "rgba(255,255,255,0.95)",
  lake: "#4f9bc4",
  lakeLabel: "#1f5f82",
  marsh: { paper: "rgba(255,255,255,0.95)", ink: "#2f83b5", water: "rgba(120,186,220,0.35)", reed: "#4c8a5a", legend: "#d3e8f3" },
  river: "#2f83b5",
  riverLabel: "#1f6490",
  riverYellow: "#eab219",
  riverYellowEdge: "#966706",
  riverYellowLabel: "#765104",
  canal: "#0f6f8c",
  canalLabel: "#0c566d",
  wall: { ...INK.wall, color: "#6b7280" },
  lakeSurface: "#cfe3ee",
  lakeShore: "#6fa0ba",
  mountain: { fill: "#d9d3c4", fillMajor: "#b7ad97", ink: "#5a5343", label: "#5b5546" },
  range: "#7c7565",
  sea: "#4f8fb0",
  island: "#374151",
  zhouLabel: "#374151",
  zhouLabelOpacity: 0.8,
  jun: "#c2402b",
  junLabel: "#9b3322",
  zhouBorder: { ...INK.zhouBorder, color: "#7b7486" },
  zhouFill: { colors: ["#f0b429", "#6bb37a", "#ef8a7a", "#9b8ad6", "#54b3c4", "#d98cc0"], opacity: [0.24, 0.17, 0.09] },
  regime: {
    red: edge("#b3261e", "#d6453a", "#e57368", "#b3261e", 0.22),
    yellow: edge("#94660a", "#e0a81c", "#efc04a", "#94660a", 0.34),
    blue: edge("#1f56a8", "#3b82d6", "#6ea6e6", "#1f56a8", 0.24),
    green: edge("#1f6b3f", "#3a9d62", "#6cbd8a", "#1f6b3f", 0.26),
    purple: edge("#6b2a94", "#9a57c4", "#b98ad8", "#6b2a94", 0.24),
  },
  selected: "#e0481c",
  ui: {
    ...INK.ui,
    "--paper": "#ffffff",
    "--paper-2": "#f1f3f5",
    "--card": "rgba(255, 255, 255, 0.98)",
    "--ink": "#1f2937",
    "--ink-soft": "#667085",
    "--rule": "#d0d5dd",
    "--accent": "#b5432a",
    "--line": "#e4e7ec",
    "--hair": "#e4e7ec",
    "--note": "#fbf3ea",
    "--scale-ink": "#475467",
    "--sheet-radius": "14px 14px 0 0",
    "--scale": "rgba(255, 255, 255, 0.88)",
    "--radius": "10px",
    "--btn-radius": "7px",
    "--frame": "0 1px 2px rgba(16, 24, 40, 0.08), 0 6px 18px rgba(16, 24, 40, 0.12)",
    "--frame-about": "0 10px 34px rgba(16, 24, 40, 0.28)",
    "--bar": "#ffffff",
    "--bar-ink": "#1f2937",
    "--bar-soft": "#667085",
    "--bar-rule": "#d0d5dd",
    "--bar-accent": "#b5432a",
    "--bar-hover": "#f1f3f5",
    "--bar-frame": "0 4px 14px rgba(16, 24, 40, 0.08)",
    "--seal": "#b5432a",
    "--seal-ink": "#ffffff",
    "--seal-line": "rgba(255, 255, 255, 0.85)",
    "--font": SANS,
  },
};

export const THEMES = { ink: INK, qinglu: QINGLU, atlas: ATLAS };
export type ThemeId = keyof typeof THEMES;

/** 读者选的风格记在这台设备的浏览器里，不写进链接 */
const KEY = "yutu-style";
function saved(): ThemeId {
  try {
    const id = localStorage.getItem(KEY);
    if (id && id in THEMES) return id as ThemeId;
  } catch {
    // 浏览器不让存的，用默认的
  }
  return "ink";
}

export let themeId = saved();
/** 现在用的这一套。换风格时会变：要在用的时候读，不要在文件开头存成常量 */
export let THEME: MapTheme = THEMES[themeId];

export function chooseTheme(id: ThemeId) {
  themeId = id;
  THEME = THEMES[id];
  applyThemeToCss(document.documentElement);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // 存不了就只管这一次
  }
}

const svg = (body: string) => `url("data:image/svg+xml,${body.replace(/#/g, "%23")}")`;
/** 图例里的湖、山、旗帜，和地图上的符号一样（MapView.tsx 的 marshIcon、bannerIcon，landscape.ts 的 peakIcon） */
const pictures = (t: MapTheme) => ({
  "--pic-lake": svg(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 20'><ellipse cx='14' cy='10' rx='13' ry='9' fill='${t.marsh.legend}' stroke='${t.marsh.ink}'/><path d='M6 8q2-2 4 0t4 0 4 0 4 0M5 12q2-2 4 0t4 0 4 0 4 0 4 0M8 16q2-2 4 0t4 0 4 0' fill='none' stroke='${t.marsh.ink}' stroke-width='1.3'/></svg>`,
  ),
  "--pic-peak": svg(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 17' fill='${t.mountain.fillMajor}' stroke='${t.mountain.ink}' stroke-width='1.3' stroke-linejoin='round'><path d='M1.6 15.2Q4.6 9.8 6.2 7.6 8 10 10.8 15.2ZM12.9 15.2Q16.1 8.8 17.8 6.6 19.8 9 22.7 15.2ZM6 15.6Q9.9 4.4 12 2.2 14.4 4.6 18 15.6Z'/></svg>`,
  ),
  "--pic-banner": svg(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 26'><path d='M4.5 2.4V25' stroke='${t.frontier}' stroke-width='1.6' stroke-linecap='round'/><circle cx='4.5' cy='2.2' r='1.6' fill='${t.frontier}'/><path d='M5.3 4H18.5L14.6 8.4 18.5 12.8H5.3Z' fill='${t.frontierFlag}' stroke='${t.frontier}' stroke-width='1.1' stroke-linejoin='round'/></svg>`,
  ),
});

/** 界面的颜色，和图例里跟地图一致的颜色，写成 CSS 变量（styles.css 里用），免得两边各写一份 */
export function applyThemeToCss(root: HTMLElement) {
  const t = THEME;
  const vars: Record<string, string> = {
    ...t.ui,
    ...pictures(t),
    "--ground": t.base.background,
    "--site": t.ink,
    "--pass": t.pass,
    "--disputed": t.disputed,
    "--jun": t.jun,
    "--river": t.river,
    "--river-yellow": t.riverYellow,
    "--river-yellow-edge": t.riverYellowEdge,
    "--canal": t.canal,
    "--wall": t.wall.color,
    "--zhou-border": t.zhouBorder.color,
    // 图例的色带：低处变化密，按海拔的平方根排开
    "--ramp": t.relief.filter(([h]) => h >= 0).map(([h, c]) => `${c} ${Math.round(100 * Math.sqrt(h / t.relief[t.relief.length - 1][0]))}%`).join(", "),
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  // 手机浏览器顶上那一条跟着顶栏走
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.ui["--bar"]);
}
