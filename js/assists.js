// 주행 모드(그립/드리프트)에 따른 보조장치 묶음. 게임·추천 속도 계산·시험(tests)이 같은 값을 쓴다.
export const COUNTER_GAIN = [0, 0.5, 1, 1.5, 2];   // 핸들 복원력 1~5단계

// p: 차 데이터, o: { speedSteer, counterLevel, tires }
export function makeAssists(drift, p, o = {}) {
  const level = o.counterLevel ?? 3;
  const race = p.cls === 'formula';
  return {
    abs: true,                                  // ABS는 항상
    absRear: 0.6, cbc: 0.8,                     // 16차: 코너에서 브레이크 밟을 때 뒤가 빠지지 않게(뒤 ABS 덜 잡기 + 코너 제동 제어)
    tcs: !drift, esc: !drift,                   // 그립 모드 = TCS + ESC(자세 제어)
    inwardGuard: true,                          // 크게 미끄러질 때 코너 안쪽 입력 완화(두 모드 공통, 키보드 스핀 방지)
    driftAssist: drift, driftPush: drift ? p.driftPush ?? 4 : 0, // 드리프트 모드 = 스핀 방지 + 추진(힘이 약한 차일수록 더 밀어 줌, 최대 0.4G)
    driftHold: drift ? 1.0 : 0,                 // 17차: 드리프트 중 코너 쪽 핸들을 잡고 있으면 시작 속도+약 4km/h 이상 안 빨라짐(원이 안 커짐)
    driftStart: drift, escPreLatch: true,       // 시작 잠금: 사이드(또는 악셀 뗐다 밟기)로 걸기 전엔 TCS·ESC가 켜진 것처럼 안 돎
    // 드리프트가 걸린 동안의 세팅(21차): 접지력을 올린 만큼 드리프트 때는 다시 낮춰서 18차의 미끄러지는 느낌을 지키고(앞 > 뒤),
    // 대신 회전 보조로 코너 안쪽으로 더 휘게 한다. LSD 조금 더 잠금, 4륜차는 힘을 뒤로 더 보냄
    frontGrip: drift ? 1.0 / (p.gripUp ?? 1) : 1, rearGrip: drift ? (p.driftRear?.[o.tires] ?? 0.96) / (p.gripUp ?? 1) : 1,
    driftTurn: drift ? p.driftTurn ?? 8 : 0, lsdLock: drift ? 1.5 : 1, maxSteer: drift ? (race ? 0.75 : 1.0) : undefined,
    // 드리프트 각도(22차): 핸들을 꺾은 만큼 차 머리가 더 돌아간다. 절반이면 driftBase, 끝까지면 driftMax(rad). 사이드를 당기면 더.
    driftCtl: drift, driftBase: (p.driftBase ?? 35) / 57.3, driftMax: (p.driftMax ?? 65) / 57.3,
    spinAngle: 0.4, hbAngle: drift ? 9 : 0.7,   // 스핀 방지가 시작되는 차체 각도(드리프트 중에는 쉼), 사이드가 저절로 풀리기 시작하는 각도
    rearSplit: drift ? p.driftSplit : undefined,
    driftAngle: p.driftAngle,
    speedSteer: o.speedSteer ?? true,
    autoCounter: level > 1, counterGain: COUNTER_GAIN[level - 1],
  };
}
