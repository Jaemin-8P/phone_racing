// 맵 화면 만들기: 하늘·빛 + 길(노면·선) + 테마(서킷·숲산·도시). 차 모양은 js/carmodel.js
import * as THREE from 'three';
import { toV3, strip, canvasTex, grain, rng, noise2 } from './world/kit.js';
import { addMood } from './world/moods.js';
import { buildCircuit } from './world/circuit.js';
import { buildForest } from './world/forest.js';
import { buildCity } from './world/city.js';

export { toV3 };

// ── 노면 무늬. 가로 4m × 세로 4m 가 한 장
const ROAD = {
  asphalt: { base: [94, 92, 91], spread: 28, blotch: 12, rough: 0.94 },
  oldroad: { base: [98, 96, 94], spread: 34, blotch: 34, rough: 0.96, cracks: 7 },
  wet: { base: [44, 47, 50], spread: 16, blotch: 26, rough: 0.22, metal: 0.0, cracks: 4 },
  concrete: { base: [150, 147, 140], spread: 20, blotch: 24, rough: 0.92, slab: true },
  dirt: { base: [158, 124, 80], spread: 44, blotch: 60, rough: 1, ruts: true },
  cobble: { base: [96, 88, 80], spread: 18, blotch: 10, rough: 0.85, stones: true },
  leaves: { leaves: true, rough: 1 },
};
function roadTex(type) {
  const R = ROAD[type] || ROAD.asphalt, S = 512;
  return canvasTex(S, S, (g) => {
    const r = rng(31);
    if (R.leaves) {                                       // 낙엽: 투명한 바탕에 잎만
      const pal = ['#c8501a', '#e08a22', '#a93a17', '#d9a62e', '#8a5a22'];
      for (let k = 0; k < 1500; k++) { g.save(); g.translate(r() * S, r() * S); g.rotate(r() * 6.28); g.globalAlpha = 0.75 + r() * 0.25; g.fillStyle = pal[(r() * pal.length) | 0]; const s = 4 + r() * 7; g.beginPath(); g.ellipse(0, 0, s, s * 0.55, 0, 0, 6.28); g.fill(); g.restore(); }
      return;
    }
    grain(g, S, S, R.base, R.spread, 7, R.blotch);
    if (R.cracks) for (let k = 0; k < R.cracks; k++) { g.strokeStyle = 'rgba(30,28,26,0.55)'; g.lineWidth = 1 + r() * 1.6; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let n = 0; n < 14; n++) { x += (r() - 0.5) * 60; y += r() * 40 - 8; g.lineTo(x, y); } g.stroke(); }
    if (R.slab) { g.strokeStyle = 'rgba(70,68,64,0.8)'; g.lineWidth = 4; g.strokeRect(1, 1, S - 2, S - 2); }
    if (R.stones) for (let y = 0; y < 16; y++) for (let x = -1; x < 16; x++) { const k = 116 + r() * 60; g.fillStyle = `rgb(${k},${k * 0.93 | 0},${k * 0.84 | 0})`; g.beginPath(); g.roundRect(x * 32 + (y % 2 ? 16 : 0) + 2, y * 32 + 2, 27, 27, 7); g.fill(); }
  }, { aniso: 16 });
}
// 젖은 길: 물이 고인 곳은 거울처럼 매끈하게(하늘이 비친다)
function puddles() {
  const n = noise2(77), S = 256;
  return canvasTex(S, S, (g) => { const im = g.createImageData(S, S); for (let i = 0; i < S * S; i++) { const x = i % S / S, y = ((i / S) | 0) / S, f = (a, b) => n(a * 5 + 30, b * 3 + 30), v = (f(x, y) * (1 - x) + f(x - 1, y) * x) * (1 - y) + (f(x, y - 1) * (1 - x) + f(x - 1, y - 1) * x) * y, k = v > 0.55 ? 14 : v > 0.47 ? 14 + (0.55 - v) * 1400 : 126; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = k; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); }, { srgb: false });
}
function roadMat(type, extra = {}) {
  const R = ROAD[type] || ROAD.asphalt;
  if (type === 'wet') extra = { ...extra, roughness: 1, roughnessMap: puddles() };
  return new THREE.MeshStandardMaterial({ map: roadTex(type), roughness: R.rough, metalness: R.metal || 0, transparent: !!R.leaves, alphaTest: R.leaves ? 0.35 : 0, ...extra });
}

