// 트랙 만들기: 맵 데이터 → 도로 중심선·높이·노면·벽 위치. 화면과 무관한 순수 계산이라 node에서도 쓴다.
//
// 실제 맵(23차): assets/geo/*.json 에 든 실제 좌표(중심선·높이·폭)를 받아서 만든다. js/data/geo.js 가 읽어 온다.
//   닫힌 길(서킷)과 열린 길(산길·고속도로: 출발점과 도착점이 따로 있음)을 모두 지원한다.
// 연습장 맵은 숫자로 직접 적는다. 적는 방법 두 가지
//   poly:   [[x, y, R], ...] 꼭짓점과 그 코너의 반경(m). 꼭짓점 사이는 직선, 꼭짓점은 반경 R의 원으로 둥글린다.
//           코너 반경을 숫자로 정할 수 있어서 '이 코너는 몇 km/h' 를 설계할 수 있다. 새 맵은 이 방식을 쓴다.
//   points: [[x, y], ...] 지나갈 점(부드러운 곡선으로 이음). 연습 서킷이 쓰는 예전 방식.
// 높이:   poly의 네 번째 값 [x, y, R, 높이 m] 또는 elev: [[한 바퀴 중 위치 0~1, 높이 m], ...]. bumps: [{ v, off, h, len }] (고갯마루·점프대)
// 노면:   surface: 기본 노면, zones: [{ v, before, after, type }] (v번 꼭짓점 앞뒤 몇 m) 낙엽·젖은 길 같은 구간
//         위치는 꼭짓점 대신 at/from/to(0~1)로도 적을 수 있다

export const SURF = {
  asphalt: { mu: 1.0, roll: 1, name: 'asphalt' },
  concrete: { mu: 0.98, roll: 1, name: 'concrete' },
  oldroad: { mu: 0.94, roll: 1.1, name: 'oldroad' },                                       // 산길 아스팔트: 먼지가 깔려 조금 미끄러움
  leaves: { mu: 0.78, roll: 1.2, name: 'leaves', loose: 0.85 },                            // 낙엽
  wet: { mu: 0.80, roll: 1.1, name: 'wet', loose: 0.88 },                                  // 젖은 길
  cobble: { mu: 0.90, roll: 1.5, name: 'cobble', rough: 0.45 },                            // 돌길
  dirt: { mu: 0.70, roll: 2.6, name: 'dirt', soft: 1.8, loose: 0.72, rough: 0.8 },         // 흙길: 많이 미끄러뜨려야 최대 그립
  kerb: { mu: 0.9, roll: 1.5, name: 'kerb', rough: 0.3 },
  grass: { mu: 0.55, roll: 8, name: 'grass' },
  gravel: { mu: 0.85, roll: 40, name: 'gravel' },  // 자갈밭: 바퀴가 파묻혀 빨리 느려진다(핸들은 먹게 그립은 거의 유지)
  shoulder: { mu: 0.70, roll: 5, name: 'shoulder', soft: 1.4, loose: 0.8, rough: 0.5 },    // 산길 갓길 흙
  sidewalk: { mu: 0.96, roll: 1.3, name: 'sidewalk', rough: 0.3 },                         // 도시 가장자리
  runoff: { mu: 0.98, roll: 1.05, name: 'asphalt' },                                       // 서킷 바깥 포장 구역
  rain: { mu: 0.88, roll: 1.05, name: 'wet', loose: 0.96 },                                // 비 온 아스팔트
  wetgrass: { mu: 0.45, roll: 8, name: 'grass' },
  sand: { mu: 0.60, roll: 14, name: 'gravel' },                                            // 사막·모래
};

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}


// 제어점을 잇는 부드러운 곡선 → 일정 간격 점
function pathFromPoints(points, k, spacing) {
  const P = points.map(([x, y]) => [x * k, y * k]), n = P.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let j = 0; j < 40; j++) dense.push(catmull(p0, p1, p2, p3, j / 40));
  }
  return resample(dense, spacing);
}

// 점 목록을 일정 간격으로 다시 뽑기(닫힌 길)
function resample(dense, spacing) {
  const pts = [dense[0]];
  let acc = 0;
  for (let i = 1; i <= dense.length; i++) {
    const b = dense[i % dense.length];
    let start = dense[i - 1], seg = Math.hypot(b[0] - start[0], b[1] - start[1]);
    while (acc + seg >= spacing) {
      const t = (spacing - acc) / seg;
      const q = [start[0] + (b[0] - start[0]) * t, start[1] + (b[1] - start[1]) * t];
      pts.push(q);
      seg -= spacing - acc;
      start = q;
      acc = 0;
    }
    acc += seg;
  }
  if (Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) < spacing * 0.5) pts.pop();
  return pts;
}

