// 페이커(40차): 치트 없이 이 게임의 물리가 허락하는 한계까지 달리는 봇의 머리.
// 차·타이어·마찰력·보조장치는 사람과 똑같다. 다른 점은 준비와 정확도뿐이다.
//  1) 그 차가 속도마다 옆으로·앞뒤로 얼마나 버티는지 직접 재 둔 표(js/data/stats.js의 ACE)로
//  2) 한 바퀴 시간이 가장 짧아지는 라인을 계산하고(시간을 라인의 옆 자리로 미분해서 조금씩 옮긴다)
//  3) 자리마다 낼 수 있는 가장 빠른 속도와 브레이크 지점을 정해서, 그대로 핸들·악셀·브레이크를 밟는다
import { Car } from './physics/car.js';
import { GRIP_ASSIST, launch } from './physics/measure.js';
import { ACE } from './data/stats.js';
import { SURF, RAIN2 } from './track.js';
import { WET } from './data/maps.js';

const G = 9.81, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const FLAT = { mu: 1, roll: 1, name: 'asphalt' };
export const AV = [30, 50, 80, 120, 160, 200, 225, 250, 280, 310, 350];      // 표를 재는 속도(km/h)

// ── 1. 차의 한계 재기
// 러닝머신처럼 속도를 v0(m/s)에 붙잡아 두고, 그 조작에서 옆으로 버티는 힘과 앞뒤로 빨라지는 정도를 잰다. [옆, 앞뒤] m/s²
function hold(p, v0, { t = 0, b = 0, s = 0 }, surf = FLAT) {
  const car = launch(p, v0), N = 1200; let la = 0, lo = 0, n = 0;
  for (let i = 0; i < N; i++) {
    const h = Math.atan2(car.vy, car.vx), s0 = Math.hypot(car.vx, car.vy), k = Math.min(1, i / 250); car.step(0.001, { throttle: t, brake: b * k, steer: s * k, handbrake: 0 }, GRIP_ASSIST, () => surf);
    const s1 = Math.hypot(car.vx, car.vy), q = v0 / Math.max(1, s1); if (i > N * 0.5) { la += Math.abs(wrap(Math.atan2(car.vy, car.vx) - h)) / 0.001 * s1; lo += (s1 - s0) / 0.001; n++; } car.vx *= q; car.vy *= q; if (i < 5) for (const w of car.wheels) w.omega = v0 / p.wheelRadius;
  }
  return [la / n, lo / n];
}
const hull = (P) => { P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const H = []; for (const q of P) { while (H.length > 1) { const [a, b] = H.slice(-2); if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0) H.pop(); else break; } H.push(q); } return H; };
const on = (H, x) => { if (x <= H[0][0]) return H[0][1]; for (let i = 1; i < H.length; i++) if (x <= H[i][0]) return H[i - 1][1] + (H[i][1] - H[i - 1][1]) * (x - H[i - 1][0]) / Math.max(1e-6, H[i][0] - H[i - 1][0]); return H[H.length - 1][1]; };
// 돌려주는 값: lat 속도마다 옆 한계, dec·acc 옆 한계의 0·10·…·100%를 쓰면서 낼 수 있는 감속·가속
export function measureAce(p) {
  const lat = [], dec = [], acc = [], r2 = (x) => +x.toFixed(2);
  for (const k of AV) {
    const v = k / 3.6, h = (o) => hold(p, v, o), free = [1, 0.5].map((s) => h({ s })), S = [0.2, 0.35, 0.5, 0.75, 1];
    const D = hull([[0, -h({ b: 1 })[1]], ...[...S.map((s) => [1, s]), [0.7, 1], [0.5, 1], [0.3, 1], [0.15, 1]].map(([b, s]) => { const q = h({ b, s }); return [q[0], -q[1]]; }), ...free.map((q) => [q[0], -q[1]])]), A = hull([[0, h({ t: 1 })[1]], ...[...S.map((s) => [1, s]), [0.6, 1], [0.3, 1]].map(([t, s]) => h({ t, s })), ...free]);
    const top = Math.max(D[D.length - 1][0], A[A.length - 1][0]), row = (H) => Array.from({ length: 11 }, (_, i) => r2(on(H, top * i / 10))); lat.push(r2(top)); dec.push(row(D)); acc.push(row(A));
  }
  // wet: 비 온 길에서 옆 한계가 '마른 길 × 노면 마찰'의 몇 배인지([약한 비, 비]). 빠를 때는 핸들이 덜 꺾여서 마찰이 준 것보다 더 못 돈다
  const wet = [RAIN2, SURF.rain].map((f) => AV.map((k) => { const best = (q) => Math.max(...[0.5, 0.65, 0.8, 1].map((s) => hold(p, k / 3.6, { s }, q)[0])); return +Math.min(1, best(f) / best(FLAT) / f.mu).toFixed(3); }));
  return { lat, dec, acc, wet };
}
export const inRain = (M, rain) => (rain && M.wet ? { ...M, lat: M.lat.map((x, i) => x * M.wet[rain > 0.7 ? 1 : 0][i]) } : M);
// 표 읽기: lat(v), dec(v, x), acc(v, x). v m/s, x 옆 한계의 몇 %를 쓰는 중인지(0~1)
export function reader(M, turn = 6) {
  const ix = (k) => { let i = 1; while (i < AV.length - 1 && k > AV[i]) i++; return i; }, row = (r, x) => { const u = clamp(x, 0, 1) * 10, j = Math.min(9, u | 0); return r[j] + (r[j + 1] - r[j]) * (u - j); };
  const two = (T) => (v, x) => { const k = v * 3.6, b = ix(k), f = clamp((k - AV[b - 1]) / (AV[b] - AV[b - 1]), 0, 1); return row(T[b - 1], x) * (1 - f) + row(T[b], x) * f; };
  const lat = (v) => { const k = v * 3.6, b = ix(k), f = clamp((k - AV[b - 1]) / (AV[b] - AV[b - 1]), 0, 1); return M.lat[b - 1] * (1 - f) + M.lat[b] * f; }, A0 = lat(20) - turn;
  // 길이 위아래로 휜 곳에서 누르는 힘이 nf배가 될 때 타이어 힘이 몇 배가 되는지. 공기가 누르는 몫(다운포스)은 그대로라서 빠를수록 덜 변한다. turn: 핸들을 끝까지 꺾을 때의 회전 보조(타이어 힘이 아니라 안 변한다)
  const load = (v, nf) => 1 + (nf - 1) * A0 / Math.max(A0, lat(v) - turn); return { lat, load, turn, dec: two(M.dec), acc: two(M.acc) };
}

