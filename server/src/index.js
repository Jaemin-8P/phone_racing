// 폰 레이서 서버(31차). Cloudflare Workers 무료 요금제에서 돈다. 하는 일은 두 가지:
// 1) 멀티플레이 중계: 같은 방에 있는 사람들끼리 보낸 것을 그대로 전해 준다(직접 연결이 막힌 사람용). 저장하지 않는다
// 2) 랭킹 저장: 맵·차·이름마다 가장 빠른 기록 하나
import { DurableObject } from 'cloudflare:workers';

const HOME = 'https://jaemin-8p.github.io';                                            // 이 주소의 게임에서만 쓸 수 있다(내 컴퓨터에서 시험할 때는 localhost도)
const mine = (o) => !o || o === HOME || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const cors = (req) => ({ 'access-control-allow-origin': req.headers.get('origin') || HOME, 'access-control-allow-methods': 'GET, PUT, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' });

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname, o = req.headers.get('origin'), say = (t, status = 200) => new Response(t, { status, headers: cors(req) });
    if (!mine(o)) return say('다른 사이트에서는 쓸 수 없어요', 403); if (req.method === 'OPTIONS') return say(null, 204);
    const room = /^\/(room\/[A-Z0-9]{4}|list)$/.exec(p);
    if (room) { if (req.headers.get('upgrade') !== 'websocket') return say('웹소켓으로 접속하는 주소예요', 426); return env.ROOM.get(env.ROOM.idFromName(room[1]), { locationHint: 'apac-ne' }).fetch(req); }      // apac-ne: 한국·일본 쪽에 둔다
    if (p.startsWith('/ranks/')) { const r = await env.RANK.get(env.RANK.idFromName('all'), { locationHint: 'apac-ne' }).fetch(req), h = new Headers(r.headers); for (const [k, v] of Object.entries(cors(req))) h.set(k, v); return new Response(r.body, { status: r.status, headers: h }); }
    return say(p === '/' ? '폰 레이서 서버가 켜져 있어요' : '없는 주소예요', p === '/' ? 200 : 404);
  },
};

// 방 하나. 누가 보내면 나머지 모두에게 그대로 전한다. list 방(지금 열린 방 목록)은 마지막 소식을 기억했다가 새로 들어온 사람에게 바로 보여 준다
export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.last = new Map(); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'P')); }      // 살아 있는지 묻는 'p'에는 깨어나지 않고 저절로 대답한다
  async fetch(req) {
    const list = new URL(req.url).pathname === '/list'; if (this.ctx.getWebSockets().length >= (list ? 200 : 24)) return new Response('자리가 없어요', { status: 503 });
    const { 0: a, 1: b } = new WebSocketPair(); this.ctx.acceptWebSocket(b, [list ? 'list' : 'room']); if (list) for (const [m, t] of this.last.values()) if (Date.now() - t < 9000) b.send(m); return new Response(null, { status: 101, webSocket: a });
  }
  webSocketMessage(ws, m) {
    const list = this.ctx.getTags(ws)[0] === 'list'; if ((typeof m === 'string' ? m.length : m.byteLength) > (list ? 600 : 300000)) return;
    if (list) { let d; try { d = JSON.parse(m); } catch (e) { return; } if (!d || typeof d.code !== 'string' || d.code.length !== 4) return; if (d.end) this.last.delete(d.code); else { this.last.set(d.code, [m, Date.now()]); if (this.last.size > 60) this.last.delete(this.last.keys().next().value); } }
    for (const o of this.ctx.getWebSockets()) if (o !== ws) try { o.send(m); } catch (e) {}
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch (e) {} }
  webSocketError(ws) { try { ws.close(1011); } catch (e) {} }
}

// 랭킹. 주소 모양은 게임의 js/rank.js가 쓰던 그대로: GET /ranks/맵.json , PUT /ranks/맵/차/이름.json
export class Rank extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS best (map TEXT, car TEXT, who TEXT, name TEXT, t REAL, at INTEGER, PRIMARY KEY (map, car, who))'); }
  async fetch(req) {
    const sql = this.ctx.storage.sql, p = new URL(req.url).pathname, all = /^\/ranks\/([\w-]{1,40})\.json$/.exec(p), one = /^\/ranks\/([\w-]{1,40})\/(\w{1,12})\/([\w]{1,120})\.json$/.exec(p), json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    if (req.method === 'GET' && all) { const out = {}; for (const r of sql.exec('SELECT car, who, name, t, at FROM best WHERE map = ? ORDER BY t LIMIT 1000', all[1])) (out[r.car] ||= {})[r.who] = { n: r.name, t: r.t, at: r.at }; return json(out); }
    if (req.method === 'PUT' && one) {
      let d; try { d = JSON.parse((await req.text()).slice(0, 500)); } catch (e) { return json({ error: '읽을 수 없어요' }, 400); } const [, map, car, who] = one, name = typeof d.n === 'string' ? d.n.replace(/[\u0000-\u001f\u007f<>]/g, '').trim() : '', t = d.t;
      if (!name || name.length > 10 || typeof t !== 'number' || !(t > 5 && t < 3600)) return json({ error: '기록 모양이 이상해요' }, 400);
      const old = sql.exec('SELECT t FROM best WHERE map = ? AND car = ? AND who = ?', map, car, who).toArray()[0]; if (old && old.t <= t) return json({ error: '이미 더 빠른 기록이 있어요' }, 403); if (!old && sql.exec('SELECT COUNT(*) AS n FROM best').one().n > 50000) return json({ error: '가득 찼어요' }, 507);
      sql.exec('INSERT OR REPLACE INTO best VALUES (?, ?, ?, ?, ?, ?)', map, car, who, name, t, Date.now()); return new Response(null, { status: 204 });
    }
    return json({ error: '없는 주소예요' }, 404);
  }
}
