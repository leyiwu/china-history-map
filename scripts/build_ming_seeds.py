"""给《明史·地理志》的府州县找 CHGIS 1582 年（万历十年）的治所点，作为推算明代各省约略范围用的点（只留本机）。

按 CHGIS 回信（2026-12-12，要点见 data/SOURCES.md §1）：用 CHGIS 的点推算出来的结果（各省的约略范围）可以公开；
这里整批摘出的治所点只是推算用的中间数据，放 data/local/，不进 git、不部署。做法同 196 年的 build_county_seeds.py。

用法：.venv/bin/python scripts/build_ming_seeds.py
输入：
  - data/local/ming-units.json：《明史·地理志》的府州县名单（node scripts/mingshi_dili.mjs）
  - data/raw/chgis/v6_time_cnty_pts_utf_wgs84.zip、v6_time_pref_pts_utf_wgs84.zip、v6_time_pref_pgn_utf_wgs84.zip：
    CHGIS（用户本人下载）
输出：
  - data/local/ming-seeds-1582.geojson：每个找到的治所一个点，带名字、府和省（本站一级政区的 id）
  - data/local/ming-pref-prov-1582.json：CHGIS 1582 年每个府级多边形属哪个省（推算后和 CHGIS 比对用）
  - data/local/ming-seeds-1582.txt：对不上、拿不准、要人工看的清单

怎么对：
  1. 只用 1582 年有效的 CHGIS 县级点、府级点。名字都转成简体，去掉「县」、土司的「长官司」「安抚司」等、卫所的
     「千户所」「守御」等后缀再比，州、县、土司、卫所、府各比各的；同类比不上的，州、县之间再比一次（列进清单）
  2. 同名的不少，要落在它的府附近：先认 CHGIS 这个府 1582 年的多边形里或旁边约 30 公里以内的；没有多边形或附近没有的，
     认离这个府的治所约 300 公里以内、最近的
  3. 《明史》写的是明末的政区。原文里写了万历十一年（1583）以后「改属」「来属」「直隶」「置」的，1582 年时可能还不
     这样：都列进清单；改属别的省的，在 PROVINCE_1582 里按原文改回 1582 年的省
  4. CHGIS 没有 1582 年的点的州、县：同一个府里有清代（1582 年以后才开始、到 1911 年为止）同名治所的，用那个点；
     《明史》写了万历十一年以后才设的不这样补。宣府一带的卫堡清代改了县名，按《清史稿》对（LATER_NAME）；
     CHGIS 从头到尾都没有的，只补靠近省界、影响省界走向的二十来处，用今天同名县城的位置（MODERN_SEAT，Wikidata）
  5. CHGIS 1582 年有、《明史》名单里对不上的点：落在哪个 CHGIS 府级多边形里，就算哪个府、哪个省（列进清单）；
     多边形也对不上《明史》的府的，看 POLYGON_PROVINCE，再没有就不用；《明史》说 1582 年已经裁掉的，见 NOT_IN_1582
坐标取 CHGIS 记录里的 X_COOR、Y_COOR 字段（同 build_county_seeds.py）；字段不对、图形里的点才对的几条见 SHAPE_POINT。
辽东都司没有 CHGIS 点，用本站逐条整理的卫城记录（在 build_sheng_voronoi.py 里加），不在这里。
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
    "顺元宣慰司": ("guizhou-buzhengsi", "即贵州宣慰司：《明史·地理志七》貴州宣慰使司「元改順元路軍民安撫司置」"),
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

# CHGIS 1582 年有点、《明史》说这一年没有的，不用：SYS_ID → 依据。
# 府级多边形照旧归省：check_sheng_1582.py 比的是 CHGIS 的说法，这块会列在「CHGIS 有、本站在明以外的」里
NOT_IN_1582: dict[int, str] = {
    212145: "孟琏长官司：《明史·云南土司三》「嘉靖中，孟璉與孟養、孟密諸部仇殺數十年，司廢。至萬歷十三年，隴川平，復設」；"
            "CHGIS 府级是 1406–1708 年一条，县级的两条也断开（45440 到 1527 年，45441 从 1584 年起）",
}

# 坐标字段不对、图形里的点才对的（别的记录对不上时相反，是图形不对，见 build_county_seeds.py）：SYS_ID → 依据。用图形里的点。
# 核对过 CHGIS 1582 年 245 个府级多边形：同名的点，坐标字段不在自己多边形里的只有庄浪卫一条；别的几条错得少，字段还在自己的
# 多边形里，是拿今址里的地名和今天的地名（Wikidata）比出来的。字段多半是抄成了另一条记录的坐标
SHAPE_POINT: dict[int, str] = {
    211588: "庄浪卫：今址写「今甘肃永登县」，图形里的点在永登、在庄浪卫自己的多边形里；坐标字段和碾伯（今青海乐都）的几条相同，偏了约 82 公里",
    211571: "甘州卫：图形里的点和清代甘州府（212286）相同，就是甘州城；坐标字段偏西北约 31 公里",
    211453: "凤翔府：今址写「今陕西凤翔县」，图形里的点在今凤翔城里；坐标字段和汉代的郿县（70930）相同，偏东南约 49 公里",
    211546: "平凉府：今址写「今甘肃平凉县」，图形里的点在今平凉城里；坐标字段和唐宋的平凉县（70160）、渭州（211544）相同，偏西约 13 公里",
    211562: "宁夏卫：图形里的点和清代宁夏府（211822，今址写「今宁夏区银川市」）相同，《大清一统志》卷二百四说宁夏府城「本西夏故址」"
            "「明正統中復築」，是同一座城；坐标字段在今贺兰县，偏东北约 11 公里",
    211579: "永昌卫：今址写「今甘肃永昌县」，图形里的点在今永昌县城；坐标字段和唐宋的番和县（70517）相同，偏西约 11 公里",
    82243: "涉县：今址写「今河南省涉县治」，图形里的点在今涉县城里；坐标字段和武安县（82232）相同，偏东约 49 公里",
    82075: "商丘县（归德府附郭）：图形里的点在商丘古城，和归德府（84009）相同；坐标字段和更早的睢阳县（82072）、宋城县（82073）相同，偏东北约 8 公里",
    70020: "通渭县：今址写「今甘肃通渭县」，图形里的点在今通渭县城；坐标字段和会宁县（70016）相同，偏北约 57 公里",
    211594: "泾州（1777–1911，1582 年没有点，用它补）：今址写「今甘肃泾川县」，图形里的点在今泾川县城；坐标字段和唐宋的泾州（211591）相同，偏西南约 18 公里",
}

# CHGIS 没有 1582 年的点、清代在同一座城改设县或厅的卫、堡：（省 id，府名，名字）→（清代那条的 SYS_ID，依据）
LATER_NAME: dict[tuple[str, str, str], tuple[int, str]] = {
    ("bei-zhili", "万全都指挥使司", "万全右卫"): (88269, "《清史稿·地理志一》萬全：「明，萬全右衛。舊爲西路，康熙三十二年改置」"),
    ("bei-zhili", "万全都指挥使司", "怀来卫"): (88271, "《清史稿·地理志一》懷來：「明，懷來衛。舊爲東路。康熙三十二年改」"),
    ("bei-zhili", "万全都指挥使司", "龙门卫"): (88270, "《清史稿·地理志一》龍門：「明，龍門衛。舊爲下北路。康熙三十二年改」"),
    ("bei-zhili", "万全都指挥使司", "赤城堡"): (88268, "《清史稿·地理志一》赤城：「明，赤城堡。舊爲上北路。康熙三十二年改置」"),
    ("bei-zhili", "万全都指挥使司", "开平卫"): (88498, "《明史·地理志一》開平衛：「本獨石堡，宣德五年築。六月自開平故城移衛，置於此」；清代是独石口厅"),
}

# CHGIS 哪一年都没有点、又靠近省界的：用今天同名县城（或接续它的县城、镇）的位置，Wikidata（CC0）。
# 只用来推算省界，没有逐个核对明代的城是不是正在今天的县城；差几公里不影响约略范围。不靠省界的缺点（多在云南府、西安府）不补
MODERN_SEAT: dict[tuple[str, str, str], tuple[str, float, float, str]] = {
    ("bei-zhili", "顺天府", "昌平州"): ("Q393485", 116.2255, 40.2197, "今北京昌平区"),
    ("bei-zhili", "顺天府", "怀柔"): ("Q121911", 116.6259, 40.315, "今北京怀柔区"),
    ("bei-zhili", "顺天府", "密云"): ("Q1022269", 116.8365, 40.375, "今北京密云区"),
    ("bei-zhili", "顺天府", "平谷"): ("Q393469", 117.1011, 40.1422, "今北京平谷区"),
    ("bei-zhili", "延庆州", "永宁"): ("Q11131527", 116.1575, 40.5253, "今北京延庆区永宁镇；《清史稿·地理志一》延慶州：「省永寧縣入衛」，「東有永寧城巡司」"),
    ("shandong-buzhengsi", "兖州府", "郯城"): ("Q14795164", 118.3491, 34.6247, "今山东郯城县郯城街道"),
    ("shandong-buzhengsi", "东昌府", "恩"): ("Q11072996", 116.2711, 37.1546, "今山东平原县恩城镇；《明史·地理志二》恩：「今治本許官店，洪武七年七月徙於此」"),
    ("shanxi-buzhengsi", "平阳府", "大宁"): ("Q11088372", 110.7545, 36.4694, "今山西大宁县昕水镇"),
    ("henan-buzhengsi", "归德府", "永城"): ("Q1199067", 116.4459, 33.9317, "今河南永城市"),
    ("henan-buzhengsi", "怀庆府", "济源"): ("Q997623", 112.5833, 35.0833, "今河南济源市"),
    ("shaanxi-buzhengsi", "延安府", "延川"): ("Q1201433", 110.1865, 36.8795, "今陕西延川县"),
    ("shaanxi-buzhengsi", "延安府", "延长"): ("Q1201132", 110.0067, 36.5783, "今陕西延长县"),
    ("shaanxi-buzhengsi", "巩昌府", "成"): ("Q10929443", 105.7488, 33.7511, "今甘肃成县城关镇"),
    ("shaanxi-buzhengsi", "巩昌府", "文"): ("Q10929449", 104.687, 32.9421, "今甘肃文县城关镇"),
    ("shaanxi-buzhengsi", "巩昌府", "两当"): ("Q1201783", 106.3036, 33.9122, "今甘肃两当县"),
    ("sichuan-buzhengsi", "重庆府", "綦江"): ("Q714216", 106.6473, 29.0313, "今重庆綦江区"),
    ("sichuan-buzhengsi", "成都府", "灌"): ("Q1023900", 103.624, 30.9933, "今四川都江堰市"),
    ("sichuan-buzhengsi", "成都府", "威州"): ("Q1001029", 103.5836, 31.4802, "今四川汶川县威州镇"),
    ("sichuan-buzhengsi", "雅州", "芦山"): ("Q1345456", 102.9237, 30.154, "今四川芦山县"),
    ("yunnan-buzhengsi", "曲靖府", "沾益州"): ("Q373629", 104.0966, 26.2312, "今云南宣威市；《清史稿·地理志二十一》宣威州：「明，霑益州。順治十六年移州治於交水」"),
    ("yunnan-buzhengsi", "曲靖府", "平夷卫"): ("Q10875158", 104.2523, 25.6662, "今云南富源县中安街道；《明史》附在沾益州下；《清史稿·地理志二十一》平彝：「明，平夷衛」"),
    ("yunnan-buzhengsi", "曲靖府", "罗平州"): ("Q1200663", 104.3042, 24.8887, "今云南罗平县；1582 年叫罗雄州，万历十五年改名"),
    ("yunnan-buzhengsi", "广西府", "师宗州"): ("Q1200551", 103.9951, 24.8297, "今云南师宗县"),
    ("yunnan-buzhengsi", "广南府", "富州"): ("Q1347079", 105.6252, 23.6289, "今云南富宁县"),
}

# 《明史》列了、1582 年已经不在明朝手里的，不拿清代同名的点来补
GONE_1582 = {("yunnan-buzhengsi", "临安府", "宁远州")}  # 「宣德元年與安南」；CHGIS 80437 是万历十四年另置的宁远州

LATER_REIGNS = ("泰昌", "天啓", "崇禎", "明末")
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

    # CHGIS 1582 年有效的县级点、府级点；1582 年以后才开始的另放
    pts, later_pts, gone = [], [], []
    for zname, level in (("v6_time_cnty_pts_utf_wgs84.zip", "县级"), ("v6_time_pref_pts_utf_wgs84.zip", "府级")):
        for rec, shp in read_zip_shapes(zname):
            if not valid_in(rec, YEAR) and not YEAR < rec["BEG_YR"] <= 1911:
                continue
            use_field = rec["X_COOR"] and rec["Y_COOR"] and rec["SYS_ID"] not in SHAPE_POINT
            pt = Point(rec["X_COOR"], rec["Y_COOR"]) if use_field else Point(shp.points[0])
            (later_pts if not valid_in(rec, YEAR) else gone if rec["SYS_ID"] in NOT_IN_1582 else pts).append(
                {"sys_id": rec["SYS_ID"], "name": rec["NAME_CH"], "type": rec["TYPE_CH"], "level": level,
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

    modern_used: list[str] = []
    modern_done = set()

    def add_modern(k, kind, prov):
        q, lon, lat, why = MODERN_SEAT[k]
        modern_done.add(k)
        modern_used.append(f"{' '.join(k)} → Wikidata {q} ({lon}, {lat})：{why}")
        seeds.append({"type": "Feature",
                      "properties": {"name": k[2], "kind": kind, "top": k[1], "prov": prov, "chgis_sys_id": None, "wikidata": q,
                                     "basis": "今县城"},
                      "geometry": {"type": "Point", "coordinates": [lon, lat]}})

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
    later_by_key: dict[tuple[str, str], list[dict]] = {}
    for p in later_pts:
        later_by_key.setdefault(p["key"], []).append(p)
    later_by_id = {p["sys_id"]: p for p in later_pts}
    later_used: list[str] = []

    def from_later(x):
        """CHGIS 没有 1582 年的点的：同一个府里清代同名的州、县治所，取开始得最早的；或 LATER_NAME 里按史料对好的"""
        u, k = x["u"], key(x["u"]["name"])
        named = LATER_NAME.get((u["prov"], u["top"], u["name"]))
        if named:
            p = later_by_id[named[0]]
            later_used.append(f"{x['label']} → CHGIS {p['sys_id']} {p['name']}（{p['beg']}–{p['end']}）：{named[1]}")
            return p, "清代同城"
        if k[0] not in ("州", "县") or later_changes(u.get("text")) or (u["prov"], u["top"], u["name"]) in GONE_1582:
            return None, None
        base = k[1].removesuffix("州")
        cands = [p for kk in (("州", base + "州"), ("县", base)) for p in later_by_key.get(kk, [])]
        cands = [p for p in cands if (any(g.distance(p["pt"]) <= NEAR_POLY_DEG for g in x["areas"]) if x["areas"]
                                      else x["seat"] is not None and x["seat"].distance(p["pt"]) <= NEAR_SEAT_DEG / 2)]
        if not cands:
            return None, None
        p = min(cands, key=lambda p: (p["beg"], p["sys_id"]))
        far_off = max(p["pt"].distance(q["pt"]) for q in cands) * 111
        later_used.append(f"{x['label']}（{u['kind']}）→ CHGIS {p['sys_id']} {p['name']}（{p['type']}，{p['beg']}–{p['end']}）"
                          + (f"，清代的几条相距 {far_off:.0f} 公里" if far_off > 5 else ""))
        return p, "清代同名"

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
        if x["p"] is None:
            x["p"], x["basis"] = from_later(x)
        p = x["p"]
        if p is None and (u["prov"], u["top"], u["name"]) in MODERN_SEAT:
            add_modern((u["prov"], u["top"], u["name"]), u["kind"], x["prov"])
            continue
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

    for k in MODERN_SEAT:  # 《明史》附在别的州县下面、没有单列的（平夷卫）
        if k not in modern_done:
            add_modern(k, "卫", k[0])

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
    extra, extra_ids = [], set()
    dropped = [f"CHGIS {p['sys_id']} {p['name']}（{p['type']}）：1582 年没有（{NOT_IN_1582[p['sys_id']]}）" for p in gone]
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
        "note": "仅本地：给 build_sheng_voronoi.py 推算明代各省范围用，不进 git、不部署（见 CLAUDE.md「CHGIS 数据分层」）",
        "features": seeds,
    }, ensure_ascii=False), encoding="utf-8")
    PREF_OUT.write_text(json.dumps(pref_prov, ensure_ascii=False, indent=1), encoding="utf-8")

    n_units = len(units)
    lines.append(f"《明史·地理志》府州县等 {n_units} 个、府级 {len(tops)} 个；找到治所点 "
                 f"{len(seeds) - len(extra)} 个（其中 {len(later_used)} 个用 CHGIS 清代的点、{len(modern_used)} 个用今天县城的位置补；府治 {sum(1 for s in seeds if s['properties']['basis'] == '府治')}），"
                 f"对不上 {len(unmatched)} 个；CHGIS 1582 年有、《明史》名单里没有、按多边形归府的 {len(extra)} 个，"
                 f"不用的 {len(dropped)} 个（CHGIS 1582 年共 {len(pts) + len(gone)} 个点）")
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
                      ("CHGIS 没有 1582 年的点、用清代同城或同名治所的点补的：", later_used),
                      ("CHGIS 哪一年都没有、靠近省界、用今天县城的位置补的：", modern_used),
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
