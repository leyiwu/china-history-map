"""拿 CHGIS V6 1582 年的府级多边形，逐省核对本站推算的两京十三司范围。

只在本机跑、只打印差别：CHGIS 多边形不进 git、不部署，也不拿来改我们的范围（见 data/SOURCES.md §1）。
输入：
  - data/raw/chgis/v6_time_pref_pgn_utf_wgs84.zip（CHGIS V6 府级时间序列多边形，每个府一个面，已把属州、县合在里面）
  - data/local/ming-pref-prov-1582.json（scripts/build_ming_seeds.py 生成：每个多边形按《明史·地理志》归哪一省）
  - data/curated/generated/sheng-voronoi-1582.geojson
CHGIS 1582 年没有辽东的多边形，辽东没法这样比；另外拿《明史·地理志》每一省写的四至逐条核对（LIMITS）。

用法：.venv/bin/python scripts/check_sheng_1582.py [--svg 输出.svg]
"""

import json
import sys
import tempfile
import zipfile
from pathlib import Path

import numpy as np
import shapefile
from shapely import transform
from shapely.geometry import shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
YEAR = 1582
PGN = ROOT / "data/raw/chgis/v6_time_pref_pgn_utf_wgs84.zip"
PROV = ROOT / "data/local/ming-pref-prov-1582.json"
OURS = ROOT / "data/curated/generated/sheng-voronoi-1582.geojson"
LIST_KM2 = 600  # 差别大于这个面积的才列出来
SEEDS = ROOT / "data/local/ming-seeds-1582.geojson"

# 《明史·地理志》（卷四十至四十六）每一省写的四至：（省，方向，地方，和谁交界）。交界写「外」的是明以外，写「海」的是海。
# 没有治所点的（辽海、五岭、九疑、太湖、鸭绿江等）不在这里查
LIMITS = [
    ("bei-zhili", "北", "宣府镇", ["外"]), ("bei-zhili", "南", "东明", ["shandong", "henan"]), ("bei-zhili", "西", "阜平", ["shanxi"]),
    ("nan-zhili", "北", "丰", ["shandong", "henan"]), ("nan-zhili", "北", "沛", ["shandong", "henan"]),
    ("nan-zhili", "西", "英山", ["henan", "huguang"]), ("nan-zhili", "南", "婺源", ["zhejiang", "jiangxi"]),
    ("shandong", "南", "沂州", ["nan-zhili"]), ("shandong", "北", "海丰", ["bei-zhili"]), ("shandong", "西", "定陶", ["bei-zhili", "henan"]),
    ("shanxi", "北", "大同府", ["外"]), ("shanxi", "东", "平定州", ["bei-zhili"]), ("shanxi", "西南", "蒲州", ["shaanxi", "henan"]),
    ("henan", "北", "武安", ["bei-zhili", "shanxi"]), ("henan", "南", "信阳州", ["nan-zhili", "huguang"]),
    ("henan", "东", "永城", ["shandong", "nan-zhili"]), ("henan", "西", "陕州", ["shanxi", "shaanxi"]),
    ("shaanxi", "东", "华阴", ["henan", "shanxi"]), ("shaanxi", "南", "紫阳", ["huguang", "sichuan"]),
    ("shaanxi", "北", "榆林卫", ["外"]), ("shaanxi", "西", "肃州卫", ["外"]),
    ("sichuan", "北", "广元", ["shaanxi"]), ("sichuan", "东", "巫山", ["huguang"]), ("sichuan", "南", "乌撒军民府", ["guizhou", "yunnan"]),
    ("sichuan", "南", "东川军民府", ["guizhou", "yunnan"]), ("sichuan", "西", "茂州", ["外"]),
    ("jiangxi", "北", "九江府", ["nan-zhili", "huguang"]), ("jiangxi", "东", "玉山", ["zhejiang"]),
    ("jiangxi", "南", "安远", ["fujian", "guangdong"]), ("jiangxi", "西", "永宁", ["huguang"]),
    ("huguang", "北", "均州", ["henan", "shaanxi"]), ("huguang", "南", "宁远", ["guangdong", "guangxi"]),
    ("huguang", "东", "蕲州", ["nan-zhili", "jiangxi"]), ("huguang", "西", "施州卫军民指挥使司", ["sichuan", "guizhou"]),
    ("zhejiang", "西", "开化", ["nan-zhili"]), ("zhejiang", "南", "平阳", ["fujian"]), ("zhejiang", "北", "湖州府", ["nan-zhili"]),
    ("fujian", "西", "汀州府", ["jiangxi"]), ("fujian", "南", "诏安", ["guangdong"]), ("fujian", "北", "浦城", ["zhejiang"]),
    ("guangdong", "东", "潮州府", ["fujian"]), ("guangdong", "西", "钦州", ["guangxi"]), ("guangdong", "北", "南雄府", ["jiangxi"]),
    ("guangxi", "北", "怀远", ["huguang", "guizhou"]), ("guangxi", "东", "梧州府", ["guangdong"]),
    ("guangxi", "西", "太平府", ["外"]), ("guangxi", "南", "博白", ["guangdong"]),
    ("yunnan", "北", "永宁府", ["sichuan"]), ("yunnan", "东", "广南府", ["guangxi"]), ("yunnan", "西", "干崖", ["外"]),
    ("guizhou", "北", "铜仁府", ["huguang", "sichuan"]), ("guizhou", "南", "镇宁州", ["guangxi", "yunnan"]),
    ("guizhou", "东", "黎平府", ["huguang", "guangxi"]), ("guizhou", "西", "普安州", ["yunnan", "sichuan"]),
]


