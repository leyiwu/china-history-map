"""按治所点推算一级政区的约略范围（泰森多边形法）和陆上的界线：各年代共用的部分。

各年代的脚本先收集治所点，再调用 build()：
  - scripts/build_zhou_voronoi.py：196 年的州
  - scripts/build_sheng_voronoi.py：1582 年的两京十三司

方法（详见各年代脚本开头的说明）：
  1. 对全部治所点做泰森多边形，每块归入点所属的一级政区，再合并
  2. 裁剪：陆地 ∩ 各点外扩一定距离（再把相邻的空隙连起来）的范围；没有治所点的大岛（约 1 万平方公里以上）不分给任何一级政区。
     给了界外的城的，它们在第 1 步也各占一格，这些格子不算，界线就落在两边的城中间；给了界外的大片地方的，也去掉
  3. 隔着海分到对岸、又和对岸别的一级政区连在一起的一块，并给对岸那个
  4. 补空白：被政权的范围和海围住、在外扩范围以外、不在任何一级政区里的陆地，按最近的治所点补上
  5. 放在一起简化（coverage simplify），相邻两块的公共边简化后仍然重合，不会出现缝或重叠
  6. 界线：两块的公共边是一级政区之间的界线；合起来的外缘里，落在外扩范围边上、挨着界外的格子或地方的，是政权与外面之间的界线，
     落在海岸上的不要。界线碰到海岸的一头再往海里伸约 5 公里：地图把界线画在海面之下，由底图的海岸盖齐，
     免得两份海岸线对不齐时留下缺口
  7. 核对：每个治所点应当落在它所属的一级政区里；落错的、和主体不相连的「飞地」，都打印出来
"""

import json
import math
import zipfile
from pathlib import Path

import numpy as np
import shapefile
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPoint, Point, box, mapping, shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polylabel, unary_union

ROOT = Path(__file__).resolve().parent.parent
SIMPLIFY_DEG = 0.01  # 简化容差（约 1 公里）
GRID_DEG = 0.0001  # 坐标取到万分之一度（约 10 米）
EXTEND_DEG = 0.05  # 界线在海岸处往海里多伸约 5 公里
ESTUARY_DEG = 0.03  # 江口的水面，江心两边约 3 公里当陆地算（见 build() 的 estuaries）
MIN_BORDER_DEG = 0.05  # 比约 5 公里还短的界线碎段不要
# 一级政区的名字放在哪里：挡住一座城的名字扣多少分由 label_towns 给；另外名字有多少落在范围外面、离边界多近也扣分，取扣得最少的
LABEL_OUT_COST = 100  # 名字全在范围外面（按打开时的大小算，见 LABEL_OPEN_ZOOM）
LABEL_EDGE_COST = 20  # 紧贴边界（在离边界最远的地方是 0）
LABEL_EDGE_MIN = 0.3  # 离边界至少要有最远处的几成
LABEL_OPEN_ZOOM = 3.65  # 电脑上打开时的级别（src/config.ts）
BIG_ISLAND_DEG2 = 1.0  # 约 1.2 万平方公里以上、又没有治所点的岛，不分给任何一级政区
FRAME = box(90, 5, 135, 50)


def load_land(frame=FRAME):
    """Natural Earth 1:10m 陆地（公有领域，见 data/raw/natural-earth/README.md），裁到框里"""
    with zipfile.ZipFile(ROOT / "data/raw/natural-earth/ne_10m_land.zip") as z:
        tmp = ROOT / "data/raw/natural-earth/_unzipped"
        z.extractall(tmp)
    r = shapefile.Reader(str(tmp / "ne_10m_land.shp"))
    return unary_union([shape(s.__geo_interface__).intersection(frame) for s in r.shapes()
                        if shape(s.__geo_interface__).intersects(frame)])


def polygons(g):
    """几何里的面（相交的结果可能夹带线和点）"""
    return [p for q in getattr(g, "geoms", [g]) for p in getattr(q, "geoms", [q]) if p.geom_type == "Polygon" and p.area > 0]


def line_parts(g):
    """几何里的线（两块的边界相交，可能还夹带孤立的点）"""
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


