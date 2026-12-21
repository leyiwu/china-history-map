"""给《郡国志》的县找 CHGIS 的县治点，作为推算州界用的点（只留本机）。

按 CHGIS 回信（2026-12-12，要点见 data/SOURCES.md §1）：用 CHGIS 的点推算出来的结果（州的约略范围）可以公开；
这里整批摘出的县治点只是推算用的中间数据，放 data/local/，不进 git、不部署。

用法：.venv/bin/python scripts/build_county_seeds.py
输入：
  - data/local/jgz-counties.json：《郡国志》的县名表（node scripts/jgz_counties.mjs）
  - data/raw/chgis/v6_time_cnty_pts_utf_wgs84.zip、v6_time_pref_pgn_utf_wgs84.zip：CHGIS（用户本人下载）
  - data/curated/entities/*.json：本站的郡国记录（郡国属哪个州；CHGIS 没有这个郡国的多边形时，用它的治所）
输出：
  - data/local/county-seeds-196.geojson：每个对上的县一个点，带县名、郡国和州的 id
  - data/local/county-seeds-196.txt：对不上、拿不准的清单

怎么对：
  1. 县名相同（都转成简体，去掉「县」「侯国」「道」后缀，几个异体字当作同一个字）、《郡国志》那时候（约 140 年）
     有效的 CHGIS 县治点：县属哪个郡国、哪个州按《郡国志》，位置也取同一时候的；140 年没有的，退一步找 196 年有效的
     （CHGIS 常在 190 年前后把一个县拆成两条记录，位置多半没变；141 年以后才开始的记录列进清单）
  2. 同名的县不少，要落在这个郡国附近：
     - CHGIS 有这个郡国 140 年或 196 年的多边形的（只有南边和徐州一带十几个），先认多边形里或旁边约 30 公里以内的；
       属国另外也认它所出的郡
     - 没有多边形、或者多边形附近没有的，认离本站这个郡国的治所不太远的：《郡国志》里只有这一个县叫这个名字的，
       约 650 公里以内；别的郡国也有同名的县，约 450 公里以内，而且这个点要离本郡国的治所更近
     - 暂不用的（HOLD），列进清单
  3. 剩下不止一个、彼此又相距超过约 10 公里的（多是 CHGIS 同一个县有两条记录），先取落在郡国多边形里的，
     否则取离郡国治所最近的，列进清单
坐标取 CHGIS 记录里的 X_COOR、Y_COOR 字段（本站的单条记录也是这样取的）：东汉有效的县治点里有约一百条，shapefile 图形里的点
和这两个字段相差超过 5 公里，字段和记录写的今址对得上，图形里的点不对（如鄳县的图形点在今漯河一带，今址和字段都在今罗山）。
也有反过来的：字段不对、图形里的点和今址对得上，这几条用图形里的点，见 SHAPE_POINT。
CHGIS 在东汉这一段缺得不少（196 年有效的县治点约一千个，郡国多边形只有十几个），对不上的县列进清单，不硬凑。
"""

from __future__ import annotations

import json
import tempfile
import zipfile
from pathlib import Path

import shapefile  # pyshp
import shapely
from shapely.geometry import Point, mapping, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/chgis"
ENT = ROOT / "data/curated/entities"
JGZ = ROOT / "data/local/jgz-counties.json"
OUT = ROOT / "data/local/county-seeds-196.geojson"
REPORT = ROOT / "data/local/county-seeds-196.txt"
YEAR = 196
JGZ_YEAR = 140  # 《郡国志》的户口是永和五年（140）的
NEAR_POLY_DEG = 0.3  # 约 30 公里
NEAR_SEAT_DEG = 4.5  # 约 450 公里（《郡国志》别的郡国也有同名的县时）
NEAR_SEAT_UNIQUE_DEG = 6.0  # 约 650 公里（《郡国志》里只有这一个县叫这个名字时）
FAR_SEAT_DEG = 2.5  # 离本郡国治所超过约 250 公里的，列进清单再看一眼
SAME_PLACE_DEG = 0.1  # 约 10 公里以内当作同一处

# 只在比对时当作同一个字的异体字（左边换成右边，两边都换）：点校本和 CHGIS 的写法不同
VARIANTS = str.maketrans({"髙": "高", "菀": "苑", "睾": "皋", "鄕": "乡", "莋": "笮", "荧": "荥", "匽": "偃",
                          "愼": "慎", "甯": "宁", "\U0002B461": "鄳", "犫": "犨", "己": "已"})
