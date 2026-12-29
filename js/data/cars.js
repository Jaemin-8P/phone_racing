// 차량 데이터: 차 한 대 = 객체 하나.
// 물리 엔진은 이 값만 읽어서 움직인다. 새 차를 추가할 때 코드는 건드리지 않는다.
//
// [공개] = 제조사·리뷰에 공개된 값, [추정] = 비슷한 차 기준 추정값(실제 성능과 비교하며 조정: tests/cars-check.mjs).
// traits: [특징, 얻는 것, 잃는 것] — 차고 화면에 그대로 나온다. 강약점은 이 특징이 물리 값에 들어가서 저절로 생긴다.
//   낮은 차체  → cgHeight ↓ : 코너·제동 때 무게가 덜 쏠려 네 바퀴를 고르게 씀 / clearance ↓ : 거친 길에서 바닥이 닿음
//   날개       → ClA ↑      : 빠를수록 땅으로 눌려 고속 코너 그립 ↑ / CdA ↑ : 공기저항으로 최고속 ↓
//   넓은 바퀴 간격 → trackF·R ↑ : 좌우 쏠림이 줄어 코너 그립 ↑ / width ↑ : 좁은 골목에서 여유 ↓
//   가벼움     → mass ↓     : 가속·제동·방향 전환 ↑
//   긴 휠베이스 → wheelbase ↑ : 고속 안정 ↑ / 좁은 코너에서 둔함
// 아래 숫자는 실제 차 값이고, 게임에서는 FEEL 표의 배율을 곱해서 쓴다(접지력·다운포스·출발 힘을 실제보다 올림, 21차).

const G = 9.81;

// 자주 겹치는 값은 여기서 채운다(차마다 다른 값만 적으면 됨)
function mk(o) {
  const m = o.mass + (o.driverMass ?? 75), R = o.wheelRadius, L = o.wheelbase;
  const wF = m * G * o.frontWeight / 2, wR = m * G * (1 - o.frontWeight) / 2;      // 바퀴 하나가 받는 무게
  const { tire = {}, ...rest } = o;
  return {
    driverMass: 75, rollFront: 0.55, frontStiff: 0.8, loadLag: 0.09, rollRes: 0.012, aeroFront: 0.45, ClA: 0,
    idleRpm: 850, launchRpm: 4000, reverseGear: 3.6, driveEff: 0.9, shiftTime: 0.18, engineInertia: 0.15, engineBrake: 50,
    maxSteer: 0.58, steerSpeedRef: 35, handbrake: true,
    yawInertia: m * (o.length ** 2 + o.width ** 2) / 12 * (o.izK ?? 0.9),           // 회전 관성: 엔진이 가운데면 작다(izK)
    brakeTorque: Math.round(m * G * 1.63 * R * (o.brakeK ?? 1)),                     // 세미슬릭에서도 ABS가 걸릴 만큼
    brakeBias: Math.min(0.8, o.frontWeight + 0.9 * o.cgHeight / L),
    handbrakeTorque: Math.round(2600 * m * (1 - o.frontWeight) * R / (1137 * 0.5 * 0.308)),
    ...rest,
    tire: {
      mu: 1.02 * (o.gripK ?? 1), muLong: 1.06, peakSlip: 0.10, peakAngle: 0.12, shapeC: 1.45, loadSens: 0.10,
      refLoad: (wF + wR) / 2, refLoadF: wF, refLoadR: wR,                             // 타이어 폭은 그 바퀴가 받는 무게에 맞춰 골랐다고 본다
      lowSpeed: 2.5, ...tire,
    },
  };
}

// 포뮬러 공통값(2026 규정 기준 무게·출력, 크기는 2023~24년 차 기준) [공개 + 추정]
function formula(o) {
  return mk({
    cls: 'formula', feel: 'formula', mass: 768, driverMass: 0, frontWeight: 0.46, wheelbase: 3.55, trackF: 1.62, trackR: 1.55, length: 5.45, width: 1.98, height: 0.97,
    clearance: 0.05, cgHeight: 0.28, rollFront: 0.58, izK: 0.52, brakeK: 4.2, frontStiff: 0.85, launchCtl: true,
    taper: { v0: 290 / 3.6, v1: 355 / 3.6, share: 0.467 },          // 전기모터 350kW는 290km/h부터 줄어든다 [2026 규정 참고]
    wheelRadius: 0.36, tireWidth: 0.305, tireWidthR: 0.405, wheelInertia: 1.7, aeroFront: 0.44, loadLag: 0.04,
    engine: '1.6L 터보 V6 + 전기모터', ps: 1020, sound: { cyl: 6, turbo: 1, f1: 1 }, redline: 12500, idleRpm: 4000, launchRpm: 8000,
    torqueCurve: [[3000, 420], [6000, 560], [8000, 640], [9500, 650], [10500, 640], [11500, 622], [12500, 560]],
    engineInertia: 0.05, engineBrake: 110, driveEff: 0.94,
    gears: [4.08, 3.38, 2.81, 2.34, 1.95, 1.62, 1.35, 1.12], finalDrive: 4.0, reverseGear: 4, shiftTime: 0.03, shiftGap: 0.12,
    driven: 'rear', lsd: { preload: 120, ramp: 0.5, viscous: 260 }, handbrake: true, maxSteer: 0.42,
    tireFixed: true,                                              // 전용 슬릭 타이어(타이어 선택과 무관)
    ...o,
    tire: { mu: 1.72 * (o.gripK ?? 1), peakAngle: 0.105, peakSlip: 0.09, shapeC: 1.5, loadSens: 0.07 },
  });
}

// 게임용 배율(21차). 위 제원은 실제 차 값이고, 실제 그대로면 키보드·폰으로 몰기에 미끄럽고 출발이 무거워서 여기서 올린다.
// 더 쫀쫀하게(또는 미끄럽게) 바꾸고 싶으면 이 표의 숫자만 고치면 된다. 고친 뒤에는 node tools/make-stats.mjs 로 랩타임 표를 다시 만든다.
//   grip  타이어 접지력 배율      aero·aeroAdd  다운포스 = 실제 × aero + aeroAdd
//   boost 출발 부스트(0.5 = 저속에서 엔진 힘 1.5배, 시속 65km까지 서서히 사라짐)
//   turn  핸들을 절반 넘게 꺾을 때(Shift) 차를 안쪽으로 더 돌려 주는 힘(m/s²)
export const FEEL = {
  mountain: { grip: 1.40, aero: 1, aeroAdd: 0, boost: 0.9, turn: 6 },
  city: { grip: 1.40, aero: 1, aeroAdd: 0, boost: 0.7, turn: 6 },
  circuit: { grip: 1.65, aero: 1.9, aeroAdd: 0.7, boost: 0.5, turn: 8 },
  formula: { grip: 1.35, aero: 1.35, aeroAdd: 0, boost: 0.4, turn: 10 },
};
const REAR_HOLD = 1.07;       // 뒤 타이어를 앞보다 7% 더 버티게 → 한계를 넘으면 뒤가 도는 대신 앞이 살짝 밀린다(스핀 방지)
const AWD_SLICK = 1.05;       // 4륜은 젖은 길·흙길·낙엽에서 5% 더 버틴다(접지력을 올리면서 줄어든 4륜의 장점을 되살림)
const SCRUB = 0.6;            // 핸들을 꺾을 때 느려지는 정도(1 = 실제). 접지력을 올리면서 커진 만큼 줄여 둔다
const MAX_STEER = { mountain: 0.95, city: 0.95, circuit: 0.95, formula: 0.75 };      // rad. 앞바퀴 최대 각도(20차 0.58, 포뮬러 0.42)

