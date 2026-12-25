// 맵마다 기록 순위(28차). 기록은 먼저 이 컴퓨터에 저장하고, config.js에 저장소 주소가 있으면 모두가 보는 순위표에도 올린다.
// 멀티플레이 방에서 만난 사람끼리는 가지고 있던 기록을 서로 나눠서, 저장소가 없어도 친구 기록이 보인다
import { CARS } from './data/cars.js';
import { MAPS } from './data/maps.js';
import { RANK_URL } from './config.js';
import { cleanName } from './room.js';

const KEY = 'pr-rank-v1', WAIT = 'pr-rank-wait', read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const who = (name) => [...name].map((c) => c.codePointAt(0).toString(36)).join('_'), place = (map) => `${map}${(MAPS[map].version || 1) > 1 ? `-v${MAPS[map].version}` : ''}`;
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k), okT = (t) => typeof t === 'number' && Number.isFinite(t) && t > 5 && t < 3600;

export class Rank {
  constructor(url = window.PR_RANK || RANK_URL) {
    this.url = String(url || '').trim().replace(/\/+$/, ''); this.data = read(KEY, {}); this.wait = read(WAIT, []); this.got = {}; this.bad = false;
    if (this.url) { if (read('pr-rank-to', '') !== this.url) { for (const m in this.data) for (const c in this.data[m]) for (const w in this.data[m][c]) { const r = this.data[m][c][w]; if (r.me) this.wait.push([m, c, w]); } write('pr-rank-to', this.url); write(WAIT, this.wait); } this.flush(); }
  }
  get online() { return !!this.url; }
  // 더 빠른 기록이면 넣는다
  keep(map, car, name, t, at, me) {
    name = cleanName(name); if (!has(MAPS, map) || !has(CARS, car) || !name || !okT(t)) return false; const p = place(map), box = ((this.data[p] ||= {})[car] ||= {}), w = who(name), old = box[w]; if (old && old.t <= t) { if (me && !old.me && old.t === t) old.me = 1; return false; }
    box[w] = { n: name, t: Math.round(t * 1000) / 1000, at: at || Date.now() }; if (me) box[w].me = 1; return true;
  }
  list(map, cls = 'all') { const out = []; for (const [car, box] of Object.entries(this.data[place(map)] || {})) if (has(CARS, car) && (cls === 'all' || CARS[car].cls === cls)) for (const r of Object.values(box)) out.push({ name: r.n, car, t: r.t, at: r.at, me: !!r.me }); return out.sort((a, b) => a.t - b.t); }
  mine(map, car, name) { const b = (this.data[place(map)] || {})[car]; const r = b && b[who(cleanName(name))]; return r ? r.t : null; }
  // 이 시간이면 몇 위인지(같은 종류의 차끼리)
  rankOf(map, cls, t, name, car) { const n = cleanName(name || ''); return this.list(map, cls).filter((r) => r.t < t && !(r.name === n && r.car === car)).length + 1; }
  submit(map, car, name, t) { const ok = this.keep(map, car, name, t, 0, true); if (!ok) return false; write(KEY, this.data); if (this.url) { this.wait.push([place(map), car, who(cleanName(name))]); write(WAIT, this.wait); this.flush(); } return true; }

  // ── 모두가 보는 저장소
  async pull(map, force) {
    if (!this.url || (!force && performance.now() - (this.got[map] ?? -1e9) < 5000)) return false; this.got[map] = performance.now();
    try { const r = await fetch(`${this.url}/ranks/${place(map)}.json`); if (!r.ok) throw new Error(r.status); const d = await r.json(); this.bad = false; let n = 0; for (const [car, box] of Object.entries(d || {})) for (const q of Object.values(box || {})) if (q && this.keep(map, car, q.n, q.t, q.at)) n++; if (n) write(KEY, this.data); return n > 0; } catch (e) { console.warn('랭킹을 못 읽었어요', e); this.bad = true; this.got[map] = -1e9; return false; }
  }
  async flush() {
    if (this.busy || !this.url) return; this.busy = true; const todo = this.wait; this.wait = []; const left = [];
    for (const [p, car, w] of todo) { const r = ((this.data[p] || {})[car] || {})[w]; if (!r) continue; try { const q = await fetch(`${this.url}/ranks/${p}/${car}/${w}.json?print=silent`, { method: 'PUT', body: JSON.stringify({ n: r.n, t: r.t, at: { '.sv': 'timestamp' } }) }); if (!q.ok && q.status !== 401 && q.status !== 403) throw new Error(q.status); this.bad = false; } catch (e) { this.bad = true; left.push([p, car, w]); } }      // 401·403: 이미 더 빠른 기록이 있어 규칙이 막은 것
    this.wait = [...left, ...this.wait]; write(WAIT, this.wait); this.busy = false; if (left.length) setTimeout(() => this.flush(), 30000);
  }

  // ── 방에서 나누기: [맵, 차, 이름, 기록, 시각]
  dump() { const out = []; for (const map of Object.keys(MAPS)) for (const r of this.list(map).slice(0, 40)) out.push([map, r.car, r.name, r.t, r.at]); return out.slice(0, 1500); }
  merge(L) { let n = 0; if (Array.isArray(L)) for (const r of L) if (Array.isArray(r) && this.keep(r[0], r[1], r[2], r[3], r[4])) n++; if (n) write(KEY, this.data); return n; }
}
