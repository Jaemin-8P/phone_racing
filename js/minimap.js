// 미니맵: 오른쪽 위에 트랙 모양과 내 위치·방향을 그린다.
// 트랙은 한 번만 그려 두고(배경), 매 프레임 차 표시만 덧그린다.
// 위쪽 = 트랙 좌표의 +y (지도처럼 고정, 화면이 돌지 않아 멀미가 덜함)
import { CanvasTexture, LinearFilter } from 'three';

// 위에서 보는 시점(37차)에서 길을 가리는 건물·나무를 찾는 데 쓰는, 차 둘레의 길 지도. 256칸이 384m(한 칸 1.5m). 빨강 = 길 높이(0.5m 단위), 파랑 = 길인지
const MS = 384, MP = 256;
export class RoadMask {
  constructor(u) { this.u = u; const c = (this.c = document.createElement('canvas')); c.width = c.height = MP; this.g = c.getContext('2d', { alpha: false }); const t = (this.t = new CanvasTexture(c)); t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false; t.flipY = false; u.topT.value = t; }
  // 차가 지도 가운데에서 40m 넘게 벗어나면 다시 그린다. idx: 차가 있는 트랙 자리(길이 위아래로 겹치는 곳은 차가 있는 쪽을 나중에 그려서 그쪽이 보인다). 앞뒤 520m까지만: 옆을 지나가는 다른 구간까지 보이게 하면 언덕이 이상하게 뚫린다
  update(track, x, y, idx) {
    const { u, g } = this, S = track.samples, N = track.N; u.topH.value.z = S[idx].z; if (this.track === track && Math.hypot(x - this.x, y - this.y) < 40) return; this.track = track; this.x = x; this.y = y;
    const k = MP / MS, x0 = x - MS / 2, y1 = y + MS / 2, z0 = S[idx].z - 64, st = Math.max(1, Math.round(3 / track.spacing)), L = []; for (let i = 0; i < N; i += st) { const s = S[i]; if (Math.abs(s.x - x) < MS * 0.56 && Math.abs(s.y - y) < MS * 0.56) { let d = Math.abs(i - idx); if (!track.open) d = Math.min(d, N - d); if (d * track.spacing < 520) L.push([d, i]); } } L.sort((a, b) => b[0] - a[0]);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, MP, MP); g.lineCap = 'round';
    const seg = (i, wide, col) => { const a = S[track.ix(i - st)], b = S[i], c = S[track.ix(i + st)]; g.strokeStyle = col; g.lineWidth = (b.hw * 2 + wide) * k; g.beginPath(); g.moveTo((a.x - x0) * k, (y1 - a.y) * k); g.lineTo((b.x - x0) * k, (y1 - b.y) * k); g.lineTo((c.x - x0) * k, (y1 - c.y) * k); g.stroke(); };
    for (const [, i] of L) seg(i, 16, `rgb(${Math.max(1, Math.min(255, Math.round((S[i].z - z0) * 2)))},0,0)`); g.globalCompositeOperation = 'lighten'; for (const [, i] of L) seg(i, 5, 'rgb(0,0,255)');
    u.topB.value.set(x0, -y1, 1 / MS, u.topB.value.w); u.topH.value.x = z0; u.topH.value.y = 127.5; this.t.needsUpdate = true;
  }
}

export class Minimap {
  // up: 이 방향(rad)이 위로 오게 돌려 그린다(위에서 보는 시점과 방향을 맞출 때). 없으면 지도처럼 북쪽(+y)이 위
  constructor(canvas, track, maxW = 220, maxH = 190, up = Math.PI / 2) {
    const ra = (this.ra = Math.PI / 2 - up), rc = Math.cos(ra), rs = Math.sin(ra), rot = (x, y) => [x * rc - y * rs, x * rs + y * rc];
    this.canvas = canvas;
    this.track = track;
    const S = track.samples;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of S) { const [x, y] = rot(s.x, s.y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 10;
    const k = Math.min((maxW - 2 * pad) / (x1 - x0), (maxH - 2 * pad) / (y1 - y0));
    const w = Math.round((x1 - x0) * k + 2 * pad), h = Math.round((y1 - y0) * k + 2 * pad);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    this.dpr = dpr;
    this.k = k;
    this.map = (px, py) => { const [x, y] = rot(px, py); return [(pad + (x - x0) * this.k) * dpr, (pad + (y1 - y) * this.k) * dpr]; };

    // 배경(트랙) 미리 그리기
    const bg = document.createElement('canvas');
    bg.width = canvas.width; bg.height = canvas.height;
    const g = bg.getContext('2d');
    const path = () => {
      g.beginPath();
      S.forEach((s, i) => { const [px, py] = this.map(s.x, s.y); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      if (!track.open) g.closePath();
    };
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = Math.max(4.5, track.half * 2 * this.k + 2.5) * dpr;
    path(); g.stroke();
    g.strokeStyle = '#3a3d44';
    g.lineWidth = Math.max(2.5, track.half * 2 * this.k) * dpr;
    path(); g.stroke();
    // 출발선
    const s0 = S[track.startI || 0];
    const [ax, ay] = this.map(s0.x + s0.nx * track.half, s0.y + s0.ny * track.half);
    const [bx, by] = this.map(s0.x - s0.nx * track.half, s0.y - s0.ny * track.half);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5 * dpr;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    if (track.open) { const f = S[track.finishI], [fx, fy] = this.map(f.x, f.y); g.fillStyle = '#ff5c6c'; g.beginPath(); g.arc(fx, fy, 5 * dpr, 0, 6.3); g.fill(); g.lineWidth = 1.5 * dpr; g.strokeStyle = '#fff'; g.stroke(); }     // 도착점
    this.bg = bg;
    this.ctx = canvas.getContext('2d');
  }

  // cars: [{ x, y, psi, color, me }]
  draw(cars) {
    const c = this.ctx, d = this.dpr;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.bg, 0, 0);
    for (const car of cars) {
      const [px, py] = this.map(car.x, car.y);
      const hx = Math.cos(car.psi + this.ra), hy = -Math.sin(car.psi + this.ra);    // 화면 y는 아래가 +
      const size = (car.me ? 9 : 6) * d;
      c.beginPath();
      c.moveTo(px + hx * size, py + hy * size);
      c.lineTo(px - hx * size * 0.6 - hy * size * 0.55, py - hy * size * 0.6 + hx * size * 0.55);
      c.lineTo(px - hx * size * 0.6 + hy * size * 0.55, py - hy * size * 0.6 - hx * size * 0.55);
      c.closePath();
      c.fillStyle = car.color || '#ff4d5e';
      c.fill();
      c.lineWidth = 1.5 * d;
      c.strokeStyle = '#111111';
      c.stroke();
    }
  }
}
