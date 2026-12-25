// 멀티플레이 방(28차). 한 명이 방장이고 나머지는 방장에게 연결한다. 무료 중개 서버는 처음에 서로를 찾을 때만 쓰고, 달리는 자료는 컴퓨터끼리 직접 오간다.
// 두 길로 보낸다: 순서와 도착이 보장되는 길(대기실·시작 신호·결과), 늦은 것은 버리는 빠른 길(차 위치, 초당 30번)
import { CARS } from './data/cars.js';
import { MAPS } from './data/maps.js';

const PREFIX = 'phoneracer-room-v1-', ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', VER = 28, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const MAX = 8, NF = 12;                                                         // 최대 인원, 차 하나의 위치 자료 칸 수
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 10);
export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);
const DEF = { map: 'practice', laps: 3, wx: 'real', time: 'real', hits: true, cls: 'all', bots: 0, level: 1 };

export class Room {
  // on: { room(state), go(cfg), light({ at, go }), res(list, end), state(id, 위치), gone(id), closed(글), note(글), ranks(목록) }
  constructor(on) { this.on = on; this.peer = null; this.conns = new Map(); this.state = null; this.id = -1; this.isHost = false; this.off = 0; this.rtt = null; this.syncs = []; this.next = 1; this.lastOrder = []; }
  get open() { return !!this.state; }
  get me() { return this.state && this.state.players.find((p) => p.id === this.id); }
  now() { return this.at(performance.now()); }                                          // 방 시계(초): 모두 방장 시계에 맞춘다
  at(ms) { return (ms + this.off) / 1000; }