def name_box(zoom, chars, lat):
    """
    一级政区的名字放大到 zoom 时会挡住多大一片（经度、纬度，从中心算起的一半）：城的点落在这个框里，城名往哪边摆都会碰上它。
    字号照 src/theme.ts 的 zhouLabelSize、zhouLabelSpacing（3 级 15 像素、6 级 25 像素，字距 0.6 个字）和 src/MapView.tsx 的
    siteLabel（城名 4 级 11 像素、5 级 12 像素，离点 0.7 个字），那边改了这里要跟着改
    """
    px_per_deg = 512 * 2**zoom / 360
    size = 15 + 10 * min(max((zoom - 3) / 3, 0), 1)
    town = 11 + max(zoom - 4, 0)
    # 4：两个名字各留 2 像素的边；城名摆在点的上下时，字离点更近（MapLibre 按基线算，约 0.41 个字）；0.9：地图斜着看，南北压扁一点
    return ((chars * 1.6 * size / 2 + 4 - 0.7 * town) / px_per_deg,
            (1.2 * size / 2 + 4 - 0.41 * town) / (px_per_deg / math.cos(math.radians(lat)) * 0.9))


def place_name(area, chars, towns):
    """一级政区的名字（chars 个字）放在 area（一个面）里的哪一点：在 0.05 度一格的点里取扣分最少的。towns 见 build() 的 label_towns"""
    x0, y0, x1, y1 = area.bounds
    lat = (y0 + y1) / 2
    xs, ys = (a.ravel() for a in np.meshgrid(np.arange(x0, x1, 0.05), np.arange(y0, y1, 0.05)))
    shapely.prepare(area)
    inside = shapely.contains_xy(area, xs, ys)
    xs, ys = xs[inside], ys[inside]
    edge = shapely.distance(area.boundary, shapely.points(xs, ys))
    far = edge >= LABEL_EDGE_MIN * edge.max()
    xs, ys, edge = xs[far], ys[far], edge[far]
    cost = LABEL_EDGE_COST * (1 - edge / edge.max())
    for zoom, points, weight in towns:
        hx, hy = name_box(zoom, chars, lat)
        for p in points:
            cost += weight * ((abs(xs - p.x) < hx) & (abs(ys - p.y) < hy))
    hx, hy = name_box(LABEL_OPEN_ZOOM, chars, lat)
    spots = [(a * hx, b * hy) for a in np.linspace(-1, 1, 9) for b in (-1, 0, 1)]
    cost += LABEL_OUT_COST * sum(~shapely.contains_xy(area, xs + dx, ys + dy) for dx, dy in spots) / len(spots)
    i = int(np.argmin(cost))
    return Point(xs[i], ys[i])


def as_lines(lines):
    return mapping(lines[0] if len(lines) == 1 else MultiLineString(lines))


