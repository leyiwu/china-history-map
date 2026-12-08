// 生产构建后检查 dist/：不能包含任何仅本地数据（CHGIS 完整图层等，见 PLAN.md §6「数据分层」）。
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

let files;
try {
  files = walk(DIST);
} catch {
  console.error("check:public：找不到 dist/，请先构建。");
  process.exit(1);
}

const problems = [];
for (const f of files) {
  const rel = relative(DIST, f);
  if (rel.split(/[\\/]/)[0] === "local") problems.push(`${rel}：local/ 目录不能发布`);
  if (/\.(shp|dbf|shx|prj|zip|pmtiles)$/i.test(rel)) problems.push(`${rel}：原始 GIS 或瓦片文件不能发布`);
  if (/\.(js|json|geojson)$/.test(rel) && statSync(f).size < 20_000_000) {
    const txt = readFileSync(f, "utf8");
    if (txt.includes("VITE_ENABLE_LOCAL_LAYERS=true")) problems.push(`${rel}：构建时打开了仅本地图层`);
  }
}
if (process.env.VITE_ENABLE_LOCAL_LAYERS === "true") problems.push("生产构建时设置了 VITE_ENABLE_LOCAL_LAYERS=true");

if (problems.length) {
  console.error("check:public 失败：\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(`check:public 通过：${files.length} 个文件，没有仅本地数据。`);
