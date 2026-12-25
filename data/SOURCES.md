# 数据来源调研（Phase 0）

调研日期：2026-12-08。所有许可条款都在当天从官方页面或 API 读取，不是凭记忆写的。
样本放在 `data/raw/`（不进 git），每个子目录有 README 说明下载方式。

---

## 总结论

| 来源 | 用途 | 结论 |
|---|---|---|
| **CHGIS V6** | 历史政区、治所、河流（核心） | ✅ 最合适，**需要你本人下载**（下载即视为接受 EULA）。⚠️ **禁止在网上再分发**，影响部署方式，见下文 |
| historical-basemaps | 朝代疆域 | ❌ **不推荐用于中国**：实测精度不够，有明显错误 |
| AWS Terrain Tiles (Terrarium) | 3D 地形 | ✅ 直接可用，免注册；需附较长的署名 |
| Mapterhorn | 3D 地形（备选） | 🟡 更新更精细的开源地形，许可还没核实清楚，作为备选 |
| OpenFreeMap | 现代底图（县/村/路/河） | ✅ 直接可用，免 key；有中文字段 `name:zh` / `name:zh-Hans` |
| Natural Earth | 海岸线、今天的河道和湖面 | ✅ 公有领域，免注册，可以改、可以再分发 |
| Wikidata | 古地名坐标补充；今天的县城、镇的坐标 | 🟡 CC0 可用。古地名很稀疏，只能补充；今天的县城、镇、街道很全，1582 年的属州和县大多用它 |
| CBDB | 古地名坐标与隶属关系 | 🟡 CC BY-NC-SA 4.0，有坐标字段和 CHGIS ID；文件约 140 MB，**下载前问你** |
| 宋代数字地名录 (Digital Gazetteer of the Song Dynasty) | 宋代政区 | 🟡 CC BY-ND，**不允许改编**，只能参考或原样引用 |
| OpenHistoricalMap | 疆域、历史要素 | 🟡 CC0，但没找到宋金等中国疆域数据，暂不依赖 |
| 谭其骧《中国历史地图集》 | 人工比对 | 🔒 有版权，只做人工参考 |

### 最重要的两个发现

**1. CHGIS 不允许把数据放到网上再分发。**
EULA 第 5 条：未经 CHGIS 管理委员会书面同意，不得通过互联网以可下载方式再分发 CHGIS 数据，也不得把整个图层放进面向公众的作品。第 3 条：仅限非商业的学术研究和教育用途。

对项目的影响：
- **自己本地使用完全没问题。**
- 如果把网站公开部署，并把 CHGIS 图层做成瓦片放上去，就等于在网上再分发，**不允许**。
- 可选方案：
  - (a) 网站只在本地运行，或部署后加访问控制，只有你自己能看；
  - (b) 公开版只放我们**手工整理**的数据（引用 CHGIS 作为依据，属于「使用部分数据并注明出处」），不放整个 CHGIS 图层；
  - (c) 给 CHGIS 发邮件申请许可（chgis@fas.harvard.edu）。
- 我的建议：先按 (a) 做，以后想公开再考虑 (b) 或 (c)。这需要你确认。
- **结果（2026-12-12）**：按 (b) 公开上线，同时按 (c) 去信申请；CHGIS 回信同意非商业使用，用 CHGIS 的点推算出来的结果可以公开，要点见 §1「CHGIS 回信」。

**2. historical-basemaps 的中国疆域不能用。**
实测（见 `data/raw/historical-basemaps/`）：
- 1200 年的文件里仍然是「Liao（辽）」，而辽在 1125 年已经灭亡，那时应该是金；
- 1200 年的「Song Empire」北界到了北纬 39.9°，相当于覆盖整个华北。南宋实际以淮河—秦岭为界，大约在北纬 32–34°；
- 1100 年西南写的是「Nan Chao（南诏）」，而当时应该是大理；
- 公元 200 年只有一个「Han」，没有三国割据；
- 时间切片很稀疏（100 年一档），没有 1142、262 这种关键年份；
- 许可是 GPL-3.0。

