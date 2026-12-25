"""1582 年画出湖面的五个湖：太湖、鄱阳湖、巢湖、西海（今青海湖）、捕鱼儿海（今贝尔湖），照今天的湖面画，抹平小弯。

别的湖今天的大小、形状和明代差得多（洞庭湖、洪泽湖、滇池等），或者已经没有了（南旺湖、大陆泽等），只标一个点，见各自的记录。

输入：data/raw/natural-earth/ne_10m_lakes.zip（公有领域，见该目录 README）
输出：data/curated/generated/lakes-1582.geojson，一个湖一个要素，编号就是记录的 id；
      properties.labelPoint 是湖名写在哪里，properties.changes 写明湖面是怎么画出来的，显示在详情卡里

用法：.venv/bin/python scripts/build_ming_lakes.py
"""

import json
import zipfile
from pathlib import Path

import shapefile
from shapely.geometry import MultiPolygon, Point, Polygon, mapping, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/natural-earth"
OUT = ROOT / "data/curated/generated/lakes-1582.geojson"
NAME = "ne_10m_lakes"

SMOOTH_DEG = 0.006  # 抹平小弯的程度（约 600 米）
SMALLEST_DEG2 = 0.0005  # 比这还小的岛和零碎水面不要（约 5 平方公里）

# 记录的 id →（Natural Earth 里的名字，湖名写在哪里：湖面中间）
LAKES = {
    "zhenze": ("Tai Hu", (120.15, 31.25)),
    "poyanghu-ming": ("Poyang Hu", (116.25, 29.15)),
    "chaohu": ("Chao Hu", (117.5227, 31.5282)),
    "xihai-ming": ("Qinghai Hu", (100.0, 37.0)),
    "buyuer-hai": ("Buyr Nuur", (117.69, 47.81)),
}
# 城就在湖边、湖面抹平以后会压到城的，把城四周约 1 公里从湖面里去掉：湖 → 城的记录 id
TOWN_ON_SHORE = {"poyanghu-ming": "hukou"}
TOWN_DEG = 0.01


def main():
    with zipfile.ZipFile(RAW / f"{NAME}.zip") as z:
        z.extractall(RAW / "_unzipped")
    names = {n for n, _ in LAKES.values()}
    today = {}
    for sr in shapefile.Reader(str(RAW / "_unzipped" / f"{NAME}.shp"), encoding="utf-8", encodingErrors="replace").iterShapeRecords():
        if sr.record["name"] in names:
            today[sr.record["name"]] = shape(sr.shape.__geo_interface__)
    if names - set(today):
        raise SystemExit(f"今天的湖泊数据里没有：{sorted(names - set(today))}")

    def ring(r):
        return [(round(x, 3), round(y, 3)) for x, y in r.coords]

    features = []
    for rid, (name, at) in LAKES.items():
        g = today[name].simplify(SMOOTH_DEG)
        if rid in TOWN_ON_SHORE:
            town = json.loads((ROOT / f"data/curated/entities/{TOWN_ON_SHORE[rid]}.json").read_text(encoding="utf-8"))
            at_town = next(s for s in town["states"] if s["begin"] <= 1582 <= s["end"])["geometry"]["coordinates"]
            g = g.difference(Point(at_town).buffer(TOWN_DEG, 4))
        parts = [
            Polygon(ring(p.exterior), [ring(h) for h in p.interiors if Polygon(h).area > SMALLEST_DEG2])
            for p in getattr(g, "geoms", [g])
            if p.area > SMALLEST_DEG2
        ]
        lake = parts[0] if len(parts) == 1 else MultiPolygon(parts)
        if not lake.is_valid:
            raise SystemExit(f"{rid}：抹平以后湖岸自己相交了")
        if not lake.contains(Point(at)):
            raise SystemExit(f"{rid}：湖名的位置不在湖面上")
        features.append({
            "type": "Feature", "id": rid,
            "properties": {
                "changes": "湖面照今天的画（Natural Earth 1:10m，公有领域），小弯抹平了；当时的湖面范围和岸线待考。",
                "labelPoint": list(at),
            },
            "geometry": mapping(lake),
        })
        print(f"{rid:16s}{len(parts)} 块，{sum(len(p.exterior.coords) + sum(len(h.coords) for h in p.interiors) for p in parts)} 点")
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(features)} 个湖 → {OUT.relative_to(ROOT)}，{OUT.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
