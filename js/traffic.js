// 고속도로의 다른 차들: 차선을 지키고, 앞차에 맞춰 속도를 줄이고, 가끔 깜빡이를 켜고 차선을 바꾼다. 반대편 차들은 화면용
import * as THREE from 'three';
import { carKit, PAINTS } from './world/cars.js';
import { roadZ } from './world/kit.js';
import { hitBox, pushOut } from './physics/walls.js';
import { TRAFFIC_PLATES as TP, PLATE_W, PLATE_H, plateTexture } from './brands.js';
import { patch } from './world/kit.js';

// 차종마다 달리는 속도 범위(km/h): [느긋한 사람, 급한 사람]. 왼쪽 차로일수록 급한 사람이 많다(25차)
const PACE = { sedan: [86, 140], hatch: [82, 128], suv: [84, 130], van: [80, 118], pickup: [76, 104], truck: [72, 90], bus: [86, 104] };
const KINDS = Object.keys(PACE), NEAR = 42, PL = 64, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);       // NEAR: 이 거리(m) 안의 차만 자세한 모양
export class Traffic {
  constructor(root, track, { count = 30, night = false } = {}) {
    this.t = track; this.on = true; this.list = []; this.near = []; this.hits = 0; const hw = track.samples[0].hw;
    const LN = this.LN = track.def.lanes || 4; this.lanes = Array.from({ length: LN }, (_, i) => (1 - (2 * i + 1) / LN) * hw); this.mood = [[0.55, 1], [0.34, 0.88], ...(LN > 4 ? [[0.22, 0.74]] : []), [0.12, 0.62], [0, 0.45]];                 // 차로마다 급한 정도(1차로가 가장 급하다). 32차에서 4차로 → 5차로
    this.opp = Array.from({ length: LN }, (_, i) => 0.35 + (i + 0.5) * track.def.w / LN);                                     // 반대편 차로: 중앙분리대에서 떨어진 거리
    this.s = 0; const n = count + 20; this.mesh = {}; this.root = root;
    const inst = (geo, mat, n) => { const g = new THREE.BufferGeometry(); for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]); g.setIndex(geo.index); const st = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('iS', st); const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); for (const q of [m.instanceMatrix, m.instanceColor, st]) q.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.userData.st = st; root.add(m); return m; };
    for (const k of KINDS) { const K = carKit(k); K.night.value = night ? 1 : 0; this.mesh[k] = [inst(K.lo, K.mat(true), n), inst(K.g, K.mat(true), 14)]; }                      // [멀리, 가까이]. iS: 브레이크, 왼쪽·오른쪽 깜빡이, 바퀴 각도(100을 더하면 번진 바퀴)
    { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'); g.filter = 'blur(4px)'; g.fillStyle = '#fff'; g.fillRect(9, 7, 46, 18); const t = new THREE.CanvasTexture(c); this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: 0.52, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), n); this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1; root.add(this.blob); }      // 차 밑의 그늘
    // 번호판: 가까운 차 앞뒤에 차마다 다른 번호(27차)
    { const g = new THREE.PlaneGeometry(0.52, 0.11).rotateY(Math.PI / 2), off = this.pOff = new THREE.InstancedBufferAttribute(new Float32Array(PL * 2), 2); g.setAttribute('iP', off); off.setUsage(THREE.DynamicDrawUsage);
      const m = patch(new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 }), { key: 'plates', noIbl: true, uniforms: { uNp: { value: night ? 0.10 : 0 } }, vs: 'attribute vec2 iP;', vsBegin: `vMapUv = iP + vec2( ( uv.x * ${TP.w - 2}.0 + 1.0 ) / ${PLATE_W}.0, ( uv.y * ${TP.h - 2}.0 + 1.0 ) / ${PLATE_H}.0 );`, fs: 'uniform float uNp;', emissive: 'totalEmissiveRadiance += diffuseColor.rgb * uNp;' });
      this.plates = new THREE.InstancedMesh(g, m, PL); this.plates.frustumCulled = false; this.plates.count = 0; this.plates.receiveShadow = true; this.plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(this.plates); this.L = { 1: new THREE.Matrix4(), [-1]: new THREE.Matrix4().makeRotationY(Math.PI) }; this.pM = new THREE.Matrix4(); }
    for (let i = 0; i < count; i++) this.list.push(this.make(false)); for (let i = 0; i < 20; i++) this.list.push(this.make(true));
    this.time = 0; this.M = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YZX'); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.sz = new THREE.Vector3(); this.pb = new THREE.Vector3(); this.c = new THREE.Color();
  }
  make(opp) { return { opp, s: 0, lane: 0, lat: 0, want: 0, v: 25, v0: 25, kind: 'sedan', col: 0, blink: 0, hold: 0, stun: 0, yaw: 0, latV: 0, side: 0, brake: false, hurry: 0.5, ph: 0, roll: 0 }; }
  at(s) { const t = this.t, N = t.N, u = clamp(s / t.spacing, 0, N - 1.001), i = u | 0, f = u - i, a = t.samples[i], b = t.samples[i + 1]; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny, sl: a.sl, i }; }
  // 플레이어 둘레 창 안에 차를 고르게 뿌린다
  reset(s) {
    this.s = s; this.hits = 0; this.near = [];
    for (const c of this.list) { c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; if (c.opp) { this.dress(c, (Math.random() * this.LN) | 0); c.s = s - 300 + Math.random() * 1500; } else this.spawn(c, s + 130 + Math.random() * 900, true); }
  }
  dress(c, lane) { const r = Math.random(); c.lane = lane; c.no = (Math.random() * TP.n) | 0; c.kind = lane >= this.LN - 2 && r < 0.42 ? (r < 0.20 ? 'truck' : r < 0.31 ? 'bus' : 'pickup') : r < 0.58 ? 'sedan' : r < 0.80 ? 'suv' : r < 0.90 ? 'hatch' : 'van'; c.col = PAINTS[(Math.random() * PAINTS.length) | 0]; if (c.kind === 'bus') c.col = [0xf0f0ee, 0xd8dce0, 0xe8d8b0][(Math.random() * 3) | 0]; if (c.kind === 'truck') c.col = [0xe8e8e4, 0x3a5a9a, 0x9a2f28, 0x2f6a4a][(Math.random() * 4) | 0]; if (c.kind === 'pickup') c.col = [0xf0f0ee, 0xf0f0ee, 0x2f5fa8, 0xbfc2c4][(Math.random() * 4) | 0]; const [m0, m1] = this.mood[lane], P = PACE[c.kind]; c.hurry = m0 + (m1 - m0) * Math.random(); c.ph = Math.random() * 6.28; c.v0 = (P[0] + (P[1] - P[0]) * c.hurry + (Math.random() - 0.5) * 6) / 3.6; c.v = c.v0; c.g = carKit(c.kind); c.lat = c.want = this.lanes[lane]; c.hold = 3 + Math.random() * 12; c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; c.side = 0; }
  spawn(c, s, init) { for (let t = 0; t < 8; t++) { this.dress(c, (Math.random() * this.LN) | 0); const q = s + (init ? (Math.random() - 0.5) * 120 : t * 18); if (!this.list.some((o) => o !== c && !o.opp && o.lane === c.lane && Math.abs(o.s - q) < 26)) { c.s = q; return; } } c.s = s + 160; }
  update(dt, car, idx) {
    const t = this.t, me = t.samples[idx], ps = idx * t.spacing + (car.x - me.x) * me.tx + (car.y - me.y) * me.ty, plat = (car.x - me.x) * me.nx + (car.y - me.y) * me.ny, pv = car.vx * me.tx + car.vy * me.ty, end = (t.N - 1) * t.spacing; this.s = ps; this.time += dt; this.near.length = 0; const cnt = {}; for (const k of KINDS) cnt[k] = [0, 0]; let nb = 0, np = 0;
    if (!this.on) { for (const l of Object.values(this.mesh)) for (const m of l) m.visible = false; this.blob.visible = this.plates.visible = false; return; }
    this.bump();
    for (const c of this.list) {
      if (c.opp) {      // 맞은편: 차로를 바꾸지 않고, 앞차가 느리면 뒤에 붙어 간다
        let gap = 1e9, lv = c.v0; for (const o of this.list) if (o !== c && o.opp && o.lane === c.lane && o.s < c.s) { const g = c.s - o.s - (o.g.L + c.g.L) / 2; if (g < gap) { gap = g; lv = o.v; } }
        const safe = 6 + c.v; let a = clamp((c.v0 - c.v) * 0.7, -2, 1.6); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.v = Math.max(0, c.v + a * dt); c.s -= c.v * dt; if (c.s < ps - 420) c.s = ps + 1100 + Math.random() * 300; }
      else {
        // 앞차(또는 나)와의 거리에 맞춰 속도 조절
        const v0 = c.v0 * (1 + 0.035 * Math.sin(this.time * 0.23 + c.ph)); let gap = 1e9, lv = v0; for (const o of this.list) if (o !== c && !o.opp && Math.abs(o.lat - c.lat) < 2.1) { const g = o.s - c.s - (o.g.L + c.g.L) / 2; if (o.s > c.s && g < gap) { gap = g; lv = o.v; } }
        if (Math.abs(plat - c.lat) < 1.9 && ps > c.s) { const g = ps - c.s - (c.g.L + 4.4) / 2; if (g < gap) { gap = g; lv = Math.max(0, pv); } }
        const safe = 6 + c.v * (1.5 - 0.75 * c.hurry); let a = c.stun > 0 ? -5 : clamp((v0 - c.v) * 0.7, -2, 1.2 + 1.4 * c.hurry); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.brake = a < -1.2; c.v = Math.max(0, c.v + a * dt); c.s += c.v * dt;
        // 차선 바꾸기: 앞이 느리면 추월하러(급한 사람일수록 빨리), 느긋한 사람은 가끔 오른쪽으로. 옆 차선(나 포함)이 비었을 때만
        c.hold -= dt; const stuck = gap < safe * 2.6 && lv < v0 - 1.5; if (stuck && c.hurry > 0.4) c.hold = Math.min(c.hold, 1.2 - c.hurry); if (c.stun <= 0 && c.side === 0 && c.hold < 0) { c.hold = stuck ? 1.5 + Math.random() * 2 : 6 + Math.random() * 14; if (stuck || Math.random() < 0.35) { const n = c.lane + (stuck ? (Math.random() < 0.75 ? -1 : 1) : c.hurry < 0.45 ? 1 : Math.random() < 0.5 ? -1 : 1); if (n >= 0 && n < this.LN && !(n < this.LN - 3 && c.kind === 'truck')) { const l = this.lanes[n]; if (!this.list.some((o) => o !== c && !o.opp && Math.abs((o.side ? this.lanes[o.next] : o.want) - l) < 1 && Math.abs(o.s - c.s) < 24 + 1.6 * Math.max(0, o.s < c.s ? o.v - c.v : c.v - o.v)) && !(Math.abs(plat - l) < 3 && Math.abs(ps - c.s) < 34)) { c.side = Math.sign(l - c.lat); c.next = n; c.blink = 1.3; } } } }
        if (c.side) { if (c.blink > 0.0) c.blink -= dt; else { c.want = this.lanes[c.next]; c.lane = c.next; } if (c.want !== c.lat || c.blink > 0) { const d = c.want - c.lat, st = Math.min(Math.abs(d), 1.25 * dt); if (c.blink <= 0) c.lat += Math.sign(d) * st; if (c.blink <= 0 && Math.abs(d) < 0.03) { c.side = 0; c.lat = c.want; } } }
        else if (c.stun > 0) { c.stun -= dt; c.lat = clamp(c.lat + c.latV * dt, -t.samples[0].hw - 1.4, t.samples[0].hw - 0.9); c.latV *= Math.exp(-dt * 1.6); c.yaw *= Math.exp(-dt * 1.2); if (c.stun <= 0) { c.want = c.lat; c.lane = this.lanes.reduce((b, l, i) => (Math.abs(l - c.lat) < Math.abs(this.lanes[b] - c.lat) ? i : b), 0); c.next = c.lane; c.side = Math.sign(this.lanes[c.lane] - c.lat) || 1; } }
        // 창 밖으로 나가면 앞이나 뒤에서 다시 나타난다
        if (c.s < ps - 260 || c.s > ps + 1150 || c.s > end - 30) { const back = pv < 20 && Math.random() < 0.5; const q = back ? ps - 235 : ps + 780 + Math.random() * 320; if (q < end - 60 && q > 10) { this.spawn(c, q); if (back) c.v = c.v0; } else c.s = -999; }
        const d = c.s - ps; if (Math.abs(d) < 26 && c.s > 0) { this.near.push(c); }
      }
      if (c.s < 2 || c.s > end - 2) continue;
      const q = this.at(c.s), lat = c.opp ? t.wallL[q.i] + 0.75 + this.opp[this.LN - 1 - c.lane] : c.lat, dir = c.opp ? -1 : 1, a = Math.atan2(q.ty * dir, q.tx * dir) + c.yaw + (c.side && c.blink <= 0 ? c.side * 0.035 : 0); c.x = q.x + q.nx * lat; c.y = q.y + q.ny * lat; c.psi = a; c.vx = q.tx * c.v * dir + (c.stun > 0 ? q.nx * c.latV : 0); c.vy = q.ty * c.v * dir + (c.stun > 0 ? q.ny * c.latV : 0);
      this.e.set(0, a, Math.atan(q.sl * dir)); this.q.setFromEuler(this.e); this.p.set(c.x, q.z + 0.01, -c.y); this.M.compose(this.p, this.q, this.one); const far = Math.abs(c.s - ps), lod = far < NEAR && cnt[c.kind][1] < 14 ? 1 : 0, m = this.mesh[c.kind][lod], k = cnt[c.kind][lod]++; m.setMatrixAt(k, this.M); m.setColorAt(k, this.c.set(c.col));
      const haz = c.stun > 0, on = (haz || c.side) && this.time * 2.8 % 1 < 0.55; c.roll = (c.roll + c.v * dt / c.g.r) % 6.2832; m.userData.st.setXYZW(k, c.brake && !c.opp ? 1 : 0, on && (haz || c.side > 0) ? 1 : 0, on && (haz || c.side < 0) ? 1 : 0, c.v > 12 ? 100 : c.roll);
      if (far < 65 && np < PL) for (const [px, py, s] of c.g.plates) { const L = this.L[s]; L.setPosition(px, py, 0); this.pM.multiplyMatrices(this.M, L); this.plates.setMatrixAt(np, this.pM); this.pOff.setXY(np++, (TP.x + (c.no % TP.cols) * TP.w) / PLATE_W, 1 - (TP.y + (Math.floor(c.no / TP.cols) + 1) * TP.h) / PLATE_H); }
      if (far < 220) { this.pb.set(0, 0.025, 0).applyQuaternion(this.q).add(this.p); this.M.compose(this.pb, this.q, this.sz.set(c.g.L * 1.26, 1, c.g.W * 1.48)); this.blob.setMatrixAt(nb++, this.M); }
    }
    for (const k of KINDS) for (const e of [0, 1]) { const m = this.mesh[k][e], n = cnt[k][e]; m.count = n; m.visible = n > 0; if (n) for (const a of [m.instanceMatrix, m.instanceColor, m.userData.st]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } } this.blob.count = nb; this.blob.visible = nb > 0; this.blob.instanceMatrix.needsUpdate = true; this.plates.count = np; this.plates.visible = np > 0; this.plates.instanceMatrix.needsUpdate = this.pOff.needsUpdate = true;
  }
  // 다른 차들끼리도 통과하지 않게(25차): 겹치면 무게에 맞춰 서로 밀어내고 속도를 주고받는다. 세게 부딪히면 둘 다 비상등을 켜고 미끄러진다
  bump() {
    const L = this.list, near = (y) => this.lanes.reduce((b, l, i) => (Math.abs(l - y) < Math.abs(this.lanes[b] - y) ? i : b), 0), lim = this.t.samples[0].hw;
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      let r = L[a], f = L[b]; if (r.opp !== f.opp || r.s < 2 || f.s < 2) continue; const dir = r.opp ? -1 : 1; if ((f.s - r.s) * dir < 0) { r = L[b]; f = L[a]; }      // r 뒤차, f 앞차
      const gap = (f.s - r.s) * dir - (r.g.L + f.g.L) / 2; if (gap >= 0) continue; const ov = r.opp ? (r.lane === f.lane ? 2 : -1) : (r.g.W + f.g.W) / 2 - Math.abs(f.lat - r.lat); if (ov <= 0.03) continue;
      const m1 = r.g.m, m2 = f.g.m, k1 = m2 / (m1 + m2), k2 = 1 - k1;
      if (r.opp || ov > 1.1 || -gap < ov * 2) {                                   // 앞뒤로 부딪힘
        r.s += gap * dir * k1; f.s -= gap * dir * k2; const dv = r.v - f.v; if (dv > 0) { r.v = Math.max(0, r.v - 1.15 * dv * k1); f.v += 1.15 * dv * k2; if (dv > 3.5 && !r.opp) for (const c of [r, f]) { if (c.stun <= 0) { c.side = 0; c.blink = 0; } c.stun = Math.max(c.stun, 1.8 + Math.min(2.5, dv * 0.25)); } }
      } else {                                                                      // 옆으로 부딪힘
        const g = Math.sign(f.lat - r.lat) || 1; r.lat -= g * ov * k1; f.lat += g * ov * k2; const dv = (r.latV - f.latV) * g; if (dv > 0) { r.latV -= g * 1.2 * dv * k1; f.latV += g * 1.2 * dv * k2; }
        for (const c of [r, f]) { c.lat = clamp(c.lat, -lim - 1.4, lim - 0.9); if (c.stun > 0) continue; if (dv > 1.2) { c.stun = 1.6; c.side = 0; c.blink = 0; } else { c.lane = c.next = near(c.lat); c.want = this.lanes[c.lane]; c.side = Math.sign(c.want - c.lat) || 0; c.blink = 0; c.hold = 3; c.latV = 0; } }
      }
    }
  }
  // 내 차와 부딪혔는지(상자 대 상자: 한쪽 모서리가 다른 쪽 안에 들어왔는지). 돌려주는 값: 가장 센 충격(m/s)
  collide(car) {
    let hit = 0; if (!this.on) return 0;
    for (const c of this.near) {
      if (c.x === undefined) continue; const k = hitBox(car, c); if (k < 0) continue; hit = Math.max(hit, k);
      if (k > 0.05) { const q = this.t.samples[this.at(c.s).i], jx = -pushOut.jx / c.g.m, jy = -pushOut.jy / c.g.m; c.v = Math.max(0, c.v + jx * q.tx + jy * q.ty); c.latV += jx * q.nx + jy * q.ny; c.vx = q.tx * c.v + q.nx * c.latV; c.vy = q.ty * c.v + q.ny * c.latV; c.yaw = clamp(c.yaw + (jx * q.nx + jy * q.ny) * 0.05, -0.5, 0.5); if (k > 0.6) { if (c.stun <= 0) this.hits++; c.stun = 2.5 + Math.min(4, k); c.side = 0; c.blink = 0; } }
    }
    return hit;
  }
  dots() { return this.on ? this.list.filter((c) => !c.opp && c.x !== undefined && Math.abs(c.s - this.s) < 500 && c.s > 2).map((c) => ({ x: c.x, y: c.y, psi: c.psi, color: '#9fb0c4' })) : []; }
  dispose() { for (const m of [...Object.values(this.mesh).flat(), this.blob, this.plates]) { this.root.remove(m); m.dispose(); } this.plates.geometry.dispose(); this.plates.material.dispose(); this.blob.material.alphaMap.dispose(); this.blob.material.dispose(); }
}
