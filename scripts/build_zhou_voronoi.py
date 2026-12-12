"""按郡国治所点生成十三州的约略范围（泰森多边形法）。

输入（都是 public 层数据，不直接读 CHGIS 原始文件）：
  - data/curated/entities/*.json：郡国（part_of → 州）及其治所坐标
  - data/curated/extracts/chgis-xuzhou-196.geojson：徐州四郡国的 CHGIS 多边形（单条引用）
  - data/raw/natural-earth/ne_10m_land.zip：海岸线（公有领域，见该目录 README）
输出：
  - data/curated/generated/zhou-voronoi-196.geojson
  - data/curated/generated/han-196.geojson（结尾调用 build_han_extent.py，把十三州合并成「汉」）

方法：
  1. 每个郡国取 196 年的治所点；郡国本身是多边形的，取它 seat_of 关系指向的城址点
  2. 对全部治所点做泰森多边形，每块归入该郡国所属的州，再按州合并
  3. 裁剪：陆地 ∩ 各治所点外扩约 200 公里（再把相邻的空隙连起来）的范围
  4. 徐州：并入 CHGIS 多边形，其他州扣除这块
"""

import json
import zipfile
from pathlib import Path

import shapefile
from shapely.geometry import MultiPoint, Point, Polygon, box, mapping, shape
from shapely.ops import polylabel, unary_union, voronoi_diagram

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
OUT = ROOT / "data/curated/generated/zhou-voronoi-196.geojson"
YEAR = 196
BUFFER_DEG = 1.8  # 约 200 公里（纬度方向）
CLOSE_DEG = 2.5  # 先外扩再内缩，把相邻治所之间的空隙连起来
SIMPLIFY_DEG = 0.01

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

features = []
for z, cs in by_zhou.items():
    if not cs:
        continue
    g = unary_union(cs).intersection(clip)
    if z == "xuzhou-cishibu":
        g = fill_holes(unary_union([g, xuzhou_chgis]))
    else:
        g = g.difference(xuzhou_chgis)
    g = g.simplify(SIMPLIFY_DEG, preserve_topology=True).buffer(0)
    main = max(getattr(g, "geoms", [g]), key=lambda x: x.area)
    lp = polylabel(main, tolerance=0.05)
    features.append({
        "type": "Feature",
        "id": z,
        "properties": {
            "labelPoint": [round(lp.x, 3), round(lp.y, 3)],
            "changes": "约略范围，本站生成：按郡国治所点做泰森多边形，按《郡国志》隶属关系合并为州，"
                       "用 Natural Earth 海岸线和治所外扩约 200 公里的范围裁剪"
                       + ("；并入 CHGIS 徐州四郡国多边形。" if z == "xuzhou-cishibu" else "。"),
        },
        "geometry": mapping(g),
    })

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False))
print(f"{len(features)} 个州 → {OUT.relative_to(ROOT)}（{OUT.stat().st_size // 1024} KB）")

# 十三州变了，「汉」的范围跟着重新合并
import build_han_extent  # noqa: E402（同一目录下的脚本）

build_han_extent.main()
