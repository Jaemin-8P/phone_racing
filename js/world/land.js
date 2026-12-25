// 땅: 길에 꼭 맞게 이어지는 지형. 실제 산 높이(DEM)가 있으면 그것을, 없으면 트랙 높이에 언덕을 얹어서 만든다.
import * as THREE from 'three';
import { noise2, clamp, smooth, mix, hash, roadZ } from './kit.js';
import { REST } from './rest.js';
import { GLSL, T } from './mats.js';
import { patch } from './kit.js';

// 땅 종류별 색: a 주된 바닥, b 섞이는 바닥, rock 비탈, forest 숲 그늘, fields 먼 들판 색들
const LANDS = {
  green: { a: [T.grass, 0x55673a], b: [T.dry, 0x7c7a40], rock: 0x7d776c, forest: 0x2c4020, fields: [0x58752f, 0x6d8438, 0x8b8a4a, 0x4a6428, 0x7a6a45], wood: 0.42 },
  park: { a: [T.grass, 0x566a3c], b: [T.grass, 0x73794a], rock: 0x7d776c, forest: 0x2f4522, fields: [0x5a7434, 0x7d8a56, 0x8a8578, 0x67784a, 0x8f8a7c], wood: 0.25 },
  forest: { a: [T.litter, 0x5d4d33], b: [T.grass, 0x4e5f34], rock: 0x6f695e, forest: 0x27391d, fields: [0x31481f, 0x3a5224, 0x2c4120, 0x44592b, 0x364b22], wood: 0.96 },
  alpine: { a: [T.grass, 0x5b733c], b: [T.grass, 0x6f8048], rock: 0x85817a, forest: 0x25381f, fields: [0x5d7f34, 0x6c8c3c, 0x527030, 0x5d7f34, 0x64803a], wood: 0.46 },
  dry: { a: [T.dry, 0x978655], b: [T.grass, 0x6d7440], rock: 0x9a8c74, forest: 0x3c4a28, fields: [0x9f8d5a, 0x84804a, 0xb39c6a, 0x6e7340, 0x8f7750], wood: 0.24 },
  wheat: { a: [T.dry, 0xb49a58], b: [T.grass, 0x6f7a3c], rock: 0x9a8c74, forest: 0x33451f, fields: [0xc2a65e, 0xb89a54, 0x7a8440, 0xa88c50, 0xcab070], wood: 0.10 },
  savanna: { a: [T.dry, 0xa08a52], b: [T.soil, 0x8a5c3c], rock: 0x8f7c66, forest: 0x55592f, fields: [0xa38c55, 0x93834c, 0xa9824f, 0x8d7f4a, 0x9f8a58], wood: 0.10 },
  desert: { a: [T.sand, 0xc3a57a], b: [T.gravel, 0xa38a68], rock: 0xa08a70, forest: 0x9d8a66, fields: [0xc3a57a, 0xb8996e, 0xcbb088, 0xb39468, 0xc0a074], wood: 0 },
  sand: { a: [T.sand, 0xcbb48c], b: [T.sand, 0xb79f78], rock: 0xa89478, forest: 0xa08c66, fields: [0xcbb48c, 0xc0a880, 0xd2bd98, 0xb8a078, 0xc8b088], wood: 0 },
  desertscrub: { a: [T.sand, 0xb79a70], b: [T.dry, 0x8f8250], rock: 0x94806a, forest: 0x6c6844, fields: [0xb89a70, 0xa58c60, 0xb09468, 0x9a8658, 0xb89c74], wood: 0.05 },
  dunes: { a: [T.dry, 0xa89a66], b: [T.sand, 0xd2c096], rock: 0xc8b488, forest: 0x5c6438, fields: [0x7f8a48, 0x93945a, 0xa89c6a, 0x6f7f40, 0xb4a678], wood: 0.08 },
  tropic: { a: [T.grass, 0x516d35], b: [T.soil, 0x8c5236], rock: 0x7d6a58, forest: 0x244420, fields: [0x44702a, 0x5b8234, 0x365c24, 0x4c742c, 0x73794a], wood: 0.52 },
  karst: { a: [T.dry, 0x8d8660], b: [T.grass, 0x5f6f3a], rock: 0xaaa598, forest: 0x37482a, fields: [0x6e7444, 0x8a8560, 0x5c6a3a, 0x7a7850, 0x97906c], wood: 0.40, rk: 0.055 },
  korea: { a: [T.grass, 0x5c6a3c], b: [T.dry, 0x867c48], rock: 0x7f776a, forest: 0x2e4323, fields: [0x8a9a48, 0x7d9040, 0xa09c54, 0x64803a, 0x8f8a58], wood: 0.62 },
  city: { a: [T.concrete, 0x74726c], b: [T.asphalt, 0x5c5b59], rock: 0x7d776c, forest: 0x3b4d2a, fields: [0x7b7972, 0x86837b, 0x6d6b66, 0x5f6f45, 0x8c877d], wood: 0.10 },
  lot: { a: [T.asphalt, 0x69686a], b: [T.concrete, 0x8b8880], rock: 0x7d776c, forest: 0x4a5a34, fields: [0x8f8a80, 0x7b7972, 0x9a927f, 0x86837b, 0x6d6b66], wood: 0.03 },
};
const SEASON = { autumn: { forest: 0x7a4a1e, fields: [0x8a5a26, 0xa0702c, 0x6d5a2a, 0x94491f, 0x7f6a30] }, spring: { forest: 0x5d6b38, fields: [0x6f8440, 0x9a9468, 0x5f7838, 0xb79a92, 0x7f8c4c] } };

