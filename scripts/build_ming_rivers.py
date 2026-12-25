"""1582 年的河：照今天的河道画示意线，明代走得明显不一样的几段按史书改。

输入：
  - data/raw/natural-earth/ne_10m_rivers_lake_centerlines.zip：今天的河道（公有领域，见该目录 README）
  - data/raw/osm/rivers/*.json：上面没有的河，今天的河道取自 OpenStreetMap（ODbL，怎么下载见 data/raw/osm/README.md）
  - data/curated/entities/*.json：1582 年的城和关口在哪里。河经过城边的地方画得细一些；「从城的哪一边过」也从城的位置量
输出：
  - data/curated/generated/rivers-1582.geojson：一条河一个要素，编号就是记录的 id；
    properties.changes 写明线是怎么画出来的，显示在详情卡里；大河另有 properties.nameSpots：打开全国图时名字写在哪几处
  - data/curated/generated/rivers-osm-1582.geojson：用到 OpenStreetMap 的河，写法一样，单放一个文件（改编自 OpenStreetMap，也用 ODbL）

做法（每条河用哪几段，写在 RIVERS 里）：
  1. ne()：按编号取出今天的河道，从起点沿着线走到终点。河道在数据里是断开、分叉的，断开的接上，分叉的走最短的一条；
     osm()：一样，只是取自 OpenStreetMap，按文件名取
  2. 今天的数据缺一截的，或者明代走得明显不一样的，用几个点连；依据写在每条河的 why 和记录的说明里
  3. sides：《明史·地理志》写明河在城的哪一边，今天的河道数据太粗、画到了另一边的，改成从那一边绕过去；
     离城不到 1.1 公里的，也在原来的那一边绕开一点，免得线穿过城的圆点
  4. 抹平小弯：差不到约 3 公里的弯不要，再把弯角磨圆，不然河名写不上去；离河 6 公里以内有城的地方只抹约 1 公里，免得城跑到河对岸
  5. 核对：打印每条线和今天的河道最多差多少、每座城离河多远、在河的哪一边；sides 里写的方位没有做到，就停下来

以后录县城，在 sides 里照样加上，再跑一次就行。鸭绿江改了，再跑一次 scripts/build_sheng_voronoi.py：明的外缘有一段照着它画。

用法：.venv/bin/python scripts/build_ming_rivers.py
"""

import heapq
import json
import math
import zipfile
from pathlib import Path

import shapefile
from shapely.geometry import LineString, Point, shape

ROOT = Path(__file__).resolve().parent.parent
ENT = ROOT / "data/curated/entities"
RAW = ROOT / "data/raw/natural-earth"
RAW_OSM = ROOT / "data/raw/osm/rivers"
OUT = ROOT / "data/curated/generated/rivers-1582.geojson"
OUT_OSM = ROOT / "data/curated/generated/rivers-osm-1582.geojson"
NAME = "ne_10m_rivers_lake_centerlines"
YEAR = 1582

SMOOTH_DEG = 0.03  # 抹平小弯的程度（约 3 公里）
SMOOTH_NEAR_DEG = 0.008  # 城附近（约 1 公里）
ROUND_DEG = 0.05  # 磨圆弯角的时候，每一节两头最多去掉多少（约 5 公里）：去得越多，河名越好放，线离河也越远
NEAR_TOWN_DEG = 0.06  # 离河多近算「城附近」（约 6 公里）
NEAR_REACH_DEG = 0.10  # 城附近这么远以内的河道都画细一些（约 10 公里）
JOIN_DEG = 0.08  # 断开的河道，两头差不到这么多就接上（约 8 公里）
JUMP_DEG = 0.6  # 前后两段隔得比这还远（约 60 公里），就是写错了
PASS_KM = 1.3  # 河从城边过，至少离这么远：再近，线就穿过城的圆点了
CLOSE_KM = 1.1  # 今天的河道离城不到这么远的，也绕开
CUT_KM = 2.5  # 绕城的时候，离城这么远以内原来的线换掉
NAME_REACH_DEG = 0.5  # 大河的名字斜多少，看前后这么远的走向（约 50 公里）
BEARING = {"北": 0, "东北": 45, "东": 90, "东南": 135, "南": 180, "西南": 225, "西": 270, "西北": 315}


def ne(ids, start, end):
    """今天的河道：编号、起点、终点"""
    return {"ids": ids, "start": start, "end": end}


def osm(name, start, end):
    """今天的河道，Natural Earth 没有的：data/raw/osm/rivers/ 里的文件名、起点、终点"""
    return {"ids": [f"osm:{name}"], "start": start, "end": end}


def by(town, way, km=PASS_KM):
    """某座城旁边的一个点：城的记录 id、方位、公里"""
    return {"town": town, "way": way, "km": km}


