"""从 CHGIS V6 中摘取**指定的**少量记录，写入 public 层的 curated 数据。

遵守 CHGIS EULA 第 4 条（使用部分数据并注明出处）：
- 只按下面 PICKS 里列出的 SYS_ID 摘取，不做整批转换（见 CLAUDE.md）；
- 我们做的修改：几何简化（Douglas-Peucker，容差 0.002°，约 200 米），
  以及把若干郡国多边形合并成「州」的范围。这些修改会写进输出文件的 changes 字段，界面上会显示。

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
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/chgis"
OUT = ROOT / "data/curated/extracts/chgis-xuzhou-196.geojson"

SIMPLIFY_TOLERANCE = 0.002

# 东汉末徐州一带、在 196 年有效的郡国多边形（CHGIS V6 Time Series Prefecture Polygons）
PICKS = {
    91297: "donghai-jun",   # 东海郡 81–197
    91330: "guangling-jun", # 广陵郡 67–219
    91231: "pengcheng-guo", # 彭城国 88–219
    91280: "xiapi-guo",     # 下邳国 126–205
}

# 由上面的郡国合并出的「州」范围。琅邪国在 CHGIS 中没有这一时期的多边形，所以不完整。
DERIVED = {
    "xuzhou-cishibu": {
        "members": ["donghai-jun", "langya-guo(缺)", "pengcheng-guo", "guangling-jun", "xiapi-guo"],
        "from": ["donghai-jun", "guangling-jun", "pengcheng-guo", "xiapi-guo"],
        "note": "由 CHGIS 东海郡、广陵郡、彭城国、下邳国四个多边形合并而成；琅邪国在 CHGIS 中没有这一时期的多边形，因此北部不完整。",
    }
}


def read_polygons() -> dict[int, dict]:
    z = RAW / "v6_time_pref_pgn_utf_wgs84.zip"
    if not z.exists():
        raise SystemExit(f"缺少 {z}。请先按 data/SOURCES.md 下载 CHGIS。")
    with tempfile.TemporaryDirectory() as tmp:
        zipfile.ZipFile(z).extractall(tmp)
        shp = next(Path(tmp).rglob("*.shp"))
        r = shapefile.Reader(str(shp), encoding="utf-8")
        found = {}
        for sr in r.iterShapeRecords():
            rec = sr.record.as_dict()
            if rec["SYS_ID"] in PICKS:
                found[rec["SYS_ID"]] = {"record": rec, "geom": shape(sr.shape.__geo_interface__)}
    missing = set(PICKS) - set(found)
    if missing:
        raise SystemExit(f"CHGIS 中找不到这些 SYS_ID：{missing}")
    return found


def main() -> None:
    found = read_polygons()
    features = []
    geoms = {}
    for sys_id, key in PICKS.items():
        rec, geom = found[sys_id]["record"], found[sys_id]["geom"]
        g = geom.buffer(0).simplify(SIMPLIFY_TOLERANCE, preserve_topology=True)
        geoms[key] = g
        features.append({
            "type": "Feature",
            "id": key,
            "properties": {
                "key": key,
                "chgis_sys_id": sys_id,
                "name_ch": rec["NAME_CH"],
                "type_ch": rec["TYPE_CH"],
                "beg_yr": rec["BEG_YR"],
                "end_yr": rec["END_YR"],
                "geo_src": rec["GEO_SRC"],
                "changes": f"几何简化（容差 {SIMPLIFY_TOLERANCE}°）",
            },
            "geometry": mapping(g),
        })
    for key, spec in DERIVED.items():
        u = unary_union([geoms[k] for k in spec["from"]]).buffer(0)
        u = u.simplify(SIMPLIFY_TOLERANCE, preserve_topology=True)
        features.append({
            "type": "Feature",
            "id": key,
            "properties": {
                "key": key,
                "derived_from": spec["from"],
                "changes": spec["note"],
            },
            "geometry": mapping(u),
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fc = {
        "type": "FeatureCollection",
        "citation": '"CHGIS Version 6." (c) Fairbank Center for Chinese Studies and the Institute for Chinese Historical Geography at Fudan University, Dec 2016.',
        "features": features,
    }
    OUT.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"写入 {OUT.relative_to(ROOT)}：{len(features)} 个要素，{OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
