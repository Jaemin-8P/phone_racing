// 같이 달리는 다른 사람들의 차(28차): 모양(가까우면 자세히, 멀면 가볍게), 머리 위 이름표, 끊김 없는 움직임, 내 차와 부딪힘
import * as THREE from 'three';
import { CARS } from './data/cars.js';
import { BODIES } from './data/bodies.js';
import { carMaterials } from './carmats.js';
import { carFile } from './carfile.js';
import { liveryOf } from './livery.js';
import { put, plates } from './carmodel.js';
import { plateReady } from './brands.js';
import { hitBox, pushOut } from './physics/walls.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const TA = 0.6, NEAR = 17;                                                                       // 이 거리(m) 안에서 가장 가까운 두 대만 자세한 모양
export const TAG = ['#4cc9f0', '#ff6b6b', '#ffd166', '#7bd88f', '#c77dff', '#ff9f43', '#f78fb3', '#e8edf5'];      // 사람마다 다른 색(이름표·미니맵·순위표)
export const FLAG = { brake: 1, reverse: 2, air: 4, ghost: 8, done: 16 };

// 같은 차·같은 색은 도색 그림을 나눠 쓴다
const lives = new Map();
function liveFor(car, p, B, paint) { const k = `${car}|${paint ?? ''}`; if (!lives.has(k)) lives.set(k, liveryOf(car, p, B, paint ?? p.color, 0.5)); return lives.get(k); }

// 머리 위 이름표: 화면에서 늘 같은 크기로 보인다. 거울에는 안 비친다(layer 2)
function nameTag(name, color) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), F = '700 34px Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'; g.font = F; const w = Math.ceil(g.measureText(name).width) + 46; c.width = w; c.height = 56; g.font = F;
  g.fillStyle = 'rgba(12,14,20,0.72)'; g.beginPath(); g.roundRect(0, 4, w, 48, 12); g.fill(); g.fillStyle = color; g.beginPath(); g.roundRect(10, 16, 10, 24, 5); g.fill(); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(name, 30, 29);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })); s.scale.set(0.034 * w / 56, 0.034, 1); s.center.set(0.5, 0); s.renderOrder = 9; s.layers.set(2); return s;
}

