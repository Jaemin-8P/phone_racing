// 숲산: 길 높이를 따라가는 산, 숲, 가드레일과 옹벽, 갈매기 표지판
import * as THREE from 'three';
import { strip, rail, rng, noise2, grainTex, canvasTex, at, scatter, conifer, coniferLite, cedar, broadleaf, clearance, clamp, smooth, finish, fuse } from './kit.js';
import { bounds, startGate, addHills } from './circuit.js';

const LOOK = {
  maple: { ground: [[0x8a6a34, 0x9b5a2a, 0x6f7a3c], 0x7d6f5c], trees: [['broad', 0.78, [0xd9541e, 0xe8871e, 0xc23a1c, 0xe6b02a, 0xb8641f, 0x8f9a3a]], ['conifer', 0.22, null]], n: 3000, amp: 26, far: 0x9a7a4c },
  cedar: { ground: [[0x4d5c3c, 0x3f5236, 0x5d6644], 0x5f5f58], trees: [['cedar', 0.86, null], ['broad', 0.14, [0x4f6b3e, 0x5b7446]]], n: 2600, amp: 24, far: 0x66756a },
  dirt: { ground: [[0xa98a52, 0x9a7a44, 0x8c8448], 0x9c7c54], trees: [['conifer', 0.45, null], ['broad', 0.55, [0x8a8a3e, 0x9a8a3c, 0x7a7f3a]]], n: 1500, amp: 18, far: 0xa58c5e },
};

// 산: 격자마다 가까운 길들의 높이를 섞고, 길 근처는 길보다 살짝 낮게 깎는다
function makeTerrain(track, L, rc) {
  const { samples: S, N } = track, cell = 7, b = bounds(track, 270), nx = Math.ceil((b.x1 - b.x0) / cell) + 1, ny = Math.ceil((b.y1 - b.y0) / cell) + 1;
  const H = new Float32Array(nx * ny), D = new Float32Array(nx * ny), n1 = noise2(5), n2 = noise2(9), up = 1.05;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = b.x0 + i * cell, y = b.y0 + j * cell;
    let ws = 0, hs = 0, cap = 1e9, dm = 1e9;
    for (let k = 0; k < N; k += 2) {
      const dx = S[k].x - x, dy = S[k].y - y, d2 = dx * dx + dy * dy, w = 1 / (d2 * d2 + 900), d = Math.sqrt(d2);
      ws += w; hs += w * S[k].z;
      if (d < dm) dm = d;
      const c = S[k].z - 0.5 + (d > rc ? (d - rc) * up : 0);
      if (c < cap) cap = c;
    }
    const f = smooth(rc, rc + 70, dm), rough = (n1(x / 46 + 50, y / 46 + 50) - 0.42) * L.amp + (n2(x / 15 + 50, y / 15 + 50) - 0.5) * 5;
    H[j * nx + i] = Math.min(hs / ws + rough * f + smooth(90, 260, dm) * (n1(x / 120 + 9, y / 120 + 9)) * 46, cap);
    D[j * nx + i] = dm;
  }
  const at = (x, y) => {                                 // 삼각형까지 맞춰 읽은 높이(그려진 면과 똑같다)
    const u = clamp((x - b.x0) / cell, 0, nx - 1.001), v = clamp((y - b.y0) / cell, 0, ny - 1.001), i = u | 0, j = v | 0, fx = u - i, fy = v - j, a = H[j * nx + i], c = H[j * nx + i + 1], d = H[(j + 1) * nx + i], e = H[(j + 1) * nx + i + 1];
    return fx + fy < 1 ? a + (c - a) * fx + (d - a) * fy : e + (d - e) * (1 - fx) + (c - e) * (1 - fy);
  };
  const pos = [], uv = [], idx = [], col = [], c = new THREE.Color(), pal = L.ground[0].map((h) => new THREE.Color(h)), rock = new THREE.Color(L.ground[1]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = b.x0 + i * cell, y = b.y0 + j * cell; pos.push(x, H[j * nx + i], -y); uv.push(x / 5, y / 5); }
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx); }
  const g = finish(pos, idx, uv, null, false), nr = g.attributes.normal;
  for (let k = 0; k < nx * ny; k++) {
    const x = pos[k * 3], y = -pos[k * 3 + 2], q = n1(x / 22 + 70, y / 22 + 70) * 2.99;
    c.copy(pal[q | 0]).lerp(pal[((q | 0) + 1) % 3], q % 1).lerp(rock, smooth(0.86, 0.66, nr.getY(k)) * 0.85); c.multiplyScalar(0.85 + n2(x / 7, y / 7) * 0.3);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return { geo: g, at, b };
}

