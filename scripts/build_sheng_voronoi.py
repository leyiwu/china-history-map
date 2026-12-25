"""按治所点推算 1582 年（万历十年）两京十三司的约略范围（泰森多边形法）。

输入：
  - data/curated/entities/*.json：两京十三司（没有上级的行政辖区）和它们的治所；四个都司、行都司（part_of → 一级政区）和它们的治所；
    隶属它们的城（府、直隶州、卫、土司的治所，辽东的卫城）。属州和县的记录不用，它们的「隶属」写的是府城，点用下面那一份
  - data/local/ming-seeds-1582.geojson：《明史·地理志》的府州县和卫所、土司 1582 年的治所点（scripts/build_ming_seeds.py 生成，只留本机）。
    大多取自 CHGIS V6 1582 年的点；CHGIS 缺的，用清代同一座城或同名治所的点补，靠近省界的二十来处再用今天县城的位置（Wikidata）补
  - data/raw/natural-earth/ne_10m_land.zip：海岸线（公有领域，见该目录 README）
  - data/curated/generated/rivers-1582.geojson：鸭绿江（scripts/build_ming_rivers.py 生成，河改了这里要跟着再跑一次）
输出（推算结果，可以公开；按 CHGIS 回信，用 CHGIS 的点推算出来的结果不算 CHGIS 数据，见 data/SOURCES.md §1）：
  - data/curated/generated/sheng-voronoi-1582.geojson：两京十三司的约略范围
  - data/curated/generated/sheng-borders-1582.geojson：陆上的界线（两京十三司之间、明与外面之间；海岸不算）
  - data/curated/generated/ming-1582.geojson：合起来的「明」（做法同「汉」，见 build_han_extent.py）

方法和 196 年的州相同（scripts/voronoi_ranges.py），不同的是：
  1. 治所点密得多（约 1600 个，196 年约 900 个），所以外扩的距离小，见 REACH_DEG
  2. 辽东不设府县，CHGIS 也没有明代辽东的点，用本站逐条整理的卫城；按《明史·地理志》辽东都司附在山东后面，算进山东
  3. 河西也不设府县，用 CHGIS 的卫所点；陕西行都司算进陕西，四川行都司算进四川，万全都司算进北直隶（都按《明史·地理志》）
  4. 云南边外只算 CHGIS 1582 年有点的土司；孟养、木邦、缅甸、八百、老挝没有点，不在范围里；孟琏有点，可是 1582 年没有这个司，
     不算（build_ming_seeds.py 的 NOT_IN_1582）
  5. 贴着边墙的堡（得胜堡、杀胡堡等，安边营例外）和沿海的港口、岛、镇（烈港、普陀山、王江泾等）不是治所，不算；山海关、古北口、倒马关驻着卫和守御千户所，CHGIS 没有它们的点，用本站的记录补，
     关口就在边上，只外扩一点（PASS_SEATS）；辽东东边的清河堡也这样。凤凰城以东到鸭绿江没有别的点，另补一座汤站堡，和卫城一样外扩（EXTRA_SEATS）
  6. 东北的外缘不光看外扩多少：建州、海西女真的城（萨尔浒、叶赫等，本站的记录）在对面也各占一格，界线落在两边的城中间；
     辽东和朝鲜以鸭绿江为界，江以南不算（KOREA）
北边、西边的外缘只是治所外扩出来的，不是长城，也不是辽东边墙。

用法：.venv/bin/python scripts/build_sheng_voronoi.py [--check]
  --check：另外拿 CHGIS 1582 年的府级多边形（data/raw/chgis，只在本机比对）逐省比一遍，打印差别
"""

import json
import sys
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

