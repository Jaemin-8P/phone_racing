// 차 모델: 비율과 특징(차 높이, 바퀴 위치, 지붕 선, 펜더 폭, 날개)만 숫자로 적으면 차체를 만들어 준다.
// 실제 차를 똑같이 베낀 모양이 아니라, 특징을 살린 단순화 차체다(로고·상표 무늬 없음). 모양 숫자는 js/data/bodies.js.
// assets/cars/<차 키>.glb 가 있으면 그 3D 모델이 대신 나온다(loadCarModel).
//
// 좌표: 앞 = +X, 위 = +Y, 오른쪽 = +Z. u = 앞범퍼 0 → 뒷범퍼 1 (옆모습에서의 위치)
import * as THREE from 'three';
import { BODIES } from './data/bodies.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// [[x, y], ...] 를 넘치지 않는 부드러운 곡선으로 읽기
function curve(list) {
  const n = list.length, m = new Array(n).fill(0);
  const d = []; for (let i = 0; i < n - 1; i++) d.push((list[i + 1][1] - list[i][1]) / (list[i + 1][0] - list[i][0]));
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  return (x) => {
    if (x <= list[0][0]) return list[0][1];
    if (x >= list[n - 1][0]) return list[n - 1][1];
    let i = 0; while (x > list[i + 1][0]) i++;
    const h = list[i + 1][0] - list[i][0], t = (x - list[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * list[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * list[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

// 점 격자(rows × cols) → 매끈한 면. flip: 면의 앞뒤를 뒤집음
function gridGeo(rows, flip = false) {
  const R = rows.length, C = rows[0].length, pos = [], idx = [];
  for (const r of rows) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
    const a = i * C + j, b = a + 1, c = a + C, d = c + 1;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 재질은 차마다 한 벌
function materials(color, color2) {
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide });
  return {
    paint,
    paint2: color2 == null ? paint : new THREE.MeshPhysicalMaterial({ color: color2, roughness: 0.42, metalness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.1, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: 0x131518, roughness: 0.62, metalness: 0.2, side: THREE.DoubleSide }),
    carbon: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.58, metalness: 0.2, side: THREE.DoubleSide }),
    black: new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 0.95, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0d1418, roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.25, metalness: 0.9 }),
    head: new THREE.MeshStandardMaterial({ color: 0xf4f7ff, emissive: 0xfff4dc, emissiveIntensity: 0.55, roughness: 0.15, side: THREE.DoubleSide }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x2a2f36, roughness: 0.08, metalness: 0.5, clearcoat: 1, side: THREE.DoubleSide }),
    amber: new THREE.MeshStandardMaterial({ color: 0xc8701a, emissive: 0xff8a1e, emissiveIntensity: 0.25, roughness: 0.25, side: THREE.DoubleSide }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8d0a12, emissive: 0xff1a22, emissiveIntensity: 0.45, roughness: 0.25, side: THREE.DoubleSide }),
  };
}

const mesh = (g, m) => new THREE.Mesh(g, m);
function box(w, h, d, m, x, y, z, rz = 0, ry = 0) {
  const b = mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z); b.rotation.set(0, ry, rz);
  return b;
}
function tube(a, b, r, m, seg = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const c = mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), m);
  c.position.copy(A).addScaledVector(d, 0.5);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return c;
}

