// 물리 수치 검증: node tests/physics-check.mjs
// 실제 차의 공개 성능과 비교해서 물리 값이 말이 되는지 확인한다.
import { Car } from '../js/physics/car.js';
import { CARS, TIRES, applyTire } from '../js/data/cars.js';
import { buildTrack } from '../js/track.js';
import { MAPS } from '../js/data/maps.js';
import { collideWalls } from '../js/physics/walls.js';

const DT = 1 / 1000;
const ASPHALT = { mu: 1, roll: 1, name: 'asphalt' };
const flat = () => ASPHALT;
const kmh = (ms) => ms * 3.6;

function run(car, seconds, control, assists = { abs: true, tcs: true, speedSteer: false }) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    const inp = control(t, car);
    if (inp === null) return t;
    car.step(DT, inp, assists, flat);
  }
  return seconds;
}

function check(key) {
  const p = CARS[key];
  const out = { car: p.name };

  // 1) 0→100 km/h, 최고속
  let car = new Car(p);
  let t100 = null, t30 = null;
  run(car, 120, (t, c) => {
    if (t30 === null && kmh(c.forward) >= 30) t30 = t;
    if (t100 === null && kmh(c.forward) >= 100) t100 = t;
    return { throttle: 1, brake: 0, steer: 0, handbrake: 0 };
  });
  out['0-30 km/h (s)'] = t30?.toFixed(2);
  out['0-100 km/h (s)'] = t100?.toFixed(2);
  out['최고속 (km/h)'] = kmh(car.forward).toFixed(0);
  out['최고속 기어'] = car.gear;

  // 2) 100→0 km/h 제동 거리(ABS 켜고/끄고)
  for (const abs of [true, false]) {
    car = new Car(p);
    car.vx = 100 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = 3;
    const x0 = car.x;
    run(car, 10, (t, c) => (t > 0.01 && c.forward < 0.3 ? null : { throttle: 0, brake: 1, steer: 0, handbrake: 0 }), { abs, tcs: true, speedSteer: false });
    out[abs ? '100-0 제동, ABS (m)' : '100-0 제동, ABS 끔·바퀴 잠김 (m)'] = (car.x - x0).toFixed(1);
  }

  // 3) 정상 선회 최대 횡가속도(G): 속도를 유지하며 핸들을 천천히 더 꺾는다
  for (const target of [15, 25]) {
    car = new Car(p);
    car.vx = target;
    for (const w of car.wheels) w.omega = target / p.wheelRadius;
    car.gear = 2;
    let maxG = 0, integ = 0, latF = 0;
    run(car, 40, (t, c) => {
      const err = target - c.speed;
      integ += err * DT;
      const thr = Math.max(0, Math.min(1, 0.4 * err + 0.2 * integ));
      latF += (Math.abs(c.accelLat) - latF) * 0.002;
      if (t > 3 && !c.drifting) maxG = Math.max(maxG, latF / 9.81);
      if (c.drifting && t > 3) return null;
      return { throttle: thr, brake: 0, steer: -Math.min(1, t / 40), handbrake: 0 };
    }, { abs: true, tcs: true, speedSteer: false });
    out[`최대 횡가속 @${Math.round(target * 3.6)}km/h (G)`] = maxG.toFixed(2);
  }

  // 4) 파워 오버스티어: 2단 코너에서 TCS 끄고 악셀 꽉
  car = new Car(p);
  car.vx = 14;
  for (const w of car.wheels) w.omega = 14 / p.wheelRadius;
  car.gear = 2;
  let driftTime = 0;
  run(car, 6, (t, c) => {
    if (c.drifting) driftTime += DT;
    return { throttle: t > 1 ? 1 : 0.3, brake: 0, steer: -0.6, handbrake: 0 };
  }, { abs: true, tcs: false, speedSteer: false });
  out['TCS 끄고 코너에서 풀악셀 → 미끄러진 시간 (s)'] = driftTime.toFixed(2);

  // 5) 조향 보정 켜고 100km/h에서 핸들 끝까지(키보드처럼): 돌긴 돌되 스핀하지 않아야 함
  car = new Car(p);
  car.vx = 100 / 3.6;
  for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
  car.gear = 3;
  let spun = false, maxG = 0;
  run(car, 4, (t, c) => {
    maxG = Math.max(maxG, Math.abs(c.accelLat) / 9.81);
    if (Math.abs(Math.atan2(c.lateral, Math.abs(c.forward))) > 0.5) spun = true;
    return { throttle: 0.35, brake: 0, steer: 1, handbrake: 0 };
  }, { abs: true, tcs: true, speedSteer: true, autoCounter: true });
  out['보정 켜고 100km/h 핸들 끝까지 → 횡가속 (G)'] = maxG.toFixed(2);
  out['  └ 스핀 여부'] = spun ? '스핀함' : '안정';

  // 5-2) 조향 보정 켜고 핸들 끝까지 + 속도 유지: 코너를 최대 그립으로 도는지(위 3번의 최대 횡G와 비교)
  for (const k of [30, 45, 60]) {
    car = new Car(p);
    car.vx = k / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = k < 45 ? 2 : 3;
    let integ = 0, g = 0, n = 0;
    run(car, 5, (t, c) => {
      const err = k / 3.6 - c.speed; integ += err * DT;
      if (t > 2) { g += Math.abs(c.accelLat) / 9.81; n++; }
      return { throttle: Math.max(0, Math.min(1, 0.5 * err + 0.3 * integ)), brake: 0, steer: 1, handbrake: 0 };
    }, { abs: true, tcs: true, speedSteer: true, autoCounter: true });
    out[`보정 켜고 ${k}km/h 핸들 끝까지 → 횡가속 (G) · 회전반경 (m)`] = `${(g / n).toFixed(2)} · ${((k / 3.6) ** 2 / (g / n * 9.81)).toFixed(0)}`;
  }

  // 5-3) 핸들 복원력 단계별: 12° 미끄러진 뒤 핸들 놓기(70km/h, 악셀 30%)
  for (const [lv, gain] of [[2, 0.5], [3, 1], [4, 1.5], [5, 2]]) {
    car = new Car(p);
    car.vx = 70 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = 2;
    let phase = 0, tc = 0, res = '10초 넘게 못 잡음', steer = 0;
    run(car, 10, (t, c) => {
      const beta = Math.atan2(c.lateral, Math.max(Math.abs(c.forward), 1)) * 180 / Math.PI;
      if (!phase && Math.abs(beta) > 12) { phase = 1; tc = t; }
      if (phase && Math.abs(beta) > 75) { res = '스핀'; return null; }
      if (phase && t - tc > 0.3 && Math.abs(beta) < 3 && Math.abs(c.r) < 0.15) { res = `${(t - tc).toFixed(1)}초`; return null; }
      steer = phase ? Math.min(0, steer + 5 * DT) : -1;
      return { throttle: phase ? 0.3 : 1, brake: 0, steer, handbrake: 0 };
    }, { abs: true, tcs: false, speedSteer: true, autoCounter: true, counterGain: gain });
    out[`핸들 복원력 ${lv}단계: 12° 미끄러짐 후 핸들 놓기`] = res;
  }

  // 6) 뒤가 12° 미끄러진 뒤 핸들을 놓고 악셀 30%: 복원력 켜고/끄고 다시 잡히는 시간
  for (const autoCounter of [true, false]) {
    car = new Car(p);
    car.vx = 70 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = 2;
    let phase = 0, tc = 0, res = '10초 넘게 못 잡음', steer = 0;
    run(car, 10, (t, c) => {
      const beta = Math.atan2(c.lateral, Math.max(Math.abs(c.forward), 1)) * 180 / Math.PI;
      if (!phase && Math.abs(beta) > 12) { phase = 1; tc = t; }
      if (phase && Math.abs(beta) > 75) { res = '스핀'; return null; }
      if (phase && t - tc > 0.3 && Math.abs(beta) < 3 && Math.abs(c.r) < 0.15) { res = `${(t - tc).toFixed(1)}초`; return null; }
      steer = phase ? Math.min(0, steer + 5 * DT) : -1;     // 미끄러지면 핸들을 0.2초에 걸쳐 놓는다
      return { throttle: phase ? 0.3 : 1, brake: 0, steer, handbrake: 0 };
    }, { abs: true, tcs: false, speedSteer: true, autoCounter });
    out[`12° 미끄러짐 후 핸들 놓기, 복원력 ${autoCounter ? '켬' : '끔'}`] = res;
  }

  // 7) 미끄러지는 중 악셀: 사이드로 뒤를 날린 뒤 악셀을 밟으면 앞으로 미는 힘이 생기는지
  for (const [tcs, thr] of [[false, 0], [false, 1], [true, 1]]) {
    car = new Car(p);
    car.vx = 60 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = 2;
    run(car, 0.6, (t) => ({ throttle: 0, brake: 0, steer: -0.6, handbrake: t < 0.35 ? 1 : 0 }), { abs: true, tcs: false, speedSteer: true, autoCounter: true });
    const v0 = Math.hypot(car.vx, car.vy);
    run(car, 0.5, () => ({ throttle: thr, brake: 0, steer: -0.2, handbrake: 0 }), { abs: true, tcs, speedSteer: true, autoCounter: true });
    const dv = (Math.hypot(car.vx, car.vy) - v0) / 0.5;
    out[`미끄러지는 중 악셀 ${thr * 100}%${thr ? (tcs ? ', TCS 켬' : ', TCS 끔') : ''} → 속도 변화 (km/h/초)`] = (dv * 3.6).toFixed(1);
  }

  // 7-2) 드리프트: TCS 끄고 악셀 끝까지(키보드처럼) 유지 — 드리프트 보조 켜고/끄고
  for (const [driftAssist, driftPush] of [[true, 4], [true, 0], [false, 0]]) {
    car = new Car(p);
    car.vx = 50 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / p.wheelRadius;
    car.gear = 2;
    let phase = 0, n = 0, sum = 0, res = null, steer = 0;
    run(car, 8, (t, c) => {
      const beta = Math.atan2(c.lateral, Math.max(Math.abs(c.forward), 1)) * 180 / Math.PI;
      if (!phase && Math.abs(beta) > 15) phase = 1;
      if (phase) { sum += Math.abs(beta); n++; if (Math.abs(beta) > 80) { res = `스핀 (${(n / 1000).toFixed(1)}초 만에)`; return null; } }
      const target = -1;                                       // 키보드처럼 코너 방향 키를 계속 누름(카운터는 복원력이)
      steer = steer < target ? Math.min(target, steer + 5 * DT) : Math.max(target, steer - 5 * DT);
      return { throttle: 1, brake: 0, steer, handbrake: 0 };
    }, { abs: true, tcs: false, speedSteer: true, autoCounter: true, driftAssist, driftPush });
    out[`드리프트(코너 키·악셀 끝까지 유지, 50km/h 진입) 보조 ${driftAssist ? '켬' : '끔'}${driftPush ? '+추진' : ''}`] = res || `${(n / 1000).toFixed(1)}초 유지 · 평균 ${(sum / n).toFixed(0)}° · 끝 속도 ${kmh(car.speed).toFixed(0)}km/h`;
  }

  // 7-3) 타이어별 제동·코너
  for (const [key, tt] of Object.entries(TIRES)) {
    const pt = applyTire(p, key);
    car = new Car(pt);
    car.vx = 100 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / pt.wheelRadius;
    car.gear = 3;
    const x0 = car.x;
    run(car, 10, (t, c) => (t > 0.01 && c.forward < 0.3 ? null : { throttle: 0, brake: 1, steer: 0, handbrake: 0 }));
    const dist = car.x - x0;
    car = new Car(pt);
    car.vx = 45 / 3.6;
    for (const w of car.wheels) w.omega = car.vx / pt.wheelRadius;
    car.gear = 2;
    let integ = 0, g = 0, n = 0;
    run(car, 5, (t, c) => {
      const err = 45 / 3.6 - c.speed; integ += err * DT;
      if (t > 2) { g += Math.abs(c.accelLat) / 9.81; n++; }
      return { throttle: Math.max(0, Math.min(1, 0.5 * err + 0.3 * integ)), brake: 0, steer: 1, handbrake: 0 };
    }, { abs: true, tcs: true, speedSteer: true, autoCounter: true });
    out[`타이어 ${tt.name}: 100-0 (m) · 45km/h 핸들 끝까지 (G)`] = `${dist.toFixed(1)} · ${(g / n).toFixed(2)}`;
  }

  // 7-5) 주행 모드 차이(세미슬릭): 코너에서 악셀 떼기 / 반만 밟기 → 차가 옆으로 돌아간 최대 각도
  {
    const ps = applyTire(p, 'semi');
    const GRIP = { abs: true, absRear: 0.6, cbc: 0.8, tcs: true, esc: true, inwardGuard: true, speedSteer: true, autoCounter: true };
    const DRIFT = { abs: true, tcs: false, driftAssist: true, driftPush: 4, speedSteer: true, autoCounter: true, rearGrip: 0.96, lsdLock: 1.5, maxSteer: 0.79, inwardGuard: true, driftStart: true, escPreLatch: true, absRear: 0.6, cbc: 0.8, driftHold: 1.0 };
    for (const [name, a] of [['그립', GRIP], ['드리프트', DRIFT]]) {
      const res = [];
      for (const [kmhIn, gear, thrFn] of [[70, 3, (t) => (t < 1.8 ? 0.6 : 0)], [55, 2, () => 0.5]]) {
        car = new Car(ps);
        car.vx = kmhIn / 3.6;
        for (const w of car.wheels) w.omega = car.vx / ps.wheelRadius;
        car.gear = gear;
        let st = 0, mb = 0;
        run(car, 3.5, (t, c) => {
          st = Math.min(1, st + 3 * DT);
          mb = Math.max(mb, Math.abs(Math.atan2(c.lateral, Math.max(Math.abs(c.forward), 1)) * 180 / Math.PI));
          return { throttle: thrFn(t), brake: 0, steer: st, handbrake: 0 };
        }, a);
        res.push(mb.toFixed(0) + '°');
      }
      out[`${name} 모드: 코너에서 악셀 떼기 · 반만 밟기 → 최대 옆 미끄럼각`] = res.join(' · ');
      // 60km/h 코너에서 사이드 0.4초 → 악셀 0.8: 최대각 · 미끄러지기 시작한 뒤 1.2초간 줄어든 속도
      car = new Car(ps);
      car.vx = 60 / 3.6;
      for (const w of car.wheels) w.omega = car.vx / ps.wheelRadius;
      car.gear = 2;
      let mb = 0, t0 = null, v0 = 0, vMin = 1e9, spun = false;
      run(car, 4, (t, c) => {
        const b = Math.abs(Math.atan2(c.lateral, Math.max(Math.abs(c.forward), 1)) * 180 / Math.PI);
        mb = Math.max(mb, b); if (b > 80) spun = true;
        const sp = Math.hypot(c.forward, c.lateral) * 3.6;
        if (t0 === null && b > 4) { t0 = t; v0 = sp; }
        if (t0 !== null && t < t0 + 1.2) vMin = Math.min(vMin, sp);
        return { throttle: t > 0.9 ? 0.8 : 0, brake: 0, steer: Math.min(1, t * 3), handbrake: t > 0.5 && t < 0.9 ? 1 : 0 };
      }, a);
      out[`${name} 모드: 사이드 0.4초 후 악셀 → 최대 옆 미끄럼각 · 1.2초간 줄어든 속도`] = spun ? '스핀' : `${mb.toFixed(0)}° · -${(v0 - vMin).toFixed(0)}km/h`;
    }
  }

  // 7-6) 그립 모드, 90km/h에서 브레이크 끝까지 밟으며 핸들 끝까지 → 뒤차축 최대 미끄럼각(타이어별)
  {
    const GRIP = { abs: true, absRear: 0.6, cbc: 0.8, tcs: true, esc: true, inwardGuard: true, speedSteer: true, autoCounter: true };
    const res = [];
    for (const tk of ['street', 'sport', 'semi']) {
      const pt = applyTire(p, tk);
      car = new Car(pt); car.vx = 90 / 3.6;
      for (const w of car.wheels) w.omega = car.vx / pt.wheelRadius;
      car.gear = 3;
      let mr = 0;
      run(car, 3, (t, c) => {
        if (c.forward > 3) mr = Math.max(mr, Math.abs(Math.atan2(c.lateral - c.b * c.r, c.forward)) * 180 / Math.PI);
        return { throttle: t > 1.5 ? 0.5 : 0, brake: t < 1.5 ? 1 : 0, steer: Math.min(1, t * 4), handbrake: 0 };
      }, GRIP);
      res.push(mr.toFixed(0) + '°');
    }
    out['그립 모드 90km/h 브레이크+핸들 끝까지 → 뒤 미끄럼각 (순정 · 스포츠 · 세미슬릭)'] = res.join(' · ');
  }

  // 7-7) 고속 안정: 120km/h 풀악셀에서 핸들 톡(0.3초) 치고 놓기 / 반만 계속 꺾기 → 최대 옆 미끄럼각 → 4.5초 뒤 각도(순정)
  {
    const pt = applyTire(p, 'street');
    const DRIFT = { abs: true, absRear: 0.6, cbc: 0.8, tcs: false, driftAssist: true, driftPush: 4, driftStart: true, escPreLatch: true, driftHold: 1.0, rearGrip: 0.96, lsdLock: 1.5, maxSteer: 0.79, inwardGuard: true, speedSteer: true, autoCounter: true, counterGain: 1 };
    const res = [];
    for (const f of [(t) => (t > 0.5 && t < 0.8 ? 1 : 0), (t) => (t > 0.5 ? 0.5 : 0)]) {
      car = new Car(pt); car.vx = 120 / 3.6;
      for (const w of car.wheels) w.omega = car.vx / pt.wheelRadius;
      car.gear = 4;
      let mb = 0;
      run(car, 5, (t, c) => { mb = Math.max(mb, Math.abs(Math.atan2(c.lateral, c.forward)) * 180 / Math.PI); return { throttle: 1, brake: 0, steer: f(t), handbrake: 0 }; }, DRIFT);
      res.push(`${mb.toFixed(0)}°→${(Math.abs(Math.atan2(car.lateral, car.forward)) * 180 / Math.PI).toFixed(0)}°`);
    }
    out['드리프트 모드 120km/h 풀악셀: 핸들 톡 치고 놓기 · 반만 계속 → 최대각→4.5초 뒤 (순정)'] = res.join(' · ');
  }

  // 7-4) 후진: S를 계속 누르고 핸들 살짝 → 헛돎·미끄러짐 없이 약 25km/h까지
  for (const tcs of [true, false]) {
    car = new Car(p);
    let maxSpin = 0, maxRearSlip = 0, b = 0;
    run(car, 4, (t, c) => {
      b = Math.min(1, b + 4 * DT);
      if (c.dir < 0 && t > 1) { maxSpin = Math.max(maxSpin, -Math.min(c.wheels[2].kappa, c.wheels[3].kappa)); maxRearSlip = Math.max(maxRearSlip, Math.abs(c.wheels[2].alpha) * 180 / Math.PI); }
      return { throttle: 0, brake: b, steer: t > 1.5 ? 0.5 : 0, handbrake: 0 };
    }, { abs: true, tcs, speedSteer: true, autoCounter: true, driftAssist: true });
    out[`후진 (TCS ${tcs ? '켬' : '끔'}) → 속도 · 뒷바퀴 헛돎 · 뒷바퀴 옆 미끄럼각`] = `${kmh(-car.forward).toFixed(0)}km/h · ${maxSpin.toFixed(2)} · ${maxRearSlip.toFixed(1)}°`;
  }

  // 8) 방호벽 충돌: 메인 직선에서 바깥 벽으로 비스듬히(각도별) 들이받기
  const track = buildTrack(MAPS.practice);
  for (const [ang, kmhIn] of [[15, 100], [35, 80], [90, 50]]) {
    car = new Car(p);
    const i0 = 40, s0 = track.samples[i0];
    const psi = Math.atan2(s0.ty, s0.tx) - ang * Math.PI / 180;      // 오른쪽(바깥 벽) 쪽으로 틀기
    car.reset(s0.x, s0.y, psi);
    car.vx = Math.cos(psi) * kmhIn / 3.6; car.vy = Math.sin(psi) * kmhIn / 3.6;
    for (const w of car.wheels) w.omega = kmhIn / 3.6 / p.wheelRadius;
    car.gear = 3;
    let idx = i0, firstHit = null, maxOut = 0, vAfter = null, tHit = 0;
    run(car, 3, (t, c) => {
      idx = track.nearest(c.x, c.y, idx);
      const h = collideWalls(c, track, idx);
      if (h > 0 && firstHit === null) { firstHit = h; tHit = t; }
      if (firstHit !== null && vAfter === null && t - tHit > 0.15) vAfter = c.speed;
      const lat = track.lateral(idx, c.x, c.y);
      maxOut = Math.max(maxOut, Math.abs(lat) - (lat > 0 ? track.wallL[idx] : track.wallR[idx]));
      return { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    });
    out[`벽 충돌 ${ang}° ${kmhIn}km/h → 0.15초 뒤 속도 (km/h)`] = vAfter === null ? '안 부딪힘' : kmh(vAfter).toFixed(0);
    out[`  └ ${ang}° 벽 뚫림`] = maxOut > 0.05 ? `뚫림 ${maxOut.toFixed(2)}m` : '없음';
  }

  return out;
}

// 기본은 기준 차(MX-5). 다른 차는 node tests/physics-check.mjs <차 키>
console.table(check(process.argv[2] || 'mx5'));
