// 차고: 달리기 전에 맵과 차를 고르는 화면. 가운데 차는 진짜 3D(돌려볼 수 있음), 능력치는 봇이 잰 값(js/data/stats.js)
import * as THREE from 'three';
import { CARS, CLASSES } from './data/cars.js';
import { MAPS, MAP_CLASSES, WET } from './data/maps.js';
import { SPEC, LAPS } from './data/stats.js';
import { buildTrack } from './track.js';
import { fmtLap } from './menu.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const ROAD = Object.keys(CARS).filter((k) => CARS[k].cls !== 'formula'), FORMULA = Object.keys(CARS).filter((k) => CARS[k].cls === 'formula');
const groupOf = (k) => (CARS[k].cls === 'formula' ? FORMULA : ROAD);

// 페이커가 그 차로 그 맵을 실제로 달린 시간(초, 그 나라 대표 날씨, 40차). 서킷은 달리던 채로 한 바퀴, 도착점이 따로 있는 맵은 출발선에서 도착까지
export const lapOf = (car, map) => LAPS[car]?.[map] ?? null;
const kin = (k) => Object.keys(CARS).filter((c) => CARS[c].cls === CARS[k].cls);      // 같은 종류의 차들
export const fastCars = (map, car) => kin(car).filter((c) => lapOf(c, map)).sort((a, b) => lapOf(a, map) - lapOf(b, map));
// 같은 종류의 평균보다 몇 % 빠른가. + 면 그 맵이 잘 맞는 차
export const edge = (car, map) => { const t = lapOf(car, map); return t ? (mean(kin(car).map((c) => lapOf(c, map) || t)) / t - 1) * 100 : null; };
export const bestMaps = (car, n = 3) => Object.keys(MAPS).filter((m) => edge(car, m) != null).sort((a, b) => edge(car, b) - edge(car, a)).slice(0, n);

// 능력치 막대: 같은 부류(일반차·포뮬러) 안에서의 위치
const BARS = [
  ['가속', (s) => -s.t100, (s) => `0→100 ${s.t100.toFixed(1)}초`],
  ['최고속', (s) => s.vmax, (s) => `${s.vmax}km/h`],
  ['제동', (s) => -s.brake, (s) => `100→0 ${s.brake.toFixed(0)}m`],
  ['느린 코너', (s) => s.g60, (s) => `${s.g60.toFixed(2)}G`],
  ['빠른 코너', (s) => s.g170, (s) => `${s.g170.toFixed(2)}G`],
  ['방향 전환', (s) => -s.turn, (s) => `${s.turn.toFixed(2)}초`],
];

// F1 서킷 거르기
const YEAR = 2026, now = (m) => (m.yrs || '').includes(String(YEAR)), FILTER = { all: ['전부', () => true], now: ['지금 열리는 곳', now], old: ['예전 서킷', (m) => !now(m)], wet: ['비', (m) => WET[m.wx] >= 0.6], night: ['야간', (m) => m.time === 'night' || m.time === 'dusk'], street: ['시가지', (m) => m.edge === 'street'] };
const years = (m) => (now(m) ? `${m.yrs.split('~')[0]}년부터` : m.yrs ? `${m.yrs}년` : '');
const WX_NAME = { clear: '맑음', fair: '맑고 구름', cloudy: '구름 많음', overcast: '흐림', rainlight: '가랑비', rain: '비', storm: '소나기', haze: '뿌연 하늘', fog: '안개' }, TIME_NAME = { noon: '낮', golden: '늦은 오후', dusk: '해 질 녘', night: '밤' };