// ───────────────────────────── 지붕 있는 차 ─────────────────────────────
function buildRoadBody(p, B, M) {
  const g = new THREE.Group(), ext = new THREE.Group();   // ext: 차 안 시점에서 숨길 부분(지붕·유리)
  const L = p.length, W = p.width / 2, R = p.wheelRadius;
  const a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight;
  const xF = a + B.fo;                                    // 앞범퍼 끝
  const X = (u) => xF - u * L;
  const U = (x) => (xF - x) / L;
  const deck = curve(B.deck), roof = curve(B.roof), plan = curve(B.plan);
  const wMax = Math.max(...B.plan.map((q) => q[1]));
  const halfW = (u) => plan(u) / wMax * W;
  const y0 = B.floor ?? 0.16;
  const low = curve([[0, y0 + (B.chin ?? 0.05)], [0.05, y0], [0.93, y0 + 0.01], [1, y0 + (B.tailUp ?? 0.12)]]);
  const arch = [{ x: a, r: R + (B.archGap ?? 0.05), f: B.flareF ?? 0.02 }, { x: -b, r: R + (B.archGap ?? 0.05), f: B.flareR ?? 0.03 }];

  // 옆면 위의 점: t 0(아래) → 1(어깨선)
  const prof = curve(B.side || [[0, 0.90], [0.18, 0.965], [0.45, 1.0], [0.72, 0.985], [0.92, 0.94], [1, 0.90]]);
  const yLow = (x) => { let y = low(U(x)); for (const w of arch) { const d = Math.abs(x - w.x); if (d < w.r) y = Math.max(y, R + Math.sqrt(w.r * w.r - d * d)); } return y; };
  const zAt = (x, y) => {
    const u = U(x), lo = low(u), hi = deck(u);
    const t = clamp((y - lo) / Math.max(0.05, hi - lo), 0, 1);
    let z = halfW(u) * prof(t);
    for (const w of arch) { const d = Math.hypot(x - w.x, y - R); z += w.f * smooth(w.r + 0.24, w.r + 0.03, d) * smooth(1.05, 0.7, t); }
    return z;
  };
  const side = (x, t, s, off = 0) => { const lo = yLow(x), hi = deck(U(x)), y = lo + (hi - lo) * t; return [x, y, s * (zAt(x, y) + off)]; };

  // 세로줄 위치: 고르게 + 바퀴 자리 근처는 촘촘하게
  const xs = [];
  for (let i = 0; i <= 56; i++) xs.push(X(i / 56));
  for (const u of [0.004, 0.01, 0.018, 0.027, 0.973, 0.982, 0.99, 0.996]) xs.push(X(u));
  for (const w of arch) for (let i = 0; i <= 16; i++) xs.push(w.x + w.r * 0.9999 * Math.cos(Math.PI * i / 16));
  xs.sort((q, r) => r - q);
  const cols = xs.filter((x, i) => i === 0 || xs[i - 1] - x > 0.004);
  const T = [0, 0.08, 0.2, 0.34, 0.5, 0.66, 0.8, 0.9, 0.96, 1];
  for (const s of [1, -1]) {
    const geo = gridGeo(cols.map((x) => T.map((t) => side(x, t, s))), s > 0), P = geo.attributes.position, Q = geo.attributes.normal, e = 0.02;
    // 법선은 곡면 식에서 바로 구한다(바퀴 자리 근처의 촘촘한 격자 때문에 빛 줄무늬가 생기는 걸 막음)
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), u = U(x), lo = low(u) + e, hi = deck(u) - e, yy = clamp(y, lo, Math.max(lo, hi)), dx = (zAt(x + e, yy) - zAt(x - e, yy)) / (2 * e), dy = (zAt(x, yy + e) - zAt(x, yy - e)) / (2 * e), l = Math.hypot(dx, dy, 1);
      Q.setXYZ(i, -dx / l, -dy / l, s / l);
    }
    g.add(mesh(geo, M.paint));
  }

  // 윗면(보닛·트렁크·어깨)
  const crown = B.crown ?? 0.035, K = [-1, -0.94, -0.8, -0.55, -0.28, 0, 0.28, 0.55, 0.8, 0.94, 1];
  const top = (x, k) => { const u = U(x), y = deck(u), z = zAt(x, y); let h = crown * (1 - k * k) * smooth(0, 0.08, u) * smooth(1, 0.94, u) * (1 - smooth(B.roof[0][0] - 0.06, B.roof[0][0] + 0.01, u) * smooth(B.roof[B.roof.length - 1][0] + 0.05, B.roof[B.roof.length - 1][0] - 0.01, u)); if (B.hump && u < 0.36) h += B.hump * Math.exp(-((Math.abs(k) - 0.62) ** 2) / 0.03) * smooth(0.02, 0.12, u) * smooth(0.36, 0.26, u); return [x, y + h, k * z]; };
  const lipRow = (x, bow, dir) => K.map((k) => { const q = top(x, k); return [x + dir * bow * (1 - k * k), q[1], q[2]]; });
  // 지붕 아래(실내)를 덮는 부분은 따로: 차 안 시점에서는 숨겨서 계기판과 핸들이 보이게
  const uA = B.roof[0][0] + 0.015, uB = B.roof[B.roof.length - 1][0] - 0.015, topRows = cols.map((x) => [U(x), K.map((k) => top(x, k))]);
  g.add(mesh(gridGeo([lipRow(X(0), B.bowF ?? 0.09, 1), ...topRows.filter((q) => q[0] <= uA).map((q) => q[1]), K.map((k) => top(X(uA), k))], false), M.paint));
  g.add(mesh(gridGeo([K.map((k) => top(X(uB), k)), ...topRows.filter((q) => q[0] >= uB).map((q) => q[1]), lipRow(X(1), B.bowR ?? 0.05, -1)], false), M.paint));
  ext.add(mesh(gridGeo([K.map((k) => top(X(uA), k)), ...topRows.filter((q) => q[0] > uA && q[0] < uB).map((q) => q[1]), K.map((k) => top(X(uB), k))], false), M.paint));

  // 앞·뒤 얼굴: 가운데가 살짝 튀어나온 면
  const cap = (x, bow, dir) => (k, t, off = 0) => { const q = side(x, t, 1); return [x + dir * (bow * (1 - k * k) + off), q[1], k * q[2]]; };
  const front = cap(X(0), B.bowF ?? 0.09, 1), rear = cap(X(1), B.bowR ?? 0.05, -1);
  const Kc = [-1, -0.9, -0.7, -0.45, -0.2, 0, 0.2, 0.45, 0.7, 0.9, 1];
  g.add(mesh(gridGeo(T.map((t) => Kc.map((k) => front(k, t))), false), M.paint));
  g.add(mesh(gridGeo(T.map((t) => Kc.map((k) => rear(k, t))), true), M.paint));

  // 면 위에 붙이는 조각(전조등·흡기구·문 선 등): 몸통 곡면을 그대로 따라간다
  const patchSide = (u0, u1, t0, t1, m, off = 0.006, slant = 0) => {
    const n = Math.max(2, Math.ceil((u1 - u0) * L / 0.07));
    for (const s of [1, -1]) {
      const rows = [];
      const m2 = Math.max(4, Math.ceil((t1 - t0) / 0.05));
      for (let i = 0; i <= n; i++) { const r = []; for (let j = 0; j <= m2; j++) { const t = t0 + (t1 - t0) * j / m2; r.push(side(X(u0 + (u1 - u0) * i / n + slant * (t - t0)), t, s, off)); } rows.push(r); }
      g.add(mesh(gridGeo(rows, s > 0), m));
    }
  };
  const patchCap = (fn, k0, k1, t0, t1, m, off = 0.008, both = true, flip = false) => {
    for (const s of both ? [1, -1] : [1]) {
      const rows = [];
      for (let j = 0; j <= 4; j++) { const r = []; for (let i = 0; i <= 6; i++) r.push(fn(s * (k0 + (k1 - k0) * i / 6), t0 + (t1 - t0) * j / 4, off)); rows.push(r); }
      g.add(mesh(gridGeo(rows, flip), m));
    }
  };
  const patchTop = (u0, u1, k0, k1, m, off = 0.006, both = true) => {
    for (const s of both ? [1, -1] : [1]) {
      const rows = [];
      for (let i = 0; i <= 5; i++) { const r = []; for (let j = 0; j <= 4; j++) { const q = top(X(u0 + (u1 - u0) * i / 5), s * (k0 + (k1 - k0) * j / 4)); q[1] += off; r.push(q); } rows.push(r); }
      g.add(mesh(gridGeo(rows), m));
    }
  };
  for (const q of B.frontCap || []) patchCap(front, q[0], q[1], q[2], q[3], M[q[4]], 0.008 + (q[5] || 0), q[6] !== 1);
  for (const q of B.rearCap || []) patchCap(rear, q[0], q[1], q[2], q[3], M[q[4]], 0.008 + (q[5] || 0), q[6] !== 1);
  for (const q of B.sidePatch || []) patchSide(q[0], q[1], q[2], q[3], M[q[4]], 0.006 + (q[5] || 0), q[6] || 0);
  for (const q of B.topPatch || []) patchTop(q[0], q[1], q[2], q[3], M[q[4]], 0.006, q[5] !== 1);
  // 문 선·창틀 아래 선
  for (const u of B.doors || []) patchSide(u, u + 0.0022, 0.16, 0.97, M.black, 0.003, B.doorSlant ?? 0);
  if (B.skirt !== 0) patchSide(U(a) + (arch[0].r + 0.03) / L, U(-b) - (arch[1].r + 0.03) / L, 0, 0.10, M.dark, 0.012);

  // ── 유리와 지붕
  const c0 = B.roof[0][0], c1 = B.roof[B.roof.length - 1][0], ws = B.glassF, rs = B.glassR;   // ws: 앞유리 끝, rs: 뒷유리 시작(u)
  const cb = B.cabW ?? 0.86, ct = B.roofW ?? 0.66;
  const baseW = (u) => halfW(u) * cb * (1 - 0.10 * smooth(ws, c0, u) - (B.cabTaper ?? 0.10) * smooth(rs, c1, u));
  const topW = (u) => halfW(0.5) * ct * (1 - 0.06 * smooth(ws + 0.05, c0, u) - (B.roofTaper ?? 0.10) * smooth(rs - 0.1, c1, u));
  const yB = (u) => deck(u) + 0.004;
  const hMax = Math.max(...B.roof.map((q) => q[1]));
  const cabSec = (u, v) => {                              // v 0(어깨) → 1(지붕 모서리)
    const yb = yB(u), yt = Math.max(yb + 0.003, roof(u)), y = yb + (yt - yb) * v, f = clamp((y - yb) / Math.max(0.1, hMax - yb), 0, 1);
    return [y, baseW(u) + (topW(u) - baseW(u)) * Math.pow(f, 1.25)];
  };
  const cu = [];
  for (let i = 0; i <= 44; i++) cu.push(c0 + (c1 - c0) * i / 44);
  const inWin = (u) => (B.windows || [[ws - 0.03, rs + 0.03]]).some((q) => u >= q[0] && u <= q[1]);
  const V = [0, 0.1, 0.3, 0.55, 0.8, 0.9, 1];
  for (const s of [1, -1]) {
    const paintRows = cu.map((u) => V.map((v) => { const q = cabSec(u, v); return [X(u), q[0], s * q[1]]; }));
    ext.add(mesh(gridGeo(paintRows, s > 0), M[B.pillar || 'paint']));
    for (const q of B.windows || []) {                    // 옆 창문: 틀보다 살짝 바깥
      const n = 10, rows = [];
      for (let i = 0; i <= n; i++) {
        const u = q[0] + (q[1] - q[0]) * i / n;
        rows.push([0.07, 0.3, 0.55, 0.8, 0.9].map((v) => { const c = cabSec(u, v); return [X(u), c[0], s * (c[1] + 0.006)]; }));
      }
      ext.add(mesh(gridGeo(rows, s > 0), M.glass));
    }
  }
  const Kr = [-1, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9, 1];
  const roofPt = (u, k) => { const q = cabSec(u, 1); return [X(u), q[0] + (B.roofCrown ?? 0.03) * (1 - k * k) * smooth(c0, ws, u) * smooth(c1, rs, u), k * q[1]]; };
  const strip = (uA, uB, m, off = 0, kk = Kr) => { const n = 12, rows = []; for (let i = 0; i <= n; i++) rows.push(kk.map((k) => { const q = roofPt(uA + (uB - uA) * i / n, k); q[1] += off; return q; })); ext.add(mesh(gridGeo(rows), m)); };
  strip(c0, c1, M[B.roofMat || 'paint']);
  const glassK = [-0.93, -0.6, -0.3, 0, 0.3, 0.6, 0.93];
  strip(c0 + 0.006, ws, M.glass, 0.006, glassK);
  strip(rs, c1 - 0.008, M.glass, 0.006, glassK);
  g.add(ext);

  // ── 바닥·바퀴집
  g.add(box(L * 0.9, 0.02, W * 1.6, M.black, X(0.5), y0 + 0.02, 0));
  for (const w of arch) for (const s of [1, -1]) {
    const inner = Math.min(p.trackF, p.trackR) / 2 - 0.34;
    const roofG = new THREE.CylinderGeometry(w.r - 0.004, w.r - 0.004, W - inner, 18, 1, true, Math.PI / 2 - 0.25, Math.PI + 0.5);
    const c = mesh(roofG, M.black); c.rotation.x = Math.PI / 2; c.position.set(w.x, R, s * (inner + W) / 2 * 0.985);
    g.add(c);
    const wall = mesh(new THREE.CircleGeometry(w.r + 0.02, 18), M.black); wall.position.set(w.x, R, s * inner); g.add(wall);
  }
  // ── 날개·부품
  for (const q of B.parts || []) addPart(q, { g, ext, M, X, W, deck, halfW, L, R, xF, roof, zAt, y0, top });
  return { group: g, exterior: ext, X, deck, deckAt: (u) => deck(u), deckSlope: (u) => Math.atan2(deck(Math.max(0, u - 0.25 / L)) - deck(u), 0.25) };
}

