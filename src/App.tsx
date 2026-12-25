import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Map as MLMap } from "maplibre-gl";
import distance from "@turf/distance";
import { MapView, coverBelow, flyToGeometry, uncover, type LayerVisibility, type ViewState } from "./MapView";
import { DetailCard } from "./DetailCard";
import type { CardSize } from "./useSheet";
import { useDoubleTap } from "./useDoubleTap";
import { withMixed } from "./mixedSearch";
import { About } from "./About";
import { elevationAt } from "./elevation";
import { PeriodPicker } from "./PeriodPicker";
import { existsAt, formatYear, lazySearch, nameAt, periodData, placeAt, prominenceAt, snapshotFeatures, stateAt, type SearchHit } from "./data";
import { useEraData } from "./useEraData";
import { CHGIS_CITATION, INITIAL_VIEW, PRECISION_LABEL, REPO_URL, viewZoom } from "./config";
import { PERIODS, periodFor, periodLabel, type Period } from "./periods";
import type { Entity, Source } from "./types";
import { THEMES, chooseTheme, themeId, type MapTheme, type ThemeId } from "./theme";

// ---- URL 状态：?y=196&sel=xiapi&c=lng,lat,zoom,pitch,bearing ----
// y 是年代：没有 y 的（以前分享出去的链接都没有）进默认年代，配置里没有的年份进最近的年代（见 periods.ts 的 periodFor）
function readUrl(): { y: number | null; sel: string | null; view: ViewState } {
  const q = new URLSearchParams(location.search);
  const c = q.get("c")?.split(",").map(Number);
  const view =
    c && c.length === 5 && c.every(Number.isFinite)
      ? { center: [c[0], c[1]] as [number, number], zoom: c[2], pitch: c[3], bearing: c[4] }
      : INITIAL_VIEW;
  const y = q.get("y")?.trim();
  return { y: y ? Number(y) : null, sel: q.get("sel"), view };
}
function writeUrl(sel: string | null, v: ViewState | null, year: number) {
  const q = new URLSearchParams(location.search);
  q.set("y", String(year));
  if (sel) q.set("sel", sel);
  else q.delete("sel");
  if (v) q.set("c", [v.center[0].toFixed(4), v.center[1].toFixed(4), v.zoom.toFixed(2), v.pitch.toFixed(0), v.bearing.toFixed(0)].join(","));
  history.replaceState(null, "", `?${q.toString().replace(/%2C/g, ",")}`);
}

/** 打开「新增地名」表单，地名先填好（.github/ISSUE_TEMPLATE/new-place.yml，name 是地名那一格的编号） */
const newPlaceUrl = (name: string) =>
  `${REPO_URL}/issues/new?${new URLSearchParams({ template: "new-place.yml", title: `[新增] ${name}`, name })}`;

// 周边政权与民族一打开画不画，看年代（periods.ts 的 flagsShown）；在「图层」里点过以后，换年代也照点过的来
type Layers = Omit<LayerVisibility, "histFrontier"> & { histFrontier?: boolean };
const DEFAULT_LAYERS: Layers = { modernBase: false, modernWater: false, histSites: true, histZhou: true, histJun: true, histRivers: true, histWall: true };
/** 手机，竖着拿、横着拿都算：图例先收着，选中一个地方就收起图层、图例，不挡着它 */
const NARROW = window.innerWidth < 720 || matchMedia("(max-height: 480px) and (pointer: coarse)").matches;

