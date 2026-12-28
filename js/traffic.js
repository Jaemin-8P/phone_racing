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
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// ── 공사 구간과 갓길 고장차(38차). 맨 왼쪽(중앙분리대 옆)과 오른쪽 갓길이 늘 비어 있어서, 거기로만 달리면 아무도 안 만나고 이겼다
// 2km쯤마다 왼쪽이나 오른쪽 끝 차로를 고깔로 막는다. 안에는 칸막이 세 줄(부수면 한 줄마다 속도 22%를 잃는다)과 공사 트럭(단단하다)이 있다. 갓길에는 비상등 켠 고장차가 서 있다
// 자리는 seed로 정해서 같이 달리는 사람에게는 모두 같은 자리이고, 싱글플레이는 맵마다 늘 같은 자리다(기록이 공평하게)
const TAPER = 90, OR = 0xf07a1c;
class Works {
  constructor(tr, root, night) {
    this.tr = tr; this.t = tr.t; this.root = root; const t = this.t, hw = t.samples[0].hw, lw = 2 * hw / tr.LN; this.hw = hw; this.x0 = hw - lw;      // 막는 자리는 차로 경계(x0)부터 벽까지
    const paint = (g, f) => { const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new THREE.Color(); for (let i = 0; i < n; i++) { k.set(f(g.attributes.position.getY(i), g.attributes.position.getX(i))); c.set([k.r, k.g, k.b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
    const join = (L) => { const P = [], N = [], C = [], U = []; for (const g0 of L) { const g = g0.index ? g0.toNonIndexed() : g0; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array); U.push(...(g.attributes.uv ? g.attributes.uv.array : new Array(g.attributes.position.count * 2).fill(0))); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); return g; };
    const std = (key, o) => patch(new THREE.MeshStandardMaterial({ roughness: 0.7, vertexColors: true, ...o }), { key: 'works-' + key, noIbl: true }), glow = night ? 0.35 : 0.04;
    const inst = (g, m, n) => { const q = new THREE.InstancedMesh(g, m, n); q.count = 0; q.frustumCulled = false; q.castShadow = true; q.receiveShadow = true; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(q); return q; };
    // 고깔: 70cm, 흰 띠 두 줄
    const cone = join([paint(new THREE.BoxGeometry(0.42, 0.05, 0.42).translate(0, 0.025, 0), () => 0x1d1e20), paint(new THREE.CylinderGeometry(0.035, 0.155, 0.7, 10, 7, true).translate(0, 0.4, 0), (y) => ((y > 0.34 && y < 0.46) || (y > 0.54 && y < 0.66) ? 0xf4f2ea : OR))]);
    // 칸막이: 빨강·하양 빗금 판 두 장 + 다리 + 경광등
    const tex = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const q = new THREE.CanvasTexture(c); q.colorSpace = THREE.SRGBColorSpace; q.anisotropy = 4; return q; };
    const stripe = tex(256, 64, (g, w, h) => { g.fillStyle = '#f3f1e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#d2281e'; for (let x = -64; x < w; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 96, 0); g.lineTo(x + 64, 0); g.fill(); } });
    const W3 = 0xffffff, bar = join([paint(new THREE.BoxGeometry(0.05, 0.26, 1.42).translate(0, 0.92, 0), () => W3), paint(new THREE.BoxGeometry(0.05, 0.22, 1.42).translate(0, 0.52, 0), () => W3)]), leg = join([...[-0.6, 0.6].flatMap((z) => [paint(new THREE.BoxGeometry(0.05, 1.08, 0.05).rotateZ(0.16).translate(-0.12, 0.52, z), () => 0x8a8d90), paint(new THREE.BoxGeometry(0.05, 1.08, 0.05).rotateZ(-0.16).translate(0.12, 0.52, z), () => 0x8a8d90)]), paint(new THREE.BoxGeometry(0.36, 0.12, 0.3).translate(0, 0.06, -0.6), () => 0x5b4a35), paint(new THREE.BoxGeometry(0.36, 0.12, 0.3).translate(0, 0.06, 0.6), () => 0x5b4a35)]);
    const lamp = paint(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 10).translate(0, 1.13, 0.55), () => 0xffa21a);
    this.lampM = std('lamp', { emissive: 0xff8a10, emissiveIntensity: 1 }); this.cones = inst(cone, std('cone', { emissive: OR, emissiveIntensity: glow * 0.5 }), 190); this.bars = [inst(bar, std('bar', { map: stripe, emissive: 0xffffff, emissiveMap: stripe, emissiveIntensity: glow }), 60), inst(leg, std('leg', {}), 60), inst(lamp, this.lampM, 60)];
    // 화살표 전광판 수레: 화살표가 비켜 갈 쪽을 가리킨다
    const arrow = tex(256, 128, (g, w, h) => { g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb21e'; const dot = (x, y) => { g.beginPath(); g.arc(x, y, 5.2, 0, 7); g.fill(); }; for (const x0 of [34, 104, 174]) for (let k = -4; k <= 4; k++) dot(x0 + 44 - Math.abs(k) * 11, h / 2 + k * 12); });
    const cart = join([paint(new THREE.BoxGeometry(1.5, 0.5, 1.5).translate(0.1, 0.55, 0), () => OR), paint(new THREE.BoxGeometry(0.1, 1.2, 0.1).translate(0, 1.3, 0), () => 0x777a7d), ...[-0.72, 0.72].map((z) => paint(new THREE.CylinderGeometry(0.3, 0.3, 0.18, 12).rotateX(Math.PI / 2).translate(0.1, 0.3, z), () => 0x17181a)), paint(new THREE.BoxGeometry(0.09, 1.2, 2.3).translate(0.02, 2.35, 0), () => 0x1a1b1d)]);
    this.arrM = std('arr', { vertexColors: false, map: arrow, emissive: 0xffffff, emissiveMap: arrow, emissiveIntensity: 1.5 }); const face = (m) => { const g = new THREE.PlaneGeometry(2.2, 1.1).rotateY(-Math.PI / 2).translate(-0.035, 2.35, 0); if (m) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, 1 - u.getX(i)); } return g; };
    this.cart = inst(cart, std('cart', {}), 6); this.arr = { 1: inst(face(0), this.arrM, 6), [-1]: inst(face(1), this.arrM, 6) };
    // 안내판: 600m·300m 앞과 바로 앞. 세로로 세우고 막힌 차로를 그림으로 보여 준다(글자를 다 못 읽어도 알게). 오른쪽 것은 방음벽에 묻히지 않게 판만 갓길 쪽으로 내민다
    const F = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans CJK KR",sans-serif', sign = (L, bg, g0) => tex(340, 512, (g, w, h) => {
      g.fillStyle = '#17181a'; g.fillRect(0, 0, w, h); g.fillStyle = bg; g.fillRect(9, 9, w - 18, h - 18); g.fillStyle = '#141414'; g.textAlign = 'center'; L.forEach((x, k) => { let px = 116; do { g.font = `900 ${px}px ${F}`; px -= 4; } while (g.measureText(x).width > w - 44 && px > 30); g.fillText(x, w / 2, (g0 ? 122 : 150) + k * (g0 ? 116 : 138)); });
      if (g0) for (let k = 0; k < tr.LN; k++) { const x = w / 2 + (k - (tr.LN - 1) / 2) * 60, shut = k === (g0 > 0 ? 0 : tr.LN - 1); g.lineWidth = 17; g.strokeStyle = g.fillStyle = shut ? '#c01810' : '#141414'; g.beginPath(); g.moveTo(x, h - 34); g.lineTo(x, shut ? h - 150 : h - 190); g.stroke(); if (shut) { g.fillRect(x - 27, h - 172, 54, 24); } else { g.beginPath(); g.moveTo(x - 24, h - 180); g.lineTo(x, h - 226); g.lineTo(x + 24, h - 180); g.fill(); } }
    });
    this.post = inst(paint(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 8).translate(0.1, 1.6, 0), () => 0x7a7d80), std('post', {}), 34); this.back = inst(paint(new THREE.BoxGeometry(0.07, 2.62, 1.76).translate(0.045, 3.35, 0), () => 0x55585c), std('back', {}), 34); this.sign = {};
    const mk = (n, L, bg, g0) => { const T = sign(L, bg, g0); this.sign[n] = inst(new THREE.PlaneGeometry(1.7, 2.56).rotateY(-Math.PI / 2).translate(0, 3.35, 0), std('sign', { vertexColors: false, color: night ? 0x2e2e2e : 0xffffff, map: T, emissive: 0xffffff, emissiveMap: T, emissiveIntensity: night ? 0.62 : 0.06 }), 6); };
    for (const g of [1, -1]) for (const d of [600, 300, 100]) mk(g * d, d === 100 ? ['공사중', '서행'] : ['공사중', d + 'm'], '#f58a1f', g); mk('n200', ['갓길', '없음', '200m'], '#f2c41c'); mk('n0', ['갓길', '없음', '시작'], '#f2c41c');
    this.zones = []; this.fly = []; this.prev = new Map(); this.last = ''; this.M = new THREE.Matrix4(); this.warned = null; this.bang = 0;
  }
  all() { return [this.cones, ...this.bars, this.cart, this.arr[1], this.arr[-1], this.post, this.back, ...Object.values(this.sign)]; }
  // 안내판 하나: k 어떤 판, q 길을 따라 몇 m, e 1 왼쪽 분리대 위 / -1 오른쪽 가드레일 뒤
  board(k, q, e, put) { if (q < 20) return; const p = this.tr.at(q), W = (e > 0 ? this.t.wallL : this.t.wallR)[p.i], y = p.z + (e > 0 ? 1.0 : 0), at = (lat) => { this.M.makeRotationY(Math.atan2(p.ty, p.tx)); this.M.setPosition(p.x + p.nx * lat, y, -(p.y + p.ny * lat)); return this.M; }; put(this.post, at(e > 0 ? W + 0.37 : -(W + 0.12))); at(e > 0 ? W + 0.37 : -(W - 0.5)); put(this.back, this.M); put(this.sign[k], this.M); }
  // 자리 정하기. 돌려주는 값: 서 있는 차들(공사 트럭과 고장차). 다른 차들과 같이 그리고, 부딪히면 벽처럼 단단하다
  plan(seed) {
    const R = rng(seed), t = this.t, tr = this.tr, sp = t.spacing, s0 = t.startI * sp, s1 = t.finishI * sp, cars = []; this.zones = []; this.fly = []; this.prev.clear(); this.last = ''; this.warned = null; let s = s0 + 950 + R() * 450, last = 0, run = 0;
    const park = (kind, s, lat, yaw, col, solid = false) => { const c = tr.make(false), g = carKit(kind); Object.assign(c, { fix: true, solid, id: -1, kind, s, lat, want: lat, yaw, col, v: 0, v0: 0, no: (R() * TP.n) | 0, g: solid ? { ...g, m: 40000 } : g, stun: 1, lane: -1, lane0: -1, off: false, home: [s, lat, yaw] }); cars.push(c); return c; };
    while (s < s1 - 700) {
      let g = R() < 0.62 ? 1 : -1; run = g === last ? run + 1 : 1; if (run > 2) { g = -g; run = 1; } last = g; const len = 215 + R() * 60; let a = s, W = this.wall(a - 25, a + len + 25, g); for (let k = 0; k < 12 && W[1] - W[0] > 0.1; k++) { a += 40; W = this.wall(a - 25, a + len + 25, g); } if (a > s1 - 650) break; const b = a + len, x0 = g * this.x0, xw = g * (W[0] - 0.25), w = Math.abs(xw - x0), mid = (x0 + xw) / 2, z = { a, b, g, x0, xw, lane: g > 0 ? 0 : tr.LN - 1, cones: [], rows: [] };
      for (let q = 0; q <= TAPER; q += 7.5) z.cones.push({ s: a + q, lat: xw + (x0 + g * 0.2 - xw) * (q / TAPER) }); for (let q = TAPER + 9; a + q < b; q += 9) z.cones.push({ s: a + q, lat: x0 + g * 0.2 }); for (let q = 1; q <= 2; q++) z.cones.push({ s: b + q * 5, lat: x0 + (xw - x0) * q * 0.36 });
      const n = Math.max(2, Math.floor(w / 1.62)); for (const q of [106, 128, 150]) z.rows.push({ s: a + q, k: 0.22, by: new Set(), items: Array.from({ length: n }, (_, i) => ({ s: a + q + (R() - 0.5) * 0.5, lat: x0 + (xw - x0) * (i + 0.5) / n, w: 0.72, yaw: (R() - 0.5) * 0.18 })) }); z.rows.push({ s: a + TAPER + 2, k: 0.28, by: new Set(), cart: true, items: [{ s: a + TAPER + 2, lat: g > 0 ? mid : x0 - 2.0, w: 1.15, yaw: 0 }] });
      park('truck', a + 182, g > 0 ? mid : x0 - 1.7, 0.03 * g, 0xe8a51c, true); if (g < 0 && w > 5.4) park('pickup', a + 178, xw + 1.3, -0.04, 0xe8a51c, true);
      this.zones.push(z); s = b + 1500 + R() * 900;
    }
    // 갓길 고장차: 뒤에 고깔 세 개. 갓길이 넓은 자리에만, 공사 구간 가까이는 빼고
    for (let q = s0 + 330 + R() * 160; q < s1 - 200; q += 270 + R() * 240) { if (this.zones.some((z) => z.g < 0 && q > z.a - 220 && q < z.b + 90) || this.wall(q - 45, q + 12, -1)[0] < this.hw + 2.6) continue; const u = R(), kind = u < 0.34 ? 'truck' : u < 0.5 ? 'van' : u < 0.75 ? 'sedan' : 'suv', c = park(kind, q, -(this.hw + 1.62), (R() - 0.5) * 0.08, PAINTS[(R() * PAINTS.length) | 0]); this.zones.push({ a: q - 24, b: q + 6, g: 0, cones: [20, 14, 9].map((d, i) => ({ s: q - c.g.L / 2 - d, lat: -(this.hw + 0.5 + i * 0.35) })), rows: [] }); }
    for (const [a, b] of this.t.slim || []) this.zones.push({ a, b, g: 0, slim: true, cones: [], rows: [] });
    for (const z of this.zones) for (const o of [...z.cones, ...z.rows.flatMap((k) => k.items)]) { const p = this.tr.at(o.s); o.m = new THREE.Matrix4().compose(new THREE.Vector3(p.x + p.nx * o.lat, p.z + 0.012, -(p.y + p.ny * o.lat)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(p.ty, p.tx) + (o.yaw || 0), Math.atan(p.sl), 'YZX')), new THREE.Vector3(1, 1, 1)); o.m0 = o.m.clone(); }
    this.zones.sort((a, b) => a.a - b.a); this.cars = cars; return cars;
  }
  // 처음부터 다시: 쓰러진 것들을 세우고, 밀린 고장차를 제자리로
  heal() { this.fly = []; this.prev.clear(); this.last = ''; this.warned = null; for (const z of this.zones) { for (const o of [...z.cones, ...z.rows.flatMap((k) => k.items)]) if (o.off) { o.off = false; o.m.copy(o.m0); } for (const k of z.rows) k.by.clear(); } for (const c of this.cars) { [c.s, c.lat, c.yaw] = c.home; c.v = c.latV = 0; c.stun = 1; c.bumped = false; } }
  // a~b 사이에서 벽이 가장 가까운 거리와 먼 거리(g: 1 왼쪽, -1 오른쪽)
  wall(a, b, g) { const t = this.t, W = g > 0 ? t.wallL : t.wallR; let m = 1e9, M = 0; for (let i = Math.max(0, Math.floor(a / t.spacing)); i <= Math.min(t.N - 1, Math.ceil(b / t.spacing)); i++) { m = Math.min(m, W[i]); M = Math.max(M, W[i]); } return [m, M]; }
  // lane 차로가 s 앞(near m 안)에서 막히거나 지금 막혀 있는지
  shut(lane, s, near) { for (const z of this.zones) if (z.g && z.lane === lane && s < z.b + 6 && s > z.a - near) return z; return null; }
  // 봇이 볼 상자들: 막힌 자리를 22m씩 나눠서
  boxes(s, reach, L) { this.zones.forEach((z, k) => { if (!z.g || z.b < s - 45 || z.a > s + reach) return; if (!z.box) { z.box = []; const { x0, xw } = z; for (let q = z.a + 22; q < z.b + 10; q += 22) { const e = xw + (x0 - xw) * Math.min(1, (q + 4 - z.a) / TAPER), lat = (e + xw) / 2, p = this.tr.at(q); z.box.push({ id: 5000 + k * 20 + z.box.length, road: true, s: q, x: p.x + p.nx * lat, y: p.y + p.ny * lat, psi: Math.atan2(p.ty, p.tx), vx: 0, vy: 0, h: p.i, want: lat, g: { L: 22, W: Math.abs(xw - e) + 0.3, m: 40000 } }); } } for (const b of z.box) if (b.s > s - 45 && b.s < s + reach) L.push(b); }); return L; }
  // 달리는 차가 고깔·칸막이를 치면 날아간다. id: 차마다 다른 이름, real: 내 컴퓨터가 계산하는 차(속도를 잃는다). 돌려주는 값: 충격(m/s)
  strike(id, s, lat, v, car, real) {
    const p0 = this.prev.get(id) ?? s, lo = Math.min(p0, s) - 2.3, hi = Math.max(p0, s) + 2.3; this.prev.set(id, s); if (Math.abs(s - p0) > 40 || v < 1) return 0; let hit = 0;
    for (const z of this.zones) {
      if (z.a > hi + 5 || z.b + 14 < lo || z.slim) continue;
      for (const c of z.cones) if (!c.off && c.s > lo && c.s < hi && Math.abs(c.lat - lat) < 1.12) { this.knock(c, this.cones, v, lat); if (real) { car.vx *= 0.994; car.vy *= 0.994; } hit = Math.max(hit, 0.7); }
      for (const r of z.rows) if (r.s > lo && r.s < hi) { let any = false; for (const o of r.items) if (!o.off && Math.abs(o.lat - lat) < o.w + 0.92) { this.knock(o, r.cart ? this.cart : this.bars[0], v, lat); any = true; } if (any) { if (real && !r.by.has(id)) { r.by.add(id); car.vx *= 1 - r.k; car.vy *= 1 - r.k; car.r *= 0.7; } hit = Math.max(hit, Math.min(9, 2 + v * r.k * 0.5)); } }
    }
    return hit;
  }
  knock(o, mesh, v, lat) { o.off = true; this.last = ''; const p = this.tr.at(o.s), k = 0.55 + Math.random() * 0.45, y = (o.lat - lat) * 2.2 + (Math.random() - 0.5) * 3; const q = new THREE.Quaternion(), e = new THREE.Vector3(), w = new THREE.Vector3(); o.m.decompose(e, q, w); o.f = { p: e, q, v: new THREE.Vector3((p.tx * v + p.nx * y) * k, 1.5 + Math.random() * 2.5 + v * 0.05, -(p.ty * v + p.ny * y) * k), w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16), g: p.z + 0.08, t: 0 }; this.fly.push(o); if (this.fly.length > 60) this.fly.shift(); }
  // 가까운 공사 안내: 700m 안으로 들어오면 한 번. [거리, 막힌 쪽]. 갓길로 달리고 있으면 갓길이 없어지는 것도 알린다(막힌 쪽 0)
  ahead(s, lat) { const z = this.zones.find((z) => (z.g ? z.a - s < 700 : z.slim && lat < -this.hw - 0.2 && z.a - s < 320) && z.a > s + 60); if (!z || this.warned === z) return null; this.warned = z; return [z.a - s, z.g]; }
  update(dt, s, time, on) {
    for (const m of this.all()) m.visible = on; if (!on) return; const blink = time * 1.6 % 1 < 0.55; this.lampM.emissiveIntensity = blink ? 2.4 : 0.12; this.arrM.emissiveIntensity = time * 1.25 % 1 < 0.62 ? 1.9 : 0.05;
    let live = false; for (const o of this.fly) { const f = o.f; if (f.t > 4) continue; live = true; f.t += dt; f.v.y -= 9.8 * dt; f.p.addScaledVector(f.v, dt); if (f.p.y < f.g) { f.p.y = f.g; f.v.y = Math.abs(f.v.y) * 0.35; f.v.x *= 0.72; f.v.z *= 0.72; f.w.multiplyScalar(0.62); if (f.v.length() < 0.6) f.t = 9; } const a = f.w.length() * dt; if (a > 1e-4) f.q.premultiply(new THREE.Quaternion().setFromAxisAngle(f.w.clone().normalize(), a)); o.m.compose(f.p, f.q, new THREE.Vector3(1, 1, 1)); }
    const L = this.zones.filter((z) => z.b > s - 160 && z.a < s + 1250), key = L.map((z) => z.a | 0).join(); if (key === this.last && !live) return; this.last = key;
    const n = new Map(), put = (m, M) => { const k = n.get(m) || 0; if (k < m.instanceMatrix.count) { m.setMatrixAt(k, M); n.set(m, k + 1); } };
    for (const z of L) {
      for (const c of z.cones) put(this.cones, c.m); for (const r of z.rows) for (const o of r.items) if (r.cart) { put(this.cart, o.m); put(this.arr[z.g > 0 ? 1 : -1], o.m); } else for (const m of this.bars) put(m, o.m);
      if (z.slim) { this.board('n200', z.a - 270, -1, put); this.board('n0', z.a - 70, -1, put); } if (z.g) for (const d of [600, 300, 100]) for (const e of [1, -1]) this.board(z.g * d, z.a - d, e, put);
    }
    for (const m of this.all()) { m.count = n.get(m) || 0; m.instanceMatrix.needsUpdate = true; }
  }
  dots(s) { const L = []; for (const z of this.zones) if (z.g && Math.abs(z.a - s) < 900) for (let q = z.a; q <= z.b; q += 45) { const p = this.tr.at(q), x = z.x0 + z.g * 2; L.push({ x: p.x + p.nx * x, y: p.y + p.ny * x, psi: Math.atan2(p.ty, p.tx), color: '#ff8a1e' }); } return L; }
  dispose() { for (const m of this.all()) { this.root.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); m.dispose(); } }
}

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
    this.works = new Works(this, root, night); this.mode(null);
    this.time = 0; this.M = new THREE.Matrix4(); this.e = new THREE.Euler(0, 0, 0, 'YZX'); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1); this.sz = new THREE.Vector3(); this.pb = new THREE.Vector3(); this.c = new THREE.Color();
  }
  make(opp) { return { opp, s: 0, lane: 0, lat: 0, want: 0, v: 25, v0: 25, kind: 'sedan', col: 0, blink: 0, hold: 0, stun: 0, yaw: 0, latV: 0, side: 0, brake: false, hurry: 0.5, ph: 0, roll: 0 }; }
  at(s) { const t = this.t, N = t.N, u = clamp(s / t.spacing, 0, N - 1.001), i = u | 0, f = u - i, a = t.samples[i], b = t.samples[i + 1]; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny, sl: a.sl, i }; }
  // 누가 차들을 움직이는지: null 혼자 달릴 때, 'host' 내가 모두를 위해, 'guest' 방장이 알려 주는 대로. seed: 모두 같은 차종·색이 되게 하는 번호
  mode(net, seed = 0) { this.net = net; this.seed = seed; this.ghost = false; this.list = []; this.flow = []; this.near = []; this.hits = 0; this.sentAt = new Map(); this.felt = new Map(); this.gave = new Map(); this.newest = -1e9; this.lag = 0.25; this.slow = this.calm = false; for (let i = 0; i < (net ? SLOTS : this.count); i++) this.flow.push(Object.assign(this.make(false), { id: i, gen: 0, off: true, offT: -99, T: -1e9, box: { id: 0, road: true } })); this.list.push(...this.flow); for (let i = 0; i < 20; i++) { const c = this.make(true); this.dress(c, (Math.random() * this.LN) | 0); c.s = -999; this.list.push(c); } this.fix = this.works.plan(net ? seed * 7 + 3 : [...(this.t.def.key || 'hw')].reduce((a, b) => (Math.imul(a, 31) + b.charCodeAt(0)) | 0, 7)); this.list.push(...this.fix); }
  // 달리는 사람 둘레 창 안에 차를 고르게 뿌린다. from: 몇 m 앞부터(0이면 아직 아무도 없음: 멀티플레이는 출발 신호가 켜질 때 뿌린다)
  reset(s, from = this.net ? 0 : 130) {
    this.s = s; this.hits = 0; this.near = []; this.works.heal();
    for (const c of this.list) { if (c.fix) continue; c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; if (c.opp) { this.dress(c, (Math.random() * this.LN) | 0); c.s = s - 300 + Math.random() * 1500; } else if (from && this.net !== 'guest' && c.id < this.count) { this.spawn(c, s + from + Math.random() * (1030 - from), true); if (this.slow) c.v *= 0.35; } else { c.off = true; c.offT = -99; } }
  }
  // seed: 멀티플레이에서는 이 번호로 차종·색·번호판을 정해서 모두에게 같은 차로 보인다
  dress(c, lane, seed) { let q = seed === undefined ? 0 : (seed * 2654435761 + 12345) >>> 0; const R = seed === undefined ? Math.random : () => ((q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296), r = R(); c.off = false; c.lane0 = lane; c.lane = lane; c.no = (R() * TP.n) | 0; c.kind = lane >= this.LN - 2 && r < 0.42 ? (r < 0.20 ? 'truck' : r < 0.31 ? 'bus' : 'pickup') : r < 0.58 ? 'sedan' : r < 0.80 ? 'suv' : r < 0.90 ? 'hatch' : 'van'; c.col = PAINTS[(R() * PAINTS.length) | 0]; if (c.kind === 'bus') c.col = [0xf0f0ee, 0xd8dce0, 0xe8d8b0][(R() * 3) | 0]; if (c.kind === 'truck') c.col = [0xe8e8e4, 0x3a5a9a, 0x9a2f28, 0x2f6a4a][(R() * 4) | 0]; if (c.kind === 'pickup') c.col = [0xf0f0ee, 0xf0f0ee, 0x2f5fa8, 0xbfc2c4][(R() * 4) | 0]; const [m0, m1] = this.mood[lane], P = PACE[c.kind]; c.hurry = m0 + (m1 - m0) * R(); c.ph = R() * 6.28; c.v0 = (P[0] + (P[1] - P[0]) * c.hurry + (R() - 0.5) * 6) / 3.6; c.v = c.v0; c.g = carKit(c.kind); c.b0 = 0.2 + 0.95 * R(); c.b1 = (R() - 0.5) * 0.6; c.camp = lane === 0 && !c.opp && R() < 0.42; if (c.camp) { c.hurry *= 0.55; c.v0 = (P[0] + (P[1] - P[0]) * c.hurry) / 3.6; c.v = c.v0; } c.lat = c.want = this.pos(c, lane); c.hold = 3 + R() * 12; c.stun = 0; c.yaw = 0; c.latV = 0; c.blink = 0; c.side = 0; }
  // 차로 안에서 달리는 자리(38차): 맨 왼쪽 차로의 차는 중앙분리대 쪽으로 붙어서, 분리대 옆 빈틈으로 다 지나갈 수 없게 한다. camp: 맨 왼쪽 차로에서 느긋하게 버티는 차
  pos(c, lane) { return this.lanes[lane] + (c.opp ? 0 : lane === 0 ? c.b0 : c.b1); }
  spawn(c, s, init) { c.gen = (c.gen + 1) & 31; for (let t = 0; t < 8; t++) { let ln = (Math.random() * (this.LN + 0.5)) | 0; if (ln >= this.LN) ln = 0; const q = s + (init ? (Math.random() - 0.5) * 120 : t * 18); if (this.works.shut(ln, q, 260)) ln = ln ? ln - 1 : 1; this.dress(c, ln, this.net ? this.seed + c.id * 37 + c.gen * 4099 : undefined); if (!this.flow.some((o) => o !== c && !o.off && o.lane === c.lane && Math.abs(o.s - q) < 26)) { c.s = q; return; } } c.s = s + 160; }
  // R: 멀티플레이 방장일 때 달리는 차들 [{ s 길을 따라 몇 m, lat 옆, v, far 멀리 있는 사람 컴퓨터의 차인지 }], now: 경기 시계(초)
  update(dt, car, idx, R, now = 0) {
    const t = this.t, me = t.samples[idx], ps = idx * t.spacing + (car.x - me.x) * me.tx + (car.y - me.y) * me.ty, plat = (car.x - me.x) * me.nx + (car.y - me.y) * me.ny, pv = car.vx * me.tx + car.vy * me.ty, end = (t.N - 1) * t.spacing; this.s = ps; this.time += dt; this.near.length = 0; const cnt = {}; for (const k of KINDS) cnt[k] = [0, 0]; let nb = 0, np = 0;
    if (!this.on) { for (const l of Object.values(this.mesh)) for (const m of l) m.visible = false; this.blob.visible = this.plates.visible = false; this.works.update(dt, ps, this.time, false); return; }
    if (this.net === 'guest') this.glide(dt, now); else { this.bump(this.flow); this.drive(dt, R || [{ s: ps, lat: plat, v: pv }], end); }
    this.ps = ps; this.plat = plat; this.bang = this.ghost ? 0 : this.works.strike('me', ps, plat, pv, car, true); if (R) for (const r of R) if (r.id !== undefined) this.works.strike(r.id, r.s, r.lat, r.v, r.car, !!r.car); this.works.update(dt, ps, this.time, true);      // bang: 내 차가 고깔·칸막이를 친 충격
    for (const c of this.list) {
      if (c.off || (c.fix && Math.abs(c.s - ps) > 1300)) continue; if (c.fix) { if (c.v > 0 || Math.abs(c.latV) > 0.01) { c.v = Math.max(0, c.v - 5.5 * dt); c.s += c.v * dt; this.skid(c, dt); } c.stun = 1; }
      if (c.opp) {      // 맞은편: 차로를 바꾸지 않고, 앞차가 느리면 뒤에 붙어 간다
        let gap = 1e9, lv = c.v0; for (const o of this.list) if (o !== c && o.opp && o.lane === c.lane && o.s < c.s) { const g = c.s - o.s - (o.g.L + c.g.L) / 2; if (g < gap) { gap = g; lv = o.v; } }
        const safe = 6 + c.v; let a = clamp((c.v0 - c.v) * 0.7, -2, 1.6); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.v = Math.max(0, c.v + a * dt); c.s -= c.v * dt; if (gap < -0.1 && gap > -4) c.s -= gap * 0.5; if (c.s < ps - 420) c.s = ps + 1100 + Math.random() * 300; }
      else if (Math.abs(c.s - ps) < 26 && c.s > 0) this.near.push(c);
      if (c.s < 2 || c.s > end - 2) continue;
      const q = this.at(c.s), lat = c.opp ? t.wallL[q.i] + 0.75 + this.opp[this.LN - 1 - c.lane] : c.lat, dir = c.opp ? -1 : 1, a = Math.atan2(q.ty * dir, q.tx * dir) + c.yaw + (c.side && c.blink <= 0 ? c.side * 0.035 : 0); c.x = q.x + q.nx * lat; c.y = q.y + q.ny * lat; c.psi = a; c.vx = q.tx * c.v * dir + (c.stun > 0 ? q.nx * c.latV : 0); c.vy = q.ty * c.v * dir + (c.stun > 0 ? q.ny * c.latV : 0); if (this.net === 'host' && !c.opp && !c.fix) { const b = c.box; b.id = 1000 + c.id + c.gen * 100; b.x = c.x; b.y = c.y; b.psi = a; b.vx = c.vx; b.vy = c.vy; b.g = c.g; b.h = q.i; b.want = c.side ? this.pos(c, c.next) : c.lat; }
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
      const Z = this.works.shut(c.lane, c.s, 430), out = Z ? (Z.g > 0 ? 1 : -1) : 0; if (Z && c.side === 0) { const g = Math.max(-3, Z.a + 16 - c.s - c.g.L / 2); if (g < gap && g < 120) { gap = g; lv = 0; } }
      const safe = 6 + c.v * (1.5 - 0.75 * c.hurry); let a = c.stun > 0 ? -5 : clamp((v0 - c.v) * 0.7, -2, 1.2 + 1.4 * c.hurry); if (gap < safe * 2) a = Math.min(a, clamp((lv - c.v) * 0.9 + (gap - safe) * 0.12, -8, 1.6)); c.brake = a < -1.2; c.v = Math.max(0, c.v + a * dt); c.s += c.v * dt;
      // 차선 바꾸기: 앞이 느리면 추월하러(급한 사람일수록 빨리), 느긋한 사람은 가끔 오른쪽으로. 옆 차선(달리는 사람 포함)이 비었을 때만
      c.hold -= dt; const stuck = (gap < safe * 2.6 && lv < v0 - 1.5) || !!out; if (stuck && (c.hurry > 0.4 || out)) c.hold = Math.min(c.hold, out ? 0.25 : 1.2 - c.hurry);
      if (c.stun <= 0 && c.side === 0 && c.hold < 0) {
        c.hold = out ? 0.3 : stuck ? 1.5 + Math.random() * 2 : 6 + Math.random() * 14;
        if (stuck || (!c.camp && Math.random() < 0.35)) { const n = c.lane + (out || (stuck ? (Math.random() < 0.75 ? -1 : 1) : c.hurry < 0.45 ? 1 : Math.random() < 0.5 ? -1 : 1)), near = out ? 13 : 24; if (n >= 0 && n < this.LN && !(n < this.LN - 3 && c.kind === 'truck' && !out) && !this.works.shut(n, c.s, 430)) { const l = this.lanes[n]; if (!F.some((o) => o !== c && Math.abs((o.side ? this.lanes[o.next] : this.lanes[o.lane]) - l) < 1 && Math.abs(o.s - c.s) < near + 1.6 * Math.max(0, o.s < c.s ? o.v - c.v : c.v - o.v)) && !R.some((r) => Math.abs(r.lat - l) < 3 && Math.abs(r.s - c.s) < 34)) { c.side = Math.sign(l - c.lat); c.next = n; c.blink = out ? 0.7 : 1.3; } } }
      }
      if (c.side) { if (c.blink > 0) c.blink -= dt; else { c.want = this.pos(c, c.next); c.lane = c.next; const d = c.want - c.lat, st = (out ? 1.9 : 1.25) * dt; if (Math.abs(d) <= st) { c.side = 0; c.lat = c.want; } else c.lat += Math.sign(d) * st; } }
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
  skid(c, dt, hw = this.t.samples[0].hw) { c.stun -= dt; c.lat = clamp(c.lat + c.latV * dt, -(this.t.wallR[this.at(c.s).i] - c.g.W / 2 - 0.05), hw - 0.9); c.latV *= Math.exp(-dt * 1.6); c.yaw *= Math.exp(-dt * 1.2); }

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
  boxes(s, reach) { const L = []; for (const c of this.flow) if (!c.off && c.box.id && c.s > s - 45 && c.s < s + reach) L.push(c.box); return this.works.boxes(s, reach, L); }
  close(s) { return this.list.filter((c) => !c.opp && !c.off && c.x !== undefined && Math.abs(c.s - s) < 26); }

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
      if (c.x === undefined || c.off) continue; const k = hitBox(car, c, this.net ? 0.03 : 0.25); if (k < 0) continue; hit = Math.max(hit, k); if (c.solid) continue; if (this.net === 'guest' && !c.fix) { c.mine = true; c.own = now + this.lag; }
      if (k > 0.05) {
        const q = this.t.samples[this.at(c.s).i], jx = -pushOut.jx / c.g.m, jy = -pushOut.jy / c.g.m, v = jx * q.tx + jy * q.ty, l = jx * q.nx + jy * q.ny; if (k > 0.6 && (c.fix ? !c.bumped : c.stun <= 0)) { this.hits++; c.bumped = true; } this.jolt(c, v, l, k); c.vx = q.tx * c.v + q.nx * c.latV; c.vy = q.ty * c.v + q.ny * c.latV;
        if (this.net === 'guest' && !c.fix) { let g = this.gave.get(c.id); if (!g || g.gen !== c.gen) this.gave.set(c.id, (g = { gen: c.gen, n: 0, v: 0, l: 0, k: 0, t: -9 })); if (now - g.t > 0.3) g.k = 0; g.on = true; g.v += v; g.l += l; g.k = Math.max(g.k, k); g.t = now; }
      }
    }
    return hit;
  }
  dots() { return !this.on ? [] : this.works.dots(this.s).concat(this.flow.filter((c) => !c.off && c.x !== undefined && Math.abs(c.s - this.s) < 500 && c.s > 2).map((c) => ({ x: c.x, y: c.y, psi: c.psi, color: '#9fb0c4' }))); }
  dispose() { this.works.dispose(); for (const m of [...Object.values(this.mesh).flat(), this.blob, this.plates]) { this.root.remove(m); m.dispose(); } this.plates.geometry.dispose(); this.plates.material.dispose(); this.blob.material.alphaMap.dispose(); this.blob.material.dispose(); }
}
