// 코너 찾기 + 추천 드리프트 속도
// ─────────────────────────────────────────────
// 드리프트로 도는 원의 크기는 핸들보다 속도가 정한다(반경 ∝ 속도²). 그래서 코너마다 맞는 속도가 있다.
// 1) 트랙의 굽은 정도(곡률)를 훑어서 코너의 시작·끝·방향·반경을 찾고
// 2) 지금 차·타이어로 드리프트 원을 몇 번 돌려 봐서 "속도 → 원 반경" 표를 만든 다음
// 3) 코너 반경에 맞는 속도를 그 표에서 거꾸로 찾는다. 차나 타이어가 바뀌면 표를 다시 만든다.
import { Car } from './physics/car.js';
import { KEY_STEER } from './keyboard.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 트랙에서 코너 찾기 → [{ i0, i1, dir(+1 왼쪽), angle(rad), len(m), R(가운데 80%의 평균 반경), Rmin, tightEnd }]
export function findCorners(track) {
  const { samples: S, N } = track;
  const sp = track.length / N;
  const w = Math.max(1, Math.round(6 / sp));
  const k = new Float32Array(N);                       // 곡률을 앞뒤 6m씩 고르게
  for (let i = 0; i < N; i++) { let a = 0; for (let j = -w; j <= w; j++) a += S[(i + j + N) % N].curv; k[i] = a / (2 * w + 1); }
  const TH = 1 / 130;
  let start = 0;
  while (start < N && Math.abs(k[start]) > TH) start++;          // 직선에서 시작해야 한 코너가 둘로 안 쪼개진다
  const seg = [];
  let cur = null;
  for (let n = 0; n < N; n++) {
    const i = (start + n) % N, sg = Math.sign(k[i]);
    if (Math.abs(k[i]) > TH) {
      if (cur && cur.dir === sg && n - cur.n1 <= 14 / sp) cur.n1 = n;     // 같은 방향이 금방 이어지면 한 코너
      else { if (cur) seg.push(cur); cur = { dir: sg, n0: n, n1: n }; }
    }
  }
  if (cur) seg.push(cur);
  const out = [];
  for (const c of seg) {
    let ang = 0;
    const acc = [];
    for (let n = c.n0; n <= c.n1; n++) { ang += Math.max(0, k[(start + n) % N] * c.dir) * sp; acc.push(ang); }
    if (ang < 22 * Math.PI / 180) continue;             // 살짝 굽은 길은 코너로 안 친다
    const a10 = acc.findIndex((v) => v >= ang * 0.1), a90 = acc.findIndex((v) => v >= ang * 0.9);
    const R = Math.max(1, a90 - a10) * sp / (ang * 0.8);
    let Rmin = Infinity, RminEnd = Infinity;
    for (let n = c.n0; n <= c.n1; n++) {
      const r = 1 / Math.max(1e-4, k[(start + n) % N] * c.dir);
      Rmin = Math.min(Rmin, r);
      if (acc[n - c.n0] > ang * 0.65) RminEnd = Math.min(RminEnd, r);
    }
    out.push({
      i0: (start + c.n0) % N, i1: (start + c.n1) % N, dir: c.dir, angle: ang, len: (c.n1 - c.n0 + 1) * sp,
      R, Rmin, tightEnd: RminEnd < R * 0.6 && ang > 1.6,      // 끝에서 확 좁아지는 코너
    });
  }
  return out;
}

