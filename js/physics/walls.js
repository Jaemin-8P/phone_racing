// 방호벽 충돌
// ─────────────────────────────────────────────
// 차체 네 모서리가 벽을 넘으면 밀어내고 튕겨낸다. 차체가 휘지는 않는다(설계서: 변형 없음).
//
// 벽(hitWall, 25차에 다시 만듦. 게임용이고 실제 물리는 아니다)
// - 한 번 박으면 한 번만 튕긴다. 24차까지는 모서리가 닿을 때마다 조금씩 튕겨서, 핸들을 벽 쪽으로 잡고 있으면 1초에 여러 번 '팅팅팅' 박혔다.
// - 박은 자리에 따라 차가 다르게 돈다: 앞을 박으면 앞머리가 트랙 안쪽으로, 뒤를 박으면 뒤가 안쪽으로(머리는 벽과 나란해지는 쪽으로).
// - 굽은 길의 바깥벽이면 앞길이 굽는 만큼 더 안쪽으로 돌려서, 튕기자마자 다시 벽을 향하지 않게 한다.
// - 튕긴 뒤 0.45초는 그 방향을 지켜 주고, 벽 쪽으로 꺾은 핸들은 잠깐 덜 먹는다. 그사이 또 닿으면 튕기지 않고 부드럽게 밀려난다.
// - 벽으로 가던 속도에 비례해서 앞으로 가던 속도도 잃는다. 얕게 스치면 긁히기만 한다.
// 다른 차(pushOut): 무게와 회전 관성을 그대로 쓴 충격량 계산

const E = 0.18;      // 반발 계수 [추정]
const MU = 0.45;     // 차체끼리·차체와 벽의 마찰 [추정]
const BOUNCE = 0.32; // 벽으로 가던 속도의 이만큼으로 튕겨 나온다(게임용)
const SNAG = 0.9;    // 벽으로 가던 속도 1m/s마다 벽을 따라 가던 속도를 이만큼 잃는다(게임용)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 한 스텝에서 가장 세게 부딪힌 속도 변화(m/s)를 돌려준다(소리·화면 흔들림용).
export function collideWalls(car, track, hint) {
  const p = car.p;
  const hl = p.length / 2, hw = p.width / 2;
  const cx = (car.a - car.b) / 2;                 // 차체 가운데가 무게중심에서 얼마나 앞인지
  const cos = Math.cos(car.psi), sin = Math.sin(car.psi);
  let hit = 0;
  // 닿은 점(rx, ry)에서 벽 방향(nx, ny)으로 pen만큼 파고든 것을 밀어내고 튕긴다
  const bounce = (rx, ry, nx, ny, pen, turn = 0) => { const k = hitWall(car, rx, ry, nx, ny, pen, turn); if (k > hit) { hit = k; } const c = collideWalls.c; c.on = true; c.x = car.x + rx; c.y = car.y + ry; c.nx = nx; c.ny = ny; };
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
    if (pen > 0) {                                                              // 벽 → 트랙 쪽을 향하는 방향. 앞길(0.4초쯤)이 얼마나 굽는지도 알려 준다
      const d = car.vx * s.tx + car.vy * s.ty < 0 ? -1 : 1, q = track.samples[track.ix(i + d * Math.round(clamp(car.speed * 0.40, 5, 26) / track.spacing))];
      bounce(rx, ry, -side * s.nx, -side * s.ny, pen, Math.atan2(s.tx * q.ty - s.ty * q.tx, s.tx * q.tx + s.ty * q.ty));
    }
  }
  return hit;
}

// 마지막으로 벽에 닿은 자리와 벽 방향(불꽃을 튀길 곳). 화면 쪽에서 읽고 on을 끈다
collideWalls.c = { on: false, x: 0, y: 0, nx: 0, ny: 0 };

