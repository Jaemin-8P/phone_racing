// 맵 화면 만들기: 하늘·빛 → 땅 → 길과 길가 → 시설 → 건물 → 나무 → 명물. 부분별 코드는 js/world/ 에 있다. 차 모양은 js/carmodel.js
import * as THREE from 'three';
import { toV3, Occ, Cutaway } from './world/kit.js';
import { addSky, Rain } from './world/sky.js';
import { loadTextures, makeMats } from './world/mats.js';
import { buildLand } from './world/land.js';
import { buildRoadside } from './world/roadside.js';
import { buildStadium, buildLamps, buildHalos } from './world/stadium.js';
import { buildTown, Town } from './world/town.js';
import { planMarks, buildMarks } from './world/marks.js';
import { buildPlants } from './world/plants.js';
import { restPlan, restMouth, buildRest } from './world/rest.js';
import { Mirror } from './world/mirror.js';
import { loadCity, loadTerrain, loadPhoto } from './data/geo.js';
import { racingLine } from './bot.js';

export { toV3 };
const loadSat = async (key) => { let url; try { url = URL.createObjectURL(await loadPhoto(key)); const t = await new THREE.TextureLoader().loadAsync(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; } catch (e) { return null; } finally { if (url) URL.revokeObjectURL(url); } };

// 맵에 필요한 파일을 미리 받아 둔다(차고에서 맵을 고르는 순간 부르면 출발이 빨라진다)
export const preload = (def) => Promise.all([loadTextures(), def.ter ? loadTerrain(def.key) : null, def.osm ? loadCity(def.osm) : null]);

export async function buildWorld(scene, track, renderer, opt = {}) {
  const def = track.def, root = new THREE.Group(), t0 = performance.now(), marks = [];
  const [tex, ter, city, sat] = await Promise.all([loadTextures(), def.ter ? loadTerrain(def.key) : null, def.osm ? loadCity(def.osm) : null, def.ter ? loadSat(def.key) : null]);
  const lap = (n) => marks.push([n, Math.round(performance.now() - t0)]); lap('파일');
  scene.add(root);
  if (def.theme === 'cyber') { def.glowSky = [0x5a2a6a, 0.32]; def.envLights = [[8, 9, -5, .4, 10, 1.2, 0xff2d8a, 7], [-8, 8, 4, .4, 9, 1.2, 0x19e6ff, 7], [7, 13, 8, .4, 8, 3, 0x8a5bff, 5], [-7, 14, -9, .4, 7, 3, 0xffa030, 4], [0, 22, 0, 14, .4, 14, 0x503a80, 0.6]]; } else if (def.cls === 'city' || def.land === 'city') def.glowSky = [0xd09a68, 0.10];
  const sky = addSky(root, scene, def, renderer, opt); lap('하늘');
  if (sky.time !== 'night') { /* 낮에는 도시 불빛 번짐이 없다 */ }
  track.rain = sky.wet;
  const N = track.N, S = track.samples, hw = S[0].hw, uTime = { value: 0 }, lods = [], ctx = { root, scene, renderer, track, def, sky, tex, ter, city, sat, uTime, lods, halos: [], line: opt.line || (def.cls === 'f1' || def.cls === 'free' ? racingLine(track, 1.9) : null) };
  // 밤 불빛: 서킷은 높은 조명탑, 도시는 가로등, 산길은 드문 가로등
  const wm = S.reduce((a, s, i) => a + Math.max(track.wallL[i], track.wallR[i]), 0) / N, lampOn = sky.lamp;
  if (lampOn > 0.05) {
    if (def.cls === 'f1' || def.cls === 'free') { const off = Math.max(hw + 9, Math.min(26, wm + 2)); if (lampOn > 0.5) { ctx.masts = { sp: 48, off, h: 17 }; ctx.lamp = new THREE.Vector4(48, off, 17, 1.35 * lampOn); ctx.lampC = new THREE.Vector3(1.0, 0.95, 0.86); } }
    else if (def.edge === 'city') { const cy = def.theme === 'cyber'; ctx.lamp = new THREE.Vector4(48, hw + 0.2, 8.2, (cy ? 0.55 : 1.0) * lampOn); ctx.lampC = cy ? new THREE.Vector3(0.72, 0.62, 1.0) : new THREE.Vector3(1.0, 0.72, 0.42); }
    else if (def.edge === 'touge') { ctx.lamp = new THREE.Vector4(480, hw + 0.6, 6.4, 1.1 * lampOn); ctx.lampC = new THREE.Vector3(1.0, 0.86, 0.62); }
    else { ctx.lamp = new THREE.Vector4(60, hw + 2.4, 11, 1.0 * lampOn); ctx.lampC = new THREE.Vector3(1.0, 0.80, 0.52); }
  }
  if (def.edge === 'city') ctx.lampPosts = { sp: 48, off: hw + 2.4, h: 8.2, col: def.theme === 'cyber' ? 0xb8a8ff : 0xffc68a, halo: 5 }; else if (def.edge === 'touge') ctx.lampPosts = { sp: 480, off: hw + 2.8, h: 6.4, col: 0xffe0b0, halo: 7 }; else if (def.edge === 'highway') ctx.lampPosts = { sp: 120, off: hw + 4.6, h: 11, col: 0xffd8a0, halo: 7, one: 0 };
  ctx.streetGlow = def.theme === 'cyber' ? new THREE.Vector3(0.55, 0.22, 0.75).multiplyScalar(0.8 * lampOn) : new THREE.Vector3(1.0, 0.72, 0.42).multiplyScalar((def.edge === 'city' || def.edge === 'street' ? 0.42 : 0.12) * lampOn); ctx.treeGlow = lampOn > 0.3 && def.edge !== 'touge' ? ctx.streetGlow.clone().multiplyScalar(0.8) : null;
  if (def.theme === 'cyber' && sky.wet > 0.2 && opt.mirror !== false) ctx.mirror = new Mirror(renderer, S[0].z);
  const mats = ctx.mats = makeMats(ctx), glows = {}; ctx.glow = (c, k) => glows[c + '|' + k] ||= mats.keepExtra(new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
  // 길이 차지하는 폭(벽 밖 인도·반대편 차로까지)
  const far = def.edge === 'city' ? 3.0 : def.edge === 'touge' ? 0.3 : 0.3; ctx.outL = Float32Array.from(track.wallL, (w) => w + (def.edge === 'highway' ? 0.75 + def.w + 2.4 + 1.4 : far)); ctx.outR = Float32Array.from(track.wallR, (w) => w + (def.edge === 'highway' ? 0.9 : far));
  track.outL = Float32Array.from(track.wallL, (w) => w + (def.edge === 'highway' ? 0.75 + def.w + 2.4 + 0.3 : 0)); track.outR = Float32Array.from(track.wallR, (w) => w);
  ctx.clear = { 1: new Float32Array(N), [-1]: new Float32Array(N) };
  ctx.pads = restPlan(track); ctx.noRail = restMouth(track, ctx.pads); ctx.land = buildLand(ctx); lap('땅');
  Object.assign(ctx, buildRoadside(ctx)); lap('길');
  ctx.occ = new Occ(); ctx.occB = new Occ(); ctx.stadium = buildStadium(ctx); planMarks(ctx); lap('시설');      // 관중석·피트가 자리를 잡고, 그 다음 명물, 그 다음 건물
  buildLamps(ctx);
  buildTown(ctx); lap('건물');
  if (def.edge === 'highway') ctx.townExtra = new Town(ctx, 700);
  buildMarks(ctx); if (def.edge === 'highway') buildRest(ctx); lap('명물');
  buildPlants(ctx); lap('나무');
  buildHalos(ctx);
  const rain = sky.rain > 0 ? new Rain(root, sky.rain, new THREE.Vector3(...sky.horC.clone().multiplyScalar(sky.night ? 6 : 1.25).toArray()).addScalar(sky.night ? 0.12 : 0.05)) : null;
  root.traverse((o) => { if (o.isLight) o.layers.enable(1); }); const cut = new Cutaway(root);      // cut: 위에서 볼 때 길을 가리는 것 잘라 내기
  let lx = 1e9, lz = 1e9, lk = 1;
  const sun = sky.sun, sdir = sky.dir, sx = new THREE.Vector3(), sy = new THREE.Vector3(), c = new THREE.Vector3(), vel = new THREE.Vector3();
  sx.crossVectors(new THREE.Vector3(0, 1, 0), sdir).normalize(); sy.crossVectors(sdir, sx);
  return {
    root, sun, cut, night: sky.night || sky.lamp > 0.6, exposure: sky.exp, fog: scene.fog, sky, ctx, times: marks, wet: sky.wet, rainAmt: sky.rain,
    animate(t, dt, cam, v) { uTime.value = t % 3600; for (const f of ctx.anim || []) f(t, dt, cam); if (rain && cam) rain.update(dt, cam.position, v || vel); if (cam && Math.hypot(cam.position.x - lx, cam.position.z - lz) > 6) { lx = cam.position.x; lz = cam.position.z; for (const l of lods) { const d = Math.hypot(l.x - lx, l.z - lz); l.m.visible = d >= l.near && d < (l.far || 1e9) * (l.fix ? 1 : lk); } } if (ctx.waterMesh && cam) ctx.waterMesh.position.y = ctx.land.sea; },
    // 그림자는 차 앞쪽 160m만 선명하게. 그림자 점 간격에 맞춰 옮겨서 가장자리가 떨리지 않게 한다
    follow(pos, fx = 0, fz = 0) { const q = 160 / sun.shadow.mapSize.x; c.set(pos.x + fx * 48, pos.y, pos.z + fz * 48); const a = Math.round(c.dot(sx) / q) * q - c.dot(sx), b = Math.round(c.dot(sy) / q) * q - c.dot(sy); c.addScaledVector(sx, a).addScaledVector(sy, b); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(sdir, 420); },
    // 자세함 1(기본) ~ 0.4: 느린 그래픽에서 나무·소품이 보이는 거리를 줄인다
    detail(k) { lk = 0.35 + 0.65 * k; if (ctx.uD1) ctx.uD1.value = 45 + 60 * k; lx = 1e9; },
    prerender(r, sc, cam) { if (ctx.mirror) ctx.mirror.render(r, sc, cam); },
    signal(n) { if (ctx.signal) ctx.signal.count = n * 2; },      // 출발 문의 빨간불을 n개 켠다
    mirrorPass(on) { if (ctx.mirror) ctx.mirror.uniforms.uMirK.value = on ? 0 : 0.9; },      // 백미러를 그리는 동안은 바닥 반사를 끈다(반사 그림이 앞쪽 카메라 기준이라)
    // 맵을 바꿀 때 메모리 비우기
    dispose() {
      scene.remove(root); cut.dispose(); const seen = new Set();
      root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); } if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!seen.has(m)) { seen.add(m); for (const k of ['map', 'emissiveMap', 'alphaMap', 'roughnessMap']) if (m[k] && m[k] !== tex.trees) m[k].dispose(); m.dispose(); } });
      mats.dispose(); sky.dispose(); if (sat) sat.dispose(); if (ctx.mirror) ctx.mirror.dispose();
      scene.environment = null; scene.fog = null;
    },
    spacing: track.spacing,
  };
}
