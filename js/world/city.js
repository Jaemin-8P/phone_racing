// 도시: 도심·네온 고가도로·구시가지 골목·부두. 건물은 길을 따라 놓고, 길과 겹치면 안 놓는다
import * as THREE from 'three';
import { strip, rail, rng, grainTex, canvasTex, at, scatter, broadleaf, clearance, fuse, finish } from './kit.js';
import { bounds, startGate, addHills } from './circuit.js';

const FONT = '"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif';
const std = (o) => new THREE.MeshStandardMaterial(o);

export function buildCity(root, track, ctx) {
  const { samples: S, N, half, def, spacing } = track, night = ctx.night, key = def.key, old = key === 'oldtown', port = def.theme === 'harbor';
  const cl = clearance(track), r = rng(23), P = (i, o) => [S[i].x + S[i].nx * o, S[i].y + S[i].ny * o], W = { 1: track.wallL, [-1]: track.wallR };
  const high = (i) => S[i].z > 1.0;                      // 고가 구간

  // ── 땅
  const gc = old ? [148, 132, 112] : port ? [142, 140, 134] : night ? [74, 76, 84] : [138, 140, 142];
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), std({ map: grainTex(256, gc, 26, 700, 3, 26), roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true; root.add(ground);
  if (!night) addHills(root, track, old ? 0x8f8a6a : port ? 0x7a7f8c : 0x7f9184, ctx, { inner: 1100, h: 120 });

  // ── 길 가장자리: 방호벽(낮은 콘크리트) + 보도
  const conc = std({ map: grainTex(128, old ? [168, 152, 130] : [168, 168, 166], 26, 0, 9, 20), roughness: 0.9, side: THREE.DoubleSide });
  const WH = old ? 0.55 : port ? 0.8 : 0.85, prof = [[-0.12, 0], [0, 0.22], [0.08, WH], [0.3, WH], [0.36, -0.1]];
  const walk = std({ map: tileTex(old), roughness: 0.92 });
  for (const s of [1, -1]) {
    const edge = new THREE.Mesh(strip(track, s * half, (i) => s * (W[s][i] + 0.1), 0.015, { uv: [2, 2] }), conc); edge.receiveShadow = true; root.add(edge);
    const m = new THREE.Mesh(rail(track, s, (i) => W[s][i], prof, { uv: [4, 2] }), conc); m.castShadow = m.receiveShadow = true; root.add(m);
    if (!port) { const w = new THREE.Mesh(strip(track, (i) => s * (W[s][i] + 0.3), (i) => s * (W[s][i] + (old ? 1.4 : 4.2)), 0.12, { include: (i) => !high(i), uv: [2.4, 2.4] }), walk); w.receiveShadow = true; root.add(w); }
    if (night) {                                         // 난간 위 빛 띠
      const glow = new THREE.MeshBasicMaterial({ color: s > 0 ? new THREE.Color(0x27d3ff).multiplyScalar(1.6) : new THREE.Color(0xff3fa4).multiplyScalar(1.6), side: THREE.DoubleSide });
      root.add(new THREE.Mesh(rail(track, s, (i) => W[s][i], [[0.02, WH - 0.12], [0.07, WH + 0.02]], {}), glow));
    }
  }
  if (track.hilly) deck(root, track, W, conc, night);

  // ── 건물 자리 관리: 회전한 사각형끼리 겹치는지(SAT)
  const placed = new Map(), G = 40;
  const corners = (b) => { const c = Math.cos(b.a), s = Math.sin(b.a); return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [b.x + c * u * b.w / 2 - s * v * b.d / 2, b.y + s * u * b.w / 2 + c * v * b.d / 2]); };
  const hit = (A, B) => { for (const b of [A, B]) for (const a of [b.a, b.a + Math.PI / 2]) { const c = Math.cos(a), s = Math.sin(a), pr = (q) => { const v = corners(q).map(([x, y]) => x * c + y * s); return [Math.min(...v), Math.max(...v)]; }, [a0, a1] = pr(A), [b0, b1] = pr(B); if (a1 < b0 + 0.3 || b1 < a0 + 0.3) return false; } return true; };
  const place = (b, gap) => {
    for (let u = -1; u <= 1; u += 0.5) for (let v = -1; v <= 1; v += 0.5) { if (Math.abs(u) < 1 && Math.abs(v) < 1) continue; const c = Math.cos(b.a), s = Math.sin(b.a), x = b.x + c * u * b.w / 2 - s * v * b.d / 2, y = b.y + s * u * b.w / 2 + c * v * b.d / 2; if (!cl.free(x, y, gap)) return false; }
    if (!cl.free(b.x, b.y, gap)) return false;
    const R = Math.ceil(Math.hypot(b.w, b.d) / G / 2 + 1), gx = Math.floor(b.x / G), gy = Math.floor(b.y / G);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const o of placed.get(`${gx + i},${gy + j}`) || []) if (hit(b, o)) return false;
    const k = `${gx},${gy}`; if (!placed.has(k)) placed.set(k, []); placed.get(k).push(b); return true;
  };

  if (port) harbor(root, track, ctx, { cl, r, P, W, place });
  else if (old) oldTown(root, track, ctx, { cl, r, P, W });
  else modern(root, track, ctx, { cl, r, P, W, place, high });

  lamps(root, track, ctx, { P, W, old, port });
  startGate(root, track, def.name, ctx, half + Math.max(def.wallGap.L, def.wallGap.R) + 0.9);
}