// 꼭짓점 + 코너 반경 → 직선과 원호 → 코너 앞뒤를 살짝 풀어서(완화 곡선) → 일정 간격 점
//  start: 첫 변(0번→1번 꼭짓점) 위에서 출발선이 놓일 자리(0~1), ease: 완화 길이(m)
function pathFromPoly(def, spacing) {
  const V = def.poly, n = V.length, ds = 0.5;
  const kurv = [];                                    // 0.5m마다의 굽은 정도(1/m)
  const seg = [];
  for (let i = 0; i < n; i++) {
    const a = V[(i - 1 + n) % n], b = V[i], c = V[(i + 1) % n];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    const th = wrap(h2 - h1);
    seg.push({ th, t: b[2] * Math.tan(Math.abs(th) / 2), R: b[2], len: Math.hypot(c[0] - b[0], c[1] - b[1]), h: h2 });
  }
  const problems = [];
  for (let i = 0; i < n; i++) {                       // i번째 코너 다음에 i→i+1 변
    const s = seg[i], nx = seg[(i + 1) % n];
    const straight = s.len - s.t - nx.t;
    if (straight < -0.5) problems.push(`${i}~${(i + 1) % n}번 꼭짓점 사이가 ${(-straight).toFixed(1)}m 모자라요`);
    s.straight = Math.max(0, straight);
  }
  if (problems.length) console.warn(`[맵 ${def.name}] ` + problems.join(', '));
  const f = def.start ?? 0.4;
  const first = seg[0].straight;
  const mid = new Array(n);                           // 꼭짓점(코너 한가운데)이 길의 어디쯤인지
  const push = (len, k) => { const m = Math.round(len / ds); for (let j = 0; j < m; j++) kurv.push(k); };
  push(first * (1 - f), 0);
  for (let i = 1; i <= n; i++) {
    const s = seg[i % n];
    const m = Math.max(1, Math.round(Math.abs(s.th) * s.R / ds));
    mid[i % n] = kurv.length + m / 2;
    for (let j = 0; j < m; j++) kurv.push(s.th / (m * ds));          // 꺾이는 각이 정확히 맞게
    if (i < n) push(s.straight, 0); else push(first * f, 0);
  }
  // 완화: 앞뒤로 고르게(두 번 평균 → 핸들을 서서히 꺾는 모양)
  let k = kurv;
  const M = k.length, w = Math.max(1, Math.round((def.ease ?? 12) / 2 / ds / 2));
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float64Array(M);
    let sum = 0;
    for (let j = -w; j <= w; j++) sum += k[(j + M) % M];
    for (let i = 0; i < M; i++) { o[i] = sum / (2 * w + 1); sum += k[(i + w + 1) % M] - k[(i - w + M) % M]; }
    k = o;
  }
  // 적분해서 위치로. 끝이 처음과 살짝 어긋난 만큼은 길 전체에 나눠서 맞춘다.
  let h = seg[0].h, x = 0, y = 0;
  const pts = [];
  for (let i = 0; i < M; i++) { pts.push([x, y]); h += k[i] * ds; x += Math.cos(h) * ds; y += Math.sin(h) * ds; }
  const p0 = V[0], h0 = seg[0].h, d0 = seg[0].t + first * f;
  const ox = p0[0] + Math.cos(h0) * d0, oy = p0[1] + Math.sin(h0) * d0;
  for (let i = 0; i < M; i++) { pts[i][0] += ox - x * i / M; pts[i][1] += oy - y * i / M; }
  // 꼭짓점 기준으로 적은 높이·노면·고갯마루를 '한 바퀴 중 위치(0~1)'로 바꾼다
  const u = mid.map((m) => m / M), L = M * ds, fr = (x) => ((x % 1) + 1) % 1;
  if (V.some((v) => v[3] != null)) def.elev = V.map((v, i) => [u[i], v[3] ?? 0]).sort((a, b) => a[0] - b[0]);
  if (def.zones) def.zones = def.zones.map((z) => (z.v == null ? z : { ...z, from: u[z.v] - (z.before || 0) / L, to: u[z.v] + (z.after || 0) / L }));
  if (def.bumps) def.bumps = def.bumps.map((b) => (b.v == null ? b : { ...b, at: fr(u[b.v] + (b.off || 0) / L) }));
  if (def.marks) def.marks = def.marks.map((b) => (b.v == null ? b : { ...b, from: u[b.v] + (b.off || 0) / L, to: u[b.v] + ((b.off || 0) + (b.len || 0)) / L }));   // 터널·고가 같은 표시 구간
  def.vertexAt = u;
  return resample(pts, spacing);
}

// [위치 0~1, 값] 목록을 부드럽게 잇기(닫힌 길, 넘치지 않는 3차 곡선)
function periodic(list, u) {
  const n = list.length;
  let i = n - 1;
  for (let j = 0; j < n; j++) if (u >= list[j][0]) i = j;
  if (u < list[0][0]) i = n - 1;
  const at = (j) => { const q = Math.floor(j / n); return [list[((j % n) + n) % n][0] + q, list[((j % n) + n) % n][1]]; };
  const uu = u < list[0][0] ? u + 1 : u;
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
  const base = Math.floor(i / n);
  const x = uu - base, L = c[0] - b[0], t = L > 0 ? (x - b[0]) / L : 0;
  const s1 = (b[1] - a[1]) / (b[0] - a[0]), s2 = (c[1] - b[1]) / L, s3 = (d[1] - c[1]) / (d[0] - c[0]);
  const m1 = s1 * s2 <= 0 ? 0 : 2 * s1 * s2 / (s1 + s2), m2 = s2 * s3 <= 0 ? 0 : 2 * s2 * s3 / (s2 + s3);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * L * m1 + (-2 * t3 + 3 * t2) * c[1] + (t3 - t2) * L * m2;
}

// base64로 묶은 실제 좌표 풀기: 점마다 [dx, dy, dz(각 0.1m), 도로 반폭(0.1m)]
export function decodeGeo(g) {
  const b = atob(g.d), n = g.n, x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n), w = new Float64Array(n);
  const s8 = (i) => { const v = b.charCodeAt(i); return v > 127 ? v - 256 : v; };
  let cx = g.o[0], cy = g.o[1], cz = g.o[2];
  for (let i = 0; i < n; i++) { cx += s8(i * 4); cy += s8(i * 4 + 1); cz += s8(i * 4 + 2); x[i] = cx / 10; y[i] = cy / 10; z[i] = cz / 10; w[i] = b.charCodeAt(i * 4 + 3) / 10; }
  return { x, y, z, w, n, closed: !!g.c };
}

// 고르게 놓인 점들을 지나는 부드러운 3차 곡선(두 번 미분까지 이어짐)의 계수. closed면 처음과 끝이 이어진다
function spline(v, closed) {
  const n = v.length, m = new Float64Array(n);
  if (closed) {                                         // 주기 조건: 반복해서 푼다(대각 성분이 커서 빨리 모인다)
    const r = new Float64Array(n);
    for (let i = 0; i < n; i++) r[i] = 6 * (v[(i + 1) % n] - 2 * v[i] + v[(i - 1 + n) % n]);
    for (let it = 0; it < 40; it++) for (let i = 0; i < n; i++) m[i] = (r[i] - m[(i - 1 + n) % n] - m[(i + 1) % n]) / 4;
  } else {
    const c = new Float64Array(n), d = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) { const r = 6 * (v[i + 1] - 2 * v[i] + v[i - 1]), q = 4 - c[i - 1]; c[i] = 1 / q; d[i] = (r - d[i - 1]) / q; }
    for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
  }
  return (i, t) => { const j = closed ? (i + 1) % n : Math.min(n - 1, i + 1), u = 1 - t; return v[i] * u + v[j] * t + ((u * u * u - u) * m[i] + (t * t * t - t) * m[j]) / 6; };
}

// 실제 좌표 → 일정 간격 점 [x, y, 높이, 반폭]
function pathFromGeo(geo, spacing) {
  const { x, y, z, w, n, closed } = geo, X = spline(x, closed), Y = spline(y, closed), Z = spline(z, closed);
  const seg = closed ? n : n - 1, F = 16, P = [];
  let px = x[0], py = y[0], L = 0;
  for (let i = 0; i < seg; i++) for (let k = 0; k < F; k++) {
    const t = k / F, a = X(i, t), b = Y(i, t), j = (i + 1) % n;
    L += Math.hypot(a - px, b - py); px = a; py = b;
    P.push([a, b, Z(i, t), w[i] + (w[j] - w[i]) * t, L]);
  }
  const e = closed ? [x[0], y[0], z[0], w[0]] : [x[n - 1], y[n - 1], z[n - 1], w[n - 1]];
  L += Math.hypot(e[0] - px, e[1] - py); P.push([...e, L]);
  const N = Math.round(L / spacing), out = [];
  for (let i = 0, k = 0; i < N + (closed ? 0 : 1); i++) {
    const s = L * i / N;
    while (k < P.length - 2 && P[k + 1][4] < s) k++;
    const a = P[k], b = P[k + 1], t = Math.min(1, Math.max(0, (s - a[4]) / Math.max(1e-6, b[4] - a[4])));
    out.push([0, 1, 2, 3].map((q) => a[q] + (b[q] - a[q]) * t));
  }
  return out;
}