# 黄河河阴以下是原来就有的线：按《明史》各县的方位逐点定的，依据见 HUANGHE_WHY
HUANGHE_LOWER = [
    (113.4274, 34.9117), (113.5308, 34.8928), (114.4667, 34.8565), (114.8101, 34.8445), (115.2829, 34.8136),
    (115.5928, 34.6376), (115.992, 34.6586), (116.4622, 34.5658), (116.9304, 34.4653), (117.1657, 34.4466),
    (117.1877, 34.2876), (117.2095, 34.2696), (117.4576, 34.1723), (117.8773, 34.1012), (118.2971, 33.9403),
    (118.6546, 33.7039), (118.9138, 33.5559), (119.0167, 33.6064), (119.1411, 33.5208), (119.2612, 33.7484),
    (119.6072, 33.9972),
]
HUANGHE_WHY = (
    "河阴（今荥阳北面）以下，明代走的不是今天的河道，照史书逐点连：按《明史》「北濱河」「南有大河」这类说法，把点从县城向那个方向移约 2 公里"
    "（原文大多说河就在城边）；说河在两县之间的，取两座县城的中点；镇和关用今天同名镇的位置。"
    "经行顺序（数字是 CHGIS 的 SYS_ID，Q 开头的是 Wikidata 编号，「」里是《明史》地理志、河渠志的原文）："
    "河阴北（「北濱大河」，82434）；荥泽北（「又徙北，濱大河」，取今古荥镇，Q106318960）；封丘（「南有大河」，82327）和陈留（「北有大河」，44325）之间；"
    "兰阳北（「北濱大河」，44371）；考城北（「北濱大河」，82341）；曹县（「河遂在縣南」，85127）和商丘（「北濱河」，82075）之间；"
    "单县（「南濱大河」，85028）和虞城（「北有黃河」，82153）之间；丰县（「大河在南」，42806）和砀山（「嘉靖三十七年徙在北」，42802）之间；"
    "沛县（「南有大河」，42810）和萧县（「北有大河」，42788）之间；茶城；徐州北（「經州城北，遂奪泗水之道」，33321）；徐州东（33321）；"
    "吕梁洪（「東經百步洪、呂梁洪而入邳州界」，42778，取吕县故城）；邳州南（42825；睢宁县「北濱大河」）；宿迁南（「南有大河，即泗水故道」，42841）；"
    "桃源北（「北有大河，即泗水故道」，42927）；清口；清江浦北（42772）；淮安北（「北濱淮」，33314）；安东南（「南有淮水」，42924）；"
    "云梯关（Q11177200，今响水县黄圩镇）。茶城、留城按里数定：徐州到境山「四十餘里」、茶城在境山一带，留城到茶城「五十餘里」（《河渠志一》），"
    "留城到夏镇四十里（《大清一统志》卷六十九）。清口取清河县旧治（42769）和甘罗城（42770）的中点。"
    "没有用的说法：祥符（开封）「城遂在河北」说的是正统十三年（1448）改道以后；阳武「北濱大河」、原武「下臨大河」说的也是更早的河道。"
)

