import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, LngLatLike, Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 在运行时按自己的文件位置拼出 Web Worker 地址，打包后这个文件不会被复制。
// 用 ?url 让 Vite 把 worker 当作静态资源输出，再告诉 MapLibre 去哪里加载。
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { FeatureCollection, Geometry } from "geojson";
import { buildStyle, modernGroupOf } from "./mapStyle";
import { CHGIS_CITATION, SHOW_FROM_ZOOM } from "./config";
import { THEME } from "./theme";

export type LayerVisibility = {
  modernBase: boolean;
  modernWater: boolean;
  histSites: boolean;
  histZhou: boolean;
  histJun: boolean;
  histFrontier: boolean;
  histRivers: boolean;
};

export type ViewState = { center: [number, number]; zoom: number; pitch: number; bearing: number };

type Props = {
  initialView: ViewState;
  features: FeatureCollection<Geometry>;
  selectedId: string | null;
  visibility: LayerVisibility;
  exaggeration: number;
  measuring: boolean;
  measurePoints: [number, number][];
  onSelect: (id: string | null) => void;
  onMeasureClick: (p: [number, number], label?: string) => void;
  onViewChange: (v: ViewState) => void;
  onMapReady: (map: MLMap) => void;
};

maplibregl.setWorkerUrl(workerUrl);

// 颜色和字体来自风格（src/theme.ts）
const INK = THEME.ink;
const PAPER = THEME.paper;
const PASS = THEME.pass;
const DISPUTED = THEME.disputed;
const Z = SHOW_FROM_ZOOM;
// 周边政权与民族：近黑的深紫色旗帜和名字，和水系的蓝、汉郡县的朱红分开
const FRONTIER = THEME.frontier;
const FRONTIER_FLAG = THEME.frontierFlag;
const LAKE = THEME.lake;
// 传统舆图把河水（黄河）画成黄色；哪条河用黄色由数据里的 lineColor 决定
const RIVER_YELLOW = THEME.riverYellow;
const RIVER_YELLOW_EDGE = THEME.riverYellowEdge;
const RIVER_YELLOW_LABEL = THEME.riverYellowLabel;
const HIST_LAYERS = {
  // 州界、「汉」的外缘和底色都由十三州而来，和州名一起开关
  histZhou: ["regime-fill", "regime-border-band", "zhou-border", "regime-border", "regime-label", "zhou-fill", "zhou-label"],
  histJun: ["jun-fill", "jun-line", "jun-point", "jun-label"],
  histRivers: ["lake-halo", "hist-river", "hist-river-yellow-edge", "hist-river-yellow", "hist-river-label", "lake-dot"],
  histSites: ["hist-site-approx", "hist-site-exact", "hist-pass", "hist-site-label"],
  histFrontier: ["frontier-dot", "frontier-label"],
};
const SITE_LAYERS = ["hist-site-exact", "hist-site-approx", "hist-pass"];
const CLICKABLE = [...SITE_LAYERS, "frontier-dot", "frontier-label", "jun-point", "hist-river", "hist-river-yellow", "lake-dot", "jun-fill", "regime-label", "zhou-fill"];

