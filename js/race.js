// 멀티플레이 경기 진행(28차): 출발선에 줄 서기 → 빨간불 다섯 개 → 꺼지면 출발 → 순위 → 결과. 봇 상대도 여기서 달린다
import { CARS } from './data/cars.js';
import { Driver, slipstream } from './bot.js';
import { Rivals, FLAG, TAG } from './rivals.js';
import { NF, RULES } from './room.js';

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (t) => (t == null ? '-' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
const HOLD = 2;                                                                        // 부정 출발 벌칙(초)

// k번째 출발 자리. 두 줄로 엇갈려 선다. 서킷은 길에 그려진 출발 칸(stadium.js)에 맞추고, 산길처럼 출발선 앞이 짧으면 간격을 좁힌다
export function gridSlot(track, k, n) {
  const gap = track.open ? clamp((track.startI * track.spacing - 6) / Math.max(1, n - 1), 2.6, 8) : 8, back = (track.open ? 3.2 : 11.4) + k * gap;
  const i = track.open ? Math.max(1, track.startI - Math.round(back / track.spacing)) : track.ix(track.N - Math.round(back / track.spacing)), s = track.samples[i], lat = (k % 2 ? -1 : 1) * (track.open ? clamp(s.hw * 0.45, 1.2, 3.0) : Math.min(4.2, s.hw * 0.5));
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

// 심판(33차). 룰은 방장이 고른다(room.js의 RULES). 자기 컴퓨터에서 달리는 차(내 차, 방장이면 봇도)가 한 일만 스스로 벌칙을 매기고, 위치 소식에 실어 모두에게 알린다. 벌칙은 결승 기록에 더하는 초
const FREE = 3, WHY = ['', '트랙 이탈', 'R 누르기', '세게 박기'], HOW = ['', '뒤에서 박음', '앞으로 끼어듦', '옆으로 파고듦', '곧은 길에서 급정거'], HOWME = ['', '내가 뒤에서 박았어요', '내가 앞으로 끼어들었어요', '내가 옆으로 파고들었어요', '곧은 길에서 갑자기 멈췄어요'];
export class Judge {
  constructor(rules, track, mine, say) { this.on = new Set(rules || []); this.any = this.on.size > 0; this.track = track; this.mine = mine; this.say = say; this.log = new Map(); this.last = new Map(); this.past = new Map(); this.line = null; }
  of(id) { let c = this.log.get(id); if (!c) this.log.set(id, (c = { pen: 0, warn: 0, why: 0, how: 0, out: 0, inn: 0, hurt: -99, away: false })); return c; }
  add(id, sec, why, how = 0) { const c = this.of(id); c.pen = Math.min(250, c.pen + sec); c.why = why; c.how = how; this.say(id, `+${sec}초`, WHY[why], true, how); }
  // 트랙 이탈: 네 바퀴가 모두 흰 선 밖으로 0.3초 넘게 나가면 한 번. 남에게 밀린 뒤 3초 안에 나간 것은 세지 않는다. 0.5초 넘게 돌아와 있어야 다음을 센다
  limits(id, dt, car, idx, now) {
    if (!this.on.has('off')) return; const c = this.of(id), t = this.track, hw = t.samples[idx].hw, p = car.p, C = Math.cos(car.psi), S = Math.sin(car.psi); let m = 1e9;
    for (const [x, y] of [[car.a, p.trackF / 2], [car.a, -p.trackF / 2], [-car.b, p.trackR / 2], [-car.b, -p.trackR / 2]]) m = Math.min(m, Math.abs(t.lateral(idx, car.x + x * C - y * S, car.y + x * S + y * C)));
    if (m > hw + 0.05 && car.speed > 6) { c.out += dt; c.inn = 0; if (c.out < 0.3 || c.away) return; c.away = true; if (now - c.hurt < 3) this.say(id, '밀려서 나간 건 빼요', '', false); else if (++c.warn > FREE) this.add(id, 5, 1); else this.say(id, `경고 ${c.warn}/${FREE}`, WHY[1], false); }
    else if (m <= hw) { c.out = 0; c.inn += dt; if (c.inn > 0.5) c.away = false; }
  }
  // R로 되돌아옴. 남에게 박힌 뒤 6초 안이면 봐준다
  back(id, now) { if (!this.on.has('back')) return; if (now - this.of(id).hurt < 6) this.say(id, '박혀서 누른 R은 빼요', '', false); else this.add(id, 5, 2); }
  // 달리는 모든 차가 최근 1.3초 동안 옆으로 어디에 있었고 얼마나 빨랐는지 적어 둔다. 갑자기 옮겨진 차(R 등)는 새로 적는다
  see(id, now, idx, lat, v) { let H = this.past.get(id); if (!H) this.past.set(id, (H = [])); const p = H[H.length - 1]; if (p && (now - p.t > 0.5 || Math.abs(lat - p.lat) > 2.5 || (Math.abs(idx - p.idx) > 14 && Math.abs(idx - p.idx) < this.track.N - 14))) H.length = 0; H.push({ t: now, idx, lat, v }); while (H.length > 2 && H[1].t < now - 1.3) H.shift(); }
  // T초 전 모습. 그만큼 오래된 기록이 없으면 있는 것 가운데 가장 오래된 것
  then(id, t) { const H = this.past.get(id); if (!H || !H.length) return null; let q = H[0]; for (const h of H) if (h.t <= t) q = h; else break; return q; }
  // 두 차가 부딪힘. a, b: { id, x, y, L, W, vx, vy(부딪히기 직전) }, nx·ny: a가 밀려나는 쪽. 누가 부딪히게 만들었는지 가린다(34차)
  // - 앞뒤로 닿음: 뒤차. 다만 앞차가 1초 안에 뒤차 앞으로 끼어들었거나(코너에서 원래 라인대로 간 만큼은 뺀다), 곧은 길에서 갑자기 세게 멈췄으면 앞차
  // - 나란히 닿음: 상대 쪽으로 더 많이 다가간 차. 둘이 비슷하게 다가갔으면 벌칙 없음
  // 살짝 닿은 것(시속 15km 아래)도 벌칙이 없다
  crash(a, b, nx, ny, idx, now) {
    if (!this.any) return; const c = -((a.vx - b.vx) * nx + (a.vy - b.vy) * ny); if (c < 2) return; const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`, was = this.last.get(key) ?? -99; this.last.set(key, now); if (now - was < 3) return;
    const [bad, how] = this.blame(a, b, nx, ny, idx, now), hard = c >= 4 && this.on.has('ram'); if (!bad) { if (hard) for (const q of [a, b]) this.say(q.id, '벌칙 없음', '둘이 같이 다가갔어요', false); return; }
    this.of((bad === a ? b : a).id).hurt = now; if (hard && this.mine(bad.id)) this.add(bad.id, c >= 11 ? 10 : 5, 3, how);
  }
  // 돌려주는 값: [잘못한 차, 까닭(HOW 번호)]. 가리기 어려우면 [null, 0]
  blame(a, b, nx, ny, idx, now) {
    const t = this.track, s = t.samples[idx], along = (q) => (q.x - s.x) * s.tx + (q.y - s.y) * s.ty, side = (q) => (q.x - s.x) * s.nx + (q.y - s.y) * s.ny, vl = (q) => q.vx * s.nx + q.vy * s.ny, ds = along(a) - along(b), len = ((a.L || 4.4) + (b.L || 4.4)) / 2, wide = ((a.W || 1.9) + (b.W || 1.9)) / 2, al = Math.abs(nx * s.tx + ny * s.ty), ac = Math.abs(nx * s.nx + ny * s.ny);
    if (Math.abs(ds) > len * 0.62 || al > ac * 0.8) {
      const [r, f] = ds < 0 ? [a, b] : [b, a], hr = this.then(r.id, now - 1), hf = this.then(f.id, now - 1), old = hr && hf && now - hf.t > 0.25 && now - hr.t > 0.25, y0r = old ? hr.lat : side(r) - vl(r) * 0.5, y0f = old ? hf.lat : side(f) - vl(f) * 0.5, g = Math.sign(y0r - y0f) || 1, bend = t.samples[t.ix(idx + Math.round(10 / t.spacing))].curv, off = this.line && old && Math.abs(bend) > 1 / 200 && bend * g > 0 ? this.line.off : null;      // g: 앞차에서 볼 때 뒤차가 있던 쪽. 뒤차가 코너 안쪽에 있었으면, 앞차가 원래 라인대로 꺾어 들어간 만큼은 끼어든 것이 아니다
      const own = off ? Math.max(0, (off[t.ix(idx + Math.round(along(f) / t.spacing))] - off[t.ix(hf.idx)]) * g) : 0, mf = (side(f) - y0f) * g - own, mr = -(side(r) - y0r) * g; if (Math.abs(y0r - y0f) > wide * 0.85 && mf > 0.8 && mf > mr + 0.4) return [f, 2];
      const v = Math.hypot(f.vx, f.vy), q = this.then(f.id, now - 0.8); if (q && now - q.t > 0.4 && q.v > 12 && (q.v - v) / (now - q.t) > 8.5) { let k = 0; const n = Math.round((20 + q.v * q.v / 18) / t.spacing); for (let i = -4; i < n; i += 2) k = Math.max(k, Math.abs(t.samples[t.open ? Math.min(t.N - 1, Math.max(0, idx + i)) : t.ix(idx + i)].curv)); if (k < 1 / 180) return [f, 4]; }
      return [r, 1];
    }
    const g = Math.sign(side(b) - side(a)) || 1, ha = this.then(a.id, now - 0.7), hb = this.then(b.id, now - 0.7), T = ha && hb ? now - Math.max(ha.t, hb.t) : 0, pa = vl(a) * g, pb = -vl(b) * g, ma = T > 0.25 ? (side(a) - ha.lat) * g / (now - ha.t) : pa, mb = T > 0.25 ? -(side(b) - hb.lat) * g / (now - hb.t) : pb, d = (ma - mb + pa - pb) / 2;      // 0.7초 동안의 평균과 닿는 순간을 반씩
    return d > 0.8 ? [a, 3] : d < -0.8 ? [b, 3] : [null, 0];
  }
}

export class Race {
  // g: { spark(닿은 자리, 밀리는 쪽, 속도, 세기), chat()(봇이 하려는 일을 보일지), params(), lead()(물리에 아직 안 들어간 시간, 초), bot(), bestLine(), note(글, 초), beep(번호), lap(초), finish(), root(장면), renderer, camera }
  constructor(room, cfg, track, world, g) {
    Object.assign(this, { room, cfg, track, world, g }); this.id = room.id; this.hits = cfg.hits; this.total = track.open ? 1 : cfg.laps; this.phase = 'wait'; this.t0 = this.go = Infinity; this.rivals = new Rivals(g.root, track, world.night); this.rivals.on = cfg.hits;
    this.cars = new Map(cfg.cars.map((c, slot) => [c.id, { ...c, slot, color: TAG[c.color % TAG.length], prog: -1e9, hist: [], fin: undefined }])); this.mine = this.cars.get(this.id); this.seq = 0; this.sendT = 0; this.uiT = 0; this.jump = false; this.react = null; this.lapT = null; this.last = this.best = null; this.done = false; this.ghostT = 0; this.bots = []; this.over = false; this.felt = new Map(); this.acks = new Map(); this.car = null;
    this.judge = new Judge(cfg.rules, track, (id) => id === this.id || this.bots.some((b) => b.id === id), (...q) => this.call(...q)); this.rivals.onHit = (id, car, r, k, u, v) => { g.spark(car.x + k[0], car.y + k[1], car.z, k[2], k[3], (u[0] + u[2]) / 2, (u[1] + u[3]) / 2, v); if (this.phase === 'run') this.judge.crash({ id, x: car.x, y: car.y, vx: u[0], vy: u[1], L: car.p.length, W: car.p.width }, { id: r.id, x: r.x, y: r.y, vx: u[2], vy: u[3], L: r.g.L, W: r.g.W }, k[2], k[3], r.idx, this.time); };
    this.traffic = g.traffic || null; if (this.traffic) { this.traffic.mode(room.isHost ? 'host' : 'guest', cfg.seed || 0); if (room.isHost) { this.R = []; room.extra = (key) => this.traffic.records(key, this.time, this.base(), this.R); } }      // 고속도로: 다른 차들은 방장 컴퓨터가 움직이고 모두에게 알려 준다
    for (const c of this.cars.values()) if (c.id !== this.id) this.rivals.add(c.id, { car: c.car, name: c.name, color: c.color, paint: c.paint ? parseInt(c.color.slice(1), 16) : null });
  }
  async prepare() {
    if (this.judge.on.has('ram')) this.judge.line = this.g.bestLine();
    if (this.room.isHost) { const envs = {}; for (const c of this.cfg.cars) if (c.bot) { await new Promise((ok) => setTimeout(ok, 0)); const b = new Driver(c, this.track, this.g.bestLine(), envs); this.bots.push(b); const r = this.rivals.map.get(c.id); r.local = b.car; r.drv = b; } }
    const n = this.cfg.cars.length; for (const c of this.cars.values()) { const s = gridSlot(this.track, c.slot, n); if (c.id !== this.id) this.rivals.push(c.id, { t: 0, x: s.x, y: s.y, z: s.z, psi: s.psi, vx: 0, vy: 0, r: 0, steer: 0, flags: 0 }, 0); c.prog = this.track.open ? s.i : s.i - this.track.N; } for (const b of this.bots) { const s = gridSlot(this.track, this.cars.get(b.id).slot, n); b.place(s); b.way = new Way(this.track, s.i); }
    this.rivals.update(0, 0.016, this.g.camera); await this.rivals.warm(this.g.renderer, this.g.root, this.g.camera);
  }
  // 내 차를 출발 자리에
  place(reset) { const s = gridSlot(this.track, this.mine.slot, this.cfg.cars.length); reset(s); this.way = new Way(this.track, s.i); this.slot = s; $('race').hidden = false; $('podium').hidden = true; $('lights').hidden = true; this.big('다른 사람을 기다리는 중'); this.board(); }
  light(l) { this.t0 = l.at; this.go = l.go; this.phase = 'lights'; if (this.traffic && this.room.isHost) { this.traffic.slow = this.traffic.calm = true; this.traffic.reset(this.track.startI * this.track.spacing, 45); } this.onN = this.wasOut = undefined; this.big('준비'); $('lights').hidden = false; this.g.note('빨간불 다섯 개가 켜졌다가 한꺼번에 꺼지면 출발! 꺼지기 전에 악셀을 밟으면 2초 늦게 풀려요', 6); if (this.judge.any) this.flash(`룰: ${this.cfg.rules.map((k) => RULES[k].name).join(' · ')}`, '', 7); }
  big(t, sec = 0) { $('big').textContent = t; this.bigT = sec; }
  flash(t, cls = '', sec = 3.2) { const e = $('judge'); e.textContent = t; e.className = cls; this.flashT = sec; }
  // 심판이 알림: 내 것은 크게, 다른 차의 벌칙은 작게
  call(id, a, b, bad, how = 0) { if (id === this.id) { this.flash([a, b, HOWME[how]].filter(Boolean).join(' · '), bad ? 'bad' : 'warn', how ? 4.5 : 3.2); this.g.beep(bad ? -1 : 1); } else if (bad) this.told2(id, a, HOW[how] || b); this.uiT = 9; }
  told2(id, a, b) { const c = this.cars.get(id); if (c && !this.done) this.g.note(`${c.name} ${a} · ${b}`, 3); }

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
    const rest = this.rivals.list.filter((r) => r.shown).map((r) => Object.assign(r.box(), { id: r.id, drv: r.drv, ghost: !!(r.s.flags & FLAG.ghost) })); this.rivals.chat = this.g.chat(); car.tow = run && !this.done ? slipstream(car, rest) : 0; this.towT = car.tow > 0.08 ? Math.min(1, (this.towT || 0) + dt) : Math.max(0, (this.towT || 0) - dt * 2); if (car.tow > 0.08) $('rTow').textContent = `−${Math.round(car.tow * 100)}%`; $('race').classList.toggle('towing', this.towT > 0.35);      // 앞차 바로 뒤면 공기 저항이 준다
    if (this.bots.length) {
      const p = this.g.params(), cx = (car.a - car.b) / 2, own = { id: this.id, x: car.x + cx * Math.cos(car.psi), y: car.y + cx * Math.sin(car.psi), psi: car.psi, vx: car.vx, vy: car.vy, g: { L: p.length, W: p.width, m: car.mass }, ghost: this.done || this.ghostT > 0 };
      for (const b of this.bots) { if (run && now > this.go + b.wait) { b.step(dt, [own, ...rest.filter((o) => o.id !== b.id), ...(this.traffic ? this.traffic.boxes(b.idx * this.track.spacing, 55 + b.car.speed ** 2 / 11) : [])], this, this.cars.get(b.id).slot); if (b.way.go(b.idx, b.car) && !b.done) { const t = now - b.way.over; if (b.lapT != null && !this.track.open) { const q = t - b.lapT; if (b.best == null || q < b.best) b.best = q; } b.lapT = t; if (this.track.open || b.way.lap >= this.total) { b.done = true; const P = this.judge.of(b.id).pen; this.room.finish(b.id, { time: t - this.go + P, best: b.best, pen: P }); } } if (this.judge.any && !b.done) { this.judge.limits(b.id, dt, b.car, b.idx, now); if ((b.tele || 0) > (b.tele0 || 0)) this.judge.back(b.id, now); b.tele0 = b.tele; } } const c = this.cars.get(b.id); c.prog = b.way.prog; c.pen = this.judge.of(b.id).pen; this.rivals.map.get(b.id).think(run && !b.done ? b.mood : 0); this.rate(c, b.car, dt); this.rivals.push(b.id, this.pack(b.car, b.inp, b.done, now - b.acc, c), now); }
    }
    if (run && this.way.go(idx, car)) this.line(now - this.way.over); me.prog = this.way.prog; if (run && !this.done && this.judge.any) this.judge.limits(this.id, dt, car, idx, now); me.pen = this.judge.of(this.id).pen;
    this.sendT += dt; if (this.sendT > 0.032 || this.rivals.hot) { this.sendT = 0; this.rivals.hot = false; const L = [[this.id, this.pack(car, inp, this.done, now - this.g.lead(), me), me.prog], ...this.bots.map((b) => { const c = this.cars.get(b.id); return [b.id, this.pack(b.car, b.inp, b.done, now - b.acc, c), c.prog]; })], B = L.map(([id, s, prog]) => [id, s.t - this.base(), s.x, s.y, s.z, s.psi, s.vx, s.vy, s.r, s.steer, s.flags, prog, s.at, ...this.told(id)]);
      for (const r of this.rivals.map.values()) if (!r.local) for (const [from, q] of r.pairs) if (now - q.t < 1.5 && B.length < 16) { B.push([-1, q.t - this.base(), from, r.id, q.n, q.vx, q.vy, q.w]); q.sent = true; }      // 내가 민 차들에게 얼마나 밀었는지
      if (this.traffic && !this.room.isHost) B.push(...this.traffic.pushes(now, this.base(), this.id));
      const a = new Float32Array(NF * B.length); B.forEach((v, k) => a.set(v, k * NF)); this.room.sendMove(a); }
    this.rivals.update(now, dt, this.g.camera); if (run && this.judge.any) { const see = (id, i, c) => this.judge.see(id, now, i, this.track.lateral(i, c.x, c.y), Math.hypot(c.vx, c.vy)); see(this.id, idx, car); for (const r of this.rivals.list) if (r.shown) see(r.id, r.idx, r); }
    for (const c of this.cars.values()) { const k = Math.floor(c.prog / 6); if (run && k > (c.k ?? -1e9)) { c.k = k; c.hist[k & 4095] = now; } }
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) $('big').textContent = ''; } if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) $('judge').textContent = ''; } this.uiT += dt; if (this.uiT > 0.2) { this.uiT = 0; this.board(); }
  }
  base() { return this.cfg.t0 ??= Math.floor(this.room.now() / 1000) * 1000; }      // 32비트 숫자에 담으려고 시각을 줄인다. 모두 같은 기준(1000초 단위)
  pack(car, inp, done, t, c) { return { t, x: car.x, y: car.y, z: car.z, psi: car.psi, vx: car.vx, vy: car.vy, r: car.r, at: c.at || 0, steer: car.delta || 0, flags: ((inp ? inp.brake > 0.05 && car.dir > 0 : true) ? FLAG.brake : 0) | (car.dir < 0 ? FLAG.reverse : 0) | (car.air ? FLAG.air : 0) | (done || (c === this.mine && this.ghostT > 0) ? FLAG.ghost : 0) | (done ? FLAG.done : 0) | (car.wall.t > 0.05 || t - (car.jolt ?? -9) < 0.3 ? FLAG.jolt : 0) | this.extra(c) }; }
  // 위치 소식의 표시 칸 남는 자리에 벌칙(초), 까닭, 봇이 하려는 일을 같이 싣는다
  extra(c) { const j = this.judge.of(c.id), b = this.bots.length && c !== this.mine ? this.bots.find((q) => q.id === c.id) : null; return (j.pen << 6) | (j.why << 14) | ((b && !b.done && this.phase === 'run' ? b.mood : 0) << 16) | (j.how << 20); }
  when(v, now) { const t = v + this.base(); return t - now > 500 ? t - 1000 : now - t > 500 ? t + 1000 : t; }
  // 누가 민 것을 어디까지 받았는지(출발 칸마다 0~255). 숫자 하나에 세 칸씩 담는다
  told(id) { const k = this.acks.get(id); return k ? [k[0] + k[1] * 256 + k[2] * 65536, k[3] + k[4] * 256 + k[5] * 65536, k[6] + k[7] * 256] : [0, 0, 0]; }
  // 다른 컴퓨터가 '내 차(from)가 네 차(to)를 이만큼 밀었다'고 알려 왔다. 숫자는 경기 내내 더한 값이라 중간에 빠져도 괜찮다. 내 화면에서도 부딪혀서 이미 밀린 만큼은 뺀다
  hit(a) {
    if (a[3] >= 1000) { if (this.traffic) this.traffic.shoved(a); return; } const [, t0, from, to, n, X, Y, W] = a, r = this.rivals.map.get(from), c = this.cars.get(from), b = to === this.id ? null : this.bots.find((q) => q.id === to), car = b ? b.car : this.car; if (!r || r.local || !c || !car || (!b && to !== this.id)) return; const now = this.room.now(), t = this.when(t0, now); if (!(t <= (r.told.get(to) ?? -1e9))) r.told.set(to, t);
    const key = from * 1000 + to, q = this.felt.get(key) || { n: 0, x: 0, y: 0, w: 0 }, d = (n - q.n) & 255; if (!d || d > 127) return; let vx = X - q.x, vy = Y - q.y, w = W - q.w; this.felt.set(key, { n, x: X, y: Y, w: W }); if (!this.acks.has(to)) this.acks.set(to, new Uint8Array(8)); this.acks.get(to)[c.slot] = n;
    if (!this.hits || this.phase !== 'run' || (b ? b.done : this.done || this.ghostT > 0)) return; const v = Math.hypot(vx, vy), m = r.mine.get(to); let k = v > 14 ? 14 / v : 1; if (m && v > 0 && Math.abs(m.t - t) < 0.5) { const u = Math.min(v, m.v); m.v -= u; k *= 1 - u / v; }
    if (v * k > 0.15) car.jolt = this.time; car.vx += vx * k; car.vy += vy * k; car.r = clamp(car.r + clamp(w * k, -3, 3), -6, 6); if (!b && v * k > 0.05) { this.g.struck(v * k); if (v * k > 0.5) this.g.spark(car.x - vx / v * 1.9, car.y - vy / v * 1.9, car.z, vx / v, vy / v, car.vx, car.vy, v * k); }
  }
  hear(id, a) { const c = this.cars.get(id); if (!c) return; const F = a[10] | 0, pen = (F >> 6) & 255, r = this.rivals.map.get(id); if (r) r.think((F >> 16) & 15); if (pen > (c.pen || 0) && c.fin == null) this.told2(id, `+${pen - (c.pen || 0)}초`, HOW[(F >> 20) & 7] || WHY[(F >> 14) & 3]); c.pen = Math.max(c.pen || 0, pen); const now = this.room.now(), t = this.when(a[1], now), [k0, k1, k2] = [a[13], a[14], a[15]]; c.prog = a[11]; this.rivals.push(id, { t: Math.min(t, now + 0.05), x: a[2], y: a[3], z: a[4], psi: a[5], vx: a[6], vy: a[7], r: a[8], steer: a[9], flags: F & 63, at: a[12], ack: (s) => ([k0, k1, k2][(s / 3) | 0] >> (8 * (s % 3))) & 255 }, now); }
  // 방장이 보낸 고속도로의 다른 차들
  others(a) { const now = this.time; if (this.traffic) { this.traffic.lag = 0.15 + clamp((this.room.rtt ?? 200) / 2000, 0, 0.4); this.traffic.take(a, this.when(a[1], now), now); } }
  // 고속도로의 다른 차들이 살펴볼, 달리는 차들(방장만). s: 길을 따라 몇 m, lat: 옆, far: 다른 컴퓨터에서 달리는 차인지
  drivers(car, idx) {
    if (!this.traffic || !this.room.isHost) return; const t = this.track, now = this.time, at = (c, i, far) => { const q = t.samples[i], x = c.x - q.x, y = c.y - q.y; return { s: i * t.spacing + x * q.tx + y * q.ty, lat: x * q.nx + y * q.ny, v: c.vx * q.tx + c.vy * q.ty, far }; };
    this.traffic.slow = now < this.go; this.traffic.calm = now < this.go + 8; const L = [at(car, idx, false)]; for (const r of this.rivals.list) if (r.drv) L.push(at(r.drv.car, r.drv.idx, false)); else if (r.shown) L.push(at(r, r.idx, true)); return (this.R = L);
  }
  // 내가 결승선(또는 출발선)을 지남
  line(t) {
    if (this.done) return; const lap = this.track.open ? this.total : this.way.lap;
    if (!this.track.open && lap >= 1) { const q = t - this.lapT; this.last = q; if (this.best == null || q < this.best) this.best = q; this.g.lap(q); if (lap < this.total) this.big(lap === this.total - 1 ? '마지막 바퀴' : `${lap + 1}바퀴`, 1.6); } this.lapT = !this.track.open && lap === 0 ? this.go : t;
    if (lap >= this.total) { const P = this.judge.of(this.id).pen; this.done = true; this.mine.fin = t - this.go + P; this.room.finish(this.id, { time: t - this.go + P, best: this.best, pen: P }); this.big('결승!', 2.2); this.g.finish(); }
  }
  // 상대 차가 옆으로 미끄러지면 뒷바퀴에서 연기와 자국(32차). 가까운 네 대까지만. put(바퀴 이름, x, y, z, 가는 방향, 세기, 바퀴 폭)
  slides(put) {
    let n = 0; for (const r of this.rivals.list) {
      if (!r.shown) continue; const c = Math.cos(r.psi), s = Math.sin(r.psi), u = r.vx * c + r.vy * s, q = -r.vx * s + r.vy * c - r.b * r.w, v = Math.hypot(u, q), a = Math.atan2(Math.abs(q), Math.max(3, Math.abs(u))), k = r.d < 90 && v > 5 && n < 4 ? clamp((a - 0.17) / 0.4, 0, 1) : 0; if (k > 0) n++; else if (!r.slid) continue; r.slid = k > 0;
      for (const e of [-1, 1]) { const t = e * r.p.trackR / 2; put(`${r.id}|${e}`, r.x - r.b * c - t * s, r.y - r.b * s + t * c, r.z, (u * c - q * s) / (v || 1), (u * s + q * c) / (v || 1), k, r.p.tireWidthR ?? r.p.tireWidth, r); }
    }
  }
  ghost() { this.ghostT = 2; if (this.phase === 'run' && !this.done) this.judge.back(this.id, this.time); }                                                           // 길로 되돌아온 직후 2초는 부딪히지 않는다
  gone(id) { this.rivals.remove(id); const c = this.cars.get(id); if (c) c.left = true; }
  results(list, end) { for (const r of list) { const c = this.cars.get(r.id); if (c) { c.fin = r.time; c.best = r.best; if (r.pen) c.pen = r.pen; } } this.final = list; this.over = end; this.board(); if (this.done || end) this.podium(); }

  // ── 화면
  order() { return [...this.cars.values()].filter((c) => !c.left || c.fin !== undefined).sort((a, b) => (a.fin != null || b.fin != null ? (a.fin ?? 1e9) - (b.fin ?? 1e9) : b.prog - a.prog)); }
  // 봇은 방장 컴퓨터에서 달린다. 그래서 방장은 다 끝날 때까지 자리를 지킨다
  get keep() { return this.room.isHost && this.bots.length > 0 && this.done && !this.over; }
  clock() { const run = this.phase === 'run' && !this.done && this.lapT != null; $('rNow').textContent = run ? fmt(Math.max(0, this.time - this.lapT)) : this.done ? fmt(this.last ?? this.mine.fin) : '-'; $('rBest').textContent = fmt(this.best); }
  board() {
    let L = this.order(); const all = L.length, pos = L.indexOf(this.mine) + 1, now = this.room.now(); $('rPos').textContent = pos; $('rOf').textContent = `/${all}`; $('rLap').textContent = this.track.open ? '도착점까지' : `랩 ${clamp(this.way ? this.way.lap + 1 : 1, 1, this.total)}/${this.total}`;
    const head = L[0], box = $('rList'); let from = 0; if (document.body.classList.contains('mapLeft') && all > 3) { from = clamp(pos - 2, 0, all - 3); L = L.slice(from, from + 3); }      // 차 안에서 전체 맵이 왼쪽에 오는 차는 자리가 좁아서 내 앞뒤만 보여 준다
    while (box.children.length < L.length) { const e = document.createElement('li'); e.append(document.createElement('i'), document.createElement('span'), document.createElement('u'), document.createElement('em')); box.append(e); } while (box.children.length > L.length) box.lastChild.remove();
    L.forEach((c, q) => { const i = from + q, e = box.children[q], [dot, n, pen, gap] = e.children; e.className = c === this.mine ? 'me' : ''; dot.style.background = c.color; if (n.textContent !== c.name) n.textContent = c.name; let g = ''; if (this.phase === 'run' || this.over) { if (c.fin != null) g = i ? `+${(c.fin - head.fin).toFixed(1)}` : fmt(c.fin); else if (c.fin === null) g = '중단'; else if (i && head.k != null && c.k != null && c.k >= 0) { const at = head.hist[c.k & 4095], mine = c.hist[c.k & 4095]; if (at && mine && mine >= at && mine - at < 600) g = `+${(mine - at).toFixed(1)}`; } } if (gap.textContent !== g) gap.textContent = g; const w = c.pen ? `+${c.pen}초` : ''; if (pen.textContent !== w) pen.textContent = w; });
  }
  podium() {
    const L = this.order(), box = $('podList'); box.textContent = ''; $('podTitle').textContent = this.mine.fin == null ? '경기 끝' : `${L.indexOf(this.mine) + 1}위!`; $('podSub').textContent = this.over ? (this.room.isHost ? '대기실에서 바로 다시 시작할 수 있어요' : '방장이 다시 시작하면 또 달려요') : this.keep ? '봇은 방장 컴퓨터에서 달려요. 다 들어올 때까지 잠깐만 기다려 주세요' : this.mine.pen ? `벌칙 ${this.mine.pen}초를 더한 기록이에요. 다른 차가 다 들어와야 순위가 정해져요` : '아직 달리는 차가 있어요'; $('podBack').disabled = this.keep;
    L.forEach((c, i) => { const e = document.createElement('li'); if (c === this.mine) e.className = 'me'; const a = document.createElement('b'); a.textContent = c.fin === undefined && !this.over ? '–' : i + 1; const d = document.createElement('i'); d.style.background = c.color; const n = document.createElement('span'); n.textContent = c.name; const k = document.createElement('small'); k.textContent = CARS[c.car].short; n.append(k); const t = document.createElement('em'); t.textContent = c.fin != null ? (i ? `+${(c.fin - L[0].fin).toFixed(3)}` : fmt(c.fin)) : this.over ? '중단' : '달리는 중'; const q = document.createElement('u'); q.textContent = [c.pen ? `벌칙 +${c.pen}초` : '', c.best ? `최고 랩 ${fmt(c.best)}` : ''].filter(Boolean).join(' · '); e.append(a, d, n, t, q); box.append(e); }); $('podium').hidden = false;
  }
  dispose() { if (this.traffic) this.traffic.mode(null); this.room.extra = null; this.world.signal(0); this.rivals.dispose(); for (const i of ['race', 'lights', 'podium']) $(i).hidden = true; $('race').classList.remove('towing'); $('big').textContent = ''; $('judge').textContent = ''; $('rList').textContent = ''; }
}
