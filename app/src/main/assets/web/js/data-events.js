window.TCRich = window.TCRich || {};

(function () {
  // Vehicles unlocked with Points (點數) -> determines max selectable dice!
  const VEHICLES = [
    {
      id: 'walk',
      name: '徒步雙腳',
      icon: '🚶',
      diceCount: 1,
      pointCost: 0,
      desc: '1 顆骰子（1~6 步），免費走路最穩健！'
    },
    {
      id: 'scooter',
      name: '台灣神車速克達 (機車)',
      icon: '🛵',
      diceCount: 2,
      pointCost: 60,
      desc: '解鎖 2 顆骰子（2~12 步），騎 3D 機車飆遍台灣！'
    },
    {
      id: 'car',
      name: '百萬豪華跑車 (汽車)',
      icon: '🚗',
      diceCount: 3,
      pointCost: 130,
      desc: '解鎖 3 顆骰子（3~18 步），開 3D 跑車高速搶地！'
    }
  ];

  // 13 High-Competition Action Cards (ALL bought with Points 點數, Hand Cap = 8!)
  const CARDS = [
    {
      id: 'snatch_card',
      name: '妙手空空搶奪卡',
      icon: '🧲',
      category: 'attack',
      targetType: 'opponent_with_cards',
      pointCost: 30,
      desc: '直接透視對手所有手牌，自由指定搶走其中一張卡片！'
    },
    {
      id: 'turn_card',
      name: '轉向卡',
      icon: '↩️',
      category: 'move',
      targetType: 'self',
      pointCost: 20,
      desc: '立刻反轉行進方向逆行地圖！繞開對手重金地段，或回頭停在銀行多領 5% 利息！'
    },
    {
      id: 'remote_dice',
      name: '遙控骰子卡',
      icon: '🎯',
      category: 'move',
      targetType: 'dice_value',
      pointCost: 25,
      desc: '精準指定本次擲骰步數（1~6 任選），神走位必備！'
    },
    {
      id: 'turtle',
      name: '烏龜慢步卡',
      icon: '🐢',
      category: 'attack',
      targetType: 'opponent',
      pointCost: 25,
      desc: '讓指定對手接下來 2 回合只能走路走 1 步！'
    },
    {
      id: 'roadblock',
      name: '三角錐路障卡',
      icon: '🚧',
      category: 'trap',
      targetType: 'tile',
      pointCost: 20,
      desc: '在任一格放置路障，下個經過的玩家強制停在該格！'
    },
    {
      id: 'build_card',
      name: '速成蓋屋卡',
      icon: '🏗️',
      category: 'build',
      targetType: 'own_property',
      viewportOnly: true,
      pointCost: 35,
      desc: '限目前視野內使用！免費將視野內自家一塊土地或房屋立刻加蓋 1 層！'
    },
    {
      id: 'bomb',
      name: '都更拆屋卡',
      icon: '💣',
      category: 'attack',
      targetType: 'enemy_property',
      viewportOnly: true,
      pointCost: 40,
      desc: '限目前視野內使用！拆毀視野內對手房屋 1 層（若有人在場一併炸飛住院）！'
    },
    {
      id: 'swap',
      name: '乾坤大挪移卡',
      icon: '🔄',
      category: 'tactical',
      targetType: 'opponent',
      pointCost: 30,
      desc: '立刻與任一對手交換目前在地圖上的位置！'
    },
    {
      id: 'force_buy',
      name: '財團強購卡',
      icon: '🏢',
      category: 'attack',
      targetType: 'enemy_property',
      pointCost: 55,
      desc: '無視地標保護！強制以原地價買下對手的一塊地產！'
    },
    {
      id: 'shield',
      name: '免死金牌護盾',
      icon: '🛡️',
      category: 'defense',
      targetType: 'self',
      pointCost: 30,
      desc: '裝備護盾，自動抵銷下一次過路費或對手的負面卡牌攻擊！'
    },
    {
      id: 'tax_audit',
      name: '國稅局查水表',
      icon: '💸',
      category: 'attack',
      targetType: 'opponent',
      pointCost: 35,
      desc: '檢舉指定對手逃漏稅，沒收其 15% 現金並分你一半獎金！'
    },
    {
      id: 'insider_up',
      name: '股市翻紅・紅卡',
      icon: '📈',
      category: 'stock',
      targetType: 'stock',
      pointCost: 30,
      desc: '立刻讓整個台股全面翻紅大漲 (+10%)，或指定個股鎖死漲停！'
    },
    {
      id: 'insider_down',
      name: '股市翻黑・黑卡',
      icon: '📉',
      category: 'stock',
      targetType: 'stock',
      pointCost: 28,
      desc: '立刻讓整個台股全面翻黑重挫 (-10%)，或指定個股打入跌停！'
    },
    {
      id: 'report_jail',
      name: '檢舉達人卡',
      icon: '🚔',
      category: 'attack',
      targetType: 'opponent',
      pointCost: 38,
      desc: '拍到對手違規！直接把指定對手送進看守所！'
    },
    {
      id: 'bail_free',
      name: '免費交保卡',
      icon: '🔓',
      category: 'defense',
      targetType: 'self',
      pointCost: 20,
      desc: '在監獄/醫院中立刻免費脫身，或平時使用換取 $1,500！'
    },
    {
      id: 'landmine',
      name: '大富翁地雷卡',
      icon: '💥',
      category: 'trap',
      targetType: 'tile',
      pointCost: 32,
      desc: '在任一道路格埋設地雷！踩中者當場炸飛送進醫院住院 2 回合！'
    },
    {
      id: 'banish_god',
      name: '請神送神卡',
      icon: '🙏',
      category: 'tactical',
      targetType: 'self',
      pointCost: 22,
      desc: '立刻驅逐身上附身的衰神／窮神；若無壞神則隨機請來一位好神附身！'
    },
    {
      id: 'transfer_god',
      name: '嫁禍神明卡',
      icon: '😈',
      category: 'attack',
      targetType: 'opponent',
      pointCost: 35,
      desc: '將自己身上的衰神／窮神直接嫁禍給對手；若對手有好神則直接搶過來！'
    }
  ];

  // Classic Richman 4 Tribute: Attached Deities (神明附身系統!)
  const GODS = [
    {
      id: 'wealth',
      name: '財神爺',
      icon: '🧧',
      good: true,
      turns: 4,
      color: '#facc15',
      desc: '免付過路費！且每回合開始進帳紅包 $1,500！'
    },
    {
      id: 'fortune',
      name: '福神',
      icon: '🍑',
      good: true,
      turns: 4,
      color: '#ec4899',
      desc: '每回合免費加蓋自家 1 棟房屋 1 層，或贈送道具卡 1 張！'
    },
    {
      id: 'landlord',
      name: '土地公',
      icon: '🏮',
      good: true,
      turns: 4,
      color: '#10b981',
      desc: '踩中無主空地免費直接入手！踩中對手非地王地產也可免付過路費！'
    },
    {
      id: 'misfortune',
      name: '衰神',
      icon: '⛈️',
      good: false,
      turns: 3,
      color: '#6366f1',
      desc: '烏雲罩頂！過路費暴增 1.8 倍，買地價格也變貴 25%！'
    },
    {
      id: 'poverty',
      name: '窮神',
      icon: '💸',
      good: false,
      turns: 3,
      color: '#64748b',
      desc: '破財神附身！每回合開始強制損失現金 $1,500！'
    }
  ];

  // Classic Richman 4 Tribute: Global TV News Broadcasts (台味新聞快報台!)
  const GLOBAL_NEWS_EVENTS = [
    {
      id: 'rate_cut',
      headline: '📺 新聞快報：央行宣布降息！全台房地主每塊地產領取 $1,000 紅利！',
      speech: '新聞快報！央行降息啦，全體有土地的地主通通領紅利！',
      type: 'all_property_bonus',
      amount: 1000
    },
    {
      id: 'charity_poor',
      headline: '📺 新聞快報：台灣公益彩券加碼！目前最貧窮玩家獲贈救濟金 $7,000！',
      speech: '愛心不落人後，目前資產最少的玩家領取七千元公益紅包！',
      type: 'help_poorest',
      amount: 7000
    },
    {
      id: 'nightmarket_voucher',
      headline: '📺 新聞快報：政府發放全台夜市消費券！所有玩家直接領取 +25 點數！',
      speech: '全民普發夜市消費券，大家通通領二十五點去買車買卡片！',
      type: 'all_points',
      points: 25
    },
    {
      id: 'typhoon_hit',
      headline: '📺 新聞快報：超級強颱襲台！全台最高樓房之一慘遭吹毀 1 層！',
      speech: '強颱過境請注意安全！有人的高樓不小心被吹垮一層啦！',
      type: 'typhoon_demolish'
    },
    {
      id: 'rich_tax',
      headline: '📺 新聞快報：立院三讀通過豪宅富人稅！目前首富繳納 10% 現金稅！',
      speech: '豪宅富人稅上路，目前第一名首富必須繳交百分之十現金稅！',
      type: 'tax_richest',
      rate: 0.1
    },
    {
      id: 'gods_festival',
      headline: '📺 新聞快報：全台媽祖遶境神明大降臨！地圖上重新出現 3 位神明等您相遇！',
      speech: '神明大降臨！快到地圖上搶財神、福神跟土地公附身吧！',
      type: 'respawn_gods'
    }
  ];

  // 8 Authentic Taiwanese Stocks (Red = Up, Green = Down!)
  const INITIAL_STOCKS = [
    {
      code: '2330',
      name: '護國積電',
      sector: 'tech',
      price: 980,
      basePrice: 980,
      volatility: 0.065,
      bias: 0.012,
      dividendRate: 0,
      desc: '台灣半導體神山，AI 晶片訂單滿手，穩健多頭。'
    },
    {
      code: '2317',
      name: '郭董精密',
      sector: 'tech',
      price: 210,
      basePrice: 210,
      volatility: 0.08,
      bias: 0.008,
      dividendRate: 0,
      desc: 'AI 伺服器代工霸主，法說會行情驚人。'
    },
    {
      code: '2603',
      name: '長榮航海',
      sector: 'shipping',
      price: 185,
      basePrice: 185,
      volatility: 0.11,
      bias: 0.004,
      dividendRate: 0,
      desc: '海運雲霄飛車！水手們上船請繫好安全帶。'
    },
    {
      code: '2454',
      name: '發哥晶片',
      sector: 'tech',
      price: 1280,
      basePrice: 1280,
      volatility: 0.075,
      bias: 0.01,
      dividendRate: 0,
      desc: '手機與邊緣 AI 晶片大廠，高價股人氣指標。'
    },
    {
      code: '2881',
      name: '富貴金控',
      sector: 'finance',
      price: 92,
      basePrice: 92,
      volatility: 0.04,
      bias: 0.005,
      dividendRate: 0.05,
      desc: '存股族最愛！每 3 回合配發 5% 現金股利。'
    },
    {
      code: '1216',
      name: '統一超商',
      sector: 'retail',
      price: 85,
      basePrice: 85,
      volatility: 0.035,
      bias: 0.004,
      dividendRate: 0,
      desc: '巷口小七遍布全台，抗通膨民生防禦股。'
    },
    {
      code: '8888',
      name: '珍奶生技',
      sector: 'biotech',
      price: 140,
      basePrice: 140,
      volatility: 0.14,
      bias: 0.0,
      dividendRate: 0,
      desc: '話題生技妖股！不是亮燈漲停就是鎖死跌停！'
    },
    {
      code: '0050',
      name: '台灣五十',
      sector: 'etf',
      price: 195,
      basePrice: 195,
      volatility: 0.045,
      bias: 0.008,
      dividendRate: 0,
      desc: '國民 ETF，買進台灣前五十大龍頭企業。'
    }
  ];

  const MARKET_NEWS = [
    { headline: '⚡ 快訊：AI 教父逛完夜市宣布加碼台灣！科技股全面狂飆！', sector: 'tech', delta: 0.095 },
    { headline: '🚢 航運快報：紅海運價指數大漲，長榮航海萬張買單鎖漲停！', code: '2603', delta: 0.10 },
    { headline: '🌊 水手求救！運價回落加上主力倒貨，航運股重挫跌停！', code: '2603', delta: -0.10 },
    { headline: '🧪 震撼彈：珍奶生技三期臨床解盲成功！投資人嗨翻！', code: '8888', delta: 0.10 },
    { headline: '💥 珍奶生技公告解盲不如預期，股民直呼：要睡公園啦！', code: '8888', delta: -0.10 },
    { headline: '🏦 金控獲利創歷史新高！存股族笑看配息入帳！', sector: 'finance', delta: 0.075 },
    { headline: '🧋 炎炎夏日手搖與超商冰品大賣，統一超商業績爆表！', code: '1216', delta: 0.08 },
    { headline: '📉 美國聯準會放鷹！外資大提款，科技股迎來短線震盪！', sector: 'tech', delta: -0.075 },
    { headline: '🚀 護國積電 2 奈米良率突破天際！股價直奔千元俱樂部！', code: '2330', delta: 0.095 },
    { headline: '🔥 全民搶買高股息 ETF，大盤資金行情強強滾！', code: '0050', delta: 0.07 },
    { headline: '📰 外資報告喊進發哥晶片，AI 手機換機潮全面啟動！', code: '2454', delta: 0.09 }
  ];

  const CHANCE_EVENTS = [
    {
      title: '統一發票中大獎！',
      text: '雲端發票自動對獎中了紅包！獲得 $4,500 與 +15 點數！',
      speech: '太爽啦！統一發票中獎，今晚直接加蛋加爆！',
      type: 'cash_and_points',
      amount: 4500,
      points: 15
    },
    {
      title: '普發現金入帳',
      text: '政府普發現金直接匯入帳戶，立刻領取 $6,000 振興經濟！',
      speech: '普發現金六千塊入帳啦，趕快去買地！',
      type: 'cash',
      amount: 6000
    },
    {
      title: '網紅打卡地段爆紅',
      text: '百萬 YouTuber 跑來你家門口拍片！獲得觀光分潤 $3,500 與 1 張道具卡！',
      speech: '流量密碼發威，網紅打卡讓我躺著賺！',
      type: 'cash_and_card',
      amount: 3500
    },
    {
      title: '超商集點大爆發',
      text: '結帳報會員順手抽中點數狂飆活動，直接獲得 +35 點數！',
      speech: '會員點數大爆發，離買跑車又更近一步了！',
      type: 'points',
      points: 35
    },
    {
      title: '台積電工程師請客',
      text: '好朋友領分紅大請客，還塞給你一張神秘道具卡！',
      speech: '感謝竹科乾爹送的道具卡，太佛心啦！',
      type: 'card',
      count: 1
    },
    {
      title: '搭高鐵直達起點！',
      text: '搶到高鐵早鳥票，立刻直奔起點並領取過路薪水！',
      speech: '搭高鐵直衝起點領薪水，超有效率！',
      type: 'goto_start'
    },
    {
      title: '尾牙抽中頭獎！',
      text: '公司尾牙大喊加碼，老闆現場發紅包 $5,500！',
      speech: '老闆英明！尾牙抽中頭獎啦！',
      type: 'cash',
      amount: 5500
    },
    {
      title: '都更容積獎勵！',
      text: '政府核准加速都更！你隨機一塊未滿級的地產免費升級 1 級！',
      speech: '都更過關啦！房子免費長高一級！',
      type: 'free_upgrade'
    },
    {
      title: '夜市夾娃娃大神',
      text: '在夜市夾娃娃機一次夾出 2 張超強道具卡！',
      speech: '夾娃娃大神降臨，一次帶走兩張卡！',
      type: 'card',
      count: 2
    },
    {
      title: '大巨蛋演唱會商機',
      text: '巨星開唱帶動周邊人潮！每位對手分你 $1,200 觀光財！',
      speech: '演唱會商機大爆發，大家一起幫我數錢！',
      type: 'collect_all',
      amount: 1200
    },
    {
      title: '捷運延伸線拍板定案',
      text: '恭喜！你的每棟房產都獲得 $1,000 捷運增值補貼！',
      speech: '捷運通車到我家門口，房價起飛啦！',
      type: 'per_property_cash',
      amount: 1000
    },
    {
      title: '發財金顯靈',
      text: '去紫南宮借發財金大賺錢，獲利 $5,000 與 +20 點數！',
      speech: '紫南宮發財金太靈驗了，明年加倍奉還！',
      type: 'cash_and_points',
      amount: 5000,
      points: 20
    }
  ];

  const FATE_EVENTS = [
    {
      title: '被檢舉達人拍到違停！',
      text: '臨停買杯五十嵐被後方行車紀錄器檢舉，繳納罰單 $2,400！',
      speech: '只是買杯飲料就被檢舉，檢舉達人太狠了吧！',
      type: 'cash',
      amount: -2400
    },
    {
      title: '收到詐騙簡訊點連結',
      text: '「您的包裹地址有誤」一時手滑輸入卡號，損失 $3,800！',
      speech: '芭比Q了，竟然被詐騙簡訊騙走錢！',
      type: 'cash',
      amount: -3800
    },
    {
      title: '五月報稅季來了！',
      text: '綜合所得稅結算，每擁有一塊地產需繳納 $1,200 房屋稅！',
      speech: '五月報稅季最痛的領悟，荷包大失血！',
      type: 'per_property_tax',
      amount: 1200
    },
    {
      title: '強颱侵襲！全台放颱風假',
      text: '招牌被強風吹飛，支付防颱修繕費 $3,000（但也撿到 1 張道具卡）！',
      speech: '放颱風假本來很開心，結果要花錢修招牌！',
      type: 'cash_and_card',
      amount: -3000
    },
    {
      title: '警察擴大臨檢！',
      text: '剛好遇到擴大臨檢，請直接前往看守所配合調查！',
      speech: '怎麼突然擴大臨檢？直接送看守所啦！',
      type: 'goto_jail'
    },
    {
      title: '房東突然通知漲租',
      text: '物價通膨，緊急支付生活開銷 $2,500！',
      speech: '萬物齊漲只有薪水沒漲，房租又變貴了！',
      type: 'cash',
      amount: -2500
    },
    {
      title: '台電跳電啦！',
      text: '松鼠碰到電線杆害你冷氣壞掉，維修花費 $2,000！',
      speech: '大熱天跳電真的會中暑，松鼠別再鬧啦！',
      type: 'cash',
      amount: -2000
    },
    {
      title: '天降橫財：阿公的私房金條',
      text: '大掃除翻出阿公藏在鐵盒裡的金飾，變現 $6,000 與 +20 點數！',
      speech: '大掃除挖到寶，阿公我愛你！',
      type: 'cash_and_points',
      amount: 6000,
      points: 20
    },
    {
      title: '財富重分配：劫富濟貧',
      text: '最富有的玩家必須分給你 $3,500 做公益！',
      speech: '劫富濟貧時刻！感謝首富大哥贊助！',
      type: 'steal_richest',
      amount: 3500
    },
    {
      title: '紅白帖子炸彈連發',
      text: '這個月四位同學同時結婚！包紅包大失血 $3,600！',
      speech: '紅色炸彈連環爆，這個月要吃泡麵了！',
      type: 'cash',
      amount: -3600
    },
    {
      title: '青安房貸利息補貼',
      text: '成功申請利率優惠，退還現金 $4,200！',
      speech: '利率補貼真香，繼續買房拼身家！',
      type: 'cash',
      amount: 4200
    }
  ];

  const QUICK_EMOTES = [
    { icon: '😂', text: '笑死，這步太神了吧！' },
    { icon: '🤑', text: '這塊地我包了，謝謝惠顧！' },
    { icon: '😭', text: '芭比Q了，錢包大失血！' },
    { icon: '📈', text: '歐印啦！一張不賣奇蹟自來！' },
    { icon: '🧲', text: '小心你的卡片，我要來搶囉！' },
    { icon: '🚗', text: '買跑車就是爽，三顆骰子衝啦！' }
  ];

  window.TCRich.MAX_CARDS = 8;
  window.TCRich.VEHICLES = VEHICLES;
  window.TCRich.CARDS = CARDS;
  window.TCRich.GODS = GODS;
  window.TCRich.GLOBAL_NEWS_EVENTS = GLOBAL_NEWS_EVENTS;
  window.TCRich.INITIAL_STOCKS = INITIAL_STOCKS;
  window.TCRich.MARKET_NEWS = MARKET_NEWS;
  window.TCRich.CHANCE_EVENTS = CHANCE_EVENTS;
  window.TCRich.FATE_EVENTS = FATE_EVENTS;
  window.TCRich.QUICK_EMOTES = QUICK_EMOTES;

  window.TCRich.getCardById = function (id) {
    return CARDS.find(function (c) { return c.id === id; });
  };
  window.TCRich.getVehicleById = function (id) {
    return VEHICLES.find(function (v) { return v.id === id; });
  };
  window.TCRich.getGodById = function (id) {
    return GODS.find(function (g) { return g.id === id; });
  };
})();