export function MapView(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;

  // 初始化地图（只执行一次）
  useEffect(() => {
    let cancelled = false;
    buildStyle().then((style) => {
      if (cancelled || !container.current) return;
      const v = propsRef.current.initialView;
      const map = new maplibregl.Map({
        container: container.current,
        style,
        center: v.center,
        zoom: v.zoom,
        pitch: v.pitch,
        bearing: v.bearing,
        maxPitch: 80,
        attributionControl: false,
        hash: false,
        localIdeographFontFamily: THEME.labelFont,
      });
      // 海面花纹（底图样式里引用，第一次用到时才画）
      map.on("styleimagemissing", (e) => {
        if (THEME.seaPattern && e.id === THEME.seaPattern.id && !map.hasImage(e.id)) map.addImage(e.id, wavesIcon(THEME.base.water, THEME.seaPattern.stroke), { pixelRatio: 2 });
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
      map.addControl(
        new maplibregl.AttributionControl({
          compact: true,
          customAttribution: [`历史数据部分引自 CHGIS：${CHGIS_CITATION}`, "史料：《后汉书》《三国志》《华阳国志》《水经注》《元和郡县图志》《资治通鉴》胡三省注（维基文库）"],
        }),
        "bottom-right",
      );
      if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map; // 仅开发调试用
      map.on("load", () => {
        // 署名默认收起（点 ⓘ 展开）
        container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        map.setTerrain({ source: "dem", exaggeration: propsRef.current.exaggeration });
        addHistoricalLayers(map, propsRef.current.features);
        readyRef.current = true;
        applyVisibility(map, propsRef.current.visibility);
        applySelection(map, propsRef.current.selectedId);
        updateMeasure(map, propsRef.current.measurePoints);
        propsRef.current.onMapReady(map);
      });
      map.on("click", (e) => {
        const p = propsRef.current;
        if (p.measuring) {
          // 点在城址附近（14 像素内）时吸附到城址坐标
          const r = 14;
          const near = map.queryRenderedFeatures(
            [
              [e.point.x - r, e.point.y - r],
              [e.point.x + r, e.point.y + r],
            ],
            { layers: SITE_LAYERS.filter((l) => map.getLayer(l)) },
          );
          const site = near.find((f) => f.geometry.type === "Point" || f.geometry.type === "MultiPoint");
          if (site && site.geometry.type === "Point") p.onMeasureClick(site.geometry.coordinates as [number, number], String(site.properties?.name));
          else if (site && site.geometry.type === "MultiPoint") {
            // 有争议的多个候选点：取离点击处最近的一个
            const pts = site.geometry.coordinates as [number, number][];
            const best = pts.reduce((a, b) => (map.project(a).dist(e.point) <= map.project(b).dist(e.point) ? a : b));
            p.onMeasureClick(best, String(site.properties?.name));
          }
          else p.onMeasureClick([e.lngLat.lng, e.lngLat.lat]);
          return;
        }
        const hits = map.queryRenderedFeatures(e.point, { layers: CLICKABLE.filter((l) => map.getLayer(l)) });
        p.onSelect(hits.length ? String(hits[0].properties?.id) : null);
      });
      for (const l of CLICKABLE) {
        map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", l, () => (map.getCanvas().style.cursor = propsRef.current.measuring ? "crosshair" : ""));
      }
      map.on("moveend", () => {
        const c = map.getCenter();
        propsRef.current.onViewChange({ center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
      });
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && readyRef.current) (map.getSource("hist") as GeoJSONSource).setData(props.features);
  }, [props.features]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) applyVisibility(mapRef.current, props.visibility);
  }, [props.visibility]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) applySelection(mapRef.current, props.selectedId);
  }, [props.selectedId]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) mapRef.current.setTerrain({ source: "dem", exaggeration: props.exaggeration });
  }, [props.exaggeration]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) updateMeasure(mapRef.current, props.measurePoints);
  }, [props.measurePoints]);
  useEffect(() => {
    if (mapRef.current) mapRef.current.getCanvas().style.cursor = props.measuring ? "crosshair" : "";
  }, [props.measuring]);

  return <div ref={container} className="map" />;
}

/**
 * 城邑、关隘、郡国治所按等级逐级出现：都城一直画，州治、郡国治所、其余依次放大才画
 * （等级由数据里的都城、治所关系算出，见 data.ts 的 siteRanks；级别见 config.ts 的 SHOW_FROM_ZOOM）。
 * 选中的那一个不管放大到哪一级都画。过滤条件里的缩放级别只按整数算。
 */
