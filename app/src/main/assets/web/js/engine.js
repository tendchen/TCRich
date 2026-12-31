window.TCRich = window.TCRich || {};

(function () {
  const MAX_CARDS = 8;
  const SIMPLE_CARDS = ['turn_card', 'remote_dice', 'build_card', 'shield', 'bomb', 'snatch_card'];

  const PRESETS = {
    simple: {
      id: 'simple',
      presetName: '🧸 親子輕鬆局 (10-15分)',
      startingCash: 36000,
      startingPoints: 30,
      maxRounds: 20,
      targetNetWorth: 120000,
      inflationStartRound: 999,
      bailCost: 1000,
      taxAmount: 1500
    },
    fast: {
      id: 'fast',
      presetName: '⚡ 極速局 (20-30分)',
      startingCash: 32000,
      startingPoints: 35,
      maxRounds: 25,
      targetNetWorth: 150000,
      inflationStartRound: 8,
      bailCost: 3000,
      taxAmount: 3000
    },
    standard: {
      id: 'standard',
      presetName: '🏆 標準局 (35-50分)',
      startingCash: 36000,
      startingPoints: 30,
      maxRounds: 40,
      targetNetWorth: 240000,
      inflationStartRound: 12,
      bailCost: 3500,
      taxAmount: 3500
    },
    epic: {
      id: 'epic',
      presetName: '👑 霸主局 (50-60分)',
      startingCash: 42000,
      startingPoints: 30,
      maxRounds: 55,
      targetNetWorth: 360000,
      inflationStartRound: 16,
      bailCost: 4000,
      taxAmount: 4000
    }
  };

  function isSimpleMode(state) {
    return !!(state && state.settings && state.settings.simpleMode);
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function randomCardId(simpleOnly) {
    if (simpleOnly) {
      return SIMPLE_CARDS[Math.floor(Math.random() * SIMPLE_CARDS.length)];
    }
    const cards = window.TCRich.CARDS;
    return cards[Math.floor(Math.random() * cards.length)].id;
  }

  function formatMoney(n) {
    const sign = n < 0 ? '-' : '';
    return sign + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  }

  function getJailTileIndex(state) {
    const idx = state.tiles.findIndex(function (t) { return t.type === 'jail'; });
    return idx >= 0 ? idx : 0;
  }

  function getHospitalTileIndex(state) {
    const idx = state.tiles.findIndex(function (t) { return t.type === 'hospital'; });
    return idx >= 0 ? idx : getJailTileIndex(state);
  }

  function getInflationMultiplier(state) {
    if (isSimpleMode(state)) return 1.0;
    const start = state.settings.inflationStartRound || 12;
    if (state.round < start) return 1.0;
    const steps = Math.floor((state.round - start) / 5) + 1;
    return Number((1 + steps * 0.25).toFixed(2));
  }

  function hasColorMonopoly(state, playerIndex, group) {
    if (!group) return false;
    const groupTiles = state.tiles.filter(function (t) {
      return t.type === 'property' && t.group === group;
    });
    if (groupTiles.length === 0) return false;
    return groupTiles.every(function (t) {
      return t.owner === playerIndex && !t.mortgaged;
    });
  }

  const MAX_BUILDING_LEVEL = 5;
  const BUILDING_LEVEL_NAMES = ['空地', '1層平房', '2層別墅', '3層公寓', '4層商辦大樓', '5層黃金摩天大廈'];
  const LEVEL_RENT_MULTS = [1.0, 1.8, 3.0, 4.5, 6.2, 8.5];

  function calcSingleTileBaseRent(tile) {
    if (!tile || tile.type !== 'property' || tile.mortgaged) return 0;
    const lvMult = LEVEL_RENT_MULTS[Math.min(MAX_BUILDING_LEVEL, tile.level || 0)];
    return tile.baseRent * lvMult;
  }

  // Same-Block (group) Cumulative Rent Breakdown (Richman 4 Classic Street/Block Chain!)
  function getRentBreakdown(state, tileIndex, payerPlayer) {
    const tile = state.tiles[tileIndex];
    if (!tile || tile.type !== 'property' || tile.owner === null || tile.mortgaged) {
      return { totalRent: 0, singleRent: 0, chainCount: 0, blockTotalCount: 0, isMonopoly: false, chainTiles: [] };
    }
    const owner = state.players[tile.owner];
    if (!owner || owner.bankrupt) {
      return { totalRent: 0, singleRent: 0, chainCount: 0, blockTotalCount: 0, isMonopoly: false, chainTiles: [] };
    }

    const simple = isSimpleMode(state);
    const blockAll = tile.group
      ? state.tiles.filter(function (t) { return t.type === 'property' && t.group === tile.group; })
      : [tile];
    const chainTiles = (tile.group && !simple)
      ? blockAll.filter(function (t) { return t.owner === tile.owner && !t.mortgaged; })
      : [tile];

    const singleRaw = calcSingleTileBaseRent(tile);
    let accumulatedRaw = 0;
    chainTiles.forEach(function (ct) {
      accumulatedRaw += calcSingleTileBaseRent(ct);
    });

    const isMonopoly = !simple && blockAll.length > 1 && chainTiles.length === blockAll.length;
    let rent = simple ? singleRaw : accumulatedRaw;
    if (isMonopoly) {
      rent *= 1.25;
    }
    rent *= getInflationMultiplier(state);
    const ownerChar = window.TCRich.getCharacterById(owner.charId);
    rent *= (ownerChar.rentCollectMultiplier || 1.0);
    if (payerPlayer) {
      const payerChar = window.TCRich.getCharacterById(payerPlayer.charId);
      rent *= (payerChar.rentPayMultiplier || 1.0);
      if (!simple && payerPlayer.god && payerPlayer.god.id === 'misfortune') {
        rent *= 1.8;
      }
    }
    const finalRent = Math.round(rent);
    return {
      total: finalRent,
      totalRent: finalRent,
      singleRent: Math.round(singleRaw * getInflationMultiplier(state)),
      chainCount: chainTiles.length,
      blockTotalCount: blockAll.length,
      isMonopoly: isMonopoly,
      isFullBlock: isMonopoly,
      chainTiles: chainTiles
    };
  }

  function calcRent(state, tileIndex, payerPlayer) {
    return getRentBreakdown(state, tileIndex, payerPlayer).totalRent;
  }

  // ==================== GRAPH / FORK NAVIGATION HELPERS ====================
  function getDirectionMeta(fromTile, toTile) {
    if (!fromTile || !toTile) return { arrow: '➡️', label: '前進' };
    const dx = toTile.x - fromTile.x;
    const dy = toTile.y - fromTile.y;
    if (Math.abs(dy) > Math.abs(dx)) {
      return dy < 0 ? { arrow: '⬆️', label: '北上' } : { arrow: '⬇️', label: '南下' };
    }
    return dx >= 0 ? { arrow: '➡️', label: '往右' } : { arrow: '⬅️', label: '往左' };
  }

  function getRawNeighbors(state, tileIndex, dir) {
    const total = state.tiles.length;
    const t = state.tiles[tileIndex];
    if (!t) return [];
    const list = dir < 0 ? t.prev : t.next;
    if (Array.isArray(list) && list.length > 0) return list.slice();
    const fallback = dir < 0 ? (tileIndex - 1 + total) % total : (tileIndex + 1) % total;
    return [fallback];
  }

  function getNextTileChoices(state, playerOrIndex, fromPosOverride, dirOverride, lastPosOverride) {
    const p = typeof playerOrIndex === 'number' ? state.players[playerOrIndex] : playerOrIndex;
    if (!state || !state.tiles || state.tiles.length === 0) return [];
    const pos = fromPosOverride != null ? fromPosOverride : (p ? p.pos : 0);
    const dir = dirOverride != null ? dirOverride : ((p && p.dir === -1) ? -1 : 1);
    const lastPos = lastPosOverride !== undefined ? lastPosOverride : (p ? p.lastPos : null);
    const curTile = state.tiles[pos];
    if (!curTile) return [];

    let candidates = getRawNeighbors(state, pos, dir);
    if (candidates.length > 1 && lastPos != null) {
      const filtered = candidates.filter(function (idx) { return idx !== lastPos; });
      if (filtered.length > 0) candidates = filtered;
    }

    return candidates.map(function (nextIdx, i) {
      const nt = state.tiles[nextIdx];
      const dm = getDirectionMeta(curTile, nt);
      const customLabel = (curTile.branchLabels && curTile.branchLabels[nextIdx])
        ? curTile.branchLabels[nextIdx]
        : (nt && nt.isBranch ? (nt.branchLabel || '岔路捷徑') : (i === 0 ? '環線主幹道' : '岔路支線'));

      // Gather 3-tile preview along this branch
      const previewTiles = [];
      let walkCur = nextIdx;
      let walkPrev = pos;
      for (let k = 0; k < 3; k++) {
        const wt = state.tiles[walkCur];
        if (!wt) break;
        previewTiles.push({ index: walkCur, name: wt.name, icon: wt.icon, type: wt.type });
        const nxtList = getRawNeighbors(state, walkCur, dir).filter(function (x) { return x !== walkPrev; });
        if (nxtList.length === 0) break;
        walkPrev = walkCur;
        walkCur = nxtList[0];
      }

      return {
        tileIndex: nextIdx,
        tile: nt,
        isBranch: !!(nt && nt.isBranch),
        label: customLabel,
        dirArrow: dm.arrow,
        dirLabel: dm.label,
        previewTiles: previewTiles
      };
    });
  }

  function aiChooseForkBranch(state, playerIndex, choices) {
    if (!choices || choices.length === 0) return null;
    if (choices.length === 1) return choices[0];
    const p = state.players[playerIndex];
    const scored = choices.map(function (ch) {
      let score = Math.random() * 14; // playful randomness so AI explores branches too
      (ch.previewTiles || []).forEach(function (pt, idx) {
        const t = state.tiles[pt.index];
        if (!t) return;
        const weight = 1 - idx * 0.2;
        if (t.type === 'bank') score += 28 * weight;
        else if (t.type === 'points' || t.type === 'minigame') score += 14 * weight;
        else if (t.type === 'goto_jail' || t.type === 'tax') score -= 24 * weight;
        else if (t.type === 'property') {
          if (t.owner === null && p && p.cash >= t.price) score += 16 * weight;
          else if (t.owner !== null && t.owner !== playerIndex && !t.mortgaged) {
            score -= Math.min(45, calcRent(state, t.index, p) / 140) * weight;
          }
        }
        if (t.landmine) score -= 50 * weight;
      });
      return { choice: ch, score: score };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored[0].choice;
  }

  // ==================== BANK SYSTEM (WEEKLY 5% INTEREST + STOP-ON-BANK LUCKY +5% + DEPOSIT / WITHDRAW) ====================
  const BANK_WEEKLY_INTERVAL = 7;
  const BANK_WEEKLY_RATE = 0.05;
  const BANK_STOP_BONUS_RATE = 0.05;

  function applyWeeklyBankInterest(state) {
    if (!state || !state.players) return null;
    const weekNumber = Math.max(1, Math.floor((state.round - 1) / BANK_WEEKLY_INTERVAL));
    const payouts = [];
    let totalPaid = 0;
    state.players.forEach(function (p) {
      if (!p || p.bankrupt) return;
      const prev = Math.max(0, Math.round(p.bankDeposit || 0));
      if (prev <= 0) return;
      const interest = Math.round(prev * BANK_WEEKLY_RATE);
      if (interest <= 0) return;
      p.bankDeposit = prev + interest;
      totalPaid += interest;
      payouts.push({
        playerIndex: p.index,
        name: p.name,
        emoji: p.emoji,
        interest: interest,
        newDeposit: p.bankDeposit
      });
    });
    if (payouts.length > 0) {
      const detail = payouts.map(function (it) {
        return it.name + ' +' + formatMoney(it.interest);
      }).join('、');
      addLog(state, '🏦 第 ' + weekNumber + ' 週銀行結息（+5%）：' + detail + '！', '#facc15');
    }
    return { weekNumber: weekNumber, payouts: payouts, totalPaid: totalPaid };
  }

  function applyBankStopBonusInterest(state, playerIndex) {
    const p = state.players[playerIndex];
    if (!p || p.bankrupt) return { interest: 0, prevDeposit: 0, newDeposit: 0 };
    const prev = Math.max(0, Math.round(p.bankDeposit || 0));
    const interest = Math.round(prev * BANK_STOP_BONUS_RATE);
    p.bankDeposit = prev + interest;
    if (interest > 0) {
      addLog(
        state,
        '🍀 運氣真好！' + p.name + ' 剛好停在銀行，多領 5% 利息 +' + formatMoney(interest) + '（目前存款 ' + formatMoney(p.bankDeposit) + '）！',
        '#facc15'
      );
    } else {
      addLog(state, '🍀 ' + p.name + ' 剛好停在銀行（快存錢，每週領 5% 利息，停格再多領 5%！）', '#38bdf8');
    }
    return { interest: interest, prevDeposit: prev, newDeposit: p.bankDeposit };
  }

  function applyBankInterest(state, playerIndex) {
    return applyBankStopBonusInterest(state, playerIndex);
  }

  function bankDepositCash(state, playerIndex, amount) {
    const p = state.players[playerIndex];
    if (!p || p.bankrupt) return { ok: false, msg: '玩家無效' };
    const amt = Math.min(Math.max(0, Math.floor(Number(amount) || 0)), Math.max(0, Math.floor(p.cash)));
    if (amt <= 0) return { ok: false, msg: '可存現金不足！' };
    p.cash -= amt;
    p.bankDeposit = Math.round((p.bankDeposit || 0) + amt);
    addLog(state, '🏦 ' + p.name + ' 存入銀行 ' + formatMoney(amt) + '（存款總計 ' + formatMoney(p.bankDeposit) + '）', '#4ade80');
    return { ok: true, amount: amt, cash: p.cash, bankDeposit: p.bankDeposit };
  }

  function bankWithdrawCash(state, playerIndex, amount) {
    const p = state.players[playerIndex];
    if (!p || p.bankrupt) return { ok: false, msg: '玩家無效' };
    const dep = Math.max(0, Math.floor(p.bankDeposit || 0));
    const amt = Math.min(Math.max(0, Math.floor(Number(amount) || 0)), dep);
    if (amt <= 0) return { ok: false, msg: '銀行存款不足！' };
    p.bankDeposit = dep - amt;
    p.cash += amt;
    addLog(state, '🏦 ' + p.name + ' 從銀行提款 ' + formatMoney(amt) + '（剩餘存款 ' + formatMoney(p.bankDeposit) + '）', '#38bdf8');
    return { ok: true, amount: amt, cash: p.cash, bankDeposit: p.bankDeposit };
  }

  function aiHandleBankVisit(state, playerIndex) {
    const p = state.players[playerIndex];
    if (!p || p.bankrupt) return { action: 'none', amount: 0 };
    const dep = Math.round(p.bankDeposit || 0);
    if (p.cash > 18000) {
      const toDeposit = Math.floor((p.cash - 12000) / 1000) * 1000;
      if (toDeposit >= 2000) {
        bankDepositCash(state, playerIndex, toDeposit);
        return { action: 'deposit', amount: toDeposit };
      }
    } else if (p.cash < 6500 && dep >= 1000) {
      const need = Math.min(dep, Math.ceil((11000 - p.cash) / 1000) * 1000);
      if (need > 0) {
        bankWithdrawCash(state, playerIndex, need);
        return { action: 'withdraw', amount: need };
      }
    }
    return { action: 'none', amount: 0 };
  }

  // Lookahead preview of upcoming tiles & exact tolls respecting reverse direction & forks!
  function getUpcomingPathPreview(state, playerIndex, minSteps, maxSteps) {
    const p = state.players[playerIndex];
    if (!p || !state.tiles || state.tiles.length === 0) return [];
    const out = [];
    const freeRentGod = !!(p.god && p.god.id === 'wealth');
    const landlordGod = !!(p.god && p.god.id === 'landlord');
    const ch = window.TCRich.getCharacterById(p.charId);
    const dir = p.dir === -1 ? -1 : 1;

    let walkPos = p.pos;
    let walkLast = p.lastPos;

    for (let s = 1; s <= maxSteps; s++) {
      const choices = getNextTileChoices(state, p, walkPos, dir, walkLast);
      if (choices.length === 0) break;
      const picked = choices[0];
      const idx = picked.tileIndex;
      const t = state.tiles[idx];
      const nextChoices = getNextTileChoices(state, p, idx, dir, walkPos);
      const isForkHere = nextChoices.length > 1;
      walkLast = walkPos;
      walkPos = idx;

      let toll = 0;
      let chainCount = 0;
      let actionHint = '';
      let tollNote = '';
      let risk = 'neutral'; // danger, warn, good, buy, own, neutral

      if (t.type === 'property') {
        if (t.owner === null) {
          const buyCost = Math.round(t.price * (ch.buyLandDiscount || 1.0));
          actionHint = landlordGod ? '🏮免費搶地' : ('買 ' + formatMoney(buyCost));
          risk = 'buy';
        } else if (t.owner === p.index) {
          actionHint = t.mortgaged ? '自家(抵押)' : (t.level < MAX_BUILDING_LEVEL ? ('可升' + (t.level + 1) + 'F') : '自家5F地王');
          risk = 'good';
        } else if (!t.mortgaged) {
          const bd = getRentBreakdown(state, idx, p);
          chainCount = bd.chainCount;
          if (p.shield) {
            toll = 0;
            tollNote = '🛡️護盾免租';
            actionHint = tollNote;
            risk = 'good';
          } else if (freeRentGod || (landlordGod && t.level < 5)) {
            toll = 0;
            tollNote = '🧧神明免租';
            actionHint = tollNote;
            risk = 'good';
          } else {
            toll = bd.totalRent;
            actionHint = (chainCount > 1 ? ('連鎖x' + chainCount + ' ') : '') + '付 ' + formatMoney(toll);
            risk = 'danger';
          }
        } else {
          actionHint = '抵押免費';
          risk = 'neutral';
        }
      } else if (t.type === 'bank') {
        actionHint = '🏦停格+5%息/存提';
        risk = 'good';
      } else if (t.type === 'points') {
        actionHint = '💎+' + (t.pointsReward || 25) + '點';
        risk = 'good';
      } else if (t.type === 'minigame') {
        actionHint = '🎮小遊戲';
        risk = 'good';
      } else if (t.type === 'goto_jail') {
        actionHint = '🚨進看守所';
        risk = 'danger';
      } else if (t.type === 'tax') {
        toll = ch.taxExempt ? 0 : (state.settings.taxAmount || 3500);
        actionHint = ch.taxExempt ? '⚖️免稅' : ('💸繳稅 ' + formatMoney(toll));
        risk = ch.taxExempt ? 'good' : 'danger';
      } else if (t.type === 'start') {
        actionHint = '🏛️紅包+點數';
        risk = 'good';
      } else if (t.type === 'card_shop') {
        actionHint = '🛒買車/買卡';
        risk = 'good';
      } else if (t.type === 'stock') {
        actionHint = '📈開盤紅利';
        risk = 'good';
      } else if (t.type === 'hospital') {
        actionHint = '🏥免費健檢';
        risk = 'neutral';
      } else if (t.type === 'chance') {
        actionHint = '❓抽機會卡';
        risk = 'warn';
      } else if (t.type === 'fate') {
        actionHint = '⚡抽命運卡';
        risk = 'warn';
      } else {
        actionHint = t.subtitle || '';
      }

      if (isForkHere) {
        actionHint = '🔀岔路・' + actionHint;
      }

      if (t.landmine) {
        actionHint = '💥地雷!住院';
        risk = 'danger';
      } else if (t.roadblock) {
        actionHint = '🚧路障強制停';
        risk = 'warn';
      }

      const bg = Array.isArray(state.boardGods)
        ? state.boardGods.find(function (x) { return x.tileIndex === idx; })
        : null;
      const godObj = bg ? window.TCRich.getGodById(bg.id) : null;
      if (godObj) {
        actionHint = godObj.icon + godObj.name + '・' + actionHint;
      }

      out.push({
        step: s,
        inRange: s >= minSteps && s <= maxSteps,
        reachable: s >= minSteps && s <= maxSteps,
        tileIndex: idx,
        tileName: t.name,
        tile: t,
        toll: toll,
        tollNote: tollNote,
        chainCount: chainCount,
        hasLandmine: !!t.landmine,
        isFork: isForkHere,
        effectText: actionHint,
        actionHint: actionHint,
        risk: risk,
        tone: risk,
        god: godObj
      });
    }
    return out;
  }

  function calcPropertyValue(tile) {
    if (!tile || tile.type !== 'property') return 0;
    const base = tile.price + (tile.level || 0) * tile.upgradeCost;
    return tile.mortgaged ? Math.round(base * 0.45) : base;
  }

  function calcStockPortfolioValue(state, player) {
    let total = 0;
    if (!player.stocks) return 0;
    state.stocks.forEach(function (st) {
      const qty = player.stocks[st.code] || 0;
      if (qty > 0) total += qty * st.price;
    });
    return Math.round(total);
  }

  function getPlayerAssetSummary(state, playerIndexOrObj) {
    const p = typeof playerIndexOrObj === 'number' ? state.players[playerIndexOrObj] : playerIndexOrObj;
    if (!p) return null;
    const owned = state.tiles.filter(function (t) { return t.type === 'property' && t.owner === p.index; });
    let propertyValue = 0;
    let buildingCount = 0;
    let totalFloors = 0;
    owned.forEach(function (t) {
      propertyValue += calcPropertyValue(t);
      if (t.level > 0) {
        buildingCount += 1;
        totalFloors += t.level;
      }
    });
    const stockValue = calcStockPortfolioValue(state, p);
    const bankDeposit = Math.round(p.bankDeposit || 0);
    const netWorth = p.bankrupt ? 0 : Math.round(p.cash + bankDeposit + propertyValue + stockValue);
    return {
      playerIndex: p.index,
      cash: Math.round(p.cash),
      bankDeposit: bankDeposit,
      points: p.points || 0,
      propertyValue: Math.round(propertyValue),
      stockValue: stockValue,
      netWorth: netWorth,
      landCount: owned.length,
      buildingCount: buildingCount,
      totalFloors: totalFloors,
      cardCount: p.cards ? p.cards.length : 0,
      properties: owned,
      ownedTiles: owned
    };
  }

  function getPlayerRankings(state) {
    const list = state.players.map(function (p) {
      const sum = getPlayerAssetSummary(state, p.index);
      return Object.assign({ player: p, summary: sum }, sum);
    });
    list.sort(function (a, b) {
      if (a.player.bankrupt !== b.player.bankrupt) return a.player.bankrupt ? 1 : -1;
      return b.netWorth - a.netWorth;
    });
    list.forEach(function (item, idx) { item.rank = idx + 1; });
    return list;
  }

  function calcNetWorth(state, player) {
    if (!player || player.bankrupt) return 0;
    let total = player.cash + Math.round(player.bankDeposit || 0);
    state.tiles.forEach(function (t) {
      if (t.type === 'property' && t.owner === player.index) {
        total += calcPropertyValue(t);
      }
    });
    total += calcStockPortfolioValue(state, player);
    return Math.round(total);
  }

  function getMaxDiceForPlayer(player) {
    if (!player) return 1;
    if (player.hasCar) return 3;
    if (player.hasScooter) return 2;
    return 1;
  }

  function getActiveVehicleType(player) {
    const dc = Math.min(player.selectedDiceCount || 1, getMaxDiceForPlayer(player));
    if (dc === 3) return 'car';
    if (dc === 2) return 'scooter';
    return 'walk';
  }

  function createGameState(options) {
    const map = window.TCRich.Maps.getById(options.mapId || 'grand_taiwan');
    const simpleMode = !!options.simpleMode;
    const presetKey = options.presetId || (simpleMode ? 'simple' : 'standard');
    const preset = PRESETS[presetKey] || PRESETS.standard;
    const totalPlayers = Math.max(2, Math.min(8, Number(options.totalPlayers) || 4));
    const humanConfigs = Array.isArray(options.humans) && options.humans.length > 0
      ? options.humans
      : [{ name: '玩家 1', charId: 'longlong', peerId: 'local' }];
    const aiConfigs = Array.isArray(options.ais) ? options.ais : [];

    const usedCharIds = new Set();
    const players = [];

    humanConfigs.slice(0, totalPlayers).forEach(function (hc, i) {
      let charObj = window.TCRich.getCharacterById(hc.charId);
      if (usedCharIds.has(charObj.id)) {
        charObj = window.TCRich.CHARACTERS.find(function (c) { return !usedCharIds.has(c.id); }) || charObj;
      }
      usedCharIds.add(charObj.id);
      players.push(buildPlayer(i, hc.name || charObj.name, charObj, false, hc.peerId || 'local', preset, simpleMode));
    });

    // Reserve explicitly chosen PC/AI characters first so random fill doesn't duplicate them
    const aiSlotsNeeded = Math.max(0, totalPlayers - players.length);
    const resolvedAiConfigs = [];
    for (let a = 0; a < aiSlotsNeeded; a++) {
      const cfg = aiConfigs[a];
      if (cfg && cfg.charId && !usedCharIds.has(cfg.charId)) {
        const chosen = window.TCRich.getCharacterById(cfg.charId);
        usedCharIds.add(chosen.id);
        resolvedAiConfigs.push({ charObj: chosen, name: cfg.name || (chosen.name + ' (電腦)') });
      } else {
        resolvedAiConfigs.push(null);
      }
    }

    const remainingChars = window.TCRich.CHARACTERS.filter(function (c) { return !usedCharIds.has(c.id); });
    for (let i = remainingChars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = remainingChars[i];
      remainingChars[i] = remainingChars[j];
      remainingChars[j] = tmp;
    }
    let remIdx = 0;
    for (let a = 0; a < aiSlotsNeeded; a++) {
      const picked = resolvedAiConfigs[a];
      if (picked) {
        players.push(buildPlayer(players.length, picked.name, picked.charObj, true, 'ai', preset, simpleMode));
      } else {
        const charObj = remainingChars[remIdx++] || window.TCRich.CHARACTERS[players.length % window.TCRich.CHARACTERS.length];
        players.push(buildPlayer(players.length, charObj.name + ' (電腦)', charObj, true, 'ai', preset, simpleMode));
      }
    }

    const tiles = map.tiles.map(function (t, idx) {
      return Object.assign({}, t, {
        index: idx,
        owner: null,
        level: 0,
        mortgaged: false,
        roadblock: false,
        landmine: false
      });
    });

    const stocks = window.TCRich.INITIAL_STOCKS.map(function (s) {
      return Object.assign({}, s, {
        prevPrice: s.price,
        changePct: 0,
        history: [s.price],
        forcedDelta: null
      });
    });

    const st = {
      gameId: 'g_' + Date.now(),
      mapId: map.id,
      mapName: map.name,
      passGoSalary: map.passGoSalary || 6000,
      settings: Object.assign({}, preset, {
        speed: options.speed || 1,
        difficulty: options.difficulty || (simpleMode ? 'easy' : 'normal'),
        simpleMode: simpleMode
      }),
      round: 1,
      currentPlayerIndex: 0,
      phase: 'waiting_roll',
      paused: false,
      lastDice: [1],
      lastDiceSum: 1,
      pendingAction: null,
      pendingMoveBonus: 0,
      boardGods: [],
      lottery: {
        jackpot: 16000,
        drawEveryRounds: 4,
        nextDrawRound: 4,
        tickets: {},
        lastDrawText: ''
      },
      newsHeadline: simpleMode
        ? '🧸 親子輕鬆大富翁開跑！擲骰子、買地蓋房子、玩夜市小遊戲拿第一！'
        : '🎉 歡迎來到《台灣大富翁：台味霸主》！搶神明、買樂透、蓋5層地王制霸全台！',
      logs: [
        { round: 1, text: (simpleMode ? '🧸 輕鬆簡單模式開始！' : '🎮 比賽開始！') + '地圖：' + map.name + '，賽制：' + preset.presetName, color: '#38bdf8' }
      ],
      players: players,
      tiles: tiles,
      stocks: stocks,
      winnerIndex: null,
      winReason: null
    };
    if (!simpleMode) spawnBoardGods(st, 3);
    return st;
  }

  function buildPlayer(index, displayName, charObj, isAI, peerId, preset, simpleMode) {
    const cards = simpleMode
      ? ['turn_card']
      : ['turn_card', 'snatch_card'];
    if (!simpleMode && charObj.extraStartingCards) {
      for (let i = 0; i < charObj.extraStartingCards; i++) cards.push(randomCardId(false));
    }
    if (charObj.startingCardId) {
      if (!simpleMode || SIMPLE_CARDS.indexOf(charObj.startingCardId) >= 0) {
        cards.push(charObj.startingCardId);
      }
    }
    return {
      index: index,
      name: displayName,
      charId: charObj.id,
      color: charObj.color,
      emoji: charObj.emoji,
      isAI: !!isAI,
      aiTakeover: false,
      peerId: peerId || (isAI ? 'ai' : 'local'),
      cash: preset.startingCash + (charObj.startingCashBonus || 0),
      bankDeposit: 10000,
      points: preset.startingPoints || 30,
      hasScooter: false,
      hasCar: false,
      selectedDiceCount: 1, // 1=走路, 2=騎機車, 3=開車
      pos: 0,
      dir: 1, // 1=順行, -1=逆行(轉向卡)
      lastPos: null,
      jailTurns: 0,
      hospitalTurns: 0,
      turtleTurns: 0,
      god: null, // { id, turns }
      shield: false,
      bankrupt: false,
      cards: cards.slice(0, MAX_CARDS),
      stocks: {},
      stockCostBasis: {},
      stats: {
        rentCollected: 0,
        rentPaid: 0,
        stockProfit: 0,
        cardsUsed: 0
      }
    };
  }

  function addLog(state, text, color) {
    state.logs.unshift({
      round: state.round,
      text: text,
      color: color || '#e2e8f0'
    });
    if (state.logs.length > 60) state.logs.length = 60;
  }

  function isControlledByAI(player) {
    return !!(player && (player.isAI || player.aiTakeover));
  }

  function giveCard(player, cardId) {
    if (!player || player.bankrupt) return false;
    if (player.cards.length >= MAX_CARDS) return false;
    player.cards.push(cardId || randomCardId());
    return true;
  }

  function buyVehicleWithPoints(state, playerIndex, vehicleId) {
    const player = state.players[playerIndex];
    const veh = window.TCRich.getVehicleById(vehicleId);
    if (!player || !veh || veh.pointCost <= 0) return { ok: false, msg: '無效的交通工具' };
    if (vehicleId === 'scooter' && player.hasScooter) return { ok: false, msg: '已經擁有機車了！' };
    if (vehicleId === 'car' && player.hasCar) return { ok: false, msg: '已經擁有跑車了！' };
    if ((player.points || 0) < veh.pointCost) {
      return { ok: false, msg: '點數不足！需要 ' + veh.pointCost + ' 點（目前 ' + (player.points || 0) + ' 點）' };
    }
    player.points -= veh.pointCost;
    if (vehicleId === 'scooter') {
      player.hasScooter = true;
      if (player.selectedDiceCount < 2) player.selectedDiceCount = 2;
    } else if (vehicleId === 'car') {
      player.hasCar = true;
      player.selectedDiceCount = 3;
    }
    addLog(state, veh.icon + ' ' + player.name + ' 花費 ' + veh.pointCost + ' 點購入【' + veh.name + '】，解鎖 ' + veh.diceCount + ' 顆骰子！', '#facc15');
    return { ok: true, vehicle: veh };
  }

  function buyCardWithPoints(state, playerIndex, cardId) {
    const player = state.players[playerIndex];
    const card = window.TCRich.getCardById(cardId);
    if (!player || !card) return { ok: false, msg: '找不到該卡牌' };
    if (player.cards.length >= MAX_CARDS) return { ok: false, msg: '手牌已達上限 8 張！' };
    const cost = card.pointCost || 25;
    if ((player.points || 0) < cost) return { ok: false, msg: '點數不足！需要 ' + cost + ' 點' };
    player.points -= cost;
    player.cards.push(card.id);
    addLog(state, '🃏 ' + player.name + ' 花費 ' + cost + ' 點購買【' + card.name + '】！', '#a855f7');
    return { ok: true, card: card };
  }

  function getCharacterLine(charId, category) {
    const ch = window.TCRich.getCharacterById(charId);
    const list = (ch && ch.lines && ch.lines[category]) || [ch.catchphrase];
    return pickRandom(list);
  }

  function updateStockMarket(state) {
    let headline = '';
    let newsEvent = null;
    if (Math.random() < 0.72) {
      newsEvent = pickRandom(window.TCRich.MARKET_NEWS);
      headline = newsEvent.headline;
    }

    state.stocks.forEach(function (st) {
      st.prevPrice = st.price;
      let delta = 0;

      if (typeof st.forcedDelta === 'number') {
        delta = st.forcedDelta;
        st.forcedDelta = null;
      } else {
        const rand = (Math.random() * 2 - 1) * st.volatility;
        const reversion = ((st.basePrice - st.price) / st.basePrice) * 0.08;
        delta = rand + (st.bias || 0) + reversion;
        if (newsEvent) {
          if (newsEvent.code === st.code || newsEvent.sector === st.sector || newsEvent.sector === 'all') {
            delta += newsEvent.delta;
          }
        }
      }

      delta = Math.max(-0.10, Math.min(0.10, delta));
      const newPrice = Math.max(15, Math.round(st.price * (1 + delta)));
      st.changePct = Number((((newPrice - st.prevPrice) / st.prevPrice) * 100).toFixed(1));
      st.price = newPrice;
      st.history.push(newPrice);
      if (st.history.length > 14) st.history.shift();
    });

    if (state.round % 3 === 0) {
      state.stocks.forEach(function (st) {
        if (st.dividendRate > 0) {
          state.players.forEach(function (p) {
            if (p.bankrupt) return;
            const qty = (p.stocks && p.stocks[st.code]) || 0;
            if (qty > 0) {
              const div = Math.round(qty * st.price * st.dividendRate);
              p.cash += div;
              p.stats.stockProfit += div;
              addLog(state, '💰 ' + p.name + ' 領取 ' + st.name + ' 現金股利 ' + formatMoney(div), '#facc15');
            }
          });
        }
      });
    }

    if (headline) {
      state.newsHeadline = headline;
      addLog(state, '📰 ' + headline, '#f59e0b');
    } else {
      const topMover = state.stocks.slice().sort(function (a, b) {
        return Math.abs(b.changePct) - Math.abs(a.changePct);
      })[0];
      if (topMover) {
        const dir = topMover.changePct >= 0 ? '飆漲 +' : '重挫 ';
        state.newsHeadline = '📊 台股盤勢：' + topMover.code + ' ' + topMover.name + ' ' + dir + topMover.changePct + '%！';
      }
    }
  }

  function buyStock(state, playerIndex, stockCode, shares, isFreeFee) {
    const player = state.players[playerIndex];
    const st = state.stocks.find(function (s) { return s.code === stockCode; });
    if (!player || !st || shares <= 0) return { ok: false, msg: '無效的交易' };
    const charObj = window.TCRich.getCharacterById(player.charId);
    const feeRate = (isFreeFee || (charObj.techStockFreeFee && st.sector === 'tech')) ? 0 : 0.005;
    const rawCost = st.price * shares;
    const fee = Math.round(rawCost * feeRate);
    const total = rawCost + fee;
    if (player.cash < total) return { ok: false, msg: '現金不足！需要 ' + formatMoney(total) };

    player.cash -= total;
    const prevQty = player.stocks[stockCode] || 0;
    const prevCost = player.stockCostBasis[stockCode] || 0;
    player.stocks[stockCode] = prevQty + shares;
    player.stockCostBasis[stockCode] = prevCost + rawCost;
    addLog(state, '📈 ' + player.name + ' 買進 ' + st.name + ' ' + shares + ' 股（花費 ' + formatMoney(total) + '）', '#ef4444');
    return { ok: true, msg: '買進成功！' };
  }

  function sellStock(state, playerIndex, stockCode, shares) {
    const player = state.players[playerIndex];
    const st = state.stocks.find(function (s) { return s.code === stockCode; });
    if (!player || !st || shares <= 0) return { ok: false, msg: '無效的賣出' };
    const held = player.stocks[stockCode] || 0;
    if (held < shares) return { ok: false, msg: '持股不足！' };

    const gross = st.price * shares;
    const avgCost = (player.stockCostBasis[stockCode] || 0) / held;
    const costPortion = Math.round(avgCost * shares);
    let profit = gross - costPortion;

    const charObj = window.TCRich.getCharacterById(player.charId);
    let bonus = 0;
    if (profit > 0 && charObj.stockProfitBonus) {
      bonus = Math.round(profit * charObj.stockProfitBonus);
    }

    player.cash += gross + bonus;
    player.stocks[stockCode] = held - shares;
    player.stockCostBasis[stockCode] = Math.max(0, (player.stockCostBasis[stockCode] || 0) - costPortion);
    player.stats.stockProfit += (profit + bonus);

    addLog(
      state,
      '💹 ' + player.name + ' 賣出 ' + st.name + ' ' + shares + ' 股，入帳 ' + formatMoney(gross + bonus),
      '#10b981'
    );
    return { ok: true, profit: profit + bonus };
  }

  function autoLiquidateIfNeeded(state, player) {
    if (player.cash >= 0) return true;
    // 1. Draw down Bank Deposit first before liquidating stocks or properties!
    if ((player.bankDeposit || 0) > 0 && player.cash < 0) {
      const taken = Math.min(Math.round(player.bankDeposit), Math.ceil(-player.cash));
      if (taken > 0) {
        player.bankDeposit = Math.max(0, Math.round(player.bankDeposit) - taken);
        player.cash += taken;
        addLog(state, '🏦 ' + player.name + ' 緊急提領銀行存款 ' + formatMoney(taken) + ' 周轉現金！', '#38bdf8');
      }
    }
    if (player.cash >= 0) return true;
    state.stocks.forEach(function (st) {
      if (player.cash >= 0) return;
      const qty = player.stocks[st.code] || 0;
      if (qty > 0) sellStock(state, player.index, st.code, qty);
    });
    if (player.cash < 0) {
      const owned = state.tiles
        .filter(function (t) { return t.type === 'property' && t.owner === player.index && !t.mortgaged; })
        .sort(function (a, b) { return calcPropertyValue(a) - calcPropertyValue(b); });
      owned.forEach(function (t) {
        if (player.cash >= 0) return;
        t.mortgaged = true;
        const gain = Math.round(calcPropertyValue(t) * 0.55);
        player.cash += gain;
        addLog(state, '🏦 ' + player.name + ' 緊急抵押「' + t.name + '」套現 ' + formatMoney(gain), '#f59e0b');
      });
    }
    if (player.cash < 0) {
      player.bankrupt = true;
      player.cash = 0;
      state.tiles.forEach(function (t) {
        if (t.owner === player.index) {
          t.owner = null;
          t.level = 0;
          t.mortgaged = false;
        }
      });
      addLog(state, '💀 ' + player.name + ' 資金斷鏈宣布破產！所有房產充公重新開放競標！', '#ef4444');
      return false;
    }
    return true;
  }

  function checkVictory(state) {
    const alive = state.players.filter(function (p) { return !p.bankrupt; });
    if (alive.length <= 1) {
      state.phase = 'game_over';
      state.winnerIndex = alive.length === 1 ? alive[0].index : 0;
      state.winReason = '稱霸全場！成為最後一位屹立不搖的台灣大富翁！';
      return true;
    }
    for (let i = 0; i < alive.length; i++) {
      const p = alive[i];
      const worth = calcNetWorth(state, p);
      if (worth >= state.settings.targetNetWorth) {
        state.phase = 'game_over';
        state.winnerIndex = p.index;
        state.winReason = '總資產率先突破 ' + formatMoney(state.settings.targetNetWorth) + '，財富自由登頂！';
        return true;
      }
    }
    if (state.round > state.settings.maxRounds) {
      const sorted = alive.slice().sort(function (a, b) {
        return calcNetWorth(state, b) - calcNetWorth(state, a);
      });
      state.phase = 'game_over';
      state.winnerIndex = sorted[0].index;
      state.winReason = '回合上限抵達！以總資產 ' + formatMoney(calcNetWorth(state, sorted[0])) + ' 勇奪冠軍！';
      return true;
    }
    return false;
  }

  // ==================== RICHMAN 4/11 TRIBUTE: GODS, HOSPITAL, NEWS & LOTTERY ====================
  function spawnBoardGods(state, targetCount) {
    if (!state.boardGods) state.boardGods = [];
    const gods = window.TCRich.GODS || [];
    if (gods.length === 0) return;
    const occupied = new Set(state.boardGods.map(function (g) { return g.tileIndex; }));
    occupied.add(0);
    let safety = 0;
    while (state.boardGods.length < (targetCount || 3) && safety < 50) {
      safety++;
      const tidx = 1 + Math.floor(Math.random() * (state.tiles.length - 1));
      const tile = state.tiles[tidx];
      if (!tile || occupied.has(tidx) || tile.type === 'jail' || tile.type === 'hospital' || tile.type === 'goto_jail') continue;
      const g = pickRandom(gods);
      state.boardGods.push({ id: g.id, tileIndex: tidx });
      occupied.add(tidx);
    }
  }

  function attachGod(state, player, godId) {
    const g = window.TCRich.getGodById(godId);
    if (!g) return null;
    player.god = { id: g.id, turns: g.turns };
    addLog(state, g.icon + ' 【' + g.name + '】附身在 ' + player.name + ' 身上（' + g.turns + ' 回合）：' + g.desc, g.good ? '#facc15' : '#818cf8');
    return g;
  }

  function checkAndPickupBoardGod(state, player) {
    if (!state.boardGods || state.boardGods.length === 0) return null;
    const idx = state.boardGods.findIndex(function (bg) { return bg.tileIndex === player.pos; });
    if (idx < 0) return null;
    const bg = state.boardGods.splice(idx, 1)[0];
    const g = attachGod(state, player, bg.id);
    if (state.boardGods.length < 2) spawnBoardGods(state, 3);
    return g;
  }

  function sendToHospital(state, player, turns, reason) {
    const hIdx = getHospitalTileIndex(state);
    player.pos = hIdx;
    player.hospitalTurns = Math.max(1, turns || 2);
    addLog(state, '🏥 ' + player.name + ' ' + (reason || '受傷送醫') + '，移送「' + state.tiles[hIdx].name + '」住院 ' + player.hospitalTurns + ' 回合！', '#f43f5e');
  }

  function payMedicalExit(state, playerIndex) {
    const p = state.players[playerIndex];
    if (!p || p.hospitalTurns <= 0) return { ok: false, msg: '目前不在住院中' };
    const fee = 2500;
    if (p.cash < fee) return { ok: false, msg: '現金不足醫藥費 ' + formatMoney(fee) };
    p.cash -= fee;
    p.hospitalTurns = 0;
    addLog(state, '💊 ' + p.name + ' 支付醫藥費 ' + formatMoney(fee) + '，立刻康復出院！', '#10b981');
    return { ok: true, fee: fee };
  }

  function buyLotteryTicket(state, playerIndex, number) {
    const p = state.players[playerIndex];
    const num = Math.max(1, Math.min(12, Number(number) || 1));
    if (!p || p.bankrupt) return { ok: false, msg: '玩家無效' };
    const price = 1000;
    if (p.cash < price) return { ok: false, msg: '現金不足 $1,000 買彩券！' };
    if (!state.lottery) {
      state.lottery = { jackpot: 16000, drawEveryRounds: 4, nextDrawRound: state.round + 4, tickets: {}, lastDrawText: '' };
    }
    const mine = state.lottery.tickets[p.index] || [];
    if (mine.indexOf(num) >= 0) return { ok: false, msg: '你已經買過 ' + num + ' 號彩券了！' };
    if (mine.length >= 3) return { ok: false, msg: '本期最多購買 3 組幸運號碼！' };
    p.cash -= price;
    mine.push(num);
    state.lottery.tickets[p.index] = mine;
    state.lottery.jackpot += 1000;
    addLog(state, '🎰 ' + p.name + ' 花費 $1,000 購買台灣大樂透【' + num + ' 號】（目前獎金池 ' + formatMoney(state.lottery.jackpot) + '）！', '#facc15');
    return { ok: true, num: num, jackpot: state.lottery.jackpot };
  }

  function runLotteryDraw(state) {
    if (!state.lottery) return null;
    const winningNum = 1 + Math.floor(Math.random() * 12);
    const winners = [];
    Object.keys(state.lottery.tickets || {}).forEach(function (k) {
      const pidx = Number(k);
      const p = state.players[pidx];
      const nums = state.lottery.tickets[k] || [];
      if (p && !p.bankrupt && nums.indexOf(winningNum) >= 0) {
        winners.push(p);
      }
    });
    let text = '';
    if (winners.length > 0) {
      const prizeEach = Math.round(state.lottery.jackpot / winners.length);
      winners.forEach(function (w) { w.cash += prizeEach; });
      text = '🎰 台灣大樂透開獎！頭獎號碼【' + winningNum + ' 號】！恭喜 ' +
        winners.map(function (w) { return w.name; }).join('、') +
        ' 喜中頭獎，每人獨得 ' + formatMoney(prizeEach) + '！';
      state.lottery.jackpot = 16000;
    } else {
      state.lottery.jackpot += 6000;
      text = '🎰 台灣大樂透開獎！頭獎號碼【' + winningNum + ' 號】本期摃龜！頭獎累積滾存至 ' + formatMoney(state.lottery.jackpot) + '！';
    }
    state.lottery.tickets = {};
    state.lottery.nextDrawRound = state.round + (state.lottery.drawEveryRounds || 4);
    state.lottery.lastDrawText = text;
    state.newsHeadline = text;
    addLog(state, text, '#facc15');
    return { winningNum: winningNum, winners: winners.map(function (w) { return w.name; }), text: text };
  }

  function triggerGlobalNews(state) {
    const list = window.TCRich.GLOBAL_NEWS_EVENTS || [];
    if (list.length === 0) return null;
    const ev = pickRandom(list);
    let detail = '';
    const alive = state.players.filter(function (p) { return !p.bankrupt; });
    if (ev.type === 'all_property_bonus') {
      alive.forEach(function (p) {
        const cnt = state.tiles.filter(function (t) { return t.owner === p.index; }).length;
        if (cnt > 0) p.cash += cnt * ev.amount;
      });
      detail = '所有持有土地的玩家皆已發放房產紅利！';
    } else if (ev.type === 'help_poorest' && alive.length > 0) {
      const sorted = alive.slice().sort(function (a, b) { return calcNetWorth(state, a) - calcNetWorth(state, b); });
      sorted[0].cash += ev.amount;
      detail = '恭喜 ' + sorted[0].name + ' 領取公益補助 ' + formatMoney(ev.amount) + '！';
    } else if (ev.type === 'all_points') {
      alive.forEach(function (p) { p.points = (p.points || 0) + ev.points; });
      detail = '全體玩家皆已獲得 +' + ev.points + ' 點數！';
    } else if (ev.type === 'typhoon_demolish') {
      const tall = state.tiles.filter(function (t) { return t.type === 'property' && t.owner !== null && t.level >= 2; });
      if (tall.length > 0) {
        const hit = pickRandom(tall);
        hit.level -= 1;
        detail = '「' + hit.name + '」受強颱影響降為 ' + BUILDING_LEVEL_NAMES[hit.level] + '！';
      } else {
        detail = '幸好大家建築都穩固，無重大災情！';
      }
    } else if (ev.type === 'tax_richest' && alive.length > 0) {
      const sorted = alive.slice().sort(function (a, b) { return calcNetWorth(state, b) - calcNetWorth(state, a); });
      const rich = sorted[0];
      const tax = Math.round(Math.max(1500, rich.cash * ev.rate));
      rich.cash -= tax;
      autoLiquidateIfNeeded(state, rich);
      detail = '目前首富 ' + rich.name + ' 繳納富人稅 ' + formatMoney(tax) + '！';
    } else if (ev.type === 'respawn_gods') {
      state.boardGods = [];
      spawnBoardGods(state, 3);
      detail = '3 位神明已降臨地圖各處，快去相遇吧！';
    }
    state.newsHeadline = ev.headline;
    addLog(state, ev.headline + (detail ? '（' + detail + '）' : ''), '#38bdf8');
    return { headline: ev.headline, detail: detail, speech: ev.speech };
  }

  function advanceTurn(state) {
    if (checkVictory(state)) return { gameOver: true };
    state.pendingAction = null;
    state.pendingMoveBonus = 0;

    let next = state.currentPlayerIndex;
    let wrapped = false;
    for (let tries = 0; tries < state.players.length; tries++) {
      next = (next + 1) % state.players.length;
      if (next <= state.currentPlayerIndex && tries === 0) wrapped = true;
      if (next === 0) wrapped = true;
      if (!state.players[next].bankrupt) break;
    }
    state.currentPlayerIndex = next;
    let globalNews = null;
    let lotteryResult = null;
    let weeklyBankInterest = null;

    if (wrapped) {
      state.round += 1;
      if (checkVictory(state)) return { gameOver: true };
      // Weekly Bank Interest: +5% every 7 rounds (1 week) for all active players!
      if (state.round > 1 && (state.round - 1) % BANK_WEEKLY_INTERVAL === 0) {
        weeklyBankInterest = applyWeeklyBankInterest(state);
      }
      const simple = isSimpleMode(state);
      if (!simple) {
        updateStockMarket(state);

        // Replenish map gods if needed
        if (!state.boardGods || state.boardGods.length < 2) {
          spawnBoardGods(state, 3);
        }

        // Lottery draw every 4 rounds!
        if (state.lottery && state.round >= state.lottery.nextDrawRound) {
          lotteryResult = runLotteryDraw(state);
        }

        // Global TV News Broadcast every 3 rounds!
        if (state.round % 3 === 0) {
          globalNews = triggerGlobalNews(state);
        }

        const start = state.settings.inflationStartRound;
        if (state.round >= start && (state.round - start) % 5 === 0) {
          const mult = getInflationMultiplier(state);
          state.newsHeadline = '🔥 房市過熱！全台租金全面通膨至 ' + mult + ' 倍！';
          addLog(state, state.newsHeadline, '#f43f5e');
        }
      }

      state.players.forEach(function (p) {
        if (p.bankrupt) return;
        const ch = window.TCRich.getCharacterById(p.charId);
        if (ch.freeCardEveryNRounds && state.round % ch.freeCardEveryNRounds === 0) {
          if (giveCard(p, randomCardId(simple))) {
            addLog(state, '🎁 ' + p.name + ' 免費獲得 1 張道具卡！', '#38bdf8');
          }
        }
      });
    }

    const cur = state.players[state.currentPlayerIndex];
    const curChar = window.TCRich.getCharacterById(cur.charId);
    if (curChar.turnIncomeBonus && !cur.bankrupt) {
      cur.cash += curChar.turnIncomeBonus;
      addLog(state, '🍗 ' + cur.name + ' 夜市攤位收入 +' + formatMoney(curChar.turnIncomeBonus), '#f59e0b');
    }

    // Active Attached God Start-of-Turn Effects (Richman 4 Classic!)
    let godNotice = null;
    if (cur.god && !cur.bankrupt) {
      const g = window.TCRich.getGodById(cur.god.id);
      if (g) {
        if (g.id === 'wealth') {
          cur.cash += 1500;
          godNotice = '🧧 財神爺保佑！' + cur.name + ' 領取發財紅包 +$1,500！';
          addLog(state, godNotice, '#facc15');
        } else if (g.id === 'fortune') {
          const upgradable = state.tiles.filter(function (t) {
            return t.type === 'property' && t.owner === cur.index && t.level < MAX_BUILDING_LEVEL && !t.mortgaged;
          });
          if (upgradable.length > 0) {
            const pick = pickRandom(upgradable);
            pick.level += 1;
            godNotice = '🍑 福神顯靈！「' + pick.name + '」免費加蓋至 ' + BUILDING_LEVEL_NAMES[pick.level] + '！';
          } else if (giveCard(cur)) {
            godNotice = '🍑 福神顯靈！免費贈送 ' + cur.name + ' 一張道具卡！';
          }
          if (godNotice) addLog(state, godNotice, '#ec4899');
        } else if (g.id === 'poverty') {
          cur.cash -= 1500;
          autoLiquidateIfNeeded(state, cur);
          godNotice = '💸 窮神作祟！' + cur.name + ' 莫名破財 -$1,500！';
          addLog(state, godNotice, '#94a3b8');
        }
      }
      cur.god.turns -= 1;
      if (cur.god.turns <= 0) {
        addLog(state, '✨ 附身在 ' + cur.name + ' 身上的【' + (g ? g.name : '神明') + '】功德圓滿離開了！', '#cbd5e1');
        cur.god = null;
      }
    }

    state.phase = 'waiting_roll';
    return {
      gameOver: false,
      wrapped: wrapped,
      globalNews: globalNews,
      lotteryResult: lotteryResult,
      weeklyBankInterest: weeklyBankInterest,
      godNotice: godNotice
    };
  }

  function sendToJail(state, player) {
    const ch = window.TCRich.getCharacterById(player.charId);
    const jailIdx = getJailTileIndex(state);
    player.pos = jailIdx;
    player.jailTurns = isSimpleMode(state) ? 1 : (ch.jailTurnsOverride || 2);
    addLog(state, '🚔 ' + player.name + ' 到「' + state.tiles[jailIdx].name + '」休息 ' + player.jailTurns + ' 回合！', '#ef4444');
  }

  // Apply Action Card (including brand-new Snatch Card!)
  function useCard(state, playerIndex, cardIndex, target) {
    const player = state.players[playerIndex];
    if (!player || player.bankrupt) return { ok: false, msg: '玩家無效' };
    const cardId = player.cards[cardIndex];
    const card = window.TCRich.getCardById(cardId);
    if (!card) return { ok: false, msg: '找不到該卡牌' };

    let resultMsg = '';
    let effectType = 'card';
    let speech = getCharacterLine(player.charId, 'cardUse');

    // 搶奪卡 (Snatch Card) — see opponent's exact cards & steal the chosen card!
    if (card.id === 'snatch_card') {
      const oppIdx = (target && typeof target === 'object') ? Number(target.oppIndex) : Number(target);
      const chosenCardIdx = (target && typeof target === 'object' && target.oppCardIndex != null) ? Number(target.oppCardIndex) : null;
      const opp = state.players[oppIdx];
      if (!opp || opp.bankrupt || opp.index === player.index) return { ok: false, msg: '請選擇有效對手' };
      if (!opp.cards || opp.cards.length === 0) return { ok: false, msg: opp.name + ' 手上目前沒有卡片可以搶！' };

      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;

      if (opp.shield) {
        opp.shield = false;
        resultMsg = '🛡️ ' + opp.name + ' 的護盾擋下了 ' + player.name + ' 的【妙手空空搶奪卡】！';
        addLog(state, resultMsg, '#38bdf8');
        return { ok: true, msg: resultMsg, speech: '想搶我的卡？護盾擋下來啦！', effectType: 'card', animKind: 'shield' };
      }

      const stealIdx = (chosenCardIdx !== null && chosenCardIdx >= 0 && chosenCardIdx < opp.cards.length)
        ? chosenCardIdx
        : Math.floor(Math.random() * opp.cards.length);
      const stolenId = opp.cards.splice(stealIdx, 1)[0];
      const stolenObj = window.TCRich.getCardById(stolenId);
      player.cards.push(stolenId);
      resultMsg = '🧲 ' + player.name + ' 發動【搶奪卡】，成功從 ' + opp.name + ' 手中搶走【' + (stolenObj ? (stolenObj.icon + stolenObj.name) : '神秘卡') + '】！';
      addLog(state, resultMsg, '#ec4899');
      return {
        ok: true,
        msg: resultMsg,
        speech: '嘿嘿！這張' + (stolenObj ? stolenObj.name : '好卡') + '現在歸我啦！',
        effectType: 'card',
        animKind: 'snatch',
        animTitle: (stolenObj ? stolenObj.icon + stolenObj.name : '道具卡')
      };
    }

    // 速成蓋屋卡 (Build Card) — upgrade own property in viewport by +1F for free!
    if (card.id === 'build_card') {
      const tile = state.tiles[Number(target)];
      if (!tile || tile.type !== 'property' || tile.owner !== player.index || tile.mortgaged) {
        return { ok: false, msg: '請選擇視野內自己的地產' };
      }
      if (tile.level >= MAX_BUILDING_LEVEL) {
        return { ok: false, msg: '「' + tile.name + '」已經是最高 5 層地王了！' };
      }
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      tile.level += 1;
      resultMsg = '🏗️ ' + player.name + ' 使用【速成蓋屋卡】，將「' + tile.name + '」免費加蓋至【' + BUILDING_LEVEL_NAMES[tile.level] + '】！';
      addLog(state, resultMsg, '#facc15');
      return {
        ok: true,
        msg: resultMsg,
        speech: '神速施工完工！' + tile.name + '直接升格' + BUILDING_LEVEL_NAMES[tile.level] + '！',
        effectType: 'build',
        animKind: 'build',
        tileIndex: tile.index
      };
    }

    if (card.id === 'turn_card') {
      player.dir = (player.dir === -1) ? 1 : -1;
      player.lastPos = null;
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      const dirLabel = player.dir === -1 ? '逆行地圖' : '恢復順行';
      const line = getCharacterLine(player.charId, 'turnAround') || '前面不太妙，我換個方向走！';
      resultMsg = '↩️ ' + player.name + ' 使用【轉向卡】！已轉向為【' + dirLabel + '】！';
      addLog(state, resultMsg, '#38bdf8');
      return {
        ok: true,
        msg: resultMsg,
        speech: line,
        effectType: 'card',
        animKind: 'turn_around',
        newDir: player.dir
      };
    }

    if (card.id === 'remote_dice') {
      const val = Math.max(1, Math.min(6, Number(target) || 6));
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      addLog(state, '🎯 ' + player.name + ' 使用【遙控骰子卡】，指定步數 ' + val + '！', '#38bdf8');
      return { ok: true, remoteDiceValue: val, msg: '已鎖定擲骰步數為 ' + val + '！', speech: '遙控骰子啟動，精準走' + val + '步！', effectType: 'card' };
    }

    if (card.id === 'shield') {
      player.shield = true;
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      resultMsg = '🛡️ ' + player.name + ' 開啟了【免死金牌護盾】！';
      addLog(state, resultMsg, '#38bdf8');
      return { ok: true, msg: resultMsg, speech: '免死金牌護盾開啟，誰都別想坑我！', effectType: 'card' };
    }

    if (card.id === 'bail_free') {
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      if (player.jailTurns > 0) {
        player.jailTurns = 0;
        resultMsg = '🔓 ' + player.name + ' 使用【免費交保卡】，大搖大擺走出看守所！';
      } else if (player.hospitalTurns > 0) {
        player.hospitalTurns = 0;
        resultMsg = '💊 ' + player.name + ' 使用【免費交保/VIP出院卡】，健保VIP光速出院！';
      } else {
        player.cash += 1500;
        resultMsg = '🔓 ' + player.name + ' 兌現【免費交保卡】獲得 $1,500！';
      }
      addLog(state, resultMsg, '#10b981');
      return { ok: true, msg: resultMsg, speech: resultMsg, effectType: 'card' };
    }

    if (card.id === 'banish_god') {
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      if (player.god) {
        const gObj = window.TCRich.getGodById(player.god.id);
        if (gObj && !gObj.good) {
          player.god = null;
          resultMsg = '🙏 ' + player.name + ' 使用【請神送神卡】，成功把【' + gObj.name + '】送走啦！';
          addLog(state, resultMsg, '#10b981');
          return { ok: true, msg: resultMsg, speech: '阿彌陀佛！衰神窮神退散，別再跟著我啦！', effectType: 'card' };
        } else {
          player.god.turns += 2;
          resultMsg = '🙏 ' + player.name + ' 虔誠請神！【' + (gObj ? gObj.name : '吉神') + '】保佑延長 2 回合！';
          addLog(state, resultMsg, '#facc15');
          return { ok: true, msg: resultMsg, speech: '香火鼎盛！吉神再多保佑我兩回合！', effectType: 'card' };
        }
      } else {
        const goodGods = window.TCRich.GODS.filter(function (g) { return g.good; });
        const picked = pickRandom(goodGods);
        attachGod(state, player, picked.id);
        resultMsg = '🙏 ' + player.name + ' 使用【請神送神卡】，成功請來【' + picked.icon + picked.name + '】附身！';
        return { ok: true, msg: resultMsg, speech: '天靈靈地靈靈，把' + picked.name + '請上身啦！', effectType: 'card' };
      }
    }

    if (card.id === 'transfer_god') {
      const opp = state.players[Number(target)];
      if (!opp || opp.bankrupt || opp.index === player.index) return { ok: false, msg: '請選擇有效對手' };
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      if (opp.shield) {
        opp.shield = false;
        resultMsg = '🛡️ ' + opp.name + ' 的護盾擋下了 ' + player.name + ' 的【嫁禍神明卡】！';
        addLog(state, resultMsg, '#38bdf8');
        return { ok: true, msg: resultMsg, speech: '想把衰神推給我？我有護盾！', effectType: 'card' };
      }
      const curGod = player.god ? window.TCRich.getGodById(player.god.id) : null;
      if (curGod && !curGod.good) {
        const moveGod = { id: player.god.id, turns: Math.max(2, player.god.turns) };
        player.god = null;
        opp.god = moveGod;
        resultMsg = '😈 ' + player.name + ' 發動【嫁禍神明卡】，把【' + curGod.name + '】甩鍋給 ' + opp.name + '！';
      } else {
        opp.god = { id: 'misfortune', turns: 2 };
        resultMsg = '😈 ' + player.name + ' 發動【嫁禍神明卡】，召喚【衰神】附身到 ' + opp.name + ' 身上！';
      }
      addLog(state, resultMsg, '#ec4899');
      return { ok: true, msg: resultMsg, speech: '這尊神明就送你供奉啦，祝你好運！', effectType: 'card' };
    }

    if (card.id === 'landmine') {
      const tileIdx = Number(target);
      if (isNaN(tileIdx) || tileIdx < 0 || tileIdx >= state.tiles.length) return { ok: false, msg: '請選擇有效格位' };
      state.tiles[tileIdx].landmine = true;
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      resultMsg = '💥 ' + player.name + ' 在「' + state.tiles[tileIdx].name + '」偷偷埋下大富翁地雷！';
      addLog(state, resultMsg, '#ef4444');
      return { ok: true, msg: resultMsg, speech: '嘿嘿，在' + state.tiles[tileIdx].name + '埋了顆大地雷，準備叫救護車吧！', effectType: 'bomb', tileIndex: tileIdx };
    }

    if (card.id === 'roadblock') {
      const tileIdx = Number(target);
      if (isNaN(tileIdx) || tileIdx < 0 || tileIdx >= state.tiles.length) return { ok: false, msg: '請選擇有效格位' };
      state.tiles[tileIdx].roadblock = true;
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      resultMsg = '🚧 ' + player.name + ' 在「' + state.tiles[tileIdx].name + '」放下三角錐路障！';
      addLog(state, resultMsg, '#f59e0b');
      return { ok: true, msg: resultMsg, speech: '在' + state.tiles[tileIdx].name + '放三角錐，看誰踩到！', effectType: 'card' };
    }

    if (card.id === 'insider_up' || card.id === 'insider_down') {
      const isRed = card.id === 'insider_up';
      const delta = isRed ? 0.10 : -0.10;

      if (!target || target === 'ALL_MARKET') {
        // Flip the ENTIRE Taiwan Stock Market RED (+10%) or BLACK/GREEN (-10%) immediately!
        state.stocks.forEach(function (st) {
          st.prevPrice = st.price;
          st.price = Math.max(10, Math.round(st.price * (1 + delta)));
          st.changePct = Number((((st.price - st.prevPrice) / Math.max(1, st.prevPrice)) * 100).toFixed(1));
          st.history.push(st.price);
          if (st.history.length > 14) st.history.shift();
          st.forcedDelta = isRed ? 0.08 : -0.08;
        });
        player.cards.splice(cardIndex, 1);
        player.stats.cardsUsed++;
        resultMsg = isRed
          ? '📈🔴 ' + player.name + ' 祭出【紅卡】！全台股大盤全面翻紅飆漲停 (+10%)！'
          : '📉🟢 ' + player.name + ' 祭出【黑卡】！全台股大盤全面翻黑大崩盤 (-10%)！';
        state.newsHeadline = resultMsg;
        addLog(state, resultMsg, isRed ? '#ef4444' : '#10b981');
        return {
          ok: true,
          msg: resultMsg,
          speech: isRed ? '紅卡發威！全台股通通翻紅漲停板，數錢數到手軟！' : '黑卡空頭降臨！全台股全面翻黑崩跌啦！',
          effectType: 'stock',
          animKind: isRed ? 'stock_bull' : 'stock_bear'
        };
      }

      const st = state.stocks.find(function (s) { return s.code === target; });
      if (!st) return { ok: false, msg: '請選擇股票' };
      st.prevPrice = st.price;
      st.price = Math.max(10, Math.round(st.price * (1 + delta)));
      st.changePct = Number((((st.price - st.prevPrice) / Math.max(1, st.prevPrice)) * 100).toFixed(1));
      st.history.push(st.price);
      if (st.history.length > 14) st.history.shift();
      st.forcedDelta = delta;
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;
      resultMsg = (isRed ? '📈🔴 紅卡發威！' : '📉🟢 黑卡狙擊！') +
        st.name + ' 立刻' + (isRed ? '翻紅漲停 (+10%)' : '翻黑跌停 (-10%)') + '！';
      addLog(state, resultMsg, isRed ? '#ef4444' : '#10b981');
      return {
        ok: true,
        msg: resultMsg,
        speech: resultMsg,
        effectType: 'stock',
        animKind: isRed ? 'stock_bull' : 'stock_bear'
      };
    }

    if (card.id === 'turtle' || card.id === 'swap' || card.id === 'tax_audit' || card.id === 'report_jail') {
      const opp = state.players[Number(target)];
      if (!opp || opp.bankrupt || opp.index === player.index) return { ok: false, msg: '請選擇有效對手' };
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;

      if (opp.shield && card.id !== 'swap') {
        opp.shield = false;
        resultMsg = '🛡️ ' + opp.name + ' 的護盾擋下了 ' + player.name + ' 的' + card.name + '！';
        addLog(state, resultMsg, '#38bdf8');
        return { ok: true, msg: resultMsg, speech: '哈哈，我有護盾擋下來啦！', effectType: 'card' };
      }

      if (card.id === 'turtle') {
        opp.turtleTurns = 2;
        resultMsg = '🐢 ' + player.name + ' 對 ' + opp.name + ' 施放【烏龜慢步卡】，接下來 2 回合只能走 1 步！';
      } else if (card.id === 'swap') {
        const tmp = player.pos;
        player.pos = opp.pos;
        opp.pos = tmp;
        resultMsg = '🔄 ' + player.name + ' 發動【乾坤大挪移】，與 ' + opp.name + ' 互換位置！';
      } else if (card.id === 'tax_audit') {
        const tax = Math.round(Math.max(1000, opp.cash * 0.15));
        opp.cash -= tax;
        const reward = Math.round(tax * 0.5);
        player.cash += reward;
        autoLiquidateIfNeeded(state, opp);
        resultMsg = '💸 ' + player.name + ' 呼叫國稅局查 ' + opp.name + ' 水表！沒收 ' + formatMoney(tax) + '，領獎金 ' + formatMoney(reward) + '！';
      } else if (card.id === 'report_jail') {
        sendToJail(state, opp);
        effectType = 'jail';
        resultMsg = '🚔 ' + player.name + ' 使用【檢舉達人卡】，把 ' + opp.name + ' 直接送進看守所！';
      }
      addLog(state, resultMsg, '#ec4899');
      return { ok: true, msg: resultMsg, speech: speech, effectType: effectType };
    }

    if (card.id === 'bomb' || card.id === 'force_buy') {
      const tile = state.tiles[Number(target)];
      if (!tile || tile.type !== 'property' || tile.owner === null || tile.owner === player.index) {
        return { ok: false, msg: '請選擇對手的地產' };
      }
      const opp = state.players[tile.owner];
      player.cards.splice(cardIndex, 1);
      player.stats.cardsUsed++;

      if (opp && opp.shield) {
        opp.shield = false;
        resultMsg = '🛡️ ' + opp.name + ' 的護盾神救援！擋下了針對「' + tile.name + '」的' + card.name + '！';
        addLog(state, resultMsg, '#38bdf8');
        return { ok: true, msg: resultMsg, speech: '好險我有護盾！', effectType: 'card' };
      }

      if (card.id === 'bomb') {
        effectType = 'bomb';
        if (tile.level > 0) {
          tile.level -= 1;
          resultMsg = '💣 轟隆！' + player.name + ' 炸毀了「' + tile.name + '」1 級建築！';
        } else {
          tile.owner = null;
          tile.mortgaged = false;
          resultMsg = '💣 轟隆！' + player.name + ' 把「' + tile.name + '」炸回無主空地！';
        }
        // Anyone standing on the bombed tile gets blasted to Hospital!
        state.players.forEach(function (victim) {
          if (!victim.bankrupt && victim.pos === tile.index && victim.index !== player.index) {
            if (victim.shield) {
              victim.shield = false;
              addLog(state, '🛡️ ' + victim.name + ' 靠護盾躲過爆炸衝擊波！', '#38bdf8');
            } else {
              sendToHospital(state, victim, 2, '被飛彈炸傷');
            }
          }
        });
      } else if (card.id === 'force_buy') {
        const cost = tile.price;
        if (player.cash < cost) {
          player.cards.push(cardId);
          return { ok: false, msg: '現金不足強購原價 ' + formatMoney(cost) };
        }
        player.cash -= cost;
        if (opp) opp.cash += cost;
        tile.owner = player.index;
        tile.mortgaged = false;
        resultMsg = '🏢 ' + player.name + ' 發動【財團強購卡】，花費 ' + formatMoney(cost) + ' 強奪「' + tile.name + '」！';
      }
      addLog(state, resultMsg, '#f43f5e');
      return { ok: true, msg: resultMsg, speech: speech, effectType: effectType, tileIndex: tile.index };
    }

    return { ok: false, msg: '無法使用此卡牌' };
  }

  function resolveLanding(state, playerIndex) {
    const player = state.players[playerIndex];
    const tile = state.tiles[player.pos];
    const ch = window.TCRich.getCharacterById(player.charId);
    const out = {
      tile: tile,
      banner: null,
      modal: null,
      speech: null,
      voiceProfile: ch.voice,
      sfx: null,
      particle: null,
      endTurnImmediately: true
    };

    // 1. Classic Richman 4 Landmine Trap -> BLAST TO HOSPITAL!
    if (tile.landmine) {
      tile.landmine = false;
      if (player.shield) {
        player.shield = false;
        addLog(state, '🛡️ ' + player.name + ' 踩到地雷，幸好免死金牌護盾完美擋下！', '#38bdf8');
        out.banner = '🛡️ 護盾擋下致命地雷！虛驚一場！';
        out.sfx = 'card';
        out.speech = '嚇死我了！好險我有免死金牌護盾擋住地雷！';
      } else {
        sendToHospital(state, player, 2, '踩中大富翁地雷被炸飛');
        out.banner = '💥 轟隆！' + player.name + ' 踩中地雷被炸飛送進醫院住院 2 回合！';
        out.sfx = 'bomb';
        out.particle = 'bomb';
        out.speech = '救護車喔伊喔伊！誰在這裡埋地雷啦，痛死我了！';
        out.animKind = 'ambulance';
        out.animData = { title: '💥 踩中地雷！緊急送醫！', subtitle: player.name + ' 住院 2 回合', tileIndex: tile.index };
        out.modal = {
          kind: 'notice',
          icon: '🏥',
          title: '💥 踩中地雷！緊急送醫！',
          body: player.name + ' 被炸飛送進醫院住院 2 回合！可靜養出院或花 $2,500 醫藥費立刻出院！'
        };
        return out;
      }
    }

    // 2. Classic Richman 4 God Attachment Check!
    const pickedGod = checkAndPickupBoardGod(state, player);
    if (pickedGod) {
      out.godPicked = pickedGod;
    }

    if (tile.type === 'bank') {
      const dep = Math.round(player.bankDeposit || 0);
      const weeklyInt = Math.round(dep * BANK_WEEKLY_RATE);
      out.banner = '🍀 運氣真好停在銀行多領 5% 利息！目前存款 ' + formatMoney(dep) + '（每週領息 ' + formatMoney(weeklyInt) + '）';
      out.speech = dep > 0
        ? '運氣真好！剛好停在銀行多領 5% 利息，每週還能繼續領 5% 呢！'
        : '剛好停在銀行，快把現金存進來每週領 5% 利息吧！';
      return out;
    }

    if (tile.type === 'hospital') {
      addLog(state, '🏥 ' + player.name + ' 路過「' + tile.name + '」，順手做個免費健檢！', '#34d399');
      out.banner = '🏥 路過「' + tile.name + '」身體健康滿分！';
      out.speech = '身體健康最重要，路過醫院探望一下大家！';
      return out;
    }

    if (tile.type === 'start') {
      const bonus = 2000;
      player.cash += bonus;
      player.points = (player.points || 0) + 15;
      addLog(state, '🏛️ ' + player.name + ' 踩中起點，領取紅包 ' + formatMoney(bonus) + ' 與 +15 點數！', '#10b981');
      out.banner = '🏛️ 精準踩中起點！獲得 ' + formatMoney(bonus) + ' + 15 點數！';
      out.sfx = 'coin';
      out.particle = 'coins';
      out.animKind = 'cash_gain';
      out.animData = { amount: bonus, label: '🏛️ 起點紅包 +' + formatMoney(bonus) + ' & +15點', tileIndex: tile.index };
      out.speech = '精準踩中起點，拿現金又拿點數太爽啦！';
      return out;
    }

    // NEW: Points Tile (無土地，直接領取點數；輕鬆模式改送現金紅包！)
    if (tile.type === 'points') {
      if (isSimpleMode(state)) {
        const cashBonus = 1500;
        player.cash += cashBonus;
        addLog(state, '🎁 ' + player.name + ' 來到「' + tile.name + '」，撿到寶藏紅包 +' + formatMoney(cashBonus) + '！', '#38bdf8');
        out.banner = '🎁 ' + tile.name + '：撿到寶藏 +' + formatMoney(cashBonus) + '！';
        out.sfx = 'coin';
        out.particle = 'coins';
        out.animKind = 'cash_gain';
        out.animData = { amount: cashBonus, label: '🎁 寶藏 +' + formatMoney(cashBonus), tileIndex: tile.index };
        out.speech = '耶！撿到寶藏零用錢 ' + formatMoney(cashBonus) + '！';
        return out;
      }
      const pts = tile.pointsReward || 25;
      player.points = (player.points || 0) + pts;
      addLog(state, '💎 ' + player.name + ' 抵達「' + tile.name + '」（無土地點數格），直接領取 +' + pts + ' 點數！', '#38bdf8');
      out.banner = '💎 ' + tile.name + '：獲得 +' + pts + ' 點數！（總計 ' + player.points + ' 點）';
      out.sfx = 'coin';
      out.particle = 'coins';
      out.animKind = 'cash_gain';
      out.animData = { label: '💎 +' + pts + ' 點數！', tileIndex: tile.index };
      out.speech = '太棒了！撿到' + pts + '點點數，準備去買機車和神卡！';
      return out;
    }

    // NEW: Mini-Game Arcade Tile (玩小遊戲賺獎勵!)
    if (tile.type === 'minigame') {
      if (isControlledByAI(player)) {
        if (isSimpleMode(state)) {
          const aiCash = 1800 + Math.floor(Math.random() * 1400);
          player.cash += aiCash;
          addLog(state, '🎮 ' + player.name + ' 玩夜市小遊戲贏得獎金 +' + formatMoney(aiCash) + '！', '#a855f7');
          out.banner = '🎮 ' + player.name + ' 夜市小遊戲贏得 +' + formatMoney(aiCash) + '！';
          out.sfx = 'card';
          out.particle = 'coins';
          out.speech = '夜市小遊戲好好玩，賺到獎金囉！';
          return out;
        }
        const aiPts = 20 + Math.floor(Math.random() * 30);
        player.points = (player.points || 0) + aiPts;
        addLog(state, '🎮 ' + player.name + ' 在「' + tile.name + '」玩夜市小遊戲，贏得 +' + aiPts + ' 點數！', '#a855f7');
        out.banner = '🎮 ' + player.name + ' 挑戰夜市小遊戲贏得 +' + aiPts + ' 點！';
        out.sfx = 'card';
        out.particle = 'coins';
        out.speech = '夜市小遊戲輕輕鬆鬆，賺進' + aiPts + '點！';
        return out;
      } else {
        state.phase = 'waiting_action';
        state.pendingAction = { type: 'minigame', tileIndex: tile.index };
        out.endTurnImmediately = false;
        out.banner = '🎮 進入「' + tile.name + '」玩夜市小遊戲拿獎金！';
        out.sfx = 'card';
        out.speech = '逛夜市玩小遊戲囉，看看能贏多少大獎！';
        out.modal = { kind: 'minigame', tileName: tile.name };
        return out;
      }
    }

    if (tile.type === 'jail') {
      addLog(state, '👀 ' + player.name + ' 路過「' + tile.name + '」，沒事繼續往前走！', '#94a3b8');
      out.banner = '👀 路過「' + tile.name + '」，安全通過！';
      out.speech = '路過打個招呼，我可是乖寶寶！';
      return out;
    }

    if (tile.type === 'goto_jail') {
      sendToJail(state, player);
      out.sfx = 'jail';
      out.animKind = 'jail';
      out.animData = { title: isSimpleMode(state) ? '⏸️ 休息 1 回合！' : '🚔 擴大臨檢！入獄！', subtitle: player.name + ' 先休息一下', tileIndex: tile.index };
      out.banner = isSimpleMode(state)
        ? ('⏸️ ' + player.name + ' 走到警察局，休息 1 回合！')
        : ('🚨 擴大臨檢！' + player.name + ' 被送進看守所！');
      out.speech = getCharacterLine(player.charId, 'jail');
      out.modal = {
        kind: 'notice',
        icon: '🚔',
        title: isSimpleMode(state) ? '休息一下！' : '擴大臨檢！送進看守所！',
        body: isSimpleMode(state)
          ? (player.name + ' 暫時休息 1 回合，下一輪就能繼續走（也可以花 $1,000 馬上出發）！')
          : (player.name + ' 直接移送看守所，需停 ' + player.jailTurns + ' 回合或繳納保釋金！')
      };
      return out;
    }

    if (tile.type === 'tax') {
      if (ch.taxExempt) {
        addLog(state, '⚖️ ' + player.name + ' 發動【法律漏洞】，合法節稅免繳國稅局稅金！', '#818cf8');
        out.banner = '⚖️ 林律師合法節稅，免繳稅金！';
        out.speech = '不好意思，依稅法條文我合法免稅！';
        out.sfx = 'coin';
        out.animKind = 'shield';
        out.animData = { label: '⚖️ 合法節稅免繳！', tileIndex: tile.index };
        return out;
      }
      let tax = isSimpleMode(state) ? 1500 : (state.settings.taxAmount || 3500);
      if (ch.negativeEventHalf) tax = Math.round(tax * 0.5);
      player.cash -= tax;
      autoLiquidateIfNeeded(state, player);
      addLog(state, '💸 ' + player.name + (isSimpleMode(state) ? ' 付了清潔費 ' : ' 抵達國稅局，繳納所得稅 ') + formatMoney(tax) + '！', '#ef4444');
      out.banner = (isSimpleMode(state) ? '🧹 繳交清潔費 ' : '💸 國稅局查稅！繳納 ') + formatMoney(tax);
      out.sfx = 'pay';
      out.animKind = 'pay_rent';
      out.animData = { amount: tax, label: (isSimpleMode(state) ? '🧹 清潔費 -' : '💸 查稅 -') + formatMoney(tax), tileIndex: tile.index };
      out.speech = isSimpleMode(state) ? '哎呀，付了一點點清潔費！' : '五月報稅季最痛的領悟，荷包大失血！';
      out.modal = {
        kind: 'notice',
        icon: isSimpleMode(state) ? '🧹' : '💸',
        title: isSimpleMode(state) ? '繳交城市清潔費' : '國稅局查稅！',
        body: player.name + (isSimpleMode(state) ? ' 幫忙維護城市整潔，付出 ' : ' 繳納綜合所得稅 ') + formatMoney(tax) + '。'
      };
      return out;
    }

    if (tile.type === 'stock') {
      if (isSimpleMode(state)) {
        const gift = 2000;
        player.cash += gift;
        addLog(state, '🎁 ' + player.name + ' 抵達「' + tile.name + '」，獲得幸運紅包 +' + formatMoney(gift) + '！', '#10b981');
        out.banner = '🎁 幸運獎金格！獲得紅包 +' + formatMoney(gift);
        out.sfx = 'coin';
        out.particle = 'coins';
        out.animKind = 'cash_gain';
        out.animData = { amount: gift, label: '🎁 幸運紅包 +' + formatMoney(gift), tileIndex: tile.index };
        out.speech = '太棒了！拿到幸運紅包兩千塊！';
        return out;
      }
      const dividend = 1500;
      player.cash += dividend;
      addLog(state, '📈 ' + player.name + ' 抵達「' + tile.name + '」，獲得開盤紅利 ' + formatMoney(dividend) + '！', '#ef4444');
      out.banner = '📈 抵達證券交易所！開盤紅利 +' + formatMoney(dividend);
      out.sfx = 'stock';
      out.particle = 'coins';
      out.speech = '來到證券交易所，今天準備歐印哪一支台股？';
      if (!isControlledByAI(player)) {
        state.phase = 'waiting_action';
        state.pendingAction = { type: 'stock_visit', tileIndex: tile.index };
        out.endTurnImmediately = false;
        out.modal = { kind: 'stock_visit' };
      }
      return out;
    }

    if (tile.type === 'card_shop') {
      if (isSimpleMode(state)) {
        const cid = randomCardId(true);
        const cObj = window.TCRich.getCardById(cid);
        if (giveCard(player, cid)) {
          addLog(state, '🎁 ' + player.name + ' 在「' + tile.name + '」免費獲得道具卡【' + cObj.icon + ' ' + cObj.name + '】！', '#a855f7');
          out.banner = '🎁 免費拿到道具卡【' + cObj.icon + ' ' + cObj.name + '】！';
          out.sfx = 'card';
          out.particle = 'coins';
          out.speech = '哇！免費拿到一張' + cObj.name + '！';
        } else {
          player.cash += 1500;
          out.banner = '🎁 卡片滿了，改送獎金 +$1,500！';
          out.sfx = 'coin';
          out.speech = '卡片拿滿了，老闆直接送我一千五！';
        }
        return out;
      }
      // Bonus +10 points when visiting shop, plus spend points on Scooter/Car/Cards!
      player.points = (player.points || 0) + 10;
      addLog(state, '🃏 ' + player.name + ' 進入「' + tile.name + '」，獲贈來店禮 +10 點數！', '#a855f7');
      out.banner = '🃏 進入點數道具百貨！（來店禮 +10 點）';
      out.sfx = 'card';
      out.speech = '逛道具百貨囉！看看點數夠不夠買車或搶奪卡！';
      if (isControlledByAI(player)) {
        // AI spends points at the shop!
        if (!player.hasCar && player.points >= 130) {
          buyVehicleWithPoints(state, player.index, 'car');
          out.speech = '點數存夠了，直接牽一台百萬跑車！';
        } else if (!player.hasScooter && player.points >= 60) {
          buyVehicleWithPoints(state, player.index, 'scooter');
          out.speech = '買到台灣神車機車了，兩顆骰子飆起來！';
        } else if (player.cards.length < MAX_CARDS && player.points >= 30) {
          buyCardWithPoints(state, player.index, Math.random() < 0.4 ? 'snatch_card' : randomCardId(false));
        }
      } else {
        state.phase = 'waiting_action';
        state.pendingAction = { type: 'card_shop', tileIndex: tile.index };
        out.endTurnImmediately = false;
        out.modal = { kind: 'card_shop' };
      }
      return out;
    }

    if (tile.type === 'chance' || tile.type === 'fate') {
      const pool = tile.type === 'chance' ? window.TCRich.CHANCE_EVENTS : window.TCRich.FATE_EVENTS;
      const ev = pickRandom(pool);
      const label = tile.type === 'chance' ? '❓ 機會卡' : '⚡ 命運卡';
      let extraMsg = '';

      if (ch.eventBonusChance && Math.random() < ch.eventBonusChance) {
        player.cash += ch.eventBonusAmount;
        extraMsg += '\n✨【流量變現】順便接了業配額外賺 ' + formatMoney(ch.eventBonusAmount) + '！';
      }

      if (ev.type === 'cash' || ev.type === 'cash_and_points') {
        let amt = ev.amount || 0;
        if (amt < 0 && ch.negativeEventHalf) {
          amt = Math.round(amt * 0.5);
          extraMsg += '\n🙏【有拜有保庇】損失減半！';
        }
        player.cash += amt;
        if (ev.points) player.points = (player.points || 0) + ev.points;
        if (amt < 0) autoLiquidateIfNeeded(state, player);
        out.sfx = amt >= 0 ? 'coin' : 'pay';
        out.particle = amt >= 0 ? 'coins' : null;
      } else if (ev.type === 'points') {
        player.points = (player.points || 0) + (ev.points || 20);
        out.sfx = 'coin';
        out.particle = 'coins';
      } else if (ev.type === 'cash_and_card') {
        let amt = ev.amount;
        if (amt < 0 && ch.negativeEventHalf) amt = Math.round(amt * 0.5);
        player.cash += amt;
        if (amt < 0) autoLiquidateIfNeeded(state, player);
        const cid = randomCardId(isSimpleMode(state));
        if (giveCard(player, cid)) {
          extraMsg += '\n🃏 獲得道具卡【' + window.TCRich.getCardById(cid).name + '】！';
        }
        out.sfx = 'card';
      } else if (ev.type === 'card') {
        const names = [];
        for (let k = 0; k < (ev.count || 1); k++) {
          const cid = randomCardId(isSimpleMode(state));
          if (giveCard(player, cid)) names.push(window.TCRich.getCardById(cid).name);
        }
        if (names.length > 0) extraMsg += '\n🃏 獲得：' + names.join('、');
        out.sfx = 'card';
      } else if (ev.type === 'goto_start') {
        player.pos = 0;
        const sal = state.passGoSalary + (ch.passGoBonus || 0);
        player.cash += sal;
        extraMsg += '\n🚄 領取薪資 ' + formatMoney(sal) + '！';
        out.sfx = 'coin';
        out.particle = 'coins';
      } else if (ev.type === 'goto_jail') {
        sendToJail(state, player);
        out.sfx = 'jail';
      } else if (ev.type === 'free_upgrade') {
        const mine = state.tiles.filter(function (t) {
          return t.type === 'property' && t.owner === player.index && t.level < MAX_BUILDING_LEVEL && !t.mortgaged;
        });
        if (mine.length > 0) {
          const picked = pickRandom(mine);
          picked.level += 1;
          extraMsg += '\n🏗️ 「' + picked.name + '」免費加蓋為【' + BUILDING_LEVEL_NAMES[picked.level] + '】！';
          out.sfx = 'build';
        } else {
          player.cash += 3000;
          extraMsg += '\n💰 目前無可升級地產，改發補助 $3,000！';
          out.sfx = 'coin';
        }
      } else if (ev.type === 'collect_all') {
        let sum = 0;
        state.players.forEach(function (o) {
          if (!o.bankrupt && o.index !== player.index) {
            o.cash -= ev.amount;
            autoLiquidateIfNeeded(state, o);
            sum += ev.amount;
          }
        });
        player.cash += sum;
        extraMsg += '\n💰 共收得 ' + formatMoney(sum) + '！';
        out.sfx = 'coin';
        out.particle = 'coins';
      } else if (ev.type === 'per_property_cash') {
        const count = state.tiles.filter(function (t) { return t.owner === player.index; }).length;
        const gain = Math.max(1500, count * ev.amount);
        player.cash += gain;
        extraMsg += '\n🏙️ 共獲得增值補貼 ' + formatMoney(gain) + '！';
        out.sfx = 'coin';
      } else if (ev.type === 'per_property_tax') {
        if (ch.taxExempt) {
          extraMsg += '\n⚖️【法律漏洞】合法免稅！';
        } else {
          const count = state.tiles.filter(function (t) { return t.owner === player.index; }).length;
          let tax = count * ev.amount;
          if (ch.negativeEventHalf) tax = Math.round(tax * 0.5);
          player.cash -= tax;
          autoLiquidateIfNeeded(state, player);
          extraMsg += '\n💸 共繳納房屋稅 ' + formatMoney(tax) + '！';
          out.sfx = 'pay';
        }
      } else if (ev.type === 'steal_richest') {
        const others = state.players
          .filter(function (o) { return !o.bankrupt && o.index !== player.index; })
          .sort(function (a, b) { return calcNetWorth(state, b) - calcNetWorth(state, a); });
        if (others.length > 0) {
          const rich = others[0];
          const amt = Math.min(ev.amount, Math.max(1000, rich.cash));
          rich.cash -= amt;
          player.cash += amt;
          autoLiquidateIfNeeded(state, rich);
          extraMsg += '\n🤝 首富 ' + rich.name + ' 贊助了 ' + formatMoney(amt) + '！';
          out.sfx = 'coin';
        }
      }

      addLog(state, label + '【' + ev.title + '】' + player.name + '：' + ev.text, tile.type === 'chance' ? '#38bdf8' : '#f59e0b');
      out.banner = label + '：' + ev.title;
      out.speech = ev.speech;
      out.modal = {
        kind: 'notice',
        icon: tile.type === 'chance' ? '❓' : '⚡',
        title: label + '：' + ev.title,
        body: ev.text + extraMsg
      };
      return out;
    }

    // Property Tile
    if (tile.type === 'property') {
      if (tile.owner === null) {
        // Classic Richman 4 Landlord God (土地公): FREE land acquisition!
        if (player.god && player.god.id === 'landlord') {
          tile.owner = player.index;
          tile.level = 0;
          addLog(state, '🏮 土地公顯靈！' + player.name + ' 免費直接收下「' + tile.name + '」！', '#10b981');
          out.banner = '🏮 土地公顯靈！免費獲得「' + tile.name + '」！';
          out.sfx = 'build';
          out.particle = 'coins';
          out.speech = '感謝土地公公保佑，這塊地直接免費送給我啦！';
          return out;
        }
        const godPriceMult = (player.god && player.god.id === 'misfortune') ? 1.25 : 1.0;
        const cost = Math.round(tile.price * (ch.buyLandDiscount || 1.0) * godPriceMult);
        if (player.cash >= cost) {
          state.phase = 'waiting_action';
          state.pendingAction = { type: 'buy', tileIndex: tile.index, cost: cost };
          out.endTurnImmediately = false;
          out.banner = '🏠 無主空地「' + tile.name + '」（售價 ' + formatMoney(cost) + '）';
          out.modal = { kind: 'buy', tileIndex: tile.index, cost: cost };
          return out;
        } else {
          addLog(state, '😅 ' + player.name + ' 來到「' + tile.name + '」，可惜現金不足買不起。', '#94a3b8');
          out.banner = '😅 現金不足購買「' + tile.name + '」';
          out.speech = '這塊地好貴，存夠錢再來買！';
          return out;
        }
      }

      if (tile.owner === player.index) {
        if (ch.ownTileBonus) {
          player.cash += ch.ownTileBonus;
          addLog(state, '🧋 ' + player.name + ' 巡視自家「' + tile.name + '」，收取加盟金 ' + formatMoney(ch.ownTileBonus) + '！', '#eab308');
        }
        if (tile.mortgaged) {
          const redeemCost = Math.round(calcPropertyValue(tile) * 0.65);
          if (player.cash >= redeemCost) {
            state.phase = 'waiting_action';
            state.pendingAction = { type: 'redeem', tileIndex: tile.index, cost: redeemCost };
            out.endTurnImmediately = false;
            out.modal = { kind: 'redeem', tileIndex: tile.index, cost: redeemCost };
            return out;
          }
        } else if (tile.level < MAX_BUILDING_LEVEL) {
          const upCost = Math.round(tile.upgradeCost * (ch.upgradeDiscount || 1.0));
          if (player.cash >= upCost) {
            state.phase = 'waiting_action';
            state.pendingAction = { type: 'upgrade', tileIndex: tile.index, cost: upCost };
            out.endTurnImmediately = false;
            out.banner = '🏗️ 回到自家「' + tile.name + '」，可加蓋至 ' + BUILDING_LEVEL_NAMES[tile.level + 1] + '！';
            out.modal = { kind: 'upgrade', tileIndex: tile.index, cost: upCost };
            return out;
          }
        }
        addLog(state, '🏠 ' + player.name + ' 回到自家地標「' + tile.name + '」巡視！', '#10b981');
        out.banner = '🏠 巡視自家地標「' + tile.name + '」';
        out.speech = '自己的地標就是氣派！';
        return out;
      }

      const owner = state.players[tile.owner];
      if (tile.mortgaged) {
        addLog(state, '🏚️ 「' + tile.name + '」目前抵押中，' + player.name + ' 免費通行！', '#94a3b8');
        out.banner = '🏚️ 「' + tile.name + '」抵押中，免費通行！';
        return out;
      }

      // Classic Richman 4: Wealth God / Landlord God waives enemy rent!
      if (player.god && (player.god.id === 'wealth' || (player.god.id === 'landlord' && tile.level < 5))) {
        const gObj = window.TCRich.getGodById(player.god.id);
        addLog(state, gObj.icon + ' 【' + gObj.name + '】顯靈！' + player.name + ' 免付「' + tile.name + '」過路費！', '#facc15');
        out.banner = gObj.icon + ' ' + gObj.name + '保佑！免付過路費！';
        out.sfx = 'coin';
        out.animKind = 'shield';
        out.animData = { label: gObj.icon + ' ' + gObj.name + '免付過路費！', tileIndex: tile.index };
        out.speech = '哈哈！有' + gObj.name + '罩著，過路費通通免單！';
        return out;
      }

      if (player.shield) {
        player.shield = false;
        addLog(state, '🛡️ ' + player.name + ' 發動【免死金牌護盾】，免付「' + tile.name + '」過路費！', '#38bdf8');
        out.banner = '🛡️ 護盾發威！免付「' + tile.name + '」過路費！';
        out.sfx = 'card';
        out.animKind = 'shield';
        out.animData = { label: '🛡️ 護盾抵銷過路費！', tileIndex: tile.index };
        out.speech = '哈哈！免死金牌護盾發威，過路費一毛都不付！';
        return out;
      }

      const bd = getRentBreakdown(state, tile.index, player);
      const rent = bd.totalRent;
      player.cash -= rent;
      player.stats.rentPaid += rent;
      owner.cash += rent;
      owner.stats.rentCollected += rent;
      const survived = autoLiquidateIfNeeded(state, player);

      const chainText = bd.chainCount > 1
        ? ('【同區連鎖x' + bd.chainCount + (bd.isMonopoly ? ' 壟斷x1.25' : '') + ' 累租】')
        : '';

      addLog(
        state,
        '💸 ' + player.name + ' 踩中 ' + owner.name + ' 的「' + tile.name + '」(Lv.' + tile.level + ')' + chainText + '，支付過路費 ' + formatMoney(rent) + '！',
        '#f43f5e'
      );
      out.banner = '💸 踩中 ' + owner.name + ' 的「' + tile.name + '」' + chainText + '，付過路費 ' + formatMoney(rent) + '！';
      out.sfx = 'pay';
      out.rentPaid = rent;
      out.chainCount = bd.chainCount;
      out.animKind = 'pay_rent';
      out.animData = {
        amount: rent,
        label: '💸 過路費 -' + formatMoney(rent) + (bd.chainCount > 1 ? (' (連鎖x' + bd.chainCount + ')') : ''),
        sublabel: player.name + ' ➜ ' + owner.name,
        tileIndex: tile.index
      };
      out.speech = getCharacterLine(player.charId, 'payRent');
      out.ownerIndex = owner.index;
      out.ownerSpeech = getCharacterLine(owner.charId, 'collectRent');
      if (out.ownerSpeech) {
        addLog(state, '😈 地主 ' + owner.name + '：「' + out.ownerSpeech + '」', '#facc15');
      }

      const buyoutCost = Math.round(calcPropertyValue(tile) * 1.8);
      if (!isSimpleMode(state) && survived && tile.level < MAX_BUILDING_LEVEL && player.cash >= buyoutCost + 3000) {
        state.phase = 'waiting_action';
        state.pendingAction = { type: 'buyout', tileIndex: tile.index, cost: buyoutCost, ownerIndex: owner.index, rentPaid: rent };
        out.endTurnImmediately = false;
        out.modal = { kind: 'buyout', tileIndex: tile.index, cost: buyoutCost, ownerName: owner.name, rentPaid: rent };
        return out;
      }
      return out;
    }

    return out;
  }

  function executePendingAction(state, accept) {
    const act = state.pendingAction;
    if (!act) return { ok: false };
    const player = state.players[state.currentPlayerIndex];
    const tile = state.tiles[act.tileIndex];
    const ch = window.TCRich.getCharacterById(player.charId);
    let speech = null;
    let banner = null;
    let sfx = null;
    let particle = null;
    let animKind = null;

    if (accept && tile) {
      if (act.type === 'buy' && player.cash >= act.cost && tile.owner === null) {
        player.cash -= act.cost;
        tile.owner = player.index;
        tile.level = 0;
        addLog(state, '🏠 ' + player.name + ' 買下「' + tile.name + '」（花費 ' + formatMoney(act.cost) + '）！', player.color);
        banner = '📜 ' + player.name + ' 買下「' + tile.name + '」成交！';
        speech = getCharacterLine(player.charId, 'buy');
        sfx = 'coin';
        particle = 'coins';
        animKind = 'buy_land';
      } else if (act.type === 'upgrade' && player.cash >= act.cost && tile.owner === player.index && tile.level < MAX_BUILDING_LEVEL) {
        player.cash -= act.cost;
        tile.level += 1;
        addLog(state, '🏗️ ' + player.name + ' 將「' + tile.name + '」加蓋至【' + BUILDING_LEVEL_NAMES[tile.level] + '】！', player.color);
        banner = '🏗️ 「' + tile.name + '」加蓋為【' + BUILDING_LEVEL_NAMES[tile.level] + '】！';
        speech = getCharacterLine(player.charId, 'upgrade');
        sfx = 'build';
        particle = 'build';
        animKind = 'build';
      } else if (act.type === 'redeem' && player.cash >= act.cost && tile.owner === player.index && tile.mortgaged) {
        player.cash -= act.cost;
        tile.mortgaged = false;
        addLog(state, '🔓 ' + player.name + ' 贖回了「' + tile.name + '」！', '#10b981');
        banner = '🔓 贖回「' + tile.name + '」地契！';
        sfx = 'coin';
      } else if (act.type === 'buyout' && player.cash >= act.cost && tile.owner === act.ownerIndex) {
        const oldOwner = state.players[act.ownerIndex];
        player.cash -= act.cost;
        if (oldOwner) oldOwner.cash += act.cost;
        tile.owner = player.index;
        addLog(state, '🔥 霸氣併購！' + player.name + ' 花費 ' + formatMoney(act.cost) + ' 強奪「' + tile.name + '」！', '#ec4899');
        banner = '🔥 ' + player.name + ' 霸氣併購「' + tile.name + '」！';
        speech = '抱歉，這塊地我直接高價併購了！';
        sfx = 'coin';
        particle = 'coins';
        animKind = 'buy_land';
      }
    }

    state.pendingAction = null;
    return {
      ok: true,
      banner: banner,
      speech: speech,
      voiceProfile: ch.voice,
      sfx: sfx,
      particle: particle,
      animKind: animKind,
      tileIndex: tile ? tile.index : null,
      tileName: tile ? tile.name : null,
      ownerColor: player ? player.color : null
    };
  }

  const DIFFICULTIES = {
    easy: {
      id: 'easy',
      name: '輕鬆休閒',
      emoji: '🌱',
      desc: '電腦出手保守，較少使用攻擊卡與高價併購，適合輕鬆體驗。',
      buyBuffer: 7500,
      upgradeBuffer: 8500,
      redeemBuffer: 9500,
      buyoutBuffer: 24000,
      bailBuffer: 12000,
      cardChance: 0.22,
      stockChance: 0.18,
      lotteryChance: 0.15,
      vehicleExtraPts: 40,
      buyTacticalCards: false,
      aggressiveAttacks: false
    },
    normal: {
      id: 'normal',
      name: '標準挑戰',
      emoji: '⚖️',
      desc: '攻守平衡，電腦會適時買地、蓋房、買股票與使用道具卡。',
      buyBuffer: 3500,
      upgradeBuffer: 4500,
      redeemBuffer: 6000,
      buyoutBuffer: 12000,
      bailBuffer: 8000,
      cardChance: 0.50,
      stockChance: 0.40,
      lotteryChance: 0.25,
      vehicleExtraPts: 0,
      buyTacticalCards: false,
      aggressiveAttacks: true
    },
    hard: {
      id: 'hard',
      name: '困難老手',
      emoji: '🔥',
      desc: '電腦積極擴張地產、積極炒股，會精準鎖定領先者發動卡牌攻勢！',
      buyBuffer: 1800,
      upgradeBuffer: 2500,
      redeemBuffer: 4000,
      buyoutBuffer: 7000,
      bailBuffer: 5000,
      cardChance: 0.78,
      stockChance: 0.65,
      lotteryChance: 0.35,
      vehicleExtraPts: 0,
      buyTacticalCards: true,
      aggressiveAttacks: true
    },
    master: {
      id: 'master',
      name: '霸主地獄',
      emoji: '👑',
      desc: '頂級地產大亨 AI！全力拼同色獨佔、狂買戰術卡並鎖死對手！',
      buyBuffer: 900,
      upgradeBuffer: 1400,
      redeemBuffer: 2500,
      buyoutBuffer: 4200,
      bailBuffer: 3000,
      cardChance: 0.95,
      stockChance: 0.85,
      lotteryChance: 0.40,
      vehicleExtraPts: 0,
      buyTacticalCards: true,
      aggressiveAttacks: true
    }
  };

  function getDifficultyConfig(state) {
    const id = (state && state.settings && state.settings.difficulty) || 'normal';
    return DIFFICULTIES[id] || DIFFICULTIES.normal;
  }

  // Smart Competitive AI Decision Maker (scales cleanly with state.settings.difficulty!)
  function decideAiPreRoll(state, playerIndex) {
    const p = state.players[playerIndex];
    if (!p || p.bankrupt) return null;
    const diff = getDifficultyConfig(state);

    // 1. If in hospital: use bail_free card or pay medical fee
    if (p.hospitalTurns > 0) {
      const bailCardIdx = p.cards.indexOf('bail_free');
      if (bailCardIdx >= 0) return { action: 'use_card', cardIndex: bailCardIdx, target: null };
      if (p.cash >= diff.bailBuffer + 2000) return { action: 'pay_medical' };
      return null;
    }

    // 1b. If in jail: use bail_free card or pay bail
    if (p.jailTurns > 0) {
      const bailCardIdx = p.cards.indexOf('bail_free');
      if (bailCardIdx >= 0) return { action: 'use_card', cardIndex: bailCardIdx, target: null };
      const ch = window.TCRich.getCharacterById(p.charId);
      const bailCost = Math.round((state.settings.bailCost || 3500) * (ch.bailDiscount || 1.0));
      if (p.cash >= bailCost + diff.bailBuffer) return { action: 'pay_bail' };
      return null;
    }

    const simple = isSimpleMode(state);

    // 2. AI spends Points to upgrade Vehicle (skipped in simpleMode)
    if (!simple) {
      if (!p.hasCar && (p.points || 0) >= 130 + diff.vehicleExtraPts) {
        buyVehicleWithPoints(state, playerIndex, 'car');
      } else if (!p.hasScooter && (p.points || 0) >= 60 + diff.vehicleExtraPts) {
        buyVehicleWithPoints(state, playerIndex, 'scooter');
      } else if (diff.buyTacticalCards && p.cards.length < MAX_CARDS && (p.points || 0) >= 55 && Math.random() < 0.45) {
        const shopCards = ['build_card', 'bomb', 'snatch_card', 'shield', 'landmine'];
        buyCardWithPoints(state, playerIndex, pickRandom(shopCards));
      }
      p.selectedDiceCount = getMaxDiceForPlayer(p);

      // 2b. AI occasionally buys a Taiwan Lottery ticket!
      if (state.lottery && p.cash > 18000 && Math.random() < diff.lotteryChance) {
        const myTickets = (state.lottery.tickets && state.lottery.tickets[p.index]) || [];
        if (myTickets.length === 0) {
          buyLotteryTicket(state, p.index, 1 + Math.floor(Math.random() * 12));
        }
      }

      // 3. AI Stock Trading
      const sellProfitMult = diff.id === 'master' ? 1.10 : (diff.id === 'hard' ? 1.12 : 1.14);
      for (let i = 0; i < state.stocks.length; i++) {
        const st = state.stocks[i];
        const qty = p.stocks[st.code] || 0;
        if (qty > 0) {
          const avg = (p.stockCostBasis[st.code] || 0) / qty;
          if (st.price >= avg * sellProfitMult || p.cash < diff.buyBuffer + 3500) {
            sellStock(state, playerIndex, st.code, qty);
            break;
          }
        }
      }
      if (p.cash > (diff.buyBuffer + 18000) && Math.random() < diff.stockChance) {
        const candidates = state.stocks.filter(function (s) { return s.changePct <= 2; });
        const targetSt = pickRandom(candidates.length ? candidates : state.stocks);
        const investRatio = diff.id === 'master' ? 0.28 : (diff.id === 'hard' ? 0.24 : 0.18);
        const shares = Math.floor(Math.min(10000, p.cash * investRatio) / targetSt.price);
        if (shares >= 1) buyStock(state, playerIndex, targetSt.code, shares, false);
      }
    } else {
      p.selectedDiceCount = 1;
    }

    // 4. Strategic Card Usage (including God Cards, Landmine, Build/Bomb, Red/Black & Snatch Card!)
    if (p.cards.length > 0 && Math.random() < diff.cardChance) {
      const opponents = state.players
        .filter(function (o) { return !o.bankrupt && o.index !== p.index; })
        .sort(function (a, b) { return calcNetWorth(state, b) - calcNetWorth(state, a); });
      const leader = opponents[0];
      const myGod = p.god ? window.TCRich.getGodById(p.god.id) : null;

      for (let idx = 0; idx < p.cards.length; idx++) {
        const cid = p.cards[idx];
        if (!simple && cid === 'transfer_god' && myGod && !myGod.good && leader) {
          return { action: 'use_card', cardIndex: idx, target: leader.index };
        }
        if (!simple && cid === 'banish_god' && (!myGod || !myGod.good)) {
          return { action: 'use_card', cardIndex: idx, target: null };
        }
        if (cid === 'build_card') {
          const myProps = state.tiles
            .filter(function (t) { return t.type === 'property' && t.owner === p.index && !t.mortgaged && t.level < MAX_BUILDING_LEVEL; })
            .sort(function (a, b) { return b.price - a.price; });
          if (myProps.length > 0) return { action: 'use_card', cardIndex: idx, target: myProps[0].index };
        }
        if (cid === 'shield' && !p.shield) return { action: 'use_card', cardIndex: idx, target: null };
        if (cid === 'turn_card') {
          const preview = getUpcomingPathPreview(state, playerIndex, 1, 5);
          const dangerAhead = preview.some(function (it) { return it.hasLandmine || it.toll >= 4500; });
          if (dangerAhead || Math.random() < 0.22) {
            return { action: 'use_card', cardIndex: idx, target: null };
          }
        }
        if (!diff.aggressiveAttacks) continue;

        if (!simple && cid === 'landmine' && leader) {
          const aheadIdx = (leader.pos + 2 + Math.floor(Math.random() * 4)) % state.tiles.length;
          if (!state.tiles[aheadIdx].landmine) return { action: 'use_card', cardIndex: idx, target: aheadIdx };
        }
        if (cid === 'snatch_card' && p.cards.length < MAX_CARDS) {
          const richCardOpp = opponents.find(function (o) { return o.cards && o.cards.length > 0; });
          if (richCardOpp) {
            return { action: 'use_card', cardIndex: idx, target: { oppIndex: richCardOpp.index, oppCardIndex: 0 } };
          }
        }
        if (!simple && cid === 'tax_audit' && leader && leader.cash > 12000) return { action: 'use_card', cardIndex: idx, target: leader.index };
        if (!simple && cid === 'report_jail' && leader && leader.jailTurns === 0) return { action: 'use_card', cardIndex: idx, target: leader.index };
        if (!simple && cid === 'turtle' && leader) return { action: 'use_card', cardIndex: idx, target: leader.index };
        if (cid === 'bomb' && leader) {
          const enemyProps = state.tiles
            .filter(function (t) { return t.type === 'property' && t.owner === leader.index && t.level > 0; })
            .sort(function (a, b) { return b.level - a.level; });
          if (enemyProps.length > 0) return { action: 'use_card', cardIndex: idx, target: enemyProps[0].index };
        }
        if (!simple && cid === 'insider_up') {
          return { action: 'use_card', cardIndex: idx, target: 'ALL_MARKET' };
        }
        if (!simple && cid === 'insider_down') {
          return { action: 'use_card', cardIndex: idx, target: 'ALL_MARKET' };
        }
      }
    }
    return null;
  }

  function decideAiPendingAction(state) {
    const act = state.pendingAction;
    if (!act) return false;
    const p = state.players[state.currentPlayerIndex];
    const diff = getDifficultyConfig(state);
    if (act.type === 'buy') {
      if (diff.id === 'easy' && Math.random() < 0.25) return false;
      return p.cash - act.cost >= diff.buyBuffer;
    }
    if (act.type === 'upgrade') {
      if (diff.id === 'easy' && Math.random() < 0.3) return false;
      return p.cash - act.cost >= diff.upgradeBuffer;
    }
    if (act.type === 'redeem') return p.cash - act.cost >= diff.redeemBuffer;
    if (act.type === 'buyout') {
      if (diff.id === 'easy' || isSimpleMode(state)) return false;
      return p.cash - act.cost >= diff.buyoutBuffer;
    }
    return false;
  }

  window.TCRich.Engine = {
    MAX_CARDS: MAX_CARDS,
    SIMPLE_CARDS: SIMPLE_CARDS,
    MAX_BUILDING_LEVEL: MAX_BUILDING_LEVEL,
    BUILDING_LEVEL_NAMES: BUILDING_LEVEL_NAMES,
    PRESETS: PRESETS,
    DIFFICULTIES: DIFFICULTIES,
    isSimpleMode: isSimpleMode,
    getDifficultyConfig: getDifficultyConfig,
    formatMoney: formatMoney,
    createGameState: createGameState,
    getJailTileIndex: getJailTileIndex,
    getHospitalTileIndex: getHospitalTileIndex,
    getMaxDiceForPlayer: getMaxDiceForPlayer,
    getActiveVehicleType: getActiveVehicleType,
    getInflationMultiplier: getInflationMultiplier,
    hasColorMonopoly: hasColorMonopoly,
    getRentBreakdown: getRentBreakdown,
    calcRent: calcRent,
    getNextTileChoices: getNextTileChoices,
    aiChooseForkBranch: aiChooseForkBranch,
    applyWeeklyBankInterest: applyWeeklyBankInterest,
    applyBankStopBonusInterest: applyBankStopBonusInterest,
    applyBankInterest: applyBankInterest,
    bankDepositCash: bankDepositCash,
    bankWithdrawCash: bankWithdrawCash,
    aiHandleBankVisit: aiHandleBankVisit,
    getUpcomingPathPreview: getUpcomingPathPreview,
    calcPropertyValue: calcPropertyValue,
    calcStockPortfolioValue: calcStockPortfolioValue,
    calcNetWorth: calcNetWorth,
    getPlayerAssetSummary: getPlayerAssetSummary,
    getPlayerRankings: getPlayerRankings,
    addLog: addLog,
    isControlledByAI: isControlledByAI,
    giveCard: giveCard,
    randomCardId: randomCardId,
    buyVehicleWithPoints: buyVehicleWithPoints,
    buyCardWithPoints: buyCardWithPoints,
    buyLotteryTicket: buyLotteryTicket,
    payMedicalExit: payMedicalExit,
    spawnBoardGods: spawnBoardGods,
    attachGod: attachGod,
    checkAndPickupBoardGod: checkAndPickupBoardGod,
    getCharacterLine: getCharacterLine,
    buyStock: buyStock,
    sellStock: sellStock,
    useCard: useCard,
    sendToJail: sendToJail,
    sendToHospital: sendToHospital,
    resolveLanding: resolveLanding,
    executePendingAction: executePendingAction,
    advanceTurn: advanceTurn,
    checkVictory: checkVictory,
    autoLiquidateIfNeeded: autoLiquidateIfNeeded,
    decideAiPreRoll: decideAiPreRoll,
    decideAiPendingAction: decideAiPendingAction
  };
})();
