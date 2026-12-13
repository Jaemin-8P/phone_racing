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
    loadLag: 0.09,                 // s, 서스펜션이 무게를 옮기는 데 걸리는 시간 [추정]
    // 바퀴·타이어
    wheelRadius: 0.308,            // m, 205/45R17 [공개 규격으로 계산]
    wheelInertia: 1.3,             // kg·m² [추정]
    tire: {
      mu: 1.02,                    // 마른 아스팔트 최대 마찰계수 [추정]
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
    launchRpm: 3200,               // 출발할 때 자동 클러치가 붙는 rpm [추정]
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
    brakeTorque: 4200,             // Nm, 네 바퀴 합계 [추정]
    brakeBias: 0.68,               // 앞 제동 비율 [추정]
    handbrake: true,               // 손으로 당기는 사이드브레이크 [공개]
    handbrakeTorque: 2600,         // Nm, 뒷바퀴 합계(잠글 수 있을 만큼) [추정]
  },
};