// 속도별 드리프트 원 반경 표. 한 번에 다 계산하면 화면이 멈칫하니 tick()마다 한 속도씩 돌린다.
const SPEEDS = [35, 45, 55, 65, 75, 85, 95, 105, 115];
const FLAT = { mu: 1, roll: 1, name: 'asphalt' };
export class DriftTable {
  constructor(params, assists) { this.reset(params, assists); }
  reset(params, assists) {
    // 달리는 중 설정이 바뀌어도 섞이지 않게 복사본으로 계산
    this.p = { ...params, tire: { ...params.tire } };
    this.a = { ...assists };
    this.rows = []; this.k = 0; this.ready = false; this.slides = 0; this.none = false;     // none: 드리프트가 이어지지 않는 차(4륜 GR 야리스·란에보)
  }
  tick() {
    if (this.ready) return;
    const kmh = SPEEDS[this.k++], v0 = kmh / 3.6, p = this.p, car = new Car(p), DT = 1 / 1000;
    car.vx = v0;
    for (const w of car.wheels) w.omega = v0 / p.wheelRadius;
    let g = 1;
    while (g < p.gears.length && v0 / p.wheelRadius * p.gears[g - 1] * p.finalDrive * 9.55 > p.redline * 0.8) g++;
    car.gear = g;
    let ph = null, sumA = 0, sumS = 0, spin = false, slip = 0, cnt = 0;
    for (let i = 0; i < 4500; i++) {
      const t = i * DT;
      car.step(DT, { throttle: t > 0.8 ? 1 : 0.3, brake: 0, handbrake: t > 0.5 && t < 0.8 ? 1 : 0, steer: Math.min(KEY_STEER, t * 1.5) }, this.a, () => FLAT);      // 기본 핸들(절반) 기준. Shift를 누르면 이보다 더 안쪽으로 돈다
      if (Math.abs(car.lateral) > Math.abs(car.forward) * 3 && car.speed > 3) { spin = true; break; }
      if (t > 1.8) {
        slip += Math.abs(Math.atan2(car.lateral, Math.max(1, car.forward))); cnt++;
        const h = Math.atan2(car.vy, car.vx);
        if (ph !== null) { let d = h - ph; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; sumA += Math.abs(d); sumS += car.speed * DT; }
        ph = h;
      }
    }
    const R = spin || sumA < 0.3 ? null : sumS / sumA;
    const prev = this.rows[this.rows.length - 1];
    if (R && (!prev || R > prev.R)) this.rows.push({ v: v0, R });          // 원이 더 커지는 동안만(너무 빨라 속도를 잃는 구간 제외)
    if (cnt && slip / cnt > 9 * Math.PI / 180) this.slides++;
    if (this.k >= SPEEDS.length) { this.ready = true; this.none = this.slides < SPEEDS.length / 2; }
  }
  // 반경 R(m)에 맞는 드리프트 진입 속도(m/s)
  speedFor(R) {
    const t = this.rows;
    if (!t.length) return null;
    if (R <= t[0].R) return t[0].v * Math.sqrt(R / t[0].R);
    for (let i = 1; i < t.length; i++) if (R <= t[i].R) return t[i - 1].v + (t[i].v - t[i - 1].v) * (R - t[i - 1].R) / (t[i].R - t[i - 1].R);
    const l = t[t.length - 1];
    return l.v * Math.sqrt(Math.min(1.3, R / l.R));
  }
  // 코너에 추천하는 진입 속도(m/s). 짧게 꺾이는 코너는 드리프트가 자리 잡기 전에 끝나서 조금 느리게 들어가야 맞는다.
  // 원을 딱 맞게 도는 속도보다 7% 느리게 추천한다(조금 빨라도 바깥 벽까지 여유가 남게).
  // mu: 그 코너 노면(마른 아스팔트 1). 미끄러운 길은 같은 원을 돌려면 더 느려야 한다(속도² ∝ 그립)
  forCorner(c, mu = 1) {
    const v = this.speedFor(c.R);
    return v == null ? null : v * Math.sqrt(mu) * 0.93 * clamp(0.82 + 0.18 * (c.angle * 180 / Math.PI - 45) / 75, 0.82, 1);
  }
}

