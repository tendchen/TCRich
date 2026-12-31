window.TCRich = window.TCRich || {};

(function () {
  let canvas = null;
  let ctx = null;
  let viewW = 800;
  let viewH = 420;
  let currentStateRef = null;
  let onTileClickCallback = null;
  let animFrameId = null;

  // Camera state (world coords -> screen coords)
  const cam = {
    x: 800,
    y: 700,
    targetX: 800,
    targetY: 700,
    zoom: 0.92,
    targetZoom: 0.92,
    autoFollow: true
  };

  // Drag / Pan / Pinch / Minimap Drag state
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let camStartX = 0;
  let camStartY = 0;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let isDraggingMinimap = false;
  let minimapGrabOffsetX = 0;
  let minimapGrabOffsetY = 0;
  let activePointerId = null;

  // Smooth interpolated 3D character positions & walk cycles
  const visualChars = {};
  let particles = [];
  let floatingTexts = [];
  let diceAnim = { active: false, values: [1], startTime: 0, endTime: 0, dice: [], landSoundPlayed: false };
  let highlightTiles = null;
  let selectedTileIndex = null;
  let pathPreviewItems = [];
  let pathPreviewByTile = {};
  let eventAnims = [];
  let screenShake = { intensity: 0, endTime: 0 };
  let onViewportChangeCallback = null;
  let lastViewportNotifyAt = 0;
  let lastViewportSig = '';

  // Minimap hit rects (entire minimap + yellow viewport frame)
  const miniRect = { x: 0, y: 0, w: 120, h: 120 };
  const miniViewBox = { x: 0, y: 0, w: 30, h: 30 };

  function roundRectPath(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - viewW / 2) / cam.zoom + cam.x,
      y: (sy - viewH / 2) / cam.zoom + cam.y
    };
  }

  function focusOnTile(tileIndex, immediate) {
    if (!currentStateRef) return;
    const t = currentStateRef.tiles[tileIndex];
    if (!t) return;
    cam.autoFollow = false;
    cam.targetX = t.x;
    cam.targetY = t.y;
    if (immediate) {
      cam.x = t.x;
      cam.y = t.y;
    }
  }

  function hexToRgba(hex, alpha) {
    if (!hex || hex[0] !== '#') return 'rgba(99, 102, 241, ' + alpha + ')';
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (isNaN(n)) return 'rgba(99, 102, 241, ' + alpha + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function focusOnPlayer(playerIndex, immediate) {
    if (!currentStateRef) return;
    const p = currentStateRef.players[playerIndex];
    if (!p) return;
    const vc = visualChars[playerIndex];
    const t = currentStateRef.tiles[p.pos];
    const tx = vc ? vc.x : (t ? t.x : 800);
    const ty = vc ? vc.y : (t ? t.y : 700);
    // Only auto-follow if focusing on the currently active turn player;
    // when inspecting another player, stay smoothly focused on them!
    cam.autoFollow = (playerIndex === currentStateRef.currentPlayerIndex);
    cam.targetX = tx;
    cam.targetY = ty;
    if (immediate) {
      cam.x = tx;
      cam.y = ty;
    }
  }

  function spawnParticles(type, tileIndex) {
    let wx = cam.x;
    let wy = cam.y;
    if (currentStateRef && tileIndex != null && currentStateRef.tiles[tileIndex]) {
      const t = currentStateRef.tiles[tileIndex];
      wx = t.x;
      wy = t.y - (type === 'build' ? 38 : 14);
    }
    const count = type === 'win' ? 110 : (type === 'bomb' ? 50 : 32);
    const colors =
      type === 'coins' ? ['#facc15', '#fbbf24', '#fef08a', '#38bdf8'] :
      type === 'bomb' ? ['#ef4444', '#f97316', '#fde047', '#ffffff'] :
      type === 'build' ? ['#38bdf8', '#facc15', '#34d399', '#ffffff'] :
      ['#f43f5e', '#facc15', '#38bdf8', '#10b981', '#a855f7', '#ec4899'];

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (type === 'win' ? 4.8 : 2.8) + Math.random() * 5.2;
      particles.push({
        x: wx,
        y: wy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.6,
        size: 4 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 1.0,
        decay: 0.015 + Math.random() * 0.018
      });
    }
  }

  function addFloatingText(text, tileIndex, color) {
    let wx = cam.x;
    let wy = cam.y;
    if (currentStateRef && tileIndex != null && currentStateRef.tiles[tileIndex]) {
      wx = currentStateRef.tiles[tileIndex].x;
      wy = currentStateRef.tiles[tileIndex].y - 54;
    }
    floatingTexts.push({
      text: text,
      x: wx,
      y: wy,
      color: color || '#facc15',
      life: 1.0
    });
  }

  // ==================== SCENIC RICHMAN 4/11 DECOR (TREES, PARKS, PONDS, HILLS) ====================
  function drawCuteTree(x, y, scale, sakura) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale || 1, scale || 1);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(2, 4, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-3.5, -14, 7, 17);
    const canopyGrad = ctx.createRadialGradient(-5, -24, 2, 0, -18, 17);
    if (sakura) {
      canopyGrad.addColorStop(0, '#fbcfe8');
      canopyGrad.addColorStop(0.55, '#f472b6');
      canopyGrad.addColorStop(1, '#be185d');
    } else {
      canopyGrad.addColorStop(0, '#86efac');
      canopyGrad.addColorStop(0.55, '#22c55e');
      canopyGrad.addColorStop(1, '#14532d');
    }
    ctx.fillStyle = canopyGrad;
    ctx.beginPath(); ctx.arc(0, -18, 16, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawDecorCell(dc, now) {
    const x = dc.x;
    const y = dc.y;
    ctx.save();
    if (dc.kind === 'park') {
      roundRectPath(ctx, x - 58, y - 46, 116, 92, 16);
      ctx.fillStyle = '#4ade80';
      ctx.fill();
      ctx.strokeStyle = '#86efac';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#fef3c7';
      ctx.beginPath(); ctx.ellipse(x, y + 4, 24, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const r = 8 + Math.sin(now / 260 + dc.gx) * 2;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.ellipse(x, y + 4, r, r * 0.65, 0, 0, Math.PI * 2); ctx.fill();

      drawCuteTree(x - 36, y - 16, 0.85, (dc.gx + dc.gy) % 3 === 0);
      drawCuteTree(x + 36, y + 18, 0.85, false);
    } else if (dc.kind === 'pond') {
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath(); ctx.ellipse(x, y, 48, 32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath(); ctx.ellipse(x - 12, y - 8, 16, 6, -0.2, 0, Math.PI * 2); ctx.fill();
      drawCuteTree(x + 40, y - 14, 0.78, false);
    } else if (dc.kind === 'hill') {
      ctx.fillStyle = '#166534';
      ctx.beginPath();
      ctx.moveTo(x - 52, y + 26);
      ctx.quadraticCurveTo(x - 12, y - 48, x + 10, y + 26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 30);
      ctx.quadraticCurveTo(x + 22, y - 34, x + 54, y + 30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(134, 239, 172, 0.38)';
      ctx.beginPath();
      ctx.moveTo(x - 14, y - 10);
      ctx.lineTo(x - 24, y + 14);
      ctx.lineTo(x - 4, y + 14);
      ctx.closePath();
      ctx.fill();
    } else {
      drawCuteTree(x - 28, y - 10, 0.92, false);
      drawCuteTree(x + 24, y - 16, 0.85, (dc.gx + dc.gy) % 4 === 0);
      drawCuteTree(x + 4, y + 22, 1.0, false);
    }
    ctx.restore();
  }

  // ==================== WORLD GROUND, ISLAND & DIRECT ROAD TILES (NO EXTRA EMPTY LOTS!) ====================
  function drawWorld(state, map, now) {
    // 1. Bright Coastal Ocean Background
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, viewH);
    oceanGrad.addColorStop(0, map.waterColor || '#1d6fa5');
    oceanGrad.addColorStop(1, '#0f3f63');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if (screenShake.endTime > now && screenShake.intensity > 0) {
      const remain = (screenShake.endTime - now) / 450;
      const amp = screenShake.intensity * Math.min(1, Math.max(0, remain));
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Sunlit ocean wave ripples
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.18)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const waveShift = Math.sin(now / 900) * 18;
    for (let wy = 40; wy < map.worldHeight; wy += 130) {
      for (let wx = 40; wx < map.worldWidth; wx += 220) {
        const ox = wx + ((wy % 260 === 0) ? 0 : 110) + waveShift;
        ctx.beginPath();
        ctx.moveTo(ox, wy);
        ctx.quadraticCurveTo(ox + 18, wy - 8, ox + 36, wy);
        ctx.quadraticCurveTo(ox + 54, wy + 8, ox + 72, wy);
        ctx.stroke();
      }
    }

    // 2. Sculpted Island / Region Landmass directly hugging the contiguous road loop
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (map.outline && map.outline.length >= 3) {
      ctx.beginPath();
      map.outline.forEach(function (pt, i) {
        if (i === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      });
      ctx.closePath();
      ctx.lineWidth = 195;
      ctx.strokeStyle = 'rgba(12, 42, 66, 0.45)';
      ctx.stroke();

      ctx.lineWidth = 172;
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();

      ctx.fillStyle = map.landColor || '#3f9b4c';
      ctx.fill();
      ctx.lineWidth = 152;
      ctx.strokeStyle = map.landColor || '#3f9b4c';
      ctx.stroke();
    }
    ctx.restore();

    // 3. Lush Interior Scenery (Parks, Trees, Ponds, Hills)
    if (Array.isArray(map.decorCells)) {
      map.decorCells.forEach(function (dc) {
        drawDecorCell(dc, now);
      });
    }

    // Geographic landmark nameplates
    if (Array.isArray(map.scenery)) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      map.scenery.forEach(function (sc) {
        ctx.font = 'bold 20px "Noto Sans TC", sans-serif';
        const tw = ctx.measureText(sc.label).width + 24;
        roundRectPath(ctx, sc.x - tw / 2, sc.y - 16, tw, 32, 16);
        ctx.fillStyle = sc.type === 'ocean' ? 'rgba(14, 116, 144, 0.58)' : 'rgba(15, 23, 42, 0.5)';
        ctx.fill();
        ctx.fillStyle = sc.type === 'ocean' ? '#e0f2fe' : '#fef08a';
        ctx.fillText(sc.label, sc.x, sc.y);
      });
    }

    // 4. Tightly Contiguous Road Tiles (NO separate empty land lots!)
    const sortedRoadTiles = state.tiles.slice().sort(function (a, b) {
      return a.y !== b.y ? a.y - b.y : a.x - b.x;
    });
    sortedRoadTiles.forEach(function (tile) {
      drawRoadTile(state, tile, map, now);
    });

    // Subtle crisp direction arrows on tile seams
    drawSeamDirectionArrows(state.tiles);

    // 5. Depth-Sorted 3D Layer: On-Tile 1F–5F Buildings + Roaming Board Gods + 3D Chibi Characters!
    const depthItems = [];

    // 5a. Owned property 3D buildings rising cleanly from the upper-rear of each property tile
    state.tiles.forEach(function (tile) {
      if (tile.type === 'property' && tile.owner !== null) {
        depthItems.push({
          kind: 'building',
          sortY: tile.y - 26,
          tile: tile
        });
      }
    });

    // 5b. Roaming Board Gods waiting on road tiles
    if (Array.isArray(state.boardGods)) {
      state.boardGods.forEach(function (bg) {
        const t = state.tiles[bg.tileIndex];
        if (!t) return;
        depthItems.push({
          kind: 'board_god',
          sortY: t.y + 8,
          bg: bg,
          tile: t
        });
      });
    }

    // 5c. Alive 3D Chibi Characters
    const alive = state.players.filter(function (p) { return !p.bankrupt; });
    const byPos = {};
    alive.forEach(function (p) {
      if (!byPos[p.pos]) byPos[p.pos] = [];
      byPos[p.pos].push(p);
    });
    alive.forEach(function (p) {
      const vc = visualChars[p.index];
      if (!vc) return;
      const peers = byPos[p.pos] || [p];
      const slotIdx = peers.indexOf(p);
      let ox = 0;
      let oy = 0;
      if (peers.length > 1 && !vc.moving) {
        const ang = (slotIdx / peers.length) * Math.PI * 2;
        ox = Math.cos(ang) * 30;
        oy = Math.sin(ang) * 16;
      }
      depthItems.push({
        kind: 'char',
        sortY: vc.y + oy + 20,
        p: p,
        vc: vc,
        ox: ox,
        oy: oy
      });
    });

    // 5c-pre. Glowing Path Lookahead Connector Line on Board
    if (pathPreviewItems && pathPreviewItems.length > 0) {
      drawPathPreviewUnderlay(state, now);
    }

    depthItems.sort(function (a, b) { return a.sortY - b.sortY; });
    depthItems.forEach(function (item) {
      if (item.kind === 'building') {
        drawOnTileBuilding3D(state, item.tile, now);
      } else if (item.kind === 'board_god') {
        drawBoardGod3D(item.bg, item.tile, now);
      } else {
        draw3DChibiCharacter(item.p, item.vc, item.ox, item.oy, item.p.index === state.currentPlayerIndex, now);
      }
    });

    // 5d. Crisp Path Lookahead Step & Toll Badges floating cleanly above buildings/tiles
    if (pathPreviewItems && pathPreviewItems.length > 0) {
      drawPathPreviewBadges(state, now);
    }

    // 6. World Particles & Floating Popups
    drawWorldEffects();

    ctx.restore();
  }

  function drawPathPreviewUnderlay(state, now) {
    const active = state.players[state.currentPlayerIndex];
    if (!active) return;
    const startTile = state.tiles[active.pos];
    if (!startTile) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -(now / 28);
    ctx.beginPath();
    ctx.moveTo(startTile.x, startTile.y);
    for (let i = 0; i < pathPreviewItems.length; i++) {
      const t = state.tiles[pathPreviewItems[i].tileIndex];
      if (!t) continue;
      ctx.lineTo(t.x, t.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawPathPreviewBadges(state, now) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 190);
    ctx.save();
    pathPreviewItems.forEach(function (item) {
      const t = state.tiles[item.tileIndex];
      if (!t) return;
      const isDanger = item.risk === 'danger';
      const isGood = item.risk === 'good';
      const isBuy = item.risk === 'buy';
      const isWarn = item.risk === 'warn';

      // Crisp step pill (+1, +2 ...) on top-left corner of tile
      const sx = t.x - 62;
      const sy = t.y - 54;
      roundRectPath(ctx, sx, sy, 34, 20, 8);
      ctx.fillStyle = item.reachable ? (isDanger ? '#dc2626' : '#0284c7') : 'rgba(51, 65, 85, 0.9)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.font = 'bold 11.5px monospace';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+' + item.step, sx + 17, sy + 10.5);

      // Clear Toll / Event Pill floating along bottom edge of tile
      let tagText = '';
      let bgCol = 'rgba(15, 23, 42, 0.92)';
      let borderCol = '#38bdf8';
      let txtCol = '#ffffff';

      if (item.hasLandmine) {
        tagText = '💥 地雷! 住院';
        bgCol = 'rgba(185, 28, 28, 0.96)';
        borderCol = '#fef08a';
      } else if (item.toll > 0) {
        tagText = '💸 -' + window.TCRich.Engine.formatMoney(item.toll) + (item.chainCount > 1 ? (' 🔗x' + item.chainCount) : '');
        bgCol = 'rgba(220, 38, 38, 0.96)';
        borderCol = '#fde047';
      } else if (item.tollNote) {
        tagText = item.tollNote;
        bgCol = 'rgba(14, 116, 144, 0.94)';
        borderCol = '#7dd3fc';
      } else if (isDanger) {
        tagText = item.effectText || '⚠️ 危險';
        bgCol = 'rgba(190, 18, 60, 0.94)';
        borderCol = '#fda4af';
      } else if (isBuy) {
        tagText = item.effectText || '🏠 可購買';
        bgCol = 'rgba(21, 128, 61, 0.94)';
        borderCol = '#86efac';
      } else if (isGood) {
        tagText = item.effectText || '✨ 好康';
        bgCol = 'rgba(3, 105, 161, 0.94)';
        borderCol = '#7dd3fc';
      } else if (isWarn) {
        tagText = item.effectText || '❓ 事件';
        bgCol = 'rgba(180, 83, 9, 0.92)';
        borderCol = '#fde68a';
      }

      if (tagText) {
        ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
        const tw = Math.max(76, ctx.measureText(tagText).width + 14);
        const by = t.y + 44 + (isDanger ? -pulse * 3 : 0);
        roundRectPath(ctx, t.x - tw / 2, by, tw, 22, 8);
        ctx.fillStyle = bgCol;
        ctx.fill();
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = isDanger ? 2.2 : 1.5;
        ctx.stroke();
        ctx.fillStyle = txtCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tagText, t.x, by + 11.5);
      }
    });
    ctx.restore();
  }

  function drawSeamDirectionArrows(tiles) {
    ctx.save();
    for (let i = 0; i < tiles.length; i++) {
      const a = tiles[i];
      const nextList = (Array.isArray(a.next) && a.next.length > 0) ? a.next : [(i + 1) % tiles.length];
      for (let k = 0; k < nextList.length; k++) {
        const b = tiles[nextList[k]];
        if (!b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.hypot(dx, dy) > 210) continue;
        const isBranchEdge = !!(a.isBranch || b.isBranch);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ang = Math.atan2(dy, dx);
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.fillStyle = isBranchEdge ? '#38bdf8' : '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-5, -6.5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, 6.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ==================== CRISP RICHMAN 4/11 ROAD TILE ====================
  function drawRoadTile(state, tile, map, now) {
    const w = map.tileW || 144;
    const h = map.tileH || 118;
    const x = tile.x - w / 2;
    const y = tile.y - h / 2;
    const owner = tile.owner !== null ? state.players[tile.owner] : null;
    const isHighlighted = highlightTiles && highlightTiles.has(tile.index);
    const isSelected = selectedTileIndex === tile.index;

    ctx.save();

    // Thick 3D block base shadow (tinted with owner color when owned!)
    roundRectPath(ctx, x, y + 8, w, h, 13);
    ctx.fillStyle = (tile.type === 'property' && owner && !tile.mortgaged) ? owner.color : (owner ? '#0f172a' : '#475569');
    ctx.fill();
    if (tile.type === 'property' && owner && !tile.mortgaged) {
      roundRectPath(ctx, x, y + 8, w, h, 13);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
      ctx.fill();
    }

    // Main tile surface — STRONG visual contrast between Owned Territory vs Unowned Empty Land!
    roundRectPath(ctx, x, y, w, h, 13);
    if (tile.type === 'property') {
      if (tile.mortgaged) {
        ctx.fillStyle = '#cbd5e1';
      } else if (owner) {
        // Owned land: rich vibrant wash of the owner's signature color!
        const og = ctx.createLinearGradient(x, y + 24, x, y + h);
        og.addColorStop(0, '#ffffff');
        og.addColorStop(0.18, hexToRgba(owner.color, 0.28));
        og.addColorStop(1, hexToRgba(owner.color, 0.56));
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.fillStyle = og;
      } else {
        // Unowned empty land: clean pale slate-ivory neutral lot
        const eg = ctx.createLinearGradient(x, y, x, y + h);
        eg.addColorStop(0, '#f8fafc');
        eg.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = eg;
      }
    } else if (tile.type === 'start') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#fef08a'); g.addColorStop(1, '#f59e0b');
      ctx.fillStyle = g;
    } else if (tile.type === 'bank') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#ecfdf5'); g.addColorStop(0.5, '#d1fae5'); g.addColorStop(1, '#6ee7b7');
      ctx.fillStyle = g;
    } else if (tile.type === 'hospital') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dcfce7');
      ctx.fillStyle = g;
    } else if (tile.type === 'points') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#0284c7');
      ctx.fillStyle = g;
    } else if (tile.type === 'minigame') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#ec4899'); g.addColorStop(1, '#9333ea');
      ctx.fillStyle = g;
    } else if (tile.type === 'card_shop') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#8b5cf6'); g.addColorStop(1, '#5b21b6');
      ctx.fillStyle = g;
    } else if (tile.type === 'stock') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#ef4444'); g.addColorStop(1, '#991b1b');
      ctx.fillStyle = g;
    } else if (tile.type === 'jail') {
      ctx.fillStyle = '#475569';
    } else if (tile.type === 'goto_jail') {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#1d4ed8'); g.addColorStop(1, '#dc2626');
      ctx.fillStyle = g;
    } else if (tile.type === 'chance') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#10b981'); g.addColorStop(1, '#047857');
      ctx.fillStyle = g;
    } else if (tile.type === 'fate') {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#f97316'); g.addColorStop(1, '#b45309');
      ctx.fillStyle = g;
    } else if (tile.type === 'tax') {
      ctx.fillStyle = '#9f1239';
    } else {
      ctx.fillStyle = '#f8fafc';
    }
    ctx.fill();

    // Subtle dashed inner frame for UNOWNED empty land so it reads as "open for purchase"
    if (tile.type === 'property' && !owner) {
      ctx.save();
      roundRectPath(ctx, x + 7, y + 29, w - 14, h - 36, 8);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Diagonal hazard stripes when mortgaged
    if (tile.type === 'property' && tile.mortgaged) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, 13);
      ctx.clip();
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.16)';
      ctx.lineWidth = 8;
      for (let d = -h; d < w + h; d += 22) {
        ctx.beginPath();
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d - h, y + h);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Top Header Band on Property, Hospital & Bank Tiles
    if (tile.type === 'property' || tile.type === 'hospital' || tile.type === 'bank') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + 13, y);
      ctx.lineTo(x + w - 13, y);
      ctx.arcTo(x + w, y, x + w, y + 25, 13);
      ctx.lineTo(x + w, y + 25);
      ctx.lineTo(x, y + 25);
      ctx.lineTo(x, y + 13);
      ctx.arcTo(x, y, x + 13, y, 13);
      ctx.closePath();
      ctx.fillStyle = tile.type === 'hospital' ? '#dc2626' : (tile.type === 'bank' ? '#d97706' : (tile.color || '#6366f1'));
      ctx.fill();
      ctx.restore();
    }

    // Crisp outer border (highlight / selected / owner / bank / branch / standard)
    roundRectPath(ctx, x + 1.5, y + 1.5, w - 3, h - 3, 12);
    if (isHighlighted) {
      const pulse = 0.55 + 0.45 * Math.sin(now / 130);
      ctx.strokeStyle = 'rgba(250, 204, 21, ' + pulse + ')';
      ctx.lineWidth = 6;
    } else if (isSelected) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 4.5;
    } else if (owner) {
      ctx.strokeStyle = owner.color;
      ctx.lineWidth = 5.8;
    } else if (tile.type === 'bank') {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3.6;
    } else if (tile.isBranch) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
    } else {
      ctx.strokeStyle = (tile.type === 'property' || tile.type === 'hospital') ? '#94a3b8' : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2.2;
    }
    ctx.stroke();

    // Tile index pill (top-left)
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tile.type === 'start' ? '#78350f' : 'rgba(255,255,255,0.95)';
    ctx.fillText('#' + (tile.index + 1), x + 8, y + 13);

    // Top-right Badge (Bank Weekly 5% Interest OR Property Ownership)
    if (tile.type === 'bank') {
      const shimmer = 0.8 + 0.2 * Math.sin(now / 260);
      roundRectPath(ctx, x + w - 58, y + 3.5, 53, 18, 6);
      ctx.fillStyle = 'rgba(15, 23, 42, ' + shimmer + ')';
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.font = 'bold 10px "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText('每週5%息', x + w - 31.5, y + 13);
    } else if (tile.type === 'property') {
      if (owner) {
        const lvLabel = (owner.emoji || '') + (tile.level >= 5 ? '5F👑' : (tile.level > 0 ? (tile.level + 'F') : '地契'));
        ctx.font = 'bold 10.5px "Noto Sans TC", sans-serif';
        const bw = Math.max(46, ctx.measureText(lvLabel).width + 10);
        roundRectPath(ctx, x + w - bw - 5, y + 3.5, bw, 18, 6);
        ctx.fillStyle = tile.level >= 5 ? '#b45309' : owner.color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(lvLabel, x + w - bw / 2 - 5, y + 13);
      } else {
        roundRectPath(ctx, x + w - 40, y + 4, 34, 17, 6);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
        ctx.fill();
        ctx.font = 'bold 10px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText('空地', x + w - 23, y + 13);
      }
    }

    // Center Icon (hide emoji icon if owned property already has a 3D building rising cleanly on top!)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!(tile.type === 'property' && owner && tile.level > 0)) {
      ctx.font = '25px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      ctx.fillText(tile.icon || '🏠', tile.x, y + (tile.type === 'property' || tile.type === 'hospital' || tile.type === 'bank' ? 46 : 36));
    }

    // Landmark Name (frosted white pill behind owned tile names for razor-sharp legibility!)
    const isLightTile = tile.type === 'property' || tile.type === 'start' || tile.type === 'hospital' || tile.type === 'bank';
    if (tile.type === 'property' && owner && !tile.mortgaged) {
      roundRectPath(ctx, x + 10, y + 63, w - 20, 20, 7);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.fill();
    }
    ctx.font = 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillStyle = isLightTile ? '#0f172a' : '#ffffff';
    ctx.fillText(tile.name.slice(0, 7), tile.x, y + (tile.type === 'property' || tile.type === 'bank' ? 73 : 66));

    // Bottom Price / Rent / Effect Pill
    const pillY = y + 87;
    if (tile.type === 'property') {
      roundRectPath(ctx, x + 10, pillY, w - 20, 23, 8);
      if (tile.mortgaged) {
        ctx.fillStyle = '#fee2e2';
        ctx.fill();
        ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#b91c1c';
        ctx.fillText('抵押中', tile.x, pillY + 12);
      } else if (owner) {
        const bd = window.TCRich.Engine.getRentBreakdown
          ? window.TCRich.Engine.getRentBreakdown(state, tile.index)
          : { total: window.TCRich.Engine.calcRent(state, tile.index), chainCount: 1 };
        ctx.fillStyle = owner.color;
        ctx.fill();
        ctx.font = 'bold 12px "Noto Sans TC", monospace';
        ctx.fillStyle = '#ffffff';
        const rentStr = (bd.chainCount > 1 ? ('🔗x' + bd.chainCount + ' ') : '租 ') + window.TCRich.Engine.formatMoney(bd.total);
        ctx.fillText(rentStr, tile.x, pillY + 12);
      } else {
        ctx.fillStyle = '#f1f5f9';
        ctx.fill();
        ctx.font = 'bold 12px "Noto Sans TC", monospace';
        ctx.fillStyle = '#334155';
        ctx.fillText('售 ' + window.TCRich.Engine.formatMoney(tile.price), tile.x, pillY + 12);
      }
    } else {
      roundRectPath(ctx, x + 8, pillY, w - 16, 23, 8);
      ctx.fillStyle = tile.type === 'hospital'
        ? 'rgba(220, 38, 38, 0.9)'
        : (tile.type === 'bank' ? 'rgba(6, 95, 70, 0.92)' : 'rgba(15, 23, 42, 0.45)');
      ctx.fill();
      ctx.font = 'bold 11.5px "Noto Sans TC", sans-serif';
      ctx.fillStyle = tile.type === 'hospital' ? '#ffffff' : '#fef08a';
      const bottomText =
        tile.type === 'bank' ? '存提款・停格+5%' :
        tile.type === 'points' ? ('無土地 +' + (tile.pointsReward || 25) + '點') :
        tile.type === 'minigame' ? '玩小遊戲賺點數' :
        tile.type === 'card_shop' ? '點數買車/神卡' :
        tile.type === 'hospital' ? '住院休養 / 健檢' :
        tile.type === 'start' ? '經此領薪水' :
        (tile.subtitle || '').slice(0, 8);
      ctx.fillText(bottomText, tile.x, pillY + 12);
    }

    // Branching Fork Junction Signpost Badge (🔀 岔路)
    if (tile.isFork) {
      const fPulse = 0.86 + 0.14 * Math.sin(now / 260);
      roundRectPath(ctx, tile.x - 28, y - 11, 56, 18, 9);
      ctx.fillStyle = 'rgba(2, 132, 199, ' + fPulse + ')';
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.font = 'bold 10.5px "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔀 岔路', tile.x, y - 2);
    }

    // Roadblock cone trap
    if (tile.roadblock) {
      const bob = Math.sin(now / 150) * 4;
      ctx.font = '28px sans-serif';
      ctx.fillText('🚧', tile.x - 46, y + 18 + bob);
    }

    // Classic Richman 4 Landmine trap (pulsing red danger mine!)
    if (tile.landmine) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 110);
      const mx = tile.x + 44;
      const my = y + 20;
      ctx.fillStyle = 'rgba(239, 68, 68, ' + (0.25 + 0.35 * pulse) + ')';
      ctx.beginPath(); ctx.arc(mx, my, 18 + pulse * 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(mx, my, 11, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Blinking red LED center
      ctx.fillStyle = pulse > 0.5 ? '#ff0000' : '#fca5a5';
      ctx.beginPath(); ctx.arc(mx, my - 1, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 10px "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('雷', mx, my + 16);
    }

    ctx.restore();
  }

  // ==================== ON-TILE 1F–5F 3D BUILDINGS (RISING DIRECTLY FROM PROPERTY TILE) ====================
  function drawOnTileBuilding3D(state, tile, now) {
    const owner = tile.owner !== null ? state.players[tile.owner] : null;
    if (!owner) return;

    const lv = Math.min(5, tile.level || 0);
    // Anchor on the upper-center terrace of the road tile so landmark name (y+14) & rent pill (y+28) stay 100% readable!
    const cx = tile.x;
    const baseY = tile.y - 4;

    ctx.save();
    ctx.translate(cx, baseY);

    if (lv === 0) {
      // Lv.0: Crisp waving owner land-claim flag planted on the upper-left corner of the tile
      ctx.translate(-34, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-2, -34, 4, 34);
      const wave = Math.sin(now / 210 + tile.index) * 2.5;
      ctx.fillStyle = owner.color;
      ctx.beginPath();
      ctx.moveTo(2, -33);
      ctx.quadraticCurveTo(16, -35 + wave, 28, -28);
      ctx.quadraticCurveTo(16, -21 + wave, 2, -18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Contact shadow on tile terrace
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(4, 2, 34, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Unmistakably countable 1F–5F 3D stories rising upward!
    const FLOOR_H = 14.5;
    const frontW = lv === 1 ? 46 : (lv === 2 ? 48 : (lv === 3 ? 50 : (lv === 4 ? 52 : 54)));
    const sideW = 15;
    const sideLift = 8.5;
    const leftX = -frontW / 2 - 4;
    const rightX = leftX + frontW;

    if (lv === 1) {
      // 1F: 溫馨紅瓦 1 層小店鋪
      const h1 = 22;
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(leftX, -h1, frontW, h1);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.moveTo(rightX, -h1); ctx.lineTo(rightX + sideW, -h1 - sideLift);
      ctx.lineTo(rightX + sideW, -sideLift); ctx.lineTo(rightX, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1.4; ctx.strokeRect(leftX, -h1, frontW, h1);

      ctx.fillStyle = '#92400e'; ctx.fillRect(leftX + 7, -13, 10, 13);
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(leftX + 22, -14, 8, 8); ctx.fillRect(leftX + 33, -14, 8, 8);
      ctx.fillStyle = owner.color; ctx.fillRect(leftX + 4, -19, frontW - 8, 4);

      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(leftX - 5, -h1 + 1);
      ctx.lineTo(leftX + frontW * 0.45, -h1 - 17);
      ctx.lineTo(rightX + sideW + 3, -h1 - sideLift - 12);
      ctx.lineTo(rightX + 4, -h1 + 1);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 1.5; ctx.stroke();
    } else if (lv === 2) {
      // 2F: 典雅 2 層陽台別墅
      for (let f = 0; f < 2; f++) {
        const yBot = -f * FLOOR_H;
        const yTop = yBot - FLOOR_H;
        ctx.fillStyle = f === 0 ? '#e7e5e4' : '#fef3c7';
        ctx.fillRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = f === 0 ? '#a8a29e' : '#fcd34d';
        ctx.beginPath();
        ctx.moveTo(rightX, yTop); ctx.lineTo(rightX + sideW, yTop - sideLift);
        ctx.lineTo(rightX + sideW, yBot - sideLift); ctx.lineTo(rightX, yBot); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#57534e'; ctx.lineWidth = 1.3; ctx.strokeRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = owner.color; ctx.fillRect(leftX - 1.5, yTop - 1.5, frontW + 3, 3);
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = (f === 0 && c === 0) ? '#78350f' : '#38bdf8';
          ctx.fillRect(leftX + 5 + c * 14, yBot - 10, 9, 7);
        }
      }
      const topY = -2 * FLOOR_H;
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.moveTo(leftX - 5, topY);
      ctx.lineTo(leftX + frontW * 0.5, topY - 17);
      ctx.lineTo(rightX + sideW + 3, topY - sideLift - 12);
      ctx.lineTo(rightX + 4, topY);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 1.5; ctx.stroke();
    } else if (lv === 3) {
      // 3F: 現代 3 層華廈公寓 + 銀色水塔
      for (let f = 0; f < 3; f++) {
        const yBot = -f * FLOOR_H;
        const yTop = yBot - FLOOR_H;
        ctx.fillStyle = f % 2 === 0 ? '#f8fafc' : '#e2e8f0';
        ctx.fillRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = f % 2 === 0 ? '#cbd5e1' : '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(rightX, yTop); ctx.lineTo(rightX + sideW, yTop - sideLift);
        ctx.lineTo(rightX + sideW, yBot - sideLift); ctx.lineTo(rightX, yBot); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.2; ctx.strokeRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = owner.color; ctx.fillRect(leftX - 1.5, yTop - 1.5, frontW + 3, 3.2);
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = (f === 0 && c === 0) ? '#78350f' : '#38bdf8';
          ctx.fillRect(leftX + 6 + c * 14, yBot - 10, 9, 7);
        }
      }
      const topY = -3 * FLOOR_H;
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(leftX, topY); ctx.lineTo(leftX + sideW, topY - sideLift);
      ctx.lineTo(rightX + sideW, topY - sideLift); ctx.lineTo(rightX, topY); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      roundRectPath(ctx, leftX + 32, topY - 12, 10, 10, 2); ctx.fill();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1; ctx.stroke();
    } else if (lv === 4) {
      // 4F: 4 層發光玻璃帷幕商辦大樓
      for (let f = 0; f < 4; f++) {
        const yBot = -f * FLOOR_H;
        const yTop = yBot - FLOOR_H;
        const g = ctx.createLinearGradient(leftX, yTop, rightX, yBot);
        g.addColorStop(0, '#0284c7'); g.addColorStop(1, '#1e3a8a');
        ctx.fillStyle = g;
        ctx.fillRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.moveTo(rightX, yTop); ctx.lineTo(rightX + sideW, yTop - sideLift);
        ctx.lineTo(rightX + sideW, yBot - sideLift); ctx.lineTo(rightX, yBot); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1; ctx.strokeRect(leftX, yTop, frontW, FLOOR_H);
        ctx.fillStyle = '#e2e8f0'; ctx.fillRect(leftX - 1.5, yTop - 1.5, frontW + 3, 2.8);
        for (let c = 0; c < 4; c++) {
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(leftX + 4 + c * 12, yBot - 10, 8, 6);
        }
      }
      const topY = -4 * FLOOR_H;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(leftX, topY); ctx.lineTo(leftX + sideW, topY - sideLift);
      ctx.lineTo(rightX + sideW, topY - sideLift); ctx.lineTo(rightX, topY); ctx.closePath(); ctx.fill();
      roundRectPath(ctx, leftX + 6, topY - 13, frontW - 12, 10, 3);
      ctx.fillStyle = owner.color; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
    } else {
      // 5F: 5 層黃金摩天 101 地王大廈 + 皇冠閃耀
      const glow = 0.55 + 0.45 * Math.sin(now / 260);
      ctx.fillStyle = 'rgba(250, 204, 21, ' + (0.28 * glow) + ')';
      ctx.beginPath(); ctx.arc(0, -44, 42, 0, Math.PI * 2); ctx.fill();

      for (let f = 0; f < 5; f++) {
        const yBot = -f * FLOOR_H;
        const yTop = yBot - FLOOR_H;
        const inset = f * 2.4;
        const fx = leftX + inset;
        const fw = frontW - inset * 2;
        const fr = fx + fw;

        const goldGrad = ctx.createLinearGradient(fx, yTop, fr, yBot);
        goldGrad.addColorStop(0, '#fef08a');
        goldGrad.addColorStop(0.55, '#f59e0b');
        goldGrad.addColorStop(1, '#b45309');
        ctx.fillStyle = goldGrad;
        ctx.beginPath();
        ctx.moveTo(fx - 2.5, yTop); ctx.lineTo(fr + 2.5, yTop);
        ctx.lineTo(fr, yBot); ctx.lineTo(fx, yBot); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1.2; ctx.stroke();

        ctx.fillStyle = '#92400e';
        ctx.beginPath();
        ctx.moveTo(fr + 2.5, yTop); ctx.lineTo(fr + sideW - inset * 0.3, yTop - sideLift);
        ctx.lineTo(fr + sideW - 2.5 - inset * 0.3, yBot - sideLift); ctx.lineTo(fr, yBot); ctx.closePath(); ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(fx + 4, yBot - 9, fw - 8, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(fx - 2.5, yTop - 1.2, fw + 5, 2);
      }
      const topY = -5 * FLOOR_H;
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-2.5, topY - 18, 5, 18);
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👑', 0, topY - 25 + Math.sin(now / 220) * 3);
    }

    ctx.restore();
  }

  // ==================== ROAMING 3D BOARD GODS (RICHMAN 4 CLASSIC!) ====================
  function drawMiniGodSpirit3D(godId, x, y, scale, now) {
    const g = window.TCRich.getGodById(godId);
    if (!g) return;
    const hover = Math.sin(now / 220 + x * 0.05) * 4.5;
    ctx.save();
    ctx.translate(x, y + hover);
    ctx.scale(scale, scale);

    // Glowing divine or smoky aura ring
    const auraGrad = ctx.createRadialGradient(0, -6, 3, 0, -6, 26);
    if (g.good) {
      auraGrad.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
      auraGrad.addColorStop(0.55, g.color + '88');
      auraGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    } else {
      auraGrad.addColorStop(0, 'rgba(148, 163, 184, 0.85)');
      auraGrad.addColorStop(0.55, 'rgba(99, 102, 241, 0.5)');
      auraGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    }
    ctx.fillStyle = auraGrad;
    ctx.beginPath(); ctx.arc(0, -6, 26, 0, Math.PI * 2); ctx.fill();

    // Cute 3D cloud pedestal
    ctx.fillStyle = g.good ? '#fef9c3' : '#64748b';
    ctx.beginPath();
    ctx.arc(-9, 11, 7, 0, Math.PI * 2);
    ctx.arc(0, 12, 9, 0, Math.PI * 2);
    ctx.arc(9, 11, 7, 0, Math.PI * 2);
    ctx.fill();

    // 3D Robe body
    const robeGrad = ctx.createLinearGradient(-11, -12, 11, 10);
    robeGrad.addColorStop(0, g.color);
    robeGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = robeGrad;
    roundRectPath(ctx, -11, -8, 22, 18, 8);
    ctx.fill();
    ctx.strokeStyle = g.good ? '#fef08a' : '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 3D Head
    const headGrad = ctx.createRadialGradient(-3, -20, 2, 0, -17, 11);
    headGrad.addColorStop(0, g.good ? '#ffedd5' : '#e2e8f0');
    headGrad.addColorStop(1, g.good ? '#f59e0b' : '#475569');
    ctx.fillStyle = headGrad;
    ctx.beginPath(); ctx.arc(0, -17, 10, 0, Math.PI * 2); ctx.fill();

    // Deity Hat / Iconic Accessory
    if (godId === 'wealth') {
      // Red/Gold Official Wealth God Hat with side wings
      ctx.fillStyle = '#dc2626';
      roundRectPath(ctx, -11, -30, 22, 8, 3); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-18, -26, 36, 3);
      ctx.fillRect(-4, -33, 8, 6);
    } else if (godId === 'landlord') {
      // White beard + green hat
      ctx.fillStyle = '#10b981';
      roundRectPath(ctx, -10, -29, 20, 7, 4); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-6, -11); ctx.lineTo(0, 0); ctx.lineTo(6, -11); ctx.closePath(); ctx.fill();
    } else if (godId === 'fortune') {
      // Pink halo + peach
      ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, -29, 8, 0, Math.PI * 2); ctx.stroke();
    } else if (godId === 'misfortune') {
      // Storm cloud + lightning bolt
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.arc(-5, -30, 6, 0, Math.PI * 2); ctx.arc(4, -30, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⚡', 0, -25);
    } else {
      // Poverty god tattered conical hat
      ctx.fillStyle = '#64748b';
      ctx.beginPath(); ctx.moveTo(-14, -24); ctx.lineTo(0, -35); ctx.lineTo(14, -24); ctx.closePath(); ctx.fill();
    }

    // Eyes
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-3.5, -17, 1.5, 0, Math.PI * 2);
    ctx.arc(3.5, -17, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawBoardGod3D(bg, tile, now) {
    const g = window.TCRich.getGodById(bg.id);
    if (!g) return;
    const gx = tile.x + 36;
    const gy = tile.y - 16;

    drawMiniGodSpirit3D(bg.id, gx, gy, 0.95, now);

    // Crisp nameplate under roaming god
    ctx.save();
    ctx.font = 'bold 10.5px "Noto Sans TC", sans-serif';
    const label = g.icon + g.name;
    const tw = ctx.measureText(label).width + 10;
    roundRectPath(ctx, gx - tw / 2, gy + 18, tw, 17, 7);
    ctx.fillStyle = g.good ? 'rgba(180, 83, 9, 0.92)' : 'rgba(51, 65, 85, 0.92)';
    ctx.fill();
    ctx.strokeStyle = g.good ? '#fef08a' : '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, gx, gy + 26.5);
    ctx.restore();
  }

  function computeFacingFromDelta(dx, dy, fallbackFacing) {
    if (Math.abs(dy) > Math.abs(dx) * 1.15) {
      return {
        facingDir: dy < 0 ? 'up' : 'down',
        facing: Math.abs(dx) > 4 ? (dx >= 0 ? 1 : -1) : (fallbackFacing || 1),
        moveAngle: Math.atan2(dy, dx)
      };
    }
    const f = dx >= 0 ? 1 : -1;
    return {
      facingDir: f >= 0 ? 'right' : 'left',
      facing: f,
      moveAngle: Math.atan2(dy, dx)
    };
  }

  // ==================== HIGH-DETAIL 3D CHIBI CLAY FIGURINES (ALL 13 CHARACTERS!) ====================
  function updateCharacterVisuals(state, now) {
    state.players.forEach(function (p) {
      const tile = state.tiles[p.pos] || state.tiles[0];
      if (!visualChars[p.index]) {
        visualChars[p.index] = {
          x: tile.x,
          y: tile.y,
          facing: 1,
          facingDir: 'right',
          moveAngle: 0,
          walkPhase: 0,
          moving: false
        };
      }
      const vc = visualChars[p.index];
      const dx = tile.x - vc.x;
      const dy = tile.y - vc.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 3) {
        const moveSpeed = Math.max(8, dist * 0.2);
        vc.x += (dx / dist) * Math.min(dist, moveSpeed);
        vc.y += (dy / dist) * Math.min(dist, moveSpeed);
        const fInfo = computeFacingFromDelta(dx, dy, vc.facing);
        vc.facing = fInfo.facing;
        vc.facingDir = fInfo.facingDir;
        vc.moveAngle = fInfo.moveAngle;
        vc.walkPhase += 0.34;
        vc.moving = true;

        const veh = window.TCRich.Engine.getActiveVehicleType(p);
        if (veh !== 'walk' && Math.random() < 0.35) {
          const exVx = -Math.cos(vc.moveAngle);
          const exVy = -Math.sin(vc.moveAngle);
          particles.push({
            x: vc.x + exVx * 24,
            y: vc.y + 6 + exVy * 14,
            vx: exVx * 1.5,
            vy: exVy * 1.1 - 0.5 - Math.random() * 0.6,
            size: veh === 'car' ? 6.5 : 4.5,
            color: veh === 'car' ? 'rgba(250,204,21,0.75)' : 'rgba(226,232,240,0.75)',
            life: 0.7,
            decay: 0.03
          });
        }
      } else {
        vc.x = tile.x;
        vc.y = tile.y;
        vc.moving = false;
        vc.walkPhase = Math.sin(now / 450 + p.index) * 0.15;
        // Face toward the upcoming tile along player's current travel direction (so Turn Card visibly turns around!)
        if (window.TCRich.Engine && typeof window.TCRich.Engine.getNextTileChoices === 'function') {
          const nextChoices = window.TCRich.Engine.getNextTileChoices(state, p);
          if (nextChoices && nextChoices.length > 0 && nextChoices[0].tile) {
            const nt = nextChoices[0].tile;
            const ndx = nt.x - tile.x;
            const ndy = nt.y - tile.y;
            if (Math.hypot(ndx, ndy) > 4) {
              const fInfo = computeFacingFromDelta(ndx, ndy, vc.facing);
              vc.facing = fInfo.facing;
              vc.facingDir = fInfo.facingDir;
              vc.moveAngle = fInfo.moveAngle;
            }
          }
        }
      }
    });

    if (cam.autoFollow) {
      const active = state.players[state.currentPlayerIndex];
      if (active && visualChars[active.index]) {
        cam.targetX = visualChars[active.index].x;
        cam.targetY = visualChars[active.index].y;
      }
    }
    cam.x += (cam.targetX - cam.x) * 0.12;
    cam.y += (cam.targetY - cam.y) * 0.12;
    cam.zoom += (cam.targetZoom - cam.zoom) * 0.14;
  }

  // Preloaded transparent 3-angle LittleBlueDragon sprites (front/side/back) for directional walking!
  const LBD_BOARD_SPRITES = {};
  (function preloadLbdBoardSprites() {
    const map = { longlong: 'dragon', lanke: 'dog', xiaoying: 'bird' };
    Object.keys(map).forEach(function (cid) {
      LBD_BOARD_SPRITES[cid] = {};
      ['front', 'side', 'back'].forEach(function (ang) {
        const img = new Image();
        img.src = 'assets/lbd/char_' + map[cid] + '_' + ang + '.png';
        LBD_BOARD_SPRITES[cid][ang] = img;
      });
    });
  })();

  function drawLbdBoardSprite(charId, cx, cy, size, facingDir, now) {
    const set = LBD_BOARD_SPRITES[charId];
    if (!set) return false;
    let img = set.side;
    let flipX = false;
    if (facingDir === 'up') {
      img = (set.back && set.back.complete && set.back.naturalWidth > 0) ? set.back : set.front;
    } else if (facingDir === 'down') {
      img = set.front;
    } else if (facingDir === 'left') {
      // LBD char_*_side.png sprites natively face LEFT (-x), so no horizontal flip!
      img = (set.side && set.side.complete && set.side.naturalWidth > 0) ? set.side : set.front;
      flipX = false;
    } else {
      // 'right' or boolean true (local +x space): flip horizontally so character faces RIGHT!
      img = (set.side && set.side.complete && set.side.naturalWidth > 0) ? set.side : set.front;
      flipX = true;
    }
    if (!img || !img.complete || img.naturalWidth <= 0) return false;
    const stretch = 1 + Math.sin(now / 260) * 0.03;
    ctx.save();
    ctx.translate(cx, cy);
    if (flipX) ctx.scale(-1, 1);
    ctx.scale(1 / stretch, stretch);
    ctx.drawImage(img, -size * 0.5, -size * 0.5, size, size);
    ctx.restore();
    return true;
  }

  // Sculpted Kawaii Nendoroid 3D Clay Head with Sparkling Anime Eyes, Soft Blush & Signature Hair/Headgear
  function drawChibiHead3D(charId, headY, now) {
    if (LBD_BOARD_SPRITES[charId]) {
      drawLbdBoardSprite(charId, 0, headY, 44, true, now);
      return;
    }
    const R = 19.2;
    const isBlinking = (now % 3600) > 3470;
    const chObj = window.TCRich.getCharacterById ? window.TCRich.getCharacterById(charId) : null;
    const accentCol = (chObj && chObj.color) || '#38bdf8';
    ctx.save();

    // Back-layer hair (twin tails / long hair / bun behind head)
    if (charId === 'xiaomei') {
      const sway = Math.sin(now / 260) * 2;
      ctx.fillStyle = '#78350f';
      ctx.beginPath(); ctx.ellipse(-19, headY + 2 + sway, 7.5, 13.5, 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(16, headY + 2 - sway, 6.5, 12.5, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.beginPath(); ctx.ellipse(-20, headY - 2 + sway, 3, 6, 0.2, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'jenny') {
      ctx.fillStyle = '#92400e';
      ctx.beginPath(); ctx.ellipse(-12, headY + 8, 12.5, 16.5, 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, headY + 8, 10.5, 14.5, -0.1, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'ama') {
      const bunGrad = ctx.createRadialGradient(-17, headY - 12, 2, -15, headY - 9, 9.5);
      bunGrad.addColorStop(0, '#ffffff'); bunGrad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = bunGrad;
      ctx.beginPath(); ctx.arc(-15, headY - 9, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-23, headY - 16); ctx.lineTo(-7, headY - 2); ctx.stroke();
      ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(-23, headY - 16, 3.2, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'ahao') {
      const flutter = Math.sin(now / 150) * 3;
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(-15, headY - 8); ctx.lineTo(-28, headY - 12 + flutter); ctx.lineTo(-25, headY - 3 + flutter); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-15, headY - 5); ctx.lineTo(-26, headY + 3 - flutter); ctx.lineTo(-21, headY + 8 - flutter); ctx.closePath(); ctx.fill();
    }

    // Soft round 3D Ear
    ctx.fillStyle = '#f5b082';
    ctx.beginPath(); ctx.arc(-16.5, headY + 2, 4.6, 0, Math.PI * 2); ctx.fill();

    // Sculpted Kawaii Nendoroid Head Sphere (softer pastel plush shading!)
    const skinPalette =
      charId === 'ahao' ? ['#ffead3', '#f6c598', '#d08d5a'] :
      charId === 'xiaomei' || charId === 'jenny' ? ['#fff8f2', '#ffe0ca', '#dfa787'] :
      ['#fff5ea', '#ffd6b4', '#d49064'];
    const headGrad = ctx.createRadialGradient(-6, headY - 7, 2, 0, headY, R + 2);
    headGrad.addColorStop(0, skinPalette[0]);
    headGrad.addColorStop(0.7, skinPalette[1]);
    headGrad.addColorStop(1, skinPalette[2]);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(0, headY, R * 1.04, R * 0.96, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.42)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Soft glossy forehead specular dot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath(); ctx.ellipse(-5, headY - 8, 5, 2.7, -0.4, 0, Math.PI * 2); ctx.fill();

    // Plush peach rosy cheeks
    ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.beginPath(); ctx.ellipse(-1.5, headY + 6.5, 4.2, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, headY + 6.5, 3.6, 2.3, 0, 0, Math.PI * 2); ctx.fill();

    // Big Sparkling Kawaii Eyes with colored iris crescent + catchlights + blink!
    if (charId !== 'akai') {
      const eyePositions = [[2.2, headY + 0.5], [11.2, headY + 0.5]];
      eyePositions.forEach(function (ep) {
        if (isBlinking) {
          ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ep[0], ep[1] + 1, 2.8, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
          return;
        }
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.ellipse(ep[0], ep[1], 3.3, 4.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = accentCol;
        ctx.beginPath(); ctx.ellipse(ep[0], ep[1] + 1.5, 2.2, 1.9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.ellipse(ep[0], ep[1] + 0.2, 1.5, 1.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ep[0] - 1.1, ep[1] - 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ep[0] + 0.9, ep[1] + 1.4, 0.7, 0, Math.PI * 2); ctx.fill();
      });

      // Cute Mouth / Mustache Expressions
      if (charId === 'chendong') {
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(6.8, headY + 6.2);
        ctx.quadraticCurveTo(1.5, headY + 4.4, -1.5, headY + 8.8);
        ctx.quadraticCurveTo(3.2, headY + 9.8, 6.8, headY + 8);
        ctx.quadraticCurveTo(10.4, headY + 9.8, 15, headY + 8.8);
        ctx.quadraticCurveTo(12, headY + 4.4, 6.8, headY + 6.2);
        ctx.fill();
      } else if (charId === 'ahao') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath(); ctx.arc(6.8, headY + 6.5, 4.0, 0, Math.PI); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(3.8, headY + 6.5, 6.0, 1.6);
      } else {
        // Cute kawaii "ω" cat-smile!
        ctx.strokeStyle = (charId === 'meifeng' || charId === 'xiaomei' || charId === 'jenny') ? '#e11d48' : '#9a3412';
        ctx.lineWidth = 1.9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(3.2, headY + 6.2);
        ctx.quadraticCurveTo(5.0, headY + 9.0, 6.8, headY + 6.8);
        ctx.quadraticCurveTo(8.6, headY + 9.0, 10.4, headY + 6.2);
        ctx.stroke();
      }
    }

    // Front Hair & Distinct 3D Headgear for EVERY Character!
    if (charId === 'aming') {
      // Spiky tech-guy dark hair
      const hGrad = ctx.createLinearGradient(-15, headY - 22, 15, headY - 4);
      hGrad.addColorStop(0, '#334155'); hGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.arc(0, headY - 4, R + 0.5, Math.PI * 0.92, Math.PI * 2.05);
      ctx.lineTo(14, headY - 5); ctx.lineTo(6, headY - 12); ctx.lineTo(0, headY - 6);
      ctx.lineTo(-8, headY - 13); ctx.lineTo(-16, headY - 3);
      ctx.closePath(); ctx.fill();
      // Thick black-frame glasses with cyan screen glare
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.fillRect(-1.5, headY - 3.5, 7.5, 6.5);
      ctx.fillRect(7.5, headY - 3.5, 7.5, 6.5);
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2.1;
      ctx.strokeRect(-1.5, headY - 3.5, 7.5, 6.5);
      ctx.strokeRect(7.5, headY - 3.5, 7.5, 6.5);
      ctx.beginPath(); ctx.moveTo(6, headY - 0.5); ctx.lineTo(7.5, headY - 0.5); ctx.stroke();
    } else if (charId === 'meifeng') {
      // Curly dark auburn hair + 3 ICONIC 3D PINK HAIR CURLERS!
      ctx.fillStyle = '#4a1d1d';
      ctx.beginPath(); ctx.arc(0, headY - 4, R + 1, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      [[-12, headY - 14], [0, headY - 19], [11, headY - 14]].forEach(function (cp) {
        const cGrad = ctx.createRadialGradient(cp[0] - 2, cp[1] - 2, 1, cp[0], cp[1], 6.5);
        cGrad.addColorStop(0, '#fbcfe8'); cGrad.addColorStop(0.6, '#ec4899'); cGrad.addColorStop(1, '#9d174d');
        ctx.fillStyle = cGrad;
        ctx.beginPath(); ctx.arc(cp[0], cp[1], 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
      });
      // Glamorous cat-eye shades perched stylishly
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath(); ctx.ellipse(2.5, headY, 4.2, 3, -0.15, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(11, headY, 4.2, 3, 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if (charId === 'ahao') {
      // Spiky energetic hair + RED HEADBAND
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.arc(0, headY - 5, R + 0.5, Math.PI * 0.95, Math.PI * 2.05);
      ctx.lineTo(14, headY - 14); ctx.lineTo(7, headY - 24); ctx.lineTo(0, headY - 18);
      ctx.lineTo(-9, headY - 24); ctx.lineTo(-15, headY - 12);
      ctx.closePath(); ctx.fill();
      // Crisp red vendor headband with gold emblem
      const hbGrad = ctx.createLinearGradient(-17, headY - 12, 17, headY - 6);
      hbGrad.addColorStop(0, '#ef4444'); hbGrad.addColorStop(1, '#991b1b');
      ctx.fillStyle = hbGrad;
      roundRectPath(ctx, -17.5, headY - 12.5, 35, 6.2, 3); ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.arc(6, headY - 9.4, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'xiaomei') {
      // Chestnut bangs + yellow star hairclips
      const hGrad = ctx.createLinearGradient(-15, headY - 20, 15, headY - 4);
      hGrad.addColorStop(0, '#b45309'); hGrad.addColorStop(1, '#78350f');
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.arc(0, headY - 4, R + 0.8, Math.PI * 0.9, Math.PI * 2.1);
      ctx.quadraticCurveTo(8, headY - 10, 0, headY - 6);
      ctx.quadraticCurveTo(-8, headY - 10, -16, headY - 3);
      ctx.closePath(); ctx.fill();
      // Cute pink bow on top!
      ctx.fillStyle = '#f472b6';
      ctx.beginPath(); ctx.moveTo(0, headY - 18); ctx.lineTo(-9, headY - 24); ctx.lineTo(-9, headY - 13); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, headY - 18); ctx.lineTo(9, headY - 24); ctx.lineTo(9, headY - 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(0, headY - 18, 3.2, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'chendong') {
      // Salt-and-pepper side hair + TALL 3D TYCOON TOP HAT with Gold Band!
      ctx.fillStyle = '#475569';
      ctx.beginPath(); ctx.arc(0, headY - 4, R, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
      // Hat brim
      ctx.fillStyle = '#3b0764';
      ctx.beginPath(); ctx.ellipse(0, headY - 14, 21, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.4; ctx.stroke();
      // Tall 3D cylinder crown
      const hatGrad = ctx.createLinearGradient(-13, headY - 34, 13, headY - 14);
      hatGrad.addColorStop(0, '#7e22ce'); hatGrad.addColorStop(0.5, '#581c87'); hatGrad.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = hatGrad;
      roundRectPath(ctx, -13, headY - 34, 26, 20, 4); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-13, headY - 19, 26, 4.2);
    } else if (charId === 'azhai') {
      // Messy gamer hair + NEON EMERALD GAMING HEADSET!
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, headY - 4, R + 1, Math.PI * 0.9, Math.PI * 2.1);
      ctx.lineTo(15, headY - 4); ctx.lineTo(4, headY - 10); ctx.lineTo(-14, headY - 4);
      ctx.closePath(); ctx.fill();
      // Headset band over head
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, headY - 2, R + 3.5, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      // Glowing 3D earcup
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.ellipse(-15, headY + 1, 5.5, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.beginPath(); ctx.arc(-15, headY + 1, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'linlawyer') {
      // Sleek sharp raven bob + gold rimless glasses
      const hGrad = ctx.createLinearGradient(-16, headY - 18, 16, headY + 6);
      hGrad.addColorStop(0, '#312e81'); hGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = hGrad;
      ctx.beginPath(); ctx.arc(0, headY - 4, R + 1, Math.PI * 0.85, Math.PI * 2.08); ctx.fill();
      ctx.fillRect(-18, headY - 5, 7, 15);
      // Sharp lawyer glasses
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.6;
      ctx.strokeRect(-1, headY - 3, 7, 5.5);
      ctx.strokeRect(7.5, headY - 3, 7, 5.5);
      ctx.beginPath(); ctx.moveTo(6, headY); ctx.lineTo(7.5, headY); ctx.stroke();
    } else if (charId === 'akai') {
      // GLOSSY 3D CYAN DELIVERY FULL-FACE HELMET with reflective dark visor!
      const helmGrad = ctx.createRadialGradient(-6, headY - 8, 2, 0, headY - 1, R + 3);
      helmGrad.addColorStop(0, '#a5f3fc');
      helmGrad.addColorStop(0.5, '#06b6d4');
      helmGrad.addColorStop(1, '#0e7490');
      ctx.fillStyle = helmGrad;
      ctx.beginPath(); ctx.arc(0, headY - 1, R + 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
      // White racing stripe on top
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, -4, headY - 20, 8, 12, 3); ctx.fill();
      // Dark glossy visor with specular streak
      const visGrad = ctx.createLinearGradient(-2, headY - 7, 18, headY + 5);
      visGrad.addColorStop(0, '#0f172a'); visGrad.addColorStop(0.5, '#1e293b'); visGrad.addColorStop(1, '#38bdf8');
      ctx.fillStyle = visGrad;
      roundRectPath(ctx, -1, headY - 7, 20, 11, 5); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(3, headY - 5, 10, 2.2);
    } else if (charId === 'ama') {
      // Warm silver-white parted bangs
      const sGrad = ctx.createLinearGradient(-15, headY - 20, 15, headY - 4);
      sGrad.addColorStop(0, '#ffffff'); sGrad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = sGrad;
      ctx.beginPath(); ctx.arc(0, headY - 4, R + 0.8, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2; ctx.stroke();
      // Cute round reading glasses
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(2.5, headY + 0.5, 4, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(11, headY + 0.5, 4, 0, Math.PI * 2); ctx.stroke();
    } else if (charId === 'jenny') {
      // Honey-brown bangs + SPARKLING GOLDEN PRINCESS TIARA!
      const hGrad = ctx.createLinearGradient(-15, headY - 19, 15, headY - 4);
      hGrad.addColorStop(0, '#d97706'); hGrad.addColorStop(1, '#78350f');
      ctx.fillStyle = hGrad;
      ctx.beginPath(); ctx.arc(0, headY - 4, R + 1, Math.PI * 0.88, Math.PI * 2.12); ctx.fill();
      // Golden tiara with pink jewel
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-11, headY - 16);
      ctx.lineTo(-8, headY - 25);
      ctx.lineTo(-3, headY - 19);
      ctx.lineTo(0, headY - 28);
      ctx.lineTo(3, headY - 19);
      ctx.lineTo(8, headY - 25);
      ctx.lineTo(11, headY - 16);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ec4899';
      ctx.beginPath(); ctx.arc(0, headY - 20, 2.5, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();
  }

  // Distinct Character-Specific 3D Back/Front Props & Outfits!
  function drawCharacterBackProp3D(charId) {
    if (charId === 'aming') {
      // Dark tech laptop backpack behind him
      const bpGrad = ctx.createLinearGradient(-22, -38, -8, -14);
      bpGrad.addColorStop(0, '#475569'); bpGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = bpGrad;
      roundRectPath(ctx, -22, -37, 13, 22, 5); ctx.fill();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.3; ctx.stroke();
    } else if (charId === 'akai') {
      // HUGE ICONIC 3D CYAN DELIVERY THERMAL BOX ON HIS BACK!
      const boxGrad = ctx.createLinearGradient(-32, -46, -10, -16);
      boxGrad.addColorStop(0, '#22d3ee'); boxGrad.addColorStop(1, '#0e7490');
      ctx.fillStyle = boxGrad;
      roundRectPath(ctx, -31, -45, 22, 26, 5); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8; ctx.stroke();
      // Reflective stripe & food icon
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-30, -34, 20, 4);
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🛵', -20, -24);
    }
  }

  function drawCharacterOutfitDetails3D(charId, pColor) {
    // 3D Rounded Chibi Torso with Multi-Stop Specular Clay Shading
    const torsoGrad = ctx.createRadialGradient(-4, -30, 3, 0, -23, 18);
    if (charId === 'chendong') {
      torsoGrad.addColorStop(0, '#9333ea'); torsoGrad.addColorStop(0.7, '#581c87'); torsoGrad.addColorStop(1, '#1e1b4b');
    } else if (charId === 'linlawyer') {
      torsoGrad.addColorStop(0, '#6366f1'); torsoGrad.addColorStop(0.7, '#312e81'); torsoGrad.addColorStop(1, '#0f172a');
    } else if (charId === 'meifeng') {
      torsoGrad.addColorStop(0, '#fb7185'); torsoGrad.addColorStop(0.7, '#e11d48'); torsoGrad.addColorStop(1, '#881337');
    } else if (charId === 'jenny') {
      torsoGrad.addColorStop(0, '#fef08a'); torsoGrad.addColorStop(0.7, '#eab308'); torsoGrad.addColorStop(1, '#a16207');
    } else {
      torsoGrad.addColorStop(0, pColor); torsoGrad.addColorStop(0.78, pColor); torsoGrad.addColorStop(1, '#0f172a');
    }
    ctx.fillStyle = torsoGrad;
    roundRectPath(ctx, -12.5, -36, 25, 25, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Outfit signature details!
    if (charId === 'aming') {
      // White employee lanyard & cyan badge
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-4, -36); ctx.lineTo(3, -24); ctx.lineTo(8, -36); ctx.stroke();
      ctx.fillStyle = '#fef08a'; ctx.fillRect(0, -24, 6, 7);
    } else if (charId === 'meifeng') {
      // Gold waist belt + chic polka/leopard accents
      ctx.fillStyle = '#facc15'; ctx.fillRect(-12, -20, 24, 3.5);
      ctx.fillStyle = '#881337';
      ctx.beginPath(); ctx.arc(-4, -27, 2, 0, Math.PI * 2); ctx.arc(5, -29, 2, 0, Math.PI * 2); ctx.arc(2, -15, 2, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'ahao') {
      // Crisp white tee + dark vendor apron
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-10, -35, 20, 10);
      ctx.fillStyle = '#78350f'; roundRectPath(ctx, -9, -27, 18, 16, 3); ctx.fill();
      ctx.fillStyle = '#facc15'; ctx.fillRect(-5, -21, 10, 5);
    } else if (charId === 'chendong' || charId === 'linlawyer') {
      // Crisp white dress shirt V + golden tie / cravat
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-4, -36); ctx.lineTo(4, -23); ctx.lineTo(9, -36); ctx.closePath(); ctx.fill();
      ctx.fillStyle = charId === 'chendong' ? '#facc15' : '#ef4444';
      ctx.beginPath(); ctx.moveTo(2, -35); ctx.lineTo(5, -24); ctx.lineTo(2.5, -21); ctx.lineTo(0, -24); ctx.closePath(); ctx.fill();
    } else if (charId === 'ama') {
      // Traditional Taiwanese floral blouse dots
      ctx.fillStyle = '#fef08a';
      [[-5, -29], [4, -27], [-3, -18], [6, -18]].forEach(function (pt) {
        ctx.beginPath(); ctx.arc(pt[0], pt[1], 2.2, 0, Math.PI * 2); ctx.fill();
      });
    } else if (charId === 'jenny') {
      // Pearl necklace & princess dress flare
      ctx.fillStyle = '#ffffff';
      for (let i = -6; i <= 8; i += 3.5) {
        ctx.beginPath(); ctx.arc(i, -34 + Math.abs(i) * 0.25, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawCharacterHandheldProp3D(charId, handX, handY, now) {
    ctx.save();
    ctx.translate(handX, handY);

    if (charId === 'aming') {
      // Glowing open silver laptop!
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-2, 0, 15, 3);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(13, -11); ctx.lineTo(15, -10); ctx.lineTo(10, 1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.4)';
      ctx.beginPath(); ctx.moveTo(10, -8); ctx.lineTo(-2, -14); ctx.lineTo(-2, 0); ctx.closePath(); ctx.fill();
    } else if (charId === 'meifeng') {
      // Giant Golden Landlord Key Ring!
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(6, -1, 5.5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(5, 4, 3, 11);
      ctx.fillRect(8, 10, 4, 2.5);
      ctx.fillRect(8, 13, 3, 2);
    } else if (charId === 'ahao') {
      // Golden Fried Chicken Drumstick!
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(-1, 0, 4, 9);
      const chkGrad = ctx.createRadialGradient(2, -5, 1, 2, -4, 8);
      chkGrad.addColorStop(0, '#fde047'); chkGrad.addColorStop(0.6, '#d97706'); chkGrad.addColorStop(1, '#92400e');
      ctx.fillStyle = chkGrad;
      ctx.beginPath(); ctx.ellipse(2, -5, 6.5, 8.5, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1; ctx.stroke();
    } else if (charId === 'xiaomei') {
      // Glowing LED Selfie Ring-Light!
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(2, 4); ctx.lineTo(6, -11); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(7, -17, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#0f172a'; ctx.fillRect(4.5, -20, 5, 7);
    } else if (charId === 'chendong') {
      // Gleaming Gold-Trimmed Executive Briefcase!
      const bGrad = ctx.createLinearGradient(0, 0, 16, 13);
      bGrad.addColorStop(0, '#78350f'); bGrad.addColorStop(1, '#451a03');
      ctx.fillStyle = bGrad;
      roundRectPath(ctx, -2, 0, 17, 13, 3); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.fillStyle = '#facc15'; ctx.fillRect(4, -3, 5, 3); ctx.fillRect(5, 5, 3, 3);
    } else if (charId === 'azhai') {
      // Smartphone displaying bright RED LIMIT-UP Taiwan Stock Candle!
      ctx.fillStyle = '#0f172a';
      roundRectPath(ctx, 0, -9, 10, 15, 2.5); ctx.fill();
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(2, -4, 2, 7);
      ctx.fillRect(5.5, -7, 2.5, 10);
    } else if (charId === 'linlawyer') {
      // Golden Scales of Justice!
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(5, 6); ctx.lineTo(5, -13); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-3, -11); ctx.lineTo(13, -11); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.arc(-3, -4, 4, 0, Math.PI); ctx.fill();
      ctx.beginPath(); ctx.arc(13, -4, 4, 0, Math.PI); ctx.fill();
    } else if (charId === 'ama') {
      // Iconic Taiwanese Red-Blue-White Striped Bag (茄芷袋)!
      roundRectPath(ctx, -2, 0, 16, 14, 3);
      ctx.fillStyle = '#2563eb'; ctx.fill();
      ctx.fillStyle = '#ef4444'; ctx.fillRect(-2, 4, 16, 4);
      ctx.fillStyle = '#22c55e'; ctx.fillRect(-2, 8, 16, 4);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2;
      ctx.strokeRect(-2, 0, 16, 14);
      // Bag handle
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(6, 0, 4.5, Math.PI, Math.PI * 2); ctx.stroke();
    } else if (charId === 'jenny') {
      // GIANT 3D BUBBLE TEA CUP with visible tapioca pearls & thick straw!
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(12, -10); ctx.lineTo(10, 6); ctx.lineTo(2, 6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(1, -5); ctx.lineTo(11, -5); ctx.lineTo(10, 6); ctx.lineTo(2, 6);
      ctx.closePath(); ctx.fill();
      // Tapioca pearls at bottom!
      ctx.fillStyle = '#1e1b4b';
      [3.5, 6, 8.5, 4.8, 7.2].forEach(function (bx, idx) {
        ctx.beginPath(); ctx.arc(bx, idx < 3 ? 4 : 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
      });
      // Lid & thick boba straw
      ctx.fillStyle = '#ec4899'; ctx.fillRect(-1, -11.5, 14, 2.5);
      ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(6, -11); ctx.lineTo(9, -19); ctx.stroke();
    }

    ctx.restore();
  }

  // Back-facing Chibi Head when walking North/Up (no face visible, full hair & iconic headgear from behind!)
  function drawChibiHeadBack3D(charId, headY, now) {
    const R = 19.2;
    ctx.save();
    // Ears on both sides
    ctx.fillStyle = '#f5b082';
    ctx.beginPath(); ctx.arc(-18, headY + 2, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(18, headY + 2, 4.2, 0, Math.PI * 2); ctx.fill();

    if (charId === 'akai') {
      // Glossy cyan full-face helmet from behind + white racing stripe
      const helmGrad = ctx.createRadialGradient(-4, headY - 6, 2, 0, headY - 1, R + 3);
      helmGrad.addColorStop(0, '#a5f3fc'); helmGrad.addColorStop(0.55, '#06b6d4'); helmGrad.addColorStop(1, '#0e7490');
      ctx.fillStyle = helmGrad;
      ctx.beginPath(); ctx.arc(0, headY - 1, R + 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, -4, headY - 21, 8, 36, 3); ctx.fill();
      ctx.restore();
      return;
    }

    const hairColor =
      charId === 'ama' ? '#e2e8f0' :
      charId === 'xiaomei' || charId === 'jenny' ? '#92400e' :
      charId === 'meifeng' ? '#4a1d1d' :
      charId === 'chendong' ? '#475569' :
      charId === 'linlawyer' ? '#1e1b4b' : '#1e293b';

    const hGrad = ctx.createRadialGradient(-5, headY - 7, 2, 0, headY, R + 2);
    hGrad.addColorStop(0, charId === 'ama' ? '#ffffff' : hairColor);
    hGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.ellipse(0, headY, R * 1.05, R * 1.0, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Signature back hair & headgear details
    if (charId === 'xiaomei') {
      const sway = Math.sin(now / 260) * 2;
      ctx.fillStyle = '#78350f';
      ctx.beginPath(); ctx.ellipse(-18, headY + 4 + sway, 7, 13, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(18, headY + 4 - sway, 7, 13, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath(); ctx.moveTo(0, headY - 17); ctx.lineTo(-9, headY - 23); ctx.lineTo(-9, headY - 12); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, headY - 17); ctx.lineTo(9, headY - 23); ctx.lineTo(9, headY - 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(0, headY - 17, 3.2, 0, Math.PI * 2); ctx.fill();
    } else if (charId === 'ama') {
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(0, headY - 4, 9.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-12, headY - 10); ctx.lineTo(12, headY + 2); ctx.stroke();
    } else if (charId === 'meifeng') {
      [[-11, headY - 13], [0, headY - 18], [11, headY - 13]].forEach(function (cp) {
        ctx.fillStyle = '#ec4899';
        ctx.beginPath(); ctx.arc(cp[0], cp[1], 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
      });
    } else if (charId === 'ahao') {
      const flutter = Math.sin(now / 150) * 3;
      ctx.fillStyle = '#dc2626';
      roundRectPath(ctx, -18, headY - 11, 36, 6, 3); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, headY - 7); ctx.lineTo(-10, headY + 6 + flutter); ctx.lineTo(-3, headY + 8 + flutter); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, headY - 7); ctx.lineTo(10, headY + 6 - flutter); ctx.lineTo(3, headY + 8 - flutter); ctx.closePath(); ctx.fill();
    } else if (charId === 'chendong') {
      ctx.fillStyle = '#3b0764';
      ctx.beginPath(); ctx.ellipse(0, headY - 14, 21, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = '#581c87';
      roundRectPath(ctx, -13, headY - 34, 26, 20, 4); ctx.fill();
      ctx.fillStyle = '#facc15'; ctx.fillRect(-13, headY - 19, 26, 4.2);
    } else if (charId === 'azhai') {
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, headY - 2, R + 3.5, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    } else if (charId === 'jenny') {
      ctx.fillStyle = '#92400e';
      roundRectPath(ctx, -15, headY + 4, 30, 16, 8); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-11, headY - 16); ctx.lineTo(-7, headY - 25); ctx.lineTo(0, headY - 28);
      ctx.lineTo(7, headY - 25); ctx.lineTo(11, headY - 16); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Front-facing Chibi Head when walking South/Down (symmetrical cute face looking directly forward!)
  function drawChibiHeadFront3D(charId, headY, now) {
    const R = 19.2;
    const isBlinking = (now % 3600) > 3470;
    const chObj = window.TCRich.getCharacterById ? window.TCRich.getCharacterById(charId) : null;
    const accentCol = (chObj && chObj.color) || '#38bdf8';
    ctx.save();
    // Both ears
    ctx.fillStyle = '#f5b082';
    ctx.beginPath(); ctx.arc(-18, headY + 2, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(18, headY + 2, 4.2, 0, Math.PI * 2); ctx.fill();

    // Head sphere
    const headGrad = ctx.createRadialGradient(-4, headY - 7, 2, 0, headY, R + 2);
    headGrad.addColorStop(0, '#fff7ef'); headGrad.addColorStop(0.7, '#ffd6b4'); headGrad.addColorStop(1, '#d49064');
    ctx.fillStyle = headGrad;
    ctx.beginPath(); ctx.ellipse(0, headY, R * 1.04, R * 0.96, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.42)'; ctx.lineWidth = 1.3; ctx.stroke();

    // Centered rosy cheeks
    ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.beginPath(); ctx.ellipse(-10.5, headY + 6.5, 4, 2.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10.5, headY + 6.5, 4, 2.3, 0, 0, Math.PI * 2); ctx.fill();

    // Centered eyes & mouth (except Akai helmet)
    if (charId !== 'akai') {
      [[-6.8, headY + 0.5], [6.8, headY + 0.5]].forEach(function (ep) {
        if (isBlinking) {
          ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ep[0], ep[1] + 1, 2.8, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
          return;
        }
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.ellipse(ep[0], ep[1], 3.3, 4.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = accentCol;
        ctx.beginPath(); ctx.ellipse(ep[0], ep[1] + 1.5, 2.2, 1.9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ep[0] - 1.1, ep[1] - 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
      });
      ctx.strokeStyle = '#9a3412'; ctx.lineWidth = 1.9; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3.6, headY + 6.4);
      ctx.quadraticCurveTo(-1.8, headY + 9.0, 0, headY + 6.8);
      ctx.quadraticCurveTo(1.8, headY + 9.0, 3.6, headY + 6.4);
      ctx.stroke();
    }

    // Hair & headgear centered for front view
    if (charId === 'akai') {
      const helmGrad = ctx.createRadialGradient(-4, headY - 8, 2, 0, headY - 1, R + 3);
      helmGrad.addColorStop(0, '#a5f3fc'); helmGrad.addColorStop(0.5, '#06b6d4'); helmGrad.addColorStop(1, '#0e7490');
      ctx.fillStyle = helmGrad;
      ctx.beginPath(); ctx.arc(0, headY - 1, R + 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a';
      roundRectPath(ctx, -13, headY - 6, 26, 11, 5); ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5; ctx.stroke();
    } else {
      const hairCol =
        charId === 'ama' ? '#e2e8f0' :
        charId === 'xiaomei' || charId === 'jenny' ? '#92400e' :
        charId === 'meifeng' ? '#4a1d1d' :
        charId === 'chendong' ? '#475569' : '#1e293b';
      ctx.fillStyle = hairCol;
      ctx.beginPath(); ctx.arc(0, headY - 5, R + 0.8, Math.PI * 0.92, Math.PI * 2.08); ctx.fill();
      if (charId === 'chendong') {
        ctx.fillStyle = '#3b0764';
        ctx.beginPath(); ctx.ellipse(0, headY - 14, 21, 5.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#581c87'; roundRectPath(ctx, -13, headY - 34, 26, 20, 4); ctx.fill();
        ctx.fillStyle = '#facc15'; ctx.fillRect(-13, headY - 19, 26, 4.2);
      } else if (charId === 'meifeng') {
        [[-11, headY - 14], [0, headY - 19], [11, headY - 14]].forEach(function (cp) {
          ctx.fillStyle = '#ec4899'; ctx.beginPath(); ctx.arc(cp[0], cp[1], 5.8, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
        });
      } else if (charId === 'ahao') {
        ctx.fillStyle = '#dc2626'; roundRectPath(ctx, -17.5, headY - 12.5, 35, 6, 3); ctx.fill();
        ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.arc(0, headY - 9.5, 2.5, 0, Math.PI * 2); ctx.fill();
      } else if (charId === 'xiaomei') {
        ctx.fillStyle = '#f472b6';
        ctx.beginPath(); ctx.moveTo(0, headY - 18); ctx.lineTo(-9, headY - 24); ctx.lineTo(-9, headY - 13); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, headY - 18); ctx.lineTo(9, headY - 24); ctx.lineTo(9, headY - 13); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(0, headY - 18, 3, 0, Math.PI * 2); ctx.fill();
      } else if (charId === 'jenny') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(-11, headY - 16); ctx.lineTo(-7, headY - 25); ctx.lineTo(0, headY - 28);
        ctx.lineTo(7, headY - 25); ctx.lineTo(11, headY - 16); ctx.closePath(); ctx.fill();
      } else if (charId === 'aming' || charId === 'linlawyer' || charId === 'ama') {
        ctx.strokeStyle = charId === 'aming' ? '#0f172a' : '#facc15'; ctx.lineWidth = 1.7;
        ctx.strokeRect(-11, headY - 3, 8, 6); ctx.strokeRect(3, headY - 3, 8, 6);
        ctx.beginPath(); ctx.moveTo(-3, headY); ctx.lineTo(3, headY); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function draw3DChibiCharacter(p, vc, offsetX, offsetY, isCurrent, now) {
    const veh = window.TCRich.Engine.getActiveVehicleType(p);
    const px = vc.x + offsetX;
    const py = vc.y + offsetY;
    const facingDir = vc.facingDir || (vc.facing >= 0 ? 'right' : 'left');
    const isVertical = facingDir === 'up' || facingDir === 'down';
    const bob = vc.moving ? Math.abs(Math.sin(vc.walkPhase)) * 7 : Math.sin(now / 300 + p.index) * 2.2;
    const swing = vc.moving ? Math.sin(vc.walkPhase) * 10 : 0;

    ctx.save();
    ctx.translate(px, py);

    // Active-turn Richman 11 glowing floor ring + crisp travel direction indicator arrow!
    if (isCurrent) {
      const pulse = 0.72 + 0.28 * Math.sin(now / 170);
      ctx.beginPath();
      ctx.ellipse(0, 8, 34 * pulse, 15 * pulse, 0, 0, Math.PI * 2);
      ctx.fillStyle = p.dir === -1 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(250, 204, 21, 0.22)';
      ctx.fill();
      ctx.strokeStyle = p.dir === -1 ? '#38bdf8' : '#facc15';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Travel-direction arrow pointer around the ring so facing direction is 100% clear!
      const dirAng =
        facingDir === 'right' ? 0 :
        facingDir === 'down' ? Math.PI * 0.5 :
        facingDir === 'left' ? Math.PI : -Math.PI * 0.5;
      const ax = Math.cos(dirAng) * 38;
      const ay = 8 + Math.sin(dirAng) * 18;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(dirAng);
      ctx.fillStyle = p.dir === -1 ? '#38bdf8' : '#fde047';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(8, 0); ctx.lineTo(-4, -5.5); ctx.lineTo(-1.5, 0); ctx.lineTo(-4, 5.5);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // Shield bubble
    if (p.shield) {
      ctx.beginPath();
      ctx.ellipse(0, -24, 34, 42, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 8, veh === 'car' ? (isVertical ? 26 : 36) : (veh === 'scooter' ? (isVertical ? 19 : 27) : 18), 9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    if (!isVertical && !(veh === 'walk' && LBD_BOARD_SPRITES[p.charId])) {
      ctx.scale(facingDir === 'left' ? -1 : 1, 1);
    }

    if (veh === 'car') {
      const carBounce = vc.moving ? Math.sin(vc.walkPhase * 1.8) * 2.2 : 0;
      ctx.translate(0, -carBounce);
      if (isVertical) {
        // ===== FRONT / REAR VIEW 3D SPORTS CAR (WALKING DOWN / UP) =====
        if (facingDir === 'down') {
          ctx.fillStyle = 'rgba(254, 240, 138, 0.32)';
          ctx.beginPath(); ctx.moveTo(-18, 2); ctx.lineTo(-32, 34); ctx.lineTo(32, 34); ctx.lineTo(18, 2); ctx.closePath(); ctx.fill();
        }
        // Wheels
        [-22, 22].forEach(function (wx) {
          ctx.fillStyle = '#0f172a';
          roundRectPath(ctx, wx - 4, -8, 8, 15, 3); ctx.fill();
        });
        // Driver head behind or in front of windshield
        if (LBD_BOARD_SPRITES[p.charId]) {
          drawLbdBoardSprite(p.charId, 0, -34, 46, facingDir, now);
        } else {
          ctx.save();
          ctx.scale(0.84, 0.84);
          if (facingDir === 'up') drawChibiHeadBack3D(p.charId, -38, now);
          else drawChibiHeadFront3D(p.charId, -38, now);
          ctx.restore();
        }
        // Front or Rear Car Body
        const cGrad = ctx.createLinearGradient(-24, -22, 24, 6);
        cGrad.addColorStop(0, '#ffffff'); cGrad.addColorStop(0.25, p.color); cGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = cGrad;
        roundRectPath(ctx, -24, -20, 48, 22, 8); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
        if (facingDir === 'up') {
          // Rear spoiler & glowing red brake/tail lights!
          ctx.fillStyle = '#facc15'; roundRectPath(ctx, -26, -24, 52, 4.5, 2); ctx.fill();
          ctx.fillStyle = '#ef4444';
          roundRectPath(ctx, -20, -13, 10, 5, 2); ctx.fill();
          roundRectPath(ctx, 10, -13, 10, 5, 2); ctx.fill();
          ctx.fillStyle = '#f8fafc'; roundRectPath(ctx, -7, -12, 14, 7, 2); ctx.fill();
        } else {
          // Front windshield + bright headlights!
          ctx.fillStyle = 'rgba(125, 211, 252, 0.65)';
          roundRectPath(ctx, -17, -28, 34, 10, 4); ctx.fill();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath(); ctx.ellipse(-15, -10, 5, 3.5, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(15, -10, 5, 3.5, 0, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // ===== SIDE PROFILE 3D SPORTS CONVERTIBLE (RIGHT / LEFT) =====
        ctx.fillStyle = 'rgba(254, 240, 138, 0.34)';
        ctx.beginPath(); ctx.moveTo(34, -8); ctx.lineTo(74, -22); ctx.lineTo(74, 8); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-38, -26, 9, 4.5);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-34, -22, 3, 7);
        const carGrad = ctx.createLinearGradient(-34, -24, 36, 4);
        carGrad.addColorStop(0, '#ffffff');
        carGrad.addColorStop(0.22, p.color);
        carGrad.addColorStop(0.75, p.color);
        carGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = carGrad;
        roundRectPath(ctx, -35, -19, 70, 19, 9);
        ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(-30, -11, 60, 3);
        ctx.save();
        ctx.scale(0.82, 0.82);
        drawChibiHead3D(p.charId, -36, now);
        ctx.restore();
        ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
        ctx.beginPath(); ctx.moveTo(10, -19); ctx.lineTo(18, -33); ctx.lineTo(25, -19); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.ellipse(33, -12, 3.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        [-20, 20].forEach(function (wx) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath(); ctx.arc(wx, 2, 9.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#e2e8f0';
          ctx.beginPath(); ctx.arc(wx, 2, 4.8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#facc15';
          ctx.beginPath(); ctx.arc(wx, 2, 1.8, 0, Math.PI * 2); ctx.fill();
        });
      }
    } else if (veh === 'scooter') {
      const scBounce = vc.moving ? Math.sin(vc.walkPhase * 1.5) * 2.5 : 0;
      ctx.translate(0, -scBounce);
      if (isVertical) {
        // ===== FRONT / REAR VIEW 3D SCOOTER =====
        if (facingDir === 'down') {
          ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
          ctx.beginPath(); ctx.moveTo(-10, -12); ctx.lineTo(-24, 28); ctx.lineTo(24, 28); ctx.lineTo(10, -12); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = '#0f172a';
        roundRectPath(ctx, -5, -6, 10, 16, 4); ctx.fill();
        // Rider
        if (LBD_BOARD_SPRITES[p.charId]) {
          drawLbdBoardSprite(p.charId, 0, -38, 52, facingDir, now);
        } else {
          ctx.save();
          ctx.translate(0, -6);
          drawCharacterOutfitDetails3D(p.charId, p.color);
          if (facingDir === 'up') drawChibiHeadBack3D(p.charId, -50, now);
          else drawChibiHeadFront3D(p.charId, -50, now);
          ctx.restore();
        }
        // Scooter front shield or rear fender
        const scGrad = ctx.createLinearGradient(-14, -24, 14, 0);
        scGrad.addColorStop(0, '#ffffff'); scGrad.addColorStop(0.3, p.color); scGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = scGrad;
        roundRectPath(ctx, -14, -24, 28, 22, 8); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
        if (facingDir === 'up') {
          ctx.fillStyle = '#ef4444'; roundRectPath(ctx, -8, -16, 16, 5, 2); ctx.fill();
        } else {
          ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(0, -18, 5.5, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // ===== SIDE PROFILE 3D SCOOTER =====
        ctx.fillStyle = 'rgba(254, 240, 138, 0.3)';
        ctx.beginPath(); ctx.moveTo(22, -25); ctx.lineTo(58, -36); ctx.lineTo(58, -8); ctx.closePath(); ctx.fill();
        drawCharacterBackProp3D(p.charId);
        [-16, 17].forEach(function (wx) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath(); ctx.arc(wx, 2, 8.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath(); ctx.arc(wx, 2, 3.8, 0, Math.PI * 2); ctx.fill();
        });
        const scGrad = ctx.createLinearGradient(-24, -18, 18, 0);
        scGrad.addColorStop(0, '#ffffff'); scGrad.addColorStop(0.25, p.color); scGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = scGrad;
        roundRectPath(ctx, -24, -17, 38, 14, 7); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath(); ctx.moveTo(11, -2); ctx.lineTo(19, -30); ctx.lineTo(26, -28); ctx.lineTo(19, -2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(24, -26, 4.5, 0, Math.PI * 2); ctx.fill();
        if (LBD_BOARD_SPRITES[p.charId]) {
          // Already inside horizontal ctx.scale for left/right, so pass 'right' to avoid double-flip!
          drawLbdBoardSprite(p.charId, -2, -34, 48, 'right', now);
        } else {
          ctx.save();
          ctx.translate(-2, -6);
          drawCharacterOutfitDetails3D(p.charId, p.color);
          ctx.strokeStyle = '#fdba74'; ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(5, -28); ctx.lineTo(19, -22); ctx.stroke();
          drawChibiHead3D(p.charId, -50, now);
          ctx.restore();
        }
      }
    } else if (LBD_BOARD_SPRITES[p.charId]) {
      // ===== LITTLE BLUE DRAGON CROSSOVER CHARACTER WALKING (4-WAY DIRECTIONAL SPRITES!) =====
      ctx.translate(0, -bob);
      const tilt = vc.moving ? Math.sin(vc.walkPhase) * 0.10 : Math.sin(now / 420 + p.index) * 0.03;
      ctx.rotate(tilt);
      drawLbdBoardSprite(p.charId, 0, -34, 72, facingDir, now);
    } else if (isVertical) {
      // ===== FULL 3D CHIBI CLAY FIGURINE WALKING UP (BACK) OR DOWN (FRONT) =====
      ctx.translate(0, -bob);
      const stepY = vc.moving ? Math.sin(vc.walkPhase) * 5.5 : 0;

      // Symmetrical stepping legs
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, -13); ctx.lineTo(-6, 1 + stepY); ctx.stroke();
      ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.ellipse(-6, 3 + stepY, 5.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = '#334155'; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(6, -13); ctx.lineTo(6, 1 - stepY); ctx.stroke();
      ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.ellipse(6, 3 - stepY, 5.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();

      // Arms swinging vertically
      ctx.strokeStyle = '#fed7aa'; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, -30); ctx.lineTo(-16, -16 - stepY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(13, -30); ctx.lineTo(16, -16 + stepY); ctx.stroke();

      // Torso
      drawCharacterOutfitDetails3D(p.charId, p.color);

      if (facingDir === 'up') {
        // If Akai / Aming walking away, show their signature backpack/delivery box on their back!
        if (p.charId === 'akai') {
          ctx.fillStyle = '#06b6d4';
          roundRectPath(ctx, -13, -38, 26, 22, 5); ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
          ctx.fillStyle = '#fef08a'; ctx.fillRect(-12, -28, 24, 4);
        } else if (p.charId === 'aming') {
          ctx.fillStyle = '#334155';
          roundRectPath(ctx, -10, -35, 20, 20, 5); ctx.fill();
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.3; ctx.stroke();
        }
        drawChibiHeadBack3D(p.charId, -51, now);
      } else {
        drawChibiHeadFront3D(p.charId, -51, now);
      }
    } else {
      // ===== FULL 3D CHIBI CLAY FIGURINE WALKING RIGHT / LEFT (SIDE PROFILE) =====
      ctx.translate(0, -bob);

      drawCharacterBackProp3D(p.charId);

      ctx.strokeStyle = '#e8a87c';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-7, -30);
      ctx.lineTo(-12 + swing * 0.7, -15);
      ctx.stroke();

      const leg1X = -4 - swing * 0.85;
      const leg2X = 5 + swing * 0.85;
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-4, -13); ctx.lineTo(leg1X, 1); ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.ellipse(leg1X + 2, 3, 6.2, 3.8, 0, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = '#334155'; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(4, -13); ctx.lineTo(leg2X, 1); ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.ellipse(leg2X + 2, 3, 6.2, 3.8, 0, 0, Math.PI * 2); ctx.fill();

      drawCharacterOutfitDetails3D(p.charId, p.color);

      const fHandX = 13 - swing * 0.5;
      const fHandY = -17;
      ctx.strokeStyle = '#fed7aa';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(8, -29);
      ctx.lineTo(fHandX, fHandY);
      ctx.stroke();
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath(); ctx.arc(fHandX, fHandY, 3.4, 0, Math.PI * 2); ctx.fill();

      drawCharacterHandheldProp3D(p.charId, fHandX, fHandY, now);
      drawChibiHead3D(p.charId, -51, now);
    }

    ctx.restore();

    // Floating Attached 3D God Companion orbiting above player's shoulder!
    if (p.god && p.god.id) {
      drawMiniGodSpirit3D(p.god.id, -28 * vc.facing, veh === 'car' ? -46 : -66, 0.72, now);
    }

    // Crisp Richman Nameplate + Status Badges (Reverse / Hospital / Jail / Turtle / God)
    const plateY = veh === 'car' ? -54 : -78;
    const status =
      (p.dir === -1 ? '↩️' : '') +
      (p.hospitalTurns > 0 ? '🏥' : '') +
      (p.jailTurns > 0 ? '⛓️' : '') +
      (p.turtleTurns > 0 ? '🐢' : '') +
      (p.god ? (window.TCRich.getGodById(p.god.id) ? window.TCRich.getGodById(p.god.id).icon : '') : '');
    const label = p.name.slice(0, 6) + (status ? ' ' + status : '');
    ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = isCurrent ? 'rgba(245, 158, 11, 0.96)' : 'rgba(15, 23, 42, 0.88)';
    roundRectPath(ctx, -tw / 2, plateY - 11, tw, 20, 9);
    ctx.fill();
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, plateY - 1);

    ctx.restore();
  }

  function drawWorldEffects() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.14;
      pt.life -= pt.decay;
      if (pt.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 1.2;
      ft.life -= 0.011;
      if (ft.life <= 0) {
        floatingTexts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.5);
      ctx.font = 'bold 22px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  // ==================== SCREEN-SPACE HUD OVERLAYS (DRAGGABLE MINIMAP, EVENT ANIMS & 1-3 DICE) ====================
  function drawMinimap(state, map) {
    const mw = Math.min(134, Math.max(96, Math.round(viewW * 0.22)));
    const mh = Math.min(134, Math.round(mw * (map.worldHeight / map.worldWidth)));
    const mx = viewW - mw - 10;
    const my = 10;
    miniRect.x = mx; miniRect.y = my; miniRect.w = mw; miniRect.h = mh;

    const sx = mw / map.worldWidth;
    const sy = mh / map.worldHeight;

    ctx.save();
    roundRectPath(ctx, mx, my, mw, mh, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.strokeStyle = isDraggingMinimap ? '#38bdf8' : 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = isDraggingMinimap ? 2.6 : 1.8;
    ctx.stroke();

    if (map.outline && map.outline.length >= 3) {
      ctx.beginPath();
      map.outline.forEach(function (pt, idx) {
        if (idx === 0) ctx.moveTo(mx + pt[0] * sx, my + pt[1] * sy);
        else ctx.lineTo(mx + pt[0] * sx, my + pt[1] * sy);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.fill();
    }

    state.tiles.forEach(function (t) {
      const col = t.owner !== null ? state.players[t.owner].color :
        (t.type === 'bank' ? '#facc15' :
        (t.type === 'hospital' ? '#ef4444' :
        (t.type === 'points' ? '#38bdf8' :
        (t.type === 'minigame' ? '#f472b6' :
        (t.isBranch ? '#22d3ee' : '#fef9c3')))));
      ctx.fillStyle = col;
      const dotW = t.type === 'bank' ? 6.5 : 5;
      const dotH = t.type === 'bank' ? 5.5 : 4;
      ctx.fillRect(mx + t.x * sx - dotW / 2, my + t.y * sy - dotH / 2, dotW, dotH);
    });

    state.players.forEach(function (p) {
      if (p.bankrupt) return;
      const vc = visualChars[p.index];
      if (!vc) return;
      ctx.beginPath();
      ctx.arc(mx + vc.x * sx, my + vc.y * sy, p.index === state.currentPlayerIndex ? 4.4 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });

    // Draggable Yellow Viewport Box
    const topLeft = screenToWorld(0, 0);
    const botRight = screenToWorld(viewW, viewH);
    const rawVx = mx + topLeft.x * sx;
    const rawVy = my + topLeft.y * sy;
    const rawVw = Math.max(14, (botRight.x - topLeft.x) * sx);
    const rawVh = Math.max(14, (botRight.y - topLeft.y) * sy);
    const vx = Math.max(mx + 1, Math.min(mx + mw - 14, rawVx));
    const vy = Math.max(my + 1, Math.min(my + mh - 14, rawVy));
    const vw = Math.min(mx + mw - vx - 1, rawVw);
    const vh = Math.min(my + mh - vy - 1, rawVh);

    miniViewBox.x = vx;
    miniViewBox.y = vy;
    miniViewBox.w = vw;
    miniViewBox.h = vh;

    ctx.fillStyle = isDraggingMinimap ? 'rgba(56, 189, 248, 0.28)' : 'rgba(250, 204, 21, 0.18)';
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeStyle = isDraggingMinimap ? '#38bdf8' : '#facc15';
    ctx.lineWidth = isDraggingMinimap ? 2.4 : 1.8;
    ctx.strokeRect(vx, vy, vw, vh);

    // Subtle corner grips on the viewport frame to signal draggability
    ctx.fillStyle = isDraggingMinimap ? '#7dd3fc' : '#fef08a';
    [[vx, vy], [vx + vw, vy], [vx, vy + vh], [vx + vw, vy + vh]].forEach(function (pt) {
      ctx.fillRect(pt[0] - 2, pt[1] - 2, 4, 4);
    });

    // Tiny helper caption at bottom of minimap
    ctx.font = 'bold 9.5px "Noto Sans TC", sans-serif';
    ctx.fillStyle = 'rgba(254, 240, 138, 0.88)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(isDraggingMinimap ? '🖐 拖曳視野中' : '🗺️ 可拉框移動', mx + mw / 2, my + mh - 2);

    ctx.restore();
  }

  // ==================== VISUAL EVENT ANIMATION ENGINE (NO WALL OF TEXT NEEDED!) ====================
  function playEventAnimation(kind, data) {
    const now = performance.now();
    const duration =
      kind === 'ambulance' ? 2100 :
      kind === 'tv_news' ? 2400 :
      kind === 'bank_lucky' || kind === 'bank_weekly' ? 2250 :
      kind === 'stock_bull' || kind === 'stock_bear' ? 2000 :
      kind === 'buy_land' || kind === 'bomb' || kind === 'jail' ? 1850 :
      1650;
    eventAnims.push({
      kind: kind,
      data: data || {},
      startTime: now,
      duration: duration
    });
    if (eventAnims.length > 3) eventAnims.shift();

    if (kind === 'bomb' || kind === 'ambulance') {
      screenShake = { intensity: 12, endTime: now + 450 };
      spawnParticles('bomb', data && data.tileIndex);
    } else if (kind === 'build') {
      spawnParticles('build', data && data.tileIndex);
    } else if (kind === 'cash_gain' || kind === 'lottery_win') {
      spawnParticles('coins', data && data.tileIndex);
    } else if (kind === 'jail') {
      screenShake = { intensity: 8, endTime: now + 320 };
    }
  }

  function drawEventAnimations(now) {
    for (let i = eventAnims.length - 1; i >= 0; i--) {
      const anim = eventAnims[i];
      const t = (now - anim.startTime) / anim.duration;
      if (t >= 1) {
        eventAnims.splice(i, 1);
        continue;
      }
      const alpha = t < 0.12 ? (t / 0.12) : (t > 0.8 ? (1 - t) / 0.2 : 1);
      const d = anim.data || {};
      const cx = viewW / 2;
      const cy = viewH * 0.44;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

      if (anim.kind === 'buy_land') {
        // Golden Land Title Deed Unfurling + Red "成交!" Stamp Slam + Owner Flag & Coin Sparkles!
        const pop = Math.min(1, t * 4.5);
        const deedScale = 0.5 + 0.5 * (1 - Math.pow(1 - pop, 3));
        const glowR = 64 + t * 88;
        const g = ctx.createRadialGradient(cx, cy - 8, 10, cx, cy - 8, glowR);
        g.addColorStop(0, 'rgba(52, 211, 153, 0.72)');
        g.addColorStop(0.55, 'rgba(250, 204, 21, 0.42)');
        g.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy - 8, glowR, 0, Math.PI * 2); ctx.fill();

        // Orbiting celebration coins & sparkles
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2 + t * 2.4;
          const dist = 48 + Math.min(1, t * 1.8) * 58;
          const px = cx + Math.cos(ang) * dist;
          const py = cy - 10 + Math.sin(ang) * dist * 0.65;
          ctx.font = (k % 2 === 0 ? '22px' : '18px') + ' "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(k % 2 === 0 ? '✨' : '🪙', px, py);
        }

        // Golden Title Deed Card
        ctx.save();
        ctx.translate(cx, cy - 12);
        ctx.scale(deedScale, deedScale);
        const dw = 156, dh = 98;
        const cardGrad = ctx.createLinearGradient(-dw / 2, -dh / 2, dw / 2, dh / 2);
        cardGrad.addColorStop(0, '#fef9c3');
        cardGrad.addColorStop(0.5, '#fde68a');
        cardGrad.addColorStop(1, '#f59e0b');
        ctx.fillStyle = cardGrad;
        roundRectPath(ctx, -dw / 2, -dh / 2, dw, dh, 14);
        ctx.fill();
        ctx.strokeStyle = d.ownerColor || '#b45309';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Inner ornamental border
        ctx.strokeStyle = 'rgba(146, 64, 14, 0.55)';
        ctx.lineWidth = 1.4;
        roundRectPath(ctx, -dw / 2 + 7, -dh / 2 + 7, dw - 14, dh - 14, 9);
        ctx.stroke();

        // Header strip
        ctx.fillStyle = d.ownerColor || '#059669';
        roundRectPath(ctx, -dw / 2 + 12, -dh / 2 + 12, dw - 24, 22, 6);
        ctx.fill();
        ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('📜 土地所有權狀', 0, -dh / 2 + 23);

        // Purchased landmark name
        ctx.font = '900 18px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#451a03';
        ctx.fillText((d.tileName || '黃金地段').slice(0, 7), 0, 2);

        // Owner flag accent
        ctx.font = '13px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#78350f';
        ctx.fillText('🚩 正式插旗入手', 0, 27);

        // Slamming Red Stamp "成交！"
        if (t > 0.2) {
          const stP = Math.min(1, (t - 0.2) / 0.22);
          const stampScale = stP < 1 ? (2.3 - 1.3 * stP) : (1 + Math.sin(Math.min(1, (t - 0.42) * 8) * Math.PI) * 0.14);
          ctx.save();
          ctx.translate(46, 18);
          ctx.rotate(-0.26);
          ctx.scale(stampScale, stampScale);
          ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
          ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#fef08a';
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.font = '900 14px "Noto Sans TC", sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.fillText('成交!', 0, 1);
          ctx.restore();
        }
        ctx.restore();

        drawAnimBanner(cx, cy + 72, d.label || '📜 買地成交！插旗成功！', d.sublabel, '#065f46', '#fde047');
      } else if (anim.kind === 'bank_lucky' || anim.kind === 'bank_weekly') {
        // Lucky Stop-on-Bank (+5% Bonus!) OR Weekly Bank Interest (+5%!)
        const isLucky = anim.kind === 'bank_lucky';
        const pulse = 1 + Math.sin(t * Math.PI * 4) * 0.1;
        const glowR = 68 + t * 96;
        const g = ctx.createRadialGradient(cx, cy - 8, 12, cx, cy - 8, glowR);
        g.addColorStop(0, isLucky ? 'rgba(250, 204, 21, 0.85)' : 'rgba(52, 211, 153, 0.78)');
        g.addColorStop(0.55, isLucky ? 'rgba(16, 185, 129, 0.45)' : 'rgba(250, 204, 21, 0.35)');
        g.addColorStop(1, 'rgba(16, 185, 129, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy - 8, glowR, 0, Math.PI * 2); ctx.fill();

        // Showering gold coins & clovers
        for (let c = 0; c < 10; c++) {
          const ang = (c / 10) * Math.PI * 2 + t * 2.0;
          const dist = 36 + t * 88;
          const px = cx + Math.cos(ang) * dist;
          const py = cy - 16 + Math.sin(ang) * dist * 0.72;
          ctx.font = '24px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(isLucky && c % 2 === 0 ? '🍀' : '🪙', px, py);
        }

        ctx.save();
        ctx.translate(cx, cy - 14);
        ctx.scale(pulse, pulse);
        ctx.font = '74px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(isLucky ? '🏦' : '💰', 0, 0);
        if (isLucky) {
          ctx.font = '42px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          ctx.fillText('🍀', 44, -26);
        }
        ctx.restore();

        drawAnimBanner(
          cx,
          cy + 70,
          d.label || (isLucky ? '🍀 運氣真好！停在銀行多領 5% 利息！' : '🏦 每週銀行結息！全體存款 +5% 利息！'),
          d.sublabel,
          isLucky ? '#047857' : '#b45309',
          '#fef08a'
        );
      } else if (anim.kind === 'build') {
        // Bouncing 3D Hammer Slam + Rising Golden Burst (for Building / Upgrading Floors)
        const slam = Math.sin(Math.min(1, t * 3.5) * Math.PI);
        const angle = -0.9 + slam * 1.3;
        const glowR = 54 + t * 70;
        const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, glowR);
        g.addColorStop(0, 'rgba(250, 204, 21, 0.72)');
        g.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy, glowR, 0, Math.PI * 2); ctx.fill();

        ctx.save();
        ctx.translate(cx + 26, cy - 10);
        ctx.rotate(angle);
        ctx.font = '68px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🔨', -18, -10);
        ctx.restore();

        ctx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🏗️', cx - 22, cy + 12 - Math.min(1, t * 2) * 14);
        drawAnimBanner(cx, cy + 68, d.label || '🏗️ 建築升級完成！', d.sublabel, '#047857', '#fde047');
      } else if (anim.kind === 'bomb') {
        // Arcing Missile -> Giant Explosion Shockwave!
        if (t < 0.28) {
          const p = t / 0.28;
          const mx = cx - 160 * (1 - p);
          const my = cy - 180 * (1 - p);
          ctx.font = '54px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('🚀', mx, my);
        } else {
          const p = (t - 0.28) / 0.72;
          const ringR = 24 + p * 170;
          ctx.strokeStyle = 'rgba(251, 146, 60, ' + (1 - p) + ')';
          ctx.lineWidth = 10 * (1 - p);
          ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, Math.PI * 2); ctx.stroke();
          const scale = 1.0 + Math.sin(Math.min(1, p * 2.5) * Math.PI) * 0.45;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(scale, scale);
          ctx.font = '86px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('💥', 0, 0);
          ctx.restore();
        }
        drawAnimBanner(cx, cy + 72, d.label || '💣 都更拆屋轟炸！', d.sublabel, '#b91c1c', '#fde047');
      } else if (anim.kind === 'ambulance') {
        // Flashing Red/Blue Emergency Lights + Speeding Ambulance Across Screen!
        const flashRed = Math.floor(now / 120) % 2 === 0;
        ctx.fillStyle = flashRed ? 'rgba(239, 68, 68, 0.22)' : 'rgba(59, 130, 246, 0.22)';
        ctx.fillRect(0, 0, viewW, viewH);

        const ambX = -80 + t * (viewW + 160);
        const ambY = cy + Math.sin(now / 55) * 4;
        // Speed lines behind ambulance
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 3;
        for (let l = 0; l < 4; l++) {
          ctx.beginPath();
          ctx.moveTo(ambX - 45 - l * 18, ambY - 18 + l * 11);
          ctx.lineTo(ambX - 105 - l * 22, ambY - 18 + l * 11);
          ctx.stroke();
        }
        ctx.save();
        ctx.translate(ambX, ambY);
        ctx.scale(-1, 1); // Face right!
        ctx.font = '80px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🚑', 0, 0);
        ctx.restore();
        drawAnimBanner(cx, cy + 72, d.title || '💥 踩中地雷！緊急送醫！', d.subtitle || '🏥 住院休養 2 回合', '#dc2626', '#ffffff');
      } else if (anim.kind === 'jail') {
        // Police Sirens + Slamming Iron Prison Bars!
        const drop = Math.min(1, t / 0.25);
        const barH = viewH * drop;
        const flashRed = Math.floor(now / 130) % 2 === 0;
        ctx.fillStyle = flashRed ? 'rgba(220, 38, 38, 0.2)' : 'rgba(37, 99, 235, 0.2)';
        ctx.fillRect(0, 0, viewW, viewH);

        const barCount = Math.max(5, Math.floor(viewW / 95));
        for (let b = 0; b <= barCount; b++) {
          const bx = (b / barCount) * viewW;
          const bg = ctx.createLinearGradient(bx - 6, 0, bx + 6, 0);
          bg.addColorStop(0, '#1e293b'); bg.addColorStop(0.5, '#cbd5e1'); bg.addColorStop(1, '#0f172a');
          ctx.fillStyle = bg;
          ctx.fillRect(bx - 5, 0, 10, barH);
        }
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, barH * 0.22, viewW, 12);
        ctx.fillRect(0, barH * 0.78, viewW, 12);

        ctx.font = '72px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🚔', cx, cy - 10);
        drawAnimBanner(cx, cy + 68, d.title || '🚔 移送看守所！', d.subtitle || '⛓️ 停走或繳保釋金', '#1e3a8a', '#facc15');
      } else if (anim.kind === 'stock_bull' || anim.kind === 'stock_bear') {
        const isBull = anim.kind === 'stock_bull';
        // Taiwan Stock Colors: RED = UP/BULL, GREEN = DOWN/BEAR!
        ctx.fillStyle = isBull ? 'rgba(220, 38, 38, 0.24)' : 'rgba(22, 163, 74, 0.24)';
        ctx.fillRect(0, 0, viewW, viewH);

        const arrowChar = isBull ? '📈' : '📉';
        const col = isBull ? '#ef4444' : '#22c55e';
        // Rising or falling giant neon arrows
        for (let k = 0; k < 7; k++) {
          const ax = (viewW / 8) * (k + 1);
          const ay = isBull
            ? (viewH + 40 - ((t * 1.4 + k * 0.17) % 1.2) * (viewH + 100))
            : (-40 + ((t * 1.4 + k * 0.17) % 1.2) * (viewH + 100));
          ctx.fillStyle = col;
          ctx.beginPath();
          if (isBull) {
            ctx.moveTo(ax, ay - 26); ctx.lineTo(ax + 18, ay + 6); ctx.lineTo(ax + 7, ay + 6);
            ctx.lineTo(ax + 7, ay + 34); ctx.lineTo(ax - 7, ay + 34); ctx.lineTo(ax - 7, ay + 6);
            ctx.lineTo(ax - 18, ay + 6);
          } else {
            ctx.moveTo(ax, ay + 26); ctx.lineTo(ax + 18, ay - 6); ctx.lineTo(ax + 7, ay - 6);
            ctx.lineTo(ax + 7, ay - 34); ctx.lineTo(ax - 7, ay - 34); ctx.lineTo(ax - 7, ay - 6);
            ctx.lineTo(ax - 18, ay - 6);
          }
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
        }
        ctx.font = '76px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(arrowChar, cx, cy - 12);
        drawAnimBanner(
          cx,
          cy + 68,
          d.label || (isBull ? '🔴 全台股翻紅！大漲 +10%' : '🟢 全台股翻黑！重挫 -10%'),
          d.sublabel,
          isBull ? '#b91c1c' : '#15803d',
          '#fef08a'
        );
      } else if (anim.kind === 'pay_rent' || anim.kind === 'cash_loss') {
        // Flying banknotes arc + bold red loss badge
        for (let k = 0; k < 6; k++) {
          const p = (t * 1.5 + k * 0.13) % 1;
          const bx = cx - 90 + p * 180;
          const by = cy - Math.sin(p * Math.PI) * 65 + (k - 2.5) * 8;
          ctx.font = '32px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('💸', bx, by);
        }
        drawAnimBanner(cx, cy + 56, d.label || '💸 荷包大失血！', d.sublabel, '#be123c', '#fde047');
      } else if (anim.kind === 'cash_gain' || anim.kind === 'lottery_win') {
        // Golden coin burst + radiant glow
        const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 110);
        g.addColorStop(0, 'rgba(250, 204, 21, 0.72)');
        g.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cy, 110, 0, Math.PI * 2); ctx.fill();
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2 + t * 2.5;
          const rad = 28 + t * 65;
          ctx.font = '28px sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(anim.kind === 'lottery_win' ? '🎰' : '💰', cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad);
        }
        drawAnimBanner(cx, cy + 62, d.label || '💰 進帳大豐收！', d.sublabel, '#047857', '#fef08a');
      } else if (anim.kind === 'god_attach') {
        const isGood = d.good !== false;
        const beamGrad = ctx.createLinearGradient(cx, 0, cx, viewH);
        beamGrad.addColorStop(0, isGood ? 'rgba(254, 240, 138, 0.7)' : 'rgba(139, 92, 246, 0.65)');
        beamGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(cx - 48, 0); ctx.lineTo(cx + 48, 0);
        ctx.lineTo(cx + 125, viewH); ctx.lineTo(cx - 125, viewH);
        ctx.closePath(); ctx.fill();
        ctx.font = '82px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(d.icon || (isGood ? '🙏' : '😈'), cx, cy - 12 + Math.sin(now / 120) * 8);
        drawAnimBanner(cx, cy + 68, d.label || '✨ 神明附身！', d.sublabel, isGood ? '#b45309' : '#4c1d95', '#fef08a');
      } else if (anim.kind === 'snatch') {
        // Magnet pulling a card swooping across screen
        const cardX = cx + 110 - Math.min(1, t * 1.8) * 210;
        const cardY = cy - Math.sin(Math.min(1, t * 1.8) * Math.PI) * 52;
        ctx.font = '62px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🧲', cx - 105, cy);
        ctx.font = '56px sans-serif';
        ctx.fillText(d.cardIcon || '🃏', cardX, cardY);
        drawAnimBanner(cx, cy + 66, d.label || '🧲 妙手空空搶奪成功！', d.sublabel, '#7e22ce', '#facc15');
      } else if (anim.kind === 'turn_around') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * Math.PI * 3.5);
        ctx.font = '74px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('↩️', 0, 0);
        ctx.restore();
        drawAnimBanner(cx, cy + 68, d.label || '↩️ 轉向卡啟動！換個方向走！', d.sublabel, '#0284c7', '#fef08a');
      } else if (anim.kind === 'shield') {
        const domeR = 45 + Math.sin(Math.min(1, t * 2) * Math.PI) * 35;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath(); ctx.arc(cx, cy, domeR, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 4;
        ctx.stroke();
        ctx.font = '68px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🛡️', cx, cy);
        drawAnimBanner(cx, cy + 68, d.label || '🛡️ 護盾防禦成功！', d.sublabel, '#0369a1', '#e0f2fe');
      } else if (anim.kind === 'tv_news') {
        // Classic Richman Breaking News TV Broadcast Banner at Top-Center!
        const slide = Math.min(1, t / 0.16);
        const bw = Math.min(viewW - 36, 460);
        const bh = 74;
        const bx = cx - bw / 2;
        const by = 18 - (1 - slide) * 90;
        roundRectPath(ctx, bx, by, bw, bh, 14);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        ctx.stroke();
        // Red LIVE header pill
        roundRectPath(ctx, bx + 12, by + 10, 96, 22, 6);
        ctx.fillStyle = '#dc2626';
        ctx.fill();
        ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('📺 LIVE 快報', bx + 60, by + 21);
        ctx.font = 'bold 16px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#fef08a';
        ctx.textAlign = 'left';
        ctx.fillText((d.label || '台灣頭條新聞').slice(0, 22), bx + 118, by + 22);
        if (d.sublabel) {
          ctx.font = '12.5px "Noto Sans TC", sans-serif';
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(d.sublabel.slice(0, 34), bx + 14, by + 52);
        }
      }

      ctx.restore();
    }
  }

  function drawAnimBanner(cx, cy, title, subtitle, bgColor, borderColor) {
    ctx.save();
    ctx.font = 'bold 20px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    const w1 = ctx.measureText(title).width;
    ctx.font = 'bold 13px "Noto Sans TC", sans-serif';
    const w2 = subtitle ? ctx.measureText(subtitle).width : 0;
    const bw = Math.min(viewW - 28, Math.max(w1, w2) + 40);
    const bh = subtitle ? 60 : 42;
    roundRectPath(ctx, cx - bw / 2, cy - bh / 2, bw, bh, 14);
    ctx.fillStyle = bgColor || 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = borderColor || '#facc15';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.font = 'bold 20px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, cx, subtitle ? (cy - 10) : cy);

    if (subtitle) {
      ctx.font = 'bold 13px "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#fef08a';
      ctx.fillText(subtitle, cx, cy + 14);
    }
    ctx.restore();
  }

  const DIE_ADJACENT = {
    1: [2, 3, 4, 5],
    2: [1, 3, 4, 6],
    3: [1, 2, 5, 6],
    4: [1, 2, 5, 6],
    5: [1, 3, 4, 6],
    6: [2, 3, 4, 5]
  };

  function startDiceRollAnimation(values, durationMs) {
    const arr = (Array.isArray(values) ? values : [values]).map(function (v) {
      return Math.max(1, Math.min(6, Math.round(Number(v) || 1)));
    });
    const now = performance.now();
    const totalDur = Math.max(520, Number(durationMs) || 1750);
    const count = arr.length;
    const tailStagger = count > 1 ? Math.min(185, Math.round(totalDur * 0.11)) : 0;

    const dice = arr.map(function (finalVal, idx) {
      const startTime = now + idx * 45;
      const endTime = now + totalDur - (count - 1 - idx) * tailStagger;
      const dieDur = Math.max(380, endTime - startTime);

      // More flips at 1x speed, fewer at 2x/3x, always ending with 3 clear decelerating suspense turns
      const flipCount = Math.max(7, Math.min(14, Math.round(dieDur / 135)));

      // Build adjacent face chain backwards from finalVal so every single turn is physically valid
      const faces = new Array(flipCount + 1);
      faces[flipCount] = finalVal;
      for (let f = flipCount - 1; f >= 0; f--) {
        const nextFace = faces[f + 1];
        const choices = DIE_ADJACENT[nextFace] || [1, 2, 3, 4, 5, 6];
        // Avoid ping-ponging back to the face two steps ahead for a more natural roll
        const avoid = f + 2 <= flipCount ? faces[f + 2] : -1;
        const pool = choices.filter(function (c) { return c !== avoid; });
        const list = pool.length > 0 ? pool : choices;
        faces[f] = list[Math.floor(Math.random() * list.length)];
      }

      // Generate decelerating flip timestamps using u^2.35 so early flips are brisk and final 3 flips slow down dramatically
      const flips = [];
      for (let k = 0; k <= flipCount; k++) {
        const u = k / flipCount;
        let tNorm = Math.pow(u, 2.35);
        // Add subtle organic jitter to middle flips while keeping start=0 and end=1 exact
        if (k > 1 && k < flipCount - 1) {
          tNorm = Math.max(0.02, Math.min(0.96, tNorm + (Math.random() - 0.5) * 0.018));
        }
        flips.push({
          time: startTime + tNorm * dieDur,
          face: faces[k],
          progress: u,
          axis: k % 2 === 0 ? 'x' : 'y'
        });
      }
      // Guarantee strictly monotonic timestamps
      for (let k = 1; k < flips.length; k++) {
        if (flips[k].time <= flips[k - 1].time + 18) {
          flips[k].time = flips[k - 1].time + 18;
        }
      }
      flips[flips.length - 1].time = endTime;

      const dir = (idx % 2 === 0 ? 1 : -1) * (Math.random() < 0.5 ? 1 : -1);
      return {
        finalVal: finalVal,
        startTime: startTime,
        endTime: endTime,
        dieDur: dieDur,
        throwOffsetX: -dir * (78 + Math.random() * 34),
        throwArcY: 56 + Math.random() * 20,
        spinDir: dir,
        flips: flips,
        lastTickIdx: 0,
        settled: false
      };
    });

    diceAnim = {
      active: true,
      values: arr,
      startTime: now,
      endTime: now + totalDur,
      dice: dice,
      landSoundPlayed: false
    };
  }

  function drawDiceOverlay(now) {
    if (!diceAnim.active && now > diceAnim.endTime + 1350) return;
    if (!diceAnim.dice || diceAnim.dice.length === 0) return;

    const count = diceAnim.dice.length;
    const s = count >= 3 ? 52 : 58;
    const gap = count >= 3 ? 16 : 20;
    const totalW = count * s + (count - 1) * gap;
    const startX = viewW / 2 - totalW / 2 + s / 2;
    const baseCy = viewH - 68;

    // Fade out gently during the final 260ms after settle
    let globalAlpha = 1;
    if (!diceAnim.active) {
      const sinceEnd = now - diceAnim.endTime;
      if (sinceEnd > 1090) {
        globalAlpha = Math.max(0, 1 - (sinceEnd - 1090) / 260);
      }
    }

    let allSettled = true;
    const audioApi = window.TCRich && window.TCRich.Audio;

    ctx.save();
    ctx.globalAlpha = globalAlpha;

    diceAnim.dice.forEach(function (die, idx) {
      const targetX = startX + idx * (s + gap);
      if (now < die.startTime) {
        allSettled = false;
        return;
      }

      if (now < die.endTime) {
        allSettled = false;
        const p = Math.max(0, Math.min(1, (now - die.startTime) / die.dieDur));

        // Find active flip segment
        let segIdx = 0;
        for (let k = 0; k < die.flips.length - 1; k++) {
          if (now >= die.flips[k].time) segIdx = k;
          else break;
        }

        // Fire realistic wooden clack synced right when the die flips onto a new face!
        if (segIdx > die.lastTickIdx) {
          die.lastTickIdx = segIdx;
          if (audioApi && audioApi.play) {
            audioApi.play('diceTick', die.flips[segIdx].progress);
          }
        }

        const curFlip = die.flips[segIdx];
        const nextFlip = die.flips[Math.min(segIdx + 1, die.flips.length - 1)];
        const segDur = Math.max(1, nextFlip.time - curFlip.time);
        const segP = Math.max(0, Math.min(1, (now - curFlip.time) / segDur));
        const isLastFlip = segIdx === die.flips.length - 2;
        const isSuspenseZone = p > 0.52;

        // Horizontal roll across the board that decelerates smoothly to 0
        const slideRemain = Math.pow(1 - p, 2.75);
        const cx = targetX + die.throwOffsetX * slideRemain;

        // Realistic 3-bounce parabolic arc early on, then subtle corner-roll lifts during the slow finale
        let liftY = 0;
        if (p < 0.30) {
          liftY = Math.sin((p / 0.30) * Math.PI) * die.throwArcY;
        } else if (p < 0.50) {
          liftY = Math.sin(((p - 0.30) / 0.20) * Math.PI) * (die.throwArcY * 0.42);
        } else if (p < 0.64) {
          liftY = Math.sin(((p - 0.50) / 0.14) * Math.PI) * (die.throwArcY * 0.16);
        } else {
          // Rolling over the cube edge lifts center slightly on each slow turn!
          const edgeAmp = isLastFlip ? 8.5 : (5.5 * (1 - p * 0.3));
          liftY = Math.sin(segP * Math.PI) * edgeAmp;
        }

        // Suspenseful teeter curve on the final 2 turns: hesitates near the tipping edge before turning!
        let rollCurve = segP;
        if (isLastFlip) {
          // Slow crawl to tipping point -> brief hover -> decisive final tip!
          rollCurve = segP < 0.65
            ? (segP / 0.65) * 0.52
            : 0.52 + Math.pow((segP - 0.65) / 0.35, 1.6) * 0.48;
        } else if (isSuspenseZone) {
          rollCurve = Math.sin(segP * Math.PI * 0.5);
        }

        // Rotation decelerates from fast multi-turn spin to gentle corner rock
        const fastSpin = Math.pow(1 - p, 2.2) * Math.PI * 4.2 * die.spinDir;
        const slowRock = isSuspenseZone
          ? Math.sin(rollCurve * Math.PI) * (isLastFlip ? 0.34 : 0.26) * die.spinDir
          : 0;
        const rot = fastSpin + slowRock;

        // 2.5D cube foreshortening & shaded side edge during each turn
        const turnPulse = Math.sin(rollCurve * Math.PI);
        const squashAmt = isSuspenseZone ? 0.22 : 0.16;
        const scaleX = curFlip.axis === 'x' ? (1 - turnPulse * squashAmt) : (1 + turnPulse * 0.04);
        const scaleY = curFlip.axis === 'y' ? (1 - turnPulse * squashAmt) : (1 + turnPulse * 0.04);
        const depthSide = turnPulse * (isLastFlip ? 10 : 7.5) * die.spinDir;

        // Show subtle suspense amber rim during the final slow tumbles
        const suspenseGlow = isSuspenseZone ? Math.min(1, (p - 0.52) / 0.42) : 0;

        drawSingleDie(cx, baseCy - liftY, s, curFlip.face, rot, {
          liftY: liftY,
          scaleX: scaleX,
          scaleY: scaleY,
          depthX: curFlip.axis === 'x' ? depthSide : 0,
          depthY: curFlip.axis === 'y' ? depthSide : 0,
          glow: suspenseGlow * 0.45,
          settled: false
        });
      } else {
        // Die has settled on its final face!
        if (!die.settled) {
          die.settled = true;
          if (audioApi && audioApi.play) {
            // Earlier dice give a crisp final wood clack; last die plays the full settle chime
            if (idx === count - 1) {
              if (!diceAnim.landSoundPlayed) {
                diceAnim.landSoundPlayed = true;
                audioApi.play('diceLand');
              }
            } else {
              audioApi.play('diceTick', 1);
            }
          }
        }

        const afterSec = Math.max(0, (now - die.endTime) / 1000);
        // Realistic damped wobble settle right after landing
        const settleRot = afterSec < 0.38
          ? Math.sin(afterSec * 28) * Math.exp(-afterSec * 9.5) * 0.14 * die.spinDir
          : 0;
        const popScale = afterSec < 0.35
          ? 1 + Math.cos(afterSec * 20) * Math.exp(-afterSec * 10) * 0.11
          : 1;
        const ringAlpha = afterSec < 0.45 ? Math.max(0, 1 - afterSec / 0.45) : 0;

        if (ringAlpha > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(targetX, baseCy, s * (0.58 + afterSec * 1.15), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(250, 204, 21, ' + (ringAlpha * 0.72).toFixed(3) + ')';
          ctx.lineWidth = 3.2 * ringAlpha;
          ctx.stroke();
          ctx.restore();
        }

        drawSingleDie(targetX, baseCy, s, die.finalVal, settleRot, {
          liftY: 0,
          scaleX: popScale,
          scaleY: popScale,
          depthX: 0,
          depthY: 0,
          glow: 0.85,
          settled: true
        });
      }
    });

    if (allSettled) {
      if (diceAnim.active) {
        diceAnim.active = false;
        if (!diceAnim.landSoundPlayed && audioApi && audioApi.play) {
          diceAnim.landSoundPlayed = true;
          audioApi.play('diceLand');
        }
      }
      // Show crisp settled total badge above the dice with custom mini 3D die icons matching each rolled top face!
      const sum = diceAnim.values.reduce(function (acc, v) { return acc + v; }, 0);
      const isDouble = count === 2 && diceAnim.values[0] === diceAnim.values[1];
      const labelText = isDouble
        ? ('雙骰 ' + diceAnim.values[0] + '+' + diceAnim.values[1] + ' = ' + sum + '！')
        : (count > 1 ? (diceAnim.values.join(' + ') + ' = ' + sum + ' 步') : (sum + ' 步！'));
      const afterAll = Math.max(0, (now - diceAnim.endTime) / 1000);
      const badgePop = Math.min(1, afterAll / 0.14);

      ctx.save();
      ctx.translate(viewW / 2, baseCy - s * 0.82 - 10 * (1 - badgePop));
      ctx.scale(0.86 + 0.14 * badgePop, 0.86 + 0.14 * badgePop);
      ctx.font = '900 14px "Noto Sans TC", sans-serif';
      const iconSz = 20;
      const iconGap = 4;
      const iconsBlockW = count * iconSz + (count - 1) * iconGap + 7;
      const textW = ctx.measureText(labelText).width;
      const tw = iconsBlockW + textW + 22;
      const th = 29;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      roundRectPath(ctx, -tw / 2, -th / 2, tw, th, 99);
      ctx.fill();
      ctx.strokeStyle = isDouble ? '#34d399' : '#facc15';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw mini 3D isometric die icon(s) with the ACTUAL rolled value on the TOP face!
      const iconStartX = -tw / 2 + 11 + iconSz / 2;
      diceAnim.values.forEach(function (val, idx) {
        drawMini3dDieIcon(iconStartX + idx * (iconSz + iconGap), 0, iconSz, val);
      });

      ctx.fillStyle = isDouble ? '#a7f3d0' : '#fef08a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, -tw / 2 + 11 + iconsBlockW, 1);
      ctx.restore();
    }

    ctx.restore();
  }

  // Isometric mini 3D cube die whose TOP face displays the exact rolled value (1..6)
  // and side faces show physically consistent adjacent numbers (opposite faces sum to 7).
  function drawMini3dDieIcon(cx, cy, size, topValue) {
    const val = Math.max(1, Math.min(6, Math.round(Number(topValue) || 1)));
    const sidePairs = {
      1: [2, 3],
      2: [4, 1],
      3: [1, 5],
      4: [2, 6],
      5: [3, 1],
      6: [5, 4]
    };
    const sides = sidePairs[val] || [2, 3];
    const rx = size * 0.48;
    const ry = size * 0.27;
    const h = size * 0.42;

    const tTop = [cx, cy - h * 0.5 - ry];
    const tRight = [cx + rx, cy - h * 0.5];
    const tBot = [cx, cy - h * 0.5 + ry];
    const tLeft = [cx - rx, cy - h * 0.5];
    const bRight = [cx + rx, cy + h * 0.5];
    const bBot = [cx, cy + h * 0.5 + ry];
    const bLeft = [cx - rx, cy + h * 0.5];

    ctx.save();
    // Top face (brightest ivory)
    ctx.beginPath();
    ctx.moveTo(tTop[0], tTop[1]);
    ctx.lineTo(tRight[0], tRight[1]);
    ctx.lineTo(tBot[0], tBot[1]);
    ctx.lineTo(tLeft[0], tLeft[1]);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Left visible face (medium shaded ivory)
    ctx.beginPath();
    ctx.moveTo(tLeft[0], tLeft[1]);
    ctx.lineTo(tBot[0], tBot[1]);
    ctx.lineTo(bBot[0], bBot[1]);
    ctx.lineTo(bLeft[0], bLeft[1]);
    ctx.closePath();
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.stroke();

    // Right visible face (deeper shaded ivory)
    ctx.beginPath();
    ctx.moveTo(tBot[0], tBot[1]);
    ctx.lineTo(tRight[0], tRight[1]);
    ctx.lineTo(bRight[0], bRight[1]);
    ctx.lineTo(bBot[0], bBot[1]);
    ctx.closePath();
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.stroke();

    // Bilinear map (u, v in [-1, 1]) onto a quad (tl, tr, br, bl)
    function drawFacePips(p0, p1, p2, p3, faceVal, pipRadius) {
      const d = 0.52;
      const map = {
        1: [[0, 0]],
        2: [[-d, -d], [d, d]],
        3: [[-d, -d], [0, 0], [d, d]],
        4: [[-d, -d], [d, -d], [-d, d], [d, d]],
        5: [[-d, -d], [d, -d], [0, 0], [-d, d], [d, d]],
        6: [[-d, -d], [d, -d], [-d, 0], [d, 0], [-d, d], [d, d]]
      };
      ctx.fillStyle = (faceVal === 1 || faceVal === 4) ? '#dc2626' : '#0f172a';
      (map[faceVal] || map[1]).forEach(function (uv) {
        const sU = (uv[0] + 1) * 0.5;
        const sV = (uv[1] + 1) * 0.5;
        const px = (1 - sU) * (1 - sV) * p0[0] + sU * (1 - sV) * p1[0] + sU * sV * p2[0] + (1 - sU) * sV * p3[0];
        const py = (1 - sU) * (1 - sV) * p0[1] + sU * (1 - sV) * p1[1] + sU * sV * p2[1] + (1 - sU) * sV * p3[1];
        ctx.beginPath();
        ctx.arc(px, py, pipRadius, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Top face gets the exact rolled pips (slightly larger & crystal clear!)
    drawFacePips(tTop, tRight, tBot, tLeft, val, val === 1 ? size * 0.088 : size * 0.066);
    // Physically valid adjacent pips on left & right faces
    drawFacePips(tLeft, tBot, bBot, bLeft, sides[0], size * 0.046);
    drawFacePips(tBot, tRight, bRight, bBot, sides[1], size * 0.046);
    ctx.restore();
  }

  function drawSingleDie(cx, cy, s, value, rotation, opts) {
    const o = opts || {};
    const liftY = o.liftY || 0;
    const scaleX = o.scaleX || 1;
    const scaleY = o.scaleY || 1;
    const depthX = o.depthX || 0;
    const depthY = o.depthY || 0;
    const glow = o.glow || 0;

    // Grounded soft contact shadow (expands & softens as the die bounces higher!)
    ctx.save();
    const shadowScale = Math.max(0.58, 1 - liftY / 135);
    const shadowAlpha = Math.max(0.16, 0.48 - liftY / 180);
    ctx.translate(cx + 3, cy + liftY + s * 0.42);
    ctx.scale(shadowScale * scaleX, shadowScale * 0.34);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 6, 23, ' + shadowAlpha.toFixed(3) + ')';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation || 0);
    ctx.scale(scaleX, scaleY);

    // Subtle 3D cube side bevel revealed while tumbling over a face
    if (Math.abs(depthX) > 0.6 || Math.abs(depthY) > 0.6) {
      ctx.fillStyle = '#94a3b8';
      roundRectPath(ctx, -s / 2 - depthX * 0.75, -s / 2 - depthY * 0.75, s, s, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Subtle suspense / settled golden glow
    if (glow > 0.05) {
      ctx.shadowColor = o.settled ? 'rgba(250, 204, 21, 0.65)' : 'rgba(56, 189, 248, 0.45)';
      ctx.shadowBlur = o.settled ? 16 : 10;
    }

    // Ivory 3D beveled die body
    const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#f8fafc');
    g.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = g;
    roundRectPath(ctx, -s / 2, -s / 2, s, s, 12);
    ctx.fill();

    ctx.shadowBlur = 0;

    // Inner specular bevel highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, -s / 2 + 2.5, -s / 2 + 2.5, s - 5, s - 5, 10);
    ctx.stroke();

    // Outer gold/slate rim
    ctx.strokeStyle = o.settled ? '#facc15' : '#94a3b8';
    ctx.lineWidth = o.settled ? 2.5 : 1.8;
    roundRectPath(ctx, -s / 2, -s / 2, s, s, 12);
    ctx.stroke();

    // Recessed glossy pips (1 & 4 classic Taiwanese red!)
    const p = s * 0.24;
    const pipR = value === 1 ? s * 0.13 : s * 0.092;
    const pipMap = {
      1: [[0, 0]],
      2: [[-p, -p], [p, p]],
      3: [[-p, -p], [0, 0], [p, p]],
      4: [[-p, -p], [p, -p], [-p, p], [p, p]],
      5: [[-p, -p], [p, -p], [0, 0], [-p, p], [p, p]],
      6: [[-p, -p], [p, -p], [-p, 0], [p, 0], [-p, p], [p, p]]
    };
    (pipMap[value] || pipMap[1]).forEach(function (pt) {
      // Tiny recessed highlight rim under each pip
      ctx.beginPath();
      ctx.arc(pt[0] + 0.7, pt[1] + 0.9, pipR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt[0], pt[1], pipR, 0, Math.PI * 2);
      ctx.fillStyle = value === 1 || value === 4 ? '#dc2626' : '#0f172a';
      ctx.fill();
    });
    ctx.restore();
  }

  function getVisibleTileIndices() {
    if (!currentStateRef) return [];
    const tl = screenToWorld(0, 0);
    const br = screenToWorld(viewW, viewH);
    const visible = [];
    currentStateRef.tiles.forEach(function (t) {
      // Tile center inside camera viewport (with small generous border for half-visible edge tiles)
      if (t.x >= tl.x - 16 && t.x <= br.x + 16 && t.y >= tl.y - 16 && t.y <= br.y + 16) {
        visible.push(t.index);
      }
    });
    return visible;
  }

  function renderFrame(now) {
    if (canvas && ctx && currentStateRef) {
      const map = window.TCRich.Maps.getById(currentStateRef.mapId);
      updateCharacterVisuals(currentStateRef, now);
      drawWorld(currentStateRef, map, now);
      drawMinimap(currentStateRef, map);
      drawEventAnimations(now);
      drawDiceOverlay(now);

      if (onViewportChangeCallback && now - lastViewportNotifyAt > 120) {
        const sig = Math.round(cam.x / 12) + ',' + Math.round(cam.y / 12) + ',' + Math.round(cam.zoom * 50);
        if (sig !== lastViewportSig) {
          lastViewportSig = sig;
          lastViewportNotifyAt = now;
          onViewportChangeCallback(getVisibleTileIndices());
        }
      }
    }
    animFrameId = requestAnimationFrame(renderFrame);
  }

  function moveCameraFromMinimapPoint(sx, sy, immediate) {
    if (!currentStateRef) return;
    const map = window.TCRich.Maps.getById(currentStateRef.mapId);
    const cx = Math.max(miniRect.x, Math.min(miniRect.x + miniRect.w, sx - minimapGrabOffsetX));
    const cy = Math.max(miniRect.y, Math.min(miniRect.y + miniRect.h, sy - minimapGrabOffsetY));
    const wx = ((cx - miniRect.x) / miniRect.w) * map.worldWidth;
    const wy = ((cy - miniRect.y) / miniRect.h) * map.worldHeight;
    cam.autoFollow = false;
    cam.targetX = Math.max(0, Math.min(map.worldWidth, wx));
    cam.targetY = Math.max(0, Math.min(map.worldHeight, wy));
    if (immediate) {
      cam.x = cam.targetX;
      cam.y = cam.targetY;
    }
  }

  // ==================== TOUCH & MOUSE PAN / ZOOM / DRAGGABLE MINIMAP / CLICK ====================
  function onPointerDown(evt) {
    if (!canvas || !currentStateRef) return;
    if (evt.cancelable) evt.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = evt.clientX - rect.left;
    const sy = evt.clientY - rect.top;

    activePointerId = evt.pointerId;
    try {
      if (canvas.setPointerCapture) canvas.setPointerCapture(evt.pointerId);
    } catch (e) {}

    // Hit inside Minimap: supports BOTH clicking anywhere AND dragging the yellow viewport box!
    if (sx >= miniRect.x && sx <= miniRect.x + miniRect.w && sy >= miniRect.y && sy <= miniRect.y + miniRect.h) {
      isDraggingMinimap = true;
      isDragging = false;
      const inBox =
        sx >= miniViewBox.x - 6 && sx <= miniViewBox.x + miniViewBox.w + 6 &&
        sy >= miniViewBox.y - 6 && sy <= miniViewBox.y + miniViewBox.h + 6;
      if (inBox) {
        minimapGrabOffsetX = sx - (miniViewBox.x + miniViewBox.w / 2);
        minimapGrabOffsetY = sy - (miniViewBox.y + miniViewBox.h / 2);
      } else {
        minimapGrabOffsetX = 0;
        minimapGrabOffsetY = 0;
        moveCameraFromMinimapPoint(sx, sy, true);
      }
      return;
    }

    isDragging = true;
    dragMoved = false;
    dragStartX = sx;
    dragStartY = sy;
    camStartX = cam.x;
    camStartY = cam.y;
  }

  function onPointerMove(evt) {
    if (!canvas || !currentStateRef) return;
    if (activePointerId !== null && evt.pointerId !== activePointerId) return;
    const rect = canvas.getBoundingClientRect();
    const sx = evt.clientX - rect.left;
    const sy = evt.clientY - rect.top;

    if (isDraggingMinimap) {
      if (evt.cancelable) evt.preventDefault();
      moveCameraFromMinimapPoint(sx, sy, true);
      return;
    }

    if (!isDragging) return;
    if (evt.cancelable) evt.preventDefault();
    const dx = sx - dragStartX;
    const dy = sy - dragStartY;
    if (Math.hypot(dx, dy) > 5) {
      dragMoved = true;
      cam.autoFollow = false;
    }
    if (dragMoved) {
      const map = window.TCRich.Maps.getById(currentStateRef.mapId);
      const nx = Math.max(0, Math.min(map.worldWidth, camStartX - dx / cam.zoom));
      const ny = Math.max(0, Math.min(map.worldHeight, camStartY - dy / cam.zoom));
      cam.targetX = nx;
      cam.targetY = ny;
      cam.x = nx;
      cam.y = ny;
    }
  }

  function onPointerUp(evt) {
    if (activePointerId !== null && evt.pointerId !== activePointerId) return;
    try {
      if (canvas && canvas.releasePointerCapture && activePointerId !== null) {
        canvas.releasePointerCapture(activePointerId);
      }
    } catch (e) {}
    activePointerId = null;

    if (isDraggingMinimap) {
      isDraggingMinimap = false;
      return;
    }
    if (!isDragging) return;
    isDragging = false;
    if (!dragMoved && canvas && currentStateRef && onTileClickCallback) {
      const rect = canvas.getBoundingClientRect();
      const wp = screenToWorld(evt.clientX - rect.left, evt.clientY - rect.top);
      // Direct road tile hit test (no extra empty lots!)
      for (let i = currentStateRef.tiles.length - 1; i >= 0; i--) {
        const t = currentStateRef.tiles[i];
        if (Math.abs(wp.x - t.x) <= 74 && Math.abs(wp.y - t.y) <= 61) {
          selectedTileIndex = i;
          onTileClickCallback(i);
          return;
        }
      }
      selectedTileIndex = null;
    }
  }

  function onPointerCancel() {
    activePointerId = null;
    isDragging = false;
    isDraggingMinimap = false;
  }

  function onWheel(evt) {
    evt.preventDefault();
    const factor = evt.deltaY < 0 ? 1.12 : 0.89;
    cam.targetZoom = Math.max(0.36, Math.min(1.65, cam.targetZoom * factor));
  }

  function onTouchStart(evt) {
    if (evt.touches.length === 2) {
      isDragging = false;
      isDraggingMinimap = false;
      activePointerId = null;
      pinchStartDist = Math.hypot(
        evt.touches[0].clientX - evt.touches[1].clientX,
        evt.touches[0].clientY - evt.touches[1].clientY
      );
      pinchStartZoom = cam.targetZoom;
    }
  }

  function onTouchMove(evt) {
    if (evt.touches.length === 2 && pinchStartDist > 0) {
      evt.preventDefault();
      const d = Math.hypot(
        evt.touches[0].clientX - evt.touches[1].clientX,
        evt.touches[0].clientY - evt.touches[1].clientY
      );
      cam.targetZoom = Math.max(0.36, Math.min(1.65, pinchStartZoom * (d / pinchStartDist)));
    }
  }

  function resize() {
    if (!canvas || !canvas.parentElement) return;
    const parent = canvas.parentElement;
    viewW = Math.max(240, Math.floor(parent.clientWidth));
    viewH = Math.max(180, Math.floor(parent.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.TCRich.Renderer = {
    init: function (canvasEl, onTileClick) {
      canvas = canvasEl;
      onTileClickCallback = onTileClick;
      Object.keys(visualChars).forEach(function (k) { delete visualChars[k]; });
      canvas.onpointerdown = onPointerDown;
      canvas.onpointermove = onPointerMove;
      canvas.onpointerup = onPointerUp;
      canvas.onpointercancel = onPointerCancel;
      window.onpointermove = onPointerMove;
      window.onpointerup = onPointerUp;
      canvas.onwheel = onWheel;
      canvas.ontouchstart = onTouchStart;
      canvas.ontouchmove = onTouchMove;
      window.addEventListener('resize', resize);
      window.addEventListener('orientationchange', function () {
        setTimeout(resize, 120);
        setTimeout(resize, 360);
      });
      if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
        const ro = new ResizeObserver(function () { resize(); });
        ro.observe(canvas.parentElement);
      }
      resize();
      if (!animFrameId) animFrameId = requestAnimationFrame(renderFrame);
    },
    setState: function (state) {
      const isNewGame = !currentStateRef || currentStateRef.gameId !== state.gameId;
      currentStateRef = state;
      if (isNewGame) {
        Object.keys(visualChars).forEach(function (k) { delete visualChars[k]; });
        const startTile = state.tiles[state.players[state.currentPlayerIndex].pos] || state.tiles[0];
        cam.x = cam.targetX = startTile.x;
        cam.y = cam.targetY = startTile.y;
        cam.zoom = cam.targetZoom = 0.92;
        cam.autoFollow = true;
        pathPreviewItems = [];
        pathPreviewByTile = {};
        eventAnims = [];
      }
    },
    resize: resize,
    focusOnTile: focusOnTile,
    focusOnPlayer: focusOnPlayer,
    zoomIn: function () { cam.targetZoom = Math.min(1.65, cam.targetZoom * 1.2); },
    zoomOut: function () { cam.targetZoom = Math.max(0.36, cam.targetZoom * 0.82); },
    zoomBy: function (factor) { cam.targetZoom = Math.max(0.36, Math.min(1.65, cam.targetZoom * factor)); },
    resetView: function () {
      cam.autoFollow = true;
      cam.targetZoom = 0.92;
      if (currentStateRef) focusOnPlayer(currentStateRef.currentPlayerIndex, false);
    },
    animateDice: function (values, durationMs) {
      startDiceRollAnimation(values, durationMs);
    },
    triggerDiceAnimation: function (values, durationMs) {
      startDiceRollAnimation(values, durationMs);
    },
    spawnParticles: spawnParticles,
    addFloatingText: addFloatingText,
    playEventAnimation: playEventAnimation,
    getVisibleTileIndices: getVisibleTileIndices,
    setOnViewportChange: function (fn) {
      onViewportChangeCallback = fn || null;
      lastViewportSig = '';
    },
    setPathPreview: function (items) {
      pathPreviewItems = Array.isArray(items) ? items : [];
      pathPreviewByTile = {};
      pathPreviewItems.forEach(function (it) { pathPreviewByTile[it.tileIndex] = it; });
    },
    setHighlightTiles: function (indices) {
      highlightTiles = indices && indices.length > 0 ? new Set(indices) : null;
    },
    clearHighlightTiles: function () { highlightTiles = null; }
  };
})();