**替代方案（建议）：用 CHGIS 推算政权疆域。** CHGIS 有按年份变化的府州级多边形（`v6_time_pref_pgn`）。把某一年属于同一政权的府州合并，就得到这个政权的疆域，精度远高于 historical-basemaps。前提是 CHGIS 覆盖了辽、金、西夏等政权的府州，这一点需要等你下载后核实。没有覆盖到的部分，就手工画重点边界（如宋金以淮河—秦岭为界），并标成「约略」。

---

## 1. CHGIS V6 — 中国历史地理信息系统

- **官网**：https://chgis.fas.harvard.edu/data/chgis/v6/
- **下载**：Harvard Dataverse https://dataverse.harvard.edu/dataverse/chgis_v6（中国大陆用户的官方分发方是复旦大学历史地理研究中心）
- **EULA**：https://doi.org/10.7910/DVN/FDLFJ3
  - 仅限非商业的学术研究和教育用途；
  - 必须注明出处，**使用 EULA 第 4 条规定的「Mandatory Citation」原文**：`"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.`，并说明对数据做了哪些修改。（注意：官网和 README 上的引用写法略有不同；EULA 是协议本身，以 EULA 为准。）
  - 禁止在网上再分发（见上文）；
  - 第 7 条：**下载或使用即视为接受 EULA** → 所以按项目规则，数据文件由你本人下载。
- **CHGIS 回信（2026-12-12，答复 2026-12-08 去信申请在公开网站上非商业使用）**，要点：
  1. 非商业使用 CHGIS 数据，默认获准；
  2. 以 CHGIS 的点为依据独立生成的结果（例如用 CHGIS 治所点构造的多边形）不是 CHGIS 数据，不受 CHGIS 许可约束；但除了原数据的引用文字，还要简短说明生成方法（回信举的英文例句，大意是「行政区界线据 CHGIS V6 数据集、用泰森多边形法推算」）；
  3. 按专题（某个时期或地区）从 CHGIS 摘出、去掉原始属性的数据，算 CHGIS 原始数据的派生数据，可以保留在「local service」里，前提是在数据说明里声明来源。「local service」是否包括公开网站和公开仓库，回信没说；2026-12-15 决定不再去信问，摘录照旧不放公开，公开仓库 git 历史里早先的几份摘录不清理；
  4. CHGIS 不保证每个时期、每个地区都完整，派生数据的质量由使用者自己把关。
  - 据此改写的规则见 CLAUDE.md「CHGIS 数据分层」和 PLAN.md §6「数据分层」；本站用到 CHGIS 的派生数据，列在本节末尾「本站的 CHGIS 派生数据」。
- **不需要注册账号**，Dataverse 可以直接下载。
- **关键数据集**（都有 UTF-8 + WGS84 版本）：

| 数据集 | DOI | 内容 | 大小 |
|---|---|---|---|
| V6 Time Series Prefecture Points | 10.7910/DVN/WW1PD6 | 历代府州级治所点（带起止年份） | ~0.3 MB |
| V6 Time Series County Points | 10.7910/DVN/Q9VOF5 | 历代县级治所点 | ~0.5 MB |
| **V6 Time Series Prefecture Polygons** | 10.7910/DVN/I0Q7SM | **历代府州级辖区多边形**（推算疆域的关键） | ~31 MB |
| 1820 Layers UTF8 | 10.7910/DVN/ST5KKM | 1820 年省/府/县、河流、湖泊 | ~13 MB |
| 1911 Layers UTF8 | 10.7910/DVN/HHVVHX | 1911 年各级政区 | 未查 |
| Ming Courier Routes and Stations | 10.7910/DVN/SB8ZTM | 明代驿路、驿站（Phase 6 用） | ~0.15 MB |
| README / Data Dictionary | 6CHSR7 / SNCEAU | 说明文档（CC0，**已下载**） | — |

- **数据模型**（来自已下载的 data dictionary，见 `data/raw/chgis-docs/`）：
  - 每条记录：`name_utf`（简体）、`name_utf_alt`（繁体）、`name_rom`（拼音）、`type_utf`（政区类型，如 州/郡/国/县/府/路）、`beg_year` / `end_year`、`beg_chg_type` / `end_chg_type`（为什么开始或结束，如改名、废除）、`pres_loc`（今地）、`x_coord` / `y_coord`、`x_y_type`（坐标是真实治所还是质心）、`geo_src`（定位依据，如 `FROM_TAN` = 与谭图比对过）、`beg_rule` / `end_rule`（年份精确到朝代、年号还是具体年份）；
  - `partof_table`：上下级隶属关系，带年份；
  - `pt_id` 是治所点，`bou_id` 是辖区多边形 —— **CHGIS 本身就把「治所」和「辖区」分开存**，和我们 PLAN.md §2.5 的设计一致，可以直接映射；
  - 政区类型里有「州 Han–南北朝 = region（刺史部）」「郡」「王国」「侯国」「县」，所以东汉末的徐州、下邳国、彭城国、沛国、沛县**应该都有记录**（需要下载后核实）。
