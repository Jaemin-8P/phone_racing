// 같이 달리는 다른 사람들의 차(28차): 모양(가까우면 자세히, 멀면 가볍게), 머리 위 이름표, 끊김 없는 움직임, 내 차와 부딪힘
import * as THREE from 'three';
import { CARS } from './data/cars.js';
import { BODIES } from './data/bodies.js';
import { carMaterials } from './carmats.js';
import { carFile } from './carfile.js';
import { liveryOf } from './livery.js';
import { put, plates } from './carmodel.js';
import { plateReady } from './brands.js';
import { contact, shove } from './physics/walls.js';
import { MOODS } from './bot.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const TA = 0.6, TL = 2.5, TT = 0.085, TW = 0.065, TJ = 0.09;                                       // 빨라지는 정도가 이어지는 시간. 받힌 뒤 앞뒤 속도·옆 속도·도는 빠르기가 잦아드는 시간(초, 이 게임 물리로 재 본 값)
const NEAR = 17;                                                                       // 이 거리(m) 안에서 가장 가까운 두 대만 자세한 모양
export const TAG = ['#4cc9f0', '#ff6b6b', '#ffd166', '#7bd88f', '#c77dff', '#ff9f43', '#f78fb3', '#e8edf5'];      // 사람마다 다른 색(이름표·미니맵·순위표)
export const FLAG = { brake: 1, reverse: 2, air: 4, ghost: 8, done: 16, jolt: 32 };

// 같은 차·같은 색은 도색 그림을 나눠 쓴다
const lives = new Map();
function liveFor(car, p, B, paint) { const k = `${car}|${paint ?? ''}`; if (!lives.has(k)) lives.set(k, liveryOf(car, p, B, paint ?? p.color, 0.5)); return lives.get(k); }

// 머리 위 이름표: 화면에서 늘 같은 크기로 보인다. 거울에는 안 비친다(layer 2)
function nameTag(name, color) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), F = '700 34px Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'; g.font = F; const w = Math.ceil(g.measureText(name).width) + 46; c.width = w; c.height = 56; g.font = F;
  g.fillStyle = 'rgba(12,14,20,0.72)'; g.beginPath(); g.roundRect(0, 4, w, 48, 12); g.fill(); g.fillStyle = color; g.beginPath(); g.roundRect(10, 16, 10, 24, 5); g.fill(); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(name, 30, 29);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })); s.scale.set(0.041 * w / 56, 0.041, 1); s.center.set(0.5, 0); s.renderOrder = 9; s.layers.set(2); return s;
}

