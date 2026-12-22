import { useEffect, useId, useRef, useState } from "react";
import { PERIODS, periodLabel, type Period } from "./periods";
import { formatYear } from "./years";

type Props = {
  period: Period;
  /** 点了、数据还在下载的年代：到了才换，这期间按钮上写「正在打开」 */
  opening: Period | null;
  onChange: (p: Period) => void;
};

/**
 * 顶栏的年代（PLAN.md §2.5：年份选择器放在搜索框旁边）。
 * 只有一个年代时就是一块字，和以前一样；有几个年代时是个按钮，点开是按年份排的年代列表，点一个就切过去。
 * 2026-12-15 和用户商定：年代多到四五个时，换成地图底部的时间轴，到时只换这个组件。
 */
export function PeriodPicker({ period, opening, onChange }: Props) {
  const many = PERIODS.length > 1;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  // 点列表外面、按 Esc 收起
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const current = (
    <>
      <span className={opening ? "era-main era-opening" : "era-main"}>
        {opening ? (
          <>
            正在打开 {formatYear(opening.year)}
            <span className="era-name"> · {opening.name}</span>…
          </>
        ) : (
          <>
            {periodLabel(period)}
            <em>{period.era}</em>
          </>
        )}
        {many && <span className="era-caret" aria-hidden="true">▾</span>}
      </span>
      <span className="era-note">{opening && opening !== period ? `图上还是 ${periodLabel(period)}，下载好就换过去。` : period.note}</span>
    </>
  );

  if (!many)
    return (
      <div className="era" title={period.note}>
        {current}
      </div>
    );

  return (
    <div className="era era-picker" ref={box}>
      <button ref={button} type="button" className="era-button" title={period.note} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
        {current}
      </button>
      {open && (
        <ul className="era-list" id={listId} aria-label="换年代">
          {PERIODS.map((p) => (
            <li key={p.year}>
              <button
                type="button"
                aria-current={p === period ? "true" : undefined}
                onClick={() => {
                  setOpen(false);
                  button.current?.focus();
                  onChange(p);
                }}
              >
                <span className="era-row-main">
                  {periodLabel(p)}
                  <em>{p.era}</em>
                </span>
                <span className="era-row-note">{p.note}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