function wingBlade(span, chord, thick, m) {               // 날개 단면: 앞이 둥글고 뒤가 얇은 판
  const s = new THREE.Shape();
  s.moveTo(chord / 2, 0); s.quadraticCurveTo(chord / 2, thick, chord * 0.15, thick); s.quadraticCurveTo(-chord * 0.2, thick * 0.9, -chord / 2, thick * 0.35);
  s.lineTo(-chord / 2, thick * 0.2); s.quadraticCurveTo(0, -thick * 0.15, chord / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 5 });
  g.translate(0, 0, -span / 2);
  return mesh(g, m);
}

function addPart(q, c) {
  const { g, M, X, W, deck, halfW } = c, m = M[q.m || 'dark'];
  if (q.type === 'wing') {                                // 기둥에 올린 뒷날개
    const x = X(q.u), y = q.y, span = q.span * W * 2, w = wingBlade(span, q.chord, 0.035, m);
    w.position.set(x, y, 0); w.rotation.z = q.tilt ?? 0.12; g.add(w);
    if (q.flap) { const f = wingBlade(span, q.chord * 0.42, 0.022, m); f.position.set(x - q.chord * 0.55, y + 0.055, 0); f.rotation.z = 0.42; g.add(f); }
    const yb = deck(q.baseU ?? q.u) + 0.02, xb = X(q.baseU ?? q.u);
    for (const s of [1, -1]) {
      if (q.plate) g.add(box(q.chord * 1.25, q.plate, 0.018, m, x - q.chord * 0.08, y - q.plate * 0.12, s * span / 2));
      const zs = s * span * (q.post ?? 0.3);
      if (q.swan) { g.add(tube([xb, yb, zs], [x + q.chord * 0.15, y + 0.16, zs], 0.018, m)); g.add(tube([x + q.chord * 0.15, y + 0.16, zs], [x, y + 0.03, zs], 0.018, m)); }
      else g.add(tube([xb, yb, zs], [x, y, zs], 0.02, m));
    }
  } else if (q.type === 'lip') {                          // 트렁크 끝 스포일러
    const n = 9, rows = [];
    for (let i = 0; i <= n; i++) { const k = -1 + 2 * i / n, z = k * halfW(q.u) * (q.span ?? 0.8), y = c.top(X(q.u), k * (q.span ?? 0.8))[1] - 0.004; rows.push([[X(q.u - 0.02), y, z], [X(q.u + 0.015), y + q.h, z], [X(q.u + 0.02), y + q.h - 0.012, z], [X(q.u + 0.012), y - 0.02, z]]); }
    g.add(mesh(gridGeo(rows, true), m));
  } else if (q.type === 'roofwing') {                     // 해치백 지붕 끝 날개
    const w = wingBlade(q.span * W * 2, q.chord, 0.05, m); w.position.set(X(q.u), q.y, 0); w.rotation.z = q.tilt ?? 0.08; c.ext.add(w);
  } else if (q.type === 'splitter') {                     // 앞 아래 얇은 판
    const n = 12, rows = [];
    for (let i = 0; i <= n; i++) { const k = -1 + 2 * i / n, z = k * W * (q.span ?? 0.92), x = X(0) + 0.09 * (1 - k * k) - 0.10 * Math.pow(Math.abs(k), 4); rows.push([[x + (q.out ?? 0.05), q.y ?? c.y0 + 0.02, z], [x - 0.35, q.y ?? c.y0 + 0.02, z]]); }
    g.add(mesh(gridGeo(rows), m));
  } else if (q.type === 'diffuser') {
    for (let i = -2; i <= 2; i++) g.add(box(0.30, 0.075, 0.012, m, X(1) + 0.17, c.y0 + 0.075, i * W * 0.26, -0.2));
    g.add(box(0.36, 0.015, W * 1.5, m, X(1) + 0.17, c.y0 + 0.10, 0, -0.28));
  } else if (q.type === 'exhaust') {
    for (const z of q.z) { const e = mesh(new THREE.CylinderGeometry(q.r ?? 0.045, q.r ?? 0.045, 0.16, 12, 1, true), M.chrome); e.rotation.z = Math.PI / 2; e.position.set(X(1) - 0.03, q.y, z); g.add(e); const i = mesh(new THREE.CircleGeometry((q.r ?? 0.045) * 0.9, 12), M.black); i.rotation.y = -Math.PI / 2; i.position.set(X(1) - 0.09, q.y, z); g.add(i); }
  } else if (q.type === 'mirror') {
    for (const s of [1, -1]) { const e = mesh(new THREE.SphereGeometry(1, 10, 8), m); e.scale.set(0.07, 0.06, 0.10); const z = halfW(q.u) * 0.97 + 0.07; e.position.set(X(q.u), q.y, s * z); c.ext.add(e); c.ext.add(tube([X(q.u) - 0.01, q.y - 0.05, s * (z - 0.12)], [X(q.u), q.y, s * z], 0.016, M.dark)); }
  } else if (q.type === 'round') {                        // 둥근 전조등
    for (const s of [1, -1]) {
      const z = halfW(q.u) * q.k, y = q.y;
      const l = mesh(new THREE.SphereGeometry(1, 18, 12), M.lens); l.scale.set(q.r * 0.75, q.r, q.r); l.position.set(X(q.u), y, s * z); g.add(l);
      const e = mesh(new THREE.TorusGeometry(q.r * 0.62, q.r * 0.1, 8, 22), M.head); e.position.set(X(q.u) + q.r * 0.62, y + q.r * 0.1, s * z); e.rotation.set(0, Math.PI / 2 - s * 0.35, 0); g.add(e);
    }
  } else if (q.type === 'scoop') {
    g.add(box(q.len, q.h, q.w, m, X(q.u), deck(q.u) + q.h * 0.3 + 0.02, 0, 0.06));
  } else if (q.type === 'box') {
    g.add(box(q.s[0], q.s[1], q.s[2], m, X(q.u), q.y, q.z || 0, q.rz || 0));
    if (q.z) g.add(box(q.s[0], q.s[1], q.s[2], m, X(q.u), q.y, -q.z, q.rz || 0));
  }
}

