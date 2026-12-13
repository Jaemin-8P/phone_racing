// 차량 물리 (평지용)
// ─────────────────────────────────────────────
// 입력(악셀·브레이크·핸들·사이드) → 엔진·변속기·LSD → 바퀴 회전 → 타이어 힘 → 차체 움직임.
// 화면(Three.js)과 완전히 분리돼 있어서 node에서도 그대로 돌아간다(tests/physics-check.mjs).
//
// 좌표: 지면을 x, y 평면으로 본다. psi = 차가 바라보는 방향(rad), 앞 = (cos psi, sin psi).
// 차체 기준 좌표: x = 앞, y = 왼쪽.

import { tireForce } from './tire.js';

const G = 9.81;
const RHO = 1.2;      // 공기 밀도 kg/m³
const TAU = Math.PI * 2;

function lerp(a, b, t) { return a + (b - a) * t; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function torqueAt(curve, rpm) {
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (rpm <= curve[i][0]) {
      const [r0, t0] = curve[i - 1], [r1, t1] = curve[i];
      return lerp(t0, t1, (rpm - r0) / (r1 - r0));
    }
  }
  return curve[curve.length - 1][1];
}

export class Car {
  constructor(p) {
    this.p = p;
    const L = p.wheelbase;
    this.mass = p.mass + p.driverMass;
    this.b = L * p.frontWeight;          // 무게중심 → 뒷차축
    this.a = L - this.b;                 // 무게중심 → 앞차축
    this.Iz = p.yawInertia ?? this.mass * (p.length ** 2 + p.width ** 2) / 12 * 0.9;
    const rear = p.driven === 'rear', all = p.driven === 'all', front = p.driven === 'front';
    this.wheels = [
      { name: 'FL', x: this.a, y: p.trackF / 2, front: true, driven: front || all },
      { name: 'FR', x: this.a, y: -p.trackF / 2, front: true, driven: front || all },
      { name: 'RL', x: -this.b, y: p.trackR / 2, front: false, driven: rear || all },
      { name: 'RR', x: -this.b, y: -p.trackR / 2, front: false, driven: rear || all },
    ];
    for (const w of this.wheels) {
      Object.assign(w, { omega: 0, fz: 0, fx: 0, fy: 0, rho: 0, kappa: 0, alpha: 0, absF: 1, angle: 0, surface: 'asphalt' });
    }
    this._tire = { fx: 0, fy: 0, rho: 0 };
    this.reset(0, 0, 0);
  }

  reset(x, y, psi) {
    this.x = x; this.y = y; this.psi = psi;
    this.vx = 0; this.vy = 0; this.r = 0;
    this.axF = 0; this.ayF = 0;          // 서스펜션 지연을 거친 가속도(하중 이동용)
    this.gear = 1; this.dir = 1;         // dir: 1 전진, -1 후진
    this.rpm = this.p.idleRpm;
    this.shiftTimer = 0; this.shiftCooldown = 0; this.reverseTimer = 0;
    this.tcsCut = 1;
    this.delta = 0;
    this.clutchSlip = true;
    for (const w of this.wheels) { w.omega = 0; w.absF = 1; w.angle = 0; }
    this.forward = 0; this.lateral = 0; this.speed = 0;
    this.accelLong = 0; this.accelLat = 0;
    this.drifting = false;
  }

  gearRatio() {
    const p = this.p;
    return this.dir < 0 ? -p.reverseGear : p.gears[this.gear - 1];
  }

