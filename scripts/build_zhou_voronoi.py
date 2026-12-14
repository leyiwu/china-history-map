"""按治所点推算各州的约略范围（泰森多边形法）。

输入：
  - data/curated/entities/*.json：郡国（part_of → 州）及其治所坐标；隶属某个郡国的县城等记录
  - data/local/county-seeds-196.geojson：《郡国志》各县在 CHGIS V6 里的县治点（scripts/build_county_seeds.py 生成，只留本机）
  - data/raw/natural-earth/ne_10m_land.zip：海岸线（公有领域，见该目录 README）
输出（推算结果，可以公开；按 CHGIS 回信，用 CHGIS 的点推算出来的结果不算 CHGIS 数据，见 data/SOURCES.md §1）：
  - data/curated/generated/zhou-voronoi-196.geojson：各州的约略范围
  - data/curated/generated/zhou-borders-196.geojson：陆上的界线（州与州之间、汉与外面之间；海岸不算）
  - data/curated/generated/han-196.geojson（结尾调用 build_han_extent.py，把各州合并成「汉」）

方法：
  1. 治所点：每个郡国 196 年的治所（郡国本身是多边形的，取它 seat_of 关系指向的城址点）；本站录的、隶属某个郡国的县城；
     《郡国志》各县在 CHGIS 里的县治点。每个点归它所属郡国在 196 年属的州（大体同《郡国志》，196 年以前查得到的改动按改动后的算）
  2. 对全部治所点做泰森多边形，每块归入点所属的州，再按州合并
  3. 裁剪：陆地 ∩「郡国治所外扩约 200 公里、县城外扩约 50 公里」（再把相邻的空隙连起来）的范围；没有治所点的大岛（海南岛、台湾岛等，
     约 1 万平方公里以上）不分给任何州，免得对岸的州按距离延伸过去（海南岛属不属交州待定，见 docs/todo.md）
  4. 隔着海分到对岸、又和对岸别的州连在一起的一块，并给对岸那个州（泰森多边形不管海）
  5. 补空白：被汉的范围和海围住、在上一步的外扩范围以外、不在任何州里的陆地，按最近的治所补上
  6. 各州放在一起简化（coverage simplify），相邻两州的公共边简化后仍然重合，不会出现缝或重叠
  7. 界线：两州的公共边是州界；各州合起来的外缘里，落在外扩范围边上的是汉与外面之间的界线，
     落在海岸上的不要。界线碰到海岸的一头再往海里伸约 5 公里：地图把界线画在海面之下，由底图的海岸盖齐，
     免得两份海岸线对不齐时留下缺口
  8. 核对：每个治所点应当落在它所属的州里；落错的、和州的主体不相连的「飞地」，都打印出来
"""

import json
import math
import zipfile
from pathlib import Path

import shapefile
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPoint, Point, box, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polylabel, unary_union

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
SEEDS = ROOT / "data/local/county-seeds-196.geojson"
OUT = ROOT / "data/curated/generated/zhou-voronoi-196.geojson"
OUT_BORDERS = ROOT / "data/curated/generated/zhou-borders-196.geojson"
YEAR = 196
BUFFER_DEG = 1.8  # 郡国治所外扩约 200 公里（纬度方向）
COUNTY_BUFFER_DEG = 0.45  # 县城等其他治所点外扩约 50 公里：汉的外缘仍由郡国治所定，和只用郡国治所时基本一样
CLOSE_DEG = 2.5  # 先外扩再内缩，把相邻治所之间的空隙连起来
SIMPLIFY_DEG = 0.01  # 简化容差（约 1 公里）
GRID_DEG = 0.0001  # 坐标取到万分之一度（约 10 米）
EXTEND_DEG = 0.05  # 界线在海岸处往海里多伸约 5 公里
MIN_BORDER_DEG = 0.05  # 比约 5 公里还短的界线碎段不要
SAME_POINT_DEG = 0.005  # 约 500 米以内的两个治所点当作一处
BIG_ISLAND_DEG2 = 1.0  # 约 1.2 万平方公里以上、又没有治所点的岛，不分给任何州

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
    {r["target"] for e in entities.values() if e["kind"] == "admin" for r in rel_at(e, "part_of")
     if not rel_at(entities[r["target"]], "part_of")}
)
jun_zhou = {}  # 郡国 → 州
seeds, missing = [], []  # (点, 州, 说明)
for e in entities.values():
    parts = [r["target"] for r in rel_at(e, "part_of") if r["target"] in zhou_ids]
    if e["kind"] != "admin" or not parts:
        continue
    jun_zhou[e["id"]] = parts[0]
    p = point_of(e)
    if p is None:
        missing.append(e["id"])
    else:
        seeds.append((p, parts[0], f"{e['id']}（郡国治所）"))