export class Rival {
  constructor(root, id, { car, name, color = '#fff', paint = null }) {
    const p = this.p = CARS[car], B = BODIES[car], F = !!B.formula, live = liveFor(car, p, B, paint); Object.assign(this, { id, car, name, color, root });
    this.a = p.wheelbase * (1 - p.frontWeight); this.b = p.wheelbase - this.a; this.cx = (this.a - this.b) / 2; this.g = { L: p.length, W: p.width, m: p.mass + p.driverMass };
    const M = this.M = carMaterials({ live, liveAll: F, color: paint ?? p.color, color2: p.color2, metal: B.metal || 0, tyre: [p.wheelRadius, p.tireWidth, F ? 1 : 0], tape: B.tape, caliper: B.caliper, helmet: B.helmet });
    this.group = new THREE.Group(); this.body = new THREE.Group(); const near = this.near = new THREE.Group(), far = this.far = new THREE.Group(); near.position.x = far.position.x = this.a; this.body.add(near, far); this.group.add(this.body); near.visible = false; const both = new THREE.Group(); both.position.x = this.a; this.body.add(both);
    this.wheels = [[this.a, -p.trackF / 2, p.tireWidth, 1], [this.a, p.trackF / 2, p.tireWidth, 1], [-this.b, -p.trackR / 2, p.tireWidthR ?? p.tireWidth, 0], [-this.b, p.trackR / 2, p.tireWidthR ?? p.tireWidth, 0]].map(([x, z, w, front]) => { const pivot = new THREE.Group(), side = new THREE.Group(), n = new THREE.Group(), f = new THREE.Group(), cal = new THREE.Group(); pivot.position.set(x, p.wheelRadius, z); side.scale.z = Math.sign(z) * w / p.tireWidth; pivot.add(side); side.add(n, f, cal); this.group.add(pivot); n.visible = cal.visible = false; return { pivot, n, f, cal, front }; });
    this.tag = nameTag(name, color); root.add(this.group, this.tag); this.s = null; this.e = [0, 0, 0]; this.te = 0; this.roll = 0; this.idx = 0; this.o = { x: 0, y: 0, psi: 0, vx: 0, vy: 0 }; this.x = this.y = this.psi = this.vx = this.vy = this.z = 0; this.up = new THREE.Vector3(0, 1, 0); this.lean = [0, 0]; this.shown = false; this.group.visible = this.tag.visible = false;
    this.ready = Promise.all([carFile(car), carFile('driver'), live && live.ready, plateReady]).then(([f, d]) => {
      if (this.dead) return; const G = f.groups; put(near, G.body, M); put(near, G.badge, M, { cast: false }); put(near, G.cabin, M, { cast: false }); if (G.pillar) put(near, G.pillar, M); if (G.pod) put(near, G.pod, M); const P = plates(car, B, both);
      put(far, G.bodyL || G.body, { ...M, tail: M.tailIn }); for (const w of this.wheels) { put(w.n, G.wheel, M); put(w.cal, G.caliper, M); put(w.f, G.wheelL || G.wheel, M); }
      const dr = new THREE.Group(); dr.position.set(-(B.eye[0] - B.xF), B.eye[1], B.eye[2]); near.add(dr); put(dr, d.groups.helmet, M); if (!F) put(dr, d.groups.torso, M); if (F) { const h = dr.clone(); far.add(h); } this.plates = P;
    }).catch((e) => console.error(e));
  }
  // 받은 상태: { t(경기 시계, 초), x, y, z, psi, vx, vy, r(도는 빠르기), at(빨라지는 정도), steer, flags }. 새 값이 오면 지금 보이던 자리와의 차이를 잠깐에 걸쳐 지운다(순간이동 방지)
  push(s, now) {
    if (this.s && s.t <= this.s.t) return; const had = !!this.s; if (had) this.est(now); const { x, y, psi } = this.o, k = had ? Math.exp(-(now - this.te) / 0.13) : 0, px = x + this.e[0] * k, py = y + this.e[1] * k, pp = psi + this.e[2] * k;
    this.s = s; if (!had) { this.te = now; return; } this.est(now); let ex = px - this.o.x, ey = py - this.o.y, ep = wrap(pp - this.o.psi); if (Math.hypot(ex, ey) > 9) ex = ey = ep = 0; this.e = [ex, ey, ep]; this.te = now;
  }
  // 지금(now) 있을 자리: 마지막으로 받은 속도·빨라지는 정도·도는 빠르기로 이어 간다. 빨라지는 정도는 TA초에 걸쳐 잦아드는 것으로 본다. 소식이 0.75초 넘게 끊기면 그 자리에 선다
  est(now) {
    const s = this.s, o = this.o, v = Math.hypot(s.vx, s.vy), A = s.at || 0; let dt = clamp(now - s.t, -0.15, 0.75); const a = s.r * dt, go = v > 0.4, back = s.flags & FLAG.reverse ? -1 : 1, ux = go ? s.vx / v : Math.cos(s.psi) * back, uy = go ? s.vy / v : Math.sin(s.psi) * back;
    if (A < 0 && v < -A * TA) dt = Math.min(dt, -TA * Math.log(1 + v / (A * TA)));       // 서 버린 뒤에 뒤로 가지 않게
    const e = TA * (1 - Math.exp(-dt / TA)), d = v * dt + A * TA * (dt - e), w = Math.max(0, v + A * e) * (now - s.t < 0.9 ? 1 : 0), c = Math.cos(a / 2), n = Math.sin(a / 2), c2 = Math.cos(a), n2 = Math.sin(a);
    o.x = s.x + (ux * c - uy * n) * d; o.y = s.y + (ux * n + uy * c) * d; o.psi = s.psi + a; o.vx = (ux * c2 - uy * n2) * w; o.vy = (ux * n2 + uy * c2) * w; return o;
  }
  update(now, dt, track, night) {
    const s = this.s; this.shown = !!s && (!s.t || now - s.t < 4);                       // 4초 넘게 소식이 없으면(나갔거나 대기실로 돌아감) 감춘다
    this.group.visible = this.tag.visible = this.shown; if (!s) return; const o = this.est(now), k = Math.exp(-(now - this.te) / 0.13); const vx0 = this.vx, vy0 = this.vy; this.x = o.x + this.e[0] * k; this.y = o.y + this.e[1] * k; this.psi = o.psi + this.e[2] * k; this.vx = o.vx; this.vy = o.vy;
    this.idx = track.nearest(this.x, this.y, this.idx); const g = this.gr ||= { z: 0, gx: 0, gy: 0, kv: 0, tx: 1, ty: 0 }; let z = 0; if (track.hilly) { track.groundAt(this.idx, this.x, this.y, g); z = s.flags & FLAG.air ? Math.max(g.z, s.z) : g.z; this.up.lerp(TMP.set(-g.gx, 1, g.gy).normalize(), 1 - Math.exp(-dt * 14)).normalize(); } this.z = z;
    const f = TF.set(Math.cos(this.psi), 0, -Math.sin(this.psi)), zz = TZ.crossVectors(f, this.up).normalize(), x = TX.crossVectors(this.up, zz); this.group.quaternion.setFromRotationMatrix(MB.makeBasis(x, this.up, zz)); this.group.position.set(this.x, z, -this.y); this.tag.position.set(this.x, z + (this.p.height || 1.25) + 0.45, -this.y);
    // 기우는 정도(코너·가감속)와 바퀴
    const v = this.vx * Math.cos(this.psi) + this.vy * Math.sin(this.psi), ay = v * s.r, ax = dt > 0 ? clamp(((this.vx - vx0) * f.x - (this.vy - vy0) * f.z) / dt, -15, 15) : 0, st = this.p.cls === 'formula' ? 0.3 : 0.8; this.lean[0] += (clamp(ay * 0.0055, -0.07, 0.07) * st - this.lean[0]) * Math.min(1, dt * 8); this.lean[1] += (clamp(ax * 0.004, -0.05, 0.05) * st - this.lean[1]) * Math.min(1, dt * 8); this.body.rotation.set(this.lean[0], 0, this.lean[1]);
    this.roll -= v / this.p.wheelRadius * dt; for (const w of this.wheels) { w.n.rotation.z = w.f.rotation.z = this.roll; if (w.front) w.pivot.rotation.y = s.steer; }
    const br = !!(s.flags & FLAG.brake), M = this.M; M.tail.emissiveIntensity = br ? 6 : night ? 1.7 : 0.9; M.tailIn.emissiveIntensity = this.isNear ? (br ? 0.7 : night ? 0.12 : 0) : br ? 2.6 : night ? 0.7 : 0.14; M.projector.emissiveIntensity = night ? 7 : 0; M.drl.emissiveIntensity = night ? 3.2 : 1.5; M.head.emissiveIntensity = night ? 9 : 0.25;
  }
  // 충돌 계산에 쓰는 상자(차체 가운데)
  box() { const c = this.bx ||= { g: this.g }; c.x = this.x + this.cx * Math.cos(this.psi); c.y = this.y + this.cx * Math.sin(this.psi); c.psi = this.psi; c.vx = this.vx; c.vy = this.vy; return c; }
  lod(near) { if (this.isNear === near) return; this.isNear = near; this.near.visible = near; this.far.visible = !near; for (const w of this.wheels) { w.n.visible = w.cal.visible = near; w.f.visible = !near; } }
  dispose() { this.dead = true; this.group.removeFromParent(); this.tag.removeFromParent(); this.tag.material.map.dispose(); this.tag.material.dispose(); for (const k in this.M) this.M[k].dispose(); if (this.plates) { this.plates[0].material.dispose(); for (const m of this.plates) m.geometry.dispose(); } }
}
const TMP = new THREE.Vector3(), TF = new THREE.Vector3(), TZ = new THREE.Vector3(), TX = new THREE.Vector3(), MB = new THREE.Matrix4();

