import { useEffect, type RefObject } from "react";
import { flushSync } from "react-dom";

/** 往下拖过多少像素，松手就收起来 */
const FAR = 70;
/** 动了多少像素才算拖。点一下、长按选字的时候手指也会抖一两个像素，不能当成拖 */
const STILL = 4;

/**
 * 手机上详情卡从底部弹出来（styles.css 里 720 像素以下那一段），可以用手指拖：
 * 往下拖收成只剩名字的一条，地图露出来；收着的往上拖、点一下就展开，再往下拖就关掉。
 * 标题那一块随时能拖；正文滚到最上面了，再往下也是拖，别的时候照常滚动。
 * 电脑上卡片在右边，把手不显示，什么都不做。
 */
export function useSheet(card: RefObject<HTMLElement | null>, folded: boolean, onFold: (folded: boolean) => void, onClose: () => void) {
  useEffect(() => {
    const el = card.current;
    const head = el?.querySelector<HTMLElement>(".card-head");
    const body = el?.querySelector<HTMLElement>(".card-body");
    const grab = el?.querySelector<HTMLElement>(".grab");
    if (!el || !head || !body || !grab) return;

    /** 从离原位 a 像素滑到离原位 b 像素，滑完再做 then */
    const slide = (a: number, b: number, then?: () => void) => {
      const run = el.animate([{ transform: `translateY(${a}px)` }, { transform: `translateY(${b}px)` }], { duration: 160, easing: "ease-out" });
      // 马上画好，不然卡片会在原位闪一下
      if (then) run.onfinish = () => flushSync(then);
    };
    const fold = (a = 0) => slide(a, body.offsetHeight, () => onFold(true));
    const unfold = () => {
      flushSync(() => onFold(false));
      slide(body.offsetHeight, 0);
    };

    let from: { y: number; time: number } | null = null;
    let by = 0;
    let dragging = false;
    const start = (e: TouchEvent) => {
      el.style.transform = ""; // 拖到一半又放上一根手指：回到原位
      from = e.touches.length === 1 && grab.offsetParent ? { y: e.touches[0].clientY, time: e.timeStamp } : null;
      dragging = false;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      by = e.touches[0].clientY - from.y;
      if (!dragging) {
        if (Math.abs(by) < STILL) return;
        if (!head.contains(e.target as Node) && !(by > 0 && body.scrollTop <= 0)) {
          from = null; // 是在滚动正文
          return;
        }
        dragging = true;
      }
      if (e.cancelable) e.preventDefault(); // 不让正文、网页跟着滚
      el.style.transform = `translateY(${Math.max(0, by)}px)`;
    };
    const end = (e: TouchEvent) => {
      if (!from || !dragging) return;
      const flick = by > 20 && by / (e.timeStamp - from.time) > 0.25; // 往下一甩，不用拖那么远
      from = null;
      el.style.transform = "";
      if (e.type === "touchcancel") slide(Math.max(0, by), 0);
      else if (folded && by < -12) unfold();
      else if (folded && by > 24) slide(by, el.offsetHeight, onClose);
      else if (!folded && (by > FAR || flick)) fold(by);
      else slide(Math.max(0, by), 0);
    };
    const click = (e: MouseEvent) => {
      const at = e.target as Element;
      if (at.closest(".close") || !grab.offsetParent) return;
      if (folded) unfold();
      else if (at.closest(".grab")) fold();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    head.addEventListener("click", click);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      head.removeEventListener("click", click);
    };
  }, [card, folded, onFold, onClose]);
}