// 가장 가까운 길 찾기(가까운 곳은 촘촘한 격자, 먼 곳은 성긴 격자)
class Near {
  constructor(track) {
    const { samples: S, N, spacing } = track; this.t = track; this.S = S; this.i = 0; this.d = 0; this.lat = 0;
    this.f = this.grid(24, 1); this.st = Math.max(1, Math.round(14 / spacing)); this.c = this.grid(220, this.st); this.far = []; for (let i = 0; i < N; i += Math.max(1, Math.round(110 / spacing))) this.far.push(i);
  }
  grid(cell, step) { const m = new Map(), { S } = this; for (let i = 0; i < S.length; i += step) { const k = Math.floor(S[i].x / cell) * 65537 + Math.floor(S[i].y / cell); let l = m.get(k); if (!l) m.set(k, l = []); l.push(i); } return { m, cell }; }
  scan(g, x, y, R) {
    const { m, cell } = g, { S } = this, cx = Math.floor(x / cell), cy = Math.floor(y / cell); let best = -1, bd = 1e18;
    for (let r = 0; r <= R; r++) {
      if (best >= 0 && (r - 1) * cell > Math.sqrt(bd)) break;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += Math.abs(a) === r ? 1 : 2 * r || 1) { const l = m.get((cx + a) * 65537 + cy + b); if (l) for (const i of l) { const s = S[i], d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y); if (d < bd) { bd = d; best = i; } } }
    }
    this.bd = bd; return best;
  }
  at(x, y) {
    const { S, t } = this; let i = this.scan(this.f, x, y, 3);
    if (i < 0 || this.bd > 48 * 48) {
      i = this.scan(this.c, x, y, 4); let bd = this.bd;
      if (i < 0) { bd = 1e18; for (const j of this.far) { const s = S[j], d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; i = j; } } }
      const s0 = i; for (let k = -this.st; k <= this.st; k++) { const j = t.ix(s0 + k), s = S[j], d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; i = j; } } this.bd = bd;
    }
    const s = S[i]; this.i = i; this.d = Math.sqrt(this.bd); this.lat = (x - s.x) * s.nx + (y - s.y) * s.ny;
    return i;
  }
}