// ── 2. 라인과 속도
// 드리프트로 도는 자리의 한계: 옆 AD(m/s², 이 게임의 드리프트가 안쪽으로 휘는 세기), 미끄러지며 줄어드는 DD. 도는 동안은 거의 빨라지지 않는다
export const SLIDE = { AD: 40, DD: 13, acc: 0.2 };
export let BRAKE = 0.95;      // 브레이크는 잰 값의 이만큼까지: 꺾으면서 줄일 때는 하중이 옮겨 가는 동안 덜 버틴다
export function geom(track, off) {
  const { samples: S, N, ix } = track, x = new Float64Array(N), y = new Float64Array(N), len = new Float64Array(N), k = new Float64Array(N), h = new Float64Array(N);
  for (let i = 0; i < N; i++) { x[i] = S[i].x + S[i].nx * off[i]; y[i] = S[i].y + S[i].ny * off[i]; }
  for (let i = 0; i < N; i++) { const j = ix(i + 1); len[i] = Math.max(0.05, Math.hypot(x[j] - x[i], y[j] - y[i])); }
  for (let i = 0; i < N; i++) { const a = ix(i - 1), b = ix(i + 1); h[i] = Math.atan2(y[b] - y[a], x[b] - x[a]); }
  for (let i = 0; i < N; i++) { const a = ix(i - 2), b = ix(i + 2); k[i] = wrap(h[b] - h[a]) / (len[a] + len[ix(i - 1)] + len[i] + len[ix(i + 1)]); }
  return { x, y, off, len, k, h };
}
// 굽음을 달리는 빠르기에 맞춰 고르게: 차는 0.1초보다 짧은 흔들림은 어차피 못 따라간다. 실제 지도에서 온 길은 중심선이 조금씩 떨려서, 그대로 쓰면 빠른 코너에서 속도 계획과 핸들이 같이 떨렸다
// 돌려주는 값: 배열 하나를 고르게 만드는 함수. v: 자리마다의 속도(m/s)
export function calm(track, v) {
  const { N, ix, open, spacing } = track, W = new Array(N); for (let i = 0; i < N; i++) { const g = v[i] * 0.075 / spacing, n = Math.min(9, Math.ceil(g * 2)); if (g < 0.4) { W[i] = null; continue; } const w = new Float64Array(n + 1); let s = 0; for (let j = 0; j <= n; j++) { w[j] = Math.exp(-j * j / (2 * g * g)); s += j ? 2 * w[j] : w[j]; } for (let j = 0; j <= n; j++) w[j] /= s; W[i] = w; }
  return (a) => { const o = new Float64Array(N); for (let i = 0; i < N; i++) { const w = W[i]; if (!w) { o[i] = a[i]; continue; } let q = a[i] * w[0]; for (let j = 1; j < w.length; j++) q += w[j] * (a[open ? clamp(i - j, 0, N - 1) : ix(i - j)] + a[open ? clamp(i + j, 0, N - 1) : ix(i + j)]); o[i] = q; } return o; };
}
export const gripOf = (track, p, off) => Float64Array.from(track.samples, (s, i) => { const f = track.surfaceAt(i, s.x + s.nx * off[i], s.y + s.ny * off[i]); return f.mu * (f.mu < 0.85 ? p.slick ?? 1 : 1) * (f.rough ? 1 - f.rough * clamp((0.13 - (p.clearance ?? 0.13)) / 0.06, 0, 1) * 0.35 : 1); });
// 라인 L을 따라 낼 수 있는 가장 빠른 속도. U: 한계의 몇 배까지 쓸지(숫자 또는 자리마다), Z: 드리프트로 도는 자리(0이 아니면)
// grad면 한 바퀴 시간을 굽음(gk)과 길이(gl)로 미분한 값도 돌려준다(속도를 정한 순서를 거꾸로 따라간다)
export function acePlan(track, L, R, mu, { U = 1, UB = BRAKE, Z = null, grad = false } = {}) {
  const { samples: S, N, ix, open } = track, v = new Float64Array(N), K = L.k, len = L.len, u = typeof U === 'number' ? () => U : (i) => U[i], z = Z ? (i) => Z[i] !== 0 : () => false;
  const nf = (i, x) => clamp(1 + S[i].kv * x * x / G, 0.35, 1.8), top = (i, x) => (z(i) ? SLIDE.AD * Math.min(1, mu[i]) * Math.min(1, nf(i, x)) : ((R.lat(x) - R.turn) * R.load(x, nf(i, x)) + R.turn * Math.min(1, nf(i, x))) * mu[i]) * u(i) - G * S[i].bk * Math.sign(K[i]);
  const dv0 = grad && new Float64Array(N); for (let i = 0; i < N; i++) { const k = Math.max(1e-5, Math.abs(K[i])); let x = 30; for (let n = 0; n < 14; n++) x = Math.min(120, Math.sqrt(Math.max(4, top(i, x)) / k)); v[i] = x; if (grad && x < 119) dv0[i] = -x * x / Math.max(0.4 * x * k, 2 * x * k - (top(i, x + 0.5) - top(i, x - 0.5))) * Math.sign(K[i]); }
  let m = 0; if (!open) for (let i = 0; i < N; i++) if (v[i] < v[m]) m = i; if (open) v[0] = Math.min(v[0], 4);
  const n = open ? N - 1 : N, F = grad && Array.from({ length: 6 }, () => new Float64Array(N)), bB = new Uint8Array(N), bF = new Uint8Array(N);
  for (let q = n - 1; q >= 0; q--) {      // 뒤에서부터: 다음 자리 전에 줄일 수 있는 만큼
    const i = open ? q : (m + q) % N, j = ix(i + 1), w0 = v[j], ak = Math.abs(K[i]), D = (w) => { const c = mu[i] * R.load(w, nf(i, w)); return Math.max(0.3, (z(i) ? SLIDE.DD : R.dec(w, w * w * ak / Math.max(1, top(i, w))) * c * UB) + G * S[i].sl); };
    // 줄이는 힘은 그 자리의 빠르기(w)로 옆으로 버티고 남은 만큼이다. w와 힘이 서로 물려 있어서 몇 번 맞춘다(느린 헤어핀에서는 2m 사이에도 크게 달라진다)
    let b = D(w0), w = Math.sqrt(w0 * w0 + 2 * b * len[i]); for (let n = 0; n < 4; n++) { b = (b + D(w)) / 2; w = Math.sqrt(w0 * w0 + 2 * b * len[i]); } if (w >= v[i]) continue; v[i] = w; bB[i] = 1;
    if (grad) { const bw = clamp(D(w + 0.4) - D(w - 0.4), -20, 4) / 0.8, x = w * w * ak / Math.max(1, top(i, w)), c = mu[i] * R.load(w, nf(i, w)), bk = !z(i) && x < 0.99 ? (R.dec(w, Math.min(1, x + 0.05)) - R.dec(w, Math.max(0, x - 0.05))) / 0.1 * c * UB * w * w / Math.max(1, top(i, w)) * Math.sign(K[i]) : 0, u = Math.max(0.3 * w, w - len[i] * bw); F[0][i] = w0 / u; F[1][i] = len[i] * bk / u; F[2][i] = b / u; }
  }
  const lim = grad ? null : Float64Array.from(v);
  for (let q = 0; q < n; q++) {           // 앞에서부터: 빨라질 수 있는 만큼
    const i = open ? q : (m + q) % N, j = ix(i + 1), w0 = v[i], t = Math.max(1, top(i, w0)), x = w0 * w0 * Math.abs(K[i]) / t, c = Math.min(1, mu[i] * 1.05), a = (z(i) ? SLIDE.acc : R.acc(w0, x) * c) - G * S[i].sl, w = Math.sqrt(Math.max(4, w0 * w0 + 2 * a * len[i])); if (w >= v[j]) continue; v[j] = w; bF[j] = 1;
    if (grad) { const dx = !z(i) && x < 0.98 ? (R.acc(w0, Math.min(1, x + 0.05)) - R.acc(w0, Math.max(0, x - 0.05))) / 0.1 * c : 0, dv = (z(i) ? 0 : (R.acc(w0 + 0.5, x) - R.acc(w0 - 0.5, x)) * c) + dx * 2 * x / w0; F[3][j] = (w0 + dv * len[i]) / w; F[4][j] = dx * w0 * w0 / t * Math.sign(K[i]) * len[i] / w; F[5][j] = a / w; }
  }
  const i0 = open ? track.startI : 0, i1 = open ? track.finishI : N; let time = 0; for (let i = i0; i < i1; i++) time += len[i] / v[i];
  if (!grad) { const a = new Float64Array(N); for (let i = 0; i < N; i++) { const j = ix(i + 1); a[i] = j === i ? 0 : (v[j] * v[j] - v[i] * v[i]) / 2 / len[i]; } return { v, top: lim, a, time, mu, u }; }
  const g = new Float64Array(N), gk = new Float64Array(N), gl = new Float64Array(N); for (let i = i0; i < i1; i++) { g[i] = -len[i] / (v[i] * v[i]); gl[i] = 1 / v[i]; }
  for (let q = n - 1; q >= 0; q--) { const i = open ? q : (m + q) % N, j = ix(i + 1); if (!bF[j] || !g[j]) continue; g[i] += g[j] * F[3][j]; gk[i] += g[j] * F[4][j]; gl[i] += g[j] * F[5][j]; g[j] = 0; }
  for (let q = 0; q < n; q++) { const i = open ? q : (m + q) % N, j = ix(i + 1); if (!bB[i] || !g[i]) continue; g[j] += g[i] * F[0][i]; gk[i] += g[i] * F[1][i]; gl[i] += g[i] * F[2][i]; g[i] = 0; }
  for (let i = 0; i < N; i++) if (g[i]) gk[i] += g[i] * dv0[i]; return { time, v, gk, gl };
}
// 부드러운 곡선(3차 B-스플라인): 자리 하나는 이웃한 조절점 4개가 정한다. 조절점은 표본 M개(10m쯤)마다. make(조절점) → 자리마다의 옆 자리
export function spline(track, M = 5) {
  const { N, open } = track, n = open ? Math.ceil((N - 1) / M) + 1 : Math.max(8, Math.round(N / M)), step = open ? M : N / n, id = new Int32Array(N * 4), wt = new Float64Array(N * 4);
  for (let i = 0; i < N; i++) { const a = Math.floor(i / step), f = i / step - a, W = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6]; for (let q = 0; q < 4; q++) { const j = a - 1 + q; id[i * 4 + q] = open ? clamp(j, 0, n - 1) : ((j % n) + n) % n; wt[i * 4 + q] = W[q]; } }
  return { n, step, id, wt, make: (c) => { const o = new Float64Array(N); for (let i = 0; i < N; i++) { const q = i * 4; o[i] = c[id[q]] * wt[q] + c[id[q + 1]] * wt[q + 1] + c[id[q + 2]] * wt[q + 2] + c[id[q + 3]] * wt[q + 3]; } return o; } };
}
// 가장 빠른 라인. off0에서 시작해 rounds번 고친다. lim: 자리마다 [오른쪽 끝(−), 왼쪽 끝(+)]
// want: { w, y }가 있으면 옆 자리 y 쪽으로 w만큼 세게 끌린다(추월하거나 막을 때 타는 라인)
export function fastestLine(track, p, R, off0, lim, { rounds = 160, M = 5, U = 1, Z = null, want = null } = {}) {
  const { samples: S, N, ix, open } = track, { n, step, id, wt, make } = spline(track, M), c = new Float64Array(n), ds = track.spacing, near = (j) => (open ? Math.min(N - 1, Math.round(j * step)) : Math.round(j * step) % N);
  for (let j = 0; j < n; j++) c[j] = off0[near(j)]; for (let it = 0; it < 12; it++) { const o = make(c); for (let j = 0; j < n; j++) c[j] += off0[near(j)] - o[near(j)]; }
  const lo = new Float64Array(n).fill(-1e9), hi = new Float64Array(n).fill(1e9), e = Math.ceil(step * 0.6); for (let j = 0; j < n; j++) { for (let q = -e; q <= e; q++) { const m = open ? clamp(near(j) + q, 0, N - 1) : ix(near(j) + q); lo[j] = Math.max(lo[j], lim[m][0]); hi[j] = Math.min(hi[j], lim[m][1]); } if (lo[j] > hi[j]) lo[j] = hi[j] = (lo[j] + hi[j]) / 2; c[j] = clamp(c[j], lo[j], hi[j]); }
  const m1 = new Float64Array(n), m2 = new Float64Array(n); let best = null, mu = gripOf(track, p, make(c)), soft = null;
  for (let r = 0; r < rounds; r++) {
    const off = make(c), L = geom(track, off); if (r % 25 === 0) mu = gripOf(track, p, off); if (soft) L.k = soft(L.k); const g = acePlan(track, L, R, mu, { U, Z, grad: true }), gk = soft ? soft(g.gk) : g.gk; let F = g.time; if (r % 20 === 0) soft = calm(track, g.v);
    // 굽음이 너무 빨리 바뀌는 라인은 차가 못 따라간다: 옆 가속도가 0.15초 만에 한계까지 바뀌는 것보다 급하면 벌점
    for (let i = open ? 3 : 0; i < (open ? N - 4 : N); i++) { const j = ix(i + 3), v = g.v[i], s = v * v * v / (R.lat(v) * 6.5) / (3 * ds), q = (L.k[j] - L.k[i]) * s, w = Math.abs(q) - 1; if (w > 0) { F += 0.004 * w * w; const d = 0.008 * w * Math.sign(q) * s; gk[j] += d; gk[i] -= d; } }
    const go = new Float64Array(N); if (want) for (let i = 0; i < N; i++) if (want.w[i]) { const d = off[i] - want.y[i]; F += want.w[i] * d * d; go[i] += 2 * want.w[i] * d; }
    if (!best || F < best.F) best = { F, c: Float64Array.from(c) };
    for (let i = 0; i < N; i++) { const a = gk[i] / (ds * ds), kc = S[i].curv; if (a) { go[ix(i - 1)] += a; go[ix(i + 1)] += a; go[i] += gk[i] * kc * kc - 2 * a; } go[i] -= g.gl[i] * kc * ds; }
    const gc = new Float64Array(n); for (let q = 0; q < N * 4; q++) gc[id[q]] += go[q >> 2] * wt[q];
    const lr = 0.22 * (1 - r / rounds) + 0.015, b1 = 1 - 0.85 ** (r + 1), b2 = 1 - 0.98 ** (r + 1); for (let j = 0; j < n; j++) { m1[j] = 0.85 * m1[j] + 0.15 * gc[j]; m2[j] = 0.98 * m2[j] + 0.02 * gc[j] * gc[j]; c[j] = clamp(c[j] - lr * (m1[j] / b1) / (Math.sqrt(m2[j] / b2) + 1e-6), lo[j], hi[j]); }
  }
  return lineOf(track, make(best.c), R, mu, best.c);
}
// 옆 자리 → 달릴 라인. 굽음은 그 자리의 속도에 맞춰 고르게 한다
export function lineOf(track, off, R, mu, c) { const L = geom(track, off); L.k = calm(track, acePlan(track, L, R, mu).v)(L.k); L.k = calm(track, acePlan(track, L, R, mu).v)(geom(track, off).k); L.c = c; return L; }
// 차가 있을 수 있는 폭. 길 끝에서 0.3m, 벽에서는 room m 넘게 떨어진다(포뮬러는 빨라서 조금만 어긋나도 1m씩 벗어난다)
export const widths = (track, w, room = 1.1) => track.samples.map((s, i) => { const e = (W) => Math.max(0.3, Math.min(s.hw - w / 2 - 0.3, W - w / 2 - room)); return [-e(track.wallR[i]), e(track.wallL[i])]; });
export const roomOf = (cls) => (cls === 'formula' ? 1.4 : 1.1);