// ───────────────────────────── 포뮬러 ─────────────────────────────
// 단면을 이어 붙이는 몸통: [x, 가운데 높이, 반폭, 반높이, 각진 정도(2 = 타원, 클수록 네모)]
function loft(secs, m, z0 = 0, n = 20) {
  const rows = secs.map(([x, y, w, h, e = 2.6]) => {
    const r = [];
    for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); r.push([x, y + h * Math.sign(s) * Math.pow(Math.abs(s), 2 / e), z0 + w * Math.sign(c) * Math.pow(Math.abs(c), 2 / e)]); }
    return r;
  });
  return mesh(gridGeo(rows, true), m);
}

function buildFormulaBody(p, B, M) {
  const g = new THREE.Group(), ext = new THREE.Group();
  const a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight, R = p.wheelRadius;
  const nose = a + 1.02;
  // 코 → 운전석 → 엔진 덮개
  g.add(loft([[nose, 0.22, 0.06, 0.035], [nose - 0.12, 0.25, 0.10, 0.06], [a + 0.35, 0.33, 0.15, 0.11], [a - 0.1, 0.42, 0.21, 0.15], [a - 0.75, 0.47, 0.27, 0.2, 3], [0.5, 0.47, 0.32, 0.23, 3], [0.1, 0.45, 0.36, 0.25, 3], [-0.35, 0.46, 0.36, 0.28, 3]], M.paint));
  g.add(loft([[0.12, 0.66, 0.10, 0.05], [-0.15, 0.76, 0.15, 0.13], [-0.4, 0.79, 0.16, 0.16], [-0.9, 0.66, 0.15, 0.2], [-b + 0.1, 0.50, 0.11, 0.17], [-b - 0.35, 0.42, 0.07, 0.10]], M.paint));   // 흡기구와 등지느러미
  const fin = new THREE.Shape(); fin.moveTo(-0.45, 0.9); fin.lineTo(-b - 0.25, 0.62); fin.lineTo(-b - 0.25, 0.45); fin.lineTo(-0.45, 0.6);
  const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: false }); g.add(mesh(fg, M.paint2));
  const air = mesh(new THREE.CircleGeometry(0.105, 16), M.black); air.position.set(0.02, 0.77, 0); air.rotation.y = Math.PI / 2; g.add(air);
  // 옆구리(사이드포드)
  for (const s of [1, -1]) {
    const pod = loft([[0.62, 0.42, 0.10, 0.15, 5], [0.52, 0.42, 0.24, 0.17, 5], [0.1, 0.40, 0.27, 0.18, 4], [-0.5, 0.35, 0.24, 0.16, 3], [-1.05, 0.29, 0.14, 0.11], [-1.35, 0.26, 0.08, 0.07]], M.paint, s * 0.47);
    g.add(pod);
    const inl = box(0.02, 0.17, 0.30, M.black, 0.625, 0.43, s * 0.48); g.add(inl);
    g.add(box(0.5, 0.05, 0.03, M.paint2, 0.25, 0.60, s * 0.62, -0.03));
  }
  // 바닥판
  const fl = new THREE.Shape(); fl.moveTo(0.85, 0.30); fl.lineTo(0.65, 0.72); fl.lineTo(-0.9, 0.78); fl.lineTo(-b + 0.42, 0.62); fl.lineTo(-b - 0.45, 0.45); fl.lineTo(-b - 0.45, -0.45); fl.lineTo(-b + 0.42, -0.62); fl.lineTo(-0.9, -0.78); fl.lineTo(0.65, -0.72); fl.lineTo(0.85, -0.30); fl.closePath();
  const floorG = new THREE.ExtrudeGeometry(fl, { depth: 0.03, bevelEnabled: false }); floorG.rotateX(Math.PI / 2); floorG.translate(0, 0.10, 0); g.add(mesh(floorG, M.carbon));
  g.add(box(0.5, 0.02, 0.85, M.carbon, -b - 0.45, 0.2, 0, -0.35));
  // 앞날개: 여러 장 + 옆판
  const fw = p.width * 0.95;
  for (let k = 0; k < 4; k++) for (const s of [1, -1]) {
    const w = wingBlade(fw / 2 - 0.10, 0.17 - k * 0.012, 0.018, k === 0 ? M.carbon : k === 3 ? M.paint2 : M.paint);
    w.position.set(nose - 0.02 - k * 0.13, 0.11 + k * 0.042, s * (fw / 4 + 0.05)); w.rotation.z = 0.10 + k * 0.12; w.rotation.y = s * 0.10; g.add(w);
  }
  for (const s of [1, -1]) g.add(box(0.52, 0.22, 0.016, M.paint2, nose - 0.24, 0.19, s * fw / 2));
  // 뒷날개
  const rx = -b - 0.62, ry = 0.86, rs = 0.96;
  const w1 = wingBlade(rs, 0.30, 0.035, M.paint2); w1.position.set(rx, ry, 0); w1.rotation.z = B.wingTilt ?? 0.22; g.add(w1);
  const w2 = wingBlade(rs, 0.15, 0.022, M.paint2); w2.position.set(rx - 0.19, ry + 0.09, 0); w2.rotation.z = 0.55; g.add(w2);
  const w3 = wingBlade(rs * 0.92, 0.16, 0.02, M.carbon); w3.position.set(rx + 0.12, 0.44, 0); w3.rotation.z = 0.3; g.add(w3);
  for (const s of [1, -1]) { const pl = new THREE.Shape(); pl.moveTo(0.22, 0.30); pl.lineTo(0.24, 0.93); pl.quadraticCurveTo(0.2, 1.02, 0.1, 1.02); pl.lineTo(-0.26, 1.02); pl.lineTo(-0.26, 0.55); pl.quadraticCurveTo(-0.1, 0.4, 0.05, 0.30); const pg = new THREE.ExtrudeGeometry(pl, { depth: 0.015, bevelEnabled: false }); const pm = mesh(pg, M.paint); pm.position.set(rx, 0, s * rs / 2 - 0.007); g.add(pm); }
  g.add(tube([rx + 0.3, 0.45, 0], [rx + 0.02, ry, 0], 0.03, M.carbon));
  g.add(box(0.03, 0.07, 0.10, M.tail, rx - 0.12, 0.34, 0));
  // 운전석 구멍·헬멧·헤일로
  const hole = mesh(new THREE.SphereGeometry(1, 18, 10), M.black); hole.scale.set(0.42, 0.10, 0.23); hole.position.set(0.52, 0.68, 0); ext.add(hole);
  const helmet = mesh(new THREE.SphereGeometry(0.135, 18, 14), M.paint2); helmet.position.set(0.36, 0.77, 0); ext.add(helmet);
  const visor = mesh(new THREE.SphereGeometry(0.138, 18, 10, 0, Math.PI, 1.15, 0.6), M.glass); visor.position.copy(helmet.position); visor.rotation.y = Math.PI / 2; ext.add(visor);
  const halo = new THREE.CatmullRomCurve3([[0.12, 0.80, 0.20], [0.45, 0.93, 0.26], [0.75, 0.96, 0.20], [0.92, 0.95, 0], [0.75, 0.96, -0.20], [0.45, 0.93, -0.26], [0.12, 0.80, -0.20]].map((v) => new THREE.Vector3(...v)));
  ext.add(mesh(new THREE.TubeGeometry(halo, 26, 0.026, 8), M.carbon)); ext.add(tube([0.92, 0.95, 0], [1.02, 0.60, 0], 0.022, M.carbon));
  g.add(ext);
  for (const s of [1, -1]) { const mr = mesh(new THREE.SphereGeometry(1, 8, 6), M.paint2); mr.scale.set(0.05, 0.045, 0.09); mr.position.set(0.72, 0.70, s * 0.58); g.add(mr); g.add(tube([0.68, 0.62, s * 0.3], [0.72, 0.69, s * 0.55], 0.01, M.carbon)); }
  // 서스펜션 팔
  for (const [x, tr, y] of [[a, p.trackF, 0.44], [-b, p.trackR, 0.42]]) for (const s of [1, -1]) {
    const zi = x > 0 ? 0.2 : 0.14, zo = tr / 2 - 0.16;
    for (const dx of [0.28, -0.24]) { g.add(tube([x + dx, y, s * zi], [x, R + 0.12, s * zo], 0.014, M.carbon)); g.add(tube([x + dx, y - 0.16, s * zi], [x, R - 0.12, s * zo], 0.014, M.carbon)); }
  }
  return { group: g, exterior: ext };
}

