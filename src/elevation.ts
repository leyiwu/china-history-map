import { TERRARIUM } from "./mapStyle";

// 直接读取地形瓦片里这个点的像素，换算成海拔（米）。
// 不依赖地图当前视角：地图还在飞行、目标处的地形没加载时，map.queryTerrainElevation 会返回 0。
const ZOOM = 12; // 约 38 米一个像素
const SIZE = 256;
const tiles = new Map<string, Promise<ImageData>>();

function loadTile(z: number, x: number, y: number): Promise<ImageData> {
  const key = `${z}/${x}/${y}`;
  let p = tiles.get(key);
  if (!p) {
    const url = TERRARIUM.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`地形瓦片 ${key}：HTTP ${r.status}`);
        return r.blob();
      })
      .then((b) => createImageBitmap(b))
      .then((img) => {
        const c = document.createElement("canvas");
        c.width = c.height = SIZE;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, SIZE, SIZE);
      });
    p.catch(() => tiles.delete(key));
    tiles.set(key, p);
  }
  return p;
}

export async function elevationAt(lng: number, lat: number): Promise<number> {
  const n = 2 ** ZOOM;
  const fx = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const img = await loadTile(ZOOM, x, y);
  const px = Math.min(SIZE - 1, Math.floor((fx - x) * SIZE));
  const py = Math.min(SIZE - 1, Math.floor((fy - y) * SIZE));
  const i = (py * SIZE + px) * 4;
  const [R, G, B] = [img.data[i], img.data[i + 1], img.data[i + 2]];
  return R * 256 + G + B / 256 - 32768; // Terrarium 编码
}