// 차 종류(38차에 빠르기별로 다시 나눔): 같은 종류끼리는 직선도 한 바퀴도 비슷한 빠르기라서 실력으로 겨룬다
export const CLASSES = {
  light: { name: '라이트', desc: '130마력쯤. 가볍고 얌전해서 실력이 그대로 드러나요' },
  sport: { name: '스포츠', desc: '180~220마력. 가벼운 몸으로 코너를 이어 가요' },
  turbo: { name: '터보', desc: '250~290마력. 산길과 도시에서 가장 재미있는 힘' },
  gt: { name: 'GT', desc: '490~640마력. 넓고 빠른 코스에 어울려요' },
  super: { name: '슈퍼카', desc: '720~800마력. 직선도 코너도 가장 빠른 도로용 차' },
  formula: { name: '포뮬러', desc: '서킷 전용 괴물. 무게와 출력이 모두 같음' },
};

export const CARS = {
  // ───────── 산길형: 가볍고 뒤가 잘 흐르는 후륜 ─────────
  ae86: mk({
    name: 'Toyota AE86 (Sprinter Trueno)', short: 'AE86', cls: 'light', feel: 'mountain', year: '1983~87',
    color: 0xf2f2ee, color2: 0x17181b,
    tag: '작고 가볍고 힘은 약한 차. 속도를 잃지 않는 운전이 전부',
    traits: [
      ['970kg · 폭 1.63m, 가장 좁음', '좁은 길에서 여유가 있고 방향 전환이 빨라요', ''],
      ['128마력', '악셀을 끝까지 밟아도 겁나지 않아요', '오르막과 직선에서 느려요'],
      ['좁은 타이어', '낮은 속도에서도 뒤가 잘 흘러요', '코너 그립이 낮아요'],
      ['팝업 헤드라이트', 'Q·E 키(폰은 윙크 버튼)로 윙크해요', ''],
    ],
    mass: 970, frontWeight: 0.53, wheelbase: 2.40, trackF: 1.355, trackR: 1.345, length: 4.205, width: 1.625, height: 1.335, // [공개]
    clearance: 0.14, cgHeight: 0.49, gripK: 0.94, rollFront: 0.60, izK: 0.86,
    wheelRadius: 0.289, tireWidth: 0.185, wheelInertia: 0.9,        // 185/60R14
    CdA: 0.74,
    engine: '1.6L 자연흡기 4기통', ps: 128, sound: { cyl: 4 }, redline: 7600, launchRpm: 5000,
    torqueCurve: [[1000, 105], [2000, 122], [3000, 134], [4000, 142], [5200, 149], [6000, 145], [6600, 138], [7200, 124], [7600, 112]],
    engineInertia: 0.10, engineBrake: 38,
    gears: [3.587, 2.022, 1.384, 1.000, 0.861], finalDrive: 4.30, shiftTime: 0.24,   // [공개] T50 5단
    driven: 'rear', lsd: { preload: 60, ramp: 0.40, viscous: 120 },
  }),
  roadster: mk({
    name: 'Eunos Roadster (NA 1.6)', short: '로드스터 NA', cls: 'light', feel: 'mountain', year: '1989~97',
    color: 0x1f4a35, color2: 0x17181b,
    tag: '손발에 딱 붙는 2인승. 가볍고 솔직해요',
    traits: [
      ['955kg · 앞뒤 무게 52:48', '방향 전환이 가볍고 미끄러져도 잡기 쉬워요', ''],
      ['짧은 휠베이스 2.27m', '좁은 산길에서 재빨라요', '빠른 속도에서는 조금 예민해요'],
      ['120마력 자연흡기', '악셀을 마음껏 밟아도 돼요', '오르막과 직선에서 느려요'],
      ['팝업 헤드라이트', 'Q·E 키(폰은 윙크 버튼)로 윙크해요', ''],
    ],
    mass: 955, frontWeight: 0.52, wheelbase: 2.265, trackF: 1.41, trackR: 1.43, length: 3.97, width: 1.675, height: 1.235, // [공개]
    clearance: 0.125, cgHeight: 0.46, gripK: 0.95, rollFront: 0.60, izK: 0.84,
    wheelRadius: 0.289, tireWidth: 0.185, wheelInertia: 0.9,        // 185/60R14
    CdA: 0.66,                                                      // [공개] Cd 0.38
    engine: '1.6L 자연흡기 4기통', ps: 120, sound: { cyl: 4 }, redline: 7200, launchRpm: 4800,
    torqueCurve: [[1000, 98], [2000, 115], [3000, 124], [4000, 131], [5000, 136], [5500, 137], [6000, 134], [6500, 130], [7000, 118], [7200, 110]],
    engineInertia: 0.10, engineBrake: 36,
    gears: [3.136, 1.888, 1.330, 1.000, 0.814], finalDrive: 4.30, shiftTime: 0.20,
    driven: 'rear', lsd: { preload: 45, ramp: 0.34, viscous: 140 },
  }),
  swift: mk({
    name: 'Suzuki Swift Sport (ZC33S)', short: '스위프트', cls: 'light', feel: 'city', year: '2017~25',
    color: 0x1f62b8, color2: 0x17181b,
    tag: '970kg에 터보. 앞바퀴로 끌고 가는 꼬마 로켓',
    traits: [
      ['1.4L 터보 230Nm', '낮은 회전부터 힘이 나서 코너를 나올 때 빨라요', '높은 회전에서는 힘이 빠져요'],
      ['앞바퀴굴림', '곧게 잘 나가고 스핀이 잘 안 나요', '코너에서 많이 밟으면 앞이 밀려요. 드리프트는 사이드로만 걸려요'],
      ['970kg', '브레이크와 방향 전환이 가벼워요', ''],
    ],
    mass: 970, frontWeight: 0.62, wheelbase: 2.45, trackF: 1.51, trackR: 1.515, length: 3.89, width: 1.735, height: 1.50, // [공개]
    clearance: 0.12, cgHeight: 0.52, gripK: 0.98, rollFront: 0.52, izK: 0.88,
    wheelRadius: 0.304, tireWidth: 0.195, wheelInertia: 1.2,        // 195/45R17
    CdA: 0.70,
    engine: '1.4L 터보 4기통', ps: 140, sound: { cyl: 4, turbo: 1 }, redline: 6300, launchRpm: 3000,
    torqueCurve: [[1000, 120], [1500, 165], [2000, 210], [2500, 230], [3500, 230], [4000, 222], [4500, 208], [5000, 194], [5500, 179], [6000, 152], [6300, 135]],
    engineInertia: 0.11, engineBrake: 34,
    gears: [3.615, 2.047, 1.518, 1.156, 0.918, 0.794], finalDrive: 3.944, shiftTime: 0.20,   // [공개] 6단
    driven: 'front', lsd: { preload: 40, ramp: 0.34, viscous: 150 },
  }),
  mx5: {
    name: 'Mazda MX-5 (ND 2.0)', short: 'MX-5', cls: 'sport', feel: 'mountain', year: '2016~',
    color: 0x9b1520,
    tag: '앞뒤 무게가 딱 반반, 다루기 쉬운 차',
    traits: [
      ['1,062kg 가벼운 차체', '방향을 빨리 바꾸고 적은 힘으로도 잘 나가요', ''],
      ['앞뒤 무게 50:50 · 짧은 차체', '미끄러져도 예측하기 쉬워요', '고속에서는 덜 안정적이에요'],
      ['181마력 자연흡기', '악셀이 부드럽게 반응해요', '긴 직선에서 약해요'],
    ],
    // 차체
    mass: 1062,                    // kg, 공차중량 [공개]
    driverMass: 75,                // kg [추정]
    frontWeight: 0.50,             // 앞 무게 비율 50:50 [공개]
    wheelbase: 2.31,               // m [공개]
    trackF: 1.495, trackR: 1.505,  // m, 좌우 바퀴 간격 [공개]
    length: 3.915, width: 1.735,   // m [공개]
    clearance: 0.135,              // m, 지상고(낮으면 거친 길에서 손해)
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
    launchRpm: 4400,               // 출발할 때 자동 클러치가 붙는 rpm(살짝 띄워 출발) [추정]
    redline: 7500,                 // [공개]
    torqueCurve: [                 // [rpm, Nm] 최대 205Nm@4000, 181hp@7000 [공개 수치로 곡선 추정]
      [1000, 150], [2000, 180], [3000, 195], [4000, 205],
      [5000, 201], [6000, 194], [7000, 184], [7500, 172],
    ],
    engineInertia: 0.10,           // kg·m² [추정, 0→100 6.5초에 맞춤]
    engineBrake: 45,               // Nm, 악셀을 뗐을 때 엔진 브레이크 [추정]
    gears: [5.087, 2.991, 2.035, 1.594, 1.286, 1.000], // 6단 기어비 [추정]
    reverseGear: 4.5,
    finalDrive: 2.866,             // [추정]
    driveEff: 0.90,
    shiftTime: 0.18,               // s, 자동변속 시간
    driven: 'rear',
    engine: '2.0L 자연흡기 4기통', ps: 181, sound: { cyl: 4 },
    lsd: { preload: 40, ramp: 0.35, viscous: 120 }, // 기계식 LSD [추정]
    // 조향·제동
    maxSteer: 0.58,                // rad(약 33°), 앞바퀴 최대 조향각 [추정]
    steerSpeedRef: 35,             // m/s, 고속 조향 보정 기준
    brakeTorque: 5600,             // Nm, 네 바퀴 합 최대 제동 토크 [추정 · 세미슬릭에서도 ABS가 걸릴 만큼]
    brakeBias: 0.68,               // 앞 제동 비율 [추정]
    handbrake: true,               // 손으로 당기는 사이드브레이크 [공개]
    handbrakeTorque: 2600,         // Nm, 뒷바퀴 합계(잠글 수 있을 만큼) [추정]
  },
  gr86: mk({
    name: 'Toyota GR86 (ZN8)', short: 'GR86', cls: 'sport', feel: 'mountain', year: '2021~',
    color: 0x1d4fa0, color2: 0x17181b,
    tag: '낮게 깔린 엔진, 드리프트 입문의 교과서',
    traits: [
      ['2.4L 박서 엔진', '엔진이 낮게 깔려서 코너에서 덜 기울어요', ''],
      ['앞뒤 53:47 · 휠베이스 2.58m', '드리프트 각도를 잡고 버티기 쉬워요', '셋 중 가장 무거워요(1,270kg)'],
      ['250Nm 자연흡기', '중간 회전에서 힘이 고르게 나와요', ''],
    ],
    mass: 1270, frontWeight: 0.53, wheelbase: 2.575, trackF: 1.52, trackR: 1.55, length: 4.265, width: 1.775, height: 1.31, // [공개]
    clearance: 0.13, cgHeight: 0.445, gripK: 1.01, rollFront: 0.58,
    wheelRadius: 0.315, tireWidth: 0.215, wheelInertia: 1.3,        // 215/40R18
    CdA: 0.60,
    engine: '2.4L 자연흡기 4기통 박서', ps: 235, sound: { cyl: 4 }, redline: 7500, launchRpm: 4500,
    torqueCurve: [[1000, 165], [2000, 205], [3000, 238], [3700, 250], [4500, 243], [5500, 241], [6500, 240], [7000, 236], [7500, 218]],
    engineInertia: 0.13, engineBrake: 46,
    gears: [3.626, 2.189, 1.541, 1.213, 1.000, 0.767], finalDrive: 4.10, shiftTime: 0.20,   // [공개] 6단
    driven: 'rear', lsd: { preload: 45, ramp: 0.40, viscous: 140 },
  }),
  ek9: mk({
    name: 'Honda Civic Type R (EK9)', short: '시빅 EK9', cls: 'sport', feel: 'city', year: '1997~2000',
    color: 0xf1eee2, color2: 0xb3121a,
    tag: '8,800rpm까지 도는 앞바퀴굴림의 전설',
    traits: [
      ['1.6L 자연흡기 8,200rpm', '높은 회전에서 끝까지 힘이 나요', '낮은 회전에서는 힘이 없어요'],
      ['앞바퀴굴림 + LSD', '코너를 나올 때 앞바퀴가 안쪽으로 끌어당겨요', '드리프트는 사이드로만 걸려요'],
      ['1,070kg', '브레이크를 늦게 밟아도 잘 서요', '뒤가 가벼워서 브레이크 밟으며 꺾으면 뒤가 돌아요'],
    ],
    mass: 1070, frontWeight: 0.62, wheelbase: 2.62, trackF: 1.48, trackR: 1.48, length: 4.18, width: 1.695, height: 1.36, // [공개]
    clearance: 0.135, cgHeight: 0.48, gripK: 1.01, rollFront: 0.50, izK: 0.88,
    wheelRadius: 0.298, tireWidth: 0.195, wheelInertia: 1.0,        // 195/55R15
    CdA: 0.68,
    engine: '1.6L 자연흡기 4기통(VTEC)', ps: 185, sound: { cyl: 4 }, redline: 8800, launchRpm: 5500,
    torqueCurve: [[1000, 98], [2000, 122], [3000, 138], [4000, 147], [5000, 148], [5800, 147], [6200, 154], [7000, 159], [7500, 160], [8200, 158.5], [8600, 148], [8800, 138]],
    engineInertia: 0.09, engineBrake: 44,
    gears: [3.230, 2.105, 1.458, 1.107, 0.848], finalDrive: 4.40, shiftTime: 0.18,   // [공개] 5단
    driven: 'front', lsd: { preload: 60, ramp: 0.42, viscous: 170 },
  }),
  s15: mk({
    name: 'Nissan Silvia S15 Spec-R', short: '실비아 S15', cls: 'turbo', feel: 'mountain', year: '1999~2002',
    color: 0x2f6fb5,
    tag: '힘과 균형이 딱 드리프트용',
    traits: [
      ['터보 · 후륜', '뒷바퀴를 마음대로 미끄러뜨릴 힘이 있어요', '코너 출구에서 헛바퀴가 돌기 쉬워요'],
      ['긴 휠베이스 2.53m', '드리프트 각도가 천천히 변해서 잡기 쉬워요', '좁은 헤어핀에서는 둔해요'],
      ['1,240kg', '터보 차 가운데 가장 가벼워요', '젖은 길과 흙길에서는 4륜보다 잘 미끄러져요'],
    ],
    mass: 1240, frontWeight: 0.55, wheelbase: 2.525, trackF: 1.47, trackR: 1.46, length: 4.445, width: 1.695, height: 1.285, // [공개]
    clearance: 0.13, cgHeight: 0.48, gripK: 0.98, rollFront: 0.61,
    wheelRadius: 0.316, tireWidth: 0.205, wheelInertia: 1.3,        // 205/55R16
    CdA: 0.80,
    engine: '2.0L 터보 4기통', ps: 250, sound: { cyl: 4, turbo: 1 }, redline: 7300, launchRpm: 4200,
    torqueCurve: [[1000, 140], [2000, 185], [3000, 235], [4000, 266], [4800, 275], [5600, 275], [6400, 274], [7000, 240], [7300, 215]],
    engineInertia: 0.15, engineBrake: 45,
    gears: [3.626, 2.200, 1.541, 1.213, 1.000, 0.767], finalDrive: 3.692, shiftTime: 0.22,   // [공개] 6단
    driven: 'rear', lsd: { preload: 40, ramp: 0.38, viscous: 130 },
  }),

  rx7: mk({
    name: 'Mazda RX-7 (FD3S)', short: 'RX-7', cls: 'turbo', feel: 'mountain', year: '1991~2002',
    color: 0xe0ae1c, color2: 0x17181b,
    tag: '작고 가벼운 로터리 엔진, 앞뒤 무게 50:50',
    traits: [
      ['로터리 트윈터보', '높은 회전까지 막힘없이 돌아요', '낮은 회전에서는 반응이 늦어요'],
      ['앞뒤 무게 50:50 · 키 1.23m', '코너가 빠르고 방향 전환이 날카로워요', '한계를 넘으면 순식간에 돌아요'],
      ['팝업 헤드라이트', 'Q·E 키(폰은 윙크 버튼)로 윙크해요', ''],
    ],
    mass: 1270, frontWeight: 0.50, wheelbase: 2.425, trackF: 1.46, trackR: 1.46, length: 4.285, width: 1.76, height: 1.23, // [공개]
    clearance: 0.13, cgHeight: 0.43, gripK: 1.00, rollFront: 0.58, izK: 0.82,
    wheelRadius: 0.320, tireWidth: 0.235, tireWidthR: 0.255, wheelInertia: 1.4,        // 235/45R17 · 255/40R17
    CdA: 0.62, ClA: 0.05, aeroFront: 0.40,
    engine: '1.3L 로터리 트윈터보', ps: 280, sound: { cyl: 4, turbo: 1, rotary: 1 }, redline: 8000, launchRpm: 5000,
    torqueCurve: [[1000, 120], [2000, 205], [2500, 255], [3500, 290], [4500, 306], [5000, 314], [6000, 310], [6500, 302.5], [7000, 285], [7500, 262], [8000, 232]],
    engineInertia: 0.10, engineBrake: 34,
    gears: [3.483, 2.015, 1.391, 1.000, 0.719], finalDrive: 4.30, shiftTime: 0.22,   // [공개] 5단
    driven: 'rear', lsd: { preload: 45, ramp: 0.40, viscous: 140 },
  }),
  // ───────── 도시형: 순간가속과 트랙션의 4륜 ─────────
  gryaris: mk({
    name: 'Toyota GR Yaris (2024)', short: 'GR 야리스', cls: 'turbo', feel: 'city', year: '2024~',
    color: 0xd9dcdf, color2: 0x17181b,
    tag: '짧고 가벼운 4륜. 흙길과 젖은 산길의 강자',
    traits: [
      ['휠베이스 2.56m · 길이 4m', '좁은 90도 코너에서 재빨라요', '고속에서 살짝 예민해요'],
      ['4륜구동 · 앞뒤 LSD', '젖은 길·흙길·출발에서 강해요', '드리프트로 길게 이어 가긴 어려워요'],
      ['1.6L 3기통 터보', '중간 회전에서 힘이 확 나와요', '높은 회전에서는 힘이 줄어요'],
    ],
    mass: 1280, frontWeight: 0.59, wheelbase: 2.56, trackF: 1.535, trackR: 1.565, length: 3.995, width: 1.805, height: 1.455, // [공개]
    clearance: 0.128, cgHeight: 0.51, gripK: 1.03, rollFront: 0.57,
    wheelRadius: 0.319, tireWidth: 0.225, wheelInertia: 1.5,        // 225/40R18
    CdA: 0.80, ClA: 0.05,
    engine: '1.6L 터보 3기통', ps: 280, sound: { cyl: 3, turbo: 1 }, redline: 7000, launchRpm: 4800, vmax: 230 / 3.6,
    torqueCurve: [[1000, 150], [2000, 260], [2700, 350], [3250, 390], [4600, 390], [5500, 352], [6500, 303], [7000, 268]],
    engineInertia: 0.14, engineBrake: 42,
    gears: [3.538, 2.238, 1.535, 1.162, 0.919, 0.767], finalDrive: 3.941, shiftTime: 0.28, driveEff: 0.82,   // [공개·환산] 6단
    driven: 'all', split: 0.52, driftSplit: 0.72, center: { preload: 100, ramp: 0.7, viscous: 900 },
    lsdF: { preload: 30, ramp: 0.28, viscous: 110 }, lsd: { preload: 40, ramp: 0.35, viscous: 130 },
  }),
  evox: mk({
    name: 'Mitsubishi Lancer Evolution X', short: '란에보 X', cls: 'turbo', feel: 'city', year: '2007~16',
    color: 0xb5121b,
    tag: '네 바퀴가 알아서 버텨 주는 만능 4륜',
    traits: [
      ['전자 제어 4륜(S-AWC)', '코너 중에 악셀을 밟아도 안쪽으로 파고들어요', ''],
      ['앞 무게 57% · 1,595kg', '제동과 직진이 안정적이에요', '앞이 무거워 코너 진입이 살짝 둔해요'],
      ['큰 뒷날개', '빠른 코너에서 뒤가 안 흘러요', '공기저항이 커서 긴 직선에서 손해예요'],
    ],
    mass: 1595, frontWeight: 0.567, wheelbase: 2.65, trackF: 1.545, trackR: 1.545, length: 4.495, width: 1.81, height: 1.48, // [공개]
    clearance: 0.135, cgHeight: 0.53, gripK: 1.05, rollFront: 0.57,
    wheelRadius: 0.327, tireWidth: 0.245, wheelInertia: 1.7,        // 245/40R18
    CdA: 0.93, ClA: 0.16, aeroFront: 0.35,
    engine: '2.0L 터보 4기통', ps: 291, sound: { cyl: 4, turbo: 1 }, redline: 7300, launchRpm: 5000,
    torqueCurve: [[1000, 150], [2000, 235], [3000, 350], [3500, 395], [4000, 407], [5000, 395], [6000, 352], [6500, 319], [7000, 285], [7300, 262]],
    engineInertia: 0.17, engineBrake: 52,
    gears: [3.655, 2.368, 1.754, 1.322, 1.008, 0.775], finalDrive: 4.062, shiftTime: 0.10, driveEff: 0.86,   // 듀얼클러치 6단
    driven: 'all', split: 0.5, driftSplit: 0.62, center: { preload: 140, ramp: 0.65, viscous: 1000 },
    lsdF: { preload: 30, ramp: 0.28, viscous: 120 }, lsd: { preload: 90, ramp: 0.5, viscous: 220 },
  }),
  ioniq5n: mk({
    name: 'Hyundai Ioniq 5 N', short: '아이오닉 5 N', cls: 'gt', feel: 'circuit', year: '2023~',
    color: 0x7fb2dd,
    tag: '밟는 순간 튀어 나가는 2.2톤 전기차',
    traits: [
      ['전기모터 2개 · 변속 없음', '밟는 순간 튀어 나가서 느린 코너 탈출이 최고예요', ''],
      ['2,200kg, 가장 무거움', '', '빠르게 이어지는 코너에서 버거워요'],
      ['배터리가 바닥에 깔림', '키가 커도 무게중심이 낮아 안 휘청거려요', ''],
    ],
    mass: 2200, frontWeight: 0.49, wheelbase: 3.00, trackF: 1.64, trackR: 1.64, length: 4.715, width: 1.94, height: 1.585, // [공개]
    clearance: 0.152, cgHeight: 0.50, gripK: 0.99, rollFront: 0.58, izK: 0.85, brakeK: 1.35, launchCtl: true,
    wheelRadius: 0.363, tireWidth: 0.275, wheelInertia: 2.6,        // 275/35R21
    CdA: 0.82,
    engine: '전기모터 2개(앞·뒤)', ps: 609, ev: true, sound: { ev: 1 }, redline: 20500, idleRpm: 0, launchRpm: 0, vmax: 260 / 3.6,
    torqueCurve: [[0, 755], [5700, 755], [7000, 625], [9000, 486], [12000, 366], [16000, 268], [20500, 198]],
    engineInertia: 0.03, engineBrake: 190, driveEff: 0.94,
    gears: [1], finalDrive: 10.65, reverseGear: 0.6, shiftTime: 0,
    driven: 'all', split: 0.62, driftSplit: 0.95, center: { preload: 200, ramp: 0.55, viscous: 900 },
    lsdF: null, lsd: { preload: 60, ramp: 0.4, viscous: 200 },
    boost: 0.3,                                                     // 전기모터는 원래 저속 힘이 커서 출발 부스트를 덜 받는다
  }),

  // ───────── 서킷형: 각자 다른 방식으로 빠른 차 ─────────
  gt3rs: mk({
    name: 'Porsche 911 GT3 RS (992)', short: '911 GT3 RS', cls: 'gt', feel: 'circuit', year: '2022~',
    color: 0xe9ebee, color2: 0xc4161c,
    tag: '거대한 날개로 땅에 붙어 도는 코너 괴물',
    traits: [
      ['거대한 뒷날개(실차는 200km/h에서 409kg 누름)', '빠를수록 땅에 붙어서 빠른 코너에서 압도적이에요', '공기저항 때문에 최고속이 290km/h쯤에 그쳐요'],
      ['엔진이 뒤에 · 뒤 무게 61%', '출발과 코너 탈출에서 잘 안 헛돌아요', '한계를 넘으면 뒤가 추처럼 돌아요'],
      ['지상고 10cm', '무게 쏠림이 적어요', '흙길·연석에서 바닥이 닿아 손해예요'],
    ],
    mass: 1450, frontWeight: 0.39, wheelbase: 2.457, trackF: 1.63, trackR: 1.582, length: 4.572, width: 1.90, height: 1.322, // [공개]
    clearance: 0.10, cgHeight: 0.45, gripK: 1.05, rollFront: 0.53, izK: 0.86, brakeK: 1.7, launchCtl: true,
    wheelRadius: 0.36, tireWidth: 0.275, tireWidthR: 0.335, wheelInertia: 2.0,
    CdA: 0.93, ClA: 2.18, aeroFront: 0.37,                         // [공개] 200km/h 409kg · 285km/h 860kg
    engine: '4.0L 자연흡기 6기통 박서', ps: 525, sound: { cyl: 6 }, redline: 9000, launchRpm: 6000,
    torqueCurve: [[1000, 250], [2000, 310], [3000, 365], [4000, 405], [5000, 440], [6300, 465], [7500, 455], [8500, 434], [9000, 405]],
    engineInertia: 0.12, engineBrake: 70,
    gears: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], finalDrive: 4.55, shiftTime: 0.05,   // [공개 + 최종감속 추정] PDK 7단
    driven: 'rear', lsd: { preload: 90, ramp: 0.45, viscous: 220 },
  }),
  m4: mk({
    name: 'BMW M4 Competition (G82)', short: 'M4', cls: 'gt', feel: 'circuit', year: '2020~',
    color: 0x3b7d4f,
    tag: '낮은 회전부터 밀어붙이는 힘, 옆으로도 잘 가는 차',
    traits: [
      ['650Nm 큰 토크', '아무 기어에서나 튀어 나가요', '뒷바퀴가 쉽게 헛돌아요'],
      ['긴 휠베이스 2.86m', '고속 직진과 긴 드리프트가 안정적이에요', '좁은 코너에서 둔해요'],
      ['1,725kg', '', '무거워서 제동이 길어요'],
    ],
    mass: 1725, frontWeight: 0.53, wheelbase: 2.857, trackF: 1.617, trackR: 1.605, length: 4.794, width: 1.887, height: 1.393, // [공개]
    clearance: 0.12, cgHeight: 0.50, gripK: 1.03, rollFront: 0.61, brakeK: 1.1, launchCtl: true,
    wheelRadius: 0.338, tireWidth: 0.275, tireWidthR: 0.285, wheelInertia: 1.9,
    CdA: 0.80, ClA: 0.10,
    engine: '3.0L 트윈터보 6기통', ps: 510, sound: { cyl: 6, turbo: 1 }, redline: 7200, launchRpm: 3000, vmax: 290 / 3.6,
    torqueCurve: [[1000, 300], [2000, 520], [2750, 650], [5500, 650], [6250, 573], [6800, 522], [7200, 485]],
    engineInertia: 0.2, engineBrake: 65,
    gears: [5.000, 3.200, 2.143, 1.720, 1.313, 1.000, 0.823, 0.640], finalDrive: 3.154, reverseGear: 3.478, shiftTime: 0.10,   // [공개]
    driven: 'rear', lsd: { preload: 60, ramp: 0.45, viscous: 180 },
  }),

  gtr: mk({
    name: 'Nissan GT-R (R35)', short: 'GT-R', cls: 'gt', feel: 'circuit', year: '2017~25',
    color: 0x3a2d6b, color2: 0x17181b,
    tag: '570마력을 네 바퀴로 땅에 꽂는 차',
    traits: [
      ['똑똑한 4륜구동', '출발과 코너 탈출, 젖은 길에서 강해요', '드리프트로 길게 이어 가긴 어려워요'],
      ['3.8L 트윈터보 637Nm', '어느 회전에서나 힘이 넘쳐요', ''],
      ['1,752kg', '', '무거워서 빠르게 이어지는 코너에서 버거워요'],
    ],
    mass: 1752, frontWeight: 0.53, wheelbase: 2.78, trackF: 1.59, trackR: 1.60, length: 4.71, width: 1.895, height: 1.37, // [공개]
    clearance: 0.105, cgHeight: 0.48, gripK: 1.04, rollFront: 0.56, brakeK: 1.1, launchCtl: true,
    wheelRadius: 0.355, tireWidth: 0.255, tireWidthR: 0.285, wheelInertia: 2.0,        // 255/40R20 · 285/35R20
    CdA: 0.66, ClA: 0.25, aeroFront: 0.42,                          // [공개] Cd 0.26
    engine: '3.8L 트윈터보 V6', ps: 570, sound: { cyl: 6, turbo: 1 }, redline: 7100, launchRpm: 3800, vmax: 315 / 3.6,
    torqueCurve: [[1000, 280], [2000, 420], [2800, 570], [3300, 637], [5800, 637], [6300, 612], [6800, 589], [7000, 565], [7100, 540]],
    engineInertia: 0.19, engineBrake: 66,
    gears: [4.056, 2.301, 1.595, 1.248, 1.001, 0.796], finalDrive: 3.70, shiftTime: 0.08, driveEff: 0.86,   // [공개] 듀얼클러치 6단
    driven: 'all', split: 0.60, driftSplit: 0.72, center: { preload: 140, ramp: 0.65, viscous: 1000 },
    lsdF: { preload: 30, ramp: 0.28, viscous: 120 }, lsd: { preload: 90, ramp: 0.5, viscous: 220 },
  }),
  '720s': mk({
    name: 'McLaren 720S', short: '720S', cls: 'super', feel: 'circuit', year: '2017~22',
    color: 0xe8641b,
    tag: '톤당 500마력, 직선의 지배자',
    traits: [
      ['720마력 · 1,419kg', '가속도 최고속도 무서울 만큼 빨라요', '악셀을 거칠게 밟으면 헛바퀴가 돌아요'],
      ['키 1.2m, 엔진이 가운데', '무게가 가운데 몰려 방향 전환이 날카로워요', '한계를 넘으면 순식간에 돌아요'],
      ['매끈한 차체 · 작은 날개', '공기저항이 적어요', '고속 코너는 날개 큰 차보다 약해요'],
    ],
    mass: 1419, frontWeight: 0.42, wheelbase: 2.67, trackF: 1.674, trackR: 1.629, length: 4.543, width: 1.93, height: 1.196, // [공개]
    clearance: 0.107, cgHeight: 0.41, gripK: 1.05, rollFront: 0.55, izK: 0.76, brakeK: 1.35, launchCtl: true,
    wheelRadius: 0.342, tireWidth: 0.245, tireWidthR: 0.305, wheelInertia: 1.9,
    CdA: 0.80, ClA: 0.63, aeroFront: 0.42,
    engine: '4.0L 트윈터보 V8', ps: 720, sound: { cyl: 8, turbo: 1 }, redline: 8200, launchRpm: 3800,
    torqueCurve: [[1000, 320], [2000, 480], [3000, 640], [4000, 700], [5500, 770], [6500, 762], [7500, 674], [8200, 585]],
    engineInertia: 0.16, engineBrake: 75,
    gears: [3.98, 2.61, 1.91, 1.48, 1.16, 0.91, 0.69], finalDrive: 3.31, shiftTime: 0.05,
    driven: 'rear', lsd: { preload: 40, ramp: 0.32, viscous: 140 },
  }),
  pista: mk({
    name: 'Ferrari 488 Pista', short: '488 피스타', cls: 'super', feel: 'circuit', year: '2018~20',
    color: 0xb5100e, color2: 0xf3f1ea,
    tag: '엔진이 가운데 있는 트랙용 슈퍼카',
    traits: [
      ['1,385kg · 앞뒤 42:58', '가벼워서 브레이크와 방향 전환이 좋아요', '한계를 넘으면 순식간에 돌아요'],
      ['보닛을 뚫은 공기 통로', '빠를수록 앞바퀴가 땅에 붙어서 빠른 코너가 좋아요', '공기 저항이 조금 커요'],
      ['3.9L 트윈터보 V8', '높은 회전까지 힘이 계속 늘어요', '낮은 회전에서는 한 박자 늦어요'],
    ],
    mass: 1385, frontWeight: 0.415, wheelbase: 2.65, trackF: 1.679, trackR: 1.649, length: 4.605, width: 1.975, height: 1.206, // [공개]
    clearance: 0.107, cgHeight: 0.41, gripK: 1.05, rollFront: 0.55, izK: 0.76, brakeK: 1.4, launchCtl: true,
    wheelRadius: 0.343, tireWidth: 0.245, tireWidthR: 0.305, wheelInertia: 1.9,        // 245/35R20 · 305/30R20
    CdA: 0.86, ClA: 0.95, aeroFront: 0.43,
    engine: '3.9L 트윈터보 V8', ps: 720, sound: { cyl: 8, turbo: 1 }, redline: 8200, launchRpm: 3800,
    torqueCurve: [[1000, 330], [2000, 540], [3000, 690], [4500, 755], [6000, 757], [7000, 695], [8000, 632], [8200, 600]],
    engineInertia: 0.15, engineBrake: 75,
    gears: [3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69], finalDrive: 4.44, shiftTime: 0.04,   // [공개] 듀얼클러치 7단
    driven: 'rear', lsd: { preload: 45, ramp: 0.34, viscous: 150 },
  }),
  gt2rs: mk({
    name: 'Porsche 911 GT2 RS (991.2)', short: '911 GT2 RS', cls: 'super', feel: 'circuit', year: '2017~19',
    color: 0x9a9ea4, color2: 0x15171a,
    tag: '뒷바퀴 두 개로 700마력을 받아 내는 911',
    traits: [
      ['엔진이 뒤에 · 뒤 무게 61%', '출발과 코너 탈출에서 잘 안 헛돌아요', '한계를 넘으면 뒤가 추처럼 돌아요'],
      ['750Nm 트윈터보', '2,500rpm부터 힘이 다 나와요', ''],
      ['큰 뒷날개', '빠른 코너에서 안정적이에요', '공기 저항이 커요'],
    ],
    mass: 1470, frontWeight: 0.39, wheelbase: 2.453, trackF: 1.588, trackR: 1.557, length: 4.549, width: 1.88, height: 1.297, // [공개]
    clearance: 0.105, cgHeight: 0.44, gripK: 1.05, rollFront: 0.53, izK: 0.86, brakeK: 1.6, launchCtl: true,
    wheelRadius: 0.352, tireWidth: 0.265, tireWidthR: 0.325, wheelInertia: 2.0,        // 265/35R20 · 325/30R21
    CdA: 0.80, ClA: 0.80, aeroFront: 0.38,                          // [공개] Cd 0.35
    engine: '3.8L 트윈터보 6기통 박서', ps: 700, sound: { cyl: 6, turbo: 1 }, redline: 7200, launchRpm: 3500,
    torqueCurve: [[1000, 320], [2000, 600], [2500, 750], [4500, 750], [5500, 742], [6300, 728], [7000, 702.5], [7200, 680]],
    engineInertia: 0.16, engineBrake: 72,
    gears: [3.91, 2.29, 1.58, 1.18, 0.94, 0.79, 0.67], finalDrive: 3.96, shiftTime: 0.05,   // [공개] PDK 7단
    driven: 'rear', lsd: { preload: 90, ramp: 0.45, viscous: 220 },
  }),
  // team: 이 게임에서 만든 가상 팀 [이름, 엠블럼(js/brands.js)]
  // ───────── 포뮬러: 무게·출력은 규정대로 같고(768kg · 750kW) 공력과 타이어 성향만 다르다 ─────────
  rb19: formula({
    name: 'Red Bull RB19', short: 'RB19', team: ['노바 GP', 'e_nova'], year: '2023', color: 0x16213f, color2: 0xff6a4d,
    tag: '직선도 코너도 고르게 빠른, 약점이 없는 만능형',
    traits: [
      ['다운포스와 공기저항의 균형', '직선도 코너도 상위권이에요', '특별히 1등인 구간은 적어요'],
      ['무게 768kg · 1,000마력급', '모든 구간에서 일반차와 차원이 달라요', '낮은 속도에서는 날개가 안 눌러 줘요'],
    ],
    CdA: 1.04, ClA: 4.6, gripK: 1.0,
  }),
  fw45: formula({
    name: 'Williams FW45', short: 'FW45', team: ['보레알 레이싱', 'e_boreal'], year: '2023', color: 0x1f55c4, color2: 0xb9e23a,
    tag: '날개보다 타이어로 도는 중저속 코너형',
    traits: [
      ['얇은 날개', '느린 코너와 방향 전환이 가벼워요', '아주 빠른 코너에서는 다운포스가 모자라요'],
      ['직선은 다른 포뮬러와 같음', '', '브레이크 때 다운포스 도움을 덜 받아 조금 일찍 밟아야 해요'],
    ],
    CdA: 0.70, ClA: 4.2, gripK: 1.015,
  }),
  mcl38: formula({
    name: 'McLaren MCL38', short: 'MCL38', team: ['폰볼트 모터스포츠', 'e_ponvolt'], year: '2024', color: 0x5a2b8a, color2: 0xc79bff,
    tag: '빠른 코너를 악셀 밟은 채 도는 고속 코너형',
    traits: [
      ['두꺼운 날개와 바닥', '중·고속 코너에서 가장 빨라요', ''],
      ['저속 기계 그립이 낮음', '', '헤어핀과 시케인에서 약해요'],
    ],
    CdA: 1.26, ClA: 5.5, gripK: 0.955,
  }),
  sf23: formula({
    name: 'Ferrari SF-23', short: 'SF-23', team: ['베스페로 코르세', 'e_vespero'], year: '2023', color: 0x0f5257, color2: 0xf6f1e4,
    tag: '한 랩에 모든 걸 거는 저속 코너형',
    traits: [
      ['타이어를 가장 세게 씀', '느린 코너와 연석에서 가장 빨라요', '긴 레이스에서는 타이어가 빨리 닳아요(F1 모드에서 적용 예정)'],
      ['날개에 덜 기대는 세팅', '속도가 낮아도 그립이 그대로예요', '고속 코너에서는 밀려요'],
    ],
    CdA: 1.20, ClA: 3.9, gripK: 1.045,
  }),
};

