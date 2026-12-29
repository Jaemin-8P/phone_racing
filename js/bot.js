// 봇 드라이버: 레이싱 라인을 찾고, 코너마다 낼 수 있는 속도를 계산해서, 사람과 똑같은 입력(핸들·악셀·브레이크)으로 달린다.
// 차 × 맵 랩타임 표(강점·추천 차)와 봇 상대에 같이 쓴다. 물리를 속이지 않는다(사람이 쓰는 보조장치만 사용).
// 아래쪽 Driver(32차)는 멀티플레이의 봇이다. 둘레의 차를 보고 피하고, 막히면 줄이고, 성격마다 다르게 달린다
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { brakeTest, cornerTest, launch, GRIP_ASSIST } from './physics/measure.js';
import { CARS, applyTire } from './data/cars.js';
import { makeAssists } from './assists.js';
import { LIMITS } from './data/stats.js';
import { aceDrive, aceKit, pilot } from './ace.js';

const SWAY = 0.35;      // 옆으로 비킬 때 쓰는 가속도: 타이어가 버티는 한계의 35%까지. 시속 200에서 이보다 급하게 꺾으면 차가 휘청거려서 시속 30~80을 잃는다(34차에 재 봄)
const G = 9.81, ZERO = new Float64Array(1);
const STEP = 1 / 1000;
// 드리프트로 도는 코너: 반경 r(m)보다 급하게 ang(rad) 넘게 꺾이는 곳. A: 미끄러지며 안쪽으로 휘는 세기를 그 차 드리프트 한계(env.slide)의 몇 배로 볼지, W: 앞뒤 이만큼(m)의 평균 굽음으로 빠르기를 정한다(짧은 코너는 길을 넓게 써서 잘라 가고, 긴 유턴은 그럴 수 없다), max: 이 속도(m/s)까지만, on: 옆으로 드리프트 한계의 몇 배를 버텨야 하는 자리부터 거는지
// link: 드리프트 코너에서 gap(m) 안에 반대로 굽는 곳. 조금 완만해도(반경 r, 각 ang) 미끄러진 채로 이어서 돈다. left: 앞 코너가 이만큼(rad) 남았을 때부터, look: 몇 초 앞에 있는 코너까지 이을지
// hair: 봇이 드리프트로 도는 급한 U턴(반경 r, 각 ang). per(m)마다 한 번쯤만 하게 할 수도 있다(0이면 전부). 40차에는 보정이 없어져서 U턴마다 1초씩 느려 1100m에 한 번만 했는데, 41차에 뒷바퀴가 밀어 주게 된 뒤로는 거의 안 느려서 전부 한다
export const DR = { k0: 1 / 100, all: 0, r: 70, ang: 0.6, A: 0.8, W: 8, max: 60, on: 0.8, link: { r: 90, ang: 0.25, gap: 45, left: 0.15, look: 0.4 }, hair: { r: 34, ang: 1.6, per: 0 } };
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
const SHAPE = { std: [-0.95, 0.95, -0.95, 0.5], late: [-0.98, 0.95, -0.2, 0.72], inout: [0.75, 0.95, -0.98, 0.3], inside: [0.72, 0.92, 0.55, 0.5], outside: [-0.95, -0.5, -0.95, 0.5], drift: [-0.6, 0.35, -0.6, 0.5] };      // drift(41차): 옆으로 누운 차는 폭이 두 배가 넘어서, 안쪽 벽에서 멀찍이 떨어져 돈다
// 코너마다 가고 싶은 옆 자리: { w 세기, y 옆 자리 }
export function shapeOf(track, kind, lim) {
  const S = track.samples, N = track.N, sp = track.spacing, w = new Float64Array(N), y = new Float64Array(N);
  for (const c of corners(track)) {
    const q = SHAPE[typeof kind === 'function' ? kind(c) : kind]; if (!q) continue; const n = Math.max(1, c.b - c.a), P = clamp(c.d0 * 0.3, 2, 30) / sp, Q = clamp(c.d1 * 0.3, 2, 30) / sp, big = clamp(c.ang / 0.7, 0.35, 1);
    const pull = (from, to, ramp, u, k) => { for (let j = Math.floor(from - ramp); j <= to + ramp; j++) { if (track.open && (j < 2 || j > N - 3)) continue; const f = j < from ? 1 - (from - j) / ramp : j > to ? 1 - (j - to) / ramp : 1; if (f <= 0) continue; const i = track.ix(j); w[i] += k * f; y[i] += k * f * u * c.g * lim[i]; } };
    pull(c.a - P, c.a - P * 0.1, Math.max(2, P * 0.5), q[0], clamp(c.d0 / 25, 0.15, 1) * big); pull(c.a + n * (q[3] - 0.05), c.a + n * (q[3] + 0.05), Math.max(2, n * 0.12), q[1], 1.2 * big); pull(c.b + Q * 0.1, c.b + Q, Math.max(2, Q * 0.5), q[2], clamp(c.d1 / 25, 0.15, 1) * big);
  }
  for (let i = 0; i < N; i++) if (w[i] > 0) y[i] /= w[i]; return { w, y };
}
// base 라인을 그 모양으로 당긴다. kind: 모양 이름 또는 코너마다 고르는 함수, hard: 얼마나 세게(0.01 빠르기 위주, 0.05 모양이 눈에 띄게)
export function shapeLine(track, base, kind, hard = 0.05, width = 1.9, margin = 0.7) {
  const N = track.N, sp = track.spacing, lim = room(track, width, margin), { w, y } = shapeOf(track, kind, lim);
  // 빠른 곳에서는 길게, 느린 곳에서는 짧게 휘어야 하므로 그 자리의 빠르기를 어림한다
  const v = Float64Array.from(base.k, (k) => Math.min(60, Math.sqrt(15 / Math.max(1e-4, Math.abs(k))))); for (let p = 0; p < 2; p++) { for (let q = N * 2 - 1; q > 0; q--) { const i = q % N, j = track.ix(i + 1); if (j !== i) v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 22 * base.len[i])); } for (let q = 0; q < N * 2; q++) { const i = q % N, j = track.ix(i + 1); if (j !== i) v[j] = Math.min(v[j], Math.sqrt(v[i] ** 2 + 12 * base.len[i])); } }
  for (let i = 0; i < N; i++) if (w[i] > 0) { w[i] *= hard * (2 * Math.PI * sp / clamp(v[i] * 1.6, 26, 120)) ** 4; }
  return smooth(track, Float64Array.from(base.off), lim, 0.04, () => (N > 6000 ? 50 : 100), { w, y });
}
// 레코드 라인: 코너 바깥 → 안쪽 → 바깥. off[i] = 중심선에서의 옆 거리. 33차: 길을 넓힌 뒤로 안쪽에만 붙던 것을 고쳐서 6~11% 빨라졌다
export function racingLine(track, carWidth = 1.8, margin = 0.7) {
  const N = track.N, base = smooth(track, new Float64Array(N), room(track, carWidth, margin), 0.02, (st) => (N > 6000 ? (st >= 4 ? 90 : 60) : st >= 4 ? 180 : 120)); return shapeLine(track, base, 'std', 0.01, carWidth, margin);
}
// 스타일마다 다른 라인. 맵마다 한 번씩만 만들어 여럿이 나눠 쓴다
export const styleLine = (track, base, kind) => { const M = (track.styles ||= {}); return (M[kind] ||= shapeLine(track, base, kind)); };
// 드리프트하는 봇의 라인(41차): 급한 U턴에서만 안쪽을 비우고, 나머지는 레코드 라인 그대로
const driftLine = (track, base) => { const M = (track.styles ||= {}), S = track.samples; return (M.drift ||= shapeLine(track, base, (c) => { let m = 0; for (let j = c.a; j <= c.b; j++) m = Math.max(m, Math.abs(S[track.ix(j)].curv)); return c.ang > DR.hair.ang * 0.9 && m > 1 / DR.hair.r ? 'drift' : null; }, 0.05)); };

// 차의 한계를 직접 재서 만든 표(34차). 그전에는 핸들을 절반만 꺾었을 때를 한계로 봐서, 끝까지(Shift) 꺾으면 옆으로 25~30% 더 버티는 것을 안 쓰고 느리게 돌았다
// lat: 끝까지 꺾었을 때 최대 횡가속도, half: 절반일 때, steer(v, a): 그 속도에서 옆으로 a만큼 버티려면 핸들을 얼마나(0~1) 꺾어야 하는지, acc·brk: 최대 가속·제동(모두 m/s²)
const VK = [30, 50, 70, 90, 120, 150, 190, 230, 280], SK = [0.12, 0.25, 0.38, 0.5, 1], BKV = [60, 120, 200];
const pick = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[ys.length - 1]; };
export function measureLimits(p) {
  const corner = (kmh, s) => { const v0 = kmh / 3.6, car = launch(p, v0); let sum = 0, n = 0; for (let i = 0; i < 2600; i++) { const a0 = Math.atan2(car.vy, car.vx); car.step(0.001, { throttle: clamp(0.25 + (v0 - car.speed) * 0.5, 0, 1), brake: 0, steer: Math.min(s, i * 0.004), handbrake: 0 }, GRIP_ASSIST, () => FLAT); if (i > 1400) { sum += Math.abs(wrap(Math.atan2(car.vy, car.vx) - a0)) / 0.001 * car.speed; n++; } } return sum / n; };
  const acc = []; { const car = launch(p); let pv = 0, next = 10 / 3.6, tp = 0; for (let i = 0; i < 60000; i++) { car.step(0.001, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, GRIP_ASSIST, () => FLAT); if (car.forward >= next) { acc.push((car.forward - pv) / (i * 0.001 - tp + 1e-6)); pv = car.forward; tp = i * 0.001; next += 10 / 3.6; } } }
  const r2 = (x) => +x.toFixed(2); return { sig: sigOf(p), tab: VK.map((v) => SK.map((s) => r2(corner(v, s)))), acc: acc.map(r2), brk: BKV.map((v) => r2((v / 3.6) ** 2 / 2 / Math.max(1, brakeTest(p, v)))), dr: r2(slideTest(p)) };
}
// 드리프트를 걸고 핸들을 끝까지 꺾은 채 버틸 때 가는 길이 휘는 세기(m/s², U턴을 도는 빠르기인 시속 70·90의 평균)
export function slideTest(p) {
  if (!p.handbrake || p.cls === 'formula') return 0; const A = { ...makeAssists(true, p), kickMax: 0 }; let sum = 0;
  for (const kmh of [70, 90]) { const v0 = kmh / 3.6, car = launch(p, v0); let a = 0, n = 0; for (let i = 0; i < 2600; i++) { const h = Math.atan2(car.vy, car.vx); car.step(STEP, i < 260 ? { throttle: 0.3, brake: 0, steer: -1, handbrake: 1 } : { throttle: 1, brake: 0, steer: -1, handbrake: 0 }, A, () => FLAT); const s = Math.hypot(car.vx, car.vy), q = v0 / Math.max(1, s); if (i > 1300) { a += Math.abs(wrap(Math.atan2(car.vy, car.vx) - h)) / STEP * s; n++; } car.vx *= q; car.vy *= q; car.vHold = null; } sum += a / n / 2; }
  return sum;
}
export const sigOf = (p) => Math.round(p.tire.mu * 1e4) + Math.round((p.mass + (p.driverMass || 0)) * 10) + Math.round(p.torqueCurve.reduce((a, [, t]) => a + t, 0)) * 3 + Math.round((p.ClA || 0) * 100) + Math.round((p.turn || 0) * 10) * 7;      // 차 값이 바뀌었는지 알아보는 번호
// M: 미리 재 둔 표(js/data/stats.js의 LIMITS). 값이 다른 차면 그 자리에서 잰다(0.3초쯤)
export function envelope(p, M = Object.values(LIMITS).find((m) => m.sig === sigOf(p)) || measureLimits(p)) {
  const { tab, acc, brk, dr = 28 } = M, half = tab.map((r) => r[3]), full = tab.map((r) => r[4]);
  const need = (r, a) => { let z = 0, b = 0; for (let i = 0; i < SK.length; i++) { if (a <= r[i]) return z + (SK[i] - z) * (a - b) / Math.max(0.1, r[i] - b); z = SK[i]; b = r[i]; } return 1 + (a - b) * 0.1; };
  return {
    turn: p.turn ?? 0, slide: dr, half: (v) => pick(VK, half, v * 3.6), lat: (v) => pick(VK, full, v * 3.6), brk: (v) => pick(BKV, brk, v * 3.6),
    acc: (v) => { const i = v * 3.6 / 10, a = Math.floor(i); if (a >= acc.length) return 0.02; const y0 = acc[a], y1 = acc[a + 1] ?? 0.02; return y0 + (y1 - y0) * (i - a); },
    steer: (v, a) => { const x = v * 3.6; if (x <= VK[0]) return need(tab[0], a); for (let i = 1; i < VK.length; i++) if (x <= VK[i]) { const f = (x - VK[i - 1]) / (VK[i] - VK[i - 1]); return need(tab[i - 1], a) * (1 - f) + need(tab[i], a) * f; } return need(tab[VK.length - 1], a); },
  };
}

