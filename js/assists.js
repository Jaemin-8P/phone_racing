// 주행 모드(그립/드리프트)에 따른 보조장치 묶음. 게임·추천 속도 계산·시험(tests)이 같은 값을 쓴다.
export const COUNTER_GAIN = [0, 0.5, 1, 1.5, 2];   // 핸들 복원력 1~5단계

// p: 차 데이터, o: { speedSteer, counterLevel, driftAid }
export function makeAssists(drift, p, o = {}) {
  const level = o.counterLevel ?? 3;
  const race = p.cls === 'formula';
  return {
    abs: true,                                  // ABS는 항상
    absRear: 0.6, cbc: 0.8,                     // 16차: 코너에서 브레이크 밟을 때 뒤가 빠지지 않게(뒤 ABS 덜 잡기 + 코너 제동 제어)
    tcs: !drift, esc: !drift,                   // 그립 모드 = TCS + ESC(자세 제어)
    inwardGuard: true,                          // 크게 미끄러질 때 코너 안쪽 입력 완화(두 모드 공통, 키보드 스핀 방지)
    driftAssist: drift, driftAid: drift ? o.driftAid ?? 0 : 0,      // 드리프트 모드. 보정(40차)은 설정에서 0~0.2(기본 0): 도는 힘 가운데 보정이 차지하는 몫
    driftStart: drift, escPreLatch: true,       // 시작 잠금: 사이드(또는 악셀 뗐다 밟기)로 걸기 전엔 TCS·ESC가 켜진 것처럼 안 돎
    // 드리프트가 걸린 동안의 세팅: 타이어는 그립 모드와 똑같다(39차까지는 일부러 미끄럽게 해 두고 보정으로 메웠다). 헛도는 뒷바퀴의 접지력을 10% 올려도 봤는데(41차), 안쪽 힘은 5% 늘지만 헛돌리는 데 엔진 힘을 더 써서 속도가 더 떨어져 안 넣었다. LSD 조금 더 잠금, 4륜차는 힘을 뒤로 더 보냄
    lsdLock: drift ? 1.5 : 1, maxSteer: drift ? (race ? 0.75 : 1.0) : undefined,
    // 드리프트 각도(22차): 핸들을 꺾은 만큼 차 머리가 더 돌아간다. 절반이면 driftBase, 끝까지면 driftMax(rad, 41차에 65→58°: 65°면 앞바퀴를 그만큼 되꺾을 수 없고 엔진 힘도 모자라서 속도가 뚝 떨어졌다). 사이드를 당기면 더.
    driftCtl: drift, driftBase: (p.driftBase ?? (p.driven === 'front' ? 32 : 35)) / 57.3, driftMax: (p.driftMax ?? (p.driven === 'front' ? 52 : 58)) / 57.3,      // 앞바퀴 굴림은 뒤가 밀어 주지 못해서, 많이 꺾일수록 바깥으로 흐른다
    spinAngle: 0.4, hbAngle: drift ? 9 : 0.7,   // 스핀 방지가 시작되는 차체 각도(드리프트 중에는 쉼), 사이드가 저절로 풀리기 시작하는 각도
    rearSplit: drift && p.driven === 'all' ? 0.95 : undefined,
    speedSteer: o.speedSteer ?? true,
    autoCounter: level > 1, counterGain: COUNTER_GAIN[level - 1],
  };
}
