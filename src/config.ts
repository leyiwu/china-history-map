// 年代（地图断面）的列表和只属于某个年代的说明在 periods.ts
import type { Geometry } from "geojson";
import type { Kind } from "./types";

// 仅本地图层开关（完整 CHGIS 图层等）。生产构建必须为关闭状态，见 PLAN.md §6「数据分层」。
// Phase 1 还没有仅本地图层，这里先留出开关。
export const ENABLE_LOCAL_LAYERS = import.meta.env.VITE_ENABLE_LOCAL_LAYERS === "true";

const NARROW = typeof window !== "undefined" && window.innerWidth < 720;
/**
 * 打开时的视角。电脑上放到今天中国的大小，好拿汉的范围和今天比（2026-12-13 用户的意见；原来是 4.2 级，只看得到汉）。
 * 汉放在画面中间：1512×825 的窗口里汉上下居中、略偏右，西边的新疆、西藏留在画面里，今天中国只有最北的一角出画面。
 * 先试过让今天的中国居中（东经 103.5°、北纬 35.5°、3.55 级），汉太靠下，用户要居中一点。
 * 用 3.65 级：按「+」每次放大一整级，落在 4.65、5.65……，不会正好卡在某一档的起点上。
 * 手机屏幕窄，放不下，仍以中原为中心。
 */
export const INITIAL_VIEW = NARROW
  ? { center: [111.5, 32.5] as [number, number], zoom: 3.2, pitch: 0, bearing: 0 }
  : { center: [107.0, 31.0] as [number, number], zoom: 3.65, pitch: 25, bearing: 0 };

/**
 * 地名放大到哪一级才画，像网络地图那样越放大越多。
 * 电脑打开时是 3.65 级，手机 3.2 级；每放大一级，看到的范围缩小一半。
 * 打开时只有州名、州界、外缘和都城；河道、湖泽一直画，只是名字放大才写。
 * 这些级别用作图层的起始级别，可以是小数，整屏同时出现。
 * 2026-12-13 先定为整数（州治 5、郡国 6、河湖名 6、其余 7、次要地名 8），同一天改成六档、每档提前；
 * 又把县城从 6 级提前到 5.5 级，和河湖的名字同一级出现（用户觉得县城出得太晚）；
 * 电脑打开时改成看得到整个中国以后，各档再整体提前半级（州治 4、郡国 4.5，以下各档如下）。
 * 一级、二级政区的治所（196 年是州治、郡国）两档各年代不同，写在 periods.ts 里各年代的 admin。
 */
export const SHOW_FROM_ZOOM = {
  /** 河名、湖泽名 */
  waterName: 5,
  /** 县城、关隘等（名称类别见 TOWN_LEVELS） */
  town: 5,
  /** 山、谷、渡口、战场等其余地名 */
  place: 6,
  /** 次要地名（数据里的 minorLabel）的名字；它们的点和同一档的地名一起出现 */
  minorName: 7,
  /** 成批补录的属州、县，196 年次要的县城，几座挨得太近的城、岛，和内地次要的关（数据里 prominence 写 3、4，见 types.ts）：比别的城晚出现，点和字也小一号 */
  lesserTown: [6, 7],
  /** 山、岛、湖按主次（数据里的 prominence，1 到 4）：打开就有的、大约一个省的、大约一两个府的、再小的 */
  land: [0, 5, 6.5, 7.5],
};

/**
 * 不是都城、治所的城邑，按名称记录里的类别（level，几种的用「/」分开）分两档：
 * 有一项在这里面的，和关隘一起算县城一档；其余（山、山谷、渡口、地名等）算地名一档。
 */
export const TOWN_LEVELS = ["县", "城", "官署", "关", "府城", "直隶州城", "州城", "卫城", "所城", "堡城", "土司治所"];

/** 图标画大一点、深一点的山，按名称类别（level）认 */
export const MAJOR_MOUNTAINS = "五岳";

/**
 * 海、岛、山脉占的地方大：搜到以后飞过去，停在看得全、也看得到名字的级别。别的地方照旧飞到近处（见 MapView.tsx 的 flyToGeometry）
 */
export const viewZoom = (kind: Kind, g: Geometry): number | undefined =>
  kind === "sea" ? 5 : kind === "island" || (kind === "mountain" && g.type !== "Point") ? 6.5 : undefined;

// 开源仓库：纠错、补充史料都在这里提 issue
export const REPO_URL = "https://github.com/leyiwu/china-history-map";

export const CHGIS_CITATION =
  '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.';

// 用 CHGIS 推算出来的结果，引用之外还要简短说明推算方法（CHGIS 回信，见 data/SOURCES.md §1）：方法各年代不同，见 periods.ts 的 chgisMethod

export const KIND_LABEL: Record<string, string> = {
  site: "地点",
  admin: "行政辖区",
  region: "区域称谓",
  regime: "政权",
  pass: "关隘",
  river: "河道",
  lake: "湖泽",
  road: "道路",
  canal: "运河",
  wall: "长城",
  battle: "战役",
  mountain: "山",
  sea: "海",
  island: "岛",
};

export const PRECISION_LABEL: Record<string, { short: string; long: string }> = {
  exact: { short: "确切城址", long: "有考古或详细文献定位的城址" },
  approx: { short: "大致位置", long: "位置大致可信，误差可能有几公里" },
  area: { short: "只知区域", long: "只能定位到一个大致区域，边界或具体位置待考" },
  disputed: { short: "有争议", long: "不同来源说法不一" },
};
