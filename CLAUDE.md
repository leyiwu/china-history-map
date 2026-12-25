# 舆图 (Yutu) — 历史小说地理图谱

**一句话目标：** 读到一个古地名时，一分钟内找到它，看到它在故事发生年代属于哪里，并借助地形、河流和距离理解人物接下来的行动。

完整需求和路线图见 [PLAN.md](PLAN.md)，各阶段任务 prompt 见 [PROMPTS.md](PROMPTS.md)。每次开工前先读 PLAN.md 中与当前 phase 相关的章节，尤其是 **§2.5（几种区别）** 和 **§6（数据模型）**。

## 技术栈

- 前端：Vite + React + TypeScript
- 地图：MapLibre GL JS（3D terrain + hillshade），Turf.js 做几何计算
- 搜索：MiniSearch 或 Fuse.js，简繁转换用 OpenCC-js
- 数据格式：小数据用 GeoJSON / JSON，大数据用 PMTiles（静态托管、按需加载）
- 数据处理：Python（geopandas / shapely）+ tippecanoe，脚本放在 `scripts/`
- 部署：纯静态网站，无后端，**可以公开部署，但只能包含可公开数据**。完整的 CHGIS 图层只在本地加载，不上线（CHGIS EULA 禁止在网上再分发）。2026-12-12 CHGIS 回信：非商业使用默认获准，用 CHGIS 的点推算出来的结果不算 CHGIS 数据，可以公开（见 data/SOURCES.md §1）。规则见 PLAN.md §6「数据分层」。

不要擅自更换技术栈。确实需要换的话，先说明理由并等我确认。

## 目录结构

```
PLAN.md  PROMPTS.md  CLAUDE.md
docs/                  # 计划、核对清单、待办（公开）
private/               # 私人文件，如申请邮件草稿（不进 git）
data/raw/              # 下载的原始数据（不进 git，只保留说明文件）
data/local/            # 仅本地的中间数据，如从 CHGIS 整批摘出的县治点（不进 git、不部署）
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

年代（时间断面）的配置在 `src/periods.ts`：年份、名称、说明，每个年代画哪些本站生成的几何（`generated`），以及只属于这个年代的图层名称、显示级别和「关于」页说明。加年代就在那里加一条，要填什么见 [docs/roadmap-ming.md](docs/roadmap-ming.md)「第一步」。

配色和字体在 `src/theme.ts`，有三套风格。加图层时颜色从 `THEME` 里取，三套各配一个，不要写死在别处。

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
- **CHGIS 数据分层（硬性规定；2026-12-12 按 CHGIS 回信修订，回信要点见 data/SOURCES.md §1）**：
  - 原始 CHGIS 文件，以及从中整批摘出的数据（如某一年的全部县治点），放 `data/raw/`、`data/local/`、`public/local/`，不进 git、不部署；
  - 前端由 `VITE_ENABLE_LOCAL_LAYERS` 控制是否加载这些图层，生产构建默认关闭；`npm run check:public` 必须通过；
  - 可以写脚本用 CHGIS 的点**推算**新的结果（如用县治点做泰森多边形，推算州的约略范围），推算结果可以公开；推算用的点留在本机；
  - public 数据里的记录（Entity）仍然逐条整理，可以引用 CHGIS 坐标作为依据，但**禁止写脚本把 CHGIS 整批转成 public 记录**；
  - 按编号摘出的 CHGIS 多边形（`data/curated/extracts/`）要去掉 CHGIS 的原始属性，并在 data/SOURCES.md 里写明来源。回信说这类派生数据可以留在「local service」里，没说包不包括公开网站和公开仓库；2026-12-15 决定不再去信问，摘录照旧不放公开（2026-12-13 起地图上的郡国只画治所，现在一个摘录也没有）。公开仓库的 git 历史里还留着早先的几份摘录，不清理；
  - 用到 CHGIS 的地方，界面上必须显示规定的引用文字（见 data/SOURCES.md §1），并说明我们做了哪些修改；推算出来的结果，还要简短说明推算方法；
  - CHGIS 不保证每个时期、每个地区都完整，推算结果的质量由我们把关：和史料核对，对不上的列出来。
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
npm run build:data              # 只校验并生成数据，一个年代一个文件夹：src/generated/<年份>/data-<年份>.json
npm run typecheck               # 类型检查
node scripts/check-live.mjs https://leyiwu.me/china-history-map/   # 核对线上每个文件和本地 dist/ 是否一致（部署工作流最后一步会自动跑）
python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt   # 数据脚本环境
node scripts/jgz_counties.mjs   # 整理《续汉书·郡国志》的县名表（第一次运行从维基文库下载原文到 data/raw/wikisource/）→ data/local/
.venv/bin/python scripts/build_county_seeds.py   # 给《郡国志》的县找 CHGIS 196 年的县治点 → data/local/（只留本机）
.venv/bin/python scripts/build_zhou_voronoi.py   # 由治所点（郡国治所、县城、上一步的县治点）重新生成各州约略范围和陆上的州界（还需要 Natural Earth，见 data/raw/natural-earth/README.md）
.venv/bin/python scripts/build_han_extent.py    # 只把现有的各州合并成「汉」的范围（上一条结尾会自动跑）
node scripts/mingshi_dili.mjs   # 整理《明史·地理志》（卷40–46）的府州县、卫所、土司名单（第一次运行从维基文库下载）→ data/local/
.venv/bin/python scripts/build_ming_seeds.py     # 给《明史》名单找 CHGIS 1582 年的治所点 → data/local/（只留本机，对不上的列在同名 .txt）
.venv/bin/python scripts/build_sheng_voronoi.py  # 由治所点重新生成 1582 年两京十三司的约略范围、界线和「明」的范围
.venv/bin/python scripts/check_sheng_1582.py     # 核对上一条：和 CHGIS 府级多边形逐省比，再对《明史》的四至（只打印）
.venv/bin/python scripts/build_ming_rivers.py    # 由今天的河道（Natural Earth、OpenStreetMap）重新生成 1582 年的河，并核对河在各城的哪一边；加了河边的城要再跑一次
.venv/bin/python scripts/build_ming_lakes.py     # 由今天的湖面（Natural Earth）重新生成 1582 年太湖、鄱阳湖、巢湖、西海的湖面
.venv/bin/python scripts/build_wall_remains.py   # 由 OpenStreetMap 上的长城重新生成今天还在的长城遗迹（原始数据怎么取见 data/raw/osm/README.md）
```

