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
export function tireForce(kappa, tanAlpha, Fz, mu, tire, out, slipVel = 0) {
  if (Fz <= 0) {
    out.fx = 0; out.fy = 0; out.rho = 0;
    return out;
  }
  const sx = kappa / tire.peakSlip;
  const sy = tanAlpha / Math.tan(tire.peakAngle);
  const rho = Math.hypot(sx, sy);
  // 하중 민감도: 누르는 힘이 커질수록 마찰계수는 조금씩 떨어진다(실제 타이어 특성).
  let muEff = mu * Math.max(0.5, 1 - tire.loadSens * (Fz / tire.refLoad - 1));
  if (tire.slideDrop && rho > 1) {
    const slideVel = slipVel * (1 - 1 / rho);
    muEff *= 1 - tire.slideDrop * Math.min(1, slideVel / (tire.slideVRef || 15));
  }
  const F = muEff * Fz * slipCurve(rho, tire.shapeC);
  if (rho < 1e-9) {
    out.fx = 0; out.fy = 0;
  } else {
    // 마찰 '타원': 타이어는 보통 앞뒤(가속·제동)로 옆보다 조금 더 잘 버틴다(muLong배)
    out.fx = F * sx / rho * (tire.muLong || 1);   // + 는 앞으로 미는 힘
    out.fy = -F * sy / rho;                        // 옆 미끄러짐의 반대 방향
  }
  out.rho = rho;
  return out;
}