function tileTex(old) {
  return canvasTex(128, 128, (g) => { const r = rng(2), n = old ? 4 : 6, s = 128 / n; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (old ? 146 : 158) + r() * 26; g.fillStyle = `rgb(${k},${k * (old ? 0.92 : 0.99) | 0},${k * (old ? 0.8 : 0.97) | 0})`; g.fillRect(x * s, y * s, s - 1, s - 1); } });
}

// 고가도로: 바닥판 옆면 + 기둥, 낮은 곳은 옹벽
function deck(root, track, W, conc, night) {
  const { samples: S, N } = track, out = 0.45;
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(strip(track, (i) => s * (W[s][i] + 0.34), (i) => s * (W[s][i] + out), 0, { include: (i) => S[i].z > 0.15, zA: (i) => S[i].z, zB: (i) => (S[i].z < 3.6 ? -0.1 : S[i].z - 1.5), uv: [4, 4], uvLen: true }), conc);
    m.castShadow = m.receiveShadow = true; root.add(m);
  }
  const under = new THREE.Mesh(strip(track, (i) => W[1][i] + out, (i) => -(W[-1][i] + out), -1.5, { include: (i) => S[i].z >= 3.6 }), std({ color: 0x7d7f83, roughness: 1, side: THREE.DoubleSide })); under.castShadow = true; root.add(under);
  const cols = [], caps = [];
  for (let i = 0; i < N; i += 14) if (S[i].z >= 4) { const a = Math.atan2(S[i].ty, S[i].tx), h = S[i].z - 1.5; for (const o of [-3.4, 3.4]) cols.push({ m: at(S[i].x + S[i].nx * o, h / 2, -(S[i].y + S[i].ny * o), a, 1, h, 1) }); caps.push({ m: at(S[i].x, h - 0.45, -S[i].y, a) }); }
  const pm = std({ color: night ? 0x8a8c94 : 0xa9abae, roughness: 0.9 });
  scatter(root, new THREE.CylinderGeometry(0.75, 0.75, 1, 10), pm, cols, { cast: false }); scatter(root, new THREE.BoxGeometry(1.7, 0.9, 11), pm, caps, { cast: false });
}

// ── 건물 겉면 무늬: 8칸 × 8층 = 25.6m × 27.2m 한 장
const FAC = { u: 25.6, v: 27.2 };
function facade(style, night) {
  const S = 512, c = S / 8, r = rng(style.seed), lit = [], shade = [];
  for (let k = 0; k < 64; k++) { lit.push(r() < style.lit ? 1 : 0); shade.push(r()); }
  const map = canvasTex(S, S, (g) => {
    g.fillStyle = style.wall; g.fillRect(0, 0, S, S);
    { const im = g.getImageData(0, 0, S, S), q = rng(4); for (let i = 0; i < im.data.length; i += 4) { const k = (q() - 0.5) * 14; im.data[i] += k; im.data[i + 1] += k; im.data[i + 2] += k; } g.putImageData(im, 0, 0); }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const k = y * 8 + x, X = x * c, Y = y * c, [px, py, pw, ph] = style.win;
      g.fillStyle = style.glass[(shade[k] * style.glass.length) | 0]; g.fillRect(X + px * c, Y + py * c, pw * c, ph * c);
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.beginPath(); g.moveTo(X + px * c, Y + (py + ph) * c); g.lineTo(X + (px + pw * 0.55) * c, Y + py * c); g.lineTo(X + (px + pw * 0.8) * c, Y + py * c); g.lineTo(X + (px + pw * 0.2) * c, Y + (py + ph) * c); g.fill();
      if (style.sill) { g.fillStyle = style.sill; g.fillRect(X + (px - 0.04) * c, Y + (py + ph) * c, (pw + 0.08) * c, c * 0.06); }
      if (style.mullion) { g.fillStyle = style.mullion; g.fillRect(X + (px + pw / 2) * c - 1.5, Y + py * c, 3, ph * c); }
    }
    if (style.band) { g.fillStyle = style.band; for (let y = 0; y < 8; y++) g.fillRect(0, y * c + c * 0.9, S, c * 0.1); }
  });
  const o = { map, roughness: style.rough ?? 0.75, metalness: style.metal ?? 0.05 };
  if (night) {
    const warm = ['#ffd79a', '#ffe9c4', '#cfe4ff', '#ffc27a'];
    o.emissiveMap = canvasTex(S, S, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); for (let k = 0; k < 64; k++) if (lit[k]) { const [px, py, pw, ph] = style.win; g.fillStyle = warm[(shade[k] * 4) | 0]; g.globalAlpha = 0.45 + shade[(k * 7) % 64] * 0.55; g.fillRect((k % 8 + px) * c, ((k >> 3) + py) * c, pw * c, ph * c); } });
    o.emissive = 0xffffff; o.emissiveIntensity = 0.72; o.color = 0x8d93a6;
  }
  return std(o);
}
const STYLES = [
  { seed: 3, wall: '#4a5a6b', glass: ['#7fa3bd', '#8fb2c9', '#6e93af', '#9cbccf'], win: [0.03, 0.04, 0.94, 0.86], mullion: '#3a4653', rough: 0.25, metal: 0.45, lit: 0.42 },
  { seed: 5, wall: '#b9b2a6', glass: ['#41525f', '#4c5e6b', '#394852'], win: [0.2, 0.18, 0.6, 0.56], sill: '#d6d0c4', lit: 0.36 },
  { seed: 7, wall: '#8d5a45', glass: ['#3b4a55', '#475763', '#31404a'], win: [0.16, 0.2, 0.3, 0.55], sill: '#d9cdb8', lit: 0.34 },
  { seed: 9, wall: '#dfe2e4', glass: ['#54697a', '#5f7687', '#4a5f70'], win: [0, 0.22, 1, 0.5], band: '#c3c8cc', lit: 0.4 },
  { seed: 13, wall: '#5c5f66', glass: ['#a7bfce', '#8ea9bb', '#b9ccd8'], win: [0.1, 0.12, 0.8, 0.66], mullion: '#4a4d53', rough: 0.4, metal: 0.25, lit: 0.45 },
];

