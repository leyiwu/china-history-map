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
from pathlib import Path

from shapely.geometry import Point

import voronoi_ranges  # 同一目录下的脚本：各年代共用的做法（上面的第 2–8 步）

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
SEEDS = ROOT / "data/local/county-seeds-196.geojson"
OUT = ROOT / "data/curated/generated/zhou-voronoi-196.geojson"
OUT_BORDERS = ROOT / "data/curated/generated/zhou-borders-196.geojson"
YEAR = 196
BUFFER_DEG = 1.8  # 郡国治所外扩约 200 公里（纬度方向）
COUNTY_BUFFER_DEG = 0.45  # 县城等其他治所点外扩约 50 公里：汉的外缘仍由郡国治所定，和只用郡国治所时基本一样
CLOSE_DEG = 2.5  # 先外扩再内缩，把相邻治所之间的空隙连起来
SAME_POINT_DEG = 0.005  # 约 500 米以内的两个治所点当作一处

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

# 周边政权与民族的点：里面有这些点的空白是真的「外面」，不补
polity_points = [Point(st["geometry"]["coordinates"]) for e in entities.values()
                 if e["kind"] == "regime" and (st := state_at(e)) and st["geometry"].get("type") == "Point"]

voronoi_ranges.build(
    seeds, radii, zhou_ids,
    polity_points=polity_points,
    close_deg=CLOSE_DEG,
    island_note_deg=2 * BUFFER_DEG,
    out_ranges=OUT,
    out_borders=OUT_BORDERS,
    range_changes=lambda z, filled: (
        "约略范围，本站生成：用治所点做泰森多边形，治所点是各郡国的治所、本站录的县城，以及《郡国志》各县"
        "在 CHGIS V6 里的县治点（坐标取自 CHGIS，只用来推算，不在地图上画）；每块按所属郡国 196 年的隶属归州（大体同《郡国志》），再按州合并，"
        "用 Natural Earth 海岸线和「郡国治所外扩约 200 公里、县城外扩约 50 公里」的范围裁剪；"
        "隔着海分到对岸、又和对岸别的州相连的小块，并给对岸那个州"
        + ("；被汉和海围住、在外扩范围以外的空白，按最近的治所补上" if filled else "")
        + "。"),
    unit_border_changes="本站生成：两州约略范围的公共边，是推算的，不是史料记载的界线。",
    regime_border=("han", ["han-196#han"],
                   "本站生成：各州合起来的外缘在陆上的部分（郡国治所外扩约 200 公里、县城外扩约 50 公里的线），海岸不算；"
                   "是推算的，不是史料记载的界线。沿着线走，汉在左手边。"),
    words={"unit": "州", "regime": "汉"},
)

# 州的范围变了，「汉」的范围跟着重新合并
import build_han_extent  # noqa: E402（同一目录下的脚本）

build_han_extent.main()
