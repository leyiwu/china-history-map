import type { RefObject } from "react";
import type { Entity, Kind, Source } from "./types";
import { KIND_LABEL, PRECISION_LABEL, REPO_URL } from "./config";
import { formatRange, formatYear, gone, nameAt, notYet, periodOfSpan, placeAt, unitAt } from "./data";
import { PERIODS, periodLabel, placeUrl, type Period } from "./periods";
import { rich } from "./rich";
import { CARD_CLASS, useSheet, type CardSize } from "./useSheet";

type Props = {
  /** 整张卡片，好量它盖住地图多少 */
  ref: RefObject<HTMLElement | null>;
  entity: Entity;
  /** 当前年代：名字、位置、关系都按这一年 */
  period: Period;
  byId: Map<string, Entity>;
  sources: Map<string, Source>;
  elevation: number | null;
  /** 手机上卡片的高低，用手指拖（见 useSheet.ts） */
  size: CardSize;
  onSize: (size: CardSize) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
};

/** 没有画在地图上的原因，按类型；其他类型是位置待考 */
const NOT_DRAWN: Partial<Record<Kind, string>> = {
  region: "区域称谓没有明确边界，地图上不画范围。",
  river: "河道还没有画在地图上。",
  wall: "还没有找到能公开使用、又标明年代的走向数据，地图上没有画线。",
};

const REL_LABEL = { seat_of: "治所", part_of: "隶属", controlled_by: "控制者", capital_of: "都城" } as const;

/** 打开预填好的 GitHub issue（表单定义见 .github/ISSUE_TEMPLATE/correction.yml） */
const issueUrl = (e: Entity, name: string, p: Period) => {
  const q = new URLSearchParams({
    template: "correction.yml",
    title: `[纠错/补充] ${name}（${e.id}）`,
    entity: `${name}（${e.id}） ${placeUrl(e.id, p)}`,
  });
  return `${REPO_URL}/issues/new?${q}`;
};

