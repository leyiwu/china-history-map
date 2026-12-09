import type { Geometry } from "geojson";

export type Kind = "site" | "admin" | "region" | "regime" | "pass" | "river" | "road" | "canal" | "wall" | "battle";
export type Precision = "exact" | "approx" | "area" | "disputed";

export type NameRecord = {
  name: string;
  trad?: string;
  pinyin?: string;
  alias?: boolean;
  /** 在地图标签里括注这个别名，如「沛（小沛）」 */
  showOnMap?: boolean;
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
};

export type Relation = {
  type: "seat_of" | "part_of" | "controlled_by";
  target: string;
  begin: number;
  end: number;
  sourceIds: string[];
};

export type Entity = {
  id: string;
  kind: Kind;
  names: NameRecord[];
  states: GeoState[];
  modern?: { name: string; province: string; note?: string };
  relations?: Relation[];
  notes?: string;
  novelNotes?: { book: string; note: string }[];
  sources: string[];
};

export type Source = { id: string; title: string; url?: string; citation?: string };

export type Dataset = { entities: Entity[]; sources: Source[] };
