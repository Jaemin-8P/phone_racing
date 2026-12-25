// 봇 드라이버: 레이싱 라인을 찾고, 코너마다 낼 수 있는 속도를 계산해서, 사람과 똑같은 입력(핸들·악셀·브레이크)으로 달린다.
// 차 × 맵 랩타임 표(강점·추천 차)와 봇 상대에 같이 쓴다. 물리를 속이지 않는다(사람이 쓰는 보조장치만 사용).
// 아래쪽 Driver(32차)는 멀티플레이의 봇이다. 둘레의 차를 보고 피하고, 막히면 줄이고, 성격마다 다르게 달린다
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { brakeTest, cornerTest, launch, GRIP_ASSIST } from './physics/measure.js';
import { CARS, applyTire } from './data/cars.js';
import { makeAssists } from './assists.js';

const G = 9.81;
const FLAT = { mu: 1, roll: 1, name: 'asphalt' };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// 덜 꺾이는 길 찾기: 큰 간격으로 먼저 잡고 점점 촘촘하게 편다. mix: 짧은 길 쪽으로 당기는 정도. want: { w(당기는 세기), y(가고 싶은 옆 자리) }가 있으면 그쪽으로 끌린다
function smooth(track, off, lim, mix, rounds, want) {
  const { samples: S, N, ix, open } = track, px = new Float64Array(N), py = new Float64Array(N), put = (i) => { px[i] = S[i].x + S[i].nx * off[i]; py[i] = S[i].y + S[i].ny * off[i]; }; for (let i = 0; i < N; i++) put(i);
  for (const st of [16, 8, 4, 2, 1]) for (let it = rounds(st); it > 0; it--) for (let i = open ? 2 : 0; i < (open ? N - 2 : N); i++) {
    const a = ix(i - 2 * st), b = ix(i - st), c = ix(i + st), d = ix(i + 2 * st);
    // 꺾임(2차 차이)을 가장 고르게 하는 위치 + 살짝 짧은 길 쪽으로
    const mx = (-px[a] + 4 * px[b] + 4 * px[c] - px[d]) / 6 * (1 - mix) + (px[b] + px[c]) / 2 * mix, my = (-py[a] + 4 * py[b] + 4 * py[c] - py[d]) / 6 * (1 - mix) + (py[b] + py[c]) / 2 * mix;
    let o = (mx - S[i].x) * S[i].nx + (my - S[i].y) * S[i].ny; if (want && want.w[i] > 0) { const k = want.w[i] * st ** 4; o += (want.y[i] - o) * k / (1 + k); }
    off[i] += (clamp(o, -lim[i], lim[i]) - off[i]) * 0.6; put(i);
  }
  const len = new Float64Array(N), k = new Float64Array(N), h = new Float64Array(N);
  for (let i = 0; i < N; i++) { const j = ix(i + 1); len[i] = Math.max(0.05, Math.hypot(px[j] - px[i], py[j] - py[i])); }
  for (let i = 0; i < N; i++) { const a = ix(i - 1), b = ix(i + 1); h[i] = Math.atan2(py[b] - py[a], px[b] - px[a]); }
  for (let i = 0; i < N; i++) { const a = ix(i - 2), b = ix(i + 2); k[i] = wrap(h[b] - h[a]) / (len[a] + len[ix(i - 1)] + len[i] + len[ix(i + 1)]); }
  return { x: px, y: py, off, len, k, h };
}
const room = (track, w, margin) => Float64Array.from(track.samples, (s) => Math.max(0.3, s.hw - w / 2 - margin));
// 코너 표(33차): 같은 쪽으로 굽은 구간마다 { a 시작, b 끝(표본 번호), g 방향(+ 왼쪽), ang 꺾이는 각(rad), d0·d1 앞뒤 코너까지 거리(m) }
export function corners(track) {
  if (track.corners) return track.corners; const S = track.samples, N = track.N, sp = track.spacing, L = [], K = 1 / 150; let i = 0;
  while (i < N) { const k = S[i].curv; if (Math.abs(k) < K) { i++; continue; } const g = Math.sign(k); let j = i, last = i, a = 0; while (j < N + (track.open ? 0 : 40) && (j - last) * sp < 14) { const q = S[track.ix(j)].curv * g; if (q > K) last = j; else if (q < -K) break; a += Math.max(0, q) * sp; j++; } if (a > 0.3) L.push({ a: i, b: last, g, ang: a }); i = last + 1; }
  if (!track.open) while (L.length > 1 && L[L.length - 1].b >= N && L[0].a <= L[L.length - 1].b - N) L.shift();
  L.forEach((c, n) => { const p = L[n - 1] || (track.open ? null : L[L.length - 1]), q = L[n + 1] || (track.open ? null : L[0]), gap = (u, v) => { let d = (v - u) * sp; if (!track.open && d < 0) d += N * sp; return Math.max(0, d); }; c.n = n; c.d0 = p ? gap(p.b, c.a) : 300; c.d1 = q ? gap(c.b, q.a) : 300; });
  return (track.corners = L);
}
// 코너를 도는 모양(33차): [들어갈 때, 꼭짓점, 나올 때 옆 자리(안쪽 +1 ~ 바깥쪽 −1), 꼭짓점이 코너의 어디쯤인지]
const SHAPE = { std: [-0.95, 0.95, -0.95, 0.5], late: [-0.98, 0.95, -0.2, 0.72], inout: [0.75, 0.95, -0.98, 0.3], inside: [0.72, 0.92, 0.55, 0.5], outside: [-0.95, -0.5, -0.95, 0.5] };
// base 라인을 그 모양으로 당긴다. kind: 모양 이름 또는 코너마다 고르는 함수, hard: 얼마나 세게(0.01 빠르기 위주, 0.05 모양이 눈에 띄게)
export function shapeLine(track, base, kind, hard = 0.05, width = 1.9, margin = 0.7) {
  const S = track.samples, N = track.N, sp = track.spacing, lim = room(track, width, margin), w = new Float64Array(N), y = new Float64Array(N);
  for (const c of corners(track)) {
    const q = SHAPE[typeof kind === 'function' ? kind(c) : kind], n = Math.max(1, c.b - c.a), P = clamp(c.d0 * 0.3, 2, 30) / sp, Q = clamp(c.d1 * 0.3, 2, 30) / sp, big = clamp(c.ang / 0.7, 0.35, 1);
    const pull = (from, to, ramp, u, k) => { for (let j = Math.floor(from - ramp); j <= to + ramp; j++) { if (track.open && (j < 2 || j > N - 3)) continue; const f = j < from ? 1 - (from - j) / ramp : j > to ? 1 - (j - to) / ramp : 1; if (f <= 0) continue; const i = track.ix(j); w[i] += k * f; y[i] += k * f * u * c.g * lim[i]; } };
    pull(c.a - P, c.a - P * 0.1, Math.max(2, P * 0.5), q[0], clamp(c.d0 / 25, 0.15, 1) * big); pull(c.a + n * (q[3] - 0.05), c.a + n * (q[3] + 0.05), Math.max(2, n * 0.12), q[1], 1.2 * big); pull(c.b + Q * 0.1, c.b + Q, Math.max(2, Q * 0.5), q[2], clamp(c.d1 / 25, 0.15, 1) * big);
  }
  // 빠른 곳에서는 길게, 느린 곳에서는 짧게 휘어야 하므로 그 자리의 빠르기를 어림한다
  const v = Float64Array.from(base.k, (k) => Math.min(60, Math.sqrt(15 / Math.max(1e-4, Math.abs(k))))); for (let p = 0; p < 2; p++) { for (let q = N * 2 - 1; q > 0; q--) { const i = q % N, j = track.ix(i + 1); if (j !== i) v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 22 * base.len[i])); } for (let q = 0; q < N * 2; q++) { const i = q % N, j = track.ix(i + 1); if (j !== i) v[j] = Math.min(v[j], Math.sqrt(v[i] ** 2 + 12 * base.len[i])); } }
  for (let i = 0; i < N; i++) if (w[i] > 0) { y[i] /= w[i]; w[i] *= hard * (2 * Math.PI * sp / clamp(v[i] * 1.6, 26, 120)) ** 4; }
  return smooth(track, Float64Array.from(base.off), lim, 0.04, () => (N > 6000 ? 50 : 100), { w, y });
}
// 레코드 라인: 코너 바깥 → 안쪽 → 바깥. off[i] = 중심선에서의 옆 거리. 33차: 길을 넓힌 뒤로 안쪽에만 붙던 것을 고쳐서 6~11% 빨라졌다
export function racingLine(track, carWidth = 1.8, margin = 0.7) {
  const N = track.N, base = smooth(track, new Float64Array(N), room(track, carWidth, margin), 0.02, (st) => (N > 6000 ? (st >= 4 ? 90 : 60) : st >= 4 ? 180 : 120)); return shapeLine(track, base, 'std', 0.01, carWidth, margin);
}
// 스타일마다 다른 라인. 맵마다 한 번씩만 만들어 여럿이 나눠 쓴다
export const styleLine = (track, base, kind) => { const M = (track.styles ||= {}); return (M[kind] ||= shapeLine(track, base, kind)); };

