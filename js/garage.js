// 차고: 달리기 전에 맵과 차를 고르는 화면. 가운데 차는 진짜 3D(돌려볼 수 있음), 능력치는 봇이 잰 값(js/data/stats.js)
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CARS, CLASSES } from './data/cars.js';
import { MAPS, MAP_CLASSES, WET } from './data/maps.js';
import { SPEC, LAPS, LAPS_EVEN } from './data/stats.js';
import { buildTrack } from './track.js';
import { buildCar } from './carmodel.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const ROAD = Object.keys(CARS).filter((k) => CARS[k].cls !== 'formula'), FORMULA = Object.keys(CARS).filter((k) => CARS[k].cls === 'formula');
const groupOf = (k) => (CARS[k].cls === 'formula' ? FORMULA : ROAD);
const lapsOf = (k) => (CARS[k].cls === 'formula' ? LAPS : LAPS_EVEN);

// 맵마다 '평균보다 몇 % 빠른가'(성능을 맞췄을 때). + 면 그 맵에 강한 차
export function edge(car, map) {
  const G = groupOf(car), L = lapsOf(car), t = L[car] && L[car][map];
  if (!t) return null;
  return (mean(G.map((c) => L[c][map] || t)) / t - 1) * 100;
}
export const bestCars = (map, n = 3, G = ROAD) => G.filter((c) => edge(c, map) != null).sort((a, b) => edge(b, map) - edge(a, map)).slice(0, n);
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