// 라인을 따라 각 지점에서 낼 수 있는 최고 속도. use: 옆으로 버티는 한계의 몇 %까지 쓸지(1 = 전부), ub: 브레이크는 몇 %까지
// 코너 앞에서 가장 늦게 줄이기 시작하고, 줄이면서 꺾어 들어가고(트레일 브레이크), 꼭짓점부터 밟으며 나가는 속도가 나온다
// 돌려주는 값: v 목표 속도, top 엔진 힘이 모자란 것은 빼고 코너와 브레이크만 따진 속도(앞차 뒤에서 더 빨라졌을 때 쓴다), a 그 자리의 가속(−는 감속), time 한 바퀴 시간
export function speedPlan(track, line, env, p, use = 0.95, ub = Math.min(0.97, use)) {
  const { samples: S, N, ix, open } = track, v = new Float64Array(N), mu = new Float64Array(N), A = env.turn * 0.9;
  for (let i = 0; i < N; i++) {
    const sf = track.surfaceAt(i, line.x[i], line.y[i]);
    mu[i] = sf.mu * (sf.mu < 0.85 ? p.slick ?? 1 : 1) * (sf.rough ? 1 - sf.rough * clamp((0.13 - (p.clearance ?? 0.13)) / 0.06, 0, 1) * 0.35 : 1);
  }
  const nf = (i, vv) => Math.max(0.35, 1 + S[i].kv * vv * vv / G), latAt = (i, vv) => (env.lat(vv) * mu[i] * use + G * Math.max(0, -S[i].bk * Math.sign(line.k[i])) * 0.9) * nf(i, vv);      // 안쪽으로 기운 길(뱅크)은 그만큼 더 버틴다
  // 옆으로 버티는 데 타이어를 얼마나(0~1) 쓰는지. 핸들을 끝까지 꺾을 때 더해지는 회전 보조(A)는 타이어를 안 쓴다
  const share = (i, vv) => { const h = A * Math.min(1, mu[i]) * Math.min(1, nf(i, vv)); return clamp((vv * vv * Math.abs(line.k[i]) - h) / Math.max(1, latAt(i, vv) - h), 0, 1); };
  for (let i = 0; i < N; i++) { const k = Math.max(1e-5, Math.abs(line.k[i])); let x = 30; for (let n = 0; n < 14; n++) x = Math.min(110, Math.sqrt(latAt(i, x) / k)); v[i] = x; }
  let top = null;
  for (let pass = 0; pass < 2; pass++) {
    for (let q = N * 2 - 1; q >= 0; q--) {                                    // 뒤에서부터: 다음 코너 전에 줄일 수 있는 만큼
      const i = q % N, j = ix(i + 1), vj = v[j]; if (j === i) continue;
      const u = share(i, vj), b = env.brk(vj) * mu[i] * ub * nf(i, vj) * (1 - 0.2 * Math.min(1, u * 4)) * Math.sqrt(Math.max(0.04, 1 - u * u)) + G * S[i].sl;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * Math.max(0.5, b) * line.len[i]));
    }
    top ||= Float64Array.from(v);
    for (let q = 0; q < N * 2; q++) {                                         // 앞에서부터: 가속할 수 있는 만큼
      const i = q % N, j = ix(i + 1), vi = v[i]; if (j === i) continue;
      if (open && i === 0) v[0] = Math.min(v[0], 4);
      const u = share(i, vi), tr = Math.min(env.acc(vi), env.half(vi) * mu[i] * (p.driven === 'all' ? 1 : 0.62) * Math.sqrt(Math.max(0.05, 1 - u * u)));
      v[j] = Math.min(v[j], Math.sqrt(vi * vi + 2 * Math.max(0.05, tr - G * S[i].sl) * line.len[i]));
    }
  }
  let T = 0; for (let i = open ? track.startI : 0; i < (open ? track.finishI : N); i++) T += line.len[i] / v[i];
  const a = new Float64Array(N); for (let i = 0; i < N; i++) { const j = ix(i + 1); a[i] = j === i ? 0 : (v[j] * v[j] - v[i] * v[i]) / 2 / line.len[i]; }
  return { v, top, a, time: T };
}

// 드리프트로 도는 속도 계획(34차, 37차에 더 빠르게). 급한 코너는 미끄러지며 돈다. 이 게임의 드리프트는 안쪽으로 훨씬 잘 파고들어서, 급한 코너는 그립보다 훨씬 빨리 돈다
// z: 자리마다 몇 번째 드리프트 구간인지(+ 왼쪽, − 오른쪽, 0 아님), peak: 그 구간의 가장 급한 굽음(1/m)
// real: 걸릴 시간을 어림할 때(37차) true, 숫자를 주면 드리프트 한계의 그만큼으로 돈다(길에 그리는 라인). use가 고수(0.955)보다 낮으면 드리프트도 그만큼 살살 한다(42차, 제곱근)
export function driftPlan(track, L, env, p, use, ub, real = false, only = DR, turn = 0) {
  const N = track.N, K = L.k, z = new Int16Array(N), k2 = Float64Array.from(K), peak = [0], C = DR.link; let n = 0, side = 0, end = -1e9;      // side·end: 바로 앞 드리프트 코너의 방향과 끝난 자리
  // 앞뒤 W(m)의 평균 굽음에서 드리프트로 낼 수 있는 빠르기를 구하고, 속도 계획이 그 빠르기를 내도록 굽음을 바꿔 적는다
  const W = real ? 9 : DR.W, bent = (i, g) => { let a = 0, d = 0; for (const s of [1, -1]) for (let j = s > 0 ? i : track.ix(i - 1), e = 0; e < W; ) { a += K[j] * L.len[j]; e += L.len[j]; d += L.len[j]; const n = track.ix(j + s); if (n === j) break; j = n; } const k = Math.max(2e-3, a * g / d), A = env.slide * Math.sqrt(Math.min(1, use / 0.955)) * (typeof real === 'number' ? real : DR.A); return g * env.lat(Math.min(75, Math.sqrt(A / k))) * use * k / A; };
  const all = []; for (let i = 0; i < N; i++) { if (Math.abs(K[i]) < DR.k0 || (track.open && i < 3)) continue; const g = Math.sign(K[i]); let j = i, a = 0, m = 0; while (j < N && K[j] * g > DR.k0) { a += K[j] * g * L.len[j]; m = Math.max(m, K[j] * g); j++; } const big = a > only.ang && m > 1 / only.r, link = only === DR && !big && g === -side && (i - end) * track.spacing < C.gap && a > C.ang && m > 1 / C.r; if (big || link) { all.push([i, j, g, m]); side = g; end = j; } i = j; }
  const step = only.per ? Math.max(1, Math.ceil(all.length / Math.max(2, Math.round(N * track.spacing / only.per)))) : 1; all.forEach(([a, b, g, m], q) => { if ((q + turn) % step) return; n++; peak[n] = m; for (let i = a; i < b; i++) { z[i] = g * n; k2[i] = bent(i, g); } });      // turn: 봇마다 다른 U턴을 고르게
  return { z, peak, n, plan: speedPlan(track, { ...L, k: k2 }, env, p, use, ub) };
}

export class Bot {
  constructor(track, p, { use = 0.97, line, env, plan } = {}) {
    this.track = track; this.p = p;
    this.line = line || racingLine(track, p.width);
    this.env = env || envelope(p); this.pedal = p.brakeTorque / p.wheelRadius / (p.mass + (p.driverMass ?? 75));      // 브레이크를 끝까지 밟았을 때의 감속(타이어 한계 전)
    this.use = use; if (plan) this.plan = plan; else this.setPace(use);
    this.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.i = 0; this.way = null; this.wayV = 0; this.push = 1; this.over = 1; this.cap = Infinity; this.panic = false; this.wall = null; this.e = 0;      // cap: 이보다 빨리 달리지 않는다(앞이 막혔을 때, m/s), e: 라인에서 벗어난 거리(+ 왼쪽)
  }
  setPace(use) { this.use = use; this.plan = speedPlan(this.track, this.line, this.env, this.p, use); }
  // 매 프레임(약 1/60초) 호출 → 사람 입력과 같은 모양의 { throttle, brake, steer, handbrake }
  drive(car, dt) {
    if (this.R) return aceDrive(this, car, dt);      // 페이커(40차)는 자기 방식으로 몬다
    const { track, line, inp, p, env, plan: P } = this, N = track.N;
    let best = this.i, bd = Infinity;
    for (let n = -4; n <= 30; n++) { const j = track.ix(this.i + n), d = (line.x[j] - car.x) ** 2 + (line.y[j] - car.y) ** 2; if (d < bd) { bd = d; best = j; } }
    if (bd > 900) best = track.nearest(car.x, car.y);
    this.i = best;
    const v = Math.max(car.speed, 2), dir = car.speed > 4 ? Math.atan2(car.vy, car.vx) : car.psi, h = line.h[best], at = (m) => { let j = best, a = 0; while (a < m) { a += Math.max(0.05, line.len[j]); const q = track.ix(j + 1); if (q === j) break; j = q; } return j; };
    // 핸들: 앞길이 휜 만큼 미리 꺾고, 라인에서 벗어난 거리와 방향을 되돌린다. way: 둘레 차를 피하는 운전자(Driver)가 정해 준 옆 자리
    const e = this.e = -(car.x - line.x[best]) * Math.sin(h) + (car.y - line.y[best]) * Math.cos(h), eh = wrap(dir - h), kf = line.k[at(v * 0.13)], w = Math.min(clamp(5.2 - v * 0.03, 3.2, 5), 1 + v * 0.4);      // w: 라인으로 돌아가는 급하기. 아주 느릴 때는 살살(37차: 출발하자마자 핸들을 끝까지 꺾었다)
    // 비켜 갈 자리는 지금·조금 뒤·그다음 세 곳에서 보고, 그 사이의 기울기와 휜 정도까지 미리 맞춘다(한 곳만 멀리 보면, 옆에 아직 차가 있는데 먼저 돌아온다)
    let goal = 0, tilt = 0, bow = 0; if (this.way) { const ds = Math.max(2, v * 0.16), y = [0, 1, 2].map((q) => { const n = at(v * 0.05 + ds * q); return this.way(n) - line.off[n]; }); goal = y[0]; { const m = Math.min(0.35, 8 / v); tilt = clamp((y[1] - y[0]) / ds + this.wayV / v, -m, m); } bow = clamp((y[2] - 2 * y[1] + y[0]) / (ds * ds), -8 / (v * v), 8 / (v * v)); }
    const kl = goal ? kf / Math.max(0.55, 1 - kf * goal) : kf, G = this.wall; let k = kl + bow - 1.7 * w / v * (Math.sin(eh) - tilt) - w * w / (v * v) * clamp(e - goal, -2.5, 2.5);
    if (G) k = -G.g * 0.97 * env.lat(v) * track.surfaceAt(best, car.x, car.y).mu / (v * v);      // 길 밖으로 나가기 전에 멈추는 쪽으로 핸들을 돌린다
    const mu = track.surfaceAt(best, car.x, car.y).mu, most = env.lat(v) * mu, lim = Math.max(v * v * Math.abs(kl), most * clamp(1.35 - v * 0.0125, 0.8, 1)), a = v > 28 ? clamp(v * v * k, -lim, lim) : v * v * k, aa = Math.abs(a);      // 36차: 시속 100이 넘으면 자리를 바로잡느라 핸들을 끝까지 꺾지 않는다(앞이 밀리고 차가 돌아가서 더 못 돈다)
    const want = car.speed < 5 ? clamp(-p.wheelbase * k / (car.steerLimit || p.maxSteer), -1, 1) : -clamp(Math.sign(a) * env.steer(v, aa / Math.max(0.3, mu)) + (p.cls === 'formula' ? 0.2 : 0.3) * (v * k - car.r) * v / most, -1, 1);
    inp.steer += clamp(want - inp.steer, -12 * dt, 12 * dt);
    // 속도: 계획이 원하는 감속을 그대로 밟고(브레이크 밟을 때를 놓치지 않게), 어긋난 만큼 더한다. 꺾고 있을 때는 옆으로 버틸 힘을 남기고 밟는다
    const n = at(v * 0.07), done = track.open && best > track.finishI + 4, go = (q) => Math.min(P.top[q], P.v[q] * this.over) * this.push, goalV = done ? 0 : Math.min(go(n), this.cap), ev = goalV - car.forward, ap = done ? -8 : this.cap < go(n) - 0.5 ? 0 : P.a[n];
    let thr = 0, br = 0; 
    if (ap < -1.2 || ev < -0.8) {
      const need = -ap - ev * 3.2 - 0.6 * p.CdA * v * v / (p.mass + 75) - 0.6;
      if (need > 0) { const h0 = env.turn * 0.9 * mu, u = clamp((aa - h0) / Math.max(1, most - h0), 0, 0.99); br = Math.min(clamp(need / this.pedal, 0, 1), Math.max(G ? 0.35 : ev < -3 && this.cap < go(n) ? 1 : 0.6, Math.sqrt(1 - u * u) * 1.1 * env.brk(v) * mu / this.pedal)); } else thr = clamp(0.3 + ev * 0.6, 0, 1);      // 브레이크: 앞이 막혔을 때는 끝까지 밟는다. 계획보다 느리면 줄이는 구간에서도 밟는다
    } else thr = clamp(0.35 + ev * 1.6 + Math.max(0, ap) * 0.12, 0, 1);
    if (G) { thr = 0; br = Math.max(br, 0.5 * env.brk(v) * mu / this.pedal); }
    if (this.panic) { thr = 0; br = 1; }      // 바로 앞차가 갑자기 멈췄다
    inp.throttle += clamp((br > 0.02 ? 0 : thr) - inp.throttle, -12 * dt, 8 * dt);
    inp.brake += clamp(br - inp.brake, -14 * dt, 14 * dt);
    return inp;
  }
}

