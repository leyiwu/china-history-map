# 舆图 (Yutu) — 历史小说地理图谱

**一句话目标：** 读到一个古地名时，一分钟内找到它，看到它在故事发生年代属于哪里，并借助地形、河流和距离理解人物接下来的行动。

完整需求和路线图见 [PLAN.md](PLAN.md)，各阶段任务 prompt 见 [PROMPTS.md](PROMPTS.md)。每次开工前先读 PLAN.md 中与当前 phase 相关的章节，尤其是 **§2.5（几种区别）** 和 **§6（数据模型）**。

## 技术栈

- 前端：Vite + React + TypeScript
- 地图：MapLibre GL JS（3D terrain + hillshade），Turf.js 做几何计算
- 搜索：MiniSearch 或 Fuse.js，简繁转换用 OpenCC-js
- 数据格式：小数据用 GeoJSON / JSON，大数据用 PMTiles（静态托管、按需加载）
- 数据处理：Python（geopandas / shapely）+ tippecanoe，脚本放在 `scripts/`
- 部署：纯静态网站，无后端，**可以公开部署，但只能包含可公开数据**。完整的 CHGIS 图层只在本地加载，等拿到书面许可后再上线（CHGIS EULA 禁止在网上再分发）。规则见 PLAN.md §6「数据分层」。

不要擅自更换技术栈。确实需要换的话，先说明理由并等我确认。

## 目录结构

```
PLAN.md  PROMPTS.md  CLAUDE.md
docs/                  # 计划、核对清单、待办（公开）
private/               # 私人文件，如申请邮件草稿（不进 git）
data/raw/              # 下载的原始数据（不进 git，只保留说明文件）
data/local/            # 由 CHGIS 批量生成的仅本地数据（不进 git、不部署）
public/local/          # 前端加载的仅本地图层（不进 git、不部署）
data/curated/
  entities/*.json      # 手工整理的地理实体（Entity 模型）
  sources.json         # 来源表
  regimes.json         # 政权：id、名称、颜色
  units.json           # 历代里长等单位换算
data/SOURCES.md        # 数据来源调研：链接、许可、引用要求
scripts/               # 数据清洗与转换，必须可复现
public/tiles/          # 生成的 PMTiles / GeoJSON
src/                   # 前端代码
```

**数据和界面代码必须分开。** 界面代码里不能硬编码地名、坐标、年份。

## 设计原则（摘自 PLAN.md §2.5）

1. **一个名称可能指多种东西**：城址（点）、治所（点 + 关系）、行政辖区（面）、区域称谓（面或只给方位）、政权控制范围（面）、线状要素（河道/道路/运河/长城）。搜索结果要把它们区分开。
2. **城址会迁移、治所会变化**：位置按时间段存（一个 Entity 有多个 `GeoState`）；辖区和治所是两个 Entity，用带年代的 `seat_of` 关系连接。
3. **定位精度分级并可视化**：`exact` / `approx` / `area` / `disputed`，地图样式和搜索结果里都要看得出区别。
4. **现代地貌和历史图层分开**：现代 DEM 只作为共用的地形底图；历史要素各自带年代和来源。
5. **多个政权同时并列显示**，边界置信度分三档：`documented` / `approximate` / `contested`，配图例。
6. **三种时间分开**：小说成书年代、情节年代、地图断面年代。小说用语和史实不一致的，写进 `novelNotes`。
7. **没有资料就留空**：不硬画，详情里写「待考」。
8. **疑难名字都要能搜到**：拿不准的改名、异名、异说、小说用语、来源之间名字不一致的，都录成别名（`alias: true`），用 `note` 写明性质（如「一说」「小说用语」「CHGIS 作此名，缘由待考」）。主名放最有把握的一个，搜别名会跳到主名记录。以后做多个年代时同理：在任何年代搜曾用名（如搜「建业」），都应该能找到对应的地方。今地名写现行区划（据 Wikidata 等核对）；旧写法（如已撤并的县名）放进 `modern.formerly`，不显示，但能搜到。

## 数据原则（硬性规定）

- **不编造历史数据。** 坐标、年份、名称、边界都必须有依据。不要凭记忆填写；必须查证的就去查。
- **每条历史数据都要带 `sourceIds`**，指向 `data/curated/sources.json` 里的条目，尽量附可点开的 URL。
- **精度必须标注。** 拿不准的用 `approx` / `area` / `disputed`，不要标成 `exact`。
- **查不到依据的**：几何留空，`notes` 里写「待考」，并在交付时列成清单给我审核。
- **发现数据和我的认知或其他来源冲突时**：不要偷偷修改，列出来让我决定。
- **年份用整数，公元前用负数**（公元前 210 年 = `-210`）。公元 0 年不存在。
- **原始大文件不进 git**：`data/raw/` 下的数据文件已在 `.gitignore` 中忽略，只提交说明和下载脚本。
- 有版权的资料（如谭其骧《中国历史地图集》）**只能用于人工比对**，不能复制或抓取。
- **CHGIS 数据分层（硬性规定）**：
  - 原始 CHGIS 文件，以及由它批量生成的任何东西，放 `data/raw/`、`data/local/`、`public/local/`，不进 git、不部署；
  - 前端由 `VITE_ENABLE_LOCAL_LAYERS` 控制是否加载这些图层，生产构建默认关闭；`npm run check:public` 必须通过；
  - public 数据里的单条手工记录可以引用 CHGIS 坐标作为依据，但**禁止写脚本把 CHGIS 整批转成 public 数据**；
  - 用到 CHGIS 的地方，界面上必须显示规定的引用文字（见 data/SOURCES.md §1），并说明我们做了哪些修改。
- **historical-basemaps 不用于中国疆域**（实测有错，见 data/SOURCES.md §2）。
- 遇到需要注册账号、同意条款或下载许可受限的数据，**停下来告诉我**，由我自己操作。

## 工作方式

- 一个 session 只做一个 phase。复杂的 phase 先给计划，我确认后再写代码。
- 每完成一个子功能就 git commit。
- 改完界面后，在浏览器里实际走一遍验收流程并截图，不要只说「做好了」。
- 交付时说明：做了什么、怎么验证的、哪些没做或待考证。

## 常用命令

```bash
npm install                     # 安装前端依赖（需要 Node.js，已用 Homebrew 安装）
npm run dev                     # 先生成数据，再启动开发服务器 http://localhost:5173
npm run build                   # 生成数据 → 类型检查 → 生产构建 → check:public
npm run build:data              # 只校验并生成 public/data/entities.json
npm run typecheck               # 类型检查
python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt   # 数据脚本环境
.venv/bin/python scripts/extract_chgis.py   # 从 CHGIS 摘取指定的少量记录（需要先下载 CHGIS）
.venv/bin/python scripts/build_zhou_voronoi.py   # 由郡国治所重新生成十三州约略范围和陆上的州界（需要 Natural Earth，见 data/raw/natural-earth/README.md）
.venv/bin/python scripts/build_han_extent.py    # 只把现有的十三州合并成「汉」的范围（上一条结尾会自动跑）
```

- 数据入口：`data/curated/entities/<id>.json`（手工记录，一个地点一个文件，文件名必须等于 id）、`data/curated/sources.json`（来源表）、`data/curated/extracts/`（CHGIS 摘取结果，单条引用，属于 public 层）、`data/curated/generated/`（本站生成的几何，如十三州范围）
- 部署：push 到 main 后 GitHub Actions 自动构建并发布到 GitHub Pages（`.github/workflows/deploy.yml`）
- `public/data/` 是生成的，不进 git
- 开发模式下地图对象挂在 `window.__map`，只用于调试
