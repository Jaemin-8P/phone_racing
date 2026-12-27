// 화면 위쪽에 겹쳐 뜨는 반투명 내비게이션 지도
// 차 내비처럼 내가 가는 쪽이 늘 위를 향하고, 멀수록 작아지게 기울여서 앞길이 어디로 꺾이는지 보여준다.
// 지도의 방향은 차 머리가 아니라 '길 방향'에 맞춘다: 드리프트로 차가 크게 돌아가도 지도가 같이 빙글 돌지 않게.
const TILT = 0.72, STEP = 6;                          // 기울기, 길을 몇 m 간격으로 그릴지

export class Navi {
  constructor(canvas, track, w = 320, h = 176) {
    this.c = canvas; this.t = track;
    this.g = canvas.getContext('2d'); this.w = w; this.h = h; this.yaw = null; this.S = 1; this.resize(1);
    // 길을 6m 간격으로 줄이고 폭은 조금 넓게(작은 지도에서도 잘 보이게)
    const n = this.n = Math.max(8, Math.round(track.length / STEP)), W = Math.max(track.half * 1.35, 6.5);
    this.p = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const s = track.samples[Math.min(track.N - 1, Math.floor(i * track.N / n))]; this.p.set([s.x + s.nx * W, s.y + s.ny * W, s.x - s.nx * W, s.y - s.ny * W], i * 4); }
    this.sx = new Float32Array(n * 2); this.sy = new Float32Array(n * 2); this.ok = new Uint8Array(n);
  }

  // 크기 배율(설정). 그림은 320×176 기준으로 그리고 통째로 늘리거나 줄인다
  resize(k) { const d = Math.min(2, window.devicePixelRatio || 1) * k, c = this.c; this.dpr = d; c.width = Math.round(this.w * d); c.height = Math.round(this.h * d); c.style.width = `${Math.round(this.w * k)}px`; c.style.height = `${Math.round(this.h * k)}px`; }

  // 1초에 30번만 다시 그린다(눈에는 똑같고, 그래픽이 일을 반만 한다)
  tick(car, idx, dt, turns, flat = false) { this.flat = flat; this.lag = (this.lag || 0) + dt; if (this.lag < 1 / 32) return; const d = this.lag; this.lag = 0; this.draw(car, idx, d, turns); }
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
    const { sx, sy, ok } = this, far = D * 9;
    for (let i = 0; i < n; i++) {
      const o = i * 4, mx = (p[o] + p[o + 2]) / 2 - car.x, my = (p[o + 1] + p[o + 3]) / 2 - car.y, f0 = mx * cs + my * sn; ok[i] = 0; if (f0 < -55 || f0 > far || Math.abs(mx * sn - my * cs) > 900) continue;
      ok[i] = 1; for (let e = 0; e < 2; e++) { const dx = p[o + e * 2] - car.x, dy = p[o + e * 2 + 1] - car.y, f = Math.max(-62, dx * cs + dy * sn), r = dx * sn - dy * cs, z = 1 + f / D; sx[i * 2 + e] = cx + r * S / z; sy[i * 2 + e] = base - f * S * TILT / z; }
    }
    const at = Math.floor(idx * n / N), ahead = Math.min(n - 1, Math.round(700 / STEP));
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h); if (this.flat) { this.text(g, idx, dt, turns); return; }      // 위에서 보는 시점: 도는 지도는 빼고 코너 화살표와 남은 거리만
    g.save();
    g.beginPath(); g.roundRect(0, 0, w, h, 16); g.clip();
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, 'rgba(10,16,26,0.15)'); bg.addColorStop(0.35, 'rgba(10,16,26,0.62)'); bg.addColorStop(1, 'rgba(10,16,26,0.72)');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // 길 띠: 이어진 구간마다 왼쪽 가장자리로 갔다가 오른쪽 가장자리로 돌아오는 다각형 하나. line이면 두 가장자리에 선을 긋는다
    const strip = (from, count, fill, line, lw) => {
      const runs = []; let run = null;
      for (let q = 0; q <= count; q++) { let i = from + q; if (open) { if (i < 0 || i >= n) { run = null; continue; } } else i = ((i % n) + n) % n; if (!ok[i]) { run = null; continue; } if (!run) runs.push(run = []); run.push(i); }
      if (line) { g.beginPath(); for (const r of runs) for (const e of [0, 1]) r.forEach((i, k) => (k ? g.lineTo(sx[i * 2 + e], sy[i * 2 + e]) : g.moveTo(sx[i * 2 + e], sy[i * 2 + e]))); g.strokeStyle = line; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
      g.beginPath(); for (const r of runs) { if (r.length < 2) continue; r.forEach((i, k) => (k ? g.lineTo(sx[i * 2], sy[i * 2]) : g.moveTo(sx[i * 2], sy[i * 2]))); for (let k = r.length - 1; k >= 0; k--) g.lineTo(sx[r[k] * 2 + 1], sy[r[k] * 2 + 1]); g.closePath(); } g.fillStyle = fill; g.fill();
    };
    if (open) strip(0, n - 1, 'rgba(190,202,220,0.34)', null, 0); else strip(at, n, 'rgba(190,202,220,0.34)', null, 0);        // 나머지 길은 흐리게
    strip(at - 2, ahead + 2, '#2f9bff', 'rgba(255,255,255,0.92)', 3.4);                    // 앞으로 갈 길(약 700m)
    // 출발선·도착선
    for (const i of open ? [0, n - 1] : [0]) if (this.ok[i]) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(this.sx[i * 2], this.sy[i * 2]); g.lineTo(this.sx[i * 2 + 1], this.sy[i * 2 + 1]); g.stroke(); g.setLineDash([]); }
    // 내 차
    const a = this.yaw - car.psi;                                               // + 면 오른쪽으로 돌아가 있음
    g.translate(cx, base); g.scale(1, 0.86); g.rotate(a);
    g.beginPath(); g.moveTo(0, -15); g.lineTo(10.5, 11); g.lineTo(0, 5.5); g.lineTo(-10.5, 11); g.closePath();
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#111'; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(); g.fill();
    g.restore();
    this.text(g, idx, dt, turns);
  }
  text(g, idx, dt, turns) {
    const { w, t } = this, N = t.N, open = !!t.open, h = this.flat ? 46 : this.h; if (turns) turns.draw(g, idx, dt, this.flat ? (open ? 44 : w / 2 - 58) : 8, h - 8);      // 위에서 볼 때는 차를 가리지 않게 맨 위에
    if (open) { const left = (N - 1 - idx) * t.spacing; g.font = '600 12px system-ui, "Malgun Gothic", sans-serif'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = '#eef0f4'; g.fillText(left > 950 ? `도착까지 ${(left / 1000).toFixed(1)}km` : `도착까지 ${Math.max(0, Math.round(left / 10) * 10)}m`, w - 12, h - 12); }
  }
}
