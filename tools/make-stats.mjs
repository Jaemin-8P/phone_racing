// 차 × 맵 랩타임 표와 능력치 만들기 → js/data/stats.js
// 차나 맵을 바꾼 뒤에 실행: node tools/make-stats.mjs   (6분쯤 걸림)
// 맵 몇 개만 바꿨으면: node tools/make-stats.mjs dirt,maple   (그 맵의 랩타임만 다시 재고, 균형 배율은 그대로)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { buildTrack } from '../js/track.js';
import { MAPS } from '../js/data/maps.js';
import { CARS, applyTire, applyBalance } from '../js/data/cars.js';
import { Bot, racingLine, envelope } from '../js/bot.js';
import { runLap } from '../js/sim.js';
import { accelTest, brakeTest, cornerTest, agilityTest } from '../js/physics/measure.js';

const ONLY = process.argv[2] ? process.argv[2].split(',') : null;
const MAP_KEYS = Object.keys(MAPS).filter((m) => !ONLY || ONLY.includes(m)), CAR_KEYS = Object.keys(CARS), ROAD = CAR_KEYS.filter((k) => CARS[k].cls !== 'formula');

function lapFor(tracks, p, m) {
  const tr = tracks[m], line = racingLine(tr, p.width), env = envelope(p);
  const drive = (use) => { const bot = new Bot(tr, p, { use, line, env }), r = runLap(tr, p, bot, 1); return r.times.length && !r.hits && r.off < 3 && !r.spin ? { t: r.times[0], plan: bot.plan.time, vmax: r.vmax } : null; };
  // 모든 차를 '한계의 93%'로 똑같이 밀어붙인 랩. 우연한 실수 하나로 순위가 바뀌지 않게, 실수하면 바로 옆 세기로 달려서 93% 랩으로 환산한다
  const ref = new Bot(tr, p, { use: 0.93, line, env }).plan.time;
  for (const use of [0.93, 0.92, 0.94, 0.91, 0.95]) { const r = drive(use); if (r) return { t: r.t * ref / r.plan, use, vmax: r.vmax }; }
  // 그래도 계속 실수하면(흙길의 고출력 후륜처럼) 정말로 다루기 어려운 것이니 안전한 속도까지 늦춘 랩을 그대로 쓴다
  for (let use = 0.88; use > 0.6; use -= 0.03) { const r = drive(use); if (r) return { t: r.t, use, vmax: r.vmax }; }
  return { t: null };
}

function write(spec, bal, laps, even) {
  fs.writeFileSync(new URL('../js/data/stats.js', import.meta.url), `// 자동으로 만든 파일: node tools/make-stats.mjs (봇이 게임과 같은 물리로 직접 달린 결과. 세미슬릭 타이어)
// LAPS: 실제 성능 랩타임(초), LAPS_EVEN: 균형 맞추기를 켰을 때, BALANCE: 균형용 출력·그립 배율, SPEC: 측정한 성능
export const SPEC = ${JSON.stringify(spec, null, 1)};
export const BALANCE = ${JSON.stringify(bal, null, 1)};
export const LAPS = ${JSON.stringify(laps, null, 1)};
export const LAPS_EVEN = ${JSON.stringify(even, null, 1)};
`);
}

