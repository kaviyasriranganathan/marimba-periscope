(function (global) {
  'use strict';

  const MP = (global.MP = global.MP || {});

  // Tool catalog & costs
  MP.TOOLS = {
    select: { id: 'select', label: 'Turn', cost: {} },
    mirror: { id: 'mirror', label: 'Mirror', cost: { sap: 2 }, stalkType: 'mirror' },
    prism: { id: 'prism', label: 'Pitch Prism', cost: { tone: 3 }, stalkType: 'prism' },
    splitter: { id: 'splitter', label: 'Splitter', cost: { sap: 2, tone: 2 }, stalkType: 'splitter' },
    amp: { id: 'amp', label: 'Amplifier', cost: { sap: 2, tone: 4 }, stalkType: 'amp' },
    reclaim: { id: 'reclaim', label: 'Prune', cost: {} },
  };

  MP.PITCH_INFO = [
    { id: 0, name: 'LOW', note: 'C4', color: '#e87747', glow: 'rgba(232,119,71,0.55)', soft: '#ffbe9c', role: 'Waters Reed Growers (+Sap)' },
    { id: 1, name: 'MID', note: 'E4', color: '#43c5b2', glow: 'rgba(67,197,178,0.55)', soft: '#aef2e8', role: 'Rings Marimba Chimes (+Tone)' },
    { id: 2, name: 'HIGH', note: 'A4', color: '#6f9cf7', glow: 'rgba(111,156,247,0.55)', soft: '#bfd5ff', role: 'Charges Clarity Crystals (+Harmony)' },
  ];

  // Visual palettes for each amphitheater
  MP.THEMES = {
    dawn: {
      name: 'Terrace of Dawn',
      skyTop: '#2a1d19',
      skyMid: '#7d4c36',
      skyBot: '#d9985f',
      sunColor: 'rgba(255, 224, 152, 0.36)',
      sunX: 0.78,
      sunY: 0.14,
      tierColors: ['#6e4835', '#5c3b2b', '#4b2f22', '#3a241a'],
      stageBorder: '#c9933f',
      tileA: '#e5d1b2',
      tileB: '#dcc5a1',
      tileEdge: '#9e784f',
      tileRim: '#5c3c24',
      foliage: '#5d8452',
      foliageLight: '#82aa6e',
      lantern: '#ffcf73',
      isNight: false,
    },
    rosewood: {
      name: 'Sunken Rosewood Bowl',
      skyTop: '#21130e',
      skyMid: '#5e2f20',
      skyBot: '#b86839',
      sunColor: 'rgba(255, 184, 102, 0.32)',
      sunX: 0.24,
      sunY: 0.12,
      tierColors: ['#5a2e22', '#4a241a', '#3a1b14', '#2b130e'],
      stageBorder: '#d9a441',
      tileA: '#d9b58f',
      tileB: '#cc9f74',
      tileEdge: '#805232',
      tileRim: '#3f2214',
      foliage: '#4c7246',
      foliageLight: '#739e62',
      lantern: '#ffd478',
      isNight: false,
    },
    starlit: {
      name: 'Starlit Canyon Shell',
      skyTop: '#0e1628',
      skyMid: '#1d2d4a',
      skyBot: '#354865',
      sunColor: 'rgba(130, 188, 255, 0.22)',
      sunX: 0.65,
      sunY: 0.13,
      tierColors: ['#2a3548', '#222b3c', '#1a2130', '#131926'],
      stageBorder: '#d8ad56',
      tileA: '#cad0d8',
      tileB: '#b8c1cc',
      tileEdge: '#667589',
      tileRim: '#2e3a4d',
      foliage: '#38635a',
      foliageLight: '#589182',
      lantern: '#ffe294',
      isNight: true,
    },
  };

  // Two handcrafted percussion chambers (10 columns x 6 rows)
  // Complete both chambers by finding a safer route past patrolling sentries to the Exit!
  MP.LEVELS = [
    {
      id: 0,
      title: 'Chamber I: Terrace of Dawn',
      shortTitle: 'Chamber I: Dawn',
      theme: 'dawn',
      cols: 10,
      rows: 6,
      maxMeasures: 14,
      startTone: 4,
      startSap: 5,
      startHarmony: 10,
      playerStart: { x: 0, y: 5 },
      exit: { x: 9, y: 0 },
      sentries: [
        {
          waypoints: [
            { x: 3, y: 4 },
            { x: 3, y: 1 },
            { x: 6, y: 1 },
            { x: 6, y: 4 },
          ],
          speed: 1.45,
          visionRange: 2.6,
        },
      ],
      emitters: [
        { x: 0, y: 3, dir: 0, pitch: 0, fixed: false },
      ],
      nodes: [
        { x: 2, y: 3, type: 'reed' },
        { x: 6, y: 1, type: 'chime' },
        { x: 8, y: 3, type: 'crystal' },
        { x: 8, y: 4, type: 'bell', reqPitch: null },
        { x: 5, y: 2, type: 'pillar' },
        { x: 1, y: 4, type: 'pillar' },
      ],
      stalks: [
        { x: 4, y: 3, type: 'prism', rot: 0, fixed: false, hintPulse: true },
        { x: 4, y: 1, type: 'prism', rot: 1, fixed: false },
      ],
      goals: [
        { id: 'exit', kind: 'exit', label: 'Reach Exit', target: 1, icon: '⚑' },
      ],
      tip: 'Click a prism to rotate the beam, follow the green safe corridor, and time your movement past the sentry to reach the Exit (⚑)!',
    },
    {
      id: 1,
      title: 'Chamber II: Rosewood Bowl',
      shortTitle: 'Chamber II: Rosewood',
      theme: 'rosewood',
      cols: 10,
      rows: 6,
      maxMeasures: 16,
      startTone: 5,
      startSap: 6,
      startHarmony: 8,
      playerStart: { x: 0, y: 5 },
      exit: { x: 9, y: 1 },
      sentries: [
        {
          waypoints: [
            { x: 2, y: 4 },
            { x: 2, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 4 },
          ],
          speed: 2.0,
          visionRange: 2.9,
        },
        {
          waypoints: [
            { x: 5, y: 1 },
            { x: 8, y: 1 },
            { x: 8, y: 4 },
            { x: 5, y: 4 },
          ],
          speed: 1.9,
          visionRange: 2.8,
        },
        {
          waypoints: [
            { x: 3, y: 3 },
            { x: 7, y: 3 },
          ],
          speed: 2.2,
          visionRange: 2.6,
        },
        {
          waypoints: [
            { x: 8, y: 0 },
            { x: 8, y: 2 },
            { x: 9, y: 2 },
            { x: 9, y: 0 },
          ],
          speed: 1.8,
          visionRange: 2.5,
        },
      ],
      emitters: [
        { x: 0, y: 2, dir: 0, pitch: 0, fixed: false },
      ],
      nodes: [
        { x: 2, y: 2, type: 'reed' },
        { x: 5, y: 0, type: 'chime' },
        { x: 7, y: 0, type: 'bell', reqPitch: 1 },
        { x: 5, y: 4, type: 'crystal' },
        { x: 7, y: 4, type: 'bell', reqPitch: 2 },
        { x: 8, y: 2, type: 'reed' },
        { x: 2, y: 5, type: 'chime' },
        { x: 3, y: 4, type: 'pillar' },
        { x: 6, y: 2, type: 'pillar' },
        { x: 8, y: 5, type: 'crystal' },
        { x: 1, y: 3, type: 'hazard' },
        { x: 1, y: 5, type: 'hazard' },
        { x: 3, y: 1, type: 'hazard' },
        { x: 4, y: 5, type: 'hazard' },
        { x: 6, y: 3, type: 'hazard' },
        { x: 7, y: 2, type: 'hazard' },
        { x: 8, y: 3, type: 'hazard' },
        { x: 1, y: 4, type: 'unstable' },
        { x: 3, y: 2, type: 'unstable' },
        { x: 5, y: 2, type: 'unstable' },
        { x: 6, y: 4, type: 'unstable' },
        { x: 9, y: 2, type: 'unstable' },
        { x: 3, y: 0, type: 'dampener', phase: 0, period: 3.4 },
        { x: 5, y: 3, type: 'dampener', phase: 1.7, period: 3.4 },
      ],
      stalks: [
        { x: 1, y: 2, type: 'prism', rot: 0, fixed: false },
        { x: 4, y: 2, type: 'splitter', rot: 0, fixed: false },
        { x: 4, y: 0, type: 'prism', rot: 0, fixed: false },
        { x: 4, y: 4, type: 'prism', rot: 1, fixed: false },
        { x: 6, y: 0, type: 'prism', rot: 2, fixed: false },
        { x: 7, y: 5, type: 'mirror', rot: 3, fixed: false },
      ],
      goals: [
        { id: 'exit', kind: 'exit', label: 'Reach Exit', target: 1, icon: '⚑' },
      ],
      tip: 'Chamber II: Quick decisions! Dodge 7 acoustic hazards and 4 faster sentries—rotate the 6 prism stalks and strike chimes (Space) to distract patrols.',
    },
  ];

  // Endless Encore generator (scales softly after beating Stage 3)
  MP.createEndlessLevel = function (roundNum) {
    const base = MP.LEVELS[(roundNum - 1) % MP.LEVELS.length];
    return {
      id: 100 + roundNum,
      title: `Encore Amphitheater #${roundNum}`,
      shortTitle: `Encore #${roundNum}`,
      theme: roundNum % 3 === 0 ? 'starlit' : roundNum % 2 === 0 ? 'rosewood' : 'dawn',
      cols: base.cols,
      rows: base.rows,
      maxMeasures: base.maxMeasures + 2,
      startTone: base.startTone + 2,
      startSap: base.startSap + 2,
      startHarmony: 0,
      isEndless: true,
      emitters: base.emitters.map((e) => ({ ...e })),
      nodes: base.nodes.map((n) => ({ ...n })),
      stalks: base.stalks.map((s) => ({ ...s, hintPulse: false })),
      goals: [
        { id: 'harmony', kind: 'harmony', label: 'Harmony', target: 100, icon: '✦' },
        { id: 'bell', kind: 'bellHits', label: 'Ring Bells', target: 4 + roundNum, icon: '🔔' },
        { id: 'chords', kind: 'chords', label: 'Full Chords', target: 2 + Math.floor(roundNum / 2), icon: '♫' },
      ],
      tip: 'Free Encore! Chase big chords and higher Harmony.',
    };
  };
})(window);
