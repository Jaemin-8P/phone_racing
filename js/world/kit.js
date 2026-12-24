// 맵 만들기 공통 도구: 좌표 변환, 띠·벽 모양, 텍스처, 나무·물건 뿌리기
// 물리 좌표 (x, y, 높이 z) → 화면 좌표 (x, z, -y)
import * as THREE from 'three';

export const toV3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// 부드러운 잡음(언덕·얼룩용)
export function noise2(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (h(xi, yi) * (1 - a) + h(xi + 1, yi) * a) * (1 - b) + (h(xi, yi + 1) * (1 - a) + h(xi + 1, yi + 1) * a) * b;
  };
}

// ── 텍스처(모두 코드로 그린다. 그림 파일 없음)
export function canvasTex(w, h, draw, { repeat, srgb = true, aniso = 8, mip = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return t;
}
// 알갱이 무늬
export function grain(g, w, h, base, spread, seed = 7, blotch = 0) {
  const img = g.createImageData(w, h), r = rng(seed), n = noise2(seed);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0;
    // 큰 얼룩은 가장자리에서 이어지게 접어서 읽는다
    const b = blotch ? ((n(x / w * 8, y / h * 8) * (1 - x / w) + n(x / w * 8 - 8, y / h * 8) * (x / w)) * (1 - y / h) + (n(x / w * 8, y / h * 8 - 8) * (1 - x / w) + n(x / w * 8 - 8, y / h * 8 - 8) * (x / w)) * (y / h) - 0.5) * blotch : 0;
    const k = (r() - 0.5) * spread + b;
    img.data[i * 4] = base[0] + k; img.data[i * 4 + 1] = base[1] + k; img.data[i * 4 + 2] = base[2] + k * 0.8; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
export const grainTex = (size, base, spread, repeat, seed, blotch) => canvasTex(size, size, (g, w, h) => grain(g, w, h, base, spread, seed, blotch), { repeat: repeat ? [repeat, repeat] : undefined });

// ── 길을 따라가는 띠. from·to: 중심에서 옆 거리(+ 왼쪽). 숫자 또는 i => 거리. lift: 길 높이 위로 얼마나
//    opt: { color(i, c), include(i), uv: [가로 반복 m, 세로 반복 m], zA(i), zB(i), cols } zA/zB: 양 끝 높이를 따로 줄 때
//    cols: 가로로 몇 칸으로 나눌지. 비탈진 코너에서 넓은 면이 삼각형 두 개로 꺾이면 그 위의 선이 파묻혀서, 길은 잘게 나눈다
export function strip(track, from, to, lift, opt = {}) {
  const { samples: S, N, spacing } = track;
  const F0 = typeof from === 'function' ? from : () => from, T0 = typeof to === 'function' ? to : () => to, cols = opt.cols || 1;
  let F = F0, T = T0;
  const pos = [], col = [], uv = [], idx = [], c = new THREE.Color(1, 1, 1);
  const row = (i, far) => {
    const s = S[i], a = F(i), b = T(i), za = opt.zA ? opt.zA(i) : s.z + lift, zb = opt.zB ? opt.zB(i) : s.z + lift;
    pos.push(s.x + s.nx * a, za, -(s.y + s.ny * a), s.x + s.nx * b, zb, -(s.y + s.ny * b));
    if (opt.color) { opt.color(i, c); col.push(c.r, c.g, c.b, c.r, c.g, c.b); }
    const v = far * spacing / (opt.uv ? opt.uv[1] : 4), ku = opt.uv ? opt.uv[0] : 4;
    uv.push(a / ku, v, (opt.uvLen ? a + Math.sign(b - a || 1) * Math.hypot(b - a, zb - za) : b) / ku, v);
  };
  const flip = F0(0) > T0(0);
  for (let q = 0; q < cols; q++) for (let i = 0; i < N; i++) {
    if (cols > 1 && i === 0) { F = (k) => F0(k) + (T0(k) - F0(k)) * q / cols; T = (k) => F0(k) + (T0(k) - F0(k)) * (q + 1) / cols; }
    const j = (i + 1) % N;
    if (opt.include && (!opt.include(i) || !opt.include(j))) continue;
    const k = pos.length / 3;
    row(i, i); row(j, i + 1);
    if (flip) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  return finish(pos, idx, uv, opt.color ? col : null);
}

// 띠끼리 정점을 나눠 갖지 않아서 각지게 보이는 걸 막으려고, 같은 자리 정점의 법선을 평균낸다
export function finish(pos, idx, uv, col, smoothN = true) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (smoothN) {
    const n = g.attributes.normal, map = new Map();
    for (let i = 0; i < n.count; i++) { const k = `${Math.round(pos[i * 3] * 50)},${Math.round(pos[i * 3 + 1] * 50)},${Math.round(pos[i * 3 + 2] * 50)}`; if (!map.has(k)) map.set(k, []); map.get(k).push(i); }
    for (const l of map.values()) if (l.length > 1) { let x = 0, y = 0, z = 0; for (const i of l) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); } const L = Math.hypot(x, y, z) || 1; for (const i of l) if (n.getX(i) * x + n.getY(i) * y + n.getZ(i) * z > 0.55 * L) n.setXYZ(i, x / L, y / L, z / L); }
  }
  return g;
}

