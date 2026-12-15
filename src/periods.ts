import { formatYear } from "./data";

/**
 * 年代：地图的时间断面。一个年代一项，PERIODS 按年份从早到晚排。
 * 界面代码里不写年份，也不写只属于某个年代的说明，都从这里取（CLAUDE.md：数据和界面代码分开）。
 *
 * 加一个年代：在 PERIODS 里加一项。它的约略范围和界线（data/curated/generated/ 里本站生成的文件）写进 generated，
 * 别的年代不画这些文件里的东西；地名记录本身按各自的年份出现，见 data.ts。
 */
export type Period = {
  /** 断面年份：整数，公元前用负数 */
  year: number;
  /** 朝代或时期，顶栏写成「196 · 东汉末」 */
  name: string;
  /** 这一年的年号纪年 */
  era: string;
  /** 一句话说明政区按什么算的：顶栏、年代列表和「关于」页里显示 */
  note: string;
  /**
   * 这个年代用的本站生成的几何：data/curated/generated/ 里的文件名，不带 .geojson（各级政区的约略范围、陆上的界线）。
   * 只在这个年代画；没列在任何年代里的文件，哪个年代都不画。
   */
  generated: string[];
  /** 一级、二级政区（196 年是州、郡国） */
  admin: {
    /** 名称记录里的类别（level）对得上这一条的，算一级政区；其余的行政辖区算二级 */
    top: RegExp;
    /** 放大到哪一级才画一级、二级政区的治所（其余各档见 config.ts 的 SHOW_FROM_ZOOM） */
    topSeatFrom: number;
    secondSeatFrom: number;
  };
  /** 图层面板和图例里只属于这个年代的字样 */
  labels: {
    /** 图层面板：一级政区（范围、界线和名字一起开关） */
    topLayer: string;
    /** 图层面板和图例：二级政区的治所 */
    secondSeat: string;
    /** 图层面板：河道与湖泽 */
    water: string;
    /** 图例：一级政区之间的界线 */
    topBorder: string;
    /** 图例最后一句：放大以后依次出现什么 */
    zoomHint: string;
  };
  /** 搜不到时，说这个年代收录了什么 */
  coverage: string;
  /** 地图署名里的史料 */
  texts: string;
  /** 用 CHGIS 推算出来的结果，引用之外还要简短说明推算方法（CHGIS 回信，见 data/SOURCES.md §1）。地图署名和「关于」页里显示 */
  chgisMethod: string;
  /** 「关于」页里只属于这个年代的段落；**两个星号** 之间的字加粗 */
  about: {
    /** 「放大才看得到更多」那一段 */
    zoom: string;
    /** 单独的几节，如范围是怎么推算的、周边政权 */
    sections: { title: string; paragraphs: string[] }[];
    /** 「数据从哪来」：史料 */
    texts: string;
    /** 「数据从哪来」：CHGIS 覆盖不到的地方用了什么 */
    gaps: string;
  };
};