export function buildForest(root, track, ctx) {
  const { samples: S, N, half, def, spacing } = track, L = LOOK[def.key] || LOOK.maple, bankStyle = def.wallStyle === 'bank';
  const gap = Math.max(def.wallGap.L, def.wallGap.R) + (def.wallGap.out || 0), rc = half + gap + 6.5, T = makeTerrain(track, L, rc);
  const terrain = new THREE.Mesh(T.geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: grainTex(256, [205, 205, 205], 90, 0, 13, 40), roughness: 1 }));
  terrain.receiveShadow = true; root.add(terrain);
  addHills(root, track, L.far, ctx, { inner: 700, h: 190 });

  // 길 옆이 오르막 산비탈인지(옹벽) 내리막 낭떠러지인지(가드레일) 정하기
  const lat = (i, s) => { const c = S[i].curv * s, w = s > 0 ? track.wallL[i] : track.wallR[i], m = c > 1e-4 ? Math.min(rc + 5, 0.82 / c) : rc + 5; return Math.max(m, w + 0.7); };
  const P = (i, o) => [S[i].x + S[i].nx * o, S[i].y + S[i].ny * o];
  const sideInfo = {};
  for (const s of [1, -1]) {
    const wall = s > 0 ? track.wallL : track.wallR, raw = S.map((q, i) => { const l = lat(i, s); return l < wall[i] + 2.5 ? -1 : T.at(...P(i, s * l)) - q.z; });
    const up = raw.map((_, i) => { let a = 0; for (let k = -4; k <= 4; k++) a += raw[(i + k + N) % N]; return a / 9; });
    sideInfo[s] = { wall, up, hw: up.map((u) => smooth(1.0, 3.2, u) * clamp(0.7 + u * 0.22, 0.9, 2.6)) };
  }

  const earth = new THREE.MeshStandardMaterial({ map: grainTex(128, bankStyle ? [150, 116, 74] : [122, 108, 84], 60, 0, 21, 40), roughness: 1, side: THREE.DoubleSide });
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex(def.key === 'cedar'), roughness: 0.95, side: THREE.DoubleSide });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 0.65, roughness: 0.42, side: THREE.DoubleSide });
  const posts = [], chev = { 1: [], [-1]: [] };
  for (const s of [1, -1]) {
    const { wall, up, hw } = sideInfo[s], w = (i) => wall[i];
    // 갓길 흙
    const sh = new THREE.Mesh(strip(track, s * half, (i) => s * (wall[i] + 0.9), 0.012, { uv: [3, 3] }), earth); sh.receiveShadow = true; root.add(sh);
    // 길 밖으로 내려가는 흙벽: 땅과 만나는 데까지
    const outL = (i) => Math.max(wall[i] + 1.5, Math.min(lat(i, s), wall[i] + 3.2));
    const sk = new THREE.Mesh(strip(track, (i) => s * (wall[i] + 0.9), (i) => s * outL(i), 0, { zA: (i) => S[i].z + 0.012, zB: (i) => Math.min(S[i].z - 0.4, T.at(...P(i, s * outL(i)))) - 0.4, uv: [3, 3], uvLen: true }), earth);
    sk.receiveShadow = true; root.add(sk);
    // 오르막 쪽: 돌 옹벽 + 비탈
    const isUp = (i) => hw[i] > 0.35;
    if (!bankStyle) {
      const m = new THREE.Mesh(rail(track, s, w, [[0, 0], [0.12, 1], [0.6, 1]], { include: isUp, prof: (i) => [[0, -0.1], [0.12, hw[i]], [0.6, hw[i]]], uv: [4, 2] }), stone); m.castShadow = m.receiveShadow = true; root.add(m);
    } else {
      const m = new THREE.Mesh(rail(track, s, w, [[0, 0], [0.3, 0.5], [0.9, 0.95], [1.9, 0.8], [3, -0.8]], { uv: [3, 3] }), earth); m.castShadow = m.receiveShadow = true; root.add(m);
    }
    const slope = new THREE.Mesh(strip(track, (i) => s * (wall[i] + 0.6), (i) => s * lat(i, s), 0, { include: isUp, zA: (i) => S[i].z + Math.max(hw[i], bankStyle ? 0.85 : 0), zB: (i) => T.at(...P(i, s * lat(i, s))) + 0.05, uv: [5, 5], uvLen: true }), new THREE.MeshStandardMaterial({ map: grainTex(128, slopeColor(def.key), 60, 0, 23, 50), roughness: 1, side: THREE.DoubleSide }));
    slope.receiveShadow = true; root.add(slope);
    // 내리막 쪽: 가드레일
    if (!bankStyle) {
      const down = (i) => !isUp(i) || !isUp((i + 1) % N) || !isUp((i - 1 + N) % N);
      const m = new THREE.Mesh(rail(track, s, w, [[0.06, 0.42], [0, 0.47], [0, 0.53], [0.06, 0.58], [0, 0.63], [0, 0.70], [0.06, 0.75]], { include: down }), steel); m.castShadow = true; root.add(m);
      for (let i = 0; i < N; i += 2) if (down(i)) { const q = P(i, s * (wall[i] + 0.12)); posts.push({ m: at(q[0], S[i].z + 0.35, -q[1], Math.atan2(S[i].ty, S[i].tx)) }); }
    }
    // 급코너 바깥: 갈매기 표지판
    for (let i = 0; i < N; i += 3) {
      const c = S[i].curv;
      if (Math.abs(c) < 1 / 42 || Math.sign(c) === s) continue;
      const o = s * (wall[i] + (bankStyle ? 1.0 : 0.45)), q = P(i, o);
      chev[c > 0 ? 1 : -1].push({ m: at(q[0], S[i].z + (bankStyle ? 1.7 : Math.max(1.35, hw[i] + 0.5)), -q[1], Math.atan2(S[i].ty, S[i].tx) - Math.PI / 2 + s * 0.25) });
    }
  }
  scatter(root, new THREE.BoxGeometry(0.1, 0.8, 0.12), new THREE.MeshStandardMaterial({ color: 0x9fa5aa, metalness: 0.5, roughness: 0.5 }), posts, { cast: false });
  for (const d of [1, -1]) scatter(root, new THREE.BoxGeometry(0.75, 0.75, 0.05), chevronMats(d), chev[d], { cast: false });

  startGate(root, track, def.name, ctx, half + gap + 0.8);

  // 나무
  const cl = clearance(track), r = rng(17), lists = L.trees.map(() => []), tries = L.n * 5; let n = 0;
  for (let k = 0; k < tries && n < L.n; k++) {
    let x, y;
    if (k % 5 < 3) { const i = (r() * N) | 0, s = r() < 0.5 ? 1 : -1, o = s * ((s > 0 ? track.wallL[i] : track.wallR[i]) + 2.6 + r() * r() * 46); [x, y] = P(i, o); }
    else { x = T.b.x0 + 20 + r() * (T.b.x1 - T.b.x0 - 40); y = T.b.y0 + 20 + r() * (T.b.y1 - T.b.y0 - 40); }
    if (!cl.free(x, y, 2.3)) continue;
    let t = r(), g = 0; while (g < L.trees.length - 1 && t > L.trees[g][1]) { t -= L.trees[g][1]; g++; }
    const pal = L.trees[g][2], sc = 0.8 + r() * 0.75, h = T.at(x, y);
    // 길 바로 위로 걸친 비탈은 실제 면이 땅보다 높다
    const q = cl.near(x, y, 30); let zt = h; if (q.i >= 0) { const s0 = S[q.i], la = (x - s0.x) * s0.nx + (y - s0.y) * s0.ny, s = la > 0 ? 1 : -1, si = sideInfo[s], L1 = lat(q.i, s), a = Math.abs(la); if (si.hw[q.i] > 0.35 && a < L1) { const z0 = s0.z + si.hw[q.i], z1 = T.at(...P(q.i, s * L1)); zt = Math.max(zt, z0 + (z1 - z0) * clamp((a - si.wall[q.i] - 0.6) / (L1 - si.wall[q.i] - 0.6), 0, 1)); } }
    lists[g].push({ far: q.i < 0 || q.d > track.half + 24, m: at(x, zt - 0.25, -y, r() * 6.28, sc, sc * (0.9 + r() * 0.35), sc), c: pal ? pal[(r() * pal.length) | 0] : new THREE.Color().setScalar(0.75 + r() * 0.45) }); n++;
  }
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  L.trees.forEach(([kind], g) => {
    const near = lists[g].filter((t) => !t.far), far = lists[g].filter((t) => t.far), tone = def.key === 'dirt' ? 0x66753c : 0x35553a;
    const N1 = { cell: 150 }, F1 = { cell: 260, cast: false };
    if (kind === 'broad') { const h = near.length >> 1; scatter(root, broadleaf(3), treeMat, near.slice(0, h), N1); scatter(root, broadleaf(8), treeMat, near.slice(h), N1); scatter(root, broadleaf(5, true), treeMat, far, F1); }
    else if (kind === 'cedar') scatter(root, cedar(), treeMat, lists[g], N1);
    else { scatter(root, conifer(tone), treeMat, near, N1); scatter(root, coniferLite(tone), treeMat, far, F1); }
  });

  // 바위
  const rocks = []; for (let k = 0; k < 500 && rocks.length < 170; k++) { const i = (r() * N) | 0, s = r() < 0.5 ? 1 : -1, [x, y] = P(i, s * ((s > 0 ? track.wallL[i] : track.wallR[i]) + 2 + r() * 14)); if (!cl.free(x, y, 1.6)) continue; const sc = 0.35 + r() * r() * 1.8; rocks.push({ m: at(x, T.at(x, y) + sc * 0.2, -y, r() * 6, sc, sc * 0.7, sc * (0.8 + r() * 0.5)), c: new THREE.Color(L.ground[1]).multiplyScalar(0.9 + r() * 0.4) }); }
  scatter(root, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), rocks, { cell: 170 });
  mirrors(root, track, P);
  return { heightAt: T.at };
}