// 열린 길의 양 끝을 곧게 늘인다(27차): 출발 전 lead m(산길은 pre m), 도착 뒤 tail m. 길이 뚝 끊겨 보이지 않게 하는 구간이라 기록과는 상관없다
// 맵에 0~1로 적힌 자리(물, 명물)는 늘어난 길이에 맞춰 옮긴다. tailSl: 늘어난 끝의 경사
function longer(pts, def, ds) {
  const n = pts.length, k = Math.round(40 / ds), a = Math.round(((def.lead || 0) + (def.pre || 0)) / ds), b = Math.round((def.tail || 0) / ds), P = [], Q = [], dir = (p, q) => { const x = q[0] - p[0], y = q[1] - p[1], l = Math.hypot(x, y); return [x / l, y / l, (q[2] - p[2]) / l]; };
  const d0 = dir(pts[k], pts[0]), d1 = dir(pts[n - 1 - k], pts[n - 1]), ez = 120; for (let i = a; i > 0; i--) { const s = i * ds; P.push([pts[0][0] + d0[0] * s, pts[0][1] + d0[1] * s, pts[0][2] + d0[2] * ez * (1 - Math.exp(-s / ez)), pts[0][3]]); }
  const e = pts[n - 1], g = def.tailSl || 0; for (let i = 1; i <= b; i++) { const s = i * ds; Q.push([e[0] + d1[0] * s, e[1] + d1[1] * s, e[2] + (d1[2] - g) * ez * (1 - Math.exp(-s / ez)) + g * s, e[3]]); }
  const N = n + a + b, f = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : (a + u * (n - 1)) / (N - 1)); if (def.water) def.water = def.water.map(([t, s, u, v, d]) => [t, s, f(u), f(v), d]); if (def.marks) def.marks = def.marks.map(([m, u, ...r]) => [m, f(u), ...r]);
  return [...P, ...pts, ...Q];
}

// 나란히 달리는 두 구간이 겹치면 양쪽으로 조금씩 벌린다(27차: 바쿠의 바닷가 길). 벌리는 양은 길을 따라 부드럽게 이어진다
// 산길(touge)은 높이가 달라도 벌린다: 위아래 단 사이에 가드레일과 비탈이 들어갈 자리가 있어야 한다(32차)
function apart(pts, ds, open, touge) {
  const n = pts.length, C = 34, far = Math.round((touge ? 88 : 70) / ds), H = Math.round(26 / ds), { at, soft } = along(n, open), gapOf = (dz) => (dz > 26 ? -1 : touge ? 3.4 + Math.min(1.6, dz * 0.14) : dz > 4 ? 3.2 + Math.min(1.6, dz * 0.12) : 2.7), dist = (a, b) => { const d = Math.abs(a - b); return open ? d : Math.min(d, n - d); };
  const cross = [], R = 130 / ds, over = (i, j) => cross.some(([a, b]) => (dist(i, a) < R && dist(j, b) < R) || (dist(i, b) < R && dist(j, a) < R));      // 위아래로 엇갈려 지나가는 입체 교차로는 그대로 둔다
  const scan = (each, find) => {
    const g = new Map(); pts.forEach((p, i) => { const q = Math.floor(p[0] / C) * 65537 + Math.floor(p[1] / C), l = g.get(q); if (l) l.push(i); else g.set(q, [i]); });
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = Math.floor(p[0] / C), b = Math.floor(p[1] / C); let m = 0, bj = -1, bD = 0;
      for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) for (const j of g.get((a + e) * 65537 + b + f) || []) { let dj = Math.abs(j - i); if (!open) dj = Math.min(dj, n - dj); if (dj < far) continue; const q = pts[j], dz = Math.abs(q[2] - p[2]), gap = gapOf(dz); if (gap < 0) continue; const D = Math.hypot(p[0] - q[0], p[1] - q[1]) || 0.01, r = gap + p[3] + q[3] - D; if (r > m && !(dz > 3 && cross.length && over(i, j))) { m = r; bj = j; bD = D; } if (find && !touge && D < 4 && dz > 3 && !over(i, j)) cross.push([i, j]); }
      if (bj >= 0) each(i, bj, m, bD);
    }
  };
  scan(() => {}, true);
  for (let it = 0; it < 16; it++) {
    const X = new Float64Array(n), Y = new Float64Array(n); let any = false;
    scan((i, j, m, D) => { any = true; X[i] = (pts[i][0] - pts[j][0]) / D * m * 0.62; Y[i] = (pts[i][1] - pts[j][1]) / D * m * 0.62; });
    if (!any) break; const sx = soft(soft(X, H), H), sy = soft(soft(Y, H), H); for (let i = 0; i < n; i++) { pts[i][0] += sx[i]; pts[i][1] += sy[i]; }
  }
  // 그래도 모자란 곳은 그 자리만 폭을 줄인다
  for (let it = 0; it < 6; it++) {
    const cut = new Float64Array(n); let any = false; scan((i, j, m) => { if (m > 0.15) { any = true; cut[i] = Math.max(cut[i], m * 0.55); } }); if (!any) break;
    const w = Math.round(8 / ds), c2 = new Float64Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let k = -w; k <= w; k++) m = Math.max(m, cut[at(i + k)]); c2[i] = m; } const c3 = soft(c2, w); for (let i = 0; i < n; i++) pts[i][3] = Math.max(pts[i][4] * 0.8, pts[i][3] - c3[i]);
  }
}
// 길을 따라 이어진 숫자들을 다루는 도구: at 번호 맞추기, soft 앞뒤 h칸 평균
const along = (n, open) => { const at = open ? (i) => Math.min(n - 1, Math.max(0, i)) : (i) => ((i % n) + n) % n; return { at, soft: (v, h) => { const o = new Float64Array(n); let a = 0; for (let j = -h; j <= h; j++) a += v[at(j)]; for (let i = 0; i < n; i++) { o[i] = a / (2 * h + 1); a += v[at(i + h + 1)] - v[at(i - h)]; } return o; } }; };