export function buildWorld(scene, track, renderer) {
  const { samples: S, N, half, def, spacing } = track;
  const root = new THREE.Group();
  scene.add(root);
  const mood = addMood(root, def.mood, renderer);
  scene.environment = mood.env; scene.environmentIntensity = mood.M.env; scene.fog = mood.fog;
  const night = !!mood.M.night;
  const ctx = { night, renderer, lineMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }) };

  // ── 길
  const base = def.surface || 'asphalt';
  const COLS = track.hilly ? 8 : 1;
  const road = new THREE.Mesh(strip(track, -half, half, 0.02, { cols: COLS }), roadMat(base));
  road.receiveShadow = true; root.add(road);
  if (base === 'dirt') {                                  // 흙길: 바퀴가 지나간 두 줄은 더 다져져 어둡다
    const rut = new THREE.MeshStandardMaterial({ map: road.material.map, color: 0xbfa98c, roughness: 1, transparent: true, opacity: 0.42, polygonOffset: true, polygonOffsetFactor: -1 });
    for (const o of [-3.1, -1.7, 1.0, 2.3]) { const m = new THREE.Mesh(strip(track, (i) => o + Math.sin(i * 0.05) * 0.5, (i) => o + 0.55 + Math.sin(i * 0.05 + 0.4) * 0.5, 0.026), rut); m.receiveShadow = true; root.add(m); }
  }
  for (const type of new Set((def.zones || []).map((z) => z.type))) {   // 낙엽·돌길 같은 구간
    const m = new THREE.Mesh(strip(track, -half, half, type === 'leaves' ? 0.032 : 0.024, { cols: COLS, include: (i) => track.zone[i] && track.zone[i].type === type }), roadMat(type, { polygonOffset: true, polygonOffsetFactor: -1 }));
    m.receiveShadow = true; root.add(m);
  }
  // 선
  const paint = (a, b, hex, include, lift = 0.03) => root.add(new THREE.Mesh(strip(track, a, b, lift, { color: (i, c) => c.setHex(hex), include }), ctx.lineMat));
  if (base !== 'dirt') {
    const dry = (i) => !(track.zone[i] && track.zone[i].type === 'cobble');
    if (def.kerb || def.key !== 'oldtown') for (const s of [1, -1]) paint(s * (half - 0.5), s * (half - 0.32), night ? 0xffffff : 0xf0f0ee, dry);
    if (def.cls === 'forest') { paint(-0.18, -0.06, 0xe8b21c); paint(0.06, 0.18, 0xe8b21c); }
    if (def.cls === 'city' && def.key !== 'oldtown') { paint(-0.07, 0.07, 0xf2f2f0, (i) => i % 5 < 3); if (def.width > 12) for (const o of [-half / 2 - 0.05, half / 2 - 0.05]) paint(o, o + 0.1, 0xe6e6e4, (i) => i % 6 < 2); }
  }
  // 출발선(체크무늬)
  {
    const t = canvasTex(160, 20, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 10, y * 10, 10, 10); } }, { mip: true });
    t.magFilter = THREE.NearestFilter;
    const s0 = S[0], m = new THREE.Mesh(new THREE.PlaneGeometry(2, half * 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    t.center.set(0.5, 0.5); t.rotation = Math.PI / 2;
    const g = new THREE.Group(); m.rotation.x = -Math.PI / 2; g.add(m); g.rotation.order = 'YZX';
    g.position.copy(toV3(s0.x, s0.y, s0.z + 0.036)); g.rotation.y = Math.atan2(s0.ty, s0.tx); g.rotation.z = Math.atan(s0.sl); root.add(g);
  }

  const theme = { circuit: buildCircuit, forest: buildForest, city: buildCity, harbor: buildCity }[def.theme] || buildCircuit;
  const info = theme(root, track, ctx) || {};

  return {
    root, sun: mood.sun, night, exposure: mood.M.exp, fog: mood.fog, heightAt: info.heightAt,
    animate: info.animate || (() => {}),
    // 그림자는 차 주변만 선명하게: 해가 차를 따라다닌다
    follow(pos) { mood.sun.target.position.copy(pos); mood.sun.position.copy(pos).addScaledVector(mood.sunDir, 300); },
    // 맵을 바꿀 때 메모리 비우기
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        if (o.geometry) o.geometry.dispose();
        if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { for (const k of ['map', 'emissiveMap', 'alphaMap', 'roughnessMap']) if (m[k]) m[k].dispose(); m.dispose(); }
        if (o.isDirectionalLight && o.shadow.map) o.shadow.map.dispose();
      });
      if (mood.rt) mood.rt.dispose();
      scene.environment = null; scene.fog = null;
    },
    spacing,
  };
}