export class Rivals {
  constructor(root, track, night) { Object.assign(this, { root, track, night }); this.map = new Map(); this.on = true; }
  add(id, info) { this.remove(id); const r = new Rival(this.root, id, info); this.map.set(id, r); return r; }
  remove(id) { const r = this.map.get(id); if (r) { r.dispose(); this.map.delete(id); } }
  get list() { return [...this.map.values()]; }
  push(id, s, now) { const r = this.map.get(id); if (r) r.push(s, now); }
  update(now, dt, camera) {
    const L = this.list; for (const r of L) { r.update(now, dt, this.track, this.night); r.d = r.shown ? camera.position.distanceTo(r.group.position) : 1e9; r.tag.material.opacity = clamp(1.3 - r.d / 420, 0.35, 1) * (r.d < 4 ? 0 : 1); }
    L.sort((a, b) => a.d - b.d).forEach((r, i) => r.lod(i < 2 && r.d < (r.isNear ? NEAR + 3 : NEAR)));
  }
  // 내 차(또는 봇)가 다른 차들과 부딪혔는지. skip: 자기 번호
  collide(car, skip) { let hit = 0; if (!this.on) return 0; for (const r of this.map.values()) { if (r.id === skip || !r.shown || r.s.flags & FLAG.ghost) continue; const k = hitBox(car, r.box(), 0.12); if (k > hit) hit = k; } return hit; }
  dots() { return this.list.filter((r) => r.shown).map((r) => ({ x: r.x, y: r.y, psi: r.psi, color: r.color })); }
  // 달리다 멈칫하지 않게, 출발 전에 가까운 모양·먼 모양을 한 번씩 다 준비한다
  async warm(renderer, scene, camera) { await Promise.all(this.list.map((r) => r.ready)); for (const r of this.list) { r.group.visible = true; r.near.visible = r.far.visible = true; for (const w of r.wheels) w.n.visible = w.f.visible = w.cal.visible = true; r.isNear = undefined; } try { await Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 8000))]); } catch (e) { console.warn(e); } for (const r of this.list) r.lod(false); }
  dispose() { for (const r of this.map.values()) r.dispose(); this.map.clear(); for (const l of lives.values()) if (l) l.tex.dispose(); lives.clear(); }
}
export { pushOut };