// 차의 한계(속도별 최대 횡G·가속·제동)를 재서 표로
export function envelope(p) {
  const V = [30, 50, 70, 90, 120, 150, 190, 230, 280];
  const lat = V.map((v) => cornerTest(p, v).g * G);
  const acc = [];                                                             // 속도별 가속도
  { const car = launch(p); let pv = 0, i = 0; const step = 10 / 3.6;
    let next = step, tPrev = 0;
    for (; i < 60000; i++) { car.step(0.001, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, GRIP_ASSIST, () => FLAT); if (car.forward >= next) { acc.push((car.forward - pv) / (i * 0.001 - tPrev + 1e-6)); pv = car.forward; tPrev = i * 0.001; next += step; } }
  }
  const brk = [60, 120, 200].map((v) => { const v0 = v / 3.6; return v0 * v0 / 2 / Math.max(1, brakeTest(p, v)); });
  const pick = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[ys.length - 1]; };
  return {
    lat: (v) => pick(V, lat, v * 3.6),
    acc: (v) => { const i = v * 3.6 / 10; const a = Math.floor(i); if (a >= acc.length) return 0.02; const y0 = acc[a], y1 = acc[a + 1] ?? 0.02; return y0 + (y1 - y0) * (i - a); },
    brk: (v) => pick([60, 120, 200], brk, v * 3.6),
  };
}

// 라인을 따라 각 지점에서 낼 수 있는 최고 속도. use: 한계의 몇 %까지 쓸지(1 = 전부)
export function speedPlan(track, line, env, p, use = 0.95) {
  const { samples: S, N, ix, open } = track;
  const v = new Float64Array(N), mu = new Float64Array(N), nf = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const sf = track.surfaceAt(i, line.x[i], line.y[i]);
    mu[i] = sf.mu * (sf.mu < 0.85 ? p.slick ?? 1 : 1) * (sf.rough ? 1 - sf.rough * clamp((0.13 - (p.clearance ?? 0.13)) / 0.06, 0, 1) * 0.35 : 1);
  }
  const latAt = (i, vv) => (env.lat(vv) * mu[i] * use + G * Math.max(0, -S[i].bk * Math.sign(line.k[i])) * 0.9) * Math.max(0.35, 1 + S[i].kv * vv * vv / G);      // 안쪽으로 기운 길(뱅크)은 그만큼 더 버틴다
  for (let i = 0; i < N; i++) {
    const k = Math.max(1e-5, Math.abs(line.k[i]));
    let x = 30;
    for (let n = 0; n < 12; n++) x = Math.min(110, Math.sqrt(latAt(i, x) / k));
    v[i] = x;
  }
  let top = null;                                                             // 코너와 브레이크만 따진 최고 속도(엔진 힘이 모자란 것은 빼고). 앞차 뒤에서 더 빨라졌을 때 쓴다
  for (let pass = 0; pass < 2; pass++) {
    for (let q = N * 2 - 1; q >= 0; q--) {                                    // 뒤에서부터: 다음 코너 전에 줄일 수 있는 만큼
      const i = q % N, j = ix(i + 1), vj = v[j];
      if (j === i) continue;
      const used = Math.min(1, vj * vj * Math.abs(line.k[i]) / latAt(i, vj));
      const b = (env.brk(vj) * mu[i] * use * Math.max(0.35, 1 + S[i].kv * vj * vj / G)) * Math.sqrt(Math.max(0.05, 1 - used * used)) + G * S[i].sl;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * Math.max(0.5, b) * line.len[i]));
    }
    top ||= Float64Array.from(v);
    for (let q = 0; q < N * 2; q++) {                                         // 앞에서부터: 가속할 수 있는 만큼
      const i = q % N, j = ix(i + 1), vi = v[i];
      if (j === i) continue;
      if (open && i === 0) v[0] = Math.min(v[0], 4);
      const used = Math.min(1, vi * vi * Math.abs(line.k[i]) / latAt(i, vi));
      const tr = Math.min(env.acc(vi), env.lat(vi) * mu[i] * (p.driven === 'all' ? 1 : 0.62) * Math.sqrt(Math.max(0.05, 1 - used * used)));
      v[j] = Math.min(v[j], Math.sqrt(vi * vi + 2 * Math.max(0.05, tr - G * S[i].sl) * line.len[i]));
    }
  }
  let T = 0;
  for (let i = open ? track.startI : 0; i < (open ? track.finishI : N); i++) T += line.len[i] / v[i];
  return { v, top, time: T };
}

export class Bot {
  constructor(track, p, { use = 0.94, line, env, plan } = {}) {
    this.track = track; this.p = p;
    this.line = line || racingLine(track, p.width);
    this.env = env || envelope(p);
    this.use = use; if (plan) this.plan = plan; else this.setPace(use);
    this.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.i = 0; this.way = null; this.push = 1; this.over = 1; this.cap = Infinity;                            // cap: 이보다 빨리 달리지 않는다(앞이 막혔을 때, m/s)
  }
  setPace(use) { this.use = use; this.plan = speedPlan(this.track, this.line, this.env, this.p, use); }
  // 매 프레임(약 1/60초) 호출 → 사람 입력과 같은 모양의 { throttle, brake, steer, handbrake }
  drive(car, dt) {
    const { track, line, inp, p } = this, N = track.N;
    let best = this.i, bd = Infinity;
    for (let n = -4; n <= 30; n++) { const j = track.ix(this.i + n), d = (line.x[j] - car.x) ** 2 + (line.y[j] - car.y) ** 2; if (d < bd) { bd = d; best = j; } }
    if (bd > 900) { best = track.nearest(car.x, car.y); }
    this.i = best;
    const v = Math.max(car.speed, 2);
    // 앞 어딘가의 라인 위 한 점을 보고 가는 방식(+ 지금 라인에서 벗어난 만큼 보정)
    const look = clamp(v * 0.34, 4.5, 26);
    let j = best, acc = 0;
    while (acc < look) { acc += Math.max(0.5, line.len[j]); j = track.ix(j + 1); if (track.open && j >= N - 1) break; }
    const S = track.samples[j], y = this.way ? this.way(j) : line.off[j];       // way: 둘레 차를 피하는 운전자(Driver)가 정해 준 옆 자리
    const tx = S.x + S.nx * y - car.x, ty = S.y + S.ny * y - car.y, L = Math.hypot(tx, ty);
    const dir = car.speed > 4 ? Math.atan2(car.vy, car.vx) : car.psi;
    const kReq = 2 * Math.sin(wrap(Math.atan2(ty, tx) - dir)) / L;
    const rWant = v * kReq;                                                   // 이 길을 따라가려면 필요한 회전 속도
    const wb = p.wheelbase, us = 0.0026;
    const delta = wb * kReq * (1 + us * v * v / wb * 1.0) + (rWant - car.r) * clamp(0.16 - v * 0.0015, 0.05, 0.16);
    const lim = car.steerLimit || p.maxSteer;
    const want = clamp(-delta / lim, -1, 1);
    inp.steer += clamp(want - inp.steer, -9 * dt, 9 * dt);
    // 속도: 조금 앞의 목표 속도와 비교
    const ahead = track.ix(best + Math.round(clamp(v * 0.10, 1, 6) / track.spacing));
    const done = track.open && best > track.finishI + 4 ? 0 : 1e9;                 // 도착선을 지나면 선다
    const P = this.plan, go = (n) => Math.min(P.top[n], P.v[n] * this.over) * this.push, e = Math.min(go(best), go(ahead), done, this.cap) - car.forward;
    const thr = e > 0 ? clamp(0.25 + e * 0.55, 0, 1) : clamp(0.25 + e * 0.5, 0, 0.25), brk = e < -0.6 ? clamp((-e - 0.6) * 0.45, 0, 1) : 0;
    inp.throttle += clamp((brk > 0.05 ? 0 : thr) - inp.throttle, -8 * dt, 6 * dt);
    inp.brake += clamp(brk - inp.brake, -10 * dt, 8 * dt);
    return inp;
  }
}