export function DetailCard({ ref, entity: e, period, byId, sources, elevation, size, onSize, onSelect, onClose }: Props) {
  useSheet(ref, size, onSize, onClose);
  const year = period.year;
  const s = placeAt(e, year);
  const n = nameAt(e, year);
  // 卡片上的名字属于哪个年代：当年有这个地方的，就是当前年代；当年还没有或已经没有的（如 196 年打开运河的链接），是它自己的年代
  const own = periodOfSpan(n, period, PERIODS);
  // 别的名字：和当前的名字同名的不列。别的年代只列正式的名字（如秣陵后来叫「南京」），别名在那个年代的卡片里列。
  // 同名的几条合成一项，如「侯官（30–259；附郭县，1367–1644）」
  const aliases: { name: string; parts: string[] }[] = [];
  for (const x of e.names) {
    if (x === n || x.seat || x.nearby || x.name === n.name) continue;
    if (x.alias && periodOfSpan(x, own, PERIODS) !== own) continue;
    const part = `${x.note ? `${x.note}，` : ""}${formatRange(x.begin, x.end)}`;
    const same = aliases.find((a) => a.name === x.name);
    if (same) same.parts.push(part);
    else aliases.push({ name: x.name, parts: [part] });
  }
  // 这一带的小地点、运河里的一段，不是别名（见 types.ts）；也只列那个年代的，别的年代的搜到以后会换过去
  const nearby = e.names.filter((x) => x.nearby && periodOfSpan(x, own, PERIODS) === own);
  // 关系只列属于这个年代的（年份离这个年代最近的，见 periodOfSpan），别的年代的只说一句在哪个年代
  const other: Period[] = [];
  const here = (span: { begin: number; end: number }) => {
    const p = periodOfSpan(span, period, PERIODS);
    if (p !== period) other.push(p);
    return p === period;
  };
  // 治所县名：没有单独城址记录的治所，名字挂在郡国记录上（见 types.ts）
  const seats = e.names.filter((x) => x.seat && here(x));
  const rels = (e.relations ?? []).filter(here);
  // 反向关系：哪些辖区以这里为治所 / 哪些地方隶属于这里 / 哪些城做过这里的都城；按年份排
  const incoming = [...byId.values()]
    .flatMap((o) => (o.relations ?? []).filter((r) => r.target === e.id).map((r) => ({ from: o, r })))
    .filter(({ r }) => here(r))
    .sort((a, b) => a.r.begin - b.r.begin);
  const otherPeriods = PERIODS.filter((p) => other.includes(p));
  // 海、岛的点只是名字写在哪里，不列坐标、海拔；山的点不一定在最高处，不列海拔，免得当成山高
  const coord = s?.geometry.type === "Point" && e.kind !== "sea" && e.kind !== "island" ? (s.geometry.coordinates as number[]) : null;

  return (
    <aside className={CARD_CLASS[size]} ref={ref}>
      <div className="card-head">
        <button className="grab" aria-label={size === "strip" ? "展开详情" : "收起详情"} aria-expanded={size !== "strip"} />
        <button className="close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <div className="card-kind">
          {KIND_LABEL[e.kind]}
          {n.level ? ` · ${n.level}` : ""}
        </div>
        <h2>
          {n.name}
          {n.trad && n.trad !== n.name ? <span className="trad">{n.trad}</span> : null}
        </h2>
      </div>
      <div className="card-body">
      {aliases.length > 0 && (
        <div className="aliases">
          又称：{aliases.map((a) => `${a.name}（${a.parts.join("；")}）`).join("、")}
        </div>
      )}
      {nearby.length > 0 && (
        <div className="aliases">{e.kind === "canal" ? "分段" : "这一带还有"}：{nearby.map((a) => (a.note ? `${a.name}（${a.note}）` : a.name)).join("、")}</div>
      )}
      {notYet(e, year) && (
        <p className="later">
          {formatYear(year)} 年时还没有这个{n.level ?? "地方"}，{formatYear(n.begin)} 年起才有。
          {s && "地图上平时不画，圈出来的是它后来的位置。"}
        </p>
      )}
      {gone(e, year) && (
        <p className="later">
          这个{n.level ?? "地方"}只到 {formatYear(n.end)} 年，{formatYear(year)} 年时已经没有了。
          {s && "地图上平时不画，圈出来的是它原来的位置。"}
        </p>
      )}

      <dl className="facts">
        <dt>适用年代</dt>
        <dd>{formatRange(n.begin, n.end)}</dd>
        {s && (
          <>
            <dt>定位精度</dt>
            <dd>
              <span className={`badge p-${s.precision}`}>{PRECISION_LABEL[s.precision].short}</span>
              {s.inferred && <span className="badge p-inferred">推定</span>}
              <div className="hint">{PRECISION_LABEL[s.precision].long}</div>
            </dd>
          </>
        )}
        {e.modern && (
          <>
            <dt>今地</dt>
            <dd>
              {e.modern.name}
              {e.modern.note && <div className="hint">{e.modern.note}</div>}
            </dd>
          </>
        )}
        {coord && (
          <>
            <dt>坐标</dt>
            <dd>
              {coord[1].toFixed(4)}°N, {coord[0].toFixed(4)}°E
            </dd>
          </>
        )}
        {coord && e.kind !== "mountain" && (
          <>
            <dt>海拔</dt>
            <dd>{elevation === null ? "读取中…" : Number.isNaN(elevation) ? "暂时读不到" : `约 ${Math.round(elevation)} 米`}<div className="hint">取自现代地形数据，不是古代地面高度</div></dd>
          </>
        )}
      </dl>

      {(rels.length || incoming.length || seats.length || other.length) ? (
        <section>
          <h3>关系（{formatYear(year)} 年前后）</h3>
          {other.length > 0 && (
            <p className="hint">
              {rels.length || incoming.length || seats.length ? "另有" : "这一年没有记录关系；有"} {other.length} 条属于「{otherPeriods.map(periodLabel).join("」「")}」，在顶栏换到那个年代能看到。
            </p>
          )}
          {(rels.length || incoming.length || seats.length) ? <ul className="rels">
            {seats.map((x, i) => (
              <li key={`s${i}`}>
                治所：{x.name}
                <span className="muted">（{x.note ? `${x.note}，` : ""}{formatRange(x.begin, x.end)}）</span>
              </li>
            ))}
            {rels.map((r, i) => {
              const t = byId.get(r.target);
              if (!t) return null;
              return (
                <li key={`o${i}`}>
                  {/* 做过都城的写成「汉的都城」，其他写成「隶属：某州」 */}
                  {r.type !== "capital_of" && `${REL_LABEL[r.type]}：`}
                  <button className="link" onClick={() => onSelect(t.id)}>
                    {r.type === "part_of" ? unitAt(t, year) : nameAt(t, year).name}
                  </button>
                  {r.type === "capital_of" && "的都城"}
                  <span className="muted">（{formatRange(r.begin, r.end)}）</span>
                </li>
              );
            })}
            {incoming.map(({ from, r }, i) => (
              <li key={`i${i}`}>
                {r.type === "seat_of" ? "作为治所 → " : r.type === "capital_of" ? "都城：" : "下辖："}
                <button className="link" onClick={() => onSelect(from.id)}>
                  {nameAt(from, year).name}
                </button>
                <span className="muted">（{formatRange(r.begin, r.end)}）</span>
              </li>
            ))}
          </ul> : null}
        </section>
      ) : null}

      {!s && <p className="hint">{NOT_DRAWN[e.kind] ?? "位置待考，地图上暂不显示。"}</p>}
      {e.notes && (
        <section>
          <h3>说明</h3>
          <p>{rich(e.notes)}</p>
        </section>
      )}
      {e.novelNotes?.map((nn, i) => (
        <section key={i} className="novel">
          <h3>读书提示 · {nn.book}</h3>
          <p>{rich(nn.note)}</p>
        </section>
      ))}
      {s?.geometryChanges && (
        <section>
          <h3>本站对数据的修改</h3>
          <p className="muted">{s.geometryChanges}</p>
        </section>
      )}

      <section>
        <h3>来源</h3>
        <ol className="sources">
          {e.sources.map((id) => {
            const src = sources.get(id);
            if (!src) return null;
            return (
              <li key={id}>
                {src.url ? (
                  <a href={src.url} target="_blank" rel="noreferrer">
                    {src.title}
                  </a>
                ) : (
                  src.title
                )}
                {src.citation && <div className="hint">{src.citation}</div>}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="card-actions">
        <a className="btn" href={issueUrl(e, n.name, period)} target="_blank" rel="noreferrer">
          纠错 / 补充史料
        </a>
        <button
          className="btn"
          onClick={() => {
            const url = placeUrl(e.id, period);
            if (navigator.share) navigator.share({ title: `${n.name} · 舆图`, url }).catch(() => {});
            else navigator.clipboard?.writeText(url).then(() => alert("链接已复制"));
          }}
        >
          分享这个地点
        </button>
      </div>
      </div>
    </aside>
  );
}
