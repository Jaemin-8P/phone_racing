// 서킷 데이터: 도로 중심선(제어점) + 폭. 화면과 무관한 순수 계산이라 node에서도 쓴다.
// 새 서킷 = 제어점과 폭만 바꾸면 된다.

export const CIRCUITS = {
  practice: {
    name: '연습 서킷',
    version: 2,                // 모양·크기를 바꾸면 올린다(최고 랩 기록이 따로 저장됨)
    scale: 0.6,                // 제어점 전체 크기 배율. 1 = 약 3.2km, 0.6 = 약 1.9km
    width: 13,                 // m, 도로 폭
    kerb: 1.4,                 // m, 연석 폭
    // 시계 반대 방향으로 도는 평지 서킷 (단위 m). 0번 근처가 출발선.
    points: [
      [0, 0], [300, 0], [600, 0], [720, 40], [760, 140], [700, 240],
      [560, 280], [420, 260], [330, 330], [360, 450], [480, 520], [600, 600],
      [560, 700], [420, 690], [250, 600], [100, 520], [-60, 420], [-150, 300],
      [-120, 180], [-160, 80], [-100, 10],
    ],
  },
};

const SURF = {
  asphalt: { mu: 1.0, roll: 1, name: 'asphalt' },
  kerb: { mu: 0.9, roll: 1.5, name: 'kerb' },
  grass: { mu: 0.55, roll: 8, name: 'grass' },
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
  const track = {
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
      const d = Math.abs(this.lateral(i, x, y));
      if (d <= half) return SURF.asphalt;
      if (d <= half + def.kerb) return SURF.kerb;
      return SURF.grass;
    },
  };
  return track;
}
