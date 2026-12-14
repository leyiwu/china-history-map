# 舆图 · 三国地名地图

**在线使用：<https://leyiwu.me/china-history-map/>**

读《三国演义》《三国志》时碰到一个古地名，在这里搜一下：它在哪、今天叫什么、当时属于哪个州郡、周围是什么地形，两地相距多远。

![东汉末的州郡](public/og.jpg)

## 现在有什么

时间断面：**东汉末 · 196 年**（政区大体按《续汉书·郡国志》，州治和 194 年分出的雍州按 196 年）

- **州**：司隶校尉部和各州（包括 194 年从凉州分出的雍州），推算的约略范围（见下文「州怎么画的」）和刺史治所
- **105 个郡国**：《郡国志》的完整名单，治所位置
- **约 120 个常见地名**：许都、邺、襄阳、江陵、成都、建业、白帝城、虎牢关、阳平关、剑阁、官渡、长坂、赤壁、街亭、五丈原、麦城、隆中、祁山、夏口……
- 3D 地形、简繁搜索、两地直线距离

每条记录都注明来源，事件说明引用《三国志》原文。**位置精度分四级**（确切城址、大致位置、只知区域、有争议），地图上看得出区别。没有可靠依据的宁可不画，标「待考」。

## 发现错误？有史料可以补充？

这个项目最需要读过史书的人帮忙。

- **最简单**：在网站上点开地点，点详情卡底部的「纠错 / 补充史料」，会打开一个填好地点的 GitHub issue。
- **或者**直接[提 issue](https://github.com/leyiwu/china-history-map/issues/new/choose)，选「地名纠错」「新增地名」或「补充史料」。
- **会改 JSON 的**：每个地点是 `data/curated/entities/` 下的一个文件，直接提 PR。规则见 [CONTRIBUTING.md](CONTRIBUTING.md)。

请尽量写上**书名、卷次和原文**。只凭印象的说法，我们会先标「待考」。

## 州怎么画的

史书只记了每个州辖哪些郡国、每个郡国辖哪些县，没有边界。这里的州界是推算的：

1. 取治所的坐标：各郡国的治所、本站录的县城，以及《续汉书·郡国志》各县在 CHGIS 里的县治点（只在本机用来推算，不进仓库，见 [data/SOURCES.md](data/SOURCES.md) §1）
2. 做泰森多边形：每块地分给离它最近的点
3. 按各郡国 196 年的隶属关系合并成州：大体同《郡国志》，史书里查得到的改动按改动后的算（如 194 年从凉州分出雍州）
4. 用海岸线裁掉海面，并去掉离治所太远的地方（郡国治所外扩约 200 公里、县城外扩约 50 公里以外）

所以州界是县与县之间的折线，只能看大致方位，会切过山脊和河流。CHGIS 缺一些边郡的县，那里主要靠郡治推算。
脚本：[`scripts/jgz_counties.mjs`](scripts/jgz_counties.mjs)（整理《郡国志》县名表）、[`scripts/build_county_seeds.py`](scripts/build_county_seeds.py)（找 CHGIS 县治点）、[`scripts/build_zhou_voronoi.py`](scripts/build_zhou_voronoi.py)（推算州界）。重新生成要先在本机下载 CHGIS，见 [CLAUDE.md](CLAUDE.md) 的常用命令。

## 数据来源

| 来源 | 用途 | 许可 |
|---|---|---|
| 《后汉书·郡国志》《三国志》《华阳国志》《水经注》《元和郡县图志》《资治通鉴》胡三省注（维基文库） | 政区名单、治所、河道、事件 | 公有领域 |
| CHGIS V6（哈佛大学费正清中心、复旦大学历史地理研究中心） | 单条记录的治所坐标，每条注明 SYS_ID；推算州界用的县治点（只在本机） | 非商业使用，须注明出处；推算结果要说明方法 |
| 维基百科、Wikidata | CHGIS 覆盖不到的边郡、战场、关隘的大致位置 | CC BY-SA / CC0 |
| OpenFreeMap / OpenStreetMap | 现代底图 | ODbL |
| AWS Terrain Tiles | 地形 | 见其说明 |
| Natural Earth | 海岸线 | 公有领域 |

CHGIS 规定的引用文字："CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.

更详细的调研见 [data/SOURCES.md](data/SOURCES.md)，逐条核对记录见 [docs/v0.1-checklist.md](docs/v0.1-checklist.md)。

## 本地运行

需要 Node.js 20 以上。

```bash
npm install
npm run dev        # 校验数据并启动 http://localhost:5173
npm run build      # 数据校验 → 类型检查 → 生产构建 → 检查没有混入仅本地数据
```

重新生成州的范围需要 Python 和 Natural Earth 数据（见 `data/raw/natural-earth/README.md`）：

```bash
python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt
.venv/bin/python scripts/build_zhou_voronoi.py
```

## 许可

- 代码：[MIT](LICENSE)
- 本项目整理的数据（`data/curated/`）：[CC BY-NC 4.0](LICENSE-DATA)，署名、非商业使用
- 第三方数据按各自的许可；CHGIS 数据仅供非商业使用
