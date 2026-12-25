import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, LayerSpecification, LngLatLike, Map as MLMap, MapGeoJSONFeature, Point, PointLike, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 在运行时按自己的文件位置拼出 Web Worker 地址，打包后这个文件不会被复制。
// 用 ?url 让 Vite 把 worker 当作静态资源输出，再告诉 MapLibre 去哪里加载。
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { FeatureCollection, Geometry } from "geojson";
import { WAVES, buildStyle, modernGroupOf } from "./mapStyle";
import { SourceBar } from "./SourceBar";
import { SHOW_FROM_ZOOM } from "./config";
import { LAND_GROUPS, RIVER_NAMES, SPOTS_UNTIL, WATERS, WORDS_ONLY, bigRiverNames, lakeExtent, lakeSurface, landIcon, landLabel, landName, landSpots, peakIcon, riverNames, smallRiverSpots, solidRivers, wallRemains } from "./landscape";
import { THEME, THEMES, type ThemeId } from "./theme";

export type LayerVisibility = {
  modernBase: boolean;
  modernWater: boolean;
  histSites: boolean;
  histZhou: boolean;
  histJun: boolean;
  histFrontier: boolean;
  histRivers: boolean;
  histWall: boolean;
};

export type ViewState = { center: [number, number]; zoom: number; pitch: number; bearing: number };

/** 一级、二级政区的治所（196 年是州治、郡国）放大到哪一级才画：随年代变，见 periods.ts */
export type SeatFrom = { top: number; second: number };

type Props = {
  initialView: ViewState;
  features: FeatureCollection<Geometry>;
  seatFrom: SeatFrom;
  /** 城名避开别处的圆点、方框：随年代变，见 periods.ts */
  namesAvoidDots: boolean;
  /** 地图署名里的历史数据部分（引用文字、推算方法、史料）：随年代变 */
  attribution: string[];
  selectedId: string | null;
  /** 风格：换了就把地图上的颜色、字体、图标换掉（restyle） */
  theme: ThemeId;
  visibility: LayerVisibility;
  exaggeration: number;
  measuring: boolean;
  measurePoints: [number, number][];
  /** at 是点的位置（经纬度） */
  onSelect: (id: string | null, at: [number, number]) => void;
  onMeasureClick: (p: [number, number], label?: string) => void;
  onViewChange: (v: ViewState) => void;
  onMapReady: (map: MLMap) => void;
};

maplibregl.setWorkerUrl(workerUrl);
maplibregl.prewarm(); // 地图库的后台脚本现在就开始下，不等到建地图（App 里要等自己的数据到了才建）

const Z = SHOW_FROM_ZOOM;

/**
 * 城邑、关隘、郡国按等级逐级出现：都城一直画，州治、郡国、县城和关隘、其余地名依次放大才画
 * （等级由数据里的都城、治所关系和名称类别算出，见 data.ts 的 siteRanks；级别见 config.ts 的 SHOW_FROM_ZOOM，
 * 州治、郡国两档随年代变，见 periods.ts）。
 * 同一种画法按等级拆成几层，每层用自己的起始级别：图层的起始级别可以是小数，而且整屏同时出现
 * （过滤条件里的缩放级别只按整数算，倾斜时近处还会早半级，所以不用它）。等级高的层在上面，名字也先摆。
 * 每种画法另有一层（后缀 -sel）只画选中的那一个，不管放大到哪一级；分档的层就不画它，免得名字写两遍。
 */
type Tier = { key: string; from: (s: SeatFrom) => number; filter: unknown };
const rankFrom = (s: SeatFrom) => [0, s.top, s.second, Z.town, Z.place, ...Z.lesserTown];
const isMinor = ["boolean", ["get", "minor"], false];
const isCapital = ["==", ["get", "rank"], 0];
/** 成批补录的属州、县（见 data.ts 的 otherRank）：点和字小一号 */
const isLesser = [">=", ["get", "rank"], 5];
const isJunPoint = ["all", ["==", ["get", "tier"], "jun"], ["==", ["geometry-type"], "Point"]];
/** 缩得很小（按瓦片的级别，整数），刚打开网页时就是 */
const isFar = ["<", ["zoom"], 4];
/** 这一档画到几级为止。电脑上画面是斜的，4 级出头时远处还用着 3 级的瓦片；再往上用不着了，留着的话，一下子跳到 5 级时会和近处的名字抢地方 */
const FAR_UNTIL = 4.5;
const isTown = ["in", ["get", "kind"], ["literal", ["site", "pass"]]];
const isFarCapital = ["all", isTown, isCapital, isFar];
/** 画方框的城：二级政区的治所，辖区没有另立记录（1582 年的府城、直隶州城，见 data.ts） */
const isSquare = ["boolean", ["get", "square"], false];
/** 每个等级一层，从下往上加：等级低的在下面 */
const ranked = (ranks: number[]): Tier[] => ranks.map((r) => ({ key: `r${r}`, from: (s) => rankFrom(s)[r], filter: ["==", ["get", "rank"], r] }));
const byRank = ranked([4, 3, 2, 1, 0]);
/** 成批补录的属州、县，和内地次要的关（画方框的城没有） */
const lesser = ranked([6, 5]);
const LESSER = lesser.map((t) => t.key);
const GROUPS: Record<string, { base: unknown; tiers: Tier[] }> = {
  "hist-site-approx": { base: ["all", ["==", ["get", "kind"], "site"], ["!=", ["get", "precision"], "exact"], ["!", isSquare]], tiers: [...lesser, ...byRank] },
  "hist-site-exact": { base: ["all", ["==", ["get", "kind"], "site"], ["==", ["get", "precision"], "exact"], ["!", isSquare]], tiers: [...lesser, ...byRank] },
  "hist-seat": { base: ["all", ["==", ["get", "kind"], "site"], isSquare], tiers: byRank },
  "hist-pass": { base: ["==", ["get", "kind"], "pass"], tiers: [...lesser, ...byRank] },
  // 次要的地名（数据里的 minorLabel）：点和同一档的地名一起出现，名字单独一层，再放大才写，挤的时候最后摆
  "hist-site-label": {
    base: ["all", isTown, ["!", isFarCapital]],
    tiers: [...lesser, { key: "minor", from: () => Z.minorName, filter: isMinor }, ...byRank.map((t) => ({ ...t, filter: ["all", t.filter, ["!", isMinor]] }))],
  },
  // 都城的名字，缩得很小时单独一组：196 年摆在州名前面（见 applyVisibility）
  "capital-label": { base: isFarCapital, tiers: [{ key: "all", from: () => 0, filter: true }] },
  "jun-point": { base: isJunPoint, tiers: [{ key: "all", from: (s) => s.second, filter: true }] },
  // 和都城、州治同在一处的郡国（数据里的 seat），名字另一层：底下写着城名，就写到两边或上面
  "jun-label": { base: isJunPoint, tiers: [{ key: "all", from: (s) => s.second, filter: ["!", ["has", "seat"]] }, { key: "shared", from: (s) => s.second, filter: ["has", "seat"] }] },
  // 替圆点、方框占位的看不见的图标，和它们同一级出现（用处见 addHistoricalLayers 里的河名）
  "hist-site-keepout": { base: isTown, tiers: [...lesser, ...byRank] },
  "jun-keepout": { base: isJunPoint, tiers: [{ key: "all", from: (s) => s.second, filter: true }] },
  // 同样的占位，小一号，摆在城名前面：城名避开别处的圆点、方框（只有一些年代打开，见 periods.ts 的 namesAvoidDots）
  "hist-site-dodge": { base: isTown, tiers: [...lesser, ...byRank] },
  // 山、海、岛、湖（见 landscape.ts）
  ...LAND_GROUPS,
};
/** 一组里分档的各层；groupIds 再加上只画选中的那一层 */
const tierIds = (g: string) => GROUPS[g].tiers.map((t) => `${g}-${t.key}`);
const groupIds = (g: string) => [...tierIds(g), `${g}-sel`];
const tierFilter = (g: string, t: Tier, selectedId: string | null) =>
  ["all", GROUPS[g].base, t.filter, ["!=", ["get", "id"], selectedId ?? ""]] as never;
