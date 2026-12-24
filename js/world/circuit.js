// 서킷: 잔디밭, 자갈 런오프, 연석, 방호벽·철망, 관중석, 출발 문
import * as THREE from 'three';
import { strip, rail, rng, grainTex, canvasTex, textTex, fuse, at, scatter, conifer, broadleaf, clearance, noise2, finish } from './kit.js';

// 맵마다 다른 분위기: 잔디색, 나무, 의자색
const LOOK = {
  practice: { grass: [86, 132, 64], tree: 'conifer', seat: 0x2b5fa8, wall: 0xc8282e },
  speed: { grass: [150, 142, 92], tree: 'broad', leaf: [0x6f8f3a, 0x86984a, 0x5c7f38], seat: 0xd8a21c, wall: 0x1f5fbf },
  twist: { grass: [92, 124, 78], tree: 'broad', leaf: [0x4d7a3a, 0x3f6b34, 0x5f8a45], seat: 0x3a8a5c, wall: 0xd98a1e },
  wave: { grass: [120, 134, 66], tree: 'conifer', seat: 0x8a3f9b, wall: 0x1f8f8a },
  drift: { grass: [126, 122, 116], tree: 'broad', leaf: [0x5d7a3e, 0x7a8a45], seat: 0xc8423e, wall: 0xe0b020 },
};

export function buildCircuit(root, track, ctx) {
  const { samples: S, N, half, def, spacing } = track, L = LOOK[def.key] || LOOK.practice;
  const edge = half + def.kerb;

  const grass = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), new THREE.MeshStandardMaterial({ map: grainTex(256, L.grass, 44, 300, 7, 22), roughness: 1 }));
  grass.rotation.x = -Math.PI / 2; grass.position.y = -0.05; grass.receiveShadow = true; root.add(grass);
  addHills(root, track, 0x000000 | ((L.grass[0] * 0.62) << 16) | ((L.grass[1] * 0.7) << 8) | (L.grass[2] * 0.75), ctx);

  // 연석: 굽은 구간에서만 빨강·흰색
  const kerbColor = (i, c) => { if (Math.abs(S[i].curv) > 1 / 180) c.setHex(Math.floor(i / 2) % 2 ? L.wall : 0xf4f4f4); else c.setHex(0x74806a); };
  for (const s of [1, -1]) root.add(new THREE.Mesh(strip(track, s * half, s * edge, 0.025, { color: kerbColor }), ctx.lineMat));

  // 자갈밭
  const gravelMat = new THREE.MeshStandardMaterial({ map: grainTex(128, [178, 162, 130], 54, 0, 5, 30), roughness: 1, side: THREE.DoubleSide });
  for (const s of [1, -1]) {
    const wall = s > 0 ? track.wallL : track.wallR, gr = s > 0 ? track.gravelL : track.gravelR;
    const m = new THREE.Mesh(strip(track, s * edge, (i) => s * wall[i], 0.015, { include: (i) => gr[i], uv: [3, 3] }), gravelMat); m.receiveShadow = true; root.add(m);
  }

  // 방호벽(콘크리트 1m). 코너 바깥은 색칠 + 타이어 더미
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const WALL_H = 1.0, T = 0.35, prof = [[0, -0.1], [0, WALL_H], [T, WALL_H], [T, -0.1]], tires = [];
  for (const s of [1, -1]) {
    const wall = s > 0 ? track.wallL : track.wallR, gr = s > 0 ? track.gravelL : track.gravelR;
    const m = new THREE.Mesh(rail(track, s, (i) => wall[i], prof, { color: (i, c) => c.setHex(gr[i] ? (Math.floor(i / 3) % 2 ? L.wall : 0xeeeeee) : 0xb9bcc0) }), wallMat);
    m.castShadow = m.receiveShadow = true; root.add(m);
    for (let i = 0; i < N; i++) if (gr[i] && Math.abs(S[i].curv) > 1 / 90) for (const f of [0, 0.5]) {
      const q = S[i], o = s * (wall[i] + T + 0.42), x = q.x + q.nx * o + q.tx * f * spacing, y = q.y + q.ny * o + q.ty * f * spacing;
      for (let k = 0; k < 3; k++) tires.push({ m: at(x, 1.02 + k * 0.24, -y), c: k === 1 ? 0xe8e8e8 : 0x1c1d20 });
    }
  }
  scatter(root, new THREE.CylinderGeometry(0.36, 0.36, 0.23, 9), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), tires, { cast: false });

  // 철망 펜스
  const FH = 3.2, fenceTex = canvasTex(64, 64, (g) => { g.strokeStyle = 'rgba(205,210,215,1)'; g.lineWidth = 2; for (let k = -64; k <= 64; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); } }, { aniso: 4 });
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.5 });
  const posts = [];
  for (const s of [1, -1]) {
    const wall = s > 0 ? track.wallL : track.wallR, fe = s > 0 ? track.fenceL : track.fenceR, off = (i) => wall[i] + T / 2;
    root.add(new THREE.Mesh(rail(track, s, off, [[0, WALL_H], [0, WALL_H + FH]], { include: (i) => fe[i], uv: [3, 0.75] }), fenceMat));
    root.add(new THREE.Mesh(rail(track, s, off, [[-0.04, WALL_H + FH - 0.05], [-0.04, WALL_H + FH + 0.05], [0.04, WALL_H + FH + 0.05]], { include: (i) => fe[i], color: (i, c) => c.setHex(0x8b9096) }), wallMat));
    for (let i = 0; i < N; i += 4) if (fe[i]) posts.push({ m: at(S[i].x + S[i].nx * s * off(i), WALL_H + FH / 2, -(S[i].y + S[i].ny * s * off(i))) });
  }
  scatter(root, new THREE.CylinderGeometry(0.06, 0.06, FH + 0.2, 6), new THREE.MeshStandardMaterial({ color: 0x8b9096, metalness: 0.6, roughness: 0.4 }), posts, { cast: false });

  if (def.grandstand) grandstand(root, track, L);
  startGate(root, track, def.name, ctx, half + def.kerb + 1);

  // 나무: 벽 바깥에만
  const cl = clearance(track), r = rng(42), items = [], b = bounds(track, 320);
  for (let n = 0; n < 9000 && items.length < 620; n++) {
    const x = b.x0 + r() * (b.x1 - b.x0), y = b.y0 + r() * (b.y1 - b.y0);
    if (!cl.free(x, y, 10)) continue;
    const q = cl.near(x, y, 70);
    if (def.grandstand && q.i >= 0 && q.i * spacing > def.grandstand[0] - 25 && q.i * spacing < def.grandstand[1] + 25 && q.d < 62) continue;
    const k = 0.75 + r() * 0.75;
    items.push({ m: at(x, 0, -y, r() * 6.28, k, k * (0.9 + r() * 0.3), k), c: L.leaf ? L.leaf[(r() * L.leaf.length) | 0] : new THREE.Color().setScalar(0.8 + r() * 0.35) });
  }
  scatter(root, L.tree === 'conifer' ? conifer() : broadleaf(3), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), items, { cell: 200 });

  boards(root, track, half + def.kerb + 2);
}

