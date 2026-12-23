"""今天还在的长城遗迹：1582 年图上「边墙」（长城）那条线。

明代的墙怎么走，还没有找到能公开使用、又标明年代的数据，所以画的是今天还在的遗迹，各个朝代的都有。
OpenStreetMap 上的长城是几千小段，这里接成线：
1. 名字、说明里写明是别的朝代的（秦、汉、齐、宋、金等）、新建的、存疑的不要；
2. 相隔不到 GAP_KM 的断口连起来，近的先连，每个头只连一次；
3. 连好以后还不到 SHORT_KM 的零碎小段不要；
4. 抹平小弯，坐标取三位小数。

输入：data/raw/osm/great-wall.json（ODbL，怎么下载见该目录 README）
输出：data/curated/generated/wall-remains.geojson（改编自 OpenStreetMap，也用 ODbL），一个要素，编号是记录的 id；
      properties.changes 写明线是怎么画出来的，显示在详情卡里

用法：.venv/bin/python scripts/build_wall_remains.py
"""

import json
import math
import re
from collections import defaultdict
from itertools import groupby
from pathlib import Path

from shapely.geometry import LineString
from shapely.ops import linemerge

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/raw/osm/great-wall.json"
OUT = ROOT / "data/curated/generated/wall-remains.geojson"

NOT_WANTED = re.compile("秦长城|齐长城|宋长城|明前|疑似|新建|荣誉墙|石壁")
OTHER_DYNASTY = re.compile("(Qin|Han|Jin) dynasty")
GAP_KM = 1
SHORT_KM = 1
SMOOTH_KM = 0.4

# 经纬度换成公里（按北纬 39 度折算东西方向，长城大多在这上下）
KX, KY = 111.32 * math.cos(math.radians(39)), 110.95


def join(lines):
    """把相隔不到 GAP_KM 的线头连起来。线头 2i 是第 i 条线的头，2i+1 是尾"""
    ends = [p for line in lines for p in (line[0], line[-1])]
    cells = defaultdict(list)
    for k, (x, y) in enumerate(ends):
        cells[int(x // GAP_KM), int(y // GAP_KM)].append(k)
    pairs = []
    for k, (x, y) in enumerate(ends):
        cx, cy = int(x // GAP_KM), int(y // GAP_KM)
        for q in (q for dx in (-1, 0, 1) for dy in (-1, 0, 1) for q in cells.get((cx + dx, cy + dy), ())):
            d = math.dist((x, y), ends[q])
            if q > k and q // 2 != k // 2 and d <= GAP_KM:
                pairs.append((d, k, q))

    group = list(range(len(lines)))  # 已经连在一起的线算一组，同一组的不再连，免得绕成圈

    def root(a):
        while group[a] != a:
            a = group[a]
        return a

    link = {}
    for _, k, q in sorted(pairs):
        a, b = root(k // 2), root(q // 2)
        if k not in link and q not in link and a != b:
            group[a] = b
            link[k], link[q] = q, k

    out, done = [], set()
    for start in range(len(ends)):
        if start in link or start // 2 in done:
            continue
        line, k = [], start
        while True:  # 从一个没有连别人的线头走到底：进这条线的这一头，出另一头，再到它连着的那条线
            done.add(k // 2)
            line += lines[k // 2] if k % 2 == 0 else lines[k // 2][::-1]
            if k ^ 1 not in link:
                break
            k = link[k ^ 1]
        out.append(line)
    if len(done) != len(lines):
        raise SystemExit("有的线没有接上")
    return out


def main():
    ways = [
        w for w in json.loads(SRC.read_text(encoding="utf-8"))["elements"]
        if len(w["geometry"]) > 1 and not NOT_WANTED.search(w["tags"]["name"]) and not OTHER_DYNASTY.search(w["tags"].get("description", ""))
    ]
    merged = linemerge([LineString([(p["lon"] * KX, p["lat"] * KY) for p in w["geometry"]]) for w in ways])
    lines = [LineString(c) for c in join([list(line.coords) for line in merged.geoms])]
    kept = [line.simplify(SMOOTH_KM, preserve_topology=False) for line in lines if line.length >= SHORT_KM]
    coords = [[list(p) for p, _ in groupby((round(x / KX, 3), round(y / KY, 3)) for x, y in line.coords)] for line in kept]
    coords = [c for c in coords if len(c) > 1]  # 围着一座小城的墙，抹平以后只剩一个点
    feature = {
        "type": "Feature",
        "id": "bianqiang",
        "properties": {
            "changes": f"画的是今天还在的长城遗迹（OpenStreetMap，2026-12 取，约 {round(len(ways), -2)} 小段接起来），不是 1582 年的走向。资料里大多没有写是哪一代修的，所以各个朝代的都有；"
            f"写明是秦、汉、齐、宋、金代的没有画。相隔不到 {GAP_KM} 公里的断口连了起来，不到 {SHORT_KM} 公里的零碎没有画，小弯抹平了。"
        },
        "geometry": {"type": "MultiLineString", "coordinates": coords},
    }
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(ways)} 段 → {len(coords)} 条，{sum(line.length for line in kept):.0f} 公里，{sum(map(len, coords))} 点 → {OUT.relative_to(ROOT)}，{OUT.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
