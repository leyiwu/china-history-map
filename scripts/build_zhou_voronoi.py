"""按郡国治所点生成十三州的约略范围（泰森多边形法）。

输入（都是 public 层数据，不直接读 CHGIS 原始文件）：
  - data/curated/entities/*.json：郡国（part_of → 州）及其治所坐标
  - data/curated/extracts/chgis-xuzhou-196.geojson：徐州四郡国的 CHGIS 多边形（单条引用）
  - data/curated/extracts/chgis-south-196.geojson：会稽、豫章、庐陵、南海四郡的 CHGIS 多边形（单条引用，补空白用）
  - data/raw/natural-earth/ne_10m_land.zip：海岸线（公有领域，见该目录 README）
输出：
  - data/curated/generated/zhou-voronoi-196.geojson：十三州的约略范围
  - data/curated/generated/zhou-borders-196.geojson：陆上的界线（州与州之间、汉与外面之间；海岸不算）
  - data/curated/generated/han-196.geojson（结尾调用 build_han_extent.py，把十三州合并成「汉」）

方法：
  1. 每个郡国取 196 年的治所点；郡国本身是多边形的，取它 seat_of 关系指向的城址点
  2. 对全部治所点做泰森多边形，每块归入该郡国所属的州，再按州合并
  3. 裁剪：陆地 ∩ 各治所点外扩约 200 公里（再把相邻的空隙连起来）的范围
  4. 徐州：并入 CHGIS 多边形，其他州扣除这块
  5. 隔着海分到对岸、又和对岸别的州连在一起的一块，并给对岸那个州（泰森多边形不管海）
  5½. 补空白：被汉的范围和海围住、离每个郡治又都超过约 200 公里、所以不在任何州里的陆地（福建、粤东、赣南、浙南，
     还有成山头、雷州半岛南端、舟山的几小块），CHGIS 南边四郡盖住的分给郡所属的州（按《郡国志》），其余按最近的治所
  6. 十三州放在一起简化（coverage simplify），相邻两州的公共边简化后仍然重合，不会出现缝或重叠
  7. 界线：两州的公共边是州界；十三州合起来的外缘里，落在「外扩约 200 公里」那条线上的是汉与外面之间的界线，
     落在海岸上的不要。界线碰到海岸的一头再往海里伸约 5 公里：地图把界线画在海面之下，由底图的海岸盖齐，
     免得两份海岸线对不齐时留下缺口
"""

import json
import zipfile
from pathlib import Path

import shapefile
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPoint, Point, Polygon, box, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polylabel, unary_union, voronoi_diagram

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
OUT = ROOT / "data/curated/generated/zhou-voronoi-196.geojson"
OUT_BORDERS = ROOT / "data/curated/generated/zhou-borders-196.geojson"
YEAR = 196
BUFFER_DEG = 1.8  # 约 200 公里（纬度方向）
CLOSE_DEG = 2.5  # 先外扩再内缩，把相邻治所之间的空隙连起来
SIMPLIFY_DEG = 0.01  # 简化容差（约 1 公里）
GRID_DEG = 0.0001  # 坐标取到万分之一度（约 10 米）
EXTEND_DEG = 0.05  # 界线在海岸处往海里多伸约 5 公里
MIN_BORDER_DEG = 0.05  # 比约 5 公里还短的界线碎段不要

entities = {}
for f in sorted(ENT.glob("*.json")):
    e = json.loads(f.read_text(encoding="utf-8"))
    entities[e["id"]] = e


def state_at(e):
    for s in e.get("states", []):
        if s["begin"] <= YEAR <= s["end"]:
            return s
    return None


def rel_at(e, typ):
    return [r for r in e.get("relations", []) if r["type"] == typ and r["begin"] <= YEAR <= r["end"]]


def point_of(e):
    s = state_at(e)
    if s and s["geometry"].get("type") == "Point":
        return Point(s["geometry"]["coordinates"])
    for r in rel_at(e, "seat_of"):
        t = state_at(entities[r["target"]])
        if t and t["geometry"].get("type") == "Point":
            return Point(t["geometry"]["coordinates"])
    return None


