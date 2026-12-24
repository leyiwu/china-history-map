// 河缩小看时，名字写在哪里。
// 地图库顺着线写字，隔一段只试一处；河边城多，常常碰不上空地方，河水、济水这样的大河反而没有名字。
// 所以先把写得下的地方都算好：每 200 像素左右写一个名字，这一段里走向差不多的地方，河的两边都备着，
// 从正中往两头试，哪里空写哪里（怎么画见 landscape.ts 的 smallRiverSpots）。
import type { Geometry } from "geojson";

type XY = [number, number];
/** at：名字的标点；angle：字转多少度；spots：一处处的偏移，以字号为单位，写成 text-variable-anchor-offset 要的样子 */
export type RiverSpot = { at: XY; level: number; angle: number; spots: (string | XY)[] };

/** 算哪几级。再放大，城疏了，顺着线写就行 */
export const SPOT_LEVELS = [5, 6, 7];
export const SPOT_FONT = 13;
/** 多少像素写一个名字；备的地方隔多少像素；离段的两头多远就不备了，免得和下一段的名字挨着 */
const APART = 200, STEP = 8, MIDDLE = 0.8;
/** 字中间离河多远（字号的倍数） */
const OFF = 1.05;
/** 走向差多少度以内算一样；写字的那一小段，河弯出去多少像素以内算直 */
const SAME = 12, STRAIGHT = 3;

const turn = (a: number, b: number) => Math.min(Math.abs(a - b), 180 - Math.abs(a - b));

/** icons：要让开的图标（湖、山）在哪里 */
export function riverSpots(g: Geometry, name: string, icons: number[][] = []): RiverSpot[] {
  const lines = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
  const half = (name.length * SPOT_FONT * 1.3) / 2; // 名字的一半长，字和字之间空 0.3 个字
  return SPOT_LEVELS.flatMap((level) => {
    const world = 512 * 2 ** (level + 0.3); // 这一级管到下一级，按中间偏小的大小算
    const toXY = ([lng, lat]: number[]): XY => [(lng / 360) * world, (-Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world];
    const toLngLat = ([x, y]: XY): XY => [(x / world) * 360, (Math.atan(Math.exp((-y / world) * 2 * Math.PI)) * 360) / Math.PI - 90];
    const marks = icons.map(toXY);
    return lines.flatMap((line) => {
      const pts = line.map(toXY);
      const far = [0]; // 每个拐点离起点多远
      for (let i = 1; i < pts.length; i++) far.push(far[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const length = far[far.length - 1];
      if (length < 2.7 * half) return [];
      /** 顺着河走 d 像素，到哪里 */
      const along = (d: number): XY => {
        let i = 1;
        while (i < far.length - 1 && far[i] < d) i++;
        const t = Math.max(0, Math.min(1, (d - far[i - 1]) / (far[i] - far[i - 1] || 1)));
        return [pts[i - 1][0] + t * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1])];
      };
      const n = Math.max(1, Math.round(length / APART));
      return Array.from({ length: n }, (_, j) => (length * (j + 0.5)) / n).flatMap((center) => {
        const reach = (length / n / 2) * MIDDLE;
        const places: { d: number; angle: number; mid: XY }[] = [];
        for (let d = Math.max(half, center - reach); d <= Math.min(length - half, center + reach); d += STEP) {
          const a = along(d - half), b = along(d + half);
          const dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy) || 1;
          const bulge = Math.max(...[-0.5, 0, 0.5].map((q) => along(d + q * half)).map(([x, y]) => Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / long));
          if (bulge > STRAIGHT) continue;
          let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (angle > 90) angle -= 180;
          if (angle <= -90) angle += 180;
          places.push({ d, angle, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
        }
        if (!places.length) return [];
        // 一个名字只能有一个角度：挑这一段里最多地方合用的走向，一样多就挑靠近正中的
        const nearer = (a: { d: number }, b: { d: number }) => Math.abs(a.d - center) - Math.abs(b.d - center);
        const alike = (p: { angle: number }) => places.filter((q) => turn(p.angle, q.angle) <= SAME);
        const { angle } = [...places].sort((a, b) => alike(b).length - alike(a).length || nearer(a, b))[0];
        const rad = (angle * Math.PI) / 180;
        const [cx, cy] = along(center);
        const em = (v: number) => +v.toFixed(2);
        /** 字的正中写在这里，碰不碰得到图标（图标不到 20 像素宽，字高 13 像素） */
        const free = (x: number, y: number) =>
          marks.every(([a, b]) => {
            const [dx, dy] = [a - x, b - y];
            return Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad)) > half + 10 || Math.abs(dy * Math.cos(rad) - dx * Math.sin(rad)) > 16;
          });
        const spots = alike({ angle })
          .sort(nearer)
          .flatMap(({ mid: [x, y] }) =>
            [-OFF, OFF].flatMap((off): (string | XY)[] => {
              const [ox, oy] = [-off * Math.sin(rad), off * Math.cos(rad)];
              return free(x + ox * SPOT_FONT, y + oy * SPOT_FONT) ? ["center", [em((x - cx) / SPOT_FONT + ox), em((y - cy) / SPOT_FONT + oy)]] : [];
            }),
          );
        if (!spots.length) return [];
        return [{ at: toLngLat([cx, cy]), level, angle: Math.round(angle), spots }];
      });
    });
  });
}