import build_han_extent  # 同一目录下的脚本：把各块合并成一个政权的范围
import voronoi_ranges  # 同一目录下的脚本：各年代共用的做法

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
GEN = ROOT / "data/curated/generated"
SEEDS = ROOT / "data/local/ming-seeds-1582.geojson"
YEAR = 1582
# 外扩多少，对照 CHGIS 1582 年府级多边形合起来的外缘定的（只比外缘，多边形本身不用）：
# 在 0.3–0.5 度之间试，北边（北纬 34 度以北，不含辽东）0.4 度（约 45 公里）时，多画的和少画的大致相抵（各约 7 万平方公里），
# 再大就越过长城一线太多，兰州以北的松山（1582 年在宾兔手里，见陕西的说明）也会填进来；
# 云南的治所稀、辖地大（CHGIS 外缘离最近治所的中位距离，云南 81 公里，别的省 25–62 公里），0.7 度（约 75 公里）差得最少
REACH_DEG = 0.4
REACH_BY_UNIT = {"yunnan-buzhengsi": 0.7}
REACH_KM = {0.4: 45, 0.7: 75}  # 写在说明里的公里数（按南北方向折算；东西方向短一些）
# 堡不当治所：得胜堡、杀胡堡这样外扩 0.4 度，范围会伸到边墙外面去，多出来的全在 CHGIS 的外缘以外。
# 两座例外：凤凰城驻着定辽右卫，附近没有别的点；安边营在榆林和宁夏后卫之间，这两处相距 210 多公里，中间没有别的治所点，
# 不算的话它落在外缘外面 13 公里（2026-12-25 用户定了把外缘往北挪，包住它）
FORT_SEATS = {"fenghuangcheng", "anbianying"}
# 沿海的港口、岛、镇、村也不是治所，南澳城驻的是副总兵，和堡一样不算；山寨（八寨、海龙囤）也不算。这里写的是主名的级别
NOT_SEAT = {"堡城", "港", "岛", "镇", "地名", "城", "驿站", "寨"}
# 2026-12 第三轮补的卫城和所城：各省范围先前已经定了，用户同意补点不改界线，所以不当治所。
# 只有安东卫算：不算的话它落在南直隶里 4 公里（2026-12-25 用户同意，和安边营一起改的）
LATER = {
    "weihai-wei", "chengshan-wei", "jinghai-wei", "dasong-wei", "aoshan-wei", "lingshan-wei",
    "linshan-wei", "guanhai-wei", "changguo-wei", "songmen-wei", "panshi-wei", "jinxiang-wei",
    "zhendong-wei", "chongwu", "jinmen", "zhenhai-wei", "dapeng", "jieshi-wei", "guanghai-wei",
    "huailai", "datong-zuowei", "datong-youwei", "weiyuan-wei", "lingzhou", "weizhou-ningxia", "gaotai", "zhenyi",
    "diexi", "jiuxi-wei", "yongding-wei", "tonggu-wei", "pianqiao-wei", "qinglang-wei", "pingxi-wei", "pingyi-wei", "yuezhou-wei",
}
# 关口本来不当治所。这三座驻着山海卫、密云后卫、倒马关守御千户所，CHGIS 没有点，不补的话关口会落在邻省或者外缘外面。
# 清河堡也一样：它是辽阳东边最靠外的堡，再往东出鸦鹘关就是建州女真（《读史方舆纪要》卷三十七），不补的话会落在外缘外面
PASS_SEATS = {"shanhaiguan", "gubeikou", "daomaguan", "qinghebao"}
PASS_REACH_DEG, PASS_REACH_KM = 0.1, 11
# 本站没有录、只在这里当治所用的点：名字 → (坐标, 隶属)。
# 汤站堡在凤凰城东边：「湯站堡，在險山堡西，其西南與鳳凰城接界」（《读史方舆纪要》卷三十七）。没有它，凤凰城到鸭绿江边的一大片会落在外缘外面。
# 位置是推定的，取今凤城市汤山城镇（Wikidata Q11136032）
EXTRA_SEATS = {"汤站堡": ((124.2037, 40.3105), "liaodong-dusi")}
CLOSE_DEG = 0.8  # 先外扩再内缩，把相邻治所之间的空隙连起来；同样是对照 CHGIS 外缘定的（0–0.8 度里差得最少），再大会把河套南边填进来
SAME_POINT_DEG = 0.005  # 约 500 米以内的两个点当作一处

entities = {}
for f in sorted(ENT.glob("*.json")):
    e = json.loads(f.read_text(encoding="utf-8"))
    entities[e["id"]] = e


def within(x):
    return x["begin"] <= YEAR <= x["end"]


def exists(e):
    return any(within(n) for n in e["names"] if not n.get("alias") and not n.get("seat"))


def rel_at(e, typ):
    return [r["target"] for r in e.get("relations", []) if r["type"] == typ and within(r)]


def point_at(e):
    for s in e.get("states", []):
        if within(s) and s["geometry"].get("type") == "Point":
            return Point(s["geometry"]["coordinates"])
    return None


def main_name(e):
    """这一年的主名（不是别名）；这一年没有的给空的"""
    return next((n for n in e["names"] if within(n) and not n.get("alias")), {})


admins = {i: e for i, e in entities.items() if e["kind"] == "admin" and exists(e)}
# 一级政区（两京十三司）：没有上级的行政辖区；隶属它们的行政辖区（四个都司、行都司）是二级
units = sorted(i for i, e in admins.items() if not rel_at(e, "part_of"))
top = {i: i for i in units}
for i, e in admins.items():
    for t in rel_at(e, "part_of"):
        if t not in units:
            raise SystemExit(f"{i} 隶属 {t}，它不是一级政区")
        top[i] = t

