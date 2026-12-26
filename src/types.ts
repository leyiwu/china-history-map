import type { Geometry } from "geojson";

export type Kind = "site" | "admin" | "region" | "regime" | "pass" | "river" | "lake" | "road" | "canal" | "wall" | "battle" | "mountain" | "sea" | "island";
export type Precision = "exact" | "approx" | "area" | "disputed";

export type NameRecord = {
  name: string;
  trad?: string;
  pinyin?: string;
  alias?: boolean;
  /** 在地图标签里括注这个别名，如「沛（小沛）」 */
  showOnMap?: boolean;
  /** 这个名字的性质，搜索和详情里会显示，如「小说用语」「一说」「CHGIS 作此名，缘由待考」 */
  note?: string;
  /**
   * 治所县名：郡国在地图上画的就是治所点，这是那座县城的名字，不是郡国的别名。
   * 详情卡显示为「治所：某县」，搜索结果显示为「某县（某郡治所）」。
   * 治所城已有单独的城址记录时，改用 seat_of 关系。
   */
  seat?: boolean;
  /**
   * 这一带的小地点（如下邳的白门楼、许的许田）：自己没有单独的记录，挂在所在地的记录上，这样能搜到。
   * 它不是所在地的别名，详情卡单独列成「这一带还有」。和 alias 一起用。
   * 运河里有自己名字的一段（如会通河）也这样记，详情卡列成「分段」。
   */
  nearby?: boolean;
  begin: number;
  end: number;
  level?: string;
};

export type GeoState = {
  begin: number;
  end: number;
  geometry: Geometry;
  precision: Precision;
  inferred?: boolean;
  sourceIds: string[];
  geometryChanges?: string;
  /** 多边形的标签位置（生成几何时算好） */
  labelPoint?: [number, number];
  /** 大河的名字写在哪几处（生成几何时算好）：经度、纬度、字转多少度、写在河的上边（-1）还是下边（1）。第一处是打开全国图时写的 */
  nameSpots?: [lng: number, lat: number, angle: number, side: 1 | -1][];
  /** 范围待考的湖：图标周围画一团水色，只说那里有一片大水，不是湖岸。写半径，公里 */
  haloKm?: number;
  /**
   * 这一段年份里的主次，和记录上写的不一样时才写：大茂山在东汉是五岳里的恒山，打开就有，到明代只是一座名山；
   * 太湖只在 1582 年分主次（196 年的湖都不分），记录上就不写，写在明代这一段
   */
  prominence?: Entity["prominence"];
  /** 只在这一段年份里是次要的地名（见下面 Entity 的 minorLabel）：盱眙在 1582 年分了主次（县写 4），记录上就不写，写在东汉这一段 */
  minorLabel?: boolean;
  /** 几何是本站生成的（data/curated/generated/ 里的文件名，不带 .geojson）：只在把这个文件列进配置的年代画，见 periods.ts */
  generatedFile?: string;
};

export type Relation = {
  /**
   * seat_of：治所（写在辖区的记录上，target 是治所城）；part_of：隶属；controlled_by：被某政权控制；
   * capital_of：做过某政权的都城（写在城的记录上，target 是政权）。
   * 地图上城邑按等级逐级出现，等级就是由 capital_of、seat_of 算出来的（见 data.ts 的 siteRanks）。
   */
  type: "seat_of" | "part_of" | "controlled_by" | "capital_of";
  target: string;
  begin: number;
  end: number;
  sourceIds: string[];
};

/** 政权在地图上的颜色：数据里只写是哪一种，具体的色调由风格决定（theme.ts 的 regime） */
export type RegimeColor = "red" | "yellow" | "blue" | "green" | "purple";

export type Entity = {
  id: string;
  kind: Kind;
  names: NameRecord[];
  states: GeoState[];
  /** formerly：旧写法（如 CHGIS 原注里已撤并的县名），不显示，但能搜到 */
  modern?: { name: string; province?: string; note?: string; formerly?: string[] };
  relations?: Relation[];
  notes?: string;
  novelNotes?: { book: string; note: string }[];
  /** 线状要素在地图上的特别颜色（传统舆图把河水画成黄色）；不写就用默认的水色 */
  lineColor?: "yellow";
  /**
   * 政权在地图上的颜色（如东汉以火德自居、色尚赤，用红）：画它的外缘界线；风格也可以用它铺底色。
   * 具体的色调由风格决定（src/theme.ts）。理由和出处写在 notes 里。
   */
  color?: RegimeColor;
  /**
   * 次要的地名：缩小时只画点、不写名字，放大后才写；和旁边的地名重叠时让位（如北原让五丈原、博望让宛）。
   * 只影响地图上的名字，搜索和详情不受影响。
   */
  minorLabel?: boolean;
  /**
   * 山、岛、湖的主次：1 打开全国图就有，2、3、4 依次放大才出现（见 config.ts 的 SHOW_FROM_ZOOM.land）。山和岛一定要写。
   * 湖不写的，图标一直画、名字放大才写（196 年）；只在一个年代分主次的，写在那一段 states 里。河只写 1：大河粗一点，打开全国图就写名字。
   * 山脉（线状，名字一个字一个点）和海不分主次，不写。
   * 城一般不写，按身份分档（见 data.ts 的 siteRanks）；1582 年照《明史·地理志》成批补录的，属州写 3、县写 4，196 年次要的县城写 4：
   * 比别的城晚出现，点和字小一号（SHOW_FROM_ZOOM.lesserTown）。锦州到山海关之间的几座所城和觉华岛挨得太近，也写 3。
   * 内地次要的关写 3，紧挨着府城的（佛图关、瞿塘关）写 4，点画在城的下面，不盖住城。和别的年代共用一条记录的，写在各自年代那一段 states 里。
   */
  prominence?: 1 | 2 | 3 | 4;
  sources: string[];
};

export type Source = { id: string; title: string; url?: string; citation?: string };

/**
 * 界线：本站从约略范围算出来的陆上界线（州与州之间、政权与外面之间），海岸不算。
 * 不是史料记载的界线；年代和来源都跟着它两边的范围走（scripts/build-data.mjs 里算好）。
 */
export type Border = {
  id: string;
  /** zhou：州与州之间；regime：政权与外面之间 */
  level: "zhou" | "regime";
  confidence?: "documented" | "approximate" | "contested";
  /** 界线两边的记录（政权的外缘只有这个政权自己） */
  between: string[];
  begin: number;
  end: number;
  sourceIds: string[];
  changes?: string;
  /** 来自哪个本站生成的文件（不带 .geojson）：只在把这个文件列进配置的年代画，见 periods.ts */
  generatedFile?: string;
  geometry: Geometry;
};

export type Dataset = { entities: Entity[]; sources: Source[]; borders: Border[] };