// ───────────────────────────── 바퀴 ─────────────────────────────
function buildWheel(R, w, style, M) {
  const spin = new THREE.Group();
  const rr = R * (style.rim ?? 0.72), prof = [];
  for (const [r, z] of [[rr * 0.97, -0.5], [rr + 0.012, -0.5], [R * 0.955, -0.5], [R * 0.992, -0.43], [R, -0.3], [R, 0.3], [R * 0.992, 0.43], [R * 0.955, 0.5], [rr + 0.012, 0.5], [rr * 0.97, 0.5]]) prof.push(new THREE.Vector2(r, z * w));
  const tg = new THREE.LatheGeometry(prof, 32); tg.rotateX(Math.PI / 2);
  const tire = mesh(tg, M.tire);
  spin.add(tire);
  const rim = M.rim;
  const barrel = new THREE.CylinderGeometry(rr * 0.975, rr * 0.975, w * 0.96, 28, 1, true); barrel.rotateX(Math.PI / 2);
  spin.add(mesh(barrel, M.barrel));
  const disc = new THREE.CylinderGeometry(rr * 0.72, rr * 0.72, 0.03, 24); disc.rotateX(Math.PI / 2);
  spin.add(mesh(disc, M.barrel));
  if (style.tape) { const tp = new THREE.RingGeometry(R * 0.80, R * 0.835, 32); for (const s of [1, -1]) { const t = mesh(tp, M.tape); t.position.z = s * (w * 0.5 + 0.002); spin.add(t); } }
  const n = style.n ?? 5, tw = style.tw ?? 0.05;
  for (const s of [1, -1]) {
    const face = s * w * 0.40;
    const ring = new THREE.RingGeometry(rr * 0.9, rr * 0.99, 32); const rg = mesh(ring, rim); rg.position.z = face + s * 0.01; spin.add(rg);
    for (let k = 0; k < n; k++) for (const o of style.twin ? [-0.13, 0.13] : [0]) {
      const sp = mesh(new THREE.BoxGeometry(rr * 0.86, tw, 0.028), rim), t = k / n * Math.PI * 2 + o;
      sp.position.set(Math.cos(t) * rr * 0.5, Math.sin(t) * rr * 0.5, face - s * 0.012); sp.rotation.z = t; spin.add(sp);
    }
    const cap = new THREE.CylinderGeometry(rr * 0.16, rr * 0.18, 0.05, 14); cap.rotateX(Math.PI / 2); const cp = mesh(cap, rim); cp.position.z = face; spin.add(cp);
    if (style.cover) { const cv = mesh(new THREE.CircleGeometry(rr * 0.93, 28), M.cover); cv.position.z = face - s * 0.004; spin.add(cv); }
  }
  return spin;
}