// ── 봇 실력(34차). 33차에는 봇마다 성격이 하나씩 정해져 있었다. 이제는 실력이 높을수록 그 작전들(안쪽 찌르기, 되받아치기, 막기, 속이기, 드리프트…)을 트랙과 상황에 맞게 골라 쓴다
// use·ub: 옆으로 버티는 한계와 브레이크를 몇 %까지 쓰는지, react: 남의 움직임을 알아채는 데 걸리는 시간(초), gap: 지나갈 때 비우는 옆 간격(m), head: 앞차와 두는 시간 간격(초), wait: 출발 반응(초), quick: 옆으로 비키는 빠르기
// sense: 코너마다 작전을 제대로 떠올릴 확률, dare: 앞차와 몇 초 차이까지 안쪽을 찌르는지, cross: 안쪽이 막히면 바깥으로 돌아 되받아치기, round: 빠른 코너에서 바깥으로 지나가기, hold: 뒤차가 붙으면 안쪽 지키기, feint: 반대쪽으로 속이기
// burst: 앞차가 속도를 줄여 막을 때 옆으로 꺾으며 가속하기, give: 안쪽을 내줬을 때 물러나는 정도, drift: 급한 U턴을 미끄러지며 도는 봇일 확률(39차까지는 고수도 했는데, 보정이 없어져서 이제 그립이 더 빠르다), yield: 빠른 차가 붙으면 비켜 준다, oops: 가끔 브레이크를 늦게 밟는다, view: 고속도로에서 몇 초 앞까지 보고 길을 고르는지, pass: 고속도로에서 옆 차보다 이만큼(m/s)까지만 빠르게 지나간다
export const LEVELS = [
  { name: '쉬움', note: '안전하게 달리고, 붙으면 비켜 줘요. 가끔 실수해요', view: 1.8, pass: 16, use: 0.55, ub: 0.53, react: 0.50, gap: 1.1, head: 0.50, wait: 0.35, quick: 0.8, give: 0.08, sense: 0.3, dare: 0.12, cross: 0, round: 0, hold: 0, feint: 0, burst: 0, drift: 0, yield: 1, oops: 1 },
  { name: '보통', note: '추월하고 막기도 하지만 때를 놓칠 때가 있어요', view: 2.7, pass: 27, use: 0.74, ub: 0.72, react: 0.34, gap: 0.8, head: 0.32, wait: 0.2, quick: 1, give: 0.03, sense: 0.6, dare: 0.3, cross: 0.5, round: 1, hold: 0.5, feint: 0.25, burst: 0.5, drift: 0.5 },
  { name: '고수', note: '한계까지 달리고, 상황에 맞는 작전을 골라 써요', view: 4.2, pass: 99, use: 0.955, ub: 0.95, react: 0.20, gap: 0.55, head: 0.20, wait: 0.1, quick: 1.4, give: 0, sense: 1, dare: 0.5, cross: 1, round: 1, hold: 1, feint: 0.6, burst: 1, drift: 0 },
  // 40차. 차도 마찰력도 사람과 똑같다. 라인·브레이크 지점·코너 속도를 계산으로 끝까지 맞추고(js/ace.js), 반응도 가장 빠른 사람만큼 빠르다
  { name: '페이커', note: '사람과 똑같은 차로 실수 없이 한계까지 달려요. 치트는 없어요', ace: 1, view: 6, pass: 99, use: 1.04, ub: 0.95, react: 0.13, gap: 0.5, head: 0.14, wait: 0.05, quick: 1.6, give: 0, sense: 1, dare: 0.65, cross: 1, round: 1, hold: 1, feint: 0.7, burst: 1, drift: 0 },
];
// 슬립스트림(32차): 앞차 바로 뒤에서는 공기 저항이 준다. gap 앞차 뒤끝까지(m), side 옆으로 어긋난 거리(m), v 앞차 속도(m/s). 돌려주는 값: 줄어드는 비율(최대 0.35)
export const towOf = (gap, side, v) => (gap > 42 || gap < -0.5 || v < 14 ? 0 : 0.35 * (1 - clamp(gap - 4, 0, 38) / 38) * clamp((2.3 - side) / 1.6, 0, 1) * clamp((v - 14) / 12, 0, 1));
// 사람 차용: 둘레 차들(boxes: x, y, psi, vx, vy, g) 가운데 바로 앞을 달리는 차를 찾는다
export function slipstream(car, boxes) {
  const c = Math.cos(car.psi), n = Math.sin(car.psi); let k = 0;
  for (const o of boxes) { if (o.ghost) continue; const dx = o.x - car.x, dy = o.y - car.y, al = dx * c + dy * n; if (al < 2 || al > 50 || Math.cos(o.psi - car.psi) < 0.94) continue; k = Math.max(k, towOf(al - (o.g.L + car.p.length) / 2, Math.abs(-dx * n + dy * c), Math.hypot(o.vx, o.vy))); }
  return k;
}

// 드리프트로 도는 차인지: 사이드가 있고, F1 서킷을 달리는 서킷차가 아니다
const slides = (p, track) => !!p.handbrake && p.cls !== 'formula' && (DR.all || !(p.feel === 'circuit' && track.def.cls === 'f1'));
// 봇 빠르기 맞추기(37차): 같은 난이도의 봇은 어떤 차를 타든, 드리프트를 하든 안 하든, ref 차로 달렸을 때와 한 바퀴 시간이 같아지게 쓰는 힘(use)을 정한다. 그전에는 차와 드리프트 때문에 한 바퀴에 7~18%까지 벌어졌다
const HAIR = (p) => (p.driven === 'front' ? 0.05 : 0.21);      // 드리프트로 도는 U턴마다 어림한 것보다 더 걸리는 시간(초). 42차에 차 15대 × 맵 6개의 급한 U턴에서 잰 평균
function match(track, line, envs, level, car, ref, drift) {
  const key = `${level}|${car}|${ref}|${drift ? 1 : 0}`, M = (envs.match ||= {}); if (M[key]) return M[key]; const T = LEVELS[level], time = (k, u, dr) => lapOf(track, line, envs, level, k, u, dr);
  const t = time(ref, T.use, false);      // 맞출 시간: 이 난이도로 모는 ref 차
  let u = T.use, a = 0.4, t0 = time(car, u, drift); for (let n = 0; n < 3 && Math.abs(t0 / t - 1) > 0.002; n++) { const v = clamp(u * (t0 / t) ** (1 / a), 0.4, 0.97); if (Math.abs(v - u) < 0.002) break; const t1 = time(car, v, drift); a = clamp(Math.log(t0 / t1) / Math.log(v / u), 0.12, 0.6); u = v; t0 = t1; }
  return (M[key] = u);
}
// 그 차를 그 난이도로 몰 때 걸리는 시간(어림). u: 쓰는 힘, dr: U턴을 드리프트로 도는지
function lapOf(track, line, envs, level, k, u, dr) {
  const M = (envs.match ||= {}), T = LEVELS[level], id = `${k}|${u.toFixed(3)}|${dr ? 1 : 0}|${level}`; if (M[id]) return M[id]; const p = (M[k] ||= applyTire({ ...CARS[k], tire: { ...CARS[k].tire } }, 'semi')), e = (envs[k] ||= envelope(p)), ub = Math.min(0.97, T.ub * Math.sqrt(u / T.use));
  let plan = null, more = 0; if (dr) { const d = driftPlan(track, driftLine(track, line), e, p, u, ub, true, DR.hair); if (d.n) { plan = d.plan; more = HAIR(p) * d.n; } } return (M[id] = (plan || speedPlan(track, line, e, p, u, ub)).time + more);
}
// 봇이 드리프트할 만한 급한 U턴이 이 맵에 몇 군데 있는지(40차부터 드리프트는 급한 U턴에서만 한다)
function hairpins(track, line, envs, k) { const M = (envs.match ||= {}); if (M.hair === undefined) { const p = applyTire({ ...CARS[k], tire: { ...CARS[k].tire } }, 'semi'); M.hair = driftPlan(track, line, (envs[k] ||= envelope(p)), p, 0.9, 0.9, true, DR.hair).n; } return M.hair; }

export class Driver {
  // line: 레코드 라인. 혼자일 때는 가장 빠른 라인(own)으로 달리고, 추월하거나 막을 때는 안쪽(inside)·늦은 꼭짓점(late)·바깥(outside) 라인으로 갈아탄다
  // info: { id, car, level 0~2, ref 빠르기를 맞출 차(사람이 고른 차, 없으면 안 맞춤), use(시험할 때만) }
  constructor(info, track, line, envs) {
    const p = applyTire({ ...CARS[info.car], tire: { ...CARS[info.car].tire } }, 'semi'), T = this.T = { ...LEVELS[info.level ?? 2] }, env = (envs[info.car] ||= envelope(p)), r = () => Math.random() * 2 - 1; this.id = info.id; this.p = p; this.env = env; this.car = new Car(p); this.track = track; this.base = line; this.C = corners(track);
    if (T.ace) this.master(info, track, line, env, p); else {
    const lv = info.level ?? 2, can = slides(p, track) && (info.drift !== undefined || (T.drift > 0 && hairpins(track, line, envs, info.car) > 0)), dr = (info.drift ?? Math.random() < T.drift) && can; this.drifts = dr;
    T.use = info.use ?? Math.min(0.97, (info.ref ? match(track, line, envs, lv, info.car, info.ref, dr) : T.use) * (1 + (info.ref ? 0.012 : 0.023) * r())); T.dare *= 1 + 0.2 * r(); T.react *= 1 + 0.12 * r(); { const brk = (u) => Math.min(0.97, T.ub * (info.ref ? Math.sqrt(u / LEVELS[lv].use) : 1)), g = dr && info.ref ? Math.max(T.use, Math.min(match(track, line, envs, lv, info.car, info.ref, false), LEVELS[lv].use)) : T.use; this.uD = [T.use, brk(T.use)]; this.uG = [g, brk(g)]; [this.use, this.ub] = this.uD; }      // 같은 실력끼리도 조금씩 다르다
    this.L = { own: T.yield ? styleLine(track, line, 'outside') : dr ? driftLine(track, line) : line, inside: styleLine(track, line, 'inside'), late: styleLine(track, line, 'late'), outside: styleLine(track, line, 'outside') }; this.P = {}; this.D = {}; this.Z = {};
    for (const k in this.L) { this.P[k] = speedPlan(track, this.L[k], env, p, ...this.uG); if (this.drifts) this.zones(k); } if (this.drifts && !this.Z.own.n) this.drifts = false;      // 급한 U턴이 없는 맵에서는 그립으로만
    this.key = 'own'; this.bot = new Bot(track, p, { use: T.use, line: this.L.own, env, plan: this.P.own }); }
    this.wait = T.wait + Math.random() * 0.1; this.acc = 0; this.idx = 0; this.done = false; this.lapT = null; this.best = null; this.near = new Map(); this.seen = new Map(); this.side = []; this.ahead = []; this.behind = []; this.keep = []; this.bot.way = (j) => this.lane(j); this.t = 0; this.assist = this.drifts ? { ...makeAssists(true, p), kickMax: 0 } : GRIP_ASSIST;      // kickMax 0: 악셀을 뗐다 밟는 것만으로는 드리프트가 안 걸리게(36차). 코너 도중에 저절로 걸리면 핸들을 놓고 똑바로 갔다
    this.clear();
  }
  // 페이커의 준비: 그 맵에서 가장 빠른 라인과 자리마다 낼 수 있는 속도(js/ace.js)
  master(info, track, line, env, p) {
    const T = this.T, lim = room(track, 1.9, 0.5), { L, P, R } = aceKit(track, line, p, info.car, sigOf(p), (k) => { const q = shapeOf(track, k, lim); for (let i = 0; i < track.N; i++) q.w[i] *= 0.004; return q; });
    this.drifts = false; this.L = L; this.P = P; this.D = {}; this.Z = {}; this.uD = this.uG = [T.use, T.ub]; [this.use, this.ub] = this.uG; this.key = 'own'; this.bot = new Bot(track, p, { use: 0.97, line: L.own, env, plan: P.own }); this.bot.R = R;
  }
  clear() { this.goal = 0; this.shift = 0; this.sv = 0; this.stuck = 0; this.back = 0; this.hold = 0; this.home = 0; this.lane0 ??= null; this.homeT = 0; this.rest = 0; this.slip = 0; this.slipIn = 14 + Math.random() * 16; this.follow = 0; this.squeeze = 0; this.pull = 0; this.dr = null; this.uturn = null; this.wrongT = 0; this.pick = null; this.plan = null; this.planT = 0; this.drRest = 1; this.slideOn = this.drifts; this.tac = null; this.asked = null; this.fake = null; this.cn = -1; this.moved = null; this.movedT = 0; this.dice = [0, 0, 0, 0].map(Math.random); this.held = 0; this.car.tow = 0; this.near.clear(); this.seen.clear(); this.side.length = this.ahead.length = this.behind.length = this.keep.length = 0; this.inp = null; this.key = 'own'; this.bot.line = this.L.own; this.bot.plan = this.slideOn ? this.D.own : this.P.own; [this.use, this.ub] = this.slideOn ? this.uD : this.uG; this.lows = new Map(); }
  place(s) { this.t = 0; this.lane0 = this.track.lateral(s.i, s.x, s.y); this.car.reset(s.x, s.y, s.psi); this.car.z = s.z; this.idx = this.bot.i = s.i; this.clear(); this.shift = this.goal = this.track.lateral(s.i, s.x, s.y) - this.bot.line.off[s.i]; }
  // 라인 갈아타기: 지금 있는 자리에서 새 라인으로 부드럽게 옮겨 간다(옆으로 벗어난 거리로 바꿔 적고, 그 거리를 천천히 없앤다)
  far(v) { return this.T.sense < 1 && !this.side.length ? 1.6 * clamp((v - 15) / 20, 0, 1) : 0; }      // 쉬움·보통(42차): 옆이 비었으면 빠를수록 길 가장자리에서 더 떨어져서 비킨다. 전에는 시속 130으로 줄이면서 벽 25cm 옆까지 비켰다가 닿았다
  take(k) { if (this.key === k || this.dr) return; const i = this.idx, d = this.bot.line.off[i] - this.L[k].off[i]; this.shift += d; this.goal += d; this.key = k; this.bot.line = this.L[k]; this.bot.plan = this.slideOn ? this.D[k] : this.P[k]; }
  free(j) { const E = this.edge(j, this.car.p.width / 2 + 0.3); return clamp(this.around(j, this.bot.line.off[j] + this.shift), -E, E); }                      // 다른 봇이 보는 내 앞길
  // 지나가기로 한 차 옆에서는 라인이 그쪽으로 휘어도 자리를 지킨다(33차). 앞뒤로는 비스듬히 풀린다
  around(j, y) {
    for (const k of this.keep) { let d = (j - k.a) * this.track.spacing; if (!this.track.open) { const len = this.track.N * this.track.spacing; d = ((d + len / 2) % len + len) % len - len / 2; } const u = d < 0 ? -d : Math.max(0, d - k.n), lim = k.y - k.s * (d < 0 ? k.m : 0.12) * (u < 14 ? u * u / 28 : u - 7); if ((y - lim) * k.s < 0) y = lim; } return y;      // 옆에 갔을 때는 길과 나란하게
  }