// 같은 종류끼리 성능 맞추기(38차): 실제 제원 그대로면 같은 종류에서도 직선 1km가 3~4초씩 벌어져서, 아무리 잘 몰아도 느린 차로는 이길 수 없었다.
// 접지력(grip)·출력(pow)·공기저항(cda)·최종감속(fd)에 곱하는 배율, 더하는 다운포스(cl, 40차), 최고속 제한(vmax, km/h). 서서 출발해 1km 가는 시간과 최고속이 같아지게 힘을, 서킷 랩타임이 같아지게 접지력을 구했다
// 40차: 랩타임은 '가장 빠른 라인을 한계까지 연습한 봇'(js/ace.js)이 실제로 달린 시간으로 맞춘다. 맵 101개를 다 달려 보니 빠른 서킷에서는 911(다운포스가 셈)이 아이오닉보다 6%까지, GR86이 시빅보다 3.7%까지 빨랐다. 그래서 다운포스 차이도 좁혔다(cl). 푸는 도구는 dev-40/gt40.mjs
// 42차: 드리프트로 도는 힘(dt, 타이어 힘의 몇 배를 더할지)과 드리프트 중 엔진 힘(dp)도 차마다 맞췄다. 급한 U턴 51곳·하루나산 36곳·빠른 서킷 19곳을 드리프트와 그립으로 달려 보고, 두 방법의 차이가 차마다 비슷해지게 했다. 앞바퀴 굴림과 4륜은 타이어 힘만으로는 덜 돌아서 더 크다
const TUNE = {
  ae86: { grip: 0.986 }, roadster: { grip: 0.965, pow: 1.076, cda: 1.12 }, swift: { grip: 0.882, pow: 0.913, cda: 0.965, cl: 0.6, dt: 0.92, dp: 0.5 },
  mx5: { grip: 1.0 }, gr86: { grip: 0.938, pow: 0.923, cda: 1.323 }, ek9: { grip: 0.935, pow: 1.082, cda: 1.15, cl: 0.65, dt: 0.88, dp: 0.5 },
  s15: { grip: 1.016, pow: 1.04, cda: 0.998, dt: 0.6 }, rx7: { grip: 0.991, pow: 0.882, cda: 1.267 }, gryaris: { grip: 0.974, pow: 0.965, cda: 1.023, vmax: 243, cl: 0.3, dt: 0.72, dp: 0.5 }, evox: { grip: 0.982, dt: 0.72, dp: 0.5 },
  ioniq5n: { grip: 1.039, pow: 1.046, cda: 0.868, fd: 0.86, vmax: 290, cl: 1.26, dt: 0.9, dp: 0.5 }, gt3rs: { grip: 0.971, pow: 0.935, cda: 0.842, vmax: 290, cl: -1.94, dt: 0.9, dp: 0.5 }, m4: { grip: 1.068, pow: 1.052, cda: 0.871, vmax: 290, cl: 0.8 }, gtr: { grip: 1.012, pow: 1.021, cda: 0.889, vmax: 290, cl: 0.7, dt: 0.72, dp: 0.5 },
  '720s': { grip: 1.001, dt: 0.9, dp: 0.5 }, pista: { grip: 0.966, cda: 0.945, cl: -0.3, dt: 0.9, dp: 0.5 }, gt2rs: { grip: 1.026, pow: 1.139, cda: 1.146, dt: 1.0, dp: 0.5 },
  rb19: { grip: 0.998 }, fw45: { grip: 1.014, cda: 1.449 }, mcl38: { grip: 0.977, cda: 0.817 }, sf23: { grip: 1.029, cda: 0.883 },
};
for (const [k, c] of Object.entries(CARS)) {
  const f = FEEL[c.feel], t = TUNE[k] || {};
  c.real = { mu: c.tire.mu, ClA: c.ClA, maxSteer: c.maxSteer, torqueCurve: c.torqueCurve, CdA: c.CdA, finalDrive: c.finalDrive, vmax: c.vmax, ps: c.ps };     // 실제 값(비교용, realCar가 쓴다)
  c.tire.mu *= f.grip * (t.grip ?? 1); c.ClA = c.ClA * f.aero + f.aeroAdd + (t.cl ?? 0);
  if (t.pow) { c.torqueCurve = c.torqueCurve.map(([r, q]) => [r, q * t.pow]); c.ps = Math.round(c.ps * t.pow); } c.CdA *= t.cda ?? 1; c.finalDrive *= t.fd ?? 1; if (t.vmax) c.vmax = t.vmax / 3.6;
  c.cgEff = c.cgHeight / f.grip;                                     // 접지력이 커진 만큼 쏠림도 커져서 안쪽 바퀴가 뜬다 → 쏠리는 정도는 실제 차 수준으로 유지
  c.gripUp = f.grip; c.boost = c.boost ?? f.boost; c.turn = f.turn; c.rearHold = REAR_HOLD; c.scrub = SCRUB; c.slick = c.driven === 'all' ? AWD_SLICK : 1;
  c.maxSteer = MAX_STEER[c.feel];
  c.driftTurn = t.dt ?? 0.65; c.driftPower = t.dp ?? 0.3;             // 드리프트로 도는 힘·미는 힘(42차, js/assists.js)
}
// 게임용 배율을 뺀 '실제 제원 그대로'의 차. 공개 성능과 맞는지 확인할 때만 쓴다(tests/cars-check.mjs)
export function realCar(c) {
  const { mu, ...real } = c.real; return { ...c, ...real, tire: { ...c.tire, mu }, cgEff: undefined, boost: 0, turn: 0, rearHold: 1, scrub: 1, slick: 1 };
}

