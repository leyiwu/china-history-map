import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import distance from "@turf/distance";
import { MapView, flyToGeometry, type LayerVisibility, type ViewState } from "./MapView";
import { DetailCard } from "./DetailCard";
import { About } from "./About";
import { elevationAt } from "./elevation";
import { buildSearch, loadDataset, nameAt, placeAt, snapshotFeatures, stateAt, type SearchHit } from "./data";
import { INITIAL_VIEW, PRECISION_LABEL, SNAPSHOT } from "./config";
import type { Dataset, Entity, Source } from "./types";

// ---- URL 状态：?y=196&sel=xiapi&c=lng,lat,zoom,pitch,bearing ----
function readUrl(): { sel: string | null; view: ViewState } {
  const q = new URLSearchParams(location.search);
  const c = q.get("c")?.split(",").map(Number);
  const view =
    c && c.length === 5 && c.every(Number.isFinite)
      ? { center: [c[0], c[1]] as [number, number], zoom: c[2], pitch: c[3], bearing: c[4] }
      : INITIAL_VIEW;
  return { sel: q.get("sel"), view };
}
function writeUrl(sel: string | null, v: ViewState | null) {
  const q = new URLSearchParams(location.search);
  q.set("y", String(SNAPSHOT.year));
  if (sel) q.set("sel", sel);
  else q.delete("sel");
  if (v) q.set("c", [v.center[0].toFixed(4), v.center[1].toFixed(4), v.zoom.toFixed(2), v.pitch.toFixed(0), v.bearing.toFixed(0)].join(","));
  history.replaceState(null, "", `?${q.toString().replace(/%2C/g, ",")}`);
}

const DEFAULT_VIS: LayerVisibility = { modernBase: false, modernWater: false, histSites: true, histZhou: true, histJun: true, histRivers: true, histFrontier: true };
const NARROW = window.innerWidth < 720;

