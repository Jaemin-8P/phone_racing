// 멀티플레이 방(28차). 한 명이 방장이고 나머지는 방장에게 연결한다. 먼저 컴퓨터끼리 직접 연결해 보고, 공유기나 학교망이 막으면 중계 서버를 거친다(29차, relay.js).
// 자료는 두 가지로 보낸다: 순서와 도착이 보장되는 것(대기실·시작 신호·결과), 늦으면 버리는 것(차 위치. 직접 연결은 초당 30번, 중계는 서버에 따라 8~15번)
import { CARS } from './data/cars.js';
import { MAPS } from './data/maps.js';
import { RelayHost, relayJoin, hasOwn } from './relay.js';
import { LAPS } from './data/stats.js';

const PREFIX = 'phoneracer-room-v1-', ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', VER = 38, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const MAX = 8, NF = 16;                                                         // 최대 인원, 차 하나의 위치 자료 칸 수
const LONG = NF * 48;                                                                      // 한 번에 받는 가장 긴 위치 묶음(차 8대 + 밀었다는 소식 + 고속도로의 다른 차들)
// 한 사람이 보낸 묶음: 첫 칸은 그 사람 차의 위치, 뒤에는 '내가 누구를 밀었다'(첫 숫자 −1)만 올 수 있다
const fair = (a, id) => { for (let i = NF; i < a.length; i += NF) if (a[i] !== -1 || a[i + 2] !== id) return false; return true; };
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 10);
export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);
const NONE = new Float32Array(0), noDirect = () => typeof Peer === 'undefined' || window.PR_NODIRECT || new URLSearchParams(location.search).has('relay');      // 주소 끝에 ?relay를 붙이면 중계 서버만 쓴다(시험용)
const DEF = { map: 'practice', laps: 3, wx: 'real', time: 'real', hits: true, cls: 'all', bots: 0, level: 1, pub: true, rules: [] };
// 룰(33차): 방장이 대기실에서 고른다. 벌칙은 결승 기록에 더하는 초. 심판은 race.js의 Judge
export const RULES = { off: { name: '트랙 이탈', note: '네 바퀴가 다 나가면 경고. 3번 봐주고 4번째에 1초, 그다음 또 3번 봐줘요' }, back: { name: 'R 누르기', note: '길로 되돌아올 때마다 1초' }, ram: { name: '세게 박기', note: '부딪히게 만든 쪽에 1초, 아주 세면 2초. 뒤에서 박으면 뒤차(앞차가 급정거해도), 갑자기 앞으로 끼어들거나 옆으로 파고들면 그 차. 살짝 닿은 건 괜찮아요' } };

export class Room {
  // on: { room(state), go(cfg), light({ at, go }), res(list, end), state(id, 위치), hit(밀린 정도), gone(id), closed(글), note(글), ranks(목록) }
  constructor(on) { this.on = on; this.peer = null; this.conns = new Map(); this.state = null; this.id = -1; this.isHost = false; this.off = 0; this.rtt = null; this.syncs = []; this.next = 1; this.lastOrder = []; this.pool = new Map(); this.times = new Map(); this.moveAt = 0; }
  get open() { return !!this.state; }
  get me() { return this.state && this.state.players.find((p) => p.id === this.id); }
  now() { return this.at(performance.now()); }                                          // 방 시계(초): 모두 방장 시계에 맞춘다
  at(ms) { return (ms + this.off) / 1000; }