- **其他**：`data/raw/chgis-docs/periods/MajorChinaPeriods_Lex_2015-12-21.csv` 是一张朝代表，含起止年份、首都和坐标，可以直接作为我们时间轴预设的参考（CC0）。
- **待核实（等你下载后）**：时间序列多边形覆盖哪些年代；是否包含辽、金、西夏等非宋政权的府州；Phase 1 用的东汉末徐州相关记录。

### 本站的 CHGIS 派生数据

按回信第 2、3 点整理（2026-12-13；2026-12-21 加上 1582 年的，22 日补完府一级、九边、东南抗倭以后各重算过一次）。现在公开的只有推算结果，没有从 CHGIS 摘出的多边形：

| 数据 | 文件 | 公开吗 | 来源和修改 |
|---|---|---|---|
| 各州的约略范围、州界、汉的范围 | `data/curated/generated/zhou-voronoi-196.geojson`、`zhou-borders-196.geojson`、`han-196.geojson` | 公开 | 推算结果（回信第 2 点：不算 CHGIS 数据）。用治所点做泰森多边形，按 196 年的隶属合并成州（大体同《续汉书·郡国志》）；治所点是本站录的郡国治所和县城，加上下一行的县治点。方法写在「关于」、地图的引用文字和每个州的详情卡里。由 `scripts/build_zhou_voronoi.py` 生成 |
| 《郡国志》各县的 CHGIS 县治点 | `data/local/county-seeds-196.geojson` | 不公开，只在本机 | V6 Time Series County Points 里和《郡国志》县名对得上、140 年（不行再找 196 年）有效的记录的坐标，取 X_COOR、Y_COOR 字段（见下）。1181 个县对上 871 个。由 `scripts/build_county_seeds.py` 生成，只用来推算上一行 |
| 明 1582 年两京十三司的约略范围、它们之间的界线、明的范围 | `data/curated/generated/sheng-voronoi-1582.geojson`、`sheng-borders-1582.geojson`、`ming-1582.geojson` | 公开 | 推算结果（回信第 2 点）。用治所点做泰森多边形，按 1582 年的隶属合并成省（《明史·地理志》，万历十年以后的改动倒推回去）；治所点是本站录的治所和城，加上下一行的点；辽东的东边另外用到女真各城的点（本站的记录）、鸭绿江的线（Natural Earth）和汤站堡今天的位置（Wikidata）。方法写在「关于」、地图的引用文字和每个省的详情卡里。由 `scripts/build_sheng_voronoi.py` 生成 |
| 《明史·地理志》各府州县、卫所、土司的治所点 | `data/local/ming-seeds-1582.geojson`（清单在同名的 `.txt`） | 不公开，只在本机 | V6 Time Series County Points、Prefecture Points 里和《明史》名单对得上、1582 年有效的记录的坐标；1582 年没有的，43 处取清代同一座城或同名治所的点，24 处取今天县城的位置（Wikidata）。1751 处州县等和 200 个府级里找到 1577 处；另有 170 处 CHGIS 有、名单里对不上的（多是卫所、土司和字形不同的县），看它落在 CHGIS 的哪个府级多边形里，就算哪个府。由 `scripts/build_ming_seeds.py` 生成，只用来推算上一行 |
| CHGIS 1582 年的府级多边形各属哪个省 | `data/local/ming-pref-prov-1582.json` | 不公开，只在本机 | 只有多边形的编号、名字和它归哪个省，没有几何。`scripts/check_sheng_1582.py` 用它在本机逐省核对推算结果。多边形本身没有进任何公开文件：只用来认同名的点、给上一行的 170 处定府，和核对 |