zhou_ids = sorted(
    {r["target"] for e in entities.values() if e["kind"] == "admin" for r in rel_at(e, "part_of")}
)
seeds, missing = [], []
for e in entities.values():
    parts = [r["target"] for r in rel_at(e, "part_of") if r["target"] in zhou_ids]
    if e["kind"] != "admin" or not parts:
        continue
    p = point_of(e)
    if p is None:
        missing.append(e["id"])
    else:
        seeds.append((p, parts[0], e["id"]))

print(f"治所点 {len(seeds)} 个；没有坐标、不参与计算的郡国 {len(missing)} 个：{', '.join(sorted(missing))}")

# 陆地
with zipfile.ZipFile(ROOT / "data/raw/natural-earth/ne_10m_land.zip") as z:
    tmp = ROOT / "data/raw/natural-earth/_unzipped"
    z.extractall(tmp)
r = shapefile.Reader(str(tmp / "ne_10m_land.shp"))
frame = box(90, 5, 135, 50)
land = unary_union([shape(s.__geo_interface__).intersection(frame) for s in r.shapes()
                    if shape(s.__geo_interface__).intersects(frame)])

pts = MultiPoint([p for p, _, _ in seeds])
cells = voronoi_diagram(pts, envelope=frame.buffer(5))
reach = unary_union([p.buffer(BUFFER_DEG, quad_segs=16) for p, _, _ in seeds]).buffer(CLOSE_DEG).buffer(-CLOSE_DEG)
clip = land.intersection(reach)

by_zhou = {z: [] for z in zhou_ids}
for cell in cells.geoms:
    owner = next((z for p, z, _ in seeds if cell.contains(p)), None)
    if owner:
        by_zhou[owner].append(cell)

xz = json.loads((ROOT / "data/curated/extracts/chgis-xuzhou-196.geojson").read_text(encoding="utf-8"))
def fill_holes(g):
    return unary_union([Polygon(p.exterior) for p in getattr(g, "geoms", [g])])


# CHGIS 多边形之间有细缝，先补上
xuzhou_chgis = fill_holes(shape(next(f for f in xz["features"] if f["id"] == "xuzhou-cishibu")["geometry"]))

raw = {}
for z, cs in by_zhou.items():
    if not cs:
        continue
    g = unary_union(cs).intersection(clip)
    if z == "xuzhou-cishibu":
        # 并入 CHGIS 多边形后，伸到海面上的部分也按海岸裁掉，和相邻的州对齐
        g = fill_holes(unary_union([g, xuzhou_chgis])).intersection(clip)
    else:
        g = g.difference(xuzhou_chgis)
    raw[z] = g

# 泰森多边形不管海：隔着海分到对岸、又和对岸别的州连在一起的一块（如东莱郡的格子越过渤海，落到辽东半岛南端），
# 并给对岸那个州（取公共边最长的）。不和别的州相连的海岛，照旧留在原来的州
seeds_of = {}
for p, z, _ in seeds:
    seeds_of.setdefault(z, []).append(p)
moves = []
for z, g in raw.items():
    parts = list(getattr(g, "geoms", [g]))
    biggest = max(parts, key=lambda x: x.area)
    keep = []
    for part in parts:
        if part is biggest or any(part.distance(p) < 0.05 for p in seeds_of[z]):
            keep.append(part)
            continue
        shared = {o: part.boundary.intersection(og.boundary).length for o, og in raw.items() if o != z}
        best = max(shared, key=shared.get)
        if shared[best] > 0.01:
            moves.append((z, best, part))
        else:
            keep.append(part)
    raw[z] = unary_union(keep)
for z, o, part in moves:
    raw[o] = unary_union([raw[o], part])
    x0, y0, x1, y1 = part.bounds
    print(f"  {z} 隔海的一块（东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f}，{part.area:.2f} 平方度）并入 {o}")