- 数据入口：`data/curated/entities/<id>.json`（手工记录，一个地点一个文件，文件名必须等于 id）、`data/curated/sources.json`（来源表）、`data/curated/extracts/`（按编号摘出的 CHGIS 多边形，属于 public 层；现在没有，见该目录 README）、`data/curated/generated/`（本站生成的几何，如各州范围）
- 部署：push 到 main 后 GitHub Actions 自动构建并发布到 GitHub Pages（`.github/workflows/deploy.yml`）。最后一步用 `scripts/check-live.mjs` 核对线上每个文件和本次构建是否一致，对不上就让工作流失败
- `src/generated/` 是生成的数据文件，不进 git，一个年代一个文件夹。网页先下载选中的年代，再在后台把别的年代下好（`src/useEraData.ts`）。整份的 `src/generated/entities.json` 只给本机的核对脚本用，不发布
- 录入时不用管一个地方进哪个文件夹，`npm run build:data` 按记录里的年份分（`src/years.ts` 的 `erasOf`）：两个年代都有的，两个文件夹各放一份；哪个年代都没有的，放进最近的年代。一条关系在哪个年代有效，两头的主名就都要写到那一年，不然报错；分完还会拼回去和整份比，不一样也报错
- 年代文件用 `?url` 引入，构建后文件名带内容指纹（`assets/data-1582-<指纹>.json`）。不要放回 `public/` 的固定地址：GitHub Pages 的 CDN 不认查询参数，2026-12-13 固定地址的 `data/entities.json` 被发成 0 字节，用同一个提交重新部署也没换掉
- 开发模式下地图对象挂在 `window.__map`，只用于调试