n_jun = len(seeds)
# 本站录的、隶属某个郡国的县城等
for e in entities.values():
    juns = [r["target"] for r in rel_at(e, "part_of") if r["target"] in jun_zhou]
    p = state_at(e)
    if juns and e["id"] not in jun_zhou and p and p["geometry"].get("type") == "Point":
        seeds.append((Point(p["geometry"]["coordinates"]), jun_zhou[juns[0]], f"{e['id']}（本站记录）"))
n_site = len(seeds) - n_jun
# 《郡国志》各县在 CHGIS 里的县治点（只留本机）
if not SEEDS.exists():
    raise SystemExit(f"缺少 {SEEDS.relative_to(ROOT)}：先运行 node scripts/jgz_counties.mjs 和 .venv/bin/python scripts/build_county_seeds.py")
for f in json.loads(SEEDS.read_text(encoding="utf-8"))["features"]:
    pr = f["properties"]
    if pr["jun"] in jun_zhou:
        seeds.append((Point(f["geometry"]["coordinates"]), jun_zhou[pr["jun"]], f"{pr['name']}（{pr['jun']}，CHGIS {pr['chgis_sys_id']}）"))
n_cnty = len(seeds) - n_jun - n_site

# 约 500 米以内的两个点当作一处（郡国治所和它的首县、本站记录和 CHGIS 点常常是同一处）；归属的州不同的，列出来
kept, radii = [], []
grid = {}
for i, (p, z, why) in enumerate(seeds):
    r = BUFFER_DEG if i < n_jun else COUNTY_BUFFER_DEG
    key = (round(p.x / SAME_POINT_DEG), round(p.y / SAME_POINT_DEG))
    near = [k for dx in (-1, 0, 1) for dy in (-1, 0, 1) for k in grid.get((key[0] + dx, key[1] + dy), [])
            if kept[k][0].distance(p) < SAME_POINT_DEG]
    if near:
        if any(kept[k][1] != z for k in near):
            print(f"  注意：{why} 和 {kept[near[0]][2]} 几乎在同一处，归属的州不同（{z} / {kept[near[0]][1]}），用前者")
        radii[near[0]] = max(radii[near[0]], r)
        continue
    grid.setdefault(key, []).append(len(kept))
    kept.append((p, z, why))
    radii.append(r)
seeds = kept
print(f"治所点 {len(seeds)} 个（郡国治所 {n_jun}、本站县城等 {n_site}、CHGIS 县治点 {n_cnty}，合并同一处的以后）；"
      f"没有坐标、不参与计算的郡国 {len(missing)} 个：{', '.join(sorted(missing))}")

# 陆地
with zipfile.ZipFile(ROOT / "data/raw/natural-earth/ne_10m_land.zip") as z:
    tmp = ROOT / "data/raw/natural-earth/_unzipped"
    z.extractall(tmp)
r = shapefile.Reader(str(tmp / "ne_10m_land.shp"))
frame = box(90, 5, 135, 50)
land = unary_union([shape(s.__geo_interface__).intersection(frame) for s in r.shapes()
                    if shape(s.__geo_interface__).intersects(frame)])