// 상자 건물들을 겉면 종류·구역별로 합쳐서 만든다
function boxes(root, list, mats, roofMat, cell = 220) {
  const by = new Map();
  for (const b of list) { const k = `${b.st},${Math.floor(b.x / cell)},${Math.floor(b.y / cell)}`; if (!by.has(k)) by.set(k, []); by.get(k).push(b); }
  for (const l of by.values()) {
    const pos = [], uv = [], idx = [], rp = [], ri = [];
    for (const b of l) {
      const c = Math.cos(b.a), s = Math.sin(b.a), Q = (u, v) => [b.x + c * u - s * v, b.y + s * u + c * v], w = b.w / 2, d = b.d / 2, z0 = b.z || 0, z1 = z0 + b.h, pts = [Q(-w, -d), Q(w, -d), Q(w, d), Q(-w, d)], ou = Math.floor(b.x * 7.3) % 8 * FAC.u / 8, ov = Math.floor(b.y * 3.7) % 8 * FAC.v / 8; let acc = ou;
      for (let k = 0; k < 4; k++) { const p = pts[k], q = pts[(k + 1) % 4], L = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3.2) * 3.2, n = pos.length / 3; pos.push(p[0], z0, -p[1], q[0], z0, -q[1], p[0], z1, -p[1], q[0], z1, -q[1]); uv.push(acc / FAC.u, ov / FAC.v, (acc + L) / FAC.u, ov / FAC.v, acc / FAC.u, (ov + b.h) / FAC.v, (acc + L) / FAC.u, (ov + b.h) / FAC.v); idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); acc += L; }
      const n = rp.length / 3; for (const p of pts) rp.push(p[0], z1, -p[1]); ri.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const m = new THREE.Mesh(finish(pos, idx, uv, null, false), mats[l[0].st]); m.castShadow = m.receiveShadow = true; root.add(m);
    const rf = new THREE.Mesh(finish(rp, ri, null, null, false), roofMat); rf.castShadow = false; root.add(rf);
  }
}