// ── 봇 성격(33차에 다시 만듦). line: 코너를 도는 모양, pace: 속도, gap: 지나갈 때 비우는 옆 간격(m), head: 앞차와 두는 시간 간격(초), wait: 출발 반응(초)
// dare: 앞차와 몇 초 차이까지 안쪽을 찌르는지, cross: 안쪽이 막혔을 때 바깥으로 갔다가 되받아치는 정도(0~1), round: 빠른 코너에서 바깥으로 지나가는지, hold: 뒤차가 붙으면 안쪽을 지키는 정도(0~1), give: 안쪽을 내줬을 때 물러나는 정도
// drift 코너를 옆으로 미끄러지며 돈다 / late 브레이크를 늦게 밟는다 / cover 늘 길을 막는다 / yield 빠른 차가 붙으면 비켜 준다 / oops 가끔 실수한다 / stalk 바짝 붙어 있다가 때를 본다 / feint 반대쪽으로 가는 척한다
export const STYLES = {
  neat: { name: '모범생', note: '바깥→안→바깥, 확실할 때만 추월', line: 'std', pace: 1, gap: 0.85, head: 0.13, give: 0.05, wait: 0.25, dare: 0.2, cross: 0.6, round: 1, hold: 0.3 },
  drift: { name: '드리프터', note: '코너마다 옆으로 미끄러짐', line: 'std', pace: 0.96, gap: 0.95, head: 0.18, give: 0.04, wait: 0.3, dare: 0.16, cross: 0, hold: 0, drift: 1 },
  bold: { name: '돌격대장', note: '안→바깥, 틈만 나면 안쪽 찌르기', line: 'inout', pace: 1.005, gap: 0.5, head: 0.06, give: 0.0, wait: 0.12, dare: 0.45, cross: 0.25, hold: 0.5, late: 1 },
  guard: { name: '문지기', note: '안쪽을 지키며 뒤차 막기', line: 'inside', pace: 0.99, gap: 0.7, head: 0.12, give: 0.0, wait: 0.2, dare: 0.14, cross: 0, hold: 1, cover: 1 },
  shadow: { name: '그림자', note: '바깥→안, 붙었다가 되받아치기', line: 'late', pace: 1.003, gap: 0.6, head: 0.04, give: 0.03, wait: 0.25, dare: 0.24, cross: 1, round: 1, hold: 0.2, stalk: 1, feint: 0.6 },
  clumsy: { name: '덜렁이', note: '코너마다 라인이 바뀌고 가끔 실수', line: 'mixed', pace: 1.008, gap: 0.8, head: 0.12, give: 0.03, wait: 0.45, dare: 0.3, cross: 0.4, round: 1, hold: 0.2, oops: 1 },
  shy: { name: '소심이', note: '바깥으로 크게, 빠른 차엔 양보', line: 'outside', pace: 0.985, gap: 1.3, head: 0.35, give: 0.1, wait: 0.5, dare: 0, cross: 0, hold: 0, yield: 1 },
};
// 지금 하려는 일. 이름표 아래에 작게 보인다(rivals.js)
export const MOODS = ['', '뒤에서 기회 보기', '안쪽 찌르기', '바깥으로 추월', '되받아치기', '길 막기', '양보', '실수!', '옆으로 빠지기', '드리프트', '반대쪽으로 속이기'];
const MOOD = { stalk: 1, dive: 2, round: 3, cross: 4, cover: 5, give: 6, slip: 7, pull: 8, drift: 9, fake: 10 };
// 이 맵에 n대를 넣을 때 누가 나오는지(대기실에 미리 보여 준다). 드리프터는 헤어핀이 많은 산길·도시·연습장에서 먼저 나온다
export const crew = (map, n) => { const slide = map && ['touge', 'city', 'free'].includes(map.cls), L = slide ? ['drift', 'bold', 'shadow', 'guard', 'clumsy', 'neat', 'shy'] : ['bold', 'shadow', 'guard', 'clumsy', 'neat', 'shy', 'drift']; return L.slice(0, n); };
const STEP = 1 / 1000, EARLY = 0.03, ZR = 34, ZK = 0.62;      // 드리프트: 코너보다 몇 초 일찍 걸지, 이 반경(m)보다 급한 코너에서만, 그 코너를 얼마나 덜 굽은 것으로 보고 빠르기를 정할지(드리프트가 안쪽으로 더 잘 돈다)
// 슬립스트림(32차): 앞차 바로 뒤에서는 공기 저항이 준다. gap 앞차 뒤끝까지(m), side 옆으로 어긋난 거리(m), v 앞차 속도(m/s). 돌려주는 값: 줄어드는 비율(최대 0.35)
export const towOf = (gap, side, v) => (gap > 42 || gap < -0.5 || v < 14 ? 0 : 0.35 * (1 - clamp(gap - 4, 0, 38) / 38) * clamp((2.3 - side) / 1.6, 0, 1) * clamp((v - 14) / 12, 0, 1));
// 사람 차용: 둘레 차들(boxes: x, y, psi, vx, vy, g) 가운데 바로 앞을 달리는 차를 찾는다
export function slipstream(car, boxes) {
  const c = Math.cos(car.psi), n = Math.sin(car.psi); let k = 0;
  for (const o of boxes) { if (o.ghost) continue; const dx = o.x - car.x, dy = o.y - car.y, al = dx * c + dy * n; if (al < 2 || al > 50 || Math.cos(o.psi - car.psi) < 0.94) continue; k = Math.max(k, towOf(al - (o.g.L + car.p.length) / 2, Math.abs(-dx * n + dy * c), Math.hypot(o.vx, o.vy))); }
  return k;
}

