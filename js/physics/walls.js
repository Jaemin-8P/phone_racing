// 방호벽 충돌
// ─────────────────────────────────────────────
// 차체 네 모서리가 벽을 넘으면, 닿은 점에 충격량(순간적인 힘)을 줘서 튕겨낸다.
// - 차 무게(질량)와 회전 관성(Iz)을 그대로 써서, 모서리가 부딪히면 차가 그 점을 중심으로 돈다
// - 반발(e): 콘크리트 벽에 차가 부딪히면 대부분의 에너지가 찌그러짐으로 사라진다 → 튕김은 작게
// - 마찰(mu): 벽을 따라 긁히며 미끄러질 때 속도를 깎는다
// 차체가 휘지는 않는다(설계서: 변형 없음).

const E = 0.18;      // 반발 계수 [추정]
const MU = 0.45;     // 차체-콘크리트 마찰 [추정]

// 한 스텝에서 가장 세게 부딪힌 속도 변화(m/s)를 돌려준다(소리·화면 흔들림용).
export function collideWalls(car, track, hint) {
  const p = car.p;
  const hl = p.length / 2, hw = p.width / 2;
  const cx = (car.a - car.b) / 2;                 // 차체 가운데가 무게중심에서 얼마나 앞인지
  const cos = Math.cos(car.psi), sin = Math.sin(car.psi);
  let hit = 0;
  for (const [bx, by] of [[cx + hl, hw], [cx + hl, -hw], [cx - hl, hw], [cx - hl, -hw]]) {
    const rx = bx * cos - by * sin, ry = bx * sin + by * cos;   // 무게중심 → 모서리(지면 좌표)
    const px = car.x + rx, py = car.y + ry;
    const i = track.nearest(px, py, hint);
    const s = track.samples[i];
    const lat = (px - s.x) * s.nx + (py - s.y) * s.ny;
    const side = lat >= 0 ? 1 : -1;
    const wall = side > 0 ? track.wallL[i] : track.wallR[i];
    const pen = Math.abs(lat) - wall;
    if (pen <= 0) continue;
    const nx = -side * s.nx, ny = -side * s.ny;               // 벽 → 트랙 쪽을 향하는 방향
    // 파고든 만큼 밀어낸다
    car.x += nx * pen; car.y += ny * pen;
    // 모서리의 속도
    const vpx = car.vx - car.r * ry, vpy = car.vy + car.r * rx;
    const vn = vpx * nx + vpy * ny;
    if (vn >= 0) continue;                                    // 이미 벽에서 멀어지는 중
    const m = car.mass, I = car.Iz;
    const rn = rx * ny - ry * nx;
    const jn = -(1 + E) * vn / (1 / m + rn * rn / I);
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
    hit = Math.max(hit, Math.hypot(Jx, Jy) / m);
  }
  return hit;
}
