// 중계 길(29차). 공유기나 학교망이 컴퓨터끼리 직접 연결하는 걸 막으면, 서버에 들러서 주고받는다. 서버 주소는 config.js
// 우리 서버(31차, server 폴더)가 있으면 그것부터 쓴다. 한국 가까이에 있어서 훨씬 빠르다.
// 없거나 안 되면 누구나 쓰는 공개 서버를 쓴다. MQTT라는 약속: '주제'에 글을 올리면 그 주제를 듣고 있는 모두에게 서버가 전해 준다. 방 하나가 주제 하나다.
// 공개 서버는 저마다 약점이 있어서(빠르지만 가끔 빠뜨림, 확실하지만 느림) 여러 서버에 똑같이 올리고, 먼저 도착한 것을 쓴다
import { RELAYS, SERVER } from './config.js';

const ROOT = 'phoneracer/29/', enc = new TextEncoder(), dec = new TextDecoder(), own = () => window.PR_SERVER ?? SERVER, list = () => [...(own() ? [{ own: String(own()).replace(/\/+$/, ''), gap: 45 }] : []), ...(window.PR_RELAY || RELAYS)], now = () => performance.now(), NONE = new Float32Array(0);
const key = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => 'abcdefghijkmnpqrstuvwxyz23456789'[v & 31]).join('');
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const json = (b) => { try { const o = JSON.parse(dec.decode(b)); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } };

// 한 번에 올리는 묶음: [2, 보낸 사람 번호(방장 0, 아직 번호가 없으면 255), 숫자 개수 두 칸, 차 위치 숫자들, 전할 말 목록(JSON)]
function wrap(id, cars, items) { const j = items.length ? enc.encode(JSON.stringify(items)) : [], n = cars.length, b = new Uint8Array(4 + n * 4 + j.length); b[0] = 2; b[1] = id; b[2] = n >> 8; b[3] = n & 255; b.set(new Uint8Array(cars.buffer, cars.byteOffset, n * 4), 4); b.set(j, 4 + n * 4); return b; }
function unwrap(b) { const n = b[2] * 256 + b[3], e = 4 + n * 4; if (b[0] !== 2 || b.length < e) return null; const items = b.length > e ? json(b.subarray(e)) : []; return { id: b[1], cars: n ? new Float32Array(b.slice(4, e).buffer) : NONE, items: Array.isArray(items) ? items.filter((m) => m && typeof m.k === 'string') : [] }; }

