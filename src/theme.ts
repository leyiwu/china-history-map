// 地图的配色和字体。现在只有一套「墨线舆图」：宣纸底、淡墨山影、墨色海岸、海面鱼鳞波、朱色郡国治所、
// 赭石色点划线的州界、朱红的汉的外缘。
// 以后要加别的风格（青绿山水、现代地图集），再加一个同样结构的对象，并做切换（见 docs/todo.md）。

/** 缩放 3、6、9 级时的值 */
type Zooms = [number, number, number];

export type MapTheme = {
  name: string;
  /** 地图上的汉字用本机字体画（MapLibre 的 localIdeographFontFamily） */
  labelFont: string;
  /** 字体栈名里的 Bold / Regular 决定本机字体的粗细 */
  siteFont: string[];
  boldFont: string[];
  base: { background: string; water: string; waterLine: string; road: string; roadMajor: string; building: string; boundary: string; text: string; textHalo: string };
  hillshade: { shadow: string; highlight: string; accent: string; exaggeration: number; method: string };
  /** 按海拔上色：[海拔（米）, 颜色]；null 表示不上色 */
  relief: [number, string][] | null;
  /** 海面花纹：waves 是传统舆图画海用的鱼鳞波 */
  seaPattern: { id: "waves"; stroke: string } | null;
  coast: { color: string; width: number; opacity: number }[];
  ink: string; // 城址点
  siteLabel: string;
  paper: string; // 点的描边、文字光晕
  pass: string;
  disputed: string;
  frontier: string;
  frontierFlag: string;
  lake: string;
  lakeLabel: string;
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
  /**
   * 政权的颜色（数据里的 color 决定用哪一种，如汉的火德红）：
   * 外缘界线（缩放 3 级和 8 级时的线宽）和它内侧的一条淡色边带；
   * 底色（缩放 3、6、9 级时的不透明度，全是 0 就不铺）；写在范围中间的大字（不透明度为 0 就不写）
   */
  regime: Record<
    "red",
    {
      line: string;
      lineWidth: [number, number];
      lineOpacity: number;
      band: string;
      bandWidth: [number, number];
      bandOpacity: number;
      fill: string;
      fillOpacity: [number, number, number];
      label: string;
      labelOpacity: number;
    }
  >;
  selected: string;
};

/** 图例里和地图一致的颜色，写成 CSS 变量（styles.css 里用），免得两边各写一份 */
export function applyThemeToCss(root: HTMLElement) {
  const vars: Record<string, string> = {
    "--site": THEME.ink,
    "--pass": THEME.pass,
    "--disputed": THEME.disputed,
    "--jun": THEME.jun,
    "--river": THEME.river,
    "--river-yellow": THEME.riverYellow,
    "--river-yellow-edge": THEME.riverYellowEdge,
    "--canal": THEME.canal,
    "--wall": THEME.wall.color,
    "--zhou-border": THEME.zhouBorder.color,
    "--han-line": THEME.regime.red.line,
    "--han-band": THEME.regime.red.band,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

const SONG = "'Songti SC', 'STSong', 'Noto Serif SC', 'Noto Serif CJK SC', 'Source Han Serif SC', 'SimSun', serif";

export const THEME: MapTheme = {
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
  seaPattern: { id: "waves", stroke: "rgba(70, 92, 88, 0.32)" },
  coast: [{ color: "#4d5a55", width: 0.9, opacity: 0.8 }],
  ink: "#2e241b",
  siteLabel: "#2e241b",
  paper: "#f3ecdc",
  pass: "#46593a",
  disputed: "#6e3a62",
  frontier: "#2b1d3a",
  frontierFlag: "#4a3366",
  lake: "#5b7f86",
  lakeLabel: "#2c4f57",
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
  regime: {
    red: {
      line: "#8a2a1c",
      lineWidth: [1.4, 2.8],
      lineOpacity: 1,
      band: "#a3372a",
      bandWidth: [5, 12],
      bandOpacity: 0.2,
      // 墨线舆图只画外缘，不铺底色、不写大字（2026-12-12 试过整片淡红和大字「汉」，不好看）
      fill: "#c0503a",
      fillOpacity: [0, 0, 0],
      label: "#a8382a",
      labelOpacity: 0,
    },
  },
  selected: "#c0392b",
};