export class Garage {
  // sel: { map, car }. on: { car(k), map(k), start(), option(k, v) }
  constructor(renderer, sel, settings, on) {
    this.r = renderer; this.sel = sel; this.settings = settings; this.on = on; this.open = false; this.yaw = 0.6; this.drag = null; this.spin = true;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14171d);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.55; pm.dispose();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.55, metalness: 0.2 })); floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.05, 3.11, 72).rotateX(-Math.PI / 2).translate(0, 0.005, 0), new THREE.MeshBasicMaterial({ color: 0x4cc9f0 }));
    const key = new THREE.SpotLight(0xffffff, 260, 40, 0.5, 0.8); key.position.set(5, 9, -5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0005;
    const rim = new THREE.SpotLight(0x9fc4ff, 160, 40, 0.6, 0.9); rim.position.set(-7, 5, 6);
    this.scene.add(floor, ring, key, key.target, rim, rim.target);
    this.scene.fog = new THREE.Fog(0x14171d, 12, 30);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.turn = new THREE.Group(); this.scene.add(this.turn);
    this.build();
  }

  setCarView(view) { this.turn.clear(); if (view) { view.group.position.set(0, 0, 0); view.group.quaternion.identity(); this.turn.add(view.group); } }

  build() {
    // 맵 분류 탭
    this.tab = MAPS[this.sel.map].cls;
    for (const [k, c] of Object.entries(MAP_CLASSES)) { const b = el('button', 'tab', c.name); b.dataset.k = k; b.onclick = () => { this.tab = k; this.drawMaps(); }; $('mapTabs').append(b); }
    this.filter = 'all'; for (const [k, [name]] of Object.entries(FILTER)) { const b = el('button', 'chipBtn' + (k === 'all' ? ' on' : ''), name); b.onclick = () => { this.filter = k; document.querySelectorAll('.chipBtn').forEach((c) => c.classList.toggle('on', c === b)); this.drawMaps(); }; $('mapChips').append(b); }
    $('mapFind').oninput = () => this.drawMaps();
    // 차 목록(부류별)
    for (const [cls, c] of Object.entries(CLASSES)) {
      const g = el('div', 'carGroup'); g.style.flexGrow = Object.values(CARS).filter((q) => q.cls === cls).length; g.append(el('div', 'gName', c.name)); const row = el('div', 'gRow');
      for (const k of Object.keys(CARS)) if (CARS[k].cls === cls) { const b = el('button', 'carCard'); b.dataset.k = k; b.title = CARS[k].name; const cv = el('canvas'); cv.width = 224; cv.height = 104; b.append(cv, el('span', '', CARS[k].short)); b.onclick = () => this.on.car(k); row.append(b); }
      g.append(row); $('carStrip').append(g);
    }
    $('go').onclick = () => this.on.start();
    // 차 돌려보기(끌기)
    const st = $('stage');
    st.addEventListener('pointerdown', (e) => { this.drag = [e.clientX, this.yaw]; this.spin = false; st.setPointerCapture(e.pointerId); });
    st.addEventListener('pointermove', (e) => { if (this.drag) this.yaw = this.drag[1] + (e.clientX - this.drag[0]) * 0.008; });
    st.addEventListener('pointerup', () => { this.drag = null; });
    this.drawMaps(); this.refresh();
    this.queue = Object.keys(CARS);
  }

  show() { this.open = true; $('garage').hidden = false; $('hud').hidden = true; this.refresh(); }
  hide() { this.open = false; $('garage').hidden = true; $('hud').hidden = false; }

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
    if (this.last !== m) { this.last = m; if (MAPS[m].cls !== this.tab) { this.tab = MAPS[m].cls; this.filter = 'all'; $('mapFind').value = ''; document.querySelectorAll('.chipBtn').forEach((c, i) => c.classList.toggle('on', i === 0)); } this.drawMaps(); }
    { const q = MAPS[m], o = this.outline(m); $('mapInfo').innerHTML = o.svg; const d = el('div'); d.append(el('b', '', q.name), el('span', '', [q.nat, `${(o.len / 1000).toFixed(1)}km`, o.climb > 3 ? `높이차 ${o.climb.toFixed(0)}m` : '', q.cls === 'f1' ? years(q) : ''].filter(Boolean).join(' · ')), el('small', '', q.src === 'draw' ? '모양과 길이는 실제, 높낮이는 대략' : q.src === 'real' ? '실제 좌표와 높이' : '')); $('mapInfo').append(d); }
    // 이 맵에 강한 차
    const bx = $('mapBest'); bx.textContent = '';
    const chip = (key, text) => { const b = el('button', 'pick' + (key === k ? ' on' : ''), text); b.onclick = () => this.on.car(key); return b; };
    for (const q of bestCars(m)) bx.append(chip(q, CARS[q].short));
    if (MAPS[m].cls === 'f1') for (const q of bestCars(m, 1, FORMULA)) bx.append(chip(q, `F ${CARS[q].short}`));
    // 차 설명
    $('carName').textContent = c.name; $('carTag').textContent = c.tag;
    $('carMeta').textContent = `${CLASSES[c.cls].name} · ${c.year} · ${c.ps}마력 · ${c.mass.toLocaleString()}kg · ${{ rear: '후륜', front: '전륜', all: '4륜' }[c.driven]} · ${c.engine}`;
    const G = groupOf(k), bars = $('bars'); bars.textContent = '';
    for (const [name, f, txt] of BARS) { const v = G.map((q) => f(SPEC[q])), lo = Math.min(...v), hi = Math.max(...v), t = hi > lo ? (f(s) - lo) / (hi - lo) : 1; const r = el('div', 'bar'); r.append(el('span', '', name)); const i = el('i'); i.append(el('u')); i.firstChild.style.width = `${18 + t * 82}%`; r.append(i, el('em', '', txt(s))); bars.append(r); }
    const tr = $('traits'); tr.textContent = '';
    for (const [what, plus, minus] of c.traits) { const d = el('div', 'trait'); d.append(el('b', '', what)); if (plus) d.append(el('span', 'up', plus)); if (minus) d.append(el('span', 'down', minus)); tr.append(d); }
    const bm = $('carBest'); bm.textContent = '';
    for (const q of bestMaps(k)) { const b = el('button', 'pick' + (q === m ? ' on' : ''), MAPS[q].name); b.onclick = () => this.on.map(q); bm.append(b); }
    document.querySelectorAll('.carCard').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    // 고른 조합 한 줄
    const e = edge(k, m), rank = bestCars(m, 99, G).indexOf(k) + 1, far = !['f1', 'free'].includes(MAPS[m].cls) && c.cls === 'formula';
    $('match').textContent = far ? '포뮬러는 서킷용이에요. 바닥이 낮아 이 맵에서는 제 실력이 안 나와요' : e == null ? '' : `${MAPS[m].name}에서 이 차: ${c.cls === 'formula' ? '포뮬러 ' : ''}${G.length}대 중 ${rank}위 (${c.cls === 'formula' ? '' : '성능을 맞췄을 때 '}평균보다 ${Math.abs(e).toFixed(1)}% ${e >= 0 ? '빠름' : '느림'})`;
    $('match').dataset.s = far ? 'bad' : rank <= 3 ? 'good' : rank > G.length - 2 ? 'bad' : '';
    $('modeRow').classList.toggle('off', c.cls === 'formula'); $('tireRow').classList.toggle('off', !!c.tireFixed); $('evenRow').classList.toggle('off', c.cls === 'formula');
  }

  // 차 목록의 작은 그림: 화면이 멈칫하지 않게 한 프레임에 한 대씩 그린다
  thumb() {
    const k = this.queue.shift(); if (!k) { if (this.tr) { this.tr.dispose(); this.tr.forceContextLoss(); this.tr = null; } return; }
    if (!this.tr) {
      this.tr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); this.tr.setSize(224, 104, false); this.tr.toneMapping = THREE.ACESFilmicToneMapping;
      const pm = new THREE.PMREMGenerator(this.tr); this.tEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    }
    const s = new THREE.Scene(); s.environment = this.tEnv; const l = new THREE.DirectionalLight(0xffffff, 1.6); l.position.set(3, 6, -5); s.add(l);
    const v = buildCar(CARS[k], k); v.fakeShadow.visible = false; s.add(v.group);
    const cam = new THREE.PerspectiveCamera(13.5, 224 / 104, 0.1, 60); cam.position.set(8.6, 2.6, -10); cam.lookAt(0, 0.6, 0); this.tr.render(s, cam);
    const cv = document.querySelector(`.carCard[data-k="${k}"] canvas`); cv.getContext('2d').drawImage(this.tr.domElement, 0, 0);
    s.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }

  render(dt) {
    if (this.spin) this.yaw += dt * 0.35;
    this.turn.rotation.y = this.yaw;
    const w = innerWidth, h = innerHeight, b = $('stage').getBoundingClientRect();
    // 가운데 빈 칸에 차가 오도록 화면을 비켜서 비춘다
    const cx = (b.left + b.width / 2) / w * 2 - 1, cy = 1 - (b.top + b.height * 0.56) / h * 2, fit = Math.min(b.width / 760, b.height / 330);
    this.cam.aspect = w / h; this.cam.fov = 30; this.cam.position.set(0, 2.5, 12.2 * (h / 720) / Math.max(0.45, fit)); this.cam.lookAt(0, 0.62, 0); this.cam.updateProjectionMatrix();
    this.cam.projectionMatrix.elements[8] = -cx; this.cam.projectionMatrix.elements[9] = -cy; this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    this.r.render(this.scene, this.cam);
    this.thumb();
  }
}