/** 放大镜图标 */
const SearchIcon = () => (
  <svg className="search-icon" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <path d="M12.8 12.8 17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/** 风格按钮上的小图：左边陆地，右边海 */
const Swatch = ({ t }: { t: MapTheme }) => (
  <svg viewBox="0 0 60 34" aria-hidden="true">
    <rect width="60" height="34" fill={t.base.background} />
    <path d="M0 0H27L21 34H0Z" fill={t.zhouFill.colors[1]} opacity={t.zhouFill.opacity[0] * 1.5} />
    <path d="M27 0H60V34H21Z" fill={t.zhouFill.colors[0]} opacity={t.zhouFill.opacity[0] * 1.5} />
    <path d="M2 22Q6 15 8 13 11 16 15 22ZM9 25Q14 14 17 10 20 14 25 25Z" fill={t.mountain.fill} stroke={t.mountain.ink} strokeWidth="0.9" strokeLinejoin="round" />
    <path d="M60 3Q45 7 48 17T39 34H60Z" fill={t.base.water} stroke={t.coast.color} />
    <path d="M27 0L21 34" stroke={t.zhouBorder.color} strokeWidth="1.2" strokeDasharray="5 1.6 1 1.6" />
    <rect x="33" y="11" width="5" height="5" fill={t.paper} stroke={t.jun} strokeWidth="1.4" />
    <path d="M0 30Q18 26 28 29T43 27" fill="none" stroke={t.river} strokeWidth="1.3" />
  </svg>
);

export default function App() {
  const initial = useRef(readUrl()).current;
  const [period, setPeriod] = useState(() => periodFor(initial.y));
  const year = period.year;
  const { parts, failed, load, data } = useEraData(period);
  const [selectedId, setSelectedId] = useState<string | null>(initial.sel);
  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const visibility = useMemo<LayerVisibility>(() => ({ histFrontier: !!period.flagsShown, ...layers }), [layers, period]);
  const [exaggeration, setExaggeration] = useState(1.5);
  const [theme, setTheme] = useState(themeId);
  const { ground, regime } = THEMES[theme];
  const [measuring, setMeasuring] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [measureLabels, setMeasureLabels] = useState<(string | undefined)[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  /** hits 是搜哪几个字得来的 */
  const [asked, setAsked] = useState("");
  /** 点了别处，列表收起来了；再点进搜索框、接着打字又出来 */
  const [listShut, setListShut] = useState(false);
  const searchBox = useRef<HTMLDivElement>(null);
  /** 输入法里正在拼的字也会进搜索框，如「太hua」 */
  const [spelling, setSpelling] = useState(false);
  const [elevation, setElevation] = useState<number | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  /** 自己的数据到了（或者没下载下来）才建地图：一建地图就会去下底图和地形，慢网上会和自己的数据抢。建了就一直留着 */
  const [begun, setBegun] = useState(false);
  // 电脑上默认显示图例、收起图层；手机上都收起（从菜单打开，在底部弹出）
  const [panelOpen, setPanelOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(!NARROW);
  const [aboutOpen, setAboutOpen] = useState(false);
  // 手机上弹出键盘，网页的高度不变，只是下半截被盖住。看得见的有多高，记在 --seen 里：搜索结果不伸到键盘底下（styles.css 的 .hits）
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const note = () => document.documentElement.style.setProperty("--seen", `${Math.round(seen.height)}px`);
    note();
    seen.addEventListener("resize", note);
    return () => seen.removeEventListener("resize", note);
  }, []);
  // iPhone 从竖着转成横着，Safari 会把整页往上推一截，顶栏看不见，底下空着，再也不退回来（真手机上量到 110 像素）。
  // 这一页本来就不滚动，推走了就放回去。转的动画没完时放不回去，所以转完再看几次；双指放大了整页的，不动它
  useEffect(() => {
    let timers: number[] = [];
    const back = () => {
      if ((window.scrollX || window.scrollY) && (window.visualViewport?.scale ?? 1) < 1.01) window.scrollTo(0, 0);
    };
    const turned = () => {
      timers.forEach(clearTimeout);
      timers = [300, 800, 1500].map((ms) => window.setTimeout(back, ms));
    };
    window.addEventListener("scroll", back);
    window.addEventListener("resize", turned);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("scroll", back);
      window.removeEventListener("resize", turned);
    };
  }, []);
  const viewRef = useRef<ViewState>(initial.view);

  useEffect(() => {
    // 网址里的年份配置里没有的，进了最近的年代：网址也改成那个年代
    if (initial.y !== null && initial.y !== period.year) writeUrl(initial.sel, null, period.year);
  }, []);

  // 图上画的、图例列的只用这个年代自己的那一份：别的年代在后台到了，图不用重画。
  // 本站生成的范围和界线也只用这个年代自己的（periods.ts 的 generated）
  const own = parts.get(period);
  const view = useMemo(() => (own ? periodData(own, period) : null), [own, period]);
  if (!begun && (own || failed.includes(period))) setBegun(true);
  // 选中的地方、详情卡里的关系可能在别的年代，要查已经到了的全部
  const byId = useMemo(() => new Map<string, Entity>((data ? periodData(data, period).entities : []).map((e) => [e.id, e])), [data, period]);
  const sources = useMemo(() => new Map<string, Source>((data?.sources ?? []).map((s) => [s.id, s])), [data]);
  const selected = selectedId ? byId.get(selectedId) ?? null : null;
  /** 选中的地方不在这个年代的那一份里（这一年还没有，或者已经没有了）：平时不画，选中时添上，好圈出它的位置 */
  const guest = selected && view && !view.entities.some((e) => e.id === selected.id) ? selected : null;
  const features = useMemo(
    () => snapshotFeatures([...(view?.entities ?? []), ...(guest ? [guest] : [])], period, view?.borders),
    [view, period, guest],
  );
  /** 照今天的河道画成实线的河，图例里也画实线 */
  const solid = period.solidRivers ? " sw-solid" : "";
  /** 这一年地图上有没有画某一类东西（图例只列有的） */
  const drawn = (f: (e: Entity) => boolean) => (view?.entities ?? []).some((e) => f(e) && !!stateAt(e, year));
  const hasWall = drawn((e) => e.kind === "wall");
  /**
   * 图上看不看得到二级治所的方框：治所那座城有自己的记录时，城的圆点画在同一处，盖住方框。
   * 全都盖住的年代（1582 年的四个都司，治所都有自己的记录），图例不列方框
   */
  const seatSquares = useMemo(() => {
    const points = features.features.filter((f) => f.geometry.type === "Point");
    const at = (f: (typeof points)[number]) => String((f.geometry as GeoJSON.Point).coordinates);
    const cities = new Set(points.filter((f) => f.properties?.kind === "site").map(at));
    return points.some((f) => f.properties?.tier === "jun" && !cities.has(at(f)));
  }, [features]);
  // 搜索覆盖所有年代的名字（设计原则 8），每条结果归到一个年代。别的年代到了，它们的结果接在后面
  const search = useMemo(() => (data ? withMixed(lazySearch(data, PERIODS, [...parts.keys()]), data.entities) : null), [data, parts]);

  useEffect(() => {
    const found = search && query ? search.find(query, period) : [];
    // 字拼到一半，常常什么都对不上：先留着上一次的结果，拼完再说有没有
    if (spelling && query && !found.length) return;
    setHits(found);
    setAsked(query);
  }, [query, search, period, spelling]);
  const listed = !listShut && !!asked && !!search;
  useEffect(() => {
    if (!listed) return;
    const away = (e: PointerEvent) => {
      if (searchBox.current?.contains(e.target as Node)) return;
      setListShut(true);
      if (e.pointerType !== "touch") return;
      searchBox.current?.querySelector("input")?.blur(); // 键盘也收
      // 列表差不多盖满了手机，点一下地图是要收起它，不是要打开那里
      if (!map?.getContainer().contains(e.target as Node)) return;
      const stop = (click: Event) => click.stopPropagation();
      window.addEventListener("click", stop, true);
      setTimeout(() => window.removeEventListener("click", stop, true), 500);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [listed, map]);
  // 目录等图画好了、各年代的数据也都到了再建，不和画图抢；读者先打了字，上面那一句当场就建
  const settled = PERIODS.every((p) => parts.has(p) || failed.includes(p));
  useEffect(() => {
    if (!search || !map || !settled) return;
    if (map.loaded()) {
      const t = setTimeout(search.build);
      return () => clearTimeout(t);
    }
    map.once("idle", search.build);
    return () => void map.off("idle", search.build);
  }, [search, map, settled]);

  /**
   * 选中以后带读者去看的地方。放在 state 里，等详情卡和新年代的数据都画好了再去：
   * 要放在看得见的那一块地图的正中，手机上得先量详情卡盖住多高。
   * at：在地图上点选的（点的位置）、链接里带着视角的（视角的中心），不飞过去，只在会被详情卡盖住时挪开。
   */
  const [goal, setGoal] = useState<{ id: string; at?: [number, number]; keepZoom?: boolean } | null>(null);
  const card = useRef<HTMLElement>(null);
  /** 手机上详情卡的高低（见 useSheet.ts）。选中一个地方就回到半屏，好同时看见地图 */
  const [cardSize, setCardSize] = useState<CardSize>("half");
  useEffect(() => {
    const e = goal ? byId.get(goal.id) : null;
    const g = e ? placeAt(e, year)?.geometry : null;
    if (!map || !goal || !g) return;
    const cover = coverBelow(map, card.current);
    if (goal.at) uncover(map, g.type === "Point" ? (g.coordinates as [number, number]) : goal.at, cover);
    else flyToGeometry(map, g, cover, goal.keepZoom, e ? viewZoom(e.kind, g) : undefined);
  }, [goal, map]);
  // 手机转个方向，详情卡会从底部换到右边（或者反过来）：选中的地方重新放到看得见的那一块的正中；没有选中的，不用再让出地方
  useEffect(() => {
    const phone = matchMedia("(max-width: 720px)");
    const turn = () => {
      setCardSize((s) => (s === "tall" ? "half" : s)); // 拉高的卡片差不多盖满地图，没有地方可放
      if (selectedId) setGoal({ id: selectedId, keepZoom: true });
      else map?.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    };
    phone.addEventListener("change", turn);
    return () => phone.removeEventListener("change", turn);
  }, [selectedId, map]);

  /** 选中一个地方；在地图上点选的，给出点的位置 at（见上面的 goal） */
  const select = useCallback(
    (id: string | null, at?: [number, number]) => {
      setSelectedId(id);
      setCardSize("half");
      writeUrl(id, viewRef.current, year);
      if (id) setGoal({ id, at });
      if (id && NARROW) {
        setPanelOpen(false);
        setLegendOpen(false);
      }
    },
    [year],
  );
  const close = useCallback(() => select(null), [select]);

  /** 手指刚点了、还在等有没有第二下的地方（见 useDoubleTap.ts）：红圈先圈过去，等到了才打开。没有在等，是 undefined */
  const [pressed, setPressed] = useState<string | null>();
  const tap = useDoubleTap(map);
  const tapMap = (id: string | null, at: [number, number]) => {
    const done = () => setPressed(undefined);
    setPressed(id);
    tap.current(() => {
      done();
      select(id, at);
    }, done);
  };

  /**
   * 换年代：地图视角不动，好看同一块地方在别的年代是什么样。
   * 选中的地方在新年代也有就留着，没有就关掉详情卡；给了 sel 就换成选中它，再飞过去。
   */
  /** 要换去、数据还没到的年代：年代按钮写「正在打开」，图先留在原来的年代，到了再换 */
  const [opening, setOpening] = useState<Period | null>(null);
  /** 要换去、数据没下载下来的年代：说一声，再点一次会重新下载 */
  const [unopened, setUnopened] = useState<Period | null>(null);
  const switchPeriod = useCallback(
    (p: Period, sel?: string) => {
      setUnopened(null);
      if (!parts.has(p)) {
        setOpening(p);
        load(p);
        return;
      }
      setOpening(null);
      if (p === period) return;
      const cur = selectedId ? byId.get(selectedId) : undefined;
      const keep = sel ?? (cur && existsAt(cur, p.year) ? cur.id : null);
      setPeriod(p);
      setSelectedId(keep);
      writeUrl(keep, viewRef.current, p.year);
      if (sel) {
        setGoal({ id: sel });
        setCardSize("half");
        if (NARROW) {
          setPanelOpen(false);
          setLegendOpen(false);
        }
      }
    },
    [byId, selectedId, parts, load, period],
  );
  // 要换去的年代到了就换；没下载下来就留在原来的年代
  useEffect(() => {
    if (!opening) return;
    if (parts.has(opening)) switchPeriod(opening);
    else if (failed.includes(opening)) {
      setOpening(null);
      setUnopened(opening);
    }
  }, [opening, parts, failed, switchPeriod]);

  /** 点搜索结果：当前年代的直接选中；别的年代的，先换到那个年代再选中 */
  const pick = (h: SearchHit) => {
    if (h.period === period) select(h.entityId);
    else switchPeriod(h.period, h.entityId);
    setQuery("");
  };
  const firstOther = hits.findIndex((h) => h.period !== period);
  /** 打拼音时，别的年代完全对上的排在当前年代只是相近的前面（见 data.ts 的 buildSearch）：从别的年代又回到当前年代的那一条起，都是相近的 */
  const similar = hits.findIndex((h, i) => i > 0 && h.period === period && hits[i - 1].period !== period);
  /** 别的年代没到齐时，搜索结果里缺它们的地名：在最后说一声 */
  const rest = PERIODS.some((p) => !parts.has(p) && !failed.includes(p)) ? (
    "别的年代还在下载…"
  ) : failed.length > 0 ? (
    <button className="retry" onClick={() => failed.forEach((p) => load(p))}>
      「{failed.map(periodLabel).join("」「")}」的地名没有下载下来，点这里再试一次
    </button>
  ) : null;
  /** 哪个年代的数据没下载下来，读者又正要看它，才说；后台下的不打扰 */
  const trouble = failed.includes(period) ? (
    "数据没有加载完整，可能是网站刚更新。请过几分钟再刷新。"
  ) : unopened && failed.includes(unopened) ? (
    <>
      {formatYear(unopened.year)} 年的数据没有下载下来，再点一次试试。网站刚更新过的话，请刷新网页。
      <button className="close" onClick={() => setUnopened(null)} aria-label="关掉提示">×</button>
    </>
  ) : selectedId && !selected && failed.length > 0 ? (
    `没有打开链接里的地方：${failed.map((p) => formatYear(p.year)).join("、")} 年的数据没有下载下来。请刷新网页再试。`
  ) : null;

  // 从 URL 打开时，地图就绪后飞到选中的地点。那个地点在别的年代的，等那个年代到了再飞；这期间读者点开了别处，就不飞了
  // 链接里带着视角的（刷新网页，或者复制地址栏来的），视角照旧，只在手机上详情卡会盖住选中的地方时挪开
  const flewInitial = useRef(false);
  useEffect(() => {
    if (!map || !selected || flewInitial.current) return;
    flewInitial.current = true;
    if (selected.id !== initial.sel) return;
    if (new URLSearchParams(location.search).get("c")) setGoal({ id: selected.id, at: initial.view.center });
    else select(initial.sel);
  }, [map, selected, initial, select]);

  // 海拔：直接读这个点的地形瓦片（与地图视角、地形夸张无关）
  useEffect(() => {
    setElevation(null);
    if (!selected) return;
    const s = placeAt(selected, year);
    if (!s || s.geometry.type !== "Point") return;
    const [lng, lat] = s.geometry.coordinates as [number, number];
    let alive = true;
    elevationAt(lng, lat)
      .then((h) => alive && setElevation(h))
      .catch(() => alive && setElevation(NaN));
    return () => {
      alive = false;
    };
  }, [selected, year]);

  const onViewChange = useCallback(
    (v: ViewState) => {
      viewRef.current = v;
      writeUrl(selectedId, v, year);
    },
    [selectedId, year],
  );

  const onMeasureClick = (p: [number, number], label?: string) =>
    tap.current(
      () => {
        setMeasurePoints((pts) => (pts.length >= 2 ? [p] : [...pts, p]));
        setMeasureLabels((ls) => (ls.length >= 2 ? [label] : [...ls, label]));
      },
      () => {},
    );

  const km = measurePoints.length === 2 ? distance(measurePoints[0], measurePoints[1], { units: "kilometers" }) : null;
  const toggleVis = (k: keyof LayerVisibility) => setLayers((v) => ({ ...v, [k]: !visibility[k] }));
  const toggleMeasure = () => {
    setMeasuring((m) => !m);
    setCardSize("strip");
    if (NARROW) {
      setPanelOpen(false);
      setLegendOpen(false);
    }
    setMeasurePoints([]);
    setMeasureLabels([]);
  };
  // 手机上底部只放一个面板：打开一个就收起另一个，详情卡也收成一条，不然面板压在它底下看不见。测距都收，好露出地图
  const togglePanel = () => {
    setPanelOpen((o) => !o);
    setCardSize("strip");
    if (NARROW) setLegendOpen(false);
  };
  const toggleLegend = () => {
    setLegendOpen((o) => !o);
    setCardSize("strip");
    if (NARROW) setPanelOpen(false);
  };

  return (
    <div className="app">
      <header className="menubar">
        <div className="brand">
          <span className="seal" aria-hidden="true">舆图</span>
          <span className="brand-text">
            <b>舆图</b>
            <small>历史小说地理图谱</small>
          </span>
        </div>
        <div className="search" ref={searchBox}>
          <SearchIcon />
          <input
            value={query}
            placeholder="搜古地名或今地名：小沛、下邳、南京…"
            onChange={(e) => {
              setQuery(e.target.value);
              // 收起列表时键盘跟着收，没拼完的字会在这时候落进来，那不算接着打字
              if (document.activeElement === e.target) setListShut(false);
            }}
            onFocus={() => setListShut(false)}
            onClick={() => setListShut(false)}
            onCompositionStart={() => setSpelling(true)}
            onCompositionEnd={() => setSpelling(false)}
            onBlur={() => setSpelling(false)}
            onKeyDown={(e) => {
              // 229：这一下回车是给输入法的，不是要打开第一条
              if (e.key === "Enter" && e.keyCode !== 229 && hits[0]) pick(hits[0]);
              if (e.key === "Escape") setQuery("");
            }}
          />
          {query && (
            <button
              type="button"
              className="clear"
              aria-label="清空"
              onMouseDown={(e) => e.preventDefault()} // 光标留在搜索框里，手机的键盘不会收了又弹
              onClick={() => {
                setQuery("");
                setSpelling(false);
                searchBox.current?.querySelector("input")?.focus();
              }}
            >
              ×
            </button>
          )}
          {listed && hits.length > 0 && (
            <ul className="hits">
              {hits.map((h, i) => {
                const other = h.period !== period;
                return (
                  <Fragment key={`${h.period.year}|${h.entityId}|${h.label}`}>
                    {i === firstOther &&
                      (i === 0 ? (
                        <li className="hits-note">
                          {periodLabel(period)} 没有找到「{asked}」，其他年代有：
                        </li>
                      ) : (
                        <li className="hits-divider">其他年代</li>
                      ))}
                    {i === similar && <li className="hits-divider">拼音相近的</li>}
                    <li className={other ? "other" : undefined}>
                      <button onClick={() => pick(h)} title={other ? `点了换到 ${periodLabel(h.period)}` : undefined}>
                        {other ? (
                          <span className="hit-head">
                            <span className="hit-name">{h.label}</span>
                            <span className="hit-era">{periodLabel(h.period)} →</span>
                          </span>
                        ) : (
                          <span className="hit-name">{h.label}</span>
                        )}
                        <span className="hit-sub">{h.sub}</span>
                      </button>
                    </li>
                  </Fragment>
                );
              })}
              {rest && <li className="hits-rest">{rest}</li>}
            </ul>
          )}
          {listed && hits.length === 0 && (
            <div className="hits empty">
              {rest ? (
                <>
                  {periodLabel(period)} 没有找到「{asked}」。{rest}
                </>
              ) : (
                <>
                  没有找到「{asked}」。缺的地方，欢迎
                  <a href={newPlaceUrl(asked.trim())} target="_blank" rel="noreferrer">
                    在 GitHub 上提出
                  </a>
                  ，写上为什么该加就行。
                  <p>目前收录了{PERIODS.map((p) => p.coverage).join("；")}。</p>
                </>
              )}
            </div>
          )}
        </div>
        <PeriodPicker period={period} opening={opening} onChange={(p) => switchPeriod(p)} />
        <nav className="menu">
          <button onClick={togglePanel} className={panelOpen ? "on" : ""} aria-pressed={panelOpen}>图层</button>
          <button onClick={toggleLegend} className={legendOpen ? "on" : ""} aria-pressed={legendOpen}>图例</button>
          <button onClick={toggleMeasure} className={measuring ? "on" : ""} aria-pressed={measuring}>测距</button>
          <button onClick={() => setAboutOpen(true)}>关于</button>
        </nav>
      </header>

      {trouble && <div className="error" role="alert">{trouble}</div>}

      {begun && <MapView
        initialView={initial.view}
        features={features}
        seatFrom={{ top: period.admin.topSeatFrom, second: period.admin.secondSeatFrom }}
        namesAvoidDots={!!period.namesAvoidDots}
        attribution={[`历史数据部分引自 CHGIS：${CHGIS_CITATION} ${period.chgisMethod}`, period.texts]}
        selectedId={pressed === undefined ? selectedId : pressed}
        theme={theme}
        visibility={visibility}
        exaggeration={exaggeration}
        measuring={measuring}
        measurePoints={measurePoints}
        onSelect={tapMap}
        onMeasureClick={onMeasureClick}
        onViewChange={onViewChange}
        onMapReady={setMap}
      />}

      <div className="dock">
      <div className={`panel${panelOpen ? "" : " hidden"}`}>
        <button className="close" onClick={() => setPanelOpen(false)} aria-label="收起图层">×</button>
        <h3>风格</h3>
        <div className="styles" role="radiogroup" aria-label="地图风格">
          {(Object.keys(THEMES) as ThemeId[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === theme}
              title={THEMES[id].name}
              onClick={() => {
                chooseTheme(id);
                setTheme(id);
              }}
            >
              <Swatch t={THEMES[id]} />
              {THEMES[id].short}
            </button>
          ))}
        </div>
        <h3>图层</h3>
        <label><input type="checkbox" checked={visibility.modernBase} onChange={() => toggleVis("modernBase")} /> 现代底图</label>
        <label><input type="checkbox" checked={visibility.modernWater} onChange={() => toggleVis("modernWater")} /> 现代河湖（海始终显示）</label>
        <label><input type="checkbox" checked={visibility.histZhou} onChange={() => toggleVis("histZhou")} /> {period.labels.topLayer}</label>
        <label><input type="checkbox" checked={visibility.histJun} onChange={() => toggleVis("histJun")} /> {period.labels.secondSeat}</label>
        <label><input type="checkbox" checked={visibility.histSites} onChange={() => toggleVis("histSites")} /> 城邑、关隘、战场</label>
        <label><input type="checkbox" checked={visibility.histFrontier} onChange={() => toggleVis("histFrontier")} /> 周边政权与民族</label>
        <label><input type="checkbox" checked={visibility.histRivers} onChange={() => toggleVis("histRivers")} /> {period.labels.water}</label>
        {hasWall && <label><input type="checkbox" checked={visibility.histWall} onChange={() => toggleVis("histWall")} /> 长城遗迹</label>}
        <h3>地形</h3>
        <label className="range">
          夸张 {exaggeration.toFixed(1)}×
          <input type="range" min={1} max={3} step={0.1} value={exaggeration} onChange={(e) => setExaggeration(Number(e.target.value))} />
        </label>
        <button onClick={() => map?.easeTo({ pitch: 0, bearing: 0, duration: 800 })}>切回俯视</button>
        <button onClick={() => map?.easeTo({ pitch: 55, duration: 800 })}>倾斜 3D</button>
      </div>

      <div className={`legend-box${legendOpen ? "" : " hidden"}`}>
        <button className="close" onClick={() => setLegendOpen(false)} aria-label="收起图例">×</button>
        <h3>图例</h3>
        <ul className="legend">
          {/* 只列地图上正开着的图层 */}
          {visibility.histSites && (
            <>
              <li><span className="sw sw-exact" />{PRECISION_LABEL.exact.short}</li>
              <li><span className="sw sw-approx" />{PRECISION_LABEL.approx.short} / {PRECISION_LABEL.area.short}</li>
              <li><span className="sw sw-disputed" />{PRECISION_LABEL.disputed.short}（几个候选点）</li>
              <li><span className="sw sw-pass" />关隘</li>
              {period.labels.seatCity && features.features.some((f) => f.properties?.square) && <li><span className="sw sw-jun" />{period.labels.seatCity}</li>}
            </>
          )}
          {visibility.histJun && seatSquares && <li><span className="sw sw-jun" />{period.labels.secondSeat}</li>}
          {visibility.histFrontier && <li><span className="sw sw-frontier" />周边政权与民族（只知大致中心）</li>}
          {visibility.histZhou && (view?.borders ?? []).some((b) => b.level === "zhou" && b.begin <= year && year <= b.end) && (
            <li><span className="sw sw-border-zhou" />{period.labels.topBorder}</li>
          )}
          {visibility.histZhou && (view?.entities ?? []).filter((e) => e.color && stateAt(e, year)).map((e) => (
            <li key={e.id}><span className="sw sw-regime" style={{ "--edge": regime[e.color!].line, "--band": regime[e.color!].band } as CSSProperties} />{nameAt(e, year).name}的外缘（推算的约略界线）</li>
          ))}
          {/* 河道、湖泽只在这一年有的时候才列 */}
          {visibility.histRivers && (
            <>
              {drawn((e) => e.kind === "river" && !e.lineColor) && (
                <li><span className={`sw sw-river${solid}`} />{period.solidRivers ? "河（照今天的河道画）" : "河道（推定示意）"}</li>
              )}
              {(view?.entities ?? []).filter((e) => e.lineColor && stateAt(e, year)).map((e) => (
                <li key={e.id}><span className={`sw sw-river sw-river-${e.lineColor}${solid}`} />{nameAt(e, year).name}{period.solidRivers ? "" : "（推定示意）"}</li>
              ))}
              {drawn((e) => e.kind === "canal") && <li><span className="sw sw-canal" />运河（推定示意）</li>}
              {drawn((e) => e.kind === "lake" && !prominenceAt(e, year)) && <li><span className="sw sw-lake" />湖泽（只标位置，放大才写名字）</li>}
              {drawn((e) => e.kind === "lake" && !!prominenceAt(e, year)) && <li><span className="sw sw-lake" />湖（大小待考的，只标位置）</li>}
              {period.labels.mountains && drawn((e) => e.kind === "mountain") && <li><span className="sw sw-peak" />{period.labels.mountains}</li>}
            </>
          )}
          {hasWall && visibility.histWall && <li><span className="sw sw-wall" />今天还在的长城遗迹，各个朝代的都有</li>}
        </ul>
        {ground && (
          <div className="legend-ground">
            {ground.ramp && <div className="ramp"><span>低</span><i /><span>高</span></div>}
            {ground.text}
          </div>
        )}
        <p className="legend-note">{period.labels.zoomHint}</p>
      </div>
      </div>

      {measuring && (
        <div className="measure-box">
          <button className="close" onClick={toggleMeasure} aria-label="结束测距">×</button>
          <b>测距</b>
          {measurePoints.length < 2 && (
            <div className="hint">在地图上点{measurePoints.length === 0 ? "起点" : "终点"}（点在城址附近会自动对准城址）</div>
          )}
          {km !== null && (
            <div className="measure-result">
              <div>{measureLabels.map((l) => l ?? "地图上的点").join(" → ")}</div>
              <strong>{km.toFixed(1)} 公里</strong>
              <div className="hint">直线距离（两点间的大圆距离），不是实际行程。再点一下重新量。</div>
            </div>
          )}
        </div>
      )}

      {aboutOpen && <About period={period} onClose={() => setAboutOpen(false)} />}

      {selected && (
        <DetailCard
          key={selected.id} // 换了地方，卡片从头显示，不停在上一张滚到的地方
          ref={card}
          entity={selected}
          period={period}
          byId={byId}
          sources={sources}
          elevation={elevation}
          size={cardSize}
          onSize={setCardSize}
          onSelect={(id) => select(id)}
          onClose={close}
        />
      )}
    </div>
  );
}
