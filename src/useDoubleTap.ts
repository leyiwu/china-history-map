import { useEffect, useRef } from "react";
import type { Map as MLMap, MapTouchEvent, Point } from "maplibre-gl";

/** 手指点了一下，等这么久（毫秒）看有没有第二下。真手机上量到的连点两下，中间隔 53 到 146 毫秒 */
const WAIT = 250;
/** 其中最后这一段（毫秒）单独数。慢一点的手机，画那个红圈就要忙一阵，第二下按了也得排队；忙完再数这一段，它才来得及 */
const LAST = 100;
/** 按下比这久（毫秒）、动得比这远（像素），就不是点，是按住或者拖。照 MapLibre */
const LONG = 500;
const NEAR = 30;

/** 点了一下，还在等有没有第二下：等到了就做（go），来了第二下就不做，收拾一下（drop） */
type Held = { go: () => void; drop: () => void; timer: number };

/**
 * 手指在地图上点一下是打开一个地方，连点两下是放大（MapLibre 自己会）。所以点了一下先等一小会儿，没有第二下才打开。
 * 返回的函数：把点一下要做的事交给它。鼠标点的不等，当场就做。
 *
 * iPhone 把连点两下另外认成双击，第二下松手前后的几毫秒里补一串鼠标的事件（按下、松开、点击、双击），松手时拦也拦不住，真手机上记到的：
 * 点击又会打开一个地方，按下又会把放大打断。所以从第二下按下起，到松手以后的一小会儿，地图不理这些。
 */
export function useDoubleTap(map: MLMap | null) {
  const tap = useRef((go: () => void, _drop: () => void) => go());
  useEffect(() => {
    if (!map) return;
    const box = map.getCanvasContainer();
    let down: { time: number; at: Point } | null = null;
    /** 手指刚点完的一下：什么时候松的手、点在哪里 */
    let first: { time: number; at: Point } | null = null;
    let held: Held | null = null;
    /** 正按着的是第二下 */
    let again = false;
    /** 到这个时刻为止，不理鼠标的事件 */
    let deaf = 0;

    const settle = (how: "go" | "drop") => {
      if (!held) return;
      const h = held;
      held = null;
      clearTimeout(h.timer);
      h[how]();
    };
    tap.current = (go, drop) => {
      if (!first) return go(); // 鼠标点的
      const h: Held = { go, drop, timer: 0 };
      h.timer = window.setTimeout(
        () => (h.timer = window.setTimeout(() => settle("go"), LAST)),
        first.time + WAIT - LAST - performance.now(),
      );
      held = h;
    };
    const start = ({ point, points, originalEvent: e }: MapTouchEvent) => {
      again = points.length === 1 && !!first && e.timeStamp - first.time < WAIT && point.dist(first.at) < NEAR;
      down = points.length === 1 ? { time: e.timeStamp, at: point } : null;
      first = null;
      // 刚放大过，紧接着又点的一下（连点三下）也不理，不然又打开一个地方
      if (again) deaf = Infinity;
      else if (deaf === Infinity) deaf = 0;
      if (again) settle("drop");
      else if (held) clearTimeout(held.timer); // 又点了别处，还是去拖地图，松手才知道
    };
    const end = ({ point, points, originalEvent: e }: MapTouchEvent) => {
      if (again) deaf = performance.now() + 500;
      else if (!e.touches.length) {
        if (down && points.length === 1 && e.timeStamp - down.time < LONG && point.dist(down.at) < NEAR) first = { time: e.timeStamp, at: point };
        settle(first ? "drop" : "go"); // 紧接着又点了别处，就只开后点的
      }
      again = false;
      down = null;
    };
    const cancel = () => {
      again = false;
      down = first = null;
      deaf = 0;
      settle("go");
    };
    const ignore = (e: Event) => {
      if (performance.now() < deaf) e.stopPropagation();
    };

    const mouse = ["mousedown", "mouseup", "click", "dblclick"];
    for (const type of mouse) box.addEventListener(type, ignore, true);
    map.on("touchstart", start);
    map.on("touchend", end);
    map.on("touchcancel", cancel);
    return () => {
      settle("drop");
      tap.current = (go) => go();
      for (const type of mouse) box.removeEventListener(type, ignore, true);
      map.off("touchstart", start);
      map.off("touchend", end);
      map.off("touchcancel", cancel);
    };
  }, [map]);
  return tap;
}
