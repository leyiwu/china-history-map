"""给《明史·地理志》的府州县找 CHGIS 1582 年（万历十年）的治所点，作为推算明代各省约略范围用的点（只留本机）。

按 CHGIS 回信（2026-12-12，要点见 data/SOURCES.md §1）：用 CHGIS 的点推算出来的结果（各省的约略范围）可以公开；
这里整批摘出的治所点只是推算用的中间数据，放 data/local/，不进 git、不部署。做法同 196 年的 build_county_seeds.py。

用法：.venv/bin/python scripts/build_ming_seeds.py
输入：
  - data/local/ming-units.json：《明史·地理志》的府州县名单（node scripts/mingshi_dili.mjs）
  - data/raw/chgis/v6_time_cnty_pts_utf_wgs84.zip、v6_time_pref_pts_utf_wgs84.zip、v6_time_pref_pgn_utf_wgs84.zip：
    CHGIS（用户本人下载）
输出：
  - data/local/ming-seeds-1582.geojson：每个对上的治所一个点，带名字、府和省（本站一级政区的 id）
  - data/local/ming-pref-prov-1582.json：CHGIS 1582 年每个府级多边形属哪个省（推算后和 CHGIS 比对用）
  - data/local/ming-seeds-1582.txt：对不上、拿不准、要人工看的清单

怎么对：
  1. 只用 1582 年有效的 CHGIS 县级点、府级点。名字都转成简体，去掉「县」、土司的「长官司」「安抚司」等、卫所的
     「千户所」「守御」等后缀再比，州、县、土司、卫所、府各比各的；同类比不上的，州、县之间再比一次（列进清单）
  2. 同名的不少，要落在它的府附近：先认 CHGIS 这个府 1582 年的多边形里或旁边约 30 公里以内的；没有多边形或附近没有的，
     认离这个府的治所约 300 公里以内、最近的
  3. 《明史》写的是明末的政区。原文里写了万历十一年（1583）以后「改属」「来属」「直隶」「置」的，1582 年时可能还不
     这样：都列进清单；改属别的省的，在 PROVINCE_1582 里按原文改回 1582 年的省
  4. CHGIS 1582 年有、《明史》名单里对不上的点：落在哪个 CHGIS 府级多边形里，就算哪个府、哪个省（列进清单）；
     多边形也对不上《明史》的府的，看 POLYGON_PROVINCE，再没有就不用
坐标取 CHGIS 记录里的 X_COOR、Y_COOR 字段（同 build_county_seeds.py）。
辽东都司没有 CHGIS 点，用本站逐条整理的卫城记录（在 build_zhou_voronoi.py 里加），不在这里。
"""

from __future__ import annotations

import json
import re
import tempfile
import zipfile
from pathlib import Path

import shapefile  # pyshp
import shapely
from shapely.geometry import Point, mapping, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/chgis"
UNITS = ROOT / "data/local/ming-units.json"
OUT = ROOT / "data/local/ming-seeds-1582.geojson"
PREF_OUT = ROOT / "data/local/ming-pref-prov-1582.json"
REPORT = ROOT / "data/local/ming-seeds-1582.txt"
YEAR = 1582
NEAR_POLY_DEG = 0.3  # 约 30 公里
NEAR_SEAT_DEG = 3.0  # 约 300 公里
FAR_SEAT_DEG = 2.0  # 离本府治所超过约 200 公里的，列进清单再看一眼
SAME_PLACE_DEG = 0.1  # 约 10 公里以内当作同一处

# 只在比对时当作同一个字的异体字（左边换成右边，两边都换）：点校本（OpenCC 转的简体）和 CHGIS 的写法不同
VARIANTS = str.maketrans({"甯": "宁", "嶲": "巂", "鼇": "鳌", "虜": "虏", "髙": "高", "峯": "峰", "裏": "里", "濛": "蒙",
                          "鬰": "郁", "樑": "梁", "雲": "云", "陞": "升", "猺": "瑶", "澂": "澄", "臈": "腊", "硃": "朱",
                          "鎭": "镇", "啓": "启", "隄": "堤", "崑": "昆", "菴": "庵", "巖": "岩", "嵗": "岁", "淥": "渌"})