  // 둘레의 차들을 '길을 따라 얼마나 앞(+)·뒤(−)인지'와 '길 가운데에서 옆으로 얼마인지'로 바꿔 적는다. 헤어핀에서 바로 옆에 보여도 길로는 먼 차는 여기서 걸러진다
  // 사람처럼 조금 늦게 알아챈다(34차): react초 전에 본 모습에서, 그동안 하던 대로 움직였다고 짐작한 자리를 쓴다. 갑자기 줄이거나 꺾은 것은 그만큼 늦게 안다
  look(others, dt) {
    const { track, car, T } = this, S = track.samples, sp = track.spacing, N = track.N, len = N * sp, s = S[this.idx], a0 = this.idx * sp + (car.x - s.x) * s.tx + (car.y - s.y) * s.ty, v = Math.max(0, car.vx * s.tx + car.vy * s.ty), reach = 40 + v * v / 11, l = car.p.length / 2, w = car.p.width / 2, rel = (x) => { const d = x - a0; return track.open ? d : ((d + len / 2) % len + len) % len - len / 2; };
    this.v = v; this.lat = track.lateral(this.idx, car.x, car.y); this.vl = car.vx * s.nx + car.vy * s.ny; this.side.length = this.ahead.length = this.behind.length = 0;
    for (const o of others) {
      if (o.ghost) continue; let h = o.h ?? this.near.get(o.id); h = o.h !== undefined ? h : h === undefined ? track.nearest(o.x, o.y) : track.nearest(o.x, o.y, h); if (Math.hypot(o.x - S[h].x, o.y - S[h].y) > S[h].hw + 9 && this.t > (this.scan || 0)) { this.scan = this.t + 0.4; h = track.nearest(o.x, o.y); } this.near.set(o.id, h);
      let q = S[h], pos = h * sp + (o.x - q.x) * q.tx + (o.y - q.y) * q.ty, ds = rel(pos); if (ds < -45 || ds > reach) continue;
      let c = Math.min(1, Math.abs(Math.cos(o.psi) * q.tx + Math.sin(o.psi) * q.ty)), la = track.lateral(h, o.x, o.y), va = o.vx * q.tx + o.vy * q.ty, vl = o.vx * q.nx + o.vy * q.ny, X = o.x, Y = o.y, m = this.seen.get(o.id); if (!m || this.t - m.L[m.L.length - 1].t > 0.3) this.seen.set(o.id, (m = { wild: 0, a: 0, L: [] })); m.L.push({ t: this.t, pos, la, va, vl, c });
      { const R = T.react * (Math.abs(ds) < 8 ? 0.6 : 1); while (m.L.length > 1 && m.L[1].t <= this.t - R) m.L.shift(); const p = m.L[0], age = this.t - p.t; if (m.pt !== undefined && p.t > m.pt) m.a += (clamp((p.va - m.pv) / (p.t - m.pt), -26, 8) - m.a) * Math.min(1, (p.t - m.pt) * 9); m.pt = p.t; m.pv = p.va;
        if (age > 0.02) { la = p.la + clamp(p.vl, -3.5, 3.5) * Math.min(age, 0.35); ({ va, vl, c } = p); pos = p.pos + va * age; if (m.a < -4 && va > 0) { const u = Math.min(age, va / -m.a); pos += 0.5 * m.a * u * u; va = Math.max(0, va + m.a * u); } else if (m.a > 2) { pos += 0.5 * m.a * age * age; va += m.a * age; } const g = Math.round(pos / sp); h = track.open ? clamp(g, 0, N - 1) : track.ix(g); q = S[h]; ds = rel(pos); X = q.x + q.nx * la + q.tx * (pos - g * sp); Y = q.y + q.ny * la + q.ty * (pos - g * sp); } }
      const n = Math.sqrt(1 - c * c), hl = o.g.L / 2 * c + o.g.W / 2 * n, hw = o.g.L / 2 * n + o.g.W / 2 * c, off = o.road ? ZERO : (o.drv ? o.drv.bot.line : this.base).off; if (Math.abs(ds) < 26) { const D2 = (X - car.x) ** 2 + (Y - car.y) ** 2 - (la - this.lat) ** 2; ds = Math.sign(ds) * Math.sqrt(Math.max(0, D2)); }      // 굽은 길 안쪽에서는 가운데 선으로 잰 거리보다 훨씬 가깝다
      const roll = o.road ? 0 : (off[track.ix(h + 2)] - off[track.ix(h - 2)]) / (4 * sp) * va; if (o.road) m.wild = 0; else m.wild = Math.max(m.wild * Math.exp(-dt / 3.5), Math.min(4, Math.max(0, Math.min(Math.abs(vl - roll), Math.abs(vl)) - (o.drv ? 1.6 : 0.35) - 0.4 * Math.abs(roll))));      // wild: 라인을 따라가지 않고 옆으로 움직이는 정도(m/s). 막으려고 왔다 갔다 하는 차
      const rest = o.road ? la : la - off[h], e = { id: o.id, drv: o.drv, road: o.road, ds, h, hl, hw, lat: la, va, vl, wild: m.wild, a: m.a, want: o.road ? o.want : la, rel: la - this.bot.line.off[h], gap: Math.abs(ds) - l - hl, apart: Math.abs(la - this.lat) - w - hw, at: o.road ? () => o.want : o.drv ? (j) => o.drv.free(j) : (j) => off[j] + rest };      // at(j): 이 차가 앞으로 j번 자리를 지날 때의 옆 자리. 봇끼리는 서로 어느 라인으로 갈지 안다
      // 옆에 나란히 있는 차 / 앞에 있는 차 / 뒤에서 오는 차
      if (e.gap < 0.6 + Math.max(0, (v - va) * Math.sign(ds)) * 0.2 && e.apart > -0.35) this.side.push(e); else if (ds > 0) this.ahead.push(e); else this.behind.push(e);
    }
    this.ahead.sort((a, b) => a.ds - b.ds); this.behind.sort((a, b) => b.ds - a.ds);
  }
  edge(j, w) { return Math.max(0.3, this.track.samples[j].hw - w); }                      // 차가 길 안에 있을 수 있는 가장 바깥 옆 자리
  // j번 자리에서 지나갈 옆 자리: 지금 라인 + 비킨 거리. 나란히 달리는 차가 있으면 그 차 자리는 비워 둔다(안쪽 차가 먼저다)
  lane(j) {
    const { track, bot } = this, off = bot.line.off[j], w = this.car.p.width / 2, E = this.edge(j, (this.dr ? 2 : w) + 0.3); let y = clamp(this.around(j, off + this.shift), -E, E); let lo = -E - 0.35, hi = E + 0.35;
    if (this.side.length) { let d = j - this.idx; if (!track.open && d < -track.N / 2) d += track.N; if (d * track.spacing < 8 + this.v * 1.1) for (const o of this.side) { const R = o.road ? 1e9 : this.edge(j, o.hw + 0.1), q = clamp(o.at(j), -R, R), q2 = clamp(o.lat + o.vl * clamp(d * track.spacing / Math.max(6, this.v), 0, 0.8), -R - 0.3, R + 0.3), need = w + o.hw + Math.min(0.55, this.T.gap) + (o.va < 3 ? 0.35 : 0); if (o.lat > this.lat) hi = Math.min(hi, q - need, q2 - need); else lo = Math.max(lo, q + need, q2 + need); } }
    if (lo > hi) y = Math.abs(lo) < Math.abs(hi) ? lo : hi; else y = clamp(y, lo, hi); return clamp(y, -E - 0.35, E + 0.35);
  }

