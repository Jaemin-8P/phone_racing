// 미니맵: 오른쪽 위에 트랙 모양과 내 위치·방향을 그린다.
// 트랙은 한 번만 그려 두고(배경), 매 프레임 차 표시만 덧그린다.
// 위쪽 = 트랙 좌표의 +y (지도처럼 고정, 화면이 돌지 않아 멀미가 덜함)

export class Minimap {
  constructor(canvas, track, maxW = 220, maxH = 190) {
    this.canvas = canvas;
    this.track = track;
    const S = track.samples;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of S) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }
    const pad = 10;
    const k = Math.min((maxW - 2 * pad) / (x1 - x0), (maxH - 2 * pad) / (y1 - y0));
    const w = Math.round((x1 - x0) * k + 2 * pad), h = Math.round((y1 - y0) * k + 2 * pad);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    this.dpr = dpr;
    this.k = k;
    this.map = (x, y) => [(pad + (x - x0) * this.k) * dpr, (pad + (y1 - y) * this.k) * dpr];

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
      const hx = Math.cos(car.psi), hy = -Math.sin(car.psi);    // 화면 y는 아래가 +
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