// 끊기면 스스로 다시 붙는 웹소켓
class Link {
  constructor(cfg, topic, on) { Object.assign(this, { cfg, topic, on }); this.up = false; this.tries = 0; this.dial(); }
  dial() {
    if (this.dead) return; let ws; try { ws = this.make(); } catch (e) { this.dead = true; return; }
    const slow = setTimeout(() => this.redial(), 9000); this.good = () => clearTimeout(slow); this.hold(ws); ws.onopen = () => this.hello();
  }
  // 이 웹소켓을 쓴다
  hold(ws) {
    this.ws = ws; ws.binaryType = 'arraybuffer'; this.rest = new Uint8Array(0); ws.onmessage = (e) => { this.heard = now(); this.feed(e.data); }; ws.onerror = () => {};
    this.drop = () => { this.good(); clearInterval(this.beat); this.up = false; ws.onopen = ws.onmessage = ws.onclose = null; };
    ws.onclose = () => { this.drop(); if (!this.dead) this.again = setTimeout(() => this.dial(), Math.min(8000, 400 * 2 ** this.tries++)); };
  }
  ready() { this.good(); this.up = true; this.upAt ||= now(); this.tries = 0; clearInterval(this.beat); this.beatAt = this.heard = now(); this.beat = setInterval(() => this.pulse(), 1000); }
  redial() { const ws = this.ws; this.drop(); try { ws.close(); } catch (e) {} this.dial(); }
  // 2.5초 동안 조용하면 살아 있는지 물어보고, 6초가 넘으면 끊긴 것으로 보고 새로 붙는다. 이 창이 멈춰 있던 시간은 세지 않는다
  pulse() { const t = now(); if (t - this.beatAt > 3000) this.heard = t; this.beatAt = t; if (t - this.heard > 6000) this.redial(); else if (t - this.heard > 2500 && this.ws.readyState === 1) this.ping(); }
  get full() { return this.ws.bufferedAmount > 6000; }                                   // 인터넷이 밀려서 아직 못 나간 게 많음
  close() { this.dead = true; clearTimeout(this.again); const ws = this.ws; if (this.drop) this.drop(); try { if (ws.readyState === 1) this.bye(); ws.close(); } catch (e) {} }
  bye() {}
}
// 웹소켓이 서버에 갔다 오는 시간(ms). 'p'를 보내면 서버가 저절로 'P'로 대답한다. n번 재서 가장 짧은 것
const trip = (ws, n = 3) => new Promise((ok) => {
  let t = 0, k = 0, best = Infinity; const ask = () => { t = now(); ws.send('p'); }, end = () => { clearTimeout(z); ws.removeEventListener('message', f); ok(best); }, z = setTimeout(end, 2000);
  function f(e) { if (e.data !== 'P') return; best = Math.min(best, now() - t); if (++k < n) ask(); else end(); } ws.addEventListener('message', f); try { ask(); } catch (e) { end(); }
});
// 우리 서버(server/src/index.js): 웹소켓 하나가 방 하나. 보낸 것은 같은 방의 다른 사람들에게만 간다.
// 같은 서버라도 연결마다 인터넷에서 지나가는 길이 달라서, 어떤 연결은 45ms, 어떤 연결은 120ms로 쭉 간다(2026-12-26에 한국 집에서 잼).
// 그래서 붙은 다음 세 개를 더 걸어 보고 가장 빠른 것으로 갈아탄다. 달리다가 느려지면 다시 찾는다(33차)
class Own extends Link {
  make() { return new WebSocket(`${this.cfg.own.replace(/^http/, 'ws')}/${this.topic === 'rooms' ? 'list' : `room/${this.topic}`}`); }
  hello() { this.ready(); }
  feed(d) { if (typeof d !== 'string') this.on(new Uint8Array(d)); else if (d !== 'P') this.on(enc.encode(d)); }
  ping() { this.ws.send('p'); }
  pub(topic, data) { if (!this.up || this.ws.readyState !== 1) return; if (topic === 'rooms') (this.board ||= new Own(this.cfg, 'rooms', () => {})).note(dec.decode(data)); else this.ws.send(data); }
  note(t) { if (this.up && this.ws.readyState === 1) this.ws.send(t); else this.last = t; }
  ready() { super.ready(); if (this.last) { this.ws.send(this.last); this.last = null; } if (this.topic !== 'rooms') { clearTimeout(this.look); this.look = setTimeout(() => this.scout(), 200); } }
  knock() { return new Promise((ok) => { let w; try { w = this.make(); } catch (e) { ok([Infinity]); return; } const z = setTimeout(() => ok([Infinity, w]), 5000), end = (t) => { clearTimeout(z); ok([t, w]); }; w.binaryType = 'arraybuffer'; w.onopen = () => trip(w).then(end); w.onerror = w.onclose = () => end(Infinity); }); }
  async scout(turn = 0) {
    if (this.dead || !this.up) return; const cur = this.ws, [t0, ...L] = await Promise.all([trip(cur), this.knock(), this.knock(), this.knock()]), [t1, w] = L.sort((a, b) => a[0] - b[0])[0], same = !this.dead && this.up && this.ws === cur, take = same && t1 < t0 - 8 && w.readyState === 1;
    for (const [, o] of L) if (o && !(take && o === w)) { o.onopen = o.onerror = o.onclose = null; o.close(); }
    if (!same) return; if (take) this.swap(w); const t = this.trip = take ? t1 : t0;
    this.look = setTimeout(() => (t > 70 && turn < 2 ? this.scout(turn + 1) : this.check()), t > 70 && turn < 2 ? 4000 : 20000);
  }
  async check() { if (this.dead || !this.up) return; const cur = this.ws, t = await trip(cur); if (this.dead || this.ws !== cur) return; if (t > this.trip * 1.4 + 15) this.scout(1); else this.look = setTimeout(() => this.check(), 20000); }
  // 새 연결로 갈아탄다. 옛 연결로 오던 것도 0.4초 동안 마저 받는다(두 번 온 것은 번호와 시각으로 걸러진다)
  swap(w) { const o = this.old = this.ws; o.onopen = o.onclose = null; clearInterval(this.beat); w.onopen = w.onerror = null; this.hold(w); super.ready(); setTimeout(() => { o.onmessage = null; o.close(); }, 400); }
  close() { clearTimeout(this.look); if (this.old) this.old.onmessage = null; if (this.board) this.board.close(); super.close(); }
}
// 아주 작은 MQTT 3.1.1
class Mqtt extends Link {
  make() { return new WebSocket(this.cfg.url, 'mqtt'); }
  hello() { const { user, pass } = this.cfg; this.put(0x10, str('MQTT'), [4, user ? 0xc2 : 2, 0, 60], str('pr' + key(14)), user ? [...str(user), ...str(pass)] : []); }
  ping() { this.ws.send(new Uint8Array([0xc0, 0])); }
  bye() { this.ws.send(new Uint8Array([0xe0, 0])); }
  put(type, ...parts) {
    let n = 0; for (const p of parts) n += p.length; const head = [type]; let x = n; do { const b = x % 128; x = Math.floor(x / 128); head.push(x ? b | 128 : b); } while (x);
    const out = new Uint8Array(head.length + n); out.set(head); let o = head.length; for (const p of parts) { out.set(p, o); o += p.length; } this.ws.send(out);
  }
  // 서버가 보낸 바이트를 글 하나씩으로 자른다(한 번에 여러 개가 오거나 반만 올 수 있다)
  feed(d) {
    let b = new Uint8Array(d); if (this.rest.length) { const c = new Uint8Array(this.rest.length + b.length); c.set(this.rest); c.set(b, this.rest.length); b = c; }
    let i = 0; for (;;) { let n = 0, m = 1, j = i + 1, c = 128; while (c & 128 && j < b.length) { c = b[j++]; n += (c & 127) * m; m *= 128; } if (c & 128 || j + n > b.length) break; const h = b[i]; i = j + n; this.got(h, b.subarray(j, i)); }
    this.rest = b.slice(i);
  }
  got(h, p) {
    const t = h >> 4;
    if (t === 2) { if (p[1]) this.ws.close(); else this.put(0x82, [0, 1, ...str(ROOT + this.topic), 0]); }      // 접속됨 → 들을 주제를 알린다
    else if (t === 9) this.ready();
    else if (t === 3) this.on(p.subarray(2 + p[0] * 256 + p[1] + (h & 6 ? 2 : 0)));
  }
  pub(topic, data) { if (this.up && this.ws.readyState === 1) this.put(0x30, str(ROOT + topic), data); }
}
const link = (cfg, topic, on) => new (cfg.own ? Own : Mqtt)(cfg, topic, on);

