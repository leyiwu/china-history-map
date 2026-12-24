// 山、山脉、海、岛、湖面、照今天河道画的河，和长城遗迹：每一层怎么画。谁压着谁在 MapView.tsx 的 addHistoricalLayers 里排。
// 除了长城遗迹，都和河湖一起开关（图层面板的「河湖」那一项）。没有录山海的年代，这些层是空的。
import type { LayerSpecification } from "maplibre-gl";
import { SHOW_FROM_ZOOM } from "./config";
import { SPOT_FONT, SPOT_LEVELS } from "./riverSpots";
import { THEME } from "./theme";

const PAPER = THEME.paper;
const FONT = ["Noto Sans Regular"];
const kind = ["get", "kind"];
const isKind = (...ks: string[]) => ["in", kind, ["literal", ks]];
const isPoint = ["==", ["geometry-type"], "Point"];
/** 缩放 3、6、9 级时的值，中间按比例 */
const zooms = (a: unknown, b: unknown, c: unknown) => ["interpolate", ["linear"], ["zoom"], 3, a, 6, b, 9, c];

/** 只有字的要素（见 data.ts 的 snapshotFeatures）：选中时字变红，不套圈 */
export const WORDS_ONLY = ["label", "range", "sea", "island", "lake-name", "river-name", "river-spot"];

/** 山、岛、湖按主次分档（数据里的 prominence），从下往上加：主要的在上面，名字也先摆 */
const byProminence = [4, 3, 2, 1].map((p) => ({ key: `p${p}`, from: () => SHOW_FROM_ZOOM.land[p - 1], filter: ["==", ["get", "prominence"], p] }));

/**
 * 分档的几组，和城邑一样由 MapView.tsx 的 addGroup 加（每组另有一层 -sel，只画选中的那一个）。
 * land-dodge、range-dodge：五岳的图标、山脉名的字先占位，城名就写不到它们上面（用法见 MapView.tsx 的 dodge）
 */
export const LAND_GROUPS = {
  "lake-extent": { base: ["has", "haloKm"], tiers: byProminence },
  "land-icon": { base: ["all", isPoint, isKind("mountain", "lake"), ["has", "prominence"]], tiers: byProminence },
  "land-label": { base: ["all", isPoint, isKind("mountain", "lake", "lake-name", "island"), ["has", "prominence"]], tiers: byProminence },
  "land-dodge": { base: ["has", "major"], tiers: [{ key: "all", from: () => 0, filter: true }] },
  "range-dodge": { base: isKind("range"), tiers: [{ key: "all", from: () => 4, filter: true }] },
  "land-name": { base: isKind("range", "sea"), tiers: [{ key: "all", from: () => 0, filter: true }] },
};

/** 范围待考的湖：图标周围一团水色，大小按数据里的 haloKm（公里），不画岸线 */
const kmToPx = (z: number) => ["*", ["get", "haloKm"], 0.01475 * 2 ** z]; // 北纬 30 度上下，1 公里在 z 级是几个像素
export const lakeExtent = {
  type: "circle",
  source: "hist",
  paint: {
    "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 3, kmToPx(3), 9, kmToPx(9)],
    "circle-color": THEME.lake,
    "circle-opacity": 0.4,
    "circle-blur": 0.35,
    "circle-pitch-alignment": "map",
  },
};

/** 画出湖面的湖 */
const isSurface = ["all", ["==", kind, "lake"], ["!", isPoint]];
export const lakeSurface = [
  { id: "lake-surface", type: "fill", source: "hist", filter: isSurface, paint: { "fill-color": THEME.lakeSurface, "fill-opacity": 0.95 } },
  { id: "lake-shore", type: "line", source: "hist", filter: isSurface, paint: { "line-color": THEME.lakeShore, "line-width": zooms(0.6, 0.9, 1.3), "line-opacity": 0.8 } },
] as unknown as LayerSpecification[];

