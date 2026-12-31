window.TCRich = window.TCRich || {};

(function () {
  function makeAvatarSvg(bg1, bg2, skin, hair, accessorySvg, exprSvg) {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="${bg1}"/>
              <stop offset="100%" stop-color="${bg2}"/>
            </linearGradient>
            <radialGradient id="sk" cx="42%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#fff7ef"/>
              <stop offset="65%" stop-color="${skin}"/>
              <stop offset="100%" stop-color="${skin}"/>
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="48" fill="url(#g)" stroke="#ffffff" stroke-width="3.2"/>
          <circle cx="50" cy="91" r="27" fill="${bg2}" opacity="0.9"/>
          <circle cx="50" cy="54" r="27" fill="url(#sk)"/>
          <path d="M22 48 C22 20, 78 20, 78 48 C72 34, 62 40, 50 35 C38 40, 28 34, 22 48 Z" fill="${hair}"/>
          <ellipse cx="30" cy="60" rx="5.2" ry="3.1" fill="#fb7185" opacity="0.45"/>
          <ellipse cx="70" cy="60" rx="5.2" ry="3.1" fill="#fb7185" opacity="0.45"/>
          ${exprSvg}
          ${accessorySvg}
        </svg>`
      )
    );
  }

  function kawaiiEyes(irisColor, smileColor) {
    return (
      `<ellipse cx="38" cy="52" rx="4.5" ry="5.5" fill="#0f172a"/>` +
      `<ellipse cx="38" cy="54" rx="2.6" ry="2.2" fill="${irisColor}" opacity="0.8"/>` +
      `<circle cx="36.5" cy="49.8" r="2" fill="#ffffff"/>` +
      `<circle cx="39.8" cy="54.2" r="1" fill="#ffffff"/>` +
      `<ellipse cx="62" cy="52" rx="4.5" ry="5.5" fill="#0f172a"/>` +
      `<ellipse cx="62" cy="54" rx="2.6" ry="2.2" fill="${irisColor}" opacity="0.8"/>` +
      `<circle cx="60.5" cy="49.8" r="2" fill="#ffffff"/>` +
      `<circle cx="63.8" cy="54.2" r="1" fill="#ffffff"/>` +
      `<path d="M44 63 Q47 67 50 64 Q53 67 56 63" stroke="${smileColor}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
    );
  }

  const CHARACTERS = [
    // ==================== LITTLE BLUE DRAGON CROSSOVER STARS ====================
    {
      id: 'longlong',
      name: '龍龍',
      title: '小藍龍萌主・聯名',
      emoji: '🐉',
      color: '#38bdf8',
      secondaryColor: '#0284c7',
      isCrossover: true,
      crossoverGame: 'LittleBlueDragon',
      sprites: {
        front: 'assets/lbd/char_dragon_front.png',
        side: 'assets/lbd/char_dragon_side.png',
        back: 'assets/lbd/char_dragon_back.png'
      },
      skillName: '小藍龍吐息',
      skillDesc: '踩到對手土地過路費享 85 折，每次經過起點多領 $2,000 龍珠紅包，開局再送「拆屋飛彈卡」一張！',
      startingCashBonus: 0,
      startingCardId: 'bomb',
      passGoBonus: 2000,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 0.85,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'child', style: 'child', pitch: 1.52, rate: 1.12, cue: 'dragonChirp', label: '軟萌幼龍童音' },
      avatar: 'assets/lbd/char_dragon_front.png',
      catchphrase: '嗷嗚～小藍龍噴火囉！這塊台灣寶地歸龍龍啦！',
      lines: {
        roll: ['嗷嗚！龍龍拍拍翅膀，擲出超大點數！', '小藍龍出發囉，大家小心別掉進海裡！', '呼呼～龍龍手氣今天超旺的喔！'],
        buy: ['這塊地亮晶晶的，龍龍要收進寶藏窩！', '龍珠滿滿！這塊寶地我直接買下來！', '嗷嗚！以後這裡就是小藍龍遊樂園！'],
        upgrade: ['噴點暖暖小火苗，房子咻一下變大城堡！', '升級成藍龍水晶塔，超氣派！'],
        payRent: ['嗚嗚…過路費好貴，龍龍的龍珠變少了啦！', '好險我有小藍龍鱗片打折，少痛一點點！'],
        collectRent: [
          '嘿嘿～踩到小藍龍的地盤了吧！錢包打開不要客氣喔！',
          '哈哈哈走路不看路吼！謝謝送龍珠給龍龍買烤地瓜！',
          '嗷嗚～歡迎光臨龍龍城堡，走之前記得把零用錢留下來！',
          '哎呀呀踩這麼準，你是不是偷偷想當龍龍的小粉絲啊？'
        ],
        jail: ['嗚嗚我只是不小心噴了一點小火花，放龍龍出去啦！', '這裡好小喔，龍龍的翅膀都展不開了！'],
        stockGain: ['耶！龍龍買的股票像我一樣飛上天啦！'],
        cardUse: ['看招！小藍龍的超級火焰卡牌！'],
        turnAround: ['嗷嗚～前面好像怪怪的，我換個方向走！', '小藍龍空中大迴轉！這回合我換個方向走！']
      }
    },
    {
      id: 'lanke',
      name: '藍可',
      title: '暴衝萌犬・聯名',
      emoji: '🐶',
      color: '#f59e0b',
      secondaryColor: '#d97706',
      isCrossover: true,
      crossoverGame: 'LittleBlueDragon',
      sprites: {
        front: 'assets/lbd/char_dog_front.png',
        side: 'assets/lbd/char_dog_side.png',
        back: 'assets/lbd/char_dog_back.png'
      },
      skillName: '超級衝刺',
      skillDesc: '移動免疫路障阻擋、每回合可切換 +1 步暴衝加速，購買空地再享 92 折優惠！',
      startingCashBonus: 0,
      immuneRoadblock: true,
      stepAdjustSkill: true,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 0.92,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      voice: { gender: 'male', style: 'male_energetic', pitch: 1.28, rate: 1.26, cue: 'dogBark', label: '元氣熱血衝鋒嗓' },
      avatar: 'assets/lbd/char_dog_front.png',
      catchphrase: '汪汪！藍可全速衝刺，誰都追不上我的腳步！',
      lines: {
        roll: ['汪汪！藍可熱身完畢，超級衝刺出發！', '看我跑得跟飛一樣快，骰子衝啊！', '鈴鐺叮噹響，藍可要拿第一名！'],
        buy: ['這塊地好適合跑跑跳跳，藍可 92 折買下！', '汪！先在這裡埋一根黃金骨頭做記號！'],
        upgrade: ['蓋成超豪華狗狗樂園，大家快來玩！', '藍可大廈完工，超有活力！'],
        payRent: ['嗚汪…跑太快煞不住，不小心踩到別人家了！', '好貴喔！我的罐罐基金縮水了！'],
        collectRent: [
          '汪哈哈！抓到你闖進藍可的地盤了，快交出罐罐費！',
          '叫你走路看前面嘛～乖乖付過路費，藍可才不咬你喔！',
          '汪汪！這塊地早就被藍可做記號啦，謝謝老闆大方斗內！',
          '嘿嘿跑不掉了吧！今晚藍可要加餐吃三隻大雞腿！'
        ],
        jail: ['嗚～人家只是跑太快超速了啦，別關藍可！', '汪汪，我想出去散步啦！'],
        stockGain: ['耶！藍可嗅覺超靈，一買股票就大漲！'],
        cardUse: ['超級衝刺撞飛障礙！接我這張卡！'],
        turnAround: ['汪汪！前面太危險了，我換個方向走！', '急煞神龍擺尾！藍可換個方向衝囉！']
      }
    },
    {
      id: 'xiaoying',
      name: '小英',
      title: '展翅神抓手・聯名',
      emoji: '🦅',
      color: '#06b6d4',
      secondaryColor: '#0e7490',
      isCrossover: true,
      crossoverGame: 'LittleBlueDragon',
      sprites: {
        front: 'assets/lbd/char_bird_front.png',
        side: 'assets/lbd/char_bird_side.png',
        back: 'assets/lbd/char_bird_back.png'
      },
      skillName: '飛天抓取',
      skillDesc: '開局直接附贈「妙手空空搶奪卡」一張，每 4 回合再免費補卡，收取過路費 +10%！',
      startingCashBonus: 0,
      startingCardId: 'snatch_card',
      freeCardEveryNRounds: 4,
      passGoBonus: 0,
      rentCollectMultiplier: 1.10,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_bright', pitch: 1.42, rate: 1.18, cue: 'birdChirp', label: '清脆俏皮高音嗓' },
      avatar: 'assets/lbd/char_bird_front.png',
      catchphrase: '啾啾～展翅高飛！對手的好卡我全抓走啦！',
      lines: {
        roll: ['啾啾！小英展開翅膀，從高空鎖定好地段！', '順風起飛囉，這把一定大吉！', '飛高高看全台，目標鎖定！'],
        buy: ['從天上看下來這塊地視野最棒，買下來！', '啾！這裡就是小英的全新天空基地！'],
        upgrade: ['越蓋越高，直接蓋成天空展望台！', '升級完成，全台灣風景盡收眼底！'],
        payRent: ['哎呀！不小心迫降在別人的地盤了！', '啾嗚…羽毛都被拔掉幾根了啦！'],
        collectRent: [
          '啾哈哈！從天上就看到你要踩進來了，過路費再多收 10% 喔！',
          '飛這麼高還想逃？小英天空站不收白票，錢拿來吧！',
          '哎呀降落技術不太好喔～謝謝贊助小英的飛行點心費！',
          '啾啾～踩到我的鳥巢可是很貴的，下次記得繞路飛喔！'
        ],
        jail: ['喂！小鳥不能關在籠子裡啦，快放我飛！', '這窗戶太小了，小英飛不出去啦！'],
        stockGain: ['展翅高飛！這檔股票直接衝上雲霄！'],
        cardUse: ['小英飛天抓！看我從空中神救援！'],
        turnAround: ['啾啾～這條路不划算，我換個方向飛！', '高空大迴轉！小英換個方向走囉！']
      }
    },

    // ==================== TAIWAN SIGNATURE KAWAII CHARACTERS ====================
    {
      id: 'aming',
      name: '工程師阿明',
      title: '竹科肝帝',
      emoji: '💻',
      color: '#38bdf8',
      secondaryColor: '#0284c7',
      skillName: '分紅入帳',
      skillDesc: '每次經過起點額外獲得 $3,000 分紅，購買科技股免手續費！',
      startingCashBonus: 0,
      passGoBonus: 3000,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      techStockFreeFee: true,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'male', style: 'male_young', pitch: 0.92, rate: 1.20, cue: 'techBeep', label: '理性竹科快語速' },
      avatar: makeAvatarSvg(
        '#38bdf8', '#1d4ed8', '#ffe1c6', '#1e293b',
        '<rect x="30" y="45" width="16" height="12" rx="4" fill="rgba(186,230,253,0.3)" stroke="#0f172a" stroke-width="2.4"/><rect x="54" y="45" width="16" height="12" rx="4" fill="rgba(186,230,253,0.3)" stroke="#0f172a" stroke-width="2.4"/><line x1="46" y1="51" x2="54" y2="51" stroke="#0f172a" stroke-width="2.4"/>',
        kawaiiEyes('#38bdf8', '#9a3412')
      ),
      catchphrase: '年薪三百萬只是基本，肝還在就能買房！',
      lines: {
        roll: ['寫 Code 都沒這麼緊張，骰子別出 Bug 啊！', '這把跟上線部署一樣穩！', '竹科人的尊嚴，給我大點數！'],
        buy: ['這塊地我有內線，馬上拉進需求單買下來！', '青安貸款給它催下去，買！', '買地比寫單元測試爽多了！'],
        upgrade: ['直接重構升級！從透天變摩天大樓！', '效能優化完成，租金翻倍！'],
        payRent: ['哇咧，這租金比竹北房價還盤！', '我的加班費就這樣沒了…芭比Q了！', '緊急 Hotfix！錢包大失血！'],
        collectRent: [
          '哈哈這不是 Bug，是你的錢包 Feature！乖乖抖內吧！',
          '這筆過路費我先幫你寫進資料庫，想賴帳會 404 喔！',
          '看你踩這麼準，是不是偷偷幫我做壓力測試啊？謝謝贊助！',
          '乖乖付錢，這就是竹科工程師的財富護城河！'
        ],
        jail: ['我只是想早點下班，怎麼被抓進土城了？', '救命啊，這裡沒有 Wi-Fi 怎麼 On-Call！'],
        stockGain: ['護國神山帶我飛！明天就提離職！', '這波拉回就是買點，穩啦！'],
        cardUse: ['吃我一記緊急 Hotfix 卡牌！', '系統升級，準備接招吧！'],
        turnAround: ['前面有 Bug！Roll back，我換個方向走！', '重新計算最佳路徑，這回合我倒著走！']
      }
    },
    {
      id: 'meifeng',
      name: '包租婆美鳳姐',
      title: '東區收租王',
      emoji: '👑',
      color: '#f43f5e',
      secondaryColor: '#be123c',
      skillName: '收租狠角色',
      skillDesc: '向對手收取的過路費全面 +15%，升級房屋享 9 折優惠！',
      startingCashBonus: 0,
      passGoBonus: 0,
      rentCollectMultiplier: 1.15,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 0.9,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_mature', pitch: 0.86, rate: 1.16, cue: 'bossRing', label: '霸氣低嗓大姐頭' },
      avatar: makeAvatarSvg(
        '#fb7185', '#9f1239', '#ffe8d4', '#4a1d1d',
        '<circle cx="25" cy="34" r="8" fill="#f472b6" stroke="#fff" stroke-width="2"/><circle cx="75" cy="34" r="8" fill="#f472b6" stroke="#fff" stroke-width="2"/><circle cx="50" cy="23" r="8" fill="#f472b6" stroke="#fff" stroke-width="2"/>',
        kawaiiEyes('#f43f5e', '#e11d48')
      ),
      catchphrase: '水電一度六塊，房租不准遲繳喔！',
      lines: {
        roll: ['快點快點，我趕著去收房租！', '老娘今天手氣旺得很！', '看我怎麼把整條街買下來！'],
        buy: ['這間隔成六間套房，穩賺不賠！', '位置這麼好，老娘直接現金全款！', '以後這條街都姓美鳳！'],
        upgrade: ['加蓋頂樓再裝潢，租金直接翻倍！', '豪華套房完工，準備收割！'],
        payRent: ['哎唷喂，你這房子收這麼貴合理嗎？', '哼！算你狠，下回合我連本帶利討回來！'],
        collectRent: [
          '哎唷～來得正好！房租加水電管理費，今天一律不打折喔！',
          '少在那邊裝窮啦，水電一度六塊不二價，快點掏錢！',
          '哈哈哈看你往哪逃！整條街都是老娘的，慢慢走嘿！',
          '謝謝光臨喔～下次再踩進來記得先去領現金！'
        ],
        jail: ['搞什麼！違建還沒拆怎麼先抓我？', '警察大人，我認識你們分局長喔！'],
        stockGain: ['收租兼炒股，姐妹們下午茶我請客！'],
        cardUse: ['敬酒不吃吃罰酒，吃我這張卡！'],
        turnAround: ['哎唷前面太貴啦，阿姨我換個方向走！', '聰明人要懂得轉彎，我換個方向逛街！']
      }
    },
    {
      id: 'ahao',
      name: '夜市王阿豪',
      title: '鹽酥雞霸主',
      emoji: '🍗',
      color: '#f59e0b',
      secondaryColor: '#b45309',
      skillName: '現金為王',
      skillDesc: '開局現金額外多 $5,000，每回合開始固定進帳 $500 夜市攤位收入！',
      startingCashBonus: 5000,
      turnIncomeBonus: 500,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'male', style: 'male_deep', pitch: 0.80, rate: 1.12, cue: 'marketGong', label: '豪邁台味叫賣哥' },
      avatar: makeAvatarSvg(
        '#fbbf24', '#b45309', '#f7cba5', '#27272a',
        '<rect x="23" y="33" width="54" height="9" rx="4.5" fill="#ef4444"/><circle cx="72" cy="37.5" r="4.5" fill="#fef08a"/>',
        kawaiiEyes('#f59e0b', '#9a3412')
      ),
      catchphrase: '老闆九層塔多一點，蒜頭加爆！',
      lines: {
        roll: ['開攤啦！今天一定要大賣！', '骰子給力點，跟我的炸雞一樣酥！', '夜市精神，衝就對了！'],
        buy: ['這裡人潮這麼多，開鹽酥雞分店一定爆！', '現金直接拍桌上，這攤位我包了！'],
        upgrade: ['升級旗艦店，內用冷氣吹到爽！', '排隊排到巷口，生意好到爆表！'],
        payRent: ['哇塞！這租金夠我炸五百份雞排了！', '太坑了吧！以後不給你多加九層塔了！'],
        collectRent: [
          '來喔來喔！踩進來就要消費，這筆過路費比雞排還香啦！',
          '哈哈這麼愛逛我的夜市喔？不買兩份鹽酥雞不准走！',
          '拍謝吼，這裡沒有試吃只有收費，謝謝老闆惠顧！',
          '看你臉都綠了，來啦多送你兩片九層塔壓壓驚！'
        ],
        jail: ['我只是沒開發票，不用關土城吧！', '警察大哥，請你吃宵夜放我出去啦！'],
        stockGain: ['賣雞排不如買股票？沒有啦兩個都賺！'],
        cardUse: ['免費招待你一份特辣套餐，接招！'],
        turnAround: ['前面人太多了，我換個方向走卡緊！', '夜市走回頭路更香！我換個方向走！']
      }
    },
    {
      id: 'xiaomei',
      name: '流量網紅小美',
      title: '百萬團購主',
      emoji: '📱',
      color: '#ec4899',
      secondaryColor: '#9d174d',
      skillName: '流量變現',
      skillDesc: '踩到機會/命運格有 60% 機率額外獲得 $2,000 業配費，開局多拿 1 張道具卡！',
      startingCashBonus: 0,
      extraStartingCards: 1,
      eventBonusChance: 0.6,
      eventBonusAmount: 2000,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_bright', pitch: 1.32, rate: 1.28, cue: 'popSparkle', label: '超嗨機關槍直播嗓' },
      avatar: makeAvatarSvg(
        '#f472b6', '#9d174d', '#ffebe0', '#7c2d12',
        '<ellipse cx="38" cy="24" rx="10" ry="6" fill="#fbcfe8" stroke="#ec4899" stroke-width="1.5"/><ellipse cx="62" cy="24" rx="10" ry="6" fill="#fbcfe8" stroke="#ec4899" stroke-width="1.5"/><circle cx="50" cy="24" r="5" fill="#fde047"/>',
        kawaiiEyes('#ec4899', '#db2777')
      ),
      catchphrase: '家人們誰懂啊～這塊地我直接包下！',
      lines: {
        roll: ['家人們幫我刷一排愛心，我要擲骰子囉！', '流量密碼啟動，給我好位置！'],
        buy: ['這個點拍照超好看！直接買下來當攝影棚！', '限時開團，這塊地我先收編啦！'],
        upgrade: ['網美打卡新地標完工，IG 刷起來！', '超美的啦～直接蓋成夢幻城堡！'],
        payRent: ['我真的會謝！這過路費可以不要這麼貴嗎？', '家人們救救我，有人欺負小美啦！'],
        collectRent: [
          '哈囉家人們快來看！有人主動跑來當小美的乾爹啦！',
          '這波過路費直接流量變現，記得順便按讚訂閱喔啾咪！',
          '哎呀不小心踩到我的網美打卡點吼？拍照費先結一下！',
          '太感謝贊助啦～等一下幫你在直播間喊一聲大盤子！'
        ],
        jail: ['我沒翻車啦！這只是監獄體驗 Vlog！', '經紀人快來保我，晚上還有直播耶！'],
        stockGain: ['股市財富自由！明天拍一支開箱跑車片！'],
        cardUse: ['黑粉退散！看我這波神操作！'],
        turnAround: ['家人們！這段路不拍了，我換個方向走！', '鏡頭轉過來！小美華麗轉身換個方向走！']
      }
    },
    {
      id: 'chendong',
      name: '傳產陳董',
      title: '土地公本尊',
      emoji: '🎩',
      color: '#a855f7',
      secondaryColor: '#6b21a8',
      skillName: '政商關係',
      skillDesc: '購買空地享 88 折優惠，進監獄只需關 1 回合且保釋金半價！',
      startingCashBonus: 0,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 0.88,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: 1,
      bailDiscount: 0.5,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'male', style: 'male_deep', pitch: 0.66, rate: 0.82, cue: 'tycoonBass', label: '低沉慢條斯理老董嗓' },
      avatar: makeAvatarSvg(
        '#c084fc', '#581c87', '#fad5b4', '#94a3b8',
        '<rect x="28" y="16" width="44" height="15" rx="4" fill="#3b0764"/><rect x="20" y="29" width="60" height="6" rx="3" fill="#581c87" stroke="#facc15" stroke-width="1.5"/>',
        kawaiiEyes('#a855f7', '#475569')
      ),
      catchphrase: '少年仔，這塊地我早就看中了，泡茶談啦！',
      lines: {
        roll: ['免緊張，做生意看的是長遠眼光！', '來，喝口高山茶再擲骰子！'],
        buy: ['這塊地有捷運題材，88 折入手剛剛好！', '少年仔，這筆交易陳董包了！'],
        upgrade: ['蓋成商辦總部，氣派！', '都更容積拉滿，這才是企業家格局！'],
        payRent: ['小錢啦，就當作投資年輕人！', '喔？不錯喔，這地段經營得有聲有色！'],
        collectRent: [
          '哈哈哈少年仔腳步要穩啊，怎麼專往陳董這塊寶地踩？',
          '來來來喝口高山茶壓壓驚，過路費我就不客氣收下囉！',
          '薑還是老的辣！這點學費就當作跟陳董上商場第一課吧！',
          '哎呀別心痛啦，錢再賺就有，地可是陳董的！'
        ],
        jail: ['沒事沒事，進去泡個茶打通電話就出來了！', '一點小誤會，明天就能交保！'],
        stockGain: ['主力拉抬就是這麼樸實無華！'],
        cardUse: ['商場如戰場，少年仔多學著點！'],
        turnAround: ['識時務者為俊傑，董座我換個方向走！', '逆向操作才是大老闆的眼光，換方向走！']
      }
    },
    {
      id: 'azhai',
      name: '少年股神阿宅',
      title: '當沖歐印王',
      emoji: '📈',
      color: '#10b981',
      secondaryColor: '#047857',
      skillName: '隔日沖之神',
      skillDesc: '賣出獲利股票時額外獲得 +15% 紅利，開局直接贈送「內線消息卡」一張！',
      startingCashBonus: 0,
      startingCardId: 'insider_up',
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.15,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'male', style: 'male_young', pitch: 1.14, rate: 1.32, cue: 'tickerUp', label: '亢奮極速當沖播報' },
      avatar: makeAvatarSvg(
        '#34d399', '#065f46', '#ffebd2', '#18181b',
        '<path d="M22 46 Q50 18 78 46" stroke="#10b981" stroke-width="5.5" fill="none" stroke-linecap="round"/><circle cx="22" cy="52" r="7" fill="#0f172a" stroke="#34d399" stroke-width="2"/><circle cx="78" cy="52" r="7" fill="#0f172a" stroke="#34d399" stroke-width="2"/>',
        kawaiiEyes('#10b981', '#065f46')
      ),
      catchphrase: '歐印台積電！一張不賣，奇蹟自來！',
      lines: {
        roll: ['九點開盤啦！這把直接開高走高！', '別怕！別人恐懼我貪婪！'],
        buy: ['這塊地本益比超低，直接抄底買進！', '逢低布局，等它翻倍噴出！'],
        upgrade: ['加碼攤平？不，這是順勢加碼！', '基本面太強了，蓋好蓋滿！'],
        payRent: ['哇！違約交割啦！要睡公園了！', '綠光罩頂…這波被套牢在山頂！'],
        collectRent: [
          '哈哈哈恭喜你精準追高套牢在我家門口！收割時間到！',
          '這波過路費直接亮燈漲停，謝謝你熱心幫我抬轎！',
          '韭菜熟了就要割，來吧，這筆交割款不能違約喔！',
          '看你踩得這麼果斷，根本是天選大戶的提款機嘛！'
        ],
        jail: ['我真的沒有內線交易啊，法官聽我解釋！', '這裡看得到 K 線圖嗎？我要盯盤啊！'],
        stockGain: ['噴射起飛！水手們上船啦！', '一張不賣奇蹟自來，直接財務自由！'],
        cardUse: ['主力出貨啦！接住這根大黑棒！'],
        turnAround: ['趨勢反轉啦！立刻停損，我換個方向走！', '空頭反手做多！這回合我換個方向走！']
      }
    },
    {
      id: 'ama',
      name: '媽祖代言人阿嬤',
      title: '有拜有保庇',
      emoji: '🙏',
      color: '#ef4444',
      secondaryColor: '#991b1b',
      skillName: '有拜有保庇',
      skillDesc: '遭遇罰款或負面命運時損失減半，每 4 回合隨機獲贈一張道具卡！',
      startingCashBonus: 0,
      negativeEventHalf: true,
      freeCardEveryNRounds: 4,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_elder', pitch: 0.76, rate: 0.80, cue: 'templeBell', label: '慈祥慢悠悠阿嬤嗓' },
      avatar: makeAvatarSvg(
        '#f87171', '#991b1b', '#ffe4cf', '#e2e8f0',
        '<circle cx="50" cy="22" r="10" fill="#f1f5f9" stroke="#94a3b8" stroke-width="2"/><line x1="36" y1="26" x2="64" y2="18" stroke="#10b981" stroke-width="3" stroke-linecap="round"/><circle cx="64" cy="18" r="3.5" fill="#34d399"/>',
        kawaiiEyes('#ef4444', '#b45309')
      ),
      catchphrase: '阿嬤覺得你錢帶太少了，來拿去花！',
      lines: {
        roll: ['媽祖婆保庇喔，擲一個好聖筊！', '乖孫啊，看阿嬤表演喔！'],
        buy: ['這塊地風水真好，阿嬤買起來留給孫子！', '有土斯有財，買下來就對了！'],
        upgrade: ['蓋大間一點，過年全家才住得下！', '阿嬤把厝起得漂漂亮亮！'],
        payRent: ['哎唷，年輕人現在收費都這麼貴喔！', '沒關係啦，阿嬤還帶很多私房錢！'],
        collectRent: [
          '哎唷乖孫你終於來看阿嬤啦～過路費先放桌上，阿嬤切水果給你吃！',
          '阿嬤早就擲筊算到你會踩進來啦，有拜有保庇，錢拿來嘿！',
          '少年仔走路這麼急，是不是趕著來給阿嬤包紅包啊？',
          '哈哈別哭啦，錢給阿嬤幫你存起來，才不會被你亂花掉！'
        ],
        jail: ['哎唷，阿嬤只是走錯路，別關這麼久啦！'],
        stockGain: ['阿嬤買的定存股又賺錢啦！'],
        cardUse: ['媽祖婆託夢叫我用這張卡的喔！'],
        turnAround: ['哎唷前面過路費太貴，阿嬤換個方向走！', '慢慢走不趕時間，阿嬤回頭換個方向散步！']
      }
    },
    {
      id: 'akai',
      name: '外送特攻阿凱',
      title: '全速熊貓俠',
      emoji: '🛵',
      color: '#06b6d4',
      secondaryColor: '#0e7490',
      skillName: '使命必達',
      skillDesc: '移動免疫路障卡阻擋，且每回合擲骰額外享有 +1 步加速選項（點擊技能按鈕切換）！',
      startingCashBonus: 0,
      immuneRoadblock: true,
      stepAdjustSkill: true,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      voice: { gender: 'male', style: 'male_energetic', pitch: 1.06, rate: 1.26, cue: 'scooterHorn', label: '爽朗急躁外送少年' },
      avatar: makeAvatarSvg(
        '#22d3ee', '#155e75', '#fad4b4', '#1e293b',
        '<path d="M22 48 C22 18, 78 18, 78 48 Z" fill="#06b6d4" stroke="#ffffff" stroke-width="2.5"/><rect x="29" y="36" width="42" height="13" rx="6" fill="#0f172a" stroke="#facc15" stroke-width="1.8"/><ellipse cx="42" cy="40" rx="7" ry="2.2" fill="#7dd3fc" opacity="0.6"/>',
        kawaiiEyes('#06b6d4', '#9a3412')
      ),
      catchphrase: '您的地契已送達，記得給五星好評喔！',
      lines: {
        roll: ['外送單來囉！催油門全速前進！', '使命必達，準時送達下一格！'],
        buy: ['跑單跑這麼久，終於自己買房啦！', '這個巷子我熟，直接買下來！'],
        upgrade: ['外送免運升級成豪宅！', '五星好評蓋大樓！'],
        payRent: ['跑十單都不夠付這筆過路費啊！', '被棄單都沒這麼心痛！'],
        collectRent: [
          '叮咚！您的高額過路費帳單已送達，麻煩現金結帳喔！',
          '哈哈跑得再快還是被我攔截了吧！外送費加小費謝謝老闆！',
          '踩進我的地盤還想給負評？不行喔，先付款再按五星好評！',
          '哇這單超肥！跑完你這一單我今天直接提早收工啦！'
        ],
        jail: ['我沒有紅燈右轉啦！警察大人通融一下！'],
        stockGain: ['跑外送順便滑手機賺便當錢！'],
        cardUse: ['特快專送！這張卡送你不用謝！'],
        turnAround: ['導航重新規劃！外送特快車換個方向衝！', '前面塞車啦，我立刻迴轉換個方向走！']
      }
    },
    {
      id: 'linlawyer',
      name: '金牌林律師',
      title: '條文魔人',
      emoji: '⚖️',
      color: '#6366f1',
      secondaryColor: '#3730a3',
      skillName: '法律漏洞',
      skillDesc: '完全免繳國稅局稅金，且開局直接獲得「檢舉達人卡」一張！',
      startingCashBonus: 0,
      startingCardId: 'report_jail',
      taxExempt: true,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 1.0,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_warm', pitch: 0.95, rate: 1.04, cue: 'gavelTap', label: '冷靜字正腔圓御姐' },
      avatar: makeAvatarSvg(
        '#818cf8', '#312e81', '#ffe7d4', '#1e1b4b',
        '<rect x="31" y="46" width="15" height="10" rx="3" fill="none" stroke="#facc15" stroke-width="2"/><rect x="54" y="46" width="15" height="10" rx="3" fill="none" stroke="#facc15" stroke-width="2"/><line x1="46" y1="51" x2="54" y2="51" stroke="#facc15" stroke-width="2"/>',
        kawaiiEyes('#6366f1', '#be123c')
      ),
      catchphrase: '這已經構成不當得利了，我們法院見！',
      lines: {
        roll: ['依法行政，開始我的回合！', '所有風險都已在合約評估內！'],
        buy: ['產權清楚無瑕疵，正式簽約過戶！', '合情合理合法，這塊地歸我了！'],
        upgrade: ['建照使照全齊全，立刻動工升級！'],
        payRent: ['這收費標準顯失公平！我保留法律追訴權！', '好，先付錢，回頭發存證信函給你！'],
        collectRent: [
          '依據本遊戲過路費條款，請立即全額給付，不得異議！',
          '別想討價還價喔，再拖延下去我可是要加收滯納金的！',
          '哎呀踩進我的管轄區了，這筆就當作林律師的諮詢費吧！',
          '感謝守法好公民準時繳款，下次歡迎再來受教！'
        ],
        jail: ['抗議！程序正義有瑕疵，我要聲請提審！'],
        stockGain: ['完全合法合規的資本利得！'],
        cardUse: ['存證信函已寄出，請簽收！'],
        turnAround: ['經審慎風險評估，本人決定換個方向走！', '策略性撤退！本律師換個方向前進！']
      }
    },
    {
      id: 'jenny',
      name: '手搖飲珍妮',
      title: '全糖千金',
      emoji: '🧋',
      color: '#eab308',
      secondaryColor: '#a16207',
      skillName: '微糖微冰',
      skillDesc: '踩到對手土地支付過路費減少 15%，經過或踩到自己地產獲得 $800 加盟金！',
      startingCashBonus: 0,
      ownTileBonus: 800,
      passGoBonus: 0,
      rentCollectMultiplier: 1.0,
      rentPayMultiplier: 0.85,
      buyLandDiscount: 1.0,
      upgradeDiscount: 1.0,
      stockProfitBonus: 0.0,
      jailTurnsOverride: null,
      taxExempt: false,
      stepAdjustSkill: false,
      voice: { gender: 'female', style: 'female_bright', pitch: 1.24, rate: 0.98, cue: 'bobaShake', label: '甜滋滋撒嬌千金嗓' },
      avatar: makeAvatarSvg(
        '#facc15', '#a16207', '#ffebd8', '#92400e',
        '<path d="M36 28 L42 18 L50 25 L58 18 L64 28 Z" fill="#fef08a" stroke="#d97706" stroke-width="1.5"/><circle cx="50" cy="24" r="3" fill="#ec4899"/>',
        kawaiiEyes('#eab308', '#db2777')
      ),
      catchphrase: '人生可以苦，但手搖飲一定要全糖！',
      lines: {
        roll: ['先喝一口珍奶再擲骰子，好運滿滿！', '全糖少冰出發囉！'],
        buy: ['這轉角超適合開飲料旗艦店，買！', '台灣人不能沒有手搖飲，這塊地我要了！'],
        upgrade: ['升級成文青茶飲概念店，一杯賣一百五！'],
        payRent: ['好險我有微糖折扣，少痛一點點！', '哇～這租金可以買兩百杯珍奶了！'],
        collectRent: [
          '哇謝謝光臨珍妮旗艦店！這筆過路費夠我多開三家分店了呢！',
          '看你荷包縮水的樣子好可憐喔～好啦加珍珠算你免費！',
          '嘿嘿沒事別亂逛名店街嘛，進來消費可是很甜很貴的喔！',
          '加盟金輕鬆入袋！下次記得多帶一點現金再來找我玩！'
        ],
        jail: ['救命啊，關在裡面喝不到手搖飲我會枯萎啦！'],
        stockGain: ['奶茶股概念發威，請全場喝飲料！'],
        cardUse: ['送你一杯無糖去冰的冷酷卡牌！'],
        turnAround: ['人家不想走這邊啦，我要換個方向走！', '去買珍奶要往回走喔，換個方向出發！']
      }
    }
  ];

  window.TCRich.CHARACTERS = CHARACTERS;
  window.TCRich.getCharacterById = function (id) {
    return CHARACTERS.find(function (c) { return c.id === id; }) || CHARACTERS[0];
  };
})();
