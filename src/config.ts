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
export const INITIAL_VIEW = NARROW
  ? { center: [111.5, 32.5] as [number, number], zoom: 3.2, pitch: 0, bearing: 0 }
  : { center: [110.5, 33.0] as [number, number], zoom: 4.2, pitch: 25, bearing: 0 };

// 开源仓库：纠错、补充史料都在这里提 issue
export const REPO_URL = "https://github.com/leyiwu/china-history-map";

export const CHGIS_CITATION =
  '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.';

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
