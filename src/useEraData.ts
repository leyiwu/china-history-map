import { useCallback, useEffect, useMemo, useState } from "react";
import { loadPeriod, nearestFirst } from "./data";
import { PERIODS, type Period } from "./periods";
import type { Dataset } from "./types";
import { mergeData } from "./years";

/**
 * 各年代的数据，一个年代一个文件：先下载当前年代的，到了接着在后台把别的年代一个一个下好，离当前年代近的先下。
 * 这样先看到要看的，之后换年代也不用等。
 */
export function useEraData(period: Period) {
  /** 已经到了的年代，按到的先后 */
  const [parts, setParts] = useState<ReadonlyMap<Period, Dataset>>(new Map());
  /** 试了几次都没下载下来的年代。后台不再自己重试，再 load 一次会重新下载 */
  const [failed, setFailed] = useState<readonly Period[]>([]);

  const load = useCallback((p: Period) => {
    setFailed((f) => (f.includes(p) ? f.filter((x) => x !== p) : f));
    loadPeriod(p).then(
      (d) => setParts((m) => (m.has(p) ? m : new Map(m).set(p, d))),
      () => setFailed((f) => (f.includes(p) ? f : [...f, p])),
    );
  }, []);

  // 当前年代到了以前只下它；它没下载下来，也先不下别的
  const next = nearestFirst(PERIODS, period).find((p) => !parts.has(p) && !failed.includes(p));
  const wanted = next === period || parts.has(period) ? next : undefined;
  useEffect(() => {
    if (wanted) load(wanted);
  }, [wanted, load]);

  const merged = useMemo(() => mergeData([...parts.values()]), [parts]);
  /** 已经到了的几个年代拼在一起；当前年代还没到时是 null */
  const data = parts.has(period) ? merged : null;
  return { parts, failed, load, data };
}
