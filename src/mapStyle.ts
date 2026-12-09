import type { StyleSpecification, LayerSpecification } from "maplibre-gl";

const BASE_STYLE = "https://tiles.openfreemap.org/styles/liberty";
export const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const TERRAIN_ATTRIBUTION =
  '地形：<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank">SRTM、GMTED2010、ETOPO1 等（Mapzen Joerd / AWS Terrain Tiles）</a>';

// 古地图式配色：米黄纸底、淡墨水色、浅褐道路
const PALETTE = {
  background: "#f1e9d6",
  land: "#efe6d0",
  water: "#b9cbc8",
  waterLine: "#8fa9a6",
  road: "#d9c8a6",
  roadMajor: "#cdb489",
  building: "#e3d6bb",
  boundary: "#9a8a72",
  text: "#4b3f2f",
  textHalo: "#f6efdf",
};

/** 现代底图图层分组：现代河湖单独一组，其余是现代底图。 */
export type ModernGroup = "modern-water" | "modern-base";
export const modernGroupOf = (layer: LayerSpecification): ModernGroup | null => {
  if (!("source" in layer) || layer.source !== "openmaptiles") return null;
  const sl = (layer as { "source-layer"?: string })["source-layer"];
  return sl === "water" || sl === "waterway" ? "modern-water" : "modern-base";
};

export async function buildStyle(): Promise<StyleSpecification> {
  const style: StyleSpecification = await (await fetch(BASE_STYLE)).json();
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
      if (sl === "water") l.paint["fill-color"] = PALETTE.water;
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
  // 晕渲放在第一个水体图层之后、道路和文字之前
  const firstLine = style.layers.findIndex((l) => l.type === "line");
  style.layers.splice(firstLine < 0 ? 1 : firstLine, 0, {
    id: "hillshade",
    type: "hillshade",
    source: "dem-hillshade",
    paint: {
      "hillshade-shadow-color": "#5b4a32",
      "hillshade-highlight-color": "#fffaf0",
      "hillshade-accent-color": "#7a6648",
      "hillshade-exaggeration": 0.45,
    },
  });
  return style;
}