// 코너 앞 거리 표지판: 100·50m
function boards(root, track, off) {
  const { samples: S, N, spacing } = track, mats = [100, 50].map((d) => new THREE.MeshStandardMaterial({ map: textTex(128, 96, [String(d)], { bg: '#ffffff', fg: '#c41f27', size: 0.8 }), roughness: 0.7 }));
  const step = (m) => Math.round(m / spacing);
  for (let i = 0; i < N; i++) {
    const c = S[i];
    if (!(Math.abs(c.curv) > 1 / 75 && Math.abs(S[(i - 1 + N) % N].curv) <= 1 / 75)) continue;
    [100, 50].forEach((d, k) => {
      const q = S[(i - step(d) + N) % N];
      if (Math.abs(q.curv) > 1 / 250 || (d === 100 && Math.abs(S[(i - step(60) + N) % N].curv) > 1 / 250)) return;
      const side = c.curv > 0 ? -1 : 1, m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 0.08), mats[k]);
      m.position.set(q.x + q.nx * side * off, q.z + 1.1, -(q.y + q.ny * side * off));
      m.rotation.y = Math.atan2(q.ty, q.tx) - Math.PI / 2; m.castShadow = true; root.add(m);
    });
  }
}

export function bounds(track, pad = 0) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of track.samples) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
  return { x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad };
}

// 지평선 언덕: 멀리 둘러싼 산 능선
export function addHills(root, track, color, ctx, { inner = 900, h = 150 } = {}) {
  const b = bounds(track), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, R0 = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2 + inner * 0.55, n = noise2(11), pos = [], idx = [], K = 120, rings = [[0, 0], [160, 0.45], [420, 1], [700, 0.7]];
  for (let i = 0; i <= K; i++) { const a = i / K * Math.PI * 2; for (const [d, f] of rings) { const k = 0.35 + n(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9) * 0.9 + n(Math.cos(a) * 11 + 40, Math.sin(a) * 11 + d) * 0.35; pos.push(cx + Math.cos(a) * (R0 + d), f * h * k - 2, -(cy + Math.sin(a) * (R0 + d))); } }
  for (let i = 0; i < K; i++) for (let j = 0; j < 3; j++) { const a = i * 4 + j; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  const m = new THREE.Mesh(finish(pos, idx, null, null, false), new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
  root.add(m);
}

// 출발선 위의 문(어느 맵이든)
export function startGate(root, track, name, ctx, reach) {
  const s = track.samples[0], z = s.z, g = new THREE.Group(), H = 6.2, W = reach * 2 + 1.2;
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2e35, metalness: 0.5, roughness: 0.45 });
  for (const k of [1, -1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.45, H, 0.45), steel); p.position.set(0, H / 2, k * W / 2); p.castShadow = true; g.add(p); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.5, W), steel); beam.position.set(0, H, 0); beam.castShadow = true; g.add(beam);
  const tex = textTex(1024, 128, [name], { bg: '#10131a', fg: '#ffd23f', size: 0.72 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: ctx.night ? 1.1 : 0.25, roughness: 0.6 });
  for (const k of [1, -1]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W - 1.5, 12), 1.4), mat); b.position.set(k * 0.22, H, 0); b.rotation.y = k * Math.PI / 2; g.add(b); }
  // 신호등
  const lamp = new THREE.MeshStandardMaterial({ color: 0x3a0a0c, emissive: 0xff2a2a, emissiveIntensity: 0.6 });
  for (let k = -2; k <= 2; k++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lamp); l.position.set(-0.26, H - 1.05, k * 0.55); g.add(l); }
  g.position.set(s.x, z, -s.y); g.rotation.y = Math.atan2(s.ty, s.tx); root.add(g);
}

