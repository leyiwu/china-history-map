// 部署后核对线上文件：dist/ 里的每个文件，线上都要有，而且内容（sha256）一样。
// 2026-12-13 有一次部署，GitHub Pages 报告成功，线上的数据文件却是 0 字节，地图一片空白；
// 部署工作流最后跑这一步，对不上就让工作流失败（GitHub 会标红、发通知）。
// 用法：node scripts/check-live.mjs https://leyiwu.me/china-history-map/
// 刚部署完 CDN 可能还没更新：对不上时每隔 CHECK_LIVE_WAIT_MS 毫秒（默认 30 秒）再核对一次，最多 CHECK_LIVE_TRIES 次（默认 10 次）。
// 以点开头的文件（如 tiles/.gitkeep）网站用不到，不核对。
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const site = process.argv[2];
if (!site) {
  console.error("用法：node scripts/check-live.mjs <网站地址>");
  process.exit(2);
}
// 部署步骤给出的地址是 http://（不会跳到 https://），访客用的是 https://，这里核对 https://
const base = (site.endsWith("/") ? site : `${site}/`).replace(/^http:\/\//, "https://");
const TRIES = Number(process.env.CHECK_LIVE_TRIES ?? 10);
const WAIT_MS = Number(process.env.CHECK_LIVE_WAIT_MS ?? 30000);

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

let files;
try {
  files = walk(DIST)
    .filter((p) => !basename(p).startsWith("."))
    .map((p) => ({ path: relative(DIST, p).split(sep).join("/"), size: statSync(p).size, sha: sha256(readFileSync(p)) }));
} catch {
  console.error("check-live：找不到 dist/，请先构建。");
  process.exit(2);
}

// 访客打开的是网站根地址，它和 index.html 在 CDN 里是两份缓存，两个都核对
const checks = files.flatMap((f) => (f.path === "index.html" ? [f, { ...f, path: "", label: "网站根地址" }] : [f]));

async function mismatches() {
  const bad = [];
  for (const f of checks) {
    const name = f.label ?? f.path;
    try {
      // 单个请求最多等 60 秒，卡住的算这一轮对不上，下一轮再试
      const res = await fetch(new URL(f.path, base), { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(60000) });
      const body = Buffer.from(await res.arrayBuffer());
      if (!res.ok) bad.push(`${name}：HTTP ${res.status}`);
      else if (sha256(body) !== f.sha) bad.push(`${name}：线上 ${body.length} 字节，本次构建 ${f.size} 字节，内容不一样`);
    } catch (e) {
      bad.push(`${name}：${e.message}`);
    }
  }
  return bad;
}

for (let i = 1; i <= TRIES; i++) {
  const bad = await mismatches();
  if (!bad.length) {
    console.log(`check-live 通过：${checks.length} 个地址的内容和本次构建一致（${base}）`);
    process.exit(0);
  }
  console.log(`第 ${i} 次核对，${bad.length} 个文件对不上：\n  ${bad.join("\n  ")}`);
  if (i < TRIES) await new Promise((r) => setTimeout(r, WAIT_MS));
}
console.error("check-live 失败：线上文件和本次构建不一致，请看上面的清单");
process.exit(1);
