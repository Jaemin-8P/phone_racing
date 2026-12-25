// 길과 길가: 노면·선·연석·런오프·자갈밭·벽·울타리·옹벽·다리·고속도로 반대편·조명
import * as THREE from 'three';
import { addRibbon, at, atE, scatter, clamp, smooth, mix, noise2, hash, rng, roadZ, canvasTex, textTex, fuse, toV3 } from './kit.js';
import { T } from './mats.js';
import { WALL } from '../track.js';

const V = 0xf3f3ef, Y = 0xe0a21a, OR = 0xe08a1a;
// 길에 그리는 선: [반폭 비율, 더하기 m, 굵기, 점선 길이, 점선 주기, 색]
const both = (off, w = 0.13, col = V) => [[1, -off, w, 0, 0, col], [-1, off, w, 0, 0, col]];
function lineStyle(def) {
  const e = def.edge, w = def.width ?? def.w ?? 12;
  if (def.theme === 'cyber') return [...both(0.35, 0.15), [0, 0.12, 0.12, 0, 0, V], [0, -0.12, 0.12, 0, 0, V], [0.5, 0, 0.12, 5, 10, V], [-0.5, 0, 0.12, 5, 10, V]];
  if (def.theme === 'old') return [];
  if (e === 'city') return w > 10.5 ? [...both(0.35, 0.15), [0, 0.14, 0.13, 0, 0, Y], [0, -0.14, 0.13, 0, 0, Y], [0.5, 0, 0.13, 3, 8, V], [-0.5, 0, 0.13, 3, 8, V]] : [...both(0.35, 0.15), [0, 0, 0.13, 3, 6, Y]];
  if (e === 'touge') return def.land === 'karst' ? [...both(0.25, 0.12), [0, 0, 0.13, 3, 9, V]] : [...both(0.28, 0.14), [0, 0, 0.15, 0, 0, OR]];
  if (e === 'highway') { const n = def.lanes || 4; return [[1, -0.45, 0.2, 0, 0, Y], [-1, 0.3, 0.2, 0, 0, V], ...Array.from({ length: n - 1 }, (_, i) => [1 - 2 * (i + 1) / n, 0, 0.15, 10, 20, V])]; }
  if (e === 'road') return def.key === 'aindiab' || def.key === 'pescara' ? [[0, 0, 0.12, 3, 9, V]] : def.key === 'nordschleife' ? both(0.22, 0.12) : [[0, 0, 0.12, 4, 10, V]];
  if (e === 'air') return both(0.6, 0.15);
  return both(0.16, 0.14);
}
const KERB = { rwg: [0xc6262b, 0xf1f1ec, 0x1d7a3e, 0xf1f1ec], def: [0xc3262c, 0xf0f0ea], blue: [0x1c4fa0, 0xf0f0ea], yellow: [0xe2b21a, 0x1d1d1d], green: [0x1f7d42, 0xf0f0ea, 0xc3262c, 0xf0f0ea] };
// 길 가장자리 바깥 포장(페인트 칠한 런오프). [색, 무늬 진하기]
const PAINT = { aqua: 0x1f8ba0, orange: 0xd06a1c, usa: 0x27457e, blue: 0x1f58a8, ricard: 0x2a5fae, glen: 0x3f6fa8 };