  think(dt) {
    if (this.T.ace && !this.hwy && (this.t > 3.5 || (this.v > 9 && !this.ahead.length && !this.side.length && !this.behind.length))) { this.lane0 = null; this.slick(dt); return; }      // 출발하고 3.5초는 자기 줄을 지키며 달린다. 둘레에 아무도 없으면 바로 라인으로 this.bot.local = null;
    this.tactics(dt);
    const { track, bot, car, T, v, ahead, side } = this, S = track.samples, sp = track.spacing, off = bot.line.off, w = car.p.width / 2, l = car.p.length / 2, i = this.idx, busy = Math.sqrt(1 - clamp(-Math.min(bot.plan.a[i], bot.plan.a[track.ix(i + Math.round(v * 0.35 / sp))], bot.plan.a[track.ix(i + Math.round(v * 0.7 / sp))]) / bot.env.brk(Math.max(8, v)), 0, 0.95) ** 2), free = Math.min(bot.plan.v[i], bot.plan.v[track.ix(i + Math.round((6 + v * 0.5) / sp))]), burst = this.tac && this.tac.kind === 'burst', rate = clamp(v * 0.15, 1.3, 4.4) * T.quick * (burst ? 1.35 : 1), aw = clamp(SWAY * bot.env.lat(v), 4, 16) * (track.rain ? 0.72 : 1) * Math.min(1, 0.55 + 0.32 * T.quick) * Math.min(busy, clamp((bot.env.lat(v) * busy * 1.05 - Math.max(Math.abs(bot.line.k[i]), Math.abs(bot.line.k[track.ix(i + Math.round(v * 0.35 / sp))]), Math.abs(bot.line.k[track.ix(i + Math.round(v * 0.7 / sp))])) * v * v) / bot.env.lat(v) / SWAY, 0.3, 1)), ab = (0.35 + 0.42 * this.ub) * bot.env.brk(Math.max(8, v)) * (track.rain ? 0.72 : 1), now = this.lat - off[i], tac = this.tac, attack = tac && (tac.kind === 'dive' || tac.kind === 'round' || burst); let cap = Infinity; let best = null, sway = rate; const L = [];
    if (this.hwy) { [cap, sway] = this.thread(dt, aw, rate, ab); this.keep.length = 0; }      // 고속도로에서는 차들 사이로 지나갈 길을 따로 찾는다
    else {
    // 앞차마다: 언제, 길의 어디에서 따라잡고, 그때 옆으로 얼마나 비켜 있어야 하는지
    for (const o of ahead) {
      const dv = v - o.va, want = Math.max(dv, o.gap < 30 && this.t > 4 ? (free - o.va) * 0.7 : 0), t = want > 0.35 ? Math.max(0, o.gap - 0.4) / want : 1e9; if (t > 5 && !(dv > 0 && dv * dv / 2 / ab > o.gap - 12)) continue;
      const te = Math.min(t, 5), br = o.a < -2 && o.va > 0 ? Math.min(te, -o.va / o.a) : te, e = track.ix(Math.min(o.h + Math.round(Math.max(0, o.va * br + (o.a < -2 ? 0.5 * o.a * br * br : 0)) / sp), track.open ? track.N - 1 : 1e9)), R = this.edge(e, o.hw), still = o.va < 3, odd = clamp(o.wild / 1.2, 0, 1), y = clamp(still ? o.lat + o.vl * Math.min(te, 0.5) : o.at(e) * (1 - odd) + (o.lat + clamp(o.vl, -3, 3) * Math.min(te, 0.9)) * odd, -R - 0.6, R + 0.6);      // 앞차가 브레이크를 밟는 중이면 그만큼 덜 간 자리에서 만난다
      L.push({ o, t, dv, e, y, near: dv > 5 || o.a < -3, need: w + o.hw + T.gap + clamp(dv * 0.018, 0, 0.7) + (still ? 0.5 : 0) + Math.min(0.5, o.wild * 0.25) + (o.drv || o.road || still || Math.abs(S[e].curv) < 1 / 200 ? 0 : clamp(0.4 + te * 0.35, 0, 1.2)), E: this.edge(e, w + 0.25), Eh: this.edge(o.h, w + 0.25), bend: dv > 8 ? this.bendAt(e, clamp(v * 0.3, 6, 18)) : 0 }); if (L.length > 5) break;      // 사람은 코너에서 어디로 갈지 다 알 수 없으니 더 넉넉히 비워 둔다
    }
    // 갈 수 있는 자리들을 견주어 고른다: 라인에서 덜 벗어나고, 하던 대로 가고, 아무와도 안 겹치는 자리. 다음 코너의 안쪽으로 지나가는 편이 조금 더 좋다
    const C = [this.home, this.goal], inn = this.K && this.K.d < v * 4 ? this.K.q.g : 0; for (const k of L) for (const x of k.dv > 8 ? [0.05, Math.min(2.4, k.dv * 0.055), Math.min(4.2, k.dv * 0.085)] : [0.05]) C.push(k.y + k.need + x - off[k.e], k.y - k.need - x - off[k.e]); const wait = T.sense >= 1 && this.follow < 7 && !this.long && !tac;
    for (const c of C) {
      let cost = (this.lane0 !== null ? 3.5 : 0.36) * Math.abs(c - this.home) + 0.3 * Math.abs(c - this.goal), hit = null, late = null;
      for (const k of L) { const my = clamp(off[k.e] + c, -k.E, k.E), pass = Math.sign(my - k.y) || 1; let lack = k.need - Math.abs(my - k.y); if (k.near) lack = Math.max(lack, k.need - (clamp(off[k.o.h] + c, -k.Eh, k.Eh) - k.o.lat) * pass);      // 빨리 다가가는 차는 지금 있는 자리에서도 비켜 있어야 한다(라인이 그 차 쪽으로 휘는 곳)
        const clear = w + k.o.hw + 0.2 - (this.lat - k.o.lat) * pass, r2 = Math.min(rate * 1.35, rate + Math.max(0, (off[k.e] - off[i]) * pass) / Math.max(0.5, k.t)), move = (x, r) => (x > 0 ? (x < r * r / 2 / aw ? Math.sqrt(2 * x / aw) : x / r + r / 2 / aw) + 0.12 : 0), tc = Math.max(move(clear, r2), move(w + k.o.hw + 0.2 - (off[k.e] + this.shift - k.y) * pass, rate)); k.tc = tc;      // 비키는 데 걸리는 시간. 지금은 비켜 있어도 라인이 그 차 쪽으로 휘면, 만나는 자리에서 모자란 만큼 옮겨야 한다
         if (k.dv > 8) cost += 0.62 * Math.max(0, lack + Math.min(4.2, k.dv * 0.085)); if (lack > 0.12) { cost += (9 + 5 * lack) / (1 + 0.35 * Math.min(k.t, 8)); hit = hit || k; } else { if (tc > k.t) { cost += (k.near ? 3.2 : 1.6) * (tc - k.t); late = late || { k, tc }; } if (inn && pass !== inn && k.dv < 8 && !(tac && tac.kind === 'round')) cost += 0.6; if (k.dv > 8) cost += 5 * k.bend * my; }      // 서 있거나 느린 차는 급한 코너에서 안쪽으로 붙어 지나가면 아주 천천히 돌아야 하니 바깥쪽이 낫다
        if (k.dv > 2 && k.t < 2.5 && this.pick && this.pick.id === k.o.id && this.t - this.pick.t < 0.6 && pass !== this.pick.s) cost += 3;      // 한번 고른 쪽을 자꾸 바꾸면 어느 쪽으로도 못 빠져나간다
        if (k.dv > 3 && k.t < 1.3 && pass !== (Math.sign(this.lat - k.o.lat) || 1)) cost += 15 * (1 - k.t / 1.3);      // 코앞에서는 그 차를 가로질러 반대쪽으로 가지 않는다
        if (wait && k.t > 0.6 && Math.abs(c - this.home) > 1) cost += 1.5; }
      for (const o of side) if ((o.lat - this.lat) * (c - now) > 0 && Math.abs(c - now) > Math.max(0.3, o.apart - 0.2)) cost += 30;
      if (!best || cost < best.cost - 1e-6) best = { c, cost, hit, late, tc: L.map((k) => k.tc) };
    }
    { const j = L[0] ? L[0].e : track.ix(i + Math.round((5 + v * 0.35) / sp)), x = this.far(v), E = this.edge(j, w + 0.25 + x), a = -E - off[j], b = E - off[j]; this.goal = clamp(!L.length && !side.length ? this.home : best.c, x ? Math.min(0, a) : a, x ? Math.max(0, b) : b); }
    { const k = L[0]; if (k && k.dv > 2 && !best.hit) this.pick = { id: k.o.id, s: Math.sign(clamp(off[k.e] + best.c, -k.E, k.E) - k.y) || 1, t: this.t }; }
    this.keep.length = 0; for (const k of L) { const my = clamp(off[k.e] + best.c, -k.E, k.E), side = Math.sign(my - k.y) || 1; if (k.need - Math.abs(my - k.y) > 0.12 || k.o.gap > 70 || !(k.t < 4)) continue; const from = (k.near ? Math.min(k.o.ds, k.o.ds + (k.e - k.o.h) * sp) : k.o.ds + (k.e - k.o.h) * sp) - l - k.o.hl - 3, to = k.o.ds + (k.e - k.o.h) * sp + (l + k.o.hl + 2) * Math.min(4, v / Math.max(3, k.dv)); this.keep.push({ a: i + from / sp, n: Math.max(4, to - from), y: k.y + side * (w + k.o.hw + Math.min(0.75, T.gap) + clamp(k.dv * 0.022, 0, 0.6)), s: side, m: clamp(0.9 / Math.max(3, v * 0.35), 0.06, 0.2) }); }      // a: 비워 둘 곳이 시작되는 자리, n: 길이(m), m: 거기까지 비스듬히 다가가는 정도
    // 속도: 옆으로 다 비키기 전에 닿을 것 같으면 줄인다. 비킬 자리가 없으면 앞차 속도에 맞춰 뒤에 선다
    L.forEach((k, n) => {
      const { o, dv } = k, my = clamp(off[k.e] + best.c, -k.E, k.E), ok = k.need - Math.abs(my - k.y) <= 0.12, d0 = (o.va < 3 ? 1.9 : 1.2) + (ok ? Math.min(T.head, 0.04) : T.head) * Math.max(0, o.va), d = Math.max(0, o.gap - d0 - Math.max(0, dv) * T.react * (ok && o.wild < 0.3 ? 0.3 : 1)), tc = best.tc[n], stop0 = Math.max(0, o.va) + Math.sqrt(2 * ab * d), bl = clamp((-o.a - 2) / 4, 0, 1), stop = bl > 0 ? stop0 + (Math.min(stop0, Math.sqrt(2 * ab * (d + Math.max(0, o.va) ** 2 / 2 / Math.max(ab, -o.a)))) - stop0) * bl : stop0;
      if (!ok) cap = Math.min(cap, o.gap < d0 ? Math.max(0, o.va - 0.8 - (d0 - o.gap) * 1.2) : stop); else if (tc > 0) cap = Math.min(cap, o.gap < d0 * 0.75 ? Math.max(0, o.va - 0.7 - (d0 - o.gap)) : Math.max(stop, Math.max(0, o.va) + d / (tc * 1.15)));
      // 옆으로 움직이며 막는 차: 내가 닿기 전에 다시 막을 수 있으면, 브레이크로 설 수 있는 빠르기로만 다가간다
      if (!(burst && o.id === tac.id)) { const c = Math.max(0, o.apart - 0.15), u = 0.35 + 1.15 * o.wild; if (dv > 2 && o.gap > 2 * ab * c * c / (u * u)) cap = Math.min(cap, stop + (o.wild < 0.3 ? 6 : 1)); }
      if (dv > 6) { const room = Math.abs(my - k.y) - w - o.hw, vp = Math.max(0, o.va) + 15 - 14 * T.react + (o.wild > 0.3 ? 0.6 : 1) * (13.5 - 16 * T.react) * clamp(room, 0, 5); cap = Math.min(cap, Math.sqrt(vp * vp + 2 * ab * Math.max(0, o.gap))); }      // 서 있거나 아주 느린 차 옆은 조심해서 지나간다
    });
    }
    const lead = ahead[0]; this.follow = lead && lead.gap < 16 && Math.abs(lead.rel - now) < 2.5 ? this.follow + dt : Math.max(0, this.follow - dt * 2);
    // 앞차 뒤에서 공기 저항이 준 만큼은 평소보다 빨리 달려도 된다
    { let k = 0; for (const o of ahead) k = Math.max(k, towOf(o.gap, Math.abs(o.lat - this.lat), o.va)); car.tow = k; this.pull = Math.max(k, (this.pull || 0) - dt * 0.05); bot.over = 1 + this.pull * 0.5; }
    // 코너 앞에서 안쪽을 내준 차는 버티지 않고 한 박자 먼저 줄여 뒤로 들어간다(고집은 성격마다). 되받아칠 줄 아는 차는 바깥으로 크게 돌아 출구에서 안쪽으로 파고든다
    if (side.length && !attack) { const lo = bot.plan.top[track.ix(i + Math.round((v * 1.6 + 10) / sp))], c = this.turnAt(v * 2 + 20); if (c && lo < v * 0.93) for (const o of side) if ((o.lat - this.lat) * c > 0 && o.ds > -2.6) { cap = Math.min(cap, Math.max(free * (1 - T.give), o.va * 0.985)); if (!tac && this.K && this.K.d > 0 && this.dice[1] < T.cross) this.tac = { kind: 'cross', q: this.K.q, g: c, id: o.id, t: 0 }; } }
    // 나란히 달리는데 자리가 모자라면 살짝 빠져 준다
    let tight = 0; for (const o of side) { const j = track.ix(i + Math.round((3 + v * 0.45) / sp)), room = o.lat > this.lat ? o.lat - o.hw + this.edge(j, 0.1) : this.edge(j, 0.1) - o.lat - o.hw; if (room < 2 * w + 0.35 || o.apart < 0.12) tight = Math.max(tight, o.ds > -1.5 ? 1 : 0.3); } this.squeeze += clamp(tight - this.squeeze, -dt * 1.5, dt * 5); if (this.squeeze > 0.1 && side.length) cap = Math.min(cap, v - 3.5 * this.squeeze);
    // 바로 앞차가 갑자기 세게 멈춰도 박지 않을 만큼 떨어져서 따라간다(35차: 급정거는 벌칙이 아니고, 박으면 뒤차 잘못). 알아챌 때까지 벌어지는 속도 차이를 생각한 거리라, 반응이 느린 봇일수록 멀리 떨어진다. 옆으로 빠져나가는 중이거나 앞차가 봇이면(봇은 일부러 멈추지 않는다) 더 붙는다. panic: 이대로면 박으니 끝까지 밟는다
    let panic = false; if (v > 12) for (const o of ahead) { if (o.gap > 30) break; if (o.road || Math.abs(this.lat - o.lat) > w + o.hw + 0.1) continue; const r = v - o.va, safe = (1.5 + Math.min(v, 22) * T.react) * Math.min(o.drv ? 0.5 : 1, Math.abs(this.goal + off[i] - o.lat) > w + o.hw + 0.1 ? 0.35 + T.react : 1); cap = Math.min(cap, o.gap < safe ? Math.max(0, o.va - 2.5, o.va - (safe - o.gap) * 0.8) : o.va + (o.gap - safe) * 1.8); panic = r > 1 && r * r / 2 / Math.max(0.5, o.gap - 0.8) + Math.max(0, -o.a) * 0.8 > 0.55 * bot.env.brk(v); break; }
    // 출발하고 시속 30까지는 옆으로 비키지 않고 똑바로 나간다(37차: 거의 안 움직일 때 핸들을 끝까지 꺾어서 헛바퀴만 돌았다)
    if (this.t < 4 && v < 9) { this.goal = this.shift = this.lat - off[i]; this.sv = 0; this.keep.length = 0; }
    // 비키는 움직임: 갑자기 꺾지 않고 부드럽게
    const roll = (off[track.ix(i + 3)] - off[i]) / (3 * sp) * v, far = this.goal - this.shift, top = Math.min(Math.sqrt(1.5 * aw * Math.abs(far)), Math.abs(far) * 4), wantV = clamp(Math.sign(far) * top, Math.min(0, -sway - Math.max(0, roll)), Math.max(0, sway - Math.min(0, roll))); { const q = aw * dt; this.sv += clamp(wantV - this.sv, -q, q); } this.shift += this.sv * dt; { const j = track.ix(i + Math.round((4 + v * 0.3) / sp)), x = this.far(v), E = this.edge(j, w + 0.25 + x), a = x ? Math.min(0, -E - off[j]) : -E - off[j], b = x ? Math.max(0, E - off[j]) : E - off[j]; if (this.shift < a) { this.shift = a; this.sv = Math.max(0, this.sv); } else if (this.shift > b) { this.shift = b; this.sv = Math.min(0, this.sv); } }
    bot.panic = panic; this.capT = cap; bot.wayV = this.sv; this.held = lead && lead.gap < 4 + v * 0.4 && cap < free * 0.88 && v > 3 ? this.held + dt : Math.max(0, this.held - dt * 1.5);      // capT: 앞차 때문에 줄이는 속도, held: 앞차에 막혀 있던 시간
    // 라인에서 벗어나 달리면 도는 길이 더 급해진다. 그만큼 미리 줄인다
    if (Math.abs(this.shift) > 0.35 || side.length) for (const q of [0.12, 0.35, 0.65, 1, 1.45, 2]) {
      const D = 2 + v * q, j = track.ix(i + Math.round(D / sp)), m = Math.max(2, Math.round(clamp(v * 0.3, 5, 15) / sp)), a = track.ix(j - m), b = track.ix(j + m); if (track.open && (j < m || j > track.N - 1 - m)) break; const P = (k) => { const y = this.lane(k), g = S[k]; return [g.x + g.nx * y, g.y + g.ny * y]; }, A = P(a), M = P(j), B = P(b), h = wrap(Math.atan2(B[1] - M[1], B[0] - M[0]) - Math.atan2(M[1] - A[1], M[0] - A[0])), k = Math.abs(h) / (0.5 * (Math.hypot(M[0] - A[0], M[1] - A[1]) + Math.hypot(B[0] - M[0], B[1] - M[1])) + 0.01);
      if (k < 0.004) continue; const vm = Math.sqrt(bot.env.lat(Math.min(v, 50)) * this.use * (track.rain ? 0.72 : 1) * 0.96 / k); cap = Math.min(cap, Math.sqrt(vm * vm + 2 * ab * Math.max(0, D - 3)));
    }
    // 벽 지키기(36차): 지금부터 핸들을 끝까지 반대로 꺾어도 길 끝에 닿을 것 같으면(1.3초 앞까지 그려 본다), 다른 차를 피하는 것보다 먼저 길 안쪽으로 돌리고 줄인다
    // 페이커가 자기 라인 위에서 계획대로 달릴 때는 쉰다(이미 끝까지 달려 본 라인이다)
    bot.wall = null; if (!this.dr && v > 7 && !(T.ace && Math.abs(bot.e - this.shift) < 2.8 && Math.abs(this.shift) < 0.6 && v < bot.plan.top[i] * 1.12 + 1)) { const A = (0.97 - 0.27 * clamp((Math.abs(bot.e) - 0.5) / 1.2, 0, 1)) * bot.env.lat(v) * track.surfaceAt(i, car.x, car.y).mu; for (const g of [1, -1]) { let o = g * this.lat, q = g * this.vl; for (let t = 0.1; t < 1.35; t += 0.1) { const j = track.ix(i + Math.round(v * t / sp)), u = Math.min(v, Math.max(bot.plan.top[j], v - ab * t)); if (this.slideOn && this.Z[this.key].z[j]) break; q += (-A - g * S[j].curv * u * u) * 0.1; o += q * 0.1; const W = (g > 0 ? track.wallL : track.wallR)[j]; if (o > Math.min(S[j].hw + clamp((W - S[j].hw - 3) * 0.5, 0.3, 1.6), W - 0.3) - w) { bot.wall = { g, t }; break; } } if (bot.wall) break; } }
    if (this.slideOn && !this.dr && this.Z[this.key].z[i]) cap = Math.min(cap, Math.max(v, this.P[this.key].top[track.ix(i + Math.round(v * 0.07 / sp))]));      // 36차: 앞차 때문에 느려져서 드리프트를 안 거는 급한 코너에서는, 드리프트 빠르기까지 밟지 않는다(그립으로는 못 돌고 밀려 나갔다)
    bot.cap = this.done ? Infinity : cap; this.L2 = L; this.hit = this.hwy ? this.plan && this.plan.hit : best.hit;
  }
  // 페이커의 경기 운영(40차): 앞차 뒤에서 공기 저항이 준 만큼 더 빨리 달리고, 길은 pilot(js/ace.js)이 고른다. 벽 지키기와 급정거 대비는 다른 봇과 같다
  slick(dt) {
    const { track, bot, car, ahead, v } = this, i = this.idx, sp = track.spacing, S = track.samples, w = car.p.width / 2; let k = 0; for (const o of ahead) k = Math.max(k, towOf(o.gap, Math.abs(o.lat - this.lat), o.va)); car.tow = k; this.pull = Math.max(k, (this.pull || 0) - dt * 0.05); bot.over = 1 + this.pull * 0.5; bot.push = 1; this.tac = null; this.keep.length = 0; this.lane0 = null; if (this.key !== 'own') { this.key = 'own'; bot.line = this.L.own; bot.plan = this.P.own; }
    pilot(this, dt);
    // 바로 앞차가 브레이크를 밟는 중이면, 둘 다 끝까지 밟았을 때 안 닿는 빠르기까지만(앞차가 그대로 갈 때보다 훨씬 일찍 줄여야 한다)
    if (v > 6 && !this.done) for (const o of ahead) { if (o.gap > 45) break; if (Math.abs(this.lat - o.lat) > w + o.hw + 0.12) continue; const bl = clamp((-o.a - 2) / 5, 0, 1); if (bl > 0) bot.cap = Math.min(bot.cap, Math.sqrt(Math.max(0, o.va) ** 2 + 2 * 0.9 * bot.R.dec(v, 0.35) * Math.max(0, o.gap - 0.5 - v * 0.05)) + (1 - bl) * 15); break; }
    let panic = false; if (v > 10) for (const o of ahead) { if (o.gap > 30) break; if (o.road || Math.abs(this.lat - o.lat) > w + o.hw + 0.1) continue; const r = v - o.va; panic = r > 1 && r * r / 2 / Math.max(0.5, o.gap - 0.6) + Math.max(0, -o.a) * 0.6 > 0.72 * bot.env.brk(v); break; } bot.panic = panic;
    bot.wall = null; if (v > 7 && !(Math.abs(bot.e - this.shift) < 2.8 && v < (bot.local ? bot.local.v[0] : bot.plan.top[i]) * 1.12 + 1)) { const A = 0.95 * bot.R.lat(v) * track.surfaceAt(i, car.x, car.y).mu; for (const g of [1, -1]) { let o = g * this.lat, q = g * this.vl; for (let t = 0.1; t < 1.3; t += 0.1) { const j = track.ix(i + Math.round(v * t / sp)), u = Math.min(v, Math.max(bot.plan.top[j], v - 12 * t)); q += (-A - g * S[j].curv * u * u) * 0.1; o += q * 0.1; const W = (g > 0 ? track.wallL : track.wallR)[j]; if (o > Math.min(S[j].hw + clamp((W - S[j].hw - 3) * 0.5, 0.3, 1.6), W - 0.3) - w) { bot.wall = { g, t }; break; } } if (bot.wall) break; } }
  }
  // 고속도로에서 차들 사이로 지나갈 길(34차). 앞으로 view초를 0.3초씩, 옆 자리를 칸으로 나누고, 그때 다른 차가 있을 칸을 막아 둔 다음 가장 덜 막히고 덜 꺾는 길을 찾는다.
  // 그대로 달리기, 조금 줄이기, 세게 줄이기를 견줘서 빠르기도 같이 정한다. 0.1초마다 다시 찾는다. aw·rate: 옆으로 낼 수 있는 가속도와 빠르기, ab: 브레이크. 돌려주는 값: [넘지 말아야 할 속도, 옆으로 가는 빠르기]
  thread(dt, aw, rate, ab) {
    const { T, bot, v, ahead, side } = this, i = this.idx, w = this.car.p.width / 2, l = this.car.p.length / 2, off = bot.line.off[i], y0 = off + this.shift, E = this.edge(i, w + 0.3), D = 0.3; let P = this.plan; this.planT -= dt;
    if (!P || this.planT <= 0) {
      this.planT = 0.08 + Math.random() * 0.04; const H = Math.round(T.view / D), h = Math.max(0.6, aw * D * D), k0 = Math.max(0, Math.floor((E + y0) / h)), M = k0 + Math.max(0, Math.floor((E - y0) / h)) + 1, U = clamp(Math.round(rate * D / h), 1, 3), W = 2 * U + 1, u0 = clamp(Math.round(this.sv * D / h), -U, U) + U, Y = (k) => y0 + (k - k0) * h, home = off + this.home, near = ahead.filter((o) => o.gap < Math.max(0, v - o.va) * (T.view + 2.5) + 8), cars = [...side, ...near.filter((o) => o.id < 5000).slice(0, 14), ...near.filter((o) => o.id >= 5000).slice(0, 14)]; P = null;      // 5000번부터는 공사장 칸이다. 같이 세면 칸들에 밀려 그 뒤의 차를 못 본다
      // 견줘 볼 빠르기들: [가속(m/s²), 몇 초 동안, 값]. 페이커는 '잠깐만 줄였다가 다시 밟기'까지 여러 가지를 그려 보고, 그 때문에 덜 가는 거리와 잃는 속도를 값으로 친다(40차)
      const grip = Math.max(8, bot.env.acc(v)), pull = T.ace ? Math.max(0.3, 0.85 * bot.env.acc(v)) : 0, TH = H * D, run = (a, td, t) => { const te = a < 0 ? Math.min(t, td, (v - Math.min(v, 8)) / -a) : 0, v1 = v + a * te, r = t - te, g = a < 0 ? Math.max(0.3, 0.85 * bot.env.acc(v1)) : pull; return [v * te + a * te * te / 2 + v1 * r + g * r * r / 2, v1 + g * r]; }, R0 = T.ace && run(0, 0, TH), TRY = T.ace ? [[0, 0], [-1.2, 1], [-1.2, 2.2], [-3.5, 0.8], [-3.5, 1.7], [-0.45 * ab, 0.5], [-0.45 * ab, 1], [-0.45 * ab, 2], [-0.95 * ab, 0.5], [-0.95 * ab, 1], [-0.95 * ab, 2], [-0.95 * ab, 9]].map(([a, td]) => { const q = run(a, td, TH); return [a, td, 0.07 * (R0[0] - q[0] + 3 * (R0[1] - q[1]))]; }) : [[0, 99, 0], [-0.4 * ab, 99, 2.5], [-0.95 * ab, 99, 7]];
      const top = bot.plan.v[i], B = new Float32Array((H + 1) * M), prev = new Float32Array(M * W), cost = new Float32Array(M * W), from = new Int8Array((H + 1) * M * W), end = new Float32Array(M);
      for (const [a, td, fee] of TRY) {
        if (P && !P.hit && fee > P.cost) continue; const X = T.ace ? (t) => run(a, td, t)[0] : (t) => { if (a < 0) { const te = Math.min(t, (v - Math.min(v, 8)) / -a); return v * te + a * te * te / 2 + Math.min(v, 8) * (t - te); } return v * t + Math.min(0.35 * grip, 2.5) * t * t / 2 * (v < top ? 1 : 0); }; B.fill(0); end.fill(0); let first = null;
        for (const o of cars) {
          const dv = v - o.va, len = l + o.hl + 0.8 + Math.abs(dv) * 0.03, hard = 0.12 + clamp(dv * 0.004, 0, 0.2), g = T.gap * 0.7 + 0.1 + clamp(dv * 0.008, 0, 0.3), lo = o.road ? Math.min(o.lat, o.want) : 0, hi = o.road ? Math.max(o.lat, o.want) : 0, ts = o.a < -2 && o.va > 0 ? -o.va / o.a : 99, at = (t) => { const u = Math.min(t, ts); return o.ds + o.va * u + (o.a < -2 ? 0.5 * o.a * u * u : 0) - X(t); };
          for (let n = 1; n <= H; n++) {
            const d0 = at((n - 1) * D), d1 = at(n * D); if (Math.max(d0, d1) < -len || Math.min(d0, d1) > len) continue; const y = o.road ? 0 : o.lat + clamp(o.vl, -3, 3) * Math.min(n * D, 0.6), q = 12 + 60 * (1 - n / H) ** 2;
            for (let k = 0; k < M; k++) { const yk = Y(k), c = (o.road ? Math.max(lo - yk, yk - hi, 0) : Math.abs(yk - y)) - w - o.hw; if (c < hard) B[n * M + k] += q; else if (c < g) B[n * M + k] += 1 + 4 * (g - c) / g; else if (c < g + 0.5) B[n * M + k] += 0.3; }
          }
          const d = at(H * D), dh = (X(H * D) - X(H * D - 0.1)) / 0.1 - o.va; if (d > 0 && dh > 1 && T.sense > 0.5) for (let k = 0; k < M; k++) { const yk = Y(k), c = (o.road ? Math.max(lo - yk, yk - hi, 0) : Math.abs(yk - o.lat)) - w - o.hw; if (c < g) end[k] = Math.max(end[k], 5 * (1 - d / dh / 2.5)); }      // 그다음에 막힐 차로는 덜 고른다
        }
        prev.fill(1e9); prev[k0 * W + u0] = 0;
        for (let n = 1; n <= H; n++) {
          cost.fill(1e9); for (let k = 0; k < M; k++) for (let u = 0; u < W; u++) { const c0 = prev[k * W + u]; if (c0 > 1e8) continue; for (let e = -1; e <= 1; e++) { const u2 = u + e, k2 = k + u2 - U; if (u2 < 0 || u2 >= W || k2 < 0 || k2 >= M) continue; const y = Y(k2), c = c0 + B[n * M + k2] + 0.7 * B[n * M + k] + 0.1 * Math.abs(u2 - U) + (e ? 0.2 : 0) + 0.015 * Math.abs(y - home) + (Math.abs(y) > E - 0.4 ? 0.12 : 0), q = k2 * W + u2; if (c < cost[q]) { cost[q] = c; from[(n * M + k2) * W + u2] = e; } } } prev.set(cost);
        }
        let m = 1e9, q = 0; for (let k = 0; k < M; k++) for (let u = 0; u < W; u++) { const c = prev[k * W + u] + end[k] + 0.15 * Math.abs(u - U); if (c < m) { m = c; q = k * W + u; } }
        const path = new Array(H + 1); { let k = (q / W) | 0, u = q % W; for (let n = H; n >= 1; n--) { path[n] = k; const e = from[(n * M + k) * W + u]; k -= u - U; u -= e; } path[0] = k0; }
        if (m + fee < (P ? P.cost : 1e9) - 0.5) {
          let n = 1; while (n < 3 && path[n] === path[0]) n++; const g = Math.sign(path[n] - path[0]); let z = n, fast = Math.abs(path[1] - path[0]); if (n < 3) while (z < H && Math.sign(path[z + 1] - path[z]) === g) { fast = Math.max(fast, Math.abs(path[z + 1] - path[z])); z++; }
          let bad = null, bt = 0; for (let n = 1; n <= H && !bad; n++) for (const o of cars) { if (B[n * M + path[n]] < 12) break; const d0 = o.ds + o.va * (n - 1) * D - X((n - 1) * D), d1 = o.ds + o.va * n * D - X(n * D), len = l + o.hl + 1.5; if (Math.max(d0, d1) < -len || Math.min(d0, d1) > len) continue; const c = (o.road ? Math.max(Math.min(o.lat, o.want) - Y(path[n]), Y(path[n]) - Math.max(o.lat, o.want), 0) : Math.abs(Y(path[n]) - o.lat)) - w - o.hw; if (c < 0.35) { bad = o.id; bt = n * D; break; } }
          P = { cost: m + fee, y: n < 3 ? Y(path[z]) : y0, r: Math.max(1.5, (fast + 0.4) * h / D), a, hit: bad, bt, path: path.map(Y) };
        }
        if (P.cost < 3 && !P.hit) break;      // 막히는 데가 없으면 줄일 필요가 없다
      }
      this.plan = P; this.L3 = cars;
    }
    // 정한 자리로 실제로 옮겨 가는 모습을 1.5초 앞까지 그려 본다(40차). 도중에 닿으면, 앞차를 다 지나갈 때까지 지금 있는 쪽에 머무는 길과 견줘서 늦게 닿는 쪽으로 간다
    const near = [...side, ...ahead].filter((o) => o.gap < Math.max(0, v - o.va) * 1.6 + 6), way = Math.min(rate, P.r), hitAt = (g) => { let y = y0, u = this.sv; for (let t = 0.05; t < 1.5; t += 0.05) { const f = g - y, top = Math.min(Math.sqrt(1.5 * aw * Math.abs(f)), Math.abs(f) * 4, way); u += clamp(Math.sign(f) * top - u, -aw * 0.05, aw * 0.05); y += u * 0.05; for (const o of near) if (Math.abs(o.ds + (o.va - v) * t) < l + o.hl + 0.4 && Math.abs(y - o.lat - (o.road ? 0 : clamp(o.vl, -3, 3) * Math.min(t, 0.6))) < w + o.hw + 0.12) return t; } return 9; };
    let y1 = P.y; const t0 = near.length ? hitAt(y1) : 9; if (t0 < 9) { let lo = -1e9, hi = 1e9; for (const o of near) { if (Math.abs(this.lat - o.lat) < w + o.hw) continue; const n = w + o.hw + 0.25; if (this.lat > o.lat) lo = Math.max(lo, o.lat + n); else hi = Math.min(hi, o.lat - n); } const c = lo > hi ? (lo + hi) / 2 : clamp(y1, lo, hi); if (hitAt(c) > t0) y1 = c; }
    this.goal = y1 - off; let cap = P.a ? v + P.a * 0.3 : Infinity;
    for (const o of ahead) {
      if (o.gap > 160) break; const dv = v - o.va; if (dv < 0.5) continue; if (o.road && Math.abs(o.lat - this.lat) < 5) cap = Math.min(cap, Math.sqrt((o.va + T.pass) ** 2 + ab * Math.max(0, o.gap - 4))); const lo = o.road ? Math.min(o.lat, o.want) : o.lat, hi = o.road ? Math.max(o.lat, o.want) : o.lat, y = Math.max(lo, Math.min(hi, this.lat)), over = w + o.hw + 0.2 - Math.abs(this.lat - y); if (o.id !== P.hit && over <= 0) continue;
      const d = Math.max(0, o.gap - 1 - (o.id === P.hit ? T.head * o.va + dv * T.react * 0.5 : 0)), stop = Math.max(0, o.va) + Math.sqrt(2 * ab * d); if (o.id === P.hit) { cap = Math.min(cap, Math.max(stop, o.va - 1)); continue; }      // 비킬 데가 없는 앞차: 뒤에 선다
      const need = P.y > y ? hi + w + o.hw + 0.2 - this.lat : this.lat - lo + w + o.hw + 0.2, tc = (need < rate * rate / 2 / aw ? Math.sqrt(2 * Math.max(0, need) / aw) : need / rate + rate / 2 / aw) + 0.1; cap = Math.min(cap, Math.max(stop, o.va + d / tc * 1.1));      // 비키는 중인 앞차: 다 비키기 전에 닿지 않을 만큼만
    }
    return [cap, Math.min(rate, P.r)];
  }
  // j번 자리 앞뒤 d m 안에서 길이 가장 급하게 굽은 정도(1/m, + 왼쪽)
  bendAt(j, d) { const { track } = this, n = Math.round(d / track.spacing); let c = 0; for (let k = -n; k <= n; k += 2) { const q = track.samples[track.open ? clamp(j + k, 0, track.N - 1) : track.ix(j + k)].curv; if (Math.abs(q) > Math.abs(c)) c = q; } return c; }
  // 앞 d m 안에서 가장 급한 코너의 방향(+ 왼쪽, 없으면 0)
  turnAt(d) { const { track } = this; let c = 0; for (let k = 2; k < d / track.spacing; k += 3) { const q = track.samples[track.ix(this.idx + k)].curv; if (Math.abs(q) > Math.abs(c)) c = q; } return Math.abs(c) > 1 / 120 ? Math.sign(c) : 0; }
  // 다음(또는 지금 도는) 코너. d: 들어가는 곳까지(m, 돌고 있으면 0보다 작다), e: 나가는 곳까지
  corner() {
    const { C, track } = this, sp = track.spacing, len = track.N * sp, far = (j) => { const d = (j - this.idx) * sp; return track.open ? d : ((d + 60) % len + len) % len - 60; }; if (!C.length) return null;
    if (this.cn < 0) { let b = 1e9; C.forEach((q, k) => { const e = far(q.b); if (e > -6 && e < b) { b = e; this.cn = k; } }); if (this.cn < 0) return null; this.dice = [0, 0, 0, 0].map(Math.random); }
    let q = C[this.cn], e = far(q.b); if (e < -6) { if (track.open && this.cn === C.length - 1) return null; this.cn = (this.cn + 1) % C.length; this.asked = null; this.dice = [0, 0, 0, 0].map(Math.random); q = C[this.cn]; e = far(q.b); } return { q, e, d: e - (q.b - q.a) * sp };
  }
  low(q) { const M = this.lows, P = this.slideOn ? this.D.own : this.P.own, id = this.slideOn ? q.n + 0.5 : q.n; if (!M.has(id)) { let v = 1e9; for (let j = q.a; j <= q.b; j++) v = Math.min(v, P.v[this.track.ix(j)]); M.set(id, v); } return M.get(id); }      // 그 코너에서 가장 느려지는 속도