// 구간마다 배운 값(u)을 자리마다의 값으로 편다. C: 구간을 자르는 자리들(닫힌 길은 마지막 구간이 처음으로 이어진다). 구간이 바뀌는 곳은 앞뒤 7m로 부드럽게
export function spread(track, C, u) {
  const { N, open, ix } = track, a = new Float64Array(N), o = new Float64Array(N), W = Math.round(7 / track.spacing), n = open ? C.length - 1 : C.length; for (let k = 0; k < n; k++) { const e = open || k + 1 < n ? C[k + 1] : C[0] + N; for (let i = C[k]; i < e; i++) a[i % N] = u[k]; }
  for (let i = 0; i < N; i++) { let q = 0; for (let j = -W; j <= W; j++) q += a[open ? clamp(i + j, 0, N - 1) : ix(i + j)]; o[i] = q / (2 * W + 1); } return o;
}

// ── 3. 조작: 계획대로 핸들·악셀·브레이크를 밟는다(사람과 똑같은 입력)
export const HAND = { la: 0.085, w: 6, wv: 0.03, lo: 3.8, turn: 2.2, damp: 0.6, lead: 0.04, see: 0.2, rim: -0.05, wet: 0.35 };      // la: 몇 초 앞의 굽음을 보고 꺾는지, w·wv·lo: 라인으로 돌아가는 급하기, turn: 방향이 어긋난 만큼 되돌리는 세기, damp: 차가 도는 빠르기를 맞추는 세기, lead: 속도 계획을 몇 초 앞에서 읽는지
export function aceDrive(bot, car, dt) {
  const { track, line, inp, p, env, plan: P, R } = bot; let best = bot.i, bd = Infinity; for (let n = -4; n <= 40; n++) { const j = track.ix(bot.i + n), d = (line.x[j] - car.x) ** 2 + (line.y[j] - car.y) ** 2; if (d < bd) { bd = d; best = j; } } if (bd > 900) best = track.nearest(car.x, car.y); bot.i = best;
  const v = Math.max(car.speed, 2), dir = car.speed > 4 ? Math.atan2(car.vy, car.vx) : car.psi, h = line.h[best], at = (m) => { let j = best, a = 0; while (a < m) { a += Math.max(0.05, line.len[j]); const q = track.ix(j + 1); if (q === j) break; j = q; } return j; };
  const e = bot.e = -(car.x - line.x[best]) * Math.sin(h) + (car.y - line.y[best]) * Math.cos(h), eh = wrap(dir - h), kf = line.k[at(v * HAND.la)], w = Math.min(clamp(HAND.w - v * HAND.wv, HAND.lo, 6), 1 + v * 0.4);
  // 비켜 갈 자리(way): 둘레 차를 피하는 운전자(Driver)가 정해 준 옆 자리. 세 곳에서 보고 기울기와 휜 정도까지 미리 맞춘다
  let goal = 0, tilt = 0, bow = 0; if (bot.way) { const ds = Math.max(2, v * 0.16), y = [0, 1, 2].map((q) => { const n = at(v * 0.05 + ds * q); return bot.way(n) - line.off[n]; }), m = Math.min(0.35, 8 / v); goal = y[0]; tilt = clamp((y[1] - y[0]) / ds + bot.wayV / v, -m, m); bow = clamp((y[2] - 2 * y[1] + y[0]) / (ds * ds), -8 / (v * v), 8 / (v * v)); }
  const W = bot.wall, mu = track.surfaceAt(best, car.x, car.y).mu, most = R.lat(v) * mu, kl = goal ? kf / Math.max(0.55, 1 - kf * goal) : kf; let k = kl + bow - HAND.turn * w / v * (Math.sin(eh) - tilt) - w * w / (v * v) * clamp(e - goal, -2.5, 2.5); if (W) k = -W.g * 0.97 * most / (v * v);
  const lim = Math.max(v * v * Math.abs(kl), most * clamp(1.35 - v * 0.0125, 0.8, 1)), a = v > 28 ? clamp(v * v * k, -lim, lim) : v * v * k, aa = Math.abs(a), want = car.speed < 5 ? clamp(-p.wheelbase * k / (car.steerLimit || p.maxSteer), -1, 1) : -clamp(Math.sign(a) * env.steer(v, aa / Math.max(0.3, mu)) + HAND.damp * (v * k - car.r) * v / most, -1, 1);
  inp.steer += clamp(want - inp.steer, -12 * dt, 12 * dt);
  // free: 거의 곧게 가는 중이고 다음 브레이크 지점이 멀다 → 계획보다 빨라도(내리막, 앞차 뒤) 끝까지 밟는다
  const n = at(v * HAND.lead), done = track.open && best > track.finishI + 4, x = clamp(aa / most, 0, 1), free = x < 0.55 && P.top[n] > P.v[n] + 0.3, Q = bot.local, m = Q ? track.ix(n - Q.i) : -1, on = Q && m >= 0 && m < Q.v.length, near = on ? Q.a[m] : null, go = on ? Q.v[m] : (free ? P.top[n] : Math.min(P.top[n], P.v[n] * Math.min(bot.over, PILOT.trust))) * bot.push, gv = done ? 0 : Math.min(go * (bot.crowd ? 1 - PILOT.lost * x * clamp(Math.abs(e - goal) - 1.2, 0, 3) : 1), bot.cap), ev = gv - car.forward,      // crowd: 둘레에 차가 있어서 연습 때와 다른 자리로 달리는 중. 코너에서 라인을 1.2m 넘게 벗어나면 그만큼 늦춘다
    ap = done ? -8 : near !== null ? (ev > 0.6 && x < 0.55 ? 99 : near) : bot.cap < go - 0.5 ? 0 : free && ev > 0.6 ? 99 : P.a[n], full = R.acc(v, x) * Math.min(1, mu * 1.05), coast = -0.6 * p.CdA * (1 - (car.tow || 0)) * v * v / (p.mass + 75) - 0.6; let thr = 0, br = 0;
  if (ap < coast * 1.3 - 0.4 || ev < -0.7) { const need = -ap - ev * 3.5 + coast; if (need > 0) br = clamp(need / bot.pedal, 0, 1); else thr = clamp(0.3 + ev * 0.6, 0, 1); }
  else { const ff = (ap - coast) / Math.max(0.5, full - coast); thr = clamp(ff > 0.9 ? 1 + Math.min(0, ev + 0.4) : ff + ev * 0.8, 0, 1); }
  // 0.2초 뒤에 네 바퀴가 다 흰 선 밖으로 나갈 것 같으면 그만큼 덜 밟는다
  if (thr > 0 && v > 8) { const q0 = track.samples[best], y = track.lateral(best, car.x, car.y), y1 = y + (car.vx * q0.nx + car.vy * q0.ny) * HAND.see, room = q0.hw + p.width / 2 - HAND.rim - Math.abs(y1); if (room < 0 && y1 * y > 0) thr *= clamp(1 + room / 0.5, 0, 1); }
  if (W) { thr = 0; br = Math.max(br, 0.5 * env.brk(v) * mu / bot.pedal); } if (bot.panic) { thr = 0; br = 1; }
  inp.throttle += clamp((br > 0.02 ? 0 : thr) - inp.throttle, -12 * dt, 12 * dt); inp.brake += clamp(br - inp.brake, -14 * dt, 14 * dt); return inp;
}