// 같은 재질끼리 하나로 합치기: 그리기 명령이 150번 → 10번 안팎으로 준다(차가 여러 대일 때 중요)
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), by = new Map();
  root.traverse((o) => { if (o.isMesh) { if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(o); } });
  const out = new THREE.Group(), v = new THREE.Vector3(), nm = new THREE.Matrix3(), mt = new THREE.Matrix4();
  for (const [mat, list] of by) {
    let nv = 0, ni = 0;
    for (const o of list) { nv += o.geometry.attributes.position.count; ni += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let pv = 0, pi = 0;
    for (const o of list) {
      const g = o.geometry, P = g.attributes.position, Q = g.attributes.normal;
      mt.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(mt);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mt).toArray(pos, (pv + i) * 3);
        v.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize().toArray(nor, (pv + i) * 3);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[pi++] = g.index.getX(i) + pv; else for (let i = 0; i < P.count; i++) idx[pi++] = pv + i;
      pv += P.count; g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = mesh(g, mat); m.castShadow = true; out.add(m);
  }
  return out;
}

// ───────────────────────────── 조립 ─────────────────────────────
export function buildCar(p, key, color, color2) {
  const B = BODIES[key] || BODIES.mx5;
  const M = materials(color ?? p.color, color2 ?? p.color2);
  const car = new THREE.Group(), body = new THREE.Group(), procedural = new THREE.Group();
  car.add(body); body.add(procedural);
  const built = B.formula ? buildFormulaBody(p, B, M) : buildRoadBody(p, B, M);
  if (built.exterior.parent) built.exterior.parent.remove(built.exterior);
  const exterior = mergeByMaterial(built.exterior), shell = mergeByMaterial(built.group);
  procedural.add(shell, exterior);

  const popup = B.popup ? buildPopups(B, M, built, procedural) : null;

  // 그림자를 끈 때만 보이는 가짜 그림자: 가장자리가 흐린 원형으로, 진짜 그림자 정도로 연하게
  const sc = document.createElement('canvas'); sc.width = sc.height = 64;
  const sg = sc.getContext('2d'), grad = sg.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = grad; sg.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(p.length * 1.25, p.width * 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05;
  car.add(shadow);

  // 바퀴(돌고 꺾임)
  const a = p.wheelbase * (1 - p.frontWeight), b = p.wheelbase * p.frontWeight, st = B.wheel || {};
  const wheels = [], std = (o) => new THREE.MeshStandardMaterial(o);
  const wheelMats = {
    tire: std({ color: 0x141517, roughness: 0.92 }), rim: std({ color: st.color ?? 0xb8bcc2, metalness: 0.75, roughness: 0.32, side: THREE.DoubleSide }),
    barrel: std({ color: 0x33363b, metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide }), cover: std({ color: 0x1c1e22, metalness: 0.4, roughness: 0.45, side: THREE.DoubleSide }),
    tape: new THREE.MeshBasicMaterial({ color: st.tape ?? 0xffffff, side: THREE.DoubleSide }),
  };
  for (const [x, z, w] of [[a, -p.trackF / 2, p.tireWidth], [a, p.trackF / 2, p.tireWidth], [-b, -p.trackR / 2, p.tireWidthR ?? p.tireWidth], [-b, p.trackR / 2, p.tireWidthR ?? p.tireWidth]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, p.wheelRadius, z);
    const spin = mergeByMaterial(buildWheel(p.wheelRadius, w || 0.2, st, wheelMats));
    pivot.add(spin); car.add(pivot);
    wheels.push({ pivot, spin });
  }

  // 차 안 시점용: 계기판·앞유리 틀·핸들
  const cockpit = new THREE.Group(), eyeS = B.eye || [-0.16 * p.length, 1.12, -0.37];
  const ex = eyeS[0], ey = eyeS[1], ez = eyeS[2];
  if (!B.formula) {
    const d0 = ex + 0.54, d1 = Math.max(d0 + 0.3, built.X(B.roof[0][0] + 0.015) + 0.05);         // 계기판: 앞유리 밑(보닛 끝)까지
    cockpit.add(box(d1 - d0, 0.42, p.width * 0.84, M.dark, (d0 + d1) / 2, ey - 0.43, 0));
    cockpit.add(box(0.10, 0.06, 0.34, M.black, ex + 0.60, ey - 0.20, ez));                       // 계기판 덮개
    cockpit.add(box(1.9, 0.03, p.width * 0.9, M.black, ex + 0.1, 0.30, 0));                       // 바닥
    for (const z of [-1, 1]) cockpit.add(box(1.9, Math.max(0.3, ey - 0.62), 0.05, M.dark, ex - 0.1, 0.30 + Math.max(0.3, ey - 0.62) / 2, z * p.width * 0.43));   // 문 안쪽
    for (const z of [-p.width * 0.40, p.width * 0.40]) cockpit.add(box(0.035, 0.52, 0.04, M.dark, ex + 0.62, ey - 0.03, z, 0.6));
    cockpit.add(box(0.05, 0.05, p.width * 0.72, M.dark, ex + 0.44, ey + 0.21, 0));
  } else {
    const h2 = new THREE.CatmullRomCurve3([[ex - 0.1, ey + 0.05, 0.24], [ex + 0.3, ey + 0.13, 0.24], [ex + 0.55, ey + 0.13, 0], [ex + 0.3, ey + 0.13, -0.24], [ex - 0.1, ey + 0.05, -0.24]].map((v) => new THREE.Vector3(...v)));
    cockpit.add(mesh(new THREE.TubeGeometry(h2, 24, 0.022, 8), M.carbon)); cockpit.add(tube([ex + 0.55, ey + 0.13, 0], [ex + 0.62, ey - 0.25, 0], 0.013, M.carbon));
  }
  const steering = new THREE.Group(); steering.position.set(ex + 0.44, ey - 0.27, ez); steering.rotation.y = Math.PI / 2;
  const tilt = new THREE.Group();
  const wm = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.7 });
  tilt.add(mesh(new THREE.TorusGeometry(B.formula ? 0.13 : 0.18, 0.022, 8, 26), wm)); tilt.add(mesh(new THREE.BoxGeometry(B.formula ? 0.24 : 0.34, 0.035, 0.03), wm)); tilt.add(mesh(new THREE.BoxGeometry(0.03, 0.17, 0.028), wm));
  steering.add(tilt); cockpit.add(steering);
  cockpit.visible = false;
  body.add(cockpit);

  return {
    group: car, body, wheels, cockpit, exterior, procedural, fakeShadow: shadow, steering: tilt,
    eye: new THREE.Vector3(ex, ey, ez), mats: M, popup,
    setLights(night, braking) { if (popup && popup.night !== night) { popup.night = night; popup.up = night; } M.head.emissiveIntensity = night ? 3.2 : 0.55; M.tail.emissiveIntensity = braking ? 3.6 : night ? 1.3 : 0.45; },
  };
}

