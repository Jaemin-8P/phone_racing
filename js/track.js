// 트랙 만들기: 맵 데이터(js/data/maps.js) → 도로 중심선·높이·노면·벽 위치. 화면과 무관한 순수 계산이라 node에서도 쓴다.
//
// 길 모양을 적는 방법 두 가지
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

export function buildTrack(def, spacing = 2) {
  const k = def.scale || 1;
  // 거리로 적은 구간(피트 벽·관중석)도 배율만큼 늘린다
  def = { ...def };
  if (def.pitWall) def.pitWall = def.pitWall.map((d) => d * k);
  if (def.grandstand) def.grandstand = def.grandstand.map((d) => d * k);
  const pts = def.poly ? pathFromPoly(def, spacing) : pathFromPoints(def.points, k, spacing);

  // 접선·법선·곡률
  const N = pts.length;
  const samples = pts.map((p, i) => {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty);
    return { x: p[0], y: p[1], tx: tx / l, ty: ty / l, nx: -ty / l, ny: tx / l, s: i * spacing, curv: 0, z: 0, sl: 0, kv: 0 };
  });
  const cw = def.poly ? 2 : 3;
  for (let i = 0; i < N; i++) {
    const a = samples[(i - cw + N) % N], b = samples[(i + cw) % N];
    samples[i].curv = wrap(Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx)) / (2 * cw * spacing);   // 1/m, + 는 왼쪽으로 굽음
  }

  // 높이 → 경사(sl) → 위아래로 휜 정도(kv)
  const hilly = !!(def.elev || def.bumps);
  if (hilly) {
    let z = samples.map((s, i) => (def.elev ? periodic(def.elev, i / N) : 0));
    const smooth = (arr, half) => arr.map((_, i) => { let a = 0; for (let j = -half; j <= half; j++) a += arr[(i + j + N) % N]; return a / (2 * half + 1); });
    z = smooth(smooth(z, Math.round(16 / spacing)), Math.round(12 / spacing));
    for (const b of def.bumps || []) {
      const c = b.at * N, hw = b.len / 2 / spacing;
      for (let i = 0; i < N; i++) { let d = Math.abs(i - c); d = Math.min(d, N - d); if (d < hw) z[i] += b.h * 0.5 * (1 + Math.cos(Math.PI * d / hw)); }
    }
    z = smooth(z, 1);
    for (let i = 0; i < N; i++) samples[i].z = z[i];
    for (let i = 0; i < N; i++) samples[i].sl = (z[(i + 1) % N] - z[(i - 1 + N) % N]) / (2 * spacing);
    for (let i = 0; i < N; i++) samples[i].kv = (samples[(i + 1) % N].sl - samples[(i - 1 + N) % N].sl) / (2 * spacing);
  }

  const half = def.width / 2;
  const kerb = def.kerb ?? 0;
  const walls = def.wallStyle && def.wallStyle !== 'circuit' ? buildRoadside(samples, N, spacing, def, half) : buildWalls(samples, N, spacing, def, half);
  // 노면: 기본 + 구간별(낙엽·젖은 길). 경계는 살짝 흩어지게 하지 않고 구간 그대로 쓴다.
  const road = SURF[def.surface || 'asphalt'];
  const zone = new Array(N).fill(null);
  for (const z of def.zones || []) {
    const a = Math.round(z.from * N), b = Math.round(z.to * N);
    for (let i = a; i <= b; i++) zone[((i % N) + N) % N] = z;
  }
  const outSurf = SURF[def.outside || 'grass'];

  const track = {
    ...walls,                  // wallL/wallR: 중심선에서 벽 안쪽 면까지 거리, gravelL/R, fenceL/R
    def, samples, N, length: N * spacing, spacing, half, hilly, zone,
    // 가장 가까운 중심선 점 찾기(hint 근처만 탐색해서 빠르게)
    nearest(x, y, hint = -1) {
      let best = -1, bestD = Infinity;
      const scan = (i) => {
        const s = samples[(i + N) % N];
        const d = (s.x - x) ** 2 + (s.y - y) ** 2;
        if (d < bestD) { bestD = d; best = (i + N) % N; }
      };
      if (hint >= 0) for (let k = -40; k <= 40; k++) scan(hint + k);
      if (hint < 0 || bestD > 60 * 60) for (let i = 0; i < N; i++) scan(i);
      return best;
    },
    // 앞길 dist(m)가 평균적으로 얼마나 굽는지(1/m, + 는 왼쪽). 드리프트를 이어 갈 코너인지 직선인지 구분하는 데 쓴다
    bend(i, dist) {
      const n = Math.max(1, Math.round(dist / spacing));
      let a = 0;
      for (let k = 0; k < n; k++) a += samples[(i + k) % N].curv;
      return a / n;
    },
    lateral(i, x, y) {
      const s = samples[i];
      return (x - s.x) * s.nx + (y - s.y) * s.ny;
    },
    surfaceAt(i, x, y) {
      const lat = this.lateral(i, x, y), d = Math.abs(lat);
      if (d <= half) {
        const z = zone[i];
        if (z && (!z.side || Math.sign(lat) === z.side)) return SURF[z.type];
        return road;
      }
      if (d <= half + kerb) return SURF.kerb;
      return (lat > 0 ? this.gravelL[i] : this.gravelR[i]) ? SURF.gravel : outSurf;
    },
    // 땅의 높이·기울기: 물리(중력·누르는 힘)와 화면(차 높이)이 같이 쓴다. 길 옆쪽으로는 평평하다고 본다.
    groundAt(hint, x, y, out) {
      let i = hint, s = samples[i], ds = (x - s.x) * s.tx + (y - s.y) * s.ty;
      for (let n = 0; n < 6 && Math.abs(ds) > spacing * 0.55; n++) { i = (i + (ds > 0 ? 1 : -1) + N) % N; s = samples[i]; ds = (x - s.x) * s.tx + (y - s.y) * s.ty; }
      const o = samples[(i + (ds > 0 ? 1 : -1) + N) % N], f = Math.min(1, Math.abs(ds) / spacing);
      const sl = s.sl + (o.sl - s.sl) * f;
      out.z = s.z + (s.sl + sl) / 2 * ds;
      out.kv = s.kv + (o.kv - s.kv) * f;
      out.gx = sl * s.tx; out.gy = sl * s.ty; out.tx = s.tx; out.ty = s.ty; out.sl = sl;
      return out;
    },
  };
  return track;
}