# line：从上游到下游，一段一段接起来；sides：要挪的地方（城、《明史》说河在城的哪一边）；why：自己连的部分，写进详情卡；
# keep：离河很近也不绕的城。back：线从下游往上游存。放大以后河名写在线的左手边，倒过来存就写到河的另一边；
# names：大河的名字写在哪几处（经度、纬度，-1 写在河的上边、1 写在下边），挑的是旁边没有城名、省名的地方。第一处是打开全国图时写的。
# 写成空的，就放大到 6 级才写名字：睢水、颍水离黄河、淮河太近，缩小看两个名字会叠在一起。more：不相连的另一段，写法一样
RIVERS = {
    "dajiang-ming": {
        "line": [by("xuzhou-sichuan", "东", 1.7), ne([1159113509], (104.75, 28.80), (113.13, 29.46)), ne([1159113707], (113.13, 29.46), (119.61, 32.20)),
                 (119.80, 32.26), (120.00, 32.06), (120.15, 31.95), (120.30, 31.975), (120.52, 32.045), (120.70, 31.99), (120.90, 31.85), (121.10, 31.77), (121.25, 31.70)],
        # 归州 1561 年「復還江北舊治」，河在城南；《明史》说的「大江在州北」是搬回来以前
        "sides": [("luzhou-sichuan", "东"), ("jiangjin", "北"), ("jiangzhou", "南"), ("fengdu", "南"), ("zhongzhou-chongqing", "南"),
                  ("badong", "北"), ("zigui", "南"), ("yiling", "南")],
        "names": [(107.3, 29.8, 1), (110.0, 31.0, -1), (105.2, 28.8, 1), (117.35, 31.0, -1), (113.6, 29.95, 1), (116.3, 30.0, 1)],
        "why": "镇江以下今天的数据是江口的水面，没有线，沿着今天的江心用几个点连，只画到海门、太仓之间",
    },
    "minjiang-ming": {
        "line": [ne([1159110835], (103.53, 33.07), (103.62, 31.00)),
                 (103.66, 30.86), (103.76, 30.66), by("pengshan", "东北"), by("meizhou", "东", 2), (103.865, 29.835),
                 ne([1159118115], (103.78, 29.48), (104.56, 28.83)), by("xuzhou-sichuan", "北"), by("xuzhou-sichuan", "东", 1.7)],
        "sides": [("songpan", "西"), ("diexi", "西"), ("weizhou", "北"), ("xinjin", "南"), ("jiading", "东")],
        "why": "灌县到嘉定，今天的数据缺一截，照《明史》说的方位用几个点连：新津「南枕大江」，彭山「東北濱大江」，眉州「東有玻璃江，即大江也」，青神「東有大江」，嘉定「大江在城東」",
    },
    "jinshajiang-ming": {
        "line": [ne([1159112733], (99.40, 28.12), (103.85, 28.67)), ne([1159113509], (103.85, 28.67), (104.56, 28.70)),
                 by("xuzhou-sichuan", "南"), by("xuzhou-sichuan", "东", 1.7)],
    },
    "huanghe-ming": {
        # 河套顶上取北边那一条（今乌加河），当时的主流在那边
        "line": [ne([1159124959, 1159124945], (96.16, 35.13), (107.03, 40.31)), ne([1159120145], (107.03, 40.31), (107.06, 41.05)),
                 ne([1159120145], (107.06, 41.05), (107.80, 41.20)), ne([1159120145], (107.80, 41.20), (108.12, 41.24)),
                 ne([1159120145], (108.12, 41.24), (108.58, 41.13)), ne([1159120145], (108.58, 41.13), (108.78, 41.00)),
                 ne([1159120145, 1159120137], (108.78, 41.00), (108.86, 40.91)), ne([1159120145, 1159120137], (108.86, 40.91), (108.68, 40.64)),
                 # 府谷、保德隔河相对，只差 1.2 公里：河从两城正中间过，不再绕城
                 ne([1159124959], (108.68, 40.64), (111.089, 39.042)), (111.0737, 39.0228), ne([1159124959], (111.022, 39.019), (110.27, 34.64)),
                 ne([1159128895], (110.27, 34.64), (113.2139, 34.8666))],
        "keep": ["fugu", "baode"], "sides": [("hengcheng", "西", "《读史方舆纪要》")],
        "exact": HUANGHE_LOWER,
        "names": [(109.0, 40.7, 1), (115.25, 34.8, -1)],
        "why": HUANGHE_WHY,
    },
    "huaihe-ming": {
        "line": [(113.28, 32.38), (113.42, 32.36), ne([1159120817], (113.72, 32.42), (116.52, 32.50)), ne([1159119875, 1159119859], (116.52, 32.50), (118.46, 33.05)),
                 (118.62, 33.17), (118.75, 33.34), (118.93, 33.53)],
        "sides": [("sizhou-fengyang", "南")],
        "names": [(115.6, 32.5, 1)],
        "why": "桐柏一段和盱眙到清口一段，今天的数据没有，用几个点连",
    },
    "hanshui-ming": {"line": [ne([1159115755, 1159115735], (106.40, 33.07), (114.29, 30.57))], 
                     "sides": [("ziyang-xingan", "西"), ("xunyang", "南"), ("junzhou", "北"), ("xiangyang", "北")], "names": [(112.7, 31.0, -1)]},
    "weishui-ming": {"line": [ne([1159128281], (104.06, 34.99), (110.29, 34.62))]},
    "jingshui-ming": {"line": [ne([1159128347], (106.42, 35.43), (109.07, 34.47))]},
    "fenshui-ming": {"line": [ne([1159110581], (112.08, 38.86), (110.55, 35.46))]},
    "qinhe-ming": {
        "line": [ne([1159128367], (112.37, 36.58), (113.335, 35.097)), by("wuzhi", "西北", 3.5), by("wuzhi", "东"), ne([1159128367], (113.402, 35.053), (113.45, 34.97))],
        "sides": [("wuzhi", "东")],
        "why": "武陟一段照明代的走法连：《方舆纪要》卷四十九说沁河「在縣東一里」「又南達於河」，今天的沁河在老县城的西南面",
    },
    "xiangjiang-ming": {"line": [ne([1159120803], (110.62, 25.49), (112.93, 28.75))], "sides": [("quanzhou-guilin", "南"), ("hengshan", "东")]},
    "yuanjiang-ming": {"line": [ne([1159114821], (107.50, 26.34), (111.99, 28.98))], 
                       "sides": [("chenxi", "西北"), ("chenzhou-fu", "南"), ("taoyuan-changde", "南")]},
    # 《明史》：章水、贡水到赣州「城北，合流爲贛江」
    "ganjiang-ming": {"line": [by("ganzhou-fu", "北"), ne([1159116043], (114.96, 25.93), (115.95, 28.95))],
                      "sides": [("wan-an", "西"), ("taihe-jian", "南")]},
    "qiantangjiang-ming": {
        # 龛山取今瓜沥镇坎山，赭山取今南阳街道赭山（OpenStreetMap），江从两山中间过
        "line": [ne([1159118587, 1159118575], (117.79, 29.71), (120.15, 30.20)), (120.24, 30.25), (120.33, 30.245), (120.405, 30.23), (120.52, 30.225), (120.64, 30.235)],
        "sides": [("tonglu", "南")],
        "why": "杭州以下照明代的江口连：《明史》说赭山「與蕭山縣龕山相對，浙江經其中，東接大海」，今天的江改到赭山北边去了",
    },
    "minjiang-fujian": {
        # 东溪、西溪在延平合流，从那里画起
        "line": [by("yanping", "南"), ne([1159121077], (118.20, 26.60), (119.09, 26.15)), (119.32, 26.04), (119.47, 26.00), (119.65, 26.12)],
        "sides": [("minqing", "北")],
        "why": "福州以下今天的数据没有，用几个点连",
    },
    "yujiang-ming": {
        "line": [ne([1159127909], (106.70, 22.40), (108.09, 22.84)), ne([1159123279], (108.09, 22.84), (108.90, 22.73)), ne([1159123817], (108.90, 22.73), (110.02, 23.36)), by("xunzhou", "东")],
        "sides": [("taiping-guangxi", "南"), ("nanning", "南"), ("yongchun-nanning", "西"), ("hengzhou-nanning", "南"), ("gui-xian", "南"), ("xunzhou", "南")],
    },
    # 郁江、黔江到浔州「城東匯爲潯江」，从那里画起
    "xijiang-ming": {"line": [by("xunzhou", "东"), ne([1159112491], (110.13, 23.41), (111.30, 23.48)), ne([1159128943], (111.30, 23.48), (113.17, 22.58))],
                     "sides": [("teng-xian-wuzhou", "北"), ("fengchuan", "南")]},
    "beijiang-ming": {
        # 今天的数据里，韶州以上那条是武水；明代说的北江上游是湞水，从南雄来
        # 三水以下，经广州城南到虎门的一支，今天的数据归在西江里；黄埔以下没有，用几个点连（点在今天的江面上，对过 OpenStreetMap）
        "line": [by("nanxiong", "南"), (114.05, 24.97), (113.85, 24.93), by("shaozhou", "东"), ne([1159122517], (113.59, 24.72), (112.82, 23.15)),
                 ne([1159128943], (112.805, 23.148), (113.419, 23.063)), (113.49, 23.06), (113.52, 23.045), (113.558, 22.98), (113.60, 22.92), (113.625, 22.82)],
        "sides": [("sanshui-guangzhou", "西")],
        "why": "南雄到韶州，今天的数据没有，照《明史》用几个点连：始兴「西有始興江，即湞水」，曲江「湞水在東」。三水以下走经过广州城南的一支：三江「經番禺縣南，入於南海」；黄埔到虎门沿着今天的江面用几个点连",
    },
    "dongjiang-ming": {"line": [ne([1159122317], (115.71, 25.06), (113.62, 22.95))], "sides": [("longchuan", "南")]},
    "jialingjiang-ming": {
        "line": [ne([1159122263], (106.88, 34.21), (106.55, 29.62)), by("jiangzhou", "东", 2.8)],
        "sides": [("lueyang", "南"), ("guangyuan", "西"), ("cangxi", "西南"), ("baoning", "南"), ("shunqing", "东"), ("dingyuan-chongqing", "东")],
    },
    "wujiang-ming": {"line": [ne([1159120787], (104.59, 26.81), (107.40, 29.73))], "sides": [("sinan", "西"), ("wulong", "西南")]},
    "liaohe-ming": {"line": [ne([1159118017], (121.20, 43.40), (123.55, 43.48)), ne([1159114785], (123.55, 43.48), (122.16, 40.70))]},
    "yalujiang-ming": {
        # 江口几个点取两岸海岸线（Natural Earth）的正中
        "line": [ne([1159125357, 1159125347], (128.09, 41.92), (124.37, 40.10)), (124.376, 40.05), (124.373, 40.01), (124.357, 39.98), (124.34, 39.96)],
        "why": "江口一段今天的数据是水面，没有线，沿着两岸正中用几个点连",
    },
    "sangganhe-ming": {"line": [ne([1159120007], (112.34, 39.17), (115.57, 40.30)), ne([1159119987], (115.57, 40.30), (115.59, 40.24)), ne([1159123489], (115.59, 40.24), (116.22, 39.85))]},
    "luanhe-ming": {
        # 乐亭县城 118.907, 39.425（Wikidata Q1196580）；一里按约 0.57 公里折算
        "line": [ne([1159128523], (116.61, 41.91), (118.77, 39.72)), (118.78, 39.54), (118.84, 39.42), (118.89, 39.22)],
        "why": "滦州以下照明代的走法连：《方舆纪要》卷十七说定流河（滦河下游）在乐亭「縣西北三十里」「至縣南四十里劉家墩入海」；今天的滦河改到乐亭东北边入海了",
    },
    "daqinghe-ming": {
        # 利津县城 118.253, 37.491（Wikidata Q1198358）；铁门关遗址 118.472, 37.727（OpenStreetMap）
        "line": [ne([1159128895], (116.25, 36.17), (118.28, 37.52)), (118.36, 37.62), (118.47, 37.74)],
        "sides": [("jiyang", "南"), ("putai", "北")],
        "why": "利津以下照明代的走法连：《方舆纪要》卷三十一说河从利津县东流到县东北入海，铁门关在「縣北七十里」「以控濱海之險」；再往东的陆地大多是 1855 年以后黄河淤出来的",
    },
    "lancangjiang-ming": {"line": [ne([1159119517], (99.02, 27.60), (101.16, 21.56))]},
    # 和澜沧江并排往南流：线倒过来存，名字就写在西边，不夹在两条河中间
    "lujiang-ming": {"line": [ne([1159112449], (98.72, 27.60), (98.72, 23.28))], "back": True},
    "wusongjiang-ming": {"line": [ne([1159123017], (120.63, 31.13), (121.51, 31.39))]},
    "luquhe-ming": {"line": [ne([1159110651], (109.13, 48.68), (117.06, 48.76))]},
    "lijiang-ming": {"line": [osm("桂江", (110.446, 25.891), (111.31, 23.468))]},

    # —— 2026-12 第三轮补的支流 ——
    # 滹沱河：晋州以下改过好几次道，照《明史》各县的方位连 1582 年的走法
    "hutuohe-ming": {
        "line": [osm("滹沱河", (113.368, 39.201), (115.02, 38.05)), by("jinzhou-zhending", "南"), (115.25, 38.06), by("anping-zhending", "南", 4), by("shenzhou", "东北", 6),
                 by("wuqiang", "南", 2), by("wuqiang", "东南", 2.5), (116.00, 38.10), by("xian-xian", "西南", 3), by("xian-xian", "南", 2), by("xian-xian", "东南", 3), by("jiaohe", "北", 5), (116.60, 38.33), (116.838, 38.55)],
        "why": "晋州以下照 1582 年的走法用几个点连：晋州「南有滹沱河」；安平「滹沱河舊在縣南，萬曆二十三年自束鹿縣南行，始不經縣境」；深州「在東北」；武强「南有滹沱河，舊合於漳，萬曆二十六年北出饒陽縣境」；献县「經縣南，至青縣合衛河」（《明史·地理志一》）。今天的河从饶阳到献县，再往东北流进子牙河",
    },
    # 漳河：临漳以下 1582 年走北边，和滏阳河合在一起。依据见 why
    "zhanghe-ming": {
        "line": [(112.66, 36.10), by("zhangzi", "南", 2), (113.00, 36.15), (113.05, 36.32), by("xiangyuan", "南", 3), (113.10, 36.56), ne([1159128429], (113.15, 36.62), (114.45, 36.25)),
                 by("linzhang", "西", 6), by("cheng-an", "南", 2), (114.74, 36.47), by("feixiang", "西北", 2), by("quzhou-guangping", "西南", 2), by("jize", "东"),
                 by("pingxiang-shunde", "西南", 2), by("ren-xian", "东", 3), by("longping", "东", 4), by("longping", "东北", 5), by("ningjin-zhending", "东南", 4), by("xinhe", "北", 3),
                 by("jizhou-zhending", "西北", 2), by("hengshui", "西"), by("wuyi-zhending", "西北"), by("wuqiang", "东南", 2.5)],
        "why": "源头一段今天的数据没有，照《明史》用几个点连：长子「西南有發鳩山」「濁漳水發源於此」，襄垣「南有濁漳水」。临漳以下今天往东流进卫河，1582 年不是这样：《明史·河渠志五》说正德以后「漳、滏匯流，而入衛之道漸堙矣」，《读史方舆纪要》卷十说「萬曆初，漳河嘗北徙，由魏縣入曲周縣之滏陽河」，所以照《地理志》各县的方位连：成安南、肥乡西北、曲周西南、鸡泽东、平乡西南、宁晋东南、冀州西北、衡水西、武邑西北，到武强东边合滹沱河",
    },
    "chaohe-ming": {
        "line": [osm("潮河", (116.664, 41.438), (117.138, 40.584)), (117.07, 40.53), osm("潮河", (117.001, 40.468), (116.728, 40.103)), (116.72, 40.02), (116.6588, 39.9059)],
        "why": "密云水库里的一段用一个点连；顺义到通州，明代走通州城东（「白河」），今天的潮白河改到东边去了，也用几个点连",
    },
    "yishui-baoding": {"line": [osm("易水", (115.149, 39.252), (115.987, 39.108))]},
    "wudinghe-ming": {"line": [osm("无定河", (108.948, 38.002), (110.429, 37.043))], "sides": [("mizhi", "西"), ("suide", "东")]},
    "huangshui-ming": {"line": [osm("湟水", (100.868, 36.984), (103.365, 36.12))]},
    "taohe-ming": {"line": [osm("洮河", (101.765, 34.378), (103.347, 35.924))]},
    # 汶水：1411 年起在戴村筑坝，水全往南送到南旺，接济运河；今天的主流往西进了东平湖
    "wenshui-ming": {
        "line": [osm("大汶河", (117.919, 36.027), (116.553, 35.905)), osm("小汶河", (116.553, 35.893), (116.328, 35.585)), (116.3616, 35.5849)],
        "why": "戴村坝以下照明代的走法画小汶河：「永樂中，開會通河，堰汶水西南流，悉入南旺湖」（《明史·地理志二》汶上县）；今天的主流往西流进东平湖",
    },
    "guhe-ming": {"line": [osm("大沽河", (120.301, 37.115), (120.113, 36.189))]},
    "luoshui-ming": {"line": [osm("洛河", (109.786, 34.199), (113.063, 34.841)), (113.196, 34.875)], "why": "河口照《明史》连到汜水县西：「洛水自西，東至滿家溝合汜水入焉」"},
    "yihe-ming": {"line": [osm("伊河", (111.447, 33.828), (112.805, 34.686))]},
    # 汝水：元末把上游截断，引进颍河，从此上下游是两条河，分两段画
    "rushui-ming": {
        "line": [by("xiping", "北"), by("shangcai", "西", 3), (114.27, 33.10), by("runing", "北", 1.8), by("runing", "东", 2.2), osm("汝河", (114.406, 32.90), (115.059, 32.713)),
                 osm("大洪河", (115.06, 32.71), (115.548, 32.409)), (115.604, 32.413)],
        "more": [{"line": [osm("汝河", (112.288, 34.08), (113.594, 33.691)), osm("沙颍河", (113.594, 33.691), (114.29, 33.735))], "sides": [("yancheng-kaifeng", "南")]}],
        "why": "分两段画：上游从嵩县经汝州、襄城、郾城流进颍水；下游从西平起，经上蔡、汝宁、新蔡入淮河。《明史·地理志三》舞阳县：「元末於渦河堨斷其流，使東歸潁，而西平之水始別爲汝源」。西平到汝宁照《明史》说的方位连：西平「北有汝水」，上蔡「西有汝水」，汝阳「北有汝水」；今天的河在汝宁城西南边",
    },
    "yingshui-ming": {
        "line": [(113.03, 34.42), osm("沙颍河", (113.251, 34.339), (114.28, 33.76)), by("xihua", "西北", 3), by("xihua", "北", 2.5), by("xihua", "东", 3), osm("沙颍河", (114.62, 33.63), (115.56, 33.2)), ne([1159111837], (115.56, 33.2), (116.52, 32.5))],
        "sides": [("yingshang", "东")],
        "names": [],
        "why": "登封到禹州、西华一段用几个点连：《明史》登封「西有少室山，潁水中源出焉」，西华「北有潁水」",
    },
    "guohe-ming": {"line": [osm("涡河", (114.444, 34.395), (117.214, 32.939))]},
    "suishui-ming": {
        "line": [by("chenliu", "东北"), by("qi-xian-kaifeng", "北"), by("suizhou-guide", "东北"), by("ningling", "南"), by("guide", "南"), by("xiayi", "东南"), by("yongcheng", "南"),
                 osm("濉河", (116.782, 33.873), (116.982, 33.735)), by("lingbi", "北", 25), by("suining-huaian", "西北", 3), by("suining-huaian", "北", 1.7), by("suining-huaian", "东北", 3), by("suqian", "东南"), (118.318, 33.927)],
        "names": [],
        "why": "这条河今天大半已经断流，只有宿州北边一小段照今天的河道，别处照史书说的方位连：陈留「東北有睢水」，杞县「北有睢水」，睢州「東北」，宁陵「南有睢水」，夏邑「東南」，永城「在縣南」，宿迁「東南有睢水，入大河，曰睢口」（《明史·地理志》）；归德「在府城南」，睢宁「在縣治北」（《读史方舆纪要》）",
    },
    "qinhuaihe-ming": {
        "line": [osm("句容河", (119.179, 31.949), (118.865, 31.862)), osm("秦淮河", (118.86, 31.867), (118.793, 32.025)), osm("秦淮河", (118.763, 32.031), (118.724, 32.078)), (118.708, 32.091)],
        "why": "只画从句容来的一支，溧水来的那支没有画",
    },
    "loujiang-ming": {
        "line": [osm("娄江", (120.636, 31.326), (120.842, 31.366)), by("kunshan", "南", 2), by("taicang", "南"), osm("娄江", (121.303, 31.52), (121.4, 31.515))],
        "why": "昆山、太仓一段用两个点连：太仓「南有劉河，其入海處曰劉河口」",
    },
    "baimao-ming": {"line": [osm("白茆塘", (120.746, 31.638), (121.081, 31.765))]},
    "caoejiang-ming": {
        "line": [(120.70, 29.55), by("sheng-xian", "西南", 2), by("sheng-xian", "南"), by("sheng-xian", "东", 1.6), osm("曹娥江", (120.833, 29.615), (120.737, 30.229))],
        "why": "嵊县城南的剡溪用几个点连：「南有剡溪，源出天台諸山，下流爲曹娥江」",
    },
    "oujiang-ming": {
        "line": [ne([1159128375], (119.04, 27.79), (120.57, 28.11)), by("wenzhou", "北"), (120.80, 27.98), (120.95, 27.95)], "sides": [("qingtian", "南")],
        "why": "温州以下是宽的江口，今天的数据没有线，用几个点连",
    },
    # 上杭三面是水，河绕得很紧，只画东边一面；大埔，《明史》说河在南、《读史方舆纪要》说「在縣治北」，今天的河在北，不挪
    "hanjiang-ming": {
        "line": [osm("韩江", (116.459, 25.97), (116.383, 25.089)), (116.432, 25.068), by("shanghang", "东", 1.6), (116.436, 25.035), osm("韩江", (116.443, 25.017), (116.706, 23.462))],
        "sides": [("tingzhou", "东")],
    },
    # 《明史》说「上饒江……經城北」，《读史方舆纪要》说「在府城南」，今天的河也在城南，不挪
    "xinjiang-ming": {"line": [osm("信江", (118.265, 28.815), (116.441, 28.696))]},
    "leishui-ming": {"line": [osm("耒水", (113.487, 25.676), (113.309, 25.874)), osm("耒水", (113.108, 25.929), (112.638, 26.929))], "why": "东江水库里的一段直接连起来"},
    "zishui-ming": {"line": [osm("资水", (111.256, 27.007), (112.664, 28.829))], "sides": [("yiyang", "南", "《读史方舆纪要》")]},
    "lishui-ming": {"line": [osm("澧水", (110.088, 29.469), (112.325, 29.049))]},
    "fujiang-ming": {"line": [osm("涪江", (103.80, 32.90), (106.273, 29.988))], "sides": [("long-an", "东"), ("shehong", "东")]},
    "tuojiang-ming": {
        "line": [ne([1159110835], (103.62, 31.00), (104.79, 29.85)), by("zi-xian", "西", 1.6), by("zi-xian", "南", 1.5), by("zi-xian", "东南", 2.2), ne([1159110835], (104.92, 29.77), (105.45, 28.89))],
        "sides": [("jianzhou-chengdu", "东"), ("neijiang", "西"), ("fushun", "东")],
        "why": "资县一段用几个点连：「南有珠江，即雒江也」",
    },
    "daduhe-ming": {"line": [ne([1159116839], (100.07, 33.01), (103.72, 29.56)), (103.773, 29.551)]},
    "dachonghe-ming": {"line": [ne([1159122343], (97.62, 34.06), (101.80, 26.61))]},
    "panjiang-ming": {"line": [ne([1159112165], (103.92, 25.88), (106.13, 24.97))]},
    # 田州、奉议隔河相对，只差 2 公里：河从两城正中间过，不再绕城
    "youjiang-ming": {
        "line": [ne([1159122459], (105.26, 24.45), (106.83, 23.76)), (106.872, 23.745), (106.9004, 23.7282), (106.925, 23.71), ne([1159122459], (106.94, 23.69), (108.09, 22.84))],
        "keep": ["tianzhou", "fengyi"], "sides": [("shanglin-sien", "北"), ("guohua", "西")],
        "why": "田州「東南有南盤江」，奉议「北濱南盤江」，河从两城中间过",
    },
    "liujiang-ming": {
        "line": [ne([1159128701], (109.46, 25.65), (109.49, 24.42)), ne([1159128695], (109.49, 24.42), (109.53, 23.80)), ne([1159112477], (109.53, 23.80), (110.09, 23.40))],
        "sides": [("liuzhou", "南"), ("wuxuan", "西")],
    },
    "songhuajiang-ming": {"line": [ne([1159124271, 1159124255, 1159128931, 1159118095], (127.15, 43.0), (132.52, 47.71))]},
}


