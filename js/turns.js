// 내비 아래의 방향 안내: 다음 코너들을 꺾이는 각도 그대로의 화살표로 순서대로 보여 준다.
// 가까워지면 맨 앞 것이 커지고, 지나가면 사라지면서 다음 것이 앞으로 당겨진다.
const SHOW = 4, wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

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

// 각도대로 꺾인 화살표(SVG). 아래에서 올라와서 꺾인다. 150°가 넘으면 U자
function arrow(ang) {
  const L = ang > 0, a = Math.min(178, Math.abs(ang)), rad = a * Math.PI / 180, r = a > 120 ? 6.5 : 5, x0 = a > 120 ? 24 : a > 60 ? 21 : 18, P = [[x0, 33]]; let x = x0, y = a > 120 ? 15 : 19, h = 0; P.push([x, y]);
  const n = 10; for (let q = 0; q < n; q++) { h += rad / n; const s = r * rad / n; x -= Math.sin(h - rad / n / 2) * s; y -= Math.cos(h - rad / n / 2) * s; P.push([x, y]); }
  const len = a > 120 ? 9 : 10; x -= Math.sin(h) * len; y -= Math.cos(h) * len; P.push([x, y]); const dx = -Math.sin(h), dy = -Math.cos(h), tip = [x + dx * 6, y + dy * 6], b = [x - dy * 5.4, y + dx * 5.4], c = [x + dy * 5.4, y - dx * 5.4];
  const f = (p) => p.map((v) => v.toFixed(1)).join(','); return `<svg viewBox="0 0 36 36"${L ? '' : ' style="transform:scaleX(-1)"'} aria-hidden="true"><polyline points="${P.map(f).join(' ')}" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linejoin="round" stroke-linecap="round"/><polygon points="${f(tip)} ${f(b)} ${f(c)}" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
const word = (q) => { const a = Math.abs(q.ang), s = q.ang > 0 ? '좌' : '우'; return a > 145 && q.R < 40 ? `${s} 헤어핀` : a > 100 ? `${s} 크게` : q.R < 30 ? `${s} 급커브` : a < 32 ? `${s} 살짝` : `${s}회전`; };

export class Turns {
  constructor(el, track) { this.el = el; this.t = track; this.list = findTurns(track); this.next = -1; this.chips = []; el.textContent = ''; }
  dist(q, idx) { const { N, open, spacing } = this.t, d = q.i0 - idx; return (open ? d : ((d % N) + N) % N) * spacing; }
  // 지금 위치에서 다음 코너 번호. 코너 안에서는 가장 급한 곳을 지날 때까지 그 코너를 보여 준다
  find(idx) { const { N, open } = this.t; let best = -1, bd = 1e9; this.list.forEach((q, k) => { let d = q.mid - idx; if (!open) d = ((d % N) + N) % N; if (d >= 0 && d < bd) { bd = d; best = k; } }); return best; }
  chip(k) { const q = this.list[k], e = document.createElement('div'); e.className = 'turn'; e.innerHTML = `${arrow(q.ang)}<b></b><span>${word(q)}</span>`; e.dataset.s = q.R < 32 ? 'hard' : q.R < 90 ? 'mid' : 'easy'; return { k, e, b: e.querySelector('b') }; }
  update(idx) {
    const L = this.list; if (!L.length) return; const k = this.find(idx), n = Math.min(SHOW, this.t.open ? L.length - Math.max(k, 0) : L.length); if (k < 0) { this.el.textContent = ''; this.chips = []; this.next = -1; return; }
    if (k !== this.next) {
      const shift = this.chips.length && this.chips.findIndex((c) => c.k === k);
      if (shift === 1) { const old = this.chips.shift(); old.e.classList.add('gone'); setTimeout(() => old.e.remove(), 260); }      // 한 칸 당겨 온다
      else { this.el.textContent = ''; this.chips = []; }
      while (this.chips.length < n) { const c = this.chip((k + this.chips.length) % L.length); this.chips.push(c); this.el.append(c.e); }
      this.next = k;
    }
    this.chips.forEach((c, i) => { const q = L[c.k], N = this.t.N, inside = i === 0 && (this.t.open ? idx >= q.i0 : ((idx - q.i0) % N + N) % N < ((q.i1 - q.i0) % N + N) % N + 1), d = inside ? 0 : this.dist(q, idx); const txt = inside ? '지금' : d >= 1000 ? `${(d / 1000).toFixed(1)}km` : `${Math.max(5, Math.round(d / 5) * 5)}m`; if (c.txt !== txt) { c.txt = txt; c.b.textContent = txt; } c.e.classList.toggle('now', i === 0 && d < 170); c.e.classList.toggle('first', i === 0); });
  }
}