// ---- 照今天河道画的河（1582 年，见 periods.ts 的 solidRivers）：实线，大河粗一点 ----
const isSolid = ["has", "solid"];
const isYellow = ["==", ["get", "lineColor"], "yellow"];
const isBig = ["==", ["get", "prominence"], 1];
const line = (id: string, filter: unknown, color: string, width: unknown, opacity = 1) => ({
  id,
  type: "line",
  source: "hist",
  filter: ["all", isSolid, filter],
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": color, "line-width": width, "line-opacity": opacity },
});
const { width: W, big: B, yellow: Y, yellowEdge: E } = THEME.riverSolid;
export const solidRivers = [
  // 线细，手指和鼠标点不中，下面垫一条看不见的宽线专门接点击
  line("river-solid-hit", true, "#000", 12, 0),
  line("river-solid", ["!", isYellow], THEME.river, zooms(["case", isBig, B[0], W[0]], ["case", isBig, B[1], W[1]], ["case", isBig, B[2], W[2]]), 0.85),
  line("river-solid-yellow-edge", isYellow, THEME.riverYellowEdge, zooms(...E), 0.75),
  line("river-solid-yellow", isYellow, THEME.riverYellow, zooms(...Y)),
] as unknown as LayerSpecification[];

/** 今天还在的长城遗迹（另有一个开关）：细虚线，不写名字。和河一样，下面垫一条看不见的宽线接点击 */
const isWall = ["==", kind, "wall"];
export const wallRemains = [
  { id: "wall-hit", type: "line", source: "hist", filter: isWall, paint: { "line-opacity": 0, "line-width": 12 } },
  {
    id: "wall",
    type: "line",
    source: "hist",
    filter: isWall,
    layout: { "line-join": "round" },
    paint: { "line-color": THEME.wall.color, "line-width": zooms(...THEME.wall.width), "line-dasharray": ["step", ["zoom"], ["literal", [1, 0]], 5, ["literal", THEME.wall.dash]], "line-opacity": 0.8 },
  },
] as unknown as LayerSpecification[];

const riverText = { "text-color": ["case", isYellow, THEME.riverYellowLabel, THEME.riverLabel], "text-halo-color": PAPER };
/** 河名顺着河写（位置由地图库挑，避开城名和圆点）。大河的名字先写在挑好的几处，放大到 BIG_RIVER_ALONG 级才换成这样 */
const BIG_RIVER_ALONG = 6;
const along = (id: string, minzoom: number, filter: unknown, spacing: number) => ({
  id,
  type: "symbol",
  source: "hist",
  minzoom,
  filter: ["all", isSolid, filter],
  layout: {
    "symbol-placement": "line",
    "text-field": ["get", "name"],
    "text-font": FONT,
    "text-size": 13,
    "text-offset": [0, -1.2],
    // 三个字的排紧一点，才找得到够长的直段
    "text-letter-spacing": ["case", [">", ["length", ["get", "name"]], 2], 0.5, 0.7],
    // 拐弯超过 45° 的地方不写，字才不会叠在一起
    "text-max-angle": 45,
    // 隔多少像素写一个：缩小时隔得密，多几个位置可选（小河弯多，能写的地方少，再密一些）；放大后隔开，免得一路重复
    "symbol-spacing": ["step", ["zoom"], spacing, 7, 150, 8, 200],
  },
  paint: { ...riverText, "text-halo-width": 2 },
});
export const riverNames = [along("river-solid-label", SHOW_FROM_ZOOM.waterName, ["!", isBig], 70), along("river-solid-label-big", BIG_RIVER_ALONG, isBig, 110)] as unknown as LayerSpecification[];

/**
 * 大河写在挑好的几处的名字，角度跟着河走（数据里的 nameSpots）。打开全国图时每条河只写第一处，位置是空的，不用避让；
 * 放大一点，几处都写，碰到城名就让。
 * 几层之间换手靠不透明度，不靠图层的终止级别：倾斜着看时，近处的瓦片比地图早一级，名字会先没了。
 * 看不见了的字仍会接到点击，所以把看得见到哪一级写在 metadata 里（见 MapView.tsx 的 hitsAt）
 */
const ALL_SPOTS_FROM = 3.8;
const spots = (id: string, from: number, until: number, filter: unknown, overlap: boolean) => ({
  id,
  type: "symbol",
  source: "hist",
  minzoom: from,
  maxzoom: until + 0.5,
  metadata: { until },
  filter: ["all", ["==", kind, "river-name"], filter],
  layout: {
    "text-field": ["get", "name"],
    "text-font": FONT,
    "text-size": 13,
    "text-letter-spacing": 0.35,
    "text-rotate": ["get", "angle"],
    "text-rotation-alignment": "map",
    "text-offset": ["case", ["==", ["get", "side"], 1], ["literal", [0, 1.05]], ["literal", [0, -1.05]]],
    "text-allow-overlap": overlap,
    "text-ignore-placement": true,
  },
  paint: { ...riverText, "text-halo-width": 1.8, "text-opacity": ["step", ["zoom"], 1, until, 0] },
});
export const bigRiverNames = [spots("river-name-national", 0, ALL_SPOTS_FROM, ["has", "national"], true), spots("river-name", ALL_SPOTS_FROM, BIG_RIVER_ALONG, true, false)] as unknown as LayerSpecification[];

