# 维基文库《後漢書》郡國志（卷109–113）

`scripts/jgz_counties.mjs` 第一次运行时，从维基文库下载《後漢書 (維基文庫點校本)》卷109–113（郡國一至五）的 wikitext，
存成这里的 `後漢書-卷109.json` 等文件（维基文库 API `action=parse` 的输出），以后只读本地文件。
脚本用它整理出《郡国志》的州、郡国、县名表，写到 `data/local/jgz-counties.json`，再由 `scripts/build_county_seeds.py`
给每个县找 CHGIS 的县治点，用来推算十三州的范围。

- 页面：https://zh.wikisource.org/wiki/後漢書_(維基文庫點校本)/卷109 到 卷113
- 用的版本（revid）：卷109 14157965、卷110 14157984、卷111 14157989、卷112 14157993、卷113 14157997
- 许可：原文是公有领域；维基文库的文字按 CC BY-SA 4.0 授权。这里的文件和整理出的县名表只在本机用，不进 git、不部署
- 重新下载：删掉这里的 json 文件，再运行 `node scripts/jgz_counties.mjs`。维基文库的页面以后可能改动，脚本按每个郡国的「N 城」核对县数，对不上会报出来