// 팝업 헤드라이트: 뒤쪽 경첩을 축으로 쐐기 모양 뚜껑이 올라온다. 접으면 윗면이 보닛과 나란해진다.
// wink('l' | 'r' | 'both'): 그쪽만 한 번 접었다 펴기(내려가 있으면 올렸다 접기) = 윙크
function buildPopups(B, M, built, parent) {
  const q = B.popup, shut = -Math.atan2(q.h, q.len), y = built.deckAt(q.u) + 0.006, x = built.X(q.u);
  const pods = {};
  for (const [side, s] of [['l', -1], ['r', 1]]) {
    const pod = new THREE.Group(), z = s * q.z, w = q.w / 2, L = q.len, H = q.h;
    const quad = (a, b, c, d, m) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.computeVertexNormals(); const e = mesh(g, m); e.castShadow = true; pod.add(e); };
    quad([0, 0, -w], [0, 0, w], [L, H, w], [L, H, -w], M.paint);                                                     // 뚜껑 윗면
    for (const k of [-1, 1]) quad([0, 0, k * w], [L, H, k * w], [L, -0.03, k * w], [0, -0.02, k * w], M.paint);       // 옆면
    pod.add(box(0.012, H + 0.01, q.w - 0.01, M.black, L - 0.012, H / 2 - 0.012, 0));                                  // 앞면 테두리
    pod.add(box(0.014, H - 0.045, q.w - 0.075, M.head, L - 0.004, H / 2 + 0.002, 0));                                 // 불빛
    pod.position.set(x, y, z); pod.rotation.z = shut;
    const tilt = built.deckSlope(q.u), seam = box(L + 0.02, 0.004, q.w + 0.018, M.black, x + L / 2 + 0.002, y - 0.006 + Math.tan(tilt) * L / 2, z, tilt); parent.add(seam);      // 뚜껑 둘레의 틈
    parent.add(pod); pods[side] = { pod, k: 0, wink: 0 };
  }
  return {
    up: false, night: false, pods,
    wink(side) { for (const k of side === 'both' ? ['l', 'r'] : [side]) if (pods[k].wink <= 0) pods[k].wink = 0.42; },
    toggle() { this.up = !this.up; },
    update(dt) {
      for (const k in pods) {
        const o = pods[k]; o.wink = Math.max(0, o.wink - dt);
        const goal = (this.up ? 1 : 0) ^ (o.wink > 0.17 ? 1 : 0);                                                      // 윙크 중 앞쪽 0.25초는 반대 상태
        o.k += Math.max(-dt / 0.13, Math.min(dt / 0.13, goal - o.k));
        o.pod.rotation.z = shut * (1 - o.k) + built.deckSlope(q.u) * (1 - o.k);
      }
    },
  };
}