  // 머리싸움(33차, 34차에 실력별로): 상대가 코너에 들어갈 자리를 보고, 브레이크를 밟기 2초 전쯤부터 이 코너에서 무엇을 할지 고른다. 상대가 문을 닫으면 도중에 바꾼다
  tactics(dt) {
    const { T, track, bot, v, ahead, behind, side } = this, i = this.idx, sp = track.spacing, w = this.car.p.width / 2, l = this.car.p.length / 2, lead = ahead.find((o) => !o.road), chase = behind.find((o) => !o.road), K = this.K = this.corner(), off = () => bot.line.off[i], find = (id) => side.find((o) => o.id === id) || ahead.find((o) => o.id === id) || behind.find((o) => o.id === id), most = clamp(Math.sqrt(1 / T.use), 1, 1.06);      // most: 작전 중에 잠깐 더 낼 수 있는 빠르기(고수는 이미 한계라 조금만)
    this.homeT = Math.max(0, this.homeT - dt); this.rest = Math.max(0, this.rest - dt); this.calm = Math.max(0, (this.calm || 0) - dt); bot.push = 1; let home = 0, k = this.tac, o = k && find(k.id); { let a = 0; const n = Math.round(Math.max(90, v * 2.6) / sp); for (let q = 0; q < n; q += 4) a = Math.max(a, Math.abs(track.samples[track.ix(i + q)].curv)); this.long = a < 1 / 130; }      // long: 앞이 한동안 곧은지
    if (k) {
      k.t += dt; const burst = k.kind === 'burst', over = burst ? !o || o.ds < -(o.hl + l + 1) || o.gap > 22 || k.t > 2.8 : k.kind === 'cover' || k.kind === 'give' ? k.t > 2 && !(chase && chase.gap < 14) : !o || o.ds < -(o.hl + l + 1.5) || o.ds > 32;
      if ((!burst && (!K || K.q !== k.q)) || over || k.t > 14) { this.tac = k = null; this.rest = burst ? 0.4 : 0.6 + Math.random() * 1.2; this.calm = 1 + Math.random(); }
    }
    let db = 1e9; if (K) { const lo = this.low(K.q); db = K.d + 4 - Math.max(0, v * v - lo * lo) / (2 * 0.85 * bot.env.brk(Math.max(10, v)) * this.ub); }      // 브레이크를 밟아야 하는 곳까지(m)
    const room = (q, r) => { const j = track.ix(q.a), E = this.edge(j, 0), y = r.at(j) * q.g; return [E - y - r.hw, E + y - r.hw]; }, need = 2 * w + 0.6;      // 코너에 들어갈 때 그 차의 안쪽·바깥쪽에 남는 자리(m)
    if (!k && !this.fake && K && K.q.ang > 0.45 && K.d > 4 && this.rest <= 0 && this.asked !== K.q && !this.dr && v > 9 && db < v * 2 + 6) {
      const r = lead && lead.gap < 5 + v * 0.7 && lead.va > 6 && lead.wild < 1.4 ? lead : null, near = chase && chase.gap < 4 + v * 0.5 && chase.va > v - 2.5 ? chase : null, dtm = r ? r.gap / Math.max(8, v) : 9, [inn, out] = r ? room(K.q, r) : [0, 0]; let kind = null, who = r;
      if (this.dice[3] < T.sense) {      // 실력이 낮으면 이 코너에서 뭘 해 볼지 못 떠올리고 그냥 지나간다
        if (r) { if (inn > need && dtm < T.dare) kind = 'dive'; else if (T.round && this.low(K.q) > v * 0.78 && out > need && dtm < 0.35) kind = 'round'; else if (dtm < 0.7 && this.dice[1] < T.cross) kind = 'cross'; }
        if (!kind && near && this.low(K.q) < v * 0.9) { who = near; kind = T.yield ? 'give' : this.dice[2] < T.hold ? 'cover' : null; }
      }
      if (kind) this.tac = k = { kind, q: K.q, g: K.q.g, id: who.id, t: 0 }; if (kind || db < v * 0.5) this.asked = K.q; o = k && who;
    }
    // 앞차가 속도를 줄여 막으면, 같이 줄이지 않고 빈 옆으로 꺾으면서 밟는다(34차)
    const gapAt = (g, r) => this.edge(r.h, 0) - g * (r.lat + clamp(r.vl, -3, 3) * 0.35) - r.hw;
    if (!k && T.burst && lead && !side.length && !this.dr && this.calm <= 0 && v > 5 && lead.gap < 3 + v * 0.35 && db > v * 0.45) {
      const free = bot.plan.v[track.ix(i + Math.round((6 + v * 0.5) / sp))]; if (lead.va < free * 0.88 && (lead.a < -2.5 || this.held > 0.5)) {
        const inn = K && K.d < v * 3 ? K.q.g : 0, g = gapAt(1, lead) + (inn > 0 ? 0.8 : 0) >= gapAt(-1, lead) + (inn < 0 ? 0.8 : 0) ? 1 : -1; this.calm = 0.5; if (gapAt(g, lead) > need - 0.15 && Math.random() < T.burst * T.sense) { this.tac = k = { kind: 'burst', g, id: lead.id, t: 0, n: 0 }; o = lead; this.fake = null; }
      }
    }
    const by = (g, r) => r.lat + g * (w + r.hw + Math.max(0.5, T.gap * 0.8)) - off(), beside = (g, r) => (g > 0 ? Math.max(0, by(g, r)) : Math.min(0, by(g, r)));      // 라인에서 얼마나 비켜야 그 차의 g쪽 옆으로 지나가는지
    if (k) {
      const g = k.g; if (k.kind === 'dive' && o && o.ds > 2 && K.d > v * 0.35 && room(k.q, o)[0] < need * 0.72) { if (T.cross > 0) k.kind = 'cross'; else { this.tac = k = null; this.rest = 1; } }      // 문을 닫으면 바깥으로 돌아 되받아친다
      if (k && k.kind === 'burst') { this.take('own'); if (o.ds > 0 && k.t > 0.3 && gapAt(k.g, o) < need - 0.35) { if (k.n < 2 && gapAt(-k.g, o) > need - 0.15) { k.g = -k.g; k.n++; k.t = 0.05; } else { this.tac = null; this.calm = 1; } } if (o.ds > -3) home = by(k.g, o); bot.push = most; }      // 따라와서 막으면 반대쪽으로 한 번 더
      else if (k && k.kind === 'dive') { this.take('inside'); if (o && o.ds > -3) home = beside(g, o); bot.push = 1 + (most - 1) * clamp((K.d + 4) / Math.max(12, v * 0.7), 0, 1); }      // 브레이크만 늦게 밟는다. 코너에 들어갈 때는 제 속도로
      else if (k && k.kind === 'cross') { this.take('late'); const half = K.e < (k.q.b - k.q.a) * sp * 0.4; bot.push = half ? Math.min(most, 1.012) : 0.985; if (half && o && o.ds > -3) home = beside(g, o); }
      else if (k && k.kind === 'round') { this.take('outside'); bot.push = Math.min(most, 1.015); if (o && o.ds > -3) home = beside(-g, o); }
      else if (k && k.kind === 'cover') this.take('inside'); else if (k) this.take('outside');
    }
    if (!k) {
      this.take('own'); const on = chase && chase.gap < (T.yield ? 11 : 16) && chase.va > v - (T.yield ? 0.5 : -0.6) && !side.length;
      // 곧은 길에서: 뒤차가 따라붙으면 한 번 길을 막는다(직선 하나에 한 번만). 실력이 낮으면 비켜 준다
      if (T.hold && db > v) { if (this.homeT <= 0 && on && (this.moved !== this.cn || (!K && this.t > this.movedT)) && this.dice[2] < T.hold * T.sense) { this.homeY = clamp(chase.rel * 0.9, -3.2, 3.2); this.homeT = 2.2; this.moved = this.cn; this.movedT = this.t + 12; } home = this.homeT > 0 ? this.homeY : this.home * (1 - Math.min(1, dt * 0.8)); }
      else if (T.yield) { if (on && this.homeT <= 0) { this.homeY = chase.rel > 0 ? -2.8 : 2.8; this.homeT = 2.5; } home = this.homeT > 0 ? this.homeY : this.home * (1 - Math.min(1, dt * 0.8)); }
      // 속이기: 막으려는 차 뒤에서 한쪽으로 가는 척하다가, 상대가 따라오면 반대쪽으로 빠진다
      if (T.feint && !this.fake && this.homeT <= 0 && this.rest <= 0 && lead && lead.gap < 9 && lead.gap > 1 && v > 16 && db > v * 0.8 && !side.length && (lead.wild > 0.25 || (lead.drv && lead.drv.block > 0)) && this.follow > 1.2) { this.rest = 4; if (Math.random() < T.feint) this.fake = { s: lead.rel - this.shift > 0 ? 1 : -1, t: 0.85, id: lead.id }; }
      const f = this.fake; if (f) { f.t -= dt; const r = find(f.id); if (!r || f.t <= 0 || (f.t < 0.6 && r.vl * f.s > 0.5)) { this.fake = null; if (r) { this.homeY = r.rel - f.s * (w + r.hw + 0.7); this.homeT = 1.6; } } else home = r.rel + f.s * 1.9; } else if (T.feint && this.homeT > 0) home = this.homeY;
    } else this.fake = null;
    if (this.lane0 !== null) { const q = clamp((5 - this.t) / 1.5, 0, 1); if (q > 0 && !this.hwy) home = home * (1 - q) + (this.lane0 - off()) * q; else this.lane0 = null; }      // 출발하고 몇 초는 자기 줄을 지킨다. 다 같이 라인으로 몰리면 서로 부딪힌다
    this.home = home;
    this.slipIn -= dt; if (T.oops && this.slip <= 0 && this.slipIn < 0 && v > 18 && bot.plan.v[track.ix(i + Math.round(v * 0.9 / sp))] < v * 0.86 && !side.length && !(lead && lead.gap < 30)) { this.slip = 0.6 + Math.random() * 0.4; this.slipIn = 25 + Math.random() * 25; }      // 브레이크를 늦게 밟는 실수
    this.slip = Math.max(0, this.slip - dt);
  }