// 화면 위쪽 '다음 코너' 안내: 방향·꺾이는 정도(화살표) + 추천 드리프트 속도 + 지금 속도와 비교
export class CornerHint {
  constructor(el, track) {
    this.el = el;
    this.track = track;
    this.corners = findCorners(track).filter((c) => c.angle > 35 * Math.PI / 180);
    this.arrow = el.querySelector('.cArrow');
    this.main = el.querySelector('.cMain');
    this.tip = el.querySelector('.cTip');
    this.shown = null;
  }
  // idx: 지금 트랙 위치, kmh: 지금 속도, table: DriftTable(드리프트 모드), plan: 봇의 속도 계획(그립 모드)
  update(idx, kmh, table, plan) {
    const { N } = this.track, sp = this.track.length / N;
    let best = null, bestD = Infinity;
    for (const c of this.corners) {
      const len = (c.i1 - c.i0 + N) % N, into = (idx - c.i0 + N) % N;
      const d = into <= len * 0.35 ? -into * sp : ((c.i0 - idx + N) % N) * sp;     // 코너 앞 35%까지는 그 코너를 계속 보여준다
      if (d < bestD) { bestD = d; best = c; }
    }
    const range = Math.min(200, Math.max(70, kmh / 3.6 * 4.5));                    // 약 4.5초 앞에서부터
    let v = null;
    if (best && bestD < range) v = plan ? this.slowest(best, plan) : table.forCorner(best, this.muAt(best));
    if (v == null) { if (!this.el.hidden) this.el.hidden = true; this.shown = null; return; }
    if (this.shown !== best) { this.shown = best; this.arrow.innerHTML = arrowSvg(best.dir, best.angle); }
    this.el.hidden = false;
    const k = v * 3.6;
    let st;
    if (plan) {                                                                     // 그립 모드: 코너에서 버틸 수 있는 속도와 브레이크 시점
      this.main.textContent = `코너 ${Math.round(k / 5) * 5}`;
      const now = Math.min(plan.v[idx], plan.v[(idx + 4) % N]) * 3.6;
      st = kmh > now * 1.05 + 2 ? 'fast' : kmh > k * 1.12 + 4 ? 'good' : 'slow';
      this.tip.textContent = st === 'fast' ? '브레이크!' : st === 'good' ? '곧 브레이크' : '그대로 통과';
      this.el.dataset.state = st === 'fast' ? 'fast' : st === 'good' ? 'slow' : 'good';
      return;
    }
    const lo = Math.round(k * 0.95 / 5) * 5, hi = Math.max(lo + 5, Math.round(k * 1.05 / 5) * 5);
    this.main.textContent = `드리프트 ${lo}~${hi}`;
    st = kmh > hi + 3 ? 'fast' : kmh < lo - 4 ? 'slow' : 'good';
    this.el.dataset.state = st;
    this.tip.textContent = st === 'fast' ? '줄이세요' : st === 'slow' ? '더 빨라도 돼요' : bestD < 14 ? '지금 사이드!' : '딱 좋아요';
  }
  // 그 코너에서 가장 느린 지점의 속도
  slowest(c, plan) { let m = Infinity; for (let i = c.i0, n = 0; n < this.track.N; n++) { m = Math.min(m, plan.v[i]); if (i === c.i1) break; i = (i + 1) % this.track.N; } return m; }
  // 코너 한가운데 노면의 미끄러운 정도
  muAt(c) { const { N, samples } = this.track, i = (c.i0 + (((c.i1 - c.i0 + N) % N) >> 1)) % N, s = samples[i], f = this.track.surfaceAt(i, s.x, s.y); return f.mu * (f.loose ? 0.5 + f.loose * 0.5 : 1); }
}

// 꺾이는 각도만큼 휘는 화살표
function arrowSvg(dir, angle) {
  const a = clamp(angle, 0.7, Math.PI * 0.95), r = 11;
  const pts = [[0, 14], [0, 0]];
  for (let i = 1; i <= 14; i++) { const t = a * i / 14; pts.push([-r + r * Math.cos(t), -r * Math.sin(t)]); }
  const e = pts[pts.length - 1], hx = -Math.sin(a), hy = -Math.cos(a);          // 끝에서의 진행 방향
  e[0] += hx * 3; e[1] += hy * 3;
  const head = [[e[0] + hx * 7, e[1] + hy * 7], [e[0] - hy * 6, e[1] + hx * 6], [e[0] + hy * 6, e[1] - hx * 6]];
  const m = (p) => `${(p[0] * dir + dir * 11).toFixed(1)},${p[1].toFixed(1)}`;      // 오른쪽 코너는 좌우로 뒤집는다
  return `<svg viewBox="-20 -24 40 42" width="44" height="46" aria-hidden="true"><polyline points="${pts.map(m).join(' ')}" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><polygon points="${head.map(m).join(' ')}" fill="currentColor"/></svg>`;
}
