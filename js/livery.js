// 차 몸에 그리는 그림: 줄무늬·번호·글자(25차 뒤 26차에 추가). 차마다 캔버스 한 장에 옆·위·앞·뒤를 펼쳐 그리고, 셰이더가 그 방향에서 비추듯 입힌다.
// 무늬·팀·후원사는 전부 이 게임에서 지어낸 것이다(실제 팀의 도색이나 회사 로고가 아니다). 로고와 엠블럼 그림은 brands.js가 찍는다(27차).
// 펼친 자리(K = 1m의 점 수): 오른쪽 옆 1.1m → 왼쪽 옆 1.1m → 위 2.0m → 맨 아래 줄에 앞 1.5m · 뒤 1.5m · 날개
import * as THREE from 'three';
import { brands, stamp } from './brands.js';

const S0 = 2048, SF = 3072, SH = 1.1, Y1 = 1.16, TW = 2.0;    // 그림판 크기(포뮬러는 작은 로고가 많아 더 크게), 옆 그림 높이, 옆 그림 윗선의 높이(m), 위 그림 폭
const F1 = '"Arial Black", Pretendard, "Noto Sans KR", "Malgun Gothic", sans-serif', F2 = 'Pretendard, "Noto Sans KR", "Malgun Gothic", Arial, sans-serif';
const hex = (c) => `#${new THREE.Color(c).getHexString()}`;

