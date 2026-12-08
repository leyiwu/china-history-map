// 当前唯一的历史断面（Phase 1）。以后由时间轴控制。
export const SNAPSHOT = {
  year: 196,
  label: "196 · 东汉末",
  note: "政区按《续汉书·郡国志》（反映约 140 年前后的制度），与 196 年的实际划分可能有出入。",
};

// 仅本地图层开关（完整 CHGIS 图层等）。生产构建必须为关闭状态，见 PLAN.md §6「数据分层」。
// Phase 1 还没有仅本地图层，这里先留出开关。
export const ENABLE_LOCAL_LAYERS = import.meta.env.VITE_ENABLE_LOCAL_LAYERS === "true";

export const INITIAL_VIEW = { center: [117.6, 34.35] as [number, number], zoom: 7.6, pitch: 50, bearing: -10 };

export const CHGIS_CITATION =
  '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.';

export const KIND_LABEL: Record<string, string> = {
  site: "城址",
  admin: "行政辖区",
  region: "区域称谓",
  regime: "政权",
  pass: "关隘",
  river: "河道",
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