// 폭 넓히기(32차): 앞차를 옆으로 지나갈 수 있게 모든 길을 실제보다 넓게 만든다. 얼마나인지는 data/maps.js의 ROOM
//  k 배율, lo·hi 가장 좁은·넓은 폭, more U턴에서 더 넓히는 폭, inner U턴 안쪽에 남기는 반경(m)
// U턴은 폭만 넓히면 안쪽이 접히므로, 길 자체를 바깥으로 둥글게 밀어서 반경과 폭이 같이 커지게 한다. 차가 가로로 서서 돌아 나갈 자리가 생긴다
function roomy(pts, def, ds, open) {
  const n = pts.length, { at, soft } = along(n, open), { k, lo, hi, more, inner } = def.room, touge = def.edge === 'touge', W = Math.max(1, Math.round(16 / ds)), H = Math.max(1, Math.round(13 / ds)), h2 = Math.max(1, Math.round(4 / ds)), old = new Float64Array(n);
  for (let i = 0; i < n; i++) { pts[i][4] = pts[i][3]; pts[i][3] = Math.min(Math.max(hi / 2, pts[i][3]), Math.max(lo / 2, pts[i][3] * k)); }
  for (let i = 1; i < n; i++) old[i] = old[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const bend = () => { const c = new Float64Array(n); for (let i = 0; i < n; i++) { const a = pts[at(i - h2)], b = pts[i], d = pts[at(i + h2)], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = d[0] - b[0], y2 = d[1] - b[1], l = Math.hypot(x1, y1) + Math.hypot(x2, y2); c[i] = l > 0.1 ? 2 * Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) / l : 0; } return c; };
  const c0 = soft(bend(), W), hp = Float64Array.from(c0, (v) => { const t = Math.min(1, Math.max(0, (Math.abs(v) - 0.026) / 0.030)); return t * t * (3 - 2 * t); }), wide = soft(soft(hp, H), Math.round(H * 0.7));
  let top = 0; for (const v of wide) top = Math.max(top, v); for (let i = 0; i < n; i++) pts[i][3] += more / 2 * Math.min(1, wide[i] * 1.25);
  const pull = def.room.reach ?? 7, sum = new Float64Array(n);
  for (let it = 0; it < 10; it++) {                                        // 반경이 모자란 곳을 바깥으로 조금씩
    const c = bend(), d = new Float64Array(n); let any = false;
    for (let i = 0; i < n; i++) { const R = 1 / Math.max(1e-4, Math.abs(c[i])), need = pts[i][3] + inner - R; if (need > 0.25 && Math.abs(sum[i]) < pull) { any = true; d[i] = -Math.sign(c[i]) * Math.min(need, 2.4) * 0.8; } }
    if (!any) break; const m = new Float64Array(n), w = Math.round(6 / ds); for (let i = 0; i < n; i++) { let b = 0; for (let q = -w; q <= w; q++) { const v = d[at(i + q)]; if (Math.abs(v) > Math.abs(b)) b = v; } m[i] = b; }
    const s = soft(soft(m, H), H), nx = new Float64Array(n), ny = new Float64Array(n); for (let i = 0; i < n; i++) { const a = pts[at(i - 1)], b = pts[at(i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; nx[i] = -ty / l; ny[i] = tx / l; }
    const f = (i) => (open ? Math.min(1, i * ds / 40, (n - 1 - i) * ds / 40) : 1); for (let i = 0; i < n; i++) { pts[i][0] += nx[i] * s[i] * f(i); pts[i][1] += ny[i] * s[i] * f(i); sum[i] += s[i]; }
  }
  apart(pts, ds, open, touge);
  for (let i = 0; i < n; i++) pts[i][5] = wide[i];
  // 길어진 만큼 점을 다시 고르게 놓는다. 맵에 0~1로 적힌 자리(물, 명물, 터널)는 새 길이에 맞춰 옮긴다
  const len = [0]; for (let i = 1; i <= (open ? n - 1 : n); i++) { const a = pts[i - 1], b = pts[i % n]; len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = len[len.length - 1], N = Math.round(L / ds), out = []; for (let i = 0, j = 0; i < N + (open ? 1 : 0); i++) { const s = L * i / N; while (j < len.length - 2 && len[j + 1] < s) j++; const a = pts[j], b = pts[(j + 1) % n], t = Math.min(1, Math.max(0, (s - len[j]) / Math.max(1e-6, len[j + 1] - len[j]))); out.push([0, 1, 2, 3, 4, 5].map((q) => a[q] + (b[q] - a[q]) * t)); }
  // 아주 급하게 꺾인 곳은 안쪽 가장자리가 접히지 않을 만큼만 넓힌다
  { const M = out.length, G = along(M, open), lim = new Float64Array(M), hh = Math.max(1, Math.round(4 / ds)); for (let i = 0; i < M; i++) { let r = 1e9; for (const q of [hh, 1]) { const a = out[G.at(i - q)], b = out[i], c = out[G.at(i + q)], x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1], l = Math.hypot(x1, y1) + Math.hypot(x2, y2), v = l > 0.1 ? Math.abs(2 * Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) / l) : 0; r = Math.min(r, 1 / Math.max(1e-4, v)); } lim[i] = Math.min(0, Math.max(out[i][4], r * 0.8 - 0.3) - out[i][3]); }
    const w = Math.round(6 / ds), lo2 = new Float64Array(M); for (let i = 0; i < M; i++) { let v = 0; for (let q = -w; q <= w; q++) v = Math.min(v, lim[G.at(i + q)]); lo2[i] = v; } const cut = G.soft(lo2, w); for (let i = 0; i < M; i++) out[i][3] += cut[i]; }
  const m = len.length - 1, fr = (u) => { const q = Math.floor(u), v = (u - q) * m, a = Math.min(m - 1, Math.floor(v)); return q + (len[a] + (len[a + 1] - len[a]) * (v - a)) / L; }, two = (l) => l && l.map(([a, b, ...r]) => [fr(a), fr(b), ...r]);
  if (def.water) def.water = def.water.map(([t, s, u, v, d]) => [t, s, fr(u), fr(v), d]); if (def.marks) def.marks = def.marks.map(([q, u, ...r]) => [q, fr(u), ...r]); if (def.sky) def.sky = [def.sky[0], fr(def.sky[1]), ...def.sky.slice(2)]; if (def.tunnel) def.tunnel = two(def.tunnel); if (def.bank) def.bank = two(def.bank);
  return out;
}

export function buildTrack(def, geo, spacing) {
  def = { ...def };
  const real = !!geo;
  if (geo && geo.d) geo = decodeGeo(geo);
  const long = real ? geo.n * (def.edge === 'touge' || def.edge === 'city' ? 5 : 8) : 0;
  spacing ??= long > 17000 ? 3 : long > 11000 ? 2.5 : 2;                    // 아주 긴 길은 조금 성기게
  const k = def.scale || 1;
  let pts = real ? pathFromGeo(geo, spacing) : def.poly ? pathFromPoly(def, spacing) : pathFromPoints(def.points, k, spacing);
  if (real && !geo.closed && (def.lead || def.tail || def.pre)) pts = longer(pts, def, spacing);
  const open = real && !geo.closed, half = (def.width ?? def.w ?? 12) / 2;
  if (real && def.room) pts = roomy(pts, def, spacing, open);
  const N = pts.length;
  const ix = open ? (i) => (i < 0 ? 0 : i >= N ? N - 1 : i) : (i) => ((i % N) + N) % N;      // 열린 길은 끝에서 멈추고, 닫힌 길은 돌아간다

  // 접선·법선·곡률
  const samples = pts.map((p, i) => {
    const a = pts[ix(i - 1)], b = pts[ix(i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
    return { x: p[0], y: p[1], tx: tx / l, ty: ty / l, nx: -ty / l, ny: tx / l, s: i * spacing, curv: 0, z: 0, sl: 0, kv: 0, bk: 0, hw: p[3] || half, hp: p[5] || 0 };
  });
  const cw = def.poly || real ? 2 : 3;
  for (let i = 0; i < N; i++) {
    const i0 = ix(i - cw), i1 = ix(i + cw), a = samples[i0], b = samples[i1];
    samples[i].curv = wrap(Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx)) / ((open ? i1 - i0 : 2 * cw) * spacing);   // 1/m, + 는 왼쪽으로 굽음
  }

  // 높이 → 경사(sl) → 위아래로 휜 정도(kv)
  const hilly = real || !!(def.elev || def.bumps);
  const smooth = (arr, h) => { const o = new Float64Array(N); let a = 0; for (let j = -h; j <= h; j++) a += arr[ix(j)]; for (let i = 0; i < N; i++) { o[i] = a / (2 * h + 1); a += arr[ix(i + h + 1)] - arr[ix(i - h)]; } return o; };
  if (hilly) {
    let z = real ? pts.map((p) => p[2]) : samples.map((s, i) => (def.elev ? periodic(def.elev, i / N) : 0));
    z = real ? smooth(smooth(z, Math.round((def.zs ?? 14) / spacing)), Math.round((def.zs ?? 14) * 0.7 / spacing)) : smooth(smooth(z, Math.round(16 / spacing)), Math.round(12 / spacing));
    for (const b of def.bumps || []) {
      const c = b.at * N, hw = b.len / 2 / spacing;
      for (let i = 0; i < N; i++) { let d = Math.abs(i - c); d = Math.min(d, N - d); if (d < hw) z[i] += b.h * 0.5 * (1 + Math.cos(Math.PI * d / hw)); }
    }
    z = smooth(z, 1);
    // 넓어진 U턴은 덜 가파르게(32차): 안쪽 가장자리는 도는 길이가 짧아서 같은 높이를 오르면 훨씬 가파르다. 덜어낸 높이는 앞뒤 곧은 길에 나눠 준다
    if (real && samples.some((s) => s.hp > 0.05)) {
      const cut = new Float64Array(N), free = Float64Array.from(samples, (s) => 1 - Math.min(1, s.hp * 1.2) * 0.95), B = Math.round(70 / spacing), bl = (v) => smooth(smooth(v, B), B), den = bl(free); for (let i = 0; i < N; i++) { const d = open && i === N - 1 ? 0 : z[ix(i + 1)] - z[i]; cut[i] = d * 0.45 * Math.min(1, samples[i].hp * 1.2); }
      const back = bl(Float64Array.from(cut, (v, i) => v / den[i])); let a = 0, tot = 0; const dz = new Float64Array(N); for (let i = 0; i < N; i++) { dz[i] = back[i] * free[i] - cut[i]; tot += dz[i]; } const o = new Float64Array(N); for (let i = 0; i < N; i++) { o[i] = z[i] + a - tot * i / N; a += dz[i]; } z = smooth(o, 2);
    }
    for (let i = 0; i < N; i++) samples[i].z = z[i];
    for (let i = 0; i < N; i++) samples[i].sl = (z[ix(i + 1)] - z[ix(i - 1)]) / ((open ? ix(i + 1) - ix(i - 1) : 2) * spacing);
    for (let i = 0; i < N; i++) samples[i].kv = (samples[ix(i + 1)].sl - samples[ix(i - 1)].sl) / (2 * spacing);
    // 옆으로 기운 길(뱅크): 코너 안쪽으로 기울면 더 빨리 돌 수 있다. bank: [[시작 0~1, 끝, 각도°]], 산길은 코너마다 살짝
    if (def.bank || def.edge === 'touge') {
      const bk = new Float64Array(N);
      if (def.edge === 'touge') for (let i = 0; i < N; i++) bk[i] = Math.max(-0.055, Math.min(0.055, -samples[i].curv * 1.1));
      for (const [f, t, deg] of def.bank || []) for (let i = Math.round(f * N); i <= t * N; i++) { const j = ix(i); bk[j] = -Math.sign(samples[j].curv || 1) * Math.tan(deg * Math.PI / 180); }
      const b2 = smooth(smooth(bk, Math.round(14 / spacing)), Math.round(10 / spacing));
      for (let i = 0; i < N; i++) samples[i].bk = b2[i];
    }
  }

  const walls = buildEdges(samples, N, spacing, def, ix, open);
  // 노면: 기본 + 구간별(낙엽·젖은 길). 경계는 살짝 흩어지게 하지 않고 구간 그대로 쓴다.
  const road = SURF[def.surface || 'asphalt'];
  const zone = new Array(N).fill(null);
  for (const z of def.zones || []) {
    const a = Math.round(z.from * N), b = Math.round(z.to * N);
    for (let i = a; i <= b; i++) zone[ix(i)] = z;
  }
  const outSurf = SURF[def.outside || walls.outside || 'grass'];

  const track = {
    ...walls,                  // wallL/wallR: 중심선에서 벽 안쪽 면까지 거리, kerbL/R·paveL/R·gravL/R: 길 바깥 띠의 폭, typeL/R: 벽 종류
    def, samples, N, length: (open ? N - 1 : N) * spacing, spacing, half, hilly, zone, open, ix,
    // 열린 길의 출발선·도착선 위치(샘플 번호). 닫힌 길은 0
    startI: open ? Math.min(N - 2, Math.round((24 + (def.lead || 0) + (def.pre || 0)) / spacing)) : 0, finishI: open ? Math.max(1, N - 1 - Math.round(((def.after ?? 130) + (def.tail || 0)) / spacing)) : 0,
    rain: 0,                   // 0 마름, 1 비(노면이 젖음), 0.5 약한 비
    // 가장 가까운 중심선 점 찾기(hint 근처만 탐색해서 빠르게)
    nearest(x, y, hint = -1) {
      let best = 0, bestD = Infinity;
      const scan = (j) => { const s = samples[j], d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bestD) { bestD = d; best = j; } };
      if (hint >= 0) for (let k = -40; k <= 40; k++) scan(ix(hint + k));
      if (hint < 0 || bestD > 70 * 70) for (let i = 0; i < N; i++) scan(i);
      return best;
    },
    // 앞길 dist(m)가 평균적으로 얼마나 굽는지(1/m, + 는 왼쪽). 드리프트를 이어 갈 코너인지 직선인지 구분하는 데 쓴다
    bend(i, dist) {
      const n = Math.max(1, Math.round(dist / spacing));
      let a = 0;
      for (let k = 0; k < n; k++) a += samples[ix(i + k)].curv;
      return a / n;
    },
    // 지금 가는 방향에서 앞길을 따라가려면 얼마나 휘어야 하는지(k, 1/m, + 는 왼쪽), 길 방향보다 얼마나 왼쪽으로 가고 있는지(e, rad), 양쪽 벽까지 거리. 드리프트 회전 보조가 쓴다
    follow(i, car, out) {
      const s = samples[i], v = Math.max(car.speed, 4), Ld = Math.min(24, Math.max(7, v * 0.5)), j = open ? Math.min(N - 1, i + Math.round(Ld / spacing)) : ix(i + Math.round(Ld / spacing)), q = samples[j], lat = this.lateral(i, car.x, car.y), b = this.bend(i, Ld * 1.6);
      const off = Math.sign(b) * Math.min(1.1, q.hw * 0.28) * Math.min(1, Math.abs(b) / 0.01), dx = q.x + q.nx * off - car.x, dy = q.y + q.ny * off - car.y, h = car.speed > 2 ? Math.atan2(car.vy, car.vx) : car.psi, L = Math.max(3, Math.hypot(dx, dy)), a = Math.atan2(dy, dx) - h;
      { const o2 = Math.sign(b) * Math.max(Math.abs(off), Math.min(1, Math.abs(b) / 0.02) * (q.hw - 3.2)), x2 = q.x + q.nx * o2 - car.x, y2 = q.y + q.ny * o2 - car.y; out.kIn = 2 * Math.sin(Math.atan2(y2, x2) - h) / Math.max(3, Math.hypot(x2, y2)); }      // kIn: 안쪽 라인을 탈 때(핸들을 끝까지 꺾었을 때)
      out.k = 2 * Math.sin(a) / L; out.e = Math.atan2(s.tx * Math.sin(h) - s.ty * Math.cos(h), s.tx * Math.cos(h) + s.ty * Math.sin(h)); out.roomL = this.wallL[i] - lat; out.roomR = this.wallR[i] + lat;
      // 36차: 이대로 미끄러지면 바깥 벽(또는 길 끝에서 1.5m)에 닿는지 1.5초 앞까지 그려 본다. 닿는다면 얼마나 줄여야 안 닿는지(m/s²)를 hot에 적는다. 드리프트는 A(m/s²)만큼 안쪽으로 휜다고 보고, 막 걸었을 때는 덜 휜다
      out.hot = 0; if (car.driftLatched && v > 12) {
        const g = Math.sign(car.nose || car.wantF || 0), A = 32 + 8 * Math.min(1, Math.max(0, Math.abs(car.wantF || 0) - 0.5) * 2), W = g > 0 ? this.wallR : this.wallL, body = 0.6 + car.p.length * 0.5 * Math.min(0.85, Math.abs(Math.sin(car.nose || 0)));
        if (g) for (let b = 0, was = 0; ; was = b, b += 3.5) {
          let o = -g * lat, w = -g * v * Math.sin(out.e), d = 0, over = -9; for (let t = 0.1; t < 1.55; t += 0.1) { const u = Math.max(7, v - b * t); d += u * 0.1; const m = ix(i + Math.round(d / spacing)), q = samples[m]; w += (u * u * q.curv * g - A * Math.min(1, Math.max(0.3, (car.latchAge + t) * 2))) * 0.1; w = Math.max(w, -4); o += w * 0.1; over = Math.max(over, o + body - Math.min(W[m], q.hw + 1.5)); if (over > 0) break; }
          if (over <= 0) break; out.hot = b + 3.5; if (b >= 14) break;
        }
      }
      { let L9 = 1e9, R9 = 1e9; for (let d = 0; d <= 20; d += 4) { const n = open ? Math.min(N - 1, i + Math.round(d / spacing)) : ix(i + Math.round(d / spacing)); const e = samples[n].hw + 1.5; L9 = Math.min(L9, this.wallL[n], e); R9 = Math.min(R9, this.wallR[n], e); } out.nearL = L9 - lat; out.nearR = R9 + lat; }      // 앞 20m에서 가장 좁은 곳의 벽까지(U턴 끝에서 길이 다시 좁아진다). 벽이 먼 서킷에서는 길 끝에서 1.5m까지
      return out;
    },
    lateral(i, x, y) {
      const s = samples[i];
      return (x - s.x) * s.nx + (y - s.y) * s.ny;
    },
    surfaceAt(i, x, y) {
      const lat = this.lateral(i, x, y), hw = samples[i].hw, L = lat > 0, wet = this.rain;
      let d = Math.abs(lat);
      if (d <= hw) {
        const z = zone[i];
        if (z && (!z.side || Math.sign(lat) === z.side)) return SURF[z.type];
        return wet ? (wet > 0.7 ? SURF.rain : RAIN2) : road;
      }
      d -= hw;
      const kb = L ? this.kerbL[i] : this.kerbR[i], pv = L ? this.paveL[i] : this.paveR[i];
      if (d <= kb) return SURF.kerb;
      if (d <= kb + pv) return wet ? SURF.rain : this.paveSurf || SURF.runoff;
      return (L ? this.gravL[i] : this.gravR[i]) ? SURF.gravel : wet && outSurf === SURF.grass ? SURF.wetgrass : outSurf;
    },
    // 땅의 높이·기울기: 물리(중력·누르는 힘)와 화면(차 높이)이 같이 쓴다. 길 옆쪽으로는 뱅크만큼 기울어 있다고 본다.
    groundAt(hint, x, y, out) {
      let i = hint, s = samples[i], ds = (x - s.x) * s.tx + (y - s.y) * s.ty;
      for (let n = 0; n < 6 && Math.abs(ds) > spacing * 0.55; n++) { const j = ix(i + (ds > 0 ? 1 : -1)); if (j === i) break; i = j; s = samples[i]; ds = (x - s.x) * s.tx + (y - s.y) * s.ty; }
      const o = samples[ix(i + (ds > 0 ? 1 : -1))], f = Math.min(1, Math.abs(ds) / spacing);
      const sl = s.sl + (o.sl - s.sl) * f, bk = s.bk + (o.bk - s.bk) * f;
      out.z = s.z + (s.sl + sl) / 2 * ds;
      out.kv = s.kv + (o.kv - s.kv) * f;
      out.gx = sl * s.tx; out.gy = sl * s.ty; out.tx = s.tx; out.ty = s.ty; out.sl = sl;
      if (bk) { const lat = (x - s.x) * s.nx + (y - s.y) * s.ny, lim = s.hw + 2, l = Math.max(-lim, Math.min(lim, lat)); out.z += bk * l; if (l === lat) { out.gx += bk * s.nx; out.gy += bk * s.ny; } }
      return out;
    },
  };
  return track;
}
const RAIN2 = { mu: 0.93, roll: 1.03, name: 'wet', loose: 0.98 };          // 약한 비

// ── 길 가장자리(23차): 서킷 종류마다 다른 연석·포장 런오프·자갈밭·벽
// 벽 종류: 0 없음 1 가드레일 2 콘크리트 3 콘크리트+철망 4 타이어 벽 5 산길 가드레일 6 바위·옹벽 7 산울타리 8 짚단 9 돌담 10 다리 난간 11 중앙분리대 12 도시 난간
export const GRID = 12;      // 서킷 출발 칸 사이(m). 두 줄로 엇갈려 서니까 같은 줄 앞차까지는 이것의 두 배(37차: 8m에서 넓혔다)
export const WALL = { none: 0, armco: 1, concrete: 2, fence: 3, tyres: 4, rail: 5, rock: 6, hedge: 7, bale: 8, stone: 9, bridge: 10, median: 11, city: 12 };
const EDGE = {
  gp: { kerb: 1.4, straight: 8.5, inner: 9, out: [12, 0.55, 46], pave: 0.6, grav: true, wall: WALL.armco, pit: WALL.fence, outside: 'grass' },
  classic: { kerb: 1.0, straight: 6.5, inner: 6.5, out: [8, 0.42, 30], pave: 0, grav: true, wall: WALL.armco, pit: WALL.concrete, outside: 'grass' },
  street: { kerb: 0.55, straight: 0.9, inner: 0.75, out: [1.3, 0.10, 6], pave: 1, grav: false, wall: WALL.fence, pit: WALL.fence, outside: 'sidewalk' },
  road: { kerb: 0, straight: 2.8, inner: 2.2, out: [3.0, 0.05, 6], pave: 0, grav: false, wall: WALL.hedge, pit: WALL.bale, outside: 'grass' },
  air: { kerb: 0, straight: 9, inner: 7, out: [10, 0.25, 26], pave: 1, grav: false, wall: WALL.bale, pit: WALL.bale, outside: 'concrete' },
  touge: { kerb: 0, straight: 0.95, inner: 0.95, out: [1.1, 0, 1.2], pave: 0, grav: false, wall: WALL.rail, pit: WALL.rail, outside: 'shoulder' },
  city: { kerb: 0, straight: 1.9, inner: 1.5, out: [2.0, 0.02, 3], pave: 0, grav: false, wall: WALL.city, pit: WALL.city, outside: 'sidewalk' },
  highway: { kerb: 0, straight: 2.9, inner: 2.9, out: [2.9, 0, 3], pave: 1, grav: false, wall: WALL.rail, pit: WALL.rail, outside: 'grass' },
};
function buildEdges(S, N, ds, def, ix, open) {
  const E = { ...EDGE[def.edge], ...(def.edges || {}) }, out = { outside: E.outside, edge: E };
  // 보통 경주차가 이 길을 달리는 속도(대략) → 세게 밟다가 줄여야 하는 코너일수록 바깥 여유를 넓게
  const v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = Math.min(82, Math.sqrt(19 / Math.max(1e-4, Math.abs(S[i].curv))));
  for (let q = 2 * N - 1; q >= 0; q--) { const i = q % N, j = ix(i + 1); v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * 15 * ds)); }
  for (let q = 0; q < 2 * N; q++) { const i = q % N, j = ix(i + 1); if (j !== i) v[j] = Math.min(v[j], Math.sqrt(v[i] ** 2 + 2 * Math.max(0.3, 10 * (1 - v[i] / 86)) * ds)); }
  out.flow = v;
  const W = Math.round(18 / ds), B = Math.round(220 / ds), near = new Float32Array(N), need = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let c = 0; for (let k = -W; k <= W; k++) { const q = S[ix(i + k)].curv; if (Math.abs(q) > Math.abs(c)) c = q; }
    near[i] = c;
    let m = 0; for (let k = 0; k < B; k += 4) m = Math.max(m, v[ix(i - k)]);
    need[i] = Math.max(0, (m * m - v[i] * v[i]) / 30);                       // 줄이는 데 필요한 거리(m)
  }
  // 다른 구간 도로와 겹치지 않게: 길 점들을 격자에 넣어 두고 벽 자리 근처에 남의 길이 있는지 본다(높이가 4m 넘게 다르면 다리로 본다)
  const C = 24, grid = new Map(), key = (a, b) => a * 73856093 ^ b * 19349663;
  for (let i = 0; i < N; i += 2) { const k = key(Math.floor(S[i].x / C), Math.floor(S[i].y / C)); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  // 위아래로 엇갈려 지나가는 곳(스즈카의 입체 교차): [위쪽 길 번호, 아래쪽 길 번호]
  const cross = out.cross = []; for (let i = 0; i < N; i++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(key(Math.floor(S[i].x / C) + a, Math.floor(S[i].y / C) + b)) || []) if (S[i].z - S[j].z > 3.5 && Math.hypot(S[i].x - S[j].x, S[i].y - S[j].y) < 3 && def.edge !== 'touge' && !cross.some(([p]) => Math.abs(p - i) * ds < 120)) cross.push([i, j]);
  const gapI = (a, b) => { const d = Math.abs(a - b); return open ? d : Math.min(d, N - d); }, over = (i, j) => cross.some(([a, b]) => (gapI(i, a) * ds < 90 && gapI(j, b) * ds < 90) || (gapI(i, b) * ds < 90 && gapI(j, a) * ds < 90));
  // 벽이 여기(off) 있어도 되는지. 27차: 남의 길을 덮지 않는 것만 보지 않고, 두 길의 가운데를 넘지 않게 한다. 전에는 옆 구간의 벽이나 비탈이 내 벽 안쪽으로 들어와 보였다
  const touge = def.edge === 'touge', cand = (i, R) => { const s = S[i], gx = Math.floor(s.x / C), gy = Math.floor(s.y / C), n = Math.ceil(R / C), l = []; for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const j of grid.get(key(gx + a, gy + b)) || []) if (gapI(i, j) * ds >= 24 && !over(i, j) && Math.hypot(S[j].x - s.x, S[j].y - s.y) < R + 14) l.push(j); return l; };
  const blocked = (i, side, off, gap, L) => {
    const s = S[i], x = s.x + s.nx * side * off, y = s.y + s.ny * side * off, skip = Math.round((off * 2.4 + 12) / ds);
    for (const j of L) {
      const q = S[j], dj = gapI(i, j), d = Math.hypot(q.x - x, q.y - y);
      if (touge) { if (dj > skip && Math.abs(q.z - s.z) <= 4 && d < q.hw + gap) return true; continue; }
      if (dj * ds > off * 3 + 40 || s.tx * q.tx + s.ty * q.ty < -0.17) { if (d < q.hw + gap || d - q.hw < off - s.hw + 1.3) return true; }
      else if (d < (dj > skip ? q.hw + gap : Math.min(q.hw + gap, off - 0.5))) return true;      // 32차: 조금 앞뒤의 길이라도 벽이 그 길가에 닿으면 막힌 것으로 본다
    }
    return false;
  };
  const corner = def.edge === 'gp' ? 1 / 260 : 1 / 190, slope = 0.32 * ds, slope2 = 0.8 * ds;
  // 고속도로의 갓길 없는 구간(38차): 2km마다 1km쯤 오른쪽 갓길이 사라진다. 늘 넓으면 갓길로만 달려서 아무도 안 만나고 이긴다. slim: [시작, 끝] 길을 따라 몇 m
  const slim = out.slim = []; if (def.edge === 'highway') { const end = (N - 1) * ds - (def.tail || 0) - 450; for (let k = 0; ; k++) { const a = (def.lead || 0) + 820 + k * 2050 + 240 * Math.sin(k * 2.4), b = Math.min(end, a + 960 + 180 * Math.cos(k * 1.7)); if (b - a < 400) break; slim.push([a, b]); } }
  for (const [nm, side] of [['L', 1], ['R', -1]]) {
    const off = new Float32Array(N), kb = new Float32Array(N), pv = new Float32Array(N), gr = new Uint8Array(N), ty = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const c = near[i], isC = Math.abs(c) > corner, outer = Math.sign(c) !== side;
      let o = E.straight;
      if (isC) o = outer ? Math.min(E.out[2], E.out[0] + need[i] * E.out[1] + v[i] * E.out[1] * 0.12) : E.inner;
      off[i] = o + (def.edge === 'highway' && side > 0 ? -1.9 : 0);          // 고속도로 왼쪽은 중앙분리대가 바로 옆
      if (side < 0) for (const [a, b] of slim) { const u = Math.min(1, Math.max(0, Math.min(i * ds - a, b - i * ds) / 75 + 1)); off[i] -= 2.2 * u * u * (3 - 2 * u); }
    }
    // 넓은 곳에서 좁은 곳으로 서서히(코너 탈출 쪽도 넉넉하게)
    for (let q = 1; q < 2 * N; q++) { const i = q % N; if (open && i === 0) continue; off[i] = Math.max(off[i], off[ix(i - 1)] - slope); }
    for (let q = 2 * N - 2; q >= 0; q--) { const i = q % N; if (open && i === N - 1) continue; off[i] = Math.max(off[i], off[ix(i + 1)] - slope * 1.6); }
    for (let i = 0; i < N; i++) {
      const s = S[i], k = E.kerb && Math.abs(near[i]) > (def.edge === 'street' ? 1 / 90 : 1 / 240) ? E.kerb : 0;
      kb[i] = k;
      let w = s.hw + k + off[i];
      const c = s.curv * side; if (c > 1e-4) w = Math.min(w, Math.max(s.hw + k + 0.5, 1 / c - 3.5));      // 코너 안쪽은 코너 반경보다 깊이 못 들어감
      if (off[i] > 1.2 || def.edge === 'city' || touge) { const gap = touge ? 1.2 : 2.6, w0 = s.hw + k + 0.6, L = cand(i, w * 2 + 8); if (L.length) { for (let o = w0 + 1.5; o < w; o += 1.5) if (blocked(i, side, o, gap, L)) { w = o; break; } while (w > w0 && blocked(i, side, w, gap, L)) w -= 0.75; } }      // 길 쪽에서 바깥으로 나가며 처음 막히는 곳까지(27차)
      for (const [a, b] of cross) { const da = gapI(i, a) * ds, db = gapI(i, b) * ds; if (da < 200) w = Math.min(w, s.hw + 1.9 + Math.max(0, da - 34) * 0.16); if (db < 200) w = Math.min(w, s.hw + 3.6 + Math.max(0, db - 26) * 0.16); }      // 다리 위와 다리 밑은 길을 좁게
      off[i] = w;
    }
    for (let q = 1; q < 2 * N; q++) { const i = q % N; if (open && i === 0) continue; off[i] = Math.min(off[i], off[ix(i - 1)] + slope2); }
    for (let q = 2 * N - 2; q >= 0; q--) { const i = q % N; if (open && i === N - 1) continue; off[i] = Math.min(off[i], off[ix(i + 1)] + slope2); }
    const sm = new Float32Array(N), H = Math.max(1, Math.round(5 / ds));
    for (let i = 0; i < N; i++) { let a = 0, m = Infinity; for (let k = -H; k <= H; k++) { const q = off[ix(i + k)]; a += q; m = Math.min(m, q); } sm[i] = Math.min(a / (2 * H + 1), off[i]); }
    for (let i = 0; i < N; i++) sm[i] = Math.max(sm[i], S[i].hw + kb[i] + (def.edge === 'touge' ? 0.5 : 0.45));
    // 벽 선이 꼬이면(코너 안쪽에서 뒤로 가면) 그 자리만 조금씩 안으로
    for (let n = 0; n < 40; n++) {
      let bad = 0;
      for (let i = 0; i < N; i++) {
        const j = ix(i + 1); if (j === i) continue;
        const a = S[i], b = S[j], ax = a.x + a.nx * side * sm[i], ay = a.y + a.ny * side * sm[i], bx = b.x + b.nx * side * sm[j], by = b.y + b.ny * side * sm[j];
        if ((bx - ax) * a.tx + (by - ay) * a.ty < 0.02 * ds) { bad++; for (const q of [i, j]) sm[q] = Math.max(S[q].hw + kb[q] + 0.45, sm[q] * 0.94); }
      }
      if (!bad) break;
    }
    // 바깥 띠: 포장 → 자갈
    for (let i = 0; i < N; i++) {
      const room = sm[i] - S[i].hw - kb[i], outer = Math.abs(near[i]) > corner && Math.sign(near[i]) !== side;
      pv[i] = E.pave >= 1 ? room + 1 : outer && room > 9 ? room * E.pave : def.edge === 'gp' && room > 5 ? 1.6 : 0;
      gr[i] = E.grav && outer && room > 7 ? 1 : 0;
      ty[i] = E.grav && outer && need[i] > 55 && room > 9 ? WALL.tyres : E.wall;
    }
    const taper = Math.max(1, Math.round(9 / ds)), p2 = Float32Array.from(pv); for (let i = 0; i < N; i++) { let a = 0; for (let k = -taper; k <= taper; k++) a += p2[ix(i + k)]; pv[i] = Math.min(a / (2 * taper + 1), sm[i] - S[i].hw - kb[i] + 1); }
    // 출발선 둘레(피트·관중석)는 철망 있는 벽
    if (!open) { const a = Math.round(260 / ds), b = Math.round(180 / ds); for (let k = -a; k <= b; k++) { const i = ix(k); if (Math.abs(near[i]) < corner) ty[i] = E.pit; } }
    out['wall' + nm] = sm; out['kerb' + nm] = kb; out['pave' + nm] = pv; out['grav' + nm] = gr; out['type' + nm] = ty;
  }
  if (def.edge === 'highway') out.typeL.fill(WALL.median);
  if (def.edge === 'air') out.paveSurf = SURF.concrete;
  return out;
}