export function buildLand(ctx) {
  const { track, def, ter, city, root } = ctx, { samples: S, N, spacing, ix, open } = track, seed = hash(def.key), n1 = noise2(seed % 9973), n2 = noise2(seed % 7919 + 5), near = new Near(track);
  const L = { ...(LANDS[def.land] || LANDS.green), ...(SEASON[def.autumn ? 'autumn' : def.season] || {}) }, osm = !!city;
  // ── 다리(땅에서 떠 있는 길): 도시 지도의 높은 길, 물 위 구간, 아래로 다른 길이 지나가는 곳
  const deck = new Uint8Array(N), inR = (f, a, b) => (a <= b ? f >= a && f <= b : f >= a || f <= b);
  let sea = def.sea ?? -1.6;
  if (def.key === 'seohae') sea = 4;
  if (def.key === 'gwangan') { sea = 0; for (let i = 0; i < N; i++) if (S[i].z > 5.2) deck[i] = 1; }
  // 바다를 건너는 다리(27차): 길 양쪽이 모두 바다인 구간. land2: 끝에서 이만큼(m)은 건너편 땅, island: 도착선 둘레의 섬
  const secs = (def.water || []).map(([ty, side, a, b, dist]) => ({ ty, side, a: a * N, b: side === 'B' && def.land2 ? N - 1 - def.land2 / spacing : b * N, dist })), isl = def.island ? S[ix(track.finishI + Math.round(20 / spacing))] : null;
  const islD = (x, y) => { const dx = x - isl.x, dy = y - isl.y, u = (dx * isl.tx + dy * isl.ty) / 540, v = (-(dx * isl.nx + dy * isl.ny) - 70) / 265; return (Math.hypot(u, v) - 1) * 265 + 70 * (n2(x * 0.007 + 9, y * 0.007 + 9) - 0.5); };      // 섬 물가까지 거리(− 는 섬 안)
  const seaB = (i, q) => Math.min(80, Math.min(i - q.a, q.b - i) * spacing * 0.8 - 30);
  for (const q of secs) if (q.side === 'B') for (let i = 0; i < N; i++) if (i > q.a && i < q.b && seaB(i, q) > -30 && !(isl && islD(S[i].x, S[i].y) < -118)) deck[i] = 1;
  {
    const g = near.grid(12, 1).m, r = Math.round(60 / spacing);
    for (let i = 0; i < N; i++) { const cx = Math.floor(S[i].x / 12), cy = Math.floor(S[i].y / 12); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of g.get((cx + a) * 65537 + cy + b) || []) { const dj = Math.abs(i - j); if (Math.min(dj, open ? dj : N - dj) > r && S[i].z - S[j].z > 3.5 && def.edge === 'touge' && Math.hypot(S[i].x - S[j].x, S[i].y - S[j].y) < S[i].hw + S[j].hw + 3) for (let k = -9; k <= 9; k++) deck[ix(i + k)] = 1; } }
    // 산길이 아닌 곳은 정말로 엇갈리는 자리만 다리로(27차: 모나코 헤어핀 아래에 없던 다리가 생겼다). 아래 길의 벽을 다 덮을 만큼
    for (const [i, j] of track.cross || []) for (let k = -Math.round(70 / spacing); k <= Math.round(70 / spacing); k++) { const q = S[ix(i + k)]; let m = 1e9; for (let t = -Math.round(60 / spacing); t <= Math.round(60 / spacing); t++) { const o = S[ix(j + t)]; m = Math.min(m, Math.hypot(o.x - q.x, o.y - q.y) - Math.max(track.wallL[ix(j + t)], track.wallR[ix(j + t)])); } if (m < 2.5) deck[ix(i + k)] = 1; }
  }
  if (osm && city.river) for (let i = 0; i < N; i++) if (riverD(S[i].x, S[i].y) < 4) for (let k = -4; k <= 4; k++) deck[ix(i + k)] = 1;
  // ── 물까지 거리(+ 는 물속)
  function riverD(x, y) { const [p, hw] = city.river; let m = 1e9; for (let i = 0; i < p.length - 2; i += 2) { const ax = p[i], ay = p[i + 1], bx = p[i + 2] - ax, by = p[i + 3] - ay, t = clamp(((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by), 0, 1); m = Math.min(m, Math.hypot(x - ax - bx * t, y - ay - by * t)); } return m - hw; }
  const coast = osm && city.coast ? city.coast.filter((c) => c.length > 8) : null;
  // 해안선 어느 쪽인지. 가장 가까운 곳이 꺾인 점이면 두 선분이 똑같이 가깝다 → 더 똑바로 마주 보는 선분의 쪽을 따른다(27차: 모나코 시내에 없던 물길이 파여 있었다)
  function coastD(x, y) { let m = 1e18, side = 1; for (const p of coast) for (let i = 0; i < p.length - 2; i += 2) { const ax = p[i], ay = p[i + 1], bx = p[i + 2] - ax, by = p[i + 3] - ay, l2 = bx * bx + by * by || 1, t = clamp(((x - ax) * bx + (y - ay) * by) / l2, 0, 1), dx = x - ax - bx * t, dy = y - ay - by * t, d = dx * dx + dy * dy; if (d > m + 1e-6 * (1 + m)) continue; const c = (bx * (y - ay) - by * (x - ax)) / Math.sqrt(l2); if (d < m - 1e-6 * (1 + m) || Math.abs(c) > Math.abs(side)) side = c; m = Math.min(m, d); } return side > 0 ? -Math.sqrt(m) : Math.sqrt(m); }
  function waterD(x, y) {                                       // near.at(x, y)를 부른 뒤에 쓴다
    if (coast) return coastD(x, y);
    let w = -1e9; if (osm && city.river) w = -riverD(x, y);
    for (const q of secs) {
      if (q.side !== 'B' && (q.side === 'L') !== near.lat > 0) continue;
      const i = near.i, along = (q.a <= q.b ? Math.min(i - q.a, q.b - i) : Math.max(i - q.a, q.b - i)) * spacing;
      if (along < 0) continue;
      if (q.side === 'B') { let v = seaB(i, q); v += 340 * (n1(x * 0.0019 + 31, y * 0.0019 + 31) - 0.5) * smooth(70, 460, near.d) + 70 * (n2(x * 0.008 + 3, y * 0.008 + 3) - 0.5) * smooth(50, 160, near.d); if (isl) v = Math.min(v, islD(x, y)); w = Math.max(w, v); continue; }      // 먼 해안선은 구불구불하게
      let v = near.d - q.dist; if (q.ty === 'lake') v = Math.min(v, q.dist + 300 - near.d); if (q.ty === 'river') v = Math.min(v, q.dist + 85 - near.d);
      { const p = v + 20 * (n1(x * 0.012 + 50, y * 0.012 + 50) - 0.5), e = (open && (q.b >= N - 2) ? Math.min(i - q.a, 1e9) * spacing : along) * 0.8 + 46 * (n2(x * 0.007 + 13, y * 0.007 + 13) - 0.5) * smooth(20, 90, near.d - q.dist), k = Math.max(0, 1 - Math.abs(p - e) / 90); v = Math.min(p, e) - k * k * 22; }      // 물가 모서리는 둥글게(27차)
      // 물가가 다른 구간의 길 쪽 땅과 톱니처럼 잘려 만나지 않게: 물과 상관없는 구간까지의 거리로도 줄인다
      if (v > -40) { if (!q.o) { q.o = []; const st = Math.max(1, Math.round(10 / spacing)), pad = 40 / spacing; for (let k = 0; k < N; k += st) { const inside = q.a <= q.b ? k > q.a - pad && k < q.b + pad : k > q.a - pad || k < q.b + pad; if (!inside) q.o.push(S[k].x, S[k].y); } } let m = 1e18; for (let k = 0; k < q.o.length; k += 2) { const dx = q.o[k] - x, dy = q.o[k + 1] - y, d = dx * dx + dy * dy; if (d < m) m = d; } v = Math.min(v, (Math.sqrt(m) - near.d) * 0.55 - 8); }
      w = Math.max(w, v);
    }
    return w;
  }
  const hasWater = !!(coast || secs.length || (osm && city.river));

  // ── 언덕 모양(잡음)
  const A = def.relief ?? (osm ? 0 : def.land === 'city' ? 1 : 6), touge = def.edge === 'touge', ridge = (v) => 1 - Math.abs(v * 2 - 1);
  const rel = (x, y) => { if (!A) return 0; const k = touge ? 0.0028 : 0.0017; return A * (n1(x * k + 100, y * k + 100) * 1.0 + ridge(n2(x * k * 2.3 + 70, y * k * 2.3 + 70)) * 0.42 + n1(x * k * 6 + 30, y * k * 6 + 30) * 0.16 - 0.75); };
  // 트랙 높이에서 언덕을 뺀 값을 성긴 격자에 부드럽게 펼친다 → 그 위에 언덕을 더하면 길을 정확히 지나는 지형이 된다
  let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9; for (const s of S) { bx0 = Math.min(bx0, s.x); bx1 = Math.max(bx1, s.x); by0 = Math.min(by0, s.y); by1 = Math.max(by1, s.y); }
  const M = 720, G = Math.max(50, Math.sqrt((bx1 - bx0 + 2 * M) * (by1 - by0 + 2 * M) / 14000)), gx = Math.ceil((bx1 - bx0 + 2 * M) / G) + 2, gy = Math.ceil((by1 - by0 + 2 * M) / G) + 2, base = new Float32Array(gx * gy);
  if (!ter) {
    const st = Math.max(1, Math.round(Math.max(36, N * spacing / 420) / spacing)), px = [], py = [], pz = []; for (let i = 0; i < N; i += st) if (!deck[i]) { px.push(S[i].x); py.push(S[i].y); pz.push(S[i].z - rel(S[i].x, S[i].y)); }
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const x = bx0 - M + i * G, y = by0 - M + j * G; let a = 0, w = 0; for (let k = 0; k < px.length; k++) { const d = (px[k] - x) ** 2 + (py[k] - y) ** 2 + 900, q = 1 / (d * Math.sqrt(d)); a += pz[k] * q; w += q; } base[j * gx + i] = w ? a / w : 0; }
  }
  const baseAt = (x, y) => { const u = clamp((x - bx0 + M) / G, 0, gx - 1.001), v = clamp((y - by0 + M) / G, 0, gy - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * gx + i; return (base[k] * (1 - a) + base[k + 1] * a) * (1 - b) + (base[k + gx] * (1 - a) + base[k + gx + 1] * a) * b; };
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, R0 = Math.hypot(bx1 - bx0, by1 - by0) / 2, alps = def.alps || 0;
  const wild = (x, y) => {                                       // 길과 상관없는 원래 땅 높이
    if (ter) { const f = ter.far.at(x, y); if (!ter.near.has(x, y)) return f; const e = Math.min(x - ter.near.x0, ter.near.y0 - y, ter.near.x0 + (ter.near.nx - 1) * 12 - x, y - ter.near.y0 + (ter.near.ny - 1) * 12); return mix(f, ter.near.at(x, y), smooth(0, 120, e)); }
    let h = baseAt(x, y) + rel(x, y); const r = Math.hypot(x - cx, y - cy) - R0;
    if (r > 300) { h += A * 0.9 * smooth(300, 2600, r) * (0.4 + n2(x * 0.0006 + 40, y * 0.0006 + 40)); if (alps) { const p = ridge(n1(x * 0.00026 + 20, y * 0.00026 + 20)) * 0.62 + ridge(n2(x * 0.0007 + 20, y * 0.0007 + 20)) * 0.28 + n1(x * 0.0022, y * 0.0022) * 0.10; h += alps * 520 * smooth(900, 5200, r) * p ** 1.7; } }
    return h;
  };
  // ── 길 둘레: 벽 밖 몇 m까지는 길 높이를 따라가고 그 다음부터 원래 땅
  const W = def.blend ?? { touge: 6.5, street: 14, city: 12, road: 15, classic: 26, gp: 32, air: 30, highway: 24 }[def.edge] ?? 20;
  const { outL, outR } = ctx, dec = Math.max(1, Math.round(5 / spacing)), rel2 = Math.round(48 / spacing);
  const roadH = (x, y) => {                                      // 가까운 길들의 높이를 거리로 섞은 값(헤어핀 두 단 사이도 매끄럽게)
    let a = 0, w = 0; const g = near.f.m, c0 = Math.floor(x / 24), c1 = Math.floor(y / 24);
    for (let p = -2; p <= 2; p++) for (let q = -2; q <= 2; q++) { const l = g.get((c0 + p) * 65537 + c1 + q); if (l) for (const i of l) { if (i % dec || deck[i]) continue; const s = S[i], lat = (x - s.x) * s.nx + (y - s.y) * s.ny, d = (s.x - x) ** 2 + (s.y - y) ** 2 + 0.5, k = 1 / (d * d * (d < 900 ? 1 : 4)); a += (s.z + s.bk * clamp(lat, -s.hw - 2, s.hw + 2)) * k; w += k; } }
    return w ? a / w : null;
  };
  const info = { e: 0, w: 0, i: 0, lat: 0, d: 0, deck: false, pad: 1e9 };
  // ── 휴게소 터와 진입로(27차): 그 자리는 평평하게, 둘레는 높이 차이에 맞춰 비스듬히
  const pads = ctx.pads || [], padD = (p, x, y) => { const dx = x - p.x, dy = y - p.y, u = dx * p.ax + dy * p.ay, v = dx * p.rx + dy * p.ry; return Math.max(Math.abs(u) - p.hl, -v - 6, v - p.d); };      // 터 가장자리까지(− 는 안쪽)
  const level = (h, x, y, i, lat) => {
    let m = 1e9; for (const p of pads) {
      if (i < p.a - 200 || i > p.b + 200) continue; const e = padD(p, x, y), z = p.z - 0.30; if (e < 220) { m = Math.min(m, e); h = mix(z, h, smooth(7, 7 + clamp(Math.abs(h - z) * 1.7, 14, 150), e)); }
      const q = lat < 0 && p.rampLat.get(i); if (q) { const f = Math.abs(-lat - q[0]) - REST.rw / 2 - 1.2; m = Math.min(m, f); h = mix(q[1] - 0.32, h, smooth(0, clamp(Math.abs(h - q[1]) * 1.6, 9, 60), f)); }
    }
    info.pad = m; return h;
  };
  // ── 고속도로 양 끝(27차): 길이 산으로 들어가게 언덕을 세운다(터널 입구는 marks.js). 입구 앞 110m부터 양옆이 솟는다
  const hills = def.lead || def.tail, hill = (h, x, y, i, lat) => {
    const last = i > N / 2, D = (last ? N - 1 - i : i) * spacing; if (D > 130 || deck[i]) return h; const s = S[i], t = i === 0 || i === N - 1 ? ((x - s.x) * s.tx + (y - s.y) * s.ty) * (last ? 1 : -1) : 0, side = lat > 0 ? lat - outL[i] : -lat - outR[i];
    const up = Math.max(side - 1.5, t > 0 ? t - 26 : -1e9), far = Math.max(side, 0) + Math.max(0, t - 60) * 0.35, top = s.z + (up <= 0 ? 0 : Math.min(0.72 * up, 25 + 9 * n1(x * 0.012 + 5, y * 0.012 + 5))) - 0.42; if (up <= 0) { info.pad = Math.min(info.pad, t > 0 ? -1 : 1e9); return t > 0 ? s.z - 0.42 : h; }
    return mix(h, Math.max(h, top), smooth(120, 14, D) * (1 - smooth(110, 290, far)));
  };
  function height(x, y) {
    const i = near.at(x, y), s = S[i], e = near.d - (near.lat > 0 ? outL[i] : outR[i]); info.i = i; info.e = e; info.lat = near.lat; info.d = near.d; info.deck = !!deck[i];
    let h = wild(x, y); info.w = -1e9;
    if (hasWater) { const w = waterD(x, y); info.w = w; if (def.beach && w > -def.beach) h = Math.min(h, mix(Math.max(h, sea + 1.6), sea + 1.0, smooth(-def.beach, -16, w))); if (w > -46) h = Math.min(h, mix(Math.max(h, sea + 1.2), sea - 5.5, smooth(-34, 22, w))); }      // beach: 모래사장이 넓은 곳(광안리)
    if (hasWater && info.w < -30) h = h > sea + 9 ? h : sea + 2.2 + 2.6 * Math.log1p(Math.exp((h - sea - 2.2) / 2.6));      // 물이 있기로 한 곳 말고는 물에 잠기지 않게(27차)
    info.pad = 1e9; if (pads.length) h = level(h, x, y, i, near.lat); const out = hills && open && (i === 0 || i === N - 1) && ((x - s.x) * s.tx + (y - s.y) * s.ty) * (i ? 1 : -1) > 0.5; if (hills) h = hill(h, x, y, i, near.lat);
    if (near.d < 60 + W && !deck[i] && !out) { const r = roadH(x, y); if (r != null) { const t = smooth(0, W, e); h = e < -0.4 ? r - 0.45 - Math.min(0.5, -e * 0.1) : mix(r - 0.06, h, t); } } else if (deck[i] && e < 6) { h = Math.min(h, s.z - 4.5); }
    if (hasWater && h < sea + 0.7) info.w = Math.max(info.w, 9);      // 물에 잠긴 땅이면 물로 본다: 나무나 집이 물 위에 서지 않게(27차)
    return h;
  }

  const meshH = (x, y) => {
    const h = height(x, y), e = info.e; if (info.d > 70 + W || info.deck || e > 9.5 || info.pad < 0.5) return h;
    const s = S[info.i], r = roadZ(s, info.lat);
    if (e < 8.6 && h > r + 0.5) return touge ? r - 0.55 : Math.min(h - 0.5 * (1 - smooth(3, 8.6, e)), r - 0.4 + (h - r) * smooth(0, 8.6, e));
    return h - 0.35 * (1 - smooth(2, 7, e));
  };

  // ── 숲 밀도(나무 심는 곳과 바닥 색이 같은 규칙을 쓴다)
  const wood = def.dense ? 0.94 : def.wood ?? L.wood, f1 = noise2(seed % 6007 + 11);
  const forest = (x, y) => { if (wood <= 0) return 0; const v = f1(x * 0.0062 + 60, y * 0.0062 + 60) * 0.68 + f1(x * 0.021 + 20, y * 0.021 + 20) * 0.32; return smooth(1 - wood - 0.09, 1 - wood + 0.10, v * 0.92 + 0.04); };

  // 도시 지도의 공원·녹지: 바닥을 잔디로
  const parks = osm && city.green ? city.green.filter((g) => g[0] !== 1 && g.length > 6).map((g) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 1; k < g.length - 1; k += 2) { x0 = Math.min(x0, g[k]); x1 = Math.max(x1, g[k]); y0 = Math.min(y0, g[k + 1]); y1 = Math.max(y1, g[k + 1]); } return { g, x0, x1, y0, y1 }; }) : null;
  const park = (x, y) => { for (const p of parks) { if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) continue; const g = p.g, n = (g.length - 1) / 2 | 0; let c = false; for (let a = 0, b = n - 1; a < n; b = a++) { const ax = g[1 + a * 2], ay = g[2 + a * 2], bx = g[1 + b * 2], by = g[2 + b * 2]; if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) c = !c; } if (c) return 1; } return 0; };
  if (parks) { L.b = [T.grass, 0x586a3c]; }

  // ── 메시: 길 가까이 6m, 조금 멀리 24m, 아주 멀리 180m 격자
  const c3 = (h) => new THREE.Color(h), v3 = (h) => { const c = c3(h); return new THREE.Vector3(c.r, c.g, c.b); }, snow = alps >= 2 || def.snow;
  const uniforms = { ...ctx.mats.base, uA: { value: v3(L.a[1]) }, uB: { value: v3(L.b[1]) }, uLA: { value: L.a[0] }, uLB: { value: L.b[0] }, uRk: { value: v3(L.rock) }, uFo: { value: v3(L.forest) }, uFi: { value: L.fields.map(v3) }, uSnow: { value: snow ? def.snow || 760 : 1e9 }, uSea: { value: hasWater ? sea : -9000 }, uBe: { value: def.beach ? new THREE.Vector3(0.60, 0.51, 0.36) : new THREE.Vector3(0.42, 0.34, 0.22) }, uWk: { value: 1 - ctx.sky.wet * 0.34 }, uSat: { value: ctx.sat || null }, uSr: { value: ter ? new THREE.Vector4(ter.far.x0, -ter.far.y0, (ter.far.nx - 1) * ter.far.cell, (ter.far.ny - 1) * ter.far.cell) : new THREE.Vector4() }, uSt: { value: new THREE.Vector3(1.28, 1.12, 0.78) }, uSk: { value: def.season === 'autumn' ? 0.62 : def.season === 'spring' ? 0.2 : 0 }, uRt: { value: L.rk ?? 0.20 }, uCityF: { value: def.land === 'city' || def.land === 'lot' ? 1 : 0 } };
  const mat = patch(new THREE.MeshLambertMaterial(), {
    key: 'land' + (ter ? 's' : ''), uniforms, vs: 'attribute vec4 aW; varying vec4 vA; varying vec3 vN2;', vsMain: 'vA = aW; vN2 = normal;',
    fs: `${GLSL} varying vec4 vA; varying vec3 vN2; uniform vec3 uA, uB, uRk, uFo, uFi[ 5 ]; uniform float uLA, uLB, uSnow, uSea, uWk, uCityF, uRt; uniform sampler2D uSat; uniform vec4 uSr; uniform vec3 uSt, uBe; uniform float uSk;`,
    // 자잘한 무늬는 170m 안에서만 읽는다(더 멀면 뭉개져서 평균색과 같다). 화면의 절반이 땅이라 여기를 아끼는 게 가장 크다
    color: `{ vec2 p = vW.xz, gx = dFdx( p ), gy = dFdy( p ); float dist = max( vFogDepth, 0.0 ), nr = 1.0 - smoothstep( 110.0, 170.0, dist ); vec3 n = normalize( vN2 );
	float m1 = vn( p * 0.011 ), m2 = vn( p * 0.052 + 4.0 ), m3 = nr > 0.0 ? mix( 0.5, vn( p * 0.37 ), nr ) : 0.5, ab = smoothstep( 0.46, 0.78, vA.x * 0.85 + m2 * 0.30 + m3 * 0.16 - 0.10 );
	vec3 A = uA * mix( vec3( 0.84, 0.88, 0.80 ), vec3( 1.14, 1.10, 1.06 ), m1 * 0.65 + m2 * 0.35 ), B = uB, fo = uFo * ( 0.62 + 0.76 * vn( p * 0.19 ) );
	if ( nr > 0.0 ) {
		if ( ab < 1.0 && vA.y < 0.98 ) A *= mix( vec3( 1.0 ), mix( vec3( 1.0 ), tg( uLA, p * 0.42, gx * 0.42, gy * 0.42 ), 0.9 ) * mix( vec3( 1.0 ), tg( uLA, vec2( p.y, - p.x ) * 0.061, vec2( gx.y, - gx.x ) * 0.061, vec2( gy.y, - gy.x ) * 0.061 ), 0.55 ), nr );
		if ( ab > 0.0 && vA.y < 0.98 ) B *= mix( vec3( 1.0 ), mix( vec3( 1.0 ), tg( uLB, p * 0.37, gx * 0.37, gy * 0.37 ), 0.9 ) * mix( vec3( 1.0 ), tg( uLB, p.yx * 0.055, gx.yx * 0.055, gy.yx * 0.055 ), 0.5 ), nr );
		if ( vA.y > 0.0 ) fo *= mix( vec3( 1.0 ), tg( 11.0, p * 0.33, gx * 0.33, gy * 0.33 ), exp( - dist * 0.012 ) * nr );
	}
	vec3 c = mix( A, B, ab );
	${ter ? `vec2 su = ( p - uSr.xy ) / uSr.zw; vec3 sat = texture2D( uSat, vec2( su.x, 1.0 - su.y ) ).rgb; float sf = smoothstep( 90.0, 420.0, dist ); vec3 sc = mix( sat * uSt, uFo * dot( sat, vec3( 1.0 ) ) * 4.2, uSk ) * ( 0.78 + 0.44 * vn( p * 0.085 ) ) * mix( 1.0, 0.72 + 0.56 * vn( p * 0.30 ), exp( - dist * 0.0012 ) ); c = mix( c, fo, vA.y ); c = mix( c * mix( vec3( 1.0 ), sat / max( dot( sat, vec3( 0.333 ) ), 0.02 ), 0.4 ), sc, sf );` : `
	if ( vA.w > 0.001 ) {                                                       // 먼 들판: 조각조각 다른 밭과 생울타리
		vec2 q = mat2( 0.88, 0.47, - 0.47, 0.88 ) * p / 175.0 + ( vec2( m1, vn( p * 0.009 + 8.0 ) ) - 0.5 ) * 0.7; q.x += floor( q.y ) * 0.37; vec2 id = floor( q ), f = fract( q ); float h = h21( id );
		vec3 fc = h < 0.24 ? uFi[ 0 ] : h < 0.46 ? uFi[ 1 ] : h < 0.64 ? uFi[ 2 ] : h < 0.84 ? uFi[ 3 ] : uFi[ 4 ]; float fq = fwidth( q.x ) + fwidth( q.y ); fc *= 0.90 + 0.20 * vn( p * 0.10 ); fc *= 1.0 + 0.10 * sin( ( h > 0.5 ? p.x : p.y ) * 1.6 ) * exp( - dist * 0.006 );
		vec2 ed = min( f, 1.0 - f ); float hg = 1.0 - smoothstep( 0.012, 0.022 + fq, min( ed.x, ed.y ) ); fc = mix( fc, uCityF > 0.5 ? vec3( 0.11 ) : uFo * 0.9, hg * 0.85 );
		if ( uCityF > 0.5 ) { vec2 b = floor( f * 6.0 ); fc = mix( fc, vec3( 0.16, 0.155, 0.145 ) + 0.26 * h21( id * 7.0 + b ), 0.75 * step( 0.25, h21( id * 3.0 + b ) ) ); }
		c = mix( c, fc, vA.w * ( 1.0 - smoothstep( 0.5, 0.9, vA.y ) ) ); }
	c = mix( c, fo, vA.y );`}
	vec3 dX = dFdx( vW ), dY = dFdy( vW ); float st = 1.0 - n.y, rk = smoothstep( uRt, uRt + 0.16, st + ( m2 - 0.5 ) * 0.10 + ( m3 - 0.5 ) * 0.06 ) * ${ter ? '( 1.0 - 0.72 * sf )' : '1.0'};
	if ( rk > 0.0 ) { bool zx = abs( n.x ) > abs( n.z ); vec2 q = zx ? vW.zy : vW.xy, qx = zx ? dX.zy : dX.xy, qy = zx ? dY.zy : dY.xy; vec3 r = uRk * tg( 8.0, q * 0.13, qx * 0.13, qy * 0.13 ); if ( dist < 420.0 ) r *= mix( vec3( 1.0 ), tg( 8.0, q.yx * 0.031, qx.yx * 0.031, qy.yx * 0.031 ), 0.6 ); c = mix( c, r, rk * ( 1.0 - 0.55 * vA.y ) ); }
	c = mix( c, vec3( 0.80, 0.84, 0.90 ), smoothstep( uSnow - 90.0, uSnow + 160.0, vW.y + ( m1 - 0.5 ) * 260.0 ) * smoothstep( 0.62, 0.22, st ) );
	float sh = max( 0.85 * smoothstep( uSea + 2.6, uSea + 0.9, vW.y + m3 * 0.5 ), min( 0.95, - vA.x ) ); if ( sh > 0.0 ) c = mix( c, uBe * tl( 6.0, p * 0.4 ) * ( 0.88 + 0.24 * m2 ), sh ); c *= 1.0 - 0.45 * smoothstep( uSea + 0.55, uSea + 0.15, vW.y );
	diffuseColor.rgb = c * uWk * vA.z; }`,
  });
  if (!ter && !ctx.sat) { uniforms.uSat.value = null; }
  const TILE = 96, groups = new Map(), dirt = noise2(seed % 4001 + 3);
  // ── 길을 뚫고 올라오는 땅 없애기(25차). 6m 격자라서, 헤어핀처럼 위아래 길이 바짝 붙은 곳은 위쪽 길 옆의 땅과 아래쪽 길 바닥을 잇는 삼각형이
  // 아래쪽 길의 벽과 노면을 뚫고 솟는다. 길 위의 점마다 격자 높이를 재서, 노면보다 높으면 그 삼각형의 세 점을 필요한 만큼만 눌러 내린다
  const CE = TILE / 16, grid6 = new Map(), k6 = (i, j) => (i + 524288) * 1048576 + j + 524288, h6 = (i, j) => { const k = k6(i, j); let v = grid6.get(k); if (v === undefined) grid6.set(k, v = meshH(i * CE, j * CE)); return v; };
  {
    const st = Math.max(1, Math.round(2 / spacing)), T3 = new Float64Array(6); let over = 1;
    for (let pass = 0; pass < 14 && over > 0.03; pass++) {
      over = 0;
      for (let i = 0; i < N; i += st) {
        const q = S[i], a = outL[i] + 0.5, b = outR[i] + 0.5, n = Math.ceil((a + b) / 1.4), dk = deck[i] ? (touge ? 1.4 : 2.5) : 0.14;
        for (let m = 0; m <= n; m++) {
          const o = -b + (a + b) * m / n, x = (q.x + q.nx * o) / CE, y = (q.y + q.ny * o) / CE, i0 = Math.floor(x), j0 = Math.floor(y), u = x - i0, v = y - j0; let w0, w1, w2;
          T3[0] = i0; T3[1] = j0; if ((i0 + j0) & 1) { if (u + v < 1) { w0 = 1 - u - v; w1 = u; w2 = v; T3[2] = i0 + 1; T3[3] = j0; T3[4] = i0; T3[5] = j0 + 1; } else { T3[0] = i0 + 1; w0 = 1 - v; w1 = u + v - 1; w2 = 1 - u; T3[2] = i0 + 1; T3[3] = j0 + 1; T3[4] = i0; T3[5] = j0 + 1; } }
          else { T3[2] = i0 + 1; T3[3] = j0 + 1; w1 = Math.min(u, v); if (u > v) { w0 = 1 - u; w2 = u - v; T3[4] = i0 + 1; T3[5] = j0; } else { w0 = 1 - v; w2 = v - u; T3[4] = i0; T3[5] = j0 + 1; } }
          const h = h6(T3[0], T3[1]) * w0 + h6(T3[2], T3[3]) * w1 + h6(T3[4], T3[5]) * w2, d = h - (roadZ(q, o) - dk); if (d <= 0) continue;
          if (d > over) over = d; const f = d / (w0 * w0 + w1 * w1 + w2 * w2); for (const [t, w] of [[0, w0], [2, w1], [4, w2]]) { const k = k6(T3[t], T3[t + 1]); grid6.set(k, grid6.get(k) - f * w); }
        }
      }
    }
  }
  // 한 칸(타일)의 점들을 계산. n칸, 칸 크기 c. 가장자리는 치마처럼 아래로 내려 틈을 막는다
  const T1 = def.farTile ?? 620;
  const shore = new Map(), shoreD = (i) => { let v = shore.get(i); if (v == null) { near.at(S[i].x, S[i].y); shore.set(i, v = waterD(S[i].x, S[i].y)); } return v; };      // 모래는 길보다 바다 쪽에만
  const addTile = (tx, ty, size, n, skirt, far, lower = 0) => {
    const c = size / n, m = n + 3, H = new Float32Array(m * m), E = new Float32Array(m * m), WD = new Float32Array(m * m), SD = def.beach ? new Float32Array(m * m) : null;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = tx + (i - 1) * c, y = ty + (j - 1) * c; if (n === 16 && !far) { height(x, y); H[j * m + i] = h6(Math.round(x / CE), Math.round(y / CE)); } else H[j * m + i] = far ? height(x, y) : meshH(x, y); E[j * m + i] = info.e; WD[j * m + i] = info.w; if (SD) SD[j * m + i] = smooth(-def.beach, 14 - def.beach, info.w) * smooth(1.5, 5, info.e) * smooth(2, 9, info.w - shoreD(info.i)); }
    const key = `${far}|${Math.floor(tx / (size * 4))}|${Math.floor(ty / (size * 4))}`; let g = groups.get(key); if (!g) groups.set(key, g = { x: (Math.floor(tx / (size * 4)) + 0.5) * size * 4, y: (Math.floor(ty / (size * 4)) + 0.5) * size * 4, pos: [], nor: [], w: [], idx: [], far });
    const b0 = g.pos.length / 3, vert = (i, j, dz) => {
      const k = (j + 1) * m + i + 1, x = tx + i * c, y = ty + j * c, dx = (H[k + 1] - H[k - 1]) / (2 * c), dy = (H[k + m] - H[k - m]) / (2 * c), l = Math.hypot(dx, dy, 1), e = E[k];
      g.pos.push(x - g.x, H[k] - dz, -(y - g.y)); g.nor.push(-dx / l, 1 / l, dy / l);
      const fo = e > 5 && WD[k] < -8 ? forest(x, y) * smooth(4, 14, e) : 0; g.w.push(parks ? (far < 2 && park(x, y) ? 1.4 : def.beach ? -SD[k] : 0) : touge ? 1 - smooth(0.5, 5, e) : dirt(x * 0.03 + 9, y * 0.03 + 9) * 0.8, fo, 1 - 0.30 * fo * (far ? 0.5 : 1), smooth(110, 260, e));
    };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vert(i, j, 0);
    const q = n + 1; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { if (far === 2) { near.at(tx + (i + 0.5) * c, ty + (j + 0.5) * c); if (near.d < T1 - 72 - c * 0.72) continue; } const a = b0 + j * q + i,      // 촘촘한 땅이 덮는 자리에는 먼 격자를 깔지 않는다(27차: 모나코에서 200m 격자가 길 위로 솟았다)
      b = a + 1, d = a + q, e = d + 1; if ((i + j) & 1) g.idx.push(a, b, d, b, e, d); else g.idx.push(a, b, e, a, e, d); }
    if (skirt) for (const [f, o] of [[(t) => [t, 0], 1], [(t) => [n, t], 1], [(t) => [n - t, n], 1], [(t) => [0, n - t], 1]]) { const s0 = g.pos.length / 3; for (let t = 0; t <= n; t++) { const [i, j] = f(t); vert(i, j, 0); vert(i, j, skirt); } for (let t = 0; t < n; t++) { const a = s0 + t * 2; g.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  };
  const i0 = Math.floor((bx0 - T1) / TILE), i1 = Math.ceil((bx1 + T1) / TILE), j0 = Math.floor((by0 - T1) / TILE), j1 = Math.ceil((by1 + T1) / TILE);
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    near.at((i + 0.5) * TILE, (j + 0.5) * TILE); let d = near.d; if (d < 330) for (const p of pads) if (near.i > p.a - 200 && near.i < p.b + 200 && padD(p, (i + 0.5) * TILE, (j + 0.5) * TILE) < 95) d = Math.min(d, 90);
    let fine = false; if (hasWater && d >= 130 && d < 430) { near.at((i + 0.5) * TILE, (j + 0.5) * TILE); fine = Math.abs(waterD((i + 0.5) * TILE, (j + 0.5) * TILE) + 10) < 66; }      // 물가는 톱니처럼 보이지 않게 촘촘히(27차)
    if (d < 68 + 62) addTile(i * TILE, j * TILE, TILE, d < 68 + 30 ? 16 : 12, 3, 0); else if (d < T1) addTile(i * TILE, j * TILE, TILE, fine ? 12 : 4, 9, 1);
  }
  // 지평선까지
  const FAR = def.farR ?? (ter ? 11400 : alps ? 9000 : 6200), FC = ter ? 180 : 200, FT = FC * 8;
  for (let j = Math.floor((by0 - FAR) / FT); j < (by1 + FAR) / FT; j++) for (let i = Math.floor((bx0 - FAR) / FT); i < (bx1 + FAR) / FT; i++) {
    const x = (i + 0.5) * FT, y = (j + 0.5) * FT; near.at(x, y); if (near.d > FAR) continue;
    if (ter && (x < ter.far.x0 || x > ter.far.x0 + ter.far.nx * 180 || y > ter.far.y0 || y < ter.far.y0 - ter.far.ny * 180)) continue;
    addTile(i * FT, j * FT, FT, 8, 0, 2, 0);
  }
  // 먼 격자가 가까운 땅을 뚫고 나오지 않게: 가까운 타일이 덮는 곳은 아래로 내린다
  for (const g of groups.values()) if (g.far === 2) for (let k = 0; k < g.pos.length; k += 3) { near.at(g.pos[k] + g.x, g.y - g.pos[k + 2]); if (near.d < T1 + 90) { const y0 = g.pos[k + 1], y1 = y0 - mix(14 + A * 0.35 + (ter ? 45 : 0), 2, smooth(T1 - 150, T1 + 90, near.d)); g.pos[k + 1] = hasWater && y0 > sea + 0.5 ? Math.max(y1, sea + 0.5) : y1; } }
  const meshes = [];
  for (const g of groups.values()) {
    if (!g.idx.length) continue; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3)); geo.setAttribute('aW', new THREE.Float32BufferAttribute(g.w, 4)); geo.setIndex(g.idx); geo.computeBoundingSphere();
    const me = new THREE.Mesh(geo, mat); me.position.set(g.x, 0, -g.y); me.updateMatrix(); me.matrixAutoUpdate = false; me.receiveShadow = g.far < 2; me.castShadow = false; root.add(me); meshes.push(me); if (g.far < 2 && N * spacing > 12000) ctx.lods.push({ m: me, x: g.x, z: -g.y, near: 0, far: 3600, fix: 1 });      // 아주 긴 맵: 먼 구간의 촘촘한 땅은 그리지 않는다
  }
  if (hasWater) {
    const wm = ctx.mats.water(def.waterCol ?? ({ tropic: 0x0e4a52, sand: 0x0d5560, karst: 0x0a3a4c }[def.land] || (osm && city.river ? 0x2c3a28 : 0x0d3442)), 0.09, def.water && def.water.every((w) => w[0] !== 'sea' && w[0] !== 'bay') ? 0.45 : 1);
    const sz = Math.max(bx1 - bx0, by1 - by0) + 2 * FAR + 6000, w = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz, 24, 24).rotateX(-Math.PI / 2), wm); w.position.set(cx, sea, -cy); w.receiveShadow = false; root.add(w); ctx.waterMesh = w;
  }
  ctx.mats.keepExtra(mat);
  // 어느 길이든 가장 가까운 길의 벽 바깥 끝에서 몇 m 떨어져 있는지(− 는 길을 덮음). gapBox: 네모 전체에서 가장 작은 값(27차)
  const gapAt = (x, y) => { near.at(x, y); return near.d - (near.lat > 0 ? outL[near.i] : outR[near.i]); };
  const gapBox = (x, y, w, d, a) => { const c = Math.cos(a), s = Math.sin(a), n = Math.max(1, Math.ceil(w / 4)), m = Math.max(1, Math.ceil(d / 4)); let g = 1e9; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { if (i && i < n && j && j < m && (i + j) & 1) continue; const p = (i / n - 0.5) * w, q = (j / m - 0.5) * d; g = Math.min(g, gapAt(x + p * c - q * s, y + p * s + q * c)); } return g; };
  return { gapAt, gapBox, park: parks ? park : null, mat, height, near, info, deck, sea, hasWater, forest, wood, waterD, L, A, bounds: [bx0, bx1, by0, by1], center: [cx, cy, R0], uniforms };
}