  // ── 방 만들기·들어가기
  make(id) { const o = window.PR_PEER || undefined; return id ? new Peer(id, o) : new Peer(undefined, o); }
  create(me, set = {}) {
    this.leave(true);
    return new Promise((ok, no) => {
      let tries = 0, done = false, bad; this.giveUp = () => { done = true; clearTimeout(bad); no(new Error('')); }; const open = (code) => { if (done) return; done = true; this.giveUp = null; this.isHost = true; this.id = 0; this.off = 0; this.next = 1; this.state = { ...DEF, ...set, code, phase: 'lobby', n: 0, players: [{ id: 0, name: cleanName(me.name) || '방장', car: me.car, mode: me.mode, color: 0, ready: true, host: true, in: true, ping: 0 }] }; this.fit(); this.beatAt = 0; this.timer = setInterval(() => this.tick(), 500); this.sync(); this.tell(); ok(code); };
      const go = () => {
        let code = ''; for (let i = 0; i < 4; i++) code += ABC[Math.floor(Math.random() * ABC.length)];
        const relay = this.relay = new RelayHost(code, { join: (c) => this.welcome(c), cast: (bus, from, a) => this.heard(from, a) });
        // 직접 연결을 이어 주는 서버가 대답하지 않아도 중계 서버만 되면 방을 연다
        const second = (why) => { const t0 = performance.now(), w = setInterval(() => { if (done || this.relay !== relay) clearInterval(w); else if (relay.up) { clearInterval(w); open(code); } else if (performance.now() - t0 > 9000) { clearInterval(w); this.giveUp = null; this.leave(true); no(new Error(why)); } }, 200); };
        if (noDirect()) { second('연결 서버가 대답하지 않아요. 인터넷을 확인하고 다시 해 주세요.'); return; }
        const p = this.peer = this.make(PREFIX + code); bad = setTimeout(() => second('연결 서버가 대답하지 않아요. 잠깐 뒤에 다시 해 주세요.'), 6000);
        p.on('open', () => { clearTimeout(bad); open(code); });
        p.on('connection', (c) => this.welcome(c));
        p.on('error', (e) => { if (done) return; clearTimeout(bad); if (e.type === 'unavailable-id' && tries++ < 5) { p.destroy(); relay.close(); go(); } else second(`방을 못 만들었어요 (${e.type})`); });
        p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 1500); });
      }; go();
    });
  }
  // 우리 서버가 있으면 그리로 바로 들어가고(1초 안쪽), 직접 연결이 열리면 갈아탄다. 없으면 직접 연결을 먼저 해 보고, 2초가 지나면 공개 중계 서버에도 같이 말을 걸어 둔다. 4.5초까지 직접 연결이 안 열리면 중계로 들어간다. 그 뒤에라도 직접 연결이 열리면 대기실에서 갈아탄다(훨씬 빠르다). say(글): 어디까지 됐는지 알려 준다
  join(code, me, say = () => {}) {
    this.leave(true); code = cleanCode(code);
    return new Promise((ok, no) => {
      const quick = hasOwn(); let done = false, live = null, spare = null, none = false, given = quick, said = false, p = null, way = null, asked = 0, T = []; const after = (ms, f) => { T.push(setTimeout(f, ms)); }, stop = () => { T.forEach(clearTimeout); T = []; };
      this.giveUp = () => { done = true; stop(); no(new Error('')); };
      const fail = (t) => { if (done) return; done = true; this.giveUp = null; stop(); if (p) p.destroy(); if (way) way.stop(); this.peer = this.way = this.host = null; no(new Error(t)); };
      const wire = (c) => {
        c.on('data', (d) => {
          if (!d || typeof d !== 'object' || (c !== this.host && c !== this.better)) return; c.last = performance.now();
          if (d.t === 'you') { if (c === this.better) { const w = this.way; this.better = this.way = null; this.host = c; this.rtt = null; if (w) setTimeout(() => w.stop(), 500); } this.id = c.id = d.id; this.isHost = false; this.syncs = []; }
          else if (d.t === 'later') c.asked = false;
          else if (d.t === 'no') { const why = { full: `방이 꽉 찼어요(최대 ${MAX}명)`, version: '게임 버전이 달라요. 둘 다 새로고침(Ctrl+Shift+R)해 주세요.', kick: '방장이 방에서 내보냈어요' }[d.why] || '들어갈 수 없어요'; if (done) this.lost(why); else fail(why); }
          else if (d.t === 'room') { this.state = d.s; this.hold(); if (!done) { done = true; this.giveUp = null; stop(); this.beatAt = 0; this.timer = setInterval(() => this.tick(), 500); ok(code); } this.on.room(this.state); }
          else this.hear(d);
        });
        c.on('close', () => { if (this.better === c) this.better = null; if (this.host !== c) return; if (done && this.state) this.lost('방장과 연결이 끊겼어요'); else fail('방장과 연결이 끊겼어요'); });
      };
      // 먼저 열린 길을 쓴다. 중계를 쓰는 중에 직접 연결이 열리면 갈아탈 준비를 한다(tick)
      const use = (c) => {
        if (live && live.relay && !c.relay && this.host === live && !this.better) { this.better = c; wire(c); this.fast(c); return; }
        if (live || done) { c.close(); return; } live = this.host = c; stop(); after(12000, () => fail('방장이 대답하지 않아요. 잠깐 뒤에 다시 해 주세요.'));
        if (!c.relay) { if (spare) spare.close(); if (way) way.stop(); this.way = way = null; this.fast(c); } else if (p) setTimeout(() => { if (this.peer === p && this.host === c && !this.better) { p.destroy(); this.peer = null; } }, 40000);
        wire(c); c.send({ t: 'hi', v: VER, me: { ...me, name: cleanName(me.name) } });
      };
      const ask = () => { if (way || live || done) return; asked = performance.now(); way = this.way = relayJoin(code, { open: (c) => { if (given) use(c); else spare = c; }, cast: (from, a) => this.heard(from, a) }); };
      const end = () => fail(none ? '그런 방이 없어요. 코드를 다시 확인해 주세요.' : way.up ? '방에 연결하지 못했어요. 코드를 확인하고, 방장도 새로고침한 뒤 방을 다시 만들어 보세요.' : '중계 서버에 접속하지 못했어요. 인터넷이 막혀 있는지 확인하고 잠깐 뒤에 다시 해 주세요.');
      // 직접 연결은 그만 기다린다
      const relay = () => {
        if (live || done) return; const first = !said; said = given = true; ask(); if (spare) { use(spare); return; }
        if (first) { say('직접 연결이 막혀 있어서 중계 서버로 연결하는 중…'); after(9000, () => { if (!way.up) end(); }); after(15000, end); } if (none) after(quick ? 800 : Math.max(2000, 5500 - (performance.now() - asked)), end);
      };
      if (noDirect()) { relay(); return; }
      if (quick) ask(); else after(2000, ask); after(4500, relay); p = this.peer = this.make();
      p.on('error', (e) => { if (live) return; if (e.type === 'peer-unavailable') none = true; relay(); });      // 이어 주는 서버에 없는 방이어도 중계 서버에는 있을 수 있다
      p.on('open', () => { if ((live && !live.relay) || (done && this.host !== live)) return; const c = p.connect(PREFIX + code, { reliable: true, serialization: 'json' }); c.on('open', () => use(c)); c.on('error', () => {}); });
    });
  }
  lost(text) { this.leave(true); this.on.closed(text); }
  leave(quiet) {
    const g = this.giveUp; this.giveUp = null; if (g) g(); clearInterval(this.timer); const s = this.state; if (s && this.isHost) this.tell(true); this.state = null; if (s) for (const c of this.isHost ? this.conns.values() : [this.host]) { try { c.send({ t: this.isHost ? 'bye' : 'out' }); } catch (e) {} }
    const p = this.peer, w = this.way, h = this.relay; this.peer = this.way = this.relay = this.host = this.better = null; this.conns.clear(); this.pool.clear(); this.times.clear(); this.isHost = false; this.id = -1; this.off = 0; const end = () => { if (p) p.destroy(); if (w) w.stop(); if (h) h.close(); }; if (s) { for (const q of [w, h]) if (q) q.flush(); setTimeout(end, 250); } else end(); if (!quiet) this.on.closed('');
  }
  // 열린 방 목록에 알린다(방장만, 3초마다). 방장이 '코드로만'을 고르면 목록에서 빠진다
  tell(end) { const S = this.state; if (!this.relay || !S) return; if (end || !S.pub) { if (this.told) this.relay.tell({ v: VER, code: S.code, end: 1 }); this.told = false; return; } this.told = true; this.relay.tell({ v: VER, code: S.code, name: S.players[0].name, map: S.map, n: S.players.length, race: S.phase === 'race' }); }

  // 늦은 것은 버리는 빠른 길. 양쪽이 같은 번호로 만들어 두면 바로 이어진다. 안 되면 보통 길로 보낸다
  fast(c) { if (c.relay) return; try { const ch = c.peerConnection.createDataChannel('fast', { negotiated: true, id: 99, ordered: false, maxRetransmits: 0 }); ch.binaryType = 'arraybuffer'; ch.onmessage = (e) => { c.last = performance.now(); this.move(c, new Float32Array(e.data)); }; c.quick = ch; } catch (e) { console.warn('빠른 길을 못 열었어요', e); } }
  toss(c, a) { const q = c.quick; if (q && q.readyState === 'open') { if (q.bufferedAmount < 20000) q.send(a.buffer.byteLength === a.byteLength ? a.buffer : a.slice().buffer); } else if (c.open) c.send({ t: 'm', a: Array.from(a) }); }
  // 차 위치 보내기: 방장은 모두에게, 나머지는 방장에게. a: 차마다 NF칸
  // 중계 서버에서는 모두가 같은 주제를 들어서 서로의 위치를 바로 받는다. 방장은 거기서 못 듣는 사람(직접 연결한 사람, 다른 서버만 되는 사람)의 위치만 대신 올려 준다
  direct(a, but) { for (const o of this.conns.values()) if (o !== but && !o.relay && o.pid !== undefined) this.toss(o, a); }
  spread(a) {
    if (this.relay) for (const bus of this.relay.buses) {
      if (!bus.free || !this.relay.used(bus)) continue; const L = a.length ? [a] : [], x = a.length && this.extra ? this.extra(bus) : null; if (x) L.push(x); for (const [id, q] of this.pool) if (bus.sent.get(id) !== q.a[1] && !(q.c.relay && q.c.hears(bus, 3000))) L.push(q.a); if (!L.length) continue;
      const out = new Float32Array(L.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of L) { out.set(x, o); o += x.length; } if (bus.cast(0, out)) for (const x of L) if (x[0] >= 0) bus.sent.set(x[0], x[1]);
    }
  }
  keep(id, a, c) { if (!this.relay) return; this.pool.set(id, { a: a.slice(), c }); if (performance.now() - this.moveAt > 100) this.spread(NONE); }      // 방장이 달리지 않을 때도 올려 준다
  // 같은 소식이 두 길로 오거나 순서가 바뀌어 오면 늦게 온 것은 버린다(시각은 경기 시계, 1000초마다 처음으로 돌아간다)
  fresh(id, t) { const p = this.times.get(id); if (p !== undefined && t <= p && p - t < 300) return false; this.times.set(id, t); return true; }
  move(c, a) {
    if (a.length % NF || a.length > LONG) return;
    if (this.isHost) { const p = c.pid; if (p === undefined || !a.length || !fair(a, p)) return; a[0] = p; this.direct(a, c); this.keep(p, a, c); }
    this.show(a);
  }
  // 중계 서버에서 들은 위치. from: 보낸 사람 번호(0 = 방장)
  heard(from, a) {
    if (!this.state || a.length % NF || a.length > LONG) return;
    if (this.isHost) { const c = this.conns.get(from); if (!c || !c.relay || !a.length || !fair(a, from)) return; c.last = performance.now(); a[0] = from; const p = this.times.get(from); if (p !== undefined && a[1] <= p && p - a[1] < 300) return; this.direct(a); this.keep(from, a, c); }
    else if (!this.host) return; else if (from === 0) this.host.last = performance.now(); else if (from === this.id || a[0] !== from || !fair(a, from)) return;
    this.show(a);
  }
  show(a) { for (let i = 0; i < a.length; i += NF) if (a[i] === -1) this.on.hit(a.subarray(i, i + NF)); else if (a[i] === -2) this.on.cars(a.subarray(i, i + NF)); for (let i = 0; i < a.length; i += NF) { const id = a[i]; if (id >= 0 && id !== this.id && this.fresh(id, a[i + 1])) this.on.state(id, a.subarray(i, i + NF)); } }      // 밀렸다는 소식을 먼저, 그다음 위치. -2로 시작하면 고속도로의 다른 차들(방장만 보낸다)
  // extra(길): 그 길로 같이 보낼 것(고속도로의 다른 차들). 경기가 정한다
  sendMove(a) { this.moveAt = performance.now(); if (this.isHost) { const x = this.extra && [...this.conns.values()].some((c) => !c.relay && c.pid !== undefined) ? this.extra('direct') : null; if (x) { const b = new Float32Array(a.length + x.length); b.set(a); b.set(x, a.length); this.direct(b); } else this.direct(a); this.spread(a); } else if (this.host) { if (this.host.relay) this.host.cast(this.id, a); else this.toss(this.host, a); } }

  // ── 방장: 손님 맞이
  welcome(c) {
    c.on('open', () => this.fast(c)); c.on('error', () => {});
    c.on('data', (d) => {
      if (!d || typeof d !== 'object' || !this.state) return; c.last = performance.now(); const S = this.state;
      if (d.t === 'c') { c.send({ t: 'C', a: d.a, b: performance.now() }); const p = S.players.find((q) => q.id === c.pid); if (p) p.ping = Math.round(num(d.r, 0, 9999, 0)); return; }
      if (d.t === 'hi') {
        const no = (why) => { c.send({ t: 'no', why }); setTimeout(() => c.close(), 400); }; if (d.v !== VER) return no('version'); if (S.players.length >= MAX) return no('full');
        const m = d.me || {}, used = S.players.map((p) => p.color); let color = 0; while (used.includes(color)) color++; let name = cleanName(m.name) || `손님${this.next}`; while (S.players.some((p) => p.name === name)) name = name.slice(0, 8) + (this.next + 1);
        c.pid = this.next++; this.conns.set(c.pid, c); S.players.push({ id: c.pid, name, car: has(CARS, m.car) ? m.car : 'mx5', mode: m.mode === 'drift' ? 'drift' : 'grip', color, ready: false, in: false, ping: 0, via: c.relay ? 1 : 0 }); S.bots = Math.min(S.bots, MAX - S.players.length); c.send({ t: 'you', id: c.pid }); this.fit(); this.sync(); this.on.note(`${name} 님이 들어왔어요`); if (this.on.hello) this.on.hello(c); return;
      }
      // 중계로 들어온 사람이 직접 연결로 갈아탄다(대기실에서만)
      if (d.t === 'swap') { const o = this.conns.get(d.id), p = S.players.find((q) => q.id === d.id); if (!o || !p || !o.relay || o.k !== d.k || S.phase !== 'lobby') { c.send({ t: 'later' }); return; } o.pid = undefined; c.pid = p.id; this.conns.set(p.id, c); this.pool.delete(p.id); p.via = p.ping = 0; c.send({ t: 'you', id: p.id }); o.close(true); this.sync(); return; }
      if (c.pid === undefined) return; const p = S.players.find((q) => q.id === c.pid); if (!p) return;
      if (d.t === 'me') { if (has(CARS, d.car)) p.car = d.car; if (d.mode) p.mode = d.mode === 'drift' ? 'drift' : 'grip'; if (d.name !== undefined && cleanName(d.name)) p.name = cleanName(d.name); if (d.ready !== undefined) p.ready = !!d.ready; this.fit(); this.sync(); }
      else if (d.t === 'loaded') { this.loaded.add(c.pid); this.check(); }
      else if (d.t === 'fin') this.finish(c.pid, d);
      else if (d.t === 'quit') this.out(c.pid); else if (d.t === 'out') c.close();
      else this.hear(d, c);
    });
    c.on('close', () => { const p = this.state && this.state.players.find((q) => q.id === c.pid); this.conns.delete(c.pid); this.pool.delete(c.pid); if (!p) return; this.state.players = this.state.players.filter((q) => q !== p); this.on.note(`${p.name} 님이 나갔어요`); this.out(c.pid); this.sync(); });
  }
  hear(d, c) {
    if (d.t === 'm' && Array.isArray(d.a)) this.move(c || this.host, Float32Array.from(d.a));
    else if (d.t === 'C') { const t = performance.now(), rtt = t - d.a; this.syncs.push([rtt, d.b + rtt / 2 - t]); if (this.syncs.length > 12) this.syncs.shift(); this.rtt = this.host && this.host.relay ? Math.min(...this.syncs.map((q) => q[0])) : this.rtt == null ? rtt : this.rtt * 0.8 + rtt * 0.2; const off = this.syncs.reduce((a, b) => (b[0] < a[0] ? b : a))[1]; this.off = this.syncs.length < 4 || Math.abs(off - this.off) > 60 ? off : this.off + (off - this.off) * 0.15; }      // 시계는 천천히 맞춘다(확 바꾸면 상대 차가 움찔한다)
    else if (d.t === 'go') { this.lit = false; this.times.clear(); this.on.go(d.cfg); } else if (d.t === 'light') { this.lit = true; this.on.light(d); } else if (d.t === 'res') this.on.res(d.list, d.end); else if (d.t === 'gone') this.on.gone(d.id); else if (d.t === 'ranks') this.on.ranks(d.list); else if (d.t === 'bye') this.lost('방장이 방을 닫았어요');
  }
  all(d) { for (const c of this.conns.values()) if (c.open && c.pid !== undefined) c.send(d); }
  sync() { if (!this.state) return; if (this.isHost) this.all({ t: 'room', s: this.state }); this.on.room(this.state); }
  // 차 종류를 정해 두었으면 맞지 않는 차는 그 종류의 첫 차로
  fit() { const S = this.state; if (S.cls !== 'all' && !Object.values(CARS).some((c) => c.cls === S.cls)) S.cls = 'all'; if (S.cls === 'all') return; for (const p of S.players) if (CARS[p.car].cls !== S.cls) { p.car = Object.keys(CARS).find((k) => CARS[k].cls === S.cls); if (!p.host) p.ready = false; } }
  setMe(o) { const m = this.me; if (!m) return; if (this.isHost) { Object.assign(m, o); m.ready = true; this.fit(); this.sync(); } else { const t = performance.now(), w = this.want; Object.assign(m, o); this.want = { t, o: { ...(w && t - w.t < 2500 ? w.o : null), ...o } }; this.host.send({ t: 'me', ...o }); this.on.room(this.state); } }
  // 손님이 고른 것은 방장의 답을 기다리지 않고 내 화면에 바로 보여 준다. 그사이 온 옛날 소식이 되돌려 놓지 않게 2.5초까지 붙잡는다
  hold() { const w = this.want, m = this.me; if (!w || !m) return; if (performance.now() - w.t > 2500 || Object.entries(w.o).every(([k, v]) => m[k] === v)) this.want = null; else Object.assign(m, w.o); }
  set(o) { if (!this.isHost || !this.state) return; Object.assign(this.state, o); const S = this.state; if ('pub' in o) this.tell(); if (!has(MAPS, S.map)) S.map = 'practice'; S.rules = Object.keys(RULES).filter((k) => S.rules.includes(k)); S.bots = clamp(S.bots, 0, MAX - S.players.length); this.fit(); this.sync(); }
  kick(id) { const c = this.conns.get(id); if (!c) return; c.send({ t: 'no', why: 'kick' }); setTimeout(() => c.close(), 200); }

  // ── 경기
  start() {
    const S = this.state; if (!this.isHost || S.phase !== 'lobby') return; const rank = (id) => { const i = this.lastOrder.indexOf(id); return i < 0 ? 50 + id : i; };
    const cars = S.players.map((p) => ({ id: p.id, name: p.name, car: p.car, mode: p.mode, color: p.color })), used = cars.map((c) => c.color), n = Math.min(S.bots, MAX - cars.length), at = Math.floor(Math.random() * 6);
    // 봇 차(37차): 사람 차와 빠르기를 맞출 수 있는 차만. 빠른 차를 탄 봇은 힘을 덜 쓰고 느린 차를 탄 봇은 더 써서, 모두 사람 차와 같은 빠르기가 된다(bot.js의 match). 고수는 남은 힘이 거의 없어서 비슷한 차만 고른다. 사람이 여럿이면 번갈아 맞춘다
    const pick = (i) => { const ref = S.players[i % S.players.length].car, of = (k) => LAPS[k]?.[S.map] ?? 0, L = Object.keys(CARS).filter((k) => CARS[k].cls === CARS[ref].cls && of(k) <= of(ref) * [1.11, 1.065, 1.025][S.level ?? 1] && of(k) >= of(ref) * 0.91); return { car: L[(Math.floor(i / S.players.length) + at) % L.length], ref }; };
    for (let i = 0; i < n; i++) { let color = 0; while (used.includes(color)) color++; used.push(color); cars.push({ id: 101 + i, name: `봇 ${i + 1}`, level: S.level, ...pick(i), mode: 'grip', color, bot: true }); }
    cars.sort((a, b) => rank(a.id) - rank(b.id)); const seen = new Set(); for (const c of [...cars].sort((a, b) => !!a.bot - !!b.bot)) { c.paint = seen.has(c.car); seen.add(c.car); }      // 같은 차를 고른 사람이 있으면 뒤 사람은 자기 색으로 칠한다(봇보다 사람이 먼저)
    S.phase = 'race'; S.n++; for (const p of S.players) p.in = true; this.loaded = new Set(); this.results = []; this.racers = new Set(cars.map((c) => c.id)); this.lit = false; this.since = performance.now(); this.firstFin = this.allIn = 0; this.ended = false;
    const cfg = { n: S.n, map: S.map, laps: S.laps, wx: S.wx, time: S.time, hits: S.hits, rules: S.rules, seed: Math.floor(Math.random() * 1e6), cars }; this.pool.clear(); this.times.clear(); this.sync(); this.all({ t: 'go', cfg }); this.on.go(cfg);
  }
  ready() { if (this.isHost) { this.loaded.add(0); this.check(); } else this.host.send({ t: 'loaded' }); }
  // 모두 맵을 다 불러왔으면 신호를 보낸다(한 명이 너무 느리면 60초까지만 기다린다)
  check() {
    if (!this.isHost || this.lit || !this.state || this.state.phase !== 'race' || !this.loaded.has(0)) return; const wait = [...this.racers].filter((id) => id < 100 && !this.loaded.has(id));
    if (wait.length && performance.now() - this.since < 60000) { this.waiting = wait; return; } this.lit = true;
    const at = this.now() + 3.2, l = { t: 'light', at, go: at + 5 + 0.4 + Math.random() * 2.4 }; this.all(l); this.on.light(l);
  }
  finish(id, d) {
    if (!this.isHost) { this.host.send({ t: 'fin', time: d.time, best: d.best, pen: d.pen }); return; } if (!this.results || this.results.some((r) => r.id === id) || !this.racers.has(id)) return;
    this.results.push({ id, time: num(d.time, 1, 36000, null), best: num(d.best, 1, 36000, null), pen: num(d.pen, 0, 255, 0) }); if (!this.firstFin) this.firstFin = performance.now(); this.score();
  }
  out(id) { if (this.isHost && this.racers && this.racers.has(id) && this.state && this.state.phase === 'race' && !this.results.some((r) => r.id === id)) { this.racers.delete(id); const p = this.state.players.find((q) => q.id === id); if (p) p.in = false; this.all({ t: 'gone', id }); this.on.gone(id); this.score(); this.check(); if (this.state) this.sync(); } }
  quit() { if (this.isHost) { if (this.racers) for (const id of [...this.racers]) if (id > 100) this.out(id); this.out(0); } else if (this.host) this.host.send({ t: 'quit' }); }
  score(force) {
    if (this.ended) return; const R = this.results; R.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9)); const people = [...this.racers].filter((i) => i < 100), left = [...this.racers].filter((i) => !R.some((r) => r.id === i)), all = people.every((i) => R.some((r) => r.id === i)), end = force || left.length === 0 || people.length === 0; if (all && !this.allIn) this.allIn = performance.now();
    if (end) { for (const i of left) R.push({ id: i, time: null, best: null }); this.ended = true; this.lastOrder = R.map((r) => r.id); }
    this.all({ t: 'res', list: R, end }); this.on.res(R, end); if (end) { this.state.phase = 'lobby'; for (const p of this.state.players) { p.in = false; p.ready = !!p.host; } this.sync(); }
  }
  // 0.5초마다: 끊긴 사람 정리, 신호 보낼 때인지, 경기를 끝낼 때인지(1등이 들어온 뒤 90초, 사람이 모두 들어온 뒤 15초까지 기다린다)
  // 끊긴 것으로 보는 시간: 직접 연결 12초, 중계 20초(중계는 끊겨도 스스로 다시 붙는다). 맵을 불러오는 동안은 화면이 통째로 멈춰서 대답을 못 할 수 있다. 그때는 60초까지 기다린다. 내가 멈춰 있었으면 그동안은 세지 않는다
  tick() {
    const t = performance.now(), froze = t - (this.beatAt || t) > 2500; this.beatAt = t; if (!this.state) return; const race = this.state.phase === 'race';
    if (this.isHost) {
      for (const c of [...this.conns.values()]) { if (froze) c.last = t; if (c.last && t - c.last > (race && !this.loaded.has(c.pid) ? 60000 : c.relay ? 20000 : 12000)) c.close(); }
      this.check(); if (race && !this.ended && ((this.firstFin && t - this.firstFin > 90000) || (this.allIn && t - this.allIn > 15000))) this.score(true); if ((this.beat = (this.beat || 0) + 1) % 4 === 0 && this.state && this.state.phase === 'lobby') this.sync(); if (this.beat % 6 === 0) this.tell();
    } else if (this.host) { if (froze) this.host.last = t; if (this.host.open) this.host.send({ t: 'c', a: t, r: this.rtt }); const b = this.better; if (b && b.open && !b.asked && this.host.relay && !race && !this.host.wait.length) { b.asked = true; b.send({ t: 'swap', k: this.host.k, id: this.id }); } if (this.host.last && t - this.host.last > (race && !this.lit ? 60000 : this.host.relay ? 20000 : 12000)) this.lost('방장과 연결이 끊겼어요'); }
  }
  sendRanks(list, c) { if (c ? c.relay : this.host && this.host.relay) list = list.slice(0, 400); for (let i = 0; i < list.length; i += 80) { const d = { t: 'ranks', list: list.slice(i, i + 80) }; if (c) c.send(d); else if (this.isHost) this.all(d); else if (this.host) this.host.send(d); } }
}