// 서버 하나에서 듣고 올리는 방 주제. 서버마다 정해진 간격(gap)보다 자주 올리지 않게, 그동안 쌓인 말과 차 위치를 한 묶음으로 올린다
class Bus {
  constructor(cfg, code, hear) { this.gap = cfg.gap || 125; this.topic = code; this.own = !!cfg.own; this.items = []; this.at = this.carAt = -1e9; this.sent = new Map(); this.mq = link(cfg, this.topic, (b) => { const f = unwrap(b); if (f) hear(this, f); }); }
  get free() { return this.mq.up && now() - this.at >= this.gap; }
  add(c, o) { if (this.mq.up) this.items.push([c, o]); }
  flush(id, cars = NONE) { const t = now(), L = this.items.splice(0, 40).map(([c, o]) => c.fill(o, t)); this.at = t; this.mq.pub(this.topic, wrap(id, cars, L)); }
  cast(id, cars) { if (!this.free || this.mq.full) return false; this.carAt = now(); this.flush(id, cars); return true; }
  step(id) { if (this.items.length && this.free && now() - this.carAt > 200) this.flush(id); }      // 달리는 중이면 차 위치에 실려 가게 둔다
  end(id) { if (this.items.length) this.flush(id); this.mq.close(); }
}

// 한 사람과 이어진 길. PeerJS 연결과 쓰는 법이 같다(open, on, send, close).
// 서버가 글을 빠뜨려도 되게, 번호를 매기고 '여기까지 받았다'는 대답이 없으면 다시 보낸다
class RelayConn {
  constructor(k, all) { Object.assign(this, { k, all }); this.relay = true; this.open = false; this.fns = {}; this.no = this.seen = this.turn = this.owe = 0; this.wait = []; this.early = new Map(); this.rto = 1200; this.at = new Map(); }
  on(n, f) { (this.fns[n] ||= []).push(f); }
  emit(n, v) { for (const f of this.fns[n] || []) f(v); }
  hears(bus, ms = 8000) { return now() - (this.at.get(bus) ?? -1e9) < ms; }                // 이 서버에서 상대 소식을 요즘 들었는지
  get buses() { const up = this.all.filter((b) => b.mq.up), L = up.filter((b) => this.hears(b)); return L.length ? L : up; }
  put(o, bus) { for (const b of bus ? [bus] : this.buses) b.add(this, o); }
  // 올리기 직전에 어디까지 받았는지를 적는다. 시계 맞추기(c, C)는 묶음을 기다린 시간이 끼지 않게 시각을 고쳐 적는다
  fill(o, t) { const m = { k: this.k, r: this.seen, ...o }, d = m.d; this.owe = 0; if (d && d.t === 'c') m.d = { ...d, a: t }; else if (d && d.t === 'C') m.d = { t: 'C', a: d.a + t - d.b, b: t }; return m; }
  send(d) {
    if (!this.open) return; if (d.t === 'C') { this.put({ d }, this.from); return; }        // 물어본 길로 대답한다
    if (d.t === 'c') { const L = this.buses; if (L.length) this.put({ d }, L[this.turn++ % L.length]); return; }      // 서버를 번갈아 가며 묻는다. 늦으면 쓸모없으니 다시 보내지 않는다
    const m = { s: ++this.no, d }; this.wait.push({ m, t: now(), n: 1 }); this.put(m);
  }
  take(m, bus) {
    const t = now(); this.at.set(bus, t); this.from = bus;
    if (m.r) while (this.wait.length && this.wait[0].m.s <= m.r) { const w = this.wait.shift(); if (w.n === 1) { this.srtt = this.srtt ? this.srtt * 0.8 + (t - w.t) * 0.2 : t - w.t; this.rto = Math.max(500, Math.min(3000, this.srtt * 1.6 + 150)); } }
    if (!m.d) return; if (!m.s) { this.emit('data', m.d); return; } this.owe ||= t; if (m.s <= this.seen) return; this.early.set(m.s, m.d);
    while (this.early.has(this.seen + 1)) { const d = this.early.get(++this.seen); this.early.delete(this.seen); this.emit('data', d); if (!this.open) return; }
  }
  step() { const t = now(); for (const w of this.wait.slice(0, 12)) if (t - w.t > this.rto * Math.min(3, w.n)) { w.t = t; w.n++; this.put(w.m); } if (this.owe && t - this.owe > 90) { this.owe = 0; this.put({}); } }
  cast(id, a) { for (const b of this.buses) b.cast(id, a); }
  close(quiet) { if (this.shut) return; if (!quiet) this.put({ x: 1 }); this.open = false; this.shut = true; this.emit('close'); }
}