/**
 * 示意的河（196 年）的名字。缩小看时写在 riverSpots.ts 备好的地方，哪里空写哪里；放大到 SPOTS_UNTIL 级，照旧顺着线写。
 * 换手也靠不透明度。瓦片的级别比备好的最大一级还大时（倾斜着看，近处的瓦片早一级），用最大那一级的
 */
export const SPOTS_UNTIL = 7.9;
export const sketchRiverSpots = {
  id: "river-spot",
  type: "symbol",
  source: "hist",
  minzoom: SHOW_FROM_ZOOM.waterName,
  maxzoom: SPOTS_UNTIL + 0.5,
  metadata: { until: SPOTS_UNTIL },
  filter: ["all", ["==", kind, "river-spot"], ["==", ["get", "level"], ["min", ["zoom"], Math.max(...SPOT_LEVELS)]]],
  layout: {
    "text-field": ["get", "name"],
    "text-font": FONT,
    "text-size": SPOT_FONT,
    "text-letter-spacing": 0.3,
    "text-line-height": 1,
    "text-padding": 0,
    "text-rotate": ["get", "angle"],
    "text-rotation-alignment": "map",
    "text-pitch-alignment": "viewport",
    // 鼠标、手指碰到河名时，地图库会再算一遍这一项，那时 spots 成了一串字，读不懂，会在控制台报警告；反正用不上，给个空的
    "text-variable-anchor-offset": ["case", ["==", ["typeof", ["get", "spots"]], "string"], ["literal", ["center", [0, 0]]], ["get", "spots"]],
  },
  paint: { ...riverText, "text-halo-width": 2, "text-opacity": ["step", ["zoom"], 1, SPOTS_UNTIL, 0] },
} as unknown as LayerSpecification;

/** 山脉名、海名：大字，淡，像印在纸上（随地图转动、倾斜），垫在城的圆点和名字底下，不挤别的名字 */
const isSea = ["==", kind, "sea"];
export const landName = (selected: boolean) => ({
  type: "symbol",
  source: "hist",
  maxzoom: 8.5,
  layout: {
    "text-field": ["get", "name"],
    "text-font": FONT,
    "text-size": ["interpolate", ["linear"], ["zoom"], 3, ["case", isSea, 17, 12], 5, ["case", isSea, 27, 18], 7, ["case", isSea, 38, 28]],
    "text-letter-spacing": ["case", isSea, 0.6, 0],
    "text-allow-overlap": true,
    "text-ignore-placement": true,
    "text-rotation-alignment": "map",
    "text-pitch-alignment": "map",
  },
  paint: {
    "text-color": selected ? THEME.selected : ["case", isSea, THEME.sea, THEME.range],
    "text-opacity": 0.9,
    "text-halo-color": PAPER,
    "text-halo-width": ["case", isSea, 0, 1.4],
  },
});

/** 山和湖的图标：垫在城的圆点底下 */
export const landIcon = {
  type: "symbol",
  source: "hist",
  layout: {
    "icon-image": ["case", ["==", kind, "lake"], "marsh", ["has", "major"], "peak-major", "peak"],
    "icon-size": zooms(0.6, 0.87, 1.17),
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
  },
};

