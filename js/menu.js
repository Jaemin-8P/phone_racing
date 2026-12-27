// 첫 화면(싱글플레이·멀티플레이·훈련장·설정), 방 만들기·들어가기, 대기실, 랭킹 표(28차)
import { CARS, CLASSES } from './data/cars.js';
import { MAPS } from './data/maps.js';
import { TAG } from './rivals.js';
import { cleanName, cleanCode, MAX, RULES } from './room.js';
import { watchRooms } from './relay.js';
import { LEVELS } from './bot.js';

const $ = (id) => document.getElementById(id), el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const fmtLap = (t) => (t == null ? '-' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
const ago = (at) => { const d = (Date.now() - at) / 864e5; return d < 1 ? '오늘' : d < 2 ? '어제' : d < 30 ? `${Math.floor(d)}일 전` : `${new Date(at).getMonth() + 1}월 ${new Date(at).getDate()}일`; };
const CLS = [['all', '전체'], ...Object.entries(CLASSES).map(([k, c]) => [k, c.name])];

export class Menu {
  // g: { settings, save, rank, room, enter(flow), panel(id, 켜기만), hold(멈춤), note(글, 초), backToRoom() }
  constructor(g) {
    this.g = g; this.flow = 'home'; const S = g.settings;
    setInterval(() => { if (g.rank.online && !g.busy() && document.visibilityState === 'visible') this.refreshRank(true); }, 20000);      // 차고에 있는 동안 남이 세운 기록도 보이게
    for (const b of document.querySelectorAll('#homeMenu button')) b.addEventListener('click', () => this.go(b.dataset.go));
    for (const id of ['homeName', 'mName', 'set-name']) { const i = $(id); i.addEventListener('input', () => { S.name = cleanName(i.value); g.save(); this.names(i); }); }
    $('hPhone').addEventListener('click', () => g.panel('phonePanel')); $('toHome').addEventListener('click', () => this.home());
    $('mCreate').addEventListener('click', () => this.create()); $('mJoin').addEventListener('click', () => this.join()); $('mCode').addEventListener('input', () => { $('mCode').value = cleanCode($('mCode').value); }); $('mCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.join(); });
    $('roomCopy').addEventListener('click', () => { const u = new URL(location.href); u.search = `?room=${g.room.state.code}`; u.hash = ''; const t = $('roomCopy'), ok = () => { t.textContent = '복사했어요'; setTimeout(() => { t.textContent = '초대 링크 복사'; }, 2000); }; (navigator.clipboard ? navigator.clipboard.writeText(u.href) : Promise.reject()).then(ok, () => { window.prompt('이 주소를 친구에게 보내 주세요', u.href); }); });
    for (const n of [1, 2, 3, 5, 10, 20]) $('r-laps').append(new Option(`${n}바퀴`, n)); for (const [k, n] of CLS) $('r-cls').append(new Option(k === 'all' ? '아무 차나' : `${n}만`, k)); for (let i = 0; i < MAX; i++) $('r-bots').append(new Option(i ? `봇 ${i}대` : '봇 없음', i));
    const set = (id, k, f) => $(id).addEventListener('change', () => { const v = f($(id).value); S.room = { ...S.room, [k]: v }; g.save(); g.room.set({ [k]: v }); $(id).blur(); });      // 고른 것은 기억해 뒀다가 다음에 만드는 방에도 쓴다(37차: 방을 새로 만들면 봇 난이도가 보통으로 돌아갔다)
    set('r-laps', 'laps', Number); set('r-cls', 'cls', String); set('r-hits', 'hits', (v) => v === '1'); set('r-bots', 'bots', Number); set('r-level', 'level', Number); set('r-pub', 'pub', (v) => v === '1');
    for (const [k, r] of Object.entries(RULES)) { const l = el('label', 'chk'), c = el('input'); c.type = 'checkbox'; c.value = k; l.title = r.note; l.append(c, r.name); $('r-rules').append(l); c.addEventListener('change', () => { S.rules = [...$('r-rules').querySelectorAll('input')].filter((q) => q.checked).map((q) => q.value); g.save(); g.room.set({ rules: S.rules }); c.blur(); }); }
    $('rankAll').addEventListener('click', () => this.openRank()); $('gRank').addEventListener('click', () => this.openRank()); for (const [k, n] of CLS) { const b = el('button', 'chipBtn', n); b.dataset.k = k; b.addEventListener('click', () => { this.cls = k; this.drawRank(); }); $('rankTabs').append(b); }
    $('recSave').addEventListener('click', () => this.saveRec()); $('recSkip').addEventListener('click', () => this.dropRec()); $('recName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.saveRec(); } if (e.key === 'Escape') this.dropRec(); });
    $('recName').addEventListener('focus', () => { this.typing = true; $('recBar').hidden = true; $('recHint').textContent = '게임을 잠깐 멈췄어요. Enter를 누르면 저장하고 이어서 달려요'; g.hold(true); }); $('recName').addEventListener('blur', () => { this.typing = false; g.hold(false); });
    $('podBack').addEventListener('click', () => g.backToRoom()); this.names();
  }
  names(from) { for (const id of ['homeName', 'mName', 'set-name']) if ($(id) !== from) $(id).value = this.g.settings.name || ''; }
  go(k) { if (k === 'settings') this.g.panel('settings'); else if (k === 'multi') this.openMulti(); else this.g.enter(k); }
  // 숫자 키 1~4로도 고른다
  key(e) { const b = document.querySelectorAll('#homeMenu button'), n = Number(e.key); if (n >= 1 && n <= 4) { e.preventDefault(); b[n - 1].click(); return true; } const i = [...b].indexOf(document.activeElement); if (e.code === 'Enter' && i < 0) { e.preventDefault(); b[0].click(); return true; } if (e.code === 'ArrowDown') { b[(i + 1) % 4].focus(); return true; } if (e.code === 'ArrowUp') { b[(i + 3) % 4].focus(); return true; } return false; }

  home() { const s = this.g.room.state, b = $('toHome'); if (this.g.room.isHost && s && s.players.length > 1 && !this.sure) { this.sure = true; b.textContent = '한 번 더 누르면 방이 닫혀요'; setTimeout(() => { this.sure = false; if (this.g.room.open) b.textContent = '← 방 나가기'; }, 3000); return; } this.sure = false; this.g.enter('home'); }
  // 방에서 튕겨 나왔을 때 이유 알려 주기
  say(t) { this.openMulti(); $('mStatus').textContent = t; $('mStatus').className = 'bad'; }

  // ── 방 만들기·들어가기
  openMulti(code) { if (this.g.room.open) { this.g.enter('multi'); return; } if (code) $('mCode').value = cleanCode(code); this.names(); this.watch(); $('mStatus').textContent = ''; $('mStatus').className = ''; this.g.panel('multi', true); setTimeout(() => (this.g.settings.name ? $(code ? 'mJoin' : 'mCode') : $('mName')).focus(), 50); }
  // 지금 열린 방 목록. 이 창이 열려 있는 동안만 듣는다
  watch() {
    if (this.unwatch) return; const box = $('mRooms'), show = (L, how) => {
      if (this.wait) return; L = L.filter((r) => cleanCode(r.code).length === 4); const old = document.activeElement && document.activeElement.dataset.code; box.textContent = ''; for (const r of L.slice(0, 6)) { const b = el('button', 'roomRow'); b.type = 'button'; b.dataset.code = cleanCode(r.code); b.append(el('b', '', `${cleanName(r.name)}의 방`), el('span', '', `${(Object.hasOwn(MAPS, r.map) && MAPS[r.map].name) || '맵 고르는 중'}${r.race ? ' · 경기 중' : ''}`), el('em', '', `${Math.min(MAX, Number(r.n) || 1)}/${MAX}`)); b.disabled = r.n >= MAX; b.addEventListener('click', () => { $('mCode').value = b.dataset.code; this.join(); }); box.append(b); if (b.dataset.code === old) b.focus(); }
      if (!L.length) box.append(el('p', 'none', { ok: '지금 열린 방이 없어요. 새로 만들거나, 받은 코드를 적어 주세요.', bad: '방 목록 서버에 접속하지 못했어요. 받은 코드로 들어가 보세요.' }[how] || '열린 방을 찾는 중…')); };
    show([]); const stop = watchRooms(show), t = setInterval(() => { if (!$('multi').hidden) return; this.unwatch(); if (this.wait) this.g.room.leave(true); }, 500); this.unwatch = () => { clearInterval(t); stop(); this.unwatch = null; };
  }
  busy(t) { this.wait = !!t; for (const id of ['mCreate', 'mJoin']) $(id).disabled = !!t; $('mStatus').textContent = t || ''; $('mStatus').className = ''; }
  fail(e) { this.busy(''); $('mStatus').textContent = e.message; $('mStatus').className = 'bad'; }
  named() { if (this.g.settings.name) return true; $('mStatus').textContent = '이름을 먼저 적어 주세요'; $('mStatus').className = 'bad'; $('mName').focus(); return false; }
  info() { const S = this.g.settings; return { name: S.name, car: S.car, mode: S.mode }; }
  // 지난번 방에서 고른 바퀴 수·봇 수·난이도·부딪힘·공개. 이상한 값은 뺀다. 차 종류 제한은 지금 고른 차와 안 맞을 수 있어서 새로 고른다
  last() { const r = this.g.settings.room || {}, o = {}; for (const [k, id] of [['laps', 'r-laps'], ['bots', 'r-bots'], ['level', 'r-level']]) if ([...$(id).options].some((q) => q.value === String(r[k]))) o[k] = r[k]; for (const k of ['hits', 'pub']) if (typeof r[k] === 'boolean') o[k] = r[k]; return o; }
  async create() { if (this.wait || !this.named()) return; const S = this.g.settings; this.busy('방을 만드는 중…'); try { await this.g.room.create(this.info(), { ...this.last(), map: S.map, wx: S.wx, time: S.time, rules: S.rules.filter((k) => RULES[k]) }); this.busy(''); this.g.panel(null); this.g.enter('multi'); } catch (e) { this.fail(e); } }
  async join() { if (this.wait || !this.named()) return; const code = cleanCode($('mCode').value); if (code.length < 4) { $('mStatus').textContent = '네 글자 코드를 적어 주세요'; $('mStatus').className = 'bad'; $('mCode').focus(); return; } this.busy('방을 찾는 중…'); try { await this.g.room.join(code, this.info(), (t) => this.busy(t)); this.g.room.sendRanks(this.g.rank.dump()); this.busy(''); this.g.panel(null); this.g.enter('multi'); } catch (e) { this.fail(e); } }

  // ── 대기실
  lobby() {
    const s = this.g.room.state; if (!s) return; const host = this.g.room.isHost, me = this.g.room.me, box = $('roomList'); $('roomCode').textContent = s.code; box.textContent = ''; box.className = s.players.length > 4 ? 'many' : '';
    for (const p of s.players) { const li = el('li', p === me ? 'me' : ''), dot = el('i'); dot.style.background = TAG[p.color % TAG.length]; const n = el('span', '', p.name); n.append(el('small', '', CARS[p.car].short)); const net = el('b', p.via ? 'net far' : 'net', p.host || !p.ping ? '' : `${p.via ? '중계' : '직접'} ${p.ping}ms`), st = el('em', p.host ? 'host' : p.ready ? 'ok' : '', p.host ? '방장' : p.in && s.phase === 'race' ? '달리는 중' : p.ready ? '준비' : '고르는 중'); li.append(dot, n, net, st); if (!p.host) li.title = p.via ? '직접 연결이 막혀서 중계 서버를 거쳐요' : '컴퓨터끼리 직접 연결됐어요'; if (host && !p.host) { const x = el('button', 'x', '×'); x.title = '내보내기'; x.addEventListener('click', () => this.g.room.kick(p.id)); li.append(x); } box.append(li); }
    if (s.bots) { const li = el('li', 'bot'); li.append(el('i'), el('span', '', `봇 ${s.bots}대`), el('b', 'net'), el('em', '', LEVELS[s.level].name)); const d = el('div', 'crew'); d.append(el('small', '', LEVELS[s.level].note)); li.append(d); box.append(li); }
    for (const [id, v] of [['r-laps', s.laps], ['r-cls', s.cls], ['r-hits', s.hits ? '1' : '0'], ['r-bots', s.bots], ['r-level', s.level], ['r-pub', s.pub ? '1' : '0']]) { $(id).value = String(v); $(id).disabled = !host; } $('r-laps').parentElement.hidden = ['touge', 'highway'].includes(MAPS[s.map].cls); for (const o of $('r-bots').options) o.disabled = Number(o.value) > MAX - s.players.length; $('r-level').hidden = !s.bots;
    const on = s.rules || []; for (const c of $('r-rules').querySelectorAll('input')) { c.checked = on.includes(c.value); c.disabled = !host; } $('ruleHint').textContent = ['벌칙은 1초씩', on.includes('off') ? '이탈은 3번 봐주고 1초, 또 3번 봐주고 1초' : '', on.includes('ram') ? '박기는 뒤차 잘못, 끼어들거나 옆으로 파고들었으면 그 차 잘못' : ''].filter(Boolean).join('. '); $('ruleHint').hidden = !on.length;
    const go = $('go'), racing = s.phase === 'race', all = s.players.every((p) => p.ready); go.disabled = racing; go.textContent = racing ? '경기 중' : host ? '경기 시작' : me && me.ready ? '준비 취소' : '준비';
    $('roomHint').textContent = racing ? '경기가 끝나면 다음 경기에 같이 달려요' : host ? (s.players.length === 1 && !s.bots ? '친구에게 초대 링크를 보내거나, 봇을 넣고 먼저 달려 보세요' : all ? '모두 준비됐어요' : '아직 고르는 사람이 있어도 시작할 수 있어요') : '맵과 바퀴 수는 방장이 골라요. 차를 고르고 준비를 눌러 주세요';
  }

  // ── 랭킹
  async refreshRank(force) { const S = this.g.settings, m = S.map; this.miniRank(); if (await this.g.rank.pull(m, force) && S.map === m) { this.miniRank(); if (!$('rankPanel').hidden) this.drawRank(); } }
  row(r, i, small) { const li = el('li', r.name === this.g.settings.name ? 'me' : ''); li.append(el('b', '', i + 1), el('span', '', r.name), el('small', '', CARS[r.car].short), el('em', '', fmtLap(r.t))); if (!small) li.append(el('u', '', ago(r.at))); return li; }
  miniRank() { const S = this.g.settings, c = CARS[S.car].cls, L = this.g.rank.list(S.map, c), box = $('rankMini'); box.textContent = ''; $('rankCls').textContent = CLASSES[c].name; L.slice(0, 3).forEach((r, i) => box.append(this.row(r, i, true))); const k = L.findIndex((r) => r.name === S.name && r.car === S.car); if (k >= 3) box.append(this.row(L[k], k, true)); if (!L.length) box.append(el('li', 'none', '아직 기록이 없어요. 첫 기록을 세워 보세요')); }
  openRank() { this.cls = CARS[this.g.settings.car].cls; this.drawRank(); this.g.panel('rankPanel', true); this.refreshRank(true).then(() => this.drawRank()); }
  drawRank() { const S = this.g.settings, L = this.g.rank.list(S.map, this.cls), box = $('rankList'); $('rankTitle').textContent = `${MAPS[S.map].name} 랭킹`; for (const b of $('rankTabs').children) b.classList.toggle('on', b.dataset.k === this.cls); box.textContent = ''; L.slice(0, 50).forEach((r, i) => box.append(this.row(r, i))); if (!L.length) box.append(el('li', 'none', '아직 기록이 없어요')); $('rankNote').textContent = !this.g.rank.online ? '지금은 이 컴퓨터 기록과 같은 방에서 만난 친구 기록만 보여요.' : this.g.rank.bad ? '순위표 저장소에 연결하지 못했어요. 이 컴퓨터에 있는 기록만 보여요.' : '모두가 같이 보는 순위표예요.'; }

  // ── 기록을 세웠을 때 이름 적기. 이름을 한 번 적어 두면 다음부터는 그 이름으로 8초 뒤에 저절로 저장된다(다른 사람이 몰았으면 N을 눌러 바꾼다)
  // quiet: 멀티플레이 경기 중이라 묻지 않고 바로 저장하고, 보여 줄 글을 돌려준다
  record(map, car, t, quiet) {
    const { settings: S, rank } = this.g, cls = CARS[car].cls, old = S.name ? rank.mine(map, car, S.name) : null; if (old != null && old <= t) return null; const pos = rank.rankOf(map, cls, t, S.name, car);
    if (quiet) { if (!S.name) return null; rank.submit(map, car, S.name, t); return `${CLASSES[cls].name} 랭킹 ${pos}위!`; }
    const key = `${map}|${car}`; this.skip ||= {}; if (!S.name && this.skip[key] <= t) return null; if (this.rec && this.rec.t <= t && this.rec.map === map && this.rec.car === car) return null;
    this.rec = { map, car, t }; this.left = S.name ? 8 : 1e9; $('recHead').textContent = `새 기록 · ${CLASSES[cls].name} ${pos}위`; $('recText').textContent = fmtLap(t); if (!this.typing) $('recName').value = S.name || ''; $('recBar').hidden = !S.name; $('recHint').textContent = S.name ? '잠시 뒤 이 이름으로 저장돼요 · 다른 사람이 몰았으면 N을 눌러 바꾸세요' : 'N을 누르고 이름을 적으면 랭킹에 올라가요'; $('recBox').hidden = false; return null;
  }
  tick(dt) { if (!this.rec || this.typing || this.left > 1e8) return; this.left -= dt; $('recBar').style.transform = `scaleX(${Math.max(0, this.left / 8)})`; if (this.left <= 0) this.saveRec(); }
  editRec() { if (this.rec) { $('recName').focus(); $('recName').select(); } }
  saveRec() { const n = cleanName($('recName').value), r = this.rec, { settings: S, rank } = this.g; if (!r) return; if (!n) { this.editRec(); return; } this.rec = null; if (S.name !== n) { S.name = n; this.g.save(); this.names(); } this.shut(); const cls = CARS[r.car].cls, better = rank.submit(r.map, r.car, n, r.t), pos = rank.rankOf(r.map, cls, r.t, n, r.car); this.g.note(better ? `${n} · ${CLASSES[cls].name} 랭킹 ${pos}위로 저장했어요` : `${n}의 기록이 이미 더 빨라요 (${fmtLap(rank.mine(r.map, r.car, n))})`, 3.5); }
  dropRec() { const r = this.rec; if (r) (this.skip ||= {})[`${r.map}|${r.car}`] = r.t; this.rec = null; this.shut(); }
  shut() { $('recBox').hidden = true; if ($('recBox').contains(document.activeElement)) document.activeElement.blur(); }
  // 차고로 돌아갈 때: 적어 둔 이름이 있으면 그 이름으로 저장하고 닫는다
  endRun() { if (!this.rec) return; if (this.g.settings.name) this.saveRec(); else this.dropRec(); }
}