def load_rivers():
    """今天的河道，编号 → 一段或几段坐标"""
    want = {i for r in RIVERS.values() for part in (r, *r.get("more", [])) for p in part["line"] if isinstance(p, dict) and "ids" in p for i in p["ids"]}
    from_osm = {i for i in want if isinstance(i, str)}
    want -= from_osm
    with zipfile.ZipFile(RAW / f"{NAME}.zip") as z:
        z.extractall(RAW / "_unzipped")
    out = {}
    for sr in shapefile.Reader(str(RAW / "_unzipped" / f"{NAME}.shp"), encoding="utf-8", encodingErrors="replace").iterShapeRecords():
        i = int(sr.record["ne_id"])
        if i in want:
            g = shape(sr.shape.__geo_interface__)
            out[i] = [[(round(x, 5), round(y, 5)) for x, y in p.coords] for p in getattr(g, "geoms", [g])]
    if want - set(out):
        raise SystemExit(f"今天的河道数据里没有这些编号：{sorted(want - set(out))}")
    for i in from_osm:
        f = RAW_OSM / f"{i[4:]}.json"
        if not f.exists():
            raise SystemExit(f"缺少 {f.relative_to(ROOT)}：怎么下载见 data/raw/osm/README.md")
        out[i] = [[(round(v["lon"], 5), round(v["lat"], 5)) for v in w["geometry"]] for w in json.loads(f.read_text(encoding="utf-8"))["elements"] if w.get("geometry")]
    return out