以前用过、现在不用的：
- 东海 91297、广陵 91330、彭城 91231、下邳 91280 四个郡国的多边形（`data/curated/extracts/chgis-xuzhou-196.geojson`，Phase 1 起公开）：合并成徐州的范围，东海、彭城、下邳三个还在地图上画成郡国的范围。2026-12-13 起徐州和别的州一样推算，郡国一律只画治所，这个摘录和生成它的 `scripts/extract_chgis.py` 都删了，仍留在 git 历史里；
- 南边会稽 90462、豫章 97191、庐陵 97185、南海 92252 四个郡的多边形，曾用来定南边的州界，地图上不画（`data/curated/extracts/chgis-south-196.geojson`，2026-12-13 的提交 `dcefee1` 加入）。同一天改为推算后删掉，仍留在 git 历史里。

**核对 CHGIS 时发现的问题**（回信第 4 点：质量由我们把关）：
- County Points 的 shapefile 里，有 564 条记录（25–220 年有效的 97 条）点的位置和它自己的 X_COOR、Y_COOR 字段相差 5 公里以上（按球面距离），另有 10 条这两个字段是空的。字段和 PRES_LOC（今地）一致，是点的位置不对，例如鄳县 83164、肤施县 70422、圜阴县 70414、雕阴县 70418、昭武县 70601、显美县 70609。Prefecture Points 也有 117 条（25–220 年有效的 2 条）。本站一般用 X_COOR、Y_COOR 字段；
- 也有反过来、字段错了的：图形里的点和今址对得上，字段却是别的记录的坐标，或者偏到了别处。2026-12-21 拿今址里的地名和今天的地名（Wikidata）比了一遍字段和图形相差 5 公里以上的点。196 年推算用的点里只有沮县 200064 是这样：今址写「今陕西略阳县东南茶店镇」，图形里的点就在茶店镇，字段偏北约 9 公里。推算时改用图形里的点（`scripts/build_county_seeds.py` 的 `SHAPE_POINT`），沔水的起点也跟着挪了。郃阳县 70307 拿不准：字段在今韩城附近，图形在今合阳县城，今址写「今陕西合阳县东夏阳镇」，没有改。1582 年也有这样的，比如凤翔府 211453 的字段就是汉代郿县的坐标、涉县 82243 的字段就是武安县的坐标。都已经改用图形里的点，列在 `scripts/build_ming_seeds.py` 的 `SHAPE_POINT`。绵竹县 96141、延安府的保安县 70369 两处，字段和图形都不对，待考，列在 docs/todo.md「明 1582 待考、待定」；
- 196 年的苍梧郡多边形（92278）没有包括谢沐（41960）、荔浦（43932）两个县点；
- 东海郡多边形（91297）包括了《郡国志》属鲁国的蕃、薛和属沛国的公丘，彭城国多边形（91231）包括了属沛国的竹邑、符离，原因待考；
- 东汉这一时期缺县的郡：并州的上郡、西河、五原、云中、定襄、朔方，凉州的汉阳、武都、安定、武威、酒泉、张掖属国，幽州的广阳、渔阳、辽东、玄菟、乐浪、辽东属国，交州的交趾、九真、日南，益州的广汉属国。《郡国志》1181 个县里有 310 个找不到对应的点，大多在这些郡。

