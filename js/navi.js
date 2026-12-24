// 화면 위쪽에 겹쳐 뜨는 반투명 내비게이션 지도
// 차 내비처럼 내가 가는 쪽이 늘 위를 향하고, 멀수록 작아지게 기울여서 앞길이 어디로 꺾이는지 보여준다.
// 지도의 방향은 차 머리가 아니라 '길 방향'에 맞춘다: 드리프트로 차가 크게 돌아가도 지도가 같이 빙글 돌지 않게.
const TILT = 0.72, STEP = 6;                          // 기울기, 길을 몇 m 간격으로 그릴지

export class Navi {
  constructor(canvas, track, w = 320, h = 176) {
    this.c = canvas; this.t = track;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    this.g = canvas.getContext('2d'); this.dpr = dpr; this.w = w; this.h = h; this.yaw = null; this.S = 1;
    // 길을 6m 간격으로 줄이고 폭은 조금 넓게(작은 지도에서도 잘 보이게)
    const n = this.n = Math.max(8, Math.round(track.length / STEP)), W = Math.max(track.half * 1.35, 6.5);
    this.p = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const s = track.samples[Math.min(track.N - 1, Math.floor(i * track.N / n))]; this.p.set([s.x + s.nx * W, s.y + s.ny * W, s.x - s.nx * W, s.y - s.ny * W], i * 4); }
    this.sx = new Float32Array(n * 2); this.sy = new Float32Array(n * 2); this.ok = new Uint8Array(n);
  }

  // car: { x, y, psi, speed }, idx: 지금 트랙 위치, turns: 다음 코너 화살표(왼쪽 아래에 작게)
  draw(car, idx, dt, turns = null) {
    const { g, t, w, h, n, p } = this, N = t.N, open = !!t.open;
    let tx = 0, ty = 0;
    for (const m of [0, 6, 14]) { const k = idx + Math.round(m / t.spacing), s = t.samples[open ? Math.min(N - 1, k) : k % N]; tx += s.tx; ty += s.ty; }
    const goal = Math.atan2(ty, tx);
    if (this.yaw === null) this.yaw = goal;
    let d = goal - this.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    this.yaw += d * (1 - Math.exp(-dt * 5));
    const want = 1.45 - 0.85 * Math.min(1, car.speed / 72);                    // 빠를수록 더 멀리 보여준다
    this.S += (want - this.S) * (1 - Math.exp(-dt * 1.5));
    const S = this.S, base = h - 30, D = (base - 14) / (S * TILT), cs = Math.cos(this.yaw), sn = Math.sin(this.yaw), cx = w / 2;
    // 바닥 좌표 → 화면(원근)
    for (let i = 0; i < n; i++) {
      let good = 1;
      for (let e = 0; e < 2; e++) {
        const dx = p[i * 4 + e * 2] - car.x, dy = p[i * 4 + e * 2 + 1] - car.y, f = dx * cs + dy * sn, r = dx * sn - dy * cs;
        if (f < -60 || f > D * 14 || Math.abs(r) > 900) { good = 0; break; }
        const z = 1 + f / D;
        this.sx[i * 2 + e] = cx + r * S / z; this.sy[i * 2 + e] = base - f * S * TILT / z;
      }
      this.ok[i] = good;
    }
    const at = Math.floor(idx * n / N), ahead = Math.min(n - 1, Math.round(700 / STEP));
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath(); g.roundRect(0, 0, w, h, 16); g.clip();
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, 'rgba(10,16,26,0.15)'); bg.addColorStop(0.35, 'rgba(10,16,26,0.62)'); bg.addColorStop(1, 'rgba(10,16,26,0.72)');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const strip = (from, count, fill, line, lw) => {                           // 길 띠: 네모 조각을 이어 그린다
      g.beginPath();
      for (let q = 0; q < count; q++) {
        let i = from + q, j = i + 1;
        if (open) { if (i < 0 || j >= n) continue; } else { i = ((i % n) + n) % n; j = (i + 1) % n; }
        if (!this.ok[i] || !this.ok[j]) continue;
        const { sx, sy } = this;
        g.moveTo(sx[i * 2], sy[i * 2]); g.lineTo(sx[j * 2], sy[j * 2]); g.lineTo(sx[j * 2 + 1], sy[j * 2 + 1]); g.lineTo(sx[i * 2 + 1], sy[i * 2 + 1]); g.closePath();
      }
      if (line) { g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
      g.fillStyle = fill; g.fill();
    };
    strip(at - n, n * 2 > 3000 ? 3000 : open ? n * 2 : n, 'rgba(190,202,220,0.34)', null, 0);        // 나머지 길은 흐리게
    strip(at - 2, ahead + 2, '#2f9bff', 'rgba(255,255,255,0.92)', 3);                    // 앞으로 갈 길(약 700m)
    strip(at - 2, ahead + 2, '#2f9bff', '#2f9bff', 0.8);
    // 출발선·도착선
    for (const i of open ? [0, n - 1] : [0]) if (this.ok[i]) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(this.sx[i * 2], this.sy[i * 2]); g.lineTo(this.sx[i * 2 + 1], this.sy[i * 2 + 1]); g.stroke(); g.setLineDash([]); }
    // 내 차
    const a = this.yaw - car.psi;                                               // + 면 오른쪽으로 돌아가 있음
    g.translate(cx, base); g.scale(1, 0.86); g.rotate(a);
    g.beginPath(); g.moveTo(0, -15); g.lineTo(10.5, 11); g.lineTo(0, 5.5); g.lineTo(-10.5, 11); g.closePath();
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#111'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(); g.fill();
    g.restore();
    if (turns) turns.draw(g, idx, dt, 8, h - 8);
    if (open) { const left = (N - 1 - idx) * t.spacing; g.font = '600 12px system-ui, "Malgun Gothic", sans-serif'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = '#eef0f4'; g.fillText(left > 950 ? `도착까지 ${(left / 1000).toFixed(1)}km` : `도착까지 ${Math.max(0, Math.round(left / 10) * 10)}m`, w - 12, h - 12); }
  }
}