# 补空白：福建、粤东、赣南、浙南离每个郡治都超过约 200 公里，上面的裁剪后不在任何州里，州界在那里断开。
# 这些地方有汉县（《郡国志》：会稽郡有章安、永宁、东部侯国，豫章郡有赣、雩都、南野，南海郡有龙川、揭阳），
# 只是方法只看郡治。被汉的范围和海围住的空白：CHGIS 南边四郡（会稽、豫章、庐陵、南海）盖住的，分给郡所属的州；
# 这几块里 CHGIS 没盖到的碎边（两份海岸线对不齐），给离它最近的郡所属的州；不在这四郡里、又挨着州的小块
# （成山头、雷州半岛南端、舟山等），按最近的治所。大半落在这四郡里的近岸小岛（厦门、平潭、南澳等）也一起补上
polity_points = [Point(st["geometry"]["coordinates"]) for e in entities.values()
                 if e["kind"] == "regime" and (st := state_at(e)) and st["geometry"].get("type") == "Point"]
south = json.loads((ROOT / "data/curated/extracts/chgis-south-196.geojson").read_text(encoding="utf-8"))
south_zone, south_all = {}, None
for z in sorted({f["properties"]["zhou"] for f in south["features"]}):
    g = unary_union([shape(f["geometry"]) for f in south["features"] if f["properties"]["zhou"] == z])
    if south_all is not None:
        g = g.difference(south_all)  # 两州的郡多边形在交界处重叠的细边，只给一个州
    south_zone[z] = g
    south_all = g if south_all is None else unary_union([south_all, g])


def polygons(g):
    """几何里的面（相交的结果可能夹带线和点）"""
    return [p for q in getattr(g, "geoms", [g]) for p in getattr(q, "geoms", [q]) if p.geom_type == "Polygon" and p.area > 0]


cell_owner = [(cell, z) for cell in cells.geoms for p, z, _ in seeds if cell.contains(p)]
covered = unary_union(list(raw.values()))
touching = covered.boundary.buffer(1e-7)
fill = {z: [] for z in raw}
how_filled = {z: set() for z in raw}
small = 0
for c in polygons(land.difference(covered)):
    if c.intersects(frame.exterior.buffer(0.01)) or any(c.contains(pt) for pt in polity_points):
        continue  # 和框外相连，或者有周边政权：是真的「外面」
    if c.intersection(south_all).area >= 0.5 * c.area:
        for z, g in south_zone.items():
            for p in polygons(c.intersection(g)):
                fill[z].append(p)
                how_filled[z].add("chgis")
        for q in polygons(c.difference(south_all)):
            z = min(south_zone, key=lambda k: south_zone[k].distance(q))
            fill[z].append(q)
            how_filled[z].add("chgis")
        how = "按 CHGIS 的郡"
    elif c.boundary.intersection(touching).length > 0.01:
        for cell, z in cell_owner:
            for p in polygons(c.intersection(cell)):
                fill[z].append(p)
                how_filled[z].add("nearest")
        how = "按最近的治所"
    else:
        continue
    if c.area < 0.05:
        small += 1
        continue
    x0, y0, x1, y1 = c.bounds
    print(f"  补空白：东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f}，{c.area:.2f} 平方度，{how}")
print(f"  补空白：另有 {small} 小块（近岸小岛、成山头、雷州半岛南端、舟山等）")
for z, ps in fill.items():
    if ps:
        raw[z] = unary_union([raw[z], *ps])

# 十三州放在一起简化：要求相邻两州的公共边逐点一致（先把坐标对齐到很细的格子上）
ids = list(raw)
coverage = shapely.set_precision([raw[z] for z in ids], GRID_DEG / 1000)
if not shapely.coverage_is_valid(coverage):
    raise SystemExit("十三州的范围有重叠，或者公共边对不齐，没法一起简化")
zhou_geoms = shapely.set_precision(shapely.coverage_simplify(coverage, SIMPLIFY_DEG), GRID_DEG)
if not shapely.coverage_is_valid(zhou_geoms):
    raise SystemExit("简化以后十三州的范围有重叠，或者公共边对不齐")

