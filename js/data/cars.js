// 차량 데이터: 차 한 대 = 객체 하나.
// 물리 엔진은 이 값만 읽어서 움직인다. 새 차를 추가할 때 코드는 건드리지 않는다.
//
// [공개] = 제조사·리뷰에 공개된 값, [추정] = 비슷한 차 기준 추정값(실제로 타보며 조정).

export const CARS = {
  mx5: {
    name: 'Mazda MX-5 (ND 2.0)',
    category: '산길형',
    color: 0x9b1520,               // 소울 레드 계열
    // 차체
    mass: 1062,                    // kg, 공차중량 [공개]
    driverMass: 75,                // kg [추정]
    frontWeight: 0.50,             // 앞 무게 비율 50:50 [공개]
    wheelbase: 2.31,               // m [공개]
    trackF: 1.495, trackR: 1.505,  // m, 좌우 바퀴 간격 [공개]
    length: 3.915, width: 1.735,   // m [공개]
    cgHeight: 0.46,                // m, 무게중심 높이 [추정]
    rollFront: 0.55,               // 옆 하중 이동 중 앞이 받는 비율 [추정]
    frontStiff: 0.8,               // 앞 조향 계통 휘어짐(옆 힘에 앞바퀴가 덜 꺾인 듯 작동) → 고속 안정 [추정, 18차]
    loadLag: 0.09,                 // s, 서스펜션이 무게를 옮기는 데 걸리는 시간 [추정]
    // 바퀴·타이어
    wheelRadius: 0.308,            // m, 205/45R17 [공개 규격으로 계산]
    wheelInertia: 1.3,             // kg·m² [추정]
    tireWidth: 0.205,              // m, 타이어 폭(화면용) [공개 규격]
    tire: {
      mu: 1.02,                    // 마른 아스팔트 최대 마찰계수 [추정]
      muLong: 1.06,                // 앞뒤(가속·제동) 그립은 옆 그립의 1.06배 [추정, 100→0 제동 30m대 중후반에 맞춤]
      peakSlip: 0.10,              // 앞뒤 미끄러짐 최대 그립 지점 [추정]
      peakAngle: 0.12,             // rad(약 7°), 옆 미끄러짐 최대 그립 지점 [추정]
      shapeC: 1.45,                // 최대 그립을 넘은 뒤 떨어지는 모양: 완전히 미끄러지면 최대의 약 75% [추정]
      loadSens: 0.10,              // 하중 민감도 [추정]
      refLoad: 2800,               // N [추정]
      lowSpeed: 2.5,               // m/s, 저속 계산 안정용
    },
    rollRes: 0.012,                // 구름 저항 계수 [추정]
    // 공력
    CdA: 0.80,                     // 공기저항 계수 × 앞면적 [추정, 최고속 약 214km/h에 맞춤]
    ClA: 0.0,                      // 다운포스(없음)
    aeroFront: 0.5,
    // 엔진·변속
    idleRpm: 850,
    launchRpm: 4000,               // 출발할 때 자동 클러치가 붙는 rpm(살짝 띄워 출발) [추정]
    redline: 7500,                 // [공개]
    torqueCurve: [                 // [rpm, Nm] 최대 205Nm@4000, 181hp@7000 [공개 수치로 곡선 추정]
      [1000, 150], [2000, 180], [3000, 195], [4000, 205],
      [5000, 201], [6000, 194], [7000, 184], [7500, 172],
    ],
    engineInertia: 0.13,           // kg·m² [추정]
    engineBrake: 45,               // Nm, 악셀을 뗐을 때 엔진 브레이크 [추정]
    gears: [5.087, 2.991, 2.035, 1.594, 1.286, 1.000], // 6단 기어비 [추정]
    reverseGear: 4.5,
    finalDrive: 2.866,             // [추정]
    driveEff: 0.90,
    shiftTime: 0.18,               // s, 자동변속 시간
    driven: 'rear',
    lsd: { preload: 40, ramp: 0.35, viscous: 120 }, // 기계식 LSD [추정]
    // 조향·제동
    maxSteer: 0.58,                // rad(약 33°), 앞바퀴 최대 조향각 [추정]
    steerSpeedRef: 35,             // m/s, 고속 조향 보정 기준
    brakeTorque: 5600,             // Nm, 네 바퀴 합 최대 제동 토크 [추정 · 세미슬릭에서도 ABS가 걸릴 만큼]
    brakeBias: 0.68,               // 앞 제동 비율 [추정]
    handbrake: true,               // 손으로 당기는 사이드브레이크 [공개]
    handbrakeTorque: 2600,         // Nm, 뒷바퀴 합계(잠글 수 있을 만큼) [추정]
  },
};

// 타이어 종류
// grip: 마른 아스팔트 마찰계수 배율. peakAngle·shapeC: 타이어 성격(없으면 차 데이터 그대로)
//  - 순정: 옆면이 물러서 최대 그립 각이 크고(8°) 한계를 넘어도 완만하게 미끄러짐
//  - 스포츠·세미슬릭: 그립이 높고, 한계 근처까지 버티다 넘으면 확 놓침
// 그립이 좋을수록 제동·코너가 좋아지지만, 힘이 약한 차는 뒤를 미끄러뜨리기(드리프트) 어려워진다.
export const TIRES = {
  street: { name: '순정 (일반 도로용)', grip: 1.0, peakAngle: 0.14, shapeC: 1.35 },
  sport: { name: '스포츠 (고성능 도로용)', grip: 1.15 },   // [추정]
  semi: { name: '세미슬릭 (서킷용)', grip: 1.35 },         // [추정]
};

// 차 데이터에 타이어를 끼운 결과(복사본). target을 주면 그 객체의 tire를 바꾼다(게임 중 바로 적용)
export function applyTire(car, key, target) {
  const t = TIRES[key] || TIRES.semi;
  const tire = { ...car.tire, mu: car.tire.mu * t.grip };
  if (t.peakAngle) tire.peakAngle = t.peakAngle;
  if (t.shapeC) tire.shapeC = t.shapeC;
  if (target) { Object.assign(target.tire, tire); return target; }
  return { ...car, tire };
}