1582 年（2026-12-21、22）：
- 1582 年有效的县级点 1416 个、府级点 266 个里，72 个（66 + 6）图形里的点和坐标字段相差 5 公里以上。照旧用坐标字段，只有几条相反，字段不对、图形里的点才对，推算时用图形里的点：庄浪卫 211588（字段在今青海乐都，和碾伯的几条相同；今址写「今甘肃永登县」，差约 82 公里；更早的 211586、211587 也这样），甘州卫 211571（字段偏西北约 31 公里；图形里的点和清代甘州府 212286 相同），凤翔府 211453（字段是汉代郿县 70930 的坐标，偏东南约 49 公里），平凉府 211546（字段是唐宋平凉县 70160 的坐标，偏西约 13 公里），宁夏卫 211562（字段在今贺兰县，偏东北约 11 公里；图形里的点和清代宁夏府 211822 相同，在今银川老城），永昌卫 211579（字段是唐宋番和县 70517 的坐标，偏西约 11 公里），涉县 82243（字段是武安县 82232 的坐标，偏东约 49 公里），商丘县 82075（字段是更早的睢阳县 82072 的坐标，偏东北约 8 公里；图形里的点在商丘古城，和归德府 84009 相同），通渭县 70020（字段是会宁县 70016 的坐标，偏北约 57 公里），泾州 211594（清代的记录，补 1582 年用；字段是唐宋泾州 211591 的坐标，偏西南约 18 公里）；
- 2026-12-24 录属州和县时，拿本站定的位置（今天的老城区，或者旧城所在的镇）和 CHGIS 1582 年的点比：能比的 1,029 处里，998 处相差不到 3 公里。差得多的里头，有些是 CHGIS 的点不在它自己写的今址上：汶川 200262（绵虒镇，差 16 公里）、高明 42325（明城镇，15）、永川 44709（永川城郊，15）、清源 95624（清徐县城，15）、井陉 88433（县西南城关，11）、宾川州 80031（州城，10）、东安 88211（旧安次，7）、武清 88196（旧武清，7）、平利 200431（老县，6）、东阿 45306（旧东阿，5）。推算省界时用的还是 CHGIS 的点，没有换：这十处里只有井陉、平利离画出来的省界不到 30 公里；
- 孟连司 212145（府级，1406–1708）在 1582 年有效，可是《明史·云南土司三》说孟琏长官司嘉靖年间废了、万历十三年（1585）才重设，县级的两条也断开（45440 到 1527 年，45441 从 1584 年起）。推算时不用这个点；
- 拿 1582 年的 245 个府级多边形查：名字相同的治所点有 235 个，坐标字段落在自己多边形外面的只有庄浪卫；
- 没有 1582 年的点：辽东全部；北直隶的通州、大兴、宛平、良乡、房山、顺义，山东的济宁州、临清州、德州等。河西一个县也没有（本来就不设县），只有卫所；
- 咸宁县 70664（1452–1781）的点在西安府城以北约 6.5 公里，今址写「今西安市西北十二里」，可《明史·地理志三》说咸宁「倚。治東偏」，是西安城里的附郭县；
- 太原府 94021（1368–1911）和阳曲县 95638（1126–1911）的点在汾河西边约 3 公里，可《明史·地理志二》说阳曲「西有汾水」，城在河东；同一座城，元代太原路 210032、冀宁路 210033 的点就在河东。太原的圆点改用今山西督军府旧址（Wikidata Q17040786），重算过各省范围，一个字节不差；
- 临清：85163（1127–1368）、85164（1369–1488）、86010（1776–1911）。《明史》说景泰元年（1450）又迁到闸东北三里筑城，CHGIS 没有记这次迁移，1489–1775 年没有记录；
- 历城县 45022 的坐标字段和图形里的点差 2.8 公里，图形里的点和济南府 86003 相同；
- 留县 42818（公元前 223–556）离沛县约 12 公里，它自己的今址却写「江苏沛县东南五十里」（画运河的留城时没有用它）；
- 贵州东南有一片多边形标作「蛮夷」，不属于任何府；台湾标作「非政区国土」。推算时前者按最近的治所分，后者不算在明的范围里。

## 2. historical-basemaps（朝代疆域）

- **仓库**：https://github.com/aourednik/historical-basemaps（2026-12 仍在更新）
- **许可**：GPL-3.0（GitHub API 确认）
- **格式**：GeoJSON，每个时间切片一个文件，字段 `NAME, ABBREVN, SUBJECTO, BORDERPRECISION, PARTOF`
- **时间切片**：公元前 123000 年到 2012 年，中国相关时期约 100 年一档（200, 300 … 1100, 1200, 1279, 1300 …）
- **样本**：已下载 200、1100、1200 三年
- **结论**：❌ 不用于中国疆域，原因见上文。

## 3. 3D 地形

### AWS Terrain Tiles（推荐，Phase 1 用）
- **介绍**：https://registry.opendata.aws/terrain-tiles/
- **瓦片地址**：`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`（实测可用，免注册，256×256 PNG）
- **MapLibre**：`raster-dem` source，`encoding: "terrarium"`
- **许可 / 署名**：https://github.com/tilezen/joerd/blob/master/docs/attribution.md —— 需要列出底层各数据源（中国区域主要来自 SRTM、GMTED2010、ETOPO1）。界面上放一个简短署名 + 链接到完整署名
- **样本**：`data/raw/terrain/terrarium_7_104_52.png`