// ── 간판·가게: 가상의 가게 이름만 쓴다
const SHOPS = [['커피', '#3b2a20', '#ffd9a0'], ['분식', '#d8402c', '#fff3c4'], ['약국', '#e9f5ec', '#1e8a4a'], ['서점', '#20405c', '#f2e7c9'], ['꽃집', '#f7dbe6', '#a8345f'], ['빵집', '#f3dfb8', '#7a4520'], ['편의점', '#1d8a86', '#ffffff'], ['사진관', '#2b2b30', '#ffe14d']];
const NEON = [['노래방', '#ff3fa4'], ['라면', '#ff7a1a'], ['만화방', '#7cff5a'], ['PC방', '#33d6ff'], ['당구장', '#4dffb0'], ['24시', '#ffe14d'], ['호텔', '#c07bff'], ['치킨', '#ff4d4d']];
function shopMat(night) {
  const map = canvasTex(2048, 256, (g) => SHOPS.forEach(([t, bg, fg], i) => {
    const X = i * 256; g.fillStyle = '#8b8780'; g.fillRect(X, 0, 256, 256); g.fillStyle = '#26323a'; g.fillRect(X + 10, 92, 150, 140); g.fillRect(X + 172, 92, 74, 164); g.fillStyle = 'rgba(255,226,170,0.28)'; g.fillRect(X + 10, 92, 150, 140); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(X + 30, 92, 26, 140); g.fillStyle = '#d7d2c8'; g.fillRect(X + 84, 92, 4, 140);
    g.fillStyle = bg; g.fillRect(X + 4, 14, 248, 66); g.fillStyle = fg; g.font = `800 48px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X + 128, 48, 220);
  }));
  const o = { map, roughness: 0.6 };
  if (night) { o.emissiveMap = canvasTex(2048, 256, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 256); SHOPS.forEach(([t, bg, fg], i) => { const X = i * 256; g.fillStyle = 'rgba(255,214,150,0.75)'; g.fillRect(X + 10, 92, 150, 140); g.fillStyle = bg; g.globalAlpha = 0.6; g.fillRect(X + 4, 14, 248, 66); g.globalAlpha = 1; g.fillStyle = fg; g.font = `800 48px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X + 128, 48, 220); }); }); o.emissive = 0xffffff; o.emissiveIntensity = 1.1; }
  return std(o);
}
function neonMat(night) {
  const draw = (dark) => (g) => { g.fillStyle = dark ? '#000' : '#17181f'; g.fillRect(0, 0, 1024, 512); NEON.forEach(([t, c], i) => { const X = i * 128; g.strokeStyle = c; g.lineWidth = 7; g.strokeRect(X + 9, 9, 110, 494); g.fillStyle = c; g.textAlign = 'center'; g.textBaseline = 'middle'; const ch = [...t], s = Math.min(96, 420 / ch.length); g.font = `800 ${s}px ${FONT}`; ch.forEach((q, k) => g.fillText(q, X + 64, 256 + (k - (ch.length - 1) / 2) * s * 1.12)); }); };
  const o = { map: canvasTex(1024, 512, draw(false)), roughness: 0.5 };
  o.emissiveMap = canvasTex(1024, 512, draw(true)); o.emissive = 0xffffff; o.emissiveIntensity = night ? 2.4 : 0.25;
  return std(o);
}
// 그림판(atlas) 한 칸짜리 네모들을 하나로 합치기. quads: [[가운데 x, y, z], 방향각, 폭, 높이, 칸, 총칸]
function quads(root, list, mat, two = false) {
  if (!list.length) return;
  const pos = [], uv = [], idx = [];
  for (const [[x, y, z], a, w, h, k, n] of list) for (const f of two ? [1, -1] : [1]) {
    const dx = Math.cos(a) * w / 2 * f, dy = Math.sin(a) * w / 2 * f, ox = Math.sin(a) * 0.06 * f, oy = -Math.cos(a) * 0.06 * f, b = pos.length / 3;
    pos.push(x - dx + ox, z - h / 2, -(y - dy + oy), x + dx + ox, z - h / 2, -(y + dy + oy), x - dx + ox, z + h / 2, -(y - dy + oy), x + dx + ox, z + h / 2, -(y + dy + oy));
    uv.push(k / n, 0, (k + 1) / n, 0, k / n, 1, (k + 1) / n, 1); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  root.add(new THREE.Mesh(finish(pos, idx, uv, null, false), mat));
}

// ── 현대 도심(낮·밤)
function modern(root, track, ctx, { cl, r, P, W, place, high }) {
  const { samples: S, N, spacing } = track, night = ctx.night, list = [], shops = [], signs = [], b = bounds(track, 190);
  for (const s of [1, -1]) for (let i = 0; i < N;) {
    const w = 14 + r() * 16, d = 14 + r() * 12, n = Math.round(w / spacing), j = (i + (n >> 1)) % N, set = high(j) ? 7 + r() * 5 : 4.6, o = s * (W[s][j] + set + d / 2), [x, y] = P(j, o), a = Math.atan2(S[j].ty, S[j].tx);
    const h = Math.round((night ? 18 + r() * r() * 62 : 12 + r() * r() * 48) / 3.4) * 3.4, bd = { x, y, a, w, d, h, st: (r() * STYLES.length) | 0 };
    if (Math.abs(S[j].curv) < 1 / 90 && place(bd, high(j) ? 5 : 4.2)) {
      list.push(bd); i += n + (r() < 0.25 ? 3 : 1);
      // 길 쪽 면(건물 안쪽 방향): 가게와 간판
      const fa = s > 0 ? a : a + Math.PI, nx = Math.sin(fa), ny = -Math.cos(fa), fx = x + nx * d / 2, fy = y + ny * d / 2, k = Math.max(1, Math.floor(w / 8));
      if (!high(j)) for (let q = 0; q < k; q++) { const u = (q - (k - 1) / 2) * 8; shops.push([[fx + Math.cos(fa) * u, fy + Math.sin(fa) * u, 1.95], fa, 7.8, 3.9, (r() * 8) | 0, 8]); }
      if (r() < (night ? 0.75 : 0.35)) { const e = r() < 0.5 ? 1 : -1, hh = 5 + r() * 3, z = (high(j) ? S[j].z + 2 : 5) + hh / 2 + r() * 3; if (z + hh / 2 < h + 2) signs.push([[fx + Math.cos(fa) * e * (w / 2 - 1) + nx * 1.0, fy + Math.sin(fa) * e * (w / 2 - 1) + ny * 1.0, z], fa + Math.PI / 2, hh / 4, hh, (r() * 8) | 0, 8]); }
    } else i += 3;
  }
  // 뒤쪽 스카이라인
  for (let k = 0; k < 2600 && list.length < 520; k++) { const w = 16 + r() * 18, d = 16 + r() * 18, x = b.x0 + r() * (b.x1 - b.x0), y = b.y0 + r() * (b.y1 - b.y0), bd = { x, y, a: (r() * 4 | 0) * Math.PI / 2, w, d, h: Math.round((20 + r() * r() * 95) / 3.4) * 3.4, st: (r() * STYLES.length) | 0 }; if (place(bd, 7)) list.push(bd); }
  boxes(root, list, STYLES.map((s) => facade(s, night)), std({ color: night ? 0x2b2e38 : 0x8d9196, roughness: 0.95 }));
  quads(root, shops, shopMat(night)); quads(root, signs, neonMat(night), true);
  // 옥상 물건
  const tops = []; for (const q of list) if (r() < 0.6) tops.push({ m: at(q.x + (r() - 0.5) * q.w * 0.4, q.h + 1.2, -(q.y + (r() - 0.5) * q.d * 0.4), q.a, 3 + r() * 3, 2.4, 3 + r() * 2) });
  scatter(root, new THREE.BoxGeometry(1, 1, 1), std({ color: night ? 0x3a3e4a : 0xb0b4b8, roughness: 0.9 }), tops, { cell: 260, cast: false });
  // 가로수
  const trees = [];
  for (const s of [1, -1]) for (let i = 4; i < N; i += 5) { if (high(i) || Math.abs(S[i].curv) > 1 / 60) continue; const [x, y] = P(i, s * (W[s][i] + 1.3)); if (i % 10 < 5 && !night) { const k = 0.62 + r() * 0.2; trees.push({ m: at(x, 0.05, -y, r() * 6, k), c: [0x6f9a4a, 0x5f8a42, 0x7da552][(r() * 3) | 0] }); } }
  scatter(root, broadleaf(3), std({ vertexColors: true, roughness: 0.95 }), trees, { cell: 160 });
}

// ── 구시가지: 길 모양을 그대로 따라가는 낮은 집들
function oldTown(root, track, ctx, { cl, r, P, W }) {
  const { samples: S, N, spacing } = track, OLD = [
    { seed: 21, wall: '#e8d3a8', glass: ['#35505c', '#3f5a66'], win: [0.28, 0.2, 0.36, 0.56], sill: '#8a5a34', lit: 0.2 }, { seed: 22, wall: '#c9805a', glass: ['#2f4650', '#3a525c'], win: [0.28, 0.2, 0.36, 0.56], sill: '#e6d6bb', lit: 0.2 },
    { seed: 23, wall: '#a9bcc0', glass: ['#33484f', '#40565e'], win: [0.28, 0.2, 0.36, 0.56], sill: '#ecefe9', lit: 0.2 }, { seed: 24, wall: '#d9b8a0', glass: ['#3a4a50', '#46585e'], win: [0.28, 0.2, 0.36, 0.56], sill: '#6f4a35', lit: 0.2 }, { seed: 25, wall: '#c8c79a', glass: ['#354a46', '#43594f'], win: [0.28, 0.2, 0.36, 0.56], sill: '#5b6b45', lit: 0.2 }];
  const mats = OLD.map((s) => facade(s, ctx.night)), roof = std({ map: roofTex(), roughness: 0.9, side: THREE.DoubleSide }), G = mats.map(() => ({ p: [], u: [], i: [] })), Rf = { p: [], u: [], i: [] }, shops = [], strings = [], bulbs = [];
  const quad = (g, a, b, c, d, u) => { const k = g.p.length / 3; g.p.push(...a, ...b, ...c, ...d); g.u.push(...u); g.i.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); };
  const V = (i, o, z) => { const q = P(i, o); return [q[0], z, -q[1]]; };
  for (const s of [1, -1]) for (let i = 0; i < N;) {
    let n = 4 + ((r() * 4) | 0); if (i + n > N) n = N - i; if (n < 1) break;
    const st = (r() * mats.length) | 0, H = Math.round((6.8 + r() * 5.4) / 3.4) * 3.4 + 0.4, i1 = i + n, g = G[st]; let depth = 8 + r() * 3;
    // 다른 길에 닿지 않을 만큼만 깊게
    for (let q = i; q <= i1; q++) { const k = q % N, w = W[s][k] + 0.42, c = S[k].curv * s; if (c > 1e-3) depth = Math.min(depth, Math.max(0.8, (1 / c - w) * 0.6)); while (depth > 1.2) { const [x, y] = P(k, s * (w + depth)), m = cl.near(x, y, 40); if (m.i >= 0) { const dd = Math.min(Math.abs(m.i - k), N - Math.abs(m.i - k)); if (dd > 18 && m.d < W[1][m.i] + 1.2) { depth -= 1; continue; } } break; } }
    const ou = (st * 3 + i) % 8;
    for (let q = i; q < i1; q++) {
      const a = q % N, b = (q + 1) % N, oa = s * (W[s][a] + 0.42), ob = s * (W[s][b] + 0.42), u0 = (ou + (q - i) * spacing / 3.2) / 8, u1 = (ou + (q + 1 - i) * spacing / 3.2) / 8, v1 = H / FAC.v, da = s * depth, rh = Math.min(2.6, depth * 0.32);
      const f = s > 0 ? [V(b, ob, 0), V(a, oa, 0), V(b, ob, H), V(a, oa, H)] : [V(a, oa, 0), V(b, ob, 0), V(a, oa, H), V(b, ob, H)];
      quad(g, ...f, [u0, 0, u1, 0, u0, v1, u1, v1]);
      const e = s * 0.45, R = (o1, z1, o2, z2) => quad(Rf, V(a, oa + o1, z1), V(b, ob + o1, z1), V(a, oa + o2, z2), V(b, ob + o2, z2), [q * spacing / 2.4, 0, (q + 1) * spacing / 2.4, 0, q * spacing / 2.4, depth / 4.8, (q + 1) * spacing / 2.4, depth / 4.8]);
      R(-e, H - 0.1, da / 2, H + rh); R(da / 2, H + rh, da + e, H - 0.1);
      const bk = s > 0 ? [V(a, oa + da, 0), V(b, ob + da, 0), V(a, oa + da, H), V(b, ob + da, H)] : [V(b, ob + da, 0), V(a, oa + da, 0), V(b, ob + da, H), V(a, oa + da, H)]; quad(g, ...bk, [u0, 0, u1, 0, u0, v1, u1, v1]);
      if (q === i || q === i1 - 1) { const k = q === i ? a : b, o = (q === i ? oa : ob), e0 = V(k, o, 0), e1 = V(k, o + da, 0), t0 = V(k, o, H), t1 = V(k, o + da, H), ap = V(k, o + da / 2, H + rh), fl = (q === i) === (s > 0); quad(g, ...(fl ? [e0, e1, t0, t1] : [e1, e0, t1, t0]), [0.02, 0.92, 0.09, 0.92, 0.02, 0.98, 0.09, 0.98]); const k2 = g.p.length / 3; g.p.push(...t0, ...t1, ...ap); g.u.push(0.02, 0.92, 0.09, 0.92, 0.05, 0.98); g.i.push(...(fl ? [k2, k2 + 1, k2 + 2] : [k2 + 1, k2, k2 + 2])); }
    }
    if (n >= 5 && r() < 0.5) { const j = (i + (n >> 1)) % N, [x, y] = P(j, s * (W[s][j] + 0.36)), a = Math.atan2(S[j].ty, S[j].tx); if (Math.abs(S[j].curv) < 1 / 120) shops.push([[x, y, 1.7], s > 0 ? a : a + Math.PI, 6.4, 3.3, [0, 5, 3, 7, 4, 1][shops.length % 6], 8]); }
    i = i1;
  }
  G.forEach((g, k) => { const m = new THREE.Mesh(finish(g.p, g.i, g.u, null, false), mats[k]); mats[k].side = THREE.DoubleSide; m.castShadow = m.receiveShadow = true; root.add(m); });
  const rf = new THREE.Mesh(finish(Rf.p, Rf.i, Rf.u, null, false), roof); rf.castShadow = true; root.add(rf);
  quads(root, shops, shopMat(false));
  // 골목 위 줄 전구
  for (let i = 12; i < N; i += 17) { if (Math.abs(S[i].curv) > 1 / 40) continue; const a = P(i, W[1][i] + 0.4), b = P(i, -(W[-1][i] + 0.4)), z = 5.6 + r(); let pv = null; for (let k = 0; k <= 12; k++) { const t = k / 12, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z - Math.sin(Math.PI * t) * 0.9]; if (pv) strings.push([pv, q]); pv = q; if (k % 1 === 0 && k && k < 12) bulbs.push({ m: at(q[0], q[2] - 0.12, -q[1]), c: [0xffd27a, 0xff8f5a, 0x9fe0a0, 0x9ac8ff][k % 4] }); } }
  const lp = []; for (const [a, b] of strings) lp.push(a[0], a[2], -a[1], b[0], b[2], -b[1]);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); root.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x2b2622 })));
  scatter(root, new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs, { cast: false });
  // 뒤쪽 집들(멀리 보이는 지붕)
  const far = [], b = bounds(track, 130); for (let k = 0; k < 900 && far.length < 230; k++) { const x = b.x0 + r() * (b.x1 - b.x0), y = b.y0 + r() * (b.y1 - b.y0); if (!cl.free(x, y, 17)) continue; const h = 5.5 + r() * 6, w = 8 + r() * 6; far.push({ m: at(x, 0, -y, r() * 3.1, w, h, w * (0.8 + r() * 0.5)), c: [0xe0cba2, 0xc4886a, 0xb2bfbf, 0xd2b8a0][(r() * 4) | 0] }); }
  const house = fuse([[new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 0xffffff], [new THREE.CylinderGeometry(0.001, 0.76, 0.32, 4).rotateY(Math.PI / 4).translate(0, 1.15, 0), 0x9a5236]]);
  scatter(root, house, std({ vertexColors: true, roughness: 0.95 }), far, { cell: 200, cast: false });
  // 종탑
  const mid = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; for (let k = 0; k < 200; k++) { const x = mid[0] + (r() - 0.5) * k * 2, y = mid[1] + (r() - 0.5) * k * 2; if (!cl.free(x, y, 7)) continue; const t = fuse([[new THREE.BoxGeometry(6, 26, 6).translate(0, 13, 0), 0xd8c29a], [new THREE.BoxGeometry(6.8, 0.8, 6.8).translate(0, 20, 0), 0xb79a70], [new THREE.BoxGeometry(6.8, 0.8, 6.8).translate(0, 26, 0), 0xb79a70], [new THREE.CylinderGeometry(0.05, 4.6, 8, 4).rotateY(Math.PI / 4).translate(0, 30.4, 0), 0x8a4a34], [new THREE.CylinderGeometry(1.6, 1.6, 0.3, 24).rotateX(Math.PI / 2).translate(0, 23, 3.05), 0xf4efe0], [new THREE.CylinderGeometry(1.6, 1.6, 0.3, 24).rotateZ(Math.PI / 2).translate(3.05, 23, 0), 0xf4efe0]]); const m = new THREE.Mesh(t, std({ vertexColors: true, roughness: 0.9 })); m.position.set(x, 0, -y); m.castShadow = true; root.add(m); break; }
}
function roofTex() { return canvasTex(128, 128, (g) => { const r = rng(6); g.fillStyle = '#7a3f2a'; g.fillRect(0, 0, 128, 128); for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) { const k = r() * 34; g.fillStyle = `rgb(${150 + k},${78 + k * 0.6},${50 + k * 0.4})`; g.beginPath(); g.roundRect(x * 16 - (y % 2 ? 8 : 0), y * 16, 15, 20, 6); g.fill(); } }); }

