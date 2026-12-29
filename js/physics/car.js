// 차량 물리
// ─────────────────────────────────────────────
// 입력(악셀·브레이크·핸들·사이드) → 엔진·변속기·LSD → 바퀴 회전 → 타이어 힘 → 차체 움직임.
// 화면(Three.js)과 완전히 분리돼 있어서 node에서도 그대로 돌아간다(tests/physics-check.mjs).
//
// 좌표: 지면을 x, y 평면으로 본다. psi = 차가 바라보는 방향(rad), 앞 = (cos psi, sin psi).
// 차체 기준 좌표: x = 앞, y = 왼쪽.
// 높낮이(산길·다리): 바닥 기울기는 중력의 옆힘으로, 위아래로 휜 길은 누르는 힘의 변화로 넣는다(언덕 꼭대기에서 가벼워짐).
// 구동 방식: driven 'rear' | 'front' | 'all'(split = 뒤로 보내는 힘의 비율, center = 앞뒤를 묶는 센터 디퍼렌셜).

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
    this._tire = { fx: 0, fy: 0, rho: 0, dk: 0 };
    this._g = { z: 0, gx: 0, gy: 0, kv: 0, tx: 1, ty: 0 };
    this.escScale = p.escScale ?? this.mass / 1137;       // ESC가 잡는 세기는 차 무게에 비례(MX-5 = 1)
    // 지상고가 낮은 차는 거친 길에서 바닥이 닿고 바퀴가 떠서 그립을 잃는다(13cm 이상이면 손해 없음)
    this.roughK = clamp((0.13 - (p.clearance ?? 0.13)) / 0.06, 0, 1) * 0.35;
    this.rpmScale = p.redline / 7500;                     // 변속 시점은 엔진의 회전 한계에 비례
    this.reset(0, 0, 0);
  }

  reset(x, y, psi) {
    this.x = x; this.y = y; this.psi = psi;
    this.vx = 0; this.vy = 0; this.r = 0; this.tow = 0;
    this.axF = 0; this.ayF = 0;          // 서스펜션 지연을 거친 가속도(하중 이동용)
    this.gear = 1; this.dir = 1;         // dir: 1 전진, -1 후진
    this.rpm = this.p.idleRpm;
    this.shiftTimer = 0; this.shiftCooldown = 0; this.reverseTimer = 0; this.sportT = 0;
    this.tcsCut = 1; this.tcsActive = false; this.absActive = false; this.driftLatched = false;
    this.delta = 0; this.counter = 0; this.wantF = 0; this.handsOffT = 0; this.hbRecent = 0; this.liftT = 0; this.escPrev = 0; this.escRate = 0;
    this.latchK = 0; this.turnA = 0;                      // 드리프트 세팅이 들어온 정도(0~1), 회전 보조로 더해진 옆 가속도(m/s²)
    this.nose = 0; this.noseT = 0; this.latchAge = 0; this.flatT = 0; this.endT = 0; this.hbHold = 0; this.hbFree = false; this.frontIn = 0; this.exitT = 9; this.linking = false;   // 드리프트 각도 조절(22차): nose = 차 머리가 가는 방향에서 왼쪽으로 돌아간 각(rad)
    this.wall = { t: 0, since: 9, goal: 0, nx: 0, ny: 0, sg: 1 };    // 벽에 박아 튕긴 직후(walls.js가 채운다)
    this.clutchSlip = true;
    this.soft = 1; this.looseMu = 1; this.surfMu = 1; this.nf = 1;         // 노면 무른 정도·약한 노면 배율(지난 스텝 평균), 누르는 힘 배율
    this.z = 0; this.vz = 0; this.air = false; this.airTime = 0; this.landing = 0; this.landT = 0; this.gRate = 0;
    for (const w of this.wheels) { w.omega = 0; w.absF = 1; w.angle = 0; w.fx = w.fy = w.fz = w.rho = w.kappa = w.alpha = 0; }
    this.forward = 0; this.lateral = 0; this.speed = 0;
    this.accelLong = 0; this.accelLat = 0;
    this.drifting = false;
  }

  gearRatio() {
    const p = this.p;
    return this.dir < 0 ? -p.reverseGear : p.gears[Math.min(this.gear, p.gears.length) - 1];
  }

  // inp: { throttle, brake, steer, handbrake } 0..1, steer -1(왼)..1(오른)
  // assists: { abs, tcs, speedSteer }
  // surfaceAt(i, worldX, worldY) → { mu, roll, name, soft?, rough?, loose? }
  // ground(x, y, out) → { z, gx, gy: 높이의 기울기, kv: 길 방향으로 위아래 휜 정도(1/m, + 는 골짜기), tx, ty: 길 방향 } (평지면 생략)
  step(dt, inp, assists, surfaceAt, ground) {
    const p = this.p, m = this.mass, R = p.wheelRadius;
    const cos = Math.cos(this.psi), sin = Math.sin(this.psi);
    const u = this.vx * cos + this.vy * sin;     // 앞 방향 속도
    const v = -this.vx * sin + this.vy * cos;    // 왼쪽 방향 속도
    const r = this.r;
    const speed = Math.hypot(u, v);
    // 노면이 무르면(흙길) 최대 그립이 나오는 미끄러짐이 커진다. 보조장치도 그 값에 맞춘다.
    const pkA = p.tire.peakAngle * this.soft, pkS = p.tire.peakSlip * this.soft;

    // ── 높낮이: 기울기와 누르는 힘 배율(nf). 언덕 꼭대기에서 빠르면 0이 되어 살짝 뜬다.
    let gx = 0, gy = 0, nf = 1;
    if (ground) {
      const g = ground(this.x, this.y, this._g);
      gx = g.gx; gy = g.gy;
      const nz = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      const rate = gx * this.vx + gy * this.vy;            // 땅이 오르내리는 속도
      if (!this.air) {
        const vs = this.vx * g.tx + this.vy * g.ty;
        nf = nz + g.kv * vs * vs / G;
        if (nf < 0.02 && speed > 8) { this.air = true; this.airTime = 0; this.vz = this.gRate; }
        this.z = g.z;
      }
      if (this.air) {
        this.vz -= G * dt; this.z += this.vz * dt; this.airTime += dt; nf = 0;
        if (this.z <= g.z) { this.air = false; this.landing = Math.max(0, rate - this.vz); this.landT = 0.15; this.z = g.z; }
      }
      if (this.landT > 0) { this.landT -= dt; nf += this.landing / (G * 0.15); }   // 착지 충격
      this.gRate = rate;
      nf = Math.min(nf, 3);
    }
    this.nf = nf;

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
    // 1) 조향 보정: 앞바퀴가 '그 속도에서 가장 잘 도는 각도'까지만 꺾인다.
    //    키보드로 끝까지 꺾어도 앞이 밀리지 않고 최대 그립으로 돈다.
    // 2) 핸들 복원력(자동 카운터): 실제 차는 뒤가 미끄러지면 앞바퀴가 캐스터 때문에 미끄러지는 쪽으로
    //    저절로 돌아간다(손에 힘을 빼면 핸들이 혼자 돈다). 폰·키보드엔 이 손맛이 없으니
    //    뒷바퀴가 옆으로 끌리는 각도만큼 앞바퀴를 자동으로 그쪽에 맞춘다. 미끄러짐이 줄면 같이 풀린다.
    let want = -clamp(inp.steer, -1, 1);                  // 입력 +(오른쪽) → 바퀴각 −
    if (this.wall.t > 0 && want * this.wall.sg > 0) want *= 0.15;      // 벽에서 막 튕겨 나온 동안은 벽 쪽으로 꺾은 핸들이 덜 먹는다
    const uu = Math.max(Math.abs(u), 1);
    const maxSteer = (assists.maxSteer ?? p.maxSteer) + (assists.driftLock ?? 0) * this.latchK;          // 드리프트 세팅은 핸들이 더 꺾인다. 드리프트가 걸린 동안은 한 번 더(42차, 진짜 드리프트 차의 앵글 키트처럼)
    let limit = maxSteer;
    if (assists.speedSteer) {
      // 그 속도에서 가장 잘 도는 각도 = 최대 횡G로 돌 때 필요한 각도(L/R) + 타이어가 버티며 비틀리는 각(최대 그립 각의 절반).
      // 핸들 끝까지(폰을 끝까지 기울이기, 키보드 Shift)는 그 1.8배, 키보드 기본(절반)은 딱 그 근처가 된다(21차).
      // 다운포스가 있는 차는 빠를수록 눌려서 더 꺾어도 되고, 흙길은 그립이 약해서 덜 꺾는다.
      const gEff = p.ClA > 0 ? G + 0.5 * RHO * u * u * p.ClA / m : G;
      const muNow = p.tire.mu * this.looseMu;
      const best = Math.atan(p.wheelbase * muNow * gEff / (uu * uu)) + pkA * (assists.steerMargin ?? 0.5) / (p.frontStiff ?? 1);
      let extra = 0;
      if (!assists.autoCounter) {                        // 복원력이 꺼져 있으면 카운터 방향으로 미끄러진 만큼 더 허용
        const beta = Math.atan2(v, uu);
        if (want !== 0 && Math.sign(want) === Math.sign(beta)) extra = Math.abs(beta);
      }
      limit = Math.min(maxSteer, best * (assists.steerRange ?? 1.8) + extra);
    }
    this.steerLimit = limit;
    let counterTarget = 0;
    this.handsOffT = Math.abs(want) < 0.15 ? this.handsOffT + dt : 0;
    this.wantF += (want - this.wantF) * Math.min(1, dt / 0.35);                    // 최근에 핸들을 어느 쪽으로 잡고 있었는지(평균)
    this.hbRecent = (inp.handbrake || 0) > 0.3 ? 1.5 : Math.max(0, this.hbRecent - dt);
    this.liftT = inp.throttle < 0.25 && speed > 6 ? 0.8 : Math.max(0, this.liftT - dt);      // 달리다 악셀을 뗀 지 얼마 안 됐는지
    if (assists.autoCounter && this.dir > 0 && u > 3) {
      const thetaR = Math.atan2(v - this.b * r, uu);     // 뒤차축이 실제로 가는 방향(차 머리 기준)
      // 핸들을 가운데 둔 채(손 뗌) 0.15초가 지나면 = 곧게 가고 싶다는 뜻 → 작은 미끄러짐부터 바로 반대로 꺾어 펴 준다
      // (안 그러면 고속에서 핸들을 톡 쳤다 놓았을 때 뒤가 살짝 빠진 채로 큰 원을 그리며 계속 돌 수 있다)
      const handsOff = this.handsOffT > (assists.handsOffDelay ?? 0.15);
      const dz = pkA * (handsOff ? (assists.handsOffDz ?? 0.25) : (assists.counterDz ?? 0.6));   // 평소 코너링의 작은 미끄러짐은 무시
      const excess = Math.max(0, Math.abs(thetaR) - dz);
      const ramp = handsOff ? 0.03 : (assists.counterRamp ?? 0.15);   // 막 미끄러지기 시작할 땐 살살(코너에서 핸들을 덜 뺏게)
      const base = excess * (ramp > 0 ? Math.min(1, excess / ramp) : 1);   // 3단계(기본) 세기
      const gain = assists.counterGain ?? 1;
      let mag = base * Math.min(gain, 1);
      if (gain > 1) {
        // 4·5단계: 더 세게 꺾되, 앞차축이 실제로 가는 방향보다 더 꺾지는 않게(그 이상은 반대로 휘청임)
        const thetaF = Math.abs(Math.atan2(v + this.a * r, uu));
        mag = Math.max(base, Math.min(base * gain, thetaF));
      }
      counterTarget = Math.sign(thetaR) * mag;
    }
    this.counter += (counterTarget - this.counter) * Math.min(1, dt / 0.05);
    // share > 0 이면 플레이어가 직접 카운터를 넣을 때 자동분이 그만큼 물러난다.
    // 시험해 보니 0(자동분 유지)일 때 키보드·폰 모두 가장 잘 잡혀서 0으로 둔다.
    const share = assists.counterShare ?? 0;
    const same = want !== 0 && Math.sign(want) === Math.sign(this.counter) ? Math.abs(want) : 0;
    // 드리프트 보조가 켜져 있고 뒤가 크게 미끄러지는 중이면, 코너 안쪽으로 꺾는 입력은 약하게 반영한다.
    // (키보드로 코너 방향 키를 계속 누르고 있어도 앞바퀴가 안쪽으로 끌어당겨 스핀하지 않게)
    let wantEff = want;
    const inwardGuard = assists.inwardGuard ?? (assists.driftAssist && !assists.tcs);
    if (inwardGuard && assists.autoCounter && want !== 0 && this.counter !== 0 && Math.sign(want) !== Math.sign(this.counter)) {
      const slide = Math.abs(Math.atan2(v, uu));
      const k = clamp(1 - (slide - 0.15) / 0.2, assists.driftInward ?? 0.2, 1);
      wantEff = Math.sign(want) * Math.min(Math.abs(want), 0.5 + (Math.abs(want) - 0.5) * (assists.driftHard ?? 0.3)) * k;
    }
    let turnIn = wantEff * limit;
    if (assists.speedSteer && want !== 0 && this.dir > 0) {
      // 앞바퀴를 너무 꺾으면 옆으로 끌리기만 하고 느려진다. 앞바퀴가 '실제로 가는 방향'에서 최대 그립 각 근처까지만 더 꺾는다
      // (최대 그립 각의 0.95배까지). 차가 돌기 시작하면 가는 방향도 같이 돌아서 더 꺾을 수 있게 된다.
      // 22차까지는 끝까지 꺾으면 1.4배까지 허용해서, 빠를 때 Shift로 꺾으면 앞바퀴가 한계를 넘어 옆으로 끌렸다(23차에서 고침).
      // 아주 느릴 땐(시속 15km 아래) 끝까지 꺾인다.
      const inward = Math.max(0, Math.atan2(v + this.a * r, uu) * Math.sign(want));
      const slipK = (assists.frontSlip ?? 0.95) + (assists.frontSlipMax ?? 0) * clamp((Math.abs(want) - 0.5) / 0.5, 0, 1);
      const cap = inward + pkA * slipK / (p.frontStiff ?? 1) + maxSteer * clamp(1 - (speed - 2) / 2.5, 0, 1);
      turnIn = clamp(turnIn, -cap, cap);
    }
    let delta = clamp(turnIn + this.counter * (1 - share * same), -maxSteer, maxSteer);
    // 드리프트 중 앞바퀴(41차): 차 머리의 각도는 driftControl이 잡아 주니, 앞바퀴는 앞차축이 실제로 가는 방향에서 최대 그립 각만큼 안쪽을 보게 해서 끝까지 버틴다(카운터 스티어 모양은 그대로).
    // 40차까지는 스핀이 날까 봐 앞바퀴를 가는 방향으로 거의 다 풀어 둬서, 앞타이어가 버틸 수 있는 힘의 절반밖에 못 썼다
    {
      const in0 = want === 0 ? 0 : -Math.sign(want) * Math.atan2(v, uu);                                    // 차 머리가 꺾는 쪽으로 돌아간 각도
      const to = assists.driftCtl && this.dir > 0 && u > 2 ? this.latchK * clamp((in0 - 0.08) / 0.12, 0, 1) * clamp((Math.abs(want) - 0.1) / 0.4, 0, 1) : 0;      // 조금만 꺾으면 약하게, 절반부터 다
      this.frontIn += clamp(to - this.frontIn, -12 * dt, 12 * dt);                                           // 0.08초에 걸쳐 바뀐다(앞바퀴가 튀지 않게)
      if (this.frontIn > 0.01) { const sg = Math.sign(want || -v); delta += (clamp(Math.atan2(v + this.a * r, uu) + sg * pkA / (p.frontStiff ?? 1) * (assists.driftFront ?? 0.95), -maxSteer, maxSteer) - delta) * this.frontIn; }
    }
    // 후진(39차): 꺾는 앞바퀴가 뒤따라오는 쪽이라, 끝까지 꺾으면 앞이 바깥으로 흘러 그대로 돌아 버렸다(전륜·4륜은 헛돌기까지 해서 더 심했다).
    // 타이어가 넉넉히 버티는 만큼만 꺾고, 생각보다 더 돌면 그만큼 되꺾어 준다
    if (this.dir < 0 && u < -1) {
      const wb = p.wheelbase, lim = Math.atan(wb * 0.50 * p.tire.mu * this.looseMu * Math.min(1, this.surfMu) * G / (u * u)), d0 = clamp(want * p.maxSteer, -lim, lim);
      delta = clamp(d0 + (u * Math.tan(d0) / wb - r) * wb / u * 1.2, -p.maxSteer, p.maxSteer);
    }
    this.delta = delta;

    // ── 공력
    const q = 0.5 * RHO * u * u;
    const down = q * p.ClA;
    const drag = -0.5 * RHO * p.CdA * (1 - (this.tow || 0)) * u * Math.abs(u);      // tow: 앞차 바로 뒤라서 줄어든 공기 저항(슬립스트림, 32차)

    // ── 하중(누르는 힘): 정적 하중 + 앞뒤/좌우 하중 이동 + 다운포스
    const W = m * G * nf, L = p.wheelbase;
    const h = p.cgEff ?? p.cgHeight;                       // 무게중심 높이(게임용으로 낮춘 값이 있으면 그걸로)
    const dLong = m * this.axF * h / L;                   // 가속하면 뒤로, 제동하면 앞으로
    let FzF = W * this.b / L - dLong + down * p.aeroFront;
    let FzR = W * this.a / L + dLong + down * (1 - p.aeroFront);
    if (FzF < 0) { FzR += FzF; FzF = 0; } else if (FzR < 0) { FzF += FzR; FzR = 0; }      // 앞(뒤)바퀴가 들리면 나머지가 다 받는다
    const latMoment = m * this.ayF * h;           // 왼쪽으로 돌면(ay+) 오른쪽 바퀴가 눌림
    let dLatF = latMoment * p.rollFront / p.trackF;
    let dLatR = latMoment * (1 - p.rollFront) / p.trackR;
    // 안쪽 바퀴가 들릴 만큼 쏠리면(무게가 한쪽 축에 치우친 차), 남는 쏠림은 다른 축이 받는다
    if (Math.abs(dLatF) > FzF / 2) { const ex = Math.abs(dLatF) - FzF / 2, sg = Math.sign(dLatF); dLatF = sg * FzF / 2; dLatR += sg * ex * p.trackF / p.trackR; }
    if (Math.abs(dLatR) > FzR / 2) { const ex = Math.abs(dLatR) - FzR / 2, sg = Math.sign(dLatR); dLatR = sg * FzR / 2; dLatF = sg * Math.min(FzF / 2, Math.abs(dLatF) + ex * p.trackR / p.trackF); }
    const ws = this.wheels;
    ws[0].fz = Math.max(0, FzF / 2 - dLatF);
    ws[1].fz = Math.max(0, FzF / 2 + dLatF);
    ws[2].fz = Math.max(0, FzR / 2 - dLatR);
    ws[3].fz = Math.max(0, FzR / 2 + dLatR);

    // ── 구동계
    const ratio = this.gearRatio() * p.finalDrive;
    const drivenWheels = ws.filter((w) => w.driven);
    // 4륜은 센터 디퍼렌셜: 엔진 쪽 회전 = 앞뒤 축 회전을 힘 나누는 비율로 섞은 값
    const all = p.driven === 'all';
    const split = all ? lerp(p.split ?? 0.5, assists.rearSplit ?? p.split ?? 0.5, assists.driftAssist ? this.latchK : 1) : 0;
    const wF = (ws[0].omega + ws[1].omega) / 2, wR = (ws[2].omega + ws[3].omega) / 2;
    let wDriven = 0;
    if (all) wDriven = wF * (1 - split) + wR * split;
    else { for (const w of drivenWheels) wDriven += w.omega; wDriven /= drivenWheels.length; }
    const rpmWheel = Math.abs(wDriven * ratio) * 60 / TAU;

    // 뒤가 미끄러지는지(드리프트 판단: 변속 고정, 소리, HUD)
    const rearSlip = Math.max(Math.abs(ws[2].kappa), Math.abs(ws[3].kappa));
    const rearAngle = Math.max(Math.abs(ws[2].alpha), Math.abs(ws[3].alpha));
    this.drifting = speed > 5 && (rearAngle > 0.17 || rearSlip > 0.25);

    // 트랙션 컨트롤: 구동 바퀴의 헛돎을 '최대 그립 슬립' 근처로 유지한다(실제 TCS처럼 끊지 않고 조절).
    // 미끄러지는 중에도 그립이 남는 만큼은 악셀이 먹는다. 드리프트처럼 일부러 헛돌리려면 끈다.
    // 후진 중에는 TCS 설정과 상관없이 늘 켠다(후진은 헛돌면 바로 뒤가 흘러서) + 후진 속도 약 25km/h 제한
    if (this.dir < 0 && -u > 6) throttle *= clamp(1 - (-u - 6) / 1.2, 0, 1);
    // 드리프트 모드 '시작 잠금': 드리프트를 일부러 걸기 전에는 TCS처럼 헛돎을 잡아서 풀악셀만으로는 안 돈다.
    // 사이드를 당기거나 차가 일정 각도 넘게 돌면(흔들기·악셀 떼기 등으로) 풀려서 악셀로 드리프트를 이어 간다.
    // 차가 다시 곧게 펴지고 잠깐 지나면 다시 잠긴다.
    let tcsNow = !!assists.tcs;
    if (!assists.tcs && assists.driftAssist && assists.driftStart) {
      // 뒤차축이 미끄러지는 각도로 판단(저속에서 크게 꺾을 때 생기는 차체 각도는 미끄러짐이 아니라서 제외)
      const thR = Math.abs(Math.atan2(v - this.b * r, Math.max(Math.abs(u), 1)));
      // 브레이크 밟다 생긴 미끄러짐, 핸들을 안 꺾고 있을 때(톡 치고 놓은 뒤 차가 출렁이는 것) 생긴 미끄러짐은 제외
      // 악셀을 떼지 않고 핸들만 끝까지 꺾은 것도 제외(21차): Shift로 크게 돌 뿐인데 드리프트로 넘어가지 않게. 악셀을 뗐다 다시 밟아야 '일부러'로 본다
      const kick = this.liftT > 0 && speed > 8 && speed < (assists.kickMax ?? 28) && (inp.brake || 0) < 0.1 && Math.abs(want) > (assists.kickIntent ?? 0.7) && thR > pkA * (assists.driftLatch ?? 1.4);
      const hb = (inp.handbrake || 0) > 0.3;
      if (hb || kick) { if (!this.driftLatched) this.latchAge = 0; this.driftLatched = true; this.flatT = 0; this.endT = 0; }
      else if (this.driftLatched) {
        // 드리프트가 끝나는 때(22차): 차 각도가 9° 아래로 펴졌는데 이어 갈 뜻이 없으면 그 자리에서 바로 끝내고 평소 핸들로 돌아간다.
        // 이어 갈 뜻 = 앞길이 지금 꺾는 쪽으로 굽어 있거나(bend, 게임이 알려 준다: S자 코너) 핸들을 끝까지(Shift) 꺾고 있음.
        const bend = assists.bend, w = Math.abs(want) > Math.abs(this.wantF) ? want : this.wantF, a = Math.abs(w);      // 키를 톡톡 치는 동안에도 끊기지 않게 최근 평균도 본다
        this.linking = a > 0.8 || (a > 0.2 && bend != null && Math.abs(bend) > 0.006 && Math.sign(bend) === Math.sign(w));
        const flat = Math.abs(this.nose) < 0.16;
        this.flatT = flat ? this.flatT + dt : 0;
        this.endT = flat && !this.linking && this.latchAge > 0.6 ? this.endT + dt : 0;
        if (this.endT > 0.06 || this.flatT > 0.9) this.driftLatched = false;
      }
      this.latchAge += dt;
      if (!this.driftLatched || (p.driven === 'front' && (!hb || this.hbFree))) tcsNow = true;      // 앞바퀴 굴림은 드리프트 중에도 앞바퀴가 헛돌면 안쪽으로 못 버틴다(41차)
    } else this.driftLatched = !assists.tcs;
    // 드리프트가 걸려 있는 동안만 드리프트용 그립으로 바뀐다(걸 때 빠르게, 끝날 때는 서서히 돌아와서 차가 튀지 않게)
    const latched = this.driftLatched && !!assists.driftAssist;
    this.latchK = clamp(this.latchK + (latched ? 1 / 0.12 : -1 / 0.3) * dt, 0, 1);
    this.exitT = latched ? 0 : this.exitT + dt;           // 드리프트가 끝난 뒤 지난 시간
    const tcsSlip = assists.tcs ? 1.05 : (assists.driftStartSlip ?? 1.0);
    // 힘이 아주 센 차(launchCtl): 타이어가 받을 수 있는 만큼까지만 엔진 힘을 미리 줄여 둔다(실제 런치 컨트롤처럼). 헛돈 뒤에 줄이면 늦다.
    if (tcsNow && p.launchCtl && this.dir > 0 && throttle > 0.02) {
      let fz = 0;
      for (const w of drivenWheels) fz += w.fz;
      const cap = p.tire.mu * this.looseMu * (p.tire.muLong || 1) * fz * R * 1.2 / Math.max(1, ratio * p.driveEff * torqueAt(p.torqueCurve, this.rpm));
      throttle = Math.min(throttle, cap);
    }
    if ((tcsNow || this.dir < 0) && throttle > 0.02) {
      // 헛도는 정도는 '땅을 누르는 만큼' 무게를 둬서 평균낸다. 코너에서 들린 안쪽 바퀴는 조금만 돌아도 크게 헛도는 것처럼 보이는데,
      // 그걸 그대로 믿으면 엔진 힘을 거의 다 끊어서 코너를 도는 내내 차가 안 나간다(21차에서 발견).
      let spin = 0, load = 1;
      for (const w of drivenWheels) { spin += Math.max(0, this.dir * w.kappa) * w.fz; load += w.fz; }   // 후진 땐 반대 방향 헛돎
      spin /= load;
      // 뒷바퀴가 옆으로도 미끄러지는 중이면(옆 미끄럼각이 클수록) 헛돎을 더 줄여 옆으로 버틸 그립을 남긴다
      // (안 그러면 풀악셀에서 뒤가 계속 바깥으로 흘러 핸들을 놔도 차가 천천히 계속 돈다)
      let comb = 1;
      if (assists.tcsCombined && (this.dir > 0 || p.driven !== 'rear')) {
        let aMax = 0;
        for (const w of drivenWheels) aMax = Math.max(aMax, Math.abs(w.alpha));
        const ra = Math.min(1, aMax / pkA);
        comb = Math.max(0.25, Math.sqrt(1 - ra * ra));
      }
      const err = spin / (pkS * tcsSlip * comb) - 1;   // + 면 너무 헛돎
      this.tcsCut = clamp(this.tcsCut - dt * (err > 0 ? 14 : 5) * err, 0.05, 1);
      throttle *= this.tcsCut;
    } else this.tcsCut = Math.min(1, this.tcsCut + dt * 5);
    this.tcsActive = tcsNow && this.tcsCut < 0.97 && inp.throttle > 0.05;
    // ESC(자세 제어, 그립 모드): 뒤가 바깥으로 미끄러지기 시작하면 바깥 앞바퀴만 살짝 잡고 엔진 힘을 줄여
    // 차가 더 돌지 않게 한다. 실제 차의 ESC/VSC와 같은 방식.
    const escBrake = [0, 0, 0, 0];
    this.escActive = false;
    // 드리프트 모드의 시작 잠금 중에는 ESC도 켜 둔다(escPreLatch): 잠금이 풀리기 전엔 그립 모드처럼 안정적으로
    const escOn = assists.esc || (assists.escPreLatch && assists.driftStart && !this.driftLatched && this.exitT > 0.5);      // 드리프트가 막 끝난 0.5초는 각도 조절 보조가 펴 주고 있어서 ESC가 끼어들지 않는다
    if (!escOn) { this.escPrev = 0; this.escRate = 0; }
    if (escOn && this.dir > 0 && speed > 4) {
      const uu2 = Math.max(Math.abs(u), 1);
      const thetaR = Math.atan2(v - this.b * r, uu2);           // 뒤차축이 실제로 가는 방향
      const outward = Math.sign(thetaR) === -Math.sign(r);      // 돌고 있는 쪽 반대로 뒤가 빠짐 = 오버스티어
      const e = outward ? Math.abs(thetaR) - pkA * (assists.escStart ?? 0.8) : 0;
      // 미끄럼이 커지는 중인지(각도 증가 속도, 살짝 거른 값)
      const aR = outward ? Math.abs(thetaR) : 0;
      this.escRate += ((aR - this.escPrev) / dt - this.escRate) * Math.min(1, dt / 0.03);
      this.escPrev = aR;
      if (e > 0) {
        let k = clamp(e / (assists.escRamp ?? 0.08), 0, 1);
        // 미끄럼이 커지는 동안만 세게 잡고, 각도가 멈추거나 줄면 놓는다(브레이크를 오래 안 잡아서 속도를 덜 깎음).
        // 단 뒤가 약 26° 넘게 돌면 무조건 잡는다.
        const rateRef = assists.escRateRef ?? 1.0;          // 0 이면 끔(항상 잡음)
        // 단, 일부러 미끄러뜨리는 중이 아니면(핸들을 끝까지 안 꺾었고 최근 1.5초 안에 사이드도 안 당김)
        // 기다리지 않고 바로 잡는다. 실제 ESC도 운전자가 꺾은 만큼보다 차가 더 돌면 개입.
        // 시속 100km쯤부터는 핸들을 끝까지 꺾어도 '일부러'로 안 본다: 그 속도에서 뒤가 빠지면 그대로 돌아 버리기 때문(20차).
        const driverTurning = (Math.abs(want) > (assists.escIntent ?? 0.7) && speed < (assists.escFast ?? 27)) || this.hbRecent > 0;
        if (rateRef > 0 && e < (assists.escHard ?? 0.35) && driverTurning) k *= clamp(this.escRate / rateRef, 0, 1);
        escBrake[r > 0 ? 1 : 0] = k * (assists.escTorque ?? 1800) * this.escScale;  // 왼쪽으로 돌며 오버스티어면 오른쪽 앞바퀴
        throttle *= 1 - (assists.escCut ?? 0.8) * k;
        this.escActive = k > 0.05;
      }
    }

    if (p.taper && u > p.taper.v0) throttle *= 1 - p.taper.share * clamp((u - p.taper.v0) / (p.taper.v1 - p.taper.v0), 0, 1);   // 전기모터 힘은 고속에서 줄어든다(포뮬러)
    if (p.vmax && u > p.vmax - 1) throttle *= clamp(p.vmax - u, 0, 1);      // 속도 제한 장치가 있는 차
    if (this.shiftTimer > 0) { this.shiftTimer -= dt; throttle = 0; }
    if (this.shiftCooldown > 0) this.shiftCooldown -= dt;

    const slideAng = Math.abs(Math.atan2(v, Math.max(Math.abs(u), 1)));
    // 자동 클러치: 저속에서는 엔진이 일정 rpm을 유지하며 클러치를 미끄러뜨린다
    // (자동변속기의 토크컨버터처럼 어느 기어든 바퀴가 너무 느리면 미끄러뜨려 엔진이 힘 나는 rpm을 유지)
    const clutchRpm = p.idleRpm + throttle * (p.launchRpm - p.idleRpm);
    let rpmTarget;
    if (rpmWheel < clutchRpm) { rpmTarget = clutchRpm; this.clutchSlip = true; }
    else { rpmTarget = rpmWheel; this.clutchSlip = false; }
    // 사이드브레이크를 당기면 자동으로 클러치를 끊는다(뒷바퀴가 잠길 수 있게)
    // 드리프트 모드에서 악셀을 밟고 있으면(41차), 사이드는 뒤를 미끄러뜨릴 때까지만 뒷바퀴를 잡는다. 차 머리가 돌아가기 시작하면 계속 누르고 있어도 엔진이 다시 뒷바퀴를 돌려서 차를 밀어 준다.
    // 그전에는 누르는 내내 뒷바퀴가 잠겨서, 악셀을 밟아도 못 밀고 속도만 줄면서 안쪽으로 거의 못 돌았다. 악셀을 떼면 예전처럼 끝까지 잡는 브레이크다
    const hbIn = p.handbrake && (inp.handbrake || 0) > 0.3;
    if (!hbIn || inp.throttle < 0.2) this.hbFree = false; else if (assists.driftAssist && this.driftLatched && inp.throttle > 0.4 && slideAng > 0.3) this.hbFree = true;
    const hbOn = hbIn && !this.hbFree;
    if (hbOn) { this.clutchSlip = true; rpmTarget = Math.max(p.idleRpm, rpmWheel * 0.5, clutchRpm); throttle = 0; }
    this.rpm += (rpmTarget - this.rpm) * Math.min(1, dt * 25);

    // 출발 부스트(게임용): 시속 25km까지 엔진 힘을 키우고 65km까지 서서히 원래대로. 힘이 약한 차도 가볍게 튀어 나간다(21차)
    const boost = (1 + (p.boost ?? 0) * clamp(1 - (Math.abs(u) - 7) / 11, 0, 1)) * (1 + (assists.driftPower ?? 0) * this.latchK * clamp(1 - (speed - 15) / 10, 0, 1));
    let Te = hbOn ? 0 : throttle * torqueAt(p.torqueCurve, this.rpm) * boost;
    if (this.rpm >= p.redline) Te = 0;                        // 리미터
    if (!this.clutchSlip) Te -= (1 - throttle) * p.engineBrake * (this.rpm / p.redline);
    const driveTorque = Te * ratio * p.driveEff;

    // LSD: 좌우 구동 바퀴 회전 차이를 줄이는 방향으로 토크를 옮긴다
    const torques = [0, 0, 0, 0];
    if (drivenWheels.length === 2 || drivenWheels.length === 4) {
      // 센터 디퍼렌셜: 앞뒤 축이 다르게 돌면(한쪽이 헛돌면) 느린 쪽으로 힘을 옮긴다
      let tc = 0;
      if (all && p.center) {
        const cMax = (p.center.preload + p.center.ramp * Math.abs(driveTorque)) * (assists.driftAssist ? 1 - 0.9 * this.latchK : 1);      // 드리프트 중에는 센터를 풀어 힘을 뒤로 몰아 준다(요즘 4륜차의 드리프트 모드처럼, 41차)
        // 코너에서는 앞바퀴가 더 큰 원을 그려서 원래 더 빨리 돈다. 전자제어 4륜처럼 그 차이는 빼고, 진짜 헛도는 만큼만 묶는다
        const geo = (u * (Math.cos(delta) - 1) + (v + r * this.a) * Math.sin(delta)) / R;
        tc = clamp(p.center.viscous * (wF - wR - geo), -cMax, cMax);
      }
      const pairs = all ? [[0, 1, driveTorque * (1 - split) - tc, p.lsdF], [2, 3, driveTorque * split + tc, p.lsd]]
        : p.driven === 'front' ? [[0, 1, driveTorque, p.lsd]] : [[2, 3, driveTorque * 1, p.lsd]];
      for (const [li, ri, T, d] of pairs) {
        const lk = assists.lsdLock ?? 1;                       // 드리프트 세팅은 LSD를 더 세게 잠근다
        const lockMax = d ? (d.preload + d.ramp * Math.abs(T)) * lk : 0;
        const lock = d ? clamp(d.viscous * lk * (ws[li].omega - ws[ri].omega), -lockMax, lockMax) : 0;
        torques[li] = T / 2 - lock / 2;
        torques[ri] = T / 2 + lock / 2;
      }
    }
    const reflected = this.clutchSlip ? 0 : p.engineInertia * ratio * ratio / drivenWheels.length;

    // 그립 모드: 사이드를 계속 당기고 있어도 차가 많이 돌아가면 저절로 풀린다(뒤가 다시 버텨서 스핀으로 안 이어지게).
    // 드리프트 모드는 당기는 만큼 그대로 돌아간다(22차)
    const hbKeep = this.hbFree ? 0 : speed > 5 && u > 0 ? clamp(1 - (slideAng - (assists.hbAngle ?? 0.35)) / 0.3, 0, 1) : 1;

    // ── 바퀴마다 타이어 힘
    let Fx = 0, Fy = 0, Mz = 0, absNow = false, softSum = 0, looseSum = 0, muSum = 0;
    const refF = p.tire.refLoadF ?? p.tire.refLoad, refR = p.tire.refLoadR ?? p.tire.refLoad;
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
      const sft = surf.soft ?? 1;
      softSum += sft; looseSum += surf.loose ?? 1; muSum += surf.mu;

      const denom = Math.max(Math.abs(vxw), lowV);
      w.kappa = (w.omega * R - vxw) / denom;
      const tanA = vyw / denom;
      w.alpha = Math.atan(tanA);
      // 평소에는 뒤가 앞보다 조금 더 잘 버티게 해서(rearHold) 한계를 넘어도 뒤가 먼저 빠지지 않는다. 드리프트가 걸린 동안은 앞뒤가 같다.
      let gripScale = w.front ? 1 : 1 + ((p.rearHold ?? 1) - 1) * (1 - this.latchK);
      // 앞바퀴 조향 계통의 휘어짐(컴플라이언스): 옆 힘을 받으면 앞바퀴가 살짝 덜 꺾인 것처럼 작동 → 앞이 약간 무뎌져
      // 고속에서 차가 스스로 곧게 펴지는 성질(언더스티어 기울기)이 생긴다. 실제 차도 이 성질로 고속 직진이 안정적.
      const tanAt = w.front ? tanA * (p.frontStiff ?? 1) : tanA;
      if (surf.mu < 0.85) gripScale *= p.slick ?? 1;                                // 4륜은 미끄러운 길에서 조금 더 버틴다
      if (surf.rough) gripScale *= 1 - surf.rough * this.roughK;                    // 낮은 차는 거친 길에서 손해
      tireForce(w.kappa, tanAt, w.fz, p.tire.mu * surf.mu * gripScale, p.tire, this._tire, denom * Math.hypot(w.kappa, tanA), w.front ? refF : refR, sft);
      w.fx = this._tire.fx; w.fy = this._tire.fy; w.rho = this._tire.rho;

      // 제동 토크(+ABS) + 사이드브레이크 + 구름 저항
      // ABS: 바퀴마다 '최대 그립 슬립' 근처를 유지하도록 제동력을 계속 조절(잠기면 미끄러져 그립 약 75%)
      let Tb = brake * p.brakeTorque * (w.front ? p.brakeBias : 1 - p.brakeBias) / 2;
      // 코너 제동 제어(CBC): 코너를 돌면서 밟으면 뒷바퀴 제동을 옆 미끄럼각만큼 줄여 뒤가 빠지지 않게(실제 BMW 등의 CBC·EBD)
      if (!w.front && assists.cbc) {
        const ra = Math.min(1, Math.abs(tanA) / Math.tan(pkA));
        Tb *= Math.max(0.3, 1 - assists.cbc * ra);
      }
      if (assists.abs && speed > 2 && brake > 0.02) {
        // 목표 슬립: 직진이면 최대 그립 슬립. 코너링 중(옆 미끄럼각이 클수록)에는 옆으로 버틸 그립을 남기려고 덜 잡는다.
        // 뒷바퀴는 더 덜 잡는다(실제 차의 EBD·뒤 ABS처럼 뒤가 먼저 빠지지 않게).
        let tgt = pkS * 1.05;
        if (!w.front) tgt *= assists.absRear ?? 1;
        if (assists.absCombined) {
          const ra = Math.min(1, Math.abs(tanA) / Math.tan(pkA));
          tgt *= Math.max(assists.absMinShare ?? 0.25, Math.sqrt(1 - ra * ra));
        }
        const err = -w.kappa / tgt - 1;   // + 면 잠기는 중
        w.absF = clamp(w.absF - dt * (err > 0 ? 30 : 8) * err, 0.1, 1);
        Tb *= w.absF;
        if (w.absF < 0.97) absNow = true;
      } else w.absF = 1;
      if (!w.front && p.handbrake) Tb += (inp.handbrake || 0) * p.handbrakeTorque / 2 * hbKeep;
      Tb += escBrake[i];
      Tb += p.rollRes * w.fz * R * surf.roll;

      const inertia = p.wheelInertia + (w.driven ? reflected : 0);
      // 바퀴 회전은 '다음 순간의 타이어 힘'까지 내다보고 계산(암시적 적분). 느릴 때는 바퀴가 아주 뻣뻣하게 땅에 붙어 있어서,
      // 지금 힘만 보고 계산하면 1/1000초마다 앞뒤로 튀며 출발을 막았다(4륜·고출력 차에서 발견, 20차에서 고침).
      const stiff = this._tire.dk * R * R / denom * dt;
      const o0 = w.omega; w.omega += (torques[i] - w.fx * R) / (inertia + stiff) * dt;
      // 거의 멈춰 있을 때 크게 헛돈 바퀴는 한 걸음에 '앞으로 헛돎 ↔ 뒤로 헛돎'을 건너뛰며 떨었다. 그러면 TCS가 계속 헛도는 줄 알고 힘을 끊어서 몇 초씩 출발을 못 했다(40차, M4에서 발견).
      // 건너뛰는 순간에는 엔진 힘과 타이어 힘이 비기는 만큼만 미끄러지게 둔다
      if (denom === lowV && this._tire.k0 > 0 && (o0 * R - vxw) * (w.omega * R - vxw) < 0) w.omega = (vxw + clamp(torques[i] / R / this._tire.k0, -pkS, pkS) * denom) / R;
      const dw = Tb / inertia * dt;
      if (Math.abs(w.omega) <= dw) w.omega = 0;
      else w.omega -= Math.sign(w.omega) * dw;
      w.angle += w.omega * dt;

      // 꺾인 앞바퀴가 옆으로 버티는 힘의 일부는 차를 뒤로 끈다(코너에서 느려지는 이유). 접지력을 올린 만큼 이것도 커져서 원래 수준으로 줄인다(scrub)
      const drag = -w.fy * sd;
      const fxB = w.fx * cd + (w.front && drag * u < 0 ? drag * (p.scrub ?? 1) : drag);
      const fyB = w.fx * sd + w.fy * cd;
      Fx += fxB; Fy += fyB;
      Mz += w.x * fyB - w.y * fxB;
    }
    Fx += drag;
    this.absActive = absNow;
    this.soft = softSum / 4; this.looseMu = looseSum / 4; this.surfMu = muSum / 4;

    // ── 차체 움직임(지면 좌표에서 적분)
    let FxW = Fx * cos - Fy * sin;
    let FyW = Fx * sin + Fy * cos;
    if (ground && !this.air) { FxW -= m * G * gx; FyW -= m * G * gy; }     // 비탈: 중력이 내리막 쪽으로 끈다
    const v0 = speed;
    this.vx += FxW / m * dt;
    this.vy += FyW / m * dt;
    this.r += Mz / this.Iz * dt;
    const pathK = (FyW * this.vx - FxW * this.vy) / m;
    this.turnAssist(dt, want, u, v, speed, assists, pathK);
    this.wall.since += dt;
    if (this.wall.t > 0) {                                                          // 튕긴 방향을 잠깐 지킨다(박은 부위에 맞게 돌아가는 중)
      const w = this.wall; let e = w.goal - this.psi; while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI;
      this.r += (clamp(e * 7, -3.4, 3.4) - this.r) * Math.min(1, dt * 16); w.t -= dt; if (Math.abs(e) < 0.03) w.t = Math.min(w.t, 0.15);
      const vf = this.vx * cos + this.vy * sin, vl = -this.vx * sin + this.vy * cos;                      // 가는 방향도 차 머리 쪽으로 같이 돈다 → 벽을 따라 또 부딪히지 않는다
      if (vf > 2) { const t = -clamp(Math.atan2(vl, vf) * 8, -3.4, 3.4) * dt, c = Math.cos(t), s = Math.sin(t), vx = this.vx; this.vx = vx * c - this.vy * s; this.vy = vx * s + this.vy * c; }
    } else this.driftControl(dt, want, inp, u, v, speed, v0, assists, pathK);
    this.psi += this.r * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 하중 이동은 서스펜션을 거쳐 살짝 늦게 따라온다
    const k = 1 - Math.exp(-dt / p.loadLag);
    this.axF += (Fx / m - this.axF) * k;
    this.ayF += (Fy / m - this.ayF) * k;
    this.accelLong = Fx / m; this.accelLat = Fy / m;

    // 완전히 멈췄을 때 미세하게 굴러가는 것 방지
    if (speed < 0.08 && throttle < 0.02 && Math.abs(this.r) < 0.02 && (this.clutchSlip || p.ev)) {
      this.vx *= 0.9; this.vy *= 0.9; this.r *= 0.9;
    }

    // ── 자동변속: 평소엔 '차 속도' 기준. 뒤가 미끄러지는 동안은 기어를 유지하되,
    //    바퀴가 헛돌아 엔진이 리미터에 걸리면(힘이 끊김) 한 단 올린다.
    //    세게 달리는 동안(40차, 스포츠 변속): 악셀을 떼도 기어를 올리지 않고, 브레이크를 밟으면 코너를 나올 기어까지 미리 내린다. 끝까지 밟으면 알맞은 단으로 한 번에 내린다.
    //    그전에는 코너 앞에서 악셀을 떼면 5·6단까지 올라갔다가, 나올 때 한 단씩 내리느라 1초 넘게 힘이 안 났다
    const slowing = brake > 0.15 && inp.throttle < 0.3;
    this.sportT = this.dir > 0 && (inp.throttle > 0.7 || slowing) ? 4 : Math.max(0, this.sportT - dt);
    if (this.dir > 0 && this.shiftTimer <= 0 && this.shiftCooldown <= 0) {
      const toRpm = (g) => Math.abs(u) / R * p.gears[g - 1] * p.finalDrive * 60 / TAU;
      const vehRpm = toRpm(this.gear);
      const k = this.rpmScale;
      const upRpm = this.sportT > 0 ? p.redline - 80 * k : lerp(4200 * k, p.redline - 80 * k, inp.throttle);
      const downRpm = lerp(1600 * k, 3600 * k, inp.throttle);
      // 드리프트 중 기어(41차): 헛도는 뒷바퀴가 차를 안쪽뿐 아니라 앞으로도 밀려면 '차 속도 ÷ cos(각도)'보다 빨리 돌아야 한다. 그만큼 돌릴 수 있는 기어를 쓴다.
      // 리미터에 걸렸을 때 한 단 위 기어로도 지금 타이어가 버티는 힘(load)을 이길 수 있으면 올리고, 지금 기어로는 못 이겨서 바퀴가 느려지는데 아래 기어로 그 빠르기를 낼 수 있으면 내린다.
      // 전에는 리미터에 닿기만 하면 올려서 2단이면 될 유턴에서 3단으로 힘이 뚝 떨어졌고, 사이드로 바퀴가 잠긴 순간에는 회전수가 떨어진 줄 알고 1단으로 내렸다
      const sliding = !!assists.driftCtl && this.driftLatched, power = sliding && inp.throttle > 0.4 && !hbOn; let up = 0;
      if (power) {
        const rpmAt = (g, om) => om * p.gears[g - 1] * p.finalDrive * 60 / TAU, pull = (g) => torqueAt(p.torqueCurve, clamp(rpmAt(g, Math.max(0, wDriven)), p.idleRpm, p.redline)) * boost * p.gears[g - 1] * p.finalDrive * p.driveEff;
        let load = 0; for (const w of drivenWheels) load += w.fx * R;
        if (this.gear < p.gears.length && this.rpm > p.redline - 150 * k && pull(this.gear + 1) > load * 1.15) up = 1;
        this.bogT = this.gear > 1 && pull(this.gear) < load && rpmAt(this.gear - 1, Math.max(0, wDriven)) < p.redline * 0.92 ? (this.bogT || 0) + dt : 0;
        if (this.bogT > 0.08) up = -1;
      } else this.bogT = 0;
      const onLimiter = !sliding && this.drifting && !this.clutchSlip && this.rpm > p.redline - 150 * k;
      if (up) { this.shift(up); this.shiftTimer = Math.min(this.shiftTimer, 0.08); this.bogT = 0; }      // 드리프트 중 변속은 경기용 시퀀셜 기어처럼 짧게: 힘이 끊기는 동안 뒷바퀴가 끌려서 속도가 확 줄었다
      else if (this.gear < p.gears.length && (vehRpm > upRpm || onLimiter)) this.shift(1);
      else if (this.gear > 1) {
        if (!this.drifting) {
          const lower = toRpm(this.gear - 1);
          if (inp.throttle > 0.95 && lower < p.redline - 900 * k) { let g = this.gear - 1; while (g > 1 && toRpm(g - 1) < p.redline - 900 * k) g--; this.shift(g - this.gear); }
          else if (slowing && lower < p.redline * 0.8) { this.shift(-1); this.shiftCooldown = p.shiftTime + 0.06; }
          else if (vehRpm < downRpm && lower < p.redline - 400 * k) this.shift(-1);
        } else if (!sliding && this.rpm < (assists.driftDownRpm ?? 3000) * k) {
          // 미끄러지는 중엔 기어를 유지하되, 엔진 힘이 빠질 만큼 rpm이 떨어지면 한 단 내린다
          const lowerEngine = this.rpm * p.gears[this.gear - 2] / p.gears[this.gear - 1];
          if (lowerEngine < p.redline - 800 * k) this.shift(-1);
        }
      }
    }

    this.forward = u; this.lateral = v; this.speed = speed;
  }

  // 게임용 회전 보조 + 스핀 방지(21차). 실제 물리가 아니라 조종을 돕는 힘이다.
  // 1) 회전 보조: 핸들을 절반 넘게 꺾으면(Shift, 폰을 많이 기울임) 또는 드리프트 중 코너 쪽으로 꺾고 있으면 차가 가는 길을 안쪽으로 더 휘게 한다.
  //    차 머리와 가는 방향을 '같은 각도로 함께' 돌리기 때문에 타이어 미끄러짐은 그대로다 → 드리프트 각도가 변하거나 스핀이 나지 않는다.
  // 2) 스핀 방지: 차체가 많이 돌아갔는데 더 돌려고 하면 그 회전만 붙잡는다. 돌아오는 쪽 회전은 막지 않는다.
  turnAssist(dt, want, u, v, speed, assists, pathK) {
    this.turnA = 0;
    if (speed < 3 || u <= 0 || this.dir < 0) return;
    const beta = Math.atan2(v, Math.max(u, 1)), hold = this.driftLatched && Math.abs(want) < 0.12;       // 드리프트 중에 핸들을 잠깐 놓은 때
    const side = hold ? Math.sign(-beta) : Math.sign(want);
    const road = Math.min(1, this.surfMu * this.looseMu) * clamp(this.nf, 0, 1);              // 미끄러운 길·공중에서는 약하게
    if (side !== 0 && this.r * side > 0) {
      const going = clamp(this.r * side / 0.15, 0, 1) * clamp((speed - 4) / 6, 0, 1) * road;    // 그쪽으로 돌기 시작한 만큼만
      const hard = (this.p.turn ?? 0) * (assists.turnScale ?? 1) * clamp((Math.abs(want) - 0.35) / 0.65, 0, 1);     // 키보드 기본(절반)에서도 조금(23차)
      const nose = clamp(-beta * side, 0, 1.3), slide = this.latchK * clamp((nose - 0.07) / 0.13, 0, 1);      // 차 머리가 가는 방향보다 안쪽으로 돌아간 각도(rad)
      // 드리프트로 도는 힘(42차): 그립 모드에서는 Shift를 누르면 위의 '도는 힘'(hard)이 붙는데 드리프트에는 없어서, 빠를 때 앞으로 밀리고 그냥 도는 편이 늘 더 잘 돌았다.
      // 그래서 타이어가 지금 안쪽으로 돌려주는 힘(tyre)의 65%, 차 머리를 크게 돌리면 100%까지 더 얹는다(extra). 차 머리와 가는 길을 함께 돌리므로 드리프트 각도는 그대로다.
      // 느릴 때는 반경 14 − 6.5 × 핸들(m)보다 더 좁게 휘지 않게 해서 유턴 안쪽 벽으로 파고들지 않는다. 반경 20m보다 완만하게 도는 동안(45m부터는 전부)은 도는 만큼 속도로 값을 치른다 → 유턴은 드리프트가, 빠르고 완만한 코너는 그립이 유리하다
      const tyre = Math.max(0, pathK * side / speed) * slide, key = Math.abs(want), D = assists.driftTurn;
      const extra = D && tyre > 0 ? Math.min((D.base + D.deep * clamp((nose - 0.6) / 0.45, 0, 1)) * clamp(key / 0.4, 0, 1), Math.max(0, speed * speed / ((14 - 6.5 * key) * tyre) - 1)) : 0;
      // 드리프트 보정(40차, 설정에서 0~20%, 기본 0): 그 위에 더 얹는 몫. 20%면 도는 힘 전체의 20%가 이 보정이다
      const aid = Math.min(0.2, assists.driftAid ?? 0), drift = tyre * ((1 + extra) / (1 - aid) - 1);
      const a = (hard * (1 - slide) + drift) * going, turn = a / speed * side * dt;
      const c = Math.cos(turn), s = Math.sin(turn), vx = this.vx, cost = extra > 0 ? 1 - tyre * extra * D.cost * Math.min(1, key) * clamp((speed * speed / (tyre * (1 + extra)) - 20) / 25, 0, 1) * going * dt / speed : 1;
      this.vx = (vx * c - this.vy * s) * cost; this.vy = (vx * s + this.vy * c) * cost; this.psi += turn;
      this.turnA = a * side;
    }
    if (assists.driftCtl && this.driftLatched) return;                                          // 드리프트 중 각도는 driftControl이 맡는다
    const lim = (assists.spinAngle ?? 0.4) + (this.hbRecent > 0.6 ? 0.45 : 0), over = clamp((Math.abs(beta) - lim) / 0.35, 0, 1) * clamp((speed - 3) / 3, 0, 1);
    if (over > 0) {
      const wPath = pathK / (speed * speed), grow = Math.sign(beta) * (wPath - this.r);        // + 면 차체 각도가 커지는 중
      if (grow > 0) this.r += (wPath - this.r) * over * Math.min(1, dt * 18);
    }
  }

  // 드리프트 각도 조절(22차, 게임용 보조): 핸들을 꺾은 만큼 차 머리가 안쪽으로 더 돌아간다.
  // 키보드 기본(절반)이면 약 38°, 끝까지(Shift) 꺾으면 약 65°, 사이드를 같이 당기면 거기서 더 돌아간다(끝까지 꺾은 채 계속 당기면 한 바퀴 돌 수도 있다).
  // 핸들을 놓으면 펴지고, 반대로 꺾으면 더 빨리 펴진다. 타이어 힘만으로는 '꺾고 있으면 끝없이 돌거나, 저절로 펴지거나' 둘 중 하나라서
  // 플레이어가 원하는 각도를 유지할 수 없었다. 그래서 차가 도는 빠르기(r)를 '원하는 각도로 가는 빠르기'에 맞춰 준다.
  driftControl(dt, want, inp, u, v, speed, v0, assists, pathK) {
    const B = speed > 2 ? Math.atan2(-v, u) : 0;                       // + : 차 머리가 가는 방향보다 왼쪽
    this.nose = B;
    if (!assists.driftCtl || this.latchK <= 0 || this.dir < 0 || this.air || speed < 3) { this.noseT = 0; return; }      // 느릴 때(벽에 박아 멈춘 때 포함)는 쉰다: 0으로 나누지 않게
    const on = this.driftLatched, hb = on && (inp.handbrake || 0) > 0.3, Ba = Math.abs(B);
    // 안쪽으로 잡고 있던 핸들을 잠깐 놓아도 각도가 뚝 떨어지지 않게, 최근 평균(약 0.35초)을 같이 쓴다 → 키보드로 톡톡 쳐서 각도를 조절할 수 있다
    if (want * B >= 0 && this.wantF * B > 0 && Math.abs(this.wantF) * 0.9 > Math.abs(want)) want = this.wantF * 0.9;
    const a = Math.abs(want);
    this.hbHold = hb && !this.hbFree ? this.hbHold + dt : 0;
    const base = assists.driftBase, max = assists.driftMax;
    let T = !on || a < 0.12 ? 0 : Math.sign(want) * (a < 0.5 ? base * (a - 0.12) / 0.38 : base + (max - base) * (a - 0.5) / 0.5) * (0.72 + 0.28 * inp.throttle);
    const against = want * B < 0 && a > 0.12 && Ba > 0.05;
    if (against && !this.linking) T = 0;                               // 반대로 꺾으면 일단 편다. 이어 갈 뜻이 있을 때만 반대쪽 드리프트로 넘어간다
    if (hb) { const s = a > 0.12 ? Math.sign(want) : Ba > 0.1 ? Math.sign(B) : 0; T = this.hbFree ? s * Math.min(max + 0.1, Math.abs(T) + 0.2) : s * (Math.min(Math.max(1.4, Math.abs(T)), Math.abs(T) + 0.6) + (a > 0.8 ? Math.max(0, this.hbHold - 0.7) * 2 : 0)); }
    this.noseT = T;
    // 각도를 바꾸는 빠르기(rad/s). 핸들을 놓으면 처음엔 천천히(키를 톡톡 쳐서 각도를 조절할 수 있게), 계속 놓고 있으면 빠르게 편다
    const grow = T * B >= 0 && Math.abs(T) > Ba;
    const top = grow ? (hb ? 2.6 : 1.5 + 0.7 * clamp((a - 0.5) / 0.5, 0, 1)) : against ? 2.4 + a : a > 0.12 ? 1.7 : 0.6 + 1.7 * clamp((this.handsOffT - 0.05) / 0.25, 0, 1);
    const turn = clamp((T - B) * (grow ? 3.5 : 5), -top, top);
    const k = this.latchK * clamp((speed - 3) / 3, 0, 1) * clamp((2.0 - Ba) / 0.3, 0, 1);   // 115° 넘게 돌면 그냥 스핀
    this.r += clamp((pathK / (speed * speed) + turn - this.r) * 10, -14, 14) * k * dt;
    // 미끄러지며 잃는 속도도 보정만큼만 덜어 준다(기본 0이면 타이어가 깎는 그대로)
    const aid = Math.min(0.2, assists.driftAid ?? 0); if (aid > 0 && v0 > 5 && !hb && (inp.brake || 0) < 0.1) { const now = Math.hypot(this.vx, this.vy), loss = v0 - now; if (loss > 0 && now > 1) { const q = 1 + loss * aid * inp.throttle * k / now; this.vx *= q; this.vy *= q; } }
  }

  shift(d) {
    this.gear += d;
    this.shiftTimer = this.p.shiftTime;
    this.shiftCooldown = this.p.shiftTime + (this.p.shiftGap ?? 0.35);
  }
}