// 사진 스튜디오 같은 조명: 천장의 긴 등 세 줄과 양옆의 큰 판이 차체에 길게 비쳐서 곡면이 잘 보인다
function studio() {
  const s = new THREE.Scene(), add = (w, h, d, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); s.add(m); };
  s.background = new THREE.Color(0x0b0d12); for (const z of [-2.6, 0, 2.6]) add(11, 0.1, 0.55, 0, 5.2, z, 0xffffff, 13); add(9, 2.6, 0.1, 0.5, 2.4, -7.5, 0xdfeaff, 1.5); add(9, 2.6, 0.1, -0.5, 2.4, 7.5, 0xffe9d0, 1.1); add(0.1, 2.4, 6, 8.5, 2.2, 0, 0xffffff, 0.9); add(0.1, 2.0, 5, -8.5, 2.0, 0, 0xcfe0ff, 0.9); add(40, 0.1, 40, 0, -0.6, 0, 0x2a2e36, 0.25); return s;
}
export class Garage {
  // sel: { map, car }. on: { car(k), map(k), start(), option(k, v) }
  constructor(renderer, sel, settings, on) {
    this.r = renderer; this.sel = sel; this.settings = settings; this.on = on; this.open = false; this.yaw = -2.1; this.drag = null; this.spin = true;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14171d);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(studio(), 0.015).texture; this.scene.environmentIntensity = 1; pm.dispose();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0f1217, roughness: 0.42, metalness: 0.25 })); floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.05, 3.11, 72).rotateX(-Math.PI / 2).translate(0, 0.005, 0), new THREE.MeshBasicMaterial({ color: 0x4cc9f0 }));
    const key = new THREE.SpotLight(0xffffff, 170, 40, 0.5, 0.8); key.position.set(5, 9, -5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005;
    const rim = new THREE.SpotLight(0x9fc4ff, 90, 40, 0.6, 0.9); rim.position.set(-7, 5, 6);
    this.scene.add(floor, ring, key, key.target, rim, rim.target);
    this.scene.fog = new THREE.Fog(0x26292e, 12, 28);                       // 톤 매핑을 거치면 배경(0x14171d)과 같은 색이 된다. 바닥 끝이 검은 띠로 보이지 않게
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.turn = new THREE.Group(); this.scene.add(this.turn);
    this.build();
  }

  setCarView(view) { this.turn.clear(); if (view) { view.group.position.set(0, 0, 0); view.group.quaternion.identity(); this.turn.add(view.group); } }

  build() {
    // 맵 분류 탭
    this.tab = MAPS[this.sel.map].cls;
    for (const [k, c] of Object.entries(MAP_CLASSES)) { const b = el('button', 'tab', c.name); b.dataset.k = k; b.onclick = () => { this.tab = k; this.drawMaps(); }; $('mapTabs').append(b); }
    this.filter = 'all'; for (const [k, [name]] of Object.entries(FILTER)) { const b = el('button', 'chipBtn' + (k === 'all' ? ' on' : ''), name); b.onclick = () => { this.filter = k; document.querySelectorAll('#mapChips .chipBtn').forEach((c) => c.classList.toggle('on', c === b)); this.drawMaps(); }; $('mapChips').append(b); }
    $('mapFind').oninput = () => this.drawMaps();
    // 차 목록: 빠르기별 종류 탭을 누르면 그 종류의 차만 크게(39차: 21대가 되면서 한 줄에 다 안 들어간다). 작은 그림은 미리 그려 둔 것(assets/cars/thumbs.webp)에서 자기 줄만 보여 준다
    const ks = Object.keys(CARS), tabs = el('div', 'clsTabs'); $('carStrip').append(tabs); this.cls = CARS[this.sel.car].cls;
    for (const [cls, c] of Object.entries(CLASSES)) {
      const mine = ks.filter((k) => CARS[k].cls === cls), t = el('button', 'clsTab', c.name), g = el('div', 'carGroup'); t.append(el('i', '', String(mine.length))); t.dataset.cls = g.dataset.cls = cls; t.onclick = () => { this.cls = cls; this.drawCars(); }; tabs.append(t);
      for (const k of mine) { const b = el('button', 'carCard'); b.dataset.k = k; b.title = CARS[k].name; const im = el('i', 'carPic'); im.style.backgroundPosition = `0 ${(ks.indexOf(k) / (ks.length - 1) * 100).toFixed(3)}%`; b.append(im, el('span', '', CARS[k].short), el('small', '', `${CARS[k].ps}마력`)); b.onclick = () => this.on.car(k); g.append(b); }
      $('carStrip').append(g);
    }
    tabs.append(el('span', 'clsSay')); this.drawCars();
    $('go').onclick = () => this.on.start();
    // 차 돌려보기(끌기)
    const st = $('stage');
    st.addEventListener('pointerdown', (e) => { this.drag = [e.clientX, this.yaw]; this.spin = false; st.setPointerCapture(e.pointerId); });
    st.addEventListener('pointermove', (e) => { if (this.drag) this.yaw = this.drag[1] + (e.clientX - this.drag[0]) * 0.008; });
    st.addEventListener('pointerup', () => { this.drag = null; });
    this.drawMaps(); this.refresh();
  }

  // flow: home(첫 화면) · single · multi · train
  show(flow = 'single') { this.open = true; this.home = flow === 'home'; $('home').hidden = !this.home; $('garage').hidden = this.home; $('hud').hidden = true; this.refresh(); }
  hide() { this.open = false; $('garage').hidden = $('home').hidden = true; $('hud').hidden = false; }
  // 방장이 차 종류를 정했으면 다른 종류는 고를 수 없게
  limit(cls) { document.querySelectorAll('.carGroup, .clsTab').forEach((g) => g.classList.toggle('off', cls !== 'all' && g.dataset.cls !== cls)); if (cls !== 'all' && this.cls !== cls) { this.cls = cls; this.drawCars(); } }

  // 지금 보는 종류의 차만 보여 준다
  drawCars() { document.querySelectorAll('.clsTab').forEach((t) => t.classList.toggle('on', t.dataset.cls === this.cls)); document.querySelectorAll('.carGroup').forEach((g) => { g.hidden = g.dataset.cls !== this.cls; }); document.querySelector('.clsSay').textContent = CLASSES[this.cls].desc; }

  // 맵 모양 그림(SVG): 자료에 있는 간단한 윤곽선. 연습장은 직접 계산한다
  outline(key) {
    const m = MAPS[key]; this.cache ||= {}; if (this.cache[key]) return this.cache[key];
    let line = m.line, len = m.L, climb = m.climb || 0, open = m.cls === 'touge' || m.cls === 'highway';
    if (!line) { const t = buildTrack(m), S = t.samples; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const s of S) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); } const k = 90 / Math.max(x1 - x0, y1 - y0); line = S.filter((_, i) => i % 5 === 0).map((s) => `${((s.x - x0) * k).toFixed(0)},${((y1 - s.y) * k).toFixed(0)}`).join(' '); len = t.length; }
    const P = line.split(' ').map((p) => p.split(',').map(Number)), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = Math.max(x1 - x0, 30) + 12, h = Math.max(y1 - y0, 24) + 12, e = P[P.length - 1];
    const svg = `<svg viewBox="${((x0 + x1) / 2 - w / 2).toFixed(1)} ${((y0 + y1) / 2 - h / 2).toFixed(1)} ${w} ${h}" aria-hidden="true"><poly${open ? 'line' : 'gon'} points="${line}" fill="none" stroke="currentColor" stroke-width="${(Math.max(w, h * 1.4) * 0.034).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${P[0][0]}" cy="${P[0][1]}" r="${(Math.max(w, h) * 0.045).toFixed(1)}" fill="#ffd23f"/>${open ? `<circle cx="${e[0]}" cy="${e[1]}" r="${(Math.max(w, h) * 0.045).toFixed(1)}" fill="#ff5c6c"/>` : ''}</svg>`;
    return this.cache[key] = { svg, len, climb };
  }

  drawMaps() {
    document.querySelectorAll('#mapTabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.k === this.tab));
    $('mapDesc').textContent = MAP_CLASSES[this.tab].desc;
    const f1 = this.tab === 'f1', q = f1 ? $('mapFind').value.trim().toLowerCase() : ''; $('mapTools').hidden = !f1;
    const box = $('mapList'), keep = box.dataset.tab === this.tab ? box.scrollTop : 0; box.textContent = ''; box.dataset.tab = this.tab; let n = 0;
    const list = Object.entries(MAPS).filter(([, m]) => m.cls === this.tab); if (f1) list.sort((a, b) => a[1].name.localeCompare(b[1].name, 'ko'));
    for (const [k, m] of list) {
      if (f1 && !FILTER[this.filter][1](m)) continue; if (q && !`${m.name} ${m.nat} ${k} ${m.yrs}`.toLowerCase().includes(q)) continue; n++;
      const o = this.outline(k), b = el('button', 'mapCard' + (k === this.sel.map ? ' on' : '')); b.dataset.k = k; b.innerHTML = o.svg;
      const d = el('div'); d.append(el('b', '', m.name), el('small', '', `${(o.len / 1000).toFixed(1)}km${o.climb > 3 ? ` · 높이차 ${o.climb.toFixed(0)}m` : ''}`), el('span', '', m.tag || `${m.nat} · ${years(m)}`)); if (m.wx) d.append(el('i', '', `${TIME_NAME[m.time] || ''} · ${WX_NAME[m.wx] || ''}`)); b.append(d);
      b.onclick = () => this.on.map(k); box.append(b);
    }
    if (!n) box.append(el('p', 'none', '찾는 서킷이 없어요. 나라 이름이나 다른 글자로 찾아보세요.'));
    box.scrollTop = keep; const on = box.querySelector('.on'); if (on && !keep) box.scrollTop = Math.max(0, on.offsetTop - box.offsetTop - 60);
  }

  refresh() {
    const k = this.sel.car, c = CARS[k], m = this.sel.map, s = SPEC[k];
    if (this.last !== m) { this.last = m; if (MAPS[m].cls !== this.tab) { this.tab = MAPS[m].cls; this.filter = 'all'; $('mapFind').value = ''; document.querySelectorAll('#mapChips .chipBtn').forEach((c, i) => c.classList.toggle('on', i === 0)); } this.drawMaps(); }
    { const q = MAPS[m], o = this.outline(m); $('mapInfo').innerHTML = o.svg; const d = el('div'); d.append(el('b', '', q.name), el('span', '', [q.nat, `${(o.len / 1000).toFixed(1)}km`, o.climb > 3 ? `높이차 ${o.climb.toFixed(0)}m` : '', q.cls === 'f1' ? years(q) : ''].filter(Boolean).join(' · ')), el('small', '', q.src === 'draw' ? '모양과 길이는 실제, 높낮이는 대략' : q.src === 'real' ? '실제 좌표와 높이' : '')); $('mapInfo').append(d); }
    // 이 맵에서 빠른 차: 고른 차와 같은 종류끼리, 페이커가 실제로 달린 순서대로
    const bx = $('mapBest'), fast = fastCars(m, k), t0 = lapOf(fast[0], m); bx.textContent = ''; $('mapBestCls').textContent = `· ${CLASSES[c.cls].name}`;
    for (const q of fast) { const b = el('button', 'pick' + (q === k ? ' on' : ''), CARS[q].short), d = lapOf(q, m) - t0; if (d > 0) b.append(el('small', '', ` +${d.toFixed(2)}초`)); b.onclick = () => this.on.car(q); bx.append(b); }
    // 차 설명
    $('carName').textContent = c.name; $('carTag').textContent = c.tag;
    $('carMeta').textContent = `${CLASSES[c.cls].name} · ${c.year} · ${c.ps}마력${c.real.ps !== c.ps ? `(실제 ${c.real.ps})` : ''} · ${c.mass.toLocaleString()}kg · ${{ rear: '후륜', front: '전륜', all: '4륜' }[c.driven]} · ${c.engine}`;
    const G = groupOf(k), bars = $('bars'); bars.textContent = '';
    for (const [name, f, txt] of BARS) { const v = G.map((q) => f(SPEC[q])), lo = Math.min(...v), hi = Math.max(...v), t = hi > lo ? (f(s) - lo) / (hi - lo) : 1; const r = el('div', 'bar'); r.append(el('span', '', name)); const i = el('i'); i.append(el('u')); i.firstChild.style.width = `${18 + t * 82}%`; r.append(i, el('em', '', txt(s))); bars.append(r); }
    const tr = $('traits'); tr.textContent = '';
    for (const [what, plus, minus] of c.traits) { const d = el('div', 'trait'); d.append(el('b', '', what)); if (plus) d.append(el('span', 'up', plus)); if (minus) d.append(el('span', 'down', minus)); tr.append(d); }
    const bm = $('carBest'); bm.textContent = '';
    for (const q of bestMaps(k)) { const b = el('button', 'pick' + (q === m ? ' on' : ''), MAPS[q].name); b.onclick = () => this.on.map(q); bm.append(b); }
    if (this.lastCar !== k) { this.lastCar = k; this.cls = c.cls; this.drawCars(); }
    document.querySelectorAll('.carCard').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    // 고른 조합 한 줄
    const t = lapOf(k, m), rank = fast.indexOf(k) + 1, far = !['f1', 'free'].includes(MAPS[m].cls) && c.cls === 'formula';
    $('match').textContent = (t ? `페이커 기록 ${fmtLap(t)} · ${rank === 1 ? `${CLASSES[c.cls].name}에서 1등` : `1등 ${CARS[fast[0]].short}보다 ${(t - t0).toFixed(2)}초 느림`}` : '') + (far ? ' · 포뮬러는 서킷용이라 이 맵에서는 바닥이 낮아 불리해요' : '');
    $('match').dataset.s = far ? 'bad' : rank === 1 ? 'good' : '';
    $('modeRow').classList.toggle('off', c.cls === 'formula');
  }

  render(dt) {
    if (this.spin) this.yaw += dt * 0.35;
    this.turn.rotation.y = this.yaw;
    const w = innerWidth, h = innerHeight, b = $(this.home ? 'homeStage' : 'stage').getBoundingClientRect();
    // 가운데 빈 칸에 차가 오도록 화면을 비켜서 비춘다
    // 큰 날개가 있는 차가 위쪽 글씨를 가리지 않게, 글씨가 끝나는 곳 아래에 차를 놓는다(자리가 모자라면 조금 작게, 32차)
    const tb = this.home ? 0 : $('match').getBoundingClientRect().bottom + 4, fit = Math.min(b.width / 760, b.height / 330, this.home ? 9 : Math.max(0.45, (b.bottom - tb) / 315)), mid = Math.max(b.top + b.height * 0.60, tb ? tb + 182 * fit : 0), cx = (b.left + b.width / 2) / w * 2 - 1, cy = 1 - mid / h * 2;
    this.cam.aspect = w / h; this.cam.fov = 30; if (this.home) this.cam.position.set(0, 1.55, 8.4 / Math.min(1, b.width / h / 0.95)); else this.cam.position.set(0, 2.5, 10.3 * (h / 720) / Math.max(0.45, fit)); this.cam.lookAt(0, 0.62, 0); this.cam.updateProjectionMatrix();
    this.cam.projectionMatrix.elements[8] = -cx; this.cam.projectionMatrix.elements[9] = -cy; this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    this.r.render(this.scene, this.cam);
  }
}