export function buildRoadside(ctx) {
  const { root, track, def, mats, land, lods, sky } = ctx, { samples: S, N, ix, open, spacing } = track, e = def.edge, seed = hash(def.key) % 9973, nz = noise2(seed), night = sky.lamp > 0.7;
  const rl = ctx.line ? ctx.line.off : null, W = { 1: track.wallL, [-1]: track.wallR }, KB = { 1: track.kerbL, [-1]: track.kerbR }, PV = { 1: track.paveL, [-1]: track.paveR }, GR = { 1: track.gravL, [-1]: track.gravR }, TY = { 1: track.typeL, [-1]: track.typeR };
  // 길을 따라 까는 띠는 480m씩 나뉘어 있다. 멀어서 점처럼 보이는 구간은 그리지 않는다(26km 고속도로에서 그리는 양이 5분의 1로 줄어든다, 25차)
  const R = (cols, mat, opt = {}) => { const l = addRibbon(root, track, cols, mat, opt); for (const m of l) lods.push({ m, x: m.position.x, z: m.position.z, near: 0, far: (opt.far ?? 2800) + 260, fix: 1 }); return l; }, hwAt = (i) => S[i].hw;
  const aRk = (lat) => ({ aR: [4, (i, c, o, s) => { o[0] = lat(i, c); o[1] = S[i].hw; o[2] = s; o[3] = rl ? rl[i] : 0; }] });
  const rock = def.surface === 'cobble' || def.theme === 'old';
  // ── 노면
  const oldK = def.old ? 0.9 : { road: 0.8, classic: 0.28, touge: 0.6, city: 0.55, air: 0.7, street: 0.25, highway: 0.12, gp: 0.06 }[e] ?? 0.2;
  const tint = def.asph ?? (rock ? 0x625f5b : { gp: 0x535356, classic: 0x5c5c5d, street: 0x565658, road: 0x6b6965, touge: 0x5e5d5b, city: 0x575757, air: 0x8b887f, highway: 0x5a5a5b }[e] ?? 0x5a5a5b);
  const roadCols = [1, 0.5, 0, -0.5, -1].map((k) => ({ o: (i) => k * hwAt(i), h: () => 0.012 }));
  R(roadCols, mats.road({ tint, layer: rock ? T.cobble : e === 'air' ? T.concrete : T.asphalt, scale: rock ? 0.32 : e === 'air' ? 0.16 : 0.52, old: rock ? 0 : oldK, rub: def.cls === 'f1' || def.cls === 'free' ? (e === 'road' ? 0.22 : 0.52) : 0.14, tracks: def.cls === 'f1' ? 0 : 0.9, lines: lineStyle(def), grain: rock ? 1 : 0.38 }), { attrs: aRk((i, c) => (1 - c * 0.5) * hwAt(i)), receive: true });

  // ── 연석·포장·자갈·잔디(길 끝 → 벽)
  const kerbM = track.kerbL ? mats.kerb(KERB[def.kerbCol || def.kerb] || KERB.def, 1.7) : null, L = land.L;
  const paveM = mats.tile({ layer: e === 'air' ? T.concrete : T.asphalt, tint: e === 'air' ? 0x98948a : e === 'street' ? 0x5c5c5e : e === 'highway' ? 0x5a5a5b : 0x68686a, scale: e === 'air' ? 0.16 : 0.5, k: 0.45, lamp: true });
  const grassM = mats.tile({ layer: L.a[0], tint: L.a[1], scale: 0.42, k: 0.95, big: 0.5, lamp: true, wetK: 0.72 }), gravM = mats.tile({ layer: T.gravel, tint: { desert: 0xb39a78, sand: 0xb8a284, dry: 0xb0a48c }[def.land] || 0xa9a08e, scale: 0.42, k: 0.72, lamp: true });
  const cityish = e === 'city' || (e === 'street' && def.land !== 'park') || def.land === 'city', walkM = mats.tile({ layer: T.concrete, tint: def.theme === 'old' ? 0x7c756a : 0x8d8a83, scale: 0.42, k: 0.9, lamp: true, wetK: 0.6 });
  const g0 = (s) => (i) => s * hwAt(i), g1 = (s) => (i) => s * (hwAt(i) + KB[s][i]), g2 = (s) => (i) => s * (hwAt(i) + KB[s][i] + Math.max(0, PV[s][i])), g3 = (s) => (i) => s * (W[s][i] + 0.06);
  for (const s of [1, -1]) {
    const pair = (a, b, ha, hb) => (s > 0 ? [{ o: b, h: hb }, { o: a, h: ha }] : [{ o: a, h: ha }, { o: b, h: hb }]), opt = (o0, o1, include) => ({ include, attrs: aRk((i, c) => (s > 0 ? [o1, o0] : [o0, o1])[c](i)) });
    const z = (v) => () => v;
    if (kerbM && track.kerbL.some((v, i) => KB[s][i] > 0)) { const k1 = (i) => s * (hwAt(i) + KB[s][i] * 0.4), k2 = (i) => s * (hwAt(i) + KB[s][i]); const cs = [{ o: (i) => s * (hwAt(i) - 0.02), h: z(0.016) }, { o: k1, h: z(0.045) }, { o: k2, h: z(e === 'street' ? 0.03 : 0.055) }, { o: (i) => s * (hwAt(i) + KB[s][i] + 0.12), h: z(-0.02) }]; if (s > 0) cs.reverse(); R(cs, kerbM, { include: (i) => KB[s][i] > 0, attrs: aRk((i, c) => cs[c].o(i)) }); }
    if (e === 'city') { const cs = [{ o: g0(s), h: z(0.0) }, { o: (i) => s * (hwAt(i) + 0.03), h: z(0.075) }, { o: (i) => s * (hwAt(i) + 0.22), h: z(0.08) }, { o: (i) => s * (W[s][i] + 3.2), h: z(0.08) }]; if (s > 0) cs.reverse(); R(cs, walkM, { attrs: aRk((i, c) => cs[c].o(i)), include: (i) => !land.deck[i] }); const c2 = [{ o: g0(s), h: z(0.0) }, { o: (i) => s * (hwAt(i) + 0.03), h: z(0.075) }, { o: g3(s), h: z(0.08) }]; if (s > 0) c2.reverse(); R(c2, walkM, { attrs: aRk((i, c) => c2[c].o(i)), include: (i) => !!land.deck[i] }); continue; }
    if (PV[s].some((v) => v > 0.4)) R(pair(g1(s), g2(s), z(0.004), z(0.0)), paveM, opt(g1(s), g2(s), (i) => PV[s][i] > 0.4));
    if (def.paint && PV[s].some((v) => v > 3)) { const c1 = PAINT[def.paint], pm = mats.tile({ layer: T.asphalt, tint: c1, scale: 0.33, k: 0.55, big: 0.3, lamp: true }); if (def.paint === 'ricard') { for (let q = 0; q < 7; q++) { const m = mats.tile({ layer: T.asphalt, tint: q % 2 ? 0xb8353a : c1, scale: 0.33, k: 0.55, big: 0.3 }), f = (k) => (i) => s * (hwAt(i) + KB[s][i] + 1.6 + (q + k * 0.5) * (Math.max(0, PV[s][i] - 1.6) / 7)); R(pair(f(0), f(1), z(0.010), z(0.010)), m, opt(f(0), f(1), (i) => PV[s][i] > 5)); } } else { const f = (k) => (i) => s * (hwAt(i) + KB[s][i] + (k ? Math.min(3.4, PV[s][i]) : 0.06)); R(pair(f(0), f(1), z(0.010), z(0.010)), pm, opt(f(0), f(1), (i) => PV[s][i] > 1.2)); } }
    if (e === 'highway') continue;
    const wide = (i) => W[s][i] - S[i].hw - KB[s][i] - PV[s][i] > 0.15;
    R(pair(g2(s), g3(s), z(-0.004), z(-0.03)), grassM, opt(g2(s), g3(s), (i) => wide(i) && !GR[s][i]));
    if (GR[s].some((v) => v)) R(pair(g2(s), g3(s), z(-0.004), z(-0.05)), gravM, opt(g2(s), g3(s), (i) => wide(i) && !!GR[s][i]));
  }

  // ── 벽 바깥에서 땅으로 이어지는 띠
  const kind = { 1: new Uint8Array(N), [-1]: new Uint8Array(N) };             // 눈에 보이는 벽 종류
  const PT = (i, o) => { const q = S[i]; return [q.x + q.nx * o, q.y + q.ny * o]; };
  const dh = { 1: new Float32Array(N), [-1]: new Float32Array(N) };            // 벽에서 7m 밖의 땅이 길보다 얼마나 높은지
  if (e === 'touge') for (const s of [1, -1]) { const st = Math.max(1, Math.round(6 / spacing)); for (let i = 0; i < N; i += st) { const v = land.deck[i] ? -9 : land.height(...PT(i, s * (W[s][i] + 7))) - S[i].z; for (let k = 0; k < st && i + k < N; k++) dh[s][i + k] = v; } const sm = Math.round(12 / spacing), t = Float32Array.from(dh[s]); for (let i = 0; i < N; i++) { let a = 0; for (let k = -sm; k <= sm; k++) a += t[ix(i + k)]; dh[s][i] = a / (2 * sm + 1); } }
  for (const s of [1, -1]) for (let i = 0; i < N; i++) {
    let k = TY[s][i];
    if (e === 'touge') k = dh[s][i] > 1.5 ? WALL.rock : WALL.rail;
    if (e === 'road') { const v = nz(i * spacing / 210 + 30, s * 7 + 40); k = v < 0.40 ? WALL.hedge : v < 0.58 ? WALL.stone : v < 0.70 ? WALL.bale : WALL.hedge; if (def.key === 'nordschleife' || def.key === 'avus') k = WALL.armco; if (def.key === 'aindiab' || def.key === 'porto' || def.key === 'pedralbes' || def.key === 'montjuic') k = v < 0.6 ? WALL.bale : def.key === 'montjuic' ? WALL.armco : WALL.stone; }
    if (land.deck[i] && e !== 'highway') k = WALL.bridge;
    if (s < 0 && ctx.noRail.has(i)) k = WALL.none;
    if (def.tunnel && def.tunnel.some(([a, b]) => i / N >= a && i / N <= b)) k = WALL.concrete;
    kind[s][i] = k;
  }
  // ── 산길(25차): 벽이 조각조각 끊기지 않게 잇고, 끝은 땅에서 서서히 올라오게. 길 옆 비탈은 길을 따라 촘촘하게 따로 깐다(6m 격자 땅으로는 헤어핀 사이를 못 메운다)
  const ramp = { 1: new Float32Array(N), [-1]: new Float32Array(N) }, seg = { 1: new Uint8Array(N), [-1]: new Uint8Array(N) }, ext = { 1: new Float32Array(N), [-1]: new Float32Array(N) };
  if (e === 'touge') for (const s of [1, -1]) {
    const K = kind[s], runs = (v) => { const L = []; for (let i = 0; i < N; i++) if (K[i] === v) { let j = i; while (j + 1 < N && K[j + 1] === v) j++; L.push([i, j]); i = j; } return L; }, len = ([a, b]) => (b - a + 1) * spacing;
    for (const r of runs(WALL.rail)) if (len(r) < 26 && r[0] > 0 && r[1] < N - 1 && K[r[0] - 1] === WALL.rock && K[r[1] + 1] === WALL.rock) K.fill(WALL.rock, r[0], r[1] + 1);
    for (const r of runs(WALL.rock)) if (len(r) < 24) K.fill(WALL.rail, r[0], r[1] + 1);
    for (const r of runs(WALL.rock)) {
      const parts = Math.max(1, Math.round(len(r) / 230)); for (let p = 0; p < parts; p++) { const a = r[0] + Math.round((r[1] + 1 - r[0]) * p / parts), b = r[0] + Math.round((r[1] + 1 - r[0]) * (p + 1) / parts), h = hash(`${def.key}|${s}|${a}`) % 100, t = h < 46 ? 0 : h < 66 ? 1 : 2; for (let i = a; i < b; i++) { seg[s][i] = t; const q = Math.min(p ? 1e9 : (i - a) * spacing, p < parts - 1 ? 1e9 : (b - 1 - i) * spacing), q2 = Math.min(p ? (i - a) * spacing : 1e9, p < parts - 1 ? (b - 1 - i) * spacing : 1e9); ramp[s][i] = smooth(-2, 18, q) * (0.55 + 0.45 * smooth(0, 10, q2)); } }
    }
    // 벽에서 바깥으로 몇 m까지가 이 길 차지인지: 다른 길(헤어핀의 위아래 단)과 가운데서 만난다
    const near = land.near, out = (i) => (s > 0 ? ctx.outL[i] : ctx.outR[i]), st = Math.max(1, Math.round(4 / spacing)), raw = new Float32Array(N).fill(10.5);
    for (let i = 0; i < N; i += st) { let o = 1; for (; o < 10.5; o += 1) { near.at(...PT(i, s * (W[s][i] + o))); if (near.d - (near.lat > 0 ? ctx.outL[near.i] : ctx.outR[near.i]) < o - 0.3 - 0.45) break; } if (o < 10.5) { o -= 0.5; near.at(...PT(i, s * (W[s][i] + o))); if (near.d - (near.lat > 0 ? ctx.outL[near.i] : ctx.outR[near.i]) < o - 0.3 - 0.45) o -= 0.5; o += 0.4; } for (let k = 0; k < st && i + k < N; k++) raw[i + k] = Math.min(10.5, o); }
    const w = Math.max(1, Math.round(5 / spacing)), lo = new Float32Array(N); for (let i = 0; i < N; i++) { let m = 99; for (let k = -w; k <= w; k++) m = Math.min(m, raw[ix(i + k)]); lo[i] = m; } for (let i = 0; i < N; i++) { let a = 0; for (let k = -w; k <= w; k++) a += lo[ix(i + k)]; ext[s][i] = a / (2 * w + 1); }
  }
  ctx.kind = kind; ctx.dh = dh;
  const vergeM = cityish ? walkM : grassM;
  const slopeA = (off) => ({ aW: [4, (i, c, o) => { const q = off(i, c), f = clamp((q - 4) / 8, 0, 1) * land.wood; o[0] = 1 - smooth(0.5, 5, q); o[1] = f; o[2] = 1 - 0.3 * f; o[3] = 0; }] });
  // 벽 밖으로 몇 m까지 이 길 차지인지(다른 구간과 가운데에서 만난다)
  const reach = (s, far) => { const near = land.near, out = (i) => (s > 0 ? ctx.outL[i] : ctx.outR[i]) - W[s][i], st = Math.max(1, Math.round(4 / spacing)), raw = new Float32Array(N).fill(far), w = Math.max(1, Math.round(6 / spacing)), lo = new Float32Array(N), r = new Float32Array(N); for (let i = 0; i < N; i += st) { let o = 0.5; for (; o < far; o += 0.5) { near.at(...PT(i, s * (W[s][i] + o))); if (near.d - (near.lat > 0 ? ctx.outL[near.i] : ctx.outR[near.i]) < o - out(i) - 0.25) break; } if (o < far) for (let k = 0; k < st && i + k < N; k++) raw[i + k] = Math.max(0.35, o - 0.25); } for (let i = 0; i < N; i++) { let m = far; for (let k = -w; k <= w; k++) m = Math.min(m, raw[ix(i + k)]); lo[i] = m; } for (let i = 0; i < N; i++) { let a = 0; for (let k = -w; k <= w; k++) a += lo[ix(i + k)]; r[i] = a / (2 * w + 1); } return r; };
  if (e !== 'highway') for (const s of [1, -1]) {
    const far = cityish ? 7 : e === 'touge' ? 2.6 : 6, H = new Map(), hz = (i, d) => { const k = i * 8 + d; let v = H.get(k); if (v == null) { v = land.height(...PT(i, s * (W[s][i] + (d === 1 ? fr[i] * 0.45 : fr[i])))); H.set(k, v); } return v; }, fr = e === 'touge' ? null : reach(s, far);
    if (e === 'touge') {      // 산길: 벽 끝에서 비탈까지 다섯 줄로 촘촘하게. 바깥쪽 줄은 땅과 같은 재질이라 이음매가 안 보인다
      const H2 = new Map(), off = (i, t) => Math.min(ext[s][i], [0, 1.1, 2.6, 5.0, 7.6, 10.5][t]) * (t && ext[s][i] < 2.6 ? t / 5 : 1), o5 = (i, t) => (ext[s][i] < 10.4 ? ext[s][i] * [0, 0.12, 0.27, 0.5, 0.74, 1][t] : off(i, t)), h5 = (i, t) => { const k = i * 8 + t; let v = H2.get(k); if (v == null) H2.set(k, v = land.height(...PT(i, s * (W[s][i] + o5(i, t))))); return v; };
      const col = (t, d) => ({ o: (i) => s * (W[s][i] + o5(i, t)), h: (i) => (t ? h5(i, t) + d : roadZ(S[i], s * W[s][i]) - 0.03), abs: 1 }), inc = (i) => !land.deck[i] && kind[s][i] !== WALL.rock, flip = (l) => (s > 0 ? l.reverse() : l);
      const c1 = flip([col(0, 0), col(1, 0.03), col(2, 0.03)]); R(c1, vergeM, { include: inc, attrs: aRk((i, k) => c1[k].o(i)) });
      const c2 = flip([col(2, 0.03), col(3, 0.02), col(4, 0), col(5, -0.35)]); R(c2, land.mat, { include: inc, attrs: slopeA((i, k) => Math.abs(c2[k].o(i)) - W[s][i]) }); continue;
    }
    // 옆에 다른 구간이 붙어 있으면 두 길의 가운데까지만 깐다. 높이 차이가 큰데 틈이 좁은 곳은 풀비탈 대신 옹벽을 세운다(27차)
    const c = [{ o: (i) => s * W[s][i], h: (i) => roadZ(S[i], s * W[s][i]) - 0.03, abs: 1 }, { o: (i) => s * (W[s][i] + fr[i] * 0.45), h: (i) => hz(i, 1) + 0.03, abs: 1 }, { o: (i) => s * (W[s][i] + fr[i]), h: (i) => hz(i, 2) - 0.25, abs: 1 }]; if (s > 0) c.reverse();
    const steep = new Uint8Array(N); if (fr.some((v) => v < far - 0.1)) { const st = (i) => fr[i] < far - 0.1 && Math.abs(hz(i, 2) - S[i].z) > 1.3 && Math.abs(hz(i, 2) - S[i].z) > fr[i] * 0.9, w = Math.max(1, Math.round(4 / spacing)); for (let i = 0; i < N; i++) if (st(i)) for (let k = -w; k <= w; k++) steep[ix(i + k)] = 1; }
    if (e !== 'city') R(c, vergeM, { include: (i) => !land.deck[i] && kind[s][i] !== WALL.rock && !steep[i], attrs: aRk((i, k) => c[k].o(i)) });
    if (steep.some((v) => v)) { const m = mats.wall(def.land === 'city' || e === 'street' ? 'concrete' : 'stonewall', def.land === 'city' || e === 'street' ? 0xa8a59c : 0x958f82), top = (i) => roadZ(S[i], s * W[s][i]) - 0.02, w = [{ o: (i) => s * (W[s][i] + 0.02), h: top, abs: 1 }, { o: (i) => s * (W[s][i] + Math.min(0.5, fr[i] * 0.5)), h: top, abs: 1 }, { o: (i) => s * (W[s][i] + Math.min(0.5, fr[i] * 0.5) + 0.05), h: top, abs: 1, cut: true }, { o: (i) => s * (W[s][i] + fr[i] + 0.1), h: (i) => hz(i, 2) + (hz(i, 2) < S[i].z ? -0.5 : 0.1), abs: 1 }]; if (s > 0) { w.reverse(); w[1].cut = false; w[2].cut = true; w[0].cut = false; } R(w, m, { include: (i) => !!steep[i] && !land.deck[i], cast: true, uv: (i, k, q) => [q, w[k].h(i)], attrs: aRk((i, k) => w[k].o(i)) }); }
  }

  // ── 벽 모양
  const vert = (s, prof, dx = 0) => prof.map(([o, h, cut]) => ({ o: (i) => s * (W[s][i] + dx + o), h: typeof h === 'function' ? h : () => h, cut })), uvS = (prof) => { const a = [0]; for (let k = 1; k < prof.length; k++) a.push(a[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], (typeof prof[k][1] === 'number' ? prof[k][1] : 1) - (typeof prof[k - 1][1] === 'number' ? prof[k - 1][1] : 0))); return (i, c, q) => [q, a[c]]; };
  const wallR = (s, k, prof, mat, o = {}) => { const inc = (i) => (o.test ? o.test(i) : kind[s][i] === k); let any = false; for (let i = 0; i < N && !any; i++) any = inc(i); if (!any) return; const cs = vert(s, prof, o.dx || 0); return R(cs, mat, { include: inc, cast: o.cast ?? true, uv: o.uv || uvS(prof), attrs: aRk((i, c) => cs[c].o(i)), order: o.order, far: mat === rails ? 1100 : mat === mats.fence ? 900 : 1800 }); };
  const rails = mats.metal(e === 'touge' ? 0xc9cdd0 : 0xa9aeb2, 0.45), conc = mats.wall('concrete', e === 'street' ? 0xc2c0ba : 0xb4b1a8), beam = (h) => [[0.02, h, true], [-0.05, h + 0.06], [0.0, h + 0.13], [0.0, h + 0.17], [-0.05, h + 0.24], [0.02, h + 0.31]];
  const boards = e === 'gp' || e === 'street' ? mats.wall('boards') : null, posts = [], postAt = (s, i, o, h, w = 0.09) => { const [x, y] = PT(i, s * (W[s][i] + o)); posts.push({ m: atE(x, roadZ(S[i], s * W[s][i]) + h / 2, -y, 0, Math.atan2(S[i].ty, S[i].tx), 0, w, h, w * 1.3) }); };
  for (const s of [1, -1]) {
    wallR(s, WALL.armco, [...beam(0.18), ...beam(0.52), ...beam(0.86)], rails);
    if (e === 'touge') wallR(s, WALL.rail, beam(0.44), rails); else wallR(s, WALL.rail, [...beam(0.30), ...beam(0.66)], rails);
    wallR(s, WALL.concrete, [[0, -0.1], [0, 0.95], [0.22, 0.95, true], [0, 0.95], [0.22, 0.95], [0.22, 0]].slice(0, 2).concat([[0, 0.95, true], [0.24, 0.95], [0.24, 0.0]]), conc);
    const bd = boards && ((i) => kind[s][i] === WALL.fence && nz(i * spacing / 90 + 11, s * 5 + 20) > 0.44), pf = [[0, -0.1], [0, 0.98], [0, 0.98, true], [0.24, 0.98], [0.24, 0.0]];
    wallR(s, WALL.fence, pf, conc, { test: bd ? (i) => kind[s][i] === WALL.fence && !bd(i) : null });
    if (bd) wallR(s, WALL.fence, pf, boards, { test: bd });
    wallR(s, WALL.fence, [[0.10, 0.98], [0.10, 3.2], [-0.35, 3.75]], mats.fence, { cast: false, order: 5 });
    wallR(s, WALL.tyres, [[0, -0.05], [0, 1.02], [0, 1.02, true], [0.75, 1.02], [0.75, 0]], mats.wall('tyres', 0x202020));
    if (e === 'gp' || e === 'classic') wallR(s, WALL.tyres, [[0.95, 0.9], [0.95, 3.1], [0.55, 3.6]], mats.fence, { cast: false, order: 5 });
    wallR(s, WALL.stone, [[0, -0.2], [-0.02, 0.85], [-0.02, 0.85, true], [0.42, 0.88], [0.45, -0.3]], mats.wall('stonewall', def.land === 'dry' || def.land === 'karst' ? 0xa89c86 : 0x8d877a));
    wallR(s, WALL.bridge, [[0, -0.2], [0, 0.62], [0, 0.62, true], [0.3, 0.62], [0.3, -0.9]], conc); wallR(s, WALL.bridge, [[0.12, 0.92, true], [0.12, 1.02], [0.2, 1.02], [0.12, 1.22, true], [0.12, 1.32], [0.2, 1.32]], rails);
    if (e === 'city') { wallR(s, WALL.city, [[0.02, 0.42, true], [0.02, 0.50], [0.07, 0.50], [0.02, 0.78, true], [0.02, 0.88], [0.08, 0.88]], mats.metal(def.theme === 'cyber' ? 0x8a9298 : def.theme === 'old' ? 0x3a3a3c : 0xb9bcbd, 0.4)); }
    const stP = Math.max(1, Math.round((e === 'touge' ? 3.6 : 4) / spacing));
    for (let i = 0; i < N; i += stP) { const k = kind[s][i]; if (k === WALL.armco) postAt(s, i, 0.12, 1.2); else if (k === WALL.rail) postAt(s, i, 0.10, e === 'touge' ? 0.78 : 1.0); else if (k === WALL.city || k === WALL.bridge) postAt(s, i, 0.06, k === WALL.city ? 0.92 : 1.3, 0.07); }
  }
  if (posts.length) scatter(root, new THREE.BoxGeometry(1, 1, 1), mats.metal(e === 'touge' ? 0xb9bdc0 : 0x8d9296, 0.55), posts, { cell: 170, cast: false, far: 260, lods });

  // ── 산길: 산 쪽 옹벽·벼랑, 배수로, 반사 말뚝, 커브 거울
  if (e === 'touge') {
    const stoneM = mats.wall('stonewall', def.land === 'karst' ? 0xa7a194 : 0x8b867a), cragM = mats.wall('crag', L.rock), concM = mats.wall('concrete', 0x9c988c);
    for (const s of [1, -1]) {
      const E = ext[s], topH = (i) => clamp(dh[s][i] * 0.85, 1.2, def.land === 'karst' ? 7 : 5.2) * (0.86 + 0.28 * nz(i * spacing / 11 + 5, s * 3 + 9)) * (0.10 + 0.90 * ramp[s][i]);
      [stoneM, concM, cragM].forEach((m, t) => {
        const inc = (i) => kind[s][i] === WALL.rock && seg[s][i] === t; let any = false; for (let i = 0; i < N && !any; i++) any = inc(i); if (!any) return;
        const lean = (i) => (t === 2 ? 1.5 : 0.7) * (0.25 + 0.75 * ramp[s][i]) * Math.min(1, E[i] / 4), jag = (i, k) => (t === 2 ? (nz(i * spacing / 5 + k * 9, k * 5 + 7) - 0.5) * 1.0 * ramp[s][i] * Math.min(1, E[i] / 6) : 0);
        const cs = [[0, 0.10, -0.15], [0.33, 0.12, 0.36], [0.70, 0.12, 0.70], [1, 0.12, 1]].map(([l, a, h], k) => ({ o: (i) => s * (W[s][i] + a + l * lean(i) + (k && k < 3 ? Math.max(0, jag(i, k)) : 0)), h: k ? (i) => topH(i) * h : () => h }));
        R(cs, m, { include: inc, cast: true, uv: (i, c, q) => [q, cs[c].h(i)], attrs: aRk((i, c) => cs[c].o(i)) });
        // 벽 위 비탈: 벽 꼭대기에서 원래 땅까지. 땅과 같은 재질이라 가파른 곳은 바위 무늬가 된다
        const HB = new Map(), of = (i, k) => { const a = 0.12 + lean(i), b = Math.max(a + 0.5, E[i]); return a + (b - a) * [0, 0.28, 0.60, 1][k]; }, hb = (i, k) => { const q = i * 4 + k; let v = HB.get(q); if (v == null) { const g = land.height(...PT(i, s * (W[s][i] + of(i, k)))), u = [0, 0.28, 0.60, 1][k]; HB.set(q, v = k === 3 ? g - 0.35 : Math.max(g, mix(S[i].z + topH(i) * 0.98, g, u * u))); } return v; };
        const c2 = [0, 1, 2, 3].map((k) => ({ o: (i) => s * (W[s][i] + of(i, k)), h: k ? (i) => hb(i, k) : (i) => S[i].z + topH(i), abs: 1 })); if (s > 0) c2.reverse(); R(c2, land.mat, { include: inc, attrs: slopeA((i, c) => Math.abs(c2[c].o(i)) - W[s][i] + 1.5) });
      });
      const gut = [{ o: (i) => s * (W[s][i] - 0.42), h: () => 0.004 }, { o: (i) => s * (W[s][i] - 0.30), h: () => -0.05 }, { o: (i) => s * (W[s][i] + 0.12), h: () => 0.02 }]; if (s > 0) gut.reverse(); R(gut, paveGutter(mats), { include: (i) => kind[s][i] === WALL.rock, attrs: aRk((i, c) => gut[c].o(i)) });
    }
    const poles = [], refl = [], mirrors = [];
    for (let i = 0, d = 0; i < N; i++) {
      d += spacing; const c = S[i].curv; if (d < (Math.abs(c) > 1 / 60 ? 7 : 24)) continue; d = 0; const s = c > 0 ? -1 : 1; if (kind[s][i] !== WALL.rail || land.deck[i]) continue;
      const [x, y] = PT(i, s * (W[s][i] + 0.22)), z = roadZ(S[i], s * W[s][i]); poles.push({ m: at(x, z + 0.55, -y, 0, 0.07, 1.1, 0.07) }); refl.push({ m: atE(x, z + 1.02, -y, 0, Math.atan2(S[i].ty, S[i].tx), 0, 0.08, 0.12, 0.09) });
    }
    scatter(root, new THREE.BoxGeometry(1, 1, 1), mats.plain(0xe8e8e4), poles, { cell: 170, cast: false, far: 220, lods }); scatter(root, new THREE.BoxGeometry(1, 1, 1), mats.plain(0xff7a1a, { emissive: 0xff6a10, emissiveIntensity: night ? 1.6 : 0.15 }), refl, { cell: 170, cast: false, far: 420, lods });
    for (let i = 20, last = -99; i < N - 20; i++) { const c = S[i].curv; if (Math.abs(c) > 1 / 24 && (i - last) * spacing > 130) { last = i; const s = c > 0 ? -1 : 1; mirrors.push([i, s]); } }
    if (mirrors.length) { const pole = fuse([[new THREE.CylinderGeometry(0.045, 0.045, 2.7, 6).translate(0, 1.35, 0), 0xe57a1c], [new THREE.CylinderGeometry(0.46, 0.46, 0.07, 18).rotateZ(Math.PI / 2).translate(0.02, 2.75, 0), 0xe57a1c], [new THREE.CylinderGeometry(0.40, 0.40, 0.08, 18).rotateZ(Math.PI / 2).translate(-0.02, 2.75, 0), 0xb9cbd8]]); scatter(root, pole, mats.vcol(), mirrors.map(([i, s]) => { const [x, y] = PT(i, s * (W[s][i] + 0.35)); return { m: at(x, roadZ(S[i], s * W[s][i]), -y, Math.atan2(-S[i].ny * s, S[i].nx * s) + Math.PI * 0 + Math.PI / 2 * 0) }; }), { cell: 400, far: 300, lods }); }
  }

  // ── 고속도로: 중앙분리대 너머 반대편 길
  if (e === 'highway') {
    const g = 0.75, w2 = def.w, a = (i) => track.wallL[i] + g, b = (i) => track.wallL[i] + g + w2 + 2.4;
    const cs = [1, 0.5, 0].map((k) => ({ o: (i) => a(i) + (b(i) - a(i)) * k, h: () => 0.012 })), hw2 = (w2 + 2.4) / 2;
    R(cs, mats.road({ tint, old: oldK, tracks: 0.9, lines: [[1, -2.4, 0.2, 0, 0, V], [-1, 0.45, 0.2, 0, 0, Y], ...Array.from({ length: (def.lanes || 4) - 1 }, (_, q) => [-1, 0.35 + (q + 1) * w2 / (def.lanes || 4), 0.15, 10, 20, V])] }), { attrs: { aR: [4, (i, c, o, s) => { o[0] = hw2 * (1 - c); o[1] = hw2; o[2] = s; o[3] = 99; }] } });
    for (const s of [1, -1]) { const c = s > 0 ? [{ o: (i) => b(i) + 6, h: (i) => land.height(...PT(i, b(i) + 6)) - 0.2, abs: 1 }, { o: (i) => b(i) + 1.4, h: () => -0.12 }, { o: b, h: () => 0 }] : [{ o: (i) => -track.wallR[i] + 0.4, h: () => 0.0 }, { o: (i) => -track.wallR[i] - 1.4, h: () => -0.12 }, { o: (i) => -track.wallR[i] - 6, h: (i) => land.height(...PT(i, -track.wallR[i] - 6)) - 0.2, abs: 1 }]; R(c, grassM, { include: (i) => !land.deck[i], attrs: aRk((i, k) => c[k].o(i)) }); }
    // 중앙분리대(콘크리트 + 눈부심 방지판), 바깥 가드레일, 방음벽
    const med = [[0, -0.05], [0.10, 0.32], [0.20, 1.12], [0.20, 1.12, true], [0.50, 1.12], [0.50, 1.12, true], [0.62, 0.32], [0.72, -0.05]], cm = vert(1, med); R(cm, conc, { cast: true, uv: uvS(med), attrs: aRk((i, c) => cm[c].o(i)) });
    const gl = []; for (let i = 0; i < N; i += Math.max(1, Math.round(6 / spacing))) if (!land.deck[i]) { const [x, y] = PT(i, track.wallL[i] + 0.35); gl.push({ m: atE(x, S[i].z + 1.45, -y, 0, Math.atan2(S[i].ty, S[i].tx) + 0.7, 0, 0.5, 0.62, 0.05) }); } scatter(root, new THREE.BoxGeometry(1, 1, 1), mats.plain(0x3f6f55), gl, { cell: 200, cast: false, far: 330, lods });
    const pr = beam(0.34).concat(beam(0.70)); { const co = pr.map(([o, h, cut]) => ({ o: (i) => b(i) + 0.2 + o, h: () => h, cut })); R(co, rails, { cast: true, far: 1100 }); } wallR(-1, WALL.rail, pr, rails);
    const nb = (i, s) => !land.deck[i] && !(s < 0 && ctx.pads.some((p) => i > p.a - 40 && i < p.b + 40)) && i * spacing > 60 && i < N - 60 / spacing && nz(i * spacing / 420 + 5, s * 11 + 30) > 0.62, tr = mats.tile({ layer: T.concrete, tint: 0x9aa79e, scale: 0.5, k: 0.4, uv: true, side: THREE.DoubleSide, ao: 0.4 });
    for (const s of [1, -1]) { const o = (i) => (s > 0 ? b(i) + 1.0 : -track.wallR[i] - 0.8), c = [0, 2.2, 4.6].map((h, k) => ({ o: (i) => o(i) - s * (k === 2 ? 0.5 : 0), h: () => h })); R(c, tr, { include: (i) => nb(i, s), cast: true, uv: (i, k, q) => [q, [0, 2.2, 4.6][k]] }); }
  }

  // ── 다리: 상판 두께·옆 거더·교각
  if (land.deck.some((v) => v)) {
    const oL = (i) => track.outL[i] + 0.35, oR = (i) => -track.outR[i] - 0.35, inc = (i) => !!land.deck[i], cm = mats.tile({ layer: T.concrete, tint: def.key === 'gwangan' ? 0xb9c0c4 : 0xa5a39b, scale: 0.25, k: 0.7, uv: true, side: THREE.DoubleSide }), TH = def.edge === 'touge' ? 1.2 : (track.cross || []).length ? 1.35 : 2.3;
    const cs = [{ o: oL, h: () => 0.0 }, { o: oL, h: () => -0.55 }, { o: (i) => oL(i) - 1.6, h: () => -TH, cut: false }, { o: (i) => oR(i) + 1.6, h: () => -TH }, { o: oR, h: () => -0.55 }, { o: oR, h: () => 0.0 }]; R(cs, cm, { include: inc, cast: true, uv: (i, c, q) => [q, c * 1.3] });
    const deckM = mats.tile({ layer: T.asphalt, tint: 0x5c5c5e, scale: 0.33, k: 0.8 }); { const c = [{ o: oL, h: () => -0.02 }, { o: oR, h: () => -0.02 }]; R(c, deckM, { include: inc }); }
    const under = (i) => (track.cross || []).some(([a, b]) => { if (Math.abs(i - a) * spacing > 90) return false; const w = oL(i) - oR(i); for (let t = -Math.round(70 / spacing); t <= Math.round(70 / spacing); t++) { const j = ix(b + t), q = S[j]; for (const k of [-0.5, 0, 0.5]) { const [x, y] = PT(i, (oL(i) + oR(i)) / 2 + k * w); if (Math.hypot(q.x - x, q.y - y) < Math.max(track.wallL[j], track.wallR[j]) + 1.6) return true; } } return false; });
    const piers = [], big = def.key === 'gwangan' || def.edge === 'highway', gap = Math.max(1, Math.round((big ? 60 : 32) / spacing)), skip = ctx.noPier || (() => false);
    for (let i = 0; i < N; i += gap) if (land.deck[i] && !skip(i) && !under(i)) { const mid = (oL(i) + oR(i)) / 2, w = oL(i) - oR(i), [x, y] = PT(i, mid), g = Math.min(land.hasWater ? Math.max(land.height(x, y), land.sea - 6) : land.height(x, y), S[i].z - 3), h = S[i].z - TH - g; if (h < 1.2) continue; const a = Math.atan2(S[i].ty, S[i].tx); piers.push({ m: atE(x, S[i].z - TH - 0.7, -y, 0, a, 0, 2.2, 1.4, w * 0.82) }); for (const q of w > 16 ? [-0.27, 0.27] : [0]) { const [px, py] = PT(i, mid + q * w); piers.push({ m: atE(px, g + h / 2 - 0.7, -py, 0, a, 0, 2.0, h, 2.6) }); } }
    scatter(root, new THREE.BoxGeometry(1, 1, 1), cm, piers, { cell: 400, cast: true, receive: true });
  }

  // ── 터널(모나코): 벽·천장·조명
  for (const [a, b] of def.tunnel || []) {
    const inc = (i) => i / N >= a && i / N <= b, tm = mats.tile({ layer: T.concrete, tint: 0x8d897f, scale: 0.3, k: 0.6, uv: true, side: THREE.DoubleSide }), hC = 5.4, q = [{ o: (i) => track.wallL[i] + 0.3, h: () => 0 }, { o: (i) => track.wallL[i] + 0.3, h: () => hC }, { o: (i) => -track.wallR[i] - 0.3, h: () => hC, cut: false }, { o: (i) => -track.wallR[i] - 0.3, h: () => hC - 1.3 }];
    R(q, tm, { include: inc, cast: true, uv: (i, c, s) => [s, c * 4] }); const lamps = []; for (let i = 0; i < N; i++) if (inc(i)) { if (i % Math.round(7 / spacing) === 0) for (const s of [1, -1]) { const [x, y] = PT(i, s * 3.2); lamps.push({ m: atE(x, S[i].z + hC - 0.08, -y, 0, Math.atan2(S[i].ty, S[i].tx), 0, 2.4, 0.08, 0.28) }); } if (i % Math.round(6 / spacing) === 0) { const [x, y] = PT(i, -track.wallR[i] - 0.3); posts.length = 0; lamps.pil = lamps.pil || []; lamps.pil.push({ m: at(x, S[i].z + 2.1, -y, 0, 0.7, 4.2, 0.7) }); } }
    scatter(root, new THREE.BoxGeometry(1, 1, 1), ctx.glow(0xffe2b0, 3.2), lamps, { cell: 200, cast: false }); if (lamps.pil) scatter(root, new THREE.BoxGeometry(1, 1, 1), tm, lamps.pil, { cell: 200 });
  }
  return { PT, kind, hw: hwAt };
}
let gut = null; function paveGutter(mats) { return mats.gut ||= mats.tile({ layer: T.concrete, tint: 0x8f8c82, scale: 0.5, k: 0.8, lamp: true }); }
