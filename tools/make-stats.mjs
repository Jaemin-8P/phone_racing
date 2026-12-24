// 차 × 맵 예상 기록, 균형 배율, 능력치 만들기 → js/data/stats.js
//   node tools/make-stats.mjs            전부 새로(차를 바꿨을 때, 1~2분)
//   node tools/make-stats.mjs laps       기록 표만(맵을 더하거나 바꿨을 때, 20초쯤)
//   node tools/make-stats.mjs spa,akina  그 맵의 기록만
// 맵이 100개라 모든 조합을 직접 달리지 않고, 봇이 세우는 속도 계획(코너마다 낼 수 있는 속도)으로 시간을 계산한다. 직접 달린 랩과 2~3% 안에서 맞는다
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { buildTrack } from '../js/track.js';
import { MAPS, WET } from '../js/data/maps.js';
import { loadGeo } from '../js/data/geo.js';
import { CARS, applyTire, applyBalance } from '../js/data/cars.js';
import { racingLine, envelope, speedPlan } from '../js/bot.js';
import { accelTest, brakeTest, cornerTest, agilityTest } from '../js/physics/measure.js';

const FILE = new URL('../js/data/stats.js', import.meta.url), ROAD = Object.keys(CARS).filter((k) => CARS[k].cls !== 'formula'), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
if (!isMainThread) {
  const base = Object.keys(CARS).map((c) => { const p = applyTire(CARS[c], 'semi'); return ['LAPS', c, p, envelope(p)]; }); let even = []; const memo = {};
  parentPort.on('message', async ({ bal, m, only }) => {
    if (bal) { even = ROAD.map((c) => { const p = applyBalance(applyTire(CARS[c], 'semi'), bal[c]); return ['LAPS_EVEN', c, p, envelope(p)]; }); parentPort.postMessage({}); return; }
    if (!memo[m]) { const tr = buildTrack(MAPS[m], await loadGeo(MAPS[m])); tr.rain = WET[MAPS[m].wx] || 0; memo[m] = [tr, racingLine(tr, 1.9)]; }
    const [tr, line] = memo[m], res = []; for (const [t, c, p, env] of only === 'even' ? even : [...base, ...even]) res.push([t, c, +(speedPlan(tr, line, env, p, 0.93).time * 1.04).toFixed(1)]);
    parentPort.postMessage({ m, res });
  });
} else {
  const arg = process.argv[2], pick = arg && arg !== 'laps' ? arg.split(',') : null, keys = Object.keys(MAPS).filter((k) => !pick || pick.includes(k)), t0 = Date.now(), W = Array.from({ length: Number(process.env.JOBS || 2) }, () => new Worker(new URL(import.meta.url)));
  const send = (w, msg) => new Promise((ok) => { w.once('message', ok); w.postMessage(msg); });
  const setBal = (bal) => Promise.all(W.map((w) => send(w, { bal })));
  const table = async (list, only) => { const T = { LAPS: {}, LAPS_EVEN: {} }, q = list.slice(); await Promise.all(W.map(async (w) => { while (q.length) { const { m, res } = await send(w, { m: q.shift(), only }); for (const [t, c, v] of res) (T[t][c] ||= {})[m] = v; } })); return T; };
  let old = {}; try { old = await import('../js/data/stats.js'); } catch (e) { /* 처음 만들 때 */ }
  let bal = old.BALANCE, spec = old.SPEC;
  if (!arg) {
    // 균형: '실제로 쓰는 힘'(변속하며 쓰는 구간의 평균 출력)/무게 의 차이를 85% 줄이고(직선 강점은 조금 남기고), 나머지는 그립으로 맞춘다
    const usable = (p) => { const at = (rpm) => { const T = p.torqueCurve; for (let i = 1; i < T.length; i++) if (rpm <= T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (rpm - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); return T[T.length - 1][1]; }; if (p.gears.length < 2) { const v = []; for (let r = 5500; r <= p.redline * 0.8; r += 300) v.push(at(r) * r); return mean(v); } const out = []; for (let g = 1; g < Math.min(p.gears.length, 6); g++) { const lo = p.redline * p.gears[g] / p.gears[g - 1], v = []; for (let k = 0; k <= 20; k++) { const r = lo + (p.redline - lo) * k / 20; v.push(at(r) * r); } out.push(mean(v)); } return mean(out); };
    const pw = Object.fromEntries(ROAD.map((c) => [c, usable(CARS[c]) / (CARS[c].mass + 75)])), ref = Math.exp(mean(ROAD.map((c) => Math.log(pw[c])))), M = keys.filter((m) => MAPS[m].cls !== 'highway');
    bal = Object.fromEntries(ROAD.map((c) => [c, { power: +((ref / pw[c]) ** 0.85).toFixed(3), grip: old.BALANCE?.[c]?.grip ?? 1 }]));
    for (let it = 0; it < 6; it++) {
      await setBal(bal); const { LAPS_EVEN: E } = await table(M, 'even'), avg = Object.fromEntries(M.map((m) => [m, mean(ROAD.map((c) => Math.log(E[c][m])))])); let worst = 0;
      for (const c of ROAD) { const d = mean(M.map((m) => Math.log(E[c][m]) - avg[m])); worst = Math.max(worst, Math.abs(d)); if (it < 5) bal[c].grip = +(bal[c].grip * Math.exp(1.7 * d)).toFixed(3); }
      console.log(`균형 ${it + 1}회: 평균 차이 최대 ${(worst * 100).toFixed(2)}%`, ROAD.map((c) => `${c} ×${bal[c].power}/×${bal[c].grip}`).join(' '));
    }
    spec = {}; for (const c of Object.keys(CARS)) { const p = applyTire(CARS[c], 'semi'), a = accelTest(p); spec[c] = { t100: +a.t100.toFixed(2), vmax: Math.round(a.vmax), brake: +brakeTest(p).toFixed(1), g60: +cornerTest(p, 60).g.toFixed(2), g170: +cornerTest(p, 170).g.toFixed(2), turn: +agilityTest(p).t90.toFixed(3) }; }
  }
  await setBal(bal); const T = await table(keys);
  if (pick) for (const t in T) for (const c in T[t]) T[t][c] = { ...Object.fromEntries(Object.entries(old[t]?.[c] || {}).filter(([m]) => MAPS[m])), ...T[t][c] };
  const row = (o) => '{\n' + Object.entries(o).map(([c, l]) => ` ${JSON.stringify(c)}:${JSON.stringify(l)}`).join(',\n') + '\n}';
  fs.writeFileSync(FILE, `// 자동으로 만든 파일: node tools/make-stats.mjs (세미슬릭 타이어, 봇의 속도 계획으로 계산한 예상 기록)
// LAPS: 실제 성능 기록(초), LAPS_EVEN: 균형 맞추기를 켰을 때, BALANCE: 균형용 출력·그립 배율, SPEC: 측정한 성능
export const SPEC = ${row(spec)};
export const BALANCE = ${row(bal)};
export const LAPS = ${row(T.LAPS)};
export const LAPS_EVEN = ${row(T.LAPS_EVEN)};
`);
  console.log('끝', ((Date.now() - t0) / 1000).toFixed(0) + '초'); for (const w of W) w.terminate();
}