// 방장 쪽: 모든 중계 서버에서 손님을 기다린다. on: { join(연결), cast(서버, 보낸 사람 번호, 위치) }
export class RelayHost {
  constructor(code, on) {
    this.on = on; this.conns = new Map(); this.buses = list().map((c) => new Bus(c, code, (bus, f) => this.hear(bus, f)));
    this.timer = setInterval(() => { for (const c of [...this.conns.values()]) { if (c.pid === undefined && now() - c.born > 20000) c.close(true); else c.step(); } for (const b of this.buses) b.step(0); }, 30);      // 인사만 하고 직접 연결로 간 사람은 지운다
  }
  get up() { return this.buses.some((b) => b.mq.up); }
  used(bus) { for (const c of this.conns.values()) if (c.pid !== undefined && c.hears(bus)) return true; return false; }
  hear(bus, f) {
    if (!f.id) return; if (f.cars.length) { for (const c of this.conns.values()) if (c.pid === f.id) c.at.set(bus, now()); this.on.cast(bus, f.id, f.cars); }      // 0번은 내가 올린 것이 되돌아온 것
    for (const m of f.items) {
      let c = this.conns.get(m.k); if (c) c.at.set(bus, now());
      if (m.q) { if (!c) { c = new RelayConn(m.k, this.buses); c.born = now(); c.at.set(bus, now()); this.conns.set(m.k, c); c.on('close', () => this.conns.delete(m.k)); c.open = true; this.on.join(c); } c.put({ ok: 1 }, bus); }      // 들어오고 싶다는 인사
      else if (!c) { if (!m.x) bus.add({ fill: () => ({ k: m.k, x: 1 }) }); } else if (m.x) c.close(true); else c.take(m, bus);
    }
  }
  tell(info) { const b = enc.encode(JSON.stringify(info)); for (const bus of this.buses) bus.mq.pub('rooms', b); }      // 열린 방 목록에 알린다
  flush() { for (const b of this.buses) if (b.items.length) b.flush(0); }
  close() { clearInterval(this.timer); for (const b of this.buses) b.end(0); }
}