const rankShown = [
  "any",
  ["==", ["get", "rank"], 0],
  ["all", ["==", ["get", "rank"], 1], [">=", ["zoom"], Z.zhouSeat]],
  ["all", ["==", ["get", "rank"], 2], [">=", ["zoom"], Z.junSeat]],
  [">=", ["zoom"], Z.otherSite],
];
const isMinor = ["boolean", ["get", "minor"], false];
const isCapital = ["==", ["get", "rank"], 0];
const isJunPoint = ["all", ["==", ["get", "tier"], "jun"], ["==", ["geometry-type"], "Point"]];
/** 各图层画哪类要素（base），以及放大到哪一级才画（shown） */
const TIERED: Record<string, { base: unknown[]; shown: unknown[] }> = {
  "hist-site-approx": { base: ["all", ["==", ["get", "kind"], "site"], ["!=", ["get", "precision"], "exact"]], shown: rankShown },
  "hist-site-exact": { base: ["all", ["==", ["get", "kind"], "site"], ["==", ["get", "precision"], "exact"]], shown: rankShown },
  "hist-pass": { base: ["==", ["get", "kind"], "pass"], shown: rankShown },
  // 次要的地名（数据里的 minorLabel）：点和其余城邑一起出现，名字再放大才写
  "hist-site-label": {
    base: ["in", ["get", "kind"], ["literal", ["site", "pass"]]],
    shown: ["all", rankShown, ["any", ["!", isMinor], [">=", ["zoom"], Z.minorName]]],
  },
  "jun-point": { base: isJunPoint, shown: [">=", ["zoom"], Z.junSeat] },
  "jun-label": { base: isJunPoint, shown: [">=", ["zoom"], Z.junSeat] },
};
const tieredFilter = (layer: string, selectedId: string | null) =>
  ["all", TIERED[layer].base, ["any", ["==", ["get", "id"], selectedId ?? ""], TIERED[layer].shown]] as never;