def build(seeds, radii, unit_ids, *, polity_points, close_deg, island_note_deg, out_ranges, out_borders,
          range_changes, unit_border_changes, regime_border, words, outside_points=(), outside_areas=(), estuaries=(),
          label_seats=None, label_towns=(), label_chars=None, frame=FRAME):
    """
    seeds：[(点, 一级政区 id, 说明)]；radii：每个点外扩多少度
    unit_ids：一级政区 id（决定输出的顺序）
    polity_points：周边政权与民族的点（里面有这些点的空白是真的「外面」，不补）
    close_deg：先外扩再内缩多少度，把相邻治所之间的空隙连起来
    island_note_deg：没有治所点的大岛，离治所点多近才打印出来
    range_changes(id, filled)：范围要素的 changes 说明；filled 表示补过空白
    unit_border_changes：一级政区之间的界线的说明
    regime_border：政权外缘那一条界线的 (id, refs, changes)
    words：打印用的叫法 {"unit": "州", "regime": "汉"}
    outside_points：界外的城（周边政权与民族的），可不给；outside_areas：界外的大片地方（多边形），可不给。怎么用见上面第 2 步
    estuaries：[线]，界线沿着走的江，可不给。海岸线数据把江口画成伸进陆地的窄海湾，界线到湾顶就断了；江在海湾里的那一段当陆地算，界线就跟到江的尽头
    label_seats：{一级政区 id: 治所点}，可不给。隔着海分成几块的，标签放在治所所在的那一块（如山东和辽东，标签要在山东）；
      没给的，放在最大的一块
    label_towns：[(从哪一级开始写名字, [点], 挡住一座扣多少分)]，可不给。一级政区的名字先摆，盖在城上，城名就出不来；
      按城名刚开始写的那一级算名字占多大（再放大只会更小），取挡得最少的地方。不给的，放在离边界最远的一点
    label_chars：{一级政区 id: 名字几个字}，给了 label_towns 就要给
    返回 {一级政区 id: 简化后的几何}
    """
    unit, regime = words["unit"], words["regime"]
    land = load_land(frame)
    if estuaries:
        land = unary_union([land, *[r.difference(land).buffer(ESTUARY_DEG, cap_style="flat") for r in estuaries]])
    land_parts = list(getattr(land, "geoms", [land]))
    mainland = max(land_parts, key=lambda g: g.area)
    big_islands = [g for g in land_parts if g is not mainland and g.area > BIG_ISLAND_DEG2
                   and not any(g.intersects(p) for p, _, _ in seeds)]
    for g in big_islands:
        c = g.representative_point()
        if g.distance(unary_union([p for p, _, _ in seeds])) < island_note_deg:
            print(f"  没有治所点的大岛，不分给任何{unit}：东经 {c.x:.1f}、北纬 {c.y:.1f}，约 {g.area * 111 * 111 * math.cos(math.radians(c.y)):.0f} 平方公里")
    land = unary_union([g for g in land_parts if not any(g is b for b in big_islands)])

    pts = MultiPoint([p for p, _, _ in seeds] + list(outside_points))
    # ordered=True：第 i 块就是第 i 个点的
    cells = list(shapely.voronoi_polygons(pts, extend_to=frame.buffer(5), ordered=True).geoms)
    cells, outside_cells = cells[:len(seeds)], cells[len(seeds):]
    reach = unary_union([p.buffer(r, quad_segs=16) for (p, _, _), r in zip(seeds, radii)]).buffer(close_deg).buffer(-close_deg)
    clip = land.intersection(reach)
    beyond = unary_union([*outside_cells, *outside_areas]) if outside_cells or outside_areas else None
    if beyond is not None:
        clip = clip.difference(beyond)

    by_unit = {z: [] for z in unit_ids}
    for cell, (_, z, _) in zip(cells, seeds):
        by_unit[z].append(cell)

    raw = {}
    for z, cs in by_unit.items():
        if cs:
            raw[z] = unary_union(cs).intersection(clip)

    # 泰森多边形不管海：隔着海分到对岸、又和对岸别的一级政区连在一起的一块（如东莱郡的格子越过渤海，落到辽东半岛南端），
    # 并给对岸那个（取公共边最长的）。不和别的相连的海岛，照旧留在原来的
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

    # 补空白：被政权的范围和海围住、在外扩范围以外、所以不在任何一级政区里的陆地（界线在那里会断开），按最近的治所补上
    covered = unary_union(list(raw.values()))
    touching = covered.boundary.buffer(1e-7)
    fill = {z: [] for z in raw}
    filled = set()
    small = 0
    for c in polygons(land.difference(covered)):
        if c.intersects(frame.exterior.buffer(0.01)) or any(c.contains(pt) for pt in polity_points):
            continue  # 和框外相连，或者有周边政权：是真的「外面」
        if c.boundary.intersection(touching).length <= 0.01:
            continue  # 不挨着任何一级政区的海岛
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

    # 放在一起简化：要求相邻两块的公共边逐点一致（先把坐标对齐到很细的格子上）
    ids = list(raw)
    coverage = shapely.set_precision([raw[z] for z in ids], GRID_DEG / 1000)
    # 上面各步各自切割、合并，相邻两块的公共边上，有的顶点只在一边有：整理一遍，让公共边逐点一致（不补缝）
    coverage = shapely.coverage_clean(coverage)
    if not shapely.coverage_is_valid(coverage):
        raise SystemExit(f"各{unit}的范围有重叠，或者公共边对不齐，没法一起简化")
    unit_geoms = shapely.set_precision(shapely.coverage_simplify(coverage, SIMPLIFY_DEG), GRID_DEG)
    if not shapely.coverage_is_valid(unit_geoms):
        raise SystemExit(f"简化以后各{unit}的范围有重叠，或者公共边对不齐")

    # 核对：每个治所点应当落在它所属的一级政区里（简化以后界线会挪动约 1 公里，离界线很近的点可能落到邻近的）；
    # 和主体不相连、又挨着别的一级政区的「飞地」，列出里面的治所点
    zg = dict(zip(ids, unit_geoms))
    wrong, outside = [], 0
    for pt, z, why in seeds:
        if zg[z].distance(pt) < 1e-9:
            continue
        other = next((o for o, g in zg.items() if g.distance(pt) < 1e-9), None)
        if other is None:
            outside += 1
        else:
            wrong.append(f"{why} 应属 {z}，落在 {other}")
    print(f"核对：落在别的{unit}里的治所点 {len(wrong)} 个；落在海岸线外、不在任何{unit}里的 {outside} 个")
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
    for z, g in zip(ids, unit_geoms):
        parts = list(getattr(g, "geoms", [g]))
        seat = (label_seats or {}).get(z)
        main = min(parts, key=lambda x: x.distance(seat)) if seat is not None else max(parts, key=lambda x: x.area)
        lp = place_name(main, label_chars[z], label_towns) if label_towns else polylabel(main, tolerance=0.05)
        features.append({
            "type": "Feature",
            "id": z,
            "properties": {"labelPoint": [round(lp.x, 3), round(lp.y, 3)], "changes": range_changes(z, z in filled)},
            "geometry": mapping(g),
        })

    out_ranges.parent.mkdir(parents=True, exist_ok=True)
    out_ranges.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(features)} 个{unit} → {out_ranges.relative_to(ROOT)}（{out_ranges.stat().st_size // 1024} KB）")

    # ---- 界线 ----
    # 没简化的外缘：落在外扩范围边上、挨着界外的，是陆上的外缘，其余是海岸
    reach_edge = (reach.boundary if beyond is None else unary_union([reach.boundary, beyond.boundary])).buffer(1e-6)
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
        """一圈外缘里连续落在陆上外缘的几段（按外缘的走向，政权在左手边）"""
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

    stem = out_ranges.name.removesuffix(".geojson")
    borders = []
    for (za, ga), (zb, gb) in [(a, b) for i, a in enumerate(zip(ids, unit_geoms)) for b in list(zip(ids, unit_geoms))[i + 1:]]:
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
                "refs": [f"{stem}#{za}", f"{stem}#{zb}"],
                "changes": unit_border_changes,
            },
            "geometry": as_lines(lines),
        })

    # 政权以外的陆地，分成一块一块：和框外相连的（北边草原、西边高原、南边中南半岛），或者里面有周边政权与民族的点（如朝鲜半岛南部的三韩），
    # 是真的「外面」，这一段外缘画成政权与外面之间的界线；被政权的范围和海围住、里面又没有别的政权的小块，上面「补空白」已经分好，
    # 万一还剩（比如以后加了新的治所），不画界线，列出来待定
    outside = land.difference(unary_union(coverage))
    pockets = [c for c in getattr(outside, "geoms", [outside])
               if not c.intersects(frame.exterior.buffer(0.01)) and not any(c.contains(pt) for pt in polity_points)]
    pocket_zone = unary_union(pockets).buffer(0.03) if pockets else None

    def borders_pocket(run):
        return pocket_zone is not None and run.difference(pocket_zone).length < 0.2 * run.length

    outline = unary_union(unit_geoms)
    frontier, skipped = [], []
    for poly in getattr(outline, "geoms", [outline]):
        poly = orient(poly, 1.0)  # 外圈逆时针、内圈顺时针：沿着走，政权都在左手边
        for ring in [poly.exterior, *poly.interiors]:
            for r in frontier_runs(ring):
                (skipped if borders_pocket(r) else frontier).append(r)
    frontier = [extend_to_sea(r, both=True) for r in frontier]
    for r in skipped:
        x0, y0, x1, y1 = r.bounds
        print(f"  待定：东经 {x0:.1f}–{x1:.1f}、北纬 {y0:.1f}–{y1:.1f} 有一块陆地在外扩范围以外，被{regime}的范围和海围住，不在任何{unit}里；这段外缘不画")
    rid, refs, rchanges = regime_border
    borders.append({
        "type": "Feature",
        "id": rid,
        "properties": {"border": "regime", "confidence": "approximate", "refs": refs, "changes": rchanges},
        "geometry": as_lines(frontier),
    })
    out_borders.write_text(json.dumps({"type": "FeatureCollection", "features": borders}, ensure_ascii=False), encoding="utf-8")
    n_unit = sum(1 for b in borders if b["properties"]["border"] == "zhou")
    print(f"界线：{unit}与{unit}之间 {n_unit} 条，{regime}与外面之间 {len(frontier)} 段 → {out_borders.relative_to(ROOT)}（{out_borders.stat().st_size // 1024} KB）")
    return zg
