"""从 CHGIS V6 中摘取**指定的**少量郡国多边形，写入 public 层的 curated 数据（地图上画的郡国范围）。

依据（见 CLAUDE.md、data/SOURCES.md §1）：
- 只按下面 PICKS 里列出的 SYS_ID 摘取，不做整批转换；
- 按 CHGIS 2026-12-12 的回信，摘出来的多边形去掉 CHGIS 的原始属性（名称、类型、起止年、来源等），
  来源写在 data/SOURCES.md「本站的 CHGIS 派生数据」。回信说这类派生数据可以留在「local service」里，
  是否包括公开网站和公开仓库还没问清；问清以前不再增加；
- 我们做的修改：几何简化（Douglas-Peucker，容差 0.002°，约 200 米），去掉原始属性。
  写进输出文件的 changes 字段，界面上会显示。

十三州的范围不再用 CHGIS 多边形，改由 scripts/build_zhou_voronoi.py 用治所点推算。

用法：
  .venv/bin/python scripts/extract_chgis.py
输入：data/raw/chgis/v6_time_pref_pgn_utf_wgs84.zip（用户本人下载）
输出：data/curated/extracts/chgis-xuzhou-196.geojson
"""

from __future__ import annotations

import json
import tempfile
import zipfile
from pathlib import Path

import shapefile  # pyshp
from shapely.geometry import mapping, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/chgis"
OUT = ROOT / "data/curated/extracts/chgis-xuzhou-196.geojson"
CITATION = '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.'

SIMPLIFY_TOLERANCE = 0.002

# 东汉末徐州一带、在 196 年有效的郡国多边形（CHGIS V6 Time Series Prefecture Polygons），地图上画成郡国的范围
PICKS = {
    91297: "donghai-jun",   # 东海郡 81–197
    91231: "pengcheng-guo", # 彭城国 88–219
    91280: "xiapi-guo",     # 下邳国 126–205
}


def read_polygons() -> dict[int, object]:
    z = RAW / "v6_time_pref_pgn_utf_wgs84.zip"
    if not z.exists():
        raise SystemExit(f"缺少 {z}。请先按 data/SOURCES.md 下载 CHGIS。")
    with tempfile.TemporaryDirectory() as tmp:
        zipfile.ZipFile(z).extractall(tmp)
        shp = next(Path(tmp).rglob("*.shp"))
        r = shapefile.Reader(str(shp), encoding="utf-8")
        found = {}
        for sr in r.iterShapeRecords():
            sys_id = sr.record.as_dict()["SYS_ID"]
            if sys_id in PICKS:
                found[sys_id] = shape(sr.shape.__geo_interface__)
    missing = set(PICKS) - set(found)
    if missing:
        raise SystemExit(f"CHGIS 中找不到这些 SYS_ID：{missing}")
    return found


def main() -> None:
    found = read_polygons()
    features = []
    for sys_id, key in PICKS.items():
        g = found[sys_id].buffer(0).simplify(SIMPLIFY_TOLERANCE, preserve_topology=True)
        features.append({
            "type": "Feature",
            "id": key,
            # 只留本站的键和修改说明；CHGIS 的原始属性不带（来源见 data/SOURCES.md）
            "properties": {
                "key": key,
                "changes": f"几何简化（容差 {SIMPLIFY_TOLERANCE}°，约 200 米），去掉了 CHGIS 的原始属性",
            },
            "geometry": mapping(g),
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fc = {"type": "FeatureCollection", "citation": CITATION, "features": features}
    OUT.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"写入 {OUT.relative_to(ROOT)}：{len(features)} 个要素，{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
