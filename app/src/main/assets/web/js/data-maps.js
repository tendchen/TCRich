window.TCRich = window.TCRich || {};

(function () {
  // Richman 4 / Richman 11 inspired tightly contiguous tile grid (NO extra empty lot cells!)
  const CELL_W = 148;
  const CELL_H = 122;
  const TILE_W = 144;
  const TILE_H = 118;

  const GROUP_COLORS = {
    g1: '#ef4444', // 紅磚區
    g2: '#f59e0b', // 琥珀金區
    g3: '#10b981', // 翠綠區
    g4: '#06b6d4', // 海洋藍區
    g5: '#6366f1', // 皇家紫區
    g6: '#ec4899'  // 粉鑽地王區
  };

  function makeProp(gx, gy, name, group, price, icon, subtitle) {
    return {
      type: 'property',
      gx: gx,
      gy: gy,
      name: name,
      group: group,
      color: GROUP_COLORS[group] || '#6366f1',
      price: price,
      upgradeCost: Math.round(price * 0.55),
      baseRent: Math.round(price * 0.2),
      icon: icon,
      subtitle: subtitle || ''
    };
  }

  function makeSpecial(gx, gy, type, name, icon, subtitle, extra) {
    return Object.assign({
      type: type,
      gx: gx,
      gy: gy,
      name: name,
      icon: icon,
      subtitle: subtitle || ''
    }, extra || {});
  }

  // Build tightly contiguous grid map with optional interior branching forks (岔路)!
  function buildContiguousGridMap(def) {
    const mainTiles = def.tiles;
    const branches = Array.isArray(def.branches) ? def.branches : [];
    const mainCount = mainTiles.length;
    const allRawTiles = mainTiles.slice();

    // Flatten branch tiles after main loop tiles and record graph connections
    const branchMeta = [];
    branches.forEach(function (br) {
      if (!br || !Array.isArray(br.tiles) || br.tiles.length === 0) return;
      const startIdx = allRawTiles.length;
      br.tiles.forEach(function (bt) {
        allRawTiles.push(Object.assign({}, bt, {
          isBranch: true,
          branchLabel: br.label || '岔路捷徑'
        }));
      });
      branchMeta.push({
        fromIndex: br.fromIndex,
        toIndex: br.toIndex,
        label: br.label || '岔路捷徑',
        startIdx: startIdx,
        count: br.tiles.length
      });
    });

    const roadSet = new Set();
    let minGx = Infinity, maxGx = -Infinity, minGy = Infinity, maxGy = -Infinity;
    allRawTiles.forEach(function (t) {
      roadSet.add(t.gx + ',' + t.gy);
      if (t.gx < minGx) minGx = t.gx;
      if (t.gx > maxGx) maxGx = t.gx;
      if (t.gy < minGy) minGy = t.gy;
      if (t.gy > maxGy) maxGy = t.gy;
    });

    const padCols = 1.1;
    const padRows = 1.25;
    const offsetX = Math.round((padCols - minGx) * CELL_W + CELL_W / 2);
    const offsetY = Math.round((padRows - minGy) * CELL_H + CELL_H / 2);

    const tiles = allRawTiles.map(function (t, idx) {
      const copy = Object.assign({}, t);
      copy.index = idx;
      copy.x = Math.round(t.gx * CELL_W + offsetX);
      copy.y = Math.round(t.gy * CELL_H + offsetY);
      copy.next = [];
      copy.prev = [];
      copy.branchLabels = {};
      return copy;
    });

    // Main outer loop edges (bidirectional: next = clockwise, prev = counter-clockwise)
    const edges = [];
    for (let i = 0; i < mainCount; i++) {
      const nxt = (i + 1) % mainCount;
      const prv = (i - 1 + mainCount) % mainCount;
      tiles[i].next.push(nxt);
      tiles[i].prev.push(prv);
      edges.push({ from: i, to: nxt, isBranch: false });
    }

    // Wire each interior branch chain cleanly between fromIndex and toIndex
    branchMeta.forEach(function (bm) {
      const fromIdx = bm.fromIndex;
      const toIdx = bm.toIndex;
      if (!tiles[fromIdx] || !tiles[toIdx]) return;
      const firstIdx = bm.startIdx;
      const lastIdx = bm.startIdx + bm.count - 1;

      tiles[fromIdx].next.push(firstIdx);
      tiles[fromIdx].branchLabels[firstIdx] = bm.label;
      edges.push({ from: fromIdx, to: firstIdx, isBranch: true });

      for (let k = 0; k < bm.count; k++) {
        const curIdx = bm.startIdx + k;
        const prevIdx = k === 0 ? fromIdx : curIdx - 1;
        const nextIdx = k === bm.count - 1 ? toIdx : curIdx + 1;
        tiles[curIdx].prev.push(prevIdx);
        tiles[curIdx].next.push(nextIdx);
        edges.push({ from: curIdx, to: nextIdx, isBranch: true });
      }

      tiles[toIdx].prev.push(lastIdx);
      tiles[toIdx].branchLabels[lastIdx] = bm.label;
    });

    // Mark fork junctions for rendering & path preview hints
    tiles.forEach(function (t) {
      t.isFork = (t.next.length > 1 || t.prev.length > 1);
    });

    const cols = (maxGx - minGx + 1) + padCols * 2;
    const rows = (maxGy - minGy + 1) + padRows * 2;
    const worldWidth = Math.round(cols * CELL_W);
    const worldHeight = Math.round(rows * CELL_H);

    const scenery = (def.scenery || []).map(function (sc) {
      return {
        type: sc.type,
        gx: sc.gx,
        gy: sc.gy,
        x: Math.round(sc.gx * CELL_W + offsetX),
        y: Math.round(sc.gy * CELL_H + offsetY),
        label: sc.label
      };
    });

    // Point-in-polygon helper using outer main loop only so island fill stays clean!
    function isInsideLoop(px, py) {
      let inside = false;
      for (let i = 0, j = mainCount - 1; i < mainCount; j = i++) {
        const xi = mainTiles[i].gx, yi = mainTiles[i].gy;
        const xj = mainTiles[j].gx, yj = mainTiles[j].gy;
        const intersect = ((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / ((yj - yi) || 0.0001) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    }

    const decorCells = [];
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const key = gx + ',' + gy;
        if (roadSet.has(key)) continue;
        if (isInsideLoop(gx, gy)) {
          const hash = Math.abs(gx * 37 + gy * 73 + mainCount * 19) % 10;
          decorCells.push({
            gx: gx,
            gy: gy,
            x: Math.round(gx * CELL_W + offsetX),
            y: Math.round(gy * CELL_H + offsetY),
            kind: hash < 4 ? 'trees' : (hash < 7 ? 'park' : (hash === 7 ? 'pond' : 'hill'))
          });
        }
      }
    }

    // Island outline strictly follows the outer main loop
    const outline = tiles.slice(0, mainCount).map(function (t) { return [t.x, t.y]; });

    return {
      id: def.id,
      name: def.name,
      badge: def.badge,
      themeColor: def.themeColor,
      accentColor: def.accentColor,
      waterColor: def.waterColor,
      landColor: def.landColor,
      landBorder: def.landBorder,
      description: def.description,
      passGoSalary: def.passGoSalary || 6000,
      cellW: CELL_W,
      cellH: CELL_H,
      tileW: TILE_W,
      tileH: TILE_H,
      worldWidth: worldWidth,
      worldHeight: worldHeight,
      mainLoopCount: mainCount,
      outline: outline,
      edges: edges,
      scenery: scenery,
      decorCells: decorCells,
      tiles: tiles
    };
  }

  // ==================== 1. 大台灣環島 (34格緊鄰番薯環島路網・含醫院與神明降臨) ====================
  const GRAND_TAIWAN = buildContiguousGridMap({
    id: 'grand_taiwan',
    name: '大台灣環島',
    badge: '大富翁致敬・全台地形',
    themeColor: '#0ea5e9',
    accentColor: '#facc15',
    waterColor: '#1d6fa5',
    landColor: '#3f9b4c',
    landBorder: '#fef08a',
    description: '經典大富翁緊鄰街道！完整勾勒台灣番薯環島輪廓，含神明附身、炸傷住院、新聞快報與台灣大樂透！',
    passGoSalary: 6000,
    scenery: [
      { type: 'mountain', gx: 5.5, gy: 3.5, label: '⛰️ 雪山山脈' },
      { type: 'mountain', gx: 4.8, gy: 6.2, label: '🏔️ 玉山主峰' },
      { type: 'mountain', gx: 5.2, gy: 8.2, label: '⛰️ 中央山脈' },
      { type: 'ocean', gx: 0.3, gy: 4.5, label: '🌊 台灣海峽' },
      { type: 'ocean', gx: 9.0, gy: 5.5, label: '🌊 太平洋' }
    ],
    tiles: [
      makeSpecial(5, 1, 'start', '台北總統府', '🏛️', '起點！領薪 $6,000'),
      makeProp(6, 1, '台北101', 'g6', 14000, '🏙️', '北台灣信義地王'),
      makeProp(7, 1, '基隆廟口', 'g1', 4600, '🦑', '東北角夜市美食'),
      makeProp(7, 2, '九份老街', 'g1', 5200, '🏮', '山城芋圓海景'),
      makeSpecial(8, 2, 'bank', '台灣銀行總行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(8, 3, '宜蘭礁溪', 'g1', 5600, '♨️', '蘭陽溫泉之鄉'),
      makeSpecial(8, 4, 'chance', '蘇花公路機會', '❓', '抽幸運機會卡'),
      makeProp(8, 5, '花蓮太魯閣', 'g2', 6400, '⛰️', '世界級大理石峽谷'),
      makeSpecial(8, 6, 'minigame', '東大門遊樂場', '🎮', '玩夜市小遊戲賺點數'),
      makeProp(8, 7, '池上伯朗道', 'g2', 6200, '🌾', '金黃稻浪天堂路'),
      makeSpecial(7, 7, 'points', '三仙台點數站', '💎', '無土地 +30點數', { pointsReward: 30 }),
      makeProp(7, 8, '台東鹿野', 'g2', 6600, '🎈', '熱氣球嘉年華'),
      makeSpecial(7, 9, 'hospital', '台大綜合醫院', '🏥', '路過探病 / 炸傷住院'),
      makeProp(6, 9, '屏東恆春', 'g3', 6800, '🎸', '海角七號古城'),
      makeProp(6, 10, '墾丁大街', 'g3', 7600, '🏖️', '國境之南陽光沙灘'),
      makeSpecial(5, 10, 'card_shop', '國境黑市道具店', '🃏', '點數買車與神卡'),
      makeSpecial(5, 11, 'tax', '國稅局南署', '💸', '綜合所得稅查核'),
      makeProp(4, 11, '高雄亞灣85', 'g5', 10200, '🏙️', '港都亞洲新灣旗艦'),
      makeProp(4, 10, '高雄駁二', 'g5', 9400, '🚢', '大港橋演唱會熱區'),
      makeSpecial(3, 10, 'stock', '台灣證交所', '📈', '免手續費操盤台股'),
      makeProp(3, 9, '台南安平', 'g4', 8400, '🏯', '古都牛肉湯全糖市'),
      makeProp(2, 9, '台南花園夜市', 'g4', 8800, '🔥', '南台灣最大旗海夜市'),
      makeSpecial(2, 8, 'fate', '雲嘉命運站', '⚡', '命運事件突襲'),
      makeProp(1, 8, '嘉義阿里山', 'g3', 7800, '🚂', '日出雲海森林火車'),
      makeSpecial(1, 7, 'minigame', '鹿港童玩夜市', '🎮', '挑戰小遊戲狂賺點數'),
      makeProp(1, 6, '南投日月潭', 'g4', 9000, '🛶', '中台灣湖光山色'),
      makeProp(2, 6, '台中逢甲', 'g5', 9800, '🍢', '中台灣最強夜市'),
      makeSpecial(2, 5, 'jail', '土城看守所', '🚔', '路過探監 / 違規服刑'),
      makeProp(2, 4, '苗栗大湖', 'g3', 6400, '🍓', '冬季採草莓山城'),
      makeProp(3, 4, '新竹竹科', 'g6', 12400, '🔬', '護國神山晶圓重鎮'),
      makeSpecial(3, 3, 'points', '桃園高鐵點數站', '💎', '無土地 +35點數', { pointsReward: 35 }),
      makeProp(3, 2, '桃園機場', 'g6', 11200, '✈️', '國門航空城樞紐'),
      makeProp(4, 2, '新北耶誕城', 'g6', 12000, '🎄', '新板特區人潮爆棚'),
      makeSpecial(4, 1, 'goto_jail', '國道擴大臨檢', '🚨', '超速違規直達看守所')
    ],
    branches: [
      {
        fromIndex: 7, // 花蓮太魯閣 (8,5)
        toIndex: 27,  // 土城看守所 (2,5)
        label: '中橫山脈捷徑',
        tiles: [
          makeProp(7, 5, '梨山果園', 'g2', 6000, '🍐', '高山蜜蘋果公路'),
          makeSpecial(6, 5, 'points', '合歡山武嶺', '🏔️', '公路最高點 +30點', { pointsReward: 30 }),
          makeSpecial(5, 5, 'bank', '台灣銀行南投行', '🏦', '每週5%息・停格+5%・存提款'),
          makeProp(4, 5, '清境農場', 'g3', 7200, '🐑', '綿羊秀青青草原'),
          makeProp(3, 5, '彰化鹿港', 'g4', 7800, '🏮', '百年古鎮麵茶老街')
        ]
      },
      {
        fromIndex: 13, // 屏東恆春 (6,9)
        toIndex: 20,   // 台南安平 (3,9)
        label: '南迴高鐵捷徑',
        tiles: [
          makeProp(5, 9, '屏東海生館', 'g3', 7400, '🐋', '海底隧道小白鯨'),
          makeProp(4, 9, '岡山羊肉爐', 'g4', 7600, '🍲', '南台灣冬季溫補名街')
        ]
      }
    ]
  });

  // ==================== 2. 台北市 (28格緊鄰盆地輪廓) ====================
  const TAIPEI_MAP = buildContiguousGridMap({
    id: 'taipei',
    name: '台北市',
    badge: '五都・首都緊鄰街區',
    themeColor: '#ec4899',
    accentColor: '#38bdf8',
    waterColor: '#1b4f72',
    landColor: '#489f54',
    landBorder: '#f9a8d4',
    description: '緊鄰式台北實景街區！北起陽明山北投士林、東拓內湖南港、南經信義101大安貓空、西走萬華西門與台北車站！',
    passGoSalary: 6500,
    scenery: [
      { type: 'mountain', gx: 3.5, gy: 3.5, label: '🏞️ 圓山基隆河岸' },
      { type: 'park', gx: 6.5, gy: 5.0, label: '🌲 台北盆地中心' }
    ],
    tiles: [
      makeSpecial(2, 4, 'start', '台北車站樞紐', '🏛️', '起點！領薪 $6,500'),
      makeProp(2, 3, '迪化年貨街', 'g1', 4600, '🧧', '大同大稻埕老街'),
      makeSpecial(2, 2, 'minigame', '兒童新樂園', '🎮', '玩小遊戲狂賺點數'),
      makeProp(3, 2, '圓山花博', 'g1', 5000, '🏮', '中山北路經典地標'),
      makeProp(3, 1, '士林夜市', 'g1', 5800, '🍗', '北區夜市觀光霸主'),
      makeProp(4, 1, '陽明山竹子湖', 'g2', 6800, '🌸', '台北最高後花園'),
      makeSpecial(5, 1, 'bank', '台灣銀行台北行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(5, 2, '天母豪宅區', 'g2', 9200, '🏡', '異國風情棒球場'),
      makeProp(6, 2, '內湖科學園', 'g3', 9600, '🚗', '上班必塞科技走廊'),
      makeSpecial(7, 2, 'chance', '大直美麗華機會', '❓', '摩天輪帶來好運'),
      makeSpecial(8, 2, 'goto_jail', '市民大道臨檢', '🚨', '酒測臨檢送看守所'),
      makeProp(8, 3, '南港軟體園', 'g3', 9400, '💻', '東區門戶三鐵樞紐'),
      makeSpecial(8, 4, 'card_shop', '南港道具百貨', '🃏', '點數買機車跑車神卡'),
      makeProp(8, 5, '饒河夜市', 'g3', 6200, '🥟', '松山彩虹橋胡椒餅'),
      makeSpecial(8, 6, 'hospital', '台大醫院總院', '🏥', '路過探病 / 炸傷住院'),
      makeProp(7, 6, '信義台北101', 'g6', 14800, '🏙️', '天龍國最高地王！'),
      makeProp(7, 7, '台北大巨蛋', 'g6', 12000, '⚾', '棒球開轟巨星開唱'),
      makeSpecial(6, 7, 'stock', '信義金融證交所', '📈', '免手續費操盤台股'),
      makeProp(6, 8, '貓空動物園', 'g4', 6600, '🐼', '文山區親子纜車'),
      makeSpecial(5, 8, 'points', '大安森點數站', '💎', '無土地 +25點數', { pointsReward: 25 }),
      makeProp(4, 8, '公館台大', 'g4', 7200, '🎓', '校園美食手搖街'),
      makeProp(3, 8, '永康芒果冰', 'g4', 8200, '🍧', '大安區國際名街'),
      makeSpecial(2, 8, 'tax', '台北國稅局', '💸', '天龍國所得稅結算'),
      makeProp(2, 7, '大安森林公園', 'g6', 12800, '🌲', '都市之肺億元豪宅'),
      makeSpecial(1, 7, 'jail', '台北看守所', '🚔', '路過探監 / 服刑反省'),
      makeProp(1, 6, '萬華龍山寺', 'g5', 7400, '🙏', '老台北香火鼎盛古蹟'),
      makeProp(1, 5, '西門町徒步區', 'g5', 8600, '🎬', '西區流行潮牌心臟'),
      makeSpecial(1, 4, 'fate', '中正命運廣場', '⚡', '時事事件隨機爆發')
    ],
    branches: [
      {
        fromIndex: 7,  // 天母豪宅區 (5,2)
        toIndex: 19,   // 大安森點數站 (5,8)
        label: '中山忠孝捷徑',
        tiles: [
          makeProp(5, 3, '劍潭士林站', 'g2', 6600, '🚇', '北區轉乘美食樞紐'),
          makeProp(5, 4, '華山文創園區', 'g3', 7800, '🎨', '市集展覽文青必訪'),
          makeProp(5, 5, '忠孝敦化商圈', 'g5', 10800, '🛍️', '東區精華逛街戰區'),
          makeSpecial(5, 6, 'bank', '台灣銀行忠孝行', '🏦', '每週5%息・停格+5%・存提款'),
          makeProp(5, 7, '師大文青夜市', 'g4', 7400, '🥞', '異國美食燈籠滷味')
        ]
      }
    ]
  });

  // ==================== 3. 新北市 (28格環北衛星大環) ====================
  const NEW_TAIPEI_MAP = buildContiguousGridMap({
    id: 'new_taipei',
    name: '新北市',
    badge: '五都・環北衛星城',
    themeColor: '#10b981',
    accentColor: '#fbbf24',
    waterColor: '#155e75',
    landColor: '#2f855a',
    landBorder: '#6ee7b7',
    description: '環繞台北盆地的緊鄰新北街區！北海岸淡水野柳九份、東區平溪汐止烏來、南區板橋中永和、西區三峽新莊林口！',
    passGoSalary: 6000,
    scenery: [
      { type: 'park', gx: 6.0, gy: 5.0, label: '🏙️ 台北盆地核心圈' }
    ],
    tiles: [
      makeSpecial(4, 8, 'start', '板橋新板特區', '🏛️', '起點！領薪 $6,000'),
      makeProp(3, 8, '新莊副都心', 'g6', 11800, '🏗️', '宏匯廣場電影中心'),
      makeProp(2, 8, '林口三井', 'g6', 11400, '🛒', '機捷重劃購物天堂'),
      makeProp(2, 7, '鶯歌陶瓷街', 'g3', 6000, '🏺', '手拉坯藝術小鎮'),
      makeProp(1, 7, '三峽老街', 'g2', 6200, '🥐', '金牛角百年紅磚街'),
      makeSpecial(1, 6, 'jail', '土城看守所', '🚔', '正宗土城本尊在此'),
      makeProp(1, 5, '三重蘆洲岸', 'g3', 7600, '🍜', '正宗切仔麵水岸'),
      makeSpecial(1, 4, 'bank', '台灣銀行板橋行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(1, 3, '淡水漁人碼頭', 'g5', 10200, '🌅', '情人橋夕陽配阿給'),
      makeSpecial(2, 3, 'minigame', '淡水老街套圈圈', '🎮', '玩小遊戲狂賺點數'),
      makeSpecial(2, 2, 'chance', '三芝海岸機會', '❓', '北海岸幸運降臨'),
      makeProp(3, 2, '金山老街鴨肉', 'g1', 5200, '🦆', '北海岸溫泉地瓜'),
      makeProp(4, 2, '野柳女王頭', 'g1', 5600, '🗿', '世界奇岩海岸地景'),
      makeSpecial(5, 2, 'points', '東北角點數站', '💎', '無土地 +30點數', { pointsReward: 30 }),
      makeProp(6, 2, '九份山城', 'g5', 10400, '🏮', '國際觀光必訪夜景'),
      makeSpecial(7, 2, 'hospital', '亞東紀念醫院', '🏥', '路過探病 / 炸傷住院'),
      makeProp(8, 2, '平溪放天燈', 'g2', 5800, '✨', '鐵道放天燈許願'),
      makeSpecial(8, 3, 'tax', '新北稅捐處', '💸', '繳納房屋地價稅'),
      makeProp(8, 4, '汐止科技園', 'g4', 9200, '🏢', '東區門戶科技廊道'),
      makeSpecial(8, 5, 'goto_jail', '華江橋臨檢', '🚨', '違規直接送土城！'),
      makeSpecial(8, 6, 'card_shop', '新店黑市道具店', '🃏', '點數買車買神卡'),
      makeProp(7, 6, '烏來溫泉瀑布', 'g2', 6600, '♨️', '台車原民美食山湯'),
      makeProp(7, 7, '新店碧潭岸', 'g4', 8800, '🚣', '水舞吊橋宜居勝地'),
      makeSpecial(7, 8, 'stock', '新板財經證交所', '📈', '免手續費台股操盤'),
      makeProp(6, 8, '永和樂華夜市', 'g4', 8600, '🍡', '雙和宵夜美食霸主'),
      makeProp(6, 9, '中和烘爐地', 'g3', 8200, '🙏', '求發財金百萬夜景'),
      makeSpecial(5, 9, 'fate', '中和迷宮命運', '⚡', '在中永和迷路了嗎？'),
      makeSpecial(4, 9, 'minigame', '新北耶誕樂園', '🎮', '挑戰小遊戲賺點數')
    ],
    branches: [
      {
        fromIndex: 12, // 野柳女王頭 (4,2)
        toIndex: 0,    // 板橋新板特區 (4,8)
        label: '淡水河岸捷徑',
        tiles: [
          makeProp(4, 3, '淡水紅毛城', 'g2', 6400, '🏰', '百年古蹟夕陽山坡'),
          makeSpecial(4, 4, 'points', '五股觀音山', '⛰️', '賞鷹步道 +25點', { pointsReward: 25 }),
          makeProp(4, 5, '三重先嗇宮', 'g3', 7400, '🏮', '河濱公園文化地標'),
          makeProp(4, 6, '新莊百年廟街', 'g4', 8200, '🍡', '夜市美食古早味'),
          makeProp(4, 7, '浮洲藝術聚落', 'g3', 6800, '🎨', '河岸自行車秘境')
        ]
      }
    ]
  });

  // ==================== 4. 台中市 (28格寬幅山海屯緊鄰街區) ====================
  const TAICHUNG_MAP = buildContiguousGridMap({
    id: 'taichung',
    name: '台中市',
    badge: '五都・山海屯街區',
    themeColor: '#f59e0b',
    accentColor: '#ef4444',
    waterColor: '#1e5b7a',
    landColor: '#569f46',
    landBorder: '#fcd34d',
    description: '西臨台中港高美、東倚谷關山林！緊鄰街道串聯七期歌劇院、逢甲夜市、大甲鎮瀾宮、麗寶樂園與公益路燒肉戰區！',
    passGoSalary: 6000,
    scenery: [
      { type: 'park', gx: 3.3, gy: 5.5, label: '🎭 台中七期綠園道' },
      { type: 'ocean', gx: 0.2, gy: 6.0, label: '🌊 台灣海峽' }
    ],
    tiles: [
      makeSpecial(4, 7, 'start', '台中高鐵烏日', '🏛️', '起點！領薪 $6,000'),
      makeProp(4, 8, '彩虹眷村', 'g1', 4600, '🌈', '南屯繽紛彩繪秘境'),
      makeProp(3, 8, '東海藝術街', 'g1', 5800, '⛪', '大肚山路思義教堂'),
      makeProp(2, 8, '七期國家歌劇院', 'g6', 14200, '🎭', '台中豪宅皇冠地王'),
      makeProp(1, 8, '逢甲夜市霸主', 'g6', 12600, '🍢', '全台夜市人潮流量王'),
      makeProp(1, 7, '台中港三井', 'g4', 8800, '🎡', '海景摩天輪購物城'),
      makeProp(1, 6, '高美濕地', 'g2', 6200, '🌅', '天空之鏡風車夕陽'),
      makeSpecial(1, 5, 'bank', '台灣銀行台中行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(1, 4, '大甲鎮瀾宮', 'g3', 7400, '🙏', '三月瘋媽祖酥餅'),
      makeSpecial(2, 4, 'minigame', '麗寶遊樂場', '🎮', '玩小遊戲賺點數買車'),
      makeProp(2, 3, '麗寶賽車場', 'g4', 8600, '🏎️', '后里卡丁車摩天輪'),
      makeProp(3, 3, '豐原廟東夜市', 'g2', 6400, '🍍', '排骨酥麵鳳梨冰'),
      makeProp(4, 3, '水湳中央公園', 'g5', 10800, '🏛️', '綠美圖國際會展'),
      makeProp(4, 2, '中部科學園區', 'g6', 11800, '🔬', '晶圓工程師聚落'),
      makeSpecial(5, 2, 'chance', '東豐單車機會', '❓', '山城吹風迎好運'),
      makeSpecial(6, 2, 'tax', '中區國稅局', '💸', '繳納綜合所得稅'),
      makeProp(6, 3, '谷關溫泉秘境', 'g2', 7000, '♨️', '山林湯屋鱘龍魚'),
      makeSpecial(7, 3, 'points', '新社花海點數站', '💎', '無土地 +35點數', { pointsReward: 35 }),
      makeSpecial(8, 3, 'hospital', '台中榮民總醫院', '🏥', '路過探病 / 炸傷住院'),
      makeSpecial(9, 3, 'goto_jail', '市政路大臨檢', '🚨', '違規直接送看守所'),
      makeSpecial(9, 4, 'card_shop', '旱溪黑市道具店', '🃏', '點數買跑車與神卡'),
      makeProp(9, 5, '一中街商圈', 'g4', 8200, '🧋', '學生最愛雞排手搖'),
      makeProp(9, 6, '勤美草悟道', 'g5', 9800, '🎸', '誠品綠園道市民廣場'),
      makeProp(8, 6, '霧峰林家花園', 'g3', 6600, '🏯', '百年古蹟大花廳'),
      makeSpecial(8, 7, 'jail', '台中看守所', '🚔', '路過探監 / 違規服刑'),
      makeProp(7, 7, '審計新村文創', 'g3', 7600, '🧁', '老宿文創市集泡芙'),
      makeProp(6, 7, '公益路燒肉街', 'g5', 10400, '🥩', '屋馬茶六餐飲戰區'),
      makeSpecial(5, 7, 'stock', '七期金融證交所', '📈', '免手續費操盤台股')
    ],
    branches: [
      {
        fromIndex: 14, // 東豐單車機會 (5,2)
        toIndex: 27,   // 七期金融證交所 (5,7)
        label: '中港大道捷徑',
        tiles: [
          makeProp(5, 3, '潭雅神綠園道', 'g2', 6200, '🚲', '林蔭鐵馬自行車道'),
          makeProp(5, 4, '洲際棒球場', 'g4', 8800, '⚾', '職棒主場熱血應援'),
          makeProp(5, 5, '科博館植物園', 'g3', 7800, '🦕', '恐龍廳熱帶雨林館'),
          makeProp(5, 6, '台中第二市場', 'g3', 7200, '🍜', '百年菜頭粿滷肉飯')
        ]
      }
    ]
  });

  // ==================== 5. 台南市 (28格古都緊鄰街區) ====================
  const TAINAN_MAP = buildContiguousGridMap({
    id: 'tainan',
    name: '台南市',
    badge: '五都・全糖古都街區',
    themeColor: '#ef4444',
    accentColor: '#fbbf24',
    waterColor: '#1b5878',
    landColor: '#4e9c4e',
    landBorder: '#fda4af',
    description: '西岸鹽田四草安平、北上關子嶺、東進玉井南科、南繞奇美與赤崁樓！滿載古都美食的全糖緊鄰街道！',
    passGoSalary: 6000,
    scenery: [
      { type: 'park', gx: 2.8, gy: 6.2, label: '🏯 府城古都文化圈' },
      { type: 'ocean', gx: 0.2, gy: 6.5, label: '🌊 台江內海' }
    ],
    tiles: [
      makeSpecial(4, 8, 'start', '台南百年車站', '🏛️', '起點！領薪 $6,000'),
      makeProp(3, 8, '國華街牛肉湯', 'g5', 10200, '🍲', '排隊溫體牛肉湯'),
      makeProp(2, 8, '安平古堡老街', 'g6', 11800, '⚓', '熱蘭遮城安平豆花'),
      makeProp(1, 8, '漁光島月牙灣', 'g2', 6400, '🏖️', '夕陽森林秘境'),
      makeProp(1, 7, '四草綠色隧道', 'g1', 5400, '🛶', '台灣袖珍亞馬遜'),
      makeSpecial(1, 6, 'bank', '台灣銀行台南行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(1, 5, '井仔腳鹽田', 'g1', 5000, '🧂', '百年夕陽黃金倒影'),
      makeSpecial(2, 5, 'chance', '鹽水蜂炮機會', '❓', '衝過蜂炮財運大發'),
      makeProp(2, 4, '花園夜市地王', 'g6', 12600, '🔥', '大大武花大武花！'),
      makeSpecial(2, 3, 'minigame', '花園夜市射氣球', '🎮', '玩夜市小遊戲賺點數'),
      makeSpecial(3, 3, 'hospital', '成大醫院總院', '🏥', '路過探病 / 炸傷住院'),
      makeProp(3, 2, '關子嶺泥漿湯', 'g2', 6200, '♨️', '稀缺泥漿溫泉桶仔雞'),
      makeSpecial(4, 2, 'points', '烏山頭點數站', '💎', '無土地 +30點數', { pointsReward: 30 }),
      makeProp(5, 2, '玉井芒果市集', 'g2', 5800, '🥭', '愛文芒果冰山吃到飽'),
      makeSpecial(5, 1, 'tax', '南區國稅局', '💸', '綜合所得稅查核'),
      makeSpecial(6, 1, 'minigame', '善化夜市樂園', '🎮', '挑戰小遊戲狂賺點數'),
      makeProp(6, 2, '南部科學園區', 'g6', 14200, '🔬', '3奈米重鎮房價起飛'),
      makeSpecial(7, 2, 'stock', '南科科技證交所', '📈', '台積概念股免手續費'),
      makeSpecial(7, 3, 'jail', '台南看守所', '🚔', '路過探監 / 違規服刑'),
      makeSpecial(7, 4, 'goto_jail', '中華路大臨檢', '🚨', '違規直接送看守所'),
      makeProp(7, 5, '林百貨五棧樓', 'g4', 9000, '🏬', '頂樓神社復古百貨'),
      makeProp(7, 6, '赤崁樓古蹟', 'g5', 9800, '🏯', '府城核心歷史地標'),
      makeProp(7, 7, '孔廟府中街', 'g4', 8600, '📜', '全台首學慢活商圈'),
      makeProp(6, 7, '海安路神農街', 'g4', 8400, '🏮', '百年花燈老屋街'),
      makeProp(6, 8, '奇美博物館', 'g5', 10800, '🏛️', '白色宮殿台南凡爾賽'),
      makeProp(6, 9, '十鼓仁糖文創', 'g3', 6800, '🥁', '百年老糖廠極限冒險'),
      makeSpecial(5, 9, 'card_shop', '藍晒圖道具工坊', '🃏', '點數買機車跑車神卡'),
      makeSpecial(4, 9, 'fate', '台南圓環命運', '⚡', '圓環轉到頭暈了嗎？')
    ],
    branches: [
      {
        fromIndex: 12, // 烏山頭點數站 (4,2)
        toIndex: 0,    // 台南百年車站 (4,8)
        label: '府城縱貫捷徑',
        tiles: [
          makeProp(4, 3, '麻豆碗粿街', 'g2', 5800, '🥣', '正宗古早味碗粿'),
          makeProp(4, 4, '善化牛肉湯', 'g3', 7200, '🍲', '產地直送溫體牛'),
          makeProp(4, 5, '永康文創商圈', 'g4', 8200, '🛍️', '大橋總圖人氣街區'),
          makeSpecial(4, 6, 'points', '成大榕園站', '🌳', '百年老榕 +25點', { pointsReward: 25 }),
          makeProp(4, 7, '台南美術館', 'g5', 9600, '🏛️', '純白碎形建築地標')
        ]
      }
    ]
  });

  // ==================== 6. 高雄市 (28格港都緊鄰街區) ====================
  const KAOHSIUNG_MAP = buildContiguousGridMap({
    id: 'kaohsiung',
    name: '高雄市',
    badge: '五都・山海港都街區',
    themeColor: '#06b6d4',
    accentColor: '#f43f5e',
    waterColor: '#125a7a',
    landColor: '#3f9653',
    landBorder: '#67e8f9',
    description: '北起崗山美濃佛光山、中經楠梓台積電與漢神巨蛋、南環夢時代亞洲新灣區、旗津西子灣與駁二特區！',
    passGoSalary: 6000,
    scenery: [
      { type: 'park', gx: 2.6, gy: 6.8, label: '💙 愛河港都綠廊' },
      { type: 'ocean', gx: 0.4, gy: 8.2, label: '🌊 高雄港海峽' }
    ],
    tiles: [
      makeSpecial(2, 5, 'start', '左營高鐵總站', '🏛️', '起點！領薪 $6,000'),
      makeProp(2, 4, '蓮池潭龍虎塔', 'g3', 7000, '🐉', '龍口進虎口出消災'),
      makeProp(2, 3, '楠梓台積電園', 'g6', 13000, '🔬', '半導體 S 廊帶心臟'),
      makeProp(3, 3, '橋頭糖廠', 'g1', 5000, '🍦', '五分車紅豆酵母冰'),
      makeProp(3, 2, '崗山之眼', 'g1', 4800, '🎻', '天空廊道俯瞰高雄'),
      makeSpecial(4, 2, 'bank', '台灣銀行高雄行', '🏦', '每週5%息・停格+5%・存提款'),
      makeProp(5, 2, '美濃客家村', 'g1', 4600, '☂️', '油紙傘粄條慢活'),
      makeSpecial(6, 2, 'hospital', '高雄長庚醫院', '🏥', '路過探病 / 炸傷住院'),
      makeSpecial(6, 1, 'fate', '旗山香蕉命運', '⚡', '港都熱情風暴來襲'),
      makeSpecial(7, 1, 'points', '澄清湖點數站', '💎', '無土地 +25點數', { pointsReward: 25 }),
      makeProp(7, 2, '義大世界樂園', 'g4', 9200, '🏰', '希臘風遊樂園Outlet'),
      makeSpecial(7, 3, 'minigame', '草衙道賽車場', '🎮', '玩小遊戲狂賺點數'),
      makeProp(7, 4, '漢神巨蛋商圈', 'g6', 12200, '🛍️', '北高雄百貨業績王'),
      makeProp(6, 4, '美術館豪宅區', 'g5', 11200, '🏡', '龍貓輕軌億級特區'),
      makeProp(6, 5, '瑞豐夜市霸主', 'g5', 9800, '🍢', '在地人最愛超擠夜市'),
      makeSpecial(6, 6, 'jail', '高雄看守所', '🚔', '路過探監 / 違規服刑'),
      makeProp(6, 7, '衛武營藝術館', 'g4', 8600, '🎵', '世界級流線劇院'),
      makeSpecial(5, 7, 'card_shop', '夢時代點數商城', '🃏', '點數買車與神卡'),
      makeProp(5, 8, '夢時代摩天輪', 'g4', 9000, '🎡', '高雄之眼大氣球'),
      makeProp(5, 9, '亞洲新灣區85', 'g6', 14200, '🏙️', '港都旗艦最高地王！'),
      makeSpecial(4, 9, 'stock', '亞灣金融證交所', '📈', '免手續費操盤台股'),
      makeProp(3, 9, '旗津渡輪海鮮', 'g2', 6200, '⛴️', '烤小卷踩風大道'),
      makeProp(2, 9, '西子灣夕陽', 'g2', 6600, '🌅', '中山大學大碗公冰'),
      makeProp(1, 9, '駁二藝術特區', 'g5', 10600, '🎨', '大港橋海音館開唱'),
      makeSpecial(1, 8, 'chance', '愛河愛之船機會', '❓', '浪漫水岸迎驚喜'),
      makeProp(1, 7, '愛河之心六合', 'g3', 7800, '💙', '木瓜牛奶夜景光廊'),
      makeSpecial(1, 6, 'goto_jail', '五福路大臨檢', '🚨', '違規直接送看守所'),
      makeSpecial(1, 5, 'tax', '高雄國稅局', '💸', '綜合所得稅繳納')
    ],
    branches: [
      {
        fromIndex: 5,  // 台灣銀行高雄行 (4,2)
        toIndex: 20,   // 亞灣金融證交所 (4,9)
        label: '紅線捷運捷徑',
        tiles: [
          makeProp(4, 3, '澄清湖球場', 'g2', 6600, '⚾', '港都熱血棒球主場'),
          makeProp(4, 4, '巨蛋捷運商圈', 'g4', 8600, '🚇', '北高雄美食購物帶'),
          makeProp(4, 5, '美麗島穹頂', 'g5', 10200, '🌈', '世界最美彩繪車站'),
          makeProp(4, 6, '新堀江商圈', 'g3', 7800, '🛍️', '潮流服飾街頭小吃'),
          makeProp(4, 7, '三多百貨特區', 'g4', 9000, '🏬', '三大百貨匯聚核心'),
          makeProp(4, 8, '高雄展覽館', 'g5', 9800, '🏛️', '港濱波浪建築地標')
        ]
      }
    ]
  });

  const BUILTIN_MAPS = [
    GRAND_TAIWAN,
    TAIPEI_MAP,
    NEW_TAIPEI_MAP,
    TAICHUNG_MAP,
    TAINAN_MAP,
    KAOHSIUNG_MAP
  ];

  const CUSTOM_MAPS_KEY = 'tcrich_custom_maps_v3';

  function loadCustomMaps() {
    try {
      let raw = null;
      if (window.AndroidBridge && typeof window.AndroidBridge.loadData === 'function') {
        raw = window.AndroidBridge.loadData(CUSTOM_MAPS_KEY);
      }
      if (!raw) raw = localStorage.getItem(CUSTOM_MAPS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveCustomMaps(list) {
    const json = JSON.stringify(list);
    try { localStorage.setItem(CUSTOM_MAPS_KEY, json); } catch (e) {}
    if (window.AndroidBridge && typeof window.AndroidBridge.saveData === 'function') {
      try { window.AndroidBridge.saveData(CUSTOM_MAPS_KEY, json); } catch (e) {}
    }
  }

  function buildContiguousRingCoords(count) {
    const evenCount = count % 2 === 0 ? count : count + 1;
    const half = evenCount / 2;
    const w = Math.max(4, Math.ceil((half + 2) / 2));
    const h = Math.max(4, half + 2 - w);
    const coords = [];
    for (let x = 1; x <= w; x++) coords.push([x, 1]);
    for (let y = 2; y <= h; y++) coords.push([w, y]);
    for (let x = w - 1; x >= 1; x--) coords.push([x, h]);
    for (let y = h - 1; y >= 2; y--) coords.push([1, y]);
    return coords;
  }

  function buildGeoLoopFromProps(rawMap) {
    const props = rawMap.props || [];
    const items = [];
    items.push(makeSpecial(0, 0, 'start', rawMap.startName || (rawMap.name + '起點'), '🏛️', '起點領薪'));
    props.forEach(function (item, idx) {
      items.push(makeProp(0, 0, item[0], item[1] || 'g1', Number(item[2]) || 6000, item[3] || '🏠', item[4] || ''));
      if (idx === 2) items.push(makeSpecial(0, 0, 'bank', rawMap.bankName || '地方商業銀行', '🏦', '每週5%息・停格+5%・存提款'));
      if (idx === 5) items.push(makeSpecial(0, 0, 'minigame', '夜市遊樂場', '🎮', '玩小遊戲賺點數'));
      if (idx === 7) items.push(makeSpecial(0, 0, 'hospital', rawMap.hospitalName || '市立綜合醫院', '🏥', '探病或炸傷住院'));
      if (idx === 9) items.push(makeSpecial(0, 0, 'jail', rawMap.jailName || '看守所', '🚔', '探監或服刑'));
      if (idx === 11) items.push(makeSpecial(0, 0, 'card_shop', '黑市道具店', '🃏', '點數買車與神卡'));
      if (idx === 13) items.push(makeSpecial(0, 0, 'stock', rawMap.stockName || '證券交易所', '📈', '台股免手續費'));
      if (idx === 14) items.push(makeSpecial(0, 0, 'points', '能量點數站', '💎', '無土地 +30點數', { pointsReward: 30 }));
      if (idx === 15) items.push(makeSpecial(0, 0, 'goto_jail', '擴大臨檢', '🚨', '違規進看守所'));
      if (idx === 16) items.push(makeSpecial(0, 0, 'chance', '機會', '❓', '幸運事件'));
      if (idx === 17) items.push(makeSpecial(0, 0, 'tax', '國稅局', '💸', '繳所得稅'));
    });
    if (items.length % 2 === 1) {
      items.push(makeSpecial(0, 0, 'fate', '命運轉角', '⚡', '突發命運事件'));
    }
    const coords = buildContiguousRingCoords(items.length);
    items.forEach(function (t, i) {
      const pt = coords[i % coords.length];
      t.gx = pt[0];
      t.gy = pt[1];
    });
    return items;
  }

  function validateAndNormalizeMap(rawMap) {
    if (!rawMap || typeof rawMap !== 'object') throw new Error('地圖 JSON 格式不正確');
    if (!rawMap.name || typeof rawMap.name !== 'string') throw new Error('缺少地圖名稱 (name)');
    let rawTiles = rawMap.tiles;
    if (!rawTiles && Array.isArray(rawMap.props) && rawMap.props.length >= 12) {
      rawTiles = buildGeoLoopFromProps(rawMap);
    }
    if (!Array.isArray(rawTiles) || rawTiles.length < 16) {
      throw new Error('地圖必須提供至少 16 格 tiles 或 12 個以上 props');
    }

    const hasGrid = rawTiles.every(function (t) { return typeof t.gx === 'number' && typeof t.gy === 'number'; });
    const ringCoords = hasGrid ? null : buildContiguousRingCoords(rawTiles.length);

    const normalized = rawTiles.map(function (t, i) {
      const gx = hasGrid ? t.gx : ringCoords[i % ringCoords.length][0];
      const gy = hasGrid ? t.gy : ringCoords[i % ringCoords.length][1];
      if (t.type === 'property') {
        const price = Number(t.price) || 6000;
        return makeProp(gx, gy, String(t.name || '未命名地段'), t.group || 'g1', price, t.icon || '🏠', t.subtitle || '');
      }
      return makeSpecial(gx, gy, t.type || 'chance', String(t.name || '事件格'), t.icon || '⭐', t.subtitle || '', {
        pointsReward: t.pointsReward || 25
      });
    });

    const built = buildContiguousGridMap({
      id: rawMap.id || ('custom_' + Date.now()),
      name: rawMap.name,
      badge: rawMap.badge || '自訂緊鄰街區',
      themeColor: rawMap.themeColor || '#8b5cf6',
      accentColor: rawMap.accentColor || '#22d3ee',
      waterColor: rawMap.waterColor || '#1e3a5f',
      landColor: rawMap.landColor || '#3b8256',
      landBorder: rawMap.landBorder || '#c4b5fd',
      description: rawMap.description || '玩家自訂的緊鄰式大地圖！',
      passGoSalary: Number(rawMap.passGoSalary) || 6000,
      scenery: rawMap.scenery || [],
      tiles: normalized
    });
    built.isCustom = true;
    return built;
  }

  function getSampleCustomMapTemplate() {
    return {
      id: 'taoyuan_custom',
      name: '桃園市（自訂街區）',
      badge: '自訂擴充',
      themeColor: '#8b5cf6',
      accentColor: '#22d3ee',
      description: '國門航空城！從桃園機場、青埔高鐵一路玩到大溪老街與拉拉山！',
      passGoSalary: 6000,
      startName: '桃園高鐵青埔站',
      hospitalName: '林口長庚總院',
      jailName: '桃園看守所',
      stockName: '航空城財經中心',
      props: [
        ['桃園國際機場', 'g6', 14000, '✈️', '國門樞紐迎向世界'],
        ['竹圍漁港', 'g1', 5000, '🦐', '現撈海鮮炸物天堂'],
        ['青埔高鐵特區', 'g6', 12000, '🚄', '雙北移居最夯重劃'],
        ['華泰名品城', 'g5', 9600, '🛍️', '露天美式Outlet'],
        ['Xpark水族館', 'g5', 9400, '🐧', '都會型水生公園'],
        ['桃園藝文特區', 'g5', 10600, '📚', '最美總圖豪宅聚落'],
        ['林口長庚A8', 'g4', 9200, '🏥', '龜山機捷醫護聚落'],
        ['中原夜市', 'g3', 7600, '🍗', '學生美食高CP戰區'],
        ['中壢觀光夜市', 'g3', 8000, '🥟', '簡師傅麻辣臭豆腐'],
        ['樂天桃園球場', 'g4', 10200, '⚾', '全猿主場熱血應援'],
        ['永安海螺館', 'g2', 6400, '🐚', '客家漁港打卡建築'],
        ['埔心牧場', 'g2', 6000, '🐄', '親子踏青看水豚'],
        ['龍潭大池', 'g2', 5800, '🐉', '客庄茶鄉龍舟賽'],
        ['石門水庫', 'g3', 6600, '🐟', '活魚三吃湖光山色'],
        ['大溪老街', 'g4', 7200, '🍢', '豆干陀螺巴洛克牌樓'],
        ['角板山公園', 'g1', 4800, '🍁', '賞梅秘境戰備隧道'],
        ['拉拉山水蜜桃', 'g1', 4600, '🍑', '高山避暑神木群'],
        ['桃園航空城', 'g6', 12800, '🌍', '國家級產業旗艦區']
      ]
    };
  }

  window.TCRich.Maps = {
    CELL_W: CELL_W,
    CELL_H: CELL_H,
    TILE_W: TILE_W,
    TILE_H: TILE_H,
    GROUP_COLORS: GROUP_COLORS,
    getAll: function () {
      return BUILTIN_MAPS.concat(loadCustomMaps());
    },
    getById: function (id) {
      const all = this.getAll();
      return all.find(function (m) { return m.id === id; }) || BUILTIN_MAPS[0];
    },
    addCustomMap: function (rawMap) {
      const normalized = validateAndNormalizeMap(rawMap);
      const customs = loadCustomMaps().filter(function (m) { return m.id !== normalized.id; });
      customs.push(normalized);
      saveCustomMaps(customs);
      return normalized;
    },
    removeCustomMap: function (id) {
      const customs = loadCustomMaps().filter(function (m) { return m.id !== id; });
      saveCustomMaps(customs);
    },
    getTemplate: getSampleCustomMapTemplate
  };
})();