function addHistoricalLayers(map: MLMap, data: FeatureCollection<Geometry>) {
  map.addSource("hist", { type: "geojson", data, promoteId: "id" });
  map.addSource("measure", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const isPolygon = ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]];
  const isPoint = ["==", ["geometry-type"], "Point"];
  const tier = (t: string) => ["==", ["get", "tier"], t];
  const zhouPoly = ["all", tier("zhou"), ["==", ["get", "kind"], "admin"], isPolygon];
  // 政权的颜色（数据里的 color，如汉的火德红）决定外缘界线、边带、底色和大字的颜色，具体色调由风格决定
  const regimes = Object.entries(THEME.regime);
  type RegimeStyle = (typeof regimes)[number][1];
  const byRegime = (pick: (r: RegimeStyle) => string | number, other: string | number) =>
    ["match", ["get", "color"], ...regimes.flatMap(([k, r]) => [k, pick(r)]), other];
  const hasColor = ["!=", ["get", "color"], ""];
  // 底色：铺在晕渲之下、水面之下，海岸由底图的海面盖齐；风格里不透明度都是 0 就不铺
  if (regimes.some(([, r]) => r.fillOpacity.some((o) => o > 0)))
    map.addLayer(
      {
        id: "regime-fill",
        type: "fill",
        source: "hist",
        filter: ["all", ["==", ["get", "kind"], "regime"], hasColor, isPolygon] as never,
        paint: {
          "fill-color": byRegime((r) => r.fill, "rgba(0,0,0,0)") as never,
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3, byRegime((r) => r.fillOpacity[0], 0), 6, byRegime((r) => r.fillOpacity[1], 0), 9, byRegime((r) => r.fillOpacity[2], 0)] as never,
        },
      },
      map.getLayer("hillshade") ? "hillshade" : undefined,
    );
  // 界线：本站从约略范围推算的陆上界线（州与州之间、汉与外面之间），海岸不画。
  // 画在晕渲之上、海面之下：界线碰到海岸的一头多伸进海里一点，由底图的海面盖齐，两份海岸线对不齐也不留缺口
  const belowSea = map.getLayer("water") ? "water" : undefined;
  const isBorder = (level: string) => ["all", ["==", ["get", "kind"], "border"], ["==", ["get", "level"], level]];
  const byZoom = (z3: unknown, z8: unknown) => ["interpolate", ["linear"], ["zoom"], 3, z3, 8, z8];
  // 政权外缘内侧的淡色边带：沿着界线走，政权在左手边，所以往左偏（负值）
  map.addLayer(
    {
      id: "regime-border-band",
      type: "line",
      source: "hist",
      filter: isBorder("regime") as never,
      layout: { "line-join": "round" },
      paint: {
        "line-color": byRegime((r) => r.band, "rgba(0,0,0,0)") as never,
        "line-width": byZoom(byRegime((r) => r.bandWidth[0], 0), byRegime((r) => r.bandWidth[1], 0)) as never,
        "line-offset": byZoom(byRegime((r) => -(r.bandWidth[0] + r.lineWidth[0]) / 2, 0), byRegime((r) => -(r.bandWidth[1] + r.lineWidth[1]) / 2, 0)) as never,
        "line-opacity": byRegime((r) => r.bandOpacity, 0) as never,
      },
    },
    belowSea,
  );
  map.addLayer(
    {
      id: "zhou-border",
      type: "line",
      source: "hist",
      filter: isBorder("zhou") as never,
      layout: { "line-join": "round" },
      paint: {
        "line-color": THEME.zhouBorder.color,
        "line-width": byZoom(THEME.zhouBorder.width[0], THEME.zhouBorder.width[1]) as never,
        "line-opacity": THEME.zhouBorder.opacity,
        "line-dasharray": THEME.zhouBorder.dash,
      },
    },
    belowSea,
  );
  map.addLayer(
    {
      id: "regime-border",
      type: "line",
      source: "hist",
      filter: isBorder("regime") as never,
      layout: { "line-join": "round" },
      paint: {
        "line-color": byRegime((r) => r.line, "rgba(0,0,0,0)") as never,
        "line-width": byZoom(byRegime((r) => r.lineWidth[0], 0), byRegime((r) => r.lineWidth[1], 0)) as never,
        "line-opacity": byRegime((r) => r.lineOpacity, 0) as never,
      },
    },
    belowSea,
  );
  // 十三州：留一层看不见的面，点州内的空白处打开州的卡片
  map.addLayer({ id: "zhou-fill", type: "fill", source: "hist", filter: zhouPoly as never, paint: { "fill-color": "#000", "fill-opacity": 0 } });
  // 政权名：写在范围中间的大字，像印在纸上（随地图转动、倾斜）；缩小看全国时显示，放大到郡县一级淡出，不挡别的名字。
  // 风格里不透明度为 0 就不写
  if (regimes.some(([, r]) => r.labelOpacity > 0))
    map.addLayer({
      id: "regime-label",
      type: "symbol",
      source: "hist",
      maxzoom: 6,
      filter: ["all", ["==", ["get", "kind"], "label"], hasColor] as never,
      layout: {
        "text-field": ["get", "name"],
        "text-font": THEME.boldFont,
        // 字号跟着地图一起放大，像印在纸上；MapLibre 的字号最大约 255，再放大就不变了
        "text-size": ["interpolate", ["exponential", 2], ["zoom"], 3, 110, 4.2, 250, 6, 254] as never,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "text-rotation-alignment": "map",
        "text-pitch-alignment": "map",
      },
      paint: {
        "text-color": byRegime((r) => r.label, "#000") as never,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 3, byRegime((r) => r.labelOpacity, 0), 4.8, byRegime((r) => r.labelOpacity, 0), 5.8, 0] as never,
      },
    });
  // 郡国：有多边形的（徐州一带，CHGIS）画细线；其他只画治所点
  const junPoly = ["all", tier("jun"), isPolygon];
  map.addLayer({ id: "jun-fill", type: "fill", source: "hist", minzoom: 6, filter: junPoly as never, paint: { "fill-color": THEME.junLine, "fill-opacity": 0.05 } });
  map.addLayer({
    id: "jun-line",
    type: "line",
    source: "hist",
    minzoom: 6,
    filter: junPoly as never,
    paint: { "line-color": THEME.junLine, "line-width": 1, "line-opacity": 0.7 },
  });
  // 郡国治所用方框（传统舆图里府州画方框），和县城的圆点分开
  if (!map.hasImage("jun-square")) map.addImage("jun-square", squareIcon(THEME.jun, PAPER), { pixelRatio: 2 });
  map.addLayer({
    id: "jun-point",
    type: "symbol",
    source: "hist",
    filter: tieredFilter("jun-point", null),
    layout: { "icon-image": "jun-square", "icon-size": ["interpolate", ["linear"], ["zoom"], 4.5, 0.55, 8, 0.95] as never, "icon-allow-overlap": true },
  });
  // 湖泽：只知所在县和方位，画一团淡水色示意，不画岸线
  const isLake = ["==", ["get", "kind"], "lake"];
  map.addLayer({
    id: "lake-halo",
    type: "circle",
    source: "hist",
    filter: isLake as never,
    paint: {
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 3, 5, 6, 22, 9, 120] as never,
      "circle-color": LAKE,
      "circle-opacity": 0.4,
      "circle-blur": 0.45,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "hist-river",
    type: "line",
    source: "hist",
    filter: ["all", ["==", ["get", "kind"], "river"], ["!=", ["get", "lineColor"], "yellow"]] as never,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": THEME.river, "line-width": THEME.riverWidth, "line-dasharray": THEME.riverDash, "line-opacity": 0.9 },
  });
  // 黄色的河：底下一条细的深色描边，让黄色压在米色纸面和州色上也看得清；
  // 两层的虚线按像素对齐（line-dasharray 以线宽为单位，所以要按各自线宽换算）
  const isYellowRiver = ["all", ["==", ["get", "kind"], "river"], ["==", ["get", "lineColor"], "yellow"]];
  const dash = (w: number) => [6 / w, 4 / w];
  map.addLayer({
    id: "hist-river-yellow-edge",
    type: "line",
    source: "hist",
    filter: isYellowRiver as never,
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: { "line-color": RIVER_YELLOW_EDGE, "line-width": 5.5, "line-dasharray": dash(5.5), "line-opacity": 0.75 },
  });
  map.addLayer({
    id: "hist-river-yellow",
    type: "line",
    source: "hist",
    filter: isYellowRiver as never,
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: { "line-color": RIVER_YELLOW, "line-width": 3.5, "line-dasharray": dash(3.5) },
  });
  const isDisputed = ["==", ["get", "precision"], "disputed"];
  const siteR = (base: number) => ["interpolate", ["linear"], ["zoom"], 3.5, base * 0.45, 6, base * 0.8, 9, base];
  map.addLayer({
    id: "hist-site-approx",
    type: "circle",
    source: "hist",
    filter: tieredFilter("hist-site-approx", null),
    paint: {
      "circle-radius": siteR(7) as never,
      "circle-color": PAPER,
      "circle-stroke-color": ["case", isDisputed, DISPUTED, INK] as never,
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 1.5, 8, 2.5],
    },
  });
  map.addLayer({
    id: "hist-site-exact",
    type: "circle",
    source: "hist",
    filter: tieredFilter("hist-site-exact", null),
    paint: { "circle-radius": siteR(6.5) as never, "circle-color": INK, "circle-stroke-color": PAPER, "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "hist-pass",
    type: "circle",
    source: "hist",
    filter: tieredFilter("hist-pass", null),
    // 有争议的关隘（几个候选点）和有争议的城址画法一样
    paint: {
      "circle-radius": siteR(6.5) as never,
      "circle-color": ["case", isDisputed, PAPER, PASS] as never,
      "circle-stroke-color": ["case", isDisputed, DISPUTED, PAPER] as never,
      "circle-stroke-width": 2,
    },
  });
  // 湖泽符号：传统舆图的「水波 + 芦苇」，图标代替圆点，范围仍只用底下的光晕示意。
  // 符号一直画、不挡别的名字（打开时许的名字曾被圃田泽的符号挤掉），而且画在城名底下；名字和河名一起，放大才写
  if (!map.hasImage("marsh")) map.addImage("marsh", marshIcon(), { pixelRatio: 2 });
  map.addLayer({
    id: "lake-dot",
    type: "symbol",
    source: "hist",
    filter: isLake as never,
    layout: {
      "icon-image": "marsh",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 6, 0.9, 9, 1.2] as never,
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "text-field": ["step", ["zoom"], "", Z.waterName, ["get", "name"]] as never,
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, 11, 7, 14] as never,
      "text-letter-spacing": 0.1,
      "text-variable-anchor": ["top", "bottom", "left", "right"],
      "text-radial-offset": 1,
      "text-optional": true,
    },
    paint: { "text-color": THEME.lakeLabel, "text-halo-color": PAPER, "text-halo-width": 2 },
  });
  // 周边政权与民族：只有大致活动中心，不画边界。用一面燕尾旗表示「一股势力在这一带」，
  // 旗杆底端落在标点上；旗帜永远显示（不会被挤掉），但占位，名字会避开旗帜，放不下时才隐藏。
  // 有范围（多边形）的政权不插旗，画外缘（见 regime-border）
  const isRegime = ["all", ["==", ["get", "kind"], "regime"], isPoint];
  if (!map.hasImage("banner")) map.addImage("banner", bannerIcon(), { pixelRatio: 2 });
  const font = THEME.siteFont;
  map.addLayer({
    id: "frontier-label",
    type: "symbol",
    source: "hist",
    filter: isRegime as never,
    layout: {
      "text-field": ["get", "name"],
      "text-font": font,
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, 14, 7, 20],
      "text-letter-spacing": 0.25,
      // 名字默认在旗杆脚下；和州名或别的旗帜重叠时，换到斜下方或旗杆左边
      // （自己的旗帜占着上方和右边，所以不放那里）
      "text-variable-anchor": ["top", "top-left", "top-right", "right"],
      "text-radial-offset": 0.6,
    },
    paint: { "text-color": FRONTIER, "text-halo-color": PAPER, "text-halo-width": 2.5 },
  });
  map.addLayer({
    id: "hist-site-label",
    type: "symbol",
    source: "hist",
    filter: tieredFilter("hist-site-label", null),
    layout: {
      // 等级高的先摆（都城、州治、郡国治所、其他），次要的地名排在最后，重叠时让位
      "symbol-sort-key": ["+", ["get", "rank"], ["case", isMinor, 0.5, 0]] as never,
      "text-field": ["get", "name"],
      "text-font": font,
      // 都城的名字大一号
      "text-size": ["interpolate", ["linear"], ["zoom"], 4, ["case", isCapital, 14, 11], 5, ["case", isCapital, 15, 12], 9, ["case", isCapital, 17, 15]] as never,
      // 名字默认在点的下方；放不下时换到点的上方、两边或斜角（打开时许的名字要绕开豫州）
      "text-variable-anchor": ["top", "bottom", "right", "left", "top-right", "top-left", "bottom-right", "bottom-left"],
      "text-radial-offset": 0.7,
    },
    paint: {
      "text-color": ["case", isDisputed, DISPUTED, ["==", ["get", "kind"], "pass"], PASS, THEME.siteLabel] as never,
      "text-halo-color": PAPER,
      "text-halo-width": 2,
    },
  });
  map.addLayer({
    id: "jun-label",
    type: "symbol",
    source: "hist",
    filter: tieredFilter("jun-label", null),
    layout: { "text-field": ["get", "name"], "text-font": font, "text-size": 12, "text-offset": [0, 0.6], "text-anchor": "top" },
    paint: { "text-color": THEME.junLabel, "text-halo-color": PAPER, "text-halo-width": 1.5 },
  });
  map.addLayer({
    id: "zhou-label",
    type: "symbol",
    source: "hist",
    maxzoom: 7.5,
    filter: ["all", ["==", ["get", "kind"], "label"], tier("zhou")] as never,
    layout: {
      "text-field": ["get", "name"],
      "text-font": THEME.boldFont,
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, THEME.zhouLabelSize[0], 6, THEME.zhouLabelSize[1]],
      "text-letter-spacing": THEME.zhouLabelSpacing,
      "text-allow-overlap": true,
    },
    paint: { "text-color": THEME.zhouLabel, "text-opacity": THEME.zhouLabelOpacity, "text-halo-color": PAPER, "text-halo-width": 2.5 },
  });
  // 旗帜画在州名上面，免得被州名盖住（如扬州名下的山越）
  map.addLayer({
    id: "frontier-dot",
    type: "symbol",
    source: "hist",
    filter: isRegime as never,
    layout: {
      "icon-image": "banner",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.75, 6, 1, 9, 1.2] as never,
      "icon-anchor": "bottom-left",
      "icon-offset": [-BANNER_POLE_X, 0],
      "icon-allow-overlap": true,
      "icon-ignore-placement": false,
    },
  });
  map.addLayer({
    id: "hist-river-label",
    type: "symbol",
    source: "hist",
    filter: ["==", ["get", "kind"], "river"],
    // 河道一直画，河名放大到大约一个州占半屏才写
    layout: {
      "symbol-placement": "line",
      "text-field": ["step", ["zoom"], "", Z.waterName, ["get", "name"]] as never,
      "text-font": ["Noto Sans Regular"],
      "text-size": 13,
    },
    paint: {
      "text-color": ["match", ["get", "lineColor"], "yellow", RIVER_YELLOW_LABEL, THEME.riverLabel] as never,
      "text-halo-color": PAPER,
      "text-halo-width": 2,
    },
  });
  // 选中高亮
  map.addLayer({
    id: "hist-selected-line",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "id"], ""],
    paint: { "line-color": THEME.selected, "line-width": 4, "line-opacity": 0.9 },
  });
  map.addLayer({
    id: "hist-selected-point",
    type: "circle",
    source: "hist",
    filter: ["all", ["==", ["get", "id"], ""], ["==", ["geometry-type"], "Point"]],
    paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": THEME.selected, "circle-stroke-width": 3 },
  });
  // 测距
  map.addLayer({
    id: "measure-line",
    type: "line",
    source: "measure",
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": "#1d4ed8", "line-width": 2.5, "line-dasharray": [2, 1] },
  });
  map.addLayer({
    id: "measure-point",
    type: "circle",
    source: "measure",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 5, "circle-color": "#1d4ed8", "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
}

/** 关掉「现代河湖」时仍保留的：海面和海名（水面图层里按 class 筛出海） */
const SEA_LAYERS = ["water", "water_name_point_label"];
const seaOnly = ["in", ["get", "class"], ["literal", ["ocean", "sea"]]];
const origFilters = new Map<string, unknown>();

function applyVisibility(map: MLMap, v: LayerVisibility) {
  for (const layer of map.getStyle().layers) {
    const g = modernGroupOf(layer);
    if (!g) continue;
    let on = g === "modern-water" ? v.modernWater : v.modernBase;
    if (g === "modern-water" && SEA_LAYERS.includes(layer.id)) {
      if (!origFilters.has(layer.id)) origFilters.set(layer.id, (layer as { filter?: unknown }).filter ?? null);
      const orig = origFilters.get(layer.id);
      if (v.modernWater) map.setFilter(layer.id, (orig ?? null) as never);
      else map.setFilter(layer.id, (orig ? ["all", orig, seaOnly] : seaOnly) as never);
      on = true; // 海始终显示
    }
    map.setLayoutProperty(layer.id, "visibility", on ? "visible" : "none");
  }
  for (const [key, ids] of Object.entries(HIST_LAYERS)) {
    const on = v[key as keyof LayerVisibility];
    for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  }
}

function applySelection(map: MLMap, id: string | null) {
  // 选中的城邑、郡国治所不管放大到哪一级都画
  for (const layer of Object.keys(TIERED)) if (map.getLayer(layer)) map.setFilter(layer, tieredFilter(layer, id));
  map.setFilter("hist-selected-line", ["all", ["==", ["get", "id"], id ?? ""], ["!", ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]]]]);
  map.setFilter("hist-selected-point", ["all", ["==", ["get", "id"], id ?? ""], ["!=", ["get", "kind"], "label"], ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]]]);
}

