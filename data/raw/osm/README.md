# OpenStreetMap 上今天还在的长城（ODbL）
© OpenStreetMap contributors，按 ODbL 1.0 使用（https://www.openstreetmap.org/copyright）。改编出来的 `data/curated/generated/wall-remains.geojson` 也用 ODbL。

`great-wall.json`：北纬 34–43°、东经 95–128° 之间，名字里有「长城」的线，2026-12-23 从 Overpass 接口取的，6,098 段。用它画线的脚本是 `scripts/build_wall_remains.py`。

下载（服务器忙的时候会出错，等一会儿再试，或者按经度分几段取）：

```
curl -A "data-check/0.1" -o great-wall.json https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:90];
(way["name"="长城"](34,95,43,128); way["name"~"长城"]["barrier"](34,95,43,128););
out tags geom;'
```

# OpenStreetMap 上的河（ODbL）

© OpenStreetMap contributors，按 ODbL 1.0 使用。Natural Earth 没有的河，1582 年照它画：一条河一个文件，放在 `rivers/<河名>.json`，用它的脚本是 `scripts/build_ming_rivers.py`，画出来的在 `data/curated/generated/rivers-osm-1582.geojson`（也用 ODbL）。

下载，以桂江（漓江）为例，2026-12-24 从 Overpass 接口取的，32 段；`(23.3,110.1,25.9,111.6)` 是南、西、北、东四边：

```
mkdir -p rivers && curl -A "data-check/0.1" -o rivers/桂江.json https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:60];
way["waterway"~"^(river|canal|stream)$"]["name"~"^(桂江|漓江)$"](23.3,110.1,25.9,111.6);
out tags geom;'
```
