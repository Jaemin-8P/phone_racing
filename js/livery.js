// 차 몸에 그리는 그림: 줄무늬·번호·글자(25차 뒤 26차에 추가). 차마다 캔버스 한 장에 옆·위·앞·뒤를 펼쳐 그리고, 셰이더가 그 방향에서 비추듯 입힌다.
// 무늬와 이름은 전부 이 게임에서 지어낸 것이다(실제 팀의 도색이나 회사 로고가 아니다).
// 펼친 자리(K = 1m의 점 수): 오른쪽 옆 1.1m → 왼쪽 옆 1.1m → 위 2.0m → 맨 아래 줄에 앞 1.5m · 뒤 1.5m · 날개
import * as THREE from 'three';

const S = 2048, SH = 1.1, Y1 = 1.16, TW = 2.0;               // 옆 그림 높이, 옆 그림 윗선의 높이(m), 위 그림 폭
const F1 = '"Arial Black", Pretendard, "Noto Sans KR", "Malgun Gothic", sans-serif', F2 = 'Pretendard, "Noto Sans KR", "Malgun Gothic", Arial, sans-serif';
const hex = (c) => `#${new THREE.Color(c).getHexString()}`;

// 그리는 도구. s = 앞범퍼 끝에서 뒤로 간 거리(m), y = 높이, z = 오른쪽 +
class Pen {
  constructor(g, L, K) { this.g = g; this.L = L; this.K = K; }
  px(s) { return (s + 0.03) * this.K; }
  // 옆: 오른쪽·왼쪽에 같은 모양(글자는 양쪽 다 바로 읽히게 따로 그린다)
  sides(fn) { for (const r of [1, -1]) { this.r = r; this.y0 = r > 0 ? 0 : SH * this.K; const g = this.g; g.save(); g.beginPath(); g.rect(0, this.y0, S, SH * this.K); g.clip(); fn(this, r); g.restore(); } }
  P(s, y) { const { K, L } = this; return [this.r > 0 ? (L + 0.03 - s) * K : this.px(s), this.y0 + (Y1 - y) * K]; }
  poly(pts, c) { const g = this.g; g.beginPath(); pts.forEach(([s, y], i) => { const q = this.P(s, y); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fillStyle = c; g.fill(); }
  // 부드러운 곡선 띠: 위아래 선을 점들로
  band(up, dn, c) { const g = this.g, Q = (l) => l.map(([s, y]) => this.P(s, y)); g.beginPath(); const a = Q(up), b = Q(dn).reverse(); spline(g, a, true); spline(g, b, false); g.closePath(); g.fillStyle = c; g.fill(); }
  disc(s, y, r, c, line, lw = 0.02) { const g = this.g, q = this.P(s, y); g.beginPath(); g.arc(q[0], q[1], r * this.K, 0, 7); if (c) { g.fillStyle = c; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = lw * this.K; g.stroke(); } }
  text(t, s, y, h, c, { font = F1, w = 900, align = 'center', skew = 0, line = null, lw = 0.012, max } = {}) {
    const g = this.g, q = this.P(s, y), a = align === 'center' ? align : (align === 'front') === (this.r > 0) ? 'right' : 'left'; g.save(); g.translate(q[0], q[1]); g.transform(1, 0, skew * -this.r, 1, 0, 0); g.font = `${w} ${h * this.K * 1.32}px ${font}`; g.textAlign = a; g.textBaseline = 'middle'; if (line) { g.strokeStyle = line; g.lineJoin = 'round'; g.lineWidth = lw * 2 * this.K; g.strokeText(t, 0, 0, max ? max * this.K : undefined); } g.fillStyle = c; g.fillText(t, 0, 0, max ? max * this.K : undefined); g.restore();
  }
  // 위: 앞이 왼쪽. poly는 [s, z], 좌우 대칭이면 sym
  T(s, z) { return [this.px(s), 2 * SH * this.K + (TW / 2 - z) * this.K]; }
  top(pts, c, sym = true) { const g = this.g; for (const k of sym ? [1, -1] : [1]) { g.beginPath(); pts.forEach(([s, z], i) => { const q = this.T(s, z * k); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fillStyle = c; g.fill(); } }
  // 위 글자: 뒤따라오는 카메라에서 바로 읽힌다(front면 앞에서 볼 때)
  topText(t, s, z, h, c, { font = F1, w = 900, front = false, line = null, lw = 0.012, max } = {}) { const g = this.g, q = this.T(s, z); g.save(); g.translate(...q); g.rotate(front ? Math.PI / 2 : -Math.PI / 2); g.font = `${w} ${h * this.K * 1.32}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (line) { g.strokeStyle = line; g.lineJoin = 'round'; g.lineWidth = lw * 2 * this.K; g.strokeText(t, 0, 0, max ? max * this.K : undefined); } g.fillStyle = c; g.fillText(t, 0, 0, max ? max * this.K : undefined); g.restore(); }
  topDisc(s, z, r, c, line, lw = 0.02) { const g = this.g, q = this.T(s, z); g.beginPath(); g.arc(q[0], q[1], r * this.K, 0, 7); if (c) { g.fillStyle = c; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = lw * this.K; g.stroke(); } }
  // 앞·뒤: [z(보는 사람 기준 오른쪽 +), y]. y0는 그 칸의 윗선 높이
  end(rear, fn) { const { g, K } = this, x0 = rear ? 1.5 * K : 0, y0 = (2 * SH + TW) * K; g.save(); g.beginPath(); g.rect(x0, y0, 1.5 * K, S - y0); g.clip(); fn({ g, K, at: (z, y) => [x0 + (0.75 + z) * K, y0 + ((rear ? this.yr : this.yf) - y) * K], text: (t, z, y, h, c, o = {}) => { const q = [x0 + (0.75 + z) * K, y0 + ((rear ? this.yr : this.yf) - y) * K]; g.font = `${o.w || 900} ${h * K * 1.32}px ${o.font || F1}`; g.textAlign = o.align || 'center'; g.textBaseline = 'middle'; if (o.line) { g.strokeStyle = o.line; g.lineJoin = 'round'; g.lineWidth = 0.02 * K; g.strokeText(t, ...q); } g.fillStyle = c; g.fillText(t, ...q, o.max ? o.max * K : undefined); }, rect: (z, y, w, h, c) => { const q = [x0 + (0.75 + z - w / 2) * K, y0 + ((rear ? this.yr : this.yf) - y - h / 2) * K]; g.fillStyle = c; g.fillRect(q[0], q[1], w * K, h * K); } }); g.restore(); }
  wing(bg, t, c, { font = F1 } = {}) { const { g, K } = this, x0 = 3 * K, y0 = (2 * SH + TW) * K, w = S - x0, h = S - y0; g.fillStyle = bg; g.fillRect(x0, y0, w, h); if (t) { g.save(); g.translate(x0 + w / 2, y0 + h / 2); let f = h * 0.86; g.font = `900 ${f}px ${font}`; const m = g.measureText(t).width; if (m > w * 0.86) { f *= w * 0.86 / m; g.font = `900 ${f}px ${font}`; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(t, 0, f * 0.04); g.restore(); } }
}
function spline(g, p, move) { p.forEach((q, i) => { if (!i) { move ? g.moveTo(...q) : g.lineTo(...q); return; } const a = p[Math.max(0, i - 2)], b = p[i - 1], d = p[Math.min(p.length - 1, i + 1)]; g.bezierCurveTo(b[0] + (q[0] - a[0]) / 6, b[1] + (q[1] - a[1]) / 6, q[0] - (d[0] - b[0]) / 6, q[1] - (d[1] - b[1]) / 6, q[0], q[1]); }); }

const W = '#f4f5f3', K0 = '#111316';
// 후원사 이름도 전부 지어낸 것(서킷 광고판과 같은 이름들)
const CARS = {
  // 흰 바탕: 앞바퀴 뒤에서 뒤로 갈수록 솟는 남색 물결과 주황 줄, 문에 번호판
  gt3rs(p) {
    const N = '#14285a', O = '#f0641e', C = '#19a7c9';
    p.sides((q) => {
      q.band([[0.2, 0.30], [1.3, 0.36], [2.4, 0.52], [3.3, 0.78], [4.7, 1.12]], [[0.2, 0.0], [4.7, 0.0]], N); q.band([[0.2, 0.35], [1.3, 0.41], [2.4, 0.575], [3.3, 0.845], [4.4, 1.18]], [[0.2, 0.31], [1.3, 0.37], [2.4, 0.525], [3.3, 0.785], [4.6, 1.12]], O); q.band([[0.6, 0.41], [1.4, 0.455], [2.4, 0.625], [3.2, 0.865], [3.9, 1.12]], [[0.6, 0.395], [1.4, 0.435], [2.4, 0.605], [3.2, 0.845], [3.95, 1.12]], C);
      q.disc(2.14, 0.585, 0.215, W, K0, 0.018); q.text('9', 2.14, 0.575, 0.235, K0); q.text('NOVA OIL', 3.44, 0.40, 0.085, W, { skew: 0.18 }); q.text('APEX', 0.40, 0.43, 0.055, N, { skew: 0.15 }); q.text('POLAR AIR', 2.15, 0.275, 0.052, W, { skew: 0.15 }); q.text('TORQ', 4.22, 0.62, 0.07, W, { skew: 0.18 }); q.text('폰레이서', 1.03, 0.83, 0.045, N, { font: F2 });
    });
    p.top([[-0.1, 0.0], [-0.1, 0.13], [1.5, 0.20], [1.5, 0.0]], N); p.top([[-0.1, 0.15], [-0.1, 0.20], [1.5, 0.275], [1.5, 0.225]], O); p.top([[2.8, 0.0], [2.8, 0.20], [4.7, 0.30], [4.7, 0.0]], N); p.top([[2.8, 0.225], [2.8, 0.275], [4.7, 0.385], [4.7, 0.325]], O);
    p.topDisc(0.78, 0, 0.19, W, K0, 0.016); p.topText('9', 0.78, 0, 0.20, K0, { front: true }); p.topText('NOVA OIL', 4.30, 0, 0.085, W);
    p.end(false, (q) => { q.rect(0, 0.45, 0.26, 0.4, N); q.rect(0.165, 0.45, 0.05, 0.4, O); q.rect(-0.165, 0.45, 0.05, 0.4, O); }); p.end(true, (q) => { q.text('PR·RS', -0.395, 0.475, 0.044, K0); q.text('폰레이서', 0.395, 0.475, 0.036, K0, { font: F2 }); }); p.wing(N, 'APEX TYRES', W);
  },
  // 주황 바탕: 검은 파편이 뒤에서 앞으로 흩어지고 하늘색 테두리
  '720s'(p) {
    const D = '#15181d', C = '#2fd0e6', G = '#3a4048';
    p.sides((q) => {
      q.poly([[4.8, 1.2], [3.55, 1.2], [3.05, 0.74], [3.42, 0.60], [2.72, 0.46], [3.12, 0.34], [1.55, 0.20], [1.55, 0], [4.8, 0]], D); q.poly([[3.55, 1.2], [3.48, 1.2], [2.94, 0.745], [3.05, 0.74]], C); q.poly([[3.42, 0.60], [2.72, 0.46], [2.58, 0.475], [3.30, 0.625]], C); q.poly([[3.12, 0.34], [1.55, 0.20], [1.40, 0.215], [2.98, 0.365]], C);
      q.poly([[2.62, 0.68], [2.30, 0.50], [2.46, 0.47]], D); q.poly([[2.18, 0.44], [1.86, 0.33], [2.06, 0.31]], D); q.poly([[1.02, 0.86], [0.55, 0.62], [0.78, 0.60]], D); q.poly([[0.50, 0.50], [0.18, 0.36], [0.42, 0.34]], G); q.poly([[4.4, 0.62], [3.9, 0.40], [4.3, 0.36]], G);
      q.text('27', 1.98, 0.595, 0.25, W, { skew: 0.2, line: D, lw: 0.018 }); q.text('VOLTA', 3.92, 0.50, 0.12, W, { skew: 0.2 }); q.text('KUMO TELECOM', 2.55, 0.215, 0.050, W, { skew: 0.15 }); q.text('ZENITH', 0.36, 0.425, 0.048, D, { skew: 0.2 });
    });
    p.top([[0.05, 0.0], [1.22, 0.0], [1.22, 0.10], [0.42, 0.30], [0.62, 0.16]], D); p.top([[0.62, 0.16], [0.42, 0.30], [0.52, 0.335], [0.82, 0.17]], C); p.top([[3.05, 1.0], [2.9, 0.62], [3.6, 0.44], [3.2, 0.30], [4.7, 0.10], [4.7, 1.0]], D); p.top([[3.2, 0.30], [3.6, 0.44], [3.5, 0.475], [2.98, 0.30]], C);
    p.topText('27', 0.84, 0, 0.15, W, { front: true }); p.end(false, (q) => { q.text('VOLTA', 0, 0.40, 0.06, D); }); p.end(true, (q) => { q.text('PR·72', 0, 0.80, 0.04, W); }); p.wing(D, 'VOLTA', C);
  },
  // 초록 바탕: 빗금 세 줄이 문을 가로지르고, 아래는 검정
  m4(p) {
    const D = '#101512', Y = '#e6e34a', G2 = '#1c4a2c';
    p.sides((q) => {
      q.poly([[0, 0.0], [0, 0.30], [5, 0.44], [5, 0]], D); q.poly([[0, 0.30], [5, 0.44], [5, 0.475], [0, 0.325]], Y); for (const [a, w, c] of [[2.95, 0.34, D], [3.40, 0.16, Y], [3.66, 0.30, G2], [4.06, 0.10, Y]]) q.poly([[a, 1.2], [a + w, 1.2], [a + w - 0.62, 0.36], [a - 0.62, 0.36]], c);
      q.poly([[1.44, 0.90], [2.30, 0.90], [2.12, 0.50], [1.26, 0.50]], W); q.text('44', 1.80, 0.695, 0.235, D, { skew: 0.2 }); q.text('ZENITH', 3.62, 0.245, 0.085, W, { skew: 0.15 }); q.text('NOVA OIL', 1.72, 0.235, 0.075, W, { skew: 0.15 }); q.text('APEX', 0.36, 0.52, 0.06, W, { skew: 0.15 }); q.text('POLAR AIR', 4.36, 0.62, 0.05, W, { skew: 0.15 });
    });
    p.top([[-0.1, 0.10], [-0.1, 0.36], [1.6, 0.50], [1.6, 0.24]], D); p.top([[-0.1, 0.38], [-0.1, 0.42], [1.6, 0.565], [1.6, 0.52]], Y); p.top([[3.8, 0.18], [3.8, 0.44], [5, 0.52], [5, 0.26]], D); p.top([[3.8, 0.46], [3.8, 0.50], [5, 0.59], [5, 0.54]], Y); p.topText('44', 0.86, 0, 0.27, W, { front: true, max: 0.40 });
    p.end(true, (q) => { q.text('PR·4', 0.53, 0.60, 0.050, W); q.text('ZENITH', -0.53, 0.60, 0.044, W); }); p.wing(D, 'ZENITH', Y);
  },
  // 포뮬러: 옆구리(사이드포드)와 엔진 덮개, 코에 번호와 이름
  rb19(p) { formula(p, { base: '#1b2440', a: '#f2b51d', b: '#7fd6e8', dark: '#0d1326', no: '19', main: 'NOVA', sub: 'APEX TYRES', wing: 'NOVA OIL', kind: 'arrow' }); },
  fw45(p) { formula(p, { base: '#2a5fd0', a: '#e9eef6', b: '#ff5a36', dark: '#0f1b33', no: '45', main: 'POLAR AIR', sub: 'KUMO', wing: 'POLAR AIR', kind: 'wave' }); },
  mcl38(p) { formula(p, { base: '#f07d1a', a: '#1c1f24', b: '#35c9c2', dark: '#1c1f24', no: '38', main: 'VOLTA', sub: 'TORQ', wing: 'VOLTA', kind: 'shard' }); },
  sf23(p) { formula(p, { base: '#c3121b', a: '#f6f1e4', b: '#1a1a1c', dark: '#1a1a1c', no: '23', main: 'ZENITH', sub: 'NOVA OIL', wing: 'ZENITH', kind: 'stripe' }); },
};
function formula(p, o) {
  const { a, b, dark } = o, ink = o.kind === 'shard' ? W : o.base;
  p.sides((q) => {
    if (o.kind === 'arrow') { q.poly([[2.2, 0.0], [5.6, 0.0], [5.6, 0.34], [3.9, 0.30], [2.2, 0.20]], dark); for (let k = 0; k < 4; k++) q.poly([[2.62 + k * 0.30, 0.62], [2.76 + k * 0.30, 0.62], [3.02 + k * 0.30, 0.42], [2.76 + k * 0.30, 0.22], [2.62 + k * 0.30, 0.22], [2.88 + k * 0.30, 0.42]], k % 2 ? b : a); q.band([[0.1, 0.34], [1.2, 0.56], [2.0, 0.62]], [[0.1, 0.28], [1.2, 0.47], [2.0, 0.50]], a); }
    if (o.kind === 'wave') { q.band([[0.1, 0.22], [1.2, 0.36], [2.2, 0.32], [3.1, 0.46], [4.2, 0.40], [5.6, 0.62]], [[0.1, 0], [5.6, 0]], dark); q.band([[0.1, 0.27], [1.2, 0.42], [2.2, 0.38], [3.1, 0.53], [4.2, 0.47], [5.6, 0.70]], [[0.1, 0.23], [1.2, 0.37], [2.2, 0.33], [3.1, 0.47], [4.2, 0.41], [5.6, 0.63]], a); q.band([[1.0, 0.62], [2.6, 0.80], [3.6, 0.86]], [[1.0, 0.59], [2.6, 0.755], [3.6, 0.80]], b); }
    if (o.kind === 'shard') { q.poly([[5.6, 1.2], [3.7, 1.2], [3.25, 0.62], [3.55, 0.54], [3.0, 0.40], [3.3, 0.30], [2.2, 0.16], [2.2, 0], [5.6, 0]], a); q.poly([[3.7, 1.2], [3.62, 1.2], [3.12, 0.63], [3.25, 0.62]], b); q.poly([[3.55, 0.54], [3.0, 0.40], [2.88, 0.415], [3.42, 0.565]], b); q.poly([[1.6, 0.60], [1.0, 0.46], [1.35, 0.42]], a); }
    if (o.kind === 'stripe') { q.poly([[0, 0], [5.6, 0], [5.6, 0.24], [0, 0.20]], dark); q.band([[0.1, 0.40], [1.4, 0.60], [2.4, 0.56], [3.4, 0.46], [5.6, 0.40]], [[0.1, 0.345], [1.4, 0.535], [2.4, 0.495], [3.4, 0.395], [5.6, 0.33]], a); q.band([[0.1, 0.33], [1.4, 0.515], [2.4, 0.475], [3.4, 0.375], [5.6, 0.31]], [[0.1, 0.315], [1.4, 0.50], [2.4, 0.458], [3.4, 0.358], [5.6, 0.295]], a); }
    q.text(o.main, 3.02, o.kind === 'arrow' ? 0.42 : 0.40, o.main.length > 6 ? 0.092 : 0.125, W, { skew: 0.15, line: o.kind === 'arrow' ? dark : null, lw: 0.012 }); q.text(o.no, 3.42, 0.715, 0.145, o.kind === 'stripe' || o.kind === 'arrow' ? a : W, { skew: 0.15 }); q.text(o.sub, 1.62, 0.36, 0.055, W, { skew: 0.15 });
  });
  const c = a; p.top([[0.15, 0.0], [0.15, 0.05], [1.95, 0.11], [1.95, 0.0]], c); p.top([[0.15, 0.062], [0.15, 0.075], [1.95, 0.16], [1.95, 0.135]], b); p.topText(o.no, 0.92, 0, 0.11, o.kind === 'shard' ? W : ink, { front: true, max: 0.17 }); p.topText(o.sub, 1.50, 0, 0.05, o.kind === 'shard' ? W : ink, { front: true, max: 0.19 }); for (const z of [0.50, -0.50]) { p.topText(o.main, 2.98, z, 0.105, W, { max: 0.40 }); p.topText(o.sub, 2.80, z, 0.042, W, { max: 0.34 }); } p.top([[3.55, 0.30], [3.62, 0.30], [4.35, 0.06], [4.25, 0.06]], a); p.top([[3.68, 0.30], [3.72, 0.30], [4.45, 0.06], [4.40, 0.06]], b);
  p.wing(o.kind === 'stripe' ? dark : dark, o.wing, W);
}
// 나머지 차: 도장은 그대로, 뒤에 작은 모델 이름만
const BADGE = { ae86: ['PR·86', 0.52, '폰레이서'], mx5: ['PR·5', 0.30, '폰레이서'], s15: ['PR·15', 0.52, '폰레이서'], gryaris: ['PR·Y4', 0.25, '폰레이서'], evox: ['PR·X', 0.31, '폰레이서'], ioniq5n: ['PR·5e', 0.52, '폰레이서'] };
// 앞·뒤 칸의 윗선 높이(m): 칸 높이가 0.3m 남짓이라 글자가 들어갈 자리에 맞춘다
const YF = { gt3rs: 0.66, '720s': 0.56 }, YR = { gt3rs: 0.74, '720s': 0.94, m4: 0.86, ae86: 0.98, mx5: 0.78, s15: 0.96, gryaris: 0.86, evox: 1.04, ioniq5n: 0.80 };
const YB = { ae86: 0.80, mx5: 0.605, s15: 0.835, gryaris: 0.702, evox: 0.950, ioniq5n: 0.655 };
// 날개(뒷날개만 따로 칸을 쓴다): [s 앞끝, s 뒤끝, 이 높이부터, 반폭]
const WING = { gt3rs: [4.14, 4.66, 1.20, 0.88], rb19: [4.90, 5.50, 0.79, 0.48], fw45: [4.90, 5.50, 0.79, 0.48], mcl38: [4.90, 5.50, 0.79, 0.48], sf23: [4.90, 5.50, 0.79, 0.48] };

export function liveryOf(key, p, B, base) {
  const L = p.length, K = Math.min(S / (L + 0.06), S / (2 * SH + TW + 0.28)), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = hex(base); g.fillRect(0, 0, S, S);
  const pen = new Pen(g, L, K); pen.yf = YF[key] ?? 0.7; pen.yr = YR[key] ?? 0.9;
  if (CARS[key]) CARS[key](pen); else if (BADGE[key]) { const [t, z, n] = BADGE[key], l = new THREE.Color(base).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? '#23262b' : '#dfe3e6'; pen.end(true, (q) => { q.text(t, z, YB[key], 0.036, l); q.text(n, -z, YB[key], 0.030, l, { font: F2, w: 800 }); }); } else return null;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; const w = WING[key] || [0, 1, 99, 1];
  return { tex, uniforms: { tLv: { value: tex }, uLv: { value: new THREE.Vector4(B.xF, L, K / S, pen.yf) }, uLw: { value: new THREE.Vector4(...w) }, uLr: { value: pen.yr }, uLt: { value: B.formula ? 9 : p.width / 2 - 0.13 } } };
}
// 셰이더 조각: 점의 자리(vP: 앞바퀴 축 기준 x 앞, y 위, z 오른쪽)와 방향(vNo)으로 그림판 위치를 찾는다
export const LIVERY = {
  pars: 'varying vec3 vNo; uniform sampler2D tLv; uniform vec4 uLv, uLw; uniform float uLr, uLt;',
  color: `{ float s = uLv.x - vP.x, L = uLv.y, k = uLv.z; vec3 n = abs( vNo ); vec2 q; vec3 dx = dFdx( vP ), dy = dFdy( vP ); vec2 gx, gy;
	if ( vP.y > uLw.z && s > uLw.x ) { float w = ( 1.0 - 3.0 * k ) / ( 2.0 * uLw.w ), h = ( 1.0 - ${(2 * SH + TW).toFixed(2)} * k ) / ( uLw.y - uLw.x ); q = vec2( 3.0 * k + ( vP.z + uLw.w ) * w, ${(2 * SH + TW).toFixed(2)} * k + ( s - uLw.x ) * h ); gx = vec2( dx.z * w, - dx.x * h ); gy = vec2( dy.z * w, - dy.x * h ); if ( vNo.y < -0.2 || n.z > 0.6 ) { q = vec2( 3.0 * k + 0.004, 0.998 ); gx = gy = vec2( 0.0 ); } }
	else if ( n.y > 0.60 && n.y > n.x * 0.9 && ( abs( vP.z ) < uLt || n.y > 0.90 ) ) { q = vec2( ( s + 0.03 ) * k, ( ${(2 * SH + TW / 2).toFixed(2)} - vP.z ) * k ); gx = vec2( - dx.x, - dx.z ) * k; gy = vec2( - dy.x, - dy.z ) * k; }
	else if ( n.z > n.x * 0.62 ) { bool r = vP.z > 0.0; q = vec2( ( r ? L + 0.03 - s : s + 0.03 ) * k, ( ( r ? 0.0 : ${SH.toFixed(2)} ) + clamp( ${Y1.toFixed(2)} - vP.y, 0.01, ${(SH - 0.01).toFixed(2)} ) ) * k ); gx = vec2( r ? dx.x : - dx.x, - dx.y ) * k; gy = vec2( r ? dy.x : - dy.x, - dy.y ) * k; }
	else { bool r = vNo.x < 0.0; float h = 1.0 / k - ${(2 * SH + TW).toFixed(2)}; q = vec2( r ? 2.25 + clamp( vP.z, -0.74, 0.74 ) : 0.75 - clamp( vP.z, -0.74, 0.74 ), ${(2 * SH + TW).toFixed(2)} + clamp( ( r ? uLr : uLv.w ) - vP.y, 0.008, h - 0.008 ) ) * k; gx = vec2( r ? dx.z : - dx.z, - dx.y ) * k; gy = vec2( r ? dy.z : - dy.z, - dy.y ) * k; }
	diffuseColor.rgb = textureGrad( tLv, vec2( q.x, 1.0 - q.y ), vec2( gx.x, - gx.y ), vec2( gy.x, - gy.y ) ).rgb; }`,
};