const selFilter = (g: string, selectedId: string | null) => ["all", GROUPS[g].base, ["==", ["get", "id"], selectedId ?? ""]] as never;

/** 山川湖海的各层，一起开关（两组 dodge 看不见，只占位） */
const LAND = [...WATERS, ...RIVER_NAMES, ...Object.keys(LAND_GROUPS).filter((g) => !g.endsWith("-dodge")).flatMap(groupIds)];
const HIST_LAYERS = {
  // 州界、「汉」的外缘和底色都由各州而来，和州名一起开关
  histZhou: ["regime-fill", "regime-border-band", "zhou-border", "regime-border", "regime-label", "zhou-fill", "zhou-label"],
  histJun: ["jun-fill", "jun-line", ...groupIds("jun-point"), ...groupIds("jun-label")],
  histRivers: ["lake-halo", "hist-river", "hist-river-yellow-edge", "hist-river-yellow", "hist-canal-hit", "hist-canal", "hist-river-label", "hist-canal-label", "lake-dot", "lake-label", ...LAND],
  histWall: ["wall-hit", "wall"],
  histSites: [...groupIds("hist-site-approx"), ...groupIds("hist-site-exact"), ...groupIds("hist-seat"), ...groupIds("hist-pass"), ...groupIds("hist-site-label"), ...groupIds("capital-label")],
  histFrontier: ["frontier-dot", "frontier-label"],
};
/**
 * 名字避开圆点的年代，圆点密，城名和二级政区的名字可以写在自己圆点周围的 64 处，哪里空写哪里，靠前的先试。偏移以字号为单位。
 * 前八处就是别的年代用的那八处（下、上、左右、四角；行高从 1.2 改成 1，上下各补 0.1，字离圆点还是一样远），
 * 然后左右、上下各挪一点；都放不下，离圆点远半个字再试一圈。
 */
const NAME_SPOTS = [0, 0.5].flatMap((far) => {
  const v = 0.8 + far, h = 0.7 + far, dx = 0.495 + 0.7 * far, dy = 0.595 + 0.7 * far;
  return [
    ...["top", [0, v], "bottom", [0, -v], "right", [-h, 0], "left", [h, 0]],
    ...["top-right", [-dx, dy], "top-left", [dx, dy], "bottom-right", [-dx, -dy], "bottom-left", [dx, -dy]],
    ...[0.5, 1, 1.5].flatMap((d) => ["top", [-d, v], "top", [d, v], "bottom", [-d, -v], "bottom", [d, -v]]),
    ...[0.3, 0.6, 0.9].flatMap((d) => ["right", [-h, d], "right", [-h, -d], "left", [h, d], "left", [h, -d]]),
  ];
});
/** 名字避开圆点时，这几层找不到空位也照写，可以压住别处的圆点：都城、一级治所、二级政区 */
const MAY_COVER_DOTS = ["hist-site-label-r0", "capital-label-all", "hist-site-label-r1", ...groupIds("jun-label")];
/** 缩得很小时，州名碰上了都城的名字、圆点，往哪里挪：先试原处，再往八个方向，最远 1.8 个字。偏移以字号为单位 */
const ZHOU_SPOTS = [0.3, 0.6, 0.9, 1.2, 1.5, 1.8].reduce<unknown[]>((all, r) => {
  const s = 0.7 * r;
  return [...all, ...[[0, r], [r, 0], [-r, 0], [0, -r], [s, s], [-s, s], [s, -s], [-s, -s]].flatMap((at) => ["center", at])];
}, ["center", [0, 0]]);
const SITE_LAYERS = [...groupIds("hist-seat"), ...groupIds("hist-site-exact"), ...groupIds("hist-site-approx"), ...groupIds("hist-pass")];
// 能点的：圆点和旗帜；写在它们和河道旁边的名字；湖、山的符号；省名、州名、「汉」、山脉名、海名；河和范围
const MARKS = [...SITE_LAYERS, ...groupIds("jun-point"), "frontier-dot"];
const NAMES = [...groupIds("hist-site-label"), ...groupIds("capital-label"), ...groupIds("jun-label"), "frontier-label", "lake-label", "hist-river-label", "hist-canal-label", ...groupIds("land-label"), ...RIVER_NAMES];
const SYMBOLS = ["lake-dot", ...groupIds("land-icon")];
const BIG_NAMES = ["zhou-label", "regime-label", ...groupIds("land-name")];
const AREAS = ["hist-canal-hit", "hist-river", "hist-river-yellow", ...WATERS, ...groupIds("lake-extent"), "wall-hit", "jun-fill", "zhou-fill"];
/** 点的是谁：从左往右找，先找到谁就是谁。数字是点偏几个像素也算 */
type Step = [number, string[]];
const around = (r: number): Step[] => [[r, MARKS], [r, NAMES]];
const MOUSE: Step[] = [...around(0), [0, SYMBOLS], [0, BIG_NAMES], ...around(4), [0, AREAS]];
// 手指粗，找得远一些。省名、州名占的地方宽，紧挨着手指有圆点的，先算圆点
const FINGER: Step[] = [...around(0), [0, SYMBOLS], ...around(4), [0, BIG_NAMES], ...around(8), ...around(12), [0, AREAS]];
const coarse = matchMedia("(pointer: coarse)");
/** 湖、山的符号垫在大字（省名、州名、山脉名）底下时，手指离符号的正中多少像素以内才算点它，不然算大字 */
const SYMBOL_CORE = 4;
/** 选中的点套的红圈，外缘离圆点中心 17 像素；它的名字离中心 21 像素，写在圈外面 */
const RING = { radius: 14, width: 3, name: 21 };
/** 郡国名字的字号，和写在方框底下时离方框中心多远（以字号为单位；选中的写到红圈外面） */
const JUN_NAME = { size: 12, below: 0.6, ringed: 1.5 };
/** 和都城、州治同在一处的郡国，名字写在哪里：先试底下（和别的郡国一样），再试两边、上面、四角 */
const junSpots = (ringed: boolean) => {
  // 地图库会把可以换位置的名字往上提 7/24 个字，补回来才和固定写在底下的一样
  const below = (ringed ? JUN_NAME.ringed : JUN_NAME.below) + 7 / 24;
  const r = ringed ? RING.name / JUN_NAME.size : 0.7, s = r * Math.SQRT1_2;
  return ["top", [0, below], "left", [r, 0], "right", [-r, 0], "bottom", [0, -r], "bottom-right", [-s, -s], "bottom-left", [s, -s], "top-right", [-s, s], "top-left", [s, s]];
};
/**
 * 旗子的名字写在哪里：先试旗杆脚下，再试斜下方两边、旗杆左边（旗子自己占着上方和右边）。
 * above：多备一处，写到旗子上面，离旗杆脚下这么远。都以字号为单位
 */
