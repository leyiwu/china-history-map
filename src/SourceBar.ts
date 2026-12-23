import * as maplibregl from "maplibre-gl";
import type { Map as MLMap, MapLibreEvent } from "maplibre-gl";

/** 没有人动地图时，展开几秒再收 */
const SECONDS = 5;

/**
 * 右下角写数据来源的长条（地图库的署名控件），自己决定什么时候收成 ⓘ。照 OpenStreetMap 的指引：
 * 先展开给人看；读者拖动、缩放、点地图，搜到一个地方飞过去，或者点了 ⓘ，就收；都没有，满 5 秒再收。
 * 收了以后点 ⓘ 还能看。
 * https://osmfoundation.org/wiki/Licence/Attribution_Guidelines
 */
export class SourceBar extends maplibregl.AttributionControl {
  /** 已经收过了。换年代时长条要重新加，收过的就不再展开 */
  folded: boolean;
  private stop = () => {};

  constructor(texts: string[], folded = false) {
    super({ compact: true, customAttribution: texts });
    this.folded = folded;
  }

  onAdd(map: MLMap) {
    const bar = super.onAdd(map);
    const fold = () => {
      this.stop();
      this.folded = true;
      bar.classList.remove("maplibregl-compact-show");
    };
    if (this.folded) {
      fold();
      return bar;
    }
    // 只数看得见的时间：底图的署名还没下载到、被详情卡盖住、网页在后台，都不算
    let seen = 0;
    const timer = setInterval(() => {
      const osm = bar.querySelector('a[href*="openstreetmap.org"]');
      const at = osm?.getBoundingClientRect();
      if (at && !document.hidden && document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2) === osm && ++seen > SECONDS) fold();
    }, 1000);
    // 拖动、缩放有 originalEvent；搜索、点卡片里的链接以后飞过去的没有，看读者有没有在网页上动过手。
    // 打开链接时地图自己飞过去的不算
    const moved = (e: MapLibreEvent) => (e.originalEvent || navigator.userActivation?.hasBeenActive) && fold();
    map.on("movestart", moved);
    map.on("click", fold);
    // 点了 ⓘ：收、展由地图库管，这里不再管
    const button = bar.querySelector("summary");
    const pressed = () => {
      this.stop();
      this.folded = true;
    };
    button?.addEventListener("click", pressed);
    this.stop = () => {
      clearInterval(timer);
      map.off("movestart", moved);
      map.off("click", fold);
      button?.removeEventListener("click", pressed);
    };
    return bar;
  }

  onRemove() {
    this.stop();
    super.onRemove();
  }
}