// ── 산길·도시 벽: 길 가장자리에서 일정 거리(가드레일·흙벽·건물 앞 방호벽)
//  wallGap: { L, R } 길 끝(half)에서 벽까지 거리. 안쪽 코너에서는 코너 반경보다 깊이 못 들어가게 줄인다.
function buildRoadside(samples, N, spacing, def, half) {
  const out = {};
  const g = def.wallGap || { L: 1.5, R: 1.5 };
  for (const [name, side] of [['L', 1], ['R', -1]]) {
    const raw = new Float32Array(N), sm = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const c = samples[i].curv * side;                 // + 면 이쪽이 코너 안쪽
      let off = half + g[name] + (c < -1 / 60 ? g.out ?? 0 : 0);
      if (c > 1e-4) off = Math.min(off, Math.max(half + 0.4, 1 / c - 2.5));
      raw[i] = off;
    }
    for (let i = 0; i < N; i++) { let a = 0, m = Infinity; for (let k = -4; k <= 4; k++) { const v = raw[(i + k + N) % N]; a += v; m = Math.min(m, v); } sm[i] = Math.min(a / 9, raw[i]); }
    out['wall' + name] = sm;
    out['gravel' + name] = new Array(N).fill(false);
    out['fence' + name] = new Array(N).fill(false);
  }
  return out;
}

// ── 서킷 방호벽 위치 계산
// 연석 바깥에 여유 공간(런오프)을 두고 벽을 세운다. 코너 바깥은 넓게(자갈밭), 안쪽은 좁게.
// 1) 코너 안쪽 벽은 코너 반지름보다 안쪽으로 못 들어가게 제한(벽이 꼬이지 않게)
// 2) 다른 구간 도로에 닿지 않게 제한
// 3) 앞뒤로 부드럽게 이어지게 다듬기
// 시계 반대 방향 서킷이라 진행 방향 오른쪽(R)이 항상 서킷 바깥 = 철망 펜스.
function buildWalls(samples, N, spacing, def, half) {
  const ro = def.runoff || { straight: 6, outside: 12, inside: 3 };
  const edge = half + def.kerb;
  const win = Math.round(24 / spacing);
  const near = new Float32Array(N);                 // 주변 ±24m 안에서 가장 센 곡률(부호 포함)
  for (let i = 0; i < N; i++) {
    let best = 0;
    for (let k = -win; k <= win; k++) { const c = samples[(i + k + N) % N].curv; if (Math.abs(c) > Math.abs(best)) best = c; }
    near[i] = best;
  }
  const want = (i, side) => {                       // side +1 = 왼쪽, -1 = 오른쪽
    const c = near[i];
    if (Math.abs(c) < 1 / 70) return { off: edge + ro.straight, gravel: false };
    const outside = Math.sign(c) !== side;          // 왼쪽으로 도는 코너(c>0)의 바깥은 오른쪽
    if (outside) return { off: edge + ro.outside, gravel: true };
    const r = 1 / Math.abs(samples[i].curv || 1e-6);
    return { off: Math.max(edge + 1.5, Math.min(edge + ro.inside, r * 0.6)), gravel: false };
  };
  // 다른 구간 도로까지의 여유: 벽 점이 다른 구간 중심선에서 (도로 반폭 + 연석 + 3m) 안으로 못 들어가게
  const clearOK = (i, side, off) => {
    const s = samples[i];
    const x = s.x + s.nx * side * off, y = s.y + s.ny * side * off;
    const skip = Math.round(off * 2.5 / spacing) + 4;
    for (let j = 0; j < N; j++) {
      const dj = Math.min(Math.abs(j - i), N - Math.abs(j - i));
      if (dj <= skip) continue;
      const t = samples[j];
      if ((t.x - x) ** 2 + (t.y - y) ** 2 < (edge + 3) ** 2) return false;
    }
    return true;
  };
  const out = {};
  for (const [name, side] of [['L', 1], ['R', -1]]) {
    const raw = new Float32Array(N), gravel = new Array(N);
    for (let i = 0; i < N; i++) {
      const w = want(i, side);
      let off = w.off;
      while (off > edge + 1.5 && !clearOK(i, side, off)) off -= 0.5;
      raw[i] = off; gravel[i] = w.gravel;
    }
    // 다듬기: 최솟값으로 먼저 깎고(좁은 곳 유지) 평균으로 부드럽게
    const minF = new Float32Array(N), sm = new Float32Array(N);
    for (let i = 0; i < N; i++) { let m = Infinity; for (let k = -6; k <= 6; k++) m = Math.min(m, raw[(i + k + N) % N]); minF[i] = m; }
    for (let i = 0; i < N; i++) { let a = 0; for (let k = -8; k <= 8; k++) a += minF[(i + k + N) % N]; sm[i] = Math.min(a / 17, raw[i]); }
    out['wall' + name] = sm;
    out['gravel' + name] = gravel;
    out['fence' + name] = samples.map((sm) => side < 0 || (def.pitWall && sm.s >= def.pitWall[0] && sm.s <= def.pitWall[1]));
  }
  return out;
}
