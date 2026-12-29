// 타이어 힘 계산
// ─────────────────────────────────────────────
// 규칙 1. 마찰원: 앞뒤(가속·제동)와 옆(코너링)이 같은 힘 예산을 나눠 쓴다.
// 규칙 2. 슬립 커브(매직 포뮬러): 살짝 미끄러질 때(rho = 1) 그립 최대, 넘으면 줄어든다.
// 규칙 3. 하중 이동은 car.js에서 Fz(누르는 힘)로 들어온다.
// 규칙 4. 힘의 방향 = 접지면이 땅 위에서 미끄러지는 방향의 반대(굴러가는 방향 + 옆으로 끌리는 방향을 합친 것).
//
// 앞뒤 미끄러짐(kappa)과 옆 미끄러짐(tanAlpha)을 각자의 '최대 그립 지점'으로 나눠
// 하나의 거리(rho)로 합친다. rho가 1을 넘으면 마찰원 바깥 = 미끄러지는 중.

// 정규화된 매직 포뮬러: rho = 1에서 1.0(최대), 그 뒤로 서서히 떨어진다.
export function slipCurve(rho, C) {
  const B = Math.tan(Math.PI / (2 * C));
  return Math.sin(C * Math.atan(B * rho));
}

// out 객체에 결과를 채워서 돌려준다(매 스텝 새 객체를 만들지 않으려고).
// slipVel: 접지면이 땅 위에서 실제로 미끄러지는 속도(m/s).
// (선택) tire.slideDrop: 빠르게 미끄러질수록 마찰이 줄어드는 효과. 시험해 보니 드리프트 중 스핀이 늘어서 지금은 끔.
// refLoad: 하중 민감도 기준(앞뒤 타이어 폭이 다르면 축마다 다르게). soft: 노면이 무른 정도(흙길은 1보다 큼):
// 흙길에서는 더 많이 미끄러져야 최대 그립이 나오고, 넘어서도 잘 안 떨어진다(흙을 밀어내며 버틴다).
export function tireForce(kappa, tanAlpha, Fz, mu, tire, out, slipVel = 0, refLoad = tire.refLoad, soft = 1) {
  if (Fz <= 0) {
    out.fx = 0; out.fy = 0; out.rho = 0; out.dk = 0; out.k0 = 0;
    return out;
  }
  const sx = kappa / (tire.peakSlip * soft);
  const sy = tanAlpha / Math.tan(tire.peakAngle * soft);
  const rho = Math.hypot(sx, sy);
  // 하중 민감도: 누르는 힘이 커질수록 마찰계수는 조금씩 떨어진다(실제 타이어 특성).
  let muEff = mu * Math.max(0.5, 1 - tire.loadSens * (Fz / refLoad - 1));
  if (tire.slideDrop && rho > 1) {
    const slideVel = slipVel * (1 - 1 / rho);
    muEff *= 1 - tire.slideDrop * Math.min(1, slideVel / (tire.slideVRef || 15));
  }
  const C = soft > 1 ? tire.shapeC + (1.2 - tire.shapeC) * Math.min(1, (soft - 1) / 0.7) : tire.shapeC;
  const F = muEff * Fz * slipCurve(rho, C);
  if (rho < 1e-9) {
    out.fx = 0; out.fy = 0;
  } else {
    // 마찰 '타원': 타이어는 보통 앞뒤(가속·제동)로 옆보다 조금 더 잘 버틴다(muLong배)
    out.fx = F * sx / rho * (tire.muLong || 1);   // + 는 앞으로 미는 힘
    out.fy = -F * sy / rho;                        // 옆 미끄러짐의 반대 방향
  }
  // 앞뒤 미끄러짐이 조금 늘 때 힘이 얼마나 느는지(바퀴 회전을 안정적으로 계산하는 데 쓴다)
  const B = Math.tan(Math.PI / (2 * C)), k = muEff * Fz * (tire.muLong || 1) / (tire.peakSlip * soft);
  out.k0 = k * C * B;      // 막 미끄러지기 시작할 때의 뻣뻣함
  if (rho < 1e-6) out.dk = out.k0;
  else {
    const fp = C * B * Math.cos(C * Math.atan(B * rho)) / (1 + B * B * rho * rho), c2 = (sx * sx) / (rho * rho);
    out.dk = Math.max(0, k * (fp * c2 + F / (muEff * Fz) / rho * (1 - c2)));
  }
  out.rho = rho;
  return out;
}
