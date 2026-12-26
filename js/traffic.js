// 고속도로의 다른 차들: 차선을 지키고, 앞차에 맞춰 속도를 줄이고, 가끔 깜빡이를 켜고 차선을 바꾼다. 반대편 차들은 화면용
// 멀티플레이(34차): 방장 컴퓨터(net 'host')만 차들을 움직이고, 어디에 있는지 가까운 차는 1초에 6번쯤 모두에게 알려 준다. 손님(net 'guest')은 그 사이를 이어 그린다. 그래서 모두에게 같은 차가 같은 자리에 보인다.
// 누가 다른 차를 박으면 그 사람 화면에서 바로 밀리고, 얼마나 밀었는지를 방장에게 알려서 모두의 화면에서 똑같이 밀린다
import * as THREE from 'three';
import { carKit, PAINTS } from './world/cars.js';
import { roadZ } from './world/kit.js';
import { hitBox, pushOut } from './physics/walls.js';
import { TRAFFIC_PLATES as TP, PLATE_W, PLATE_H, plateTexture } from './brands.js';
import { patch } from './world/kit.js';
import { NF } from './room.js';

// 차종마다 달리는 속도 범위(km/h): [느긋한 사람, 급한 사람]. 왼쪽 차로일수록 급한 사람이 많다(25차)
const PACE = { sedan: [86, 140], hatch: [82, 128], suv: [84, 130], van: [80, 118], pickup: [76, 104], truck: [72, 90], bus: [86, 104] };
const KINDS = Object.keys(PACE), NEAR = 42, PL = 64, SLOTS = 96, BACK = 260, FRONT = 1150, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);       // NEAR: 이 거리(m) 안의 차만 자세한 모양, SLOTS: 멀티플레이에서 길 위에 둘 수 있는 차, BACK·FRONT: 달리는 사람 둘레로 차가 있는 범위(m)
export class Traffic {
  constructor(root, track, { count = 30, night = false } = {}) {
    this.count = count;
    this.t = track; this.on = true; this.list = []; this.near = []; this.hits = 0; const hw = track.samples[0].hw;
    const LN = this.LN = track.def.lanes || 4; this.lanes = Array.from({ length: LN }, (_, i) => (1 - (2 * i + 1) / LN) * hw); this.mood = [[0.55, 1], [0.34, 0.88], ...(LN > 4 ? [[0.22, 0.74]] : []), [0.12, 0.62], [0, 0.45]];                 // 차로마다 급한 정도(1차로가 가장 급하다). 32차에서 4차로 → 5차로
    this.opp = Array.from({ length: LN }, (_, i) => 0.35 + (i + 0.5) * track.def.w / LN);                                     // 반대편 차로: 중앙분리대에서 떨어진 거리
    this.s = 0; const n = SLOTS + 20; this.mesh = {}; this.root = root;
    const inst = (geo, mat, n) => { const g = new THREE.BufferGeometry(); for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]); g.setIndex(geo.index); const st = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('iS', st); const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); for (const q of [m.instanceMatrix, m.instanceColor, st]) q.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.userData.st = st; root.add(m); return m; };
    for (const k of KINDS) { const K = carKit(k); K.night.value = night ? 1 : 0; this.mesh[k] = [inst(K.lo, K.mat(true), n), inst(K.g, K.mat(true), 14)]; }                      // [멀리, 가까이]. iS: 브레이크, 왼쪽·오른쪽 깜빡이, 바퀴 각도(100을 더하면 번진 바퀴)
    { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'); g.filter = 'blur(4px)'; g.fillStyle = '#fff'; g.fillRect(9, 7, 46, 18); const t = new THREE.CanvasTexture(c); this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: 0.52, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), n); this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1; root.add(this.blob); }      // 차 밑의 그늘
    // 번호판: 가까운 차 앞뒤에 차마다 다른 번호(27차)
    { const g = new THREE.PlaneGeometry(0.52, 0.11).rotateY(Math.PI / 2), off = this.pOff = new THREE.InstancedBufferAttribute(new Float32Array(PL * 2), 2); g.setAttribute('iP', off); off.setUsage(THREE.DynamicDrawUsage);
      const m = patch(new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 }), { key: 'plates', noIbl: true, uniforms: { uNp: { value: night ? 0.10 : 0 } }, vs: 'attribute vec2 iP;', vsBegin: `vMapUv = iP + vec2( ( uv.x * ${TP.w - 2}.0 + 1.0 ) / ${PLATE_W}.0, ( uv.y * ${TP.h - 2}.0 + 1.0 ) / ${PLATE_H}.0 );`, fs: 'uniform float uNp;', emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uNp;' });
      this.plates = new THREE.InstancedMesh(g, m, PL); this.plates.frustumCulled = false; this.plates.count = 0; this.plates.receiveShadow = true; this.plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(this.plates); this.L = { 1: new THREE.Matrix4(), [-1]: new THREE.Matrix4().makeRotationY(Math.PI) }; this.pM = new THREE.Matrix4(); }
    this.mode(null);
    this.time = 0; this.M = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YZX'); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.sz = new THREE.Vector3(); this.pb = new THREE.Vector3(); this.c = new THREE.Color();
  }
  make(opp) { return { opp, s: 0, lane: 0, lat: 0, want: 0, v: 25, v0: 25, kind: 'sedan', col: 0, blink: 0, hold: 0, stun: 0, yaw: 0, latV: 0, side: 0, brake: false, hurry: 0.5, ph: 0, roll: 0 }; }
  at(s) { const t = this.t, N = t.N, u = clamp(s / t.spacing, 0, N - 1.001), i = u | 0, f = u - i, a = t.samples[i], b = t.samples[i + 1]; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny, sl: a.sl, i }; }
  // 누가 차들을 움직이는지: null 혼자 달릴 때, 'host' 내가 모두를 위해, 'guest' 방장이 알려 주는 대로. seed: 모두 같은 차종·색이 되게 하는 번호
  mode(net, seed = 0) { this.net = net; this.seed = seed; this.list = []; this.flow = []; this.near = []; this.hits = 0; this.sentAt = new Map(); this.felt = new Map(); this.gave = new Map(); this.newest = -1e9; this.lag = 0.25; this.slow = this.calm = false; for (let i = 0; i < (net ? SLOTS : this.count); i++) this.flow.push(Object.assign(this.make(false), { id: i, gen: 0, off: true, offT: -99, T: -1e9, box: { id: 0, road: true } })); this.list.push(...this.flow); for (let i = 0; i < 20; i++) { const c = this.make(true); this.dress(c, (Math.random() * this.LN) | 0); c.s = -999; this.list.push(c); } }
  // 달리는 사람 둘레 창 안에 차를 고르게 뿌린다. from: 몇 m 앞부터(0이면 아직 아무도 없음: 멀티플레이는 출발 신호가 켜질 때 뿌린다)
  reset(s, from = this.net ? 0 : 130) {
    this.s = s; this.hits = 0; this.near = [];
    for (const c of this.list) { c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; if (c.opp) { this.dress(c, (Math.random() * this.LN) | 0); c.s = s - 300 + Math.random() * 1500; } else if (from && this.net !== 'guest' && c.id < this.count) { this.spawn(c, s + from + Math.random() * (1030 - from), true); if (this.slow) c.v *= 0.35; } else { c.off = true; c.offT = -99; } }
  }
  // seed: 멀티플레이에서는 이 번호로 차종·색·번호판을 정해서 모두에게 같은 차로 보인다
  dress(c, lane, seed) { let q = seed === undefined ? 0 : (seed * 2654435761 + 12345) >>> 0; const R = seed === undefined ? Math.random : () => ((q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296), r = R(); c.off = false; c.lane0 = lane; c.lane = lane; c.no = (R() * TP.n) | 0; c.kind = lane >= this.LN - 2 && r < 0.42 ? (r < 0.20 ? 'truck' : r < 0.31 ? 'bus' : 'pickup') : r < 0.58 ? 'sedan' : r < 0.80 ? 'suv' : r < 0.90 ? 'hatch' : 'van'; c.col = PAINTS[(R() * PAINTS.length) | 0]; if (c.kind === 'bus') c.col = [0xf0f0ee, 0xd8dce0, 0xe8d8b0][(R() * 3) | 0]; if (c.kind === 'truck') c.col = [0xe8e8e4, 0x3a5a9a, 0x9a2f28, 0x2f6a4a][(R() * 4) | 0]; if (c.kind === 'pickup') c.col = [0xf0f0ee, 0xf0f0ee, 0x2f5fa8, 0xbfc2c4][(R() * 4) | 0]; const [m0, m1] = this.mood[lane], P = PACE[c.kind]; c.hurry = m0 + (m1 - m0) * R(); c.ph = R() * 6.28; c.v0 = (P[0] + (P[1] - P[0]) * c.hurry + (R() - 0.5) * 6) / 3.6; c.v = c.v0; c.g = carKit(c.kind); c.lat = c.want = this.lanes[lane]; c.hold = 3 + R() * 12; c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; c.side = 0; }
  spawn(c, s, init) { c.gen = (c.gen + 1) & 31; for (let t = 0; t < 8; t++) { this.dress(c, (Math.random() * this.LN) | 0, this.net ? this.seed + c.id * 37 + c.gen * 4099 : undefined); const q = s + (init ? (Math.random() - 0.5) * 120 : t * 18); if (!this.flow.some((o) => o !== c && !o.off && o.lane === c.lane && Math.abs(o.s - q) < 26)) { c.s = q; return; } } c.s = s + 160; }
  // R: 멀티플레이 방장일 때 달리는 차들 [{ s 길을 따라 몇 m, lat 옆, v, far 멀리 있는 사람 컴퓨터의 차인지 }], now: 경기 시계(초)
  update(dt, car, idx, R, now = 0) {
    const t = this.t, me = t.samples[idx], ps = idx * t.spacing + (car.x - me.x) * me.tx + (car.y - me.y) * me.ty, plat = (car.x - me.x) * me.nx + (car.y - me.y) * me.ny, pv = car.vx * me.tx + car.vy * me.ty, end = (t.N - 1) * t.spacing; this.s = ps; this.time += dt; this.near.length = 0; const cnt = {}; for (const k of KINDS) cnt[k] = [0, 0]; let nb = 0, np = 0;
    if (!this.on) { for (const l of Object.values(this.mesh)) for (const m of l) m.visible = false; this.blob.visible = this.plates.visible = false; return; }
    if (this.net === 'guest') this.glide(dt, now); else { this.bump(this.flow); this.drive(dt, R || [{ s: ps, lat: plat, v: pv }], end); }
    for (const c of this.list) {
      if (c.off) continue;
      if (c.opp) {      // 맞은편: 차로를 바꾸지 않고, 앞차가 느리면 뒤에 붙어 간다
        let gap = 1e9, lv = c.v0; for (const o of this.list) if (o !== c && o.opp && o.lane === c.lane && o.s < c.s) { const g = c.s - o.s - (o.g.L + c.g.L) / 2; if (g < gap) { gap = g; lv = o.v; } }
        const safe = 6 + c.v; let a = clamp((c.v0 - c.v) * 0.7, -2, 1.6); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.v = Math.max(0, c.v + a * dt); c.s -= c.v * dt; if (gap < -0.1 && gap > -4) c.s -= gap * 0.5; if (c.s < ps - 420) c.s = ps + 1100 + Math.random() * 300; }
      else if (Math.abs(c.s - ps) < 26 && c.s > 0) this.near.push(c);
      if (c.s < 2 || c.s > end - 2) continue;
      const q = this.at(c.s), lat = c.opp ? t.wallL[q.i] + 0.75 + this.opp[this.LN - 1 - c.lane] : c.lat, dir = c.opp ? -1 : 1, a = Math.atan2(q.ty * dir, q.tx * dir) + c.yaw + (c.side && c.blink <= 0 ? c.side * 0.035 : 0); c.x = q.x + q.nx * lat; c.y = q.y + q.ny * lat; c.psi = a; c.vx = q.tx * c.v * dir + (c.stun > 0 ? q.nx * c.latV : 0); c.vy = q.ty * c.v * dir + (c.stun > 0 ? q.ny * c.latV : 0); if (this.net === 'host' && !c.opp) { const b = c.box; b.id = 1000 + c.id + c.gen * 100; b.x = c.x; b.y = c.y; b.psi = a; b.vx = c.vx; b.vy = c.vy; b.g = c.g; b.h = q.i; b.want = c.side ? this.lanes[c.next] : c.lat; }
      this.e.set(0, a, Math.atan(q.sl * dir)); this.q.setFromEuler(this.e); this.p.set(c.x, q.z + 0.01, -c.y); this.M.compose(this.p, this.q, this.one); const far = Math.abs(c.s - ps), lod = far < NEAR && cnt[c.kind][1] < 14 ? 1 : 0, m = this.mesh[c.kind][lod], k = cnt[c.kind][lod]++; m.setMatrixAt(k, this.M); m.setColorAt(k, this.c.set(c.col));
      const haz = c.stun > 0, on = (haz || c.side) && this.time * 2.8 % 1 < 0.55; c.roll = (c.roll + c.v * dt / c.g.r) % 6.2832; m.userData.st.setXYZW(k, c.brake && !c.opp ? 1 : 0, on && (haz || c.side > 0) ? 1 : 0, on && (haz || c.side < 0) ? 1 : 0, c.v > 12 ? 100 : c.roll);
      if (far < 65 && np < PL) for (const [px, py, s] of c.g.plates) { const L = this.L[s]; L.setPosition(px, py, 0); this.pM.multiplyMatrices(this.M, L); this.plates.setMatrixAt(np, this.pM); this.pOff.setXY(np++, (TP.x + (c.no % TP.cols) * TP.w) / PLATE_W, 1 - (TP.y + (Math.floor(c.no / TP.cols) + 1) * TP.h) / PLATE_H); }
      if (far < 220) { this.pb.set(0, 0.025, 0).applyQuaternion(this.q).add(this.p); this.M.compose(this.pb, this.q, this.sz.set(c.g.L * 1.26, 1, c.g.W * 1.48)); this.blob.setMatrixAt(nb++, this.M); }
    }
    for (const k of KINDS) for (const e of [0, 1]) { const m = this.mesh[k][e], n = cnt[k][e]; m.count = n; m.visible = n > 0; if (n) for (const a of [m.instanceMatrix, m.instanceColor, m.userData.st]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } } this.blob.count = nb; this.blob.visible = nb > 0; this.blob.instanceMatrix.needsUpdate = true; this.plates.count = np; this.plates.visible = np > 0; this.plates.instanceMatrix.needsUpdate = this.pOff.needsUpdate = true;
  }
  // 차들을 움직인다(혼자이거나 방장일 때). slow: 경기 신호를 기다리는 동안은 앞쪽 차들이 천천히 가다가(출발하자마자 만나게) 출발하면 제 속도를 낸다, calm: 출발 직후에는 뒤에서 차가 오지 않는다
  drive(dt, R, end) {
    const t = this.t, hw = t.samples[0].hw, F = this.flow.filter((c) => !c.off);
    for (const c of F) {
      // 앞차(또는 달리는 사람)와의 거리에 맞춰 속도 조절
      const v0 = c.v0 * (this.slow ? 0.35 : 1) * (1 + 0.035 * Math.sin(this.time * 0.23 + c.ph)); let gap = 1e9, lv = v0; for (const o of F) if (o !== c && Math.abs(o.lat - c.lat) < 2.1) { const g = o.s - c.s - (o.g.L + c.g.L) / 2; if (o.s > c.s && g < gap) { gap = g; lv = o.v; } }
      for (const r of R) if (Math.abs(r.lat - c.lat) < 1.9 && r.s > c.s) { const g = r.s - c.s - (c.g.L + 4.4) / 2; if (g < gap) { gap = g; lv = Math.max(0, r.v); } }
      const safe = 6 + c.v * (1.5 - 0.75 * c.hurry); let a = c.stun > 0 ? -5 : clamp((v0 - c.v) * 0.7, -2, 1.2 + 1.4 * c.hurry); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.brake = a < -1.2; c.v = Math.max(0, c.v + a * dt); c.s += c.v * dt;
      // 차선 바꾸기: 앞이 느리면 추월하러(급한 사람일수록 빨리), 느긋한 사람은 가끔 오른쪽으로. 옆 차선(달리는 사람 포함)이 비었을 때만
      c.hold -= dt; const stuck = gap < safe * 2.6 && lv < v0 - 1.5; if (stuck && c.hurry > 0.4) c.hold = Math.min(c.hold, 1.2 - c.hurry);
      if (c.stun <= 0 && c.side === 0 && c.hold < 0) {
        c.hold = stuck ? 1.5 + Math.random() * 2 : 6 + Math.random() * 14;
        if (stuck || Math.random() < 0.35) { const n = c.lane + (stuck ? (Math.random() < 0.75 ? -1 : 1) : c.hurry < 0.45 ? 1 : Math.random() < 0.5 ? -1 : 1); if (n >= 0 && n < this.LN && !(n < this.LN - 3 && c.kind === 'truck')) { const l = this.lanes[n]; if (!F.some((o) => o !== c && Math.abs((o.side ? this.lanes[o.next] : o.want) - l) < 1 && Math.abs(o.s - c.s) < 24 + 1.6 * Math.max(0, o.s < c.s ? o.v - c.v : c.v - o.v)) && !R.some((r) => Math.abs(r.lat - l) < 3 && Math.abs(r.s - c.s) < 34)) { c.side = Math.sign(l - c.lat); c.next = n; c.blink = 1.3; } } }
      }
      if (c.side) { if (c.blink > 0.0) c.blink -= dt; else { c.want = this.lanes[c.next]; c.lane = c.next; } if (c.want !== c.lat || c.blink > 0) { const d = c.want - c.lat, st = Math.min(Math.abs(d), 1.25 * dt); if (c.blink <= 0) c.lat += Math.sign(d) * st; if (c.blink <= 0 && Math.abs(d) < 0.03) { c.side = 0; c.lat = c.want; } } }
      else if (c.stun > 0) { this.skid(c, dt, hw); if (c.stun <= 0) { c.want = c.lat; c.lane = this.lanes.reduce((b, l, i) => (Math.abs(l - c.lat) < Math.abs(this.lanes[b] - c.lat) ? i : b), 0); c.next = c.lane; c.side = Math.sign(this.lanes[c.lane] - c.lat) || 1; } }
      // 아무도 못 볼 만큼 멀어지면 치운다
      if (c.s > end - 30 || !R.some((r) => c.s > r.s - BACK && c.s < r.s + FRONT)) { c.off = true; c.offT = this.time; }
    }
    // 둘레에 차가 모자란 사람부터, 아무에게도 안 보일 만큼 앞(천천히 가고 있으면 가끔 뒤)에서 새 차가 나타난다
    for (const [r, n] of R.map((r) => [r, F.reduce((n, c) => n + (!c.off && c.s > r.s - BACK && c.s < r.s + FRONT ? 1 : 0), 0)]).sort((a, b) => a[1] - b[1])) {
      if (n >= this.count) continue; const c = this.flow.find((q) => q.off); if (!c) break; const back = r.v < 20 && !this.calm && Math.random() < 0.5, q = back ? r.s - 235 : r.s + 780 + Math.random() * 320;
      if (q > end - 60 || q < 10 || R.some((o) => o !== r && q - o.s < 700 && q - o.s > -220)) continue; this.spawn(c, q); if (back) c.v = c.v0;
    }
  }
  // 세게 받혀서 비상등을 켜고 미끄러지는 차
  skid(c, dt, hw = this.t.samples[0].hw) { c.stun -= dt; c.lat = clamp(c.lat + c.latV * dt, -hw - 1.4, hw - 0.9); c.latV *= Math.exp(-dt * 1.6); c.yaw *= Math.exp(-dt * 1.2); }

  // ── 멀티플레이
  // 방장: 보낼 때가 된 차들을 묶는다. 한 묶음은 NF(16)칸: [-2, 시각, 0, 0, 그리고 3칸씩 네 대]. 달리는 사람 가까이 있는 차는 0.15초마다, 먼 차는 0.6초마다. key: 보내는 길(길마다 따로 센다)
  // 3칸: 번호 0~127 + 몇 번째 차인지(gen) + 처음 차로 + 브레이크 + 비상등 + 깜빡이·차선 바꾸는 중 + 몸통 각도 / 길을 따라 몇 m / 옆 자리(1cm)와 속도(0.05m/s). 사라진 차는 마지막 칸이 -1
  records(key, now, base, R, max = 6) {
    let A = this.sentAt.get(key); if (!A) this.sentAt.set(key, (A = new Float64Array(SLOTS).fill(-99))); const L = [], far = R.filter((r) => r.far);
    for (const c of this.flow) { if (c.off && (c.g === undefined || this.time - c.offT > 2)) continue; const u = (now - A[c.id]) / (c.off ? 0.5 : c.stun > 0 || far.some((r) => Math.abs(c.s - r.s - 60) < 240) ? 0.15 : 0.6); if (u >= 1) L.push([u, c]); }
    if (!L.length) return null; L.sort((a, b) => b[0] - a[0]); if (L.length > max * 4) L.length = max * 4; const out = new Float32Array(NF * Math.ceil(L.length / 4)).fill(-1);
    L.forEach(([, c], k) => { const o = (k >> 2) * NF, q = o + 4 + (k & 3) * 3; if (!(k & 3)) { out[o] = -2; out[o + 1] = now - base; } A[c.id] = now; out[q] = c.id + (c.gen << 7) + (c.lane0 << 12) + (c.brake ? 1 << 15 : 0) + (c.stun > 0 ? 1 << 16 : 0) + ((c.side + 1 + (c.side && c.blink <= 0 ? 3 : 0)) << 17) + ((Math.round(clamp(c.yaw, -0.5, 0.5) * 14) + 7) << 20); out[q + 1] = c.s; out[q + 2] = c.off ? -1 : Math.round((clamp(c.lat, -19, 19) + 20) * 100) * 2048 + Math.min(2047, Math.round(c.v * 20)); });
    return out;
  }
  // 손님: 방장이 보낸 한 묶음. T: 그때의 시각, now: 지금
  take(a, T, now) {
    if (this.net !== 'guest') return; this.newest = Math.max(this.newest, T);
    for (let q = 4; q + 2 < NF; q += 3) {
      const f = a[q]; if (!(f >= 0)) continue; const c = this.flow[f & 127], gen = (f >> 7) & 31, z = a[q + 2]; if (!c || !(a[q + 1] > -1e3)) continue; if (z < 0) { if (gen === c.gen) c.off = true; continue; }
      const fresh = c.off || gen !== c.gen; if (fresh) { c.gen = gen; this.dress(c, Math.min(this.LN - 1, (f >> 12) & 7), this.seed + c.id * 37 + gen * 4099); c.mine = false; c.T = -1e9; } if (T <= c.T || (c.mine && T < c.own && now < c.own + 1.5)) continue;
      const Y = Math.floor(z / 2048) / 100 - 20, m = (f >> 17) & 7, side = (m % 3) - 1, haz = !!(f & 65536), dT = T - c.T; c.W = haz ? (dT < 1 && c.haz ? clamp((Y - c.Y) / dT, -4, 4) * 0.8 : 0) : side && m > 2 ? side * 1.25 : 0; c.goal = side && m > 2 ? this.lanes.reduce((b, l) => ((l - Y) * side > -0.05 && Math.abs(l - Y) < Math.abs(b - Y) ? l : b), Y + side * 9) : null;
      const s0 = c.s, l0 = c.lat; Object.assign(c, { T, S: a[q + 1], Y, V: (z % 2048) / 20, haz, brake: !!(f & 32768), side, blink: m > 2 ? 0 : 1, yaw: (((f >> 20) & 15) - 7) / 14, mine: false, es: 0, el: 0 }); c.stun = haz ? 1 : 0; c.lane = this.lanes.reduce((b, l, i) => (Math.abs(l - Y) < Math.abs(this.lanes[b] - Y) ? i : b), 0); c.next = c.lane; this.put(c, now); if (!fresh && Math.abs(s0 - c.s) < 25) { c.es = s0 - c.s; c.el = l0 - c.lat; c.s = s0; c.lat = l0; }
    }
  }
  // 손님: 마지막으로 들은 모습에서 그동안 하던 대로 갔다고 보고 자리를 정한다. 어긋난 만큼(es, el)은 천천히 없앤다
  put(c, now) { const a = clamp(now - c.T, -0.2, 3), d = c.haz ? 5 : c.brake ? 2.5 : 0, u = d ? Math.min(a, c.V / d) : a; c.v = Math.max(0, c.V - d * u); c.s = c.S + c.V * u - d * u * u / 2 + c.es; let y = c.Y + c.W * Math.min(a, 1); if (c.goal != null && (c.goal - y) * c.side < 0) y = c.goal; c.lat = y + c.el; }
  glide(dt, now) {
    const k = Math.exp(-dt / 0.3), hw = this.t.samples[0].hw; for (const c of this.flow) {
      if (c.off) continue; if ((this.newest - c.T > 3 || now - this.newest > 4) && !c.mine) { c.off = true; continue; }      // 그 차 소식이 끊겼거나, 방장이 경기를 떠나서 아무 소식도 없음
      if (c.mine) { if (c.stun > 0) { c.v = Math.max(0, c.v - 5 * dt); this.skid(c, dt, hw); } c.s += c.v * dt; if (now > c.own + 2) c.off = true; } else { c.es *= k; c.el *= k; this.put(c, now); }
    }
  }
  // 손님이 민 것: 방장에게 알릴 묶음들. 숫자는 그 차가 나타난 뒤로 더한 값이라 중간에 빠져도 괜찮다. from: 내 번호
  pushes(now, base, from) { const L = []; for (const [id, g] of this.gave) if (now - g.t < 1.2) { if (g.on) { g.on = false; g.n = (g.n + 1) & 255; } L.push([-1, g.t - base, from, 1000 + id, g.n, g.v, g.l, g.k, g.gen]); } else if (now - g.t > 20) this.gave.delete(id); return L.sort((a, b) => b[1] - a[1]).slice(0, 4); }
  // 방장: 손님이 다른 차를 밀었다는 소식
  shoved(a) {
    if (this.net !== 'host') return; const [, , from, to, n, v, l, k, gen] = a, c = this.flow[to - 1000]; if (!c || c.off || c.gen !== gen || ![v, l, k].every(Number.isFinite)) return; const key = from * 1000 + c.id; let f = this.felt.get(key); if (!f || f.gen !== gen) this.felt.set(key, (f = { gen, n: 0, v: 0, l: 0 })); const d = (n - f.n) & 255; if (!d || d > 127) return;
    this.jolt(c, clamp(v - f.v, -40, 40), clamp(l - f.l, -20, 20), k); f.n = n; f.v = v; f.l = l;
  }
  // 차가 밀림: v 길을 따라, l 옆으로 얼마나(m/s), k 세기
  jolt(c, v, l, k) { c.v = Math.max(0, c.v + v); c.latV += l; c.yaw = clamp(c.yaw + l * 0.05, -0.5, 0.5); if (k > 0.6) { c.stun = Math.max(c.stun, 2.5 + Math.min(4, k)); c.side = 0; c.blink = 0; } }
  // 봇이 볼 차들: s에서 뒤로 45m, 앞으로 reach m
  boxes(s, reach) { const L = []; for (const c of this.flow) if (!c.off && c.box.id && c.s > s - 45 && c.s < s + reach) L.push(c.box); return L; }
  close(s) { return this.flow.filter((c) => !c.off && c.x !== undefined && Math.abs(c.s - s) < 26); }

  // 다른 차들끼리도 통과하지 않게(25차): 겹치면 무게에 맞춰 서로 밀어내고 속도를 주고받는다. 세게 부딪히면 둘 다 비상등을 켜고 미끄러진다
  bump(L) {
    const near = (y) => this.lanes.reduce((b, l, i) => (Math.abs(l - y) < Math.abs(this.lanes[b] - y) ? i : b), 0), lim = this.t.samples[0].hw;
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      let r = L[a], f = L[b]; if (r.off || f.off || r.s < 2 || f.s < 2) continue; if (f.s < r.s) { r = L[b]; f = L[a]; }      // r 뒤차, f 앞차
      const gap = f.s - r.s - (r.g.L + f.g.L) / 2; if (gap >= 0) continue; const ov = (r.g.W + f.g.W) / 2 - Math.abs(f.lat - r.lat); if (ov <= 0.03) continue;
      const m1 = r.g.m, m2 = f.g.m, k1 = m2 / (m1 + m2), k2 = 1 - k1;
      if (ov > 1.1 || -gap < ov * 2) {                                   // 앞뒤로 부딪힘
        r.s += gap * k1; f.s -= gap * k2; const dv = r.v - f.v; if (dv > 0) { r.v = Math.max(0, r.v - 1.15 * dv * k1); f.v += 1.15 * dv * k2; if (dv > 3.5) for (const c of [r, f]) { if (c.stun <= 0) { c.side = 0; c.blink = 0; } c.stun = Math.max(c.stun, 1.8 + Math.min(2.5, dv * 0.25)); } }
      } else {                                                                      // 옆으로 부딪힘
        const g = Math.sign(f.lat - r.lat) || 1; r.lat -= g * ov * k1; f.lat += g * ov * k2; const dv = (r.latV - f.latV) * g; if (dv > 0) { r.latV -= g * 1.2 * dv * k1; f.latV += g * 1.2 * dv * k2; }
        for (const c of [r, f]) { c.lat = clamp(c.lat, -lim - 1.4, lim - 0.9); if (c.stun > 0) continue; if (dv > 1.2) { c.stun = 1.6; c.side = 0; c.blink = 0; } else { c.lane = c.next = near(c.lat); c.want = this.lanes[c.lane]; c.side = Math.sign(c.want - c.lat) || 0; c.blink = 0; c.hold = 3; c.latV = 0; } }
      }
    }
  }
  // 달리는 차와 부딪혔는지(상자 대 상자: 한쪽 모서리가 다른 쪽 안에 들어왔는지). L: 견줄 차들, now: 경기 시계. 돌려주는 값: 가장 센 충격(m/s)
  collide(car, L = this.near, now = 0) {
    let hit = 0; if (!this.on) return 0;
    for (const c of L) {
      if (c.x === undefined || c.off) continue; const k = hitBox(car, c, this.net ? 0.03 : 0.25); if (k < 0) continue; hit = Math.max(hit, k); if (this.net === 'guest') { c.mine = true; c.own = now + this.lag; }
      if (k > 0.05) {
        const q = this.t.samples[this.at(c.s).i], jx = -pushOut.jx / c.g.m, jy = -pushOut.jy / c.g.m, v = jx * q.tx + jy * q.ty, l = jx * q.nx + jy * q.ny; if (k > 0.6 && c.stun <= 0) this.hits++; this.jolt(c, v, l, k); c.vx = q.tx * c.v + q.nx * c.latV; c.vy = q.ty * c.v + q.ny * c.latV;
        if (this.net === 'guest') { let g = this.gave.get(c.id); if (!g || g.gen !== c.gen) this.gave.set(c.id, (g = { gen: c.gen, n: 0, v: 0, l: 0, k: 0, t: -9 })); if (now - g.t > 0.3) g.k = 0; g.on = true; g.v += v; g.l += l; g.k = Math.max(g.k, k); g.t = now; }
      }
    }
    return hit;
  }
  dots() { return this.on ? this.flow.filter((c) => !c.off && c.x !== undefined && Math.abs(c.s - this.s) < 500 && c.s > 2).map((c) => ({ x: c.x, y: c.y, psi: c.psi, color: '#9fb0c4' })) : []; }
  dispose() { for (const m of [...Object.values(this.mesh).flat(), this.blob, this.plates]) { this.root.remove(m); m.dispose(); } this.plates.geometry.dispose(); this.plates.material.dispose(); this.blob.material.alphaMap.dispose(); this.blob.material.dispose(); }
}
