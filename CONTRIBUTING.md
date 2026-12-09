# 贡献指南

谢谢你愿意帮忙！这个项目的价值全在于**每条数据都有依据**。

## 提 issue（不需要会写代码）

在网站的地点详情卡上点「纠错 / 补充史料」，或在 GitHub 上[新建 issue](https://github.com/leyiwu/china-history-map/issues/new/choose)，有三种表单：

- **地名纠错**：位置、名称、隶属、年代哪里不对
- **新增地名**：小说或史书里出现、地图上还没有的地方
- **补充史料**：已有地点，想补充原文、他说、考证

请写上**书名、卷次和原文**（能附维基文库链接最好）。只凭印象或网络文章的说法也欢迎提，我们会先标「待考」，等有人找到出处。

## 直接改数据（提 PR）

### 一个地点一个文件

每个地点是 `data/curated/entities/<id>.json`，文件名必须等于 `id`。来源统一登记在 `data/curated/sources.json`，记录里用 `sourceIds` 引用。

最小的例子：

```json
{
  "id": "baima",
  "kind": "site",
  "names": [{ "name": "白马", "trad": "白馬", "begin": 25, "end": 280, "level": "县" }],
  "states": [
    {
      "begin": 25, "end": 280,
      "geometry": { "type": "Point", "coordinates": [114.7091, 35.5351] },
      "precision": "approx",
      "sourceIds": ["chgis-cnty", "sgz-1"]
    }
  ],
  "modern": { "name": "河南滑县东南白马墙" },
  "notes": "东郡属县……（引文用「」标出，注明出处）",
  "sources": ["chgis-cnty", "sgz-1"]
}
```

### 硬性规则

1. **不编造。** 坐标、年份、名称、边界都要有依据。查不到就不填几何，`notes` 里写「待考」。
2. **每条记录都要有来源**（`sources`），每个位置状态也要有（`states[].sourceIds`）。
3. **精度如实标**：
   - `exact`：有考古或详细文献定位的城址
   - `approx`：大致可信，误差几公里
   - `area`：只能定位到一片区域（比如只知道「在今某县境内」，点位取县城）
   - `disputed`：说法不一。多个候选位置用 `MultiPoint`，`notes` 里写明每个点是哪一说、出处是什么
4. **年份用整数**，公元前用负数，没有公元 0 年。
5. **小说和史实分开**：小说里的说法写进 `novelNotes`，不要混进 `notes`。
6. **有争议时并列**，不要替读者选一个。
7. **有版权的地图集**（如谭其骧《中国历史地图集》）只能人工比对，不能抄录坐标或边界。
8. **CHGIS**：可以引用单条记录的坐标（注明 SYS_ID），不能整批导入；完整图层不能放进仓库。

### 提交前

```bash
npm run build:data   # 校验数据，报错会写明是哪条记录
npm run build        # 完整构建（CI 也会跑这一步）
```

### 改了郡国的治所坐标？

十三州的范围是用郡国治所算出来的，需要重新生成（见 README「本地运行」），把 `data/curated/generated/zhou-voronoi-196.geojson` 一起提交。

## 致谢

合并的贡献会在网站「关于」页和 README 里致谢。
