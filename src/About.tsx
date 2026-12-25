import { Fragment } from "react";
import { CHGIS_CITATION, PRECISION_LABEL, REPO_URL } from "./config";
import { formatYear } from "./data";
import { PERIODS, periodLabel, type Period } from "./periods";
import { rich } from "./rich";
import { THEMES } from "./theme";

/**
 * 「关于」页：是什么、精度怎么看、范围怎么算、数据来源、怎么纠错。
 * 只属于某个年代的段落（范围怎么推算的、周边政权、史料等）按当前年代显示，写在 periods.ts。
 */
export function About({ period: p, onClose }: { period: Period; onClose: () => void }) {
  const many = PERIODS.length > 1;
  return (
    <div className="about-backdrop" onClick={onClose}>
      <article className="about" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <h2>舆图 · 历史小说地理图谱</h2>
        <p>
          读《三国演义》这样的历史小说，或者《三国志》《明史》这样的史书，碰到一个古地名，在这里搜一下：看它在哪、今天叫什么、当时归哪里管、周围是什么地形，还可以量一量两地相距多远。
        </p>
        {many ? (
          <>
            <p>
              现在有 {PERIODS.length} 个时间断面，在顶栏的年代那里切换。下面只属于某个年代的说明，说的都是现在看的这一个：<strong>{periodLabel(p)}</strong>。
            </p>
            <ul>
              {PERIODS.map((x) => (
                <li key={x.year}>
                  <strong>{periodLabel(x)}</strong>（{x.era}）：{x.note}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            现在只有一个时间断面：<strong>{periodLabel(p)}</strong>。{p.note}
          </p>
        )}

        <h3>位置有多准</h3>
        <ul>
          {Object.entries(PRECISION_LABEL).map(([k, v]) => (
            <li key={k}>
              <span className={`badge p-${k}`}>{v.short}</span>
              {v.long}
            </li>
          ))}
        </ul>
        <p className="hint">
          没有可靠依据的，宁可不画，在详情里写「待考」。
          {many
            ? `${formatYear(p.year)} 年时还没有、或者已经没有了的地方，平时也不画；搜到后点开，会用圈标出来，并写明年份。别的年代的地方也搜得到，标着年代，点了就切到那个年代；排在当前年代的后面，只有打拼音、完全对上的，会提到只是相近的前面。`
            : `${formatYear(p.year)} 年以后才有的地方，平时也不画；搜到后点开，会用圈标出来，并写明从哪一年起才有。`}
        </p>

        <h3>放大才看得到更多</h3>
        <p>{rich(p.about.zoom)}</p>

        {p.about.sections.map((sec) => (
          <Fragment key={sec.title}>
            <h3>{sec.title}</h3>
            {sec.paragraphs.map((t, i) => (
              <p key={i}>{rich(t)}</p>
            ))}
          </Fragment>
        ))}

        <h3>三套风格</h3>
        <p>
          点「图层」，最上面可以换风格。三套画的内容一样，只有颜色和字体不同。选了哪一套，这台设备会记住；分享的链接里不带风格，打开的人看到的是他自己选的那一套。
        </p>
        <ul>
          {Object.values(THEMES).map((t) => (
            <li key={t.name}>
              <strong>{t.name}</strong>：{t.intro}
              {t.ground?.text}
            </li>
          ))}
        </ul>

        <h3>数据从哪来</h3>
        <ul>
          <li>{p.about.texts}</li>
          <li>
            古地名坐标：取自 CHGIS（中国历史地理信息系统）的单条记录、Wikidata，少数取自 OpenStreetMap；用的是哪一条，详情卡里都写明。{p.chgisMethod}{CHGIS_CITATION}
          </li>
          <li>{p.about.gaps}</li>
          <li>底图：OpenFreeMap / OpenStreetMap；地形：AWS Terrain Tiles；海岸线：Natural Earth。</li>
        </ul>

        <h3>发现错误？有史料可以补充？</h3>
        <p>
          这个项目是开源的。每个地点的详情卡底部都有「纠错 / 补充」按钮，会打开一个 GitHub issue，请写上书名、卷次和原文。也可以直接到{" "}
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub 仓库
          </a>{" "}
          提交修改。
        </p>

        <h3>许可</h3>
        <p className="hint">
          代码：MIT。本站整理的数据：CC BY-NC 4.0（署名、非商业使用）。第三方数据各按其原许可，CHGIS 数据仅供非商业使用。
        </p>
      </article>
    </div>
  );
}
