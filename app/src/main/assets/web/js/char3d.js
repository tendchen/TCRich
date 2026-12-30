window.TCRich = window.TCRich || {};

(function () {
  // Interactive 360-degree 3D Chibi Clay Figurine Turntable Viewer
  // Pure Canvas 2D with real 3D rotation, perspective projection, back-face culling & Painter's sorting.
  // 100% offline / WebView / file:// compatible!

  let canvas = null;
  let ctx = null;
  let viewW = 280;
  let viewH = 300;
  let animId = null;
  let currentCharId = 'longlong';
  let currentCharColor = '#38bdf8';

  // Interactive camera angles (radians)
  let yaw = 0.25;          // 0 = looking straight at front (+z)
  let pitch = -0.12;       // slight elevated studio view
  let yawVel = 0;
  let autoSpin = true;
  let lastInteractAt = 0;
  let switchPop = 1;       // spring bounce when switching characters

  // Preloaded transparent 3-angle sprites for LittleBlueDragon crossover stars!
  const LBD_SPRITES = {};
  (function preloadLbdSprites() {
    const map = {
      longlong: 'dragon',
      lanke: 'dog',
      xiaoying: 'bird'
    };
    Object.keys(map).forEach(function (cid) {
      const key = map[cid];
      LBD_SPRITES[cid] = {};
      ['front', 'side', 'back'].forEach(function (angle) {
        const img = new Image();
        img.src = 'assets/lbd/char_' + key + '_' + angle + '.png';
        LBD_SPRITES[cid][angle] = img;
      });
    });
  })();

  // Drag state
  let dragging = false;
  let activePointerId = null;
  let lastPx = 0;
  let lastPy = 0;

  // Fixed studio key-light direction (camera space, normalized)
  const LIGHT = normalize3({ x: -0.45, y: 0.65, z: 0.62 });

  function normalize3(v) {
    const l = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }

  function hexToRgb(hex) {
    if (!hex || hex[0] !== '#') return { r: 56, g: 189, b: 248 };
    let h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (isNaN(n)) return { r: 56, g: 189, b: 248 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function shadeHex(hex, factor) {
    const c = hexToRgb(hex);
    const clamp = function (v) { return Math.max(0, Math.min(255, Math.round(v))); };
    if (factor >= 1) {
      const t = Math.min(1, factor - 1);
      return 'rgb(' + clamp(c.r + (255 - c.r) * t) + ',' + clamp(c.g + (255 - c.g) * t) + ',' + clamp(c.b + (255 - c.b) * t) + ')';
    }
    return 'rgb(' + clamp(c.r * factor) + ',' + clamp(c.g * factor) + ',' + clamp(c.b * factor) + ')';
  }

  function rgbaHex(hex, a) {
    const c = hexToRgb(hex);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
  }

  // Rotate model point (x, y, z) by yaw around Y, then pitch around X.
  // Model coords: +x = right, +y = up, +z = front (towards viewer when yaw=0).
  function rotPoint(x, y, z, cy, sy, cp, sp) {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    return { x: x1, y: y2, z: z2 };
  }

  function projectPoint(rx, ry, rz, centerX, centerY, scale) {
    const fov = 420;
    const dist = fov + 180 - rz;
    const persp = fov / Math.max(120, dist);
    return {
      sx: centerX + rx * persp * scale,
      sy: centerY - ry * persp * scale,
      z: rz,
      persp: persp * scale
    };
  }

  // ==================== 3D PRIMITIVE BUILDER ====================
  function createScene(cy, sy, cp, sp, cx, cyScreen, scale) {
    const items = [];

    function xform(x, y, z) {
      return rotPoint(x, y, z, cy, sy, cp, sp);
    }

    function proj(x, y, z) {
      const r = xform(x, y, z);
      const p = projectPoint(r.x, r.y, r.z, cx, cyScreen, scale);
      p.rx = r.x; p.ry = r.y; p.rz = r.z;
      return p;
    }

    // 1. Glossy 3D Sphere / Ellipsoid
    function addSphere(x, y, z, radius, color, opts) {
      opts = opts || {};
      const p = proj(x, y, z);
      const r = radius * p.persp;
      items.push({
        z: p.z + (opts.zBias || 0),
        draw: function () {
          ctx.save();
          const rx = r * (opts.scaleX || 1);
          const ry = r * (opts.scaleY || 1);
          ctx.translate(p.sx, p.sy);
          if (opts.tilt) ctx.rotate(opts.tilt);
          const grad = ctx.createRadialGradient(-rx * 0.34, -ry * 0.36, Math.max(1, r * 0.08), 0, 0, Math.max(rx, ry) * 1.08);
          grad.addColorStop(0, opts.hiColor || shadeHex(color, 1.42));
          grad.addColorStop(0.58, color);
          grad.addColorStop(1, opts.loColor || shadeHex(color, 0.52));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(0, 0, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.fill();
          if (opts.stroke) {
            ctx.strokeStyle = opts.stroke;
            ctx.lineWidth = opts.strokeWidth || 1.3;
            ctx.stroke();
          }
          if (opts.gloss) {
            ctx.fillStyle = 'rgba(255,255,255,0.42)';
            ctx.beginPath();
            ctx.ellipse(-rx * 0.32, -ry * 0.36, rx * 0.26, ry * 0.15, -0.45, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      });
    }

    // 2. 3D Capsule / Limb segment between two 3D points
    function addCapsule(x1, y1, z1, x2, y2, z2, radius, color, zBias) {
      const p1 = proj(x1, y1, z1);
      const p2 = proj(x2, y2, z2);
      const rAvg = radius * ((p1.persp + p2.persp) * 0.5);
      items.push({
        z: (p1.z + p2.z) * 0.5 + (zBias || 0),
        draw: function () {
          ctx.save();
          // Shadow side
          ctx.lineCap = 'round';
          ctx.strokeStyle = shadeHex(color, 0.62);
          ctx.lineWidth = Math.max(2, rAvg * 2.08);
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
          // Lit core
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5, rAvg * 1.72);
          ctx.beginPath();
          ctx.moveTo(p1.sx - rAvg * 0.14, p1.sy - rAvg * 0.14);
          ctx.lineTo(p2.sx - rAvg * 0.14, p2.sy - rAvg * 0.14);
          ctx.stroke();
          // Specular rim
          ctx.strokeStyle = shadeHex(color, 1.35);
          ctx.lineWidth = Math.max(1, rAvg * 0.55);
          ctx.beginPath();
          ctx.moveTo(p1.sx - rAvg * 0.32, p1.sy - rAvg * 0.28);
          ctx.lineTo(p2.sx - rAvg * 0.32, p2.sy - rAvg * 0.28);
          ctx.stroke();
          ctx.restore();
        }
      });
    }

    // 3. Real 3D Shaded Box with 6 back-face-culled Lambertian faces!
    function addBox(cx0, cy0, cz0, w, h, d, color, opts) {
      opts = opts || {};
      const hw = w / 2, hh = h / 2, hd = d / 2;
      const verts = [
        [-hw, -hh,  hd], [ hw, -hh,  hd], [ hw,  hh,  hd], [-hw,  hh,  hd], // front (+z): 0,1,2,3
        [-hw, -hh, -hd], [ hw, -hh, -hd], [ hw,  hh, -hd], [-hw,  hh, -hd]  // back (-z):  4,5,6,7
      ].map(function (v) {
        return proj(cx0 + v[0], cy0 + v[1], cz0 + v[2]);
      });

      // Each face with outward normal in model space
      const faces = [
        { idx: [0, 1, 2, 3], n: [0, 0, 1], col: opts.frontColor || color },
        { idx: [5, 4, 7, 6], n: [0, 0, -1], col: opts.backColor || color },
        { idx: [4, 0, 3, 7], n: [-1, 0, 0], col: opts.sideColor || color },
        { idx: [1, 5, 6, 2], n: [1, 0, 0], col: opts.sideColor || color },
        { idx: [3, 2, 6, 7], n: [0, 1, 0], col: opts.topColor || color },
        { idx: [4, 5, 1, 0], n: [0, -1, 0], col: opts.bottomColor || color }
      ];

      faces.forEach(function (f) {
        const rn = xform(f.n[0], f.n[1], f.n[2]);
        if (rn.z <= 0.02) return; // Back-face culled!
        const pts = f.idx.map(function (i) { return verts[i]; });
        const avgZ = (pts[0].z + pts[1].z + pts[2].z + pts[3].z) * 0.25;
        const ndotl = Math.max(0, rn.x * LIGHT.x + rn.y * LIGHT.y + rn.z * LIGHT.z);
        const shade = 0.58 + ndotl * 0.62;
        const fillCol = shadeHex(f.col, shade);
        items.push({
          z: avgZ + (opts.zBias || 0),
          draw: function () {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(pts[0].sx, pts[0].sy);
            ctx.lineTo(pts[1].sx, pts[1].sy);
            ctx.lineTo(pts[2].sx, pts[2].sy);
            ctx.lineTo(pts[3].sx, pts[3].sy);
            ctx.closePath();
            ctx.fillStyle = fillCol;
            ctx.fill();
            ctx.strokeStyle = opts.stroke || 'rgba(15, 23, 42, 0.35)';
            ctx.lineWidth = opts.strokeWidth || 1.2;
            ctx.stroke();
            ctx.restore();
          }
        });
      });
    }

    // 4. 3D Vertical Cylinder (approximated with 12 shaded vertical quads + top/bottom caps)
    function addCylinder(cx0, cy0, cz0, radiusTop, radiusBot, height, color, opts) {
      opts = opts || {};
      const segs = opts.segs || 12;
      const yTop = cy0 + height / 2;
      const yBot = cy0 - height / 2;
      const topPts = [];
      const botPts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        topPts.push(proj(cx0 + ca * radiusTop, yTop, cz0 + sa * radiusTop));
        botPts.push(proj(cx0 + ca * radiusBot, yBot, cz0 + sa * radiusBot));
      }

      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        const aMid = ((i + 0.5) / segs) * Math.PI * 2;
        const rn = xform(Math.cos(aMid), 0, Math.sin(aMid));
        if (rn.z <= -0.08) continue;
        const p0 = botPts[i], p1 = botPts[j], p2 = topPts[j], p3 = topPts[i];
        const avgZ = (p0.z + p1.z + p2.z + p3.z) * 0.25;
        const ndotl = Math.max(0, rn.x * LIGHT.x + rn.y * LIGHT.y + rn.z * LIGHT.z);
        const fillCol = shadeHex(color, 0.55 + ndotl * 0.68);
        items.push({
          z: avgZ + (opts.zBias || 0),
          draw: function () {
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy); ctx.lineTo(p3.sx, p3.sy);
            ctx.closePath();
            ctx.fillStyle = fillCol;
            ctx.fill();
          }
        });
      }

      // Top cap if facing camera
      const rnTop = xform(0, 1, 0);
      if (rnTop.z > 0.02) {
        const centerTop = proj(cx0, yTop, cz0);
        const ndotl = Math.max(0, rnTop.x * LIGHT.x + rnTop.y * LIGHT.y + rnTop.z * LIGHT.z);
        const capCol = shadeHex(opts.topColor || color, 0.65 + ndotl * 0.55);
        items.push({
          z: centerTop.z + (opts.zBias || 0),
          draw: function () {
            ctx.beginPath();
            topPts.forEach(function (pt, idx) {
              if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
              else ctx.lineTo(pt.sx, pt.sy);
            });
            ctx.closePath();
            ctx.fillStyle = capCol;
            ctx.fill();
            if (opts.stroke) {
              ctx.strokeStyle = opts.stroke;
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }
        });
      }
    }

    // 5. 3D Surface Decal / Feature (only visible when its normal faces viewer!)
    function addSurfaceFeature(x, y, z, nx, ny, nz, drawFn, zBias) {
      const rn = xform(nx, ny, nz);
      if (rn.z <= 0.12) return; // Hidden on the far side of the head/body!
      const p = proj(x, y, z);
      const foreshorten = Math.min(1, Math.max(0.25, rn.z));
      items.push({
        z: p.z + (zBias || 2),
        draw: function () {
          ctx.save();
          ctx.translate(p.sx, p.sy);
          drawFn(ctx, p.persp, foreshorten, rn);
          ctx.restore();
        }
      });
    }

    return {
      items: items,
      proj: proj,
      xform: xform,
      addSphere: addSphere,
      addCapsule: addCapsule,
      addBox: addBox,
      addCylinder: addCylinder,
      addSurfaceFeature: addSurfaceFeature
    };
  }

  // ==================== BUILD FULL 3D CHIBI FIGURINE FOR EACH OF THE 10 CHARACTERS ====================
  function buildFigurine(scene, charId, pColor, now) {
    const breath = Math.sin(now / 420) * 1.4;
    const armSway = Math.sin(now / 520) * 2.5;

    // Color palettes per character
    const skinCol =
      charId === 'ahao' ? '#f3bd8d' :
      charId === 'xiaomei' || charId === 'jenny' ? '#ffe0c7' :
      '#fad1aa';

    const outfitCol =
      charId === 'chendong' ? '#6d28d9' :
      charId === 'linlawyer' ? '#3730a3' :
      charId === 'meifeng' ? '#e11d48' :
      charId === 'jenny' ? '#eab308' :
      charId === 'ahao' ? '#f59e0b' :
      charId === 'ama' ? '#dc2626' :
      pColor;

    const pantsCol =
      charId === 'jenny' ? '#fef08a' :
      charId === 'xiaomei' ? '#ec4899' :
      charId === 'meifeng' ? '#9f1239' :
      '#1e293b';

    // ===== 1. LEGS & 3D ROUNDED SHOES =====
    scene.addCapsule(-11, -38, 0, -12, -59, 2, 7.2, pantsCol);
    scene.addCapsule( 11, -38, 0,  12, -59, 2, 7.2, pantsCol);
    // Shoes (slightly protruding forward in +z so you can see feet direction when rotating!)
    scene.addSphere(-12, -64, 5, 9.2, '#0f172a', { scaleX: 1.05, scaleY: 0.72, gloss: true });
    scene.addSphere( 12, -64, 5, 9.2, '#0f172a', { scaleX: 1.05, scaleY: 0.72, gloss: true });

    // ===== 2. SCULPTED 3D TORSO & OUTFIT DETAILS =====
    const torsoY = -18 + breath * 0.4;
    if (charId === 'jenny' || charId === 'xiaomei') {
      // Cute flared 3D dress/skirt silhouette
      scene.addCylinder(0, torsoY - 12, 0, 15, 25, 22, outfitCol, { segs: 14 });
      scene.addSphere(0, torsoY + 3, 0, 18.5, outfitCol, { scaleX: 1.05, scaleY: 1.02 });
    } else {
      scene.addCylinder(0, torsoY - 2, 0, 17, 20, 32, outfitCol, { segs: 14 });
      scene.addSphere(0, torsoY + 12, 0, 18, outfitCol, { scaleY: 0.75 });
      scene.addSphere(0, torsoY - 15, 0, 19.5, outfitCol, { scaleY: 0.65 });
    }

    // Front Outfit Accents
    if (charId === 'aming') {
      // White lanyard + golden employee ID card on chest
      scene.addSurfaceFeature(0, torsoY + 2, 19.5, 0, 0, 1, function (c, p, fs) {
        c.strokeStyle = '#ffffff'; c.lineWidth = 2.4 * p;
        c.beginPath(); c.moveTo(-7 * p * fs, -11 * p); c.lineTo(0, 2 * p); c.lineTo(7 * p * fs, -11 * p); c.stroke();
        c.fillStyle = '#fef08a';
        c.fillRect(-5 * p * fs, 1 * p, 10 * p * fs, 11 * p);
        c.strokeStyle = '#0284c7'; c.lineWidth = 1.2 * p;
        c.strokeRect(-5 * p * fs, 1 * p, 10 * p * fs, 11 * p);
      });
    } else if (charId === 'chendong' || charId === 'linlawyer') {
      // Crisp white dress shirt V + tie
      scene.addSurfaceFeature(0, torsoY + 6, 19.2, 0, 0, 1, function (c, p, fs) {
        c.fillStyle = '#ffffff';
        c.beginPath(); c.moveTo(-8 * p * fs, -9 * p); c.lineTo(0, 8 * p); c.lineTo(8 * p * fs, -9 * p); c.closePath(); c.fill();
        c.fillStyle = charId === 'chendong' ? '#facc15' : '#ef4444';
        c.beginPath(); c.moveTo(-2.5 * p * fs, -8 * p); c.lineTo(2.5 * p * fs, -8 * p); c.lineTo(3.5 * p * fs, 7 * p); c.lineTo(0, 12 * p); c.lineTo(-3.5 * p * fs, 7 * p); c.closePath(); c.fill();
      });
    } else if (charId === 'ahao') {
      // Dark brown vendor apron in front
      scene.addBox(0, torsoY - 5, 16, 22, 24, 6, '#78350f', { frontColor: '#92400e' });
      scene.addBox(0, torsoY - 9, 19.5, 13, 8, 2, '#facc15');
    } else if (charId === 'meifeng') {
      // Golden landlord waist belt wrapping all 360° around torso!
      scene.addCylinder(0, torsoY - 6, 0, 20.5, 20.5, 5.5, '#facc15', { segs: 14 });
    } else if (charId === 'jenny') {
      // Pearl necklace wrapping around collar
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        scene.addSphere(Math.cos(a) * 15, torsoY + 14, Math.sin(a) * 15, 2.7, '#ffffff', { gloss: true });
      }
    } else if (charId === 'ama') {
      // Classic floral dots around blouse
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        scene.addSphere(Math.cos(a) * 18.8, torsoY - (i % 2 === 0 ? 2 : 10), Math.sin(a) * 18.8, 2.6, '#fef08a');
      }
    }

    // ===== 3. CHARACTER-SPECIFIC 3D BACK PROPS (AMAZING WHEN ROTATED 180°!) =====
    if (charId === 'aming') {
      // Sleek dark tech laptop backpack on his back (-z)!
      scene.addBox(0, torsoY + 2, -23, 25, 30, 13, '#1e293b', { backColor: '#334155', topColor: '#475569', stroke: '#38bdf8' });
      scene.addBox(0, torsoY - 5, -30, 17, 10, 3, '#0284c7');
    } else if (charId === 'akai') {
      // ICONIC GIANT 3D CYAN DELIVERY THERMAL BOX ON HIS BACK (-z)!
      scene.addBox(0, torsoY + 8, -28, 34, 34, 24, '#06b6d4', {
        backColor: '#22d3ee',
        topColor: '#67e8f9',
        sideColor: '#0891b2',
        stroke: '#ffffff',
        strokeWidth: 1.5
      });
      // Reflective yellow safety band on back of delivery box
      scene.addBox(0, torsoY + 8, -40.5, 30, 6, 1.5, '#fef08a');
      scene.addSurfaceFeature(0, torsoY + 16, -41, 0, 0, -1, function (c, p, fs) {
        c.font = 'bold ' + Math.round(13 * p) + 'px sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = '#ffffff';
        c.fillText('🛵', 0, 0);
      });
    } else if (charId === 'ahao') {
      // Fluttering red bandana tails hanging behind head!
      const fl = Math.sin(now / 200) * 3;
      scene.addCapsule(-5, 33 + breath, -26, -11 + fl, 16 + breath, -34, 4.2, '#dc2626');
      scene.addCapsule( 5, 33 + breath, -26,  11 - fl, 18 + breath, -33, 4.2, '#ef4444');
    }

    // ===== 4. 3D ARMS & HANDHELD SIGNATURE PROPS =====
    const lHand = { x: -25, y: torsoY - 6 + armSway, z: 10 };
    const rHand = { x:  26, y: torsoY - 4 - armSway, z: 14 };
    scene.addCapsule(-17, torsoY + 9, 0, lHand.x, lHand.y, lHand.z, 6.2, outfitCol);
    scene.addCapsule( 17, torsoY + 9, 0, rHand.x, rHand.y, rHand.z, 6.2, outfitCol);
    scene.addSphere(lHand.x, lHand.y, lHand.z, 6.2, skinCol, { gloss: true });
    scene.addSphere(rHand.x, rHand.y, rHand.z, 6.2, skinCol, { gloss: true });

    // Character-specific 3D Handheld Props in right hand!
    if (charId === 'aming') {
      // Open silver laptop with glowing cyan screen!
      scene.addBox(rHand.x + 4, rHand.y + 3, rHand.z + 10, 18, 2.5, 14, '#cbd5e1');
      scene.addBox(rHand.x + 4, rHand.y + 11, rHand.z + 3, 18, 13, 2.5, '#334155', { frontColor: '#38bdf8' });
    } else if (charId === 'meifeng') {
      // Giant Golden Key Ring!
      scene.addCylinder(rHand.x + 6, rHand.y + 2, rHand.z + 5, 7, 7, 2.5, '#facc15', { segs: 10 });
      scene.addCapsule(rHand.x + 6, rHand.y - 4, rHand.z + 5, rHand.x + 6, rHand.y - 18, rHand.z + 5, 2.6, '#fde047');
      scene.addBox(rHand.x + 10, rHand.y - 14, rHand.z + 5, 6, 3, 2, '#facc15');
    } else if (charId === 'ahao') {
      // Giant Crispy 3D Fried Chicken Drumstick!
      scene.addCapsule(rHand.x + 2, rHand.y - 4, rHand.z + 4, rHand.x + 4, rHand.y + 6, rHand.z + 6, 3.2, '#fef3c7');
      scene.addSphere(rHand.x + 5, rHand.y + 13, rHand.z + 7, 9.5, '#d97706', { scaleY: 1.25, hiColor: '#fde047', loColor: '#92400e' });
    } else if (charId === 'xiaomei') {
      // Glowing Selfie Stick + Ring Light!
      scene.addCapsule(rHand.x + 2, rHand.y, rHand.z + 4, rHand.x + 6, rHand.y + 24, rHand.z + 9, 2.2, '#94a3b8');
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        scene.addSphere(rHand.x + 6 + Math.cos(a) * 9, rHand.y + 33 + Math.sin(a) * 9, rHand.z + 10, 2.6, '#ffffff', { hiColor: '#fbcfe8' });
      }
      scene.addBox(rHand.x + 6, rHand.y + 33, rHand.z + 10, 6, 10, 2.5, '#0f172a', { frontColor: '#f472b6' });
    } else if (charId === 'chendong') {
      // Gold-trimmed 3D Executive Briefcase!
      scene.addBox(rHand.x + 4, rHand.y - 11, rHand.z + 3, 22, 16, 8, '#78350f', { frontColor: '#92400e', stroke: '#facc15', strokeWidth: 1.6 });
      scene.addBox(rHand.x + 4, rHand.y - 2, rHand.z + 3, 8, 3, 3, '#facc15');
    } else if (charId === 'azhai') {
      // Smartphone showing glowing RED Taiwan Stock chart!
      scene.addBox(rHand.x + 2, rHand.y + 6, rHand.z + 8, 11, 18, 3, '#0f172a', { frontColor: '#1e293b', stroke: '#34d399' });
      scene.addBox(rHand.x + 0, rHand.y + 4, rHand.z + 10, 2.5, 7, 1, '#ef4444');
      scene.addBox(rHand.x + 4, rHand.y + 7, rHand.z + 10, 2.5, 11, 1, '#ef4444');
    } else if (charId === 'linlawyer') {
      // Golden Scales of Justice!
      scene.addCapsule(rHand.x + 4, rHand.y - 4, rHand.z + 4, rHand.x + 4, rHand.y + 24, rHand.z + 4, 2.2, '#facc15');
      scene.addCapsule(rHand.x - 8, rHand.y + 22, rHand.z + 4, rHand.x + 16, rHand.y + 22, rHand.z + 4, 2, '#facc15');
      scene.addSphere(rHand.x - 8, rHand.y + 13, rHand.z + 4, 5.5, '#fde047', { scaleY: 0.45 });
      scene.addSphere(rHand.x + 16, rHand.y + 13, rHand.z + 4, 5.5, '#fde047', { scaleY: 0.45 });
    } else if (charId === 'ama') {
      // Iconic Taiwanese Red-Blue-Green Striped Bag (茄芷袋)!
      scene.addBox(rHand.x + 4, rHand.y - 10, rHand.z + 3, 18, 16, 10, '#2563eb', { frontColor: '#2563eb', backColor: '#2563eb' });
      scene.addBox(rHand.x + 4, rHand.y - 10, rHand.z + 3, 18.6, 5, 10.6, '#ef4444');
      scene.addBox(rHand.x + 4, rHand.y - 15, rHand.z + 3, 18.6, 4.5, 10.6, '#22c55e');
    } else if (charId === 'jenny') {
      // Giant 3D Boba Milk Tea Cup!
      scene.addCylinder(rHand.x + 4, rHand.y + 6, rHand.z + 6, 8.5, 6.2, 18, '#d97706', { topColor: '#ec4899', segs: 12 });
      scene.addCapsule(rHand.x + 4, rHand.y + 14, rHand.z + 6, rHand.x + 7, rHand.y + 26, rHand.z + 6, 2, '#f43f5e');
    }

    // ===== 5. KAWAII NENDOROID 3D PLUSH CLAY HEAD =====
    const headY = 28 + breath;
    const headR = 29.5;
    const isBlinking = (now % 3600) > 3470;

    // Soft round 3D Ears on left & right!
    scene.addSphere(-headR + 2, headY - 3, -1, 6.2, skinCol);
    scene.addSphere( headR - 2, headY - 3, -1, 6.2, skinCol);

    // Main Kawaii 3D Head Sphere (slightly wider plush cheeks!)
    scene.addSphere(0, headY, 0, headR, skinCol, { scaleX: 1.06, scaleY: 0.98, hiColor: '#fff9f2', gloss: true });

    // Expressive Kawaii Anime Facial Features (front +z surface only, auto-hidden when rotated to back!)
    if (charId !== 'akai') {
      // Big Sparkling Kawaii Eyes with colored iris glow + dual starlight catchlights + cute blink!
      [-10.5, 10.5].forEach(function (ex) {
        scene.addSurfaceFeature(ex, headY - 2.5, headR - 1.2, ex / headR, 0, 0.92, function (c, p, fs) {
          if (isBlinking) {
            // Happy curved "^" blink!
            c.strokeStyle = '#1e293b';
            c.lineWidth = 2.6 * p;
            c.lineCap = 'round';
            c.beginPath();
            c.arc(0, 1.5 * p, 4.4 * p * fs, Math.PI * 1.15, Math.PI * 1.85);
            c.stroke();
            return;
          }
          // Upper cute lash curve
          c.fillStyle = '#0f172a';
          c.beginPath(); c.ellipse(0, 0, 4.9 * p * fs, 6.1 * p, 0, 0, Math.PI * 2); c.fill();
          // Luminous lower iris crescent tinted with character's accent color!
          c.fillStyle = pColor;
          c.beginPath(); c.ellipse(0, 2.2 * p, 3.3 * p * fs, 2.8 * p, 0, 0, Math.PI * 2); c.fill();
          // Deep pupil center
          c.fillStyle = '#0f172a';
          c.beginPath(); c.ellipse(0, 0.2 * p, 2.3 * p * fs, 2.6 * p, 0, 0, Math.PI * 2); c.fill();
          // Big glossy upper catchlight + bottom tiny twinkle star
          c.fillStyle = '#ffffff';
          c.beginPath(); c.arc(-1.6 * p * fs, -2.2 * p, 2.1 * p * fs, 0, Math.PI * 2); c.fill();
          c.beginPath(); c.arc(1.5 * p * fs, 2.1 * p, 1.05 * p * fs, 0, Math.PI * 2); c.fill();
          // Soft eyelash flick at outer corner
          const dir = ex < 0 ? -1 : 1;
          c.strokeStyle = '#0f172a';
          c.lineWidth = 1.9 * p;
          c.lineCap = 'round';
          c.beginPath();
          c.moveTo(dir * 3.8 * p * fs, -3.5 * p);
          c.lineTo(dir * 5.8 * p * fs, -4.8 * p);
          c.stroke();
        }, 3);
      });

      // Plush Peach-Pink Rosy Cheeks with adorable anime blush lines (//)
      [-17.2, 17.2].forEach(function (cx2) {
        scene.addSurfaceFeature(cx2, headY - 9.5, headR - 4.5, cx2 / headR, -0.2, 0.82, function (c, p, fs) {
          c.fillStyle = 'rgba(251, 113, 133, 0.45)';
          c.beginPath(); c.ellipse(0, 0, 5.4 * p * fs, 3.2 * p, 0, 0, Math.PI * 2); c.fill();
          c.strokeStyle = 'rgba(244, 63, 94, 0.52)';
          c.lineWidth = 1.1 * p;
          c.beginPath();
          c.moveTo(-2 * p * fs, 1.2 * p); c.lineTo(-0.5 * p * fs, -1.2 * p);
          c.moveTo(1 * p * fs, 1.2 * p); c.lineTo(2.5 * p * fs, -1.2 * p);
          c.stroke();
        }, 2);
      });

      // Cute Kawaii Mouth / Mustache
      scene.addSurfaceFeature(0, headY - 11.5, headR - 1.2, 0, -0.32, 0.94, function (c, p, fs) {
        if (charId === 'chendong') {
          c.fillStyle = '#334155';
          c.beginPath();
          c.moveTo(0, -1 * p);
          c.quadraticCurveTo(-6.5 * p * fs, -3.8 * p, -10.5 * p * fs, 1.5 * p);
          c.quadraticCurveTo(-5.5 * p * fs, 3.5 * p, 0, 1.2 * p);
          c.quadraticCurveTo(5.5 * p * fs, 3.5 * p, 10.5 * p * fs, 1.5 * p);
          c.quadraticCurveTo(6.5 * p * fs, -3.8 * p, 0, -1 * p);
          c.fill();
        } else if (charId === 'ahao') {
          c.fillStyle = '#fb7185';
          c.beginPath(); c.arc(0, -0.5 * p, 5.2 * p * fs, 0, Math.PI); c.fill();
          c.strokeStyle = '#9a3412'; c.lineWidth = 1.8 * p; c.stroke();
          c.fillStyle = '#ffffff';
          c.fillRect(-3.8 * p * fs, -0.5 * p, 7.6 * p * fs, 1.6 * p);
        } else {
          // Super cute kawaii "ω" cat-smile!
          c.strokeStyle = (charId === 'meifeng' || charId === 'xiaomei' || charId === 'jenny') ? '#e11d48' : '#9a3412';
          c.lineWidth = 2.4 * p;
          c.lineCap = 'round';
          c.lineJoin = 'round';
          c.beginPath();
          c.moveTo(-5.4 * p * fs, -0.6 * p);
          c.quadraticCurveTo(-2.7 * p * fs, 3.4 * p, 0, 0.2 * p);
          c.quadraticCurveTo(2.7 * p * fs, 3.4 * p, 5.4 * p * fs, -0.6 * p);
          c.stroke();
        }
      }, 3);
    }

    // ===== 6. FULL 360° 3D HAIR & HEADGEAR (LOOKS AWESOME FROM FRONT, SIDE & BACK!) =====
    if (charId === 'aming') {
      // Spiky 3D dark hair crown wrapping back & top
      scene.addSphere(0, headY + 6, -5, headR * 0.98, '#1e293b');
      [[-10, 27, 4], [0, 30, 8], [11, 26, 3], [-14, 22, -10], [14, 22, -10], [0, 25, -14]].forEach(function (sp) {
        scene.addSphere(sp[0], headY + sp[1], sp[2], 7.5, '#0f172a');
      });
      // Thick black-frame glasses with cyan screen tint
      scene.addSurfaceFeature(0, headY - 1, headR + 1.5, 0, 0, 1, function (c, p, fs) {
        c.fillStyle = 'rgba(56, 189, 248, 0.28)';
        c.strokeStyle = '#0f172a'; c.lineWidth = 2.6 * p;
        c.fillRect(-15 * p * fs, -5 * p, 12 * p * fs, 9.5 * p);
        c.strokeRect(-15 * p * fs, -5 * p, 12 * p * fs, 9.5 * p);
        c.fillRect(3 * p * fs, -5 * p, 12 * p * fs, 9.5 * p);
        c.strokeRect(3 * p * fs, -5 * p, 12 * p * fs, 9.5 * p);
        c.beginPath(); c.moveTo(-3 * p * fs, -0.5 * p); c.lineTo(3 * p * fs, -0.5 * p); c.stroke();
      }, 5);
    } else if (charId === 'meifeng') {
      // Curly auburn back hair + 3 ICONIC 3D PINK HAIR CURLERS!
      scene.addSphere(0, headY + 5, -6, headR * 1.02, '#4a1d1d');
      scene.addSphere(-16, headY - 4, -12, 11, '#4a1d1d');
      scene.addSphere( 16, headY - 4, -12, 11, '#4a1d1d');
      [[-16, 22, 4], [0, 29, 6], [16, 22, 4], [-10, 24, -12], [10, 24, -12]].forEach(function (cp) {
        scene.addSphere(cp[0], headY + cp[1], cp[2], 8.2, '#ec4899', { hiColor: '#fbcfe8', loColor: '#9d174d', stroke: '#ffffff', gloss: true });
      });
    } else if (charId === 'ahao') {
      // Energetic spiky dark hair + 360° 3D RED HEADBAND!
      scene.addSphere(0, headY + 6, -5, headR * 0.98, '#18181b');
      [[-11, 28, 3], [0, 32, 4], [11, 28, 3], [0, 27, -12]].forEach(function (sp) {
        scene.addSphere(sp[0], headY + sp[1], sp[2], 8, '#18181b');
      });
      scene.addCylinder(0, headY + 13, 0, headR * 0.96, headR * 1.0, 8, '#dc2626', { segs: 16 });
      scene.addSphere(0, headY + 13, headR * 0.98, 4.2, '#fef08a', { gloss: true });
    } else if (charId === 'xiaomei') {
      // Chestnut hair dome + cute bouncy 3D twin-tails + pink bow on top!
      scene.addSphere(0, headY + 6, -5, headR * 1.01, '#78350f');
      const sway = Math.sin(now / 260) * 2.5;
      scene.addSphere(-26, headY + 1 + sway, -8, 11.5, '#78350f', { scaleY: 1.55, hiColor: '#b45309' });
      scene.addSphere( 26, headY + 1 - sway, -8, 11.5, '#78350f', { scaleY: 1.55, hiColor: '#b45309' });
      // Pink 3D Bow on top!
      scene.addSphere(-10, headY + 28, 5, 7.5, '#f472b6', { scaleX: 1.25, gloss: true });
      scene.addSphere( 10, headY + 28, 5, 7.5, '#f472b6', { scaleX: 1.25, gloss: true });
      scene.addSphere(  0, headY + 28, 7, 4.5, '#fde047', { gloss: true });
    } else if (charId === 'chendong') {
      // Salt-and-pepper side/back hair + TALL 3D PURPLE TYCOON TOP HAT with Gold Band!
      scene.addSphere(0, headY + 4, -6, headR * 0.97, '#475569');
      scene.addCylinder(0, headY + 20, 0, 31, 31, 4.5, '#3b0764', { topColor: '#581c87', segs: 16, stroke: '#facc15' });
      scene.addCylinder(0, headY + 25, 0, 21, 21, 6.5, '#facc15', { segs: 16 });
      scene.addCylinder(0, headY + 38, 0, 22, 20.5, 22, '#581c87', { topColor: '#7e22ce', segs: 16 });
    } else if (charId === 'azhai') {
      // Dark gamer hair + 3D NEON EMERALD GAMING HEADSET (visible from all 360°!)
      scene.addSphere(0, headY + 6, -5, headR * 0.99, '#0f172a');
      // Over-head glowing headset arc
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * (0.08 + (i / 8) * 0.84);
        scene.addSphere(Math.cos(a) * (headR + 4), headY + Math.sin(a) * (headR + 4), 0, 3.6, '#10b981');
      }
      // Left & right glowing 3D earcups!
      [-1, 1].forEach(function (side) {
        scene.addSphere(side * (headR + 4), headY - 1, 0, 9.5, '#0f172a', { scaleX: 0.65, scaleY: 1.15, stroke: '#34d399', strokeWidth: 2 });
        scene.addSphere(side * (headR + 7), headY - 1, 0, 4.2, '#34d399', { gloss: true });
      });
    } else if (charId === 'linlawyer') {
      // Sleek raven bob hair wrapping smoothly around back & sides
      scene.addSphere(0, headY + 5, -6, headR * 1.03, '#1e1b4b');
      scene.addCylinder(0, headY - 5, -7, 25, 23, 24, '#1e1b4b', { segs: 14 });
      // Gold rimless glasses
      scene.addSurfaceFeature(0, headY - 1, headR + 1.5, 0, 0, 1, function (c, p, fs) {
        c.strokeStyle = '#facc15'; c.lineWidth = 2.1 * p;
        c.strokeRect(-14 * p * fs, -4.5 * p, 11 * p * fs, 8 * p);
        c.strokeRect(3 * p * fs, -4.5 * p, 11 * p * fs, 8 * p);
        c.beginPath(); c.moveTo(-3 * p * fs, -0.5 * p); c.lineTo(3 * p * fs, -0.5 * p); c.stroke();
      }, 5);
    } else if (charId === 'akai') {
      // GLOSSY 3D CYAN FULL-FACE DELIVERY HELMET (360°!)
      scene.addSphere(0, headY, 0, headR + 3.5, '#06b6d4', { hiColor: '#a5f3fc', loColor: '#0e7490', stroke: '#ffffff', gloss: true });
      // White racing stripe crest over top & back
      for (let i = -3; i <= 4; i++) {
        const a = (i / 8) * Math.PI;
        scene.addSphere(0, headY + Math.cos(a) * (headR + 3), -Math.sin(a) * (headR + 3), 4.2, '#ffffff');
      }
      // Glossy dark curved visor on front (+z)
      scene.addSurfaceFeature(0, headY - 2, headR + 4, 0, 0, 1, function (c, p, fs) {
        c.fillStyle = '#0f172a';
        c.beginPath();
        c.ellipse(0, 0, 19 * p * fs, 10.5 * p, 0, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#facc15'; c.lineWidth = 2 * p; c.stroke();
        c.fillStyle = 'rgba(125, 211, 252, 0.55)';
        c.beginPath();
        c.ellipse(-5 * p * fs, -3 * p, 7 * p * fs, 2.5 * p, -0.15, 0, Math.PI * 2);
        c.fill();
      }, 6);
    } else if (charId === 'ama') {
      // Warm silver-white hair + ICONIC 3D BACK BUN WITH JADE HAIRPIN (super cool when spun around!)
      scene.addSphere(0, headY + 5, -5, headR * 1.01, '#e2e8f0', { hiColor: '#ffffff', loColor: '#94a3b8' });
      scene.addSphere(0, headY + 6, -headR - 5, 12.5, '#f1f5f9', { hiColor: '#ffffff', loColor: '#94a3b8', gloss: true });
      // Green jade hairpin piercing the bun diagonally!
      scene.addCapsule(-15, headY + 14, -headR - 6, 15, headY - 2, -headR - 6, 2.4, '#10b981');
      scene.addSphere(-16, headY + 15, -headR - 6, 4.4, '#34d399', { gloss: true });
      // Round gold reading glasses
      scene.addSurfaceFeature(0, headY - 1, headR + 1.5, 0, 0, 1, function (c, p, fs) {
        c.strokeStyle = '#d97706'; c.lineWidth = 2.1 * p;
        c.beginPath(); c.ellipse(-9 * p * fs, 0, 5.5 * p * fs, 5.5 * p, 0, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.ellipse( 9 * p * fs, 0, 5.5 * p * fs, 5.5 * p, 0, 0, Math.PI * 2); c.stroke();
      }, 5);
    } else if (charId === 'jenny') {
      // Long wavy honey-brown hair wrapping around the back + GOLDEN 3D PRINCESS TIARA!
      scene.addSphere(0, headY + 5, -6, headR * 1.03, '#92400e', { hiColor: '#d97706' });
      scene.addSphere(-14, headY - 12, -16, 13, '#92400e', { scaleY: 1.5 });
      scene.addSphere( 14, headY - 12, -16, 13, '#92400e', { scaleY: 1.5 });
      scene.addSphere(  0, headY - 14, -20, 15, '#78350f', { scaleY: 1.55 });
      // 3D Golden Tiara Crown ring + central pink jewel!
      scene.addCylinder(0, headY + 23, 2, 16, 17, 5, '#facc15', { segs: 12 });
      [[-10, 29, 12], [0, 33, 15], [10, 29, 12]].forEach(function (tp, idx) {
        scene.addSphere(tp[0], headY + tp[1], tp[2], idx === 1 ? 5.2 : 3.6, '#fde047', { gloss: true });
      });
      scene.addSphere(0, headY + 27, 17.5, 3.8, '#ec4899', { gloss: true });
    }
  }

  // ==================== STAGE PEDESTAL & MAIN RENDER LOOP ====================
  function drawPedestal(cx, cyScreen, scale, now) {
    const baseY = cyScreen + 76 * scale;
    const rx = 68 * scale;
    const ry = 22 * scale;

    ctx.save();
    // Ambient radial spotlight behind character
    const aura = ctx.createRadialGradient(cx, cyScreen - 10, 10, cx, cyScreen, Math.max(viewW, viewH) * 0.56);
    aura.addColorStop(0, rgbaHex(currentCharColor, 0.32));
    aura.addColorStop(0.6, rgbaHex(currentCharColor, 0.08));
    aura.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, viewW, viewH);

    // 3D Turntable Cylinder Base
    const sideGrad = ctx.createLinearGradient(cx - rx, baseY, cx + rx, baseY);
    sideGrad.addColorStop(0, '#0f172a');
    sideGrad.addColorStop(0.5, '#334155');
    sideGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = sideGrad;
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 12 * scale, rx, ry, 0, 0, Math.PI);
    ctx.lineTo(cx - rx, baseY);
    ctx.ellipse(cx, baseY, rx, ry, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fill();

    // Top Glowing Turntable Disc
    const topGrad = ctx.createRadialGradient(cx, baseY - 4, 4, cx, baseY, rx);
    topGrad.addColorStop(0, rgbaHex(currentCharColor, 0.52));
    topGrad.addColorStop(0.75, 'rgba(30, 41, 59, 0.92)');
    topGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = topGrad;
    ctx.beginPath();
    ctx.ellipse(cx, baseY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = currentCharColor;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Rotating 360° Turntable Tick Marks (gives instant tactile feedback while spinning!)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i++) {
      const a = yaw + (i / 12) * Math.PI * 2;
      const x1 = cx + Math.cos(a) * rx * 0.82;
      const y1 = baseY + Math.sin(a) * ry * 0.82;
      const x2 = cx + Math.cos(a) * rx * 0.95;
      const y2 = baseY + Math.sin(a) * ry * 0.95;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // Contact shadow right under shoes
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 2 * scale, 32 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Small 360° angle indicator badge at top-left
    const deg = ((Math.round((yaw * 180) / Math.PI) % 360) + 360) % 360;
    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('3D ' + deg + '°', 10, 8);

    ctx.restore();
  }

  // Floating kawaii twinkle sparkles around the 3D figurine
  function drawKawaiiSparkles(cx, cyScreen, scale, now) {
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + now * 0.0007;
      const radX = (66 + Math.sin(now * 0.002 + i) * 8) * scale;
      const radY = (54 + Math.cos(now * 0.0018 + i) * 9) * scale;
      const sx = cx + Math.cos(a) * radX;
      const sy = cyScreen - 12 * scale + Math.sin(a * 1.4) * radY;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.0035 + i * 1.7));
      const sz = (4.2 + (i % 2) * 2.2) * scale * tw;
      ctx.globalAlpha = 0.35 + 0.55 * tw;
      ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(sx, sy - sz);
      ctx.quadraticCurveTo(sx, sy, sx + sz, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy + sz);
      ctx.quadraticCurveTo(sx, sy, sx - sz, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy - sz);
      ctx.fill();
    }
    ctx.restore();
  }

  // Smooth 360° Turntable Renderer for LittleBlueDragon authentic front/side/back PNG characters!
  function drawLbdTurntableSprite(charId, cx, cyScreen, scale, now) {
    const set = LBD_SPRITES[charId];
    if (!set) return false;
    // Normalize yaw to [-PI, PI]
    let a = ((yaw % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const absA = Math.abs(a);
    let primaryImg = set.front;
    let flipX = false;
    let turnTilt = 0;
    let squashX = 1;

    if (absA < Math.PI * 0.32) {
      // Front view (-58° .. +58°)
      primaryImg = set.front;
      turnTilt = a * 0.08;
      squashX = 0.86 + 0.14 * Math.cos(a * 1.35);
    } else if (absA < Math.PI * 0.68) {
      // Left or Right side view
      primaryImg = set.side;
      flipX = a < 0;
      const sideOffset = absA - Math.PI * 0.5;
      turnTilt = sideOffset * (flipX ? -0.1 : 0.1);
      squashX = 0.88 + 0.12 * Math.cos(sideOffset * 1.6);
    } else {
      // Back view (122° .. 238°)
      primaryImg = set.back;
      const backOffset = (a > 0 ? a - Math.PI : a + Math.PI);
      turnTilt = -backOffset * 0.08;
      squashX = 0.86 + 0.14 * Math.cos(backOffset * 1.35);
    }

    if (!primaryImg || !primaryImg.complete || primaryImg.naturalWidth <= 0) return false;

    const bob = Math.sin(now / 360) * 5 * scale;
    const pitchShift = pitch * 18 * scale;
    const size = 148 * scale;

    ctx.save();
    ctx.translate(cx, cyScreen + 4 * scale + bob + pitchShift);
    ctx.rotate(turnTilt);
    ctx.scale((flipX ? -1 : 1) * squashX, 1 + Math.sin(now / 360) * 0.025);
    ctx.shadowColor = rgbaHex(currentCharColor, 0.45);
    ctx.shadowBlur = 16;
    ctx.drawImage(primaryImg, -size * 0.5, -size * 0.56, size, size);
    ctx.restore();

    // Cute "LittleBlueDragon 聯名" ribbon stamp at bottom-right of canvas
    ctx.save();
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = 'rgba(254, 240, 138, 0.88)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('✨ LittleBlueDragon', viewW - 8, 8);
    ctx.restore();
    return true;
  }

  function renderLoop(now) {
    if (canvas && ctx) {
      const visible = canvas.offsetParent !== null && viewW > 20 && viewH > 20;
      if (visible) {
        if (!dragging) {
          if (Math.abs(yawVel) > 0.0008) {
            yaw += yawVel;
            yawVel *= 0.92;
          } else if (autoSpin && now - lastInteractAt > 2000) {
            yaw += 0.0085;
          }
        }
        if (switchPop < 1) {
          switchPop = Math.min(1, switchPop + 0.085);
        }

        ctx.clearRect(0, 0, viewW, viewH);

        const popEase = 0.72 + 0.28 * Math.sin(switchPop * Math.PI * 0.5);
        const baseScale = Math.min(viewW / 168, viewH / 195) * popEase;
        const cx = viewW / 2;
        const cyScreen = viewH * 0.54;

        drawPedestal(cx, cyScreen, baseScale, now);
        drawKawaiiSparkles(cx, cyScreen, baseScale, now);

        const renderedLbd = LBD_SPRITES[currentCharId] && drawLbdTurntableSprite(currentCharId, cx, cyScreen, baseScale, now);
        if (!renderedLbd) {
          const cy = Math.cos(yaw), sy = Math.sin(yaw);
          const cp = Math.cos(pitch), sp = Math.sin(pitch);
          const scene = createScene(cy, sy, cp, sp, cx, cyScreen, baseScale);
          buildFigurine(scene, currentCharId, currentCharColor, now);

          // Painter's Algorithm: draw farthest z first, closest z last!
          scene.items.sort(function (a, b) { return a.z - b.z; });
          for (let i = 0; i < scene.items.length; i++) {
            scene.items[i].draw();
          }
        }
      }
    }
    animId = requestAnimationFrame(renderLoop);
  }

  // ==================== POINTER DRAG TO ROTATE 360° ====================
  function onDown(evt) {
    if (!canvas) return;
    if (evt.cancelable) evt.preventDefault();
    dragging = true;
    activePointerId = evt.pointerId;
    lastPx = evt.clientX;
    lastPy = evt.clientY;
    yawVel = 0;
    lastInteractAt = performance.now();
    try {
      if (canvas.setPointerCapture) canvas.setPointerCapture(evt.pointerId);
    } catch (e) {}
  }

  function onMove(evt) {
    if (!dragging || (activePointerId !== null && evt.pointerId !== activePointerId)) return;
    if (evt.cancelable) evt.preventDefault();
    const dx = evt.clientX - lastPx;
    const dy = evt.clientY - lastPy;
    lastPx = evt.clientX;
    lastPy = evt.clientY;
    yaw += dx * 0.014;
    pitch = Math.max(-0.5, Math.min(0.42, pitch + dy * 0.009));
    yawVel = dx * 0.011;
    lastInteractAt = performance.now();
  }

  function onUp(evt) {
    if (activePointerId !== null && evt.pointerId !== activePointerId) return;
    dragging = false;
    try {
      if (canvas && canvas.releasePointerCapture && activePointerId !== null) {
        canvas.releasePointerCapture(activePointerId);
      }
    } catch (e) {}
    activePointerId = null;
    lastInteractAt = performance.now();
  }

  function resize() {
    if (!canvas) return;
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    const rawW = Math.floor(rect.width);
    const rawH = Math.floor(rect.height);
    if (rawW < 20 || rawH < 20) return;

    // Strictly clamp buffer size & NEVER write canvas.style.width/height to avoid ResizeObserver feedback loops!
    const w = Math.max(120, Math.min(720, rawW));
    const h = Math.max(160, Math.min(560, rawH));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);

    if (w === viewW && h === viewH && canvas.width === targetW && canvas.height === targetH && ctx) {
      return;
    }
    viewW = w;
    viewH = h;
    canvas.width = targetW;
    canvas.height = targetH;
    ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  window.TCRich.Char3DViewer = {
    mount: function (canvasEl) {
      canvas = canvasEl;
      if (!canvas) return;
      canvas.onpointerdown = onDown;
      canvas.onpointermove = onMove;
      canvas.onpointerup = onUp;
      canvas.onpointercancel = onUp;
      window.addEventListener('resize', resize);
      if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
        const ro = new ResizeObserver(function () { resize(); });
        ro.observe(canvas.parentElement);
      }
      resize();
      if (!animId) animId = requestAnimationFrame(renderLoop);
    },
    setCharacter: function (charObj) {
      if (!charObj) return;
      const changed = currentCharId !== charObj.id;
      currentCharId = charObj.id;
      currentCharColor = charObj.color || '#38bdf8';
      if (changed) {
        switchPop = 0.05;
        yaw = 0.35;
        pitch = -0.14;
        yawVel = 0;
      }
      resize();
    },
    setAngle: function (targetYaw, targetPitch) {
      yaw = targetYaw;
      if (typeof targetPitch === 'number') pitch = targetPitch;
      yawVel = 0;
      lastInteractAt = performance.now();
    },
    toggleAutoSpin: function () {
      autoSpin = !autoSpin;
      if (autoSpin) lastInteractAt = 0;
      return autoSpin;
    },
    isAutoSpin: function () { return autoSpin; },
    resize: resize
  };
})();