// 벽과 한 점에서 닿음. (rx, ry): 무게중심 → 닿은 점, (nx, ny): 벽에서 트랙 쪽, ahead: 앞길이 굽는 각(rad, + 왼쪽). 돌려주는 값: 튕기며 바뀐 속도(m/s). 긁히기만 하면 0
export function hitWall(car, rx, ry, nx, ny, pen, ahead = 0) {
  car.x += nx * pen; car.y += ny * pen;
  const vn = car.vx * nx + car.vy * ny, vpn = vn + car.r * (rx * ny - ry * nx);           // 몸통·닿은 점이 벽에서 멀어지는 속도
  if (vpn >= 0) return 0;
  const w = car.wall, lever = rx * ny - ry * nx;
  if (w.t > 0 && w.nx * nx + w.ny * ny > 0.5) {                 // 방금 튕긴 벽에 또 닿음: 벽 쪽으로 가는 움직임만 없앤다
    if (vn < 0) { car.vx -= nx * vn * 1.02; car.vy -= ny * vn * 1.02; }
    if (car.r * lever < 0) car.r *= 0.6;
    return 0;
  }
  let ux = -ny, uy = nx, vt = car.vx * ux + car.vy * uy; if (vt < 0) { ux = -ux; uy = -uy; vt = -vt; }      // u: 벽을 따라 가던 쪽
  const hx = Math.cos(car.psi), hy = Math.sin(car.psi), along = hx * ux + hy * uy, ang = Math.atan2(-(hx * nx + hy * ny), along), sg = Math.sign(uy * nx - ux * ny) || 1;      // ang: 차 머리가 벽 쪽으로 돌아간 각(+), sg: 그 각이 커지는 psi 방향
  const into = Math.max(-vn, -vpn * 0.45), fromFront = rx * hx + ry * hy;
  if (into < 0.9 + 2.2 * clamp(1 - w.since / 1.5, 0, 1)) {                                            // 얕게 스침: 긁히며 조금 느려지고 벽과 나란해진다
    const k = Math.min(1, MU * into * 0.02); car.vx -= nx * vn * (vn < 0 ? 1.1 : 0) + ux * vt * k; car.vy -= ny * vn * (vn < 0 ? 1.1 : 0) + uy * vt * k;
    if (car.r * lever < 0) car.r = 0; if (ang > 0.01 && along > 0) car.r += (-sg * Math.min(0.5, ang * 4) - car.r) * 0.05;
    return 0;
  }
  const out = clamp(into * BOUNCE + 0.7, 1, 6.5), vt2 = Math.max(0, vt - into * SNAG - 0.2), vx0 = car.vx, vy0 = car.vy;
  car.vx = ux * vt2 + nx * out; car.vy = uy * vt2 + ny * out;
  const away = Math.atan2(out, Math.max(vt2, 2.5));            // 튕겨 나가는 방향(벽에서 벌어진 각)
  const bend = clamp(-sg * ahead, 0, 1.1) * 0.70;              // 앞길이 벽에서 멀어지는 쪽으로 굽은 만큼(바깥벽)
  let goal;                                                    // 차 머리가 향할 각(− 면 트랙 안쪽)
  if (Math.abs(ang) > 1.95) goal = ang;                        // 뒤로 가다 박음: 그대로
  else if (fromFront > 0) goal = ang > 1.25 ? ang - 0.65 : Math.min(Math.max(ang, -0.6), -clamp(away * 0.9, 0.05, 0.38) - bend);      // 앞: 머리가 트랙 안쪽으로. 정면이면 조금만 비켜난다
  else goal = Math.min(-0.03 - bend, ang * 0.4);               // 뒤: 뒤가 안쪽으로 밀려서 머리는 길과 나란해지는 쪽으로
  const turn = clamp(goal - ang, -1.1, 1.1) * sg;
  car.r = clamp(turn / 0.26, -3.6, 3.6);
  w.t = 0.45; w.since = 0; w.goal = car.psi + turn; w.nx = nx; w.ny = ny; w.sg = sg;
  if (into > 3.5) { car.driftLatched = false; car.exitT = 0; }     // 세게 박으면 드리프트는 끝난다
  return Math.hypot(car.vx - vx0, car.vy - vy0);
}

// 다른 차와 한 점에서의 충돌. 돌려주는 값: 속도 변화(m/s). wvx·wvy·wm: 상대 차의 속도와 무게
export function pushOut(car, rx, ry, nx, ny, pen, wvx = 0, wvy = 0, wm = Infinity) {
  car.x += nx * pen; car.y += ny * pen;                         // 파고든 만큼 밀어낸다
  const vpx = car.vx - car.r * ry - wvx, vpy = car.vy + car.r * rx - wvy, vn = vpx * nx + vpy * ny;      // 모서리의 속도
  if (vn >= 0) return 0;                                       // 이미 멀어지는 중
  const m = car.mass, I = car.Iz, vx0 = car.vx, vy0 = car.vy, rn = rx * ny - ry * nx, jn = -(1 + E) * vn / (1 / m + 1 / wm + rn * rn / I);
  let tx = vpx - vn * nx, ty = vpy - vn * ny, jt = 0; const vt = Math.hypot(tx, ty);                       // 긁히는 마찰
  if (vt > 1e-4) { tx /= vt; ty /= vt; const rt = rx * ty - ry * tx; jt = Math.min(MU * jn, vt / (1 / m + rt * rt / I)); }
  const Jx = jn * nx - jt * tx, Jy = jn * ny - jt * ty;
  car.vx += Jx / m; car.vy += Jy / m; car.r += (rx * Jy - ry * Jx) / I;
  pushOut.jx = Jx; pushOut.jy = Jy;
  return Math.hypot(car.vx - vx0, car.vy - vy0);
}