const flagSpots = (r: number, above?: number) => {
  const s = r * Math.SQRT1_2;
  return ["top", [0, r], "top-left", [s, s], "top-right", [-s, s], "right", [-r, 0], ...(above ? ["bottom", [0, -above]] : [])];
};
/** 红圈和写在它下面的名字，从圆点中心往下占多少像素：不能被手机上的详情卡盖住 */
const BELOW = 38;

export function MapView(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const attribRef = useRef<SourceBar | null>(null);
  /** 显卡重启过几次。丢着的时候换了年代、选了地方，地图上改不了，恢复以后下面几条都再做一遍 */
  const [restarts, setRestarts] = useState(0);
  const propsRef = useRef(props);
  propsRef.current = props;

  // 初始化地图（只执行一次）
  useEffect(() => {
    if (!container.current) return;
    const style = buildStyle(), built = THEME;
    const v = propsRef.current.initialView;
    presetModern(style, propsRef.current.visibility);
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
    // 海面花纹：底图样式里引用了它，样式一读完就加好，赶在瓦片来要之前。
    // 等地图库报缺图（styleimagemissing）再加就晚了：先来要的几块拿不到，以后也不会重画，那几块海就一直空着。
    // 只加一次：显卡重启以后 style.load 会再来，那时图片和图层地图库自己会补上，再加会报错
    map.once("style.load", () => {
      map.addImage(WAVES, wavesIcon(), { pixelRatio: 2 });
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    attribRef.current = new SourceBar(propsRef.current.attribution);
    map.addControl(attribRef.current, "bottom-right");
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map; // 仅开发调试用
    // 历史图层的数据是自己的，样式一读完就画，不等底图和地形的瓦片下载
    map.once("style.load", () => {
      addHistoricalLayers(map, propsRef.current.features, propsRef.current.seatFrom);
      readyRef.current = true;
      applyVisibility(map, propsRef.current.visibility, propsRef.current.namesAvoidDots);
      applySelection(map, propsRef.current.selectedId);
      updateMeasure(map, propsRef.current.measurePoints);
      if (built !== THEME) restyle(map); // 地图还没建好就换了风格
      propsRef.current.onMapReady(map);
    });
    // 地形起伏不急，等看得见的都下载完再加
    map.once("load", () => {
      map.setTerrain({ source: "dem", exaggeration: propsRef.current.exaggeration });
    });
    // 有立体地形时，地面先画成一张张贴图存着。显卡重启以后旧贴图都作废了，地图库（6.21.0，到 6.23.1 也没有改）却还拿来用，
    // 地面就成了一格一格的黑块。丢掉显卡时先把它们扔掉，恢复以后地图库自己会重新画
    map.on("webglcontextlost", () => {
      map.terrain?.tileManager.releaseAllRTT();
      readyRef.current = false; // 恢复以前地图是空的，下面几条先不做，做了会报错，整页变白
    });
    map.on("webglcontextrestored", () => {
      map.once("style.load", () => {
        readyRef.current = true;
        setRestarts((n) => n + 1);
      });
    });
    map.on("click", (e) => {
      const p = propsRef.current;
      if (p.measuring) {
        // 点在城址附近（14 像素内）时吸附到城址坐标
        const r = 14;
        const near = hitsAt(
          map,
          [
            [e.point.x - r, e.point.y - r],
            [e.point.x + r, e.point.y + r],
          ],
          SITE_LAYERS,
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
      p.onSelect(pointedAt(map, e.point), [e.lngLat.lng, e.lngLat.lat]);
    });
    // 鼠标移到能点的东西上时变成手形，移开时恢复（测距时是十字）
    map.on("mousemove", (e) => {
      const over = pointedAt(map, e.point) !== null;
      map.getCanvas().style.cursor = over ? "pointer" : propsRef.current.measuring ? "crosshair" : "";
    });
    map.on("moveend", () => {
      const c = map.getCenter();
      propsRef.current.onViewChange({ center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
    });
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && readyRef.current) (map.getSource("hist") as GeoJSONSource).setData(props.features);
  }, [props.features, restarts]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) restyle(mapRef.current);
  }, [props.theme, restarts]);
  // 换年代：州治、郡国两档的起始级别和地图署名跟着换
  const { top, second } = props.seatFrom;
  useEffect(() => {
    if (mapRef.current && readyRef.current) applySeatFrom(mapRef.current, { top, second });
  }, [top, second, restarts]);
  const attribution = props.attribution.join("\n");
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !attribRef.current) return;
    if (String(attribRef.current.options.customAttribution) === String(attribution.split("\n"))) return; // 只是显卡重启过，来源没变：读者展开着的不收
    map.removeControl(attribRef.current);
    attribRef.current = new SourceBar(attribution.split("\n"), attribRef.current.folded);
    map.addControl(attribRef.current, "bottom-right");
  }, [attribution, restarts]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) applyVisibility(mapRef.current, props.visibility, props.namesAvoidDots);
  }, [props.visibility, props.namesAvoidDots, restarts]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) applySelection(mapRef.current, props.selectedId);
  }, [props.selectedId, restarts]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) mapRef.current.setTerrain({ source: "dem", exaggeration: props.exaggeration });
  }, [props.exaggeration, restarts]);
  useEffect(() => {
    if (mapRef.current && readyRef.current) updateMeasure(mapRef.current, props.measurePoints);
  }, [props.measurePoints, restarts]);
  useEffect(() => {
    if (mapRef.current) mapRef.current.getCanvas().style.cursor = props.measuring ? "crosshair" : "";
  }, [props.measuring]);

  return <div ref={container} className="map" />;
}

/**
 * 查鼠标下面能点的要素，只要已经画出来的：分档的层没到起始级别时不画，
 * 但 queryRenderedFeatures 仍会返回其中的圆点，点到、移到这些看不见的点上不算。
 * 靠不透明度收掉的层，看得见到哪一级写在 metadata 的 until 里（见 landscape.ts）
 */
