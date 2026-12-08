# CHGIS V6 数据（用户本人下载，下载即接受 EULA）

EULA：https://doi.org/10.7910/DVN/FDLFJ3 —— 仅限非商业用途；必须注明出处；禁止在网上再分发。
这里的数据文件不进 git。分层规则见 PLAN.md §6「数据分层」。

| 文件 | Dataverse 数据集 | 内容 | 记录数 | 年代 | 坐标系 |
|---|---|---|---|---|---|
| `v6_time_cnty_pts_utf_wgs84.zip` | V6 Time Series County Points (doi:10.7910/DVN/Q9VOF5) | 县级治所点 | 10,522 | 前 763 – 1912 | WGS84 |
| `v6_time_pref_pts_utf_wgs84.zip` | V6 Time Series Prefecture Points (doi:10.7910/DVN/WW1PD6) | 府州/郡国级治所点 | 5,226 | 前 379 – 1911 | WGS84 |
| `v6_time_pref_pgn_utf_wgs84.zip` | V6 Time Series Prefecture Polygons (doi:10.7910/DVN/I0Q7SM) | 府州/郡国级辖区多边形 | 3,830 | 前 224 – 1911 | WGS84 |
| `v6_1820_coded_rvr_lin_utf.zip` | 1820 Layers UTF8 (doi:10.7910/DVN/ST5KKM) | 1820 年河流 | 5,983 | 1820 | **投影坐标**，使用前需要转成 WGS84 |
| `CHGIS_V6_README.txt` | — | CHGIS 自带说明 | — | — | — |

## 已知数据问题（处理脚本需要应对）
- 结束年份有异常值：县级点有 1 条是 11911，府州级点最大值是 2150；
- 府州多边形里的今址字段叫 `PERS_LOC`，点数据里叫 `PRES_LOC`；
- 府州点的录入日期字段叫 `END_DATE`，其他文件叫 `ENT_DATE`；
- 「州（刺史部）」这一级没有现成的多边形，例如东汉徐州的辖区，需要由下属郡国合并得出；
- 东汉的彭城国、下邳国，政区类型标的是「侯国」（一般认为是王国），需要核实。