// 타이어 종류
// grip: 마른 아스팔트 마찰계수 배율. peakAngle·shapeC: 타이어 성격(없으면 차 데이터 그대로)
//  - 일반: 옆면이 물러서 최대 그립 각이 크고(8°) 한계를 넘어도 완만하게 미끄러짐
//  - 스포츠·세미슬릭: 그립이 높고, 한계 근처까지 버티다 넘으면 확 놓침
// 그립이 좋을수록 제동·코너가 좋아지지만, 힘이 약한 차는 뒤를 미끄러뜨리기(드리프트) 어려워진다.
export const TIRES = {
  street: { name: '일반 도로용', grip: 1.0, peakAngle: 0.14, shapeC: 1.35 },
  sport: { name: '스포츠 (고성능 도로용)', grip: 1.15 },   // [추정]
  semi: { name: '세미슬릭 (서킷용)', grip: 1.35 },         // [추정]
};

// 차 데이터에 타이어를 끼운 결과(복사본). target을 주면 그 객체의 tire를 바꾼다(게임 중 바로 적용)
export function applyTire(car, key, target) {
  if (car.tireFixed) { if (target) Object.assign(target.tire, car.tire); return target || car; }   // 포뮬러는 전용 타이어
  const t = TIRES[key] || TIRES.semi;
  const tire = { ...car.tire, mu: car.tire.mu * t.grip };
  if (t.peakAngle) tire.peakAngle = t.peakAngle;
  if (t.shapeC) tire.shapeC = t.shapeC;
  if (target) { Object.assign(target.tire, tire); return target; }
  return { ...car, tire };
}

// 균형 맞추기: 차마다 출력과 그립에 배율을 줘서 '모든 맵 평균 랩타임'이 같아지게 한다(배율은 js/data/stats.js, 봇이 계산).
// 평균만 같아지고 특징(무게·4륜·다운포스·크기)은 그대로라서, 맵마다 유리한 차가 달라진다.
export function applyBalance(car, b) {
  if (!b) return car;
  return { ...car, torqueCurve: car.torqueCurve.map(([r, t]) => [r, t * b.power]), tire: { ...car.tire, mu: car.tire.mu * b.grip } };
}