land_parts = list(getattr(land, "geoms", [land]))
mainland = max(land_parts, key=lambda g: g.area)
big_islands = [g for g in land_parts if g is not mainland and g.area > BIG_ISLAND_DEG2
               and not any(g.intersects(p) for p, _, _ in seeds)]
for g in big_islands:
    c = g.representative_point()
    if g.distance(unary_union([p for p, _, _ in seeds])) < 2 * BUFFER_DEG:
        print(f"  没有治所点的大岛，不分给任何州：东经 {c.x:.1f}、北纬 {c.y:.1f}，约 {g.area * 111 * 111 * math.cos(math.radians(c.y)):.0f} 平方公里")
land = unary_union([g for g in land_parts if not any(g is b for b in big_islands)])

pts = MultiPoint([p for p, _, _ in seeds])
# ordered=True：第 i 块就是第 i 个点的
cells = list(shapely.voronoi_polygons(pts, extend_to=frame.buffer(5), ordered=True).geoms)
reach = unary_union([p.buffer(r, quad_segs=16) for (p, _, _), r in zip(seeds, radii)]).buffer(CLOSE_DEG).buffer(-CLOSE_DEG)
clip = land.intersection(reach)

by_zhou = {z: [] for z in zhou_ids}
for cell, (_, z, _) in zip(cells, seeds):
    by_zhou[z].append(cell)

raw = {}
for z, cs in by_zhou.items():
    if cs:
        raw[z] = unary_union(cs).intersection(clip)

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

# 补空白：被汉的范围和海围住、在外扩范围以外、所以不在任何州里的陆地（州界在那里会断开），
# 按最近的治所补上
polity_points = [Point(st["geometry"]["coordinates"]) for e in entities.values()
                 if e["kind"] == "regime" and (st := state_at(e)) and st["geometry"].get("type") == "Point"]


def polygons(g):
    """几何里的面（相交的结果可能夹带线和点）"""
    return [p for q in getattr(g, "geoms", [g]) for p in getattr(q, "geoms", [q]) if p.geom_type == "Polygon" and p.area > 0]


covered = unary_union(list(raw.values()))
touching = covered.boundary.buffer(1e-7)
fill = {z: [] for z in raw}
filled = set()
small = 0
for c in polygons(land.difference(covered)):
    if c.intersects(frame.exterior.buffer(0.01)) or any(c.contains(pt) for pt in polity_points):
        continue  # 和框外相连，或者有周边政权：是真的「外面」
    if c.boundary.intersection(touching).length <= 0.01:
        continue  # 不挨着任何州的海岛
    for cell, (_, z, _) in zip(cells, seeds):
        if cell.intersects(c):
            for p in polygons(c.intersection(cell)):
                fill[z].append(p)
                filled.add(z)
    if c.area < 0.05:
        small += 1
        continue
    x0, y0, x1, y1 = c.bounds
    print(f"  补空白：东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f}，{c.area:.2f} 平方度，按最近的治所")
print(f"  补空白：另有 {small} 小块（近岸小岛、成山头等）")
for z, ps in fill.items():
    if ps:
        raw[z] = unary_union([raw[z], *ps])

# 各州放在一起简化：要求相邻两州的公共边逐点一致（先把坐标对齐到很细的格子上）
ids = list(raw)
coverage = shapely.set_precision([raw[z] for z in ids], GRID_DEG / 1000)
# 上面各步各自切割、合并，相邻两州的公共边上，有的顶点只在一边有：整理一遍，让公共边逐点一致（不补缝）
coverage = shapely.coverage_clean(coverage)
if not shapely.coverage_is_valid(coverage):
    raise SystemExit("各州的范围有重叠，或者公共边对不齐，没法一起简化")
zhou_geoms = shapely.set_precision(shapely.coverage_simplify(coverage, SIMPLIFY_DEG), GRID_DEG)
if not shapely.coverage_is_valid(zhou_geoms):
    raise SystemExit("简化以后各州的范围有重叠，或者公共边对不齐")

