(function (global) {
  'use strict';

  const MP = (global.MP = global.MP || {});

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.width = 1280;
      this.height = 720;
      this.dpr = 1;

      // Stage layout metrics (updated on resize / level load)
      this.board = { x: 160, y: 120, w: 960, h: 480, tile: 80, cols: 10, rows: 6 };

      // Ambient dust motes / fireflies
      this.motes = [];
      for (let i = 0; i < 42; i++) {
        this.motes.push({
          x: Math.random(),
          y: Math.random(),
          r: 1 + Math.random() * 2.2,
          vx: 0.004 + Math.random() * 0.009,
          vy: -0.003 + Math.random() * 0.006,
          phase: Math.random() * Math.PI * 2,
        });
      }

      // Stars for Starlit theme
      this.stars = [];
      for (let i = 0; i < 70; i++) {
        this.stars.push({
          x: Math.random(),
          y: Math.random() * 0.48,
          r: 0.7 + Math.random() * 1.5,
          phase: Math.random() * Math.PI * 2,
        });
      }

      // Audience silhouettes seeded around upper amphitheater arc
      this.audience = [];
      for (let tier = 0; tier < 3; tier++) {
        const count = 16 + tier * 5;
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5) / count;
          const angle = Math.PI * (1.08 + u * 0.84);
          this.audience.push({
            tier,
            angle,
            seed: Math.random() * Math.PI * 2,
            height: 0.85 + Math.random() * 0.3,
          });
        }
      }

      // Subtle procedural grain pattern for tactile stone/wood warmth
      this.grainPattern = this._createGrainPattern();
    }

    _createGrainPattern() {
      const off = document.createElement('canvas');
      off.width = 96;
      off.height = 96;
      const octx = off.getContext('2d');
      for (let y = 0; y < 96; y += 2) {
        for (let x = 0; x < 96; x += 2) {
          const v = Math.random();
          if (v > 0.65) {
            octx.fillStyle = `rgba(255,245,220,${(v - 0.65) * 0.09})`;
            octx.fillRect(x, y, 2, 2);
          } else if (v < 0.25) {
            octx.fillStyle = `rgba(35,18,8,${(0.25 - v) * 0.12})`;
            octx.fillRect(x, y, 2, 2);
          }
        }
      }
      return this.ctx.createPattern(off, 'repeat');
    }

    resize(cols = 10, rows = 6) {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = this.width + 'px';
      this.canvas.style.height = this.height + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // Leave generous headroom for top HUD and bottom dock + amphitheater arches
      const padTop = this.width < 980 ? 116 : 92;
      const padBottom = 102;
      const padSide = Math.max(36, this.width * 0.06);
      const availW = Math.max(300, this.width - padSide * 2);
      const availH = Math.max(220, this.height - padTop - padBottom);
      const tile = Math.floor(Math.min(availW / cols, availH / rows, 88));
      const w = tile * cols;
      const h = tile * rows;
      const x = Math.floor((this.width - w) / 2);
      const y = Math.floor(padTop + (availH - h) / 2 + 8);

      this.board = { x, y, w, h, tile, cols, rows };
    }

    tileToScreen(gx, gy) {
      return {
        x: this.board.x + (gx + 0.5) * this.board.tile,
        y: this.board.y + (gy + 0.5) * this.board.tile,
      };
    }

    screenToTile(sx, sy) {
      const gx = Math.floor((sx - this.board.x) / this.board.tile);
      const gy = Math.floor((sy - this.board.y) / this.board.tile);
      if (gx < 0 || gy < 0 || gx >= this.board.cols || gy >= this.board.rows) return null;
      return { x: gx, y: gy };
    }

    render(state, time) {
      const ctx = this.ctx;
      const level = state.level;
      const theme = MP.THEMES[level.theme] || MP.THEMES.dawn;

      this._drawBackdrop(ctx, theme, time, state.cheerEnergy);
      this._drawStage(ctx, level, theme, state, time);
      this._drawExitGate(ctx, level, time);
      this._drawSentryCones(ctx, state.sentries, time);
      if (typeof state.lives === 'number') {
        this._drawLivesHUD(ctx, state.lives, state.maxLives || 3);
      }
      if (state.level) {
        this._drawStageHUD(ctx, state);
      }
      this._drawBeamPreview(ctx, state.trace, time, state.strikeActive);
      this._drawNodes(ctx, level, theme, state, time);
      this._drawEmitters(ctx, level, state, time);
      this._drawStalks(ctx, state.stalks, state, time);
      this._drawSentries(ctx, state.sentries, time);
      this._drawPlayer(ctx, state.player, time);

      // Hover ghost stalk when placing
      if (state.mode === 'playing' && state.hoverTile && state.activeTool !== 'select' && state.activeTool !== 'reclaim') {
        this._drawGhostStalk(ctx, state.hoverTile, state.activeTool, state.canPlaceHover, time);
      }

      // Active mallet strike travelling pulses
      if (state.strikeActive && state.trace) {
        this._drawStrikePulses(ctx, state.trace, state.strikeElapsed, time);
      }

      // Sound-wave rings, spark particles, floating yield popups
      this._drawRings(ctx, state.rings);
      this._drawParticles(ctx, state.particles);
      this._drawPopups(ctx, state.popups);
      this._drawAmbientMotes(ctx, theme, time);
    }

    _drawBackdrop(ctx, theme, time, cheerEnergy) {
      const W = this.width;
      const H = this.height;

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, theme.skyTop);
      sky.addColorStop(0.42, theme.skyMid);
      sky.addColorStop(1, theme.skyBot);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Stars on night theme
      if (theme.isNight) {
        for (const s of this.stars) {
          const twinkle = 0.45 + 0.55 * Math.sin(time * 2.1 + s.phase);
          ctx.fillStyle = `rgba(255, 246, 214, ${twinkle * 0.85})`;
          ctx.beginPath();
          ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Volumetric sun/moon glow
      const sx = theme.sunX * W;
      const sy = theme.sunY * H;
      const sunR = Math.max(W, H) * 0.42;
      const sunGrad = ctx.createRadialGradient(sx, sy, 10, sx, sy, sunR);
      sunGrad.addColorStop(0, theme.sunColor);
      sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, W, H);

      // Curved amphitheater stone tiers behind the stage
      const cx = this.board.x + this.board.w / 2;
      const cy = this.board.y + this.board.h * 0.58;
      const baseRx = this.board.w * 0.64;
      const baseRy = this.board.h * 0.72;

      for (let i = 3; i >= 0; i--) {
        const rx = baseRx + i * (this.board.tile * 0.78);
        const ry = baseRy + i * (this.board.tile * 0.58);
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, Math.PI * 0.92, Math.PI * 2.08);
        ctx.lineTo(cx + rx, H);
        ctx.lineTo(cx - rx, H);
        ctx.closePath();
        ctx.fillStyle = theme.tierColors[i];
        ctx.fill();

        // Warm rim highlight on tier lip
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, Math.PI * 1.02, Math.PI * 1.98);
        ctx.strokeStyle = theme.isNight ? 'rgba(200,220,255,0.12)' : 'rgba(255,226,174,0.18)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Subtle curved acoustic aisle seams
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 3;
      for (const a of [1.22, 1.5, 1.78]) {
        const ang = Math.PI * a;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * baseRx * 0.92, cy + Math.sin(ang) * baseRy * 0.92);
        ctx.lineTo(cx + Math.cos(ang) * (baseRx + this.board.tile * 2.6), cy + Math.sin(ang) * (baseRy + this.board.tile * 1.9));
        ctx.stroke();
      }
      ctx.restore();

      // Tiny animated audience silhouettes swaying to the amphitheater vibe
      for (const p of this.audience) {
        const rx = baseRx + p.tier * (this.board.tile * 0.78) + this.board.tile * 0.14;
        const ry = baseRy + p.tier * (this.board.tile * 0.58) + this.board.tile * 0.1;
        const px = cx + Math.cos(p.angle) * rx;
        const py = cy + Math.sin(p.angle) * ry;
        if (py < 24 || py > H - 40) continue;

        const sway = Math.sin(time * 2.0 + p.seed) * 1.6;
        const hop = cheerEnergy > 0.02 ? Math.abs(Math.sin(time * 10 + p.seed)) * 8 * cheerEnergy : 0;
        const scale = (0.78 + p.tier * 0.08) * p.height;

        ctx.fillStyle = theme.isNight ? 'rgba(12,18,30,0.68)' : 'rgba(34,18,12,0.52)';
        // Shoulders
        ctx.beginPath();
        ctx.ellipse(px + sway * 0.4, py - 4 - hop, 7 * scale, 5.5 * scale, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        // Head
        ctx.beginPath();
        ctx.arc(px + sway, py - 11 * scale - hop, 4.2 * scale, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flanking hanging lanterns
      const lanternPositions = [
        { x: this.board.x - 42, y: this.board.y + 42 },
        { x: this.board.x + this.board.w + 42, y: this.board.y + 42 },
        { x: this.board.x - 58, y: this.board.y + this.board.h - 52 },
        { x: this.board.x + this.board.w + 58, y: this.board.y + this.board.h - 52 },
      ];
      for (const lp of lanternPositions) {
        if (lp.x < 12 || lp.x > W - 12) continue;
        const pulse = 0.85 + 0.15 * Math.sin(time * 3.1 + lp.x * 0.05);
        const halo = ctx.createRadialGradient(lp.x, lp.y, 2, lp.x, lp.y, 46 * pulse);
        halo.addColorStop(0, theme.isNight ? 'rgba(255,222,130,0.48)' : 'rgba(255,216,130,0.28)');
        halo.addColorStop(1, 'rgba(255,200,100,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, 46 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // Lantern body
        ctx.fillStyle = theme.lantern;
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3b2415';
        ctx.fillRect(lp.x - 5, lp.y - 8, 10, 3);
      }

      // Lush flanking cypress/olive fronds
      this._drawFernCluster(ctx, this.board.x - 32, this.board.y + this.board.h + 6, -1, theme, time);
      this._drawFernCluster(ctx, this.board.x + this.board.w + 32, this.board.y + this.board.h + 6, 1, theme, time);

      // Diagonal soft sunbeams
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamAlpha = theme.isNight ? 0.035 : 0.065;
      for (let i = 0; i < 3; i++) {
        const bx = W * (0.28 + i * 0.24) + Math.sin(time * 0.3 + i) * 20;
        const grad = ctx.createLinearGradient(bx, 0, bx - 160, H);
        grad.addColorStop(0, theme.isNight ? `rgba(170,210,255,${beamAlpha})` : `rgba(255,232,174,${beamAlpha})`);
        grad.addColorStop(1, 'rgba(255,232,174,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(bx - 40, 0);
        ctx.lineTo(bx + 65, 0);
        ctx.lineTo(bx - 120, H);
        ctx.lineTo(bx - 240, H);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    _drawFernCluster(ctx, x, y, side, theme, time) {
      ctx.save();
      ctx.translate(x, y);
      for (let i = 0; i < 5; i++) {
        const sway = Math.sin(time * 1.3 + i * 0.7) * 0.04;
        const angle = -Math.PI * 0.5 + side * (0.25 + i * 0.19) + sway;
        const len = 34 + (4 - i) * 8;
        ctx.save();
        ctx.rotate(angle);
        ctx.fillStyle = i % 2 === 0 ? theme.foliage : theme.foliageLight;
        ctx.beginPath();
        ctx.ellipse(len * 0.5, 0, len * 0.55, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    _drawStage(ctx, level, theme, state, time) {
      const { x, y, w, h, tile, cols, rows } = this.board;

      // Deep stage shadow onto amphitheater pit
      ctx.save();
      ctx.fillStyle = 'rgba(10, 5, 2, 0.45)';
      roundRect(ctx, x - 12, y + 8, w + 24, h + 18, 22);
      ctx.fill();

      // Thick 2.5D rosewood outer rim
      ctx.fillStyle = theme.tileRim;
      roundRect(ctx, x - 12, y - 4, w + 24, h + 22, 20);
      ctx.fill();

      // Outer inlaid brass frame
      const frameGrad = ctx.createLinearGradient(x, y - 10, x, y + h + 10);
      frameGrad.addColorStop(0, '#f2d084');
      frameGrad.addColorStop(0.5, theme.stageBorder);
      frameGrad.addColorStop(1, '#7a5223');
      ctx.fillStyle = frameGrad;
      roundRect(ctx, x - 10, y - 10, w + 20, h + 20, 18);
      ctx.fill();

      // Dark inner groove
      ctx.fillStyle = '#332014';
      roundRect(ctx, x - 3, y - 3, w + 6, h + 6, 11);
      ctx.fill();

      // Individual marimba-like wooden/stone stage tiles
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const tx = x + gx * tile;
          const ty = y + gy * tile;
          const isAlt = (gx + gy) % 2 === 0;
          const isHover = state.hoverTile && state.hoverTile.x === gx && state.hoverTile.y === gy;
          const isSafe = state.trace && state.trace.safeTiles && state.trace.safeTiles.has(`${gx},${gy}`);
          const flash = state.tileFlashes.get(`${gx},${gy}`) || 0;

          // Tile shadow/edge
          ctx.fillStyle = theme.tileEdge;
          roundRect(ctx, tx + 2, ty + 2, tile - 4, tile - 4, 9);
          ctx.fill();

          // Tile top surface
          ctx.fillStyle = isAlt ? theme.tileA : theme.tileB;
          roundRect(ctx, tx + 2, ty + 1, tile - 4, tile - 7, 8);
          ctx.fill();

          // Subtle tactile grain
          if (this.grainPattern) {
            ctx.fillStyle = this.grainPattern;
            roundRect(ctx, tx + 2, ty + 1, tile - 4, tile - 7, 8);
            ctx.fill();
          }

          // Subtle marimba inlay groove dot
          ctx.fillStyle = 'rgba(92, 60, 32, 0.14)';
          ctx.beginPath();
          ctx.arc(tx + tile * 0.5, ty + tile * 0.48, 2.2, 0, Math.PI * 2);
          ctx.fill();

          // Safe corridor tile highlight & marker (stays visible while player moves)
          if (isSafe) {
            ctx.fillStyle = 'rgba(86, 224, 178, 0.22)';
            roundRect(ctx, tx + 2, ty + 1, tile - 4, tile - 7, 8);
            ctx.fill();

            ctx.strokeStyle = 'rgba(110, 245, 198, 0.62)';
            ctx.lineWidth = 1.6;
            roundRect(ctx, tx + 3.5, ty + 2.5, tile - 7, tile - 10, 7);
            ctx.stroke();

            // Subtle diamond safe-corridor marker
            const cx = tx + tile * 0.5;
            const cy = ty + tile * 0.48;
            ctx.fillStyle = 'rgba(165, 255, 222, 0.55)';
            ctx.beginPath();
            ctx.moveTo(cx, cy - 4);
            ctx.lineTo(cx + 4, cy);
            ctx.lineTo(cx, cy + 4);
            ctx.lineTo(cx - 4, cy);
            ctx.closePath();
            ctx.fill();
          }

          // Flash glow when beam strikes tile
          if (flash > 0.01) {
            ctx.fillStyle = `rgba(255, 234, 170, ${flash * 0.38})`;
            roundRect(ctx, tx + 2, ty + 1, tile - 4, tile - 7, 8);
            ctx.fill();
          }

          // Soft hover highlight
          if (isHover && state.mode === 'playing') {
            ctx.strokeStyle =
              state.activeTool === 'reclaim'
                ? 'rgba(235, 110, 82, 0.85)'
                : state.canPlaceHover === false && state.activeTool !== 'select'
                ? 'rgba(235, 100, 90, 0.72)'
                : 'rgba(255, 224, 130, 0.88)';
            ctx.lineWidth = 2.5;
            roundRect(ctx, tx + 3, ty + 2, tile - 6, tile - 8, 8);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    _drawBeamPreview(ctx, trace, time, strikeActive) {
      if (!trace || !trace.segments.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const alphaMult = strikeActive ? 0.4 : 1.0;

      for (const seg of trace.segments) {
        const p1 = this.tileToScreen(seg.x1, seg.y1);
        const p2 = this.tileToScreen(seg.x2, seg.y2);
        const info = MP.PITCH_INFO[seg.pitch];
        const widthBoost = seg.power > 1 ? (seg.power - 1) * 3.5 : 0;

        // Subtle dark casing so light beams stay razor-sharp on sunlit sandstone tiles
        ctx.strokeStyle = 'rgba(28, 16, 10, 0.34)';
        ctx.globalAlpha = alphaMult;
        ctx.lineWidth = 8.5 + widthBoost * 0.55;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        // Soft wide glow
        ctx.strokeStyle = info.glow;
        ctx.globalAlpha = 0.42 * alphaMult;
        ctx.lineWidth = 15 + widthBoost;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        // Mid vibrant ribbon
        ctx.strokeStyle = info.color;
        ctx.globalAlpha = 0.92 * alphaMult;
        ctx.lineWidth = 5 + widthBoost * 0.45;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        // Crisp flowing animated core dashes
        ctx.strokeStyle = info.soft;
        ctx.globalAlpha = 0.9 * alphaMult;
        ctx.lineWidth = 2 + (seg.power > 1 ? 0.8 : 0);
        ctx.setLineDash([7, 9]);
        ctx.lineDashOffset = -time * (36 + seg.power * 10);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Subtle directional chevron at segment midpoint so route flow is unmistakable
        if (!seg.exited) {
          const mx = (p1.x + p2.x) * 0.5;
          const my = (p1.y + p2.y) * 0.5;
          const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
          const sz = 4.5 + (seg.power > 1 ? 1 : 0);
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.fillStyle = info.soft;
          ctx.globalAlpha = 0.85 * alphaMult;
          ctx.beginPath();
          ctx.moveTo(sz, 0);
          ctx.lineTo(-sz * 0.6, -sz * 0.65);
          ctx.lineTo(-sz * 0.6, sz * 0.65);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // Highlight prism & mirror redirection junctions so it's easy to see how each prism affects the route
      if (trace.events) {
        for (const ev of trace.events) {
          if (ev.type === 'prism' || ev.type === 'mirror' || ev.type === 'splitter') {
            const ep = this.tileToScreen(ev.x, ev.y);
            const info = MP.PITCH_INFO[ev.pitch];
            ctx.save();
            ctx.globalAlpha = 0.9 * alphaMult;
            ctx.strokeStyle = info.color;
            ctx.lineWidth = ev.type === 'prism' ? 2.8 : 2;
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, this.board.tile * 0.28, 0, Math.PI * 2);
            ctx.stroke();
            if (ev.type === 'prism') {
              ctx.fillStyle = info.soft;
              ctx.beginPath();
              ctx.arc(ep.x, ep.y, 4, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        }
      }

      ctx.restore();
    }

    _drawStrikePulses(ctx, trace, elapsed, time) {
      ctx.save();
      ctx.lineCap = 'round';

      for (const seg of trace.segments) {
        if (elapsed < seg.startTime) continue;
        const p1 = this.tileToScreen(seg.x1, seg.y1);
        const p2 = this.tileToScreen(seg.x2, seg.y2);
        const dur = Math.max(0.01, seg.endTime - seg.startTime);
        const t = Math.min(1, (elapsed - seg.startTime) / dur);
        const info = MP.PITCH_INFO[seg.pitch];
        const boost = seg.power > 1 ? (seg.power - 1) * 4 : 0;

        const hx = p1.x + (p2.x - p1.x) * t;
        const hy = p1.y + (p2.y - p1.y) * t;

        // Blazing lit trail behind mallet pulse
        ctx.globalCompositeOperation = 'screen';
        ctx.strokeStyle = info.color;
        ctx.lineWidth = 10 + boost;
        ctx.globalAlpha = Math.max(0, 0.72 - (elapsed - seg.endTime) * 0.9);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(hx, hy);
        ctx.stroke();

        ctx.strokeStyle = '#fffdf2';
        ctx.lineWidth = 3.5 + boost * 0.25;
        ctx.globalAlpha = Math.max(0, 0.95 - (elapsed - seg.endTime) * 1.1);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(hx, hy);
        ctx.stroke();

        // Moving luminous mallet head spark!
        if (t < 1 && !seg.exited) {
          const orbR = 8 + seg.power * 2 + Math.sin(time * 24) * 1;
          const grad = ctx.createRadialGradient(hx, hy, 1, hx, hy, orbR * 2.1);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.35, info.soft);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(hx, hy, orbR * 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    _drawNodes(ctx, level, theme, state, time) {
      const tile = this.board.tile;
      const hitMap = state.trace ? state.trace.hitNodes : null;

      for (const node of level.nodes) {
        const pos = this.tileToScreen(node.x, node.y);
        const key = `${node.x},${node.y}`;
        const hitInfo = hitMap ? hitMap.get(key) : null;
        const bounce = state.nodeBounce.get(key) || 0;
        const scale = 1 + Math.sin(bounce * Math.PI) * 0.16;

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.scale(scale, scale);

        // Visible highlight for the currently selected prism stalk
        if (s.type === 'prism' && state.selectedPrism === s) {
          const pulse = (Math.sin(time * 5) + 1) / 2;
          ctx.fillStyle = `rgba(124, 247, 255, ${0.14 + pulse * 0.08})`;
          ctx.beginPath();
          ctx.arc(0, 0, tile * 0.42, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(124, 247, 255, ${0.75 + pulse * 0.25})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, tile * (0.4 + pulse * 0.05), 0, Math.PI * 2);
          ctx.stroke();
        }

        // Active preview halo if beam currently strikes this node
        if (hitInfo && node.type !== 'pillar') {
          const haloCol = hitInfo.matched ? 'rgba(255, 226, 124, 0.55)' : 'rgba(255, 255, 255, 0.25)';
          const pulse = 0.92 + 0.08 * Math.sin(time * 4.5 + node.x + node.y);
          ctx.strokeStyle = haloCol;
          ctx.lineWidth = hitInfo.matched ? 3 : 2;
          ctx.beginPath();
          ctx.arc(0, 0, tile * 0.42 * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (node.type === 'reed') {
          this._drawReedNode(ctx, tile, time, node, !!hitInfo);
        } else if (node.type === 'chime') {
          this._drawChimeNode(ctx, tile, time, node, !!hitInfo);
        } else if (node.type === 'crystal') {
          this._drawCrystalNode(ctx, tile, time, node, !!hitInfo);
        } else if (node.type === 'bell') {
          this._drawBellNode(ctx, tile, time, node, !!hitInfo);
        } else if (node.type === 'pillar') {
          this._drawPillarNode(ctx, tile, theme);
        } else if (node.type === 'hazard') {
          this._drawHazardNode(ctx, tile, time);
        } else if (node.type === 'unstable') {
          this._drawUnstableNode(ctx, tile, time, node);
        } else if (node.type === 'dampener') {
          this._drawDampenerNode(ctx, tile, time, node);
        }

        ctx.restore();
      }
    }

    _drawReedNode(ctx, tile, time, node, active) {
      const r = tile * 0.34;
      // Basin shadow
      ctx.fillStyle = 'rgba(40, 28, 16, 0.25)';
      ctx.beginPath();
      ctx.ellipse(0, 5, r * 1.02, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stone basin + sage water
      ctx.fillStyle = '#6f8564';
      ctx.beginPath();
      ctx.arc(0, 1, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = active ? '#73c7a2' : '#4a8d74';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.fill();

      // Low-pitch affinity ring (amber)
      ctx.strokeStyle = '#e87747';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx.stroke();

      // Swaying bamboo reed stalks
      const sway = Math.sin(time * 2.2 + node.x * 1.7) * 2.2;
      const reeds = [
        { x: -6, h: 17 },
        { x: 0, h: 22 },
        { x: 6, h: 15 },
      ];
      ctx.lineCap = 'round';
      for (const rd of reeds) {
        ctx.strokeStyle = active ? '#b9f09e' : '#8ed07c';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(rd.x, 7);
        ctx.quadraticCurveTo(rd.x + sway * 0.5, 0, rd.x + sway, 7 - rd.h);
        ctx.stroke();
        // Node ring on bamboo
        ctx.strokeStyle = '#3f6e3a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rd.x - 2 + sway * 0.4, 0);
        ctx.lineTo(rd.x + 2 + sway * 0.4, 0);
        ctx.stroke();
      }
    }

    _drawChimeNode(ctx, tile, time, node, active) {
      const s = tile * 0.36;
      // Shadow
      ctx.fillStyle = 'rgba(40, 22, 10, 0.28)';
      roundRect(ctx, -s + 1, -s * 0.68 + 5, s * 2, s * 1.45, 7);
      ctx.fill();

      // Brass resonator rack with Mid-pitch teal rim
      ctx.fillStyle = '#472818';
      ctx.strokeStyle = '#43c5b2';
      ctx.lineWidth = 2.4;
      roundRect(ctx, -s, -s * 0.72, s * 2, s * 1.44, 8);
      ctx.fill();
      ctx.stroke();

      // Three graduated rosewood marimba bars!
      const barColors = active ? ['#f4bc68', '#ffd985', '#f4bc68'] : ['#c67942', '#d98f52', '#b56a36'];
      const widths = [s * 0.42, s * 0.42, s * 0.42];
      const heights = [s * 1.15, s * 0.96, s * 0.78];
      for (let i = 0; i < 3; i++) {
        const bx = (i - 1) * (s * 0.56);
        const shimmer = active ? Math.sin(time * 8 + i) * 1.2 : 0;
        ctx.fillStyle = barColors[i];
        roundRect(ctx, bx - widths[i] / 2, -heights[i] / 2 + shimmer * 0.4, widths[i], heights[i], 3.5);
        ctx.fill();
        // Brass peg dot
        ctx.fillStyle = '#fff0c4';
        ctx.beginPath();
        ctx.arc(bx, -heights[i] * 0.28, 1.5, 0, Math.PI * 2);
        ctx.arc(bx, heights[i] * 0.28, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawCrystalNode(ctx, tile, time, node, active) {
      const r = tile * 0.34;
      const bob = Math.sin(time * 2.8 + node.y) * 2.5;

      // Concentric pool ring (High pitch periwinkle)
      ctx.fillStyle = 'rgba(32, 44, 72, 0.4)';
      ctx.beginPath();
      ctx.arc(0, 2, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6f9cf7';
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(0, 1, r * 0.9, 0, Math.PI * 2);
      ctx.stroke();

      // Glowing floating diamond crystal
      ctx.save();
      ctx.translate(0, -2 + bob);
      const cw = r * 0.62;
      const ch = r * 0.88;
      const cg = ctx.createLinearGradient(-cw, -ch, cw, ch);
      cg.addColorStop(0, active ? '#eef5ff' : '#c8dcff');
      cg.addColorStop(0.5, active ? '#73a8ff' : '#5886df');
      cg.addColorStop(1, '#3154a6');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(0, -ch);
      ctx.lineTo(cw, 0);
      ctx.lineTo(0, ch * 0.85);
      ctx.lineTo(-cw, 0);
      ctx.closePath();
      ctx.fill();

      // Specular facet highlight
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, -ch);
      ctx.lineTo(cw * 0.15, 0);
      ctx.lineTo(-cw * 0.68, -ch * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawBellNode(ctx, tile, time, node, active) {
      const r = tile * 0.37;
      const hasReq = node.reqPitch !== null && node.reqPitch !== undefined;
      const rimColor = hasReq ? MP.PITCH_INFO[node.reqPitch].color : '#ffe082';

      // Soft pulsing outer halo
      const pulse = 0.92 + 0.08 * Math.sin(time * 3.5);
      ctx.fillStyle = active ? 'rgba(255, 224, 128, 0.34)' : 'rgba(255, 210, 100, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.18 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Shadow
      ctx.fillStyle = 'rgba(30, 16, 8, 0.32)';
      ctx.beginPath();
      ctx.arc(0, 5, r * 0.96, 0, Math.PI * 2);
      ctx.fill();

      // Outer pitch-keyed ring
      ctx.fillStyle = rimColor;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Polished brass gong dish
      const bg = ctx.createRadialGradient(-r * 0.25, -r * 0.28, 2, 0, 0, r * 0.85);
      bg.addColorStop(0, '#fff5cc');
      bg.addColorStop(0.5, active ? '#ffd45e' : '#e0a93e');
      bg.addColorStop(1, '#8c5a18');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      ctx.fill();

      // Center gong boss
      ctx.fillStyle = '#fff0bc';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();

      // Subtle requirement pip dot below bell if specific pitch required
      if (hasReq) {
        const lbl = MP.PITCH_INFO[node.reqPitch].name;
        ctx.fillStyle = '#24140a';
        roundRect(ctx, -17, r * 0.62, 34, 13, 6);
        ctx.fill();
        ctx.fillStyle = MP.PITCH_INFO[node.reqPitch].soft;
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, 0, r * 0.62 + 6.5);
      }
    }

    _drawPillarNode(ctx, tile, theme) {
      const s = tile * 0.36;
      // Diagonal shadow
      ctx.fillStyle = 'rgba(20, 12, 8, 0.34)';
      ctx.beginPath();
      ctx.ellipse(-4, 9, s * 1.05, s * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();

      // Column base
      ctx.fillStyle = theme.isNight ? '#445269' : '#9c8669';
      roundRect(ctx, -s, -s * 0.72, s * 2, s * 1.55, 10);
      ctx.fill();

      // Raised cap
      ctx.fillStyle = theme.isNight ? '#70829e' : '#dfd0b8';
      roundRect(ctx, -s * 0.9, -s * 0.92, s * 1.8, s * 1.48, 9);
      ctx.fill();

      // Carved rosette inlay
      ctx.strokeStyle = theme.isNight ? 'rgba(255,255,255,0.22)' : 'rgba(110,82,52,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -s * 0.18, s * 0.45, 0, Math.PI * 2);
      ctx.stroke();

      // Clear WALL label
      ctx.fillStyle = 'rgba(28, 16, 10, 0.78)';
      roundRect(ctx, -16, s * 0.25, 32, 12, 5);
      ctx.fill();
      ctx.fillStyle = '#efe2c8';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WALL', 0, s * 0.25 + 6);
    }

    _drawDampenerNode(ctx, tile, time, node) {
      const r = tile * 0.34;
      const active = !!node.dampenerActive;
      const pulse = 0.5 + 0.5 * Math.sin(time * (active ? 8 : 3));

      ctx.save();
      if (active) {
        // Sound-absorbing active field
        ctx.fillStyle = `rgba(116, 78, 196, ${0.42 + pulse * 0.2})`;
        ctx.strokeStyle = `rgba(196, 168, 255, ${0.78 + pulse * 0.22})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.95 + pulse * 0.08), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner concentric baffle rings
        ctx.strokeStyle = 'rgba(230, 218, 255, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-r * 0.38, 0);
        ctx.lineTo(r * 0.38, 0);
        ctx.stroke();

        ctx.fillStyle = 'rgba(34, 18, 66, 0.9)';
        roundRect(ctx, -18, r * 0.48, 36, 13, 5);
        ctx.fill();
        ctx.fillStyle = '#e5d4ff';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('DAMP', 0, r * 0.48 + 6.5);
      } else {
        // Inactive open ring (beam passes through)
        ctx.strokeStyle = `rgba(170, 150, 220, ${0.35 + pulse * 0.2})`;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(28, 20, 44, 0.72)';
        roundRect(ctx, -18, r * 0.48, 36, 13, 5);
        ctx.fill();
        ctx.fillStyle = '#bfaee0';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OPEN', 0, r * 0.48 + 6.5);
      }
      ctx.restore();
    }

    _drawUnstableNode(ctx, tile, time, node) {
      const s = tile * 0.36;
      const state = node.crumbleState || 'solid';

      ctx.save();
      if (state === 'crumbled') {
        // Dark broken pit
        ctx.fillStyle = '#1b110d';
        ctx.strokeStyle = '#6b4735';
        ctx.lineWidth = 2;
        roundRect(ctx, -s, -s, s * 2, s * 2, 7);
        ctx.fill();
        ctx.stroke();

        // Jagged rim cracks
        ctx.fillStyle = '#4a3023';
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.3);
        ctx.lineTo(-s * 0.55, -s * 0.15);
        ctx.lineTo(-s * 0.75, s * 0.3);
        ctx.lineTo(-s, s * 0.45);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(20, 12, 9, 0.9)';
        roundRect(ctx, -14, s * 0.45, 28, 12, 5);
        ctx.fill();
        ctx.fillStyle = '#c89e82';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('PIT', 0, s * 0.45 + 6);
        ctx.restore();
        return;
      }

      const isShaking = state === 'shaking';
      const frac = isShaking ? Math.max(0, Math.min(1, node.crumbleTimer / 2.0)) : 1;
      const urgency = isShaking ? 1 - frac : 0; // 0 = just stepped, 1 = about to crumble

      if (isShaking) {
        const amp = 1.2 + urgency * 3.0;
        const speed = 28 + urgency * 36;
        ctx.translate(amp * Math.sin(time * speed), amp * 0.6 * Math.cos(time * (speed * 0.9)));
      }

      // Stage-based palette: solid -> amber -> orange -> urgent crimson
      let fillCol = '#9c7d5e';
      let strokeCol = '#d8b684';
      let ringCol = '#ffd36e';
      if (isShaking) {
        if (frac > 0.5) {
          fillCol = '#b57b30';
          strokeCol = '#ffd36e';
          ringCol = '#ffe599';
        } else if (frac > 0.25) {
          fillCol = '#b84f1f';
          strokeCol = '#ff9843';
          ringCol = '#ffbe7b';
        } else {
          fillCol = '#8a1f18';
          strokeCol = '#ff4b3a';
          ringCol = '#ff7b6b';
        }
      }

      // Outer warning halo as deadline gets close
      if (isShaking) {
        const pulse = 0.5 + 0.5 * Math.sin(time * (10 + urgency * 18));
        ctx.strokeStyle = frac <= 0.25
          ? `rgba(255, 75, 58, ${0.45 + pulse * 0.5})`
          : `rgba(255, 190, 100, ${0.25 + pulse * 0.35})`;
        ctx.lineWidth = frac <= 0.25 ? 4 : 2.5;
        roundRect(ctx, -s - 3, -s - 3, (s + 3) * 2, (s + 3) * 2, 9);
        ctx.stroke();
      }

      // Cracked stone slab
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = isShaking ? 2.6 : 1.8;
      roundRect(ctx, -s, -s, s * 2, s * 2, 7);
      ctx.fill();
      ctx.stroke();

      // Crack lines widen as deadline approaches
      ctx.strokeStyle = isShaking ? (frac <= 0.25 ? '#ffe0db' : '#ffd2a8') : '#4a3221';
      ctx.lineWidth = 1.4 + urgency * 1.6;
      ctx.beginPath();
      ctx.moveTo(-s * 0.65, -s * 0.45);
      ctx.lineTo(-s * 0.1, -s * 0.05);
      ctx.lineTo(s * 0.5, -s * 0.3);
      ctx.moveTo(-s * 0.1, -s * 0.05);
      ctx.lineTo(s * 0.18, s * 0.48);
      if (isShaking && frac <= 0.55) {
        ctx.moveTo(-s * 0.55, s * 0.35);
        ctx.lineTo(-s * 0.1, -s * 0.05);
        ctx.moveTo(s * 0.12, -s * 0.52);
        ctx.lineTo(s * 0.55, s * 0.22);
      }
      ctx.stroke();

      if (isShaking) {
        // Track background + depleting countdown arc
        ctx.strokeStyle = 'rgba(20, 10, 8, 0.55)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.56, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.56, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();

        // High-contrast countdown pill
        ctx.fillStyle = 'rgba(22, 10, 8, 0.88)';
        roundRect(ctx, -18, s * 0.38, 36, 15, 6);
        ctx.fill();
        ctx.fillStyle = frac <= 0.25 ? '#ff9d92' : '#fff3e6';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${node.crumbleTimer.toFixed(1)}s`, 0, s * 0.38 + 7.5);
      } else {
        ctx.fillStyle = 'rgba(42, 24, 14, 0.85)';
        roundRect(ctx, -18, s * 0.45, 36, 12, 5);
        ctx.fill();
        ctx.fillStyle = '#ffe0a8';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('CRACK', 0, s * 0.45 + 6);
      }

      ctx.restore();
    }

    _drawHazardNode(ctx, tile, time) {
      const s = tile * 0.34;
      const pulse = 0.65 + 0.35 * Math.sin(time * 4.2);

      // Dark recessed trap grate
      ctx.fillStyle = '#3b1512';
      ctx.strokeStyle = `rgba(242, 92, 68, ${pulse})`;
      ctx.lineWidth = 2.2;
      roundRect(ctx, -s, -s, s * 2, s * 2, 7);
      ctx.fill();
      ctx.stroke();

      // Acoustic spikes
      ctx.fillStyle = '#e85d44';
      const offsets = [-s * 0.45, 0, s * 0.45];
      for (const ox of offsets) {
        for (const oy of offsets) {
          ctx.beginPath();
          ctx.moveTo(ox, oy - 4.5);
          ctx.lineTo(ox + 4, oy + 3.5);
          ctx.lineTo(ox - 4, oy + 3.5);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Clear TRAP label
      ctx.fillStyle = 'rgba(42, 12, 10, 0.9)';
      roundRect(ctx, -16, s * 0.45, 32, 12, 5);
      ctx.fill();
      ctx.fillStyle = '#ffb4a2';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TRAP', 0, s * 0.45 + 6);
    }

    _drawEmitters(ctx, level, state, time) {
      const tile = this.board.tile;
      for (const em of level.emitters) {
        const pos = this.tileToScreen(em.x, em.y);
        const info = MP.PITCH_INFO[em.pitch];
        const pulse = 0.92 + 0.08 * Math.sin(time * 4);

        ctx.save();
        ctx.translate(pos.x, pos.y);

        // Glowing pitch aura
        const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, tile * 0.56 * pulse);
        aura.addColorStop(0, info.glow);
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, tile * 0.56 * pulse, 0, Math.PI * 2);
        ctx.fill();

        // Ornate turret base
        ctx.fillStyle = '#382214';
        ctx.beginPath();
        ctx.arc(0, 2, tile * 0.36, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#c8923d';
        ctx.strokeStyle = '#ffe59c';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, tile * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Rotate barrel toward dir (0=E, 1=S, 2=W, 3=N)
        ctx.rotate((em.dir * Math.PI) / 2);
        ctx.fillStyle = '#5c341d';
        ctx.strokeStyle = '#ffe18e';
        ctx.lineWidth = 2;
        roundRect(ctx, 2, -9, tile * 0.34, 18, 5);
        ctx.fill();
        ctx.stroke();

        // Glowing pitch lens jewel
        ctx.fillStyle = info.color;
        ctx.beginPath();
        ctx.arc(0, 0, tile * 0.17, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(-3, -3, tile * 0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.restore();

        // Tiny crisp label beneath emitter
        ctx.save();
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#24140a';
        roundRect(ctx, pos.x - 19, pos.y + tile * 0.31, 38, 13, 6);
        ctx.fill();
        ctx.fillStyle = info.soft;
        ctx.fillText(info.name, pos.x, pos.y + tile * 0.31 + 9.5);
        ctx.restore();
      }
    }

    _drawStalks(ctx, stalks, state, time) {
      const tile = this.board.tile;
      for (const s of stalks) {
        const pos = this.tileToScreen(s.x, s.y);
        const key = `${s.x},${s.y}`;
        const bounce = state.stalkBounce.get(key) || 0;
        const scale = 1 + Math.sin(bounce * Math.PI) * 0.18;

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.scale(scale, scale);

        // Visible highlight for the currently selected prism stalk
        if (s.type === 'prism' && state.selectedPrism === s) {
          const pulse = (Math.sin(time * 5) + 1) / 2;
          ctx.fillStyle = `rgba(124, 247, 255, ${0.14 + pulse * 0.08})`;
          ctx.beginPath();
          ctx.arc(0, 0, tile * 0.42, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(124, 247, 255, ${0.75 + pulse * 0.25})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, tile * (0.4 + pulse * 0.05), 0, Math.PI * 2);
          ctx.stroke();
        }

        // Diegetic onboarding pulse ring on Stage 1's starter mirror!
        if (state.mode === 'playing' && s.hintPulse && !state.hasRotatedAny) {
          const p = (Math.sin(time * 4.5) + 1) / 2;
          ctx.strokeStyle = `rgba(255, 228, 128, ${0.45 + p * 0.5})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, tile * (0.4 + p * 0.12), 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(34, 20, 12, 0.92)';
          roundRect(ctx, -38, -tile * 0.72, 76, 20, 10);
          ctx.fill();
          ctx.strokeStyle = '#ffe082';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = '#fff5cf';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Click to turn ⟳', 0, -tile * 0.72 + 10);
        }

        // Brass socket base + shadow
        ctx.fillStyle = 'rgba(28, 16, 8, 0.3)';
        ctx.beginPath();
        ctx.ellipse(0, 5, tile * 0.25, tile * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#4e3320';
        ctx.strokeStyle = '#d9a441';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 1, tile * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        this._drawStalkGlyph(ctx, s.type, s.rot, tile, time, 1);
        ctx.restore();
      }
    }

    _drawGhostStalk(ctx, hoverTile, tool, canPlace, time) {
      const pos = this.tileToScreen(hoverTile.x, hoverTile.y);
      const spec = MP.TOOLS[tool];
      if (!spec || !spec.stalkType) return;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.globalAlpha = canPlace ? 0.68 : 0.32;
      this._drawStalkGlyph(ctx, spec.stalkType, 0, this.board.tile, time, 1);
      ctx.restore();
    }

    _drawStalkGlyph(ctx, type, rot, tile, time) {
      const r = tile * 0.3;
      if (type === 'mirror') {
        // '/' is -45deg, '\' is +45deg
        const angle = (rot & 1) === 0 ? -Math.PI / 4 : Math.PI / 4;
        ctx.save();
        ctx.rotate(angle);
        // Wooden brass housing bar
        ctx.fillStyle = '#6b4226';
        roundRect(ctx, -r * 1.05, -5.5, r * 2.1, 11, 5);
        ctx.fill();
        // Reflective golden-crystal blade
        const mg = ctx.createLinearGradient(-r, -4, r, 4);
        mg.addColorStop(0, '#fff7dc');
        mg.addColorStop(0.5, '#ffe08a');
        mg.addColorStop(1, '#c9933f');
        ctx.fillStyle = mg;
        roundRect(ctx, -r * 0.96, -3, r * 1.92, 6, 3);
        ctx.fill();
        ctx.restore();
      } else if (type === 'prism') {
        const angle = (rot & 1) === 0 ? -Math.PI / 4 : Math.PI / 4;
        ctx.save();
        ctx.rotate(angle);
        // Iridescent rainbow-edged pitch shifter prism!
        const pg = ctx.createLinearGradient(-r, 0, r, 0);
        pg.addColorStop(0, '#e87747');
        pg.addColorStop(0.5, '#43c5b2');
        pg.addColorStop(1, '#6f9cf7');
        ctx.fillStyle = pg;
        roundRect(ctx, -r * 1.08, -7, r * 2.16, 14, 7);
        ctx.fill();
        ctx.strokeStyle = '#fff9e6';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Central bright facet line
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.82;
        roundRect(ctx, -r * 0.82, -2, r * 1.64, 4, 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.restore();

        // Tiny orientation & pitch badge ("╱" or "╲")
        ctx.fillStyle = '#201410';
        ctx.beginPath();
        ctx.arc(r * 0.56, -r * 0.56, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7cf7ff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = '#bfe0ff';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((rot & 1) === 0 ? '╱' : '╲', r * 0.56, -r * 0.56);
      } else if (type === 'splitter') {
        const sr = rot % 3;
        // Visualize crystal arms clearly!
        ctx.strokeStyle = '#58e2ce';
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        const armAngles =
          sr === 0
            ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] // omnidirectional T-cross visual
            : sr === 1
            ? [0, Math.PI / 2, Math.PI] // straight + right fork
            : [0, -Math.PI / 2, Math.PI]; // straight + left fork

        // Draw clear subtle arm stubs
        for (const a of armAngles) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78);
          ctx.stroke();
        }

        // Core faceted crystal diamond
        const bob = Math.sin(time * 4) * 1;
        ctx.fillStyle = '#aef7eb';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -10 + bob);
        ctx.lineTo(10, 0 + bob);
        ctx.lineTo(0, 10 + bob);
        ctx.lineTo(-10, 0 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Mode indicator letter
        ctx.fillStyle = '#18332f';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sr === 0 ? 'T' : sr === 1 ? 'R' : 'L', 0, bob + 0.5);
      } else if (type === 'amp') {
        const pulse = 0.92 + 0.08 * Math.sin(time * 5);
        // Double golden resonator arch halo
        ctx.strokeStyle = '#ffd272';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.92 * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#fff5cf';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#2c190c';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe38c';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('2×', 0, 0.5);
      }
    }

    _drawRings(ctx, rings) {
      ctx.save();
      for (const ring of rings) {
        const t = ring.age / ring.life;
        if (t >= 1) continue;
        const r = ring.r0 + (ring.r1 - ring.r0) * (1 - Math.pow(1 - t, 3));
        ctx.strokeStyle = ring.color;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.lineWidth = Math.max(1, (1 - t) * 4.5);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawParticles(ctx, particles) {
      ctx.save();
      for (const p of particles) {
        const alpha = Math.max(0, 1 - p.age / p.life);
        ctx.globalAlpha = alpha;
        if (p.glyph) {
          ctx.fillStyle = p.color;
          ctx.font = `bold ${p.size}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.glyph, p.x, p.y);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.5 + alpha * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    _drawPopups(ctx, popups) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const pop of popups) {
        const t = pop.age / pop.life;
        if (t >= 1) continue;
        const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
        ctx.globalAlpha = alpha;
        ctx.font = `800 ${pop.size || 13}px system-ui, sans-serif`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(26, 14, 6, 0.9)';
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.restore();
    }

    _drawExitGate(ctx, level, time) {
      if (!level.exit) return;
      const pos = this.tileToScreen(level.exit.x, level.exit.y);
      const r = this.board.tile * 0.38;
      const pulse = 0.9 + 0.1 * Math.sin(time * 3.8);

      ctx.save();
      ctx.translate(pos.x, pos.y);

      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 1.45 * pulse);
      glow.addColorStop(0, 'rgba(98, 232, 198, 0.55)');
      glow.addColorStop(1, 'rgba(98, 232, 198, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.45 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1f4e45';
      ctx.strokeStyle = '#7ef2d4';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e8fff9';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('EXIT', 0, 0.5);
      ctx.restore();
    }

    _drawSentryCones(ctx, sentries, time) {
      if (!sentries || !sentries.length) return;
      const tile = this.board.tile;

      ctx.save();
      // Draw readable patrol routes first
      for (const s of sentries) {
        const wps = s.waypoints;
        if (!wps || wps.length < 2) continue;
        ctx.strokeStyle = 'rgba(255, 130, 96, 0.34)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        wps.forEach((wp, i) => {
          const wx = this.board.x + (wp.x + 0.5) * tile;
          const wy = this.board.y + (wp.y + 0.5) * tile;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        });
        if (wps.length > 2) ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(255, 150, 118, 0.5)';
        for (const wp of wps) {
          const wx = this.board.x + (wp.x + 0.5) * tile;
          const wy = this.board.y + (wp.y + 0.5) * tile;
          ctx.beginPath();
          ctx.arc(wx, wy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const s of sentries) {
        const px = this.board.x + (s.x + 0.5) * tile;
        const py = this.board.y + (s.y + 0.5) * tile;
        const rangePx = s.visionRange * tile;
        const halfAngle = 0.48; // ~55 deg total cone

        const isDistracted = s.distractedTimer > 0;
        const grad = ctx.createRadialGradient(px, py, 6, px, py, rangePx);
        if (isDistracted) {
          grad.addColorStop(0, 'rgba(110, 175, 255, 0.25)');
          grad.addColorStop(1, 'rgba(110, 175, 255, 0.02)');
        } else {
          const pulse = 0.34 + 0.06 * Math.sin(time * 5);
          grad.addColorStop(0, `rgba(235, 86, 62, ${pulse})`);
          grad.addColorStop(1, 'rgba(235, 86, 62, 0.03)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.arc(px, py, rangePx, s.angle - halfAngle, s.angle + halfAngle);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = isDistracted ? 'rgba(140, 195, 255, 0.4)' : 'rgba(255, 118, 92, 0.48)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawStageHUD(ctx, state) {
      const level = state.level;
      const title = level.shortTitle || level.title || 'Chamber';
      const goal = (level.goals && level.goals[0]) ? level.goals[0].label : 'Reach Exit';
      const secs = Math.floor(state.stageTime || 0);
      const mins = Math.floor(secs / 60);
      const timeStr = `${mins}:${String(secs % 60).padStart(2, '0')}`;
      const moves = state.moveCount || 0;
      const safeBeam = !!(state.trace && state.trace.segments && state.trace.segments.length > 0);

      const dampeners = (state.nodes || []).filter((n) => n.type === 'dampener');
      const activeDamps = dampeners.filter((n) => n.dampenerActive).length;
      const hasDamps = dampeners.length > 0;

      const x = this.board.x + 88;
      const y = Math.max(8, this.board.y - 30);
      const w = Math.min(this.board.w - 92, 620);
      if (w < 220) return;

      ctx.save();
      ctx.fillStyle = 'rgba(20, 12, 9, 0.88)';
      ctx.strokeStyle = 'rgba(217, 164, 65, 0.72)';
      ctx.lineWidth = 1.4;
      roundRect(ctx, x, y, w, 22, 8);
      ctx.fill();
      ctx.stroke();

      // Left: Stage + Objective
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe2a8';
      ctx.fillText(`${title}  ·  ${goal}`, x + 10, y + 11.5);

      // Right: Time | Moves | Safe Beam | Dampener status
      let cursorX = x + w - 10;
      ctx.textAlign = 'right';

      if (hasDamps) {
        const dampVal = activeDamps > 0 ? `${activeDamps}/${dampeners.length}` : 'OPEN';
        ctx.font = 'bold 10.5px system-ui, sans-serif';
        ctx.fillStyle = activeDamps > 0 ? '#c9a8ff' : '#7ae0c8';
        ctx.fillText(dampVal, cursorX, y + 11.5);
        cursorX -= ctx.measureText(dampVal).width + 4;

        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillStyle = '#d8cbb8';
        ctx.fillText('DAMP ', cursorX, y + 11.5);
        cursorX -= ctx.measureText('DAMP ').width + 10;
      }

      const beamVal = safeBeam ? 'ON' : 'OFF';
      ctx.font = 'bold 10.5px system-ui, sans-serif';
      ctx.fillStyle = safeBeam ? '#5ce6a0' : '#ff8c75';
      ctx.fillText(beamVal, cursorX, y + 11.5);
      cursorX -= ctx.measureText(beamVal).width + 4;

      ctx.font = '600 10px system-ui, sans-serif';
      ctx.fillStyle = '#d8cbb8';
      const coreStats = `TIME ${timeStr}   MOVES ${moves}   BEAM `;
      ctx.fillText(coreStats, cursorX, y + 11.5);

      ctx.restore();
    }

    _drawLivesHUD(ctx, lives, maxLives) {
      const x = this.board.x + 8;
      const y = Math.max(8, this.board.y - 30);
      const w = 22 + maxLives * 18;
      ctx.save();
      ctx.fillStyle = 'rgba(24, 14, 10, 0.82)';
      ctx.strokeStyle = 'rgba(217, 164, 65, 0.7)';
      ctx.lineWidth = 1.4;
      roundRect(ctx, x, y, w, 22, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < maxLives; i++) {
        ctx.fillStyle = i < lives ? '#ff5c5c' : 'rgba(255, 255, 255, 0.22)';
        ctx.fillText('♥', x + 18 + i * 18, y + 11.5);
      }
      ctx.restore();
    }

    _drawSentries(ctx, sentries, time) {
      if (!sentries || !sentries.length) return;
      const tile = this.board.tile;
      const r = tile * 0.28;

      for (const s of sentries) {
        const px = this.board.x + (s.x + 0.5) * tile;
        const py = this.board.y + (s.y + 0.5) * tile;
        const bob = Math.sin(time * 6 + s.x) * 1.4;
        const isDistracted = s.distractedTimer > 0;

        ctx.save();
        ctx.translate(px, py + bob);

        // Shadow
        ctx.fillStyle = 'rgba(20, 10, 6, 0.35)';
        ctx.beginPath();
        ctx.ellipse(0, 6 - bob, r * 0.95, r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();

        // Armored warden body
        ctx.fillStyle = isDistracted ? '#4f6d94' : '#8c3123';
        ctx.strokeStyle = isDistracted ? '#b6d6ff' : '#ffb085';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Facing eye visor
        const ex = Math.cos(s.angle) * r * 0.52;
        const ey = Math.sin(s.angle) * r * 0.52;
        ctx.fillStyle = isDistracted ? '#a8d1ff' : '#ffe38a';
        ctx.beginPath();
        ctx.arc(ex, ey, r * 0.28, 0, Math.PI * 2);
        ctx.fill();

        if (isDistracted) {
          ctx.fillStyle = '#d4e8ff';
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('♪?', 0, -r - 6);
        }

        // Clear SENTRY label
        ctx.fillStyle = 'rgba(30, 12, 10, 0.85)';
        roundRect(ctx, -20, r + 3, 40, 12, 5);
        ctx.fill();
        ctx.fillStyle = isDistracted ? '#a8d1ff' : '#ffb085';
        ctx.font = 'bold 8px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('SENTRY', 0, r + 9);

        ctx.restore();
      }
    }

    _drawPlayer(ctx, player, time) {
      if (!player) return;
      const tile = this.board.tile;
      const px = this.board.x + (player.vx + 0.5) * tile;
      const py = this.board.y + (player.vy + 0.5) * tile;
      const r = tile * 0.27;
      const bob = Math.sin(time * 5.2) * 1.5;

      ctx.save();
      ctx.translate(px, py + bob);

      // Soft player aura
      const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 1.6);
      aura.addColorStop(0, 'rgba(255, 228, 138, 0.42)');
      aura.addColorStop(1, 'rgba(255, 228, 138, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
      ctx.fill();

      // Shadow
      ctx.fillStyle = 'rgba(20, 10, 6, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 6 - bob, r * 0.9, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Scout cloak & brass mallet cap
      ctx.fillStyle = '#338f82';
      ctx.strokeStyle = '#fff3c4';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffe18e';
      ctx.beginPath();
      ctx.arc(0, -1, r * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Clear YOU label
      ctx.fillStyle = 'rgba(18, 42, 38, 0.9)';
      roundRect(ctx, -14, r + 3, 28, 12, 5);
      ctx.fill();
      ctx.fillStyle = '#a8f5e5';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('YOU', 0, r + 9);

      ctx.restore();
    }

    _drawAmbientMotes(ctx, theme, time) {
      ctx.save();
      for (const m of this.motes) {
        const x = ((m.x + time * m.vx) % 1) * this.width;
        const y = ((m.y + time * m.vy + 1) % 1) * this.height;
        const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.8 + m.phase));
        ctx.fillStyle = theme.isNight
          ? `rgba(180, 224, 255, ${twinkle * 0.55})`
          : `rgba(255, 232, 168, ${twinkle * 0.55})`;
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  MP.Renderer = Renderer;
})(window);