function hitsAt(map: MLMap, where: PointLike | [PointLike, PointLike], layers: string[]) {
  const z = map.getZoom();
  return map
    .queryRenderedFeatures(where, { layers: layers.filter((l) => map.getLayer(l)) })
    .filter((f) => z >= (f.layer.minzoom ?? 0) && z < ((f.layer.metadata as { until?: number } | undefined)?.until ?? f.layer.maxzoom ?? Infinity));
}

/** 点的是哪个地方，先后见 MOUSE、FINGER */
function pointedAt(map: MLMap, at: Point): string | null {
  // 圆点、符号离点的地方多远。有争议的地方有几个候选点，按最近的那个算
  const away = ({ geometry: g }: MapGeoJSONFeature) =>
    Math.min(...(g.type === "Point" ? [g.coordinates] : g.type === "MultiPoint" ? g.coordinates : []).map((c) => map.project(c as [number, number]).dist(at)));
  for (const [r, layers] of coarse.matches ? FINGER : MOUSE) {
    let hits = hitsAt(map, r ? [[at.x - r, at.y - r], [at.x + r, at.y + r]] : at, layers);
    if (layers === MARKS) hits.sort((a, b) => away(a) - away(b));
    if (layers === SYMBOLS && hits.length && coarse.matches && hitsAt(map, at, BIG_NAMES).length) hits = hits.filter((h) => away(h) <= SYMBOL_CORE);
    if (hits.length) return String(hits[0].properties?.id);
  }
  return null;
}

/**
 * 加一组分档的图层（见 GROUPS）：每档一层，从下往上；最上面再加只画选中的那一层（sel）。
 * 给了 keys 就只加其中几层，用来把一组拆开、中间插别的层；给了 before 就垫在那一层底下
 */
function addGroup(map: MLMap, seat: SeatFrom, g: string, spec: Record<string, unknown>, keys?: string[], before?: string) {
  const want = (k: string) => !keys || keys.includes(k);
  for (const t of GROUPS[g].tiers)
    if (want(t.key)) map.addLayer({ ...spec, id: `${g}-${t.key}`, minzoom: t.from(seat), filter: tierFilter(g, t, null) } as never, before);
  if (want("sel")) map.addLayer({ ...spec, id: `${g}-sel`, filter: selFilter(g, null) } as never, before);
}

/** 换年代时，分档的层按新年代的州治、郡国两档重设起始级别 */
function applySeatFrom(map: MLMap, seat: SeatFrom) {
  for (const [g, { tiers }] of Object.entries(GROUPS))
    for (const t of tiers) {
      const id = `${g}-${t.key}`;
      const layer = map.getLayer(id);
      if (layer && layer.minzoom !== t.from(seat)) map.setLayerZoomRange(id, t.from(seat), layer.maxzoom ?? 24);
    }
}

/**
 * 换风格：照新的风格把图层清单重算一遍，只换颜色、线宽、图标和字体。
 * 地图不重建，视角、选中、开关、年代、下载好的瓦片都不动。清单是对着一个只记账的假地图跑一遍加图层的代码得来的。
 */
function restyle(map: MLMap) {
  const layers: LayerSpecification[] = [...buildStyle().layers], images: [string, ImageData][] = [[WAVES, wavesIcon()]];
  const ledger = { addSource() {}, addLayer: (l: LayerSpecification) => layers.push(l), getLayer: () => true, hasImage: () => false, addImage: (id: string, img: ImageData) => images.push([id, img]) };
  addHistoricalLayers(ledger as unknown as MLMap, { type: "FeatureCollection", features: [] }, { top: 0, second: 0 });
  for (const l of layers) for (const [k, v] of Object.entries(l.paint ?? {})) map.setPaintProperty(l.id, k as never, v as never);
  for (const [id, img] of images) map.updateImage(id, img);
  // 字体：地图库只在建地图时收，这里直接换掉，再叫它把字重画一遍。map 上的那一份留给显卡重启，那时地图库照它重建
  const glyphs = map.style.glyphManager;
  if (glyphs.localIdeographFontFamily !== THEME.labelFont) {
    glyphs.localIdeographFontFamily = map._localIdeographFontFamily = THEME.labelFont;
    map.setGlyphs(map.getGlyphs());
  }
}