  // inp: { throttle, brake, steer, handbrake } 0..1, steer -1(왼)..1(오른)
  // assists: { abs, tcs, speedSteer }
  // surfaceAt(i, worldX, worldY) → { mu, roll, name }
  step(dt, inp, assists, surfaceAt) {
    const p = this.p, m = this.mass, R = p.wheelRadius;
    const cos = Math.cos(this.psi), sin = Math.sin(this.psi);
    const u = this.vx * cos + this.vy * sin;     // 앞 방향 속도
    const v = -this.vx * sin + this.vy * cos;    // 왼쪽 방향 속도
    const r = this.r;
    const speed = Math.hypot(u, v);

    // ── 전진/후진 전환: 멈춘 상태에서 브레이크를 계속 밟으면 후진
    let throttle = inp.throttle, brake = inp.brake;
    if (this.dir > 0) {
      if (u < 0.5 && inp.brake > 0.3 && inp.throttle < 0.05) this.reverseTimer += dt; else this.reverseTimer = 0;
      if (this.reverseTimer > 0.4) { this.dir = -1; this.reverseTimer = 0; }
    } else {
      if (u > -0.5 && inp.throttle > 0.3 && inp.brake < 0.05) this.reverseTimer += dt; else this.reverseTimer = 0;
      if (this.reverseTimer > 0.25) { this.dir = 1; this.gear = 1; this.reverseTimer = 0; }
    }
    if (this.dir < 0) { throttle = inp.brake; brake = inp.throttle; }

    // ── 조향
    // 조향 보정이 켜져 있으면 '앞바퀴가 그립 한계 근처까지만' 꺾이게 제한한다.
    // (그 속도에서 최대 그립으로 돌 때 필요한 각도 + 타이어 최대 그립 각도)
    // 키보드처럼 끝까지 꺾는 입력에서도 앞바퀴가 과하게 미끄러지지 않는다.
    // 차가 미끄러지는 중이면 카운터 방향으로는 미끄러진 각도만큼 더 꺾을 수 있다.
    const want = -clamp(inp.steer, -1, 1);                // 입력 +(오른쪽) → 바퀴각 −
    let limit = p.maxSteer;
    if (assists.speedSteer) {
      const uu = Math.max(Math.abs(u), 1);
      const grip = Math.atan(p.wheelbase * p.tire.mu * G / (uu * uu)) + p.tire.peakAngle * 1.15;
      const beta = Math.atan2(v, uu);                    // 차체 미끄럼각(+: 진행 방향이 차 머리보다 왼쪽)
      const counter = want !== 0 && Math.sign(want) === Math.sign(beta) ? Math.abs(beta) : 0;
      limit = Math.min(p.maxSteer, grip + counter);
    }
    const delta = want * limit;
    this.delta = delta;

    // ── 공력
    const q = 0.5 * RHO * u * u;
    const down = q * p.ClA;
    const drag = -0.5 * RHO * p.CdA * u * Math.abs(u);

    // ── 하중(누르는 힘): 정적 하중 + 앞뒤/좌우 하중 이동 + 다운포스
    const W = m * G, L = p.wheelbase;
    const dLong = m * this.axF * p.cgHeight / L;          // 가속하면 뒤로, 제동하면 앞으로
    const FzF = W * this.b / L - dLong + down * p.aeroFront;
    const FzR = W * this.a / L + dLong + down * (1 - p.aeroFront);
    const latMoment = m * this.ayF * p.cgHeight;           // 왼쪽으로 돌면(ay+) 오른쪽 바퀴가 눌림
    const dLatF = latMoment * p.rollFront / p.trackF;
    const dLatR = latMoment * (1 - p.rollFront) / p.trackR;
    const ws = this.wheels;
    ws[0].fz = Math.max(0, FzF / 2 - dLatF);
    ws[1].fz = Math.max(0, FzF / 2 + dLatF);
    ws[2].fz = Math.max(0, FzR / 2 - dLatR);
    ws[3].fz = Math.max(0, FzR / 2 + dLatR);

    // ── 구동계
    const ratio = this.gearRatio() * p.finalDrive;
    const drivenWheels = ws.filter((w) => w.driven);
    let wDriven = 0;
    for (const w of drivenWheels) wDriven += w.omega;
    wDriven /= drivenWheels.length;
    const rpmWheel = Math.abs(wDriven * ratio) * 60 / TAU;

    // 뒤가 미끄러지는지(드리프트 판단: 변속 고정, 소리, HUD)
    const rearSlip = Math.max(Math.abs(ws[2].kappa), Math.abs(ws[3].kappa));
    const rearAngle = Math.max(Math.abs(ws[2].alpha), Math.abs(ws[3].alpha));
    this.drifting = speed > 5 && (rearAngle > 0.17 || rearSlip > 0.25);

    // 트랙션 컨트롤: 구동 바퀴가 너무 헛돌면 엔진 힘을 줄인다
    if (assists.tcs) {
      let spin = 0;
      for (const w of drivenWheels) spin = Math.max(spin, w.kappa);
      const over = spin / p.tire.peakSlip - 1.1;
      if (over > 0) this.tcsCut = Math.max(0.1, this.tcsCut - dt * 12 * over);
      else this.tcsCut = Math.min(1, this.tcsCut + dt * 4);
      throttle *= this.tcsCut;
    } else this.tcsCut = 1;

    if (this.shiftTimer > 0) { this.shiftTimer -= dt; throttle = 0; }
    if (this.shiftCooldown > 0) this.shiftCooldown -= dt;

    // 자동 클러치: 저속에서는 엔진이 일정 rpm을 유지하며 클러치를 미끄러뜨린다
    const clutchRpm = p.idleRpm + throttle * (p.launchRpm - p.idleRpm);
    let rpmTarget;
    if ((this.gear === 1 || this.dir < 0) && rpmWheel < clutchRpm) { rpmTarget = clutchRpm; this.clutchSlip = true; }
    else if (rpmWheel < p.idleRpm) { rpmTarget = p.idleRpm; this.clutchSlip = true; }
    else { rpmTarget = rpmWheel; this.clutchSlip = false; }
    // 사이드브레이크를 당기면 자동으로 클러치를 끊는다(뒷바퀴가 잠길 수 있게)
    const hbOn = p.handbrake && (inp.handbrake || 0) > 0.3;
    if (hbOn) { this.clutchSlip = true; rpmTarget = Math.max(p.idleRpm, rpmWheel * 0.5, clutchRpm); throttle = 0; }
    this.rpm += (rpmTarget - this.rpm) * Math.min(1, dt * 25);

    let Te = hbOn ? 0 : throttle * torqueAt(p.torqueCurve, this.rpm);
    if (this.rpm >= p.redline) Te = 0;                        // 리미터
    if (!this.clutchSlip) Te -= (1 - throttle) * p.engineBrake * (this.rpm / p.redline);
    const driveTorque = Te * ratio * p.driveEff;

    // LSD: 좌우 구동 바퀴 회전 차이를 줄이는 방향으로 토크를 옮긴다
    const torques = [0, 0, 0, 0];
    if (drivenWheels.length === 2 || drivenWheels.length === 4) {
      const pairs = p.driven === 'all' ? [[0, 1, 0.5], [2, 3, 0.5]] : p.driven === 'front' ? [[0, 1, 1]] : [[2, 3, 1]];
      for (const [li, ri, share] of pairs) {
        const T = driveTorque * share;
        const lockMax = p.lsd ? p.lsd.preload + p.lsd.ramp * Math.abs(T) : 0;
        const lock = p.lsd ? clamp(p.lsd.viscous * (ws[li].omega - ws[ri].omega), -lockMax, lockMax) : 0;
        torques[li] = T / 2 - lock / 2;
        torques[ri] = T / 2 + lock / 2;
      }
    }
    const reflected = this.clutchSlip ? 0 : p.engineInertia * ratio * ratio / drivenWheels.length;

    // ── 바퀴마다 타이어 힘
    let Fx = 0, Fy = 0, Mz = 0;
    const lowV = p.tire.lowSpeed;
    for (let i = 0; i < 4; i++) {
      const w = ws[i];
      const d = w.front ? delta : 0;
      const cd = Math.cos(d), sd = Math.sin(d);
      const vxB = u - r * w.y;
      const vyB = v + r * w.x;
      const vxw = vxB * cd + vyB * sd;
      const vyw = -vxB * sd + vyB * cd;
      const wxW = this.x + w.x * cos - w.y * sin;
      const wyW = this.y + w.x * sin + w.y * cos;
      const surf = surfaceAt(i, wxW, wyW);
      w.surface = surf.name;

      const denom = Math.max(Math.abs(vxw), lowV);
      w.kappa = (w.omega * R - vxw) / denom;
      const tanA = vyw / denom;
      w.alpha = Math.atan(tanA);
      tireForce(w.kappa, tanA, w.fz, p.tire.mu * surf.mu, p.tire, this._tire);
      w.fx = this._tire.fx; w.fy = this._tire.fy; w.rho = this._tire.rho;

      // 제동 토크(+ABS) + 사이드브레이크 + 구름 저항
      let Tb = brake * p.brakeTorque * (w.front ? p.brakeBias : 1 - p.brakeBias) / 2;
      if (assists.abs && speed > 2) {
        if (w.kappa < -p.tire.peakSlip * 1.15) w.absF = Math.max(0.15, w.absF - dt * 25);
        else w.absF = Math.min(1, w.absF + dt * 10);
        Tb *= w.absF;
      } else w.absF = 1;
      if (!w.front && p.handbrake) Tb += (inp.handbrake || 0) * p.handbrakeTorque / 2;
      Tb += p.rollRes * w.fz * R * surf.roll;

      const inertia = p.wheelInertia + (w.driven ? reflected : 0);
      w.omega += (torques[i] - w.fx * R) / inertia * dt;
      const dw = Tb / inertia * dt;
      if (Math.abs(w.omega) <= dw) w.omega = 0;
      else w.omega -= Math.sign(w.omega) * dw;
      w.angle += w.omega * dt;

      const fxB = w.fx * cd - w.fy * sd;
      const fyB = w.fx * sd + w.fy * cd;
      Fx += fxB; Fy += fyB;
      Mz += w.x * fyB - w.y * fxB;
    }
    Fx += drag;

    // ── 차체 움직임(지면 좌표에서 적분)
    const FxW = Fx * cos - Fy * sin;
    const FyW = Fx * sin + Fy * cos;
    this.vx += FxW / m * dt;
    this.vy += FyW / m * dt;
    this.r += Mz / this.Iz * dt;
    this.psi += this.r * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 하중 이동은 서스펜션을 거쳐 살짝 늦게 따라온다
    const k = 1 - Math.exp(-dt / p.loadLag);
    this.axF += (Fx / m - this.axF) * k;
    this.ayF += (Fy / m - this.ayF) * k;
    this.accelLong = Fx / m; this.accelLat = Fy / m;

    // 완전히 멈췄을 때 미세하게 굴러가는 것 방지
    if (speed < 0.08 && throttle < 0.02 && Math.abs(this.r) < 0.02 && this.clutchSlip) {
      this.vx *= 0.9; this.vy *= 0.9; this.r *= 0.9;
    }

    // ── 자동변속: 바퀴가 아니라 '차 속도' 기준. 뒤가 미끄러지는 동안은 기어 고정.
    if (this.dir > 0 && this.shiftTimer <= 0 && this.shiftCooldown <= 0) {
      const toRpm = (g) => Math.abs(u) / R * p.gears[g - 1] * p.finalDrive * 60 / TAU;
      const vehRpm = toRpm(this.gear);
      const upRpm = lerp(4200, p.redline - 80, inp.throttle);
      const downRpm = lerp(1600, 3600, inp.throttle);
      if (this.gear < p.gears.length && vehRpm > upRpm) this.shift(1);
      else if (this.gear > 1 && !this.drifting) {
        const lower = toRpm(this.gear - 1);
        const kick = inp.throttle > 0.95 && lower < p.redline - 900;
        if ((vehRpm < downRpm || kick) && lower < p.redline - 400) this.shift(-1);
      }
    }

    this.forward = u; this.lateral = v; this.speed = speed;
  }

  shift(d) {
    this.gear += d;
    this.shiftTimer = this.p.shiftTime;
    this.shiftCooldown = this.p.shiftTime + 0.35;
  }
}
