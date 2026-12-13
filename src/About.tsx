import { CHGIS_CITATION, PRECISION_LABEL, REPO_URL, SNAPSHOT } from "./config";

/** 「关于」页：是什么、精度怎么看、范围怎么算、数据来源、怎么纠错。 */
export function About({ onClose }: { onClose: () => void }) {
  return (
    <div className="about-backdrop" onClick={onClose}>
      <article className="about" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <h2>舆图 · 历史小说地理图谱</h2>
        <p>
          读《三国演义》《三国志》时碰到一个古地名，在这里搜一下：看它在哪、今天叫什么、当时属于哪个州郡、周围是什么地形，还可以量一量两地相距多远。
        </p>
        <p>
          现在只有一个时间断面：<strong>{SNAPSHOT.label}</strong>。{SNAPSHOT.note}
        </p>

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
          没有可靠依据的，宁可不画，在详情里写「待考」。{SNAPSHOT.year} 年以后才有的地方，平时也不画；搜到后点开，会用圈标出来，并写明从哪一年起才有。
        </p>

        <h3>放大才看得到更多</h3>
        <p>
          像网络地图一样，地名按等级逐级出现：打开时只画州名、州界和都城；放大后，依次出现州治、郡国治所和河湖的名字、其余城邑和关隘。
          河道和湖泽一直画着，只是名字要放大才写。这里的都城，指到这一年为止做过当时政权都城的地方，年份和出处见各自的详情卡。
          搜到的地方点开后，不管放大到哪一级都会画出来。
        </p>

        <h3>十三州的范围是怎么来的</h3>
        <p>
          史书只记了每个州辖哪些郡国，没有画出边界。这里的州的范围是<strong>推算的约略范围</strong>
          ：取每个郡国治所的位置，把地图分给离它最近的治所（泰森多边形），再按《续汉书·郡国志》的隶属关系合并成州；用海岸线裁掉海面，离治所约 200 公里以外的地方也不算。所以它会切过山脊、河流，只能用来看大致方位。
          地图上的州界（赭石色点划线）和汉的外缘（朱红线）就是这些范围的边，只画陆上的，海岸不画；点州内的空白处，会框出这个州的范围。
        </p>
        <p>
          汉的外缘用朱红：东汉自认火德，崇尚红色，依据见「汉」的详情卡（搜「汉」）。北边、西边的外缘只是治所外扩约 200 公里画出来的，不是史料记载的边界；周边民族的旗子落在线里，不表示他们在汉的境内。
        </p>

        <h3>周边政权与民族</h3>
        <p>
          东汉末的中国不只有汉朝的州郡。南匈奴、乌桓、鲜卑、羌、高句丽、夫馀、山越等，史书只记了大致方位（比如「在遼東之東千里」），
          没有边界。地图上只在<strong>大致活动中心</strong>插一面深紫色小旗（旗杆脚下就是那个点），不画范围，点开能看到依据的原文。
          旗子默认不显示，在「图层」里勾上「周边政权与民族」才会出现；搜到后点开，也会圈出它的位置。
          这一版还没收大月氏、康居、乌孙等，欢迎补充史料。
        </p>

        <h3>数据从哪来</h3>
        <ul>
          <li>史料：《后汉书》《三国志》《华阳国志》《水经注》《元和郡县图志》，以及《资治通鉴》的胡三省注，用维基文库的本子，事件说明里引用的原文都标了出处。</li>
          <li>
            古地名坐标：主要取自 CHGIS（中国历史地理信息系统）的单条记录，每条都注明编号。{CHGIS_CITATION}
          </li>
          <li>CHGIS 覆盖不到的边郡和战场：参考维基百科的记载，坐标取 Wikidata 上对应今地的位置。</li>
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