function addHistoricalLayers(map: MLMap, data: FeatureCollection<Geometry>, seat: SeatFrom) {
  // 颜色和字体来自风格（src/theme.ts）。周边政权用深紫的旗帜和名字，和水系的蓝、郡县的朱红分开；
  // 传统舆图把河水（黄河）画成黄色，哪条河用黄色由数据里的 lineColor 决定
  const { ink: INK, paper: PAPER, pass: PASS, disputed: DISPUTED, frontier: FRONTIER, lake: LAKE, riverYellow: RIVER_YELLOW, riverYellowEdge: RIVER_YELLOW_EDGE, riverYellowLabel: RIVER_YELLOW_LABEL } = THEME;
  map.addSource("hist", { type: "geojson", data, promoteId: "id" });
  map.addSource("measure", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const isPolygon = ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]];
  const isPoint = ["==", ["geometry-type"], "Point"];
  const tier = (t: string) => ["==", ["get", "tier"], t];
  const zhouPoly = ["all", tier("zhou"), ["==", ["get", "kind"], "admin"], isPolygon];
  // 政权的颜色（数据里的 color，如汉的火德红）决定外缘界线、边带、底色和大字的颜色，具体色调由风格决定
  const regimes = Object.entries(THEME.regime);
  type RegimeStyle = (typeof regimes)[number][1];
  // 有一套风格要用的图层，三套都加上：换风格只换颜色，不加减图层
  const anyRegime = (has: (r: RegimeStyle) => boolean) => Object.values(THEMES).some((t) => Object.values(t.regime).some(has));
  const byRegime = (pick: (r: RegimeStyle) => string | number, other: string | number) =>
    ["match", ["get", "color"], ...regimes.flatMap(([k, r]) => [k, pick(r)]), other];
  const hasColor = ["!=", ["get", "color"], ""];
  // 底色：铺在晕渲之下、水面之下，海岸由底图的海面盖齐；风格里不透明度都是 0 就不铺
  if (anyRegime((r) => r.fillOpacity.some((o) => o > 0)))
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
  // 各州：一层面，点州内的空白处打开州的卡片。分色的风格（现代地图集）铺淡色，别的风格看不见；铺在界线底下、海面底下
  const { colors, opacity } = THEME.zhouFill;
  map.addLayer(
    {
      id: "zhou-fill",
      type: "fill",
      source: "hist",
      filter: zhouPoly as never,
      paint: {
        "fill-color": ["match", ["get", "tint"], ...colors.flatMap((c, i) => [i, c]), colors[0]] as never,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3, opacity[0], 6, opacity[1], 9, opacity[2]] as never,
        "fill-antialias": false,
      },
    },
    map.getLayer("hillshade") ? "hillshade" : undefined,
  );
  // 政权名：写在范围中间的大字，像印在纸上（随地图转动、倾斜）；缩小看全国时显示，放大到郡县一级淡出，不挡别的名字。
  // 风格里不透明度为 0 就不写
  if (anyRegime((r) => r.labelOpacity > 0))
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
  // 郡国：数据里有多边形的画细线（现在没有）；只有点的画治所方框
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
  // 湖泽：只知所在县和方位，画一团淡水色示意，不画岸线
  // 分了主次的湖（1582 年）另有画法，见 landscape.ts
  const isLake = ["all", ["==", ["get", "kind"], "lake"], ["!", ["has", "prominence"]]];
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
  addGroup(map, seat, "lake-extent", lakeExtent());
  for (const l of lakeSurface()) map.addLayer(l);
  // 河：把史书提到的地方连起来的示意线，画成虚线；照今天的河道画的（1582 年）另有画法，见 landscape.ts
  const isSketch = ["all", ["==", ["get", "kind"], "river"], ["!", ["has", "solid"]]];
  map.addLayer({
    id: "hist-river",
    type: "line",
    source: "hist",
    filter: ["all", isSketch, ["!=", ["get", "lineColor"], "yellow"]] as never,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": THEME.river, "line-width": THEME.riverWidth, "line-dasharray": THEME.riverDash, "line-opacity": 0.9 },
  });
  // 黄色的河：底下一条细的深色描边，让黄色压在米色纸面和州色上也看得清；
  // 两层的虚线按像素对齐（line-dasharray 以线宽为单位，所以要按各自线宽换算）
  const isYellowRiver = ["all", isSketch, ["==", ["get", "lineColor"], "yellow"]];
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
  for (const l of solidRivers()) map.addLayer(l);
  // 运河画在河上面：明代徐州到清口借黄河行船，两条线重合，运河细一些，底下的黄色还看得见。
  // 线太细，手指点不中，下面垫一条看不见的宽线专门接点击
  map.addLayer({
    id: "hist-canal-hit",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "kind"], "canal"],
    paint: { "line-opacity": 0, "line-width": 14 },
  });
  map.addLayer({
    id: "hist-canal",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "kind"], "canal"],
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: { "line-color": THEME.canal, "line-width": THEME.canalWidth, "line-dasharray": THEME.canalDash },
  });
  for (const l of wallRemains()) map.addLayer(l);
  // 选中的线（河、长城、州的外框）画在城的圆点和名字底下，红线不从城名上划过
  map.addLayer({
    id: "hist-selected-line",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "id"], ""],
    // 长城的小弯多，画细一点、拐角磨圆，不然缩小看是一串毛刺
    layout: { "line-join": ["case", ["==", ["get", "kind"], "wall"], "round", "miter"] },
    paint: { "line-color": THEME.selected, "line-width": ["case", ["==", ["get", "kind"], "wall"], 2.5, 4], "line-opacity": 0.9 },
  });
  // 山脉名、海名垫在所有的点和名字底下；选中的字变红
  addGroup(map, seat, "land-name", landName(false), ["all"]);
  addGroup(map, seat, "land-name", landName(true), ["sel"]);
  // 河名写在线旁边，不压河边的城。名字从最上面的层开始摆，这几层在城名、郡名、湖名底下，所以让它们先摆。
  // 河道、运河一直画，名字放大才写。缩小看时写在备好的地方（smallRiverSpots），再放大才顺着线写
  map.addLayer(smallRiverSpots());
  const alongLine = (id: string, minzoom: number, filter: unknown, color: unknown) => ({
    id,
    type: "symbol",
    source: "hist",
    minzoom,
    filter,
    layout: {
      "symbol-placement": "line",
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 13,
      // 离线 1.2 个字；两个字拉开 0.7 个字，拐弯超过 30° 的地方不写，字才不会叠在一起
      "text-offset": [0, -1.2],
      "text-letter-spacing": 0.7,
      "text-max-angle": 30,
      // 隔多少像素写一个：缩小时城挤，隔得密一些，多几个位置可选；放大后隔开，免得同一个名字一路重复
      "symbol-spacing": ["step", ["zoom"], 110, 7, 150, 8, 200],
    },
    paint: { "text-color": color, "text-halo-color": PAPER, "text-halo-width": 2 },
  });
  map.addLayer(alongLine("hist-river-label", SPOTS_UNTIL, isSketch, ["case", ["==", ["get", "lineColor"], "yellow"], RIVER_YELLOW_LABEL, THEME.riverLabel]) as never);
  map.addLayer(alongLine("hist-canal-label", Z.waterName, ["==", ["get", "kind"], "canal"], THEME.canalLabel) as never);
  for (const l of riverNames()) map.addLayer(l);
  // 山和湖的图标垫在城的圆点、方框底下
  for (const major of [false, true]) {
    const id = major ? "peak-major" : "peak";
    if (!map.hasImage(id)) map.addImage(id, peakIcon(major), { pixelRatio: 2 });
  }
  addGroup(map, seat, "land-icon", landIcon);
  // 没分主次的湖泽（196 年）的符号：传统舆图的「水波 + 芦苇」，图标代替圆点，范围仍只用底下的光晕示意。
  // 符号一直画、不挡别的名字（打开时许的名字曾被圃田泽的符号挤掉）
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
    },
  });
  // 圆点、方框不参与避让：给每一个配一个看不见的图标占住位置，河名就不会写到它们上面
  if (!map.hasImage("blank")) map.addImage("blank", { width: 1, height: 1, data: new Uint8Array(4) });
  const keepout = { type: "symbol", source: "hist", layout: { "icon-image": "blank", "icon-padding": 9, "icon-allow-overlap": true } };
  addGroup(map, seat, "jun-keepout", keepout);
  // 属州、县的点小，占的地方也小
  addGroup(map, seat, "hist-site-keepout", { ...keepout, layout: { ...keepout.layout, "icon-padding": 5 } }, LESSER);
  addGroup(map, seat, "hist-site-keepout", keepout, [...byRank.map((t) => t.key), "sel"]);
  const isDisputed = ["==", ["get", "precision"], "disputed"];
  /** 圆点的半径：放大到 9 级是 base。属州、县的另给三个数（3.5、6、9 级） */
  const siteR = (base: number, small = [1.6, 2.6, 4.2]) =>
    ["interpolate", ["linear"], ["zoom"], ...[[3.5, 0.45], [6, 0.8], [9, 1]].flatMap(([z, k], i) => [z, ["case", isLesser, small[i], base * k]])];
  // 郡国治所用方框（传统舆图里府州画方框），和县城的圆点分开
  if (!map.hasImage("jun-square")) map.addImage("jun-square", squareIcon(THEME.jun, PAPER), { pixelRatio: 2 });
  const square = {
    type: "symbol",
    source: "hist",
    layout: { "icon-image": "jun-square", "icon-size": ["interpolate", ["linear"], ["zoom"], 4.5, 0.55, 8, 0.95], "icon-allow-overlap": true },
  };
  const pass = {
    type: "circle",
    source: "hist",
    // 有争议的关隘（几个候选点）和有争议的城址画法一样
    paint: {
      "circle-radius": siteR(6.5),
      "circle-color": ["case", isDisputed, PAPER, PASS],
      "circle-stroke-color": ["case", isDisputed, DISPUTED, PAPER],
      "circle-stroke-width": 2,
    },
  };
  // 次要的关垫在城的下面：佛图关离重庆三公里多，画在上面会把重庆盖住
  addGroup(map, seat, "hist-pass", pass, LESSER);
  // 方框先画，圆点画在上面：挨得近时（如汉阳和武昌）露出都城、省治的圆点
  addGroup(map, seat, "jun-point", square);
  addGroup(map, seat, "hist-seat", square);
  addGroup(map, seat, "hist-site-approx", {
    type: "circle",
    source: "hist",
    paint: {
      "circle-radius": siteR(7),
      "circle-color": PAPER,
      "circle-stroke-color": ["case", isDisputed, DISPUTED, INK],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, ["case", isLesser, 1, 1.5], 8, ["case", isLesser, 1.5, 2.5]],
    },
  });
  addGroup(map, seat, "hist-site-exact", {
    type: "circle",
    source: "hist",
    paint: { "circle-radius": siteR(6.5), "circle-color": INK, "circle-stroke-color": PAPER, "circle-stroke-width": 2 },
  });
  addGroup(map, seat, "hist-pass", pass, [...byRank.map((t) => t.key), "sel"]);
  // 湖泽的名字和河名一起，放大才写；单独一层，才能从半级开始。写在符号的上下左右，不压符号
  map.addLayer({
    id: "lake-label",
    type: "symbol",
    source: "hist",
    minzoom: Z.waterName,
    filter: isLake as never,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, 11, 7, 14] as never,
      "text-letter-spacing": 0.1,
      "text-variable-anchor": ["top", "bottom", "left", "right"],
      "text-radial-offset": 1,
    },
    paint: { "text-color": THEME.lakeLabel, "text-halo-color": PAPER, "text-halo-width": 2 },
  });
  // 山、岛、湖的名字，和大河写在挑好的几处的名字：让城名先摆，比河名先摆
  for (const l of bigRiverNames()) map.addLayer(l);
  addGroup(map, seat, "land-label", landLabel(), ["p4", "p3", "p2", "p1"]);
  addGroup(map, seat, "land-label", landLabel(RING.name), ["sel"]);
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
      // 写在哪里见 applySelection
    },
    paint: { "text-color": FRONTIER, "text-halo-color": PAPER, "text-halo-width": 2.5 },
  });
  // 等级高的层在上面，名字先摆（都城、州治、郡国治所、县城关隘、其余地名），次要的地名最后摆，重叠时让位；
  // 次要地名那一层里先摆县城一档的。郡国的名字夹在中间：都城、州治的名字比它先摆（5 级时许、汉寿的名字曾被郡名挤掉），
  // 郡国治所和更低的城邑比它后摆，郡名总在方框下面，城名换到别的位置
  // 城名的字号：[放大级别, 都城, 别的]，属州、县再小 1.5。偏移以字号为单位，选中的名字离圆点多少像素要按它换算
  const nameSizes = [[4, 14, 11], [5, 15, 12], [9, 17, 15]];
  const byNameSize = (f: (size: number) => number) =>
    ["interpolate", ["linear"], ["zoom"], ...nameSizes.flatMap(([z, big, small]) => [z, ["case", isCapital, f(big), isLesser, f(small - 1.5), f(small)]])];
  const siteLabel = {
    type: "symbol",
    source: "hist",
    layout: {
      // 同一档里，画方框的城让都司的治所先摆（4.6 级时宣府的名字曾被旁边的保安挤掉），带 first 的比别的先摆（见 data.ts）
      "symbol-sort-key": ["case", ["has", "square"], 2.5, ["has", "first"], ["-", ["get", "rank"], 0.5], ["get", "rank"]],
      "text-field": ["get", "name"],
      "text-font": font,
      // 都城的名字大一号
      "text-size": byNameSize((size) => size),
      // 名字默认在点的下方；放不下时换到点的上方、两边或斜角（打开时许的名字要绕开豫州）
      "text-variable-anchor": ["top", "bottom", "right", "left", "top-right", "top-left", "bottom-right", "bottom-left"],
      "text-radial-offset": 0.7,
    },
    paint: {
      "text-color": ["case", isDisputed, DISPUTED, ["==", ["get", "kind"], "pass"], PASS, THEME.siteLabel],
      "text-halo-color": PAPER,
      "text-halo-width": 2,
    },
  };
  // 属州、县的名字最后摆，山、湖的名字都在它们前面
  addGroup(map, seat, "hist-site-label", siteLabel, LESSER, "lake-label");
  addGroup(map, seat, "hist-site-label", siteLabel, ["minor", "r4", "r3"]);
  const junLabel = (offset: number, more: object = {}) => ({
    type: "symbol",
    source: "hist",
    layout: { "text-field": ["get", "name"], "text-font": font, "text-size": JUN_NAME.size, "text-offset": [0, offset], "text-anchor": "top", ...more },
    paint: { "text-color": THEME.junLabel, "text-halo-color": PAPER, "text-halo-width": 1.5 },
  });
  // 和都城、州治同在一处的，写在哪里见 applySelection；比郡国治所的城名后摆，不挤掉它们
  addGroup(map, seat, "jun-label", junLabel(JUN_NAME.below), ["shared"]);
  addGroup(map, seat, "hist-site-label", siteLabel, ["r2"]);
  addGroup(map, seat, "jun-label", junLabel(JUN_NAME.below), ["all"]);
  const ringedSpots = junSpots(true);
  addGroup(map, seat, "jun-label", junLabel(JUN_NAME.ringed, { "text-variable-anchor-offset": ["case", ["has", "seat"], ["literal", ringedSpots], ["literal", ringedSpots.slice(0, 2)]] }), ["sel"]);
  addGroup(map, seat, "hist-site-label", siteLabel, ["r1", "r0"]);
  addGroup(map, seat, "capital-label", { ...siteLabel, maxzoom: FAR_UNTIL }, ["all"]);
  // 圆点、方框先占位，底下各层的名字就写不到它们上面；选中的那个名字在最上面，不受影响。
  // 占到离中心 4.5 像素：自己的名字最近也有约 5 像素，碰不到自己的占位
  const dodge = { ...keepout, layout: { ...keepout.layout, "icon-padding": 4 } };
  addGroup(map, seat, "hist-site-dodge", dodge, [...LESSER, ...byRank.map((t) => t.key)]);
  addGroup(map, seat, "land-dodge", { ...dodge, layout: { ...dodge.layout, "icon-padding": 5 } });
  // 山脉名的字垫在最底下，5 级上下会被城名盖住（「太行山」的「山」曾被「彰德」盖住），所以 4 到 6 级也占位，占到比字的半边小 1 像素。
  // 再缩小时不占：打开全国图时写出来的名字不变；再放大，字大了，空地方也多，城名碰不上几个
  const letters = ["interpolate", ["linear"], ["zoom"], 3, 5, 5, 8, 7, 13];
  addGroup(map, seat, "range-dodge", { ...dodge, minzoom: 4, maxzoom: 6, layout: { ...dodge.layout, "icon-padding": letters } });
  // 选中的圆点什么名字都不能压，包括 MAY_COVER_DOTS 的几层
  addGroup(map, seat, "hist-site-dodge", { ...dodge, layout: { ...dodge.layout, "icon-allow-overlap": false } }, ["sel"]);
  const ringed = { ...siteLabel, layout: { ...siteLabel.layout, "text-radial-offset": byNameSize((size) => RING.name / size) } };
  addGroup(map, seat, "hist-site-label", ringed, ["sel"]);
  addGroup(map, seat, "capital-label", { ...ringed, maxzoom: FAR_UNTIL }, ["sel"]);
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
  // 缩得很小时，都城的圆点也先占位，州名就不会压在上面（只有一些年代打开，见 applyVisibility）
  map.addLayer({ ...dodge, id: "capital-dodge", filter: isFarCapital, maxzoom: FAR_UNTIL } as never);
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
  // 选中的点：套一个红圈。画在名字底下，旁边的地名从圈上过，也看得清
  map.addLayer(
    {
      id: "hist-selected-point",
      type: "circle",
      source: "hist",
      filter: ["all", ["==", ["get", "id"], ""], ["==", ["geometry-type"], "Point"]],
      paint: { "circle-radius": RING.radius, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": THEME.selected, "circle-stroke-width": RING.width },
    },
    "lake-label",
  );
  // 测距
  map.addLayer({
    id: "measure-line",
    type: "line",
    source: "measure",
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": THEME.measure, "line-width": 2.5, "line-dasharray": [2, 1] },
  });
  map.addLayer({
    id: "measure-point",
    type: "circle",
    source: "measure",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 5, "circle-color": THEME.measure, "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
  });
}

