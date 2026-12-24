// 화면 없이 봇이 한 바퀴 달리게 하기(게임과 똑같은 물리). 랩타임 표와 자동 시험에 쓴다.
import { Car } from './physics/car.js';
import { GRIP_ASSIST } from './physics/measure.js';
import { collideWalls } from './physics/walls.js';

const DT = 1 / 1000;

export function runLap(track, p, bot, laps = 1) {
  const N = track.N, open = track.open, car = new Car(p), i0 = open ? Math.max(1, track.startI - 5) : N - 5;
  car.reset(bot.line.x[i0], bot.line.y[i0], bot.line.h[i0]);
  bot.i = i0; bot.inp = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  let idx = i0, lap = -1, t0 = 0, t = 0, half = false, inp = bot.inp;
  const res = { times: [], hits: 0, off: 0, maxErr: 0, vmax: 0, air: 0, spin: false, avg: 0 };
  const surf = (k, x, y) => track.surfaceAt(idx, x, y);
  const ground = track.hilly ? (x, y, o) => track.groundAt(idx, x, y, o) : undefined;
  car.z = track.samples[i0].z;
  for (let n = 0; t < 900; n++) {
    if (n % 16 === 0) {                                   // 사람처럼 1초에 60번쯤 조작을 바꾼다
      const prev = idx;
      idx = track.nearest(car.x, car.y, idx);
      inp = bot.drive(car, 0.016);
      if (open) {
        if (lap < 0 && idx >= track.startI) { t0 = t; lap = 0; }
        if (idx >= track.finishI) { res.times.push(t - t0); break; }
      }
      if (idx > N * 0.45 && idx < N * 0.55) half = true;
      if (!open && prev > N * 0.9 && idx < N * 0.1 && (half || lap < 0)) {
        if (lap >= 0) res.times.push(t - t0);
        t0 = t; lap++; half = false;
        if (res.times.length >= laps) break;
      }
      if (lap >= 0) res.maxErr = Math.max(res.maxErr, Math.hypot(bot.line.x[bot.i] - car.x, bot.line.y[bot.i] - car.y));
      if (Math.abs(track.lateral(idx, car.x, car.y)) > track.samples[idx].hw + 0.3) res.off++;
      res.vmax = Math.max(res.vmax, car.speed * 3.6);
      if (car.air) res.air++;
      if (car.forward < -2) res.spin = true;
    }
    car.step(DT, inp, GRIP_ASSIST, surf, ground);
    if (collideWalls(car, track, idx) > 0.5) res.hits++;
    t += DT;
  }
  return res;
}
