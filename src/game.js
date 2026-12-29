(function (global) {
  'use strict';

  const MP = (global.MP = global.MP || {});

  const STORAGE_KEY = 'marimba_periscope_progress_v1';

  function loadProgress() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_e) {}
    return { stars: [0, 0, 0], bestHarmony: [0, 0, 0] };
  }

  function saveProgress(prog) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch (_e) {}
  }

  function cloneLevel(src) {
    return {
      ...src,
      emitters: src.emitters.map((e) => ({ ...e })),
      nodes: src.nodes.map((n) => ({ ...n })),
      stalks: src.stalks.map((s) => ({ ...s })),
      goals: src.goals.map((g) => ({ ...g })),
    };
  }

  class GameController {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.renderer = new MP.Renderer(this.canvas);
      this.progress = loadProgress();

      this.selectedStageIdx = 0;
      this.selectedPrism = null;
      this.endlessRound = 0;
      this.mode = 'title'; // 'title' | 'playing' | 'victory' | 'defeat'

      this.level = cloneLevel(MP.LEVELS[0]);
      this.stalks = this.level.stalks.map((s) => ({ ...s }));
      this.trace = null;

      this.tone = 0;
      this.sap = 0;
      this.harmony = 0;
      this.measure = 1;
      this.activeEmitterIdx = 0;
      this.activeTool = 'select';

      this.stats = {
        bellHits: 0,
        chords: 0,
        toneEarned: 0,
        sapEarned: 0,
      };
      this.completedGoals = new Set();

      this.hasRotatedAny = false;
      this.hasStruckOnce = false;
      this.player = { x: 0, y: 5, vx: 0, vy: 5 };
      this.sentries = [];
      this.exitReached = false;
      this.strikeActive = false;
      this.strikeElapsed = 0;
      if (this.elBtnStrike) this.elBtnStrike.disabled = false;
      this.strikeEventIdx = 0;
      this.autoPulse = false;
      this.autoTimer = 0;

      // Visual juice pools
      this.rings = [];
      this.particles = [];
      this.popups = [];
      this.tileFlashes = new Map();
      this.nodeBounce = new Map();
      this.stalkBounce = new Map();
      this.cheerEnergy = 0;

      this.hoverTile = null;
      this.canPlaceHover = false;
      this.toastTimer = 0;

      // Gentle title-screen silent mallet pulse so the amphitheater feels alive behind the menu
      this.titlePulseTimer = 1.4;
      this.lastFrameTime = 0;
      this.elapsedTime = 0;

      this._bindDOM();
      this._bindInput();
      this.updateTitleStars();
      this.loadStage(0, true);
      this.renderer.resize(this.level.cols, this.level.rows);

      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    _bindDOM() {
      this.elTitle = document.getElementById('title-overlay');
      this.elHudTop = document.getElementById('hud-top');
      this.elHudBottom = document.getElementById('hud-bottom');
      this.elResult = document.getElementById('result-overlay');
      this.elTooltip = document.getElementById('tile-tooltip');
      this.elToast = document.getElementById('toast-banner');

      this.elStageName = document.getElementById('hud-stage-name');
      this.elMeasure = document.getElementById('hud-measure');
      this.elTone = document.getElementById('res-tone');
      this.elSap = document.getElementById('res-sap');
      this.elHarmony = document.getElementById('res-harmony');
      this.elDeltaTone = document.getElementById('delta-tone');
      this.elDeltaSap = document.getElementById('delta-sap');
      this.elDeltaHarmony = document.getElementById('delta-harmony');
      this.elRequestsBar = document.getElementById('requests-bar');
      this.elChordBadge = document.getElementById('btn-chord-badge');
      this.elBtnStrike = document.getElementById('btn-strike');
      this.elBtnAuto = document.getElementById('btn-auto');
      this.elBtnAudio = document.getElementById('btn-audio');

      // Stage pills on title screen
      document.querySelectorAll('#title-stages .stage-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          MP.Audio.unlock();
          MP.Audio.playClick(540);
          const idx = parseInt(btn.dataset.stage, 10);
          this.selectedStageIdx = idx;
          document.querySelectorAll('#title-stages .stage-pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.loadStage(idx, true);
        });
      });

      document.getElementById('btn-play').addEventListener('click', () => {
        MP.Audio.unlock();
        MP.Audio.playChordFanfare(2);
        this.endlessRound = 0;
        this.startStage(this.selectedStageIdx);
      });

      document.getElementById('btn-home').addEventListener('click', () => {
        MP.Audio.playClick(420);
        this.showTitle();
      });

      document.getElementById('btn-restart').addEventListener('click', () => {
        MP.Audio.playClick(460);
        if (this.level.isEndless) {
          this.startEndless(this.endlessRound);
        } else {
          this.startStage(this.level.id);
        }
      });

      this.elBtnAuto.addEventListener('click', () => {
        MP.Audio.unlock();
        this.autoPulse = !this.autoPulse;
        this.autoTimer = 0.6;
        this.elBtnAuto.classList.toggle('active', this.autoPulse);
        MP.Audio.playClick(this.autoPulse ? 620 : 400);
        this.showToast(this.autoPulse ? 'Auto-Pulse ON — rhythm flowing!' : 'Auto-Pulse OFF — strike manually');
      });

      this.elBtnAudio.addEventListener('click', () => {
        MP.Audio.unlock();
        const muted = MP.Audio.toggleMute();
        this.elBtnAudio.textContent = muted ? '🔇' : '🔊';
      });

      // Pitch buttons
      document.querySelectorAll('.pitch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          MP.Audio.unlock();
          const pitch = parseInt(btn.dataset.pitch, 10);
          this.setEmitterPitch(this.activeEmitterIdx, pitch);
        });
      });

      // Tool buttons
      document.querySelectorAll('.tool-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          MP.Audio.unlock();
          this.setTool(btn.dataset.tool);
        });
      });

      // Strike button
      this.elBtnStrike.addEventListener('click', () => {
        MP.Audio.unlock();
        this.triggerStrike();
      });

      // Result modal buttons
      document.getElementById('btn-result-replay').addEventListener('click', () => {
        MP.Audio.unlock();
        MP.Audio.playClick(500);
        if (this.level.isEndless) this.startEndless(this.endlessRound);
        else this.startStage(this.level.id);
      });

      document.getElementById('btn-result-endless').addEventListener('click', () => {
        MP.Audio.unlock();
        MP.Audio.playChordFanfare(3);
        this.startEndless(this.endlessRound + 1);
      });

      document.getElementById('btn-result-next').addEventListener('click', () => {
        MP.Audio.unlock();
        MP.Audio.playClick(580);
        if (this.mode === 'victory' && !this.level.isEndless && this.level.id < MP.LEVELS.length - 1) {
          const nextIdx = this.level.id + 1;
          this.selectedStageIdx = nextIdx;
          this.showToast(`Transitioning to ${MP.LEVELS[nextIdx].shortTitle}…`);
          setTimeout(() => this.startStage(nextIdx), 650);
        } else if (this.mode === 'victory' && !this.level.isEndless && this.level.id >= MP.LEVELS.length - 1) {
          // Both stages complete -> start a new run from Stage 1
          this.selectedStageIdx = 0;
          this.startStage(0);
          this.showToast('New run started — Chamber I!');
        } else if (this.level.isEndless && this.mode === 'victory') {
          this.startEndless(this.endlessRound + 1);
        } else {
          this.startStage(this.level.id);
        }
      });
    }

    _bindInput() {
      window.addEventListener('resize', () => {
        this.renderer.resize(this.level.cols, this.level.rows);
      });

      this.canvas.addEventListener('mousemove', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        this.hoverTile = this.renderer.screenToTile(sx, sy);
        this._updateHoverState(e.clientX, e.clientY);
      });

      this.canvas.addEventListener('mouseleave', () => {
        this.hoverTile = null;
        this.elTooltip.classList.add('hidden');
      });

      this.canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (this.mode !== 'playing' || this.strikeActive) return;
        MP.Audio.unlock();
        const rect = this.canvas.getBoundingClientRect();
        const tile = this.renderer.screenToTile(e.clientX - rect.left, e.clientY - rect.top);
        if (!tile) return;

        const stalk = this.getStalkAt(tile.x, tile.y);
        if (!stalk) return;
        if (this.activeTool === 'reclaim') {
          this.pruneStalk(stalk);
        } else {
          // Right-click rotates counter-clockwise!
          this.rotateStalk(stalk, -1);
        }
      });

      this.canvas.addEventListener('click', (e) => {
        if (this.mode !== 'playing') return;
        MP.Audio.unlock();
        const rect = this.canvas.getBoundingClientRect();
        const tile = this.renderer.screenToTile(e.clientX - rect.left, e.clientY - rect.top);
        if (!tile) return;

        const existingStalk = this.getStalkAt(tile.x, tile.y);
        if (existingStalk && existingStalk.type === 'prism' && this.activeTool !== 'reclaim' && !e.shiftKey) {
          this.selectedPrism = existingStalk;
          if (!this.strikeActive) {
            this.rotateStalk(existingStalk, 1);
          } else {
            MP.Audio.playClick(660);
          }
          return;
        }

        if (this.strikeActive) return;

        // Clicking an emitter cycles its pitch (super intuitive for multi-emitter Stage 3!)
        const emIdx = this.level.emitters.findIndex((em) => em.x === tile.x && em.y === tile.y);
        if (emIdx !== -1) {
          this.activeEmitterIdx = emIdx;
          const nextPitch = (this.level.emitters[emIdx].pitch + 1) % 3;
          this.setEmitterPitch(emIdx, nextPitch);
          return;
        }

        if (this.activeTool === 'reclaim' || (e.shiftKey && existingStalk)) {
          if (existingStalk) this.pruneStalk(existingStalk);
          return;
        }

        if (existingStalk) {
          this.rotateStalk(existingStalk, 1);
          return;
        }

        if (this.activeTool !== 'select') {
          this.placeStalk(tile.x, tile.y, this.activeTool);
        }
      });

      window.addEventListener('keydown', (e) => {
        if (this.mode !== 'playing') {
          if (e.code === 'Space' && this.mode === 'title') {
            e.preventDefault();
            MP.Audio.unlock();
            this.startStage(this.selectedStageIdx);
          }
          return;
        }

        if (e.code === 'Space') {
          e.preventDefault();
          MP.Audio.unlock();
          this.triggerStrike();
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          this.movePlayer(0, -1);
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
          e.preventDefault();
          this.movePlayer(0, 1);
        } else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          this.movePlayer(-1, 0);
        } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          this.movePlayer(1, 0);
        } else if (e.key === '1') this.setTool('select');
        else if (e.key === '2') this.setTool('mirror');
        else if (e.key === '3') this.setTool('prism');
        else if (e.key === '4') this.setTool('splitter');
        else if (e.key === '5') this.setTool('amp');
        else if (e.key === '6') this.setTool('reclaim');
        else if (e.key === 'm' || e.key === 'M') this.elBtnAudio.click();
        else if (e.key === 'q' || e.key === 'Q') {
          if (this.selectedPrism && this.stalks.includes(this.selectedPrism)) {
            this.rotateStalk(this.selectedPrism, -1);
          } else {
            const prev = (this.level.emitters[this.activeEmitterIdx].pitch + 2) % 3;
            this.setEmitterPitch(this.activeEmitterIdx, prev);
          }
        } else if (e.key === 'e' || e.key === 'E') {
          if (this.selectedPrism && this.stalks.includes(this.selectedPrism)) {
            this.rotateStalk(this.selectedPrism, 1);
          } else {
            const next = (this.level.emitters[this.activeEmitterIdx].pitch + 1) % 3;
            this.setEmitterPitch(this.activeEmitterIdx, next);
          }
        }
      });
    }

    updateTitleStars() {
      for (let i = 0; i < 3; i++) {
        const el = document.getElementById(`stars-${i}`);
        if (!el) continue;
        const s = this.progress.stars[i] || 0;
        el.textContent = '★'.repeat(s) + '☆'.repeat(3 - s);
      }
    }

    showTitle() {
      this.mode = 'title';
      this.autoPulse = false;
      this.elBtnAuto.classList.remove('active');
      this.elTitle.classList.add('visible');
      this.elTitle.classList.remove('hidden');
      this.elHudTop.classList.add('hidden');
      this.elHudBottom.classList.add('hidden');
      this.elResult.classList.add('hidden');
      this.elTooltip.classList.add('hidden');
      this.updateTitleStars();
    }

    loadStage(idx, forTitle = false) {
      this.level = cloneLevel(MP.LEVELS[idx]);
      this._resetStageState();
      this.renderer.resize(this.level.cols, this.level.rows);
      if (!forTitle) {
        this.mode = 'playing';
      }
    }

    startStage(idx) {
      this.endlessRound = 0;
      this.loadStage(idx, false);
      this._enterPlayingUI();
      this.showToast(this.level.tip);
    }

    startEndless(roundNum) {
      this.endlessRound = roundNum;
      this.level = MP.createEndlessLevel(roundNum);
      this._resetStageState();
      this.renderer.resize(this.level.cols, this.level.rows);
      this.mode = 'playing';
      this._enterPlayingUI();
      this.showToast(this.level.tip);
    }

    _enterPlayingUI() {
      this.elTitle.classList.add('hidden');
      this.elTitle.classList.remove('visible');
      this.elResult.classList.add('hidden');
      this.elHudTop.classList.remove('hidden');
      this.elHudBottom.classList.remove('hidden');
      this._syncHUD();
    }

    _resetStageState() {
      this.stalks = this.level.stalks.map((s) => ({ ...s }));
      this.tone = this.level.startTone;
      this.sap = this.level.startSap;
      this.harmony = this.level.startHarmony;
      this.measure = 1;
      this.activeEmitterIdx = 0;
      this.activeTool = 'select';
      this.stats = { bellHits: 0, chords: 0, toneEarned: 0, sapEarned: 0 };
      this.completedGoals = new Set();
      this.hasRotatedAny = false;
      this.hasStruckOnce = false;
      this.exitReached = false;
      this.maxLives = 3;
      this.lives = this.maxLives;
      this.moveCount = 0;
      this.stageTime = 0;
      const ps = this.level.playerStart || { x: 0, y: 5 };
      this.player = { x: ps.x, y: ps.y, vx: ps.x, vy: ps.y };
      for (const n of (this.level.nodes || [])) {
        if (n.type === 'unstable') {
          n.crumbleState = 'solid';
          n.crumbleTimer = 0;
        } else if (n.type === 'dampener') {
          n.dampenerTimer = n.phase || 0;
          n.dampenerActive = false;
        }
      }
      this.selectedPrism = null;
      this.sentries = (this.level.sentries || []).map((s) => ({
        waypoints: s.waypoints,
        wpIdx: 1 % s.waypoints.length,
        x: s.waypoints[0].x,
        y: s.waypoints[0].y,
        speed: s.speed || 1.5,
        visionRange: s.visionRange || 2.6,
        angle: 0,
        distractedTimer: 0,
      }));
      this.strikeActive = false;
      this.strikeElapsed = 0;
      if (this.elBtnStrike) this.elBtnStrike.disabled = false;
      this.autoTimer = 1.2;
      this.rings = [];
      this.particles = [];
      this.popups = [];
      this.tileFlashes.clear();
      this.nodeBounce.clear();
      this.stalkBounce.clear();
      this.cheerEnergy = 0;

      document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === 'select'));
      this._retrace();
      this._syncHUD();
    }

    _retrace() {
      this.trace = MP.traceBeams(this.level, this.stalks);
      this._syncPreviewHUD();
    }

    getNodeAt(x, y) {
      return this.level.nodes.find((n) => n.x === x && n.y === y) || null;
    }

    getStalkAt(x, y) {
      return this.stalks.find((s) => s.x === x && s.y === y) || null;
    }

    canAfford(cost) {
      return this.sap >= (cost.sap || 0) && this.tone >= (cost.tone || 0);
    }

    setTool(toolId) {
      if (!MP.TOOLS[toolId]) return;
      this.activeTool = toolId;
      MP.Audio.playClick(520);
      document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === toolId));
    }

    setEmitterPitch(idx, pitch) {
      if (!this.level.emitters[idx]) return;
      this.activeEmitterIdx = idx;
      this.level.emitters[idx].pitch = pitch;
      MP.Audio.playMarimba(pitch, 0.7, 0);
      const pos = this.renderer.tileToScreen(this.level.emitters[idx].x, this.level.emitters[idx].y);
      this._spawnRing(pos.x, pos.y, 12, 46, MP.PITCH_INFO[pitch].color, 0.4);
      this._retrace();
      this._syncHUD();
    }

    rotateStalk(stalk, dir = 1) {
      const states = stalk.type === 'splitter' ? 3 : stalk.type === 'amp' ? 1 : 2;
      if (states === 1) {
        MP.Audio.playClick(600);
        return;
      }
      stalk.rot = (stalk.rot + dir + states) % states;
      this.hasRotatedAny = true;
      stalk.hintPulse = false;
      this.stalkBounce.set(`${stalk.x},${stalk.y}`, 0.01);
      MP.Audio.playClick(stalk.type === 'prism' ? 660 : 500);
      const pos = this.renderer.tileToScreen(stalk.x, stalk.y);
      this._spawnRing(pos.x, pos.y, 10, 38, '#ffe394', 0.32);
      this._retrace();
      this._syncHUD();
    }

    placeStalk(gx, gy, toolId) {
      const spec = MP.TOOLS[toolId];
      if (!spec || !spec.stalkType) return;
      if (!this._isTileBuildable(gx, gy)) {
        MP.Audio.playNope();
        return;
      }
      if (!this.canAfford(spec.cost)) {
        MP.Audio.playNope();
        this.showToast(`Need more resources for ${spec.label}!`);
        return;
      }
      this.sap -= spec.cost.sap || 0;
      this.tone -= spec.cost.tone || 0;
      this.hasRotatedAny = true;
      const newStalk = { x: gx, y: gy, type: spec.stalkType, rot: 0, fixed: false, placedCost: { ...spec.cost } };
      this.stalks.push(newStalk);
      this.stalkBounce.set(`${gx},${gy}`, 0.01);

      const pos = this.renderer.tileToScreen(gx, gy);
      this._spawnRing(pos.x, pos.y, 10, 44, '#ffe18e', 0.38);
      this._spawnBurst(pos.x, pos.y, '#ffe5a8', 8);
      MP.Audio.playPlace();

      this._retrace();
      this._syncHUD();
    }

    pruneStalk(stalk) {
      const idx = this.stalks.indexOf(stalk);
      if (idx === -1) return;
      const refund = stalk.placedCost || MP.TOOLS[stalk.type]?.cost || {};
      this.sap += refund.sap || 0;
      this.tone += refund.tone || 0;
      this.stalks.splice(idx, 1);
      if (this.selectedPrism === stalk) {
        this.selectedPrism = null;
      }

      const pos = this.renderer.tileToScreen(stalk.x, stalk.y);
      this._spawnBurst(pos.x, pos.y, '#a7e89e', 8);
      this._spawnPopup(pos.x, pos.y - 12, 'Refunded!', '#b8f0b0', 12);
      MP.Audio.playClick(340);

      this._retrace();
      this._syncHUD();
    }

    _isTileBuildable(gx, gy) {
      if (this.level.emitters.some((e) => e.x === gx && e.y === gy)) return false;
      const node = this.getNodeAt(gx, gy);
      if (node) return false; // Keep nodes clear so readability stays razor sharp
      if (this.getStalkAt(gx, gy)) return false;
      return true;
    }

    triggerStrike() {
      if (this.mode !== 'playing' || this.strikeActive) return;
      if (!this.trace || this.trace.segments.length === 0) return;

      this.strikeActive = true;
      this.hasStruckOnce = true;
      this.strikeElapsed = 0;
      this.strikeEventIdx = 0;
      this.elBtnStrike.disabled = true;
      this.elBtnStrike.classList.remove('pulse-hint');

      for (const em of this.level.emitters) {
        const pos = this.renderer.tileToScreen(em.x, em.y);
        this._spawnRing(pos.x, pos.y, 14, 58, MP.PITCH_INFO[em.pitch].color, 0.45);
      }
      MP.Audio.playStrikeLaunch(this.level.emitters[0].pitch);
    }

    _finishStrike() {
      this.strikeActive = false;
      this.elBtnStrike.disabled = false;

      const t = this.trace.totals;
      this.tone += t.tone;
      this.sap += t.sap;
      this.harmony = Math.min(100, this.harmony + t.harmony);

      this.stats.bellHits += t.bellHits;
      this.stats.toneEarned += t.tone;
      this.stats.sapEarned += t.sap;

      // Chord bonus celebration!
      if (this.trace.chordType === 'triad') {
        this.stats.chords++;
        this.cheerEnergy = 1.0;
        MP.Audio.playChordFanfare(3);
        this.showToast('♫ FULL 3-NOTE CHORD! +16% Harmony, +2 Tone, +1 Sap');
        this._spawnAudiencePetals(22);
      } else if (this.trace.chordType === 'duet') {
        this.cheerEnergy = Math.max(this.cheerEnergy, 0.65);
        MP.Audio.playChordFanfare(2);
        this.showToast('♪ Harmonic Duet! +8% Harmony bonus');
        this._spawnAudiencePetals(10);
      }

      // Check goal completion sounds
      for (const g of this.level.goals) {
        const val = this._getGoalValue(g);
        if (val >= g.target && !this.completedGoals.has(g.id)) {
          this.completedGoals.add(g.id);
          MP.Audio.playGoalComplete();
          this.cheerEnergy = Math.max(this.cheerEnergy, 0.8);
        }
      }

      const allDone = this.level.goals.every((g) => this._getGoalValue(g) >= g.target);
      if (allDone) {
        this._handleVictory();
        return;
      }

      if (this.measure >= this.level.maxMeasures) {
        this._handleDefeat();
        return;
      }

      this.measure++;
      this.autoTimer = 1.1;
      this._syncHUD();
    }

    _getGoalValue(goal) {
      switch (goal.kind) {
        case 'exit': return this.exitReached ? 1 : 0;
        case 'harmony': return Math.floor(this.harmony);
        case 'bellHits': return this.stats.bellHits;
        case 'chords': return this.stats.chords;
        case 'toneEarned': return this.stats.toneEarned;
        case 'sapEarned': return this.stats.sapEarned;
        default: return 0;
      }
    }

    movePlayer(dx, dy) {
      if (this.mode !== 'playing') return;
      const nx = this.player.x + dx;
      const ny = this.player.y + dy;
      if (nx < 0 || ny < 0 || nx >= this.level.cols || ny >= this.level.rows) return;
      const node = this.getNodeAt(nx, ny);
      if (node && node.type === 'pillar') {
        MP.Audio.playNope();
        return;
      }
      if (node && node.type === 'hazard') {
        this._loseLife('Acoustic Hazard');
        return;
      }
      if (node && node.type === 'unstable' && node.crumbleState === 'crumbled') {
        this._loseLife('Crumbled tile');
        return;
      }
      this.player.x = nx;
      this.player.y = ny;
      this.moveCount = (this.moveCount || 0) + 1;
      if (node && node.type === 'unstable' && node.crumbleState === 'solid') {
        node.crumbleState = 'shaking';
        node.crumbleTimer = 2.0;
        MP.Audio.playClick(260);
        this.showToast('Unstable tile! Move within 2s!');
      } else {
        MP.Audio.playClick(420);
      }

      if (this.level.exit && nx === this.level.exit.x && ny === this.level.exit.y) {
        this.exitReached = true;
        this._handleVictory();
      }
    }

    _updateDampeners(dt) {
      let changed = false;
      for (const n of (this.level.nodes || [])) {
        if (n.type !== 'dampener') continue;
        const period = n.period || 3.4;
        n.dampenerTimer = ((n.dampenerTimer || 0) + dt) % period;
        const active = n.dampenerTimer < period * 0.5;
        if (active !== n.dampenerActive) {
          n.dampenerActive = active;
          changed = true;
        }
      }
      if (changed && typeof this.recomputeTrace === 'function') {
        this.recomputeTrace();
      }
    }

    _updateUnstableTiles(dt) {
      for (const n of (this.level.nodes || [])) {
        if (n.type !== 'unstable' || n.crumbleState !== 'shaking') continue;
        n.crumbleTimer = Math.max(0, n.crumbleTimer - dt);
        if (n.crumbleTimer <= 0) {
          n.crumbleState = 'crumbled';
          if (this.player.x === n.x && this.player.y === n.y) {
            this._loseLife('Tile crumbled beneath you');
          }
        }
      }
    }

    _updateSentries(dt) {
      for (const s of this.sentries) {
        if (s.distractedTimer > 0) {
          s.distractedTimer = Math.max(0, s.distractedTimer - dt);
          continue;
        }
        const target = s.waypoints[s.wpIdx];
        const dx = target.x - s.x;
        const dy = target.y - s.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.05) {
          s.wpIdx = (s.wpIdx + 1) % s.waypoints.length;
        } else {
          s.angle = Math.atan2(dy, dx);
          const step = Math.min(dist, s.speed * dt);
          s.x += (dx / dist) * step;
          s.y += (dy / dist) * step;
        }

        // Direct collision or vision cone check
        const pdx = this.player.x - s.x;
        const pdy = this.player.y - s.y;
        const pDist = Math.hypot(pdx, pdy);
        if (pDist < 0.55) {
          this._loseLife('Hit by a sentry');
          break;
        }
        if (pDist <= s.visionRange) {
          let angDiff = Math.atan2(pdy, pdx) - s.angle;
          while (angDiff > Math.PI) angDiff -= Math.PI * 2;
          while (angDiff < -Math.PI) angDiff += Math.PI * 2;
          if (Math.abs(angDiff) <= 0.48 && !this._isLineBlockedByPillar(s.x, s.y, this.player.x, this.player.y)) {
            this._onPlayerSpotted();
            break;
          }
        }
      }
    }

    _isLineBlockedByPillar(x1, y1, x2, y2) {
      const steps = 6;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const gx = Math.round(x1 + (x2 - x1) * t);
        const gy = Math.round(y1 + (y2 - y1) * t);
        const node = this.getNodeAt(gx, gy);
        if (node && node.type === 'pillar') return true;
      }
      return false;
    }

    _loseLife(reason) {
      MP.Audio.playNope();
      this.lives = Math.max(0, (this.lives ?? 3) - 1);
      const ps = this.level.playerStart || { x: 0, y: 5 };
      this.player.x = ps.x;
      this.player.y = ps.y;
      this.player.vx = ps.x;
      this.player.vy = ps.y;
      if (this.lives <= 0) {
        this._handleDefeat();
        this.showToast(`${reason}! Out of lives — chamber failed.`);
      } else {
        this.showToast(`${reason}! -1 Life (${this.lives} left).`);
      }
    }

    _onPlayerSpotted() {
      this._loseLife('Spotted by a sentry');
    }

    _handleVictory() {
      this.mode = 'victory';
      this.autoPulse = false;
      this.elBtnAuto.classList.remove('active');
      this.cheerEnergy = 1.0;
      MP.Audio.playVictory();
      this._spawnAudiencePetals(38);

      const usedRatio = this.measure / this.level.maxMeasures;
      const stars = usedRatio <= 0.62 ? 3 : usedRatio <= 0.84 ? 2 : 1;

      if (!this.level.isEndless) {
        this.progress.stars[this.level.id] = Math.max(this.progress.stars[this.level.id] || 0, stars);
        this.progress.bestHarmony[this.level.id] = Math.max(this.progress.bestHarmony[this.level.id] || 0, this.harmony);
        saveProgress(this.progress);
      }

      this._syncHUD();
      setTimeout(() => this._showResultModal(true, stars), 450);
    }

    _handleDefeat() {
      this.mode = 'defeat';
      this.autoPulse = false;
      this.elBtnAuto.classList.remove('active');
      this._syncHUD();
      setTimeout(() => this._showResultModal(false, 0), 350);
    }

    _showResultModal(won, stars) {
      this.elResult.classList.remove('hidden');
      const elStars = document.getElementById('result-stars');
      const elTitle = document.getElementById('result-title');
      const elSub = document.getElementById('result-subtitle');
      const elNext = document.getElementById('btn-result-next');
      const elEndless = document.getElementById('btn-result-endless');

      document.getElementById('stat-measures').textContent = `${this.measure} / ${this.level.maxMeasures}`;
      document.getElementById('stat-harmony').textContent = `${Math.floor(this.harmony)}%`;
      document.getElementById('stat-chords').textContent = `${this.stats.chords}`;

      if (won) {
        elStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        elTitle.textContent = stars === 3 ? 'Standing Ovation!' : 'Amphitheater Harmonized!';
        elSub.textContent =
          !this.level.isEndless && this.level.id === MP.LEVELS.length - 1
            ? 'You mastered all three percussion amphitheaters! Enter Encore Mode anytime.'
            : `${this.level.title} rings with warm golden resonance.`;

        if (!this.level.isEndless && this.level.id < MP.LEVELS.length - 1) {
          elNext.textContent = 'Next Amphitheater ▶';
          elNext.classList.remove('hidden');
          elEndless.classList.add('hidden');
        } else {
          elNext.textContent = this.level.isEndless ? 'Next Encore ▶' : 'Play Encore ∞';
          elNext.classList.remove('hidden');
          elEndless.classList.add('hidden');
        }
      } else {
        elStars.textContent = '♪';
        elTitle.textContent = 'Intermission';
        elSub.textContent = 'You ran out of measures before completing every request. Try adding a Pitch Prism or Splitter!';
        elNext.textContent = 'Try Again ▶';
        elEndless.classList.add('hidden');
      }
    }

    _syncHUD() {
      this.elStageName.textContent = this.level.shortTitle;
      this.elMeasure.textContent = `Measure ${this.measure} / ${this.level.maxMeasures}`;
      this.elTone.textContent = this.tone;
      this.elSap.textContent = this.sap;
      this.elHarmony.textContent = `${Math.floor(this.harmony)}%`;

      // Update active pitch button highlight
      const activePitch = this.level.emitters[this.activeEmitterIdx]?.pitch ?? 0;
      document.querySelectorAll('.pitch-btn').forEach((b) => {
        b.classList.toggle('active', parseInt(b.dataset.pitch, 10) === activePitch);
      });

      // Update tool affordability dimming
      document.querySelectorAll('.tool-btn').forEach((b) => {
        const spec = MP.TOOLS[b.dataset.tool];
        const ok = !spec || !spec.stalkType || this.canAfford(spec.cost);
        b.classList.toggle('cant-afford', !ok);
      });

      // Render goal pills
      this.elRequestsBar.innerHTML = '';
      for (const g of this.level.goals) {
        const val = Math.min(g.target, this._getGoalValue(g));
        const pct = Math.min(100, (val / g.target) * 100);
        const done = val >= g.target;
        const pill = document.createElement('div');
        pill.className = 'goal-pill' + (done ? ' done' : '');
        pill.innerHTML = `
          <span class="goal-icon">${done ? '✓' : g.icon}</span>
          <div class="goal-body">
            <span class="goal-label">${g.label}</span>
            <div class="goal-bar-wrap"><div class="goal-bar-fill" style="width:${pct}%"></div></div>
          </div>
          <span class="goal-count">${val}/${g.target}</span>
        `;
        this.elRequestsBar.appendChild(pill);
      }

      // Gentle pulse hint on Strike button once player turns Stage 1 mirror
      const showStrikeHint = !this.hasStruckOnce && this.hasRotatedAny && this.mode === 'playing';
      this.elBtnStrike.classList.toggle('pulse-hint', showStrikeHint);

      this._syncPreviewHUD();
    }

    _syncPreviewHUD() {
      if (!this.trace) return;
      const t = this.trace.totals;
      this.elDeltaTone.textContent = t.tone > 0 ? `+${t.tone}` : '';
      this.elDeltaSap.textContent = t.sap > 0 ? `+${t.sap}` : '';
      this.elDeltaHarmony.textContent = t.harmony > 0 ? `+${t.harmony}%` : '';

      if (this.trace.chordType === 'triad') {
        this.elChordBadge.textContent = '♫ FULL CHORD +16%';
        this.elChordBadge.classList.remove('hidden');
      } else if (this.trace.chordType === 'duet') {
        this.elChordBadge.textContent = '♪ DUET +8%';
        this.elChordBadge.classList.remove('hidden');
      } else {
        this.elChordBadge.classList.add('hidden');
      }
    }

    _updateHoverState(clientX, clientY) {
      if (this.mode !== 'playing' || !this.hoverTile) {
        this.elTooltip.classList.add('hidden');
        this.canPlaceHover = false;
        return;
      }

      const { x, y } = this.hoverTile;
      this.canPlaceHover =
        this._isTileBuildable(x, y) &&
        this.activeTool !== 'select' &&
        this.activeTool !== 'reclaim' &&
        this.canAfford(MP.TOOLS[this.activeTool]?.cost || {});

      let title = '';
      let desc = '';
      const em = this.level.emitters.find((e) => e.x === x && e.y === y);
      const node = this.getNodeAt(x, y);
      const stalk = this.getStalkAt(x, y);

      if (em) {
        const info = MP.PITCH_INFO[em.pitch];
        title = `Periscope Emitter (${info.name})`;
        desc = `Click to cycle pitch. ${info.role}.`;
      } else if (stalk) {
        if (stalk.type === 'mirror') {
          title = 'Mirror Stalk';
          desc = 'Deflects beam 90°. Click to turn (╱ ↔ ╲).';
        } else if (stalk.type === 'prism') {
          title = 'Pitch Prism';
          desc = 'Deflects beam AND shifts pitch up (LOW→MID→HIGH→LOW).';
        } else if (stalk.type === 'splitter') {
          const modeLbl = stalk.rot % 3 === 0 ? 'T-Split (L+R)' : stalk.rot % 3 === 1 ? 'Straight + Right' : 'Straight + Left';
          title = `Splitter Stalk (${modeLbl})`;
          desc = 'Splits incoming beam into two! Click to change pattern.';
        } else if (stalk.type === 'amp') {
          title = 'Amplifier Arch (2×)';
          desc = 'Boosts any passing beam to double its output!';
        }
      } else if (node) {
        if (node.type === 'reed') {
          title = 'Reed Grower';
          desc = 'LOW (Amber) beam: +2 Sap. Other pitches: +1 Sap.';
        } else if (node.type === 'chime') {
          title = 'Marimba Chime';
          desc = 'MID (Teal) beam: +2 Tone. Other pitches: +1 Tone.';
        } else if (node.type === 'crystal') {
          title = 'Clarity Crystal';
          desc = 'HIGH (Blue) beam: +10% Harmony. Other pitches: +5%.';
        } else if (node.type === 'bell') {
          const req = node.reqPitch !== null && node.reqPitch !== undefined ? MP.PITCH_INFO[node.reqPitch].name : 'ANY';
          title = `Golden Bell (${req})`;
          desc = `Match pitch for +2 Tone, +1 Sap, +8% Harmony & Bell Goal!`;
        } else if (node.type === 'pillar') {
          title = 'Acoustic Pillar';
          desc = 'Solid carved limestone column — blocks beams & sentry sight.';
        } else if (node.type === 'hazard') {
          title = 'Acoustic Hazard';
          desc = 'Spiked echo trap — avoid stepping on this tile!';
        }
      }

      // Ensure tooltip stays cleanly inside viewport
      if (title) {
        this.elTooltip.innerHTML = `<strong>${title}</strong>${desc}`;
        this.elTooltip.classList.remove('hidden');
        const left = Math.max(12, Math.min(window.innerWidth - 232, clientX > window.innerWidth - 240 ? clientX - 220 : clientX + 16));
        const top = Math.max(12, Math.min(window.innerHeight - 96, clientY > window.innerHeight - 130 ? clientY - 68 : clientY + 16));
        this.elTooltip.style.left = `${left}px`;
        this.elTooltip.style.top = `${top}px`;
      } else {
        this.elTooltip.classList.add('hidden');
      }
    }

    showToast(msg) {
      this.elToast.textContent = msg;
      this.elToast.classList.remove('hidden');
      this.toastTimer = 3.0;
    }

    _spawnRing(x, y, r0, r1, color, life = 0.45) {
      this.rings.push({ x, y, r0, r1, color, age: 0, life });
    }

    _spawnBurst(x, y, color, count = 8, glyph = null) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 28 + Math.random() * 58;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 12,
          color,
          size: glyph ? 13 : 2.5 + Math.random() * 2.5,
          glyph,
          age: 0,
          life: 0.55 + Math.random() * 0.35,
        });
      }
    }

    _spawnAudiencePetals(count) {
      const cols = ['#ffe08a', '#e87747', '#43c5b2', '#90b8ff', '#fff6dc'];
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: this.renderer.board.x + Math.random() * this.renderer.board.w,
          y: this.renderer.board.y - 20 + Math.random() * 60,
          vx: (Math.random() - 0.5) * 40,
          vy: -38 - Math.random() * 55,
          color: cols[i % cols.length],
          size: 13 + Math.random() * 5,
          glyph: i % 2 === 0 ? '♪' : '✦',
          age: 0,
          life: 1.1 + Math.random() * 0.6,
        });
      }
    }

    _spawnPopup(x, y, text, color, size = 13) {
      this.popups.push({ x, y, text, color, size, age: 0, life: 1.1 });
    }

    _processStrikeEvents() {
      const events = this.trace.events;
      while (this.strikeEventIdx < events.length && this.strikeElapsed >= events[this.strikeEventIdx].time) {
        const ev = events[this.strikeEventIdx++];
        const pos = this.renderer.tileToScreen(ev.x, ev.y);
        const key = `${ev.x},${ev.y}`;
        const info = MP.PITCH_INFO[ev.pitch];

        this.tileFlashes.set(key, 1.0);

        if (ev.type === 'node') {
          this.nodeBounce.set(key, 0.01);
          this._spawnRing(pos.x, pos.y, 10, 48 + ev.power * 6, info.color, 0.52);
          this._spawnBurst(pos.x, pos.y, info.soft, ev.matched ? 7 : 4, ev.matched ? '♪' : null);
          MP.Audio.playMarimba(ev.pitch, ev.power, ev.node.x + ev.node.y);

          if (ev.node.type === 'chime' || ev.node.type === 'bell') {
            for (const s of this.sentries) {
              if (Math.hypot(s.x - ev.x, s.y - ev.y) <= 3.8) {
                s.distractedTimer = 3.5;
              }
            }
          }

          const y = ev.yield;
          const parts = [];
          if (y.sap > 0) parts.push(`+${y.sap} Sap`);
          if (y.tone > 0) parts.push(`+${y.tone} Tone`);
          if (y.harmony > 0) parts.push(`+${y.harmony}%`);
          if (parts.length) {
            this._spawnPopup(pos.x, pos.y - 20, parts.join(' '), ev.matched ? '#fff3bf' : '#dfd4be', ev.matched ? 14 : 12);
          }
        } else if (ev.type === 'mirror') {
          this.stalkBounce.set(key, 0.01);
          this._spawnRing(pos.x, pos.y, 8, 30, '#ffe394', 0.3);
          MP.Audio.playMirrorTok(ev.pitch);
        } else if (ev.type === 'prism') {
          this.stalkBounce.set(key, 0.01);
          this._spawnRing(pos.x, pos.y, 8, 38, info.color, 0.38);
          this._spawnBurst(pos.x, pos.y, info.soft, 6);
          MP.Audio.playPrismShift(ev.pitch);
        } else if (ev.type === 'splitter') {
          this.stalkBounce.set(key, 0.01);
          this._spawnRing(pos.x, pos.y, 8, 36, '#5ce0cd', 0.36);
          MP.Audio.playSplit(ev.pitch);
        } else if (ev.type === 'amp') {
          this.stalkBounce.set(key, 0.01);
          this._spawnRing(pos.x, pos.y, 12, 48, '#ffd272', 0.45);
          this._spawnPopup(pos.x, pos.y - 22, `${ev.power}×`, '#ffe694', 14);
          MP.Audio.playPrismShift(ev.pitch);
        } else if (ev.type === 'pillar') {
          this._spawnBurst(pos.x, pos.y, '#d4c1a5', 4);
        }
      }
    }

    _loop(now) {
      if (!this.lastFrameTime) this.lastFrameTime = now;
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.elapsedTime += dt;

      // Update player visual interpolation & patrolling sentries
      if (this.mode === 'playing') {
        this.player.vx += (this.player.x - this.player.vx) * Math.min(1, dt * 16);
        this.player.vy += (this.player.y - this.player.vy) * Math.min(1, dt * 16);
        this.stageTime = (this.stageTime || 0) + dt;
        this._updateSentries(dt);
        this._updateUnstableTiles(dt);
        this._updateDampeners(dt);
      }

      // Subtle visual-only mallet pulse on the live title screen backdrop
      if (this.mode === 'title' && !this.strikeActive && this.trace && this.trace.segments.length) {
        this.titlePulseTimer -= dt;
        if (this.titlePulseTimer <= 0) {
          this.strikeActive = true;
          this.strikeElapsed = 0;
          this.strikeEventIdx = 0;
          this.titlePulseTimer = 2.6;
        }
      }

      // Update active mallet strike animation
      if (this.strikeActive && this.trace) {
        this.strikeElapsed += dt;
        if (this.mode === 'playing') {
          this._processStrikeEvents();
          if (this.strikeElapsed >= this.trace.totalDuration + 0.32) {
            this._finishStrike();
          }
        } else {
          // Silent visual wave on title screen
          while (this.strikeEventIdx < this.trace.events.length && this.strikeElapsed >= this.trace.events[this.strikeEventIdx].time) {
            const ev = this.trace.events[this.strikeEventIdx++];
            const pos = this.renderer.tileToScreen(ev.x, ev.y);
            const info = MP.PITCH_INFO[ev.pitch];
            this.tileFlashes.set(`${ev.x},${ev.y}`, 0.75);
            this._spawnRing(pos.x, pos.y, 10, 42, info.color, 0.48);
          }
          if (this.strikeElapsed >= this.trace.totalDuration + 0.45) {
            this.strikeActive = false;
          }
        }
      }

      // Auto-Pulse rhythm mode
      if (this.autoPulse && this.mode === 'playing' && !this.strikeActive) {
        this.autoTimer -= dt;
        if (this.autoTimer <= 0) {
          this.triggerStrike();
        }
      }

      // Update toast banner fade
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) {
          this.elToast.classList.add('hidden');
        }
      }

      // Decay visual pools
      this.cheerEnergy = Math.max(0, this.cheerEnergy - dt * 0.45);

      for (const [k, v] of this.tileFlashes.entries()) {
        const nv = v - dt * 2.4;
        if (nv <= 0) this.tileFlashes.delete(k);
        else this.tileFlashes.set(k, nv);
      }

      for (const [k, v] of this.nodeBounce.entries()) {
        const nv = v + dt * 3.8;
        if (nv >= 1) this.nodeBounce.delete(k);
        else this.nodeBounce.set(k, nv);
      }

      for (const [k, v] of this.stalkBounce.entries()) {
        const nv = v + dt * 4.5;
        if (nv >= 1) this.stalkBounce.delete(k);
        else this.stalkBounce.set(k, nv);
      }

      this.rings = this.rings.filter((r) => {
        r.age += dt;
        return r.age < r.life;
      });

      this.particles = this.particles.filter((p) => {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.glyph ? 18 * dt : 75 * dt;
        return p.age < p.life;
      });

      this.popups = this.popups.filter((pop) => {
        pop.age += dt;
        pop.y -= 28 * dt;
        return pop.age < pop.life;
      });

      // Render live amphitheater!
      this.renderer.render(this, this.elapsedTime);

      requestAnimationFrame(this._loop);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    MP.Game = new GameController();
  });
})(window);