const slopeColor = (k) => ({ maple: [150, 112, 62], cedar: [84, 96, 62], dirt: [172, 136, 84] }[k] || [120, 110, 70]);
function stoneTex(moss) {
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = moss ? '#4c5247' : '#6d6a63'; g.fillRect(0, 0, w, h); const r = rng(5);
    for (let y = 0; y < 4; y++) for (let x = -1; x < 6; x++) { const o = y % 2 ? 24 : 0, k = 118 + r() * 54, gr = moss ? r() * 26 : 0; g.fillStyle = `rgb(${k - gr},${k - 2 + gr * 0.3},${k - 12 - gr})`; const X = x * 48 + o + 3, Y = y * 32 + 3; g.beginPath(); g.roundRect(X + r() * 3, Y + r() * 2, 41 - r() * 5, 26 - r() * 3, 6); g.fill(); }
  });
}
function chevronMats(dir) {
  const t = canvasTex(128, 128, (g) => { g.fillStyle = '#ffd400'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#111'; g.lineWidth = 22; g.lineJoin = 'miter'; for (const o of [0, 42]) { g.beginPath(); const X = (x) => (dir > 0 ? 128 - x : x); g.moveTo(X(26 + o), 14); g.lineTo(X(62 + o), 64); g.lineTo(X(26 + o), 114); g.stroke(); } }, { aniso: 4 });
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 }), back = new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.6 });
  return [back, back, back, back, face, back];
}
// 헤어핀의 볼록 거울
function mirrors(root, track, P) {
  const { samples: S, N } = track, items = []; let last = -99;
  for (let i = 0; i < N; i++) { const c = S[i].curv; if (Math.abs(c) < 1 / 15 || i - last < 30) continue; const s = c > 0 ? -1 : 1, o = s * ((s > 0 ? track.wallL[i + 4 < N ? i + 4 : i] : track.wallR[i + 4 < N ? i + 4 : i]) + 0.7), j = (i + 4) % N, q = P(j, o); items.push({ m: at(q[0], S[j].z, -q[1], Math.atan2(S[j].ty, S[j].tx) + (s > 0 ? 0 : Math.PI)) }); last = i; }
  if (!items.length) return;
  const g = fuse([[new THREE.CylinderGeometry(0.05, 0.05, 3, 6).translate(0, 1.5, 0), 0xe8641b], [new THREE.CylinderGeometry(0.46, 0.46, 0.08, 20).rotateX(Math.PI / 2).translate(0, 2.7, 0.06), 0xe8641b], [new THREE.CylinderGeometry(0.4, 0.4, 0.1, 20).rotateX(Math.PI / 2).translate(0, 2.7, 0.08), 0xb9cbd6]]);
  scatter(root, g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.3 }), items);
}
