// 멀티플레이 경기 진행(28차): 출발선에 줄 서기 → 빨간불 다섯 개 → 꺼지면 출발 → 순위 → 결과. 봇 상대도 여기서 달린다
import { Car } from './physics/car.js';
import { collideWalls } from './physics/walls.js';
import { GRIP_ASSIST } from './physics/measure.js';
import { CARS, applyTire } from './data/cars.js';
import { Bot, envelope } from './bot.js';
import { Rivals, FLAG, TAG } from './rivals.js';
import { NF } from './room.js';

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), STEP = 1 / 1000;
const fmt = (t) => (t == null ? '-' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
const HOLD = 2;                                                                        // 부정 출발 벌칙(초)

// k번째 출발 자리. 두 줄로 엇갈려 선다. 서킷은 길에 그려진 출발 칸(stadium.js)에 맞추고, 산길처럼 출발선 앞이 짧으면 간격을 좁힌다
export function gridSlot(track, k, n) {
  const gap = track.open ? clamp((track.startI * track.spacing - 6) / Math.max(1, n - 1), 2.6, 8) : 8, back = (track.open ? 3.2 : 11.4) + k * gap;
  const i = track.open ? Math.max(1, track.startI - Math.round(back / track.spacing)) : track.ix(track.N - Math.round(back / track.spacing)), s = track.samples[i], lat = (k % 2 ? -1 : 1) * (track.open ? clamp(s.hw * 0.45, 1.2, 2.6) : Math.min(3.4, s.hw * 0.5));
  return { i, x: s.x + s.nx * lat, y: s.y + s.ny * lat, z: s.z, psi: Math.atan2(s.ty, s.tx) };
}
// 지나온 길이(표본 수). 출발선을 지난 횟수로 바퀴를 센다. 뒤로 돌아 지나가면 다시 뺀다
class Way {
  constructor(track, i) { this.t = track; this.i = i; this.lap = track.open ? 0 : -1; this.over = 0; }
  go(i, car) {
    const N = this.t.N, p = this.i; this.i = i; let hit = 0; if (this.t.open) { if (p < this.t.finishI && i >= this.t.finishI) hit = 1; } else if (p > N * 0.9 && i < N * 0.1) { this.lap++; hit = 1; } else if (p < N * 0.1 && i > N * 0.9) this.lap--;
    if (hit) { const s = this.t.samples[this.t.open ? this.t.finishI : 0], d = (car.x - s.x) * s.tx + (car.y - s.y) * s.ty, v = Math.max(3, car.vx * s.tx + car.vy * s.ty); this.over = clamp(d / v, -0.1, 0.2); }      // 선을 얼마나 지나서 알아챘는지(초)
    return hit;
  }
  get prog() { return this.t.open ? this.i : this.lap * this.t.N + this.i; }
}

class BotCar {
  constructor(info, track, line, envs, skill) { const p = applyTire({ ...CARS[info.car], tire: { ...CARS[info.car].tire } }, 'semi'); this.id = info.id; this.car = new Car(p); this.bot = new Bot(track, p, { use: skill, line, env: envs[info.car] ||= envelope(p) }); this.track = track; this.idx = 0; this.acc = 0; this.wait = 0.18 + Math.random() * 0.4; this.done = false; this.want = 0; this.lapT = null; this.best = null; }
  place(s) { this.car.reset(s.x, s.y, s.psi); this.car.z = s.z; this.idx = s.i; this.bot.i = s.i; this.way = new Way(this.track, s.i); this.stuck = 0; }
  step(dt, others, race, slot) {
    const { car, bot, track } = this; if (!Number.isFinite(car.x + car.y + car.psi)) this.place(gridSlot(track, 0, 1)); this.idx = track.nearest(car.x, car.y, this.idx);
    // 비켜 가기: 앞에 느린 차가 있으면 자리가 넓은 쪽으로, 나란히 달리면 옆 간격을 지킨다
    const s = track.samples[this.idx], lat = track.lateral(this.idx, car.x, car.y), v = car.speed; let want = 0; const base = bot.line.off[bot.i];
    for (const o of others) { const dx = o.x - car.x, dy = o.y - car.y, al = dx * s.tx + dy * s.ty, la = dx * s.nx + dy * s.ny + lat, dl = la - lat; if (al < -4.5 || al > 7 + v * 0.55 || Math.abs(dl) > 2.6) continue; if (al > 5 && Math.hypot(o.vx, o.vy) > v + 1) continue; const side = Math.abs(al) < 5 ? (dl > 0 ? -1 : 1) : la > 0 ? -1 : 1; want = clamp(la + side * 2.45, -s.hw + 1.2, s.hw - 1.2) - base; if (!want) want = 0.01; break; }
    bot.shift += clamp(want - bot.shift, -3.2 * dt, 3.2 * dt) * (want ? 1 : 0.5); let inp = bot.drive(car, dt); if (this.done) inp = { throttle: v < 14 ? inp.throttle * 0.4 : 0, brake: v > 20 ? 0.35 : track.open ? 0.6 : 0, steer: inp.steer, handbrake: 0 };
    const surf = (i, x, y) => track.surfaceAt(this.idx, x, y), ground = track.hilly ? (x, y, o) => track.groundAt(this.idx, x, y, o) : undefined; this.acc += dt; let n = 0;
    while (this.acc >= STEP && n < 120) { car.step(STEP, inp, GRIP_ASSIST, surf, ground); collideWalls(car, track, this.idx); collideWalls.c.on = false; if (race.hits && !this.done) race.rivals.collide(car, this.id, slot, n * STEP); this.acc -= STEP; n++; } if (n >= 120) this.acc = 0;
    this.stuck = v < 1.5 && !this.done ? this.stuck + dt : 0; if (this.stuck > 4) { const L = bot.line, i = this.idx, w = this.way; car.reset(L.x[i], L.y[i], L.h[i]); car.z = track.samples[i].z; this.stuck = 0; this.way = w; }      // 끼어서 못 움직이면 길 위로
    this.inp = inp;
  }
}

export class Race {
  // g: { params(), lead()(물리에 아직 안 들어간 시간, 초), bot(), bestLine(), note(글, 초), beep(번호), lap(초), finish(), root(장면), renderer, camera }
  constructor(room, cfg, track, world, g) {
    Object.assign(this, { room, cfg, track, world, g }); this.id = room.id; this.hits = cfg.hits; this.total = track.open ? 1 : cfg.laps; this.phase = 'wait'; this.t0 = this.go = Infinity; this.rivals = new Rivals(g.root, track, world.night); this.rivals.on = cfg.hits;
    this.cars = new Map(cfg.cars.map((c, slot) => [c.id, { ...c, slot, color: TAG[c.color % TAG.length], prog: -1e9, hist: [], fin: undefined }])); this.mine = this.cars.get(this.id); this.seq = 0; this.sendT = 0; this.uiT = 0; this.jump = false; this.react = null; this.lapT = null; this.last = this.best = null; this.done = false; this.ghostT = 0; this.bots = []; this.over = false; this.felt = new Map(); this.acks = new Map(); this.car = null;
    for (const c of this.cars.values()) if (c.id !== this.id) this.rivals.add(c.id, { car: c.car, name: c.name, color: c.color, paint: c.paint ? parseInt(c.color.slice(1), 16) : null });
  }
  async prepare() {
    if (this.room.isHost) { const envs = {}; for (const c of this.cfg.cars) if (c.bot) { await new Promise((ok) => setTimeout(ok, 0)); const b = new BotCar(c, this.track, this.g.bestLine(), envs, c.use); this.bots.push(b); this.rivals.map.get(c.id).local = b.car; } }
    const n = this.cfg.cars.length; for (const c of this.cars.values()) { const s = gridSlot(this.track, c.slot, n); if (c.id !== this.id) this.rivals.push(c.id, { t: 0, x: s.x, y: s.y, z: s.z, psi: s.psi, vx: 0, vy: 0, r: 0, steer: 0, flags: 0 }, 0); c.prog = this.track.open ? s.i : s.i - this.track.N; } for (const b of this.bots) b.place(gridSlot(this.track, this.cars.get(b.id).slot, n));
    this.rivals.update(0, 0.016, this.g.camera); await this.rivals.warm(this.g.renderer, this.g.root, this.g.camera);
  }
  // 내 차를 출발 자리에
  place(reset) { const s = gridSlot(this.track, this.mine.slot, this.cfg.cars.length); reset(s); this.way = new Way(this.track, s.i); this.slot = s; $('race').hidden = false; $('podium').hidden = true; $('lights').hidden = true; this.big('다른 사람을 기다리는 중'); this.board(); }
  light(l) { this.t0 = l.at; this.go = l.go; this.phase = 'lights'; this.onN = this.wasOut = undefined; this.big('준비'); $('lights').hidden = false; this.g.note('빨간불 다섯 개가 켜졌다가 한꺼번에 꺼지면 출발! 꺼지기 전에 악셀을 밟으면 2초 늦게 풀려요', 6); }
  big(t, sec = 0) { $('big').textContent = t; this.bigT = sec; }

  // 신호 전에는 차를 붙잡아 둔다. 돌려주는 값: 이번에 쓸 조작(null이면 아직 못 움직임). ms: 이번 화면의 시각. 코드가 도는 순간의 시계를 쓰면 화면마다 1~3ms씩 흔들려서 상대 차가 떨려 보인다
  input(inp, dt, car, ms) {
    const t = this.time = this.room.at(ms), L = $('lights').children;
    if (this.phase === 'lights') {
      const on = clamp(Math.floor(t - this.t0) + 1, 0, 5), out = t >= this.go; if (on !== this.onN || out !== this.wasOut) { for (let i = 0; i < 5; i++) L[i].className = !out && i < on ? 'on' : ''; this.world.signal(out ? 0 : on); if (on !== this.onN && on > 0 && !out) this.g.beep(on); this.onN = on; this.wasOut = out; if (on > 0) this.big(''); }
      // 다섯 개가 다 켜진 뒤 꺼지기 전에 악셀을 밟으면 부정 출발(브레이크나 사이드를 같이 잡고 있으면 괜찮다)
      if (on >= 5 && !out && !this.jump && inp.throttle > 0.3 && inp.brake < 0.2 && inp.handbrake < 0.5 && t > this.t0 + 4.35) { this.jump = true; this.big('부정 출발! 2초 뒤에 풀려요', 3); this.g.beep(-1); }
      if (out) { this.phase = 'run'; this.g.beep(0); $('lights').className = 'out'; setTimeout(() => { $('lights').hidden = true; $('lights').className = ''; for (const e of L) e.className = ''; }, 1400); if (!this.jump) this.big('출발!', 1); this.lapT = this.go; }
    }
    if (this.over && !this.done) { this.done = true; this.g.finish(); }                                 // 경기가 끝났는데 아직 달리는 중이었으면 천천히 세운다
    if (this.phase === 'wait' || this.phase === 'lights' || (this.jump && t < this.go + HOLD)) { const top = this.g.params().redline * 0.72, want = this.g.params().idleRpm + (top - this.g.params().idleRpm) * inp.throttle; car.rpm += (want - car.rpm) * Math.min(1, dt * 7); car.speed = car.forward = 0; return null; }
    if (this.react === null && inp.throttle > 0.3 && !this.jump) { this.react = t - this.go; this.g.note(`출발 반응 ${this.react.toFixed(2)}초`, 2.5); }
    return this.done ? this.cool(inp, car) : inp;
  }
  cool(inp, car) { const b = this.g.bot().drive(car, 0.016), v = car.speed; return { throttle: this.track.open ? 0 : v < 16 ? 0.35 : 0, brake: this.track.open ? (v > 1 ? 0.6 : 0) : v > 24 ? 0.35 : 0, steer: b.steer, handbrake: this.track.open && v < 1 ? 1 : 0 }; }      // 다 달린 뒤에는 스스로 천천히

  // 매 프레임 물리 다음에: 봇, 바퀴 세기, 위치 보내기, 순위
  // 얼마나 빨라지거나 느려지는 중인지(m/s²). 보내 두면 받는 쪽이 늦게 도착한 만큼 더 정확히 이어 그린다. 부딪혀서 확 바뀐 것은 뺀다
  rate(c, car, dt) { if (dt <= 0) return; const v = Math.hypot(car.vx, car.vy), bang = car.jolt !== c.j0 || car.wall.t > (c.w0 ?? 0); c.j0 = car.jolt; c.w0 = car.wall.t; if (bang) { c.v0 = v; return; } const a = c.v0 === undefined || Math.abs(v - c.v0) > 2.5 + 70 * dt ? 0 : clamp((v - c.v0) / dt, -70, 40); c.at = (c.at || 0) + (a - (c.at || 0)) * (1 - Math.exp(-dt / 0.035)); c.v0 = v; }
  tick(dt, car, idx, inp) {
    const now = this.time, run = this.phase === 'run', me = this.mine; this.car = car; this.rate(me, car, dt); this.ghostT = Math.max(0, this.ghostT - dt);
    if (this.bots.length) {
      const p = this.g.params(), cx = (car.a - car.b) / 2, own = { id: this.id, x: car.x + cx * Math.cos(car.psi), y: car.y + cx * Math.sin(car.psi), psi: car.psi, vx: car.vx, vy: car.vy, g: { L: p.length, W: p.width, m: car.mass }, ghost: this.done || this.ghostT > 0 }, rest = this.rivals.list.filter((r) => r.shown).map((r) => Object.assign(r.box(), { id: r.id, ghost: !!(r.s.flags & FLAG.ghost) }));
      for (const b of this.bots) { if (run && now > this.go + b.wait) { b.step(dt, [own, ...rest.filter((o) => o.id !== b.id)], this, this.cars.get(b.id).slot); if (b.way.go(b.idx, b.car) && !b.done) { const t = now - b.way.over; if (b.lapT != null && !this.track.open) { const q = t - b.lapT; if (b.best == null || q < b.best) b.best = q; } b.lapT = t; if (this.track.open || b.way.lap >= this.total) { b.done = true; this.room.finish(b.id, { time: t - this.go, best: b.best }); } } } const c = this.cars.get(b.id); c.prog = b.way.prog; this.rate(c, b.car, dt); this.rivals.push(b.id, this.pack(b.car, b.inp, b.done, now - b.acc, c), now); }
    }
    if (run && this.way.go(idx, car)) this.line(now - this.way.over); me.prog = this.way.prog;
    this.sendT += dt; if (this.sendT > 0.032 || this.rivals.hot) { this.sendT = 0; this.rivals.hot = false; const L = [[this.id, this.pack(car, inp, this.done, now - this.g.lead(), me), me.prog], ...this.bots.map((b) => { const c = this.cars.get(b.id); return [b.id, this.pack(b.car, b.inp, b.done, now - b.acc, c), c.prog]; })], B = L.map(([id, s, prog]) => [id, s.t - this.base(), s.x, s.y, s.z, s.psi, s.vx, s.vy, s.r, s.steer, s.flags, prog, s.at, ...this.told(id)]);
      for (const r of this.rivals.map.values()) if (!r.local) for (const [from, q] of r.pairs) if (now - q.t < 1.5 && B.length < 16) { B.push([-1, q.t - this.base(), from, r.id, q.n, q.vx, q.vy, q.w]); q.sent = true; }      // 내가 민 차들에게 얼마나 밀었는지
      const a = new Float32Array(NF * B.length); B.forEach((v, k) => a.set(v, k * NF)); this.room.sendMove(a); }
    this.rivals.update(now, dt, this.g.camera);
    for (const c of this.cars.values()) { const k = Math.floor(c.prog / 6); if (run && k > (c.k ?? -1e9)) { c.k = k; c.hist[k & 4095] = now; } }
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) $('big').textContent = ''; } this.uiT += dt; if (this.uiT > 0.2) { this.uiT = 0; this.board(); }
  }
  base() { return this.cfg.t0 ??= Math.floor(this.room.now() / 1000) * 1000; }      // 32비트 숫자에 담으려고 시각을 줄인다. 모두 같은 기준(1000초 단위)
  pack(car, inp, done, t, c) { return { t, x: car.x, y: car.y, z: car.z, psi: car.psi, vx: car.vx, vy: car.vy, r: car.r, at: c.at || 0, steer: car.delta || 0, flags: ((inp ? inp.brake > 0.05 && car.dir > 0 : true) ? FLAG.brake : 0) | (car.dir < 0 ? FLAG.reverse : 0) | (car.air ? FLAG.air : 0) | (done || (c === this.mine && this.ghostT > 0) ? FLAG.ghost : 0) | (done ? FLAG.done : 0) | (car.wall.t > 0.05 || t - (car.jolt ?? -9) < 0.3 ? FLAG.jolt : 0) }; }
  when(v, now) { const t = v + this.base(); return t - now > 500 ? t - 1000 : now - t > 500 ? t + 1000 : t; }
  // 누가 민 것을 어디까지 받았는지(출발 칸마다 0~255). 숫자 하나에 세 칸씩 담는다
  told(id) { const k = this.acks.get(id); return k ? [k[0] + k[1] * 256 + k[2] * 65536, k[3] + k[4] * 256 + k[5] * 65536, k[6] + k[7] * 256] : [0, 0, 0]; }
  // 다른 컴퓨터가 '내 차(from)가 네 차(to)를 이만큼 밀었다'고 알려 왔다. 숫자는 경기 내내 더한 값이라 중간에 빠져도 괜찮다. 내 화면에서도 부딪혀서 이미 밀린 만큼은 뺀다
  hit(a) {
    const [, t0, from, to, n, X, Y, W] = a, r = this.rivals.map.get(from), c = this.cars.get(from), b = to === this.id ? null : this.bots.find((q) => q.id === to), car = b ? b.car : this.car; if (!r || r.local || !c || !car || (!b && to !== this.id)) return; const now = this.room.now(), t = this.when(t0, now); if (!(t <= (r.told.get(to) ?? -1e9))) r.told.set(to, t);
    const key = from * 1000 + to, q = this.felt.get(key) || { n: 0, x: 0, y: 0, w: 0 }, d = (n - q.n) & 255; if (!d || d > 127) return; let vx = X - q.x, vy = Y - q.y, w = W - q.w; this.felt.set(key, { n, x: X, y: Y, w: W }); if (!this.acks.has(to)) this.acks.set(to, new Uint8Array(8)); this.acks.get(to)[c.slot] = n;
    if (!this.hits || this.phase !== 'run' || (b ? b.done : this.done || this.ghostT > 0)) return; const v = Math.hypot(vx, vy), m = r.mine.get(to); let k = v > 14 ? 14 / v : 1; if (m && v > 0 && Math.abs(m.t - t) < 0.5) { const u = Math.min(v, m.v); m.v -= u; k *= 1 - u / v; }
    if (v * k > 0.15) car.jolt = this.time; car.vx += vx * k; car.vy += vy * k; car.r = clamp(car.r + clamp(w * k, -3, 3), -6, 6); if (!b && v * k > 0.05) this.g.struck(v * k);
  }
  hear(id, a) { const c = this.cars.get(id); if (!c) return; const now = this.room.now(), t = this.when(a[1], now), [k0, k1, k2] = [a[13], a[14], a[15]]; c.prog = a[11]; this.rivals.push(id, { t: Math.min(t, now + 0.05), x: a[2], y: a[3], z: a[4], psi: a[5], vx: a[6], vy: a[7], r: a[8], steer: a[9], flags: a[10] | 0, at: a[12], ack: (s) => ([k0, k1, k2][(s / 3) | 0] >> (8 * (s % 3))) & 255 }, now); }
  // 내가 결승선(또는 출발선)을 지남
  line(t) {
    if (this.done) return; const lap = this.track.open ? this.total : this.way.lap;
    if (!this.track.open && lap >= 1) { const q = t - this.lapT; this.last = q; if (this.best == null || q < this.best) this.best = q; this.g.lap(q); if (lap < this.total) this.big(lap === this.total - 1 ? '마지막 바퀴' : `${lap + 1}바퀴`, 1.6); } this.lapT = !this.track.open && lap === 0 ? this.go : t;
    if (lap >= this.total) { this.done = true; this.mine.fin = t - this.go; this.room.finish(this.id, { time: t - this.go, best: this.best }); this.big('결승!', 2.2); this.g.finish(); }
  }
  ghost() { this.ghostT = 2; }                                                           // 길로 되돌아온 직후 2초는 부딪히지 않는다
  gone(id) { this.rivals.remove(id); const c = this.cars.get(id); if (c) c.left = true; }
  results(list, end) { for (const r of list) { const c = this.cars.get(r.id); if (c) { c.fin = r.time; c.best = r.best; } } this.final = list; this.over = end; this.board(); if (this.done || end) this.podium(); }

  // ── 화면
  order() { return [...this.cars.values()].filter((c) => !c.left || c.fin !== undefined).sort((a, b) => (a.fin != null || b.fin != null ? (a.fin ?? 1e9) - (b.fin ?? 1e9) : b.prog - a.prog)); }
  // 봇은 방장 컴퓨터에서 달린다. 그래서 방장은 다 끝날 때까지 자리를 지킨다
  get keep() { return this.room.isHost && this.bots.length > 0 && this.done && !this.over; }
  clock() { const run = this.phase === 'run' && !this.done && this.lapT != null; $('rNow').textContent = run ? fmt(Math.max(0, this.time - this.lapT)) : this.done ? fmt(this.last ?? this.mine.fin) : '-'; $('rBest').textContent = fmt(this.best); }
  board() {
    let L = this.order(); const all = L.length, pos = L.indexOf(this.mine) + 1, now = this.room.now(); $('rPos').textContent = pos; $('rOf').textContent = `/${all}`; $('rLap').textContent = this.track.open ? '도착점까지' : `랩 ${clamp(this.way ? this.way.lap + 1 : 1, 1, this.total)}/${this.total}`;
    const head = L[0], box = $('rList'); let from = 0; if (document.body.classList.contains('mapLeft') && all > 3) { from = clamp(pos - 2, 0, all - 3); L = L.slice(from, from + 3); }      // 차 안에서 전체 맵이 왼쪽에 오는 차는 자리가 좁아서 내 앞뒤만 보여 준다
    while (box.children.length < L.length) { const e = document.createElement('li'); e.append(document.createElement('i'), document.createElement('span'), document.createElement('em')); box.append(e); } while (box.children.length > L.length) box.lastChild.remove();
    L.forEach((c, q) => { const i = from + q, e = box.children[q], [dot, n, gap] = e.children; e.className = c === this.mine ? 'me' : ''; dot.style.background = c.color; if (n.textContent !== c.name) n.textContent = c.name; let g = ''; if (this.phase === 'run' || this.over) { if (c.fin != null) g = i ? `+${(c.fin - head.fin).toFixed(1)}` : fmt(c.fin); else if (c.fin === null) g = '중단'; else if (i && head.k != null && c.k != null && c.k >= 0) { const at = head.hist[c.k & 4095], mine = c.hist[c.k & 4095]; if (at && mine && mine >= at && mine - at < 600) g = `+${(mine - at).toFixed(1)}`; } } if (gap.textContent !== g) gap.textContent = g; });
  }
  podium() {
    const L = this.order(), box = $('podList'); box.textContent = ''; $('podTitle').textContent = this.mine.fin == null ? '경기 끝' : `${L.indexOf(this.mine) + 1}위!`; $('podSub').textContent = this.over ? (this.room.isHost ? '대기실에서 바로 다시 시작할 수 있어요' : '방장이 다시 시작하면 또 달려요') : this.keep ? '봇은 방장 컴퓨터에서 달려요. 다 들어올 때까지 잠깐만 기다려 주세요' : '아직 달리는 차가 있어요'; $('podBack').disabled = this.keep;
    L.forEach((c, i) => { const e = document.createElement('li'); if (c === this.mine) e.className = 'me'; const a = document.createElement('b'); a.textContent = c.fin === undefined && !this.over ? '–' : i + 1; const d = document.createElement('i'); d.style.background = c.color; const n = document.createElement('span'); n.textContent = c.name; const k = document.createElement('small'); k.textContent = CARS[c.car].short; n.append(k); const t = document.createElement('em'); t.textContent = c.fin != null ? (i ? `+${(c.fin - L[0].fin).toFixed(3)}` : fmt(c.fin)) : this.over ? '중단' : '달리는 중'; const q = document.createElement('u'); q.textContent = c.best ? `최고 랩 ${fmt(c.best)}` : ''; e.append(a, d, n, t, q); box.append(e); }); $('podium').hidden = false;
  }
  dispose() { this.world.signal(0); this.rivals.dispose(); for (const i of ['race', 'lights', 'podium']) $(i).hidden = true; $('big').textContent = ''; $('rList').textContent = ''; }
}