export class Driver {
  // line: 레코드 라인. 성격마다 자기 라인(own)으로 달리고, 추월하거나 막을 때는 안쪽(inside)·늦은 꼭짓점(late)·바깥(outside) 라인으로 갈아탄다
  constructor(info, track, line, envs) {
    const p = applyTire({ ...CARS[info.car], tire: { ...CARS[info.car].tire } }, 'semi'), T = this.T = STYLES[info.style] || STYLES.neat, env = (envs[info.car] ||= envelope(p)); this.id = info.id; this.p = p; this.env = env; this.car = new Car(p); this.track = track; this.base = line; this.C = corners(track);
    const kinds = ['std', 'late', 'inout', 'inside', 'outside'], own = T.line === 'mixed' ? shapeLine(track, line, () => kinds[(Math.random() * 5) | 0]) : styleLine(track, line, T.line); this.L = { own }; this.P = {};
    // 라인이 달라도 실력은 비슷하게: 교과서 라인으로 달린 시간에 맞춰 힘을 얼마나 쓸지 정한다
    const plan = (l, u) => speedPlan(track, l, env, p, u), goal = plan(styleLine(track, line, 'std'), info.use).time / T.pace; let use = info.use; this.P.own = plan(own, use); for (let n = 0; n < 3 && Math.abs(this.P.own.time / goal - 1) > 0.002; n++) { use = clamp(use * (this.P.own.time / goal) ** 2.3, info.use * 0.85, Math.min(0.97, info.use * 1.13)); this.P.own = plan(own, use); }
    this.use = use; for (const k of ['inside', 'late', 'outside']) { this.L[k] = styleLine(track, line, k); this.P[k] = plan(this.L[k], use); } this.key = 'own'; this.bot = new Bot(track, p, { use, line: own, env, plan: this.P.own });
    this.wait = T.wait + Math.random() * 0.2; this.acc = 0; this.idx = 0; this.done = false; this.lapT = null; this.best = null; this.near = new Map(); this.seen = new Map(); this.side = []; this.ahead = []; this.behind = []; this.keep = []; this.bot.way = (j) => this.lane(j); this.t = 0; this.assist = T.drift ? makeAssists(true, p, { tires: 'semi' }) : GRIP_ASSIST; this.fb = {}; if (T.drift) this.zones(); this.clear();
  }
  clear() { this.goal = 0; this.shift = 0; this.sv = 0; this.stuck = 0; this.back = 0; this.hold = 0; this.home = 0; this.homeT = 0; this.rest = 0; this.slip = 0; this.slipIn = 14 + Math.random() * 16; this.follow = 0; this.squeeze = 0; this.pull = 0; this.dr = null; this.drRest = 1; this.tac = null; this.asked = null; this.fake = null; this.cn = -1; this.mood = 0; this.moodT = 0; this.car.tow = 0; this.near.clear(); this.side.length = this.ahead.length = this.behind.length = this.keep.length = 0; this.inp = null; this.key = 'own'; this.bot.line = this.L.own; this.bot.plan = this.P.own; }
  place(s) { this.car.reset(s.x, s.y, s.psi); this.car.z = s.z; this.idx = this.bot.i = s.i; this.clear(); this.shift = this.goal = this.track.lateral(s.i, s.x, s.y) - this.bot.line.off[s.i]; }
  // 라인 갈아타기: 지금 있는 자리에서 새 라인으로 부드럽게 옮겨 간다(옆으로 벗어난 거리로 바꿔 적고, 그 거리를 천천히 없앤다)
  take(k) { if (this.key === k || this.dr) return; const i = this.idx, d = this.bot.line.off[i] - this.L[k].off[i]; this.shift += d; this.goal += d; this.key = k; this.bot.line = this.L[k]; this.bot.plan = this.P[k]; }
  free(j) { const E = this.edge(j, this.car.p.width / 2 + 0.3); return clamp(this.around(j, this.bot.line.off[j] + this.shift), -E, E); }                      // 다른 봇이 보는 내 앞길
  // 지나가기로 한 차 옆에서는 라인이 그쪽으로 휘어도 자리를 지킨다(33차). 앞뒤로는 비스듬히 풀린다
  around(j, y) {
    for (const k of this.keep) { let d = (j - k.a) * this.track.spacing; if (!this.track.open) { const len = this.track.N * this.track.spacing; d = ((d + len / 2) % len + len) % len - len / 2; } const u = d < 0 ? -d : Math.max(0, d - k.n), lim = k.y - k.s * (d < 0 ? k.m : 0.12) * (u < 14 ? u * u / 28 : u - 7); if ((y - lim) * k.s < 0) y = lim; } return y;      // 옆에 갔을 때는 길과 나란하게
  }

  // 둘레의 차들을 '길을 따라 얼마나 앞(+)·뒤(−)인지'와 '길 가운데에서 옆으로 얼마인지'로 바꿔 적는다. 헤어핀에서 바로 옆에 보여도 길로는 먼 차는 여기서 걸러진다
  look(others, dt) {
    const { track, car } = this, S = track.samples, sp = track.spacing, N = track.N, s = S[this.idx], a0 = (car.x - s.x) * s.tx + (car.y - s.y) * s.ty, v = Math.max(0, car.vx * s.tx + car.vy * s.ty), reach = 40 + v * v / 11, l = car.p.length / 2, w = car.p.width / 2; this.v = v; this.lat = track.lateral(this.idx, car.x, car.y); this.side.length = this.ahead.length = this.behind.length = 0;
    for (const o of others) {
      if (o.ghost) continue; let h = this.near.get(o.id); h = h === undefined ? track.nearest(o.x, o.y) : track.nearest(o.x, o.y, h); if (Math.hypot(o.x - S[h].x, o.y - S[h].y) > S[h].hw + 9 && this.t > (this.scan || 0)) { this.scan = this.t + 0.4; h = track.nearest(o.x, o.y); } this.near.set(o.id, h);
      let d = h - this.idx; if (!track.open) d = d > N / 2 ? d - N : d < -N / 2 ? d + N : d; const q = S[h]; let ds = d * sp + (o.x - q.x) * q.tx + (o.y - q.y) * q.ty - a0; if (ds < -45 || ds > reach) continue;
      const c = Math.min(1, Math.abs(Math.cos(o.psi) * q.tx + Math.sin(o.psi) * q.ty)), n = Math.sqrt(1 - c * c), hl = o.g.L / 2 * c + o.g.W / 2 * n, hw = o.g.L / 2 * n + o.g.W / 2 * c, la = track.lateral(h, o.x, o.y), va = o.vx * q.tx + o.vy * q.ty, vl = o.vx * q.nx + o.vy * q.ny, off = (o.drv ? o.drv.bot.line : this.base).off, m = this.seen.get(o.id) || { wild: 0 }; if (Math.abs(ds) < 26) { const D2 = (o.x - car.x) ** 2 + (o.y - car.y) ** 2 - (la - this.lat) ** 2; ds = Math.sign(ds) * Math.sqrt(Math.max(0, D2)); }      // 굽은 길 안쪽에서는 가운데 선으로 잰 거리보다 훨씬 가깝다
      const roll = (off[track.ix(h + 2)] - off[track.ix(h - 2)]) / (4 * sp) * va; if (m.va !== undefined && dt > 0) m.a = (m.a || 0) + (clamp((va - m.va) / dt, -14, 8) - (m.a || 0)) * Math.min(1, dt * 9); m.va = va; m.wild = Math.max(m.wild * Math.exp(-dt / 3.5), Math.min(4, Math.max(0, Math.min(Math.abs(vl - roll), Math.abs(vl)) - (o.drv ? 1.6 : 0.35) - 0.4 * Math.abs(roll)))); this.seen.set(o.id, m);      // wild: 라인을 따라가지 않고 옆으로 움직이는 정도(m/s). 막으려고 왔다 갔다 하는 차
      const rest = la - off[h], e = { id: o.id, drv: o.drv, ds, h, hl, hw, lat: la, va, vl, wild: m.wild, a: m.a || 0, rel: la - this.bot.line.off[h], gap: Math.abs(ds) - l - hl, apart: Math.abs(la - this.lat) - w - hw, at: o.drv ? (j) => o.drv.free(j) : (j) => off[j] + rest };      // at(j): 이 차가 앞으로 j번 자리를 지날 때의 옆 자리. 봇끼리는 서로 어느 라인으로 갈지 안다
      // 옆에 나란히 있는 차 / 앞에 있는 차 / 뒤에서 오는 차
      if (e.gap < 0.6 + Math.max(0, (v - va) * Math.sign(ds)) * 0.2 && e.apart > -0.35) this.side.push(e); else if (ds > 0) this.ahead.push(e); else this.behind.push(e);
    }
    this.ahead.sort((a, b) => a.ds - b.ds); this.behind.sort((a, b) => b.ds - a.ds);
  }
  edge(j, w) { return Math.max(0.3, this.track.samples[j].hw - w); }                      // 차가 길 안에 있을 수 있는 가장 바깥 옆 자리
  // j번 자리에서 지나갈 옆 자리: 지금 라인 + 비킨 거리. 나란히 달리는 차가 있으면 그 차 자리는 비워 둔다(안쪽 차가 먼저다)
  lane(j) {
    const { track, bot } = this, off = bot.line.off[j], w = this.car.p.width / 2, E = this.edge(j, (this.dr ? 2 : w) + 0.3); let y = clamp(this.around(j, off + this.shift), -E, E); let lo = -E - 0.35, hi = E + 0.35;
    if (this.side.length) { let d = j - this.idx; if (!track.open && d < -track.N / 2) d += track.N; if (d * track.spacing < 8 + this.v * 1.1) for (const o of this.side) { const R = this.edge(j, o.hw + 0.1), q = clamp(o.at(j), -R, R), q2 = clamp(o.lat + o.vl * clamp(d * track.spacing / Math.max(6, this.v), 0, 0.8), -R - 0.3, R + 0.3), need = w + o.hw + Math.min(0.55, this.T.gap); if (o.lat > this.lat) hi = Math.min(hi, q - need, q2 - need); else lo = Math.max(lo, q + need, q2 + need); } }
    if (lo > hi) y = Math.abs(lo) < Math.abs(hi) ? lo : hi; else y = clamp(y, lo, hi); return clamp(y, -E - 0.35, E + 0.35);
  }