features = []
for z, g in zip(ids, zhou_geoms):
    main = max(getattr(g, "geoms", [g]), key=lambda x: x.area)
    lp = polylabel(main, tolerance=0.05)
    features.append({
        "type": "Feature",
        "id": z,
        "properties": {
            "labelPoint": [round(lp.x, 3), round(lp.y, 3)],
            "changes": "约略范围，本站生成：按郡国治所点做泰森多边形，按《郡国志》隶属关系合并为州，"
                       "用 Natural Earth 海岸线和治所外扩约 200 公里的范围裁剪；隔着海分到对岸、又和对岸别的州相连的小块，并给对岸那个州"
                       + ("；并入 CHGIS 徐州四郡国多边形（伸到海面上的部分按海岸裁掉）" if z == "xuzhou-cishibu" else "")
                       + ("；离郡治超过约 200 公里、被汉和海围住的空白，按 CHGIS 196 年会稽、豫章、庐陵、南海四郡的范围补给所属的州"
                          "（郡属哪个州按《郡国志》）" if "chgis" in how_filled.get(z, ()) else "")
                       + ("；离郡治超过约 200 公里、被汉和海围住的小块，按最近的治所补上" if "nearest" in how_filled.get(z, ()) else "")
                       + "。",
        },
        "geometry": mapping(g),
    })

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False))
print(f"{len(features)} 个州 → {OUT.relative_to(ROOT)}（{OUT.stat().st_size // 1024} KB）")

# ---- 界线 ----
def line_parts(g):
    """几何里的线（两州的边界相交，可能还夹带孤立的点）"""
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    if g.geom_type in ("MultiLineString", "GeometryCollection"):
        return [p for q in g.geoms for p in line_parts(q)]
    return []


def merge_lines(parts):
    m = linemerge(parts) if parts else None
    return [x for x in getattr(m, "geoms", [m]) if x is not None and x.length >= MIN_BORDER_DEG] if m else []


# 没简化的外缘：落在「外扩约 200 公里」那条线上的是陆上的外缘，其余是海岸
reach_edge = reach.boundary.buffer(1e-6)
raw_outline = unary_union(coverage).boundary
raw_frontier = raw_outline.intersection(reach_edge)
raw_coast = raw_outline.difference(reach_edge)
shapely.prepare(raw_frontier)
shapely.prepare(raw_coast)


def on_coast(pt):
    p = Point(pt)
    return p.distance(raw_coast) < 2 * GRID_DEG and p.distance(raw_frontier) > 2 * GRID_DEG


def extend_to_sea(line, both=False):
    """碰到海岸的一头往海里多伸一点（顺着最后约 5 公里的走向）"""
    cs = [tuple(c) for c in line.coords]
    if cs[0] == cs[-1]:
        return line
    for at_end in (False, True):
        tip = cs[-1] if at_end else cs[0]
        if not (both or on_coast(tip)):
            continue
        back = line.interpolate(max(line.length - EXTEND_DEG, 0) if at_end else min(EXTEND_DEG, line.length))
        dx, dy = tip[0] - back.x, tip[1] - back.y
        d = (dx * dx + dy * dy) ** 0.5
        if d == 0:
            continue
        out = (round(tip[0] + dx / d * EXTEND_DEG, 4), round(tip[1] + dy / d * EXTEND_DEG, 4))
        cs = cs + [out] if at_end else [out] + cs
    return LineString(cs)


def frontier_runs(ring):
    """一圈外缘里连续落在陆上外缘的几段（按外缘的走向，汉在左手边）"""
    cs = list(ring.coords)
    n = len(cs) - 1
    mids = shapely.points([((cs[k][0] + cs[k + 1][0]) / 2, (cs[k][1] + cs[k + 1][1]) / 2) for k in range(n)])
    on = shapely.distance(mids, raw_frontier) < shapely.distance(mids, raw_coast)
    if on.all():
        return [LineString(cs)]
    start = next(k for k in range(n) if not on[k])
    runs, cur = [], []
    for t in range(1, n + 1):
        k = (start + t) % n
        if on[k]:
            cur = cur or [cs[k]]
            cur.append(cs[k + 1])
        elif cur:
            runs.append(LineString(cur))
            cur = []
    if cur:
        runs.append(LineString(cur))
    return [r for r in runs if r.length >= MIN_BORDER_DEG]