// ── 부두: 컨테이너, 창고, 크레인, 바다
function harbor(root, track, ctx, { cl, r, P, W, place }) {
  const { samples: S, N } = track, b = bounds(track, 0), cont = [], ware = [], COL = [0xb8412f, 0x2f6fa8, 0x3a8a5c, 0xd08a2a, 0x8a8f94, 0x6b3f7a, 0xc9b23a, 0x2a8a8f];
  // 바다: 아래쪽(첫 직선 바깥)
  const quay = b.y0 - 42, sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 2400), std({ color: 0x35525f, roughness: 0.18, metalness: 0.15 })); sea.rotation.x = -Math.PI / 2; sea.position.set((b.x0 + b.x1) / 2, 0.02, -(quay - 1200)); root.add(sea);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(5000, 1.0, 1.6), std({ color: 0x8b8a84, roughness: 0.9 })); edge.position.set((b.x0 + b.x1) / 2, 0.4, -quay); edge.castShadow = true; root.add(edge);
  const bx = (x, y, a, n) => { for (let k = 0; k < n; k++) cont.push({ m: at(x + (r() - 0.5) * 0.15, 1.3 + k * 2.6, -y, a), c: new THREE.Color(COL[(r() * COL.length) | 0]).multiplyScalar(0.8 + r() * 0.3) }); };
  // 창고
  for (let k = 0; k < 500 && ware.length < 9; k++) { const w = 46 + r() * 26, d = 26 + r() * 8, x = b.x0 - 60 + r() * (b.x1 - b.x0 + 120), y = b.y0 + r() * (b.y1 - b.y0 + 110), a = r() < 0.7 ? 0 : Math.PI / 2; if (y - 30 < quay) continue; if (place({ x, y, a, w, d, h: 11 }, 6)) ware.push({ x, y, a, w, d }); }
  // 길가 컨테이너 줄: 길과 나란히
  for (const s of [1, -1]) for (let i = 0; i < N; i += 7) { if (Math.abs(S[i].curv) > 1 / 150 || r() < 0.22) continue; const o = s * (W[s][i] + 3.4 + (r() < 0.3 ? 3 : 0)), [x, y] = P(i, o), a = Math.atan2(S[i].ty, S[i].tx); if (y - 6 < quay) continue; if (place({ x, y, a, w: 12.4, d: 2.6, h: 3 }, 0.8)) bx(x, y, a, 1 + ((r() * 3) | 0)); }
  // 마당에 쌓인 컨테이너 블록
  for (let k = 0; k < 1600 && cont.length < 900; k++) { const x = b.x0 - 90 + r() * (b.x1 - b.x0 + 180), y = quay + 14 + r() * (b.y1 - quay + 90), a = r() < 0.75 ? 0 : Math.PI / 2, m = 2 + ((r() * 4) | 0); if (!place({ x, y, a, w: 12.8, d: m * 2.7, h: 3 }, 4)) continue; for (let q = 0; q < m; q++) { const o = (q - (m - 1) / 2) * 2.62; bx(x - Math.sin(a) * o, y + Math.cos(a) * o, a, 1 + ((r() * 4) | 0)); } }
  scatter(root, new THREE.BoxGeometry(12.19, 2.59, 2.44), std({ map: canvasTex(256, 64, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 64); for (let x = 0; x < 256; x += 8) { g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(x, 0, 3, 64); } g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 61, 256, 3); g.fillRect(0, 0, 4, 64); g.fillRect(252, 0, 4, 64); }), roughness: 0.65, metalness: 0.2 }), cont, { cell: 170, receive: true });
  for (const w of ware) {
    const g = new THREE.Group(), h = 9.5, wall = std({ map: canvasTex(128, 64, (c) => { c.fillStyle = '#b9b3a4'; c.fillRect(0, 0, 128, 64); for (let x = 0; x < 128; x += 6) { c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x, 0, 2, 64); } c.fillStyle = 'rgba(120,70,40,0.25)'; for (let k = 0; k < 6; k++) c.fillRect(k * 23 + 5, 0, 7, 30 + k * 4); }, { repeat: [w.w / 12, 1] }), roughness: 0.85 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, h, w.d), wall); m.position.y = h / 2; m.castShadow = m.receiveShadow = true; g.add(m);
    const sh = new THREE.Shape(); sh.moveTo(-w.d / 2 - 0.6, 0); sh.lineTo(0, 4.2); sh.lineTo(w.d / 2 + 0.6, 0); const rf = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: w.w + 1, bevelEnabled: false }), std({ color: 0x6d7a80, roughness: 0.6, metalness: 0.3 })); rf.rotation.y = Math.PI / 2; rf.position.set(-w.w / 2 - 0.5, h, 0); rf.castShadow = true; g.add(rf);
    const ds = []; for (const f of [1, -1]) for (let x = -w.w / 2 + 7; x < w.w / 2 - 4; x += 12) ds.push([new THREE.BoxGeometry(6, 6, 0.2), 0x47535a, at(x, 3, f * (w.d / 2 + 0.05))]); g.add(new THREE.Mesh(fuse(ds), std({ vertexColors: true, roughness: 0.7 })));
    g.position.set(w.x, 0, -w.y); g.rotation.y = w.a; root.add(g);
  }
  // 부두 크레인
  const cr = [], Y = 0xe0a020, R = 0xd4d8db, B = (w, h, d, x, y, z, c) => cr.push([new THREE.BoxGeometry(w, h, d), c, at(x, y, z)]);
  for (const x of [-9, 9]) for (const z of [-11, 11]) B(1.5, 34, 1.5, x, 17, z, Y); for (const z of [-11, 11]) { B(19, 1.6, 1.6, 0, 33, z, Y); B(19, 1.2, 1.2, 0, 14, z, Y); } for (const x of [-9, 9]) { B(1.4, 1.4, 23, x, 33, 0, Y); } B(3, 2.6, 78, 0, 37, 20, Y); B(1.6, 16, 1.6, 0, 45, -4, Y); B(6, 4, 8, 0, 40.5, -13, R); for (const z of [10, 34, 54]) cr.push([new THREE.CylinderGeometry(0.16, 0.16, Math.hypot(z + 4, 14), 5).rotateX(Math.atan2(z + 4, -14)), 0x4a4d50, at(0, 45, (z - 4) / 2)]);
  const cg = fuse(cr), cm = std({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  for (const x of [0.1, 0.45, 0.82]) { const m = new THREE.Mesh(cg, cm); m.position.set(b.x0 + (b.x1 - b.x0) * x, 0, -(quay + 14)); m.castShadow = true; root.add(m); }
  // 배
  const sh = fuse([[new THREE.BoxGeometry(170, 13, 26).translate(0, 5, 0), 0x263c52], [new THREE.BoxGeometry(171, 2, 26.4).translate(0, -1.6, 0), 0x8f2f28], [new THREE.BoxGeometry(18, 20, 22).translate(-68, 20, 0), 0xe6e8ea]]); const ship = new THREE.Mesh(sh, std({ vertexColors: true, roughness: 0.7 })); ship.position.set((b.x0 + b.x1) / 2 + 40, 0, -(quay - 34)); root.add(ship);
  const load = []; for (let x = -52; x < 80; x += 12.8) for (let z = -10; z <= 10; z += 2.6) { const n = 1 + ((r() * 4) | 0); for (let k = 0; k < n; k++) load.push({ m: at(ship.position.x + x, 12.8 + k * 2.6, ship.position.z + z), c: COL[(r() * COL.length) | 0] }); }
  scatter(root, new THREE.BoxGeometry(12.19, 2.59, 2.44), std({ color: 0xffffff, roughness: 0.7 }), load, { cell: 400, cast: false });
}

// ── 가로등. 밤에는 길 위에 빛 웅덩이까지
function lamps(root, track, ctx, { P, W, old, port }) {
  const { samples: S, N, half } = track, night = ctx.night, H = old ? 4.2 : port ? 12 : 8, arm = old ? 0.9 : port ? 1.6 : 3.0, step = old ? 11 : port ? 26 : 13, items = [], heads = [], pools = [];
  for (let i = 5, k = 0; i < N - 3; i += step, k++) { const s = k % 2 ? 1 : -1, o = s * (W[s][i] + (old ? 0.34 : 0.62)), [x, y] = P(i, o), a = Math.atan2(S[i].ty, S[i].tx), z = S[i].z, ry = a + (s > 0 ? 0 : Math.PI); items.push({ m: at(x, z, -y, ry) }); heads.push({ m: at(x, z, -y, ry) }); const q = P(i, s * (W[s][i] - arm - 0.6)); pools.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(q[0], z + 0.05, -q[1]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, Math.atan(S[i].sl), 'YZX')), new THREE.Vector3(1, 1, 1)) }); }
  // 모양: 원점에 서서 +z(길 쪽)로 팔을 뻗는다
  const pole = old ? [[new THREE.BoxGeometry(0.06, 0.06, arm).translate(0, H - 0.1, arm / 2), 0x23272b], [new THREE.BoxGeometry(0.06, 0.5, 0.06).translate(0, H - 0.3, 0.04), 0x23272b]] : [[new THREE.CylinderGeometry(0.08, 0.13, H, 7).translate(0, H / 2, 0), 0x6a7077], [new THREE.BoxGeometry(0.09, 0.09, arm).translate(0, H - 0.05, arm / 2), 0x6a7077]];
  scatter(root, fuse(pole), std({ vertexColors: true, roughness: 0.5, metalness: 0.4 }), items, { cast: false });
  const head = old ? new THREE.CylinderGeometry(0.13, 0.2, 0.36, 6).translate(0, H - 0.38, arm) : new THREE.BoxGeometry(port ? 1.2 : 0.34, 0.12, port ? 0.5 : 0.9).translate(0, H - 0.12, arm);
  scatter(root, head, new THREE.MeshBasicMaterial({ color: night ? new THREE.Color(0xffd9a0).multiplyScalar(2.2) : 0xe9e4d4 }), heads, { cast: false });
  if (night) {
    const t = canvasTex(128, 128, (g) => { const q = g.createRadialGradient(64, 64, 2, 64, 64, 64); q.addColorStop(0, 'rgba(255,226,186,0.26)'); q.addColorStop(0.45, 'rgba(255,214,170,0.09)'); q.addColorStop(1, 'rgba(255,190,120,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); });
    scatter(root, new THREE.PlaneGeometry(26, half * 2.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }), pools, { cast: false });
  }
}
