// 내비 안 왼쪽 아래의 작은 방향 안내: 다음 코너 세 개를 꺾이는 각도 그대로의 화살표로 순서대로 그린다(24차: 화면을 가려서 내비 안으로 줄임).
// 맨 앞 것에만 거리가 붙고, 지나가면 다음 것이 앞으로 당겨져 온다. 주황은 급커브
const SHOW = 3, wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// 길에서 코너 찾기: [{ i0 시작, mid 가장 급한 곳, i1 끝, ang 꺾이는 각도(도, + 왼쪽), R 가장 급한 반지름 }]
export function findTurns(track) {
  const { samples: S, N, spacing, ix, open } = track, w = Math.max(1, Math.round(6 / spacing)), k = new Float32Array(N), TH = 1 / 260, gap = Math.round(18 / spacing), out = [];
  for (let i = 0; i < N; i++) { let a = 0; for (let j = -w; j <= w; j++) a += S[ix(i + j)].curv; k[i] = a / (2 * w + 1); }
  let st = 0; if (!open) while (st < N && Math.abs(k[st]) > TH) st++; if (st >= N) st = 0;                 // 직선에서 세기 시작해야 한 코너가 둘로 나뉘지 않는다
  let c = null; const end = () => { if (c && Math.abs(c.ang) >= 16) out.push(c); c = null; };
  for (let n = 0; n < N; n++) {
    const i = open ? n : (st + n) % N, v = k[i], sg = Math.sign(v);
    if (Math.abs(v) > TH) {
      if (c && (c.sg !== sg || n - c.n1 > gap)) end();
      if (!c) c = { sg, i0: i, n0: n, n1: n, i1: i, mid: i, m: 0, ang: 0 };
      c.n1 = n; c.i1 = i; c.ang += v * spacing * 57.3; if (Math.abs(v) > c.m) { c.m = Math.abs(v); c.mid = i; }
    } else if (c && n - c.n1 > gap) end();
  }
  end(); for (const q of out) q.R = 1 / q.m; return out.sort((a, b) => a.i0 - b.i0);
}

// 각도대로 꺾인 화살표(36×36 칸). 아래에서 올라와서 꺾인다. 150°가 넘으면 U자
function arrow(ang) {
  const a = Math.min(178, Math.abs(ang)), rad = a * Math.PI / 180, r = a > 120 ? 6.5 : 5, x0 = a > 120 ? 24 : a > 60 ? 21 : 18, P = [[x0, 33]]; let x = x0, y = a > 120 ? 15 : 19, h = 0; P.push([x, y]);
  const n = 10; for (let q = 0; q < n; q++) { h += rad / n; const s = r * rad / n; x -= Math.sin(h - rad / n / 2) * s; y -= Math.cos(h - rad / n / 2) * s; P.push([x, y]); }
  const len = a > 120 ? 9 : 10; x -= Math.sin(h) * len; y -= Math.cos(h) * len; P.push([x, y]); const dx = -Math.sin(h), dy = -Math.cos(h), line = new Path2D(), head = new Path2D();
  P.forEach(([u, v], q) => (q ? line.lineTo(u, v) : line.moveTo(u, v))); head.moveTo(x + dx * 6, y + dy * 6); head.lineTo(x - dy * 5.8, y + dx * 5.8); head.lineTo(x + dy * 5.8, y - dx * 5.8); head.closePath();
  return { line, head, flip: ang < 0 };
}

export class Turns {
  constructor(track) { this.t = track; this.list = findTurns(track); for (const q of this.list) { q.arrow = arrow(q.ang); q.color = q.R < 32 ? '#ff9b52' : '#ffffff'; } this.next = -1; this.slide = 0; this.text = ''; }
  dist(q, idx) { const { N, open, spacing } = this.t, d = q.i0 - idx; return (open ? d : ((d % N) + N) % N) * spacing; }
  // 지금 위치에서 다음 코너 번호. 코너 안에서는 가장 급한 곳을 지날 때까지 그 코너를 보여 준다
  find(idx) { const { N, open } = this.t; let best = -1, bd = 1e9; this.list.forEach((q, k) => { let d = q.mid - idx; if (!open) d = ((d % N) + N) % N; if (d >= 0 && d < bd) { bd = d; best = k; } }); return best; }
  // 내비 그림(g) 위에 그린다. (x, y): 왼쪽 아래 모서리
  draw(g, idx, dt, x, y) {
    const L = this.list, { N, open } = this.t, k = L.length ? this.find(idx) : -1; if (k < 0) { this.next = -1; this.text = ''; return; }
    if (k !== this.next) { this.slide = this.next >= 0 && (this.next + 1) % L.length === k ? 1 : 0; this.next = k; } this.slide = Math.max(0, this.slide - dt / 0.28);
    const n = Math.min(SHOW, open ? L.length - k : L.length), q = L[k], into = ((idx - q.i0) % N + N) % N, inside = open ? idx >= q.i0 : into < ((q.i1 - q.i0) % N + N) % N + 1, d = inside ? 0 : this.dist(q, idx);
    this.text = inside ? '지금' : d >= 1000 ? `${(d / 1000).toFixed(1)}km` : `${Math.max(5, Math.round(d / 5) * 5)}m`; const near = d < 130, H = 28, W = 72 + (n - 1) * 22, e = this.slide * this.slide * (3 - 2 * this.slide);
    g.save(); g.translate(x, y - H); g.fillStyle = 'rgba(8,13,22,0.55)'; g.beginPath(); g.roundRect(0, 0, W, H, 9); g.fill();
    if (near) { g.fillStyle = q.R < 32 ? 'rgba(196,72,34,0.92)' : 'rgba(24,104,214,0.92)'; g.beginPath(); g.roundRect(0, 0, 67, H, 9); g.fill(); }
    const at = (i) => (i <= 0 ? [2, 2, 24, 1] : [50 + i * 22, 6, 17, 0.8 - i * 0.15]);
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1), m = a.map((v, z) => v + (b[z] - v) * e), t = L[(k + i) % L.length], c = t.arrow, f = m[2] / 36;
      g.save(); g.globalAlpha *= m[3]; g.translate(m[0], m[1]); g.scale(f, f); if (c.flip) { g.translate(36, 0); g.scale(-1, 1); } g.strokeStyle = g.fillStyle = i === 0 && near ? '#fff' : t.color; g.lineWidth = i ? 5.6 : 5; g.lineCap = g.lineJoin = 'round'; g.stroke(c.line); g.lineWidth = 1.6; g.fill(c.head); g.stroke(c.head); g.restore();
    }
    g.fillStyle = '#fff'; g.font = '700 13px system-ui, "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.text, 46, H / 2 + 0.5, 38); g.restore();
  }
}
