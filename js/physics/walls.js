// 방호벽 충돌
// ─────────────────────────────────────────────
// 차체 네 모서리가 벽을 넘으면, 닿은 점에 충격량(순간적인 힘)을 줘서 튕겨낸다.
// - 차 무게(질량)와 회전 관성(Iz)을 그대로 써서, 모서리가 부딪히면 차가 그 점을 중심으로 돈다
// - 반발(e): 콘크리트 벽에 차가 부딪히면 대부분의 에너지가 찌그러짐으로 사라진다 → 튕김은 작게
// - 마찰(mu): 벽을 따라 긁히며 미끄러질 때 속도를 깎는다
// 차체가 휘지는 않는다(설계서: 변형 없음).

const E = 0.18;      // 반발 계수 [추정]
const MU = 0.45;     // 차체-콘크리트 마찰 [추정]
const BOUNCE = 0.34; // 벽으로 가던 속도의 이만큼으로 튕겨 나온다(게임용)
const SNAG = 0.85;   // 벽으로 가던 속도 1m/s마다 벽을 따라 가던 속도를 이만큼 잃는다(게임용)

// 한 스텝에서 가장 세게 부딪힌 속도 변화(m/s)를 돌려준다(소리·화면 흔들림용).
export function collideWalls(car, track, hint) {
  const p = car.p;
  const hl = p.length / 2, hw = p.width / 2;
  const cx = (car.a - car.b) / 2;                 // 차체 가운데가 무게중심에서 얼마나 앞인지
  const cos = Math.cos(car.psi), sin = Math.sin(car.psi);
  let hit = 0;
  // 닿은 점(rx, ry)에서 벽 방향(nx, ny)으로 pen만큼 파고든 것을 밀어내고 튕긴다. wvx, wvy: 벽(다른 차)이 움직이는 속도
  const bounce = (rx, ry, nx, ny, pen) => { const k = pushOut(car, rx, ry, nx, ny, pen); if (k > hit) { hit = k; } const c = collideWalls.c; c.on = true; c.x = car.x + rx; c.y = car.y + ry; c.nx = nx; c.ny = ny; };
  for (const [bx, by] of [[cx + hl, hw], [cx + hl, -hw], [cx - hl, hw], [cx - hl, -hw]]) {
    const rx = bx * cos - by * sin, ry = bx * sin + by * cos;   // 무게중심 → 모서리(지면 좌표)
    const px = car.x + rx, py = car.y + ry;
    const i = track.nearest(px, py, hint);
    const s = track.samples[i];
    const lat = (px - s.x) * s.nx + (py - s.y) * s.ny;
    const side = lat >= 0 ? 1 : -1;
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const pen = Math.abs(lat) - wall;
    if (track.open && (i === 0 || i === track.N - 1)) {        // 출발점보다 뒤, 도착점보다 앞은 막혀 있다
      const al = (px - s.x) * s.tx + (py - s.y) * s.ty;
      if (i === 0 && al < 0) bounce(rx, ry, s.tx, s.ty, -al); else if (i > 0 && al > 0) bounce(rx, ry, -s.tx, -s.ty, al);
    }
    if (pen > 0) bounce(rx, ry, -side * s.nx, -side * s.ny, pen);               // 벽 → 트랙 쪽을 향하는 방향
  }
  return hit;
}

// 마지막으로 벽에 닿은 자리와 벽 방향(불꽃을 튀길 곳). 화면 쪽에서 읽고 on을 끈다
collideWalls.c = { on: false, x: 0, y: 0, nx: 0, ny: 0 };

// 한 점에서의 충돌. 돌려주는 값: 속도 변화(m/s). wvx·wvy·wm: 부딪힌 상대가 움직이는 차일 때 그 속도와 무게(벽이면 0, 0, 무한대)
// 23차: 앞 모서리로 비스듬히 박으면 차가 돌기만 하고 몸통은 계속 벽 쪽으로 가서(미끄러지듯 스침) 박은 느낌이 없었다.
//   → 몸통도 벽에서 튕겨 나오게 하고(BOUNCE), 벽으로 가던 속도에 비례해 벽을 따라 가던 속도도 잃게 했다(SNAG). 게임용 값이고 실제 물리는 아니다.
export function pushOut(car, rx, ry, nx, ny, pen, wvx = 0, wvy = 0, wm = Infinity) {
  // 파고든 만큼 밀어낸다
  car.x += nx * pen; car.y += ny * pen;
  // 모서리의 속도
  const vpx = car.vx - car.r * ry - wvx, vpy = car.vy + car.r * rx - wvy;
  const vn = vpx * nx + vpy * ny;
  if (vn >= 0) return 0;                                    // 이미 벽에서 멀어지는 중
  const m = car.mass, I = car.Iz, vx0 = car.vx, vy0 = car.vy, into = -((vx0 - wvx) * nx + (vy0 - wvy) * ny);      // into: 몸통이 벽으로 다가가던 속도
  const rn = rx * ny - ry * nx;
  const jn = -(1 + E) * vn / (1 / m + 1 / wm + rn * rn / I);
  // 벽을 따라 긁히는 마찰
  let tx = vpx - vn * nx, ty = vpy - vn * ny;
  const vt = Math.hypot(tx, ty);
  let jt = 0;
  if (vt > 1e-4) {
    tx /= vt; ty /= vt;
    const rt = rx * ty - ry * tx;
    jt = Math.min(MU * jn, vt / (1 / m + rt * rt / I));
  }
  const Jx = jn * nx - jt * tx, Jy = jn * ny - jt * ty;
  car.vx += Jx / m; car.vy += Jy / m;
  car.r += (rx * Jy - ry * Jx) / I;
  pushOut.jx = Jx; pushOut.jy = Jy;
  if (wm === Infinity && into > 0.8) {
    // 몸통 튕김: 다가가던 속도의 일부로 벽에서 멀어진다(최대 6m/s)
    const now = car.vx * nx + car.vy * ny, out = Math.min(6, into * BOUNCE);
    if (now < out) { car.vx += nx * (out - now); car.vy += ny * (out - now); }
    // 벽을 따라 가던 속도 손실(이미 마찰로 잃은 만큼은 빼고)
    const ux = -ny, uy = nx, a0 = vx0 * ux + vy0 * uy, a1 = car.vx * ux + car.vy * uy, goal = Math.sign(a0) * Math.max(0, Math.abs(a0) - into * SNAG);
    if (Math.abs(a1) > Math.abs(goal)) { car.vx += ux * (goal - a1); car.vy += uy * (goal - a1); }
    // 차 머리는 벽과 나란해지거나 살짝 벗어나는 만큼만 돈다(핑그르르 돌지 않게). 정면으로 박으면 거의 안 돈다
    const hx = Math.cos(car.psi), hy = Math.sin(car.psi), face = Math.asin(Math.max(-1, Math.min(1, -(hx * nx + hy * ny)))), lim = 0.5 + (Math.max(0, face) + 0.14) / 0.2 * Math.max(0, Math.min(1, (1.35 - face) / 0.5));
    car.r = Math.max(-lim, Math.min(lim, car.r));
  }
  return Math.hypot(car.vx - vx0, car.vy - vy0);
}