seeds = []  # (点, 一级政区, 说明)
label_seats = {}  # 一级政区 → 治所：范围隔着海分成两块的，标签放在治所那一块
passes = {}  # 补进来的关口：说明 → (一级政区, 名字)
for i, e in admins.items():
    for s in rel_at(e, "seat_of"):
        p = point_at(entities[s])
        if p is None:
            print(f"  注意：{i} 的治所 {s} 没有 {YEAR} 年的位置")
            continue
        seeds.append((p, top[i], f"{s}（{i} 治所）"))
        if i in units:
            label_seats[i] = p
for i, e in entities.items():
    other = i in LATER or (main_name(e).get("level") in NOT_SEAT and i not in FORT_SEATS)
    if (i in PASS_SEATS or (e["kind"] == "site" and not other)) and (p := point_at(e)):
        for t in rel_at(e, "part_of"):
            if t in top:
                why = f"{i}（本站记录，隶属 {t}）"
                seeds.append((p, top[t], why))
                if i in PASS_SEATS:
                    passes[why] = (top[t], main_name(e)["name"])
for name, (at, admin) in EXTRA_SEATS.items():
    seeds.append((Point(at), top[admin], f"{name}（隶属 {admin}，本站没有录）"))
n_site = len(seeds)
if not SEEDS.exists():
    raise SystemExit(f"缺少 {SEEDS.relative_to(ROOT)}：先运行 node scripts/mingshi_dili.mjs 和 .venv/bin/python scripts/build_ming_seeds.py")
for f in json.loads(SEEDS.read_text(encoding="utf-8"))["features"]:
    pr = f["properties"]
    if pr["prov"] not in units:
        raise SystemExit(f"{pr['name']} 的 {pr['prov']} 不是 {YEAR} 年的一级政区")
    seeds.append((Point(f["geometry"]["coordinates"]), pr["prov"], f"{pr['name']}（{pr['top']}，{'CHGIS ' + str(pr['chgis_sys_id']) if pr['chgis_sys_id'] else 'Wikidata ' + pr['wikidata']}）"))
n_seed = len(seeds) - n_site

# 约 500 米以内的点当作一处（府治和附郭县、本站记录和 CHGIS 点常常是同一处）；归属不同的，列出来
kept, grid = [], {}
for p, z, why in seeds:
    key = (round(p.x / SAME_POINT_DEG), round(p.y / SAME_POINT_DEG))
    near = [k for dx in (-1, 0, 1) for dy in (-1, 0, 1) for k in grid.get((key[0] + dx, key[1] + dy), [])
            if kept[k][0].distance(p) < SAME_POINT_DEG]
    if near:
        if any(kept[k][1] != z for k in near):
            print(f"  注意：{why} 和 {kept[near[0]][2]} 几乎在同一处，归属不同（{z} / {kept[near[0]][1]}），用后者")
        continue
    grid.setdefault(key, []).append(len(kept))
    kept.append((p, z, why))
seeds = kept
print(f"治所点 {len(seeds)} 个（本站记录 {n_site}、其余 {n_seed}，合并同一处的以后）；一级政区 {len(units)} 个")

# 一级政区的名字要让开的城，按从哪一级开始写名字分开（src/periods.ts 的 topSeatFrom、secondSeatFrom、secondSeatLevels，src/config.ts 的
# SHOW_FROM_ZOOM，那边改了这里要跟着改）。到这一年为止做过都城的（北京、南京）打开时就写名字，手机上打开是 3.2 级
SQUARE_LEVELS = {"府城", "直隶州城"}
capitals, unit_seats, second_seats, towns = [], [], [], []
seats_of = {s: i for i in admins for s in rel_at(admins[i], "seat_of")}
for i, e in entities.items():
    p = point_at(e)
    if e["kind"] not in ("site", "pass") or not exists(e) or p is None:
        continue
    # 成批补录的属州、县和辽西的几座所城 6、7 级才出现（src/config.ts 的 lesserTown），一级政区的名字是给缩小时看的，不用让它们
    if any(within(x) and x.get("prominence", e.get("prominence")) in (3, 4) for x in e["states"]):
        continue
    if any(r["type"] == "capital_of" and r["begin"] <= YEAR for r in e.get("relations", [])):
        capitals.append(p)
    elif seats_of.get(i) in units:
        unit_seats.append(p)
    elif i in seats_of or any(n.get("level") in SQUARE_LEVELS for n in e["names"] if within(n)):
        second_seats.append(p)
    else:
        towns.append(p)
label_towns = [(3.2, capitals, 1000), (4, unit_seats, 100), (4.5, second_seats, 20), (5, towns, 10)]
# 名字几个字
label_chars = {i: len(main_name(admins[i])["name"]) for i in units}