### Mapterhorn（备选）
- **介绍**：https://protomaps.com/blog/mapterhorn-terrain/ ，数据在 https://source.coop/mapterhorn
- 新的开源地形项目，基于 Copernicus DEM 等，PMTiles 格式，精度可能比 AWS 更好
- **许可没核实清楚** → 如果 Phase 1 发现 AWS 精度不够，再来核实

## 4. 现代底图：OpenFreeMap

- **网站**：https://openfreemap.org/
- **样式**：Liberty。`src/liberty.json` 是 `https://tiles.openfreemap.org/styles/liberty` 的原样副本（2026-12-23 取，43 KB），打开网页时不用先去要它；瓦片、图标和字体仍向他们要
- **换新样式**：他们改了样式，这里不会自动跟着变。要换就跑 `curl -sSf https://tiles.openfreemap.org/styles/liberty -o src/liberty.json`，把画面再核对一遍（`src/mapStyle.ts` 按图层的名字改颜色、去掉不要的层），再改这里和 `public/licenses/liberty.txt` 里的日期
- **免注册、免 API key、无请求限制**；服务按现状提供，可能变更
- **许可**：代码 MIT；样式 Liberty 的代码是 BSD 三条款、外观是 CC BY，原文在 `public/licenses/liberty.txt`，跟着网站一起发布；数据来自 OpenStreetMap（ODbL）。必须署名：OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors
- **矢量瓦片 schema**：OpenMapTiles，maxzoom 14；`place` 和 `boundary` 图层都有 `name:zh`、`name:zh-Hans`、`name:zh-Hant`，能做中文标注；`boundary` 有 `admin_level`（县级界在 OSM 中国一般是 level 6，Phase 1 实测确认）
- 默认 liberty 样式用的是 `name:latin` / `name:nonlatin`，要改成中文，并按 PLAN.md 换成淡雅配色
- **现代行政区划**：直接用这套瓦片的 `boundary` 图层，不再单独下载 GADM（GADM 是非商业许可，没必要多引入一个）

## 5. Wikidata

- **SPARQL**：https://query.wikidata.org/ ，许可 CC0
- **实测**：查「下邳、小沛、彭城、沛县」：
  - 现代「沛县」(Q1361247) 有坐标；
  - 「下邳」有一条标为「三國演義地名」的记录 (Q123584725)，有坐标；
  - 「彭城」「小沛」多数条目没有坐标，或者只是消歧义页
- **结论**：古地名覆盖稀疏，只能作为补充和交叉核对，不能作为主数据源
- **今天的地名很全**（2026-12-24）：1582 年的属州和县，1,199 处里有 1,151 处用的是它的坐标，取的是今天的老城区，或者旧城所在的镇。同名的多，每一处都要看它在哪个市、哪个县，再和《明史》写的方位、CHGIS 的点比过才用

## 6. CBDB 中国历代人物传记资料库

- **网站**：https://cbdb.hsites.harvard.edu/
- **许可**：CC BY-NC-SA 4.0（https://cbdb.hsites.harvard.edu/cbdb-data-licensing-terms）—— 非商业；衍生作品必须用同样许可；需注明 CBDB 和版本号
- **下载**：Hugging Face `cbdb/cbdb-sqlite`，`latest.zip` 约 **140 MB**（SQLite）
- **地点表 `ADDR_CODES`**：有 `c_name_chn`、`c_firstyear` / `c_lastyear`、`c_admin_type`、`x_coord` / `y_coord`、**`CHGIS_PT_ID`**（能和 CHGIS 对接）、`c_alt_names`（别名）
- **另有**：Hugging Face `cbdb/chgis-map`（CHGIS 地图 mbtiles，标为 CC BY-NC-SA 4.0）—— 和 CHGIS EULA 的关系不清楚，暂不使用
- **结论**：适合补别名和交叉核对坐标。没有下载样本，因为文件较大，**下载前需要你确认**

## 7. 宋代数字地名录 (Digital Gazetteer of the Song Dynasty)

- https://d-scholarship.pitt.edu/44108/ ，覆盖 906–1276 年的政区
- **许可 CC BY-ND**：不允许改编 → 只能人工参考，或原样引用
- Phase 2（南宋与金）可以用来人工核对

## 8. OpenHistoricalMap