function updateMeasure(map: MLMap, pts: [number, number][]) {
  const features: GeoJSON.Feature[] = pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
  if (pts.length === 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
  (map.getSource("measure") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
}

export function flyToGeometry(map: MLMap, g: Geometry) {
  if (g.type === "Point") {
    const narrow = map.getContainer().clientWidth < 720;
    map.flyTo({ center: g.coordinates as LngLatLike, zoom: Math.max(map.getZoom(), 8.5), essential: true, padding: narrow ? { top: 0, bottom: 240, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 380 } });
    return;
  }
  const b = new maplibregl.LngLatBounds();
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") b.extend(c as [number, number]);
    else if (Array.isArray(c)) c.forEach(walk);
  };
  walk((g as { coordinates: unknown }).coordinates);
  const narrow = map.getContainer().clientWidth < 720;
  map.fitBounds(b, {
    padding: narrow ? { top: 80, bottom: 260, left: 30, right: 30 } : { top: 90, bottom: 60, left: 250, right: 420 },
    maxZoom: 9.5,
    pitch: map.getPitch(),
  });
}

/** 画湖泽图标：淡蓝底、三道水波、两丛芦苇（2 倍像素） */
function marshIcon(): ImageData {
  const w = 56, h = 40;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(246,239,223,0.92)";
  g.strokeStyle = "#2f6f82";
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = "rgba(79,143,163,0.35)";
  g.fill();
  g.lineCap = "round";
  g.lineWidth = 2.4;
  for (const [y, x0, x1] of [[16, 12, 44], [23, 8, 48], [30, 14, 42]]) {
    g.beginPath();
    for (let x = x0; x <= x1; x += 1) {
      const yy = y + Math.sin(((x - x0) / 8) * Math.PI) * 2;
      if (x === x0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  g.strokeStyle = "#4a6b3a";
  g.lineWidth = 1.8;
  for (const bx of [18, 38]) {
    for (const dx of [-3, 0, 3]) {
      g.beginPath();
      g.moveTo(bx, 14);
      g.quadraticCurveTo(bx + dx * 0.6, 9, bx + dx, 5);
      g.stroke();
    }
  }
  return g.getImageData(0, 0, w, h);
}

/** 燕尾旗图标里旗杆的横坐标（逻辑像素）；图层用它把旗杆底端对准标点 */
const BANNER_POLE_X = 4.5;

/** 画周边政权的旗帜：旗杆 + 燕尾旗（2 倍像素，逻辑尺寸 20×26），颜色取 FRONTIER / FRONTIER_FLAG */
function bannerIcon(): ImageData {
  const S = 2;
  const w = 20 * S, h = 26 * S;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.scale(S, S);
  const x = BANNER_POLE_X;
  const flag = () => {
    g.beginPath();
    g.moveTo(x + 0.8, 4);
    g.lineTo(18.5, 4);
    g.lineTo(14.6, 8.4);
    g.lineTo(18.5, 12.8);
    g.lineTo(x + 0.8, 12.8);
    g.closePath();
  };
  // 杆脚的影子，像插在地上
  g.fillStyle = FRONTIER;
  g.globalAlpha = 0.3;
  g.beginPath();
  g.ellipse(x, 25, 2.8, 0.9, 0, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  // 先描一圈纸色的边，压在地形和州色上也看得清
  g.strokeStyle = "rgba(246,239,223,0.95)";
  g.lineJoin = "round";
  g.lineCap = "round";
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(x, 2.4);
  g.lineTo(x, 25);
  g.stroke();
  flag();
  g.lineWidth = 3;
  g.stroke();
  // 旗杆和杆头
  g.strokeStyle = FRONTIER;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(x, 2.4);
  g.lineTo(x, 25);
  g.stroke();
  g.fillStyle = FRONTIER;
  g.beginPath();
  g.arc(x, 2.2, 1.6, 0, Math.PI * 2);
  g.fill();
  // 旗面
  flag();
  g.fillStyle = FRONTIER_FLAG;
  g.fill();
  g.lineWidth = 1.1;
  g.stroke();
  // 靠旗杆的一道深色边，让旗面有点层次
  g.fillStyle = FRONTIER;
  g.globalAlpha = 0.35;
  g.fillRect(x + 0.8, 4, 1.6, 8.8);
  g.globalAlpha = 1;
  return g.getImageData(0, 0, w, h);
}

/** 郡国治所的方块符号：色框、纸色心、中间一点（2 倍像素） */
function squareIcon(color: string, paper: string): ImageData {
  const S = 2, n = 12 * S;
  const c = document.createElement("canvas");
  c.width = n;
  c.height = n;
  const g = c.getContext("2d")!;
  g.fillStyle = paper;
  g.fillRect(0, 0, n, n);
  g.fillStyle = color;
  g.fillRect(1 * S, 1 * S, 10 * S, 10 * S);
  g.fillStyle = paper;
  g.fillRect(3.2 * S, 3.2 * S, 5.6 * S, 5.6 * S);
  g.fillStyle = color;
  g.fillRect(5 * S, 5 * S, 2 * S, 2 * S);
  return g.getImageData(0, 0, n, n);
}

/** 海面的鱼鳞波（传统舆图画海的画法）：海色底 + 细弧线，2 倍像素，可平铺 */
function wavesIcon(water: string, stroke: string): ImageData {
  const w = 48, h = 24;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = water;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = stroke;
  g.lineWidth = 1.2;
  for (const [x, y] of [[12, 14], [36, 14], [0, 26], [24, 26], [48, 26]]) {
    g.beginPath();
    g.arc(x, y, 10, Math.PI * 1.15, Math.PI * 1.85);
    g.stroke();
  }
  return g.getImageData(0, 0, w, h);
}