/** 关掉「现代河湖」时仍保留的：海面和海名（水面图层里按 class 筛出海） */
const SEA_LAYERS = ["water", "water_name_point_label"];
const seaOnly = ["in", ["get", "class"], ["literal", ["ocean", "sea"]]];
const origFilters = new Map<string, unknown>();

/** 底图里现代的一层，按「图层」的开关画不画。海始终画，开关只管带不带河湖（filter）。不是现代的返回 null */
function modernLayer(layer: LayerSpecification, v: LayerVisibility): { on: boolean; filter?: unknown } | null {
  const g = modernGroupOf(layer);
  if (!g) return null;
  if (g !== "modern-water" || !SEA_LAYERS.includes(layer.id)) return { on: g === "modern-water" ? v.modernWater : v.modernBase };
  if (!origFilters.has(layer.id)) origFilters.set(layer.id, (layer as { filter?: unknown }).filter ?? null);
  const orig = origFilters.get(layer.id);
  return { on: true, filter: v.modernWater ? orig : orig ? ["all", orig, seaOnly] : seaOnly };
}

/**
 * 建地图以前，先按开关把现代的图层关好。不先关的话，底图会带着现代的城市、公路、国界画出来，
 * 等全部下载完（load）才藏掉，打开网页时闪一下。
 */