# 只在比对时当作同一个名字的写法：点校本 → CHGIS
NAME_VARIANTS: dict[str, str] = {}

# 《明史》按明末写；1582 年时属别的省的：（省 id，府名，名字）→（1582 年的省 id，依据）。名字是 None 时指这个府本身
PROVINCE_1582: dict[tuple[str, str, str | None], tuple[str, str]] = {}
# CHGIS 1582 年的府级多边形，名字对不上《明史》的府和府下面的单位的：CHGIS 名字 → （省 id，依据）；省 id 是 None 的不归任何省
POLYGON_PROVINCE: dict[str, tuple[str | None, str]] = {
    "播州宣慰司": ("sichuan-buzhengsi", "《明史·地理志四》遵義軍民府：「元播州宣慰司……二十七年四月改屬四川布政司。萬曆二十九年四月改置遵義軍民府」"),
    "顺元宣慰司": ("guizhou-buzhengsi", "即贵州宣慰司（元顺元等路宣慰司），《明史·地理志七》貴州：「貴州宣慰使司……元順元等路軍民宣慰使司」"),
    "黎州安抚司": ("sichuan-buzhengsi", "《明史·地理志四》四川：「黎州守禦軍民千戶所本黎州長官司……升安撫司，直隸布政司。萬曆二十四年降爲千戶所」"),
    "大侯州": ("yunnan-buzhengsi", "《明史·地理志七》雲州：「本大侯長官司……宣德三年五月升爲大侯御夷州，直隸布政司。萬曆二十五年更名」"),
    "蛮夷": (None, "CHGIS 标的是「夷」，不是政区（在今黔东南），不归任何省"),
    "台湾": (None, "CHGIS 标的是「非政区国土」，不归任何省"),
}

# CHGIS 1582 年的点，按落在哪个多边形归省不对的：SYS_ID → （1582 年的省 id，依据）
POINT_PROVINCE: dict[int, tuple[str, str]] = {
    200159: ("sichuan-buzhengsi", "重安长官司：《明史·地理志七》甕安：「又有重安長官司，永樂四年九月置，俱屬播州宣慰司，"
                                  "萬曆二十九年四月俱省入甕安縣」；CHGIS 的点落在平越卫的多边形里"),
}

LATER_REIGNS = ("泰昌", "天啓", "崇禎")
CHANGE_WORDS = re.compile(r"屬|置|升|直隸|降|改爲|改為|廢|省入")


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


TUSI = re.compile(r"(?:蛮夷长官司|蛮夷官司|长官司|副宣抚司|宣抚司|宣慰使司|宣慰司|安抚司|招讨司|官司|司)$")
WEISUO = re.compile(r"(?:守御千户所|千户所|所|卫)$")


def key(name: str) -> tuple[str, str]:
    """比对用的（类别，名字）：州、县、土司、卫所、府、都司各比各的"""
    s = name.translate(VARIANTS).replace("军民", "").replace("守御", "").replace("御夷", "")
    s = NAME_VARIANTS.get(s, s)
    if re.search(r"(?:都指挥使司|都司)$", s):
        return "都司", re.sub(r"(?:行)?(?:都指挥使司|都司)$", "", s)
    if s.endswith("指挥使司"):  # 施州卫军民指挥使司
        return "卫所", WEISUO.sub("", s.removesuffix("指挥使司"))
    if TUSI.search(s) and not s.endswith("州"):
        return "司", TUSI.sub("", s)
    if WEISUO.search(s):
        return "卫所", WEISUO.sub("", s)
    if s.endswith("府"):
        return "府", s.removesuffix("府")
    if s.endswith("州"):
        return "州", s.replace("土州", "州")
    if s.endswith(("堡", "镇")):
        return "堡", s
    return "县", s.removesuffix("县") if len(s) > 1 else s