  think(dt) {
    this.tactics(dt);
    const { track, bot, car, T, v, ahead, side } = this, S = track.samples, sp = track.spacing, off = bot.line.off, w = car.p.width / 2, l = car.p.length / 2, i = this.idx, free = Math.min(bot.plan.v[i], bot.plan.v[track.ix(i + Math.round((6 + v * 0.5) / sp))]), rate = clamp(v * 0.15, 1.3, 4.4), ab = 0.62 * bot.env.brk(Math.max(8, v)) * (track.rain ? 0.72 : 1), now = this.lat - off[i], tac = this.tac, attack = tac && (tac.kind === 'dive' || tac.kind === 'round'); let cap = Infinity;
    // 앞차마다: 언제, 길의 어디에서 따라잡고, 그때 옆으로 얼마나 비켜 있어야 하는지
    const L = []; for (const o of ahead) {
      const dv = v - o.va, want = Math.max(dv, o.gap < 30 ? (free - o.va) * 0.7 : 0), t = want > 0.35 ? Math.max(0, o.gap - 0.4) / want : 1e9; if (t > 5 && !(dv > 0 && dv * dv / 2 / ab > o.gap - 12)) continue;
      const te = Math.min(t, 5), br = o.a < -2 && o.va > 0 ? Math.min(te, -o.va / o.a) : te, e = track.ix(Math.min(o.h + Math.round(Math.max(0, o.va * br + (o.a < -2 ? 0.5 * o.a * br * br : 0)) / sp), track.open ? track.N - 1 : 1e9)), R = this.edge(e, o.hw), still = o.va < 3, odd = clamp(o.wild / 1.2, 0, 1), y = clamp(still ? o.lat + o.vl * Math.min(te, 0.5) : o.at(e) * (1 - odd) + (o.lat + clamp(o.vl, -3, 3) * Math.min(te, 0.9)) * odd, -R - 0.6, R + 0.6);      // 앞차가 브레이크를 밟는 중이면 그만큼 덜 간 자리에서 만난다
      L.push({ o, t, dv, e, y, near: dv > 5 || o.a < -3, need: w + o.hw + T.gap + clamp(dv * 0.018, 0, 0.7) + (still ? 0.25 : 0) + Math.min(0.5, o.wild * 0.25) + (o.drv || still || Math.abs(S[e].curv) < 1 / 200 ? 0 : clamp(0.4 + te * 0.35, 0, 1.2)), E: this.edge(e, w + 0.25), Eh: this.edge(o.h, w + 0.25) }); if (L.length > 5) break;      // 사람은 코너에서 어디로 갈지 다 알 수 없으니 더 넉넉히 비워 둔다
    }
    // 갈 수 있는 자리들을 견주어 고른다: 라인에서 덜 벗어나고, 하던 대로 가고, 아무와도 안 겹치는 자리. 다음 코너의 안쪽으로 지나가는 편이 조금 더 좋다
    let best = null; const C = [this.home, this.goal], inn = this.K && this.K.d < v * 4 ? this.K.q.g : 0; for (const k of L) for (const x of k.dv > 8 ? [0.05, Math.min(2.4, k.dv * 0.055), Math.min(4.2, k.dv * 0.085)] : [0.05]) C.push(k.y + k.need + x - off[k.e], k.y - k.need - x - off[k.e]); const wait = T.stalk && this.follow < 7 && !this.long && !tac;
    for (const c of C) {
      let cost = 0.36 * Math.abs(c - this.home) + 0.3 * Math.abs(c - this.goal), hit = null, late = null;
      for (const k of L) { const my = clamp(off[k.e] + c, -k.E, k.E), pass = Math.sign(my - k.y) || 1; let lack = k.need - Math.abs(my - k.y); if (k.near) lack = Math.max(lack, k.need - (clamp(off[k.o.h] + c, -k.Eh, k.Eh) - k.o.lat) * pass);      // 빨리 다가가는 차는 지금 있는 자리에서도 비켜 있어야 한다(라인이 그 차 쪽으로 휘는 곳)
        const clear = w + k.o.hw + 0.2 - (this.lat - k.o.lat) * pass, tc = clear > 0 ? clear / Math.min(rate * 1.35, rate + Math.max(0, (off[k.e] - off[i]) * pass) / Math.max(0.5, k.t)) + 0.3 : 0; k.tc = tc; if (k.dv > 8) cost += 0.62 * Math.max(0, lack + Math.min(4.2, k.dv * 0.085)); if (lack > 0.12) { cost += (9 + 5 * lack) / (1 + 0.35 * Math.min(k.t, 8)); hit = hit || k; } else { if (tc > k.t) { cost += (k.near ? 3.2 : 1.6) * (tc - k.t); late = late || { k, tc }; } if (inn && pass !== inn && !(tac && tac.kind === 'round')) cost += 0.6; } if (wait && k.t > 0.6 && Math.abs(c - this.home) > 1) cost += 1.5; }
      for (const o of side) if ((o.lat - this.lat) * (c - now) > 0 && Math.abs(c - now) > Math.max(0.3, o.apart - 0.2)) cost += 30;
      if (!best || cost < best.cost - 1e-6) best = { c, cost, hit, late, tc: L.map((k) => k.tc) };
    }
    { const j = L[0] ? L[0].e : track.ix(i + Math.round((5 + v * 0.35) / sp)), E = this.edge(j, w + 0.25); this.goal = clamp(!L.length && !side.length ? this.home : best.c, -E - off[j], E - off[j]); }
    this.keep.length = 0; for (const k of L) { const my = clamp(off[k.e] + best.c, -k.E, k.E), side = Math.sign(my - k.y) || 1; if (k.need - Math.abs(my - k.y) > 0.12 || k.o.gap > 70 || !(k.t < 4)) continue; const from = (k.near ? Math.min(k.o.ds, k.o.ds + (k.e - k.o.h) * sp) : k.o.ds + (k.e - k.o.h) * sp) - l - k.o.hl - 3, to = k.o.ds + (k.e - k.o.h) * sp + (l + k.o.hl + 2) * Math.min(4, v / Math.max(3, k.dv)); this.keep.push({ a: i + from / sp, n: Math.max(4, to - from), y: k.y + side * (w + k.o.hw + Math.min(0.75, T.gap) + clamp(k.dv * 0.022, 0, 0.6)), s: side, m: clamp(0.9 / Math.max(3, v * 0.35), 0.06, 0.2) }); }      // a: 비워 둘 곳이 시작되는 자리, n: 길이(m), m: 거기까지 비스듬히 다가가는 정도
    // 속도: 옆으로 다 비키기 전에 닿을 것 같으면 줄인다. 비킬 자리가 없으면 앞차 속도에 맞춰 뒤에 선다
    L.forEach((k, n) => {
      const { o, dv } = k, my = clamp(off[k.e] + best.c, -k.E, k.E), ok = k.need - Math.abs(my - k.y) <= 0.12, d0 = (o.va < 3 ? 1.9 : 1.2) + (ok ? Math.min(T.head, 0.04) : T.head) * Math.max(0, o.va), d = Math.max(0, o.gap - d0), tc = best.tc[n], stop0 = Math.max(0, o.va) + Math.sqrt(2 * ab * d), bl = clamp((-o.a - 2) / 4, 0, 1), stop = bl > 0 ? stop0 + (Math.min(stop0, Math.sqrt(2 * ab * (d + Math.max(0, o.va) ** 2 / 2 / Math.max(ab, -o.a)))) - stop0) * bl : stop0;
      if (!ok) cap = Math.min(cap, o.gap < d0 ? Math.max(0, o.va - 0.8 - (d0 - o.gap) * 1.2) : stop); else if (tc > 0) cap = Math.min(cap, o.gap < d0 * 0.75 ? Math.max(0, o.va - 0.7 - (d0 - o.gap)) : Math.max(stop, Math.max(0, o.va) + d / (tc * 1.15)));
      // 옆으로 움직이며 막는 차: 내가 닿기 전에 다시 막을 수 있으면, 브레이크로 설 수 있는 빠르기로만 다가간다
      { const c = Math.max(0, o.apart - 0.15), u = 0.35 + 1.15 * o.wild; if (dv > 2 && o.gap > 2 * ab * c * c / (u * u)) cap = Math.min(cap, stop + (o.wild < 0.3 ? 6 : 1)); }
      if (dv > 6) { const room = Math.abs(my - k.y) - w - o.hw, vp = Math.max(0, o.va) + 13 + (o.wild > 0.3 ? 9 : 14) * clamp(room, 0, 5) * (T.late ? 1.2 : 1); cap = Math.min(cap, Math.sqrt(vp * vp + 2 * ab * Math.max(0, o.gap))); }      // 서 있거나 아주 느린 차 옆은 조심해서 지나간다
    });
    const lead = ahead[0]; this.follow = lead && lead.gap < 16 && Math.abs(lead.rel - now) < 2.5 ? this.follow + dt : Math.max(0, this.follow - dt * 2);
    // 앞차 뒤에서 공기 저항이 준 만큼은 평소보다 빨리 달려도 된다
    { let k = 0; for (const o of ahead) k = Math.max(k, towOf(o.gap, Math.abs(o.lat - this.lat), o.va)); car.tow = k; this.pull = Math.max(k, (this.pull || 0) - dt * 0.05); bot.over = 1 + this.pull * 0.5; }
    // 코너 앞에서 안쪽을 내준 차는 버티지 않고 한 박자 먼저 줄여 뒤로 들어간다(고집은 성격마다). 되받아칠 줄 아는 차는 바깥으로 크게 돌아 출구에서 안쪽으로 파고든다
    if (side.length && !attack) { const lo = bot.plan.top[track.ix(i + Math.round((v * 1.6 + 10) / sp))], c = this.turnAt(v * 2 + 20); if (c && lo < v * 0.93) for (const o of side) if ((o.lat - this.lat) * c > 0 && o.ds > -2.6) { cap = Math.min(cap, Math.max(free * (1 - T.give), o.va * 0.985)); if (!tac && this.K && this.K.d > 0 && this.dice[1] < T.cross) this.tac = { kind: 'cross', q: this.K.q, g: c, id: o.id, t: 0 }; } }
    // 나란히 달리는데 자리가 모자라면 살짝 빠져 준다
    let tight = 0; for (const o of side) { const j = track.ix(i + Math.round((3 + v * 0.45) / sp)), room = o.lat > this.lat ? o.lat - o.hw + this.edge(j, 0.1) : this.edge(j, 0.1) - o.lat - o.hw; if (room < 2 * w + 0.35 || o.apart < 0.12) tight = Math.max(tight, o.ds > -1.5 ? 1 : 0.3); } this.squeeze += clamp(tight - this.squeeze, -dt * 1.5, dt * 5); if (this.squeeze > 0.1 && side.length) cap = Math.min(cap, v - 3.5 * this.squeeze);
    // 비키는 움직임: 갑자기 꺾지 않고 부드럽게
    const roll = (off[track.ix(i + 3)] - off[i]) / (3 * sp) * v, wantV = clamp((this.goal - this.shift) * 2.1, Math.min(0, -rate - Math.max(0, roll)), Math.max(0, rate - Math.min(0, roll))); this.sv += clamp(wantV - this.sv, -11 * dt, 11 * dt); this.shift += this.sv * dt; { const j = track.ix(i + Math.round((4 + v * 0.3) / sp)), E = this.edge(j, w + 0.25), a = -E - off[j], b = E - off[j]; if (this.shift < a) { this.shift = a; this.sv = Math.max(0, this.sv); } else if (this.shift > b) { this.shift = b; this.sv = Math.min(0, this.sv); } }
    this.capT = cap;                                                              // 앞차 때문에 줄이는 속도
    // 라인에서 벗어나 달리면 도는 길이 더 급해진다. 그만큼 미리 줄인다
    if (Math.abs(this.shift) > 0.35 || side.length) for (const q of [0.12, 0.35, 0.65, 1, 1.45, 2]) {
      const D = 2 + v * q, j = track.ix(i + Math.round(D / sp)), m = Math.max(2, Math.round(clamp(v * 0.3, 5, 15) / sp)), a = track.ix(j - m), b = track.ix(j + m); if (track.open && (j < m || j > track.N - 1 - m)) break; const P = (k) => { const y = this.lane(k), g = S[k]; return [g.x + g.nx * y, g.y + g.ny * y]; }, A = P(a), M = P(j), B = P(b), h = wrap(Math.atan2(B[1] - M[1], B[0] - M[0]) - Math.atan2(M[1] - A[1], M[0] - A[0])), k = Math.abs(h) / (0.5 * (Math.hypot(M[0] - A[0], M[1] - A[1]) + Math.hypot(B[0] - M[0], B[1] - M[1])) + 0.01);
      if (k < 0.004) continue; const vm = Math.sqrt(bot.env.lat(Math.min(v, 50)) * this.use * (track.rain ? 0.72 : 1) * 0.96 / k); cap = Math.min(cap, Math.sqrt(vm * vm + 2 * ab * Math.max(0, D - 3)));
    }
    bot.cap = this.done ? Infinity : cap; this.L2 = L; this.hit = best.hit;
  }
  // 앞 d m 안에서 가장 급한 코너의 방향(+ 왼쪽, 없으면 0)
  turnAt(d) { const { track } = this; let c = 0; for (let k = 2; k < d / track.spacing; k += 3) { const q = track.samples[track.ix(this.idx + k)].curv; if (Math.abs(q) > Math.abs(c)) c = q; } return Math.abs(c) > 1 / 120 ? Math.sign(c) : 0; }
  // 다음(또는 지금 도는) 코너. d: 들어가는 곳까지(m, 돌고 있으면 0보다 작다), e: 나가는 곳까지
  corner() {
    const { C, track } = this, sp = track.spacing, len = track.N * sp, far = (j) => { const d = (j - this.idx) * sp; return track.open ? d : ((d + 60) % len + len) % len - 60; }; if (!C.length) return null;
    if (this.cn < 0) { let b = 1e9; C.forEach((q, k) => { const e = far(q.b); if (e > -6 && e < b) { b = e; this.cn = k; } }); if (this.cn < 0) return null; this.dice = [Math.random(), Math.random(), Math.random()]; }
    let q = C[this.cn], e = far(q.b); if (e < -6) { if (track.open && this.cn === C.length - 1) return null; this.cn = (this.cn + 1) % C.length; this.asked = null; this.dice = [Math.random(), Math.random(), Math.random()]; q = C[this.cn]; e = far(q.b); } return { q, e, d: e - (q.b - q.a) * sp };
  }
  low(q) { const M = (this.lows ||= new Map()); if (!M.has(q)) { let v = 1e9; for (let j = q.a; j <= q.b; j++) v = Math.min(v, this.P.own.v[this.track.ix(j)]); M.set(q, v); } return M.get(q); }      // 그 코너에서 가장 느려지는 속도