# 核对：每个治所点应当落在它所属的州里（简化以后州界会挪动约 1 公里，离州界很近的点可能落到邻州）；
# 和州的主体不相连、又挨着别的州的「飞地」，列出里面的治所点
zg = dict(zip(ids, zhou_geoms))
wrong, outside = [], 0
for pt, z, why in seeds:
    if zg[z].distance(pt) < 1e-9:
        continue
    other = next((o for o, g in zg.items() if g.distance(pt) < 1e-9), None)
    if other is None:
        outside += 1
    else:
        wrong.append(f"{why} 应属 {z}，落在 {other}")
print(f"核对：落在别的州里的治所点 {len(wrong)} 个；落在海岸线外、不在任何州里的 {outside} 个")
for w in wrong:
    print(f"  {w}")
for z, g in zg.items():
    parts = list(getattr(g, "geoms", [g]))
    main = max(parts, key=lambda x: x.area)
    for part in parts:
        if part is main:
            continue
        shared = sum(part.boundary.intersection(o.boundary).length for oz, o in zg.items() if oz != z)
        if shared > 0.01:
            inside = [why for pt, zz, why in seeds if zz == z and part.distance(pt) < 1e-9]
            c = part.representative_point()
            print(f"  飞地：{z} 在东经 {c.x:.2f}、北纬 {c.y:.2f} 有一块（约 {part.area * 111 * 111 * math.cos(math.radians(c.y)):.0f} 平方公里），"
                  f"里面的治所点：{'、'.join(inside) or '无'}")

features = []
for z, g in zip(ids, zhou_geoms):
    main = max(getattr(g, "geoms", [g]), key=lambda x: x.area)
    lp = polylabel(main, tolerance=0.05)
    features.append({
        "type": "Feature",
        "id": z,
        "properties": {
            "labelPoint": [round(lp.x, 3), round(lp.y, 3)],
            "changes": "约略范围，本站生成：用治所点做泰森多边形，治所点是各郡国的治所、本站录的县城，以及《郡国志》各县"
                       "在 CHGIS V6 里的县治点（坐标取自 CHGIS，只用来推算，不在地图上画）；每块按所属郡国 196 年的隶属归州（大体同《郡国志》），再按州合并，"
                       "用 Natural Earth 海岸线和「郡国治所外扩约 200 公里、县城外扩约 50 公里」的范围裁剪；"
                       "隔着海分到对岸、又和对岸别的州相连的小块，并给对岸那个州"
                       + ("；被汉和海围住、在外扩范围以外的空白，按最近的治所补上" if z in filled else "")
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


# 没简化的外缘：落在外扩范围边上的是陆上的外缘，其余是海岸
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
    print(f"  待定：东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f} 有一块陆地在外扩范围以外，被汉的范围和海围住，不在任何州里；这段外缘不画")
borders.append({
    "type": "Feature",
    "id": "han",
    "properties": {
        "border": "regime",
        "confidence": "approximate",
        "refs": ["han-196#han"],
        "changes": "本站生成：各州合起来的外缘在陆上的部分（郡国治所外扩约 200 公里、县城外扩约 50 公里的线），海岸不算；"
                   "是推算的，不是史料记载的界线。沿着线走，汉在左手边。",
    },
    "geometry": as_lines(frontier),
})
OUT_BORDERS.write_text(json.dumps({"type": "FeatureCollection", "features": borders}, ensure_ascii=False), encoding="utf-8")
n_zhou = sum(1 for b in borders if b["properties"]["border"] == "zhou")
print(f"界线：州与州之间 {n_zhou} 条，汉与外面之间 {len(frontier)} 段 → {OUT_BORDERS.relative_to(ROOT)}（{OUT_BORDERS.stat().st_size // 1024} KB）")

# 州的范围变了，「汉」的范围跟着重新合并
import build_han_extent  # noqa: E402（同一目录下的脚本）

build_han_extent.main()