def check_limits(ours):
    """四至：写到的地方应当在本省里，离写的那个邻省（或外缘）不远"""
    seeds = [(f["properties"], km(shape(f["geometry"]))) for f in json.loads(SEEDS.read_text(encoding="utf-8"))["features"]]
    full = lambda x: next(i for i in ours if i.split("-buzhengsi")[0] == x)
    edge = unary_union(list(ours.values())).boundary
    print("\n《明史》的四至：地方 → 离写的邻省（外：离外缘）多少公里；离得远的（超过 100 公里）标 ✗")
    for prov, d, place, nb in LIMITS:
        i = full(prov)
        ps = [(a, p) for a, p in seeds if a["prov"] == i and (a["name"] == place or a.get("chgis_name") in (place, place + "县", place + "宣抚司"))]
        if not ps:
            print(f"  ?  {prov} {d}至{place}：没有治所点")
            continue
        p = ps[0][1]
        ds = [(n, edge.distance(p) if n == "外" else ours[full(n)].distance(p)) for n in nb]
        inside = ours[i].distance(p) < 1
        bad = not inside or max(x for _, x in ds) > 100
        print(f"  {'✗' if bad else '✓'}  {prov} {d}至{place}{'' if inside else '（不在本省里）'}：" + "、".join(f"{n} {x:.0f}" for n, x in ds))


# 球面的 Albers 等积投影（标准纬线 25°、47°，中央经线 105°）：面积直接用平方公里算
R = 6371.0
S1, S2, S0 = (np.sin(np.radians(d)) for d in (25, 47, 35))
N = (S1 + S2) / 2
C = 1 - S1**2 + 2 * N * S1
RHO0 = R * np.sqrt(C - 2 * N * S0) / N


def KM(x, y):
    rho = R * np.sqrt(C - 2 * N * np.sin(np.radians(y))) / N
    t = N * np.radians(np.asarray(x) - 105)
    return rho * np.sin(t), RHO0 - rho * np.cos(t)


def LL(x, y):
    x, y = np.asarray(x), RHO0 - np.asarray(y)
    return 105 + np.degrees(np.arctan2(x, y)) / N, np.degrees(np.arcsin((C - (np.hypot(x, y) * N / R) ** 2) / (2 * N)))


def km(g):
    return transform(g, KM, interleaved=False)


def polys(g):
    return [p for q in getattr(g, "geoms", [g]) for p in getattr(q, "geoms", [q]) if p.geom_type == "Polygon"]


