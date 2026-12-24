import type { StyleSpecification, LayerSpecification } from "maplibre-gl";
// 底图的样式清单（有哪些层、怎么画）：OpenFreeMap 的 Liberty，原样存一份。每次打开都去要的话，那边慢或打不开，历史图层也跟着出不来。
// 许可见 public/licenses/liberty.txt，怎么换新的见 data/SOURCES.md §4
import LIBERTY from "./liberty.json";
import { THEME } from "./theme";

export const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const TERRAIN_ATTRIBUTION =
  '地形：<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">SRTM、GMTED2010、ETOPO1 等（Mapzen Joerd / AWS Terrain Tiles）</a>';

/** 海面花纹那张小图的名字，图在 MapView.tsx 里画 */
export const WAVES = "waves";

/** 现代底图图层分组：现代河湖单独一组，其余是现代底图。 */
export type ModernGroup = "modern-water" | "modern-base";
export const modernGroupOf = (layer: LayerSpecification): ModernGroup | null => {
  if (!("source" in layer) || layer.source !== "openmaptiles" || layer.id.startsWith("coast-")) return null;
  const sl = (layer as { "source-layer"?: string })["source-layer"];
  return sl === "water" || sl === "waterway" ? "modern-water" : "modern-base";
};

export function buildStyle(): StyleSpecification {
  const PALETTE = { ...THEME.base, land: THEME.base.background }; // 底图配色来自风格（src/theme.ts）
  const style = structuredClone(LIBERTY) as unknown as StyleSpecification;
  const layers: LayerSpecification[] = [];
  for (const layer of style.layers) {
    const l = { ...layer, paint: { ...(layer as { paint?: object }).paint }, layout: { ...(layer as { layout?: object }).layout } } as LayerSpecification & {
      paint: Record<string, unknown>;
      layout: Record<string, unknown>;
      "source-layer"?: string;
    };
    // 去掉自带的晕渲/3D 建筑，换成我们的地形
    if (l.id === "natural_earth" || l.type === "fill-extrusion" || ("source" in l && l.source === "ne2_shaded")) continue;
    // 公路编号牌（G3、S1 之类）对读史没用；而且下面把文字换成中文名后，没有中文名的路牌会变成空白方框
    if (l.id.includes("shield") || l.id.startsWith("road_one_way")) continue;
    const sl = l["source-layer"];
    if (l.type === "background") l.paint["background-color"] = PALETTE.background;
    if (l.type === "fill") {
      if (sl === "water") {
        l.paint["fill-color"] = PALETTE.water;
        l.paint["fill-pattern"] = WAVES; // 图案在 MapView 里画好加进来（style.load）；换风格就换这张图
      }
      else if (sl === "building") l.paint["fill-color"] = PALETTE.building;
      else if (sl === "landcover" || sl === "landuse" || sl === "park") {
        l.paint["fill-color"] = PALETTE.land;
        l.paint["fill-opacity"] = 0.35;
      }
    }
    if (l.type === "line") {
      if (sl === "waterway") l.paint["line-color"] = PALETTE.waterLine;
      else if (sl === "transportation") l.paint["line-color"] = /motorway|trunk|primary/.test(l.id) ? PALETTE.roadMajor : PALETTE.road;
      else if (sl === "boundary") l.paint["line-color"] = PALETTE.boundary;
    }
    if (l.type === "symbol" && l.layout["text-field"]) {
      // 中文标注优先
      l.layout["text-field"] = ["coalesce", ["get", "name:zh-Hans"], ["get", "name:zh"], ["get", "name"]];
      l.paint["text-color"] = PALETTE.text;
      l.paint["text-halo-color"] = PALETTE.textHalo;
    }
    layers.push(l);
  }
  style.layers = layers;
  style.sources = {
    ...style.sources,
    dem: { type: "raster-dem", tiles: [TERRARIUM], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: TERRAIN_ATTRIBUTION },
    "dem-hillshade": { type: "raster-dem", tiles: [TERRARIUM], encoding: "terrarium", tileSize: 256, maxzoom: 14 },
  };
  delete (style.sources as Record<string, unknown>)["ne2_shaded"];
  // 按海拔上色和晕渲放在第一个线图层之前（水面、道路和文字之下）；政权底色插在两者之间（见 MapView）
  const firstLine = style.layers.findIndex((l) => l.type === "line");
  const ground: LayerSpecification[] = [
    {
      id: "relief",
      type: "color-relief",
      source: "dem-hillshade",
      paint: { "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...THEME.relief.flat()] as never },
    } as LayerSpecification,
    {
      id: "hillshade",
      type: "hillshade",
      source: "dem-hillshade",
      paint: {
        "hillshade-shadow-color": THEME.hillshade.shadow,
        "hillshade-highlight-color": THEME.hillshade.highlight,
        "hillshade-accent-color": THEME.hillshade.accent,
        "hillshade-exaggeration": THEME.hillshade.exaggeration,
        "hillshade-method": THEME.hillshade.method,
      } as never,
    },
  ];
  style.layers.splice(firstLine < 0 ? 1 : firstLine, 0, ...ground);
  // 海岸线：画在海面之上（只取海，不取湖）。它不属于现代底图，关掉现代底图也照样显示
  const waterIdx = style.layers.findIndex((l) => l.id === "water");
  const coast = [THEME.shoal, THEME.coast].map((c, i) => ({
    id: `coast-${i}`,
    type: "line",
    source: "openmaptiles",
    "source-layer": "water",
    filter: ["in", ["get", "class"], ["literal", ["ocean", "sea"]]],
    // 边带往海里挪半个线宽，不压到陆地上
    paint: { "line-color": c.color, "line-width": c.width, "line-opacity": c.opacity, "line-offset": i ? 0 : c.width / 2 },
  })) as LayerSpecification[];
  style.layers.splice(waterIdx + 1, 0, ...coast);
  // 换风格时颜色一下子换掉，不要渐变：开着立体地形时，画好的地面会存起来，渐变到一半的颜色就留在上面了
  style.transition = { duration: 0, delay: 0 };
  return style;
}