// 길을 따라 세우는 단면. prof: [[바깥쪽으로 m, 높이 m], ...] 를 벽 안쪽 면(offFn)에서부터 그린다
export function rail(track, side, offFn, prof, opt = {}) {
  const { samples: S, N, spacing } = track;
  const pos = [], uv = [], idx = [], col = [], c = new THREE.Color(1, 1, 1), M = prof.length;
  const acc = [0]; for (let k = 1; k < M; k++) acc.push(acc[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (opt.include && (!opt.include(i) || !opt.include(j))) continue;
    if (opt.color) opt.color(i, c);
    for (let k = 0; k < M - 1; k++) {
      const b = pos.length / 3;
      for (const [q, far] of [[i, i], [j, i + 1]]) for (const m of [k, k + 1]) {
        const s = S[q], P = opt.prof ? opt.prof(q) : prof, o = side * (offFn(q) + P[m][0]);
        pos.push(s.x + s.nx * o, s.z + P[m][1], -(s.y + s.ny * o)); uv.push(far * spacing / (opt.uv ? opt.uv[0] : 4), acc[m] / (opt.uv ? opt.uv[1] : 1)); col.push(c.r, c.g, c.b);
      }
      if (side > 0) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); else idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  return finish(pos, idx, uv, opt.color ? col : null, false);
}

// ── 여러 모양을 색까지 합쳐 하나로: [[geometry, 색, 행렬], ...]
export function fuse(parts) {
  const pos = [], nor = [], col = [], idx = [], v = new THREE.Vector3(), c = new THREE.Color(), nm = new THREE.Matrix3();
  for (const [g, color, mat] of parts) {
    const m = mat || new THREE.Matrix4(), base = pos.length / 3, P = g.attributes.position, Q = g.attributes.normal;
    c.set(color); nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
      col.push(c.r, c.g, c.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(base + i);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); out.setIndex(idx);
  return out;
}
export const at = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

// 같은 물건 여러 개: 구역(cell m)별로 나눠서 화면 밖 구역은 안 그리게. items: [{ m: Matrix4, c: 색(선택) }]
export function scatter(root, geo, mat, items, { cell = 140, cast = true, receive = false } = {}) {
  const cells = new Map();
  for (const it of items) { const e = it.m.elements, k = `${Math.floor(e[12] / cell)},${Math.floor(e[14] / cell)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(it); }
  const c = new THREE.Color();
  for (const list of cells.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { im.setMatrixAt(i, it.m); if (it.c != null) im.setColorAt(i, c.set(it.c)); });
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    root.add(im);
  }
}

// ── 나무 모양
export function conifer(tone = 0x2f5a34, trunk = 0x54402c) {
  const p = [[new THREE.CylinderGeometry(0.16, 0.26, 3.2, 5).translate(0, 1.6, 0), trunk]];
  const g = new THREE.Color(tone);
  [[2.1, 3.6, 3.6], [1.65, 3.2, 5.7], [1.1, 2.8, 7.7]].forEach(([r, h, y], i) => p.push([new THREE.ConeGeometry(r, h, 7).rotateY(i * 0.5).translate(0, y, 0), g.clone().multiplyScalar(0.85 + i * 0.14)]));
  return fuse(p);
}
export function cedar() {                              // 키 크고 곧은 삼나무: 아래는 줄기만
  const p = [[new THREE.CylinderGeometry(0.22, 0.42, 11, 6).translate(0, 5.5, 0), 0x5d4636]];
  [[2.0, 5.2, 8.5, 0x2b4a36], [1.6, 4.8, 11.6, 0x31553d], [1.0, 4.2, 14.6, 0x3a6146]].forEach(([r, h, y, c], i) => p.push([new THREE.ConeGeometry(r, h, 7).rotateY(i * 0.7).translate(0, y, 0), c]));
  return fuse(p);
}
// lite: 멀리 있는 나무용(면 수 1/4)
export function broadleaf(seed = 1, lite = false) {    // 둥근 활엽수: 덩어리 몇 개(색은 나무마다 다르게)
  const r = rng(seed), p = [[new THREE.CylinderGeometry(0.14, 0.24, 3.2, lite ? 3 : 5).translate(0, 1.6, 0), 0x6b5640]], K = lite ? 3 : 4;
  for (let k = 0; k < K; k++) {
    const g = new THREE.IcosahedronGeometry((lite ? 1.6 : 1.3) + r() * 0.7, lite ? 0 : 1), P = g.attributes.position;
    const n = noise2(seed * 10 + k);
    if (!lite) { for (let i = 0; i < P.count; i++) { const f = 0.8 + n(P.getX(i) * 2 + 9, P.getY(i) * 2 + P.getZ(i) * 3 + 9) * 0.45; P.setXYZ(i, P.getX(i) * f, P.getY(i) * f * 0.85, P.getZ(i) * f); } g.computeVertexNormals(); }
    const a = k / (K - 1) * Math.PI * 2;
    p.push([g, new THREE.Color().setScalar(0.72 + r() * 0.28), at(k ? Math.cos(a) * 1.1 : 0, k ? 3.6 + r() * 0.9 : 4.9, k ? Math.sin(a) * 1.1 : 0)]);
  }
  return fuse(p);
}
export function coniferLite(tone = 0x2f5a34) { return fuse([[new THREE.ConeGeometry(2.0, 8.2, 5).translate(0, 5.6, 0), tone], [new THREE.CylinderGeometry(0.2, 0.25, 1.8, 3).translate(0, 0.8, 0), 0x54402c]]); }

// ── 길 옆 자리 찾기: 모든 구간의 벽 바깥쪽인지(여유 gap m) 빠르게 확인
export function clearance(track, cell = 16) {
  const { samples: S, N } = track, grid = new Map();
  for (let i = 0; i < N; i++) { const k = `${Math.floor(S[i].x / cell)},${Math.floor(S[i].y / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  // 가장 가까운 중심선 점과 그 거리(최대 max m까지만 찾음)
  const near = (x, y, max = 64) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), R = Math.ceil(max / cell);
    let best = -1, bd = max * max;
    for (let r = 0; r <= R; r++) {
      if (best >= 0 && (r - 1) * cell > Math.sqrt(bd)) break;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        const l = grid.get(`${cx + a},${cy + b}`); if (!l) continue;
        for (const i of l) { const d = (S[i].x - x) ** 2 + (S[i].y - y) ** 2; if (d < bd) { bd = d; best = i; } }
      }
    }
    return { i: best, d: Math.sqrt(bd) };
  };
  const free = (x, y, gap) => { const n = near(x, y, 70); if (n.i < 0) return true; const s = S[n.i], lat = (x - s.x) * s.nx + (y - s.y) * s.ny; return n.d > (lat > 0 ? track.wallL[n.i] : track.wallR[n.i]) + gap; };
  return { near, free };
}

// 표지판·현수막용 글자 그림
export function textTex(w, h, lines, { bg = '#fff', fg = '#111', size = 0.5, border } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = border; g.lineWidth = h * 0.06; g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => { g.font = `800 ${Math.round(h * size / lines.length)}px "Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif`; g.fillText(t, w / 2, h * (i + 0.5) / lines.length + h * 0.02, w * 0.94); });
  });
}
