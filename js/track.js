// 서킷 데이터: 도로 중심선(제어점) + 폭. 화면과 무관한 순수 계산이라 node에서도 쓴다.
// 새 서킷 = 제어점과 폭만 바꾸면 된다.

export const CIRCUITS = {
  practice: {
    name: '연습 서킷',
    version: 4,                // 모양·크기를 바꾸면 올린다(최고 랩 기록이 따로 저장됨)
    scale: 1.6,                // 제어점 전체 크기 배율. 1 = 약 700m, 1.6 = 약 1.1km(가장 급한 코너 반경 약 30m)
    width: 15,                 // m, 도로 폭(실제 서킷은 보통 12~15m)
    kerb: 1.2,                 // m, 연석 폭
    runoff: { straight: 6, outside: 12, inside: 3 },   // m, 연석 바깥 ~ 방호벽 사이 여유(코너 바깥은 자갈밭)
    pitWall: [0, 172],         // 출발선부터 거리(배율 1 기준 m, scale만큼 늘어남): 이 구간 안쪽 벽에도 철망(피트 벽)
    grandstand: [28, 148],     // 배율 1 기준 m: 메인 직선 바깥 관중석
    // 시계 반대 방향으로 도는 평지 서킷 (배율 1 기준 단위 m). 0번 근처가 출발선.
    // 175m 메인 직선 → 1번 고속 좌코너 → S자 → 긴 좌코너 → 좌·우 연속 → 마지막 좌코너
    points: [
      [0, 0], [90, 0], [175, 0], [214, 12], [226, 46], [205, 77], [167, 82], [136, 68],
      [108, 60], [86, 78], [70, 110], [34, 125], [-4, 108], [-14, 74], [-40, 50], [-45, 18], [-30, 2], [-12, 0],
    ],
  },
};

const SURF = {
  asphalt: { mu: 1.0, roll: 1, name: 'asphalt' },
  kerb: { mu: 0.9, roll: 1.5, name: 'kerb' },
  grass: { mu: 0.55, roll: 8, name: 'grass' },
  gravel: { mu: 0.85, roll: 40, name: 'gravel' },  // 자갈밭: 바퀴가 파묻혀 빨리 느려진다(핸들은 먹게 그립은 거의 유지)
};

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export function buildTrack(def, spacing = 2) {
  const k = def.scale || 1;
  // 거리로 적은 구간(피트 벽·관중석)도 배율만큼 늘린다
  def = { ...def };
  if (def.pitWall) def.pitWall = def.pitWall.map((d) => d * k);
  if (def.grandstand) def.grandstand = def.grandstand.map((d) => d * k);
  const P = def.points.map(([x, y]) => [x * k, y * k]), n = P.length;
  // 1) 촘촘하게 뽑기
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let k = 0; k < 40; k++) dense.push(catmull(p0, p1, p2, p3, k / 40));
  }
  // 2) 일정 간격으로 다시 뽑기
  const pts = [dense[0]];
  let acc = 0;
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    let seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let start = a;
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

  // 3) 접선·법선·곡률
  const N = pts.length;
  const samples = pts.map((p, i) => {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty);
    return { x: p[0], y: p[1], tx: tx / l, ty: ty / l, nx: -ty / l, ny: tx / l, s: i * spacing, curv: 0 };
  });
  for (let i = 0; i < N; i++) {
    const a = samples[(i - 3 + N) % N], b = samples[(i + 3) % N];
    let d = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curv = d / (6 * spacing);   // 1/m, + 는 왼쪽으로 굽음
  }

  const half = def.width / 2;
  const walls = buildWalls(samples, N, spacing, def, half);
  const track = {
    ...walls,                  // wallL/wallR: 중심선에서 방호벽 안쪽 면까지 거리, gravelL/R, fenceL/R
    def, samples, N, length: N * spacing, half,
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
    lateral(i, x, y) {
      const s = samples[i];
      return (x - s.x) * s.nx + (y - s.y) * s.ny;
    },
    surfaceAt(i, x, y) {
      const lat = this.lateral(i, x, y), d = Math.abs(lat);
      if (d <= half) return SURF.asphalt;
      if (d <= half + def.kerb) return SURF.kerb;
      return (lat > 0 ? this.gravelL[i] : this.gravelR[i]) ? SURF.gravel : SURF.grass;
    },
  };
  return track;
}

// ── 방호벽 위치 계산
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