// ── 3-2. 추월: 앞으로 3초쯤의 길을 여러 개(라인에서 옆으로 0~몇 m) 그려 보고, 다른 차들이 그때 어디에 있을지 견줘서, 가장 빨리 빠져나가는 길을 고른다
// 안쪽 찌르기, 바깥으로 돌기, 직선에서 지나가기, 나란히 돌기, 뒤에서 기다리기가 모두 여기서 나온다. 앞차는 지금 속도가 내 계획의 몇 %인지 보고 앞으로도 그만큼으로 달린다고 본다
// off: 끝에서 라인에서 벗어난 1m마다 얹는 시간(초), calm: 마음을 바꾸는 값, lose: 막힌 길에 얹는 시간, pass: 한 대 지나갈 때마다 빼 주는 시간, sec·far: 몇 초 + 몇 m 앞까지 그려 보는지, ay: 옆으로 비킬 때 쓰는 힘, lag: 코너 전에 틈을 벌려 두는 정도, trust: 둘레에 차가 있을 때 코너에서 연습 때 빠르기의 몇 배까지 믿는지, wide: 라인을 벗어난 길에서 그보다 얼마나 더 빠를 수 있다고 보는지, lost: 라인에서 1.2m 넘게 벗어나면 1m마다 늦추는 정도
export const PILOT = { off: 0.03, calm: 0.05, lose: 0.35, pass: 0.25, sec: 3.2, far: 30, ay: 0.42, lag: 1, keep: 1, c0: 1, c: 0.93, pack: 0.93, trust: 1.0, wide: 1.03, lost: 0.04 };
export function pilot(D, dt) {
  const { track, bot, car, T, v, ahead, side } = D, S = track.samples, sp = track.spacing, N = track.N, L = bot.line, P = bot.plan, R = bot.R, i = D.idx, w = car.p.width / 2, l = car.p.length / 2, open = track.open;
  D.wt = (D.wt || 0) - dt; const near = [...side]; for (const o of ahead) { if (o.gap > 14 + v * 0.9 + Math.max(0, v - o.va) * 3.2) break; near.push(o); if (near.length > 5) break; }
  // 라인에서 많이 벗어나 있으면(부딪혔을 때 등) 지금 자리에서 다시 시작한다. 혼자일 때는 코너에서 2m쯤 밀리는 것이 정상이라 더 넓게 본다
  const real = D.lat - L.off[i]; if (Math.abs(real - D.shift) > (near.length ? 2.3 : 3.4)) { D.shift = real; D.sv = 0; if (near.length) { bot.local = null; D.want = undefined; } }
  // 고른 길을 따라간다: 옆으로 비킨 거리(shift)와 그 빠르기(sv)
  const W = bot.local; let c0 = 0; if (W && W.s) { const k = track.ix(i - W.i), f = clamp(k, 0, W.s.length - 2) | 0; if (k < W.s.length - 3) { const s = S[i], x = clamp(((car.x - s.x) * s.tx + (car.y - s.y) * s.ty) / sp, -0.5, 0.99), g = x < 0 && f > 0 ? f - 1 : f, z = x < 0 && f > 0 ? x + 1 : Math.max(0, x), a = W.s[g], b = W.s[g + 1], c = W.s[g + 2]; D.shift = a + (b - a) * z; D.sv = (b - a) / sp * v; c0 = PILOT.c0 * clamp((c - 2 * b + a) / (sp * sp), -0.03, 0.03); } else bot.local = null; }
  bot.wayV = D.sv; D.L2 = []; bot.crowd = near.length > 0;
  if (!near.length && Math.abs(D.shift) < 0.12 && Math.abs(D.sv) < 0.3) { bot.local = null; D.hit = false; D.shift *= 1 - Math.min(1, dt * 3); D.goal = 0; D.sv = 0; D.capT = Infinity; bot.cap = Infinity; return; }
  if (D.wt > 0 && bot.local && !(near.length && near[0].gap < 3)) return; D.wt = 0.06;
  const H = Math.min(open ? N - 2 - i : N - 2, Math.round(clamp(v * PILOT.sec + PILOT.far, 60, 250) / sp)); if (H < 8) { bot.local = null; return; }
  const J = new Int32Array(H + 1), e0 = new Float64Array(H + 1), tested = new Float64Array(H + 1);
  // tested: 코너에서는 연습 때 실제로 달려 본 빠르기까지만 믿는다. 앞차 뒤에서 공기 저항이 줄어 더 빠르게 들어가면, 표로는 될 것 같아도 나오면서 벽에 닿았다
  const sure = (k) => { const x = P.v[k] * P.v[k] * Math.abs(L.k[k]) / Math.max(1, R.lat(P.v[k]) * P.mu[k]), f = clamp((x - 0.3) / 0.3, 0, 1); return P.top[k] * (1 - f) + Math.min(P.top[k], P.v[k] * PILOT.trust) * f; };
  for (let j = 0; j <= H; j++) { const k = (J[j] = track.ix(i + j)); e0[j] = Math.max(0.2, S[k].hw - w - 0.25); tested[j] = near.length ? sure(k) : 1e9; }
  // 다른 차들: 자리마다 언제 지나가는지(t), 그때 옆 자리(y), 얼마나 떨어져야 하는지(need)
  // 그 차가 코너 한계를 얼마나 쓰는지(rho)는 지금까지 달린 것을 보고 안다. 처음 보는 차는 93%로 친다. 내 한계의 rho배에 닿으면 줄이고, 아니면 나만큼 가속한다고 본다. 그래서 '저 차는 여기서 먼저 줄인다'가 미리 보인다
  const M = (D.rho ||= new Map()), O = near.map((o) => { const lim = P.top[o.h], m = M.get(o.id) || { c: D.t < 30 ? PILOT.pack : PILOT.c, t: D.t }, q = o.va / Math.max(4, lim); if ((P.a[o.h] < -2 || P.v[o.h] > lim * 0.97) && q < 1.05) m.c += (clamp(q, 0.4, 1) - m.c) * (1 - Math.exp(-Math.min(0.2, D.t - m.t) / (q < m.c ? 6 : 0.5))); m.t = D.t; M.set(o.id, m);
    const at = o.ds / sp, t = new Float64Array(H + 40), y = new Float64Array(H + 1), odd = clamp(o.wild / 1.2, 0, 1), j0 = Math.max(0, Math.ceil(at)); let c = 0, u = Math.max(1.5, o.va); for (let j = j0; j < H + 40; j++) { const k = open ? Math.min(N - 1, i + j) : track.ix(i + j), st = j === j0 ? Math.max(0.01, j - at) * sp : sp, top = Math.max(2, m.c * P.top[k]), x = Math.min(1, u * u * Math.abs(L.k[k]) / Math.max(1, R.lat(u) * P.mu[k])), a = o.va < 3 ? 0 : c < 0.25 && o.a < -4 ? o.a : R.acc(u, x) * 0.97 - G9 * S[k].sl, z = Math.sqrt(Math.max(2, u * u + 2 * a * st)), w1 = z > top ? Math.max(top, Math.sqrt(Math.max(2, u * u - 2 * 0.9 * R.dec(u, x) * st))) : z; c += st / Math.max(1.5, (u + w1) / 2); u = w1; t[j] = c; }
    for (let j = 0; j <= H; j++) { const k = J[j], still = o.va < 3; y[j] = still ? o.lat : clamp(o.at(k) * (1 - odd) + (o.lat + clamp(o.vl, -3, 3) * Math.min(t[j], 0.8)) * odd, -S[k].hw - 1, S[k].hw + 1); if (t[j] < 0.7) y[j] = o.lat + o.vl * Math.min(t[j], 0.4) + (y[j] - o.lat - o.vl * Math.min(t[j], 0.4)) * clamp(t[j] / 0.7, 0, 1); }      // 코앞은 지금 보이는 자리, 먼 곳은 그 차의 라인
    const reach = l + o.hl + 0.7 + Math.abs(v - o.va) * 0.04; return { o, at, t, y, m: reach / sp, need: w + o.hw + T.gap * (o.drv ? 0.8 : 1.25) + Math.min(0.5, o.wild * 0.25) + clamp((v - o.va) * 0.012, 0, 0.4), react: !o.road && o.wild > 0.25 && o.ds > l + o.hl ? clamp(o.wild * 1.15 + 0.4, 1, 5) : 0, mem: { k: 0, y: 0, v: 0, b: 0 }, now: Math.abs(o.lat - D.lat), beside: Math.abs(o.ds) < reach }; });
  // 줄지어 가는 차들: 뒤차는 앞차보다 먼저 갈 수 없다
  for (let a = O.length - 1; a > 0; a--) for (let b = a - 1; b >= 0; b--) { const A = O[a], B = O[b]; if (A.at < B.at + 1) continue; const m = Math.ceil((A.o.hl + B.o.hl + 1) / sp); for (let j = Math.max(0, Math.ceil(A.at)); j <= H; j++) if (Math.abs(A.y[j] - B.y[j]) < A.o.hw + B.o.hw && B.t[j] < A.t[Math.min(H + 39, j + m)]) B.t[j] = A.t[Math.min(H + 39, j + m)]; for (let j = H + 1; j < H + 40; j++) if (B.t[j] < B.t[j - 1]) B.t[j] = B.t[j - 1] + 0.01; }
  const seen = (q, j) => (j <= q.at ? -1 : q.t[Math.min(H + 39, Math.round(j))]), s0 = D.shift, m0 = D.sv / Math.max(4, v), ay = clamp(PILOT.ay * R.lat(v), 5, 16), C = new Set(near.length ? [0, s0] : [0]); if (!near.length) D.want = undefined; else if (D.want !== undefined) C.add(D.want);      // 둘레에 아무도 없으면 라인으로 돌아가는 길만 본다
  for (const q of O) for (const j of [Math.round(clamp(q.at, 0, H)), Math.min(H, Math.round(q.at + 12)), Math.min(H, Math.round(q.at + 30))]) for (const g of [1, -1]) C.add(q.y[j] + g * (q.need + 0.12) - L.off[J[j]]); if (near.length) for (const x of [-3, 3]) C.add(s0 + x);
  if (globalThis.DBG) D.dl = [];
  // 길 하나를 재 본다: 옆 자리 sh(j) → 굽음 → 자리마다 낼 수 있는 속도 vp → 시간 tm → 다른 차와 겹치는지
  const a0 = new Float64Array(H + 1), sh = new Float64Array(H + 1), vp = new Float64Array(H + 1), tm = new Float64Array(H + 1), ease = (u) => 10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5, near0 = D.want ?? null; let best = null;
  // 왔다 갔다 하며 막는 차(react): 0.2초 늦게 내 쪽으로 따라 움직인다고 치고, 내가 j에 있을 때 그 차가 어디까지 와 있을지. 그보다 빨리 옆을 지날 수 있어야 지나가는 것으로 친다
  const dodge = (q, j) => { const m = q.mem; if (m.k > j) { m.k = 0; m.y = q.o.lat; m.v = q.o.vl; m.b = 0; } while (m.k < j) { const k = m.k + 1, h = Math.max(1e-3, tm[k] - tm[m.k]); while (m.b < k && tm[m.b + 1] <= tm[k] - 0.2) m.b++; const E = S[J[Math.min(H, k)]].hw - q.o.hw, aim = tm[k] < 0.2 ? q.o.lat : L.off[J[m.b]] + sh[m.b], u = q.react; m.v += clamp(clamp((aim - m.y) * 3, -u, u) - m.v, -8 * h, 8 * h); m.y = clamp(m.y + m.v * h, -E, E); m.k = k; } return m.y; };
  const weigh = (d, back) => { for (const q of O) if (q.react) q.mem.k = 1e9;
    let wall = 0; for (let j = 0; j <= H; j++) { const o = L.off[J[j]], y = clamp(o + sh[j], -e0[j], e0[j]); if (Math.abs(o + sh[j] - y) > 0.4) wall++; sh[j] = y - o; }
    for (let j = 0; j <= H; j++) { const k = J[j], x = L.k[k], q = sh[j], dd = j > 2 && j < H - 2 ? (sh[j + 3] - 2 * q + sh[j - 3]) / (9 * sp * sp) : j <= 2 ? (sh[j + 6] - 2 * sh[j + 3] + q) / (9 * sp * sp) : 0, c = x / Math.max(0.5, 1 - x * q) + dd, off = Math.min(1, Math.abs(q) / 0.8 + Math.abs(dd) * 60), U = P.u(k) * (1 - off) + Math.min(P.u(k), 1.02) * off, ac = Math.max(1e-4, Math.abs(c)), mu = P.mu[k]; let z = P.top[k]; if (off > 0.02) { z = Math.min(95, z + 6); for (let n = 0; n < 4; n++) z = Math.min(95, Math.sqrt(R.lat(z) * mu * U / ac)); } z = Math.min(z, tested[j] * (off > 0.02 ? clamp(z / P.top[k], 0.7, PILOT.wide) : 1)); a0[j] = ac; vp[j] = z; }
    vp[H] = Math.min(vp[H], P.top[J[H]]); for (let j = H - 1; j >= 0; j--) { const k = J[j], z = vp[j + 1], x = z * z * a0[j] / Math.max(1, R.lat(z) * P.mu[k]), b = Math.max(1, R.dec(z, Math.min(1, x)) * P.mu[k] * BRAKE + G9 * S[k].sl); vp[j] = Math.min(vp[j], Math.sqrt(z * z + 2 * b * sp)); }
    const late = Math.max(0, v - vp[0] - 0.6); let u = v, c = 0; tm[0] = 0; for (let j = 0; j < H; j++) { const k = J[j], x = u * u * a0[j] / Math.max(1, R.lat(u) * P.mu[k]), a = R.acc(u, Math.min(1, x)) - G9 * S[k].sl, u1 = Math.min(Math.max(vp[j + 1], Math.sqrt(Math.max(4, u * u - 2 * 45 * sp))), Math.sqrt(Math.max(4, u * u + 2 * a * sp))); c += sp / Math.max(2, (u + u1) / 2); u = u1; tm[j + 1] = c; }
    // 부딪히는지: 내가 j에 있을 그때 그 차는 어디까지 갔는지 보고, 앞뒤로 겹치면서 옆으로도 모자라면 거기부터 막힌다. last: 마지막으로 나란한 자리(그 뒤로는 내 라인으로 돌아가도 된다)
    let block = null, bj = H, tight = 0, last = -1; for (const q of O) { const j0 = Math.max(0, Math.ceil(q.at)); let g = j0; for (let j = 0; j <= H; j++) { const t = tm[j]; while (g < H + 38 && q.t[g + 1] <= t) g++; const pos = t < q.t[j0] ? q.at + (j0 - q.at) * t / Math.max(1e-3, q.t[j0]) : g + Math.min(1, (t - q.t[g]) / Math.max(1e-3, q.t[g + 1] - q.t[g])), ap = pos - j; if (ap > q.m) continue; if (ap < -q.m) break; if (j > last) last = j; const y = L.off[J[j]] + sh[j], z = pos < 0 ? q.o.lat : q.y[Math.min(H, Math.round(pos))], gap = Math.abs(y - (q.react ? dodge(q, j) : z)), need = q.beside && q.now < q.need ? Math.min(q.need, Math.max(w + q.o.hw + 0.05, q.now - 0.03 + t * 0.7)) : q.need; if (gap < need) { if (j < bj) { bj = j; block = q; } break; } if (gap < need + 0.5) tight += 0.01; } }
    const dvE = Math.max(0, P.v[J[H]] - u), aE = Math.max(1.5, R.acc((P.v[J[H]] + u) / 2, 0.2)); let cost = tm[H] + dvE * dvE / (2 * aE * Math.max(8, P.v[J[H]])) + tight * 0.4 + PILOT.off * Math.abs(sh[H]) + wall * 0.004 + late * 0.25 + (near0 !== null ? PILOT.calm * Math.min(2.5, Math.abs(d - near0)) : 0);
    for (const q of O) if (q.at > 0 && q !== block && tm[H] < seen(q, H + q.m)) cost -= PILOT.pass; if (block) cost = Math.max(cost, seen(block, H + block.m) >= 0 ? block.t[Math.min(H + 39, Math.round(H + block.m))] : cost) + PILOT.lose + 0.5 * (1 - bj / H);
    if (globalThis.DBG) (D.dl ||= []).push([+d.toFixed(1) + (back ? '↩' + back * sp : ''), +cost.toFixed(2), +tm[H].toFixed(2), block ? block.o.id : 0, bj * sp | 0, +vp[0].toFixed(0)]);
    if (!best || cost < best.cost) best = { d, cost, block, bj, back, s: Float64Array.from(sh), v: Float64Array.from(vp), t: block ? Float64Array.from(tm) : null }; return { block, last };
  };
  // 먼저 가던 길을 그대로 이어 가는 것부터 재 본다(다시 고를 때마다 처음부터 꺾기 시작하면 옆으로 거의 안 간다)
  if (PILOT.keep && W && W.s && D.want !== undefined) { const k = track.ix(i - W.i); if (k < W.s.length - 8) { for (let j = 0; j <= H; j++) sh[j] = W.s[Math.min(W.s.length - 1, j + k)]; weigh(D.want, W.back ? Math.max(1, W.back - k) : 0); } }
  const seenD = []; for (const d of C) {
    if (!Number.isFinite(d) || Math.abs(d) > 2 * e0[0] + 6 || seenD.some((x) => Math.abs(x - d) < 0.2)) continue; seenD.push(d); const G = clamp(Math.max(v * 0.45, v * Math.sqrt(5.8 * Math.abs(d - s0) / ay)), 7, H * sp * 0.8), A = d - s0, B = m0 * G, K0 = c0 * G * G, path = (j) => { const u = Math.min(1, j * sp / G); return u >= 1 ? d : s0 + B * (u - 6 * u ** 3 + 8 * u ** 4 - 3 * u ** 5) + K0 * (0.5 * u * u - 1.5 * u ** 3 + 1.5 * u ** 4 - 0.5 * u ** 5) + A * ease(u); };
    for (let j = 0; j <= H; j++) sh[j] = path(j); const r = weigh(d, 0);
    // 지나간 뒤에는 내 라인으로 돌아가는 길도 재 본다(코너를 나갈 때 폭을 다 쓸 수 있다)
    if (!r.block && Math.abs(d) > 0.8 && r.last > 0 && r.last < H - 8) { const b = Math.max(r.last + 1, Math.ceil(G / sp)), u = Math.max(8, vp[Math.min(H, b)]), g2 = Math.max(6, u * Math.sqrt(5.8 * Math.abs(d) / clamp(PILOT.ay * R.lat(u), 5, 16)) / sp); if (b < H - 4) { for (let j = 0; j <= H; j++) sh[j] = j <= b ? path(j) : d * (1 - ease(Math.min(1, (j - b) / g2))); weigh(d, b); } }
  }
  // 막는 차가 있으면 한쪽으로 가는 척하다가 반대쪽으로 꺾는 길도 재 본다
  for (const q of O) if (q.react) for (const g of [1, -1]) for (const t1 of [0.5, 0.85]) { const d1 = clamp(D.lat - g * 3, -e0[0], e0[0]) - L.off[i], G1 = Math.max(5, v * t1), j2 = Math.min(H, Math.round(G1 / sp)), d2 = clamp(q.o.lat + g * (q.need + 1.2), -e0[j2], e0[j2]) - L.off[J[j2]], G2 = Math.max(6, v * Math.sqrt(5.8 * Math.abs(d2 - d1) / ay)), B1 = m0 * G1; if (Math.abs(d1 - s0) < 0.8) continue; for (let j = 0; j <= H; j++) { const x = j * sp, u = Math.min(1, x / G1), p1 = u >= 1 ? d1 : s0 + B1 * (u - 6 * u ** 3 + 8 * u ** 4 - 3 * u ** 5) + c0 * G1 * G1 * (0.5 * u * u - 1.5 * u ** 3 + 1.5 * u ** 4 - 0.5 * u ** 5) + (d1 - s0) * ease(u); sh[j] = x <= G1 ? p1 : d1 + (d2 - d1) * ease(Math.min(1, (x - G1) / G2)); } weigh(d2, 0); }
  if (globalThis.DBG) D.dbg = `H${H * sp} ` + O.map((q) => `[${q.o.id} at${(q.at * sp).toFixed(0)} y${q.y[Math.max(0, Math.min(H, Math.ceil(q.at)))].toFixed(1)}→${q.y[H].toFixed(1)} c${M.get(q.o.id).c.toFixed(2)} T${q.t[H].toFixed(2)} n${q.need.toFixed(1)}]`).join('') + ' | ' + D.dl.sort((a, b) => a[1] - b[1]).slice(0, 5).map((x) => x.join('/')).join('  ');
  D.want = best.d; D.goal = best.d; D.hit = false; let cap = Infinity; const q = best.block; if (q) { const o = q.o, d0 = 1.0 + T.head * Math.max(0, o.va), ab = 0.8 * R.dec(Math.max(8, v), 0.3), gap = Math.max(0, o.gap - d0); cap = q.beside ? (q.at > -0.5 ? Math.max(0, o.va - 1.2) : Infinity) : o.gap < d0 * 0.6 ? Math.max(0, o.va - 1.2) : Math.max(0, o.va) + Math.sqrt(2 * ab * gap) * (o.a < -4 ? 0.75 : 1); D.hit = true;
    // 막는 차 꽁무니에 붙어 있으면 옆으로 나가도 다시 막힌다. 조금 물러났다가 달려들면서 속인다
    if (q.react && !q.beside) { const far = 6 + v * 0.3; if (D.run === undefined || D.run.id !== o.id) D.run = { id: o.id, t: 0, back: false }; const K = D.run; K.t = o.gap < 9 ? K.t + 0.06 : Math.max(0, K.t - 0.02); if (!K.back && K.t > 1.6) K.back = true; if (K.back) { if (o.gap > far) { K.back = false; K.t = 0; } else cap = Math.min(cap, Math.max(2, o.va - 4)); } }
    // 못 지나가는 코너라면 꽁무니에 붙어 들어가지 않는다: 늦춰야 할 만큼(Δ)을 코너 전에 미리 늦추고, 코너는 내 속도로 돌아 나와서 다음 직선에서 지나간다
    if (!q.beside && q.at > 0) { let need = 0, js = 0; for (let j = 0; j <= H; j++) { const g = Math.min(H + 39, Math.round(j + q.m + 1)); if (g <= q.at) continue; const x = q.t[g] + 0.06 - best.t[j]; if (x > need) { need = x; js = j; } } let m = 0; for (let j = 0; j <= js; j++) if (best.v[j] < best.v[m]) m = j; const ta = best.t[m]; if (need > 0.05 && ta > 0.35 && ta < 2.6 && js > m) { const f = clamp(ta / (ta + Math.min(need, 0.8) * PILOT.lag), 0.72, 1); cap = Math.min(cap, Math.max(o.va * 0.9, best.v[0] * f)); D.lag = need; } } }
  const a = new Float64Array(H + 1); for (let j = 0; j < H; j++) a[j] = (best.v[j + 1] ** 2 - best.v[j] ** 2) / 2 / sp; bot.local = { i, s: best.s, v: best.v, a, back: best.back }; bot.cap = D.done ? Infinity : cap; D.capT = cap;
}
const G9 = 9.81;