// 관중석(메인 직선 바깥)과 피트 건물(안쪽)
function grandstand(root, track, L) {
  const { samples: S, spacing, def } = track, i0 = Math.round(def.grandstand[0] / spacing), i1 = Math.min(track.N - 1, Math.round(def.grandstand[1] / spacing));
  const a = S[i0], b = S[i1], len = Math.hypot(b.x - a.x, b.y - a.y), dir = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  let wr = 0, wl = 0; for (let i = i0; i <= i1; i++) { wr = Math.max(wr, track.wallR[i]); wl = Math.max(wl, track.wallL[i]); }
  const g = new THREE.Group(), std = (o) => new THREE.MeshStandardMaterial(o), conc = std({ color: 0x9a9ea5, roughness: 0.9 }), seat = std({ color: L.seat, roughness: 0.7 });
  const STEPS = 11, SH = 0.55, SD = 1.0, st = wr + 5;
  for (let k = 0; k < STEPS; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(len, (k + 1) * SH, SD), k % 3 === 2 ? conc : seat); m.position.set(0, (k + 1) * SH / 2, st + k * SD + SD / 2); m.castShadow = m.receiveShadow = true; g.add(m); }
  const rh = STEPS * SH + 3.6, roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, STEPS * SD + 2), std({ color: 0xe9ecef, roughness: 0.6 })); roof.position.set(0, rh, st + STEPS * SD / 2); roof.rotation.x = 0.06; roof.castShadow = true; g.add(roof);
  for (let x = -len / 2; x <= len / 2 + 0.1; x += 15) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, rh, 0.3), conc); p.position.set(x, rh / 2, st + STEPS * SD + 0.6); g.add(p); }
  // 관중
  const r = rng(3), max = 1800, crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.75, 0.36), std({ roughness: 0.8 }), max), cc = new THREE.Color(), m4 = new THREE.Matrix4(); let n = 0;
  for (let k = 0; k < STEPS; k++) for (let x = -len / 2 + 0.5; x < len / 2 && n < max; x += 0.7) { if (r() < 0.42) continue; crowd.setMatrixAt(n, m4.setPosition(x + (r() - 0.5) * 0.2, (k + 1) * SH + 0.38, st + k * SD + 0.5)); crowd.setColorAt(n++, cc.setHSL(r(), 0.55, 0.35 + r() * 0.3)); }
  crowd.count = n; g.add(crowd);
  g.position.set(mx, 0, -my); g.rotation.y = dir; root.add(g);
  // 피트 건물: 1층 차고 문 + 2층 유리
  const pl = len * 0.72, px = mx - Math.sin(dir) * (wl + 13), py = my + Math.cos(dir) * (wl + 13), pit = new THREE.Group();
  const bd = new THREE.Mesh(new THREE.BoxGeometry(pl, 7, 11), std({ color: 0xdfe3e8, roughness: 0.7 })); bd.position.y = 3.5; bd.castShadow = bd.receiveShadow = true; pit.add(bd);
  const gl = new THREE.Mesh(new THREE.BoxGeometry(pl - 1, 1.7, 11.1), std({ color: 0x223344, metalness: 0.5, roughness: 0.12 })); gl.position.y = 5.2; pit.add(gl);
  const doors = []; for (let x = -pl / 2 + 4; x < pl / 2 - 3; x += 6.5) doors.push([new THREE.BoxGeometry(5, 2.9, 0.12), doors.length % 2 ? 0x30353c : 0x3d434b, at(x, 1.45, 5.55)]);
  pit.add(new THREE.Mesh(fuse(doors), std({ vertexColors: true, roughness: 0.6 })));
  pit.position.set(px, 0, -py); pit.rotation.y = dir; root.add(pit);
}