function presetModern(style: StyleSpecification, v: LayerVisibility) {
  for (const layer of style.layers) {
    const m = modernLayer(layer, v);
    if (!m) continue;
    layer.layout = { ...layer.layout, visibility: m.on ? "visible" : "none" } as never;
    if (m.filter) (layer as { filter?: unknown }).filter = m.filter;
  }
}

function applyVisibility(map: MLMap, v: LayerVisibility, namesAvoidDots: boolean) {
  for (const layer of map.getStyle().layers) {
    const m = modernLayer(layer, v);
    if (!m) continue;
    if (m.filter !== undefined) map.setFilter(layer.id, m.filter as never);
    map.setLayoutProperty(layer.id, "visibility", m.on ? "visible" : "none");
  }
  const show = (ids: string[], on: boolean) => {
    for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  };
  for (const [key, ids] of Object.entries(HIST_LAYERS)) show(ids, v[key as keyof LayerVisibility]);
  // 替河名占的位。打开现代底图时不占：不然圆点附近的今地名也会被挤掉，读者就没法对照古今了
  const keepout = v.histRivers && !v.modernBase;
  show(groupIds("hist-site-keepout"), keepout && v.histSites);
  show(groupIds("jun-keepout"), keepout && v.histJun);
  // 替城名占的位，打开现代底图时也不占
  const dodge = namesAvoidDots && v.histSites && !v.modernBase;
  show(groupIds("hist-site-dodge"), dodge);
  show(groupIds("land-dodge"), keepout);
  show(groupIds("range-dodge"), dodge && v.histRivers);
  for (const id of MAY_COVER_DOTS) map.setLayoutProperty(id, "text-overlap", dodge ? "cooperative" : undefined);
  // 圆点占掉了好些地方，就多备几处写名字，字也排紧一点（选中的那一层不变，名字写在红圈外面）。
  // 属州、县不多备：它们挨得近，名字挪远了，看着像旁边那个县的（昆山和太仓）
  const roomy = { "text-variable-anchor-offset": NAME_SPOTS, "text-line-height": 1, "text-padding": 1 };
  for (const id of [...["hist-site-label", "capital-label"].flatMap(tierIds), "jun-label-all"].filter((id) => !LESSER.some((k) => id.endsWith(k))))
    for (const [k, value] of Object.entries(roomy)) map.setLayoutProperty(id, k as never, (namesAvoidDots ? value : undefined) as never);
  for (const id of tierIds("land-label")) map.setLayoutProperty(id, "text-variable-anchor-offset", landSpots(0, namesAvoidDots) as never);
  // 五岳的图标占的位，城名也要避开；山名比河名先摆。没有打开 namesAvoidDots 的年代（196 年）都往后排，免得动了别的名字：
  // 图标占的位只挡河名；山名等圆点、顺着线写的河名都摆好了再写，写不下的，放大了再写。缩小看时的河名备的地方多，比山名还后摆
  const move = (ids: string[], before: string) => ids.forEach((id) => map.moveLayer(id, before));
  move(groupIds("land-dodge"), namesAvoidDots ? "hist-site-dodge-sel" : "jun-keepout-all");
  move(tierIds("land-label"), namesAvoidDots ? "land-label-sel" : "hist-river-label");
  // 刚打开网页时，196 年的都城挤在又大又密的州名底下，名字没处写：都城的名字先摆，州名碰上了就挪开一点。4 级起照旧。
  // 1582 年的都城本来就写得出来，不挪
  const zhouYields = !namesAvoidDots;
  move(["capital-label-all"], zhouYields ? "capital-dodge" : "hist-site-dodge-r4");
  move(["capital-label-sel"], zhouYields ? "capital-dodge" : "zhou-label");
  show(["capital-dodge"], zhouYields && v.histSites);
  map.setLayoutProperty("zhou-label", "text-variable-anchor-offset", (zhouYields ? ["step", ["zoom"], ["literal", ZHOU_SPOTS], 4, ["literal", ["center", [0, 0]]]] : undefined) as never);
}

