window.TCRich = window.TCRich || {};

(function () {
  const E = window.TCRich.Engine;
  const R = window.TCRich.Renderer;
  const A = window.TCRich.Audio;
  const S = window.TCRich.Storage;
  const MP = window.TCRich.Multiplayer;

  let state = null;
  let selectedMapId = 'grand_taiwan';
  let selectedSimpleMode = true;
  let currentHomeView = 'start';
  let returnToConfirmFrom = null;
  let char3dMounted = false;
  let userEditedNameForSlot = false;
  let pickState = {
    totalPlayers: 4,
    humansCount: 1,
    currentSlot: 0,
    chosenChars: [],
    chosenNames: [],
    browseIndex: 0
  };
  let aiTimer = null;
  let bannerTimer = null;
  let pendingCardPick = null;
  let isAnimatingMove = false;
  let turnLock = false;
  let remoteDiceOverride = null;
  let inspectPlayerCursor = null;

  function $(id) { return document.getElementById(id); }

  function speedFactor() {
    if (!state) return 1;
    return state.settings.speed || 1;
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function waitIfPaused() {
    while (state && state.paused) {
      await delay(180);
    }
  }

  function showEventBanner(text) {
    const el = $('eventBanner');
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, Math.max(2600, 4600 / speedFactor()));
  }

  function showSpeechInstant(player, text, badgeOverride) {
    if (!player || !text) return;
    const ch = window.TCRich.getCharacterById(player.charId);
    const bubble = $('speechBubble');
    $('sbAvatar').src = ch.avatar;
    $('sbName').textContent = badgeOverride
      ? (player.name + '・' + badgeOverride)
      : (player.name + ' (' + ch.title + ')');
    $('sbText').textContent = text;
    bubble.classList.remove('hidden');
  }

  function hideSpeechBubble() {
    $('speechBubble').classList.add('hidden');
  }

  // Speaks AND waits until speech truly finishes before continuing!
  async function showSpeechAndWait(player, text, badgeOverride) {
    if (!player || !text) return;
    await waitIfPaused();
    const ch = window.TCRich.getCharacterById(player.charId);
    showSpeechInstant(player, text, badgeOverride);
    await A.speakAndWait(text, ch.voice, speedFactor());
    await waitIfPaused();
    hideSpeechBubble();
  }

  function showModal(html, wide) {
    const box = $('modalBox');
    box.className = wide ? 'modal-box modal-wide' : 'modal-box';
    box.innerHTML = html;
    $('modalBackdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modalBackdrop').classList.add('hidden');
    $('modalBox').innerHTML = '';
  }

  // ==================== HOME / LOBBY RENDERING ====================
  function triggerSwipeAnim(el, dir) {
    if (!el || !dir) return;
    el.classList.remove('swipe-anim-left', 'swipe-anim-right');
    void el.offsetWidth;
    el.classList.add(dir > 0 ? 'swipe-anim-left' : 'swipe-anim-right');
  }

  function attachHorizontalSwipe(el, opts) {
    if (!el || el._swipeAttached) return;
    el._swipeAttached = true;
    const visualEl = (opts && opts.visualEl) || el;
    const ignoreSel = (opts && opts.ignoreSelector) || 'button, input, select, textarea, a';
    let tracking = false;
    let lockedAxis = null; // 'x' | 'y' | null
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDx = 0;

    function resetDrag() {
      tracking = false;
      lockedAxis = null;
      pointerId = null;
      lastDx = 0;
      visualEl.classList.remove('is-dragging');
      visualEl.style.transform = '';
    }

    el.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest(ignoreSel)) return;
      tracking = true;
      lockedAxis = null;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTime = Date.now();
      lastDx = 0;
      visualEl.classList.remove('swipe-anim-left', 'swipe-anim-right');
    });

    el.addEventListener('pointermove', function (e) {
      if (!tracking || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!lockedAxis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          lockedAxis = 'x';
          visualEl.classList.add('is-dragging');
          try { el.setPointerCapture(pointerId); } catch (_) {}
        } else {
          lockedAxis = 'y';
          tracking = false;
          return;
        }
      }

      if (lockedAxis === 'x') {
        lastDx = dx;
        const clamped = Math.max(-96, Math.min(96, dx * 0.55));
        visualEl.style.transform = 'translateX(' + clamped.toFixed(1) + 'px)';
      }
    });

    function finishDrag(e) {
      if (!tracking || (pointerId !== null && e.pointerId !== pointerId)) return;
      const dx = lastDx;
      const axis = lockedAxis;
      const elapsed = Math.max(1, Date.now() - startTime);
      try { if (pointerId !== null && el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId); } catch (_) {}
      resetDrag();

      if (axis === 'x') {
        const velocity = Math.abs(dx) / elapsed;
        if (dx <= -40 || (dx <= -22 && velocity > 0.35)) {
          if (opts && opts.onNext) opts.onNext();
        } else if (dx >= 40 || (dx >= 22 && velocity > 0.35)) {
          if (opts && opts.onPrev) opts.onPrev();
        }
      }
    }

    el.addEventListener('pointerup', finishDrag);
    el.addEventListener('pointercancel', function () { resetDrag(); });
  }

  function drawMapPreview(mapObj) {
    const canvas = $('mapPreviewCanvas');
    if (!canvas || !mapObj) return;
    const wrap = canvas.parentElement;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    const cssW = Math.max(240, Math.min(960, Math.round(rect.width)));
    const cssH = Math.max(150, Math.min(420, Math.round(rect.height)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // 1. Vibrant coastal ocean backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, cssW, cssH);
    bgGrad.addColorStop(0, '#072a44');
    bgGrad.addColorStop(0.5, '#0c4a6e');
    bgGrad.addColorStop(1, '#0b2545');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle ocean wave shimmer lines
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.10)';
    ctx.lineWidth = 1.2;
    for (let wy = 24; wy < cssH; wy += 28) {
      ctx.beginPath();
      for (let wx = 0; wx <= cssW; wx += 26) {
        const yOff = Math.sin(wx * 0.04 + wy * 0.12) * 3;
        if (wx === 0) ctx.moveTo(wx, wy + yOff);
        else ctx.lineTo(wx, wy + yOff);
      }
      ctx.stroke();
    }
    ctx.restore();

    const tiles = mapObj.tiles || [];
    if (tiles.length === 0) return;

    // Compute world bounds tightly around tiles & scenery
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    tiles.forEach(function (t) {
      if (t.x < minX) minX = t.x;
      if (t.x > maxX) maxX = t.x;
      if (t.y < minY) minY = t.y;
      if (t.y > maxY) maxY = t.y;
    });
    (mapObj.scenery || []).forEach(function (sc) {
      if (sc.x < minX) minX = sc.x;
      if (sc.x > maxX) maxX = sc.x;
      if (sc.y < minY) minY = sc.y;
      if (sc.y > maxY) maxY = sc.y;
    });

    const padWorld = 110;
    const spanW = Math.max(200, (maxX - minX) + padWorld * 2);
    const spanH = Math.max(160, (maxY - minY) + padWorld * 2);
    const topSafe = 32; // space for top badges
    const availW = cssW - 24;
    const availH = cssH - topSafe - 14;
    const scale = Math.min(availW / spanW, availH / spanH);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const toX = function (wx) { return cssW * 0.5 + (wx - cx) * scale; };
    const toY = function (wy) { return topSafe + availH * 0.5 + (wy - cy) * scale; };

    // 2. Administrative Region / Island Landmass Silhouette
    const outline = mapObj.outline && mapObj.outline.length >= 3
      ? mapObj.outline
      : tiles.map(function (t) { return [t.x, t.y]; });

    ctx.save();
    ctx.beginPath();
    outline.forEach(function (pt, idx) {
      const px = toX(pt[0]);
      const py = toY(pt[1]);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();

    // Soft coastal glow shadow
    ctx.shadowColor = 'rgba(56, 189, 248, 0.35)';
    ctx.shadowBlur = 16;
    const landGrad = ctx.createLinearGradient(0, topSafe, cssW, cssH);
    landGrad.addColorStop(0, '#1e5631');
    landGrad.addColorStop(0.5, '#15803d');
    landGrad.addColorStop(1, '#14532d');
    ctx.fillStyle = landGrad;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(4, 24 * scale);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.30)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = mapObj.themeColor || '#38bdf8';
    ctx.stroke();
    ctx.restore();

    // 3. Inner Lush Decor Cells (trees, parks, ponds, hills)
    (mapObj.decorCells || []).forEach(function (dc) {
      const dx = toX(dc.x);
      const dy = toY(dc.y);
      const r = Math.max(3.5, 22 * scale);
      ctx.save();
      if (dc.kind === 'pond') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.65)';
        ctx.beginPath();
        ctx.ellipse(dx, dy, r * 1.15, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (dc.kind === 'hill') {
        ctx.fillStyle = 'rgba(74, 222, 128, 0.32)';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 1.1, Math.PI, 0);
        ctx.fill();
      } else if (dc.kind === 'park') {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.42)';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(22, 163, 74, 0.75)';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    function rrect(x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    // 4. Scenery Landmarks (Mountains, Rivers, Lakes)
    (mapObj.scenery || []).forEach(function (sc) {
      const sx = toX(sc.x);
      const sy = toY(sc.y);
      ctx.save();
      ctx.font = '700 9.5px sans-serif';
      const icon = sc.type === 'mountain' ? '⛰️' : (sc.type === 'river' || sc.type === 'lake' ? '🌊' : '🌴');
      const txt = icon + ' ' + (sc.label || '');
      const tw = ctx.measureText(txt).width + 8;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.66)';
      rrect(sx - tw / 2, sy - 7, tw, 14, 7);
      ctx.fill();
      ctx.fillStyle = '#bae6fd';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, sx, sy + 0.5);
      ctx.restore();
    });

    // 5. Connected Route Spine
    ctx.save();
    ctx.beginPath();
    tiles.forEach(function (t, idx) {
      const tx = toX(t.x);
      const ty = toY(t.y);
      if (idx === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
    ctx.lineWidth = Math.max(3, 18 * scale);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 6. Contiguous Miniature Board Tiles
    const tw = Math.max(11, Math.min(26, (mapObj.tileWidth || 144) * scale * 0.90));
    const th = Math.max(9.5, Math.min(21, (mapObj.tileHeight || 118) * scale * 0.90));

    function tileFillColor(t) {
      if (t.type === 'property') return t.color || '#6366f1';
      if (t.type === 'start') return '#facc15';
      if (t.type === 'minigame' || t.type === 'points') return '#06b6d4';
      if (t.type === 'chance' || t.type === 'fate' || t.type === 'lotto') return '#ec4899';
      if (t.type === 'tax' || t.type === 'jail' || t.type === 'hospital') return '#f97316';
      return '#64748b';
    }

    tiles.forEach(function (t) {
      const tx = toX(t.x);
      const ty = toY(t.y);
      const fill = tileFillColor(t);

      ctx.save();
      // Shadow base
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      rrect(tx - tw / 2, ty - th / 2 + 2, tw, th, 3.5);
      ctx.fill();

      // Tile body
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1.6;
      rrect(tx - tw / 2, ty - th / 2, tw, th, 3.5);
      ctx.fill();
      ctx.stroke();

      // Color header bar
      ctx.fillStyle = fill;
      rrect(tx - tw / 2 + 1, ty - th / 2 + 1, tw - 2, Math.max(3, th * 0.34), 2);
      ctx.fill();

      // Miniature emoji icon if tile is big enough
      if (tw >= 14 && t.icon) {
        ctx.font = Math.round(Math.max(7.5, th * 0.52)) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.icon, tx, ty + th * 0.14);
      }
      ctx.restore();
    });

    // 7. Highlight 4~5 spaced signature landmark names directly on the preview
    const propTiles = tiles.filter(function (t) { return t.type === 'property'; });
    const step = Math.max(1, Math.floor(propTiles.length / 5));
    const featured = [];
    for (let i = 0; i < propTiles.length && featured.length < 5; i += step) {
      featured.push(propTiles[i]);
    }
    ctx.save();
    ctx.font = '800 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    featured.forEach(function (t) {
      const tx = Math.max(36, Math.min(cssW - 36, toX(t.x)));
      const ty = Math.max(topSafe + 10, Math.min(cssH - 12, toY(t.y) - th * 0.85 - 5));
      const label = (t.name || '').slice(0, 6);
      const lw = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = t.color || '#facc15';
      ctx.lineWidth = 1;
      rrect(tx - lw / 2, ty - 7, lw, 14, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, tx, ty + 0.5);
    });
    ctx.restore();

    // 8. Decorative Compass Rose watermark in bottom-right
    ctx.save();
    const crx = cssW - 22;
    const cry = cssH - 22;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(crx, cry, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.font = '900 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', crx, cry - 6);
    ctx.beginPath();
    ctx.moveTo(crx, cry - 1);
    ctx.lineTo(crx - 3, cry + 6);
    ctx.lineTo(crx, cry + 4);
    ctx.lineTo(crx + 3, cry + 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function switchSelectedMap(delta) {
    const maps = window.TCRich.Maps.getAll();
    if (!maps || maps.length === 0) return;
    let idx = maps.findIndex(function (m) { return m.id === selectedMapId; });
    if (idx < 0) idx = 0;
    const nextIdx = (idx + delta + maps.length) % maps.length;
    selectedMapId = maps[nextIdx].id;
    A.play('click');
    renderMapGrid(delta);
  }

  function renderMapGrid(swipeDir) {
    const maps = window.TCRich.Maps.getAll();
    if (!maps || maps.length === 0) return;
    let idx = maps.findIndex(function (m) { return m.id === selectedMapId; });
    if (idx < 0) {
      idx = 0;
      selectedMapId = maps[0].id;
    }
    const m = maps[idx];

    const card = $('mapPreviewCard');
    if (card) {
      card.style.borderColor = m.themeColor || '#38bdf8';
      if (swipeDir) triggerSwipeAnim(card, swipeDir);
    }
    if ($('mapIndexBadge')) $('mapIndexBadge').textContent = '地圖 ' + (idx + 1) + ' / ' + maps.length;
    if ($('mapCardBadge')) $('mapCardBadge').textContent = (m.badge || '戰場') + '・' + m.tiles.length + '格';
    if ($('mapCardName')) $('mapCardName').textContent = m.name;
    if ($('mapCardTileCount')) $('mapCardTileCount').textContent = m.tiles.length + ' 格大富翁';
    if ($('mapCardDesc')) $('mapCardDesc').textContent = m.description || '';

    // Signature landmarks chips
    const landmarksEl = $('mapCardLandmarks');
    if (landmarksEl) {
      const props = (m.tiles || []).filter(function (t) { return t.type === 'property'; });
      const topProps = props.slice().sort(function (a, b) { return (b.price || 0) - (a.price || 0); }).slice(0, 5);
      landmarksEl.innerHTML = topProps.map(function (p) {
        return `<span class="map-landmark-chip" style="border-color:${p.color || '#38bdf8'};">${p.icon || '📍'} ${p.name}</span>`;
      }).join('');
    }

    // Bottom quick-jump dots
    const dotsEl = $('mapDotsBar');
    if (dotsEl) {
      dotsEl.innerHTML = maps.map(function (mp, i) {
        const active = i === idx ? ' active' : '';
        const cleanName = (mp.name || mp.badge || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
        const shortName = cleanName.slice(0, 5) || ('圖' + (i + 1));
        return `<button class="char-dot-btn${active}" type="button" data-map-dot="${mp.id}" title="${mp.name}">🗺️<span>${shortName}</span></button>`;
      }).join('');

      dotsEl.querySelectorAll('[data-map-dot]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const targetId = btn.getAttribute('data-map-dot');
          const targetIdx = maps.findIndex(function (mp) { return mp.id === targetId; });
          const dir = targetIdx > idx ? 1 : (targetIdx < idx ? -1 : 0);
          selectedMapId = targetId;
          A.play('click');
          renderMapGrid(dir);
        });
      });
      const activeMapDot = dotsEl.querySelector('.char-dot-btn.active');
      if (activeMapDot && activeMapDot.scrollIntoView) {
        activeMapDot.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }

    // Draw live map visual preview (and schedule next frame in case view just unhid)
    drawMapPreview(m);
    requestAnimationFrame(function () { drawMapPreview(m); });
  }

  function getCharacterTraits(ch) {
    const presets = {
      longlong:  { wealth: 90, property: 86, stock: 88, agility: 95 },
      lanke:     { wealth: 82, property: 94, stock: 84, agility: 92 },
      xiaoying:  { wealth: 84, property: 80, stock: 94, agility: 99 },
      aming:     { wealth: 85, property: 70, stock: 95, agility: 72 },
      meifeng:   { wealth: 80, property: 98, stock: 68, agility: 65 },
      ahao:      { wealth: 96, property: 76, stock: 65, agility: 74 },
      xiaomei:   { wealth: 82, property: 70, stock: 92, agility: 84 },
      chendong:  { wealth: 88, property: 92, stock: 75, agility: 85 },
      azhai:     { wealth: 76, property: 66, stock: 99, agility: 78 },
      ama:       { wealth: 78, property: 74, stock: 90, agility: 94 },
      akai:      { wealth: 74, property: 72, stock: 74, agility: 99 },
      linlawyer: { wealth: 86, property: 78, stock: 80, agility: 92 },
      jenny:     { wealth: 84, property: 88, stock: 76, agility: 90 }
    };
    const p = presets[ch.id] || { wealth: 80, property: 80, stock: 80, agility: 80 };
    return [
      { label: '💰 資金收益', val: p.wealth, color: '#facc15' },
      { label: '🏠 地產收租', val: p.property, color: '#f43f5e' },
      { label: '📈 股市機運', val: p.stock, color: '#38bdf8' },
      { label: '⚡ 機動抗性', val: p.agility, color: '#10b981' }
    ];
  }

  function slotLabel(slotIdx, humansCount) {
    if (slotIdx < humansCount) return '玩家 ' + (slotIdx + 1);
    return '電腦 ' + (slotIdx - humansCount + 1);
  }

  function defaultSlotName(ch, slotIdx, humansCount) {
    if (slotIdx >= humansCount) return ch.name + ' (電腦)';
    return humansCount === 1 ? ch.name : ('玩家' + (slotIdx + 1) + '・' + ch.name);
  }

  const DIFFICULTY_META = {
    easy:   { label: '🌱 輕鬆休閒', sub: '小朋友友善・電腦保守' },
    normal: { label: '⚖️ 標準挑戰', sub: '攻守平衡' },
    hard:   { label: '🔥 困難老手', sub: '積極買地與卡牌攻勢' },
    master: { label: '👑 霸主地獄', sub: '全力搶地與戰術卡' }
  };

  function setSelectedSimpleMode(isSimple, syncDefaults) {
    selectedSimpleMode = !!isSimple;
    if ($('btnModeSimple')) $('btnModeSimple').classList.toggle('active', selectedSimpleMode);
    if ($('btnModeClassic')) $('btnModeClassic').classList.toggle('active', !selectedSimpleMode);
    if (syncDefaults) {
      if ($('presetSelect')) $('presetSelect').value = selectedSimpleMode ? 'simple' : 'standard';
      if ($('difficultySelect')) $('difficultySelect').value = selectedSimpleMode ? 'easy' : 'normal';
    }
    renderRulesSetupView();
  }

  function renderRulesSetupView() {
    if ($('btnModeSimple')) $('btnModeSimple').classList.toggle('active', selectedSimpleMode);
    if ($('btnModeClassic')) $('btnModeClassic').classList.toggle('active', !selectedSimpleMode);

    const curDiff = ($('difficultySelect') && $('difficultySelect').value) || 'easy';
    const curPreset = ($('presetSelect') && $('presetSelect').value) || 'simple';

    const diffPills = $('difficultyPills');
    if (diffPills) {
      diffPills.querySelectorAll('[data-diff]').forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-diff') === curDiff);
      });
    }
    const presetPills = $('presetPills');
    if (presetPills) {
      presetPills.querySelectorAll('[data-preset]').forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-preset') === curPreset);
      });
    }
  }

  function renderPlayersSetupView() {
    const totalSel = $('totalPlayersSelect');
    const humanSel = $('humanPlayersSelect');
    if (!totalSel || !humanSel) return;

    const total = Math.max(2, Math.min(8, Number(totalSel.value) || 4));
    const humans = Math.max(1, Math.min(total, Number(humanSel.value) || 1));
    const aiCount = total - humans;
    totalSel.value = String(total);
    humanSel.value = String(humans);

    if ($('totalPlayersBadge')) $('totalPlayersBadge').textContent = total + ' 人遊戲';

    // Total players 2~8 pills
    const pillsEl = $('totalPlayersPills');
    if (pillsEl) {
      const nums = [2, 3, 4, 5, 6, 7, 8];
      pillsEl.innerHTML = nums.map(function (n) {
        const active = n === total ? ' active' : '';
        return `<button class="player-count-pill${active}" type="button" data-total-p="${n}">${n} 人</button>`;
      }).join('');
      pillsEl.querySelectorAll('[data-total-p]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const nextTotal = Number(btn.getAttribute('data-total-p')) || 4;
          totalSel.value = String(nextTotal);
          if (Number(humanSel.value) > nextTotal) humanSel.value = String(nextTotal);
          A.play('click');
          renderPlayersSetupView();
        });
      });
    }

    // Human & AI stepper counts + disabled states
    if ($('humanCountDisplay')) $('humanCountDisplay').textContent = String(humans);
    if ($('aiCountDisplay')) $('aiCountDisplay').textContent = String(aiCount);
    if ($('btnHumanMinus')) $('btnHumanMinus').disabled = humans <= 1;
    if ($('btnHumanPlus')) $('btnHumanPlus').disabled = humans >= total;
    if ($('btnAiMinus')) $('btnAiMinus').disabled = aiCount <= 0;
    if ($('btnAiPlus')) $('btnAiPlus').disabled = aiCount >= total - 1;

    // Visual lineup summary
    const summaryEl = $('playerLineupSummary');
    if (summaryEl) {
      const seats = [];
      for (let i = 0; i < humans; i++) {
        seats.push('<span class="lineup-seat-pill">👤 玩家 ' + (i + 1) + '</span>');
      }
      for (let j = 0; j < aiCount; j++) {
        seats.push('<span class="lineup-seat-pill is-ai">🤖 電腦 ' + (j + 1) + '</span>');
      }
      summaryEl.innerHTML =
        `<div>🎮 共 ${total} 人 ＝ 👤 ${humans} 位玩家 ＋ 🤖 ${aiCount} 位電腦</div>` +
        `<div class="lineup-icons-row">${seats.join('')}</div>`;
    }
  }

  function showHomeView(viewName) {
    currentHomeView = viewName;
    const idMap = {
      start: 'view-start',
      setup: 'view-newgame-setup',
      players: 'view-newgame-players',
      rules: 'view-newgame-rules',
      charpick: 'view-char-picker',
      confirm: 'view-setup-confirm',
      saves: 'tab-saves',
      lan: 'tab-lan',
      maps: 'tab-maps'
    };
    const isWizardScreen = ['start', 'setup', 'players', 'rules', 'charpick', 'confirm'].indexOf(viewName) >= 0;
    const hs = $('homeScreen');
    if (hs) {
      hs.classList.toggle('wizard-locked', isWizardScreen);
      hs.scrollTop = 0;
    }

    document.querySelectorAll('.home-view').forEach(function (el) {
      el.classList.add('hidden');
    });
    const targetId = idMap[viewName] || 'view-start';
    const target = $(targetId);
    if (target) target.classList.remove('hidden');

    if (viewName === 'start' || viewName === 'confirm') {
      returnToConfirmFrom = null;
    }
    if ($('btnProceedPlayersSetup')) {
      $('btnProceedPlayersSetup').textContent = (returnToConfirmFrom === 'setup')
        ? '✅ 地圖改好了，回到確認頁 →'
        : '👥 下一步：選擇幾人遊戲 →';
    }
    if ($('btnProceedCharPick')) {
      $('btnProceedCharPick').textContent = (returnToConfirmFrom === 'rules')
        ? '✅ 玩法改好了，回到確認頁 →'
        : '🎭 下一步：挑選 3D 特色角色 →';
    }

    if (viewName === 'start' || viewName === 'saves') renderHomeSaveSlots();
    if (viewName === 'setup') {
      renderMapGrid();
      setTimeout(function () {
        const m = window.TCRich.Maps.getById(selectedMapId) || window.TCRich.Maps.getAll()[0];
        if (m) drawMapPreview(m);
      }, 45);
    }
    if (viewName === 'players') renderPlayersSetupView();
    if (viewName === 'rules') renderRulesSetupView();
    if (viewName === 'confirm') renderSetupConfirmView();
    if (viewName === 'maps') renderCustomMapsWorkshop();

    if (viewName === 'lan') {
      updateLanIpBadge();
      MP.startDiscovery();
    } else {
      MP.stopDiscovery();
    }

    if (viewName === 'charpick') {
      const C3D = window.TCRich.Char3DViewer;
      if (C3D && !char3dMounted && $('char3dCanvas')) {
        C3D.mount($('char3dCanvas'));
        char3dMounted = true;
      }
      renderCharShowcaseCard(false);
      if (C3D) {
        setTimeout(function () { C3D.resize(); }, 40);
      }
    }
  }

  function stepBackFromCharPicker() {
    A.play('click');
    if (pickState.currentSlot > 0) {
      pickState.currentSlot -= 1;
      const prevCid = pickState.chosenChars[pickState.currentSlot];
      const prevIdx = prevCid
        ? window.TCRich.CHARACTERS.findIndex(function (c) { return c.id === prevCid; })
        : -1;
      if (prevIdx >= 0) {
        pickState.browseIndex = prevIdx;
      } else {
        const firstFree = window.TCRich.CHARACTERS.findIndex(function (c) {
          return pickState.chosenChars.slice(0, pickState.currentSlot).indexOf(c.id) === -1;
        });
        if (firstFree >= 0) pickState.browseIndex = firstFree;
      }
      userEditedNameForSlot = false;
      renderCharShowcaseCard(false);
    } else {
      showHomeView('rules');
    }
  }

  function stepBackFromConfirm() {
    A.play('click');
    const total = pickState.totalPlayers || 4;
    const restoreSlot = (typeof pickState.returnSlotFromConfirm === 'number')
      ? Math.max(0, Math.min(total - 1, pickState.returnSlotFromConfirm))
      : Math.max(0, total - 1);
    pickState.currentSlot = restoreSlot;
    const cid = pickState.chosenChars[restoreSlot];
    const idx = cid
      ? window.TCRich.CHARACTERS.findIndex(function (c) { return c.id === cid; })
      : -1;
    if (idx >= 0) {
      pickState.browseIndex = idx;
    } else {
      const firstFree = window.TCRich.CHARACTERS.findIndex(function (c) {
        return pickState.chosenChars.slice(0, restoreSlot).indexOf(c.id) === -1;
      });
      if (firstFree >= 0) pickState.browseIndex = firstFree;
    }
    userEditedNameForSlot = false;
    showHomeView('charpick');
  }

  function startCharPickerFlow() {
    const total = Math.max(2, Math.min(8, Number($('totalPlayersSelect').value) || 4));
    const humansCount = Math.max(1, Math.min(total, Number($('humanPlayersSelect').value) || 1));
    pickState = {
      totalPlayers: total,
      humansCount: humansCount,
      currentSlot: 0,
      chosenChars: [],
      chosenNames: [],
      browseIndex: 0,
      returnSlotFromConfirm: null
    };
    userEditedNameForSlot = false;
    showHomeView('charpick');
  }

  function switchShowcaseChar(delta) {
    const chars = window.TCRich.CHARACTERS;
    if (!chars || chars.length === 0) return;
    pickState.browseIndex = (pickState.browseIndex + delta + chars.length) % chars.length;
    A.play('click');
    renderCharShowcaseCard(false);
    triggerSwipeAnim($('charShowcaseCard'), delta);
  }

  function launchFromCharPickState() {
    const total = pickState.totalPlayers || Number($('totalPlayersSelect').value) || 4;
    const humansCount = Math.min(total, pickState.humansCount || 1);
    const humans = [];
    for (let i = 0; i < humansCount; i++) {
      const cid = pickState.chosenChars[i] || window.TCRich.CHARACTERS[i % window.TCRich.CHARACTERS.length].id;
      const ch = window.TCRich.getCharacterById(cid);
      const pName = pickState.chosenNames[i] || defaultSlotName(ch, i, humansCount);
      humans.push({ name: pName, charId: cid, peerId: 'local' });
    }
    const ais = [];
    for (let j = humansCount; j < total; j++) {
      const cid = pickState.chosenChars[j];
      if (cid) {
        const ch = window.TCRich.getCharacterById(cid);
        ais.push({
          charId: cid,
          name: pickState.chosenNames[j] || (ch.name + ' (電腦)')
        });
      } else {
        ais.push(null);
      }
    }
    startNewLocalGame(humans, ais);
  }

  function renderSetupConfirmView() {
    const m = window.TCRich.Maps.getById(selectedMapId) || window.TCRich.Maps.getAll()[0];
    const total = pickState.totalPlayers || Math.max(2, Math.min(8, Number($('totalPlayersSelect').value) || 4));
    const humansCount = Math.min(total, pickState.humansCount || Number($('humanPlayersSelect').value) || 1);
    const aiCount = total - humansCount;
    const diffKey = ($('difficultySelect') && $('difficultySelect').value) || 'easy';
    const diffMeta = DIFFICULTY_META[diffKey] || DIFFICULTY_META.easy;
    const presetKey = ($('presetSelect') && $('presetSelect').value) || (selectedSimpleMode ? 'simple' : 'standard');
    const presetMeta = (E.PRESETS && E.PRESETS[presetKey]) || E.PRESETS.simple || { label: '親子輕鬆局', maxRounds: 20, targetNetWorth: 120000 };

    const gridEl = $('confirmSettingsGrid');
    if (gridEl) {
      gridEl.innerHTML = `
        <button class="confirm-setting-tile" type="button" data-confirm-jump="setup">
          <span class="confirm-tile-head">
            <span class="confirm-tile-label">🗺️ 戰場地圖</span>
            <span class="confirm-tile-edit">✎ 修改</span>
          </span>
          <span class="confirm-tile-value">${m ? m.name : '台灣大地圖'}</span>
          <span class="confirm-tile-sub">${m ? (m.tiles.length + ' 格大富翁') : ''}</span>
        </button>

        <button class="confirm-setting-tile" type="button" data-confirm-jump="players">
          <span class="confirm-tile-head">
            <span class="confirm-tile-label">👥 參戰人數</span>
            <span class="confirm-tile-edit">✎ 修改</span>
          </span>
          <span class="confirm-tile-value">共 ${total} 人對戰</span>
          <span class="confirm-tile-sub">👤 ${humansCount} 位玩家 ＋ 🤖 ${aiCount} 位電腦</span>
        </button>

        <button class="confirm-setting-tile" type="button" data-confirm-jump="rules">
          <span class="confirm-tile-head">
            <span class="confirm-tile-label">🧸 玩法與難度</span>
            <span class="confirm-tile-edit">✎ 修改</span>
          </span>
          <span class="confirm-tile-value">${selectedSimpleMode ? '🧸 輕鬆簡單版' : '🏆 經典進階版'}</span>
          <span class="confirm-tile-sub">${diffMeta.label}</span>
        </button>

        <button class="confirm-setting-tile" type="button" data-confirm-jump="rules">
          <span class="confirm-tile-head">
            <span class="confirm-tile-label">⏱️ 比賽局數</span>
            <span class="confirm-tile-edit">✎ 修改</span>
          </span>
          <span class="confirm-tile-value">${presetMeta.label}</span>
          <span class="confirm-tile-sub">${presetMeta.maxRounds} 回合・目標 $${Math.round((presetMeta.targetNetWorth || 120000) / 10000)} 萬</span>
        </button>
      `;

      gridEl.querySelectorAll('[data-confirm-jump]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          A.play('click');
          const dest = btn.getAttribute('data-confirm-jump') || 'setup';
          returnToConfirmFrom = (dest === 'setup' || dest === 'rules') ? dest : null;
          showHomeView(dest);
        });
      });
    }

    if ($('confirmRosterTitle')) {
      $('confirmRosterTitle').textContent = '👥 參戰角色陣容（' + total + ' 人）';
    }

    const rosterEl = $('confirmRosterGrid');
    if (rosterEl) {
      const items = [];
      for (let i = 0; i < total; i++) {
        const isAi = i >= humansCount;
        const roleLabel = isAi ? ('🤖 電腦 ' + (i - humansCount + 1)) : ('👤 玩家 ' + (i + 1));
        const cid = pickState.chosenChars[i];
        if (cid) {
          const ch = window.TCRich.getCharacterById(cid);
          const displayName = pickState.chosenNames[i] || defaultSlotName(ch, i, humansCount);
          items.push(`
            <div class="confirm-roster-item${isAi ? ' is-ai' : ''}" style="border-color:${ch.color};">
              <div class="confirm-roster-emoji" style="border-color:${ch.color};">${ch.emoji}</div>
              <div class="confirm-roster-body">
                <span class="confirm-roster-role">${roleLabel}・${ch.name}</span>
                <span class="confirm-roster-name">${displayName}</span>
              </div>
            </div>
          `);
        } else {
          items.push(`
            <div class="confirm-roster-item is-ai">
              <div class="confirm-roster-emoji">🎲</div>
              <div class="confirm-roster-body">
                <span class="confirm-roster-role">${roleLabel}</span>
                <span class="confirm-roster-name">系統隨機指定</span>
              </div>
            </div>
          `);
        }
      }
      rosterEl.innerHTML = items.join('');
    }
  }

  function advanceOrFinishCharPick() {
    const chars = window.TCRich.CHARACTERS;
    if (pickState.currentSlot + 1 < pickState.totalPlayers) {
      pickState.currentSlot += 1;
      userEditedNameForSlot = false;
      const nextIdx = chars.findIndex(function (c) {
        return pickState.chosenChars.slice(0, pickState.currentSlot).indexOf(c.id) === -1;
      });
      if (nextIdx >= 0) pickState.browseIndex = nextIdx;
      renderCharShowcaseCard(false);
    } else {
      pickState.returnSlotFromConfirm = pickState.currentSlot;
      showHomeView('confirm');
    }
  }

  function renderCharShowcaseCard(shouldSpeak) {
    const chars = window.TCRich.CHARACTERS;
    if (!chars || chars.length === 0) return;
    const ch = chars[pickState.browseIndex] || chars[0];
    const slot = pickState.currentSlot;
    const totalHumans = pickState.humansCount;
    const totalPlayers = pickState.totalPlayers || totalHumans;
    const isAiSlot = slot >= totalHumans;
    const aiNum = slot - totalHumans + 1;
    const remAiCount = totalPlayers - slot;

    if (isAiSlot) {
      $('charPickPrompt').textContent = '🤖 幫電腦 ' + aiNum + ' 選角色';
    } else if (totalHumans > 1) {
      $('charPickPrompt').textContent = '🎭 玩家 ' + (slot + 1) + ' 選角（' + (slot + 1) + '/' + totalHumans + '）';
    } else {
      $('charPickPrompt').textContent = '🎭 挑選你的 3D 角色';
    }

    $('charIndexBadge').textContent = '4/5・' + (pickState.browseIndex + 1) + '/' + chars.length;
    if ($('btnBackToSetup')) {
      $('btnBackToSetup').textContent = slot > 0
        ? ('← 重選' + slotLabel(slot - 1, totalHumans))
        : '← 上一頁';
    }
    $('btnRepickPrevPlayer').classList.toggle('hidden', slot <= 0);

    // Picked seats strip (Humans + AI)
    const barEl = $('pickedPlayersBar');
    if (barEl && totalPlayers > 1) {
      const slotsHtml = [];
      for (let i = 0; i < totalPlayers; i++) {
        const aiSeat = i >= totalHumans;
        const prefix = aiSeat ? ('🤖 電腦' + (i - totalHumans + 1)) : ('👤 玩家' + (i + 1));
        const aiCls = aiSeat ? ' is-ai' : '';
        if (i < slot) {
          const cid = pickState.chosenChars[i];
          if (cid) {
            const pickedCh = window.TCRich.getCharacterById(cid);
            slotsHtml.push('<span class="picked-slot-pill is-done' + aiCls + '">✓ ' + prefix + '：' + pickedCh.emoji + pickedCh.name + '</span>');
          } else {
            slotsHtml.push('<span class="picked-slot-pill is-done' + aiCls + '">✓ ' + prefix + '：🎲隨機</span>');
          }
        } else if (i === slot) {
          slotsHtml.push('<span class="picked-slot-pill is-picking' + aiCls + '">▶ ' + prefix + '</span>');
        } else {
          slotsHtml.push('<span class="picked-slot-pill' + aiCls + '">' + prefix + '</span>');
        }
      }
      barEl.innerHTML = slotsHtml.join('');
      barEl.classList.remove('hidden');
      const pickingPill = barEl.querySelector('.is-picking');
      if (pickingPill && pickingPill.scrollIntoView) {
        pickingPill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    } else if (barEl) {
      barEl.classList.add('hidden');
    }

    // Check if already chosen by an earlier human or AI slot (ignore null random slots)
    const takenByIdx = pickState.chosenChars.slice(0, slot).findIndex(function (cid) {
      return cid && cid === ch.id;
    });
    const isTaken = takenByIdx >= 0;

    // Right info panel
    const cardEl = $('charShowcaseCard');
    if (cardEl) cardEl.style.borderColor = ch.color;
    $('charCardTitle').textContent = ch.title;
    $('charCardTitle').style.borderColor = ch.color;
    $('charCardName').textContent = ch.emoji + ' ' + ch.name;
    $('charCardQuote').textContent = '「' + ch.catchphrase + '」';
    $('charCardSkillName').textContent = ch.skillName;
    $('charCardSkillDesc').textContent = ch.skillDesc;

    const takenBadge = $('charTakenBadge');
    if (isTaken) {
      takenBadge.textContent = '⚠️ 已由' + slotLabel(takenByIdx, totalHumans) + '選取';
      takenBadge.classList.remove('hidden');
    } else {
      takenBadge.classList.add('hidden');
    }

    // Specialty trait bars
    const traits = getCharacterTraits(ch);
    $('charCardTraits').innerHTML = traits.map(function (t) {
      return `
        <div class="char-stat-row">
          <span>${t.label}</span>
          <div class="char-stat-track">
            <div class="char-stat-fill" style="width:${t.val}%;background:${t.color};"></div>
          </div>
          <span style="text-align:right;color:#f8fafc;">${t.val}</span>
        </div>
      `;
    }).join('');

    if ($('btnPreviewVoice')) {
      $('btnPreviewVoice').textContent = '🗣️ ' + ((ch.voice && ch.voice.label) ? ('試聽・' + ch.voice.label) : '試聽角色語音');
    }

    // Name input & label
    if ($('charNameLabel')) {
      $('charNameLabel').textContent = isAiSlot ? ('🤖 電腦 ' + aiNum + ' 名稱') : '👤 玩家暱稱';
    }
    const nameInput = $('charPlayerNameInput');
    if (nameInput && !userEditedNameForSlot) {
      nameInput.value = defaultSlotName(ch, slot, totalHumans);
    }

    // Confirm button
    const confirmBtn = $('btnConfirmCharPick');
    if (isTaken) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = '⚠️ 已被' + slotLabel(takenByIdx, totalHumans) + '選走';
    } else {
      confirmBtn.disabled = false;
      if (slot === totalPlayers - 1) {
        confirmBtn.textContent = isAiSlot
          ? ('✅ 指定電腦 ' + aiNum + ' → 確認設定')
          : '✅ 角色選好 → 確認設定';
      } else if (slot === totalHumans - 1) {
        confirmBtn.textContent =
          totalHumans === 1
            ? '✅ 確認角色 → 選電腦'
            : ('✅ 玩家 ' + (slot + 1) + ' 確認 → 選電腦');
      } else if (isAiSlot) {
        confirmBtn.textContent = '✅ 指定電腦 ' + aiNum + ' → 電腦 ' + (aiNum + 1);
      } else {
        confirmBtn.textContent = '✅ 確認玩家 ' + (slot + 1) + ' → 玩家 ' + (slot + 2);
      }
    }

    // AI quick random row (visible when picking for any PC opponent)
    const aiRow = $('charAiQuickRow');
    if (aiRow) {
      aiRow.classList.toggle('hidden', !isAiSlot);
      if (isAiSlot) {
        if ($('btnAiRandomOne')) {
          $('btnAiRandomOne').textContent = slot === totalPlayers - 1
            ? ('🎲 電腦 ' + aiNum + ' 隨機 → 確認頁')
            : ('🎲 電腦 ' + aiNum + ' 隨機');
        }
        if ($('btnAiRandomAll')) {
          $('btnAiRandomAll').classList.toggle('hidden', remAiCount <= 1);
          $('btnAiRandomAll').textContent = '⚡ 剩下 ' + remAiCount + ' 位電腦全隨機 → 確認頁';
        }
      }
    }

    // Bottom quick-jump character dots (single horizontal row)
    const dotsEl = $('charDotsBar');
    dotsEl.innerHTML = chars.map(function (c, idx) {
      const takenIdx = pickState.chosenChars.slice(0, slot).findIndex(function (cid) {
        return cid && cid === c.id;
      });
      const cls = 'char-dot-btn' + (idx === pickState.browseIndex ? ' active' : '') + (takenIdx >= 0 ? ' taken' : '');
      const tag = takenIdx >= 0
        ? (takenIdx < totalHumans ? (' P' + (takenIdx + 1)) : (' AI' + (takenIdx - totalHumans + 1)))
        : '';
      return `<button class="${cls}" type="button" data-char-dot="${idx}" title="${c.name}">${c.emoji}<span>${c.name.slice(0, 3)}${tag}</span></button>`;
    }).join('');

    dotsEl.querySelectorAll('[data-char-dot]').forEach(function (b) {
      b.addEventListener('click', function () {
        pickState.browseIndex = Number(b.getAttribute('data-char-dot')) || 0;
        A.play('click');
        renderCharShowcaseCard(false);
      });
    });

    const activeDot = dotsEl.querySelector('.char-dot-btn.active');
    if (activeDot && activeDot.scrollIntoView) {
      activeDot.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }

    // Update 3D turntable viewer on left half of card
    const C3D = window.TCRich.Char3DViewer;
    if (C3D) {
      C3D.setCharacter(ch);
      if ($('btnAngleSpin')) $('btnAngleSpin').classList.toggle('btn-active', C3D.isAutoSpin());
    }

    if (shouldSpeak) {
      A.speak(ch.catchphrase, ch.voice);
    }
  }

  function confirmCurrentCharPick() {
    const chars = window.TCRich.CHARACTERS;
    const ch = chars[pickState.browseIndex] || chars[0];
    const slot = pickState.currentSlot;
    if (pickState.chosenChars.slice(0, slot).indexOf(ch.id) >= 0) return;

    const rawName = ($('charPlayerNameInput') && $('charPlayerNameInput').value.trim()) || defaultSlotName(ch, slot, pickState.humansCount);
    pickState.chosenChars[slot] = ch.id;
    pickState.chosenNames[slot] = rawName;

    A.play('coin');
    if (slot < pickState.humansCount) {
      A.speak(ch.catchphrase, ch.voice);
    }
    advanceOrFinishCharPick();
  }

  function pickRandomCurrentAi() {
    const slot = pickState.currentSlot;
    if (slot < pickState.humansCount) return;
    pickState.chosenChars[slot] = null;
    pickState.chosenNames[slot] = null;
    A.play('click');
    advanceOrFinishCharPick();
  }

  function pickRandomAllRemainingAi() {
    const slot = pickState.currentSlot;
    const total = pickState.totalPlayers || pickState.humansCount;
    for (let i = Math.max(slot, pickState.humansCount); i < total; i++) {
      pickState.chosenChars[i] = null;
      pickState.chosenNames[i] = null;
    }
    pickState.returnSlotFromConfirm = slot;
    A.play('coin');
    showHomeView('confirm');
  }

  function renderHomeSaveSlots() {
    const slots = S.listSlots();
    const autoSlot = slots[0];
    const savedCount = slots.filter(function (sl) { return !!sl.meta; }).length;

    if ($('btnQuickResume')) {
      $('btnQuickResume').classList.toggle('hidden', !(autoSlot && autoSlot.meta));
    }
    if ($('btnMenuQuickResume')) {
      $('btnMenuQuickResume').classList.toggle('hidden', !(autoSlot && autoSlot.meta));
    }
    if ($('startSaveBadge')) {
      if (autoSlot && autoSlot.meta) {
        $('startSaveBadge').textContent = '已有自動存檔｜' + autoSlot.meta.mapName + ' 第' + autoSlot.meta.round + '回';
      } else if (savedCount > 0) {
        $('startSaveBadge').textContent = '已有 ' + savedCount + ' 筆本機存檔可載入';
      } else {
        $('startSaveBadge').textContent = '尚無本機存檔・支援 JSON 匯入';
      }
    }

    $('homeSaveSlotsList').innerHTML = slots.map(function (sl) {
      if (!sl.meta) {
        return `<div class="save-slot"><div><b>${sl.label}</b><div style="font-size:12px;color:#64748b;">尚無存檔資料</div></div></div>`;
      }
      const d = new Date(sl.meta.savedAt);
      return `
        <div class="save-slot">
          <div>
            <b>${sl.label}</b> — <span style="color:#facc15;">${sl.meta.mapName}</span> (${sl.meta.presetName})
            <div style="font-size:12px;color:#cbd5e1;">第 ${sl.meta.round}/${sl.meta.maxRounds} 回合｜${sl.meta.playerCount}人局｜領先：${sl.meta.leaderName} (${E.formatMoney(sl.meta.leaderWorth)})</div>
            <div style="font-size:11px;color:#94a3b8;">存檔時間：${d.toLocaleString('zh-TW')}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-green" data-load-slot="${sl.slotId}">▶️ 載入</button>
            <button class="btn btn-sm btn-cyan" data-export-slot="${sl.slotId}">⬇️ 匯出</button>
            <button class="btn btn-sm btn-danger" data-del-slot="${sl.slotId}">🗑️</button>
          </div>
        </div>
      `;
    }).join('');

    $('homeSaveSlotsList').querySelectorAll('[data-load-slot]').forEach(function (b) {
      b.addEventListener('click', function () {
        const data = S.loadFromSlot(b.getAttribute('data-load-slot'));
        if (data && data.state) { A.play('coin'); launchLoadedState(data.state); }
      });
    });
    $('homeSaveSlotsList').querySelectorAll('[data-export-slot]').forEach(function (b) {
      b.addEventListener('click', function () {
        const data = S.loadFromSlot(b.getAttribute('data-export-slot'));
        if (data && data.state) downloadTextFile('TCRich_Save_' + Date.now() + '.json', S.exportJson(data.state));
      });
    });
    $('homeSaveSlotsList').querySelectorAll('[data-del-slot]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.deleteSlot(b.getAttribute('data-del-slot'));
        renderHomeSaveSlots();
      });
    });
  }

  function renderCustomMapsWorkshop() {
    const editor = $('customMapJsonEditor');
    if (!editor.value.trim()) editor.value = JSON.stringify(window.TCRich.Maps.getTemplate(), null, 2);
    const customs = window.TCRich.Maps.getAll().filter(function (m) { return m.isCustom; });
    const listEl = $('customMapsManageList');
    if (customs.length === 0) {
      listEl.innerHTML = '<div style="font-size:12px;color:#94a3b8;">目前尚未匯入自訂地圖。你可以按上方「一鍵載入桃園市範例」體驗隨時新增大地圖！</div>';
      return;
    }
    listEl.innerHTML = '<div style="font-size:13px;font-weight:800;color:#38bdf8;margin-bottom:6px;">已安裝的自訂地圖：</div>' +
      customs.map(function (m) {
        return `
          <div class="save-slot">
            <div><b>🗺️ ${m.name}</b> <span class="map-badge">${m.badge}</span><div style="font-size:11px;color:#94a3b8;">${m.description}</div></div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm btn-green" data-play-custom="${m.id}">選用此地圖</button>
              <button class="btn btn-sm btn-danger" data-del-custom="${m.id}">刪除</button>
            </div>
          </div>
        `;
      }).join('');

    listEl.querySelectorAll('[data-play-custom]').forEach(function (b) {
      b.addEventListener('click', function () {
        selectedMapId = b.getAttribute('data-play-custom');
        renderMapGrid();
        showHomeView('setup');
      });
    });
    listEl.querySelectorAll('[data-del-custom]').forEach(function (b) {
      b.addEventListener('click', function () {
        window.TCRich.Maps.removeCustomMap(b.getAttribute('data-del-custom'));
        if (selectedMapId === b.getAttribute('data-del-custom')) selectedMapId = 'grand_taiwan';
        renderMapGrid();
        renderCustomMapsWorkshop();
      });
    });
  }

  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ==================== LAN MULTIPLAYER UI ====================
  function updateLanIpBadge() {
    let ipText = '網頁端';
    if (window.AndroidBridge && typeof window.AndroidBridge.getDeviceIp === 'function') {
      try {
        const ip = window.AndroidBridge.getDeviceIp();
        ipText = ip ? ('本機 Wi-Fi IP: ' + ip) : '請連接 Wi-Fi';
      } catch (e) {}
    } else if (window.location && window.location.hostname) {
      ipText = '伺服器: ' + window.location.host;
    }
    $('lanMyIpBadge').textContent = ipText;
  }

  function renderDiscoveredLanRooms(rooms) {
    const el = $('lanDiscoveredList');
    if (!rooms || rooms.length === 0) {
      el.innerHTML = '<div style="color:#94a3b8;">尚未掃描到房間。請確認雙方連上同一個 Wi-Fi，或由其中一方點擊「建立 Wi-Fi 房間」！</div>';
      return;
    }
    el.innerHTML = rooms.map(function (rm) {
      const mapObj = window.TCRich.Maps.getById(rm.mapId);
      return `
        <div class="lan-room-item">
          <div>
            <b style="color:#facc15;">🏠 ${rm.roomName}</b>
            <div style="font-size:12px;color:#cbd5e1;">地圖：${mapObj ? mapObj.name : rm.mapId}｜位址：${rm.ip}:${rm.port}｜人數：${rm.playerCount || 1} 人</div>
          </div>
          <button class="btn btn-sm btn-green" data-join-ip="${rm.ip}:${rm.port}">⚡ 一鍵加入</button>
        </div>
      `;
    }).join('');

    el.querySelectorAll('[data-join-ip]').forEach(function (b) {
      b.addEventListener('click', function () {
        MP.joinRoom(b.getAttribute('data-join-ip'), 8765, $('lanNameInput').value.trim() || '參戰玩家', $('lanCharSelect').value || 'meifeng');
      });
    });
  }

  function renderActiveLanRoom(room) {
    if (!room) { $('lanActiveRoomCard').classList.add('hidden'); return; }
    $('lanActiveRoomCard').classList.remove('hidden');
    $('lanRoomTitleDisplay').textContent = '🏠 房間：' + (room.roomName || '台灣大富翁') + (MP.isHost() ? '（你是房主）' : '（已連線）');
    $('lanShareBanner').innerHTML = MP.isHost()
      ? `✅ 房間已開啟並自動在同 Wi-Fi 廣播！<br/>📱 <b>Android 好友</b>可直接於下方列表一鍵加入。<br/>💻 <b>電腦 / iPhone 瀏覽器好友</b>連同一個 Wi-Fi 打開：<b style="color:#fde047;user-select:text;">${room.hostUrl}</b> 即可同步開玩！`
      : `✅ 已連上房主房間！請等待房主按下「開始連線對戰」，剩下空位將由電腦自動補齊代管。`;

    $('lanRoomPlayersList').innerHTML = (room.players || []).map(function (pl) {
      const ch = window.TCRich.getCharacterById(pl.charId);
      return `
        <div class="hud-pill" style="display:flex;align-items:center;gap:6px;border-color:${ch.color};">
          <img src="${ch.avatar}" style="width:22px;height:22px;border-radius:50%;" />
          <span>${pl.name} (${ch.name})${pl.isHost ? ' 👑' : ''}</span>
        </div>
      `;
    }).join('');

    $('lanHostControls').classList.toggle('hidden', !MP.isHost());
  }

  // ==================== GAME LAUNCH & UI SYNC ====================
  function startNewLocalGame(humans, ais) {
    MP.disconnect();
    const total = Number($('totalPlayersSelect').value) || 4;
    const presetId = $('presetSelect').value || (selectedSimpleMode ? 'simple' : 'standard');
    const difficulty = ($('difficultySelect') && $('difficultySelect').value) || (selectedSimpleMode ? 'easy' : 'normal');

    const newState = E.createGameState({
      mapId: selectedMapId,
      presetId: presetId,
      difficulty: difficulty,
      simpleMode: selectedSimpleMode,
      totalPlayers: total,
      humans: humans,
      ais: ais || []
    });
    launchLoadedState(newState);
    const first = newState.players[0];
    if (E.isSimpleMode(newState)) {
      showEventBanner('🧸 輕鬆簡單版開玩！點大按鈕「🎲 擲骰子！」就能出發買房子囉！');
    } else {
      showEventBanner('🎉 歡迎來到《' + newState.mapName + '》！拖曳可瀏覽全島地形，點擊小地圖可快速跳轉！');
    }
    showSpeechAndWait(first, '台灣大富翁開戰啦！' + window.TCRich.getCharacterById(first.charId).catchphrase);
  }

  function launchLoadedState(loadedState) {
    // Backward-compatibility normalization for older saves
    if (loadedState.settings && !loadedState.settings.difficulty) {
      loadedState.settings.difficulty = 'normal';
    }
    loadedState.players.forEach(function (p) {
      if (typeof p.points !== 'number') p.points = 30;
      if (typeof p.bankDeposit !== 'number') p.bankDeposit = 0;
      if (p.dir !== -1 && p.dir !== 1) p.dir = 1;
      if (typeof p.lastPos === 'undefined') p.lastPos = null;
      if (typeof p.selectedDiceCount !== 'number') p.selectedDiceCount = 1;
      if (typeof p.hospitalTurns !== 'number') p.hospitalTurns = 0;
      if (typeof p.god === 'undefined') p.god = null;
    });
    // Backfill graph topology for older saves if tile count matches built-in map
    const mapDef = window.TCRich.Maps && window.TCRich.Maps.getById(loadedState.mapId);
    if (mapDef && Array.isArray(loadedState.tiles) && loadedState.tiles.length === mapDef.tiles.length) {
      loadedState.tiles.forEach(function (t, i) {
        const ref = mapDef.tiles[i];
        if (!Array.isArray(t.next) || t.next.length === 0) t.next = ref.next ? ref.next.slice() : [(i + 1) % loadedState.tiles.length];
        if (!Array.isArray(t.prev) || t.prev.length === 0) t.prev = ref.prev ? ref.prev.slice() : [(i - 1 + loadedState.tiles.length) % loadedState.tiles.length];
        if (typeof t.isFork === 'undefined') t.isFork = !!ref.isFork;
        if (typeof t.isBranch === 'undefined') t.isBranch = !!ref.isBranch;
        if (!t.branchLabels && ref.branchLabels) t.branchLabels = Object.assign({}, ref.branchLabels);
      });
    }
    if (!loadedState.lottery) {
      loadedState.lottery = { jackpot: 12000, ticketPrice: 1000, nextDrawRound: (loadedState.round || 1) + 4, tickets: {}, lastDrawText: null };
    } else if (Array.isArray(loadedState.lottery.tickets)) {
      loadedState.lottery.tickets = {};
    }
    if (!loadedState.lottery.ticketPrice) loadedState.lottery.ticketPrice = 1000;
    if (!Array.isArray(loadedState.boardGods)) {
      loadedState.boardGods = [];
      E.spawnBoardGods(loadedState, 3);
    }

    state = loadedState;
    remoteDiceOverride = null;
    pendingCardPick = null;
    isAnimatingMove = false;
    turnLock = false;
    inspectPlayerCursor = null;
    if ($('btnCamFollow')) $('btnCamFollow').textContent = '📍人物';
    clearTimeout(aiTimer);

    $('homeScreen').classList.add('hidden');
    $('gameScreen').classList.remove('hidden');
    R.init($('boardCanvas'), onBoardTileClicked);
    R.setState(state);
    R.resize();
    R.focusOnPlayer(state.currentPlayerIndex, true);
    syncUI();
    scheduleAiIfNeeded();
  }

  function canLocalControlCurrentPlayer() {
    if (!state || state.phase === 'game_over' || state.paused || isAnimatingMove || turnLock) return false;
    const cur = state.players[state.currentPlayerIndex];
    if (!cur || cur.bankrupt || E.isControlledByAI(cur)) return false;
    if (MP.isOnline()) return cur.peerId === MP.getPeerId();
    return true;
  }

  function isHostOrOffline() {
    return !MP.isOnline() || MP.isHost();
  }

  function broadcastIfHost() {
    if (MP.isOnline() && MP.isHost()) MP.broadcastState(state);
  }

  function getMyDisplayPlayer() {
    if (!state) return null;
    const cur = state.players[state.currentPlayerIndex];
    if (MP.isOnline()) {
      const mine = state.players.find(function (p) { return p.peerId === MP.getPeerId(); });
      if (mine) return mine;
    } else if (cur && cur.isAI) {
      const firstHuman = state.players.find(function (p) { return !p.isAI && !p.bankrupt; });
      if (firstHuman) return firstHuman;
    }
    return cur;
  }

  function syncUI() {
    if (!state) return;
    R.setState(state);
    const map = window.TCRich.Maps.getById(state.mapId);
    const cur = state.players[state.currentPlayerIndex];
    const simple = E.isSimpleMode(state);
    const mult = E.getInflationMultiplier(state);

    $('gameScreen').classList.toggle('simple-mode', simple);

    $('hudMapName').textContent = '🇹🇼 ' + map.name;
    $('hudRoundInfo').textContent = simple
      ? ('第 ' + state.round + '/' + state.settings.maxRounds + ' 回')
      : ('R' + state.round + '/' + state.settings.maxRounds);
    if (state.lottery && $('hudLotteryPill')) {
      const remDraw = Math.max(1, state.lottery.nextDrawRound - state.round);
      $('hudLotteryPill').textContent = '🎰 樂透 ' + E.formatMoney(state.lottery.jackpot) + ' (' + remDraw + '回開)';
    }
    if ($('hudNewsTicker')) {
      $('hudNewsTicker').textContent = '📺 ' + (state.newsHeadline || '台灣大富翁財經快報：全島地產熱戰中！');
    }

    if (mult > 1 && !simple) {
      $('hudInflation').textContent = '🔥 通膨x' + mult;
      $('hudInflation').classList.remove('hidden');
    } else {
      $('hudInflation').classList.add('hidden');
    }

    if (MP.isOnline()) {
      $('hudNetBadge').classList.remove('hidden');
      $('hudNetBadge').textContent = MP.isHost() ? '📡 房主' : '📡 連線';
    } else {
      $('hudNetBadge').classList.add('hidden');
    }

    $('btnPauseToggle').textContent = state.paused ? '▶️' : '⏸️';
    $('btnPauseToggle').classList.toggle('btn-active', state.paused);
    $('pauseOverlay').classList.toggle('hidden', !state.paused);

    const myPlayer = getMyDisplayPlayer();
    if (myPlayer && !myPlayer.isAI) {
      $('btnAiTakeover').classList.toggle('btn-active', !!myPlayer.aiTakeover);
      $('btnAiTakeover').textContent = myPlayer.aiTakeover ? '🤖代管' : '🤖';
    }
    $('btnSpeedToggle').textContent = '⏩ ' + speedFactor() + 'x';
    $('cardCountBadge').textContent = myPlayer ? myPlayer.cards.length : 0;
    $('myPointsBadge').textContent = myPlayer ? (myPlayer.points || 0) : 0;

    // Dice & Vehicle Selector Buttons (1=走路, 2=騎機車, 3=開車)
    const canAct = canLocalControlCurrentPlayer() && state.phase === 'waiting_roll';
    const dPlayer = cur || myPlayer;
    const selDice = simple ? 1 : (dPlayer ? Math.min(dPlayer.selectedDiceCount || 1, E.getMaxDiceForPlayer(dPlayer)) : 1);
    const isTrapped = !!(cur && (cur.jailTurns > 0 || cur.hospitalTurns > 0));

    $('btnDice1').classList.toggle('btn-active', selDice === 1);
    $('btnDice1').disabled = !canAct || isTrapped;

    const hasScooter = !!(dPlayer && dPlayer.hasScooter);
    $('btnDice2').textContent = hasScooter ? '🛵 2骰' : '🔒 機車60';
    $('btnDice2').classList.toggle('btn-active', hasScooter && selDice === 2);
    $('btnDice2').disabled = !canAct || isTrapped;

    const hasCar = !!(dPlayer && dPlayer.hasCar);
    $('btnDice3').textContent = hasCar ? '🚗 3骰' : '🔒 跑車130';
    $('btnDice3').classList.toggle('btn-active', hasCar && selDice === 3);
    $('btnDice3').disabled = !canAct || isTrapped;

    // Kid-Friendly Turn Guide Hint Banner (shown in Simple Mode)
    const hintEl = $('turnGuideHint');
    if (hintEl) {
      if (canAct) {
        hintEl.classList.remove('is-waiting');
        if (cur && cur.jailTurns > 0) {
          hintEl.textContent = '⛓️ 在休息區停 1 回合！點「🔓 付錢離開」或擲骰子';
        } else if (cur && cur.hospitalTurns > 0) {
          hintEl.textContent = '🏥 在醫院休息中，點下面按鈕繼續！';
        } else if (remoteDiceOverride) {
          hintEl.textContent = '🎯 遙控骰子好了！點大按鈕走出 ' + remoteDiceOverride + ' 步！';
        } else {
          hintEl.textContent = '👇 輪到 ' + cur.name + ' 囉！點下面大按鈕「🎲 擲骰子！」往前走';
        }
      } else {
        hintEl.classList.add('is-waiting');
        hintEl.textContent = cur ? ('👀 正在看 ' + cur.emoji + ' ' + cur.name + ' 走路中…') : '⏳ 等待中…';
      }
    }

    // Roll button (handles Hospital, Jail, Remote Dice, or 1-3 Dice Roll)
    const rollBtn = $('btnRollDice');
    rollBtn.disabled = !canAct;
    const vehIcon = selDice === 3 ? '🚗跑車' : (selDice === 2 ? '🛵機車' : '🚶走路');
    if (cur && cur.hospitalTurns > 0) {
      rollBtn.textContent = canAct ? ('🏥 醫院休養 (剩' + cur.hospitalTurns + '回)') : ('🏥 ' + cur.name + ' 住院休養中...');
    } else if (cur && cur.jailTurns > 0) {
      rollBtn.textContent = simple
        ? (canAct ? '🎲 擲骰子離開休息區' : ('⛓️ ' + cur.name + ' 休息中...'))
        : (canAct ? ('🎲 雙骰越獄 (剩' + cur.jailTurns + '回)') : ('⛓️ ' + cur.name + ' 嘗試越獄...'));
    } else if (remoteDiceOverride) {
      rollBtn.textContent = '🎯 遙控擲出 ' + remoteDiceOverride + ' 步！';
    } else if (simple) {
      rollBtn.textContent = canAct ? '🎲 擲骰子！' : (cur ? ('⏳ 輪到 ' + cur.name + ' 走囉...') : '等待中');
    } else {
      rollBtn.textContent = canAct ? ('🎲 ' + vehIcon + '擲 ' + selDice + ' 骰！') : (cur ? ('⏳ ' + cur.name + ' 行動中...') : '等待中');
    }

    // Pay bail button (Jail)
    const payBailBtn = $('btnPayBail');
    if (canAct && cur && cur.jailTurns > 0) {
      const ch = window.TCRich.getCharacterById(cur.charId);
      const bailCost = Math.round((state.settings.bailCost || (simple ? 1000 : 3500)) * (ch.bailDiscount || 1.0));
      payBailBtn.textContent = (simple ? '🔓 付錢離開 ' : '🔓 交保 ') + E.formatMoney(bailCost);
      payBailBtn.disabled = cur.cash < bailCost;
      payBailBtn.classList.remove('hidden');
    } else {
      payBailBtn.classList.add('hidden');
    }

    // Pay medical discharge button (Hospital)
    const payMedBtn = $('btnPayMedical');
    if (payMedBtn) {
      if (canAct && cur && cur.hospitalTurns > 0) {
        payMedBtn.textContent = '💊 出院 $2,500';
        payMedBtn.disabled = cur.cash < 2500;
        payMedBtn.classList.remove('hidden');
      } else {
        payMedBtn.classList.add('hidden');
      }
    }

    // 阿凱 +1 step boost button
    const boostBtn = $('btnStepBoost');
    const curChar = cur ? window.TCRich.getCharacterById(cur.charId) : null;
    if (!simple && canAct && curChar && curChar.stepAdjustSkill && cur.jailTurns === 0 && cur.hospitalTurns === 0) {
      boostBtn.classList.remove('hidden');
      boostBtn.classList.toggle('btn-active', state.pendingMoveBonus === 1);
      boostBtn.textContent = state.pendingMoveBonus === 1 ? '🛵已+1' : '🛵+1步';
    } else {
      boostBtn.classList.add('hidden');
    }

    // RICHMAN 4/11 DEDICATED ACTIVE-TURN PLAYER DASHBOARD (Shows ONLY Current Acting Player!)
    if (cur && $('activeTurnCard')) {
      const rankings = E.getPlayerRankings(state);
      const myRankEntry = rankings.find(function (r) { return r.player.index === cur.index; }) || {
        rank: 1,
        summary: E.getPlayerAssetSummary(state, cur)
      };
      const sum = myRankEntry.summary;
      const ch = window.TCRich.getCharacterById(cur.charId);
      const godObj = cur.god ? window.TCRich.getGodById(cur.god.id) : null;
      const vehTag = cur.hasCar ? '🚗跑車' : (cur.hasScooter ? '🛵機車' : '🚶步行');
      const controlTag = cur.isAI ? '💻 電腦' : (cur.aiTakeover ? '🤖 代管中' : '🎮 真人回合');

      let statusHtml = simple
        ? `<span class="atc-pill">${controlTag}</span>`
        : `<span class="atc-pill">${vehTag}</span><span class="atc-pill">${controlTag}</span>`;
      if (godObj && !simple) {
        statusHtml += `<span class="atc-pill ${godObj.good ? 'good' : 'bad'}">${godObj.icon} ${godObj.name}(${cur.god.turns}回)</span>`;
      }
      if (cur.dir === -1) statusHtml += `<span class="atc-pill good">↩️ 逆行中</span>`;
      if (cur.hospitalTurns > 0) statusHtml += `<span class="atc-pill bad">🏥 住院(${cur.hospitalTurns}回)</span>`;
      if (cur.jailTurns > 0) statusHtml += `<span class="atc-pill bad">⛓️ 休息中(${cur.jailTurns}回)</span>`;
      if (cur.shield) statusHtml += `<span class="atc-pill good">🛡️ 保護罩</span>`;
      if (cur.turtleTurns > 0) statusHtml += `<span class="atc-pill bad">🐢 慢步(${cur.turtleTurns})</span>`;

      const statsHtml = simple ? `
        <div class="atc-stats-grid">
          <div class="atc-stat">
            <span class="atc-stat-label">💵 手上現金</span>
            <span class="atc-stat-val" style="color:#4ade80;">${E.formatMoney(sum.cash)}</span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">🏦 銀行存款</span>
            <span class="atc-stat-val" style="color:#38bdf8;">${E.formatMoney(sum.bankDeposit || 0)}</span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">🏠 我的房子</span>
            <span class="atc-stat-val" style="color:#f472b6;">${sum.landCount}塊地・${sum.totalFloors}層</span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">💰 總財產 (第${myRankEntry.rank}名)</span>
            <span class="atc-stat-val" style="color:#facc15;">${E.formatMoney(sum.netWorth)}</span>
          </div>
        </div>
      ` : `
        <div class="atc-stats-grid">
          <div class="atc-stat">
            <span class="atc-stat-label">💵 現金 / 🏦 存款</span>
            <span class="atc-stat-val" style="color:#4ade80;">${E.formatMoney(sum.cash)} <span style="color:#38bdf8;font-size:11px;">/ ${E.formatMoney(sum.bankDeposit || 0)}</span></span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">💎 點數</span>
            <span class="atc-stat-val" style="color:#38bdf8;">${sum.points} 點</span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">💰 總資產 (第${myRankEntry.rank}名)</span>
            <span class="atc-stat-val" style="color:#facc15;">${E.formatMoney(sum.netWorth)}</span>
          </div>
          <div class="atc-stat">
            <span class="atc-stat-label">🏘️ 土地 / 房產</span>
            <span class="atc-stat-val" style="color:#f472b6;">${sum.landCount}地・${sum.buildingCount}棟(${sum.totalFloors}F)</span>
          </div>
        </div>
      `;

      $('activeTurnCard').style.borderColor = cur.color;
      $('activeTurnCard').innerHTML = `
        <div class="atc-header">
          <div class="atc-avatar-wrap">
            <img class="atc-avatar" src="${ch.avatar}" alt="${cur.name}" style="border-color:${cur.color};" />
            <span class="atc-rank-badge">${myRankEntry.rank === 1 ? '👑#1' : ('#' + myRankEntry.rank)}</span>
          </div>
          <div class="atc-identity">
            <div class="atc-name">${cur.emoji} ${cur.name}</div>
            <div class="atc-sub">${ch.title}・${ch.skillName}</div>
          </div>
        </div>
        <div class="atc-statuses">${statusHtml}</div>
        ${statsHtml}
      `;
    }

    $('logBox').innerHTML = state.logs.slice(0, 30).map(function (l) {
      return `<div class="log-entry" style="color:${l.color};">[R${l.round}] ${l.text}</div>`;
    }).join('');

    updatePathPreview();

    if (state.phase === 'game_over') showVictoryModal();
  }

  function updatePathPreview() {
    const bar = $('pathPreviewBar');
    if (!state || !bar) return;
    const cur = state.players[state.currentPlayerIndex];
    const shouldShow =
      canLocalControlCurrentPlayer() &&
      state.phase === 'waiting_roll' &&
      !pendingCardPick &&
      cur &&
      cur.jailTurns === 0 &&
      cur.hospitalTurns === 0 &&
      typeof E.getUpcomingPathPreview === 'function';

    if (!shouldShow) {
      R.setPathPreview([]);
      bar.classList.add('hidden');
      return;
    }

    let minSteps = 1;
    let maxSteps = 6;
    if (remoteDiceOverride) {
      minSteps = remoteDiceOverride;
      maxSteps = remoteDiceOverride;
    } else if (cur.turtleTurns > 0) {
      minSteps = 1;
      maxSteps = 1;
    } else {
      const diceCnt = Math.min(cur.selectedDiceCount || 1, E.getMaxDiceForPlayer(cur));
      const bonus = state.pendingMoveBonus || 0;
      minSteps = diceCnt + bonus;
      maxSteps = diceCnt * 6 + bonus;
    }

    const items = E.getUpcomingPathPreview(state, cur.index, minSteps, maxSteps);
    R.setPathPreview(items);

    const chipsHtml = items.map(function (it) {
      let badge = '';
      if (it.hasLandmine) badge = '💥地雷';
      else if (it.toll > 0) badge = '💸-' + E.formatMoney(it.toll) + (it.chainCount > 1 ? (' 🔗x' + it.chainCount) : '');
      else if (it.tollNote) badge = it.tollNote;
      else if (it.effectText) badge = it.effectText;
      const riskClass = 'risk-' + (it.risk || 'neutral') + (it.reachable ? '' : ' unreachable');
      return `<button class="path-chip ${riskClass}" data-preview-tile="${it.tileIndex}" title="${it.tileName} ${badge}"><span>+${it.step}</span><span>${it.tileName.slice(0, 5)}</span>${badge ? `<b>${badge}</b>` : ''}</button>`;
    }).join('');

    bar.innerHTML = `<span class="path-preview-title">🔮 ${cur.dir === -1 ? '↩️逆行' : '路徑'} ${minSteps}~${maxSteps}步</span>${chipsHtml}`;
    bar.classList.remove('hidden');
    bar.querySelectorAll('[data-preview-tile]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tidx = Number(btn.getAttribute('data-preview-tile'));
        A.play('click');
        R.focusOnTile(tidx, false);
      });
    });
  }

  // ==================== TURN EXECUTION (DELIBERATE PACING + SPEECH WAIT!) ====================
  async function performPayBail() {
    if (!state || state.paused || turnLock) return;
    if (MP.isOnline() && !MP.isHost()) { MP.sendClientAction('pay_bail'); return; }
    const p = state.players[state.currentPlayerIndex];
    const ch = window.TCRich.getCharacterById(p.charId);
    const bailCost = Math.round((state.settings.bailCost || 3500) * (ch.bailDiscount || 1.0));
    if (p.jailTurns > 0 && p.cash >= bailCost) {
      turnLock = true;
      p.cash -= bailCost;
      p.jailTurns = 0;
      A.play('coin');
      E.addLog(state, '🔓 ' + p.name + ' 繳納保釋金 ' + E.formatMoney(bailCost) + ' 順利交保出獄！', '#10b981');
      showEventBanner('🔓 ' + p.name + ' 繳納保釋金出獄！');
      broadcastIfHost();
      syncUI();
      await showSpeechAndWait(p, '保釋金已繳清，老子又是一條好漢！');
      turnLock = false;
      syncUI();
    }
  }

  async function performPayMedical() {
    if (!state || state.paused || turnLock) return;
    if (MP.isOnline() && !MP.isHost()) { MP.sendClientAction('pay_medical'); return; }
    const p = state.players[state.currentPlayerIndex];
    const r = E.payMedicalExit(state, p.index);
    if (r.ok) {
      turnLock = true;
      A.play('coin');
      showEventBanner('💊 ' + p.name + ' 繳清醫藥費光速出院！');
      broadcastIfHost();
      syncUI();
      await showSpeechAndWait(p, '健保VIP出院囉，身體生龍活虎準備再戰！');
      turnLock = false;
      syncUI();
    }
  }

  async function performRoll(forcedSteps) {
    if (!state || state.paused || isAnimatingMove || turnLock || state.phase !== 'waiting_roll') return;
    if (MP.isOnline() && !MP.isHost()) {
      const curP = state.players[state.currentPlayerIndex];
      MP.sendClientAction('roll', {
        forcedSteps: forcedSteps || remoteDiceOverride || null,
        moveBonus: state.pendingMoveBonus,
        diceCount: curP ? curP.selectedDiceCount : 1
      });
      remoteDiceOverride = null;
      return;
    }

    const p = state.players[state.currentPlayerIndex];
    if (!p || p.bankrupt) return;

    turnLock = true;
    isAnimatingMove = true;
    inspectPlayerCursor = null;
    if ($('btnCamFollow')) $('btnCamFollow').textContent = '📍人物';
    R.focusOnPlayer(p.index, false);

    const sp = speedFactor();
    const override = forcedSteps || remoteDiceOverride;
    remoteDiceOverride = null;

    // Hospital recovery turn!
    if (p.hospitalTurns > 0) {
      p.hospitalTurns -= 1;
      const msg = p.hospitalTurns === 0
        ? ('🏥 ' + p.name + ' 康復出院準備下回合重出江湖！')
        : ('🏥 ' + p.name + ' 在醫院靜養中（剩 ' + p.hospitalTurns + ' 回合）');
      E.addLog(state, msg, '#34d399');
      showEventBanner(msg);
      broadcastIfHost();
      syncUI();
      await showSpeechAndWait(p, p.hospitalTurns === 0 ? '終於康復出院啦！下回合看我大殺四方！' : '在醫院喝雞湯補身子，靜養一回合...');
      isAnimatingMove = false;
      turnLock = false;
      await finishTurnAfterAction();
      return;
    }

    // Jail escape roll
    if (p.jailTurns > 0) {
      A.play('dice');
      const d1 = 1 + Math.floor(Math.random() * 6);
      const d2 = 1 + Math.floor(Math.random() * 6);
      state.lastDice = [d1, d2];
      const jailRollMs = Math.round((p.isAI ? 1520 : 1960) / sp);
      R.triggerDiceAnimation([d1, d2], jailRollMs);
      state.phase = 'moving';
      syncUI();
      await delay(jailRollMs + Math.round(160 / sp));
      await waitIfPaused();

      if (d1 === d2) {
        p.jailTurns = 0;
        showEventBanner('🎉 ' + p.name + ' 擲出雙骰 (' + d1 + ',' + d2 + ') 成功越獄！');
        E.addLog(state, '🎉 ' + p.name + ' 擲出雙骰 (' + d1 + ',' + d2 + ') 越獄成功！前進 ' + (d1 + d2) + ' 步！', '#10b981');
        await showSpeechAndWait(p, '擲出豹子直接越獄，看誰攔得住我！');
        await animatePlayerStepsAsync(p, d1 + d2);
        await handleTileLandingAsync(p);
      } else {
        p.jailTurns -= 1;
        showEventBanner('⛓️ ' + p.name + ' 越獄失敗，剩 ' + p.jailTurns + ' 回合');
        E.addLog(state, '⛓️ ' + p.name + ' 擲出 (' + d1 + ',' + d2 + ') 越獄失敗，剩 ' + p.jailTurns + ' 回合。', '#94a3b8');
        await showSpeechAndWait(p, '可惡沒擲出雙骰，再吃一頓牢飯吧！');
        isAnimatingMove = false;
        turnLock = false;
        await finishTurnAfterAction();
      }
      return;
    }

    // Normal 1, 2, or 3 Dice Roll based on Vehicle!
    const diceCount = Math.min(p.selectedDiceCount || 1, E.getMaxDiceForPlayer(p));
    let diceVals = [];
    let steps = 0;
    const vehLabel = diceCount === 3 ? '🚗開跑車' : (diceCount === 2 ? '🛵騎機車' : '🚶走路');

    if (override) {
      diceVals = [override];
      steps = override;
    } else if (p.turtleTurns > 0) {
      p.turtleTurns -= 1;
      diceVals = [1];
      steps = 1;
      E.addLog(state, '🐢 ' + p.name + ' 受烏龜卡影響，本回合只能走路前進 1 步！', '#10b981');
    } else {
      for (let i = 0; i < diceCount; i++) {
        const v = 1 + Math.floor(Math.random() * 6);
        diceVals.push(v);
        steps += v;
      }
      steps += (state.pendingMoveBonus || 0);
    }

    state.lastDice = diceVals;
    state.lastDiceSum = steps;
    state.pendingMoveBonus = 0;
    state.phase = 'moving';

    const baseRollMs = diceVals.length > 1
      ? (p.isAI ? 1520 : 1960)
      : (p.isAI ? 1350 : 1780);
    const rollDurationMs = Math.round(baseRollMs / sp);

    A.play('dice');
    A.vibrate(35);
    R.triggerDiceAnimation(diceVals, rollDurationMs);
    showEventBanner('🎲 ' + p.name + ' ' + vehLabel + '擲骰中...');
    syncUI();

    await delay(rollDurationMs + Math.round(140 / sp));
    await waitIfPaused();

    const dieFaces = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    const diceIconStr = diceVals.map(function (v) { return dieFaces[v] || String(v); }).join('');
    showEventBanner(diceIconStr + ' ' + p.name + ' ' + vehLabel + '擲出 【' + steps + ' 步】！');
    E.addLog(state, diceIconStr + ' ' + p.name + ' ' + vehLabel + '擲出 ' + diceVals.join('+') + ' = ' + steps + ' 步！', p.color);
    syncUI();

    // Brief beat so player sees the settled dice result clearly before 3D character starts moving!
    await delay(Math.round(360 / sp));
    await animatePlayerStepsAsync(p, steps);
    await handleTileLandingAsync(p);
  }

  // Interactive Fork Direction Choice Modal (player picks a branch or taps Random!)
  function openForkChoiceModalAsync(player, choices, stepsRemaining) {
    return new Promise(function (resolve) {
      const curTile = state.tiles[player.pos];
      const optionsHtml = choices.map(function (c, idx) {
        const previewStr = (c.previewTiles || []).map(function (pt) {
          return (pt.icon || '') + pt.name;
        }).join(' → ');
        const tagClass = c.isBranch ? 'fork-tag-branch' : 'fork-tag-main';
        const tagText = c.isBranch ? '⚡ 捷徑支線' : '🛣️ 主幹道';
        return `
          <button class="fork-choice-btn" data-fork-idx="${idx}">
            <div class="fork-choice-top">
              <span class="fork-dir-pill">${c.dirArrow} ${c.dirLabel}</span>
              <span class="fork-label">${c.label}</span>
              <span class="fork-tag ${tagClass}">${tagText}</span>
            </div>
            <div class="fork-preview-line">前方路線：${previewStr || '繼續前進'}</div>
          </button>
        `;
      }).join('');

      showModal(`
        <div class="modal-header">
          <h3>🔀 抵達岔路口！「${curTile ? curTile.name : ''}」</h3>
          <span class="hud-pill" style="border-color:#38bdf8;color:#7dd3fc;">剩餘 ${stepsRemaining} 步</span>
        </div>
        <div style="font-size:13px;color:#cbd5e1;margin-bottom:10px;">
          ${player.emoji} <b>${player.name}</b>，請問要往哪個方向前進？（或按下方讓系統隨機決定）
        </div>
        <div class="fork-choices-list">${optionsHtml}</div>
        <div class="modal-actions" style="margin-top:12px;">
          <button id="btnForkRandom" class="btn btn-cyan" style="width:100%;padding:12px;font-size:14.5px;">🎲 隨機決定行進方向</button>
        </div>
      `);

      let settled = false;
      function finish(picked) {
        if (settled) return;
        settled = true;
        A.play('click');
        closeModal();
        resolve(picked);
      }

      $('modalBox').querySelectorAll('[data-fork-idx]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const i = Number(btn.getAttribute('data-fork-idx'));
          finish(choices[i] || choices[0]);
        });
      });
      $('btnForkRandom').addEventListener('click', function () {
        const randPick = choices[Math.floor(Math.random() * choices.length)];
        finish(randPick);
      });
    });
  }

  // Interactive Bank Counter Modal (triggered when passing or landing on Bank!)
  function openBankModalAsync(player, bankTile, interestInfo, stepsRemaining) {
    return new Promise(function (resolve) {
      let settled = false;
      function renderBankView(flashMsg) {
        const cash = Math.round(player.cash || 0);
        const dep = Math.round(player.bankDeposit || 0);
        const weeklyInterest = Math.round(dep * 0.05);
        const isStopped = !!(interestInfo && interestInfo.isStopped);
        const interestBanner = isStopped && interestInfo.interest > 0
          ? `<div class="bank-interest-banner">🍀 <b>運氣真好！停在銀行多領 5% 利息：+${E.formatMoney(interestInfo.interest)}</b> 已直接入帳！</div>`
          : (isStopped
            ? `<div class="bank-interest-banner is-tip">🍀 運氣真好停在銀行！現在存錢，每週發 <b>5% 利息</b>，停在銀行還能再多領 <b>5%</b> 喔！</div>`
            : `<div class="bank-interest-banner is-tip">🏦 經過銀行可現場存提款！銀行<b>每週（每 7 回合）加發 5% 利息</b>，剛好停在銀行再多領 <b>5%</b>！</div>`);
        const statusNotice = flashMsg
          ? `<div style="font-size:12.5px;color:#4ade80;font-weight:800;text-align:center;margin-bottom:8px;">${flashMsg}</div>`
          : '';
        const doneText = stepsRemaining > 0
          ? ('✅ 完成，繼續前進（剩 ' + stepsRemaining + ' 步）')
          : '✅ 完成離開銀行';

        showModal(`
          <div class="modal-header">
            <h3>🏦 ${bankTile ? bankTile.name : '台灣銀行'}</h3>
            <span class="hud-pill" style="border-color:#facc15;color:#fde047;">每週 5% 利息</span>
          </div>
          ${interestBanner}
          ${statusNotice}
          <div class="bank-balance-grid">
            <div class="bank-bal-card">
              <div class="bank-bal-label">💵 手上現金</div>
              <div class="bank-bal-val" style="color:#4ade80;">${E.formatMoney(cash)}</div>
            </div>
            <div class="bank-bal-card is-deposit">
              <div class="bank-bal-label">🏦 銀行存款</div>
              <div class="bank-bal-val" style="color:#facc15;">${E.formatMoney(dep)}</div>
              <div class="bank-bal-sub">每週領息 +${E.formatMoney(weeklyInterest)}（停格再+5%）</div>
            </div>
          </div>

          <div class="bank-section-label">💰 存入現金（現金 ➜ 銀行）</div>
          <div class="bank-btn-row">
            <button class="btn btn-sm btn-green" data-bank-dep="2000" ${cash < 2000 ? 'disabled' : ''}>+$2,000</button>
            <button class="btn btn-sm btn-green" data-bank-dep="5000" ${cash < 5000 ? 'disabled' : ''}>+$5,000</button>
            <button class="btn btn-sm btn-green" data-bank-dep="10000" ${cash < 10000 ? 'disabled' : ''}>+$10,000</button>
            <button class="btn btn-sm btn-green" data-bank-dep="ALL" ${cash <= 0 ? 'disabled' : ''}>全部存入</button>
          </div>

          <div class="bank-section-label">💸 提領現金（銀行 ➜ 現金）</div>
          <div class="bank-btn-row">
            <button class="btn btn-sm btn-cyan" data-bank-wd="2000" ${dep < 2000 ? 'disabled' : ''}>-$2,000</button>
            <button class="btn btn-sm btn-cyan" data-bank-wd="5000" ${dep < 5000 ? 'disabled' : ''}>-$5,000</button>
            <button class="btn btn-sm btn-cyan" data-bank-wd="10000" ${dep < 10000 ? 'disabled' : ''}>-$10,000</button>
            <button class="btn btn-sm btn-cyan" data-bank-wd="ALL" ${dep <= 0 ? 'disabled' : ''}>全部領出</button>
          </div>

          <div class="modal-actions" style="margin-top:12px;">
            <button id="btnBankDone" class="btn btn-primary" style="width:100%;padding:12px;font-size:15px;">${doneText}</button>
          </div>
        `);

        $('modalBox').querySelectorAll('[data-bank-dep]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const raw = btn.getAttribute('data-bank-dep');
            const amt = raw === 'ALL' ? Math.floor(player.cash) : Number(raw);
            const r = E.bankDepositCash(state, player.index, amt);
            if (r.ok) {
              A.play('coin');
              broadcastIfHost();
              syncUI();
              renderBankView('✅ 已存入 ' + E.formatMoney(r.amount) + ' 到銀行！');
            }
          });
        });

        $('modalBox').querySelectorAll('[data-bank-wd]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const raw = btn.getAttribute('data-bank-wd');
            const amt = raw === 'ALL' ? Math.floor(player.bankDeposit || 0) : Number(raw);
            const r = E.bankWithdrawCash(state, player.index, amt);
            if (r.ok) {
              A.play('coin');
              broadcastIfHost();
              syncUI();
              renderBankView('💵 已提領 ' + E.formatMoney(r.amount) + ' 現金！');
            }
          });
        });

        $('btnBankDone').addEventListener('click', function () {
          if (settled) return;
          settled = true;
          A.play('click');
          closeModal();
          resolve();
        });
      }
      renderBankView('');
    });
  }

  async function animatePlayerStepsAsync(player, totalSteps) {
    const ch = window.TCRich.getCharacterById(player.charId);
    const veh = E.getActiveVehicleType(player);
    const baseStepMs = veh === 'car' ? 230 : (veh === 'scooter' ? 280 : 350);

    for (let moved = 1; moved <= totalSteps; moved++) {
      await waitIfPaused();

      // Determine next step (handle Branching Forks 岔路 & Reverse Direction 逆行!)
      const choices = typeof E.getNextTileChoices === 'function'
        ? E.getNextTileChoices(state, player)
        : [{ tileIndex: (player.pos + 1) % state.tiles.length, label: '前進', dirArrow: '➡️', dirLabel: '前進' }];

      let nextIdx = (player.pos + 1) % state.tiles.length;
      if (choices.length === 1) {
        nextIdx = choices[0].tileIndex;
      } else if (choices.length > 1) {
        R.focusOnPlayer(player.index, false);
        let picked = choices[0];
        const isLocalHuman = !E.isControlledByAI(player) && (!MP.isOnline() || player.peerId === MP.getPeerId());
        if (isLocalHuman) {
          picked = await openForkChoiceModalAsync(player, choices, totalSteps - moved + 1);
        } else {
          picked = E.aiChooseForkBranch(state, player.index, choices) || choices[0];
          showEventBanner('🔀 ' + player.name + ' 在岔路選擇【' + picked.dirArrow + ' ' + picked.label + '】！');
          await delay(Math.round(420 / speedFactor()));
        }
        nextIdx = picked.tileIndex;
        E.addLog(state, '🔀 ' + player.name + ' 在岔路選擇走【' + picked.dirArrow + ' ' + picked.label + '】！', '#38bdf8');
      }

      player.lastPos = player.pos;
      player.pos = nextIdx;
      R.focusOnPlayer(player.index, false);
      if (veh === 'car') A.play('car');
      else if (veh === 'scooter') A.play('scooter');
      else A.play('step', moved);

      // Passed Start -> Collect Salary! (works both forward and reverse!)
      if (player.pos === 0 && moved < totalSteps) {
        const sal = state.passGoSalary + (ch.passGoBonus || 0);
        player.cash += sal;
        player.points = (player.points || 0) + 10;
        A.play('coin');
        R.spawnParticles('coins', 0);
        R.addFloatingText('+' + E.formatMoney(sal) + ' +10點', 0, '#4ade80');
        showEventBanner('💰 ' + player.name + ' 經過起點，領薪 ' + E.formatMoney(sal) + ' + 10點！');
        E.addLog(state, '💰 ' + player.name + ' 經過起點領薪 ' + E.formatMoney(sal) + ' 與 +10 點數！', '#4ade80');
      }

      // Passed or Landed on Bank -> Deposit/Withdraw; if STOPPED right on Bank, immediately award lucky +5% bonus interest!
      const curTile = state.tiles[player.pos];
      if (curTile && curTile.type === 'bank') {
        const isStoppedOnBank = (moved === totalSteps);
        let bankVisitInfo = { isStopped: isStoppedOnBank, interest: 0 };
        if (isStoppedOnBank) {
          const intInfo = E.applyBankStopBonusInterest(state, player.index);
          bankVisitInfo.interest = intInfo.interest || 0;
          A.play(intInfo.interest > 0 ? 'win' : 'coin');
          R.spawnParticles('coins', player.pos);
          R.addFloatingText(
            intInfo.interest > 0 ? ('🍀 停銀行+5%息 +' + E.formatMoney(intInfo.interest)) : '🍀 運氣真好停在銀行！',
            player.pos,
            '#facc15'
          );
          if (R.playEventAnimation) {
            R.playEventAnimation('bank_lucky', {
              label: '🍀 運氣真好！停在銀行多領 5% 利息！',
              sublabel: intInfo.interest > 0
                ? (player.name + ' 立即入帳 +' + E.formatMoney(intInfo.interest) + '（存款 ' + E.formatMoney(intInfo.newDeposit) + '）')
                : (player.name + ' 快把現金存進銀行，每週領 5% 停格再領 5%！'),
              tileIndex: player.pos
            });
          }
          showEventBanner(
            intInfo.interest > 0
              ? ('🍀 運氣真好！' + player.name + ' 停在銀行多領 5% 利息 +' + E.formatMoney(intInfo.interest) + '！')
              : ('🍀 運氣真好！' + player.name + ' 剛好停在銀行，快存入現金領利息！')
          );
        } else {
          A.play('click');
          showEventBanner('🏦 ' + player.name + ' 經過銀行！可現場存款與提款（每週發 5% 利息，停格再多領 5%！）');
        }
        broadcastIfHost();
        syncUI();

        const isLocalHuman = !E.isControlledByAI(player) && (!MP.isOnline() || player.peerId === MP.getPeerId());
        if (isLocalHuman) {
          await delay(Math.round((isStoppedOnBank ? 950 : 320) / speedFactor()));
          await openBankModalAsync(player, curTile, bankVisitInfo, totalSteps - moved);
        } else {
          if (isStoppedOnBank) await delay(Math.round(950 / speedFactor()));
          const aiBank = E.aiHandleBankVisit(state, player.index);
          if (aiBank.action === 'deposit') {
            R.addFloatingText('🏦 存入 ' + E.formatMoney(aiBank.amount), player.pos, '#4ade80');
            showEventBanner('🏦 ' + player.name + ' 存入銀行 ' + E.formatMoney(aiBank.amount) + '！');
          } else if (aiBank.action === 'withdraw') {
            R.addFloatingText('🏦 提款 ' + E.formatMoney(aiBank.amount), player.pos, '#38bdf8');
            showEventBanner('🏦 ' + player.name + ' 從銀行提款 ' + E.formatMoney(aiBank.amount) + '！');
          }
          broadcastIfHost();
          syncUI();
          await delay(Math.round(520 / speedFactor()));
        }
      }

      // Check Roadblock interception!
      if (curTile && curTile.roadblock && moved < totalSteps) {
        if (ch.immuneRoadblock) {
          curTile.roadblock = false;
          E.addLog(state, '🛵 ' + player.name + ' 外送特攻直接繞過路障！', '#06b6d4');
        } else {
          curTile.roadblock = false;
          showEventBanner('🚧 ' + player.name + ' 在「' + curTile.name + '」撞上三角錐強制停步！');
          E.addLog(state, '🚧 ' + player.name + ' 在「' + curTile.name + '」撞上三角錐路障強制停步！', '#f59e0b');
          syncUI();
          await showSpeechAndWait(player, '哪個沒公德心的亂放三角錐啊！');
          break;
        }
      }

      syncUI();
      await delay(Math.round(baseStepMs / speedFactor()));
    }
    // Let 3D interpolation settle nicely on target tile
    await delay(Math.round(280 / speedFactor()));
  }

  async function handleTileLandingAsync(player) {
    const res = E.resolveLanding(state, player.index);
    isAnimatingMove = false;
    R.focusOnPlayer(player.index, false);

    if (res.banner) showEventBanner(res.banner);
    if (res.sfx) A.play(res.sfx);
    if (res.particle) R.spawnParticles(res.particle, player.pos);
    if (res.animKind && R.playEventAnimation) {
      R.playEventAnimation(res.animKind, res.animData || { label: res.banner, tileIndex: player.pos });
    }
    if (res.tile && res.tile.type === 'points') {
      R.addFloatingText('+' + (res.tile.pointsReward || 25) + '點', player.pos, '#38bdf8');
    }
    if (res.godPicked) {
      const g = res.godPicked;
      R.spawnParticles(g.good ? 'coins' : 'bomb', player.pos);
      R.addFloatingText(g.icon + g.name + '附身！', player.pos, g.good ? '#facc15' : '#94a3b8');
      if (R.playEventAnimation) {
        R.playEventAnimation('god_attach', {
          icon: g.icon,
          good: g.good,
          label: g.icon + ' 【' + g.name + '】附身！',
          sublabel: g.desc,
          tileIndex: player.pos
        });
      }
      showEventBanner(g.icon + ' 【' + g.name + '】附身在 ' + player.name + ' 身上！' + g.desc);
      A.play(g.good ? 'coin' : 'pay');
      await showSpeechAndWait(player, g.good ? ('太幸運啦！' + g.name + '附身保佑我！') : ('哎呀救命！怎麼被' + g.name + '纏上了啦！'));
    }

    broadcastIfHost();
    syncUI();

    // Landlord collects rent -> celebrate with coins & deliver voiced trash talk!
    const rentOwner = (res.ownerSpeech && res.ownerIndex != null && state.players[res.ownerIndex])
      ? state.players[res.ownerIndex]
      : null;
    if (rentOwner && res.rentPaid > 0) {
      R.spawnParticles('coins', rentOwner.pos);
      R.addFloatingText('+' + E.formatMoney(res.rentPaid), rentOwner.pos, '#facc15');
    }

    if (res.endTurnImmediately) {
      // Wait for character to FINISH SPEAKING completely before moving on!
      if (rentOwner && res.ownerSpeech) {
        await showSpeechAndWait(rentOwner, res.ownerSpeech, '😈 地主收租垃圾話');
      } else if (res.speech) {
        await showSpeechAndWait(player, res.speech);
      } else {
        await delay(Math.round(900 / speedFactor()));
      }

      if (res.modal && res.modal.kind === 'notice' && !E.isControlledByAI(player) && (!MP.isOnline() || player.peerId === MP.getPeerId())) {
        turnLock = false;
        showNoticeModal(res.modal.icon, res.modal.title, res.modal.body, function () {
          finishTurnAfterAction();
        });
      } else {
        await delay(Math.round(450 / speedFactor()));
        turnLock = false;
        await finishTurnAfterAction();
      }
    } else {
      // Waiting for action (Buy / Upgrade / Buyout / Redeem / Stock / Card Shop / MiniGame)
      if (rentOwner && res.ownerSpeech) {
        await showSpeechAndWait(rentOwner, res.ownerSpeech, '😈 地主收租垃圾話');
      } else if (res.speech && E.isControlledByAI(player)) {
        await showSpeechAndWait(player, res.speech);
      }
      if (E.isControlledByAI(player)) {
        await delay(Math.round(500 / speedFactor()));
        const accept = E.decideAiPendingAction(state);
        turnLock = false;
        await handlePendingDecision(accept);
      } else {
        turnLock = false;
        syncUI();
        if (!MP.isOnline() || player.peerId === MP.getPeerId()) {
          openPendingActionModal(res.modal);
        }
      }
    }
  }

  async function handlePendingDecision(accept) {
    if (!state) return;
    if (MP.isOnline() && !MP.isHost()) {
      MP.sendClientAction('pending_decision', { accept: !!accept });
      closeModal();
      return;
    }
    turnLock = true;
    const p = state.players[state.currentPlayerIndex];
    const res = E.executePendingAction(state, accept);
    closeModal();
    if (res.banner) showEventBanner(res.banner);
    if (res.sfx) A.play(res.sfx);
    if (res.particle) R.spawnParticles(res.particle, res.tileIndex);
    if (accept && res.animKind && R.playEventAnimation) {
      R.playEventAnimation(res.animKind, {
        label: res.banner || (res.animKind === 'buy_land' ? '📜 買地成交！' : '🏗️ 工程完工！'),
        tileIndex: res.tileIndex,
        tileName: res.tileName,
        ownerColor: res.ownerColor
      });
    }
    broadcastIfHost();
    syncUI();

    // Wait for character to finish speaking before next player!
    if (res.speech) {
      await showSpeechAndWait(p, res.speech);
    } else {
      await delay(Math.round(500 / speedFactor()));
    }
    turnLock = false;
    await finishTurnAfterAction();
  }

  async function finishTurnAfterAction() {
    if (!state || state.phase === 'game_over' || turnLock) return;
    turnLock = true;
    const adv = E.advanceTurn(state);
    if (adv.wrapped && !MP.isOnline()) {
      S.saveToSlot('autosave', state);
    }
    broadcastIfHost();
    syncUI();

    if (adv.gameOver) {
      turnLock = false;
      return;
    }

    // Weekly Bank Interest Payout (+5% every 7 rounds for all players with bank deposits!)
    if (adv.weeklyBankInterest && adv.weeklyBankInterest.payouts && adv.weeklyBankInterest.payouts.length > 0) {
      const wb = adv.weeklyBankInterest;
      const summaryStr = wb.payouts.map(function (it) {
        return it.name + ' +' + E.formatMoney(it.interest);
      }).join('、');
      A.play('coin');
      wb.payouts.forEach(function (it) {
        const pl = state.players[it.playerIndex];
        if (pl) {
          R.spawnParticles('coins', pl.pos);
          R.addFloatingText('🏦 週息 +' + E.formatMoney(it.interest), pl.pos, '#facc15');
        }
      });
      if (R.playEventAnimation) {
        R.playEventAnimation('bank_weekly', {
          label: '🏦 第 ' + wb.weekNumber + ' 週銀行結息！加發 5% 利息！',
          sublabel: summaryStr
        });
      }
      const wkMsg = '🏦 第 ' + wb.weekNumber + ' 週銀行發息囉！全員存款加發 5% 利息：' + summaryStr + '！';
      showEventBanner(wkMsg);
      syncUI();
      await A.speakAndWait('第' + wb.weekNumber + '週銀行發利息囉！所有存款自動加發百分之五利息！', { pitch: 1.1, rate: 1.08 }, speedFactor());
    }

    // Classic Richman 4 Lottery Draw Announcement!
    if (adv.lotteryResult) {
      const lr = adv.lotteryResult;
      const lottoMsg = lr.text || (lr.winners && lr.winners.length > 0
        ? ('🎰 大樂透開出【' + lr.winningNum + '號】！恭喜 ' + lr.winners.join('、') + ' 抱走頭獎！')
        : ('🎰 大樂透開出【' + lr.winningNum + '號】無人中獎，獎金滾存至 ' + E.formatMoney(state.lottery.jackpot) + '！'));
      A.play(lr.winners && lr.winners.length > 0 ? 'win' : 'coin');
      if (lr.winners && lr.winners.length > 0) {
        R.spawnParticles('win');
        if (R.playEventAnimation) R.playEventAnimation('lottery_win', { label: '🎰 台灣大樂透開獎！', sublabel: lottoMsg });
      }
      showEventBanner(lottoMsg);
      await A.speakAndWait(lottoMsg, { pitch: 1.15, rate: 1.08 }, speedFactor());
    }

    // Classic Richman 4 TV News Flash Announcement!
    if (adv.globalNews) {
      const nTitle = adv.globalNews.headline || adv.globalNews.title || '台灣頭條快報';
      const nBody = adv.globalNews.detail || adv.globalNews.text || '';
      const nMsg = '📺 ' + nTitle + (nBody ? ('：' + nBody) : '');
      A.play('card');
      if (R.playEventAnimation) R.playEventAnimation('tv_news', { label: nTitle, sublabel: nBody });
      showEventBanner(nMsg);
      syncUI();
      await A.speakAndWait(adv.globalNews.speech || (nTitle + '！' + nBody), { pitch: 1.05, rate: 1.08 }, speedFactor());
    }

    const nextP = state.players[state.currentPlayerIndex];
    inspectPlayerCursor = null;
    if ($('btnCamFollow')) $('btnCamFollow').textContent = '📍人物';
    R.focusOnPlayer(nextP.index, false);

    // Classic Richman 4 Attached God Start-of-Turn Effect!
    if (adv.godNotice) {
      showEventBanner(adv.godNotice);
      await showSpeechAndWait(nextP, adv.godNotice);
    }

    turnLock = false;
    syncUI();
    showEventBanner('👉 輪到 ' + nextP.emoji + ' ' + nextP.name + ' 的回合！');
    scheduleAiIfNeeded();
  }

  function scheduleAiIfNeeded() {
    clearTimeout(aiTimer);
    if (!state || state.paused || state.phase !== 'waiting_roll' || turnLock || isAnimatingMove || !isHostOrOffline()) return;
    const cur = state.players[state.currentPlayerIndex];
    if (!cur || cur.bankrupt || !E.isControlledByAI(cur)) return;

    // Deliberate readable pause before AI acts so user sees whose turn it is!
    aiTimer = setTimeout(async function () {
      if (!state || state.paused || state.phase !== 'waiting_roll' || turnLock) return;
      const pre = E.decideAiPreRoll(state, state.currentPlayerIndex);
      if (pre) {
        if (pre.action === 'pay_medical') {
          await performPayMedical();
        } else if (pre.action === 'pay_bail') {
          await performPayBail();
        } else if (pre.action === 'use_card') {
          turnLock = true;
          const res = E.useCard(state, state.currentPlayerIndex, pre.cardIndex, pre.target);
          if (res.ok) {
            if (res.effectType) A.play(res.effectType);
            if (res.animKind && R.playEventAnimation) {
              R.playEventAnimation(res.animKind, {
                label: res.msg,
                tileIndex: res.tileIndex,
                cardIcon: res.stolenCard ? res.stolenCard.icon : null
              });
            } else if (res.effectType === 'bomb') {
              R.spawnParticles('bomb', res.tileIndex);
              if (R.playEventAnimation) R.playEventAnimation('bomb', { label: res.msg, tileIndex: res.tileIndex });
            } else if (res.shieldBlocked && R.playEventAnimation) {
              R.playEventAnimation('shield', { label: '🛡️ 護盾抵銷攻擊！', sublabel: res.msg });
            }
            showEventBanner(res.msg);
            broadcastIfHost();
            syncUI();
            await showSpeechAndWait(cur, res.speech || res.msg);
          }
          turnLock = false;
        }
        await delay(Math.round(450 / speedFactor()));
        performRoll();
      } else {
        performRoll();
      }
    }, Math.round(900 / speedFactor()));
  }

  // ==================== INTERACTIVE MODALS ====================
  function showNoticeModal(icon, title, body, onOk) {
    showModal(`
      <div class="modal-header"><h3>${icon} ${title}</h3></div>
      <div style="font-size:14px;line-height:1.65;white-space:pre-line;color:#e2e8f0;">${body}</div>
      <div class="modal-actions"><button id="btnNoticeOk" class="btn btn-primary">知道了！</button></div>
    `);
    $('btnNoticeOk').addEventListener('click', function () {
      closeModal();
      if (onOk) onOk();
    });
  }

  function openPendingActionModal(modalData) {
    if (!modalData || !state) return;
    const simple = E.isSimpleMode(state);
    if (modalData.kind === 'stock_visit') {
      openStockMarketModal(true, function () { finishTurnAfterAction(); });
      return;
    }
    if (modalData.kind === 'card_shop') {
      openPointsShopModal(function () { finishTurnAfterAction(); });
      return;
    }
    if (modalData.kind === 'minigame') {
      const p = state.players[state.currentPlayerIndex];
      showModal('<div id="mgRoot"></div>');
      window.TCRich.MiniGames.launch($('modalBox'), modalData.tileName, async function (earnedPts) {
        closeModal();
        turnLock = true;
        if (simple) {
          const bonusCash = Math.max(1500, Math.round(earnedPts * 80));
          p.cash += bonusCash;
          let extraCardMsg = '';
          if (p.cards.length < E.MAX_CARDS && E.SIMPLE_CARDS && E.SIMPLE_CARDS.length > 0) {
            const pickId = E.SIMPLE_CARDS[Math.floor(Math.random() * E.SIMPLE_CARDS.length)];
            p.cards.push(pickId);
            const cObj = window.TCRich.getCardById(pickId);
            extraCardMsg = ' ＋ 免費送【' + (cObj ? (cObj.icon + cObj.name) : '道具卡') + '】';
          }
          E.addLog(state, '🎮 ' + p.name + ' 玩小遊戲贏得獎金 ' + E.formatMoney(bonusCash) + extraCardMsg + '！', '#facc15');
          R.spawnParticles('coins', p.pos);
          R.addFloatingText('+' + E.formatMoney(bonusCash), p.pos, '#facc15');
          showEventBanner('🎉 小遊戲過關！贏得 ' + E.formatMoney(bonusCash) + extraCardMsg + '！');
          broadcastIfHost();
          syncUI();
          await showSpeechAndWait(p, '耶！玩小遊戲贏了好多獎金！');
        } else {
          p.points = (p.points || 0) + earnedPts;
          E.addLog(state, '🎮 ' + p.name + ' 完成夜市小遊戲，贏得 +' + earnedPts + ' 點數！', '#facc15');
          R.spawnParticles('coins', p.pos);
          R.addFloatingText('+' + earnedPts + '點！', p.pos, '#facc15');
          showEventBanner('🎉 夜市小遊戲大豐收！獲得 +' + earnedPts + ' 點數！');
          broadcastIfHost();
          syncUI();
          await showSpeechAndWait(p, '太讚了！玩小遊戲直接賺進' + earnedPts + '點點數！');
        }
        turnLock = false;
        finishTurnAfterAction();
      });
      return;
    }

    const tile = state.tiles[modalData.tileIndex];
    const p = state.players[state.currentPlayerIndex];
    if (!tile) return;

    let title = '', desc = '', acceptLabel = '';
    if (modalData.kind === 'buy') {
      title = '🏠 買下這塊地：' + tile.name;
      if (simple) {
        desc = `
          <div class="kid-action-box">
            <div class="kid-action-emoji">${tile.icon || '🏠'}</div>
            <div class="kid-action-headline">要買下「${tile.name}」嗎？</div>
            <div class="kid-action-price">💰 花費 ${E.formatMoney(modalData.cost)}（你現在有 ${E.formatMoney(p.cash)}）</div>
            <div class="kid-action-tip">買下來後，別人走到這裡就要付你 <b>${E.formatMoney(tile.baseRent)}</b> 過路費喔！</div>
          </div>
        `;
        acceptLabel = '✅ 買下來！';
      } else {
        desc = `<b>${tile.icon} ${tile.name}</b>（${tile.subtitle}）<br/>售價：<b style="color:#facc15;">${E.formatMoney(modalData.cost)}</b>｜基礎過路費：${E.formatMoney(tile.baseRent)}<br/>你的現金：${E.formatMoney(p.cash)}`;
        acceptLabel = '💰 買下來！';
      }
    } else if (modalData.kind === 'upgrade') {
      const lvNames = ['空地', '1層平房', '2層別墅', '3層公寓', '4層商辦大樓', '5層黃金摩天大廈'];
      title = simple ? ('🏗️ 幫「' + tile.name + '」蓋房子！') : ('🏗️ 加蓋樓層：' + tile.name);
      if (simple) {
        desc = `
          <div class="kid-action-box">
            <div class="kid-action-emoji">🏗️</div>
            <div class="kid-action-headline">把「${tile.name}」蓋成【${lvNames[tile.level + 1] || ((tile.level + 1) + '層樓')}】！</div>
            <div class="kid-action-price">🔨 蓋房費用 ${E.formatMoney(modalData.cost)}（你現在有 ${E.formatMoney(p.cash)}）</div>
            <div class="kid-action-tip">房子蓋得越高，別人走到這裡要給你的過路費就越多喔！</div>
          </div>
        `;
        acceptLabel = '🔨 蓋房子！';
      } else {
        desc = `目前建築：<b>${lvNames[tile.level] || (tile.level + '層')}</b> → 加蓋為 <b style="color:#38bdf8;">${lvNames[tile.level + 1] || ((tile.level + 1) + '層')}</b>！<br/>工程費：<b style="color:#facc15;">${E.formatMoney(modalData.cost)}</b>`;
        acceptLabel = '🔨 立即升級！';
      }
    } else if (modalData.kind === 'redeem') {
      title = '🔓 贖回抵押地產：' + tile.name;
      desc = `支付 <b style="color:#facc15;">${E.formatMoney(modalData.cost)}</b> 即可解除抵押！`;
      acceptLabel = '🔓 贖回地契';
    } else if (modalData.kind === 'buyout') {
      title = '🔥 財團霸氣併購：' + tile.name;
      desc = `你剛付給 ${modalData.ownerName} 過路費 ${E.formatMoney(modalData.rentPaid)}！<br/>是否加碼花費 <b style="color:#fb7185;">${E.formatMoney(modalData.cost)}</b> 直接強行收購這塊地？`;
      acceptLabel = '🔥 霸氣併購！';
    }

    showModal(`
      <div class="modal-header"><h3>${title}</h3></div>
      <div style="font-size:14px;line-height:1.7;color:#e2e8f0;">${desc}</div>
      <div class="modal-actions">
        <button id="btnActDecline" class="btn">先不要</button>
        <button id="btnActAccept" class="btn btn-primary">${acceptLabel}</button>
      </div>
    `);
    $('btnActAccept').addEventListener('click', function () { handlePendingDecision(true); });
    $('btnActDecline').addEventListener('click', function () { handlePendingDecision(false); });
  }

  // ==================== POINTS SHOP MODAL (VEHICLES + 13 CARDS WITH POINTS!) ====================
  function openPointsShopModal(onDone) {
    if (!state) return;
    const p = getMyDisplayPlayer();
    const canBuy = canLocalControlCurrentPlayer() && (state.phase === 'waiting_roll' || !!onDone);

    function renderShop() {
      const pts = p.points || 0;
      const vehHtml = window.TCRich.VEHICLES.filter(function (v) { return v.pointCost > 0; }).map(function (v) {
        const owned = (v.id === 'scooter' && p.hasScooter) || (v.id === 'car' && p.hasCar);
        const cant = owned || pts < v.pointCost || !canBuy;
        return `
          <div class="action-card-tile" style="border-color:#facc15;">
            <div>
              <div style="font-size:26px;">${v.icon}</div>
              <div style="font-weight:800;font-size:14px;color:#fde047;">${v.name}</div>
              <div style="font-size:11.5px;color:#cbd5e1;margin-top:3px;">${v.desc}</div>
            </div>
            <button class="btn btn-sm ${owned ? 'btn-green' : 'btn-primary'}" data-buy-veh="${v.id}" ${cant ? 'disabled' : ''}>
              ${owned ? '✅ 已擁有' : ('💎 ' + v.pointCost + ' 點購買')}
            </button>
          </div>
        `;
      }).join('');

      const cardsHtml = window.TCRich.CARDS.map(function (c) {
        const cant = !canBuy || pts < c.pointCost || p.cards.length >= E.MAX_CARDS;
        return `
          <div class="action-card-tile">
            <div>
              <div style="font-size:20px;">${c.icon}</div>
              <div style="font-weight:800;font-size:13px;color:#38bdf8;">${c.name}</div>
              <div style="font-size:11px;color:#cbd5e1;margin-top:3px;line-height:1.35;">${c.desc}</div>
            </div>
            <button class="btn btn-sm btn-cyan" data-buy-pt-card="${c.id}" ${cant ? 'disabled' : ''}>
              💎 ${c.pointCost} 點兌換
            </button>
          </div>
        `;
      }).join('');

      showModal(`
        <div class="modal-header">
          <h3>🛒 點數道具百貨（機車・跑車・心機卡牌）</h3>
          <button id="btnCloseShopTop" class="btn btn-sm">關閉</button>
        </div>
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;background:rgba(15,23,42,0.85);padding:9px 12px;border-radius:10px;margin-bottom:10px;font-size:13px;">
          <span>玩家：<b>${p.name}</b></span>
          <span style="color:#38bdf8;font-weight:800;">💎 可用點數：${pts} 點</span>
          <span>🃏 手牌：${p.cards.length} / 8 張</span>
        </div>
        <div style="font-size:13px;font-weight:800;color:#facc15;margin-bottom:6px;">🏎️ 交通工具（解鎖 2 顆 / 3 顆骰子 + 3D 載具外觀！）</div>
        <div class="card-grid" style="margin-bottom:14px;">${vehHtml}</div>
        <div style="font-size:13px;font-weight:800;color:#c084fc;margin-bottom:6px;">🃏 道具卡牌（全部使用點數購買，上限 8 張，含搶奪卡！）</div>
        <div class="card-grid">${cardsHtml}</div>
        <div class="modal-actions">
          <button id="btnCloseShopBottom" class="btn btn-primary">${onDone ? '離開商店並結束回合' : '返回地圖'}</button>
        </div>
      `, true);

      function done() { closeModal(); if (onDone) onDone(); }
      $('btnCloseShopTop').addEventListener('click', done);
      $('btnCloseShopBottom').addEventListener('click', done);

      $('modalBox').querySelectorAll('[data-buy-veh]').forEach(function (b) {
        b.addEventListener('click', function () {
          const vid = b.getAttribute('data-buy-veh');
          if (MP.isOnline() && !MP.isHost()) {
            MP.sendClientAction('buy_vehicle', { vehicleId: vid });
            closeModal();
            return;
          }
          const r = E.buyVehicleWithPoints(state, p.index, vid);
          if (r.ok) {
            A.play('win');
            R.spawnParticles('coins', p.pos);
            showEventBanner(r.vehicle.icon + ' 購買成功！解鎖 ' + r.vehicle.diceCount + ' 顆骰子！');
            broadcastIfHost();
            syncUI();
            renderShop();
          }
        });
      });

      $('modalBox').querySelectorAll('[data-buy-pt-card]').forEach(function (b) {
        b.addEventListener('click', function () {
          const cid = b.getAttribute('data-buy-pt-card');
          if (MP.isOnline() && !MP.isHost()) {
            MP.sendClientAction('buy_card_points', { cardId: cid });
            closeModal();
            return;
          }
          const r = E.buyCardWithPoints(state, p.index, cid);
          if (r.ok) {
            A.play('card');
            broadcastIfHost();
            syncUI();
            renderShop();
          }
        });
      });
    }
    renderShop();
  }

  function buildSparklineSvg(history, isUp) {
    if (!history || history.length < 2) return '';
    const min = Math.min.apply(null, history);
    const max = Math.max.apply(null, history);
    const span = max - min || 1;
    const pts = history.map(function (v, idx) {
      const x = (idx / (history.length - 1)) * 100;
      const y = 26 - ((v - min) / span) * 22;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return `<svg viewBox="0 0 100 30" style="width:100%;height:28px;"><polyline fill="none" stroke="${isUp ? '#f87171' : '#34d399'}" stroke-width="2.2" points="${pts}" /></svg>`;
  }

  function openStockMarketModal(isFreeFee, onDone) {
    if (!state) return;
    const cur = state.players[state.currentPlayerIndex];
    const canTrade = canLocalControlCurrentPlayer() && (state.phase === 'waiting_roll' || isFreeFee);

    function renderStockBody() {
      const portfolioVal = E.calcStockPortfolioValue(state, cur);
      const cardsHtml = state.stocks.map(function (st) {
        const held = (cur.stocks && cur.stocks[st.code]) || 0;
        const isUp = st.changePct >= 0;
        const pctLabel = (isUp ? '▲ +' : '▼ ') + st.changePct + '%';
        const limitTag = st.changePct >= 9.8 ? ' 🔥漲停' : (st.changePct <= -9.8 ? ' ❄️跌停' : '');
        const maxBuy = Math.floor(cur.cash / (st.price * 1.01));
        return `
          <div class="stock-item">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <b>${st.code} ${st.name}</b>
              <span class="${isUp ? 'stock-up' : 'stock-down'}" style="font-weight:800;font-size:13px;">$${st.price} (${pctLabel}${limitTag})</span>
            </div>
            <div style="font-size:11px;color:#94a3b8;">${st.desc}</div>
            ${buildSparklineSvg(st.history, isUp)}
            <div style="font-size:12px;color:#facc15;">持有：<b>${held}</b> 股（市值 ${E.formatMoney(held * st.price)}）</div>
            ${canTrade ? `
              <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:2px;">
                <button class="btn btn-sm btn-danger" data-buy="${st.code}" data-qty="5" ${maxBuy < 5 ? 'disabled' : ''}>買5股</button>
                <button class="btn btn-sm btn-danger" data-buy="${st.code}" data-qty="${Math.max(1, Math.min(20, maxBuy))}" ${maxBuy < 1 ? 'disabled' : ''}>買(${Math.min(20, maxBuy)})</button>
                <button class="btn btn-sm btn-green" data-sell="${st.code}" data-qty="${held}" ${held <= 0 ? 'disabled' : ''}>全賣</button>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

      showModal(`
        <div class="modal-header">
          <h3>📈 台灣證券交易所（紅漲綠跌・即時看盤）</h3>
          <button id="btnCloseStock" class="btn btn-sm">關閉</button>
        </div>
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;font-size:13px;background:rgba(15,23,42,0.8);padding:8px 12px;border-radius:10px;">
          <span>操盤手：<b>${cur.name}</b></span>
          <span>可用現金：<b style="color:#4ade80;">${E.formatMoney(cur.cash)}</b></span>
          <span>持股總市值：<b style="color:#facc15;">${E.formatMoney(portfolioVal)}</b></span>
        </div>
        <div style="font-size:12px;color:#fde047;margin-bottom:10px;">📰 ${state.newsHeadline}</div>
        <div class="stock-grid">${cardsHtml}</div>
        <div class="modal-actions">
          <button id="btnCloseStockBottom" class="btn btn-primary">${onDone ? '完成操盤並結束回合' : '返回地圖'}</button>
        </div>
      `, true);

      function doneFn() { closeModal(); if (onDone) onDone(); }
      $('btnCloseStock').addEventListener('click', doneFn);
      $('btnCloseStockBottom').addEventListener('click', doneFn);

      $('modalBox').querySelectorAll('[data-buy]').forEach(function (b) {
        b.addEventListener('click', function () {
          const code = b.getAttribute('data-buy');
          const qty = Number(b.getAttribute('data-qty'));
          if (MP.isOnline() && !MP.isHost()) {
            MP.sendClientAction('buy_stock', { code: code, qty: qty, isFreeFee: !!isFreeFee });
            closeModal(); return;
          }
          const r = E.buyStock(state, cur.index, code, qty, !!isFreeFee);
          if (r.ok) { A.play('stock'); broadcastIfHost(); syncUI(); renderStockBody(); }
        });
      });

      $('modalBox').querySelectorAll('[data-sell]').forEach(function (b) {
        b.addEventListener('click', function () {
          const code = b.getAttribute('data-sell');
          const qty = Number(b.getAttribute('data-qty'));
          if (MP.isOnline() && !MP.isHost()) {
            MP.sendClientAction('sell_stock', { code: code, qty: qty });
            closeModal(); return;
          }
          const r = E.sellStock(state, cur.index, code, qty);
          if (r.ok) { A.play('coin'); broadcastIfHost(); syncUI(); renderStockBody(); }
        });
      });
    }
    renderStockBody();
  }

  function openCardsModal() {
    if (!state) return;
    const cur = getMyDisplayPlayer();
    const canUse = canLocalControlCurrentPlayer() && state.phase === 'waiting_roll' && cur.index === state.currentPlayerIndex;
    const emptyMsg = E.isSimpleMode(state)
      ? '<div style="color:#cbd5e1;font-size:13.5px;padding:12px;">目前還沒有道具卡喔！走到「🍀 機會／命運」或「🎁 禮物格」就會免費送你卡片！</div>'
      : '<div style="color:#94a3b8;font-size:13px;padding:12px;">目前手牌是空的！用點數到「🛒 點數店」購買強力卡牌吧！</div>';

    const htmlCards = cur.cards.length === 0
      ? emptyMsg
      : `<div class="card-grid">` + cur.cards.map(function (cid, idx) {
          const c = window.TCRich.getCardById(cid);
          return `
            <div class="action-card-tile">
              <div>
                <div style="font-size:22px;">${c.icon}</div>
                <div style="font-weight:800;font-size:14px;color:#fde047;">${c.name}</div>
                <div style="font-size:11.5px;color:#cbd5e1;margin-top:4px;line-height:1.4;">${c.desc}</div>
              </div>
              <button class="btn btn-sm btn-primary" data-use-card="${idx}" ${!canUse ? 'disabled' : ''}>⚡ 發動卡牌</button>
            </div>
          `;
        }).join('') + `</div>`;

    showModal(`
      <div class="modal-header">
        <h3>🃏 ${cur.name} 的道具卡（上限 8 張｜目前 ${cur.cards.length}/8）</h3>
        <button id="btnCloseCards" class="btn btn-sm">關閉</button>
      </div>
      ${htmlCards}
    `, true);

    $('btnCloseCards').addEventListener('click', closeModal);
    $('modalBox').querySelectorAll('[data-use-card]').forEach(function (b) {
      b.addEventListener('click', function () {
        beginCardUsage(cur, Number(b.getAttribute('data-use-card')));
      });
    });
  }

  function beginCardUsage(player, cardIndex) {
    const cid = player.cards[cardIndex];
    const card = window.TCRich.getCardById(cid);
    if (!card) return;

    if (card.targetType === 'self') {
      executeCardWithTarget(player.index, cardIndex, null);
      return;
    }

    if (card.targetType === 'dice_value') {
      showModal(`
        <div class="modal-header"><h3>🎯 遙控骰子卡：請選擇步數 (1~6)</h3></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
          ${[1, 2, 3, 4, 5, 6].map(function (n) {
            return `<button class="btn btn-primary" style="font-size:20px;padding:16px;" data-dice-pick="${n}">🎲 ${n} 步</button>`;
          }).join('')}
        </div>
        <div class="modal-actions"><button id="btnCancelDicePick" class="btn">取消</button></div>
      `);
      $('btnCancelDicePick').addEventListener('click', closeModal);
      $('modalBox').querySelectorAll('[data-dice-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          executeCardWithTarget(player.index, cardIndex, Number(b.getAttribute('data-dice-pick')));
        });
      });
      return;
    }

    // Snatch Card: Reveal EVERY Opponent's Exact Held Cards so Player Picks the Exact Card!
    if (card.id === 'snatch_card') {
      const opps = state.players.filter(function (o) {
        return !o.bankrupt && o.index !== player.index && o.cards && o.cards.length > 0;
      });
      if (opps.length === 0) {
        showNoticeModal('😅', '沒有可搶奪的卡片', '目前沒有對手持有任何卡片，先留著這張搶奪卡吧！');
        return;
      }
      const oppBoxesHtml = opps.map(function (o) {
        const chips = o.cards.map(function (cId, cIdx) {
          const cObj = window.TCRich.getCardById(cId);
          return `<button class="snatch-card-chip" data-snatch-opp="${o.index}" data-snatch-idx="${cIdx}" title="${cObj ? cObj.desc : ''}">${cObj ? cObj.icon : '🃏'} ${cObj ? cObj.name : cId}</button>`;
        }).join('');
        return `
          <div class="snatch-opp-box" style="border-left:4px solid ${o.color};">
            <div class="snatch-opp-header">
              <span>${o.emoji} ${o.name} ${o.shield ? '<span style="color:#38bdf8;font-size:11px;">(🛡️有護盾)</span>' : ''}</span>
              <span style="color:#fde047;font-size:12px;">持有 ${o.cards.length} 張卡片</span>
            </div>
            <div class="snatch-cards-wrap">${chips}</div>
          </div>
        `;
      }).join('');

      showModal(`
        <div class="modal-header"><h3>🧲 妙手空空搶奪卡：透視對手手牌，點擊要搶走的卡片！</h3></div>
        <div style="font-size:12px;color:#cbd5e1;margin-bottom:10px;">直接點擊你想要的對手卡片即可一把搶過來！</div>
        ${oppBoxesHtml}
        <div class="modal-actions"><button id="btnCancelSnatch" class="btn">取消</button></div>
      `, true);
      $('btnCancelSnatch').addEventListener('click', closeModal);
      $('modalBox').querySelectorAll('[data-snatch-opp]').forEach(function (b) {
        b.addEventListener('click', function () {
          executeCardWithTarget(player.index, cardIndex, {
            oppIndex: Number(b.getAttribute('data-snatch-opp')),
            oppCardIndex: Number(b.getAttribute('data-snatch-idx'))
          });
        });
      });
      return;
    }

    if (card.targetType === 'opponent' || card.targetType === 'opponent_with_cards') {
      const opps = state.players.filter(function (o) {
        if (o.bankrupt || o.index === player.index) return false;
        if (card.targetType === 'opponent_with_cards') return o.cards && o.cards.length > 0;
        return true;
      });
      if (opps.length === 0) {
        showNoticeModal('😅', '沒有可施放的對象', '目前沒有符合條件的對手，先留著這張卡片吧！');
        return;
      }
      showModal(`
        <div class="modal-header"><h3>${card.icon} ${card.name}：請選擇目標對手</h3></div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${opps.map(function (o) {
            return `<button class="btn btn-cyan" style="justify-content:space-between;" data-opp-pick="${o.index}">
              <span>${o.emoji} ${o.name} ${o.shield ? '(🛡️有護盾)' : ''}</span>
              <span>🃏手牌 ${o.cards.length}張 ｜ 總 ${E.formatMoney(E.calcNetWorth(state, o))}</span>
            </button>`;
          }).join('')}
        </div>
        <div class="modal-actions"><button id="btnCancelOppPick" class="btn">取消</button></div>
      `);
      $('btnCancelOppPick').addEventListener('click', closeModal);
      $('modalBox').querySelectorAll('[data-opp-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          executeCardWithTarget(player.index, cardIndex, Number(b.getAttribute('data-opp-pick')));
        });
      });
      return;
    }

    // Red Card & Black Card: Flip ENTIRE Taiwan Stock Market Red/Black OR Pick a Single Stock!
    if (card.targetType === 'stock') {
      const isRed = card.id === 'insider_up';
      const allBtnLabel = isRed
        ? '🔴 全台股立刻翻紅！（所有股票大漲 +10% 漲停潮！）'
        : '🟢 全台股立刻翻黑！（所有股票重挫 -10% 跌停潮！）';
      showModal(`
        <div class="modal-header"><h3>${card.icon} ${card.name}：操盤全台股市！</h3></div>
        <button class="btn ${isRed ? 'btn-danger' : 'btn-green'}" style="width:100%;padding:13px;font-size:14.5px;margin-bottom:12px;" data-stock-pick="ALL_MARKET">
          ${allBtnLabel}
        </button>
        <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">或指定單一檔個股立即翻${isRed ? '紅' : '黑'}：</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          ${state.stocks.map(function (st) {
            return `<button class="btn btn-cyan" data-stock-pick="${st.code}">${st.code} ${st.name} ($${st.price})</button>`;
          }).join('')}
        </div>
        <div class="modal-actions"><button id="btnCancelStPick" class="btn">取消</button></div>
      `);
      $('btnCancelStPick').addEventListener('click', closeModal);
      $('modalBox').querySelectorAll('[data-stock-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          executeCardWithTarget(player.index, cardIndex, b.getAttribute('data-stock-pick'));
        });
      });
      return;
    }

    if (card.targetType === 'tile' || card.targetType === 'enemy_property' || card.targetType === 'own_property') {
      const allValidIndices = state.tiles
        .filter(function (t) {
          if (card.targetType === 'tile') {
            return card.id === 'landmine' ? !t.landmine : !t.roadblock;
          }
          if (card.targetType === 'own_property') {
            return t.type === 'property' && t.owner === player.index && !t.mortgaged && t.level < E.MAX_BUILDING_LEVEL;
          }
          return t.type === 'property' && t.owner !== null && t.owner !== player.index;
        })
        .map(function (t) { return t.index; });

      if (allValidIndices.length === 0) {
        const emptyMsg = card.targetType === 'own_property'
          ? '你目前沒有可加蓋（未滿 5F 且未抵押）的自有房屋，先留著蓋屋卡吧！'
          : '對手目前還沒有可攻擊的地產，先保留這張神卡吧！';
        showNoticeModal('😅', '目前沒有合適的目標格位', emptyMsg);
        return;
      }

      closeModal();
      const allValidSet = new Set(allValidIndices);
      pendingCardPick = {
        playerIndex: player.index,
        cardIndex: cardIndex,
        card: card,
        allValidSet: allValidSet,
        validSet: new Set(allValidIndices),
        viewportOnly: !!card.viewportOnly
      };

      if (card.viewportOnly && typeof R.getVisibleTileIndices === 'function') {
        const updateViewportTargets = function (visibleList) {
          if (!pendingCardPick || !pendingCardPick.viewportOnly) return;
          const vis = Array.isArray(visibleList) ? visibleList : R.getVisibleTileIndices();
          const inView = vis.filter(function (idx) { return pendingCardPick.allValidSet.has(idx); });
          pendingCardPick.validSet = new Set(inView);
          R.setHighlightTiles(inView);
          $('targetBannerText').textContent =
            card.icon + ' 限視野內施放【' + card.name + '】！目前視野內 ' + inView.length + ' 棟可選（可拖曳地圖或小地圖框框）';
        };
        R.setOnViewportChange(updateViewportTargets);
        updateViewportTargets(R.getVisibleTileIndices());
      } else {
        R.setHighlightTiles(allValidIndices);
        $('targetBannerText').textContent = card.icon + ' 拖曳地圖點擊發亮的格位施放【' + card.name + '】！';
      }
      $('targetBanner').classList.remove('hidden');
      updatePathPreview();
    }
  }

  // ==================== RICHMAN 4/11 FULL ASSET RANKINGS QUERY MODAL ====================
  function openRankingsModal() {
    if (!state) return;
    const rankings = E.getPlayerRankings(state);
    const cardsHtml = rankings.map(function (entry) {
      const p = entry.player;
      const sum = entry.summary;
      const ch = window.TCRich.getCharacterById(p.charId);
      const godObj = p.god ? window.TCRich.getGodById(p.god.id) : null;
      const isCur = p.index === state.currentPlayerIndex;
      const rankTag = entry.rank === 1 ? '👑 第 1 名' : ('#' + entry.rank);
      const statusList = [];
      statusList.push(p.hasCar ? '🚗跑車' : (p.hasScooter ? '🛵機車' : '🚶步行'));
      if (godObj) statusList.push(godObj.icon + godObj.name + '(' + p.god.turns + '回)');
      if (p.dir === -1) statusList.push('↩️逆行');
      if (p.hospitalTurns > 0) statusList.push('🏥住院(' + p.hospitalTurns + '回)');
      if (p.jailTurns > 0) statusList.push('⛓️看守所(' + p.jailTurns + '回)');
      if (p.shield) statusList.push('🛡️護盾');
      if (p.bankrupt) statusList.push('💀已破產');

      const propChips = sum.ownedTiles.length === 0
        ? '<span style="font-size:11px;color:#64748b;">尚無任何土地與房產</span>'
        : sum.ownedTiles.map(function (t) {
            const lvStr = t.level >= 5 ? '5F👑' : (t.level > 0 ? (t.level + 'F') : '空地');
            return `<button class="prop-chip" data-jump-tile="${t.index}" style="border-color:${t.color || p.color};">${t.icon} ${t.name} <b>${lvStr}</b>${t.mortgaged ? '(押)' : ''}</button>`;
          }).join('');

      return `
        <div class="ranking-card${isCur ? ' is-current' : ''}${p.bankrupt ? ' is-bankrupt' : ''}" style="border-left:5px solid ${p.color};">
          <div class="ranking-top">
            <div style="display:flex;align-items:center;gap:8px;">
              <img src="${ch.avatar}" style="width:36px;height:36px;border-radius:50%;border:2px solid ${p.color};" />
              <div>
                <div style="font-weight:900;font-size:14px;">
                  <span style="color:#facc15;">${rankTag}</span> ${p.emoji} ${p.name}
                  ${isCur ? '<span style="font-size:10.5px;background:#facc15;color:#0f172a;padding:1px 6px;border-radius:99px;margin-left:4px;">目前回合</span>' : ''}
                </div>
                <div style="font-size:11px;color:#cbd5e1;">${statusList.join(' ・ ')}</div>
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:14px;font-weight:900;color:#facc15;">總資產 ${E.formatMoney(sum.netWorth)}</div>
              <button class="btn btn-sm btn-cyan" data-jump-player="${p.index}" style="margin-top:3px;padding:2px 8px;font-size:10.5px;">📍 查看人物</button>
            </div>
          </div>
          <div class="ranking-metrics">
            <div class="ranking-metric">💵 現金：<b style="color:#4ade80;">${E.formatMoney(sum.cash)}</b></div>
            <div class="ranking-metric">🏦 銀行存款：<b style="color:#38bdf8;">${E.formatMoney(sum.bankDeposit || 0)}</b></div>
            ${E.isSimpleMode(state) ? '' : `<div class="ranking-metric">📈 股票：<b style="color:#f87171;">${E.formatMoney(sum.stockValue)}</b></div>`}
            ${E.isSimpleMode(state) ? '' : `<div class="ranking-metric">💎 點數：<b style="color:#38bdf8;">${sum.points} 點</b></div>`}
            <div class="ranking-metric">🗺️ 土地：<b style="color:#fde047;">${sum.landCount} 塊</b></div>
            <div class="ranking-metric">🏢 房產：<b style="color:#f472b6;">${sum.buildingCount} 棟 / 共 ${sum.totalFloors} 層</b></div>
            <div class="ranking-metric">🃏 道具卡：<b>${sum.cardCount} / 8 張</b></div>
          </div>
          <div class="prop-chips">${propChips}</div>
        </div>
      `;
    }).join('');

    showModal(`
      <div class="modal-header">
        <h3>🏆 全台富豪資產排行榜（排名・總資產・土地與房產明細）</h3>
        <button id="btnCloseRankings" class="btn btn-sm">關閉</button>
      </div>
      <div style="font-size:11.5px;color:#94a3b8;margin-bottom:8px;">💡 點擊任何一塊地標標籤，鏡頭將立刻飛往該地產位置！</div>
      ${cardsHtml}
    `, true);

    $('btnCloseRankings').addEventListener('click', closeModal);
    $('modalBox').querySelectorAll('[data-jump-player]').forEach(function (b) {
      b.addEventListener('click', function () {
        const idx = Number(b.getAttribute('data-jump-player'));
        closeModal();
        R.focusOnPlayer(idx, false);
      });
    });
    $('modalBox').querySelectorAll('[data-jump-tile]').forEach(function (b) {
      b.addEventListener('click', function () {
        const tidx = Number(b.getAttribute('data-jump-tile'));
        closeModal();
        R.focusOnTile(tidx, false);
      });
    });
  }

  // ==================== RICHMAN 4 CLASSIC TAIWAN LOTTERY MODAL ====================
  function openLotteryModal() {
    if (!state || !state.lottery) return;
    const p = getMyDisplayPlayer();
    const canBuy = canLocalControlCurrentPlayer() && state.phase === 'waiting_roll' && p && p.index === state.currentPlayerIndex;

    function renderLotto() {
      const lot = state.lottery;
      const ticketMap = (lot.tickets && !Array.isArray(lot.tickets)) ? lot.tickets : {};
      const myNums = (p && Array.isArray(ticketMap[p.index])) ? ticketMap[p.index] : [];
      const totalTicketsSold = Object.keys(ticketMap).reduce(function (sum, k) {
        return sum + (Array.isArray(ticketMap[k]) ? ticketMap[k].length : 0);
      }, 0);
      const tPrice = lot.ticketPrice || 1000;
      const remRounds = Math.max(1, lot.nextDrawRound - state.round);
      const ballsHtml = [];
      for (let n = 1; n <= 12; n++) {
        const picked = myNums.indexOf(n) >= 0;
        const disabled = !canBuy || picked || !p || p.cash < tPrice;
        ballsHtml.push(`<button class="lotto-ball${picked ? ' picked' : ''}" data-lotto-num="${n}" ${disabled ? 'disabled' : ''}>${n}號${picked ? '✓' : ''}</button>`);
      }

      const lastHtml = lot.lastDrawText
        ? `<div style="font-size:12px;color:#cbd5e1;background:rgba(15,23,42,0.8);padding:7px 10px;border-radius:8px;margin-bottom:8px;">${lot.lastDrawText}</div>`
        : '';

      showModal(`
        <div class="modal-header">
          <h3>🎰 台灣大樂透彩券行（經典大富翁開獎！）</h3>
          <button id="btnCloseLotto" class="btn btn-sm">關閉</button>
        </div>
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;background:linear-gradient(135deg,rgba(147,51,234,0.3),rgba(219,39,119,0.28));border:1px solid #fde047;border-radius:12px;padding:10px 12px;margin-bottom:10px;">
          <div>
            <div style="font-size:11px;color:#fbcfe8;">本期累積頭獎獎金</div>
            <div style="font-size:22px;font-weight:900;color:#fef08a;">${E.formatMoney(lot.jackpot)}</div>
          </div>
          <div style="text-align:right;font-size:12px;">
            <div>距離開獎：<b>剩 ${remRounds} 回合</b></div>
            <div>每注售價：<b style="color:#4ade80;">${E.formatMoney(tPrice)}</b>（你已買 ${myNums.length} 注）</div>
          </div>
        </div>
        ${lastHtml}
        <div style="font-size:12px;color:#e2e8f0;margin-bottom:4px;">選擇你的幸運號碼（1 ~ 12 號，中頭獎直接抱走全部獎金！）：</div>
        <div class="lotto-grid">${ballsHtml.join('')}</div>
        <div style="font-size:11.5px;color:#94a3b8;">本期全台共售出 ${totalTicketsSold} 注彩券。</div>
      `);

      $('btnCloseLotto').addEventListener('click', closeModal);
      $('modalBox').querySelectorAll('[data-lotto-num]').forEach(function (b) {
        b.addEventListener('click', function () {
          const num = Number(b.getAttribute('data-lotto-num'));
          if (MP.isOnline() && !MP.isHost()) {
            MP.sendClientAction('buy_lottery', { number: num });
            closeModal();
            return;
          }
          const r = E.buyLotteryTicket(state, p.index, num);
          if (r.ok) {
            A.play('coin');
            broadcastIfHost();
            syncUI();
            renderLotto();
          }
        });
      });
    }
    renderLotto();
  }

  async function executeCardWithTarget(playerIndex, cardIndex, target) {
    closeModal();
    cancelBoardTargetPick();
    if (MP.isOnline() && !MP.isHost()) {
      MP.sendClientAction('use_card', { cardIndex: cardIndex, target: target });
      return;
    }
    turnLock = true;
    const res = E.useCard(state, playerIndex, cardIndex, target);
    if (!res.ok) {
      turnLock = false;
      showNoticeModal('⚠️', '無法使用卡牌', res.msg);
      return;
    }
    if (res.remoteDiceValue) remoteDiceOverride = res.remoteDiceValue;
    if (res.effectType) A.play(res.effectType);
    if (res.animKind && R.playEventAnimation) {
      R.playEventAnimation(res.animKind, {
        label: res.msg,
        tileIndex: res.tileIndex,
        cardIcon: res.stolenCard ? res.stolenCard.icon : null
      });
    } else if (res.shieldBlocked && R.playEventAnimation) {
      R.playEventAnimation('shield', { label: '🛡️ 護盾防禦成功！', sublabel: res.msg });
    } else if (res.effectType === 'bomb') {
      R.spawnParticles('bomb', res.tileIndex);
      if (R.playEventAnimation) R.playEventAnimation('bomb', { label: res.msg, tileIndex: res.tileIndex });
    } else if (res.effectType === 'jail' && R.playEventAnimation) {
      R.playEventAnimation('jail', { title: '🚔 檢舉送看守所！', subtitle: res.msg });
    } else {
      R.spawnParticles('build', res.tileIndex != null ? res.tileIndex : state.players[playerIndex].pos);
    }
    showEventBanner(res.msg);
    broadcastIfHost();
    syncUI();
    await showSpeechAndWait(state.players[playerIndex], res.speech || res.msg);
    turnLock = false;
    syncUI();
  }

  function cancelBoardTargetPick() {
    pendingCardPick = null;
    if (R.setOnViewportChange) R.setOnViewportChange(null);
    R.clearHighlightTiles();
    $('targetBanner').classList.add('hidden');
    if (state) updatePathPreview();
  }

  function onBoardTileClicked(tileIndex) {
    if (!state) return;
    if (pendingCardPick) {
      if (pendingCardPick.validSet.has(tileIndex)) {
        executeCardWithTarget(pendingCardPick.playerIndex, pendingCardPick.cardIndex, tileIndex);
      } else if (pendingCardPick.viewportOnly && pendingCardPick.allValidSet && pendingCardPick.allValidSet.has(tileIndex)) {
        showEventBanner('🔍 此卡僅限視野內的房屋！請先移動視野將目標移入畫面再點擊！');
      }
      return;
    }
    const tile = state.tiles[tileIndex];
    if (!tile) return;
    A.play('click');
    const owner = tile.owner !== null ? state.players[tile.owner] : null;
    const lvNames = ['空地 (0F)', '1層平房 (1F)', '2層別墅 (2F)', '3層公寓 (3F)', '4層商辦大樓 (4F)', '5層黃金摩天大廈 (5F👑)'];

    let body = `<div style="font-size:13px;color:#cbd5e1;line-height:1.7;">`;
    body += `<div>${tile.subtitle || ''}</div>`;
    if (tile.type === 'property') {
      body += `<div>地價：<b>${E.formatMoney(tile.price)}</b>｜加蓋費用：<b>${E.formatMoney(tile.upgradeCost)}</b></div>`;
      body += `<div>目前擁有者：<b style="color:${owner ? owner.color : '#94a3b8'};">${owner ? owner.name : '無主空地'}</b>${tile.mortgaged ? '（抵押中）' : ''}</div>`;
      body += `<div>建築樓層：<b>${owner ? (lvNames[tile.level] || (tile.level + '層')) : '-'}</b></div>`;
      if (owner && !tile.mortgaged) {
        const bd = E.getRentBreakdown ? E.getRentBreakdown(state, tile.index) : { total: E.calcRent(state, tile.index), chainCount: 1, singleRent: E.calcRent(state, tile.index), isFullBlock: false, chainTiles: [] };
        if (bd.chainCount > 1) {
          body += `<div>單格租金：${E.formatMoney(bd.singleRent)}</div>`;
          body += `<div style="color:#facc15;font-weight:800;">🔗 同區連鎖 x${bd.chainCount} 累加過路費：${E.formatMoney(bd.total)}${bd.isFullBlock ? '（含全區壟斷 x1.25！）' : ''}</div>`;
          body += `<div style="font-size:11.5px;color:#94a3b8;">連鎖土地：${bd.chainTiles.map(function (ct) { return ct.name + '(' + ct.level + 'F)'; }).join(' + ')}</div>`;
        } else {
          body += `<div>目前過路費：<b style="color:#facc15;">${E.formatMoney(bd.total)}</b></div>`;
        }
      }
    } else if (tile.type === 'bank') {
      body += `<div style="color:#facc15;font-weight:800;">🏦 台灣銀行：銀行存款每週（每 7 回合）自動加發 5% 利息！經過或停留此格皆可存提款，剛好停在銀行更可立即多領 5% 幸運利息！</div>`;
    } else if (tile.type === 'hospital') {
      body += `<div style="color:#34d399;font-weight:800;">🏥 醫院病房：被地雷或飛彈炸傷會送來住院 2 回合，可靜養或繳 $2,500 立即出院！</div>`;
    } else if (tile.type === 'points') {
      body += `<div style="color:#38bdf8;font-weight:800;">💎 無土地點數補給格：停留直接領取 +${tile.pointsReward || 25} 點數！</div>`;
    } else if (tile.type === 'minigame') {
      body += `<div style="color:#f472b6;font-weight:800;">🎮 夜市小遊戲樂園：玩射氣球／接元寶／十八啦狂賺點數！</div>`;
    }
    if (tile.isFork) body += `<div style="color:#38bdf8;font-weight:800;">🔀 地圖岔路口：經過時可自由選擇行進方向，或讓系統隨機決定路線！</div>`;
    if (tile.roadblock) body += `<div style="color:#f59e0b;font-weight:800;">🚧 此格已被放置三角錐路障！</div>`;
    if (tile.landmine) body += `<div style="color:#ef4444;font-weight:800;">💥 警告！此格埋藏了大富翁地雷，踩中將被炸飛住院！</div>`;
    if (Array.isArray(state.boardGods)) {
      const bg = state.boardGods.find(function (x) { return x.tileIndex === tile.index; });
      if (bg) {
        const gObj = window.TCRich.getGodById(bg.id);
        if (gObj) body += `<div style="color:${gObj.good ? '#facc15' : '#94a3b8'};font-weight:800;">${gObj.icon} 巡邏神明【${gObj.name}】在此出沒：${gObj.desc}</div>`;
      }
    }
    body += `</div>`;

    showModal(`
      <div class="modal-header"><h3>${tile.icon} ${tile.name}</h3><button id="btnCloseTile" class="btn btn-sm">關閉</button></div>
      ${body}
    `);
    $('btnCloseTile').addEventListener('click', closeModal);
  }

  function openInGameSaveModal() {
    if (!state) return;
    const slots = S.listSlots();
    showModal(`
      <div class="modal-header"><h3>💾 儲存與載入遊戲進度</h3><button id="btnCloseSaveModal" class="btn btn-sm">關閉</button></div>
      <div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;">
        <button id="btnExportCurrentJson" class="btn btn-sm btn-cyan">⬇️ 匯出目前進度 (.json)</button>
        <label class="btn btn-sm btn-green" style="cursor:pointer;">
          📂 匯入 .json 存檔
          <input id="modalImportSaveInput" type="file" accept=".json" style="display:none;" />
        </label>
      </div>
      ${slots.map(function (sl) {
        const info = sl.meta
          ? `${sl.meta.mapName}・第${sl.meta.round}回・${new Date(sl.meta.savedAt).toLocaleString('zh-TW')}`
          : '空欄位';
        return `
          <div class="save-slot">
            <div><b>${sl.label}</b><div style="font-size:11px;color:#94a3b8;">${info}</div></div>
            <div style="display:flex;gap:6px;">
              ${sl.slotId !== 'autosave' ? `<button class="btn btn-sm btn-primary" data-save-to="${sl.slotId}">💾 覆蓋存檔</button>` : ''}
              ${sl.meta ? `<button class="btn btn-sm btn-green" data-load-from="${sl.slotId}">▶️ 載入</button>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    `);
    $('btnCloseSaveModal').addEventListener('click', closeModal);
    $('btnExportCurrentJson').addEventListener('click', function () {
      downloadTextFile('TCRich_' + state.mapName + '_R' + state.round + '.json', S.exportJson(state));
    });
    $('modalImportSaveInput').addEventListener('change', function (evt) {
      const f = evt.target.files && evt.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = function () {
        try { const st = S.parseImportJson(reader.result); closeModal(); launchLoadedState(st); }
        catch (e) { alert('匯入失敗：' + e.message); }
      };
      reader.readAsText(f);
    });
    $('modalBox').querySelectorAll('[data-save-to]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.saveToSlot(b.getAttribute('data-save-to'), state);
        A.play('coin'); openInGameSaveModal();
      });
    });
    $('modalBox').querySelectorAll('[data-load-from]').forEach(function (b) {
      b.addEventListener('click', function () {
        const data = S.loadFromSlot(b.getAttribute('data-load-from'));
        if (data && data.state) { closeModal(); launchLoadedState(data.state); }
      });
    });
  }

  function showVictoryModal() {
    A.play('win');
    R.spawnParticles('win');
    const winner = state.players[state.winnerIndex] || state.players[0];
    const ch = window.TCRich.getCharacterById(winner.charId);
    A.speak('恭喜' + winner.name + '稱霸台灣，榮登台味大富翁冠軍！', ch.voice);

    const ranked = state.players.slice().sort(function (a, b) {
      return E.calcNetWorth(state, b) - E.calcNetWorth(state, a);
    });
    showModal(`
      <div style="text-align:center;">
        <div style="font-size:46px;">🏆🎉🇹🇼</div>
        <h2 style="margin:6px 0;color:#facc15;">冠軍誕生：${winner.name}！</h2>
        <p style="color:#cbd5e1;font-size:13px;">${state.winReason}</p>
      </div>
      <div style="margin-top:12px;">
        ${ranked.map(function (p, i) {
          return `
            <div class="save-slot" style="border-left:4px solid ${p.color};">
              <div><b>#${i + 1} ${p.emoji} ${p.name}</b> ${p.bankrupt ? '(已破產)' : ''}</div>
              <div style="color:#facc15;font-weight:800;">總資產 ${E.formatMoney(E.calcNetWorth(state, p))}</div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="modal-actions" style="justify-content:center;">
        <button id="btnVictoryHome" class="btn btn-primary">🏠 返回主選單再戰一局！</button>
      </div>
    `);
    $('btnVictoryHome').addEventListener('click', function () { closeModal(); returnToHome(false); });
  }

  function openSimpleRulesModal() {
    if (!state) return;
    showModal(`
      <div class="modal-header">
        <h3>🧸 輕鬆簡單版・3 步驟就會玩！</h3>
        <button id="btnCloseSimpleHelpTop" class="btn btn-sm">關閉</button>
      </div>
      <div class="simple-guide-grid">
        <div class="simple-guide-step">
          <div class="simple-guide-icon">🎲</div>
          <div class="simple-guide-title">1. 擲骰子走路</div>
          <div class="simple-guide-text">輪到你時點大按鈕「🎲 擲骰子！」往前走，每次繞回起點就會領薪水！</div>
        </div>
        <div class="simple-guide-step">
          <div class="simple-guide-icon">🏠</div>
          <div class="simple-guide-title">2. 買地蓋房子</div>
          <div class="simple-guide-text">走到空地可以買下來！再走到自己的地就可以蓋更高的房子喔！</div>
        </div>
        <div class="simple-guide-step">
          <div class="simple-guide-icon">💰</div>
          <div class="simple-guide-title">3. 收錢拿第一</div>
          <div class="simple-guide-text">別人走到你的房子要付你過路費！回合結束錢最多的人就是大贏家！</div>
        </div>
      </div>
      <div style="background:rgba(15,23,42,0.75);border:1px solid rgba(52,211,153,0.4);border-radius:12px;padding:10px 12px;font-size:12.5px;color:#cbd5e1;line-height:1.55;">
        💡 <b>小秘訣：</b>輕鬆版已自動關閉複雜的股票、大樂透、通膨與神明，只保留 5 張最好懂的道具卡（遙控骰子、蓋屋卡、保護罩、炸彈、搶奪卡）。隨時可以點上方「⚙️ 設定」切換成完整進階版！
      </div>
      <div class="modal-actions">
        <button id="btnSimpleHelpSettings" class="btn btn-cyan" type="button">⚙️ 去設定切換進階版</button>
        <button id="btnCloseSimpleHelp" class="btn btn-primary" type="button">🚀 我懂了，繼續玩！</button>
      </div>
    `, true);

    $('btnCloseSimpleHelpTop').addEventListener('click', closeModal);
    $('btnCloseSimpleHelp').addEventListener('click', closeModal);
    $('btnSimpleHelpSettings').addEventListener('click', function () {
      A.play('click');
      openInGameSettingsModal();
    });
  }

  function openInGameSettingsModal() {
    if (!state) return;
    clearTimeout(aiTimer);
    const canManagePlayers = isHostOrOffline();
    const isSimple = E.isSimpleMode(state);
    const curDiff = E.getDifficultyConfig(state);
    const diffList = ['easy', 'normal', 'hard', 'master'].map(function (id) { return E.DIFFICULTIES[id]; });

    const playerRowsHtml = state.players.map(function (p) {
      const ch = window.TCRich.getCharacterById(p.charId);
      const isCur = p.index === state.currentPlayerIndex;
      const isRemote = MP.isOnline() && !p.isAI && p.peerId && p.peerId !== 'local' && p.peerId !== MP.getPeerId();
      let badgeHtml = '';
      if (p.bankrupt) {
        badgeHtml = '<span class="player-ctrl-badge" style="background:rgba(239,68,68,0.22);color:#fca5a5;">已破產</span>';
      } else if (p.isAI) {
        badgeHtml = '<span class="player-ctrl-badge badge-ai">💻 電腦操作</span>';
      } else if (p.aiTakeover) {
        badgeHtml = '<span class="player-ctrl-badge badge-takeover">🤖 玩家託管中</span>';
      } else {
        badgeHtml = '<span class="player-ctrl-badge badge-human">🎮 玩家手動</span>';
      }

      let actionsHtml = '';
      if (!p.bankrupt && canManagePlayers && !isRemote) {
        if (p.isAI) {
          actionsHtml = `<button class="btn btn-sm btn-green" type="button" data-ctrl-mode="to_human" data-pidx="${p.index}">🎮 改為玩家操作</button>`;
        } else {
          actionsHtml =
            `<button class="btn btn-sm ${p.aiTakeover ? 'btn-primary' : 'btn-cyan'}" type="button" data-ctrl-mode="toggle_takeover" data-pidx="${p.index}">` +
            `${p.aiTakeover ? '🎮 取消託管' : '🤖 玩家託管'}</button>` +
            `<button class="btn btn-sm" type="button" data-ctrl-mode="to_ai" data-pidx="${p.index}">💻 轉電腦</button>`;
        }
      } else if (isRemote) {
        actionsHtml = '<span style="font-size:11px;color:#94a3b8;">連線玩家</span>';
      }

      return `
        <div class="player-ctrl-row${isCur ? ' is-current' : ''}">
          <div class="player-ctrl-meta">
            <img src="${ch.avatar}" alt="${p.name}" style="border-color:${p.color};" />
            <div>
              <div style="font-size:13.5px;font-weight:900;color:#fff;">
                ${p.emoji} ${p.name}${isCur ? ' <span style="color:#facc15;font-size:11px;">(目前回合)</span>' : ''}
              </div>
              <div style="font-size:11.5px;color:#cbd5e1;margin-top:2px;">
                現金 ${E.formatMoney(p.cash)} ${badgeHtml}
              </div>
            </div>
          </div>
          <div class="player-ctrl-actions">${actionsHtml}</div>
        </div>
      `;
    }).join('');

    showModal(`
      <div class="modal-header">
        <h3>⚙️ 遊戲設定</h3>
        <button id="btnCloseSettingsModal" class="btn btn-sm btn-primary" type="button">✕ 返回遊戲</button>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">
          <span>🧸 玩法複雜度模式（可隨時切換）</span>
          <span class="hud-pill hud-gold">${isSimple ? '🧸 輕鬆簡單版' : '🏆 經典進階版'}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="diff-pill${isSimple ? ' active' : ''}" type="button" data-set-simple="1" ${!canManagePlayers ? 'disabled' : ''}>🧸 輕鬆簡單版（小朋友推薦）</button>
          <button class="diff-pill${!isSimple ? ' active' : ''}" type="button" data-set-simple="0" ${!canManagePlayers ? 'disabled' : ''}>🏆 經典進階版（完整系統）</button>
        </div>
        <div class="diff-desc">${isSimple ? '目前為輕鬆簡單版：專注擲骰子、買地蓋房、收過路費與 5 張簡單道具卡！' : '目前為經典進階版：開啟台股紅黑翻盤、大樂透、13 張卡牌、機車／跑車與神明附身！'}</div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">
          <span>🎯 電腦 AI 難度（即時生效）</span>
          <span class="hud-pill hud-gold">${curDiff.emoji} ${curDiff.name}</span>
        </div>
        <div class="diff-grid">
          ${diffList.map(function (d) {
            const active = d.id === curDiff.id ? ' active' : '';
            return `<button class="diff-pill${active}" type="button" data-set-diff="${d.id}" ${!canManagePlayers ? 'disabled' : ''}>${d.emoji} ${d.name}</button>`;
          }).join('')}
        </div>
        <div class="diff-desc">${curDiff.desc}</div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">
          <span>👥 角色控制權（玩家託管 ／ 電腦改玩家操作）</span>
        </div>
        <div class="player-ctrl-list">${playerRowsHtml}</div>
      </div>

      <div class="settings-section">
        <div class="settings-section-title">
          <span>🔊 節奏、聲音與存檔</span>
        </div>
        <div class="settings-quick-row">
          <button id="btnSettingsSpeed" class="btn btn-sm" type="button">⏩ 速度：${speedFactor()}x</button>
          <button id="btnSettingsVoice" class="btn btn-sm ${A.isVoiceEnabled() ? 'btn-active' : ''}" type="button">🗣️ 語音：${A.isVoiceEnabled() ? '開' : '關'}</button>
          <button id="btnSettingsSfx" class="btn btn-sm ${A.isSfxEnabled() ? 'btn-active' : ''}" type="button">🔊 音效：${A.isSfxEnabled() ? '開' : '關'}</button>
          <button id="btnSettingsSave" class="btn btn-sm btn-cyan" type="button">💾 進度存檔 / 讀檔</button>
        </div>
      </div>

      <div class="settings-danger-box">
        <div>
          <div style="font-size:14px;font-weight:900;color:#fecdd3;">🚪 結束這局遊戲</div>
          <div style="font-size:11.5px;color:#fda4af;">離開前會詢問你是否將目前進度存檔</div>
        </div>
        <button id="btnSettingsEndGame" class="btn btn-danger" type="button">🚪 結束遊戲</button>
      </div>
    `, true);

    function closeAndResume() {
      A.play('click');
      closeModal();
      syncUI();
      scheduleAiIfNeeded();
    }

    $('btnCloseSettingsModal').addEventListener('click', closeAndResume);

    $('modalBox').querySelectorAll('[data-set-simple]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!state || !canManagePlayers) return;
        const nextSimple = btn.getAttribute('data-set-simple') === '1';
        state.settings.simpleMode = nextSimple;
        if (!nextSimple && (!Array.isArray(state.boardGods) || state.boardGods.length === 0)) {
          state.boardGods = [];
          E.spawnBoardGods(state, 3);
        }
        A.play('click');
        E.addLog(state, '⚙️ 玩法已切換為【' + (nextSimple ? '🧸 輕鬆簡單版' : '🏆 經典進階版') + '】！', '#34d399');
        broadcastIfHost();
        syncUI();
        openInGameSettingsModal();
      });
    });

    $('modalBox').querySelectorAll('[data-set-diff]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!state || !canManagePlayers) return;
        const nextDiff = btn.getAttribute('data-set-diff');
        if (!E.DIFFICULTIES[nextDiff]) return;
        state.settings.difficulty = nextDiff;
        const cfg = E.DIFFICULTIES[nextDiff];
        A.play('click');
        E.addLog(state, '⚙️ 電腦 AI 難度已調整為【' + cfg.emoji + ' ' + cfg.name + '】！', '#facc15');
        broadcastIfHost();
        syncUI();
        openInGameSettingsModal();
      });
    });

    $('modalBox').querySelectorAll('[data-ctrl-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!state || !canManagePlayers) return;
        const mode = btn.getAttribute('data-ctrl-mode');
        const pidx = Number(btn.getAttribute('data-pidx'));
        const target = state.players[pidx];
        if (!target || target.bankrupt) return;

        A.play('click');
        if (mode === 'to_human') {
          target.isAI = false;
          target.aiTakeover = false;
          target.peerId = 'local';
          target.name = target.name.replace(/\s*\(電腦\)$/, '');
          E.addLog(state, '🎮 已將「' + target.name + '」從電腦改為【玩家手動操作】！', '#10b981');
        } else if (mode === 'toggle_takeover') {
          target.aiTakeover = !target.aiTakeover;
          E.addLog(state, (target.aiTakeover ? '🤖 ' : '🎮 ') + target.name + (target.aiTakeover ? ' 已開啟【玩家託管】！' : ' 已取消託管，恢復【玩家手動】！'), '#38bdf8');
        } else if (mode === 'to_ai') {
          target.isAI = true;
          target.aiTakeover = false;
          E.addLog(state, '💻 已將「' + target.name + '」切換為【電腦操作】！', '#c084fc');
        }
        broadcastIfHost();
        syncUI();
        openInGameSettingsModal();
      });
    });

    $('btnSettingsSpeed').addEventListener('click', function () {
      const cur = state.settings.speed || 1;
      state.settings.speed = cur === 1 ? 1.5 : (cur === 1.5 ? 2 : 1);
      A.play('click');
      syncUI();
      openInGameSettingsModal();
    });
    $('btnSettingsVoice').addEventListener('click', function () {
      const next = !A.isVoiceEnabled();
      A.setVoiceEnabled(next);
      $('btnVoiceToggle').classList.toggle('btn-active', next);
      A.play('click');
      openInGameSettingsModal();
    });
    $('btnSettingsSfx').addEventListener('click', function () {
      const next = !A.isSfxEnabled();
      A.setSfxEnabled(next);
      $('btnSfxToggle').classList.toggle('btn-active', next);
      openInGameSettingsModal();
    });
    $('btnSettingsSave').addEventListener('click', function () {
      A.play('click');
      openInGameSaveModal();
    });
    $('btnSettingsEndGame').addEventListener('click', function () {
      A.play('click');
      openEndGameConfirmModal();
    });
  }

  function openEndGameConfirmModal(showSlotPicker) {
    if (!state) return;
    clearTimeout(aiTimer);
    const canSave = !MP.isOnline() && state.phase !== 'game_over';
    const slots = S.listSlots().filter(function (sl) { return sl.slotId !== 'autosave'; });

    const manualSlotsHtml = (showSlotPicker && canSave) ? `
      <div class="settings-section" style="margin-top:12px;margin-bottom:0;">
        <div class="settings-section-title"><span>📁 選擇要存入的欄位（存檔後立即結束）</span></div>
        ${slots.map(function (sl) {
          const info = sl.meta
            ? `${sl.meta.mapName}・第${sl.meta.round}回`
            : '空欄位';
          return `
            <div class="save-slot">
              <div><b>${sl.label}</b><div style="font-size:11px;color:#94a3b8;">${info}</div></div>
              <button class="btn btn-sm btn-primary" type="button" data-save-exit-slot="${sl.slotId}">💾 存入並結束</button>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    showModal(`
      <div class="modal-header">
        <h3>🚪 結束遊戲確認</h3>
      </div>
      <div style="font-size:14px;line-height:1.65;color:#e2e8f0;">
        目前正在進行：<b>${state.mapName}（第 ${state.round} / ${state.settings.maxRounds} 回合）</b><br/>
        ${canSave ? '請問結束遊戲前，是否要將目前進度存檔？' : '確定要結束目前的連線對戰並返回主選單嗎？'}
      </div>
      ${manualSlotsHtml}
      <div class="endgame-choice-stack">
        ${canSave ? `
          <button id="btnEndSaveAuto" class="btn btn-green endgame-choice-btn" type="button">💾 進度存檔並結束遊戲（自動存檔）</button>
          ${!showSlotPicker ? '<button id="btnEndPickSlot" class="btn btn-cyan endgame-choice-btn" type="button">📁 存檔至指定欄位並結束</button>' : ''}
        ` : ''}
        <button id="btnEndWithoutSave" class="btn btn-danger endgame-choice-btn" type="button">🗑️ ${canSave ? '不存檔，直接結束遊戲' : '確定結束遊戲'}</button>
        <button id="btnEndCancel" class="btn endgame-choice-btn" type="button">↩️ 繼續遊戲（取消）</button>
      </div>
    `);

    if ($('btnEndSaveAuto')) {
      $('btnEndSaveAuto').addEventListener('click', function () {
        S.saveToSlot('autosave', state);
        A.play('coin');
        closeModal();
        returnToHome(false);
      });
    }
    if ($('btnEndPickSlot')) {
      $('btnEndPickSlot').addEventListener('click', function () {
        A.play('click');
        openEndGameConfirmModal(true);
      });
    }
    $('modalBox').querySelectorAll('[data-save-exit-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const slotId = btn.getAttribute('data-save-exit-slot');
        S.saveToSlot(slotId, state);
        S.saveToSlot('autosave', state);
        A.play('coin');
        closeModal();
        returnToHome(false);
      });
    });
    $('btnEndWithoutSave').addEventListener('click', function () {
      A.play('click');
      closeModal();
      returnToHome(false);
    });
    $('btnEndCancel').addEventListener('click', function () {
      A.play('click');
      closeModal();
      syncUI();
      scheduleAiIfNeeded();
    });
  }

  function returnToHome(shouldAutoSave) {
    if (shouldAutoSave && state && state.phase !== 'game_over' && !MP.isOnline()) {
      S.saveToSlot('autosave', state);
    }
    clearTimeout(aiTimer);
    MP.disconnect();
    state = null;
    $('gameScreen').classList.add('hidden');
    $('homeScreen').classList.remove('hidden');
    showHomeView('start');
  }

  // ==================== MULTIPLAYER HOST HANDLERS ====================
  function setupMultiplayerEvents() {
    MP.on('rooms_discovered', renderDiscoveredLanRooms);
    MP.on('lobby_update', renderActiveLanRoom);
    MP.on('error', function (msg) { alert('📡 連線提示：' + msg); });
    MP.on('game_start', function (remoteState) { launchLoadedState(remoteState); });
    MP.on('state_sync', function (remoteState) {
      if (!MP.isHost()) { state = remoteState; syncUI(); }
    });
    MP.on('emote', function (msg) {
      if (!state) return;
      const p = state.players[msg.playerIndex];
      if (p) showSpeechAndWait(p, msg.icon + ' ' + msg.text);
    });
    MP.on('client_action', function (msg) {
      if (!MP.isHost() || !state) return;
      const cur = state.players[state.currentPlayerIndex];
      if (msg.action === 'toggle_ai_takeover') {
        const targetP = state.players.find(function (p) { return p.peerId === msg.peerId; });
        if (targetP) {
          targetP.aiTakeover = !targetP.aiTakeover;
          broadcastIfHost(); syncUI(); scheduleAiIfNeeded();
        }
        return;
      }
      if (!cur || cur.peerId !== msg.peerId) return;

      if (msg.action === 'roll') {
        if (msg.payload && msg.payload.diceCount) cur.selectedDiceCount = Math.min(msg.payload.diceCount, E.getMaxDiceForPlayer(cur));
        if (msg.payload && msg.payload.moveBonus) state.pendingMoveBonus = msg.payload.moveBonus;
        performRoll(msg.payload ? msg.payload.forcedSteps : null);
      } else if (msg.action === 'pay_bail') {
        performPayBail();
      } else if (msg.action === 'pay_medical') {
        performPayMedical();
      } else if (msg.action === 'buy_lottery') {
        E.buyLotteryTicket(state, cur.index, msg.payload.number);
        broadcastIfHost(); syncUI();
      } else if (msg.action === 'pending_decision') {
        handlePendingDecision(!!(msg.payload && msg.payload.accept));
      } else if (msg.action === 'buy_stock') {
        E.buyStock(state, cur.index, msg.payload.code, msg.payload.qty, !!msg.payload.isFreeFee);
        broadcastIfHost(); syncUI();
      } else if (msg.action === 'sell_stock') {
        E.sellStock(state, cur.index, msg.payload.code, msg.payload.qty);
        broadcastIfHost(); syncUI();
      } else if (msg.action === 'buy_vehicle') {
        E.buyVehicleWithPoints(state, cur.index, msg.payload.vehicleId);
        broadcastIfHost(); syncUI();
      } else if (msg.action === 'buy_card_points') {
        E.buyCardWithPoints(state, cur.index, msg.payload.cardId);
        broadcastIfHost(); syncUI();
      } else if (msg.action === 'use_card') {
        executeCardWithTarget(cur.index, msg.payload.cardIndex, msg.payload.target);
      }
    });
  }

  // ==================== BOOTSTRAP ====================
  function initApp() {
    $('lanCharSelect').innerHTML = window.TCRich.CHARACTERS.map(function (c) {
      return `<option value="${c.id}">${c.emoji} ${c.name} (${c.skillName})</option>`;
    }).join('');

    $('emoteBar').innerHTML = window.TCRich.QUICK_EMOTES.map(function (em, idx) {
      return `<button class="emote-btn" data-emote-idx="${idx}" title="${em.text}">${em.icon}</button>`;
    }).join('');
    $('emoteBar').querySelectorAll('.emote-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!state) return;
        const em = window.TCRich.QUICK_EMOTES[Number(b.getAttribute('data-emote-idx'))];
        const speaker = getMyDisplayPlayer() || state.players[state.currentPlayerIndex];
        if (MP.isOnline()) MP.sendEmote(speaker.index, em.icon, em.text);
        A.play('click');
        showSpeechAndWait(speaker, em.icon + ' ' + em.text);
      });
    });

    // Start Menu & Subview Navigation
    $('btnMenuNewGame').addEventListener('click', function () { A.play('click'); showHomeView('setup'); });
    $('btnMenuLoadGame').addEventListener('click', function () { A.play('click'); showHomeView('saves'); });
    $('btnMenuLan').addEventListener('click', function () { A.play('click'); showHomeView('lan'); });
    $('btnMenuMaps').addEventListener('click', function () { A.play('click'); showHomeView('maps'); });
    document.querySelectorAll('[data-back-home]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        A.play('click');
        showHomeView(btn.getAttribute('data-back-home') || 'start');
      });
    });

    // Step 1 (Map) -> Step 2 (Players & AI Count) (or straight back to Confirm if quick-editing)
    if ($('btnProceedPlayersSetup')) {
      $('btnProceedPlayersSetup').addEventListener('click', function () {
        A.play('coin');
        if (returnToConfirmFrom === 'setup') {
          returnToConfirmFrom = null;
          showHomeView('confirm');
        } else {
          showHomeView('players');
        }
      });
    }
    if ($('btnPlayersBackTop')) {
      $('btnPlayersBackTop').addEventListener('click', function () { A.play('click'); showHomeView('setup'); });
    }
    if ($('btnPlayersBackToMap')) {
      $('btnPlayersBackToMap').addEventListener('click', function () { A.play('click'); showHomeView('setup'); });
    }

    // Step 2 Human & AI Steppers (keeps 真人 + 電腦 === 總人數)
    function adjustHumanCount(delta) {
      const total = Number($('totalPlayersSelect').value) || 4;
      const curHumans = Number($('humanPlayersSelect').value) || 1;
      const nextHumans = Math.max(1, Math.min(total, curHumans + delta));
      if (nextHumans === curHumans) return;
      $('humanPlayersSelect').value = String(nextHumans);
      A.play('click');
      renderPlayersSetupView();
    }
    if ($('btnHumanMinus')) $('btnHumanMinus').addEventListener('click', function () { adjustHumanCount(-1); });
    if ($('btnHumanPlus')) $('btnHumanPlus').addEventListener('click', function () { adjustHumanCount(1); });
    if ($('btnAiMinus')) $('btnAiMinus').addEventListener('click', function () { adjustHumanCount(1); });
    if ($('btnAiPlus')) $('btnAiPlus').addEventListener('click', function () { adjustHumanCount(-1); });

    // Step 2 (Players) -> Step 3 (Rules & Difficulty)
    if ($('btnProceedRulesSetup')) {
      $('btnProceedRulesSetup').addEventListener('click', function () {
        A.play('coin');
        showHomeView('rules');
      });
    }
    if ($('btnRulesBackTop')) {
      $('btnRulesBackTop').addEventListener('click', function () { A.play('click'); showHomeView('players'); });
    }
    if ($('btnRulesBackToPlayers')) {
      $('btnRulesBackToPlayers').addEventListener('click', function () { A.play('click'); showHomeView('players'); });
    }

    // Step 3 Simple vs Classic Mode Toggle + Tactile Difficulty & Preset Pills
    if ($('btnModeSimple')) {
      $('btnModeSimple').addEventListener('click', function () {
        A.play('click');
        setSelectedSimpleMode(true, true);
      });
    }
    if ($('btnModeClassic')) {
      $('btnModeClassic').addEventListener('click', function () {
        A.play('click');
        setSelectedSimpleMode(false, true);
      });
    }
    if ($('difficultyPills')) {
      $('difficultyPills').querySelectorAll('[data-diff]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const val = btn.getAttribute('data-diff');
          if ($('difficultySelect') && val) $('difficultySelect').value = val;
          A.play('click');
          renderRulesSetupView();
        });
      });
    }
    if ($('presetPills')) {
      $('presetPills').querySelectorAll('[data-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const val = btn.getAttribute('data-preset');
          if ($('presetSelect') && val) $('presetSelect').value = val;
          A.play('click');
          renderRulesSetupView();
        });
      });
    }

    $('btnQuickAddMap').addEventListener('click', function () { A.play('click'); showHomeView('maps'); });
    $('btnProceedCharPick').addEventListener('click', function () {
      A.play('coin');
      if (returnToConfirmFrom === 'rules') {
        returnToConfirmFrom = null;
        showHomeView('confirm');
      } else {
        startCharPickerFlow();
      }
    });

    // Step 4 Character Showcase Back Controls (Previous Slot -> Step 3 Rules)
    $('btnBackToSetup').addEventListener('click', stepBackFromCharPicker);
    $('btnRepickPrevPlayer').addEventListener('click', function () {
      A.play('click');
      showHomeView('rules');
    });

    // Step 5 Final Confirmation Page Controls
    if ($('btnConfirmBackTop')) $('btnConfirmBackTop').addEventListener('click', stepBackFromConfirm);
    if ($('btnConfirmBackToChars')) $('btnConfirmBackToChars').addEventListener('click', stepBackFromConfirm);
    if ($('btnConfirmEditChars')) {
      $('btnConfirmEditChars').addEventListener('click', function () {
        A.play('click');
        startCharPickerFlow();
      });
    }
    if ($('btnFinalStartGame')) {
      $('btnFinalStartGame').addEventListener('click', function () {
        A.play('coin');
        launchFromCharPickState();
      });
    }

    // Android hardware/gesture Back button integration
    window.onAndroidBackPressed = function () {
      if (!$('modalBackdrop').classList.contains('hidden')) {
        closeModal();
        if (state) { syncUI(); scheduleAiIfNeeded(); }
        return true;
      }
      if (!$('gameScreen').classList.contains('hidden') && state) {
        A.play('click');
        openInGameSettingsModal();
        return true;
      }
      if (!$('homeScreen').classList.contains('hidden')) {
        if (currentHomeView === 'confirm') {
          stepBackFromConfirm();
          return true;
        }
        if (currentHomeView === 'charpick') {
          stepBackFromCharPicker();
          return true;
        }
        if (currentHomeView === 'rules') {
          A.play('click');
          showHomeView('players');
          return true;
        }
        if (currentHomeView === 'players') {
          A.play('click');
          showHomeView('setup');
          return true;
        }
        if (currentHomeView !== 'start') {
          A.play('click');
          showHomeView('start');
          return true;
        }
      }
      return false;
    };
    // Map Preview Carousel arrows + horizontal swipe
    if ($('btnMapPrev')) $('btnMapPrev').addEventListener('click', function () { switchSelectedMap(-1); });
    if ($('btnMapNext')) $('btnMapNext').addEventListener('click', function () { switchSelectedMap(1); });
    attachHorizontalSwipe($('mapPreviewCard') && $('mapPreviewCard').parentElement, {
      visualEl: $('mapPreviewCard'),
      ignoreSelector: 'button, input, select, textarea, a',
      onPrev: function () { switchSelectedMap(-1); },
      onNext: function () { switchSelectedMap(1); }
    });

    // Character Showcase arrows + horizontal swipe (preserves 360° 3D rotation on #char3dCanvas!)
    $('btnCharPrev').addEventListener('click', function () { switchShowcaseChar(-1); });
    $('btnCharNext').addEventListener('click', function () { switchShowcaseChar(1); });
    attachHorizontalSwipe($('charShowcaseCard') && $('charShowcaseCard').parentElement, {
      visualEl: $('charShowcaseCard'),
      ignoreSelector: '#char3dCanvas, button, input, select, textarea, a',
      onPrev: function () { switchShowcaseChar(-1); },
      onNext: function () { switchShowcaseChar(1); }
    });

    $('btnConfirmCharPick').addEventListener('click', confirmCurrentCharPick);
    if ($('btnAiRandomOne')) $('btnAiRandomOne').addEventListener('click', pickRandomCurrentAi);
    if ($('btnAiRandomAll')) $('btnAiRandomAll').addEventListener('click', pickRandomAllRemainingAi);
    $('charPlayerNameInput').addEventListener('input', function () {
      userEditedNameForSlot = $('charPlayerNameInput').value.trim().length > 0;
    });
    $('btnPreviewVoice').addEventListener('click', function () {
      const ch = window.TCRich.CHARACTERS[pickState.browseIndex];
      if (ch) {
        A.play('click');
        A.speak(ch.catchphrase, ch.voice);
      }
    });

    $('btnAngleFront').addEventListener('click', function () {
      A.play('click');
      if (window.TCRich.Char3DViewer) {
        window.TCRich.Char3DViewer.setAngle(0, -0.12);
        $('btnAngleSpin').classList.remove('btn-active');
      }
    });
    $('btnAngleSide').addEventListener('click', function () {
      A.play('click');
      if (window.TCRich.Char3DViewer) {
        window.TCRich.Char3DViewer.setAngle(Math.PI * 0.5, -0.12);
        $('btnAngleSpin').classList.remove('btn-active');
      }
    });
    $('btnAngleBack').addEventListener('click', function () {
      A.play('click');
      if (window.TCRich.Char3DViewer) {
        window.TCRich.Char3DViewer.setAngle(Math.PI, -0.12);
        $('btnAngleSpin').classList.remove('btn-active');
      }
    });
    $('btnAngleSpin').addEventListener('click', function () {
      A.play('click');
      if (window.TCRich.Char3DViewer) {
        const spinning = window.TCRich.Char3DViewer.toggleAutoSpin();
        $('btnAngleSpin').classList.toggle('btn-active', spinning);
      }
    });

    // Keyboard Left/Right arrow support for Map Carousel & Character Showcase
    window.addEventListener('keydown', function (e) {
      if ($('homeScreen').classList.contains('hidden')) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (currentHomeView === 'charpick') {
        if (e.key === 'ArrowLeft') { e.preventDefault(); switchShowcaseChar(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); switchShowcaseChar(1); }
      } else if (currentHomeView === 'setup') {
        if (e.key === 'ArrowLeft') { e.preventDefault(); switchSelectedMap(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); switchSelectedMap(1); }
      }
    });

    window.addEventListener('resize', function () {
      if (!$('homeScreen').classList.contains('hidden') && currentHomeView === 'setup') {
        const m = window.TCRich.Maps.getById(selectedMapId);
        if (m) drawMapPreview(m);
      }
    });

    function resumeAutoSave() {
      const data = S.loadFromSlot('autosave');
      if (data && data.state) { A.play('coin'); launchLoadedState(data.state); }
    }
    $('btnQuickResume').addEventListener('click', resumeAutoSave);
    $('btnMenuQuickResume').addEventListener('click', resumeAutoSave);

    $('homeImportSaveFile').addEventListener('change', function (evt) {
      const f = evt.target.files && evt.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = function () {
        try { launchLoadedState(S.parseImportJson(r.result)); }
        catch (e) { alert('匯入存檔失敗：' + e.message); }
      };
      r.readAsText(f);
    });

    $('btnLoadTaoyuanSample').addEventListener('click', function () {
      const tpl = window.TCRich.Maps.getTemplate();
      $('customMapJsonEditor').value = JSON.stringify(tpl, null, 2);
      const added = window.TCRich.Maps.addCustomMap(tpl);
      selectedMapId = added.id;
      A.play('coin'); renderMapGrid(); renderCustomMapsWorkshop();
      alert('✨ 已成功新增「' + added.name + '」！');
    });
    $('btnDownloadMapTemplate').addEventListener('click', function () {
      downloadTextFile('TCRich_Map_Template.json', JSON.stringify(window.TCRich.Maps.getTemplate(), null, 2));
    });
    $('importMapFileInput').addEventListener('change', function (evt) {
      const f = evt.target.files && evt.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = function () {
        try {
          const raw = JSON.parse(r.result);
          const added = window.TCRich.Maps.addCustomMap(raw);
          $('customMapJsonEditor').value = JSON.stringify(raw, null, 2);
          selectedMapId = added.id;
          renderMapGrid(); renderCustomMapsWorkshop();
          alert('✅ 成功匯入自訂地圖：' + added.name);
        } catch (e) { alert('地圖格式錯誤：' + e.message); }
      };
      r.readAsText(f);
    });
    $('btnSaveCustomMapJson').addEventListener('click', function () {
      try {
        const raw = JSON.parse($('customMapJsonEditor').value);
        const added = window.TCRich.Maps.addCustomMap(raw);
        selectedMapId = added.id;
        A.play('coin'); renderMapGrid(); renderCustomMapsWorkshop();
        alert('✅ 地圖「' + added.name + '」已儲存並加入地圖列表！');
      } catch (e) { alert('JSON 語法或欄位錯誤：' + e.message); }
    });

    // LAN buttons
    $('btnCreateLanRoom').addEventListener('click', function () {
      const info = MP.startHosting($('lanRoomNameInput').value.trim() || '台灣大富翁房間', selectedMapId, $('lanNameInput').value.trim() || '房主', $('lanCharSelect').value || 'aming');
      if (info) renderActiveLanRoom(info);
    });
    $('btnRefreshLan').addEventListener('click', function () { A.play('click'); MP.startDiscovery(); });
    $('btnJoinManualIp').addEventListener('click', function () {
      const ip = $('lanManualIpInput').value.trim();
      if (!ip) return alert('請輸入房主 IP 位址，例如 192.168.1.50:8765');
      MP.joinRoom(ip, 8765, $('lanNameInput').value.trim() || '玩家', $('lanCharSelect').value || 'meifeng');
    });
    $('btnLeaveLanRoom').addEventListener('click', function () { MP.disconnect(); renderActiveLanRoom(null); });
    $('btnStartLanGame').addEventListener('click', function () {
      if (!MP.isHost()) return;
      const room = MP.getRoomInfo();
      const total = Number($('lanTotalPlayersSelect').value) || 4;
      const humans = (room && room.players && room.players.length > 0)
        ? room.players.map(function (pl) { return { name: pl.name, charId: pl.charId, peerId: pl.peerId }; })
        : [{ name: $('lanNameInput').value || '房主', charId: $('lanCharSelect').value || 'aming', peerId: MP.getPeerId() }];
      const lanState = E.createGameState({
        mapId: selectedMapId,
        presetId: $('presetSelect').value || 'standard',
        totalPlayers: Math.max(total, humans.length),
        humans: humans
      });
      MP.broadcastGameStart(lanState);
      launchLoadedState(lanState);
    });

    // Dice Count / Vehicle Selector Buttons!
    function selectDiceCount(cnt) {
      if (!state || !canLocalControlCurrentPlayer()) return;
      const p = state.players[state.currentPlayerIndex];
      A.play('click');
      if (cnt === 2 && !p.hasScooter) {
        openPointsShopModal();
        return;
      }
      if (cnt === 3 && !p.hasCar) {
        openPointsShopModal();
        return;
      }
      p.selectedDiceCount = cnt;
      syncUI();
    }
    $('btnDice1').addEventListener('click', function () { selectDiceCount(1); });
    $('btnDice2').addEventListener('click', function () { selectDiceCount(2); });
    $('btnDice3').addEventListener('click', function () { selectDiceCount(3); });

    // Camera Pan/Zoom/Cycle-Next-Player Controls
    $('btnCamZoomIn').addEventListener('click', function () { A.play('click'); R.zoomBy(1.22); });
    $('btnCamZoomOut').addEventListener('click', function () { A.play('click'); R.zoomBy(0.8); });
    $('btnCamFollow').addEventListener('click', function () {
      if (!state) return;
      A.play('click');
      const alive = state.players.filter(function (p) { return !p.bankrupt; });
      if (alive.length === 0) return;

      // Cycle to the next alive player's position on each tap!
      const baseIdx = inspectPlayerCursor === null ? state.currentPlayerIndex : inspectPlayerCursor;
      const curPos = alive.findIndex(function (p) { return p.index === baseIdx; });
      const nextPos = (curPos >= 0 ? (curPos + 1) : 0) % alive.length;
      const targetP = alive[nextPos];
      inspectPlayerCursor = targetP.index;

      R.focusOnPlayer(targetP.index, false);
      const tile = state.tiles[targetP.pos];
      $('btnCamFollow').textContent = '📍' + targetP.emoji + ' ' + (nextPos + 1) + '/' + alive.length;
      showEventBanner(
        '📍 查看人物 (' + (nextPos + 1) + '/' + alive.length + ')：' +
        targetP.emoji + ' ' + targetP.name +
        (targetP.index === state.currentPlayerIndex ? '（當前回合）' : '') +
        (tile ? ('｜位置：「' + tile.name + '」') : '')
      );
    });

    // In-Game Actions
    $('btnRollDice').addEventListener('click', function () { performRoll(); });
    $('btnPayBail').addEventListener('click', function () { performPayBail(); });
    if ($('btnPayMedical')) $('btnPayMedical').addEventListener('click', function () { performPayMedical(); });
    $('btnStepBoost').addEventListener('click', function () {
      if (!state) return;
      state.pendingMoveBonus = state.pendingMoveBonus === 1 ? 0 : 1;
      A.play('click'); syncUI();
    });
    if ($('btnTopRankings')) $('btnTopRankings').addEventListener('click', function () { A.play('click'); openRankingsModal(); });
    if ($('btnOpenRankings')) $('btnOpenRankings').addEventListener('click', function () { A.play('click'); openRankingsModal(); });
    if ($('btnOpenLottery')) $('btnOpenLottery').addEventListener('click', function () { A.play('click'); openLotteryModal(); });
    if ($('hudLotteryPill')) $('hudLotteryPill').addEventListener('click', function () { A.play('click'); openLotteryModal(); });
    if ($('btnToggleLog')) {
      $('btnToggleLog').addEventListener('click', function () {
        A.play('click');
        $('logBox').classList.toggle('hidden');
      });
    }
    $('btnOpenStock').addEventListener('click', function () { A.play('click'); openStockMarketModal(false); });
    $('btnOpenCards').addEventListener('click', function () { A.play('click'); openCardsModal(); });
    $('btnOpenPointsShop').addEventListener('click', function () { A.play('click'); openPointsShopModal(); });
    if ($('btnSimpleHelp')) $('btnSimpleHelp').addEventListener('click', function () { A.play('click'); openSimpleRulesModal(); });
    $('btnCancelTarget').addEventListener('click', cancelBoardTargetPick);

    function togglePause() {
      if (!state) return;
      state.paused = !state.paused;
      A.play('click');
      broadcastIfHost(); syncUI();
      if (!state.paused) scheduleAiIfNeeded();
    }
    $('btnPauseToggle').addEventListener('click', togglePause);
    $('btnResumeOverlay').addEventListener('click', togglePause);
    if ($('btnOpenSettings')) $('btnOpenSettings').addEventListener('click', function () { A.play('click'); openInGameSettingsModal(); });
    if ($('btnOverlaySettings')) $('btnOverlaySettings').addEventListener('click', function () { A.play('click'); openInGameSettingsModal(); });
    $('btnOverlaySave').addEventListener('click', openInGameSaveModal);
    if ($('btnOverlayEndGame')) $('btnOverlayEndGame').addEventListener('click', function () { A.play('click'); openEndGameConfirmModal(false); });

    $('btnAiTakeover').addEventListener('click', function () {
      if (!state) return;
      A.play('click');
      if (MP.isOnline() && !MP.isHost()) { MP.sendClientAction('toggle_ai_takeover'); return; }
      const target = getMyDisplayPlayer();
      if (target && !target.isAI) {
        target.aiTakeover = !target.aiTakeover;
        E.addLog(state, '🤖 ' + target.name + (target.aiTakeover ? ' 已開啟【電腦代管】！' : ' 已切回【真人手動】！'), '#38bdf8');
        broadcastIfHost(); syncUI(); scheduleAiIfNeeded();
      }
    });

    // Speed toggle: 1x (舒暢看清楚) -> 1.5x -> 2x
    $('btnSpeedToggle').addEventListener('click', function () {
      if (!state) return;
      const cur = state.settings.speed || 1;
      state.settings.speed = cur === 1 ? 1.5 : (cur === 1.5 ? 2 : 1);
      A.play('click'); syncUI();
    });

    $('btnVoiceToggle').addEventListener('click', function () {
      const next = !A.isVoiceEnabled();
      A.setVoiceEnabled(next);
      $('btnVoiceToggle').classList.toggle('btn-active', next);
    });
    $('btnSfxToggle').addEventListener('click', function () {
      const next = !A.isSfxEnabled();
      A.setSfxEnabled(next);
      $('btnSfxToggle').classList.toggle('btn-active', next);
    });

    $('btnOpenSaveModal').addEventListener('click', openInGameSaveModal);
    $('btnBackHome').addEventListener('click', function () {
      A.play('click');
      openEndGameConfirmModal(false);
    });

    if (window.location && /^https?:$/i.test(window.location.protocol) && window.location.hostname !== 'tcrich.local') {
      $('lanManualIpInput').value = window.location.host;
    }

    setupMultiplayerEvents();
    renderMapGrid();
    renderHomeSaveSlots();
    renderCustomMapsWorkshop();
    showHomeView('start');
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