// 봇이 지금 하려는 일(33차). 이름표 위에 작은 글씨로. 글자마다 한 번만 그려서 나눠 쓴다
const talks = new Map();
function talkOf(i) {
  if (!talks.has(i)) { const c = document.createElement('canvas'), g = c.getContext('2d'), F = '700 30px Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'; g.font = F; const w = Math.ceil(g.measureText(MOODS[i]).width) + 12; c.width = w; c.height = 44; g.font = F; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(10,12,18,0.8)'; g.strokeText(MOODS[i], 6, 23); g.fillStyle = i === 7 ? '#ffb4a8' : i === 5 ? '#ffd166' : '#d9f3ff'; g.fillText(MOODS[i], 6, 23); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; talks.set(i, { t, w }); } return talks.get(i);
}

export class Rival {
  constructor(root, id, { car, name, color = '#fff', paint = null }, track = null) {
    const p = this.p = CARS[car], B = BODIES[car], F = !!B.formula, live = liveFor(car, p, B, paint); Object.assign(this, { id, car, name, color, root, track });
    this.a = p.wheelbase * (1 - p.frontWeight); this.b = p.wheelbase - this.a; this.cx = (this.a - this.b) / 2; this.g = { L: p.length, W: p.width, m: p.mass + p.driverMass }; this.L = p.wheelbase; this.I = p.yawInertia ?? this.g.m * (p.length ** 2 + p.width ** 2) / 12 * 0.9;
    const M = this.M = carMaterials({ live, liveAll: F, color: paint ?? p.color, color2: p.color2, metal: B.metal || 0, tyre: [p.wheelRadius, p.tireWidth, F ? 1 : 0], tape: B.tape, caliper: B.caliper, helmet: B.helmet });
    this.group = new THREE.Group(); this.body = new THREE.Group(); const near = this.near = new THREE.Group(), far = this.far = new THREE.Group(); near.position.x = far.position.x = this.a; this.body.add(near, far); this.group.add(this.body); near.visible = false; const both = new THREE.Group(); both.position.x = this.a; this.body.add(both);
    this.wheels = [[this.a, -p.trackF / 2, p.tireWidth, 1], [this.a, p.trackF / 2, p.tireWidth, 1], [-this.b, -p.trackR / 2, p.tireWidthR ?? p.tireWidth, 0], [-this.b, p.trackR / 2, p.tireWidthR ?? p.tireWidth, 0]].map(([x, z, w, front]) => { const pivot = new THREE.Group(), side = new THREE.Group(), n = new THREE.Group(), f = new THREE.Group(), cal = new THREE.Group(); pivot.position.set(x, p.wheelRadius, z); side.scale.z = Math.sign(z) * w / p.tireWidth; pivot.add(side); side.add(n, f, cal); this.group.add(pivot); n.visible = cal.visible = false; return { pivot, n, f, cal, front }; });
    this.tag = nameTag(name, color); this.talk = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })); this.talk.renderOrder = 9; this.talk.layers.set(2); this.talk.visible = false; this.mood = 0; root.add(this.group, this.tag, this.talk); this.s = null; this.mix = { x: 0, y: 0, p: 0, vx: 0, vy: 0, w: 0, t: 0, k: 0.1 }; this.bits = []; this.pairs = new Map(); this.told = new Map(); this.mine = new Map(); this.roll = 0; this.idx = 0; this.o = { x: 0, y: 0, psi: 0, vx: 0, vy: 0, w: 0 }; this.l = { x: 0, y: 0, psi: 0, vx: 0, vy: 0, w: 0 }; this.x = this.y = this.psi = this.vx = this.vy = this.w = this.z = 0; this.up = new THREE.Vector3(0, 1, 0); this.lean = [0, 0]; this.shown = false; this.group.visible = this.tag.visible = false;
    this.ready = Promise.all([carFile(car), carFile('driver'), live && live.ready, plateReady]).then(([f, d]) => {
      if (this.dead) return; const G = f.groups; put(near, G.body, M); put(near, G.badge, M, { cast: false }); put(near, G.cabin, M, { cast: false }); if (G.pillar) put(near, G.pillar, M); if (G.pod) put(near, G.pod, M); const P = plates(car, B, both);
      put(far, G.bodyL || G.body, { ...M, tail: M.tailIn }); for (const w of this.wheels) { put(w.n, G.wheel, M); put(w.cal, G.caliper, M); put(w.f, G.wheelL || G.wheel, M); }
      const dr = new THREE.Group(); dr.position.set(-(B.eye[0] - B.xF), B.eye[1], B.eye[2]); near.add(dr); put(dr, d.groups.helmet, M); if (!F) put(dr, d.groups.torso, M); if (F) { const h = dr.clone(); far.add(h); } this.plates = P;
    }).catch((e) => console.error(e));
  }
  // 받은 상태: { t(경기 시계, 초), x, y, z, psi, vx, vy, r(도는 빠르기), at(빨라지는 정도), steer, flags, ack(칸 번호 → 어디까지 받았는지) }.
  // 새 소식으로 본 자리가 지금 보이던 자리와 다르면, 자리와 속도가 둘 다 끊기지 않게 이어 붙인다(순간이동 방지). 차이가 클수록 오래 걸려서 맞춘다
  push(s, now) {
    if (this.s && s.t <= this.s.t) return; const had = !!this.s, a = had ? { ...this.look(now) } : null; this.s = s; const b = this.mix; b.t = now;
    // 내 화면에서 먼저 밀어 둔 것 중 상대가 이미 아는 것은 지운다: 내가 알려 준 것을 받았거나, 상대 화면에서도 부딪혀서 스스로 밀린 뒤의 소식
    if (this.bits.length) this.bits = this.bits.filter((q) => { const t = this.told.get(q.from); return now - q.t < 2.5 && !(s.ack && ((s.ack(q.slot) - q.n) & 255) < 128) && !(t > q.t - 0.35 && q.t <= s.t + 0.02); });
    if (!had) { b.x = b.y = b.p = b.vx = b.vy = b.w = 0; return; } const o = this.aim(now); b.x = a.x - o.x; b.y = a.y - o.y; b.p = wrap(a.psi - o.psi); b.vx = a.vx - o.vx; b.vy = a.vy - o.vy; b.w = a.w - o.w;
    const d = Math.hypot(b.x, b.y); if (d > 9) b.x = b.y = b.p = b.vx = b.vy = b.w = 0; b.k = clamp(0.07 + 0.065 * d + 0.1 * Math.abs(b.p), 0.07, 0.28);
  }
  // 지금(now) 있을 자리: 마지막으로 받은 속도·빨라지는 정도·도는 빠르기로 이어 간다. 빨라지는 정도는 TA초에 걸쳐 잦아드는 것으로 본다. 소식이 0.75초 넘게 끊기면 그 자리에 선다
  est(now) {
    const s = this.s, o = this.o, v = Math.hypot(s.vx, s.vy), A = s.at || 0; let dt = clamp(now - s.t, -0.15, 0.75); const a = s.r * dt, go = v > 0.4, back = s.flags & FLAG.reverse ? -1 : 1, ux = go ? s.vx / v : Math.cos(s.psi) * back, uy = go ? s.vy / v : Math.sin(s.psi) * back;
    if (A < 0 && v < -A * TA) dt = Math.min(dt, -TA * Math.log(1 + v / (A * TA)));       // 서 버린 뒤에 뒤로 가지 않게
    // 방금 박은 차: 확 돌던 것과 옆으로 밀리던 것은 금방 잦아들고(TJ, TT), 그 뒤에는 앞바퀴가 꺾인 만큼만 돈다. 이걸 안 보면 계속 도는 줄 알고 그려서 크게 어긋난다
    if (s.flags & FLAG.jolt && go && dt > 0) { const sl = wrap(Math.atan2(s.vy, s.vx) - s.psi); if (Math.abs(sl) < 1.2) { const w0 = Math.sign(s.steer) * Math.min(v * Math.abs(Math.tan(s.steer)) / (this.L * (1 + 0.002 * v * v)), 9 / Math.max(v, 3)), turn = (t) => w0 * t + (s.r - w0) * TJ * (1 - Math.exp(-t / TJ)), N = 6, h = dt / N; let x = s.x, y = s.y; for (let i = 0; i < N; i++) { const t = (i + 0.5) * h, g = s.psi + turn(t) + sl * Math.exp(-t / TT), u = v + A * TA * (1 - Math.exp(-t / TA)); x += Math.cos(g) * u * h; y += Math.sin(g) * u * h; } const g = s.psi + turn(dt) + sl * Math.exp(-dt / TT), u = Math.max(0, v + A * TA * (1 - Math.exp(-dt / TA))) * (now - s.t < 0.9 ? 1 : 0); o.x = x; o.y = y; o.psi = s.psi + turn(dt); o.vx = Math.cos(g) * u; o.vy = Math.sin(g) * u; o.w = w0 + (s.r - w0) * Math.exp(-dt / TJ); return o; } }
    const e = TA * (1 - Math.exp(-dt / TA)), d = v * dt + A * TA * (dt - e), on = now - s.t < 0.9 ? 1 : 0, w = Math.max(0, v + A * e) * on, c = Math.cos(a / 2), n = Math.sin(a / 2), c2 = Math.cos(a), n2 = Math.sin(a);
    o.x = s.x + (ux * c - uy * n) * d; o.y = s.y + (ux * n + uy * c) * d; o.psi = s.psi + a; o.vx = (ux * c2 - uy * n2) * w; o.vy = (ux * n2 + uy * c2) * w; o.w = s.r * on; return o;
  }
  // 거기에 내 화면에서 먼저 밀어 둔 만큼을 더하고, 벽을 뚫고 나가지 않게 한다
  aim(now) {
    const o = this.est(now);
    for (const q of this.bits) { const t = Math.max(0, now - q.t), eL = Math.exp(-t / TL), eT = Math.exp(-t / TT), eW = Math.exp(-t / TW), turn = q.w * TW * (1 - eW), l = q.lon * TL * (1 - eL), k = q.lat * TT * (1 - eT) + q.v * q.w * TW * Math.max(0, t - 0.1), vl = q.lon * eL, vk = q.lat * eT + (t > 0.1 ? q.v * q.w * TW : 0); o.x += q.x + q.c * l - q.s * k; o.y += q.y + q.s * l + q.c * k; o.psi += turn; o.vx += q.c * vl - q.s * vk; o.vy += q.s * vl + q.c * vk; o.w += q.w * eW; }
    const T = this.track; if (T && T.wallL) { const i = T.nearest(o.x, o.y, this.idx), s = T.samples[i], lat = (o.x - s.x) * s.nx + (o.y - s.y) * s.ny, sd = lat < 0 ? -1 : 1, c = Math.abs(Math.cos(o.psi) * s.tx + Math.sin(o.psi) * s.ty), out = Math.abs(lat) + 0.95 * (this.g.W / 2 * c + this.g.L / 2 * Math.sqrt(Math.max(0, 1 - c * c))) - (sd > 0 ? T.wallL[i] : T.wallR[i]); if (out > 0) { o.x -= sd * s.nx * out; o.y -= sd * s.ny * out; const vn = (o.vx * s.nx + o.vy * s.ny) * sd; if (vn > 0) { o.vx -= sd * s.nx * vn; o.vy -= sd * s.ny * vn; } } }
    return o;
  }
  // 화면에 보이는 자리와 움직임: 새 소식과의 차이를 부드럽게 지워 가는 중까지 넣는다
  look(now) {
    const o = this.aim(now), b = this.mix, l = this.l, t = Math.max(0, now - b.t), k = Math.exp(-t / b.k), f = (e, v) => (e + (v + e / b.k) * t) * k, g = (e, v) => (v - (v + e / b.k) * t / b.k) * k;
    l.x = o.x + f(b.x, b.vx); l.y = o.y + f(b.y, b.vy); l.psi = o.psi + f(b.p, b.w); l.vx = o.vx + g(b.x, b.vx); l.vy = o.vy + g(b.y, b.vy); l.w = o.w + g(b.p, b.w); return l;
  }
  // 누가(from) 이 차를 밀었다: 내 화면에서 바로 밀리게 하고, 얼마나 밀었는지 모아 둔다(pairs → 상대에게 알려 준다). slot: from의 출발 칸 번호
  kick(from, slot, now, D) {
    this.x += D.x; this.y += D.y; this.vx += D.vx; this.vy += D.vy; this.w += D.w; const P = this.pairs.get(from) || { n: 0, t: 0, vx: 0, vy: 0, w: 0, sent: true }; this.pairs.set(from, P); let q = this.bits[this.bits.length - 1];
    if (P.sent || !q || q.from !== from) { P.sent = false; P.n = (P.n + 1) & 255; q = { from, slot, n: P.n, t: now, x: 0, y: 0, lon: 0, lat: 0, w: 0, c: Math.cos(this.psi), s: Math.sin(this.psi), v: Math.hypot(this.vx, this.vy) }; this.bits.push(q); }
    q.x += D.x; q.y += D.y; q.lon += D.vx * q.c + D.vy * q.s; q.lat += D.vy * q.c - D.vx * q.s; q.w += D.w; P.vx += D.vx; P.vy += D.vy; P.w += D.w; P.t = now;
  }
  update(now, dt, track, night) {
    const s = this.s; this.shown = !!s && (!s.t || now - s.t < 4);                       // 4초 넘게 소식이 없으면(나갔거나 대기실로 돌아감) 감춘다
    this.group.visible = this.tag.visible = this.shown; if (!s) return; const l = this.look(now), o = this.o, vx0 = this.vx, vy0 = this.vy; this.x = l.x; this.y = l.y; this.psi = l.psi; this.vx = o.vx; this.vy = o.vy; this.w = o.w;
    this.idx = track.nearest(this.x, this.y, this.idx); const g = this.gr ||= { z: 0, gx: 0, gy: 0, kv: 0, tx: 1, ty: 0 }; let z = 0; if (track.hilly) { track.groundAt(this.idx, this.x, this.y, g); z = s.flags & FLAG.air ? Math.max(g.z, s.z) : g.z; this.up.lerp(TMP.set(-g.gx, 1, g.gy).normalize(), 1 - Math.exp(-dt * 14)).normalize(); } this.z = z;
    const f = TF.set(Math.cos(this.psi), 0, -Math.sin(this.psi)), zz = TZ.crossVectors(f, this.up).normalize(), x = TX.crossVectors(this.up, zz); this.group.quaternion.setFromRotationMatrix(MB.makeBasis(x, this.up, zz)); this.group.position.set(this.x, z, -this.y); this.tag.position.set(this.x, z + (this.p.height || 1.25) + 0.45, -this.y);
    // 기우는 정도(코너·가감속)와 바퀴
    const v = this.vx * Math.cos(this.psi) + this.vy * Math.sin(this.psi), ay = v * s.r, ax = dt > 0 ? clamp(((this.vx - vx0) * f.x - (this.vy - vy0) * f.z) / dt, -15, 15) : 0, st = this.p.cls === 'formula' ? 0.3 : 0.8; this.lean[0] += (clamp(ay * 0.0055, -0.07, 0.07) * st - this.lean[0]) * Math.min(1, dt * 8); this.lean[1] += (clamp(ax * 0.004, -0.05, 0.05) * st - this.lean[1]) * Math.min(1, dt * 8); this.body.rotation.set(this.lean[0], 0, this.lean[1]);
    this.roll -= v / this.p.wheelRadius * dt; for (const w of this.wheels) { w.n.rotation.z = w.f.rotation.z = this.roll; if (w.front) w.pivot.rotation.y = s.steer; }
    const br = !!(s.flags & FLAG.brake), M = this.M; M.tail.emissiveIntensity = br ? 6 : night ? 1.7 : 0.9; M.tailIn.emissiveIntensity = this.isNear ? (br ? 0.7 : night ? 0.12 : 0) : br ? 2.6 : night ? 0.7 : 0.14; M.projector.emissiveIntensity = night ? 7 : 0; M.drl.emissiveIntensity = night ? 3.2 : 1.5; M.head.emissiveIntensity = night ? 9 : 0.25;
  }
  // 충돌 계산에 쓰는 상자(차체 가운데). ahead: 화면에 보이는 때보다 몇 초 뒤의 자리인지
  box(ahead = 0) { const c = this.bx ||= { g: this.g }; c.psi = this.psi + this.w * ahead; c.x = this.x + this.vx * ahead + this.cx * Math.cos(c.psi); c.y = this.y + this.vy * ahead + this.cx * Math.sin(c.psi); c.vx = this.vx; c.vy = this.vy; return c; }
  solid(ahead) { const c = this.by ||= { m: this.g.m, I: this.I }; c.x = this.x + this.vx * ahead; c.y = this.y + this.vy * ahead; c.vx = this.vx; c.vy = this.vy; c.w = this.w; return c; }
  // 지금 하려는 일(봇, bot.js의 MOODS 번호)
  think(i) { if (i === this.mood) return; this.mood = i; if (!i || !MOODS[i]) return; const q = talkOf(i); this.talk.material.map = q.t; this.talk.material.needsUpdate = true; this.talk.scale.set(0.042 * q.w / 44, 0.042, 1); this.talk.center.set(0.5, -1.0); }
  lod(near) { if (this.isNear === near) return; this.isNear = near; this.near.visible = near; this.far.visible = !near; for (const w of this.wheels) { w.n.visible = w.cal.visible = near; w.f.visible = !near; } }
  dispose() { this.dead = true; this.group.removeFromParent(); this.tag.removeFromParent(); this.talk.removeFromParent(); this.talk.material.dispose(); this.tag.material.map.dispose(); this.tag.material.dispose(); for (const k in this.M) this.M[k].dispose(); if (this.plates) { this.plates[0].material.dispose(); for (const m of this.plates) m.geometry.dispose(); } }
}
const TMP = new THREE.Vector3(), TF = new THREE.Vector3(), TZ = new THREE.Vector3(), TX = new THREE.Vector3(), MB = new THREE.Matrix4();

