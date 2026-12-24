// 地图和界面的配色、字体。加一套风格，就在 THEMES 里加一个同样结构的对象。
// 各套的图层、字号、线的虚实要一样，只有颜色、线宽和字体不同：换风格时地图不用重建（见 MapView.tsx 的 restyle），写得出来的名字也不变。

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
  /** 政权的颜色（数据里的 color 决定用哪一种，如汉的火德红） */
  regime: Record<"red", Regime>;
  /** 测距的线和点 */
  measure: string;
  selected: string;
  /** 界面（顶栏、面板、卡片）的颜色和框，写成 CSS 变量，见 styles.css */
  ui: Record<string, string>;
};

const SONG = "'Songti SC', 'STSong', 'Noto Serif SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'SimSun', serif";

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

export const THEMES = { ink: INK };
export type ThemeId = keyof typeof THEMES;

export let themeId: ThemeId = "ink";
/** 现在用的这一套。换风格时会变：要在用的时候读，不要在文件开头存成常量 */
export let THEME: MapTheme = THEMES[themeId];

export function chooseTheme(id: ThemeId) {
  themeId = id;
  THEME = THEMES[id];
  applyThemeToCss(document.documentElement);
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
    "--han-line": t.regime.red.line,
    "--han-band": t.regime.red.band,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  // 手机浏览器顶上那一条跟着顶栏走
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.ui["--bar"]);
}