// ── 4. 연습 기록(assets/ace.bin): 맵 101개 × 차 21대를 미리 달려 보고 적어 둔 것(dev/learn2.mjs). 라인은 맵 × 종류마다, 코너마다 한계를 몇 배까지 쓸지(u)는 차마다
// 파일: [머리말 길이, 머리말(JSON), 숫자들]. 머리말 M[맵] = { n 조절점 수, s 추월용 라인 세 개의 자리, 종류: [라인 자리, 구간 자리, 구간 수, u 자리] }
export const REF = { light: 'roadster', sport: 'gr86', turbo: 'rx7', gt: 'm4', super: '720s', formula: 'rb19' }, SHAPES = ['inside', 'late', 'outside'];
let BOOK = null, wait = null;
export function openBook() {
  return (wait ||= (async () => {
    const url = new URL('../assets/ace.bin', import.meta.url); let b; if (typeof window === 'undefined') { const f = await (await import('node:fs/promises')).readFile(url); b = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength); } else { const r = await fetch(url); if (!r.ok) throw new Error(`페이커의 연습 기록을 못 읽었어요 (${r.status})`); b = await r.arrayBuffer(); }
    const n = new DataView(b).getUint32(0, true); BOOK = { h: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), b, o: 4 + n }; return BOOK;
  })().catch((e) => { wait = null; throw e; }));
}
// 이 맵·이 차의 연습 기록이 있는지
export const booked = (track, p) => !!(BOOK && BOOK.h.M[track.def.key]?.[p.cls]);
const nums = (T, at, n) => new T(BOOK.b.slice(BOOK.o + at, BOOK.o + at + n * T.BYTES_PER_ELEMENT));
// 봇(bot.js의 Driver)과 시범 주행에 주는 준비물: 라인과 속도 계획. 기록이 없는 맵이면 그 자리에서 계산한다(2~5초)
// shapes: 추월·방어용 라인의 모양을 만드는 함수(kind → { w, y }). sig: 차 값이 표를 잰 때와 같은지 알아보는 번호
export function aceKit(track, base, p, key, sig, shapes) {
  const K = (track.ace ||= { cars: {}, lines: {} }), id = `${key}|${track.rain}|${BOOK ? 1 : 0}`; if (K.cars[id]) return K.cars[id]; const M = ACE[key] && ACE[key].sig === sig ? ACE[key] : measureAce(p), R = reader(inRain(M, track.rain), p.turn), sky = (r) => (r > 0.7 ? 2 : r ? 1 : 0), wet = sky(track.rain) === sky(WET[track.def.wx] || 0) ? 1 : HAND.wet;      // wet: 연습은 맵의 원래 날씨에서 했다. 다른 날씨로 바꾸면 잰 한계보다 더 쓰던 몫을 줄인다
 
  const m = BOOK && BOOK.h.M[track.def.key], q = m && m[p.cls], sp = q && spline(track), ok = q && sp.n === m.n, lid = `${p.cls}|${track.rain}|${ok ? 1 : 0}`, mm = (at) => Float64Array.from(nums(Int16Array, at, m.n), (x) => x / 1000);
  const L = (K.lines[lid] ||= (() => {
    if (ok) { const R0 = reader(ACE[REF[p.cls]], p.turn), line = (at) => { const c = mm(at), off = sp.make(c); return lineOf(track, off, R0, gripOf(track, p, off), c); }, own = line(q[0]), o = { own }; SHAPES.forEach((k, i) => { o[k] = shapes && m.s ? line(m.s[i]) : own; }); return o; }
    const lim = widths(track, 1.9, roomOf(p.cls)), own = fastestLine(track, p, R, base.off, lim), o = { own }; for (const k of SHAPES) o[k] = shapes && track.N < 7000 ? fastestLine(track, p, R, own.off, lim, { rounds: 60, want: shapes(k) }) : own; return o;
  })());
  // u: 표에 적힌 한계의 몇 배까지 쓸지. 코너는 짧아서 버티는 힘을 잰 값보다 조금 더 낼 수 있고, 얼마나 더 낼 수 있는지는 코너마다 다르다
  const u = ok ? spread(track, nums(Uint16Array, q[1], q[2]), Float64Array.from(nums(Uint8Array, q[3] + BOOK.h.cars[p.cls].indexOf(key) * q[2], q[2]), (x) => { const y = x / 200 - 0.5; return 1 + (y > 0 ? y * wet : y); })) : 1, P = {}; for (const k in L) P[k] = L[k] === L.own && k !== 'own' ? P.own : acePlan(track, L[k], R, gripOf(track, p, L[k].off), { U: k === 'own' ? u : 1 });
  return (K.cars[id] = { L, P, R });
}