// 내 차(car)와 다른 차(c)가 겹친 곳: 한쪽 모서리가 다른 쪽 상자 안에 들어왔는지 본다. c: { x, y(차체 가운데), psi, g: { L, W } }. 돌려주는 값: [무게중심 → 닿은 점 x, y, 내가 밀려날 쪽 x, y, 겹친 깊이], 안 닿았으면 null
export function contact(car, c) {
  const p = car.p, hl = p.length / 2, hw = p.width / 2; if ((c.x - car.x) ** 2 + (c.y - car.y) ** 2 > (hl + c.g.L / 2 + 2) ** 2) return null;
  const cx = (car.a - car.b) / 2, ca = Math.cos(car.psi), sa = Math.sin(car.psi), cb = Math.cos(c.psi), sb = Math.sin(c.psi), L = c.g.L / 2, W = c.g.W / 2; let best = null;
  for (const [bx, by] of [[cx + hl, hw], [cx + hl, -hw], [cx - hl, hw], [cx - hl, -hw], [cx, hw], [cx, -hw]]) { const rx = bx * ca - by * sa, ry = bx * sa + by * ca, dx = car.x + rx - c.x, dy = car.y + ry - c.y, u = dx * cb + dy * sb, v = -dx * sb + dy * cb, pu = L - Math.abs(u), pv = W - Math.abs(v); if (pu <= 0 || pv <= 0) continue; const s = pu < pv ? [Math.sign(u) * cb, Math.sign(u) * sb, pu] : [-Math.sign(v) * sb, Math.sign(v) * cb, pv]; if (!best || s[2] > best[4]) best = [rx, ry, s[0], s[1], s[2]]; }
  if (!best) for (const [bx, by] of [[L, W], [L, -W], [-L, W], [-L, -W]]) { const qx = c.x + bx * cb - by * sb - car.x, qy = c.y + bx * sb + by * cb - car.y, u = qx * ca + qy * sa - cx, v = -qx * sa + qy * ca, pu = hl - Math.abs(u), pv = hw - Math.abs(v); if (pu <= 0 || pv <= 0) continue; const s = pu < pv ? [-Math.sign(u) * ca, -Math.sign(u) * sa, pu] : [Math.sign(v) * sa, -Math.sign(v) * ca, pv]; if (!best || s[2] > best[4]) best = [qx, qy, s[0], s[1], s[2]]; }
  return best;
}
// 겹쳤으면 내 차만 밀어내며 튕긴다(고속도로의 다른 차들). 돌려주는 값: 충격(m/s), 안 닿았으면 −1
export function hitBox(car, c, max = 0.25) { const k = contact(car, c); return k ? pushOut(car, k[0], k[1], k[2], k[3], Math.min(k[4], max), c.vx, c.vy, c.g.m) : -1; }

// 두 차가 서로 밀어낸다(멀티플레이, 30차). k: contact의 답, b: 상대 { x, y(무게중심), vx, vy, w(도는 빠르기), m, I }. 내 차는 바로 바뀌고, 상대가 바뀔 만큼은 shove.d에 적는다. 돌려주는 값: 내 차가 받은 충격(m/s)
// 겹친 만큼은 한꺼번에 밀어내지 않고 1초에 4m 빠르기로 벌린다. 상대 차가 늦게 온 소식 때문에 옮겨져서 겹쳐도 내 차가 튕겨 나가지 않게
export function shove(car, b, k) {
  const [rx, ry, nx, ny, pen] = k, m = car.mass, M = b.m, D = shove.d, d = Math.min(pen, 0.004), s = M / (m + M), qx = car.x + rx - b.x, qy = car.y + ry - b.y; car.x += nx * d * s; car.y += ny * d * s; D.x = -nx * d * (1 - s); D.y = -ny * d * (1 - s); D.vx = D.vy = D.w = 0;
  const vx = car.vx - car.r * ry - b.vx + b.w * qy, vy = car.vy + car.r * rx - b.vy - b.w * qx, vn = vx * nx + vy * ny; if (vn >= 0) return 0;      // 이미 멀어지는 중
  const rn = rx * ny - ry * nx, qn = qx * ny - qy * nx, jn = -(1 + E) * vn / (1 / m + 1 / M + rn * rn / car.Iz + qn * qn / b.I);
  let tx = vx - vn * nx, ty = vy - vn * ny, jt = 0; const vt = Math.hypot(tx, ty); if (vt > 1e-4) { tx /= vt; ty /= vt; const rt = rx * ty - ry * tx, qt = qx * ty - qy * tx; jt = Math.min(MU * jn, vt / (1 / m + 1 / M + rt * rt / car.Iz + qt * qt / b.I)); }
  const Jx = jn * nx - jt * tx, Jy = jn * ny - jt * ty; car.vx += Jx / m; car.vy += Jy / m; car.r += (rx * Jy - ry * Jx) / car.Iz; D.vx = -Jx / M; D.vy = -Jy / M; D.w = -(qx * Jy - qy * Jx) / b.I;
  return Math.hypot(Jx, Jy) / m;
}
shove.d = { x: 0, y: 0, vx: 0, vy: 0, w: 0 };
