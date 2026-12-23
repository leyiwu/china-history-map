# OpenStreetMap 上今天还在的长城（ODbL）
© OpenStreetMap contributors，按 ODbL 1.0 使用（https://www.openstreetmap.org/copyright）。改编出来的 `data/curated/generated/wall-remains.geojson` 也用 ODbL。

`great-wall.json`：北纬 34–43°、东经 95–128° 之间，名字里有「长城」的线，2026-12-23 从 Overpass 接口取的，6,098 段。用它画线的脚本是 `scripts/build_wall_remains.py`。

下载（服务器忙的时候会出错，等一会儿再试，或者按经度分几段取）：

```
curl -A "data-check/0.1" -o great-wall.json https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:90];
(way["name"="长城"](34,95,43,128); way["name"~"长城"]["barrier"](34,95,43,128););
out tags geom;'
```