// 손님 쪽: 우리 서버(없으면 공개 서버 두 곳)에 인사를 보내고 방장이 대답하면 열린다. 4초 동안 대답이 없거나 접속조차 안 되면, 또는 쓰던 서버가 모두 끊기면 나머지 서버에도 보낸다. 대답이 없던 서버도 계속 두드려서, 되기 시작하면 같이 쓴다
// on: { open(연결), cast(보낸 사람 번호, 위치) }. 돌려주는 값: { up, flush(), stop() }
export const hasOwn = () => !!own();
export function relayJoin(code, on) {
  const buses = [], c = new RelayConn(key(8), buses), L = list(), t0 = now(); let dead = false, asked = -1e9, alive = t0;
  const hear = (bus, f) => {
    if (dead) return; if (f.cars.length && c.open) on.cast(f.id, f.cars); if (f.id) return; c.at.set(bus, now());                // 말은 방장 것만 듣는다
    for (const m of f.items) { if (m.k !== c.k) continue; if (m.ok) { if (!c.open && !c.shut) { c.open = true; on.open(c); } } else if (!c.open) continue; else if (m.x) c.close(true); else c.take(m, bus); }
  };
  const dial = (cfg) => buses.push(new Bus(cfg, code, hear)), me = () => c.id ?? 255; L.slice(0, L[0] && L[0].own ? 1 : 2).forEach(dial);
  // 서버를 더 부른다: 우리 서버만 쓰던 중이면 공개 서버 두 곳을 한꺼번에(한 곳은 새로 온 사람에게 한동안 소식이 안 가기도 한다)
  const more = () => { alive = t1 = now(); const n = buses.length + (L[0].own && buses.length === 1 ? 2 : 1); while (buses.length < Math.min(n, L.length)) dial(L[buses.length]); }; let t1 = t0;
  const timer = setInterval(() => {
    const t = now(), up = buses.some((b) => b.mq.up); if (up) alive = t; if (c.open) c.step(); if (buses.length < L.length && (c.open ? t - alive > 2500 : t - t1 > (up ? 4000 : 2500))) more();
    if (t - asked > (c.open ? 1500 : 500)) { asked = t; for (const b of buses) if (!c.open || !c.hears(b, 4000)) b.add(c, { q: 1 }); } for (const b of buses) b.step(me());
  }, 30);
  return { get up() { return buses.some((b) => b.mq.up); }, flush() { for (const b of buses) if (b.items.length) b.flush(me()); }, stop() { dead = true; clearInterval(timer); for (const b of buses) b.end(me()); } };
}

// 지금 열린 방 목록을 듣는다. show(방들, 상태). 상태: wait(찾는 중), ok, bad(서버에 못 붙음). 돌려주는 값: 그만 듣기
export function watchRooms(show) {
  const seen = new Map(), t0 = now(), hear = (b) => { const m = json(b); if (!m || typeof m.code !== 'string') return; if (m.end) seen.delete(m.code); else { const old = seen.get(m.code); seen.set(m.code, { ...m, seen: now(), since: old ? old.since : now() }); } tell(); };
  const all = list(), add = (c) => link(c, 'rooms', hear), L = all.slice(0, all[0] && all[0].own ? 1 : 2).map(add), tell = () => { const t = now(); if (L.length < all.length && t - t0 > 3000 && !L.some((m) => m.up)) L.push(add(all[L.length])); for (const [c, r] of seen) if (t - r.seen > 9000) seen.delete(c); show([...seen.values()].sort((a, b) => a.since - b.since), seen.size || L.some((m) => m.up && t - m.upAt > 3500) ? 'ok' : t - t0 > 10000 && !L.some((m) => m.up) ? 'bad' : 'wait'); }, timer = setInterval(tell, 1000);
  return () => { clearInterval(timer); for (const m of L) m.close(); };
}