  // 머리싸움(33차): 상대가 코너에 들어갈 자리를 보고, 브레이크를 밟기 2초 전쯤부터 이 코너에서 무엇을 할지 고른다. 상대가 문을 닫으면 도중에 바꾼다
  tactics(dt) {
    const { T, track, bot, v, ahead, behind, side } = this, i = this.idx, sp = track.spacing, w = this.car.p.width / 2, l = this.car.p.length / 2, lead = ahead[0], chase = behind[0], K = this.K = this.corner(), off = () => bot.line.off[i], find = (id) => side.find((o) => o.id === id) || ahead.find((o) => o.id === id) || behind.find((o) => o.id === id);
    this.homeT = Math.max(0, this.homeT - dt); this.rest = Math.max(0, this.rest - dt); bot.push = 1; let home = 0, k = this.tac, o = k && find(k.id); { let a = 0; const n = Math.round(Math.max(90, v * 2.6) / sp); for (let q = 0; q < n; q += 4) a = Math.max(a, Math.abs(track.samples[track.ix(i + q)].curv)); this.long = a < 1 / 130; }      // long: 앞이 한동안 곧은지
    if (k) { k.t += dt; const over = k.kind === 'cover' || k.kind === 'give' ? k.t > 2 && !(chase && chase.gap < 14) : !o || o.ds < -(o.hl + l + 1.5) || o.ds > 32; if (!K || K.q !== k.q || over || k.t > 14) { this.tac = k = null; this.rest = (T.late ? 0.4 : 1) + Math.random() * 1.5; } }
    let db = 1e9; if (K) { const lo = this.low(K.q); db = K.d + 4 - Math.max(0, v * v - lo * lo) / (2 * 0.8 * bot.env.brk(Math.max(10, v)) * this.use); }      // 브레이크를 밟아야 하는 곳까지(m)
    const room = (q, r) => { const j = track.ix(q.a), E = this.edge(j, 0), y = r.at(j) * q.g; return [E - y - r.hw, E + y - r.hw]; }, need = 2 * w + 0.6;      // 코너에 들어갈 때 그 차의 안쪽·바깥쪽에 남는 자리(m)
    if (!k && !this.fake && K && K.q.ang > 0.45 && K.d > 4 && this.rest <= 0 && this.asked !== K.q && !this.dr && v > 9 && db < v * 2 + 6) {
      const r = lead && lead.gap < 5 + v * 0.7 && lead.va > 6 && lead.wild < 1.4 ? lead : null, near = chase && chase.gap < 4 + v * 0.5 && chase.va > v - 2.5 ? chase : null, dtm = r ? r.gap / Math.max(8, v) : 9, [inn, out] = r ? room(K.q, r) : [0, 0], dare = T.oops ? 0.1 + this.dice[0] * 0.45 : T.dare; let kind = null, who = r;
      if (r) { if (inn > need && dtm < dare) kind = 'dive'; else if (T.round && this.low(K.q) > v * 0.78 && out > need && dtm < 0.35) kind = 'round'; else if (dtm < 0.7 && this.dice[1] < T.cross) kind = 'cross'; }
      if (!kind && near) { who = near; kind = T.yield ? 'give' : T.cover || this.dice[2] < T.hold ? 'cover' : null; }
      if (kind) this.tac = k = { kind, q: K.q, g: K.q.g, id: who.id, t: 0 }; if (kind || db < v * 0.5) this.asked = K.q; o = k && who;
    }
    const beside = (g, r) => { const y = r.lat + g * (w + r.hw + Math.max(0.5, T.gap * 0.8)) - off(); return g > 0 ? Math.max(0, y) : Math.min(0, y); };      // 라인에서 얼마나 비켜야 그 차의 g쪽 옆으로 지나가는지
    if (k) {
      const g = k.g; if (k.kind === 'dive' && o && o.ds > 2 && K.d > v * 0.35 && room(k.q, o)[0] < need * 0.72) { if (T.cross > 0) k.kind = 'cross'; else { this.tac = k = null; this.rest = 1; } }      // 문을 닫으면 바깥으로 돌아 되받아친다
      if (k && k.kind === 'dive') { this.take('inside'); if (o && o.ds > -3) home = beside(g, o); bot.push = 1 + (T.late ? 0.085 : 0.05) * clamp((K.d + 4) / Math.max(12, v * 0.7), 0, 1); }      // 브레이크만 늦게 밟는다. 코너에 들어갈 때는 제 속도로
      else if (k && k.kind === 'cross') { this.take('late'); const half = K.e < (k.q.b - k.q.a) * sp * 0.4; bot.push = half ? 1.012 : 0.985; if (half && o && o.ds > -3) home = beside(g, o); }
      else if (k && k.kind === 'round') { this.take('outside'); bot.push = 1.015; if (o && o.ds > -3) home = beside(-g, o); }
      else if (k && k.kind === 'cover') this.take('inside'); else if (k) this.take('outside');
    }
    if (!k) {
      this.take('own'); const on = chase && chase.gap < (T.yield ? 11 : 20) && chase.va > v - (T.yield ? 0.5 : 1.5) && !side.length;
      // 곧은 길에서: 문지기는 뒤차 앞을 한 번 막고, 소심이는 비켜 준다
      if (T.cover && db > v) { if (this.homeT <= 0 && on) { this.homeY = clamp(chase.rel * 0.9, -3.4, 3.4); this.homeT = 2.2; } home = this.homeT > 0 ? this.homeY : this.home * (1 - Math.min(1, dt * 0.8)); }
      else if (T.yield) { if (on && this.homeT <= 0) { this.homeY = chase.rel > 0 ? -2.8 : 2.8; this.homeT = 2.5; } home = this.homeT > 0 ? this.homeY : this.home * (1 - Math.min(1, dt * 0.8)); }
      // 속이기: 막으려는 차 뒤에서 한쪽으로 가는 척하다가, 상대가 따라오면 반대쪽으로 빠진다
      if (T.feint && !this.fake && this.homeT <= 0 && this.rest <= 0 && lead && lead.gap < 9 && lead.gap > 1 && v > 16 && db > v * 0.8 && !side.length && (lead.wild > 0.25 || (lead.drv && lead.drv.T.cover)) && this.follow > 1.2) { this.rest = 5; if (Math.random() < T.feint) this.fake = { s: lead.rel - this.shift > 0 ? 1 : -1, t: 0.85, id: lead.id }; }
      const f = this.fake; if (f) { f.t -= dt; const r = find(f.id); if (!r || f.t <= 0 || (f.t < 0.6 && r.vl * f.s > 0.5)) { this.fake = null; if (r) { this.homeY = r.rel - f.s * (w + r.hw + 0.7); this.homeT = 1.6; } } else home = r.rel + f.s * 1.9; } else if (T.feint && this.homeT > 0) home = this.homeY;
    } else this.fake = null;
    this.home = home;
    this.slipIn -= dt; if (T.oops && this.slip <= 0 && this.slipIn < 0 && v > 18 && bot.plan.v[track.ix(i + Math.round(v * 0.9 / sp))] < v * 0.86 && !side.length && !(lead && lead.gap < 30)) { this.slip = 0.75 + Math.random() * 0.45; this.slipIn = 22 + Math.random() * 25; }      // 브레이크를 늦게 밟는 실수
    this.slip = Math.max(0, this.slip - dt);
    // 이름표에 보여 줄 말. 깜빡이지 않게 0.7초는 그대로 둔다
    const m = this.slip > 0 ? MOOD.slip : this.dr ? MOOD.drift : k ? MOOD[k.kind] : this.fake ? MOOD.fake : T.cover && this.homeT > 0 ? MOOD.cover : T.yield && this.homeT > 0 ? MOOD.give : lead && lead.gap < 14 && Math.abs(this.goal) > 1.6 && v > lead.va + 0.5 ? MOOD.pull : lead && lead.gap < 9 && this.follow > 1.5 ? MOOD.stalk : 0; this.moodT += dt; if (m !== this.mood && (this.moodT > 0.7 || m === MOOD.dive || m === MOOD.slip)) { this.mood = m; this.moodT = 0; }
  }

