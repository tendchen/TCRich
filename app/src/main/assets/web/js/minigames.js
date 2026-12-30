window.TCRich = window.TCRich || {};

(function () {
  const A = window.TCRich.Audio;

  /**
   * Launches one of 3 authentic Taiwanese Night Market Mini-Games inside a modal
   * to earn Points (點數) for buying Scooters, Cars, and Action Cards!
   */
  function launchMiniGame(containerEl, tileName, onFinishPoints) {
    const games = ['balloons', 'goldrain', 'shibala'];
    const picked = games[Math.floor(Math.random() * games.length)];

    if (picked === 'balloons') {
      runBalloonPopGame(containerEl, tileName, onFinishPoints);
    } else if (picked === 'goldrain') {
      runGoldRainGame(containerEl, tileName, onFinishPoints);
    } else {
      runShibalaDiceGame(containerEl, tileName, onFinishPoints);
    }
  }

  // ==================== MINI-GAME 1: 夜市射氣球 (10 秒點擊射破氣球賺點數) ====================
  function runBalloonPopGame(containerEl, tileName, onFinish) {
    let score = 0;
    let timeLeft = 10;
    let ended = false;
    let spawnInterval = null;
    let timerInterval = null;

    containerEl.innerHTML = `
      <div class="modal-header">
        <h3>🎈 夜市射氣球（${tileName || '遊樂場'}）</h3>
        <span style="color:#facc15;font-weight:800;">⏱️ <span id="mgTimer">10</span>s ｜ 💎 <span id="mgScore">0</span> 點</span>
      </div>
      <div style="font-size:12px;color:#cbd5e1;margin-bottom:8px;">
        快速點擊飄升的氣球！🎈紅藍氣球 +5點｜🌟金色氣球 +12點｜💣炸彈氣球 -8點（別點！）
      </div>
      <div id="mgArena" style="position:relative;width:100%;height:280px;background:radial-gradient(circle at 50% 20%,#31105e,#0f172a);border:2px solid #f472b6;border-radius:14px;overflow:hidden;touch-action:manipulation;"></div>
    `;

    const arena = containerEl.querySelector('#mgArena');
    const scoreEl = containerEl.querySelector('#mgScore');
    const timerEl = containerEl.querySelector('#mgTimer');

    function spawnBalloon() {
      if (ended) return;
      const roll = Math.random();
      const isBomb = roll < 0.18;
      const isGold = !isBomb && roll < 0.38;
      const pts = isBomb ? -8 : (isGold ? 12 : 5);
      const icon = isBomb ? '💣' : (isGold ? '🌟' : (Math.random() < 0.5 ? '🎈' : '🩷'));
      const el = document.createElement('button');
      el.textContent = icon;
      el.style.cssText =
        'position:absolute;bottom:-54px;border:none;background:transparent;font-size:' + (isGold ? '40px' : '36px') +
        ';cursor:pointer;padding:6px;transition:transform 0.1s;user-select:none;left:' + (6 + Math.random() * 80) + '%;';

      const duration = 2200 + Math.random() * 1300;
      const startTime = performance.now();

      function tick(now) {
        if (ended || !el.parentNode) return;
        const p = (now - startTime) / duration;
        if (p >= 1) {
          el.remove();
          return;
        }
        el.style.bottom = (-54 + p * 355) + 'px';
        requestAnimationFrame(tick);
      }

      el.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        if (ended) return;
        score = Math.max(0, score + pts);
        scoreEl.textContent = score;
        A.play(isBomb ? 'bomb' : 'pop');
        A.vibrate(20);
        el.textContent = isBomb ? '💥-8' : ('+' + pts);
        el.style.fontSize = '18px';
        el.style.color = isBomb ? '#ef4444' : '#facc15';
        el.style.fontWeight = '900';
        el.style.pointerEvents = 'none';
        setTimeout(function () { el.remove(); }, 220);
      });

      arena.appendChild(el);
      requestAnimationFrame(tick);
    }

    spawnInterval = setInterval(spawnBalloon, 420);
    spawnBalloon(); spawnBalloon();

    timerInterval = setInterval(function () {
      timeLeft -= 1;
      timerEl.textContent = timeLeft;
      if (timeLeft <= 0) {
        ended = true;
        clearInterval(spawnInterval);
        clearInterval(timerInterval);
        const finalPts = Math.max(15, Math.min(70, score));
        showMiniGameResult(containerEl, '🎈 射氣球挑戰完成！', finalPts, onFinish);
      }
    }, 1000);
  }

  // ==================== MINI-GAME 2: 財神天降金元寶 (10 秒狂點接財神紅包) ====================
  function runGoldRainGame(containerEl, tileName, onFinish) {
    let score = 0;
    let timeLeft = 10;
    let ended = false;
    let spawnInterval = null;
    let timerInterval = null;

    containerEl.innerHTML = `
      <div class="modal-header">
        <h3>🧧 財神天降點數雨（${tileName || '遊樂場'}）</h3>
        <span style="color:#facc15;font-weight:800;">⏱️ <span id="mgTimer">10</span>s ｜ 💎 <span id="mgScore">0</span> 點</span>
      </div>
      <div style="font-size:12px;color:#cbd5e1;margin-bottom:8px;">
        快手點擊掉落的寶物！🧧紅包 +6點｜💎鑽石 +12點｜🧋珍奶 +8點｜⚡雷電 -8點！
      </div>
      <div id="mgArena" style="position:relative;width:100%;height:280px;background:radial-gradient(circle at 50% 0%,#78350f,#0f172a);border:2px solid #facc15;border-radius:14px;overflow:hidden;touch-action:manipulation;"></div>
    `;

    const arena = containerEl.querySelector('#mgArena');
    const scoreEl = containerEl.querySelector('#mgScore');
    const timerEl = containerEl.querySelector('#mgTimer');

    function spawnDrop() {
      if (ended) return;
      const r = Math.random();
      let icon = '🧧', pts = 6, bad = false;
      if (r < 0.18) { icon = '⚡'; pts = -8; bad = true; }
      else if (r < 0.36) { icon = '💎'; pts = 12; }
      else if (r < 0.62) { icon = '🧋'; pts = 8; }

      const el = document.createElement('button');
      el.textContent = icon;
      el.style.cssText =
        'position:absolute;top:-48px;border:none;background:transparent;font-size:36px;cursor:pointer;padding:6px;user-select:none;left:' + (6 + Math.random() * 80) + '%;';
      const duration = 1900 + Math.random() * 1100;
      const start = performance.now();

      function tick(now) {
        if (ended || !el.parentNode) return;
        const p = (now - start) / duration;
        if (p >= 1) { el.remove(); return; }
        el.style.top = (-48 + p * 340) + 'px';
        requestAnimationFrame(tick);
      }

      el.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        if (ended) return;
        score = Math.max(0, score + pts);
        scoreEl.textContent = score;
        A.play(bad ? 'pay' : 'coin');
        A.vibrate(20);
        el.textContent = bad ? '⚡-8' : ('+' + pts);
        el.style.fontSize = '18px';
        el.style.color = bad ? '#ef4444' : '#4ade80';
        el.style.fontWeight = '900';
        el.style.pointerEvents = 'none';
        setTimeout(function () { el.remove(); }, 220);
      });

      arena.appendChild(el);
      requestAnimationFrame(tick);
    }

    spawnInterval = setInterval(spawnDrop, 380);
    spawnDrop(); spawnDrop();

    timerInterval = setInterval(function () {
      timeLeft -= 1;
      timerEl.textContent = timeLeft;
      if (timeLeft <= 0) {
        ended = true;
        clearInterval(spawnInterval);
        clearInterval(timerInterval);
        const finalPts = Math.max(15, Math.min(70, score));
        showMiniGameResult(containerEl, '🧧 接寶大豐收！', finalPts, onFinish);
      }
    }, 1000);
  }

  // ==================== MINI-GAME 3: 台灣夜市十八啦比大小 (3 回合大對決) ====================
  function runShibalaDiceGame(containerEl, tileName, onFinish) {
    let round = 1;
    let totalPts = 15; // Guaranteed base participation points!

    function renderRound(lastMsg) {
      containerEl.innerHTML = `
        <div class="modal-header">
          <h3>🌭 夜市香腸攤「十八啦」比大小（${tileName || '遊樂場'}）</h3>
          <span style="color:#facc15;font-weight:800;">第 ${round}/3 局 ｜ 累計 💎 ${totalPts} 點</span>
        </div>
        <div style="text-align:center;padding:12px 6px;">
          <div style="font-size:13px;color:#cbd5e1;margin-bottom:12px;">
            跟香腸攤阿伯對決兩顆骰子比大小！每贏一局直接加 <b>+18 點數</b>，平手 +8 點！
          </div>
          <div id="shibalaMsg" style="min-height:48px;font-size:15px;font-weight:800;color:#fde047;margin-bottom:14px;">
            ${lastMsg || '阿伯喊聲：「少年仔，來擲十八啦啦！」'}
          </div>
          <button id="btnRollShibala" class="btn btn-primary" style="font-size:16px;padding:12px 28px;">🎲 喊出「十八啦！」擲骰</button>
        </div>
      `;

      containerEl.querySelector('#btnRollShibala').addEventListener('click', function () {
        A.play('dice');
        const mySum = (1 + Math.floor(Math.random() * 6)) + (1 + Math.floor(Math.random() * 6));
        const bossSum = (1 + Math.floor(Math.random() * 6)) + (1 + Math.floor(Math.random() * 6));
        let msg = '';
        if (mySum > bossSum) {
          totalPts += 18;
          A.play('coin');
          msg = '🔥 你擲出 ' + mySum + ' 點 ＞ 阿伯 ' + bossSum + ' 點！大勝 +18 點！';
        } else if (mySum === bossSum) {
          totalPts += 8;
          A.play('card');
          msg = '🤝 雙方都是 ' + mySum + ' 點平手！阿伯請吃香腸 +8 點！';
        } else {
          A.play('pay');
          msg = '😅 你擲出 ' + mySum + ' 點 ＜ 阿伯 ' + bossSum + ' 點，再接再厲！';
        }

        if (round >= 3) {
          showMiniGameResult(containerEl, '🌭 十八啦三戰結算！', totalPts, onFinish, msg);
        } else {
          round += 1;
          renderRound(msg);
        }
      });
    }
    renderRound();
  }

  function showMiniGameResult(containerEl, title, pts, onFinish, extraMsg) {
    A.play('win');
    containerEl.innerHTML = `
      <div class="modal-header"><h3>${title}</h3></div>
      <div style="text-align:center;padding:16px 8px;">
        <div style="font-size:48px;">🎉💎🎉</div>
        ${extraMsg ? `<div style="font-size:13px;color:#cbd5e1;margin-bottom:8px;">${extraMsg}</div>` : ''}
        <div style="font-size:20px;font-weight:900;color:#facc15;margin:8px 0;">恭喜獲得 +${pts} 點數！</div>
        <div style="font-size:12px;color:#94a3b8;">點數可以用來購買 🛵機車(2骰)、🚗跑車(3骰) 與 🧲搶奪卡等強力道具！</div>
      </div>
      <div class="modal-actions" style="justify-content:center;">
        <button id="btnMgClaim" class="btn btn-primary" style="padding:10px 26px;">💎 領取點數並繼續</button>
      </div>
    `;
    containerEl.querySelector('#btnMgClaim').addEventListener('click', function () {
      onFinish(pts);
    });
  }

  window.TCRich.MiniGames = {
    launch: launchMiniGame
  };
})();