  step(dt, others, race, slot) {
    this.hwy = !!race.traffic;
    const { car, bot, track, T } = this; if (!Number.isFinite(car.x + car.y + car.psi)) this.respawn(others); this.t += dt; this.idx = track.nearest(car.x, car.y, this.idx); this.look(this.done ? [] : others, dt); if (this.done) { this.dr = null; this.slideOn = false; bot.plan = this.P[this.key]; } else if (this.drifts) this.choose(dt); this.think(dt);
    const v = car.speed, cap = bot.cap; let inp;
    if (this.slip > 0 && this.ahead[0] && this.ahead[0].gap < 30) this.slip = 0; if (this.slip > 0) { bot.cap = this.capT; bot.push = 1.3; } inp = bot.drive(car, dt);
    if (this.done) {      // 결승선을 지난 뒤: 길이 끝나는 맵에서는 남은 길 안에서 서고, 굽은 곳에서는 그립으로 돌 수 있는 만큼까지 줄인다(36차: 끝까지 달려가 막다른 벽을 박았다)
      const sp = track.spacing, left = (track.N - 1 - this.idx) * sp - 12, fast = v > this.P[this.key].top[track.ix(this.idx + Math.round(v * 0.45 / sp))] * 0.97;
      inp = { throttle: v < 14 && !track.open ? inp.throttle * 0.4 : 0, brake: fast ? 0.9 : track.open ? (v > 1 ? clamp(v * v / 2 / Math.max(2, left) / bot.env.brk(Math.max(8, v)) * 1.15, 0.3, 1) : 0) : v > 20 ? 0.35 : 0, steer: inp.steer, handbrake: track.open && v < 1 ? 1 : 0 };
    }
    else { if (this.drifts) inp = this.slide(inp, dt); inp = this.about(this.jam(inp, dt, v, cap), dt, others); }
    const surf = (i, x, y) => track.surfaceAt(this.idx, x, y), ground = track.hilly ? (x, y, o) => track.groundAt(this.idx, x, y, o) : undefined, cars = race.traffic && !this.done ? race.traffic.close(this.idx * track.spacing) : null; this.acc += dt; let n = 0;
    while (this.acc >= STEP && n < 120) { car.step(STEP, inp, this.assist, surf, ground); collideWalls(car, track, this.idx); collideWalls.c.on = false; if (race.hits && !this.done) race.rivals.collide(car, this.id, slot, n * STEP); if (cars && cars.length) race.traffic.collide(car, cars); this.acc -= STEP; n++; } if (n >= 120) this.acc = 0;
    if (this.stuck > 6) this.respawn(others); this.inp = inp;
  }
  zones(key) { const { plan, ...z } = driftPlan(this.track, this.L[key], this.env, this.p, ...this.uD, false, DR.hair, this.turnNo ??= Math.floor(Math.random() * 60)); this.Z[key] = z; this.D[key] = plan; }
  // 다음 급한 코너를 드리프트로 돌지 그립으로 돌지. 옆에 누가 있거나 앞차에 바짝 붙었으면 그립으로 조심해서 돈다. 이미 드리프트 빠르기로 들어가는 중이면 그대로 가되, 거의 선 차가 앞을 막고 있으면 걸지 않고 줄인다(36차)
  choose(dt) {
    const { bot, v, side, ahead, track } = this, o = ahead[0], G = this.P[this.key], n = track.ix(this.idx + Math.round((4 + v * 0.35) / track.spacing)), late = v > G.top[n] * 1.05, near = !!o && o.gap < 4 + v * 0.3 + Math.max(0, v - o.va) * 1.2, clear = !side.length && !near; this.free0 = clear ? (this.free0 || 0) + dt : 0;
    const want = (late && !(near && o.va < (o.drv ? 2 : 6))) || !!this.dr || (this.slideOn ? clear : this.free0 > 0.5); if (want !== this.slideOn) { this.slideOn = want; bot.plan = want ? this.D[this.key] : this.P[this.key]; [this.use, this.ub] = want ? this.uD : this.uG; }
  }
  // 드리프트: 급한 코너마다 사이드로 뒤를 밀고, 악셀과 핸들로 각도를 잡은 채 돌아 나온다. 사람이 드리프트 모드에서 하는 조작 그대로다
  // 37차: 코너에 훨씬 빠르게 들어가고, S자에서는 펴지 않고 바로 반대쪽 드리프트로 넘기고, 그립으로는 길 밖으로 나갈 것 같으면 사이드를 당겨서 돌아 나온다
  slide(inp, dt) {
    const { car, bot, track } = this, sp = track.spacing, L = bot.line, K = L.k, v = car.speed, i = bot.i, A = this.assist, Z = this.Z[this.key], C = DR.link; A.bend = track.bend(this.idx, Math.max(15, v * 0.7)); this.drRest = Math.max(0, this.drRest - dt);
    const h = Math.atan2(car.vy, car.vx), nose0 = car.nose || 0; { const w = wrap(h - (this.h0 ?? h)) / Math.max(1e-3, dt) / Math.max(4, v); this.kn = (this.kn || 0) + (clamp(w, -0.2, 0.2) - (this.kn || 0)) * Math.min(1, dt * 12); this.h0 = h; }
    // turn: 0.5초쯤 앞의 가야 할 자리로 가려면 얼마나 휘어야 하는지(1/m, + 왼쪽), next: 곧 s와 반대쪽으로 도는 드리프트 코너가 나오는지
    const turn = () => { const far = clamp(v * 0.75, 7, 18); let j = i, l = 0; while (l < far) { l += Math.max(0.5, L.len[j]); j = track.ix(j + 1); if (track.open && j >= track.N - 1) break; } const g = track.samples[j], m = Math.max(0.5, g.hw - 2.2), y = clamp(this.lane(j) * 0.6, -m, m), tx = g.x + g.nx * y - car.x, ty = g.y + g.ny * y - car.y; return 2 * Math.sin(wrap(Math.atan2(ty, tx) - h)) / Math.max(3, Math.hypot(tx, ty)); };
    const next = (s) => { let n = i, l = 0; while (l < v * C.look + 2) { const z = Z.z[n]; if (z && Math.sign(z) !== s) return true; l += Math.max(0.5, L.len[n]); n = track.ix(n + 1); } return false; }, flick = (s) => (this.dr = { s, t: 0, on: true, link: true, a: 1 });
    let d = this.dr;
    if (!d) {
      if (car.driftLatched) { const s = Math.sign(nose0); if (s && turn() * s * v * v < -5 && next(s)) d = flick(-s); else return { ...inp, steer: clamp(inp.steer, -0.11, 0.11) }; }      // 드리프트가 풀리는 동안은 핸들을 거의 놓아 둔다(크게 꺾으면 반대로 또 미끄러진다). 바로 반대로 도는 코너면 그쪽 드리프트로 넘긴다
      else {
        if (!this.slideOn || v < 9 || v > DR.max || this.drRest > 0 || car.dir < 0) return inp;
        const j = track.ix(i + Math.round(v * 0.03 / sp)), z = Z.z[j]; if (!z) return inp; const pk = Z.peak[Math.abs(z)], hold = bot.env.slide * Math.sqrt(Math.min(1, this.use / 0.955)) * Math.min(1, track.surfaceAt(j, L.x[j], L.y[j]).mu); if (Math.abs(K[j]) < pk * 0.6 || v * v * pk < 0.6 * hold || v * v * Math.abs(K[j]) < (this.drId === z ? 0.85 : 0.45) * hold || v * v * pk > 1.7 * hold) return inp; this.drId = z;      // 코너가 이만큼 급해지는 자리에서 건다. 완만한 곳에서 일찍 걸면 안쪽 벽으로 파고든다. 한 코너에서는 한 번만(아직 너무 빠를 때만 또)
        d = this.dr = { s: Math.sign(z), t: 0, on: false, a: clamp(0.4 + pk * 7, 0.5, 0.9) };
      }
    }
    d.t += dt; if (!d.on) { if (car.driftLatched && (nose0 * d.s > 0.34 || d.t > 0.4)) d.on = true; else return { throttle: 0.3, brake: 0, steer: -d.s * d.a, handbrake: 1 }; }      // 사이드가 먹은 다음에(36차: 차가 이미 돌아가 있으면 사이드를 당기지도 않고 끝내서 그대로 밀려 나갔다)
    // 0.5초 뒤에 지날 자리의 길 방향까지 얼마나 더 돌아야 하는지. 거의 다 돌았으면 핸들을 놓는다(34차: 전에는 코너가 덜 굽어지면 바로 놓아서 바깥 벽으로 갔다). 바로 반대로 꺾이는 S자에서는 그 사이에서 가장 많이 돌아야 하는 자리까지 본다(36차)
    let q = i, l = 0, left = -9; while (l < v * 0.5) { l += Math.max(0.5, L.len[q]); const n = track.ix(q + 1); if (n === q) break; q = n; left = Math.max(left, wrap(L.h[q] - h) * d.s); }
    const k = turn(); if (d.t > 0.3 && left < C.left && k * d.s < 0 && car.driftLatched && next(d.s)) { d = flick(-d.s); left = 1; }      // S자: 핸들을 반대로 꺾어 그대로 반대쪽 드리프트로
    if ((left < 0.03 && !(d.link && d.t < 0.35)) || d.t > 9 || v < 6 || !car.driftLatched) { this.dr = null; this.drRest = 0.5; return inp; }
    // 원하는 만큼 휘고 있는지 보고 꺾는 양을 정한다. 안쪽 벽이 3m 안으로 가까워지면 바깥으로 푼다(41차: 안쪽으로 도는 힘이 세져서, 그냥 두면 말려 들어간다)
    const nose = nose0 * d.s, ask = k * d.s / Math.max(0.012, this.kn * d.s), wide = ask > 1.3 && v > 10; let a = clamp(0.5 + 1.3 * (ask - 1), -0.3, 1); if (Math.abs(a) < 0.1) a = 0; if (nose > 1.1) a = Math.min(a, 0.4); if (d.link && nose < 0.15 && ask > 0.7) a = Math.max(a, 0.9); { const n = track.ix(i + Math.round(v * 0.25 / sp)), W = d.s > 0 ? track.wallL : track.wallR, near = Math.min(W[i], W[n]) - (this.lat + this.vl * 0.2) * d.s; if (near < 3) a = Math.min(a, -0.3); } const e = Math.min(bot.plan.top[i], bot.plan.top[track.ix(i + 3)], bot.cap) - v;      // 라인보다 바깥으로 밀리면 더 꺾는다
    // 사이드(42차): 도는 힘이 세져서 핸들을 조금만 꺾어도 길을 따라가니까 각도가 얕아졌다. 사람처럼 사이드를 누른 채 돌아서 각도를 키운다(45°까지)
    const near = v - this.capT; if (near > 0.4) return { throttle: 0, brake: clamp(near * 0.4, 0.15, 1), steer: -d.s * Math.min(a, 0.6), handbrake: 0 };      // 앞차에 가까워지면 각도보다 브레이크가 먼저다
    const thr = wide ? 0.25 : clamp(0.9 + e * 0.3, 0.2, 1); return { throttle: thr, brake: e < -3 ? clamp((-e - 3) * 0.2, 0, 0.5) : 0, steer: -d.s * a, handbrake: thr > 0.45 && a > 0.12 && nose < 0.8 && left > 0.4 ? 1 : 0 };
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
  // 뒤로 돌아갔을 때(37차): 부딪혀서 차 머리가 길 반대쪽을 보면, 멈춘 다음 자리가 넓은 쪽으로 핸들을 끝까지 꺾어 돌아선다. 막히면 조금 물러났다가 다시 돌고, 7초 안에 못 돌아서면 길로 되돌린다
  about(inp, dt, others) {
    const { car, track } = this, s = track.samples[this.idx], e = wrap(Math.atan2(s.ty, s.tx) - car.psi), far = Math.abs(e), v = car.speed; let u = this.uturn;
    if (!u) { this.wrongT = far > 1.9 ? (this.wrongT || 0) + dt : 0; if (this.wrongT < 0.25) return inp; u = this.uturn = { s: far < 2.6 ? Math.sign(e) : track.lateral(this.idx, car.x, car.y) > 0 ? 1 : -1, t: 0, stop: 0, back: 0 }; this.dr = null; }
    u.t += dt; if (far < 0.8) { this.uturn = null; this.wrongT = 0; return inp; } if (u.t > 7) { this.respawn(others); return inp; }
    if (u.back > 0) { u.back -= dt; return { throttle: 0, brake: 0.8, steer: u.s, handbrake: 0 }; }
    if (car.dir < 0) return { throttle: 0.7, brake: 0, steer: -u.s, handbrake: 0 }; if (v > 6) return { throttle: 0, brake: 1, steer: 0, handbrake: 0 };
    u.stop = v < 0.7 ? u.stop + dt : 0; if (u.stop > 0.5) { u.stop = 0; u.back = 1.1; } return { throttle: v < 4.5 ? 0.6 : 0.1, brake: 0, steer: -u.s, handbrake: 0 };
  }
  // 끼어서 못 움직이면 길 위의 빈자리로
  respawn(others) {
    const { car, track, bot } = this, L = bot.line; let i = this.idx; for (let n = 0; n < 40; n++) { const j = track.ix(this.idx + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * Math.round(5 / track.spacing)); if (others.every((o) => (o.x - L.x[j]) ** 2 + (o.y - L.y[j]) ** 2 > 81)) { i = j; break; } }
    car.reset(L.x[i], L.y[i], L.h[i]); car.z = track.samples[i].z; this.idx = bot.i = i; this.clear(); this.tele = (this.tele || 0) + 1;
  }
}