export const PERIODS: Period[] = [
  {
    year: 196,
    name: "东汉末",
    // 《后汉书·孝献帝纪》：「建安元年春正月癸酉……改元建安。」
    era: "建安元年",
    note: "政区大体按《续汉书·郡国志》（反映约 140 年前后的制度）；州治和新分出的州已按 196 年改过，郡国的划分仍可能有出入。",
    // 各州的约略范围、汉的范围、州界和汉的外缘（scripts/build_zhou_voronoi.py、build_han_extent.py 生成）
    generated: ["zhou-voronoi-196", "han-196", "zhou-borders-196"],
    admin: {
      // 州（刺史部）和司隶校尉部；其余是郡、国、属国
      top: /州|司隶/,
      // 2026-12-13 定，经过见 config.ts 的 SHOW_FROM_ZOOM
      topSeatFrom: 4,
      secondSeatFrom: 4.5,
    },
    labels: {
      topLayer: "州（约略范围）",
      secondSeat: "郡国治所",
      water: "东汉河道与湖泽（推定）",
      topBorder: "州界（推算的约略界线）",
      zoomHint: "打开时只画州和都城；放大后依次出现州治、郡国、县城关隘和河湖的名字、山谷渡口等地名。",
    },
    coverage: "东汉末各州、《郡国志》的 105 个郡国和《三国演义》常见地名",
    texts: "史料：《后汉书》《三国志》《华阳国志》《水经注》《元和郡县图志》《资治通鉴》胡三省注（维基文库）",
    chgisMethod: "州的范围由 CHGIS 的县治点等按泰森多边形法推算。",
    about: {
      zoom: "像网络地图一样，地名按等级逐级出现：打开时只画州名、州界和都城；放大后，依次出现州治、郡国（方框和治所），再一起出现县城、关隘和河湖的名字，然后是山谷渡口战场这类地名，最后写次要地名的名字。河道和湖泽一直画着，只是名字要放大才写。这里的都城，指到这一年为止做过当时政权都城的地方，年份和出处见各自的详情卡。搜到的地方点开后，不管放大到哪一级都会画出来。",
      sections: [
        {
          title: "州的范围是怎么来的",
          paragraphs: [
            "史书只记了每个州辖哪些郡国、每个郡国辖哪些县，没有画出边界。这里的州的范围是**推算的约略范围**：取《续汉书·郡国志》各县县治的位置（大多取自 CHGIS 的县治点，只用来推算，地图上不画），加上各郡国的治所和本站录的县城，把地图分给离它最近的点（泰森多边形），再按各郡国 196 年的隶属关系合并成州（大体同《郡国志》，史书里查得到的改动按改动后的算）；用海岸线裁掉海面，离郡国治所约 200 公里、离县城约 50 公里以外的地方也不算，被汉和海围住的空白按最近的点补上。所以州界是县与县之间的折线，会切过山脊、河流，只能用来看大致方位。CHGIS 缺一些边郡这一时期的县，那里主要靠郡治推算，界线更粗略；是哪几个郡、哪几处待考，写在各州的详情卡里。县城属于哪个郡国、哪个州，以详情卡里的「隶属」为准。地图上的州界（赭石色点划线）和汉的外缘（朱红线）就是这些范围的边，只画陆上的，海岸不画；点州内的空白处，会框出这个州的范围。",
            "汉的外缘用朱红：东汉自认火德，崇尚红色，依据见「汉」的详情卡（搜「汉」）。北边、西边的外缘只是郡国治所外扩约 200 公里（县城约 50 公里）画出来的，不是史料记载的边界；周边民族的旗子落在线里，不表示他们在汉的境内。",
          ],
        },
        {
          title: "周边政权与民族",
          paragraphs: [
            "东汉末的中国不只有汉朝的州郡。南匈奴、乌桓、鲜卑、羌、高句丽、夫馀、山越等，史书只记了大致方位（比如「在遼東之東千里」），没有边界。地图上只在**大致活动中心**插一面深紫色小旗（旗杆脚下就是那个点），不画范围，点开能看到依据的原文。旗子默认不显示，在「图层」里勾上「周边政权与民族」才会出现；搜到后点开，也会圈出它的位置。这一版还没收大月氏、康居、乌孙等，欢迎补充史料。",
          ],
        },
      ],
      texts: "史料：《后汉书》《三国志》《华阳国志》《水经注》《元和郡县图志》，以及《资治通鉴》的胡三省注，用维基文库的本子，事件说明里引用的原文都标了出处。",
      gaps: "CHGIS 覆盖不到的边郡和战场：参考维基百科的记载，坐标取 Wikidata 上对应今地的位置。",
    },
  },
];
// 按年份排：年代列表、「关于」里的列表都按这个顺序，periodFor 一样近时取早的也靠它。配置里写的先后不要紧
PERIODS.sort((a, b) => a.year - b.year);

/**
 * 网址里没有 ?y= 时进的年代。2026-12 以前分享出去的链接都没有 y，指的都是 196 年，所以不要改。
 * 分享这个年代的地点时，链接里也不写 y（和以前的链接一样）。
 */
export const DEFAULT_YEAR = 196;

export const DEFAULT_PERIOD = PERIODS.find((p) => p.year === DEFAULT_YEAR)!;

/** 顶栏、年代列表里的写法，如「196 · 东汉末」 */
export const periodLabel = (p: Period) => `${formatYear(p.year)} · ${p.name}`;

/** 网址里的年份对应的年代：有这一年就用它，没有就取最近的一个（一样近取早的）；没写或写错的进默认年代 */
export function periodFor(year: number | null): Period {
  if (year === null || !Number.isInteger(year)) return DEFAULT_PERIOD;
  return PERIODS.reduce((best, p) => (Math.abs(p.year - year) < Math.abs(best.year - year) ? p : best));
}

/** 一个地点的链接（分享、纠错用）：默认年代不写 y，和以前的链接一样 */
export function placeUrl(id: string, p: Period): string {
  const y = p.year === DEFAULT_YEAR ? "" : `y=${p.year}&`;
  return `${location.origin}${location.pathname}?${y}sel=${id}`;
}