# 只在比对时当作同一个名字的写法
NAME_VARIANTS = {"蒲板": "蒲坂", "渝麋": "隃麋", "焉陵": "鄢陵", "于潜": "於潜", "驺": "邹"}
SUFFIXES = ("县", "侯国", "道")
# 暂不用的县：（郡国，县）→ 缘由
HOLD = {
    ("合浦郡", "朱崖"): "CHGIS 朱崖县（25–241 年）在海南岛北部；海南岛属不属交州还没定（见 docs/todo.md），先不用",
    ("安定郡", "阴盘"): "CHGIS 只有 188 年以后的阴盘县（在今临潼东北，京兆境内，是东汉末的侨置地）；"
                       "《郡国志》时阴盘在安定郡本土，CHGIS 没有那时的位置。用它会在京兆画出一块凉州飞地，先不用",
}
# 坐标字段不对、图形里的点才对的：SYS_ID → 依据。用图形里的点（同 build_ming_seeds.py 的 SHAPE_POINT）。
# 2026-12-21 把字段和图形相差超过 5 公里的点都拿今址和今天的地名（Wikidata）比了一遍。今址里的地名比得上的，只有下面这一条是字段错。
# 郃阳县 70307 拿不准，没改：今址写「今陕西合阳县东夏阳镇」，字段在今韩城附近（和西汉的郃阳县 70424 相同），图形在今合阳县城
SHAPE_POINT: dict[int, str] = {
    200064: "沮县：今址写「今陕西略阳县东南茶店镇」，图形里的点就在今茶店镇；坐标字段在它北面约 9 公里",
}


def county_key(name: str) -> str:
    name = name.translate(VARIANTS)
    while True:
        s = next((s for s in SUFFIXES if name.endswith(s) and len(name) > len(s)), None)
        if s is None:
            break
        name = name[: -len(s)]
    return NAME_VARIANTS.get(name, name)


def jun_keys(name: str) -> set[str]:
    """郡国名的比对用写法：去掉「郡」「国」；属国另外也认它所出的郡（广汉属国 → 广汉）"""
    name = name.translate(VARIANTS)
    if name.endswith("属国"):
        base = name.removesuffix("属国")
        return {name, base.removesuffix("郡"), base.removesuffix("居延")}
    if name.endswith(("郡", "国")) and len(name) > 2:
        return {name[:-1]}
    return {name}


def read_zip_shapes(zname: str):
    z = RAW / zname
    if not z.exists():
        raise SystemExit(f"缺少 {z}。请先按 data/SOURCES.md 下载 CHGIS。")
    with tempfile.TemporaryDirectory() as tmp:
        zipfile.ZipFile(z).extractall(tmp)
        r = shapefile.Reader(str(next(Path(tmp).rglob("*.shp"))), encoding="utf-8")
        for sr in r.iterShapeRecords():
            yield sr.record.as_dict(), sr.shape


def valid_in(rec, year):
    return rec["BEG_YR"] <= year <= rec["END_YR"]


