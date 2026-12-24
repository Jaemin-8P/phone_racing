// 차 성능 재기: 시험장에서 재듯이 물리 엔진으로 직접 달려 본 결과(차고 화면의 능력치와 tests/cars-check.mjs가 같이 쓴다)
import { Car } from './car.js';
import { KEY_STEER } from '../keyboard.js';

const DT = 1 / 1000;
const FLAT = { mu: 1, roll: 1, name: 'asphalt' };
export const GRIP_ASSIST = {
  abs: true, absRear: 0.6, cbc: 0.8, tcs: true, esc: true, inwardGuard: true, driftAssist: false, driftPush: 0, driftHold: 0,
  driftStart: false, escPreLatch: true, rearGrip: 1, frontGrip: 1, driftTurn: 0, spinAngle: 0.4, hbAngle: 0.35, lsdLock: 1, speedSteer: true, autoCounter: true, counterGain: 1,
};

export function launch(p, v0 = 0) {
  const car = new Car(p);
  car.vx = v0;
  for (const w of car.wheels) w.omega = v0 / p.wheelRadius;
  let g = 1;
  while (g < p.gears.length && v0 / p.wheelRadius * p.gears[g - 1] * p.finalDrive * 9.55 > p.redline * 0.85) g++;
  car.gear = g;
  return car;
}

// 정지에서 풀악셀: 100·200km/h까지 시간, 최고속
export function accelTest(p, surf = FLAT, limit = 90) {
  const car = launch(p), out = { t100: null, t200: null, vmax: 0 };
  let last = 0;
  for (let i = 0; i < limit / DT; i++) {
    car.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, GRIP_ASSIST, () => surf);
    const k = car.forward * 3.6, t = i * DT;
    if (out.t100 === null && k >= 100) out.t100 = t;
    if (out.t200 === null && k >= 200) out.t200 = t;
    if (i % 4000 === 3999) { if (k - last < 0.6 && t > 12) break; last = k; }
  }
  out.vmax = car.forward * 3.6;
  return out;
}

// 달리다 급정거: 거리(m)
export function brakeTest(p, kmh = 100, surf = FLAT) {
  const car = launch(p, kmh / 3.6);
  for (let i = 0; i < 12000 && car.vx > 0.2; i++) car.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: 0 }, GRIP_ASSIST, () => surf);
  return car.x;
}

// 그 속도에서 핸들을 기본 세기(최대의 절반 = 타이어가 가장 잘 버티는 각도)로 꺾고 버틸 때의 평균 횡G(속도는 악셀로 유지)
export function cornerTest(p, kmh, surf = FLAT) {
  const v0 = kmh / 3.6, car = launch(p, v0);
  let sum = 0, n = 0, slip = 0;
  for (let i = 0; i < 4500; i++) {
    const t = i * DT;
    const thr = Math.min(1, Math.max(0, 0.25 + (v0 - car.speed) * 0.5));
    car.step(DT, { throttle: thr, brake: 0, steer: Math.min(KEY_STEER, t * 1.5), handbrake: 0 }, GRIP_ASSIST, () => surf);
    if (t > 2) { sum += Math.abs(car.accelLat); n++; slip = Math.max(slip, Math.abs(Math.atan2(car.lateral, Math.max(car.forward, 1)))); }
  }
  return { g: sum / n / 9.81, v: car.speed * 3.6, slip: slip * 57.3 };
}

// 방향 전환: 좌우로 빠르게 꺾을 때 차가 따라오는 빠르기(도/초의 최댓값)
export function agilityTest(p, kmh = 70, surf = FLAT) {
  const v0 = kmh / 3.6, car = launch(p, v0);
  let t63 = null, steady = 0;
  const yaw = [];
  for (let i = 0; i < 1500; i++) {
    car.step(DT, { throttle: Math.min(1, Math.max(0, 0.2 + (v0 - car.speed) * 0.5)), brake: 0, steer: KEY_STEER, handbrake: 0 }, GRIP_ASSIST, () => surf);
    yaw.push(Math.abs(car.r));
  }
  steady = yaw.slice(-300).reduce((a, b) => a + b, 0) / 300;
  t63 = yaw.findIndex((v) => v >= steady * 0.9) * DT;
  return { t90: t63, yaw: steady * 57.3 };
}