  // ── 방 만들기·들어가기
  make(id) { const o = window.PR_PEER || undefined; return id ? new Peer(id, o) : new Peer(undefined, o); }
  create(me, set = {}) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error('연결 도구를 못 불러왔어요. 인터넷을 확인하고 새로고침해 주세요.')); this.leave(true);
    return new Promise((ok, no) => {
      let tries = 0; const go = () => {
        let code = ''; for (let i = 0; i < 4; i++) code += ABC[Math.floor(Math.random() * ABC.length)]; const p = this.peer = this.make(PREFIX + code); let done = false;
        const bad = setTimeout(() => { if (!done) { p.destroy(); no(new Error('연결 서버가 대답하지 않아요. 잠깐 뒤에 다시 해 주세요.')); } }, 15000);
        p.on('open', () => { done = true; clearTimeout(bad); this.isHost = true; this.id = 0; this.off = 0; this.next = 1; this.state = { ...DEF, ...set, code, phase: 'lobby', n: 0, players: [{ id: 0, name: cleanName(me.name) || '방장', car: me.car, mode: me.mode, color: 0, ready: true, host: true, in: true, ping: 0 }] }; this.beatAt = 0; this.timer = setInterval(() => this.tick(), 500); this.sync(); ok(code); });
        p.on('connection', (c) => this.welcome(c));
        p.on('error', (e) => { if (e.type === 'unavailable-id' && tries++ < 5) { clearTimeout(bad); p.destroy(); go(); } else if (!done) { clearTimeout(bad); no(new Error(`방을 못 만들었어요 (${e.type})`)); } });
        p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 1500); });
      }; go();
    });
  }
  join(code, me) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error('연결 도구를 못 불러왔어요. 인터넷을 확인하고 새로고침해 주세요.')); this.leave(true); code = cleanCode(code);
    return new Promise((ok, no) => {
      const p = this.peer = this.make(); let done = false; const fail = (t) => { if (done) return; done = true; clearTimeout(bad); p.destroy(); this.peer = null; no(new Error(t)); };
      const bad = setTimeout(() => fail('방에 연결하지 못했어요. 코드를 다시 확인하거나, 둘 다 같은 와이파이나 폰 핫스팟에 연결해 보세요.'), 20000);
      p.on('error', (e) => fail(e.type === 'peer-unavailable' ? '그런 방이 없어요. 코드를 다시 확인해 주세요.' : `연결 오류 (${e.type})`));
      p.on('open', () => {
        const c = p.connect(PREFIX + code, { reliable: true, serialization: 'json' }); this.host = c;
        c.on('open', () => { this.fast(c); c.send({ t: 'hi', v: VER, me: { ...me, name: cleanName(me.name) } }); });
        c.on('data', (d) => {
          if (!d || typeof d !== 'object') return; c.last = performance.now();
          if (d.t === 'you') { this.id = d.id; this.isHost = false; this.syncs = []; }
          else if (d.t === 'no') { const why = { full: `방이 꽉 찼어요(최대 ${MAX}명)`, version: '게임 버전이 달라요. 둘 다 새로고침(Ctrl+Shift+R)해 주세요.', kick: '방장이 방에서 내보냈어요' }[d.why] || '들어갈 수 없어요'; if (done) this.lost(why); else fail(why); }
          else if (d.t === 'room') { this.state = d.s; if (!done) { done = true; clearTimeout(bad); this.beatAt = 0; this.timer = setInterval(() => this.tick(), 500); ok(code); } this.on.room(this.state); }
          else this.hear(d);
        });
        c.on('close', () => { if (done && this.state) this.lost('방장과 연결이 끊겼어요'); else fail('방장과 연결이 끊겼어요'); }); c.on('error', () => {});
      });
    });
  }
  lost(text) { this.leave(true); this.on.closed(text); }
  leave(quiet) {
    clearInterval(this.timer); const s = this.state; this.state = null; if (s) for (const c of this.isHost ? this.conns.values() : [this.host]) { try { c.send({ t: this.isHost ? 'bye' : 'out' }); } catch (e) {} }
    const p = this.peer; this.peer = null; this.conns.clear(); this.host = null; this.isHost = false; this.id = -1; this.off = 0; if (p) setTimeout(() => p.destroy(), s ? 250 : 0); if (!quiet) this.on.closed('');
  }

  // 늦은 것은 버리는 빠른 길. 양쪽이 같은 번호로 만들어 두면 바로 이어진다. 안 되면 보통 길로 보낸다
  fast(c) { try { const ch = c.peerConnection.createDataChannel('fast', { negotiated: true, id: 99, ordered: false, maxRetransmits: 0 }); ch.binaryType = 'arraybuffer'; ch.onmessage = (e) => { c.last = performance.now(); this.move(c, new Float32Array(e.data)); }; c.quick = ch; } catch (e) { console.warn('빠른 길을 못 열었어요', e); } }
  toss(c, a) { const q = c.quick; if (q && q.readyState === 'open') { if (q.bufferedAmount < 20000) q.send(a.buffer.byteLength === a.byteLength ? a.buffer : a.slice().buffer); } else if (c.open) c.send({ t: 'm', a: Array.from(a) }); }
  // 차 위치 보내기: 방장은 모두에게, 나머지는 방장에게. a: 차마다 NF칸
  move(c, a) {
    if (a.length % NF || a.length > NF * 16) return;
    if (this.isHost) { const p = c.pid; if (p === undefined || a.length !== NF) return; a[0] = p; for (const o of this.conns.values()) if (o !== c && o.pid !== undefined) this.toss(o, a); }
    for (let i = 0; i < a.length; i += NF) { const id = a[i]; if (id !== this.id) this.on.state(id, a.subarray(i, i + NF)); }
  }
  sendMove(a) { if (this.isHost) { for (const o of this.conns.values()) if (o.pid !== undefined) this.toss(o, a); } else if (this.host) this.toss(this.host, a); }

  // ── 방장: 손님 맞이
  welcome(c) {
    c.on('open', () => this.fast(c)); c.on('error', () => {});
    c.on('data', (d) => {
      if (!d || typeof d !== 'object' || !this.state) return; c.last = performance.now(); const S = this.state;
      if (d.t === 'c') { c.send({ t: 'C', a: d.a, b: performance.now() }); const p = S.players.find((q) => q.id === c.pid); if (p) p.ping = Math.round(num(d.r, 0, 9999, 0)); return; }
      if (d.t === 'hi') {
        const no = (why) => { c.send({ t: 'no', why }); setTimeout(() => c.close(), 400); }; if (d.v !== VER) return no('version'); if (S.players.length >= MAX) return no('full');
        const m = d.me || {}, used = S.players.map((p) => p.color); let color = 0; while (used.includes(color)) color++; let name = cleanName(m.name) || `손님${this.next}`; while (S.players.some((p) => p.name === name)) name = name.slice(0, 8) + (this.next + 1);
        c.pid = this.next++; this.conns.set(c.pid, c); S.players.push({ id: c.pid, name, car: has(CARS, m.car) ? m.car : 'mx5', mode: m.mode === 'drift' ? 'drift' : 'grip', color, ready: false, in: false, ping: 0 }); S.bots = Math.min(S.bots, MAX - S.players.length); c.send({ t: 'you', id: c.pid }); this.fit(); this.sync(); this.on.note(`${name} 님이 들어왔어요`); if (this.on.hello) this.on.hello(c); return;
      }
      if (c.pid === undefined) return; const p = S.players.find((q) => q.id === c.pid); if (!p) return;
      if (d.t === 'me') { if (has(CARS, d.car)) p.car = d.car; if (d.mode) p.mode = d.mode === 'drift' ? 'drift' : 'grip'; if (d.name !== undefined && cleanName(d.name)) p.name = cleanName(d.name); if (d.ready !== undefined) p.ready = !!d.ready; this.fit(); this.sync(); }
      else if (d.t === 'loaded') { this.loaded.add(c.pid); this.check(); }
      else if (d.t === 'fin') this.finish(c.pid, d);
      else if (d.t === 'quit') this.out(c.pid); else if (d.t === 'out') c.close();
      else this.hear(d, c);
    });
    c.on('close', () => { const p = this.state && this.state.players.find((q) => q.id === c.pid); this.conns.delete(c.pid); if (!p) return; this.state.players = this.state.players.filter((q) => q !== p); this.on.note(`${p.name} 님이 나갔어요`); this.out(c.pid); this.sync(); });
  }
  hear(d, c) {
    if (d.t === 'm' && Array.isArray(d.a)) this.move(c || this.host, Float32Array.from(d.a));
    else if (d.t === 'C') { const t = performance.now(), rtt = t - d.a; this.rtt = this.rtt == null ? rtt : this.rtt * 0.8 + rtt * 0.2; this.syncs.push([rtt, d.b + rtt / 2 - t]); if (this.syncs.length > 12) this.syncs.shift(); const off = this.syncs.reduce((a, b) => (b[0] < a[0] ? b : a))[1]; this.off = this.syncs.length < 4 || Math.abs(off - this.off) > 60 ? off : this.off + (off - this.off) * 0.15; }      // 시계는 천천히 맞춘다(확 바꾸면 상대 차가 움찔한다)
    else if (d.t === 'go') { this.lit = false; this.on.go(d.cfg); } else if (d.t === 'light') { this.lit = true; this.on.light(d); } else if (d.t === 'res') this.on.res(d.list, d.end); else if (d.t === 'gone') this.on.gone(d.id); else if (d.t === 'ranks') this.on.ranks(d.list); else if (d.t === 'bye') this.lost('방장이 방을 닫았어요');
  }
  all(d) { for (const c of this.conns.values()) if (c.open && c.pid !== undefined) c.send(d); }
  sync() { if (!this.state) return; if (this.isHost) this.all({ t: 'room', s: this.state }); this.on.room(this.state); }
  // 차 종류를 정해 두었으면 맞지 않는 차는 그 종류의 첫 차로
  fit() { const S = this.state; if (S.cls === 'all') return; for (const p of S.players) if (CARS[p.car].cls !== S.cls) { p.car = Object.keys(CARS).find((k) => CARS[k].cls === S.cls); if (!p.host) p.ready = false; } }
  setMe(o) { const m = this.me; if (!m) return; if (this.isHost) { Object.assign(m, o); m.ready = true; this.fit(); this.sync(); } else this.host.send({ t: 'me', ...o }); }
  set(o) { if (!this.isHost || !this.state) return; Object.assign(this.state, o); const S = this.state; if (!has(MAPS, S.map)) S.map = 'practice'; S.bots = clamp(S.bots, 0, MAX - S.players.length); this.fit(); this.sync(); }
  kick(id) { const c = this.conns.get(id); if (!c) return; c.send({ t: 'no', why: 'kick' }); setTimeout(() => c.close(), 200); }

  // ── 경기
  start() {
    const S = this.state; if (!this.isHost || S.phase !== 'lobby') return; const rank = (id) => { const i = this.lastOrder.indexOf(id); return i < 0 ? 50 + id : i; };
    const cars = S.players.map((p) => ({ id: p.id, name: p.name, car: p.car, mode: p.mode, color: p.color })), used = cars.map((c) => c.color), pool = Object.keys(CARS).filter((k) => CARS[k].cls === (S.cls === 'all' ? CARS[this.me.car].cls : S.cls)), n = Math.min(S.bots, MAX - cars.length);
    for (let i = 0; i < n; i++) { let color = 0; while (used.includes(color)) color++; used.push(color); cars.push({ id: 101 + i, name: `봇 ${i + 1}`, car: pool[(i + Math.floor(Math.random() * pool.length)) % pool.length], mode: 'grip', color, bot: true, use: [0.70, 0.80, 0.89][S.level] + (Math.random() - 0.5) * 0.06 }); }
    cars.sort((a, b) => rank(a.id) - rank(b.id)); const seen = new Set(); for (const c of [...cars].sort((a, b) => !!a.bot - !!b.bot)) { c.paint = seen.has(c.car); seen.add(c.car); }      // 같은 차를 고른 사람이 있으면 뒤 사람은 자기 색으로 칠한다(봇보다 사람이 먼저)
    S.phase = 'race'; S.n++; for (const p of S.players) p.in = true; this.loaded = new Set(); this.results = []; this.racers = new Set(cars.map((c) => c.id)); this.lit = false; this.since = performance.now(); this.firstFin = this.allIn = 0; this.ended = false;
    const cfg = { n: S.n, map: S.map, laps: S.laps, wx: S.wx, time: S.time, hits: S.hits, cars }; this.sync(); this.all({ t: 'go', cfg }); this.on.go(cfg);
  }
  ready() { if (this.isHost) { this.loaded.add(0); this.check(); } else this.host.send({ t: 'loaded' }); }
  // 모두 맵을 다 불러왔으면 신호를 보낸다(한 명이 너무 느리면 60초까지만 기다린다)
  check() {
    if (!this.isHost || this.lit || !this.state || this.state.phase !== 'race' || !this.loaded.has(0)) return; const wait = [...this.racers].filter((id) => id < 100 && !this.loaded.has(id));
    if (wait.length && performance.now() - this.since < 60000) { this.waiting = wait; return; } this.lit = true;
    const at = this.now() + 3.2, l = { t: 'light', at, go: at + 5 + 0.4 + Math.random() * 2.4 }; this.all(l); this.on.light(l);
  }
  finish(id, d) {
    if (!this.isHost) { this.host.send({ t: 'fin', time: d.time, best: d.best }); return; } if (!this.results || this.results.some((r) => r.id === id) || !this.racers.has(id)) return;
    this.results.push({ id, time: num(d.time, 1, 36000, null), best: num(d.best, 1, 36000, null) }); if (!this.firstFin) this.firstFin = performance.now(); this.score();
  }
  out(id) { if (this.isHost && this.racers && this.racers.has(id) && this.state && this.state.phase === 'race' && !this.results.some((r) => r.id === id)) { this.racers.delete(id); const p = this.state.players.find((q) => q.id === id); if (p) p.in = false; this.all({ t: 'gone', id }); this.on.gone(id); this.score(); this.check(); if (this.state) this.sync(); } }
  quit() { if (this.isHost) { if (this.racers) for (const id of [...this.racers]) if (id > 100) this.out(id); this.out(0); } else if (this.host) this.host.send({ t: 'quit' }); }
  score(force) {
    if (this.ended) return; const R = this.results; R.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9)); const people = [...this.racers].filter((i) => i < 100), left = [...this.racers].filter((i) => !R.some((r) => r.id === i)), all = people.every((i) => R.some((r) => r.id === i)), end = force || left.length === 0 || people.length === 0; if (all && !this.allIn) this.allIn = performance.now();
    if (end) { for (const i of left) R.push({ id: i, time: null, best: null }); this.ended = true; this.lastOrder = R.map((r) => r.id); }
    this.all({ t: 'res', list: R, end }); this.on.res(R, end); if (end) { this.state.phase = 'lobby'; for (const p of this.state.players) { p.in = false; p.ready = !!p.host; } this.sync(); }
  }
  // 0.5초마다: 끊긴 사람 정리, 신호 보낼 때인지, 경기를 끝낼 때인지(1등이 들어온 뒤 90초, 사람이 모두 들어온 뒤 15초까지 기다린다)
  // 맵을 불러오는 동안은 화면이 통째로 멈춰서 대답을 못 할 수 있다. 그때는 60초까지 기다린다. 내가 멈춰 있었으면 그동안은 세지 않는다
  tick() {
    const t = performance.now(), froze = t - (this.beatAt || t) > 2500; this.beatAt = t; if (!this.state) return; const race = this.state.phase === 'race';
    if (this.isHost) {
      for (const c of [...this.conns.values()]) { if (froze) c.last = t; if (c.last && t - c.last > (race && !this.loaded.has(c.pid) ? 60000 : 12000)) c.close(); }
      this.check(); if (race && !this.ended && ((this.firstFin && t - this.firstFin > 90000) || (this.allIn && t - this.allIn > 15000))) this.score(true); if ((this.beat = (this.beat || 0) + 1) % 4 === 0 && this.state && this.state.phase === 'lobby') this.sync();
    } else if (this.host) { if (froze) this.host.last = t; if (this.host.open) this.host.send({ t: 'c', a: t, r: this.rtt }); if (this.host.last && t - this.host.last > (race && !this.lit ? 60000 : 12000)) this.lost('방장과 연결이 끊겼어요'); }
  }
  sendRanks(list, c) { for (let i = 0; i < list.length; i += 80) { const d = { t: 'ranks', list: list.slice(i, i + 80) }; if (c) c.send(d); else if (this.isHost) this.all(d); else if (this.host) this.host.send(d); } }
}