/** 山、岛、湖的名字：写在图标的下、左、右、上，哪边有空写哪边（图标比较宽，左右离远一点）；岛没有图标，写在正中。选中的套着红圈，名字写在圈外面，离正中 ring 像素 */
const around = (below: number, beside: number, more = false) => {
  const above = -below - 0.15;
  const spots: unknown[] = ["top", [0, below], "right", [-beside, 0], "left", [beside, 0], "bottom", [0, above]];
  // 这四处都写不下的，挪开一点再试
  if (more)
    spots.push(
      ...[0.5, 1].flatMap((d) => ["top", [-d, below], "top", [d, below], "bottom", [-d, above], "bottom", [d, above]]),
      ...[0.4, 0.8].flatMap((d) => ["right", [-beside, d], "right", [-beside, -d], "left", [beside, d], "left", [beside, -d]]),
    );
  return ["literal", spots];
};
const isIsland = ["==", kind, "island"];
const LAND_SIZE = [11, 13, 15]; // 山名、湖名的字号
const isLake = isKind("lake", "lake-name");
const besideIcon = (ring: number, more: boolean) => (size: number) =>
  ["case", isIsland, ["literal", ["center", [0, 0]]], ["==", kind, "lake-name"], around(0.7, 0.7, more), ring ? around(ring / size, ring / size) : around(0.7, 1, more)];
/** more：多备几处（城名多、占掉好些地方的年代打开，见 MapView.tsx 的 applyVisibility） */
export const landSpots = (ring = 0, more = false) => zooms(...(LAND_SIZE.map(besideIcon(ring, more)) as [unknown, unknown, unknown]));
export const landLabel = (ring = 0) => ({
  type: "symbol",
  source: "hist",
  layout: {
    // 同一档里先摆岛名，再摆五岳、别的山，湖名最后
    "symbol-sort-key": ["case", isIsland, 0, ["has", "major"], 1, isLake, 3, 2],
    "text-field": ["get", "name"],
    "text-font": FONT,
    "text-size": zooms(["case", isIsland, 12, LAND_SIZE[0]], ["case", isIsland, 15, LAND_SIZE[1]], LAND_SIZE[2]),
    "text-letter-spacing": ["case", isIsland, 0.15, isLake, 0.05, 0],
    "text-variable-anchor-offset": landSpots(ring),
  },
  paint: {
    "text-color": [
      "case",
      ...(ring ? [isKind(...WORDS_ONLY), THEME.selected] : []),
      isIsland, THEME.island,
      isLake, THEME.lakeLabel,
      THEME.mountain.label,
    ],
    "text-halo-color": PAPER,
    "text-halo-width": 1.8,
  },
});

/** 山的图标：传统舆图的三峰山形（2 倍像素）。画布下面留白，让标点落在正中 */
export function peakIcon(major: boolean): ImageData {
  const S = 2, k = major ? 1.18 : 1;
  const w = Math.round(24 * k), h = Math.round(17 * k); // 山形的宽高（逻辑像素）；标点在山脚往上 6
  const c = document.createElement("canvas");
  c.width = w * S;
  c.height = 2 * (h - 6) * S;
  const g = c.getContext("2d")!;
  g.scale(S * k, S * k);
  g.lineJoin = g.lineCap = "round";
  /** 一个峰：峰顶在 x、y，半边宽 half，山脚在 base */
  const peak = (x: number, y: number, half: number, base: number) => {
    const outline = () => {
      g.beginPath();
      g.moveTo(x - half, base);
      g.quadraticCurveTo(x - half * 0.35, y + 2.2, x, y);
      g.quadraticCurveTo(x + half * 0.4, y + 2.4, x + half, base);
      g.closePath();
    };
    outline();
    g.strokeStyle = PAPER;
    g.lineWidth = 3;
    g.stroke();
    outline();
    g.fillStyle = major ? THEME.mountain.fillMajor : THEME.mountain.fill;
    g.fill();
    g.strokeStyle = THEME.mountain.ink;
    g.lineWidth = major ? 1.45 : 1.15;
    g.stroke();
    // 背阴一侧几笔皴线
    g.lineWidth = 0.8;
    g.beginPath();
    for (const t of [0.28, 0.52]) {
      g.moveTo(x + half * t * 0.6, y + (base - y) * (0.25 + t * 0.55));
      g.lineTo(x + half * (t * 0.6 + 0.12), base - 1.2);
    }
    g.stroke();
  };
  peak(6.2, 7.6, 4.6, 15.2);
  peak(17.8, 6.6, 4.9, 15.2);
  peak(12, 2.2, 6, 15.6);
  return g.getImageData(0, 0, c.width, c.height);
}

/** 不分档的几层（分档的见 LAND_GROUPS）：湖面和实线的河；河名 */
export const WATERS = [...lakeSurface, ...solidRivers].map((l) => l.id);
export const RIVER_NAMES = [...riverNames, ...bigRiverNames, sketchRiverSpots].map((l) => l.id);