def load_prefs():
    prov = json.loads(PROV.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as tmp:
        zipfile.ZipFile(PGN).extractall(tmp)
        r = shapefile.Reader(str(next(Path(tmp).rglob("*.shp"))), encoding="utf-8")
        out = []
        for sr in r.iterShapeRecords():
            a = sr.record.as_dict()
            if not a["BEG_YR"] <= YEAR <= a["END_YR"]:
                continue
            p = prov.get(str(int(a["SYS_ID"])))
            out.append((a["NAME_CH"], p["prov"] if p else None, km(shape(sr.shape.__geo_interface__)).buffer(0)))
    return out


def where(g, prefs):
    """一块差别在哪里：中心的经纬度，压着的 CHGIS 府"""
    c = transform(g.representative_point(), LL, interleaved=False)
    names = sorted(((p.intersection(g).area, n) for n, _, p in prefs if p.intersects(g)), reverse=True)
    return f"东经 {c.x:.1f}、北纬 {c.y:.1f}" + (f"（{'、'.join(n for a, n in names[:4] if a > 100)}）" if names else "")


def main(ranges=None):
    if not PGN.exists() or not PROV.exists():
        raise SystemExit("缺少 CHGIS 府级多边形或 data/local/ming-pref-prov-1582.json，没法比对")
    if ranges is None:
        ranges = {f["id"]: shape(f["geometry"]) for f in json.loads(OURS.read_text(encoding="utf-8"))["features"]}
    ours = {i: km(g).buffer(0) for i, g in ranges.items()}
    prefs = load_prefs()
    print(f"\n和 CHGIS {YEAR} 年的 {len(prefs)} 个府级多边形比（没有归到省的：{'、'.join(n for n, p, _ in prefs if not p) or '无'}）")
    theirs = {i: unary_union([g for _, p, g in prefs if p == i]) for i in ours}
    all_theirs, all_ours = unary_union([g for _, p, g in prefs if p]), unary_union(list(ours.values()))
    print(f"{'':24}{'本站':>9}{'CHGIS':>9}{'重合':>9}{'重合率':>7}{'只在本站':>9}{'只在CHGIS':>9}  （平方公里；重合率 = 重合 ÷ 合起来的面积）")
    for i in ours:
        a, b = ours[i], theirs[i]
        x = a.intersection(b).area
        print(f"{i:24}{a.area:9.0f}{b.area:9.0f}{x:9.0f}{x / a.union(b).area:7.0%}{a.area - x:9.0f}{b.area - x:9.0f}")
    x = all_ours.intersection(all_theirs).area
    print(f"{'合计':22}{all_ours.area:9.0f}{all_theirs.area:9.0f}{x:9.0f}{x / all_ours.union(all_theirs).area:7.0%}{all_ours.area - x:9.0f}{all_theirs.area - x:9.0f}")

    print(f"\n两边都在明的范围里、归省不同的（大于 {LIST_KM2} 平方公里）：")
    diff = [(g.area, i, j, g) for i in ours for j in ours if i != j for g in polys(ours[i].intersection(theirs[j])) if g.area > LIST_KM2]
    for area, i, j, g in sorted(diff, key=lambda t: -t[0]):
        print(f"  {area:6.0f}  本站归 {i}，CHGIS 归 {j}：{where(g, prefs)}")
    print("\nCHGIS 有、本站在明以外的：")
    for g in sorted(polys(all_theirs.difference(all_ours)), key=lambda g: -g.area):
        if g.area > LIST_KM2:
            print(f"  {g.area:6.0f}  {where(g, prefs)}")
    print("\n本站有、CHGIS 没有的：")
    for g in sorted(polys(all_ours.difference(all_theirs)), key=lambda g: -g.area):
        if g.area > LIST_KM2:
            i = max(ours, key=lambda k: ours[k].intersection(g).area)
            print(f"  {g.area:6.0f}  {i}：{where(g, prefs)}")
    check_limits(ours)
    return ours, theirs, prefs


def svg(out, ours, prefs):
    """画一张对照图（只在本机看）：本站各省填色，CHGIS 府界灰线、省界红线"""
    x0, y0, x1, y1 = unary_union(list(ours.values()) + [g for _, p, g in prefs if p]).bounds
    k = 1800 / (x1 - x0)
    path = lambda g: "".join("M" + "L".join(f"{(x - x0) * k:.1f},{(y1 - y) * k:.1f}" for x, y in r.coords) + "Z"
                             for p in polys(g) for r in [p.exterior, *p.interiors])
    colors = "#f3c9a5 #c9d8a8 #a9cfd8 #d3bfe0 #f0e0a0 #e7b8b8 #b9d6c0 #c6c9ea".split()
    parts = [f'<path d="{path(g.simplify(1))}" fill="{colors[n % 8]}" fill-rule="evenodd" stroke="#444" stroke-width="1.5"/>' for n, g in enumerate(ours.values())]
    parts += [f'<path d="{path(g.simplify(2))}" fill="none" stroke="#8888" stroke-width=".7"/>' for _, p, g in prefs if p]
    parts += [f'<path d="{path(unary_union([g.buffer(.5) for _, p, g in prefs if p == i]).simplify(2))}" fill="none" stroke="#d00" stroke-width="2"/>' for i in ours]
    h = max((y1 - y0) * k, 1800)
    Path(out).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {h:.0f} {h:.0f}" width="{h:.0f}" height="{h:.0f}"><rect width="100%" height="100%" fill="#fff"/>{"".join(parts)}</svg>', encoding="utf-8")


if __name__ == "__main__":
    o, _, pr = main()
    if "--svg" in sys.argv:
        svg(sys.argv[sys.argv.index("--svg") + 1], o, pr)