function applySelection(map: MLMap, id: string | null) {
  // 选中的城邑、郡国治所由 -sel 层画，不管放大到哪一级；分档的层不画它
  for (const [g, { tiers }] of Object.entries(GROUPS)) {
    for (const t of tiers) if (map.getLayer(`${g}-${t.key}`)) map.setFilter(`${g}-${t.key}`, tierFilter(g, t, id));
    if (map.getLayer(`${g}-sel`)) map.setFilter(`${g}-sel`, selFilter(g, id));
  }
  map.setFilter("hist-selected-line", ["all", ["==", ["get", "id"], id ?? ""], ["!", ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]]]]);
  map.setFilter("hist-selected-point", ["all", ["==", ["get", "id"], id ?? ""], ["!", ["in", ["get", "kind"], ["literal", WORDS_ONLY]]], ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]]]);
  // 和都城、州治同在一处的郡国：选中的是那座城时，郡名也让到红圈外面
  map.setLayoutProperty("jun-label-shared", "text-variable-anchor-offset", ["case", ["==", ["get", "seat"], id ?? ""], ["literal", junSpots(true)], ["literal", junSpots(false)]] as never);
  // 湖泽、旗帜没有单独画选中的那一层：选中时，名字从平时的地方让到红圈外面
  const either = (ringed: unknown, usual: unknown) => ["case", ["==", ["get", "id"], id ?? ""], ringed, usual];
  map.setLayoutProperty("lake-label", "text-radial-offset", ["interpolate", ["linear"], ["zoom"], 3, either(RING.name / 11, 1), 7, either(RING.name / 14, 1)] as never);
  const flagName = (size: number, above: number) => {
    const at = (over?: number) => either(["literal", flagSpots(RING.name / size, over)], ["literal", flagSpots(0.6, over)]);
    return ["case", ["has", "above"], at(above), at()];
  };
  map.setLayoutProperty("frontier-label", "text-variable-anchor-offset", ["interpolate", ["linear"], ["zoom"], 3, flagName(14, 2), 7, flagName(20, 1.85)] as never);
}

function updateMeasure(map: MLMap, pts: [number, number][]) {
  const features: GeoJSON.Feature[] = pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
  if (pts.length === 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
  (map.getSource("measure") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
}

/**
 * 手机上详情卡从底部弹出，盖住地图的下半边：盖住多高（像素）。多高随内容和屏幕变，要等卡片画好了量。
 * 电脑上卡片在右边，是 0。
 */
export function coverBelow(map: MLMap, card: HTMLElement | null): number {
  const m = map.getContainer().getBoundingClientRect();
  const c = card?.getBoundingClientRect();
  return c && c.width > m.width - 1 ? m.bottom - c.top : 0;
}

/** 电脑上的详情卡在右边，占这么宽（像素） */
const CARD = 380;
/** 四边让出详情卡占的地方：地图把剩下那一块的正中当作自己的中心，之后倾斜、转动也绕着它 */
const clearOfCard = (cover: number) => ({ top: 0, bottom: cover, left: 0, right: cover ? 0 : CARD });

/**
 * 去一个地方，放在看得见的那一块地图的正中。cover 见 coverBelow；keepZoom：点的放大级别不变；
 * zoom：海、岛、山脉停在哪一级（见 config.ts 的 viewZoom），不写就飞到近处
 */
export function flyToGeometry(map: MLMap, g: Geometry, cover: number, keepZoom = false, zoom?: number) {
  if (g.type === "Point") {
    const to = keepZoom ? map.getZoom() : (zoom ?? Math.max(map.getZoom(), 8.5));
    map.flyTo({ center: g.coordinates as LngLatLike, zoom: to, essential: true, padding: clearOfCard(cover) });
    return;
  }
  const b = new maplibregl.LngLatBounds();
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") b.extend(c as [number, number]);
    else if (Array.isArray(c)) c.forEach(walk);
  };
  walk((g as { coordinates: unknown }).coordinates);
  // 手机上只露出一条，四周少留一点；几个候选点的，要放得下红圈和写在下面的名字
  const edge = Math.min(g.type === "MultiPoint" ? BELOW : 24, (map.getContainer().clientHeight - cover) / 6);
  // 上一次给详情卡让出的地方，地图库会再加一遍，地方就显得太小（手机上放不下，干脆不动了）。手机上整个换掉（absolutePadding）；
  // 电脑上先减掉，不换：换了，地图的中心就不在画面正中，发出去的链接会偏
  const had = map.getPadding();
  map.fitBounds(b, {
    ...(cover
      ? { padding: { top: edge, bottom: cover + edge, left: edge, right: edge }, absolutePadding: true }
      : { padding: { top: 90 - (had.top ?? 0), bottom: 60 - (had.bottom ?? 0), left: 250 - (had.left ?? 0), right: CARD + 40 - (had.right ?? 0) }, absolutePadding: false }),
    maxZoom: zoom ?? 9.5,
    pitch: map.getPitch(),
  });
}

/** 在地图上点选的不飞过去。弹出来的详情卡（手机上在底部，电脑上在右边）会盖住它，才把它挪到还看得见的那一块的正中；看得见的不动 */
export function uncover(map: MLMap, at: LngLatLike, cover: number) {
  const { x, y } = map.project(at), { clientWidth: w, clientHeight: h } = map.getContainer();
  // 卡片离画面右边 12 像素，红圈半径 17 像素，圈要露全
  if (cover ? y > h - cover - BELOW : x > w - CARD - 30) map.easeTo({ center: at, padding: clearOfCard(cover) });
}

/** 画湖泽图标：淡蓝底、三道水波、两丛芦苇（2 倍像素） */
function marshIcon(): ImageData {
  const w = 56, h = 40;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const { paper, ink, water, reed } = THEME.marsh;
  g.fillStyle = paper;
  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(w / 2, h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = water;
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
  g.strokeStyle = reed;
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

/** 画周边政权的旗帜：旗杆 + 燕尾旗（2 倍像素，逻辑尺寸 20×26），颜色取风格里的 frontier、frontierFlag */
function bannerIcon(): ImageData {
  const { frontier: FRONTIER, frontierFlag: FRONTIER_FLAG } = THEME;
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
  g.strokeStyle = THEME.bannerEdge;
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
function wavesIcon(): ImageData {
  const w = 48, h = 24;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = THEME.base.water;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = THEME.seaWaves;
  g.lineWidth = 1.2;
  for (const [x, y] of [[12, 14], [36, 14], [0, 26], [24, 26], [48, 26]]) {
    g.beginPath();
    g.arc(x, y, 10, Math.PI * 1.15, Math.PI * 1.85);
    g.stroke();
  }
  return g.getImageData(0, 0, w, h);
}