def load_towns():
    """1582 年画在图上的城和关口：id → (名字, 位置)"""
    out = {}
    for f in sorted(ENT.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d["kind"] not in ("site", "pass"):
            continue
        names = [n["name"] for n in d["names"] if n["begin"] <= YEAR <= n["end"] and not n.get("alias")]
        at = [s["geometry"]["coordinates"] for s in d.get("states", []) if s["begin"] <= YEAR <= s["end"] and s["geometry"].get("type") == "Point"]
        if names and at:
            out[d["id"]] = (names[0], tuple(at[0]))
    return out


def apart(a, b):
    """两点的距离，度（东西方向按纬度折算）"""
    return math.hypot((a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), a[1] - b[1])


def km_xy(p, q):
    """从 p 到 q：往东、往北各多少公里"""
    return (q[0] - p[0]) * 111.32 * math.cos(math.radians(p[1])), (q[1] - p[1]) * 110.95


def beside(at, angle, km):
    a = math.radians(angle)
    return (at[0] + km * math.sin(a) / (111.32 * math.cos(math.radians(at[1]))), at[1] + km * math.cos(a) / 110.95)


def walk(today, ids, start, end):
    """沿着今天的河道从起点走到终点（最短路）；断开的地方，端头接到别的线上最近的点，接头按 5 倍距离算，免得抄近路"""
    parts = [p for i in ids for p in today[i]]
    links = {}

    def link(a, b, w):
        links.setdefault(a, []).append((b, w))
        links.setdefault(b, []).append((a, w))

    for p in parts:
        for a, b in zip(p, p[1:]):
            link(a, b, apart(a, b))
    points = [(v, k) for k, p in enumerate(parts) for v in p]
    for k, p in enumerate(parts):
        for e in (p[0], p[-1]):
            d, v = min(((apart(e, v), v) for v, kk in points if kk != k and abs(v[1] - e[1]) < JOIN_DEG), default=(9, None))
            if 0 < d < JOIN_DEG:
                link(e, v, d * 5)
    a, b = (min(links, key=lambda v: apart(v, q)) for q in (start, end))
    for at, q in ((a, start), (b, end)):
        if apart(at, q) > 0.15:
            raise SystemExit(f"{ids}：{q} 附近没有河道（最近的在 {apart(at, q):.2f} 度以外）")
    best, prev, heap = {a: 0}, {}, [(0, a)]
    while heap:
        w, u = heapq.heappop(heap)
        if u == b:
            break
        if w > best[u]:
            continue
        for v, ww in links[u]:
            if w + ww < best.get(v, 1e9):
                best[v], prev[v] = w + ww, u
                heapq.heappush(heap, (w + ww, v))
    if b not in best:
        raise SystemExit(f"{ids}：从 {start} 走不到 {end}")
    path = [b]
    while path[-1] != a:
        path.append(prev[path[-1]])
    return path[::-1]


def around(line, at, angle):
    """让河从城的某一边绕过去：离城近的一段换成三个点，绕城走一段弧。返回新的线和这三个点"""
    km = [math.hypot(*km_xy(at, v)) for v in line]
    near = [i for i, x in enumerate(km) if x < CUT_KM]
    if near:
        before, after = line[:near[0]], line[near[-1] + 1:]
    else:  # 城附近正好没有点，从最近的那一节断开
        i = min(range(len(line) - 1), key=lambda k: LineString(line[k:k + 2]).distance(Point(at)))
        before, after = line[:i + 1], line[i + 1:]
    arc = [beside(at, angle + x, PASS_KM) for x in (-60, 0, 60)]
    if before and after and apart(before[-1], arc[0]) + apart(arc[-1], after[0]) > apart(before[-1], arc[-1]) + apart(arc[0], after[0]):
        arc.reverse()
    return before + arc + after, arc


def smooth(line, fixed, towns):
    """抹平小弯，城附近抹得少；fixed 里的点（自己连的、挪过的）不动"""
    s = LineString(line)
    near = [False] * len(line)
    for _, q in towns.values():
        if s.distance(Point(q)) < NEAR_TOWN_DEG:
            near = [n or apart(v, q) < NEAR_REACH_DEG for n, v in zip(near, line)]
    out, k = [line[0]], 0
    while k < len(line) - 1:
        # 一段一段抹：到固定的点、或者「城附近」和别处交界的地方为止
        m = k + 1
        while m < len(line) - 1 and line[m] not in fixed and near[m] == near[k + 1]:
            m += 1
        out += list(LineString(line[k:m + 1]).simplify(SMOOTH_NEAR_DEG if near[k + 1] else SMOOTH_DEG, preserve_topology=False).coords)[1:]
        k = m
    # 弯角磨圆：每一节两头各去掉四分之一，最多 ROUND_DEG
    r = [out[0]]
    for a, b in zip(out, out[1:]):
        f = min(0.25, ROUND_DEG / max(apart(a, b), 1e-9))
        r += [(a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g) for g in (f, 1 - f)]
    return [(round(x, 3), round(y, 3)) for x, y in r + [out[-1]]]


def off_by(raw, line, moved):
    """画出来的线和今天的河道最多差多少公里；挪过边的地方（城的上下游约 8 公里）不算"""
    s, worst = LineString(line), 0
    for seg in raw:
        g = LineString(seg)
        for i in range(0, int(g.length / 0.01) + 1):
            p = g.interpolate(i * 0.01)
            if any(apart((p.x, p.y), q) < 0.08 for q in moved):
                continue
            q = s.interpolate(s.project(p))
            worst = max(worst, math.hypot(*km_xy((p.x, p.y), (q.x, q.y))))
    return worst


def name_spots(line, spots):
    """大河的名字写在哪几处：河上离给的点最近的地方，字转多少度照河的走向（转得太多，字倒过来了，就反过来写）"""
    s, out = LineString(line), []
    for x, y, side in spots:
        at = s.project(Point(x, y))
        p, a, b = s.interpolate(at), s.interpolate(max(0, at - NAME_REACH_DEG)), s.interpolate(min(s.length, at + NAME_REACH_DEG))
        east, north = km_xy((a.x, a.y), (b.x, b.y))
        turn = (-math.degrees(math.atan2(north, east)) + 90) % 180 - 90
        out.append([round(p.x, 3), round(p.y, 3), round(turn), side])
    return out


def draw(rid, r, today, towns, wrong):
    """画一段：返回线、最多差多少公里、用了哪些今天的河道、按史书挪过的城、河在各城的哪一边"""
    line, raw, fixed, moved = [], [], set(), []
    for p in r["line"]:
        if isinstance(p, tuple):
            seg = [p]
        elif "town" in p:
            seg = [beside(towns[p["town"]][1], BEARING[p["way"]], p["km"])]
            moved.append(towns[p["town"]][1])
        else:
            seg = walk(today, p["ids"], p["start"], p["end"])
            raw.append(seg)
        if len(seg) == 1:
            fixed.add(seg[0])
        if line and apart(line[-1], seg[0]) > JUMP_DEG:
            raise SystemExit(f"{rid}：{line[-1]} 到 {seg[0]} 隔得太远，多半是城的 id 或者起点写错了")
        line += [v for v in seg if not line or v != line[-1]]
    asked = {s[0]: s[1] for s in r.get("sides", [])}
    for t, (_, at) in towns.items():
        s = LineString(line)
        q = s.interpolate(s.project(Point(at)))
        x, y = km_xy(at, (q.x, q.y))
        if t not in r.get("keep", []) and (t in asked or math.hypot(x, y) < CLOSE_KM):
            line, arc = around(line, at, BEARING[asked[t]] if t in asked else math.degrees(math.atan2(x, y)))
            fixed.update(arc)
            moved.append(at)
    line = smooth(line, fixed, towns) + r.get("exact", [])
    worst = math.ceil(off_by(raw, line, moved))
    # 核对：城在河的哪一边
    s, rows = LineString(line), []
    for t, (name, at) in towns.items():
        q = s.interpolate(s.project(Point(at)))
        x, y = km_xy(at, (q.x, q.y))
        km, a = math.hypot(x, y), math.degrees(math.atan2(x, y)) % 360
        if t in asked:  # 从城往《明史》说的方向走，3 公里以内要碰到河；往反方向走，不能碰到
            ahead, back = (s.intersects(LineString([at, beside(at, BEARING[asked[t]] + turn, 3)])) for turn in (0, 180))
            if not ahead or back:
                wrong.append(f"{rid}：河应该在{name}城{asked[t]}，没有画对")
        if km < 6:
            rows.append(f"{name}{asked.get(t) or ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][int((a + 22.5) % 360 // 45)]} {km:.1f}")
    ids = [i for p in r["line"] if isinstance(p, dict) for i in p.get("ids", [])]
    print(f"{rid:20s}{sum(map(len, raw)):5d} 点 → {len(line):3d} 点，最多差 {worst} 公里；河在城的哪一边、几公里：{'，'.join(rows) or '附近没有城'}")
    return line, worst, ids, r.get("sides", [])


def main():
    today, towns, features, features_osm, wrong = load_rivers(), load_towns(), [], [], []
    for rid, r in RIVERS.items():
        parts = [draw(rid, p, today, towns, wrong) for p in (r, *r.get("more", []))]
        line, worst = parts[0][0], max(p[1] for p in parts)
        ids, asked = [i for p in parts for i in p[2]], [s for p in parts for s in p[3]]
        uses_osm, uses_ne = any(isinstance(i, str) for i in ids), any(not isinstance(i, str) for i in ids)
        data = "、".join(["Natural Earth 1:10m，公有领域"] * uses_ne + ["© OpenStreetMap contributors，ODbL"] * uses_osm)
        said = [f"照今天的河道画（{data}），小弯抹平了，和今天的河道最多差约 {worst} 公里"]
        for book in dict.fromkeys(s[2] if len(s) > 2 else "《明史·地理志》" for s in asked):
            why = "今天的数据太粗、" if not uses_osm else "城的位置只准到一两公里，"
            said.append(f"{why}画到城的另一边去的，照{book}说的方位挪过来：" + "、".join(f"{towns[s[0]][0]}城{s[1]}" for s in asked if (s[2] if len(s) > 2 else "《明史·地理志》") == book))
        if r.get("why"):
            said.append(r["why"].rstrip("。"))
        lines = [[list(v) for v in (p[0][::-1] if r.get("back") else p[0])] for p in parts]
        (features_osm if uses_osm else features).append({
            "type": "Feature", "id": rid,
            "properties": {"changes": "。".join(said) + "。", **({"nameSpots": name_spots(line, r["names"])} if "names" in r else {})},
            "geometry": {"type": "LineString", "coordinates": lines[0]} if len(lines) == 1 else {"type": "MultiLineString", "coordinates": lines},
        })
    if wrong:
        raise SystemExit("画错了边：\n  " + "\n  ".join(wrong))
    for out, fs in ((OUT, features), (OUT_OSM, features_osm)):
        out.write_text(json.dumps({"type": "FeatureCollection", "features": fs}, ensure_ascii=False), encoding="utf-8")
        print(f"{len(fs)} 条河 → {out.relative_to(ROOT)}，{out.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
