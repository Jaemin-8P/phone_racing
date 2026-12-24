// 키보드 → 핸들·페달 값. 누르고 있으면 부드럽게 커지는 아날로그 값으로 바꾼다.
// 핸들은 평소에 최대 각도의 절반까지만 꺾이고, Shift를 같이 누르면 최대치까지 꺾인다(21차).
// 짧게 톡 치면 조금만, 계속 누르면 점점 빨리 꺾인다 → 직선에서 살짝 고칠 때와 코너에서 확 꺾을 때를 키 하나로 나눠 쓸 수 있다.
// 게임과 자동 시험이 같은 코드를 쓴다.
export const KEY_STEER = 0.5;                                   // 기본 핸들 세기(최대치의 절반)

const approach = (v, t, rate, dt) => { const d = t - v, s = rate * dt; return Math.abs(d) <= s ? t : v + Math.sign(d) * s; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// kb: { throttle, brake, steer, handbrake, held, dir } (이 값을 바꿔 준다), k: { up, down, left, right, space, shift }, speed: m/s
// sliding: 드리프트가 걸려 있는 중이면 true (각도를 바로바로 조절하게 핸들이 빨리 따라온다)
export function keyboardStep(kb, k, dt, speed, sliding = false) {
  kb.throttle = approach(kb.throttle, k.up ? 1 : 0, k.up ? 6 : 8, dt);      // 끝까지 약 0.17초
  kb.brake = approach(kb.brake, k.down ? 1 : 0, k.down ? 5 : 8, dt);        // 끝까지 약 0.2초
  const dir = (k.right ? 1 : 0) - (k.left ? 1 : 0);
  kb.held = dir !== 0 && dir === kb.dir ? (kb.held || 0) + dt : 0;            // 같은 쪽을 누르고 있던 시간
  kb.dir = dir;
  // 시속 35km 아래(유턴·막다른 곳)에서는 원래 앞바퀴를 크게 꺾어야 돌아서 기본값도 조금 더 꺾는다
  const half = KEY_STEER + 0.12 * clamp((10 - speed) / 6, 0, 1);
  const target = dir * (k.shift ? 1 : half);
  const wrongSide = dir !== 0 && kb.steer * dir < 0;                          // 반대로 꺾는 중(카운터): 가운데까지는 빠르게
  const back = Math.abs(target) < Math.abs(kb.steer);                         // 놓거나 Shift를 뗄 때도 빠르게 돌아온다
  const ease = sliding ? 2.2 : clamp(0.45 + kb.held / 0.16, 0.45, 1.6);       // 처음엔 천천히, 0.18초쯤부터 빠르게. 드리프트 중에는 처음부터 빠르게(22차)
  const rateIn = (k.shift ? 5 : 3) / (1 + speed / 50) * ease;                 // 빠를수록 천천히 꺾는다
  kb.steer = approach(kb.steer, target, wrongSide || back ? 6 : rateIn, dt);
  kb.handbrake = k.space ? 1 : 0;
  return kb;
}
