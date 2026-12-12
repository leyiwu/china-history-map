"""把十三州的约略范围合并成「汉」的约略范围，地图用它铺一层底色。

输入：data/curated/generated/zhou-voronoi-196.geojson（scripts/build_zhou_voronoi.py 生成）
输出：data/curated/generated/han-196.geojson（一个要素，id 为 han）

合并方法：
  1. 十三州各自简化过，相邻两州的边不完全重合，先各向外扩约 1 公里再合并、再缩回，把细缝补上
  2. 去掉面积很小的洞（缝补完剩下的碎片），陆地上的大洞保留；去掉很小的岛（底色铺在海面下，看不出来）
  3. 坐标取到千分之一度（约 100 米），够底色用
  4. 标签位置取最大一块的「离边界最远点」（polylabel）

重新生成十三州以后，要再跑一次这个脚本（build_zhou_voronoi.py 结尾会自动调用）。
"""

import json
from pathlib import Path

import shapely
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.ops import polylabel, unary_union

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/curated/generated/zhou-voronoi-196.geojson"
OUT = ROOT / "data/curated/generated/han-196.geojson"
SEAL_DEG = 0.01  # 约 1 公里：比各州简化的容差（0.01 度）略大即可
MIN_HOLE_DEG2 = 0.05  # 小于约 500 平方公里的洞视为缝隙碎片
MIN_PART_DEG2 = 0.002  # 小于约 20 平方公里的岛不要
SIMPLIFY_DEG = 0.01


def drop_small_bits(g):
    parts = [p for p in getattr(g, "geoms", [g]) if p.area >= MIN_PART_DEG2]
    kept = [Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area >= MIN_HOLE_DEG2]) for p in parts]
    return MultiPolygon(kept) if len(kept) > 1 else kept[0]


def main():
    zhou = json.loads(SRC.read_text(encoding="utf-8"))["features"]
    merged = unary_union([shape(f["geometry"]).buffer(SEAL_DEG, quad_segs=4) for f in zhou]).buffer(-SEAL_DEG, quad_segs=4)
    merged = drop_small_bits(merged).simplify(SIMPLIFY_DEG, preserve_topology=True)
    merged = shapely.set_precision(merged, 0.001)
    main_part = max(getattr(merged, "geoms", [merged]), key=lambda p: p.area)
    lp = polylabel(main_part, tolerance=0.05)
    feature = {
        "type": "Feature",
        "id": "han",
        "properties": {
            "labelPoint": [round(lp.x, 3), round(lp.y, 3)],
            "changes": "约略范围，本站生成：由十三州的约略范围合并而成（十三州的做法见各州记录）。",
        },
        "geometry": mapping(merged),
    }
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False), encoding="utf-8")
    parts = getattr(merged, "geoms", [merged])
    holes = sum(len(p.interiors) for p in parts)
    print(f"汉：{len(parts)} 块，{holes} 个洞，标签位置 {feature['properties']['labelPoint']} → {OUT.relative_to(ROOT)}（{OUT.stat().st_size // 1024} KB）")


if __name__ == "__main__":
    main()
