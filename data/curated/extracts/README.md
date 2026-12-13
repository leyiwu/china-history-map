# CHGIS 多边形摘录（现在没有）

这里原来放从 CHGIS V6 Time Series Prefecture Polygons 按编号摘出的少量郡国多边形（`scripts/extract_chgis.py` 生成），
地图上画成徐州一带东海郡、彭城国、下邳国的范围。2026-12-13 起十三州改由治所点推算，地图上的郡国一律只画治所，
这里不再有摘录，摘录脚本也删了（都在 git 历史里，见 data/SOURCES.md §1「本站的 CHGIS 派生数据」）。

以后要放回来，先按 CLAUDE.md「CHGIS 数据分层」办：去掉 CHGIS 的原始属性，在 data/SOURCES.md 写明来源；
CHGIS 回信说的「local service」包不包括公开网站和公开仓库，问清以前不放。

`scripts/build-data.mjs` 会读这里和 `data/curated/generated/` 的 `.geojson`，记录里的 `geometry.ref` 写成「文件名#要素 id」。