// 3D 모델 파일(GLB/glTF) 불러와서 차 크기에 자동으로 맞추기
// - 가로 방향 중 긴 축을 앞뒤로 돌리고, 길이를 실제 차 길이에 맞추고, 바닥에 붙인다
// - 이름에 wheel/tire/rim이 들어간 부품이 4개 이상이면 그건 숨기고 게임의 바퀴(돌고 꺾이는)를 쓴다
// - 앞뒤가 반대로 서 있으면 차량 데이터에 modelYaw: 180 을 넣는다
export async function loadCarModel(url, p, view) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene, holder = new THREE.Group();
  holder.add(model);
  const wheelParts = [];
  model.traverse((o) => {
    if (o.isMesh) {
      const names = `${o.name} ${o.parent ? o.parent.name : ''}`;
      if (/wheel|tire|tyre|rim/i.test(names) && !/steering/i.test(names)) wheelParts.push(o);
      o.castShadow = true; o.receiveShadow = true;
    }
  });
  let bx = new THREE.Box3().setFromObject(holder), size = bx.getSize(new THREE.Vector3());
  if (size.z > size.x) model.rotation.y = Math.PI / 2;
  model.rotation.y += THREE.MathUtils.degToRad(p.modelYaw || 0);
  bx = new THREE.Box3().setFromObject(holder); size = bx.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(p.length / size.x);
  bx = new THREE.Box3().setFromObject(holder);
  const c = bx.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= bx.min.y;
  view.procedural.visible = false;
  view.body.add(holder);
  view.model = holder;
  if (wheelParts.length >= 4) for (const w of wheelParts) w.visible = false;      // 게임 바퀴로 대체(돌고 꺾임)
  else for (const w of view.wheels) w.pivot.visible = false;                      // 모델 바퀴를 그대로 보여줌
  return { wheelsFound: wheelParts.length };
}
