// 当前唯一的历史断面（v0.1）。以后由时间轴控制。
export const SNAPSHOT = {
  year: 196,
  label: "196 · 东汉末",
  // 《后汉书·孝献帝纪》：「建安元年春正月癸酉……改元建安。」
  era: "建安元年",
  note: "政区按《续汉书·郡国志》（反映约 140 年前后的制度），与 196 年的实际划分可能有出入。",
};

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
 * 电脑打开时改成看得到整个中国以后，各档再整体提前半级。
 */
export const SHOW_FROM_ZOOM = {
  /** 州治 */
  zhouSeat: 4,
  /** 郡国：方框、名字和治所 */
  junSeat: 4.5,
  /** 河名、湖泽名 */
  waterName: 5,
  /** 县城、关隘等（名称类别见 TOWN_LEVELS） */
  town: 5,
  /** 山、谷、渡口、战场等其余地名 */
  place: 6,
  /** 次要地名（数据里的 minorLabel）的名字；它们的点和同一档的地名一起出现 */
  minorName: 7,
};

/**
 * 不是都城、治所的城邑，按名称记录里的类别（level，几种的用「/」分开）分两档：
 * 有一项在这里面的，和关隘一起算县城一档；其余（山、山谷、渡口、地名等）算地名一档。
 */
export const TOWN_LEVELS = ["县", "城", "官署", "关"];

// 开源仓库：纠错、补充史料都在这里提 issue
export const REPO_URL = "https://github.com/leyiwu/china-history-map";

export const CHGIS_CITATION =
  '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.';

// 用 CHGIS 推算出来的结果，引用之外还要简短说明推算方法，取自 CHGIS 的范围要说明改了什么（CHGIS 回信，见 data/SOURCES.md §1）
export const CHGIS_METHOD =
  "州的范围由 CHGIS 的县治点等按泰森多边形法推算；画出范围的几个郡国取自 CHGIS 的郡国多边形，几何简化过，去掉了原始属性。";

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
};

export const PRECISION_LABEL: Record<string, { short: string; long: string }> = {
  exact: { short: "确切城址", long: "有考古或详细文献定位的城址" },
  approx: { short: "大致位置", long: "位置大致可信，误差可能有几公里" },
  area: { short: "只知区域", long: "只能定位到一个大致区域，边界或具体位置待考" },
  disputed: { short: "有争议", long: "不同来源说法不一" },
};
