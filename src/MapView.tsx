import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, LngLatLike, Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Geometry } from "geojson";
import { buildStyle, modernGroupOf } from "./mapStyle";
import { CHGIS_CITATION } from "./config";

export type LayerVisibility = {
  modernBase: boolean;
  modernWater: boolean;
  histSites: boolean;
  histAdmin: boolean;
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

const INK = "#7a2e12";
const HIST_LAYERS = {
  histAdmin: ["hist-admin-fill", "hist-admin-line", "hist-admin-line-area", "hist-area-point", "hist-admin-label"],
  histRivers: ["hist-river", "hist-river-label"],
  histSites: ["hist-site-exact", "hist-site-approx", "hist-site-label"],
};
const CLICKABLE = ["hist-site-exact", "hist-site-approx", "hist-area-point", "hist-river", "hist-admin-fill"];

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
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
      map.addControl(
        new maplibregl.AttributionControl({
          compact: true,
          customAttribution: [`历史数据部分引自 CHGIS：${CHGIS_CITATION}`, "史料：《后汉书》《三国志》《水经注》（维基文库）"],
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
            { layers: ["hist-site-exact", "hist-site-approx"].filter((l) => map.getLayer(l)) },
          );
          const site = near.find((f) => f.geometry.type === "Point");
          if (site && site.geometry.type === "Point") p.onMeasureClick(site.geometry.coordinates as [number, number], String(site.properties?.name));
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

function addHistoricalLayers(map: MLMap, data: FeatureCollection<Geometry>) {
  map.addSource("hist", { type: "geojson", data, promoteId: "id" });
  map.addSource("measure", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const isPoly = ["==", ["geometry-type"], "Polygon"] as const;
  const isMultiPoly = ["==", ["geometry-type"], "MultiPolygon"] as const;
  const polyFilter = ["all", ["==", ["get", "kind"], "admin"], ["any", isPoly, isMultiPoly]];
  map.addLayer({
    id: "hist-admin-fill",
    type: "fill",
    source: "hist",
    filter: polyFilter as never,
    paint: {
      "fill-color": ["case", ["==", ["get", "rank"], 1], "#a0522d", "#c08040"],
      "fill-opacity": ["case", ["==", ["get", "rank"], 1], 0.05, 0.1],
    },
  });
  map.addLayer({
    id: "hist-admin-line",
    type: "line",
    source: "hist",
    filter: ["all", polyFilter, ["!=", ["get", "precision"], "area"]] as never,
    paint: { "line-color": "#9c5b2e", "line-width": 1.4, "line-opacity": 0.8 },
  });
  // 只知区域（州的合并范围等）：虚线
  map.addLayer({
    id: "hist-admin-line-area",
    type: "line",
    source: "hist",
    filter: ["all", polyFilter, ["==", ["get", "precision"], "area"]] as never,
    paint: { "line-color": "#8b3a1a", "line-width": 3, "line-dasharray": [2.5, 1.5], "line-opacity": 0.9 },
  });
  // 没有多边形、只知道大致区域的辖区：半透明大圆
  map.addLayer({
    id: "hist-area-point",
    type: "circle",
    source: "hist",
    filter: ["==", ["get", "areaPoint"], true],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 14, 8, 38, 10, 80],
      "circle-color": "#c08040",
      "circle-opacity": 0.12,
      "circle-stroke-color": "#9c5b2e",
      "circle-stroke-width": 1.5,
      "circle-stroke-opacity": 0.7,
      "circle-pitch-alignment": "map",
    },
  });
  map.addLayer({
    id: "hist-river",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "kind"], "river"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#3f7482", "line-width": 3, "line-dasharray": [1.5, 1.2], "line-opacity": 0.85 },
  });
  map.addLayer({
    id: "hist-site-approx",
    type: "circle",
    source: "hist",
    filter: ["all", ["==", ["get", "kind"], "site"], ["!=", ["get", "precision"], "exact"]],
    paint: { "circle-radius": 7, "circle-color": "#f6efdf", "circle-stroke-color": INK, "circle-stroke-width": 2.5 },
  });
  map.addLayer({
    id: "hist-site-exact",
    type: "circle",
    source: "hist",
    filter: ["all", ["==", ["get", "kind"], "site"], ["==", ["get", "precision"], "exact"]],
    paint: { "circle-radius": 6.5, "circle-color": INK, "circle-stroke-color": "#f6efdf", "circle-stroke-width": 2 },
  });
  const label = (id: string, filter: unknown, size: number, color: string, offset: [number, number]) =>
    map.addLayer({
      id,
      type: "symbol",
      source: "hist",
      filter: filter as never,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": size,
        "text-offset": offset,
        "text-anchor": "top",
        "text-allow-overlap": false,
      },
      paint: { "text-color": color, "text-halo-color": "#f6efdf", "text-halo-width": 2 },
    });
  label("hist-site-label", ["==", ["get", "kind"], "site"], 15, INK, [0, 0.9]);
  label("hist-admin-label", ["==", ["get", "kind"], "admin"], 13, "#8b4a22", [0, 0]);
  map.addLayer({
    id: "hist-river-label",
    type: "symbol",
    source: "hist",
    filter: ["==", ["get", "kind"], "river"],
    layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 13 },
    paint: { "text-color": "#2f5c68", "text-halo-color": "#f6efdf", "text-halo-width": 2 },
  });
  // 选中高亮
  map.addLayer({
    id: "hist-selected-line",
    type: "line",
    source: "hist",
    filter: ["==", ["get", "id"], ""],
    paint: { "line-color": "#d9480f", "line-width": 4, "line-opacity": 0.9 },
  });
  map.addLayer({
    id: "hist-selected-point",
    type: "circle",
    source: "hist",
    filter: ["all", ["==", ["get", "id"], ""], ["==", ["geometry-type"], "Point"]],
    paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#d9480f", "circle-stroke-width": 3 },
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

function applyVisibility(map: MLMap, v: LayerVisibility) {
  for (const layer of map.getStyle().layers) {
    const g = modernGroupOf(layer);
    if (!g) continue;
    const on = g === "modern-water" ? v.modernWater : v.modernBase;
    map.setLayoutProperty(layer.id, "visibility", on ? "visible" : "none");
  }
  for (const [key, ids] of Object.entries(HIST_LAYERS)) {
    const on = v[key as keyof LayerVisibility];
    for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  }
}

function applySelection(map: MLMap, id: string | null) {
  map.setFilter("hist-selected-line", ["all", ["==", ["get", "id"], id ?? ""], ["!=", ["geometry-type"], "Point"]]);
  map.setFilter("hist-selected-point", ["all", ["==", ["get", "id"], id ?? ""], ["==", ["geometry-type"], "Point"]]);
}

function updateMeasure(map: MLMap, pts: [number, number][]) {
  const features: GeoJSON.Feature[] = pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
  if (pts.length === 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
  (map.getSource("measure") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
}

export function flyToGeometry(map: MLMap, g: Geometry) {
  if (g.type === "Point") {
    map.flyTo({ center: g.coordinates as LngLatLike, zoom: Math.max(map.getZoom(), 9.2), essential: true });
    return;
  }
  const b = new maplibregl.LngLatBounds();
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") b.extend(c as [number, number]);
    else if (Array.isArray(c)) c.forEach(walk);
  };
  walk((g as { coordinates: unknown }).coordinates);
  map.fitBounds(b, { padding: { top: 90, bottom: 60, left: 60, right: 420 }, maxZoom: 9.5, pitch: map.getPitch() });
}