def as_lines(lines):
    return mapping(lines[0] if len(lines) == 1 else MultiLineString(lines))


borders = []
for (za, ga), (zb, gb) in [(a, b) for i, a in enumerate(zip(ids, zhou_geoms)) for b in list(zip(ids, zhou_geoms))[i + 1:]]:
    if not ga.intersects(gb):
        continue
    lines = [extend_to_sea(x) for x in merge_lines(line_parts(ga.boundary.intersection(gb.boundary)))]
    if not lines:
        continue
    borders.append({
        "type": "Feature",
        "id": f"{za}|{zb}",
        "properties": {
            "border": "zhou",
            "confidence": "approximate",
            "refs": [f"zhou-voronoi-196#{za}", f"zhou-voronoi-196#{zb}"],
            "changes": "本站生成：两州约略范围的公共边，是推算的，不是史料记载的界线。",
        },
        "geometry": as_lines(lines),
    })

# 汉以外的陆地，分成一块一块：和框外相连的（北边草原、西边高原、南边中南半岛），或者里面有周边政权与民族的点（如朝鲜半岛南部的三韩），
# 是真的「外面」，这一段外缘画成汉与外面之间的界线；被汉的范围和海围住、里面又没有别的政权的小块，上面「补空白」已经分给各州，
# 万一还剩（比如以后加了新的郡国），不画界线，列出来待定
outside = land.difference(unary_union(coverage))
pockets = [c for c in getattr(outside, "geoms", [outside])
           if not c.intersects(frame.exterior.buffer(0.01)) and not any(c.contains(pt) for pt in polity_points)]
pocket_zone = unary_union(pockets).buffer(0.03) if pockets else None


def borders_pocket(run):
    return pocket_zone is not None and run.difference(pocket_zone).length < 0.2 * run.length


outline = unary_union(zhou_geoms)
frontier, skipped = [], []
for poly in getattr(outline, "geoms", [outline]):
    poly = orient(poly, 1.0)  # 外圈逆时针、内圈顺时针：沿着走，汉都在左手边
    for ring in [poly.exterior, *poly.interiors]:
        for r in frontier_runs(ring):
            (skipped if borders_pocket(r) else frontier).append(r)
frontier = [extend_to_sea(r, both=True) for r in frontier]
for r in skipped:
    x0, y0, x1, y1 = r.bounds
    print(f"  待定：东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f} 有一块陆地离治所超过 200 公里，被汉的范围和海围住，不在任何州里；这段外缘不画")
borders.append({
    "type": "Feature",
    "id": "han",
    "properties": {
        "border": "regime",
        "confidence": "approximate",
        "refs": ["han-196#han"],
        "changes": "本站生成：十三州合起来的外缘在陆上的部分（各郡国治所外扩约 200 公里的线），海岸不算；"
                   "是推算的，不是史料记载的界线。沿着线走，汉在左手边。",
    },
    "geometry": as_lines(frontier),
})
OUT_BORDERS.write_text(json.dumps({"type": "FeatureCollection", "features": borders}, ensure_ascii=False), encoding="utf-8")
n_zhou = sum(1 for b in borders if b["properties"]["border"] == "zhou")
print(f"界线：州与州之间 {n_zhou} 条，汉与外面之间 {len(frontier)} 段 → {OUT_BORDERS.relative_to(ROOT)}（{OUT_BORDERS.stat().st_size // 1024} KB）")

# 十三州变了，「汉」的范围跟着重新合并
import build_han_extent  # noqa: E402（同一目录下的脚本）

build_han_extent.main()