  step(dt, others, race, slot) {
    const { car, bot, track, T } = this; if (!Number.isFinite(car.x + car.y + car.psi)) this.respawn(others); this.t += dt; this.idx = track.nearest(car.x, car.y, this.idx); this.look(this.done ? [] : others, dt); this.think(dt);
    const v = car.speed, cap = bot.cap; let inp;
    if (this.slip > 0 && this.ahead[0] && this.ahead[0].gap < 30) this.slip = 0; if (this.slip > 0) { bot.cap = this.capT; bot.push = 1.3; } inp = bot.drive(car, dt);
    if (T.late && !this.ahead.some((o) => o.gap < 9 && o.va < v - 1) && inp.brake > 0.05 && inp.brake < 0.55 && cap > v) inp = { ...inp, brake: inp.brake * 0.6 };
    if (this.done) inp = { throttle: v < 14 ? inp.throttle * 0.4 : 0, brake: v > 20 ? 0.35 : track.open && v > 1 ? 0.6 : 0, steer: inp.steer, handbrake: track.open && v < 1 ? 1 : 0 };
    else { if (T.drift) inp = this.slide(inp, dt); inp = this.jam(inp, dt, v, cap); }
    const surf = (i, x, y) => track.surfaceAt(this.idx, x, y), ground = track.hilly ? (x, y, o) => track.groundAt(this.idx, x, y, o) : undefined; this.acc += dt; let n = 0;
    while (this.acc >= STEP && n < 120) { car.step(STEP, inp, this.assist, surf, ground); collideWalls(car, track, this.idx); collideWalls.c.on = false; if (race.hits && !this.done) race.rivals.collide(car, this.id, slot, n * STEP); this.acc -= STEP; n++; } if (n >= 120) this.acc = 0;
    if (this.stuck > 6) this.respawn(others); this.inp = inp;
  }
  // 드리프트할 코너 고르기: 레코드 라인이 반경 45m보다 급하게 50° 넘게 꺾이는 곳. 이 게임의 드리프트는 안쪽으로 더 잘 파고들어서 그만큼 빨리 들어간다
  zones() {
    const { track, bot } = this, N = track.N, K = bot.line.k, Z = this.zone = new Int16Array(N), k2 = Float64Array.from(K); let n = 0; this.peak = [0];
    for (let i = 0; i < N; i++) { if (Math.abs(K[i]) < 1 / 100 || (track.open ? i < 3 : false)) continue; const g = Math.sign(K[i]); let j = i, a = 0, m = 0; while (j < N && K[j] * g > 1 / 100) { a += K[j] * g * bot.line.len[j]; m = Math.max(m, K[j] * g); j++; } if (a > 0.87 && m > 1 / ZR) { n++; this.peak[n] = m; for (let q = i; q < j; q++) { Z[q] = g * n; k2[q] = K[q] * ZK; } } i = j; }
    if (n) { this.L.own = { ...bot.line, k: k2 }; this.P.own = speedPlan(track, this.L.own, this.env, this.p, this.use * 0.95); bot.line = this.L.own; bot.plan = this.P.own; }
  }
  // 드리프터: 급한 코너마다 사이드로 뒤를 밀고, 악셀과 핸들로 각도를 잡은 채 돌아 나온다. 사람이 드리프트 모드에서 하는 조작 그대로다
  slide(inp, dt) {
    const { car, bot, track, side, ahead } = this, sp = track.spacing, K = bot.line.k, v = car.speed, i = bot.i, A = this.assist; A.bend = track.bend(this.idx, Math.max(15, v * 0.7)); A.follow = track.follow(this.idx, car, this.fb); this.drRest = Math.max(0, this.drRest - dt);
    const h = Math.atan2(car.vy, car.vx); { const w = wrap(h - (this.h0 ?? h)) / Math.max(1e-3, dt) / Math.max(4, v); this.kn = (this.kn || 0) + (clamp(w, -0.2, 0.2) - (this.kn || 0)) * Math.min(1, dt * 12); this.h0 = h; } let d = this.dr;
    if (!d) {
      if (car.driftLatched) return { ...inp, steer: clamp(inp.steer, -0.11, 0.11) };      // 드리프트가 풀리는 동안은 핸들을 거의 놓아 둔다(크게 꺾으면 반대로 또 미끄러진다)
      if (v < 9 || v > 36 || this.drRest > 0 || side.length || car.dir < 0) return inp; { const o = ahead[0]; if (o && o.gap < 5 + v * 0.35 + Math.max(0, v - o.va) * 1.2) return inp; }      // 앞차가 가까우면 걸지 않는다
      const j = track.ix(i + Math.round(v * EARLY / sp)), z = this.zone[j]; if (!z || Math.abs(K[j]) * v * v < 8) return inp;      // 코너가 이만큼 급해지는 자리에서 건다. 일찍 걸면 안쪽으로 파고든다
      d = this.dr = { s: Math.sign(z), t: 0, on: false, a: clamp(0.3 + Math.abs(this.peak[Math.abs(z)]) * 8, 0.4, 0.85) };
    }
    d.t += dt; const nose = (car.nose || 0) * d.s;
    if (!d.on) { if (nose > 0.34 || d.t > 0.4) d.on = true; else return { throttle: 0.3, brake: 0, steer: -d.s * d.a, handbrake: 1 }; }
    const out = K[track.ix(i + Math.round((v * 0.42 + 3) / sp))] * d.s; if (out < 1 / 120 || d.t > 9 || v < 6 || !car.driftLatched) { this.dr = null; this.drRest = 0.6; return inp; }
    let j = i, l = 0; const look = clamp(v * 0.5, 7, 20); while (l < look) { l += Math.max(0.5, bot.line.len[j]); j = track.ix(j + 1); if (track.open && j >= track.N - 1) break; } const q = track.samples[j], y = this.lane(j), tx = q.x + q.nx * y - car.x, ty = q.y + q.ny * y - car.y, req = 2 * Math.sin(wrap(Math.atan2(ty, tx) - h)) / Math.max(3, Math.hypot(tx, ty)) * d.s;
    let a = clamp(0.52 + (req - this.kn * d.s) * 7, 0.3, 1); if (nose > 0.95) a = Math.min(a, 0.3); const e = Math.min(bot.plan.top[i], bot.plan.top[track.ix(i + 3)], bot.cap) - v;
    const near = v - this.capT; if (near > 0.4) return { throttle: 0, brake: clamp(near * 0.4, 0.15, 1), steer: -d.s * Math.min(a, 0.6), handbrake: 0 };      // 앞차에 가까워지면 각도보다 브레이크가 먼저다
    return { throttle: clamp(0.65 + e * 0.25, 0.12, 1), brake: e < -3 ? clamp((-e - 3) * 0.2, 0, 0.5) : 0, steer: -d.s * a, handbrake: 0 };
  }
  // 막혀서 섰을 때: 브레이크를 계속 밟으면 후진이 걸리므로 사이드로 세워 두고, 바짝 붙어 못 돌아 나가면 조금 물러났다가 옆으로 간다
  jam(inp, dt, v, cap) {
    const { car, ahead, behind } = this, lead = ahead[0], close = lead && lead.gap < 4.5 && lead.va < 2; this.hold = v < 1.2 && close ? this.hold + dt : Math.max(0, this.hold - dt);
    if (this.back > 0) { this.back -= dt; const room = !behind[0] || behind[0].gap > 2.2; if (!room || (lead && lead.gap > 7.5)) this.back = 0; else { this.stuck += dt * 0.4; return { throttle: 0, brake: 0.75, steer: clamp((this.goal - (this.lat - this.bot.line.off[this.idx])) * 0.25, -0.6, 0.6), handbrake: 0 }; } }
    if (this.hold > 0.9 && close && !(this.hit && this.hold < 3)) { this.hold = 0; this.back = 2.4; }
    this.stuck = v < 1.5 && this.back <= 0 && !(this.hit && close && this.stuck > 3) ? this.stuck + dt : v < 1.5 ? this.stuck + dt * 0.15 : 0;
    if (car.dir < 0) return { throttle: 0.6, brake: 0, steer: inp.steer, handbrake: 0 };      // 다시 앞으로
    if (cap < 0.6 && v < 1.5) return { throttle: 0, brake: 0, steer: inp.steer, handbrake: 1 }; return inp;
  }
  // 끼어서 못 움직이면 길 위의 빈자리로
  respawn(others) {
    const { car, track, bot } = this, L = bot.line; let i = this.idx; for (let n = 0; n < 40; n++) { const j = track.ix(this.idx + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * Math.round(5 / track.spacing)); if (others.every((o) => (o.x - L.x[j]) ** 2 + (o.y - L.y[j]) ** 2 > 81)) { i = j; break; } }
    car.reset(L.x[i], L.y[i], L.h[i]); car.z = track.samples[i].z; this.idx = bot.i = i; this.clear(); this.tele = (this.tele || 0) + 1;
  }
}
