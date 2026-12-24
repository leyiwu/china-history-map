import { useEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";

/** 手机上详情卡的三种高低：只剩名字的一条、半屏、拉高到顶栏底下。电脑上三种一个样 */
export type CardSize = "strip" | "half" | "tall";
/** 每种高低的样式，见 styles.css 里 720 像素以下那一段 */
export const CARD_CLASS: Record<CardSize, string> = { strip: "card folded", half: "card", tall: "card tall" };

/** 往下拖过多少像素，松手就矮一级 */
const FAR = 70;
/** 往上拖过多少像素，松手就拉高 */
const UP = 40;
/** 动了多少像素才算拖。点一下、长按选字的时候手指也会抖一两个像素，不能当成拖 */
const STILL = 4;

/**
 * 手机上详情卡从底部弹出来（styles.css 里 720 像素以下那一段），可以用手指拖，有三种高低（CardSize）：
 * 往上拖拉高，一次多看些字；往下拖先回到半屏，再收成只剩名字的一条，地图露出来；
 * 收着的往上拖、点一下就展开，再往下拖就关掉。
 * 标题那一块随时能拖；正文滚到最上面了，再往下也是拖，别的时候照常滚动。
 * 电脑上卡片在右边，把手不显示，什么都不做。
 */
export function useSheet(card: RefObject<HTMLElement | null>, size: CardSize, onSize: (size: CardSize) => void, onClose: () => void) {
  const now = useRef({ size, onSize, onClose });
  now.current = { size, onSize, onClose };
  useEffect(() => {
    const el = card.current;
    const head = el?.querySelector<HTMLElement>(".card-head");
    const body = el?.querySelector<HTMLElement>(".card-body");
    const grab = el?.querySelector<HTMLElement>(".grab");
    if (!el || !head || !body || !grab) return;

    /** 三种高低各是多少像素（字少的卡片，拉高了也和半屏一样高），和正文滚到了哪里 */
    let high: Record<CardSize, number> = { strip: 0, half: 0, tall: 0 };
    let read = 0;
    const measure = () => {
      const as = (s: CardSize) => {
        el.className = CARD_CLASS[s];
        return el.getBoundingClientRect().height;
      };
      const half = as("half");
      read = body.scrollTop; // 拉高了，能滚的少，滚到的地方会变，所以先记下来
      high = { strip: parseFloat(getComputedStyle(el).getPropertyValue("--strip")), half, tall: as("tall") };
    };

    /** 露出 v 像素是什么样：比一条还矮，就整张往下移 */
    const frame = (v: number) => ({ height: `${Math.max(v, high.strip)}px`, transform: `translateY(${Math.max(0, high.strip - v)}px)` });
    const show = (v: number, open = v > high.strip) => {
      el.className = CARD_CLASS[open ? "tall" : "strip"];
      Object.assign(el.style, frame(v));
    };
    /** 停在一种高低，多高交给样式 */
    const rest = (s: CardSize) => {
      el.className = CARD_CLASS[s];
      el.style.height = el.style.transform = "";
    };

    let run: Animation | null = null;
    let arrive: (() => void) | null = null;
    /** 从露出 v 像素滑到一种高低；null 是关掉 */
    const slide = (v: number, to: CardSize | null) => {
      const end = to ? high[to] : 0;
      show(v, Math.max(v, end) > high.strip);
      run = el.animate([frame(v), frame(end)], { duration: 160, easing: "ease-out" });
      run.onfinish = arrive = () => {
        run?.cancel();
        run = arrive = null;
        if (to) rest(to);
        // 马上画好，不然卡片会在原位闪一下
        flushSync(() => (to ? now.current.onSize(to) : now.current.onClose()));
      };
    };

    let from: { y: number; time: number } | null = null;
    let by = 0;
    let dragging = false;
    /** 拖着的时候露出多少像素：跟着手指走，最高到拉高的样子 */
    const seen = () => Math.min(high[now.current.size] - by, high.tall);
    /** 松手以后停在哪一种高低；null 是关掉。flick：一甩，不用拖那么远 */
    const next = (s: CardSize, v: number, flick: boolean): CardSize | null => {
      const top = high.tall > high.half ? "tall" : "half";
      if (s === "strip") return by > 24 ? null : v > high.half + UP || v === high.tall ? top : by < -12 ? "half" : s;
      if (by < 0) return by < -UP || flick ? top : s;
      if (by > FAR || flick) return s === "tall" && v > high.half - FAR ? "half" : "strip";
      return s;
    };
    const start = (e: TouchEvent) => {
      arrive?.(); // 还没滑完又碰到了：马上停到位
      if (dragging) rest(now.current.size); // 拖到一半又放上一根手指：回到原位
      from = e.touches.length === 1 && grab.offsetParent ? { y: e.touches[0].clientY, time: e.timeStamp } : null;
      dragging = false;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      by = e.touches[0].clientY - from.y;
      const first = !dragging;
      if (first) {
        if (Math.abs(by) < STILL) return;
        if (!head.contains(e.target as Node) && !(by > 0 && body.scrollTop <= 0)) {
          from = null; // 是在滚动正文
          return;
        }
        dragging = true;
        measure();
      }
      if (e.cancelable) e.preventDefault(); // 不让正文、网页跟着滚
      show(seen());
      if (first) body.scrollTop = read;
    };
    const end = (e: TouchEvent) => {
      if (!from || !dragging) return;
      const s = now.current.size;
      const flick = Math.abs(by) > 20 && Math.abs(by) / (e.timeStamp - from.time) > 0.25;
      from = null;
      dragging = false;
      slide(seen(), e.type === "touchcancel" ? s : next(s, seen(), flick));
    };
    const click = (e: MouseEvent) => {
      const at = e.target as Element;
      if (at.closest(".close") || !grab.offsetParent) return;
      const s = now.current.size;
      if (s !== "strip" && !at.closest(".grab")) return;
      measure();
      slide(high[s], s === "half" ? "strip" : "half");
      body.scrollTop = read;
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    head.addEventListener("click", click);
    return () => {
      if (run) run.onfinish = null;
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      head.removeEventListener("click", click);
    };
  }, [card]);
}
