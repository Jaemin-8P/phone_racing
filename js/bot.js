// 봇 드라이버: 레이싱 라인을 찾고, 코너마다 낼 수 있는 속도를 계산해서, 사람과 똑같은 입력(핸들·악셀·브레이크)으로 달린다.
// 차 × 맵 랩타임 표(강점·추천 차)와 봇 상대에 같이 쓴다. 물리를 속이지 않는다(그립 모드 보조장치만 사용).
import { brakeTest, cornerTest, launch, GRIP_ASSIST } from './physics/measure.js';

const G = 9.81;
const FLAT = { mu: 1, roll: 1, name: 'asphalt' };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// 레이싱 라인: 길 안에서 가장 덜 꺾이는 길(코너 바깥 → 안쪽 → 바깥). off[i] = 중심선에서의 옆 거리
export function racingLine(track, carWidth = 1.8, margin = 0.7) {
  const { samples: S, N, ix, open } = track;
  const lim = Float64Array.from(S, (s) => Math.max(0.3, s.hw - carWidth / 2 - margin));
  let off = new Float64Array(N);
  const px = new Float64Array(N), py = new Float64Array(N);
  const put = (i) => { px[i] = S[i].x + S[i].nx * off[i]; py[i] = S[i].y + S[i].ny * off[i]; };
  for (let i = 0; i < N; i++) put(i);
  for (const st of [16, 8, 4, 2, 1]) {                                    // 큰 간격으로 먼저 잡고 점점 촘촘하게
    const iters = N > 6000 ? (st >= 4 ? 90 : 60) : st >= 4 ? 180 : 120;
    for (let it = 0; it < iters; it++) for (let i = open ? 2 : 0; i < (open ? N - 2 : N); i++) {
      const a = ix(i - 2 * st), b = ix(i - st), c = ix(i + st), d = ix(i + 2 * st);
      // 꺾임(2차 차이)을 가장 고르게 하는 위치 + 살짝 짧은 길 쪽으로
      const mx = (-px[a] + 4 * px[b] + 4 * px[c] - px[d]) / 6 * 0.93 + (px[b] + px[c]) / 2 * 0.07;
      const my = (-py[a] + 4 * py[b] + 4 * py[c] - py[d]) / 6 * 0.93 + (py[b] + py[c]) / 2 * 0.07;
      const o = (mx - S[i].x) * S[i].nx + (my - S[i].y) * S[i].ny;
      off[i] += (clamp(o, -lim[i], lim[i]) - off[i]) * 0.6;
      put(i);
    }
  }
  const len = new Float64Array(N), k = new Float64Array(N), h = new Float64Array(N);
  for (let i = 0; i < N; i++) { const j = ix(i + 1); len[i] = Math.max(0.05, Math.hypot(px[j] - px[i], py[j] - py[i])); }
  for (let i = 0; i < N; i++) { const a = ix(i - 1), b = ix(i + 1); h[i] = Math.atan2(py[b] - py[a], px[b] - px[a]); }
  for (let i = 0; i < N; i++) { const a = ix(i - 2), b = ix(i + 2); k[i] = wrap(h[b] - h[a]) / (len[a] + len[ix(i - 1)] + len[i] + len[ix(i + 1)]); }
  return { x: px, y: py, off, len, k, h };
}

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
  for (let pass = 0; pass < 2; pass++) {
    for (let q = N * 2 - 1; q >= 0; q--) {                                    // 뒤에서부터: 다음 코너 전에 줄일 수 있는 만큼
      const i = q % N, j = ix(i + 1), vj = v[j];
      if (j === i) continue;
      const used = Math.min(1, vj * vj * Math.abs(line.k[i]) / latAt(i, vj));
      const b = (env.brk(vj) * mu[i] * use * Math.max(0.35, 1 + S[i].kv * vj * vj / G)) * Math.sqrt(Math.max(0.05, 1 - used * used)) + G * S[i].sl;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * Math.max(0.5, b) * line.len[i]));
    }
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
  return { v, time: T };
}

export class Bot {
  constructor(track, p, { use = 0.94, line, env } = {}) {
    this.track = track; this.p = p;
    this.line = line || racingLine(track, p.width);
    this.env = env || envelope(p);
    this.setPace(use);
    this.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.i = 0; this.kF = 0; this.shift = 0;                                   // shift: 라인에서 옆으로 비켜 달리는 거리(m, + 왼쪽). 다른 차를 피할 때(race.js)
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
    const S = track.samples[j], room = Math.max(0.2, S.hw - 1.25), sh = this.shift ? clamp(line.off[j] + this.shift, -room, room) - line.off[j] : 0;
    const tx = line.x[j] + S.nx * sh - car.x, ty = line.y[j] + S.ny * sh - car.y, L = Math.hypot(tx, ty);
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
    const e = Math.min(this.plan.v[best], this.plan.v[ahead], done) - car.forward;
    const thr = e > 0 ? clamp(0.25 + e * 0.55, 0, 1) : clamp(0.25 + e * 0.5, 0, 0.25), brk = e < -0.6 ? clamp((-e - 0.6) * 0.45, 0, 1) : 0;
    inp.throttle += clamp((brk > 0.05 ? 0 : thr) - inp.throttle, -8 * dt, 6 * dt);
    inp.brake += clamp(brk - inp.brake, -10 * dt, 8 * dt);
    return inp;
  }
}