- https://www.openhistoricalmap.org/ ，CC0（单个要素可能另有 `license` 标签）
- 没找到宋金等中国疆域数据，暂不依赖。以后自己画的疆域，可以考虑贡献回去

## 9. 谭其骧《中国历史地图集》

- 有版权，只做人工比对参考，不复制、不抓取
- 注：CHGIS 的 `geo_src = FROM_TAN` 表示该记录与谭图比对过，可以作为我们的精度依据之一

## 10. Natural Earth（海岸线、今天的河道和湖面）

- https://www.naturalearthdata.com/ ，1:10m，公有领域（https://www.naturalearthdata.com/about/terms-of-use/ ）；下载地址在 `data/raw/natural-earth/README.md`
- **陆地**：推算范围时裁掉海面，海岸线也用它
- **河流中心线**：1582 年的河照它画示意线（`scripts/build_ming_rivers.py` → `data/curated/generated/rivers-1582.geojson`）。不是原样搬：抹平了小弯，明代走得不一样的几段按史书改
- **湖泊**：1582 年的太湖、鄱阳湖、巢湖、西海、捕鱼儿海照它画湖面（`scripts/build_ming_lakes.py` → `data/curated/generated/lakes-1582.geojson`）。洞庭湖、洪泽湖、滇池、洱海的大小和明代差得多，没有用它的湖面
- 用的时候发现的：数据粗，有几处画到了城的另一边；有断开的；没有北江上游（南雄到韶州），广州城南的珠江归在西江里，黄埔以下没有。这几处怎么补的，写在脚本里

## 11. OpenStreetMap 的地名点、长城和小河

- https://www.openstreetmap.org/copyright ，ODbL 1.0：可以改、可以再分发，要写明 © OpenStreetMap contributors，改编出来的数据也得用 ODbL
- **写进记录的坐标，全站不能到 100 处**：基金会的说明（https://osmfoundation.org/wiki/Licence/Community_Guidelines/Substantial_-_Guideline ，2026-12-24 看的）说，一次性取用、少于 100 个地物的，不算「大量」。算了大量，取出来的数据要用 ODbL，和本站的 CC BY-NC 合不到一起。到 2026-12-25 用了 57 处：州县 14 处，堡、港口、岛和战场 5 处，山、河、湖 18 处，内地的关和打过大仗的地方 11 处，后来补的卫所和堡 9 处。只拿来比对、没有写进记录的不算
- 名字里有「长城」的线约 6,000 小段，2026-12-23 从 Overpass 接口取的；取法见 `data/raw/osm/README.md`
- **长城遗迹**：接成一条线，放在单独的文件里（`scripts/build_wall_remains.py` → `data/curated/generated/wall-remains.geojson`）。大多没有写是哪一代修的，所以只当「今天还在的遗迹」画，不当 1582 年的走向
- **Natural Earth 没有的河**：漓江、滹沱河、洛水、涪江等 25 条照 OpenStreetMap 画（`scripts/build_ming_rivers.py` 里的 `osm()`），也单独放一个文件（`data/curated/generated/rivers-osm-1582.geojson`，用 ODbL），不和照 Natural Earth 画的混在一起；取法见 `data/raw/osm/README.md`

---

## 需要你做的事

1. ~~决定部署方式~~ → **已决定（2026-12-08）：(b) + (c) 并行**。公开版只放可公开数据，同时申请许可。规则见 PLAN.md §6「数据分层」，邮件草稿只保存在本机 `private/` 文件夹，不公开。
2. **下载 CHGIS**（下载即接受 EULA，所以要你本人操作）。在 https://dataverse.harvard.edu/dataverse/chgis_v6 下载以下文件（都选 `utf` + `wgs84` 版本），放到 `data/raw/chgis/`：
   - `v6_time_pref_pts_utf_wgs84.zip`（Time Series Prefecture Points）
   - `v6_time_cnty_pts_utf_wgs84.zip`（Time Series County Points）
   - `v6_time_pref_pgn_utf_wgs84.zip`（Time Series Prefecture Polygons，31 MB）
   - 1820 Layers UTF8 中的 `v6_1820_coded_rvr_lin_utf.zip`（河流，Phase 1 可选）
3. **CBDB**（可选）：是否同意下载约 140 MB 的 SQLite 文件。
