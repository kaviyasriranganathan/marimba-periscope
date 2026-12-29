(function (global) {
  'use strict';

  const MP = (global.MP = global.MP || {});

  // 0: East, 1: South, 2: West, 3: North
  MP.DIRS = [
    { dx: 1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: -1 },
  ];

  // Mirror reflection lookup:
  // rot 0 = '/'  (E<->N, S<->W) => dir ^ 3
  // rot 1 = '\'  (E<->S, W<->N) => dir ^ 1
  function reflectMirror(dir, rot) {
    return (rot & 1) === 0 ? dir ^ 3 : dir ^ 1;
  }

  // Compute node resource yield given beam pitch & power
  function computeNodeYield(node, pitch, power) {
    const mult = Math.max(1, power);
    switch (node.type) {
      case 'reed': {
        const match = pitch === 0;
        return { sap: (match ? 2 : 1) * mult, tone: 0, harmony: 0, matched: match, bellHit: false };
      }
      case 'chime': {
        const match = pitch === 1;
        return { sap: 0, tone: (match ? 2 : 1) * mult, harmony: 0, matched: match, bellHit: false };
      }
      case 'crystal': {
        const match = pitch === 2;
        return { sap: 0, tone: 0, harmony: (match ? 10 : 5) * mult, matched: match, bellHit: false };
      }
      case 'bell': {
        const hasReq = node.reqPitch !== null && node.reqPitch !== undefined;
        const match = !hasReq || pitch === node.reqPitch;
        if (match) {
          return { sap: 1 * mult, tone: 2 * mult, harmony: 8 * mult, matched: true, bellHit: true };
        }
        return { sap: 0, tone: 1, harmony: 3, matched: false, bellHit: false };
      }
      default:
        return { sap: 0, tone: 0, harmony: 0, matched: false, bellHit: false };
    }
  }

  /**
   * Pure deterministic beam tracer.
   * Returns segments, ordered strike events (for animated pulse & audio!),
   * active pitch set, chord bonus, and exact predicted yields.
   */
  MP.traceBeams = function (level, stalks) {
    const { cols, rows, nodes, emitters } = level;
    const nodeMap = new Map();
    for (const n of nodes) nodeMap.set(`${n.x},${n.y}`, n);
    const stalkMap = new Map();
    for (const s of stalks) stalkMap.set(`${s.x},${s.y}`, s);

    const segments = []; // { x1, y1, x2, y2, pitch, power, step, branchId, startTime }
    const events = []; // { type, x, y, step, time, pitch, power, node?, stalk?, yield?, matched? }
    const hitNodes = new Map(); // key -> best yield / record
    const safeTiles = new Set(); // "x,y" tiles reached by the beam (safe corridor)
    const visitedState = new Set(); // prevent infinite mirror loops
    const pitchesOnNodes = new Set();

    // Breadth-first wave traversal so pulses radiate naturally in time!
    // Each ray: { x, y, dir, pitch, power, step, time, branchId }
    const queue = [];
    let branchCounter = 0;
    const STEP_LIMIT = 40;
    const MAX_SEGMENTS = 120;

        emitters.forEach((em, idx) => {
      safeTiles.add(`${em.x},${em.y}`);
      queue.push({
        x: em.x,
        y: em.y,
        dir: em.dir,
        pitch: em.pitch,
        power: 1,
        step: 0,
        time: idx * 0.08, // slight harmonic stagger for twin emitters
        branchId: branchCounter++,
      });
    });

    while (queue.length > 0 && segments.length < MAX_SEGMENTS) {
      const ray = queue.shift();
      if (ray.step > STEP_LIMIT) continue;

      const d = MP.DIRS[ray.dir];
      const nx = ray.x + d.dx;
      const ny = ray.y + d.dy;

      // Leaving amphitheater stage
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
        segments.push({
          x1: ray.x,
          y1: ray.y,
          x2: ray.x + d.dx * 0.45,
          y2: ray.y + d.dy * 0.45,
          pitch: ray.pitch,
          power: ray.power,
          step: ray.step,
          startTime: ray.time,
          endTime: ray.time + 0.045,
          exited: true,
        });
        continue;
      }

      const key = `${nx},${ny}`;
      const stateKey = `${nx},${ny},${ray.dir},${ray.pitch},${ray.power}`;
      if (visitedState.has(stateKey)) continue;
      visitedState.add(stateKey);
      safeTiles.add(key);

      const segEndTime = ray.time + 0.09;
      segments.push({
        x1: ray.x,
        y1: ray.y,
        x2: nx,
        y2: ny,
        pitch: ray.pitch,
        power: ray.power,
        step: ray.step,
        startTime: ray.time,
        endTime: segEndTime,
        exited: false,
      });

      const node = nodeMap.get(key);
      if (node) {
        if (node.type === 'pillar') {
          events.push({ type: 'pillar', x: nx, y: ny, time: segEndTime, pitch: ray.pitch, power: ray.power });
          continue; // beam stops at stone pillar
        }
        if (node.type === 'dampener' && node.dampenerActive) {
          events.push({ type: 'dampener', x: nx, y: ny, time: segEndTime, pitch: ray.pitch, power: ray.power });
          continue; // beam intercepted by active acoustic dampener
        }

        const yld = computeNodeYield(node, ray.pitch, ray.power);
        pitchesOnNodes.add(ray.pitch);

        // Allow a node to be struck once per unique beam pitch, or upgraded if higher power arrives
        const prev = hitNodes.get(key);
        if (!prev || yld.harmony + yld.tone * 2 + yld.sap * 2 > prev.score) {
          hitNodes.set(key, {
            node,
            pitch: ray.pitch,
            power: ray.power,
            yield: yld,
            matched: yld.matched,
            score: yld.harmony + yld.tone * 2 + yld.sap * 2,
          });
        }

        events.push({
          type: 'node',
          x: nx,
          y: ny,
          time: segEndTime,
          pitch: ray.pitch,
          power: ray.power,
          node,
          yield: yld,
          matched: yld.matched,
        });
      }

      const stalk = stalkMap.get(key);
      if (stalk) {
        if (stalk.type === 'mirror') {
          const outDir = reflectMirror(ray.dir, stalk.rot);
          events.push({ type: 'mirror', x: nx, y: ny, time: segEndTime, pitch: ray.pitch, power: ray.power, stalk });
          queue.push({
            x: nx,
            y: ny,
            dir: outDir,
            pitch: ray.pitch,
            power: ray.power,
            step: ray.step + 1,
            time: segEndTime,
            branchId: ray.branchId,
          });
        } else if (stalk.type === 'prism') {
          const outDir = reflectMirror(ray.dir, stalk.rot);
          const nextPitch = (ray.pitch + 1) % 3;
          events.push({
            type: 'prism',
            x: nx,
            y: ny,
            time: segEndTime,
            pitch: nextPitch,
            oldPitch: ray.pitch,
            power: ray.power,
            stalk,
          });
          queue.push({
            x: nx,
            y: ny,
            dir: outDir,
            pitch: nextPitch,
            power: ray.power,
            step: ray.step + 1,
            time: segEndTime,
            branchId: ray.branchId,
          });
        } else if (stalk.type === 'splitter') {
          events.push({ type: 'splitter', x: nx, y: ny, time: segEndTime, pitch: ray.pitch, power: ray.power, stalk });
          let outDirs;
          const r = stalk.rot % 3;
          if (r === 0) outDirs = [(ray.dir + 3) % 4, (ray.dir + 1) % 4]; // T: left & right
          else if (r === 1) outDirs = [ray.dir, (ray.dir + 1) % 4]; // straight & right
          else outDirs = [ray.dir, (ray.dir + 3) % 4]; // straight & left

          for (const od of outDirs) {
            queue.push({
              x: nx,
              y: ny,
              dir: od,
              pitch: ray.pitch,
              power: ray.power,
              step: ray.step + 1,
              time: segEndTime,
              branchId: branchCounter++,
            });
          }
        } else if (stalk.type === 'amp') {
          const boosted = Math.min(3, ray.power + 1);
          events.push({ type: 'amp', x: nx, y: ny, time: segEndTime, pitch: ray.pitch, power: boosted, stalk });
          queue.push({
            x: nx,
            y: ny,
            dir: ray.dir,
            pitch: ray.pitch,
            power: boosted,
            step: ray.step + 1,
            time: segEndTime,
            branchId: ray.branchId,
          });
        }
      } else {
        // Keep flowing straight!
        queue.push({
          x: nx,
          y: ny,
          dir: ray.dir,
          pitch: ray.pitch,
          power: ray.power,
          step: ray.step + 1,
          time: segEndTime,
          branchId: ray.branchId,
        });
      }
    }

    // Aggregate yields across all struck nodes (each node pays its best strike per measure)
    let sap = 0;
    let tone = 0;
    let harmony = 0;
    let bellHits = 0;

    for (const rec of hitNodes.values()) {
      sap += rec.yield.sap;
      tone += rec.yield.tone;
      harmony += rec.yield.harmony;
      if (rec.yield.bellHit) bellHits++;
    }

    // Harmonic chord bonus when multiple pitches ring together in one measure!
    const distinctPitches = pitchesOnNodes.size;
    let chordType = null; // null | 'duet' | 'triad'
    if (distinctPitches >= 3) {
      chordType = 'triad';
      harmony += 16;
      tone += 2;
      sap += 1;
    } else if (distinctPitches === 2) {
      chordType = 'duet';
      harmony += 8;
    }

    // Sort events by time for crisp musical playback
    events.sort((a, b) => a.time - b.time);
    const totalDuration = segments.reduce((m, s) => Math.max(m, s.endTime), 0.25);

    return {
      segments,
      events,
      hitNodes,
      safeTiles,
      distinctPitches,
      chordType,
      totals: { sap, tone, harmony, bellHits },
      totalDuration,
    };
  };

  MP.reflectMirror = reflectMirror;
})(window);