export default function App() {
  const initial = useRef(readUrl()).current;
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initial.sel);
  const [visibility, setVisibility] = useState(DEFAULT_VIS);
  const [exaggeration, setExaggeration] = useState(1.5);
  const [measuring, setMeasuring] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [measureLabels, setMeasureLabels] = useState<(string | undefined)[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [elevation, setElevation] = useState<number | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [panelOpen, setPanelOpen] = useState(!NARROW);
  const [aboutOpen, setAboutOpen] = useState(false);
  const viewRef = useRef<ViewState>(initial.view);

  useEffect(() => {
    loadDataset().then(setData).catch((e) => setError(String(e)));
  }, []);

  const byId = useMemo(() => new Map<string, Entity>((data?.entities ?? []).map((e) => [e.id, e])), [data]);
  const sources = useMemo(() => new Map<string, Source>((data?.sources ?? []).map((s) => [s.id, s])), [data]);
  const features = useMemo(() => snapshotFeatures(data?.entities ?? [], SNAPSHOT.year), [data]);
  const search = useMemo(() => (data ? buildSearch(data.entities, SNAPSHOT.year) : null), [data]);
  const selected = selectedId ? byId.get(selectedId) ?? null : null;

  useEffect(() => setHits(search && query ? search(query) : []), [query, search]);

  const select = useCallback(
    (id: string | null, fly = true) => {
      setSelectedId(id);
      writeUrl(id, viewRef.current);
      const e = id ? byId.get(id) : null;
      const s = e ? placeAt(e, SNAPSHOT.year) : null;
      if (fly && map && s) flyToGeometry(map, s.geometry);
      if (id && NARROW) setPanelOpen(false);
    },
    [byId, map],
  );

  // 从 URL 打开时，地图就绪后飞到选中的地点
  const flewInitial = useRef(false);
  useEffect(() => {
    if (!map || !data || flewInitial.current) return;
    flewInitial.current = true;
    if (initial.sel && !new URLSearchParams(location.search).get("c")) select(initial.sel);
  }, [map, data, initial.sel, select]);

  // 海拔：直接读这个点的地形瓦片（与地图视角、地形夸张无关）
  useEffect(() => {
    setElevation(null);
    if (!selected) return;
    const s = placeAt(selected, SNAPSHOT.year);
    if (!s || s.geometry.type !== "Point") return;
    const [lng, lat] = s.geometry.coordinates as [number, number];
    let alive = true;
    elevationAt(lng, lat)
      .then((h) => alive && setElevation(h))
      .catch(() => alive && setElevation(NaN));
    return () => {
      alive = false;
    };
  }, [selected]);

  const onViewChange = useCallback(
    (v: ViewState) => {
      viewRef.current = v;
      writeUrl(selectedId, v);
    },
    [selectedId],
  );

  const onMeasureClick = useCallback((p: [number, number], label?: string) => {
    setMeasurePoints((pts) => (pts.length >= 2 ? [p] : [...pts, p]));
    setMeasureLabels((ls) => (ls.length >= 2 ? [label] : [...ls, label]));
  }, []);

  const km = measurePoints.length === 2 ? distance(measurePoints[0], measurePoints[1], { units: "kilometers" }) : null;
  const toggleVis = (k: keyof LayerVisibility) => setVisibility((v) => ({ ...v, [k]: !v[k] }));

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">舆图</div>
        <div className="search">
          <input
            value={query}
            placeholder="搜古地名或今地名：小沛、下邳、南京…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits[0]) {
                select(hits[0].entityId);
                setQuery("");
              }
              if (e.key === "Escape") setQuery("");
            }}
          />
          {hits.length > 0 && (
            <ul className="hits">
              {hits.map((h) => (
                <li key={h.entityId + h.label}>
                  <button
                    onClick={() => {
                      select(h.entityId);
                      setQuery("");
                    }}
                  >
                    <span className="hit-name">{h.label}</span>
                    <span className="hit-sub">{h.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query && hits.length === 0 && search && (
            <div className="hits empty">
              没有找到「{query}」。目前收录了东汉十三州、105 个郡国和《三国演义》常见地名；缺的地方欢迎在 GitHub 上提出。
            </div>
          )}
        </div>
        <div className="year" title={SNAPSHOT.note}>
          <span className="year-label">{SNAPSHOT.label}</span>
          <span className="year-note">{SNAPSHOT.note}</span>
        </div>
        <div className="top-actions">
          <button onClick={() => setPanelOpen((o) => !o)} className={panelOpen ? "active" : ""}>
            图层
          </button>
          <button onClick={() => setAboutOpen(true)}>关于</button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      <MapView
        initialView={initial.view}
        features={features}
        selectedId={selectedId}
        visibility={visibility}
        exaggeration={exaggeration}
        measuring={measuring}
        measurePoints={measurePoints}
        onSelect={(id) => select(id, false)}
        onMeasureClick={onMeasureClick}
        onViewChange={onViewChange}
        onMapReady={setMap}
      />

      <div className={`panel${panelOpen ? "" : " hidden"}`}>
        <h3>图层</h3>
        <label><input type="checkbox" checked={visibility.modernBase} onChange={() => toggleVis("modernBase")} /> 现代底图</label>
        <label><input type="checkbox" checked={visibility.modernWater} onChange={() => toggleVis("modernWater")} /> 现代河湖（海始终显示）</label>
        <label><input type="checkbox" checked={visibility.histZhou} onChange={() => toggleVis("histZhou")} /> 十三州（约略范围）</label>
        <label><input type="checkbox" checked={visibility.histJun} onChange={() => toggleVis("histJun")} /> 郡国治所</label>
        <label><input type="checkbox" checked={visibility.histSites} onChange={() => toggleVis("histSites")} /> 城邑、关隘、战场</label>
        <label><input type="checkbox" checked={visibility.histFrontier} onChange={() => toggleVis("histFrontier")} /> 周边政权与民族</label>
        <label><input type="checkbox" checked={visibility.histRivers} onChange={() => toggleVis("histRivers")} /> 东汉河道与湖泽（推定）</label>
        <h3>地形</h3>
        <label className="range">
          夸张 {exaggeration.toFixed(1)}×
          <input type="range" min={1} max={3} step={0.1} value={exaggeration} onChange={(e) => setExaggeration(Number(e.target.value))} />
        </label>
        <button onClick={() => map?.easeTo({ pitch: 0, bearing: 0, duration: 800 })}>切回俯视</button>
        <button onClick={() => map?.easeTo({ pitch: 55, duration: 800 })}>倾斜 3D</button>
        <h3>测距</h3>
        <button
          className={measuring ? "active" : ""}
          onClick={() => {
            setMeasuring((m) => !m);
            setMeasurePoints([]);
            setMeasureLabels([]);
          }}
        >
          {measuring ? "结束测距" : "开始测距"}
        </button>
        {measuring && measurePoints.length < 2 && (
          <div className="hint">在地图上点{measurePoints.length === 0 ? "起点" : "终点"}（点在城址附近会自动对准城址）</div>
        )}
        {km !== null && (
          <div className="measure-result">
            <div>{measureLabels.map((l) => l ?? "地图上的点").join(" → ")}</div>
            <strong>{km.toFixed(1)} 公里</strong>
            <div className="hint">直线距离（两点间的大圆距离），不是实际行程。</div>
          </div>
        )}
        <h3>图例</h3>
        <ul className="legend">
          <li><span className="sw sw-exact" />{PRECISION_LABEL.exact.short}</li>
          <li><span className="sw sw-approx" />{PRECISION_LABEL.approx.short} / {PRECISION_LABEL.area.short}</li>
          <li><span className="sw sw-disputed" />{PRECISION_LABEL.disputed.short}（几个候选点）</li>
          <li><span className="sw sw-pass" />关隘</li>
          <li><span className="sw sw-jun" />郡国治所</li>
          <li><span className="sw sw-frontier" />周边政权与民族（只知大致中心）</li>
          <li><span className="sw sw-area" />州（推算的约略范围）</li>
          <li><span className="sw sw-river" />河道（推定示意）</li>
          {(data?.entities ?? []).filter((e) => e.lineColor && stateAt(e, SNAPSHOT.year)).map((e) => (
            <li key={e.id}><span className={`sw sw-river sw-river-${e.lineColor}`} />{nameAt(e, SNAPSHOT.year).name}（推定示意）</li>
          ))}
          <li><span className="sw sw-lake" />湖泽（只标位置）</li>
        </ul>
      </div>

      {aboutOpen && <About onClose={() => setAboutOpen(false)} />}

      {selected && (
        <DetailCard
          entity={selected}
          byId={byId}
          sources={sources}
          elevation={elevation}
          onSelect={(id) => select(id)}
          onClose={() => select(null, false)}
        />
      )}
    </div>
  );
}