// 그리는 도구. s = 앞범퍼 끝에서 뒤로 간 거리(m), y = 높이, z = 오른쪽 +
class Pen {
  constructor(g, L, K, S) { this.g = g; this.L = L; this.K = K; this.S = S; this.img = null; }
  px(s) { return (s + 0.03) * this.K; }
  // 옆: 오른쪽·왼쪽에 같은 모양(글자는 양쪽 다 바로 읽히게 따로 그린다)
  sides(fn) { for (const r of [1, -1]) { this.r = r; this.y0 = r > 0 ? 0 : SH * this.K; const g = this.g; g.save(); g.beginPath(); g.rect(0, this.y0, this.S, SH * this.K); g.clip(); fn(this, r); g.restore(); } }
  P(s, y) { const { K, L } = this; return [this.r > 0 ? (L + 0.03 - s) * K : this.px(s), this.y0 + (Y1 - y) * K]; }
  poly(pts, c) { const g = this.g; g.beginPath(); pts.forEach(([s, y], i) => { const q = this.P(s, y); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fillStyle = c; g.fill(); }
  // 부드러운 곡선 띠: 위아래 선을 점들로
  band(up, dn, c) { const g = this.g, Q = (l) => l.map(([s, y]) => this.P(s, y)); g.beginPath(); const a = Q(up), b = Q(dn).reverse(); spline(g, a, true); spline(g, b, false); g.closePath(); g.fillStyle = c; g.fill(); }
  disc(s, y, r, c, line, lw = 0.02) { const g = this.g, q = this.P(s, y); g.beginPath(); g.arc(q[0], q[1], r * this.K, 0, 7); if (c) { g.fillStyle = c; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = lw * this.K; g.stroke(); } }
  text(t, s, y, h, c, { font = F1, w = 900, align = 'center', skew = 0, line = null, lw = 0.012, max } = {}) {
    const g = this.g, q = this.P(s, y), a = align === 'center' ? align : (align === 'front') === (this.r > 0) ? 'right' : 'left'; g.save(); g.translate(q[0], q[1]); g.transform(1, 0, skew * -this.r, 1, 0, 0); g.font = `${w} ${h * this.K * 1.32}px ${font}`; g.textAlign = a; g.textBaseline = 'middle'; if (line) { g.strokeStyle = line; g.lineJoin = 'round'; g.lineWidth = lw * 2 * this.K; g.strokeText(t, 0, 0, max ? max * this.K : undefined); } g.fillStyle = c; g.fillText(t, 0, 0, max ? max * this.K : undefined); g.restore();
  }
  // 로고·엠블럼·번호(brands.js): 양쪽 옆면에서 다 바로 읽힌다. h 높이(m), rot 뒤로 갈수록 내려가는 기울기(rad)
  logo(n, s, y, h, { rot = 0, max = 0, ...o } = {}) { stamp(this.g, this.img, n, ...this.P(s, y), h * this.K, { a: -rot * this.r, max: max * this.K, ...o }); }
  // 위 로고: 뒤따라오는 카메라에서 바로 읽힌다(front면 앞에서 볼 때)
  topLogo(n, s, z, h, { front = false, rot = 0, max = 0, ...o } = {}) { stamp(this.g, this.img, n, ...this.T(s, z), h * this.K, { a: (front ? Math.PI / 2 : -Math.PI / 2) + rot, max: max * this.K, ...o }); }
  // 위: 앞이 왼쪽. poly는 [s, z], 좌우 대칭이면 sym
  T(s, z) { return [this.px(s), 2 * SH * this.K + (TW / 2 - z) * this.K]; }
  top(pts, c, sym = true) { const g = this.g; for (const k of sym ? [1, -1] : [1]) { g.beginPath(); pts.forEach(([s, z], i) => { const q = this.T(s, z * k); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fillStyle = c; g.fill(); } }
  // 위 글자: 뒤따라오는 카메라에서 바로 읽힌다(front면 앞에서 볼 때)
  topText(t, s, z, h, c, { font = F1, w = 900, front = false, line = null, lw = 0.012, max } = {}) { const g = this.g, q = this.T(s, z); g.save(); g.translate(...q); g.rotate(front ? Math.PI / 2 : -Math.PI / 2); g.font = `${w} ${h * this.K * 1.32}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (line) { g.strokeStyle = line; g.lineJoin = 'round'; g.lineWidth = lw * 2 * this.K; g.strokeText(t, 0, 0, max ? max * this.K : undefined); } g.fillStyle = c; g.fillText(t, 0, 0, max ? max * this.K : undefined); g.restore(); }
  topDisc(s, z, r, c, line, lw = 0.02) { const g = this.g, q = this.T(s, z); g.beginPath(); g.arc(q[0], q[1], r * this.K, 0, 7); if (c) { g.fillStyle = c; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = lw * this.K; g.stroke(); } }
  // 앞·뒤: [z(보는 사람 기준 오른쪽 +), y]. y0는 그 칸의 윗선 높이
  end(rear, fn) { const { g, K } = this, x0 = rear ? 1.5 * K : 0, y0 = (2 * SH + TW) * K; g.save(); g.beginPath(); g.rect(x0, y0, 1.5 * K, this.S - y0); g.clip(); fn({ g, K, at: (z, y) => [x0 + (0.75 + z) * K, y0 + ((rear ? this.yr : this.yf) - y) * K], text: (t, z, y, h, c, o = {}) => { const q = [x0 + (0.75 + z) * K, y0 + ((rear ? this.yr : this.yf) - y) * K]; g.font = `${o.w || 900} ${h * K * 1.32}px ${o.font || F1}`; g.textAlign = o.align || 'center'; g.textBaseline = 'middle'; if (o.line) { g.strokeStyle = o.line; g.lineJoin = 'round'; g.lineWidth = 0.02 * K; g.strokeText(t, ...q); } g.fillStyle = c; g.fillText(t, ...q, o.max ? o.max * K : undefined); }, rect: (z, y, w, h, c) => { const q = [x0 + (0.75 + z - w / 2) * K, y0 + ((rear ? this.yr : this.yf) - y - h / 2) * K]; g.fillStyle = c; g.fillRect(q[0], q[1], w * K, h * K); }, logo: (n, z, y, h, o = {}) => stamp(g, this.img, n, x0 + (0.75 + z) * K, y0 + ((rear ? this.yr : this.yf) - y) * K, h * K, { ...o, max: (o.max || 0) * K }) }); g.restore(); }
  // 뒷날개 윗면. [s 앞끝, s 뒤끝, 반폭]을 칸 하나에 펼친다. at(s, z)는 칸 안의 자리, 앞에서 읽히게 찍는다
  wingArt(bg, [s0, s1, , hw], fn) { const { g, K, S } = this, x0 = 3 * K, y0 = (2 * SH + TW) * K, w = S - x0, h = S - y0, kz = w / (2 * hw), ks = h / (s1 - s0); g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); g.fillStyle = bg; g.fillRect(x0, y0, w, h); const at = (s, z) => [x0 + (z + hw) * kz, y0 + (s - s0) * ks];
    fn({ rect: (sa, sb, za, zb, c) => { const a = at(sa, za), b = at(sb, zb); g.fillStyle = c; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }, logo: (n, s, z, hs, { front = true, max = 0, sx = 1, tint = null } = {}) => stamp(g, this.img, n, ...at(s, z), hs * ks, { a: front ? Math.PI : 0, max: max * kz, sx: sx * kz / ks, tint }) }); g.restore(); }
  wing(bg, t, c, { font = F1 } = {}) { const { g, K, S } = this, x0 = 3 * K, y0 = (2 * SH + TW) * K, w = S - x0, h = S - y0; g.fillStyle = bg; g.fillRect(x0, y0, w, h); if (t) { g.save(); g.translate(x0 + w / 2, y0 + h / 2); let f = h * 0.86; g.font = `900 ${f}px ${font}`; const m = g.measureText(t).width; if (m > w * 0.86) { f *= w * 0.86 / m; g.font = `900 ${f}px ${font}`; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(t, 0, f * 0.04); g.restore(); } }
}
function spline(g, p, move) { p.forEach((q, i) => { if (!i) { move ? g.moveTo(...q) : g.lineTo(...q); return; } const a = p[Math.max(0, i - 2)], b = p[i - 1], d = p[Math.min(p.length - 1, i + 1)]; g.bezierCurveTo(b[0] + (q[0] - a[0]) / 6, b[1] + (q[1] - a[1]) / 6, q[0] - (d[0] - b[0]) / 6, q[1] - (d[1] - b[1]) / 6, q[0], q[1]); }); }

const W = '#f4f5f3', K0 = '#111316';
const CARS = {
  // 흰 바탕: 앞바퀴 뒤에서 뒤로 갈수록 솟는 남색 물결과 주황 줄, 문에 번호판
  gt3rs(p) {
    const N = '#14285a', O = '#f0641e', C = '#19a7c9';
    p.sides((q) => {
      q.band([[0.2, 0.30], [1.3, 0.36], [2.4, 0.52], [3.3, 0.78], [4.7, 1.12]], [[0.2, 0.0], [4.7, 0.0]], N); q.band([[0.2, 0.35], [1.3, 0.41], [2.4, 0.575], [3.3, 0.845], [4.4, 1.18]], [[0.2, 0.31], [1.3, 0.37], [2.4, 0.525], [3.3, 0.785], [4.6, 1.12]], O); q.band([[0.6, 0.41], [1.4, 0.455], [2.4, 0.625], [3.2, 0.865], [3.9, 1.12]], [[0.6, 0.395], [1.4, 0.435], [2.4, 0.605], [3.2, 0.845], [3.95, 1.12]], C);
      q.disc(2.14, 0.585, 0.215, W, K0, 0.018); q.logo('n9', 2.14, 0.585, 0.235, { tint: K0 }); q.logo('novaro', 2.70, 0.395, 0.082); q.logo('kerbo_k', 0.44, 0.445, 0.070); q.logo('boreavia', 2.16, 0.275, 0.070); q.logo('torka', 4.10, 0.63, 0.085, { max: 0.25 }); q.text('폰레이서', 1.03, 0.83, 0.045, N, { font: F2 });
    });
    p.top([[-0.1, 0.0], [-0.1, 0.13], [1.5, 0.20], [1.5, 0.0]], N); p.top([[-0.1, 0.15], [-0.1, 0.20], [1.5, 0.275], [1.5, 0.225]], O); p.top([[2.8, 0.0], [2.8, 0.20], [4.7, 0.30], [4.7, 0.0]], N); p.top([[2.8, 0.225], [2.8, 0.275], [4.7, 0.385], [4.7, 0.325]], O);
    p.topDisc(0.50, 0, 0.135, W, K0, 0.012); p.topLogo('n9', 0.50, 0, 0.145, { front: true, tint: K0 }); p.topLogo('novaro', 4.30, 0, 0.105);
    p.end(false, (q) => { q.rect(0, 0.45, 0.26, 0.4, N); q.rect(0.165, 0.45, 0.05, 0.4, O); q.rect(-0.165, 0.45, 0.05, 0.4, O); }); p.end(true, (q) => { q.text('PR·RS', -0.395, 0.475, 0.044, K0); q.text('폰레이서', 0.395, 0.475, 0.036, K0, { font: F2 }); }); p.wingArt(N, WING.gt3rs, (q) => q.logo('kerbo', 4.40, 0, 0.22, { front: false }));
  },
  // 주황 바탕: 검은 파편이 뒤에서 앞으로 흩어지고 하늘색 테두리
  '720s'(p) {
    const D = '#15181d', C = '#2fd0e6', G = '#3a4048';
    p.sides((q) => {
      q.poly([[4.8, 1.2], [3.55, 1.2], [3.05, 0.74], [3.42, 0.60], [2.72, 0.46], [3.12, 0.34], [1.55, 0.20], [1.55, 0], [4.8, 0]], D); q.poly([[3.55, 1.2], [3.48, 1.2], [2.94, 0.745], [3.05, 0.74]], C); q.poly([[3.42, 0.60], [2.72, 0.46], [2.58, 0.475], [3.30, 0.625]], C); q.poly([[3.12, 0.34], [1.55, 0.20], [1.40, 0.215], [2.98, 0.365]], C);
      q.poly([[2.62, 0.68], [2.30, 0.50], [2.46, 0.47]], D); q.poly([[2.18, 0.44], [1.86, 0.33], [2.06, 0.31]], D); q.poly([[1.02, 0.86], [0.55, 0.62], [0.78, 0.60]], D); q.poly([[4.4, 0.62], [3.9, 0.40], [4.3, 0.36]], G);
      for (const [ds, dy] of [[0.010, 0], [-0.010, 0], [0, 0.010], [0, -0.010]]) q.logo('n27', 1.98 + ds, 0.60 + dy, 0.225, { tint: D }); q.logo('n27', 1.98, 0.60, 0.225, { tint: W }); q.logo('ponvolt', 3.80, 0.785, 0.088); q.logo('kumotel', 2.55, 0.225, 0.075); q.logo('kerbo_k', 0.505, 0.455, 0.056);
    });
    p.top([[0.05, 0.0], [1.22, 0.0], [1.22, 0.10], [0.42, 0.30], [0.62, 0.16]], D); p.top([[0.62, 0.16], [0.42, 0.30], [0.52, 0.335], [0.82, 0.17]], C); p.top([[3.05, 1.0], [2.9, 0.62], [3.6, 0.44], [3.2, 0.30], [4.7, 0.10], [4.7, 1.0]], D); p.top([[3.2, 0.30], [3.6, 0.44], [3.5, 0.475], [2.98, 0.30]], C);
    p.topLogo('n27', 0.84, 0, 0.14, { front: true, tint: W }); p.end(false, (q) => { q.logo('ponvolt_k', 0, 0.40, 0.075); }); p.end(true, (q) => { q.text('PR·72', 0, 0.80, 0.04, W); }); p.wing(D, null);
  },
  // 초록 바탕: 빗금 세 줄이 문을 가로지르고, 아래는 검정
  m4(p) {
    const D = '#101512', Y = '#e6e34a', G2 = '#1c4a2c';
    p.sides((q) => {
      q.poly([[0, 0.0], [0, 0.30], [5, 0.44], [5, 0]], D); q.poly([[0, 0.30], [5, 0.44], [5, 0.475], [0, 0.325]], Y); for (const [a, w, c] of [[2.95, 0.34, D], [3.40, 0.16, Y], [3.66, 0.30, G2], [4.06, 0.10, Y]]) q.poly([[a, 1.2], [a + w, 1.2], [a + w - 0.62, 0.36], [a - 0.62, 0.36]], c);
      q.poly([[1.44, 0.90], [2.30, 0.90], [2.12, 0.50], [1.26, 0.50]], W); q.logo('n44', 1.79, 0.70, 0.235, { tint: D, max: 0.52 }); q.logo('vespero', 2.78, 0.250, 0.084); q.logo('novaro', 1.74, 0.222, 0.074); q.logo('kerbo', 0.315, 0.52, 0.056); q.logo('boreavia', 4.36, 0.62, 0.060);
    });
    p.top([[-0.1, 0.10], [-0.1, 0.36], [1.6, 0.50], [1.6, 0.24]], D); p.top([[-0.1, 0.38], [-0.1, 0.42], [1.6, 0.565], [1.6, 0.52]], Y); p.top([[3.8, 0.18], [3.8, 0.44], [5, 0.52], [5, 0.26]], D); p.top([[3.8, 0.46], [3.8, 0.50], [5, 0.59], [5, 0.54]], Y); p.topLogo('n44', 0.86, 0, 0.24, { front: true, tint: W, max: 0.40 });
    p.end(true, (q) => { q.text('PR·4', 0.53, 0.60, 0.050, W); q.logo('vespero', -0.53, 0.60, 0.060); }); p.wing(D, null);
  },
  // ── 포뮬러 네 팀. 차 이름은 고른 차 그대로, 팀과 도색은 이 게임의 가상 팀
  // 노바 GP: 남색 바탕에, 코에서 시작해 옆구리 아래를 돌아 뒷날개로 치솟는 산호색 궤도
  rb19(p) {
    const A = '#ff6a4d', C = '#f3efe4', D = '#0a1022';
    p.sides((q) => {
      q.band([[2.0, 0.30], [3.0, 0.27], [3.9, 0.40], [4.6, 0.66], [5.6, 1.15]], [[2.0, 0], [5.6, 0]], D);
      q.band([[0.1, 0.225], [0.9, 0.385], [1.7, 0.405], [2.4, 0.335], [3.1, 0.325], [3.8, 0.455], [4.5, 0.72], [5.2, 1.16]], [[0.1, 0.205], [0.9, 0.350], [1.7, 0.360], [2.4, 0.275], [3.1, 0.250], [3.8, 0.345], [4.5, 0.57], [5.4, 1.10]], A);
      q.band([[0.1, 0.243], [0.9, 0.413], [1.7, 0.437], [2.4, 0.366], [3.1, 0.357], [3.8, 0.492], [4.5, 0.765], [5.05, 1.10]], [[0.1, 0.233], [0.9, 0.401], [1.7, 0.423], [2.4, 0.352], [3.1, 0.342], [3.8, 0.474], [4.5, 0.742], [5.08, 1.08]], C);
    });
    nose(p, { a: A, b: C, bg: null }); p.top([[3.42, 0.070], [3.34, 0.108], [4.6, 0.052], [4.6, 0.030]], A);
    decals(p, { em: 'e_nova', no: 'n19', noC: C, team: 't_nova', main: 'novaro', subs: ['kumotel', 'torka', 'boreavia'], bg: '#16213f', deep: D, a: A, wing: 'novaro', noseK: 1 });
  },
  // 보레알 레이싱: 파란 바탕에 오로라 물결 세 줄, 아래는 눈 덮인 산줄기
  fw45(p) {
    const A = '#b9e23a', B2 = '#6fd6c8', D = '#0c2152';
    p.sides((q) => {
      q.poly([[1.45, 0], [1.70, 0.30], [1.92, 0.21], [2.28, 0.345], [2.52, 0.285], [2.72, 0.33], [3.06, 0.265], [3.36, 0.36], [3.62, 0.30], [3.98, 0.44], [4.30, 0.35], [4.75, 0.55], [5.6, 0.36], [5.6, 0]], W); q.poly([[2.28, 0.345], [2.18, 0.308], [2.25, 0.298], [2.30, 0.322], [2.37, 0.300], [2.44, 0.305]], B2); q.poly([[3.98, 0.44], [3.84, 0.385], [3.94, 0.372], [4.01, 0.402], [4.10, 0.372], [4.20, 0.374]], B2);
      for (const [d, c] of [[0, A], [0.042, B2], [0.084, W]]) q.band([[0.1, 0.235 + d * 0.4], [0.9, 0.42 + d * 0.8], [1.6, 0.475 + d], [2.3, 0.535 + d], [3.0, 0.590 + d], [3.6, 0.555 + d], [4.3, 0.600 + d], [5.6, 0.80 + d]], [[0.1, 0.223 + d * 0.4], [0.9, 0.400 + d * 0.8], [1.6, 0.450 + d], [2.3, 0.512 + d], [3.0, 0.562 + d], [3.6, 0.528 + d], [4.3, 0.568 + d], [5.6, 0.765 + d]], c);
    });
    nose(p, { a: W, b: A, bg: B2 }); for (const [z, c] of [[0.050, A], [0.078, B2]]) p.top([[3.40, z], [3.34, z + 0.018], [4.6, z * 0.45 + 0.012], [4.6, z * 0.45]], c);
    decals(p, { em: 'e_boreal', no: 'n45', noC: W, team: 't_boreal', main: 'boreavia', subs: ['vespero', 'hanbit', 'ponvolt'], bg: '#1f55c4', deep: D, a: A, wing: 'boreavia', y: 0.440, h: 0.120, ky: 0.365, noseK: 1, plain: 1 });
  },
  // 폰볼트 모터스포츠: 보라 바탕을 가르는 번개 조각
  mcl38(p) {
    const A = '#c79bff', D = '#220d3a', M = '#2ee6b8';
    p.sides((q) => {
      q.poly([[5.6, 1.2], [4.66, 1.2], [4.05, 0.62], [4.12, 0.55], [3.34, 0.30], [3.60, 0.285], [2.7, 0], [5.6, 0]], D); q.poly([[4.66, 1.2], [4.54, 1.2], [3.93, 0.61], [4.05, 0.62]], A); q.poly([[4.12, 0.55], [3.34, 0.30], [3.22, 0.312], [3.98, 0.555]], A); q.poly([[3.58, 0.285], [2.7, 0], [2.52, 0], [3.45, 0.297]], A);
      q.poly([[4.90, 1.2], [4.84, 1.2], [4.25, 0.62], [4.33, 0.62]], M); q.poly([[2.24, 0.62], [1.82, 0.42], [2.05, 0.405], [1.42, 0.27], [1.62, 0.37], [1.38, 0.39]], A); q.poly([[1.30, 0.50], [0.6, 0.26], [0.95, 0.42]], D); q.poly([[0.1, 0.22], [0.75, 0.375], [0.75, 0.350], [0.1, 0.205]], A);
    });
    nose(p, { a: D, b: A, bg: null }); p.top([[3.10, 0.0], [3.10, 0.05], [3.55, 0.10], [3.42, 0.055], [4.6, 0.03], [4.6, 0]], D);
    decals(p, { em: 'e_ponvolt', no: 'n38', noC: W, team: 't_ponvolt', main: 'ponvolt', subs: ['torka', 'kumotel', 'novaro'], bg: '#5a2b8a', deep: D, a: A, wing: 'ponvolt', s: 2.86, y: 0.455, noseC: W });
  },
  // 베스페로 코르세: 깊은 청록과 크림색으로 나눈 옛날 경주차풍, 가는 금빛 줄
  sf23(p) {
    const C = '#f6f1e4', A = '#58d0c4', D = '#072c30', G = '#d9ab52';
    p.sides((q) => {
      q.band([[0.1, 0.205], [1.0, 0.345], [1.9, 0.415], [2.5, 0.545], [3.2, 0.530], [3.9, 0.400], [5.6, 0.36]], [[0.1, 0], [5.6, 0]], C); q.band([[0.1, 0.226], [1.0, 0.372], [1.9, 0.445], [2.5, 0.575], [3.2, 0.560], [3.9, 0.430], [5.6, 0.39]], [[0.1, 0.216], [1.0, 0.360], [1.9, 0.432], [2.5, 0.562], [3.2, 0.547], [3.9, 0.417], [5.6, 0.377]], G); q.band([[2.0, 0.235], [3.0, 0.225], [5.6, 0.25]], [[2.0, 0], [5.6, 0]], D);
      q.poly([[4.95, 0.62], [5.6, 0.80], [5.6, 0.70]], A); q.poly([[4.95, 0.62], [5.6, 0.66], [5.6, 0.57]], C);
    });
    nose(p, { a: C, b: G, bg: null }); p.top([[2.92, 0.108], [2.92, 0.120], [4.6, 0.050], [4.6, 0.042]], G);
    decals(p, { em: 'e_vespero', no: 'n23', noC: C, team: 't_vespero', main: 'vespero_k', subs: ['novaro', 'boreavia', 'hanbit'], bg: '#0f5257', deep: D, a: A, wing: 'vespero', y: 0.405, h: 0.150, noseK: 1 });
  },
};
// 코: 위쪽 띠와 가는 줄
function nose(p, { a, b, bg }) { p.top([[0.15, 0], [0.15, 0.046], [0.62, 0.062], [1.985, 0.118], [1.985, 0]], a); if (bg) p.top([[0.15, 0.054], [0.15, 0.064], [1.985, 0.158], [1.985, 0.136]], bg); p.top([[0.15, 0.050], [0.15, 0.057], [1.985, 0.137], [1.985, 0.122]], b); }
// 네 팀이 같이 쓰는 자리: 엠블럼(코·엔진 덮개·뒷날개 끝판), 번호(코·엔진 덮개), 후원사(옆구리·머리 보호대·앞바퀴 뒤·앞날개·뒷날개)
function decals(p, o) {
  const [s1, s2, s3] = o.subs, k = o.noseK ? '_k' : '', ink = new THREE.Color(o.a).getHSL({ h: 0, s: 0, l: 0 }).l > 0.70 || o.a === '#b9e23a' ? o.deep : W;
  p.sides((q) => {
    q.logo(o.main, o.s ?? 2.94, o.y ?? 0.450, o.h ?? 0.140, { max: 0.86 });                                                                                   // 옆구리: 가장 큰 후원사
    q.logo(o.em, 3.075, 0.826, 0.158); q.logo(o.no, 3.42, 0.768, 0.118, { tint: o.noC, rot: 0.12 }); if (!o.plain) q.logo(s1, 3.80, 0.690, 0.052, { rot: 0.29, max: 0.30 });      // 엔진 덮개
    q.logo(o.team, 2.66, 0.682, 0.044, { rot: -0.10, max: 0.25 }); q.logo('kerbo', 1.84, o.ky ?? 0.505, 0.056);                                             // 머리 보호대, 앞바퀴 뒤
    // 앞날개 끝판, 뒷날개 끝판
    q.poly([[0.16, 0.05], [0.79, 0.05], [0.80, 0.15], [0.75, 0.265], [0.50, 0.262], [0.22, 0.16]], o.bg); q.poly([[0.10, 0.02], [0.80, 0.02], [0.80, 0.112], [0.10, 0.098]], o.a); q.logo('kerbo', 0.52, 0.178, 0.062);
    q.poly([[4.93, 0.26], [5.50, 0.26], [5.50, 1.10], [4.93, 1.10]], o.bg); q.poly([[4.93, 0.26], [5.50, 0.26], [5.50, 0.50], [4.93, 0.42]], o.a); q.poly([[4.93, 0.42], [5.50, 0.50], [5.50, 0.522], [4.93, 0.442]], W); q.logo(o.em, 5.195, 0.835, 0.235); q.logo(s3, 5.215, 0.615, 0.075, { max: 0.335 });
  });
  p.topLogo(o.no, 0.852, 0, 0.092, { front: true, tint: o.noseC ?? o.deep, max: 0.165 }); p.topLogo(o.em, 1.12, 0, 0.180, { front: true }); p.topLogo(s1 + k, 1.62, 0, 0.058, { front: true, max: 0.235 });                 // 코: 번호, 엠블럼, 후원사
  for (const z of [1, -1]) {
    p.topLogo(o.wing, 2.80, z * 0.550, 0.090, { max: 0.27 }); p.topLogo(s2, 2.62, z * 0.550, 0.050, { max: 0.20 });                                              // 옆구리 윗면: 뒤따라오는 화면에서 읽힌다
    p.top([[0.10, 0.64], [0.80, 0.64], [0.80, 0.99], [0.10, 0.99]], o.a); p.topLogo('kerbo', 0.425, z * 0.795, 0.058, { front: true, rot: -z * 0.16, max: 0.24, tint: ink }); p.topLogo(s2, 0.390, z * 0.42, 0.070, { front: true, rot: -z * 0.09, max: 0.36 });      // 앞날개
  }
  p.wingArt(o.bg, FW, (q) => { q.rect(4.90, 5.022, -0.48, 0.48, o.a); q.rect(5.235, 5.50, -0.48, 0.48, o.deep); q.logo(o.wing, 5.322, 0, 0.092, { max: 0.62 }); });
  p.end(true, (q) => { q.rect(0, 0.95, 1.5, 0.30, o.deep); q.logo(o.wing, 0, 0.955, 0.070, { max: 0.5 }); }); p.end(false, (q) => { for (const z of [-0.55, 0.55]) q.rect(z, 0.672, 0.30, 0.10, o.a); });      // 뒷날개 뒷면, 거울 앞면
}
// 나머지 차: 도장은 그대로, 뒤에 작은 모델 이름만
const BADGE = { ae86: ['PR·86', 0.52, '폰레이서'], mx5: ['PR·5', 0.30, '폰레이서'], s15: ['PR·15', 0.52, '폰레이서'], gryaris: ['PR·Y4', 0.25, '폰레이서'], evox: ['PR·X', 0.31, '폰레이서'], ioniq5n: ['PR·5e', 0.52, '폰레이서'],
  roadster: ['PR·1', 0.27, '폰레이서'], swift: ['PR·33', 0.36, '폰레이서'], gr86: ['PR·24', 0.36, '폰레이서'], ek9: ['PR·9', 0.36, '폰레이서'], rx7: ['PR·7', 0.34, '폰레이서'], gtr: ['PR·35', 0.26, '폰레이서'], pista: ['PR·488', 0.60, '폰레이서'], gt2rs: ['PR·700', 0.26, '폰레이서'] };
// 앞·뒤 칸의 윗선 높이(m): 칸 높이가 0.3m 남짓이라 글자가 들어갈 자리에 맞춘다
const YF = { gt3rs: 0.66, '720s': 0.56 }, YR = { gt3rs: 0.74, '720s': 0.94, m4: 0.86, ae86: 0.98, mx5: 0.78, s15: 0.96, gryaris: 0.86, evox: 1.04, ioniq5n: 0.80, roadster: 0.79, swift: 0.87, gr86: 0.85, ek9: 1.01, rx7: 0.92, gtr: 0.95, pista: 1.00, gt2rs: 0.80 };
const YB = { ae86: 0.80, mx5: 0.605, s15: 0.835, gryaris: 0.702, evox: 0.950, ioniq5n: 0.655, roadster: 0.630, swift: 0.715, gr86: 0.695, ek9: 0.795, rx7: 0.770, gtr: 0.795, pista: 0.850, gt2rs: 0.640 };
// 날개(뒷날개만 따로 칸을 쓴다): [s 앞끝, s 뒤끝, 이 높이부터, 반폭]
const FW = [4.90, 5.50, 0.79, 0.48], WING = { gt3rs: [4.14, 4.66, 1.02, 0.88], rb19: FW, fw45: FW, mcl38: FW, sf23: FW };

export function liveryOf(key, p, B, base, res = 1) {
  if (!CARS[key] && !BADGE[key]) return null; const S = (B.formula ? SF : S0) * res, L = p.length, K = Math.min(S / (L + 0.06), S / (2 * SH + TW + 0.28)), c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), pen = new Pen(g, L, K, S); pen.yf = YF[key] ?? 0.7; pen.yr = B.formula ? 1.04 : YR[key] ?? 0.9; g.fillStyle = hex(base); g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; const w = WING[key] || [0, 1, 99, 1];
  const ready = CARS[key] ? brands.then((img) => { pen.img = img; CARS[key](pen); tex.needsUpdate = true; }) : null;                      // 로고 그림이 온 뒤에 한 번에 그린다
  if (!CARS[key]) { const [t, z, n] = BADGE[key], l = new THREE.Color(base).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? '#23262b' : '#dfe3e6'; pen.end(true, (q) => { q.text(t, z, YB[key], 0.036, l); q.text(n, -z, YB[key], 0.030, l, { font: F2, w: 800 }); }); }
  return { tex, ready, uniforms: { tLv: { value: tex }, uLv: { value: new THREE.Vector4(B.xF, L, K / S, pen.yf) }, uLw: { value: new THREE.Vector4(...w) }, uLr: { value: pen.yr }, uLt: { value: B.formula ? 9 : p.width / 2 - 0.13 } } };
}
// 셰이더 조각: 점의 자리(vP: 앞바퀴 축 기준 x 앞, y 위, z 오른쪽)와 방향(vNo)으로 그림판 위치를 찾는다
export const LIVERY = {
  pars: 'varying vec3 vNo; uniform sampler2D tLv; uniform vec4 uLv, uLw; uniform float uLr, uLt;',
  color: `{ float s = uLv.x - vP.x, L = uLv.y, k = uLv.z; vec3 n = abs( vNo ); vec2 q; vec3 dx = dFdx( vP ), dy = dFdy( vP ); vec2 gx, gy;
	if ( vP.y > uLw.z && s > uLw.x && ( n.z <= 0.6 || uLt < 5.0 ) && ! ( vP.y < uLr && vNo.x < -0.35 && vNo.y < 0.0 ) ) { float w = ( 1.0 - 3.0 * k ) / ( 2.0 * uLw.w ), h = ( 1.0 - ${(2 * SH + TW).toFixed(2)} * k ) / ( uLw.y - uLw.x ); q = vec2( 3.0 * k + ( vP.z + uLw.w ) * w, ${(2 * SH + TW).toFixed(2)} * k + ( s - uLw.x ) * h ); gx = vec2( dx.z * w, - dx.x * h ); gy = vec2( dy.z * w, - dy.x * h ); if ( vNo.y < -0.2 || n.z > 0.6 ) { q = vec2( 3.0 * k + 0.004, 0.998 ); gx = gy = vec2( 0.0 ); } }
	else if ( n.y > 0.60 && n.y > n.x * 0.9 && ! ( vP.y > uLw.z && s > uLw.x ) && ( abs( vP.z ) < uLt || n.y > 0.90 ) ) { q = vec2( ( s + 0.03 ) * k, ( ${(2 * SH + TW / 2).toFixed(2)} - vP.z ) * k ); gx = vec2( - dx.x, - dx.z ) * k; gy = vec2( - dy.x, - dy.z ) * k; }
	else if ( n.z > n.x * 0.62 ) { bool r = vNo.z > 0.0; q = vec2( ( r ? L + 0.03 - s : s + 0.03 ) * k, ( ( r ? 0.0 : ${SH.toFixed(2)} ) + clamp( ${Y1.toFixed(2)} - vP.y, 0.01, ${(SH - 0.01).toFixed(2)} ) ) * k ); gx = vec2( r ? dx.x : - dx.x, - dx.y ) * k; gy = vec2( r ? dy.x : - dy.x, - dy.y ) * k; }
	else { bool r = vNo.x < 0.0; float h = 1.0 / k - ${(2 * SH + TW).toFixed(2)}; q = vec2( r ? 2.25 + clamp( vP.z, -0.74, 0.74 ) : 0.75 - clamp( vP.z, -0.74, 0.74 ), ${(2 * SH + TW).toFixed(2)} + clamp( ( r ? uLr : uLv.w ) - vP.y, 0.008, h - 0.008 ) ) * k; gx = vec2( r ? dx.z : - dx.z, - dx.y ) * k; gy = vec2( r ? dy.z : - dy.z, - dy.y ) * k; }
	diffuseColor.rgb = textureGrad( tLv, vec2( q.x, 1.0 - q.y ), vec2( gx.x, - gx.y ), vec2( gy.x, - gy.y ) ).rgb; }`,
};