def main() -> None:
    if not JGZ.exists():
        raise SystemExit(f"缺少 {JGZ.relative_to(ROOT)}，先运行 node scripts/jgz_counties.mjs")
    jgz = json.loads(JGZ.read_text(encoding="utf-8"))

    # 本站的郡国：名字 → id、所属的州、治所
    ents = {}
    for f in sorted(ENT.glob("*.json")):
        e = json.loads(f.read_text(encoding="utf-8"))
        ents[e["id"]] = e

    def state_at(e):
        return next((s for s in e.get("states", []) if s["begin"] <= YEAR <= s["end"]), None)

    def rels(e, typ):
        return [r for r in e.get("relations", []) if r["type"] == typ and r["begin"] <= YEAR <= r["end"]]

    zhou_ids = {r["target"] for e in ents.values() if e["kind"] == "admin" for r in rels(e, "part_of")
                if ents.get(r["target"], {}).get("kind") == "admin" and not rels(ents[r["target"]], "part_of")}
    zhou_by_name = {n["name"]: z for z in zhou_ids for n in ents[z]["names"]}
    jun_by_key = {}
    for e in ents.values():
        parts = [r["target"] for r in rels(e, "part_of") if r["target"] in zhou_ids]
        if e["kind"] != "admin" or not parts:
            continue
        seat = None
        s = state_at(e)
        if s and s["geometry"].get("type") == "Point":
            seat = Point(s["geometry"]["coordinates"])
        for r in rels(e, "seat_of"):
            t = state_at(ents[r["target"]])
            if t and t["geometry"].get("type") == "Point":
                seat = Point(t["geometry"]["coordinates"])
        for n in e["names"]:
            if n.get("begin", -9999) <= YEAR <= n.get("end", 9999) or not n.get("alias"):
                jun_by_key.setdefault(n["name"], (e["id"], parts[0], seat))

    # CHGIS 县治点：196 年或 140 年有效的
    pts = {}
    for rec, shp in read_zip_shapes("v6_time_cnty_pts_utf_wgs84.zip"):
        years = [y for y in (YEAR, JGZ_YEAR) if valid_in(rec, y)]
        if years:
            pts.setdefault(county_key(rec["NAME_CH"]), []).append(
                {"sys_id": rec["SYS_ID"], "name": rec["NAME_CH"], "beg": rec["BEG_YR"], "end": rec["END_YR"],
                 "in140": JGZ_YEAR in years,
                 "pt": Point(rec["X_COOR"], rec["Y_COOR"])
                 if rec["X_COOR"] is not None and rec["Y_COOR"] is not None and rec["SYS_ID"] not in SHAPE_POINT
                 else Point(shp.points[0])})
    # CHGIS 郡国多边形：140 年或 196 年有效的
    prefs = {}
    for rec, shp in read_zip_shapes("v6_time_pref_pgn_utf_wgs84.zip"):
        if valid_in(rec, YEAR) or valid_in(rec, JGZ_YEAR):
            g = shapely.make_valid(shape(shp.__geo_interface__))
            for k in jun_keys(rec["NAME_CH"]):
                prefs.setdefault(k, []).append(g)

    # 《郡国志》里每个县：所在的郡国（本站的 id、州、治所）和 CHGIS 的郡国多边形
    entries = []
    no_jun, zhou_conflict = set(), set()
    for c in jgz["counties"]:
        jun = c["jun"]
        hit = next((jun_by_key[k] for k in (jun, *(jun + s for s in ("郡", "国")), jun.removesuffix("郡"), jun.removesuffix("国"))
                    if k in jun_by_key), None)
        if hit is None:
            no_jun.add(jun)
            continue
        jun_id, zhou_id, seat = hit
        if zhou_by_name.get(c["zhou"]) not in (None, zhou_id):
            zhou_conflict.add(f"{jun}：《郡国志》在{c['zhou']}，本站记录属 {zhou_id}")
        entries.append({"c": c, "key": county_key(c["name"]), "jun_id": jun_id, "zhou_id": zhou_id, "seat": seat,
                        "areas": [g for k in jun_keys(jun) for g in prefs.get(k, [])]})
    same_name = {}
    for en in entries:
        same_name.setdefault(en["key"], []).append(en)

    seeds, lines = [], []
    unmatched, picked, far, outside_poly, late = [], [], [], [], []
    by_basis = {"poly": 0, "seat": 0}
    for en in entries:
        c, seat, areas = en["c"], en["seat"], en["areas"]
        label = f"{c['zhou']} {c['jun']} {c['name']}"
        cands = pts.get(en["key"], [])
        if (c["jun"], c["name"]) in HOLD:
            unmatched.append(f"{label}：{HOLD[(c['jun'], c['name'])]}")
            continue
        near, basis = [], None
        if areas:
            basis = "poly"
            near = [(min(g.distance(x["pt"]) for g in areas), x) for x in cands]
            near = [(d, x) for d, x in near if d <= NEAR_POLY_DEG]
        if not near and seat is not None:
            rivals = [r["seat"] for r in same_name[en["key"]] if r["jun_id"] != en["jun_id"] and r["seat"] is not None]
            radius = NEAR_SEAT_DEG if rivals else NEAR_SEAT_UNIQUE_DEG
            near = [(x["pt"].distance(seat), x) for x in cands]
            near = [(d, x) for d, x in near if d <= radius and all(d <= x["pt"].distance(r) for r in rivals)]
            if near and basis == "poly":
                outside_poly.append(f"{label}：CHGIS {near[0][1]['sys_id']} ({near[0][1]['pt'].x:.2f}, {near[0][1]['pt'].y:.2f})"
                                    "，不在 CHGIS 这个郡国的多边形附近，按郡国治所认")
            basis = "seat"
        if seat is None and basis is None:
            unmatched.append(f"{label}：CHGIS 没有这个郡国的多边形，本站也没有治所")
            continue
        if not near:
            why = f"CHGIS 有 {len(cands)} 个同名县治点，都不在这个郡国附近" if cands else "CHGIS 没有 196 年或 140 年有效的同名县治点"
            unmatched.append(f"{label}：{why}")
            continue
        # 《郡国志》那时候（140 年）有效的优先
        if any(x["in140"] for _, x in near):
            near = [(d, x) for d, x in near if x["in140"]]
        if any(x["pt"].distance(near[0][1]["pt"]) > SAME_PLACE_DEG for _, x in near):
            inside = [(d, x) for d, x in near if basis == "poly" and d == 0]
            pool = inside or near
            best = min(pool, key=lambda dx: dx[1]["pt"].distance(seat) if seat is not None else dx[0])
            picked.append(f"{label}：CHGIS 有 {len(near)} 个相距较远的同名县治点（"
                          + "，".join(f"{x['sys_id']} ({x['pt'].x:.2f}, {x['pt'].y:.2f})" for _, x in near)
                          + f"），取 {best[1]['sys_id']}（" + ("在郡国多边形里" if inside else "离郡国治所最近") + "）")
            near = [best]
        x = near[0][1]
        if seat is not None and x["pt"].distance(seat) > FAR_SEAT_DEG:
            far.append(f"{label}：CHGIS {x['sys_id']} ({x['pt'].x:.2f}, {x['pt'].y:.2f})，离郡国治所约 "
                       f"{x['pt'].distance(seat) * 111:.0f} 公里")
        if x["beg"] > JGZ_YEAR:
            late.append(f"{label}：CHGIS {x['sys_id']}（{x['beg']}–{x['end']}），({x['pt'].x:.2f}, {x['pt'].y:.2f})")
        by_basis[basis] += 1
        seeds.append({
            "type": "Feature",
            "properties": {"name": c["name"], "jun": en["jun_id"], "zhou": en["zhou_id"], "chgis_sys_id": x["sys_id"],
                           "chgis_years": [x["beg"], x["end"]], "basis": basis},
            "geometry": mapping(x["pt"]),
        })

    # 同一个 CHGIS 点给了两个县（《郡国志》同名的县、又都对上了同一处）
    used = {}
    for f in seeds:
        used.setdefault(f["properties"]["chgis_sys_id"], []).append(f["properties"]["jun"] + " " + f["properties"]["name"])
    shared = [f"CHGIS {k}：{'、'.join(v)}" for k, v in used.items() if len(v) > 1]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "type": "FeatureCollection",
        "note": "仅本地：给 build_zhou_voronoi.py 推算州界用，不进 git、不部署（见 CLAUDE.md「CHGIS 数据分层」）",
        "features": seeds,
    }, ensure_ascii=False), encoding="utf-8")

    n = len(jgz["counties"])
    lines.append(f"《郡国志》{n} 个县，对上 CHGIS 县治点 {len(seeds)} 个（按 CHGIS 郡国多边形 {by_basis['poly']}、"
                 f"按本站郡国治所 {by_basis['seat']}）；对不上 {len(unmatched)} 个；本站找不到的郡国 {len(no_jun)} 个")
    per_zhou = {}
    for f in seeds:
        per_zhou[f["properties"]["zhou"]] = per_zhou.get(f["properties"]["zhou"], 0) + 1
    lines.append("各州：" + "，".join(f"{z} {k}" for z, k in sorted(per_zhou.items())))
    if no_jun:
        lines.append("本站找不到的郡国：" + "、".join(sorted(no_jun)))
    for title, xs in (("郡国属哪个州，和本站记录不一致：", sorted(zhou_conflict)),
                      ("同一个 CHGIS 点对上了两个县（要看一眼）：", shared),
                      ("CHGIS 有几个相距较远的同名点，取了一个：", picked),
                      ("CHGIS 的郡国多边形没包括的县（按郡国治所认的）：", outside_poly),
                      (f"离本郡国治所超过约 {FAR_SEAT_DEG * 111:.0f} 公里的（要看一眼）：", far),
                      ("CHGIS 只有 141 年以后才开始的记录（《郡国志》以后，可能迁过，要看一眼）：", late),
                      ("对不上的：", unmatched)):
        lines.append(title + ("" if xs else "无"))
        lines += [f"  {s}" for s in xs]
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(lines[0])
    print(f"→ {OUT.relative_to(ROOT)}、{REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