def later_changes(text: str | None) -> list[str]:
    """原文里写在万历十一年（1583）以后、又像是改了隶属或新设的句子"""
    out = []
    for sent in re.split(r"[。；]", text or ""):
        later = any(r in sent for r in LATER_REIGNS)
        for m in re.finditer(r"萬曆([一二三四五六七八九十]+)年", sent):
            n = 0
            cur = 0
            for c in m.group(1):
                if c == "十":
                    n += (cur or 1) * 10
                    cur = 0
                else:
                    cur = "一二三四五六七八九".index(c) + 1
            if n + cur > 10:
                later = True
        if later and CHANGE_WORDS.search(sent):
            out.append(sent.strip())
    return out


def main() -> None:
    if not UNITS.exists():
        raise SystemExit(f"缺少 {UNITS.relative_to(ROOT)}，先运行 node scripts/mingshi_dili.mjs")
    ms = json.loads(UNITS.read_text(encoding="utf-8"))

    # CHGIS 1582 年有效的县级点、府级点
    pts = []
    for zname, level in (("v6_time_cnty_pts_utf_wgs84.zip", "县级"), ("v6_time_pref_pts_utf_wgs84.zip", "府级")):
        for rec, shp in read_zip_shapes(zname):
            if not valid_in(rec, YEAR):
                continue
            pt = Point(rec["X_COOR"], rec["Y_COOR"]) if rec["X_COOR"] and rec["Y_COOR"] else Point(shp.points[0])
            pts.append({"sys_id": rec["SYS_ID"], "name": rec["NAME_CH"], "type": rec["TYPE_CH"], "level": level,
                        "beg": rec["BEG_YR"], "end": rec["END_YR"], "pt": pt, "key": key(rec["NAME_CH"])})
    by_key: dict[tuple[str, str], list[dict]] = {}
    for p in pts:
        by_key.setdefault(p["key"], []).append(p)
    # CHGIS 1582 年有效的府级多边形
    pgns = []
    for rec, shp in read_zip_shapes("v6_time_pref_pgn_utf_wgs84.zip"):
        if valid_in(rec, YEAR):
            pgns.append({"sys_id": rec["SYS_ID"], "name": rec["NAME_CH"], "type": rec["TYPE_CH"],
                         "geom": shapely.make_valid(shape(shp.__geo_interface__)), "key": key(rec["NAME_CH"])})

    # 《明史》的府、直隶州、都司等：对上 CHGIS 的多边形和治所点
    tops = ms["tops"]
    top_of = {(t["prov"], t["name"]): t for t in tops}
    pgn_by_key: dict[tuple[str, str], list[dict]] = {}
    for g in pgns:
        pgn_by_key.setdefault(g["key"], []).append(g)
    lines: list[str] = []
    review: list[str] = []
    def loose(k):
        """府、州之间比：去掉「州」再比（汾州府 ↔ 汾州，安顺军民府 ↔ 安顺州）"""
        return k[1].removesuffix("州") if k[0] in ("府", "州") else None

    pgn_by_loose: dict[str, list[dict]] = {}
    for g in pgns:
        if loose(g["key"]):
            pgn_by_loose.setdefault(loose(g["key"]), []).append(g)
    for t in tops:
        k = key(t["name"])
        t["key"] = k
        t["pgn"] = pgn_by_key.get(k, [])
        if not t["pgn"] and loose(k) and len(pgn_by_loose.get(loose(k), [])) == 1:
            t["pgn"] = pgn_by_loose[loose(k)]
            review.append(f"{t['prov']} {t['name']}：对上 CHGIS 1582 年的多边形 {t['pgn'][0]['name']}（府、州不同）")
        seat = [p for p in by_key.get(k, []) if p["level"] == "府级"]
        if not seat and loose(k):
            seat = [p for p in pts if p["level"] == "府级" and loose(p["key"]) == loose(k)]
        t["seats"] = seat
    # 同名的府（南直隶、广西都有太平府）：取离本省别的府近的那个多边形、治所
    for t in tops:
        if len(t["pgn"]) > 1 or len(t["seats"]) > 1:
            others = [g["geom"] for o in tops if o["prov"] == t["prov"] and o is not t and len(o["pgn"]) == 1 for g in o["pgn"]]
            centre = shapely.union_all(others).centroid if others else None
            if centre is not None and len(t["pgn"]) > 1:
                t["pgn"] = [min(t["pgn"], key=lambda g: g["geom"].distance(centre))]
                review.append(f"{t['prov']} {t['name']}：CHGIS 有几个同名的府级多边形，取离本省别的府近的 {t['pgn'][0]['sys_id']}")
    for t in tops:
        seat = t["seats"]
        if t["pgn"] and seat:
            seat = [p for p in seat if any(g["geom"].distance(p["pt"]) <= NEAR_POLY_DEG for g in t["pgn"])] or seat
        if len(seat) > 1 and all(p["pt"].distance(seat[0]["pt"]) <= SAME_PLACE_DEG for p in seat):
            # CHGIS 同一处有两条记录（顺天府 210397、211377，相距不到 1 公里）：取编号小的
            seat = [min(seat, key=lambda p: p["sys_id"])]
        t["seat"] = seat[0] if len(seat) == 1 else None
        if len(seat) > 1:
            review.append(f"{t['prov']} {t['name']}：CHGIS 有 {len(seat)} 个同名的府级治所点（"
                          + "，".join(f"{p['sys_id']} {p['name']}" for p in seat) + "），先不定治所")

    # 《明史》名单里的每个单位：县、属州、土司、卫所
    units = ms["units"]
    for t in tops:
        # 附郭的县和府同城，府没有 CHGIS 治所点的，拿附郭县当治所
        if t["seat"] is None:
            fuguo = next((u for u in units if u["prov"] == t["prov"] and u["top"] == t["name"] and u["pos"] == "倚"), None)
            if fuguo:
                c = [p for p in by_key.get(key(fuguo["name"]), [])
                     if not t["pgn"] or any(g["geom"].distance(p["pt"]) <= NEAR_POLY_DEG for g in t["pgn"])]
                if len(c) == 1:
                    t["seat"] = c[0]

    used: dict[int, list[str]] = {}
    seeds = []
    unmatched, picked, far, cross_kind, outside = [], [], [], [], []
    later: list[str] = []

    def place(label, k, areas, seat):
        """找同名的 CHGIS 点：先认府的多边形附近的，再认离府治所近的"""
        cands = by_key.get(k, [])
        basis = None
        near = []
        if areas:
            basis = "多边形"
            near = [(min(g.distance(p["pt"]) for g in areas), p) for p in cands]
            near = [(d, p) for d, p in near if d <= NEAR_POLY_DEG]
        if not near and seat is not None:
            near = [(p["pt"].distance(seat), p) for p in cands]
            near = [(d, p) for d, p in near if d <= NEAR_SEAT_DEG]
            if near and basis == "多边形":
                outside.append(f"{label}：CHGIS {near[0][1]['sys_id']} {near[0][1]['name']}，不在 CHGIS 这个府的多边形附近，按府治认")
            basis = "治所"
        if not near:
            return None, None, cands
        if any(p["pt"].distance(near[0][1]["pt"]) > SAME_PLACE_DEG for _, p in near):
            inside = [(d, p) for d, p in near if basis == "多边形" and d == 0]
            pool = inside or near
            best = min(pool, key=lambda dp: dp[1]["pt"].distance(seat) if seat is not None else dp[0])
            picked.append(f"{label}：CHGIS 有 {len(near)} 个相距较远的同名点（"
                          + "，".join(f"{p['sys_id']} {p['name']} ({p['pt'].x:.2f}, {p['pt'].y:.2f})" for _, p in near)
                          + f"），取 {best[1]['sys_id']}")
            near = [best]
        return near[0][1], basis, cands

    def add_seed(p, prov, top, name, basis, kind):
        used.setdefault(p["sys_id"], []).append(f"{top} {name}")
        seeds.append({"type": "Feature",
                      "properties": {"name": name, "kind": kind, "top": top, "prov": prov, "chgis_sys_id": p["sys_id"],
                                     "chgis_name": p["name"], "chgis_years": [p["beg"], p["end"]], "basis": basis},
                      "geometry": mapping(p["pt"])})

    def prov_1582(prov, top, name, text):
        o = PROVINCE_1582.get((prov, top, name))
        if o:
            return o[0]
        for s in later_changes(text):
            later.append(f"{prov} {top} {name or ''}：{s}")
        return prov

    for t in tops:
        prov = prov_1582(t["prov"], t["name"], None, t.get("text"))
        if t["seat"] is not None:
            add_seed(t["seat"], prov, t["name"], t["name"], "府治", t["kind"])
    pending = []
    for u in units:
        t = top_of[(u["prov"], u["top"])]
        label = f"{u['prov']} {u['top']} {u['name']}"
        prov = PROVINCE_1582.get((u["prov"], u["top"], None), (None,))[0] or u["prov"]
        prov = prov_1582(prov, u["top"], u["name"], u.get("text"))
        areas = [g["geom"] for g in t["pgn"]]
        seat = t["seat"]["pt"] if t["seat"] else None
        p, basis, cands = place(label, key(u["name"]), areas, seat)
        pending.append({"u": u, "label": label, "prov": prov, "areas": areas, "seat": seat, "p": p, "basis": basis,
                        "cands": cands})
    # 同一个 CHGIS 点对上了几个单位的（几个府都有同名的县）：给离它的府最近的那个
    claims: dict[int, list[dict]] = {}
    for x in pending:
        if x["p"] is not None:
            claims.setdefault(x["p"]["sys_id"], []).append(x)
    for sid, xs in claims.items():
        if len(xs) > 1:
            def d(x):
                return min([g.distance(x["p"]["pt"]) for g in x["areas"]] + ([x["seat"].distance(x["p"]["pt"])] if x["seat"] else [99]))
            keep = min(xs, key=d)
            for x in xs:
                if x is not keep:
                    x["p"] = None
                    x["cands"] = [c for c in x["cands"] if c["sys_id"] != sid]
            review.append(f"CHGIS {sid} {keep['p']['name']}：对上了 " + "、".join(x["label"] for x in xs) + f"，给离得最近的 {keep['label']}")
    taken = {x["p"]["sys_id"] for x in pending if x["p"] is not None} | {t["seat"]["sys_id"] for t in tops if t["seat"]}
    for x in pending:
        u, label, areas, seat = x["u"], x["label"], x["areas"], x["seat"]
        k = key(u["name"])
        if x["p"] is None and k[0] in ("州", "县"):
            # 州、县之间再比一次（1582 年和明末的级别可能不同，如永康县万历二十八年升为州），只用还没对上别的单位的点
            alt = ("县", k[1].removesuffix("州")) if k[0] == "州" else ("州", k[1] + "州")
            saved = by_key.get(alt, [])
            by_key[alt] = [c for c in saved if c["sys_id"] not in taken]
            p, basis, _ = place(label, alt, areas, seat)
            by_key[alt] = saved
            if p is not None:
                x["p"], x["basis"] = p, basis
                taken.add(p["sys_id"])
                cross_kind.append(f"{label}：《明史》是{k[0]}，CHGIS 1582 年是 {p['sys_id']} {p['name']}（{p['type']}）")
        p = x["p"]
        if p is None:
            cands = x["cands"]
            why = (f"CHGIS 有 {len(cands)} 个 1582 年的同名点，都不在这个府附近" if cands
                   else "CHGIS 没有 1582 年的同名点")
            if not areas and seat is None:
                why += "（这个府也对不上 CHGIS 的多边形和治所）"
            unmatched.append(f"{label}（{u['kind']}）：{why}")
            continue
        if seat is not None and p["pt"].distance(seat) > FAR_SEAT_DEG:
            far.append(f"{label}：CHGIS {p['sys_id']} {p['name']} ({p['pt'].x:.2f}, {p['pt'].y:.2f})，离府治约 "
                       f"{p['pt'].distance(seat) * 111:.0f} 公里")
        add_seed(p, POINT_PROVINCE.get(p["sys_id"], (x["prov"],))[0], u["top"], u["name"], x["basis"], u["kind"])

    # CHGIS 1582 年有、《明史》名单里对不上的点：按落在哪个 CHGIS 府级多边形里算
    pgn_top = {}
    for t in tops:
        for g in t["pgn"]:
            pgn_top.setdefault(g["sys_id"], []).append(t)
    # 府级多边形对不上《明史》的府的，再找《明史》府下面的单位（属州、土司、卫所：1582 年有的是府级）
    for g in pgns:
        if g["sys_id"] in pgn_top:
            continue
        us = [u for u in units if key(u["name"]) == g["key"]]
        if not us and g["key"][0] == "卫所":  # 甘州卫 ↔ 甘州左卫等五卫
            us = [u for u in units if key(u["name"])[0] == "卫所" and key(u["name"])[1].rstrip("左右中前后") == g["key"][1]]
        if not us and loose(g["key"]):
            us = [u for u in units if loose(key(u["name"])) == loose(g["key"])]
        if not us:  # 名字一样、级别不同（平越卫 ↔ 平越军民府，上林长官司 ↔ 上林县）
            base = g["key"][1].removesuffix("州")
            us = [u for u in units if key(u["name"])[1].removesuffix("州") == base]
            us += [{"prov": t["prov"], "top": t["name"], "name": t["name"]} for t in tops if t["key"][1].removesuffix("州") == base]
        if len({u["prov"] for u in us}) > 1:
            # 几个省都有同名的（永宁州、永顺），取它的府离这个多边形最近的
            def dist(u):
                t = top_of[(u["prov"], u["top"])]
                geoms = [x["geom"] for x in t["pgn"]] or ([t["seat"]["pt"]] if t["seat"] else [])
                return min((g["geom"].distance(x) for x in geoms), default=99)
            u = min(us, key=dist)
            review.append(f"CHGIS 多边形 {g['sys_id']} {g['name']}：《明史》几个省都有同名的，取离得最近的 {u['prov']} {u['top']} {u['name']}"
                          f"（约 {dist(u) * 111:.0f} 公里）")
            us = [u]
        if us:
            u = us[0]
            pgn_top[g["sys_id"]] = [{"prov": u["prov"], "name": u["top"], "unit": u["name"]}]
    extra, dropped, extra_ids = [], [], set()
    for p in pts:
        if p["sys_id"] in used:
            continue
        g = next((g for g in pgns if g["geom"].covers(p["pt"])), None)
        if g is None:
            dropped.append(f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）({p['pt'].x:.2f}, {p['pt'].y:.2f})：不在 CHGIS 1582 年的府级多边形里")
            continue
        ts = pgn_top.get(g["sys_id"], [])
        if ts:
            t = ts[0]
            prov = PROVINCE_1582.get((t["prov"], t["name"], None), (t["prov"],))[0]
            if p["sys_id"] in POINT_PROVINCE:
                prov = POINT_PROVINCE[p["sys_id"]][0]
                review.append(f"CHGIS {p['sys_id']} {p['name']}：落在 {g['name']} 的多边形里，按原文改归 {prov}（{POINT_PROVINCE[p['sys_id']][1]}）")
            extra.append(f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）→ {t['name']}（{prov}）")
            add_seed(p, prov, t["name"], p["name"], "落在府的多边形里", p["type"])
            extra_ids.add(p["sys_id"])
        elif g["name"] in POLYGON_PROVINCE:
            prov = POLYGON_PROVINCE[g["name"]][0]
            if prov is None:
                dropped.append(f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）：落在 CHGIS 多边形 {g['name']} 里，不归任何省")
                continue
            extra.append(f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）→ CHGIS 多边形 {g['name']}（{prov}）")
            add_seed(p, prov, g["name"], p["name"], "落在府的多边形里", p["type"])
            extra_ids.add(p["sys_id"])
        else:
            dropped.append(f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）：落在 CHGIS 多边形 {g['name']} 里，这个多边形对不上《明史》的府")

    # CHGIS 1582 年的府级多边形属哪个省
    pref_prov, pgn_unmatched = {}, []
    for g in pgns:
        ts = pgn_top.get(g["sys_id"], [])
        if ts:
            provs = sorted({PROVINCE_1582.get((t["prov"], t["name"], None), (t["prov"],))[0] for t in ts})
            pref_prov[g["sys_id"]] = {"name": g["name"], "prov": provs[0], "ming": [t.get("unit") or t["name"] for t in ts]}
            if len(provs) > 1:
                review.append(f"CHGIS 多边形 {g['sys_id']} {g['name']}：对上了不同省的府 {provs}")
        elif g["name"] in POLYGON_PROVINCE:
            if POLYGON_PROVINCE[g["name"]][0]:
                pref_prov[g["sys_id"]] = {"name": g["name"], "prov": POLYGON_PROVINCE[g["name"]][0], "ming": []}
        else:
            pgn_unmatched.append(f"{g['sys_id']} {g['name']}（{g['type']}）")
    # 对不上的单位：它的府的多边形里有没用上的 CHGIS 点，名字有相同的字的（多半是维基文库本的错字或异体字）
    similar = []
    for line in unmatched:
        prov, top, name = line.split(" ", 2)
        name = name.split("（", 1)[0]
        t = top_of.get((prov, top))
        if not t or not t["pgn"]:
            continue
        base = key(name)[1]
        near = [p for p in pts if p["sys_id"] in extra_ids and any(g["geom"].distance(p["pt"]) <= NEAR_POLY_DEG for g in t["pgn"])
                and set(base) & set(p["key"][1])]
        if near:
            similar.append(f"{prov} {top} {name}：" + "，".join(f"{p['sys_id']} {p['name']}" for p in near))
    no_pgn = [f"{t['prov']} {t['name']}" for t in tops if not t["pgn"]]
    no_seat = [f"{t['prov']} {t['name']}" for t in tops if t["seat"] is None]
    shared = [f"CHGIS {k}：{'、'.join(v)}" for k, v in used.items() if len(v) > 1]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "type": "FeatureCollection",
        "note": "仅本地：给 build_zhou_voronoi.py 推算明代各省范围用，不进 git、不部署（见 CLAUDE.md「CHGIS 数据分层」）",
        "features": seeds,
    }, ensure_ascii=False), encoding="utf-8")
    PREF_OUT.write_text(json.dumps(pref_prov, ensure_ascii=False, indent=1), encoding="utf-8")

    n_units = len(units)
    lines.append(f"《明史·地理志》府州县等 {n_units} 个、府级 {len(tops)} 个；对上 CHGIS 1582 年的点 "
                 f"{len(seeds) - len(extra)} 个（府治 {sum(1 for s in seeds if s['properties']['basis'] == '府治')}），"
                 f"对不上 {len(unmatched)} 个；CHGIS 1582 年有、《明史》名单里没有、按多边形归府的 {len(extra)} 个，"
                 f"不用的 {len(dropped)} 个（CHGIS 1582 年共 {len(pts)} 个点）")
    per = {}
    for f in seeds:
        per[f["properties"]["prov"]] = per.get(f["properties"]["prov"], 0) + 1
    lines.append("各省：" + "，".join(f"{k} {v}" for k, v in sorted(per.items())))
    for title, xs in (("要人工看的：", review),
                      ("《明史》的府对不上 CHGIS 1582 年的府级多边形的：", no_pgn),
                      ("《明史》的府对不上 CHGIS 1582 年的治所点的：", no_seat),
                      ("CHGIS 1582 年的府级多边形对不上《明史》的府的：", pgn_unmatched),
                      ("原文写了万历十一年以后改隶属、新设的（1582 年时可能不这样，要看一眼）：", later),
                      ("同一个 CHGIS 点对上了两个单位的：", shared),
                      ("州、县之间对上的：", cross_kind),
                      ("CHGIS 有几个相距较远的同名点，取了一个：", picked),
                      ("不在 CHGIS 这个府的多边形附近、按府治认的：", outside),
                      (f"离本府治所超过约 {FAR_SEAT_DEG * 111:.0f} 公里的：", far),
                      ("CHGIS 1582 年有、按多边形归府的：", extra),
                      ("CHGIS 1582 年有、不用的：", dropped),
                      ("《明史》名单里对不上的：", unmatched),
                      ("对不上的单位，它的府的多边形里有名字相近、没用上的 CHGIS 点（多半是错字、异体字）：", similar)):
        lines.append(title + ("" if xs else "无") + (f"（{len(xs)} 个）" if xs else ""))
        lines += [f"  {s}" for s in xs]
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(lines[0])
    print(lines[1])
    print(f"→ {OUT.relative_to(ROOT)}、{PREF_OUT.relative_to(ROOT)}、{REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
