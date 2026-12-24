import { useEffect, type RefObject } from "react";
import { MercatorCoordinate, type LngLat, type Map as MLMap, type MapMouseEvent, type MapTouchEvent, type PaddingOptions, type Point } from "maplibre-gl";

/** 第二下离第一下多久（毫秒）、多远（像素）以内，算连点两下。MapLibre 的界线是两次松手隔 500 毫秒、相距 30 像素，和它差不多 */
const SOON = 450;
const NEAR = 30;

/**
 * 手指在地图上连点两下是放大，MapLibre 自己会。可是第一下就打开了一个地方（不等第二下，点着才跟手）：
 * 详情卡从底部盖上来，第二下落在卡片上就放不大；没落在卡片上的放大了，也留下一张卡片。
 * 所以刚点完的一小会儿，卡片不接手指（styles.css 的 .tapped），第二下照样落在地图上；
 * 第二下一按下，就退回点第一下之前的样子（undo），松手时朝着点的那个地方放大一级。
 * 放到哪里要自己算：地图可能正为了让开卡片往上挪，MapLibre 会朝着这时候手指底下的地方放大，那就偏了。
 * 第二下按住了拖的，也退回去，怎么动由 MapLibre 管。
 */
export function useDoubleTap(map: MLMap | null, undo: RefObject<() => void>) {
  useEffect(() => {
    if (!map) return;
    const app = map.getContainer().closest(".app")!;
    /** 手指刚离开地图的时刻。接下来的点击就是它点的；鼠标点的没有这个 */
    let lifted: number | null = null;
    /** 第一下：什么时候、点在屏幕上哪里、是什么地方，和那时候的地图（middle 是它的中心在屏幕上的位置） */
    let first: { time: number; at: Point; place: LngLat; center: LngLat; middle: Point; zoom: number; padding: PaddingOptions } | null = null;
    /** 第二下按下的时刻 */
    let again: number | null = null;
    let timer = 0;

    const click = ({ point: at, lngLat: place }: MapMouseEvent) => {
      if (lifted === null) return;
      const center = map.getCenter();
      first = { time: lifted, at, place, center, middle: map.project(center), zoom: map.getZoom(), padding: map.getPadding() };
      lifted = null;
      app.classList.add("tapped");
      clearTimeout(timer);
      timer = window.setTimeout(() => app.classList.remove("tapped"), SOON);
    };
    const start = ({ point, points, originalEvent: e }: MapTouchEvent) => {
      again = null;
      if (!first || points.length > 1 || e.timeStamp - first.time > SOON || point.dist(first.at) > NEAR) {
        first = null;
        return;
      }
      again = e.timeStamp;
      // 正在让开卡片的停下来，也不用再让出地方；图停在哪里就是哪里，不跳
      if (map.isMoving()) map.jumpTo({ center: map.unproject(first.middle), padding: first.padding });
      undo.current();
    };
    const end = ({ point, originalEvent: e }: MapTouchEvent) => {
      lifted = e.timeStamp;
      if (!first || again === null) return;
      e.preventDefault(); // 第二下不再当成点了一下
      const { at, place, center, zoom } = first;
      const tapped = lifted - again < 500 && point.dist(at) < NEAR; // 不然就是按住了拖的
      first = again = null;
      if (!tapped) return;
      // 放大一级，地图的中心离点的那个地方就近一半，那个地方才还在手指底下
      const to = Math.min(zoom + 1, map.getMaxZoom());
      const k = 2 ** (zoom - to);
      const [a, b] = [place, center].map((p) => MercatorCoordinate.fromLngLat(p));
      const aim = new MercatorCoordinate(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k).toLngLat();
      queueMicrotask(() => map.easeTo({ center: aim, zoom: to, duration: 300 })); // 等 MapLibre 处理完这一下，再换成我们算的
    };
    map.on("click", click);
    map.on("touchstart", start);
    map.on("touchend", end);
    return () => {
      clearTimeout(timer);
      app.classList.remove("tapped");
      map.off("click", click);
      map.off("touchstart", start);
      map.off("touchend", end);
    };
  }, [map, undo]);
}