export class Rivals {
  constructor(root, track, night) { Object.assign(this, { root, track, night }); this.map = new Map(); this.on = true; this.now = 0; this.hot = false; }
  add(id, info) { this.remove(id); const r = new Rival(this.root, id, info, this.track); this.map.set(id, r); return r; }
  remove(id) { const r = this.map.get(id); if (r) { r.dispose(); this.map.delete(id); } }
  get list() { return [...this.map.values()]; }
  push(id, s, now) { const r = this.map.get(id); if (r) r.push(s, now); }
  update(now, dt, camera) {
    this.now = now; const L = this.list; for (const r of L) { r.update(now, dt, this.track, this.night); r.d = r.shown ? camera.position.distanceTo(r.group.position) : 1e9; r.tag.material.opacity = clamp(1.3 - r.d / 420, 0.35, 1) * (r.d < 4 ? 0 : 1); r.talk.visible = this.chat !== false && r.shown && r.mood > 0 && r.d > 5 && r.d < 95; if (r.talk.visible) r.talk.position.copy(r.tag.position); }
    L.sort((a, b) => a.d - b.d).forEach((r, i) => r.lod(i < 2 && r.d < (r.isNear ? NEAR + 3 : NEAR)));
  }
  // 이 컴퓨터에서 달리는 차(내 차 또는 봇)가 다른 차들과 부딪혔는지. id, slot: 이 차의 번호와 출발 칸, ahead: 이번 화면에서 몇 초 나아간 때인지. 부딪히면 양쪽 다 그 자리에서 밀린다
  collide(car, id, slot, ahead) {
    let hit = 0; if (!this.on) return 0;
    for (const r of this.map.values()) {
      if (r.id === id || !r.shown || r.s.flags & FLAG.ghost || (r.x - car.x) ** 2 + (r.y - car.y) ** 2 > 81) continue; const k = contact(car, r.box(ahead)); if (!k) continue; const u = [car.vx, car.vy, r.vx, r.vy], v = shove(car, r.solid(ahead), k), D = shove.d, c = r.local; if (v > 0.4 && this.onHit) this.onHit(id, car, r, k, u, v); if (v > 0.15) { car.jolt = this.now + ahead; if (c) c.jolt = car.jolt; }
      if (c) { c.x += D.x; c.y += D.y; c.vx += D.vx; c.vy += D.vy; c.r += D.w; r.x += D.x; r.y += D.y; r.vx += D.vx; r.vy += D.vy; r.w += D.w; }      // 방장 컴퓨터에서 달리는 봇은 진짜로 민다
      else { const t = this.now + ahead; r.kick(id, slot, t, D); if (v > 0.02) { const m = r.mine.get(id) || { t: -1e9, v: 0 }; m.v = (t - m.t > 0.5 ? 0 : m.v) + v; m.t = t; r.mine.set(id, m); this.hot = true; } }      // mine: 내가 스스로 느낀 충격(상대가 알려 준 것과 겹쳐 받지 않게)
      if (v > hit) hit = v;
    } return hit;
  }
  dots() { return this.list.filter((r) => r.shown).map((r) => ({ x: r.x, y: r.y, psi: r.psi, color: r.color })); }
  // 달리다 멈칫하지 않게, 출발 전에 가까운 모양·먼 모양을 한 번씩 다 준비한다
  async warm(renderer, scene, camera) { await Promise.all(this.list.map((r) => r.ready)); for (const r of this.list) { r.group.visible = true; r.near.visible = r.far.visible = true; for (const w of r.wheels) w.n.visible = w.f.visible = w.cal.visible = true; r.isNear = undefined; } try { await Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 8000))]); } catch (e) { console.warn(e); } for (const r of this.list) r.lod(false); }
  dispose() { for (const r of this.map.values()) r.dispose(); this.map.clear(); for (const l of lives.values()) if (l) l.tex.dispose(); lives.clear(); }
}