# 周边政权与民族的点：里面有这些点的空白是真的「外面」，不补
regimes = {i for i, e in entities.items() if e["kind"] == "regime" and exists(e)}
polity_points = [p for i in regimes if (p := point_at(entities[i]))]
# 它们的城：和治所一起分格子，界线落在两边的城中间
beyond = {i: p for i, e in entities.items() if e["kind"] == "site" and exists(e) and regimes & set(rel_at(e, "part_of")) and (p := point_at(e))}
print(f"界外的城 {len(beyond)} 座：{'、'.join(main_name(entities[i])['name'] for i in beyond)}")
# 朝鲜：鸭绿江（图上画的那条线，scripts/build_ming_rivers.py 生成）以南，东到海里、南到北纬 38 度，够用就行
yalu = next(f for f in json.loads((GEN / f"rivers-{YEAR}.geojson").read_text(encoding="utf-8"))["features"] if f["id"] == "yalujiang-ming")
YALU = LineString(yalu["geometry"]["coordinates"])
KOREA = Polygon([*YALU.coords, (124.30, 39.90), (124.30, 38), (131, 38), (131, 41.917)])
if not KOREA.is_valid:
    raise SystemExit("鸭绿江以南的多边形不合法：河道变了？")

OUT = GEN / f"sheng-voronoi-{YEAR}.geojson"
ranges = voronoi_ranges.build(
    seeds, [PASS_REACH_DEG if why in passes else REACH_BY_UNIT.get(z, REACH_DEG) for _, z, why in seeds], units,
    polity_points=[*polity_points, *beyond.values()],
    outside_points=list(beyond.values()),
    outside_areas=[KOREA],
    estuaries=[YALU],
    close_deg=CLOSE_DEG,
    island_note_deg=4 * REACH_DEG,
    label_seats=label_seats,
    label_towns=label_towns,
    label_chars=label_chars,
    out_ranges=OUT,
    out_borders=GEN / f"sheng-borders-{YEAR}.geojson",
    range_changes=lambda z, filled: (
        "约略范围，本站生成：用治所点做泰森多边形，治所点是《明史·地理志》的府州县、卫所、土司 1582 年的位置"
        "（大多取自 CHGIS V6，只用来推算，不在地图上画；CHGIS 缺这一年的，用它清代同一座城或同名治所的点补，靠近省界的二十来处用今天县城的位置补），"
        "加上本站逐条录的治所和城（各省、都司的治所，府、直隶州、卫、土司的治所，辽东的卫城、所城）；每块按治所 1582 年的隶属归两京十三司，再合并，"
        f"用 Natural Earth 海岸线和「治所外扩约 {REACH_KM[REACH_BY_UNIT.get(z, REACH_DEG)]} 公里」的范围裁剪；隔着海分到对岸、又和对岸别的一级政区相连的小块，并给对岸那个"
        + (f"；{'、'.join(names)}的位置也当治所用，只外扩约 {PASS_REACH_KM} 公里" if (names := [n for u, n in passes.values() if u == z]) else "")
        + ("；辽东东边，汤站堡（推定在今凤城市汤山城镇）也当治所用，建州、海西女真的城（萨尔浒、叶赫等）在对面各占一格，界线落在两边的城中间，鸭绿江以南不算" if z == top["liaodong-dusi"] else "")
        + ("；榆林和宁夏后卫之间没有治所，安边营（营堡）也当治所用" if z == "shaanxi-buzhengsi" else "")
        + ("；被明和海围住、在外扩范围以外的空白，按最近的治所补上" if filled else "")
        + "。"),
    unit_border_changes="本站生成：两个一级政区约略范围的公共边，是推算的，不是史料记载的界线。",
    regime_border=("ming", [f"ming-{YEAR}#ming"],
                   "本站生成：两京十三司合起来的外缘在陆上的部分（治所外扩约 45 公里的线，云南约 75 公里，三座关口和清河堡约 11 公里；辽东东边挨着女真各城的几段取两边城的中间，东南一段照鸭绿江），海岸不算；是推算的，不是史料记载的界线，"
                   "也不是长城、辽东边墙。沿着线走，明在左手边。"),
    words={"unit": "一级政区", "regime": "明"},
)
build_han_extent.main(OUT, GEN / f"ming-{YEAR}.geojson", "ming", "明",
                      "约略范围，本站生成：由两京十三司的约略范围合并而成（做法见各条记录）。")

if "--check" in sys.argv:
    import check_sheng_1582  # noqa: E402（只在本机比对，用到 CHGIS 多边形）

    check_sheng_1582.main(ranges)