if (!isMainThread) {
  const tracks = {}; for (const m of MAP_KEYS) tracks[m] = buildTrack(MAPS[m]);
  parentPort.on('message', ({ id, car, map, bal }) => {
    const p = applyBalance(applyTire(CARS[car], 'semi'), bal);
    parentPort.postMessage({ id, res: lapFor(tracks, p, map) });
  });
} else {
  const n = Math.max(1, Number(process.env.JOBS || 2));
  const workers = Array.from({ length: n }, () => new Worker(new URL(import.meta.url)));
  const runAll = (jobs) => new Promise((done) => {
    const out = new Array(jobs.length); let next = 0, left = jobs.length;
    for (const w of workers) {
      const feed = () => { if (next < jobs.length) { w.postMessage({ id: next, ...jobs[next] }); next++; } };
      w.removeAllListeners('message');
      w.on('message', ({ id, res }) => { out[id] = res; if (--left === 0) done(out); else feed(); });
      feed();
    }
  });
  const table = async (cars, bal) => {
    const jobs = []; for (const c of cars) for (const m of MAP_KEYS) if (CARS[c].cls !== 'formula' || MAPS[m].cls === 'circuit') jobs.push({ car: c, map: m, bal: bal && bal[c] });
    const res = await runAll(jobs), t = {};
    jobs.forEach((j, i) => { (t[j.car] = t[j.car] || {})[j.map] = res[i]; });
    return t;
  };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

  console.log('실제 성능 랩타임…');
  const real = await table(CAR_KEYS, null);
  if (ONLY) {
    const old = await import('../js/data/stats.js'), even = await table(ROAD, old.BALANCE), put = (dst, t) => { for (const c in t) for (const m in t[c]) dst[c][m] = t[c][m].t == null ? null : +t[c][m].t.toFixed(2); return dst; };
    write(old.SPEC, old.BALANCE, put(structuredClone(old.LAPS), real), put(structuredClone(old.LAPS_EVEN), even));
    for (const m of MAP_KEYS) console.log(MAPS[m].name, ROAD.filter((c) => even[c][m].t).sort((a, b) => even[a][m].t - even[b][m].t).map((c) => `${CARS[c].short} ${even[c][m].t.toFixed(1)}`).join(' · '));
    for (const w of workers) w.terminate();
    process.exit(0);
  }

  // 균형: '실제로 쓰는 힘'(변속하며 쓰는 구간의 평균 출력)/무게 의 차이를 85% 줄이고(직선 강점은 조금 남기고), 나머지는 그립으로 맞춘다
  const usable = (p) => {
    const at = (rpm) => { const T = p.torqueCurve; for (let i = 1; i < T.length; i++) if (rpm <= T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (rpm - T[i - 1][0]) / (T[i][0] - T[i - 1][0]); return T[T.length - 1][1]; };
    if (p.gears.length < 2) { const v = []; for (let r = 5500; r <= p.redline * 0.8; r += 300) v.push(at(r) * r); return mean(v); }      // 전기차
    const out = []; for (let g = 1; g < Math.min(p.gears.length, 6); g++) { const lo = p.redline * p.gears[g] / p.gears[g - 1], v = []; for (let k = 0; k <= 20; k++) { const r = lo + (p.redline - lo) * k / 20; v.push(at(r) * r); } out.push(mean(v)); } return mean(out);
  };
  const pw = Object.fromEntries(ROAD.map((c) => [c, usable(CARS[c]) / (CARS[c].mass + 75)]));
  const ref = Math.exp(mean(ROAD.map((c) => Math.log(pw[c]))));
  const bal = Object.fromEntries(ROAD.map((c) => [c, { power: +((ref / pw[c]) ** 0.85).toFixed(3), grip: 1 }]));
  let even = null;
  const LAST = 5;
  for (let it = 0; it <= LAST; it++) {
    even = await table(ROAD, bal);
    const mapMean = Object.fromEntries(MAP_KEYS.map((m) => [m, mean(ROAD.map((c) => Math.log(even[c][m].t || 300)))]));
    let worst = 0;
    for (const c of ROAD) {
      const d = mean(MAP_KEYS.map((m) => Math.log(even[c][m].t || 300) - mapMean[m]));
      worst = Math.max(worst, Math.abs(d));
      if (it < LAST) bal[c].grip = +(bal[c].grip * Math.exp(1.9 * d)).toFixed(3);
    }
    console.log(`균형 ${it + 1}회: 평균 차이 최대 ${(worst * 100).toFixed(2)}%`, ROAD.map((c) => `${c} 출력×${bal[c].power} 그립×${bal[c].grip}`).join(', '));
  }

  // 능력치(실제 성능, 세미슬릭)
  const spec = {};
  for (const c of CAR_KEYS) {
    const p = applyTire(CARS[c], 'semi'), a = accelTest(p);
    spec[c] = { t100: +a.t100.toFixed(2), vmax: Math.round(a.vmax), brake: +brakeTest(p).toFixed(1), g60: +cornerTest(p, 60).g.toFixed(2), g170: +cornerTest(p, 170).g.toFixed(2), turn: +agilityTest(p).t90.toFixed(3) };
  }
  const pack = (t) => Object.fromEntries(Object.entries(t).map(([c, o]) => [c, Object.fromEntries(Object.entries(o).map(([m, r]) => [m, r.t == null ? null : +r.t.toFixed(2)]))]));
  write(spec, bal, pack(real), pack(even));
  const show = (t, cars) => { for (const m of MAP_KEYS) { const l = cars.filter((c) => t[c][m] && t[c][m].t).sort((a, b) => t[a][m].t - t[b][m].t); console.log(MAPS[m].name.padEnd(10), l.map((c) => `${CARS[c].short} ${t[c][m].t.toFixed(1)}`).join(' · ')); } };
  console.log('\n[실제 성능]'); show(real, ROAD); console.log('\n[균형]'); show(even, ROAD);
  for (const w of workers) w.terminate();
}
